"""
Dyno Dashboard — DYNO 2.0 Phase 2A.3 Safe Reconciliation & Upload Protection Engine.

Implements genuine transactional staging, validation, non-destructive preview,
atomic activation (SQLite WAL BEGIN IMMEDIATE ... COMMIT / ROLLBACK),
versioned reconciliation history, conflict-safe rollback, staged inventory
replacement, validated append-only SKU live dates, and safe raw-file deletion
with chunk-group protection and recoverable checkpoints.

LOCAL ISOLATION GUARANTEE:
- Operates strictly on an isolated local SQLite database (`data/dyno_safe_ops_local.db`
  or `DYNO_SAFE_OPS_DB_PATH` in automated tests).
- NEVER modifies production Supabase tables, policies, or historical records.
"""

import hashlib
import json
import os
import re
import socket
import sqlite3
import threading
import uuid
from collections import Counter
from datetime import datetime, timedelta, timezone

from data_integrity import compute_rows_checksum, extract_order_line_id

IST_OFFSET = timedelta(hours=5, minutes=30)

MONTH_NAMES = (
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
)
MONTH_TO_NUM = {m.lower(): idx + 1 for idx, m in enumerate(MONTH_NAMES)}
SHORT_MONTH_TO_NUM = {m[:3].lower(): idx + 1 for idx, m in enumerate(MONTH_NAMES)}

REQUIRED_SALES_COLUMNS = ("parsedDate", "priceVal", "channel_name", "item_color")
PROTECTED_NON_SALES_CATEGORIES = frozenset({
    "returns", "inventory", "cancellations", "launch_dates", "config", "excluded"
})


def _utc_now():
    return datetime.now(timezone.utc)


def _utc_iso(dt=None):
    return (dt or _utc_now()).isoformat()


def _sha256_json(obj):
    raw = json.dumps(obj, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def parse_transaction_date_ist(raw_date):
    """
    Parse ISO / DD-MMM-YYYY / DD/MM/YYYY / Excel serial date into IST (UTC+5:30).
    Returns: (cal_year: int, month_num: int, month_name: str, indian_fy: str, iso_str: str) or None.
    Indian Financial Year: April–December -> cal_year; January–March -> cal_year - 1.
    """
    if raw_date is None or raw_date == "":
        return None

    dt = None
    if isinstance(raw_date, (int, float)) and raw_date > 40000:
        dt = datetime(1899, 12, 30, tzinfo=timezone.utc) + timedelta(days=float(raw_date))
    else:
        s = str(raw_date).strip()
        if not s:
            return None
        # 1. ISO 8601 (e.g. 2026-04-01T18:30:00.000Z or 2026-04-01)
        try:
            iso_candidate = s.replace("Z", "+00:00")
            parsed = datetime.fromisoformat(iso_candidate)
            if parsed.tzinfo is None:
                # Treat naive date-only strings as IST calendar date
                dt = parsed.replace(tzinfo=timezone(IST_OFFSET))
            else:
                dt = parsed
        except ValueError:
            dt = None

        # 2. DD/MM/YYYY or DD-MM-YYYY (Indian format — avoids JS MM/DD swap!)
        if dt is None:
            m = re.match(r"^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$", s)
            if m:
                d_val, mo_val, y_val = int(m.group(1)), int(m.group(2)), int(m.group(3))
                try:
                    dt = datetime(y_val, mo_val, d_val, tzinfo=timezone(IST_OFFSET))
                except ValueError:
                    return None

        # 3. DD MMM YYYY / DD-MMM-YYYY (e.g. 14 Jul 2026 or 14-Jul-2026)
        if dt is None:
            m = re.match(r"^(\d{1,2})[\s-]+([A-Za-z]{3,9})[\s-]+(\d{4})$", s)
            if m:
                d_val = int(m.group(1))
                mo_str = m.group(2).lower()
                y_val = int(m.group(3))
                mo_val = MONTH_TO_NUM.get(mo_str) or SHORT_MONTH_TO_NUM.get(mo_str[:3])
                if mo_val:
                    try:
                        dt = datetime(y_val, mo_val, d_val, tzinfo=timezone(IST_OFFSET))
                    except ValueError:
                        return None

    if dt is None:
        return None

    ist_dt = dt.astimezone(timezone(IST_OFFSET))
    cal_year = ist_dt.year
    month_num = ist_dt.month
    if cal_year < 2010 or cal_year > 2100:
        return None
    month_name = MONTH_NAMES[month_num - 1]
    indian_fy = str(cal_year if month_num >= 4 else cal_year - 1)
    return cal_year, month_num, month_name, indian_fy, dt.astimezone(timezone.utc).isoformat()


def expected_indian_fy_for_month_year(month_name, calendar_year):
    m_num = MONTH_TO_NUM.get(str(month_name or "").strip().lower())
    if not m_num:
        raise ValueError(f"Invalid month name: {month_name}")
    y = int(calendar_year)
    return str(y if m_num >= 4 else y - 1)


def classify_dataset_category(file_name):
    """Strict category classification for dataset isolation."""
    n = str(file_name or "").strip()
    upper = n.upper()
    if upper.startswith("[DAILY_SYNC]") or "[DAILY_SYNC]" in upper:
        return "excluded"
    if upper.startswith("[CONFIG]"):
        return "config"
    if n.startswith("[CANCELLATION]"):
        return "cancellations"
    if n.startswith("[INVENTORY]"):
        return "inventory"
    if n.startswith("[LAUNCH_DATES]"):
        return "launch_dates"
    if n.startswith("[RETURN]"):
        return "returns"
    if n.startswith("[REALTIME_SYNC]"):
        return "realtime_sync"
    if "FY25" in upper:
        return "fy25"
    return "sales"


def extract_chunk_group_info(file_name):
    """Detect `(Part k/N)` chunk membership to prevent accidental partial-group deletion."""
    n = str(file_name or "").strip()
    m = re.search(r"\(Part\s+(\d+)\/(\d+)\)$", n, flags=re.I)
    if not m:
        return {"is_chunked": False, "base_name": n, "part_num": 1, "total_parts": 1}
    base = re.sub(r"\s*\(Part\s+\d+\/\d+\)$", "", n, flags=re.I).strip()
    return {
        "is_chunked": True,
        "base_name": base,
        "part_num": int(m.group(1)),
        "total_parts": int(m.group(2)),
    }


def _aggregate_sales_metrics(rows):
    total_rev = 0.0
    total_units = 0
    by_channel = Counter()
    by_channel_units = Counter()
    by_category = Counter()
    by_category_units = Counter()

    for r in (rows or []):
        pv = float(r.get("priceVal") or r.get("new_sp") or 0)
        ch = str(r.get("channel_name") or "Unknown").strip() or "Unknown"
        cat = str(r.get("categories") or "Unknown").strip() or "Unknown"
        total_rev += pv
        total_units += 1
        by_channel[ch] += pv
        by_channel_units[ch] += 1
        by_category[cat] += pv
        by_category_units[cat] += 1

    return {
        "revenue": round(total_rev, 2),
        "units": total_units,
        "asp": round(total_rev / total_units, 2) if total_units else 0.0,
        "by_channel_rev": {k: round(v, 2) for k, v in by_channel.items()},
        "by_channel_units": dict(by_channel_units),
        "by_category_rev": {k: round(v, 2) for k, v in by_category.items()},
        "by_category_units": dict(by_category_units),
    }


class SafeOperationsStore:
    """
    Isolated SQLite WAL transactional store implementing ACID staged reconciliation,
    versioned rollback with conflict detection, staged atomic inventory replacement,
    validated append-only SKU live dates, and safe raw-file deletion.
    """

    def __init__(self, db_path, sync_lease_store=None):
        self.db_path = db_path
        self.sync_lease_store = sync_lease_store
        os.makedirs(os.path.dirname(os.path.abspath(db_path)), exist_ok=True)
        self._init_schema()

    def _connect(self):
        conn = sqlite3.connect(self.db_path, timeout=15.0, isolation_level=None)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("PRAGMA busy_timeout=15000")
        return conn

    def _init_schema(self):
        conn = self._connect()
        try:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS active_datasets (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    category TEXT NOT NULL,
                    version_id TEXT NOT NULL,
                    record_count INTEGER NOT NULL DEFAULT 0,
                    payload_checksum TEXT NOT NULL,
                    data_json TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived', 'deleted_recoverable')),
                    created_by TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    archived_at TEXT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_active_datasets_status_cat
                    ON active_datasets (status, category);

                CREATE TABLE IF NOT EXISTS staging_batches (
                    batch_id TEXT PRIMARY KEY,
                    op_type TEXT NOT NULL CHECK (op_type IN ('reconciliation', 'inventory', 'live_dates')),
                    target_month TEXT NULL,
                    target_year INTEGER NULL,
                    target_fy TEXT NULL,
                    file_name TEXT NOT NULL,
                    file_checksum TEXT NOT NULL,
                    expected_chunks INTEGER NOT NULL,
                    expected_records INTEGER NOT NULL,
                    received_chunks INTEGER NOT NULL DEFAULT 0,
                    source_version_hash TEXT NOT NULL,
                    preview_json TEXT NULL,
                    validation_json TEXT NULL,
                    status TEXT NOT NULL DEFAULT 'staging' CHECK (status IN ('staging', 'validated', 'preview_ready', 'failed', 'activated', 'rolled_back')),
                    created_by TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    activated_by TEXT NULL,
                    activated_at TEXT NULL
                );

                CREATE TABLE IF NOT EXISTS staging_chunks (
                    batch_id TEXT NOT NULL REFERENCES staging_batches(batch_id) ON DELETE CASCADE,
                    chunk_index INTEGER NOT NULL,
                    record_count INTEGER NOT NULL,
                    chunk_checksum TEXT NOT NULL,
                    data_json TEXT NOT NULL,
                    uploaded_at TEXT NOT NULL,
                    PRIMARY KEY (batch_id, chunk_index)
                );

                CREATE TABLE IF NOT EXISTS reconciliation_history (
                    batch_id TEXT PRIMARY KEY,
                    target_month TEXT NOT NULL,
                    target_year INTEGER NOT NULL,
                    target_fy TEXT NOT NULL,
                    previous_version_id TEXT NOT NULL,
                    new_version_id TEXT NOT NULL,
                    existing_revenue REAL NOT NULL,
                    corrected_revenue REAL NOT NULL,
                    revenue_diff REAL NOT NULL,
                    revenue_diff_pct REAL NOT NULL,
                    existing_units INTEGER NOT NULL,
                    corrected_units INTEGER NOT NULL,
                    unit_diff INTEGER NOT NULL,
                    existing_records INTEGER NOT NULL,
                    corrected_records INTEGER NOT NULL,
                    authorized_user TEXT NOT NULL,
                    approval_timestamp TEXT NOT NULL,
                    status TEXT NOT NULL CHECK (status IN ('activated', 'rolled_back', 'failed')),
                    validation_result TEXT NOT NULL,
                    snapshot_json TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS dataset_versions (
                    version_id TEXT PRIMARY KEY,
                    op_type TEXT NOT NULL,
                    dataset_key TEXT NOT NULL,
                    previous_snapshot_json TEXT NOT NULL,
                    new_snapshot_json TEXT NOT NULL,
                    created_by TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'active'
                );

                CREATE TABLE IF NOT EXISTS operation_locks (
                    lock_name TEXT PRIMARY KEY,
                    owner_id TEXT NOT NULL,
                    acquired_at TEXT NOT NULL,
                    expires_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS safe_ops_audit (
                    id TEXT PRIMARY KEY,
                    actor_email TEXT NOT NULL,
                    action TEXT NOT NULL,
                    target_id TEXT NOT NULL,
                    details_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                """
            )
        finally:
            conn.close()

    # -------------------------------------------------------------------------
    # LOCKING (Prevents concurrent recos, concurrent inventory, sync-vs-reco races)
    # -------------------------------------------------------------------------
    def acquire_lock(self, lock_name, owner_id=None, ttl_seconds=300):
        owner = owner_id or f"{socket.gethostname()}:{os.getpid()}:{uuid.uuid4().hex[:8]}"
        now = _utc_now()
        now_iso = _utc_iso(now)
        exp_iso = _utc_iso(now + timedelta(seconds=max(1, int(ttl_seconds))))
        conn = self._connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute(
                "SELECT owner_id, expires_at FROM operation_locks WHERE lock_name = ?",
                (lock_name,),
            ).fetchone()
            if row and row["expires_at"] > now_iso:
                conn.execute("ROLLBACK")
                return False, {"lock_name": lock_name, "owner_id": row["owner_id"], "expires_at": row["expires_at"]}
            if row:
                conn.execute("DELETE FROM operation_locks WHERE lock_name = ?", (lock_name,))
            conn.execute(
                "INSERT INTO operation_locks (lock_name, owner_id, acquired_at, expires_at) VALUES (?, ?, ?, ?)",
                (lock_name, owner, now_iso, exp_iso),
            )
            conn.execute("COMMIT")
            return True, {"lock_name": lock_name, "owner_id": owner, "expires_at": exp_iso}
        except Exception:
            try:
                conn.execute("ROLLBACK")
            except Exception:
                pass
            raise
        finally:
            conn.close()

    def release_lock(self, lock_name, owner_id):
        conn = self._connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            conn.execute("DELETE FROM operation_locks WHERE lock_name = ? AND owner_id = ?", (lock_name, owner_id))
            conn.execute("COMMIT")
        finally:
            conn.close()

    def _is_sync_currently_active(self):
        if self.sync_lease_store is not None:
            return self.sync_lease_store.get_active_lock("realtime_sales_sync") is not None
        return False

    # -------------------------------------------------------------------------
    # DATASET HELPERS (For isolated local fixtures & state inspection)
    # -------------------------------------------------------------------------
    def seed_active_dataset(self, name, rows, created_by="system@local", dataset_id=None, created_at=None, category=None):
        ds_id = dataset_id or str(uuid.uuid4())
        cat = category or classify_dataset_category(name)
        checksum = compute_rows_checksum(rows)
        ver = f"v_{uuid.uuid4().hex[:10]}"
        ts = created_at or _utc_iso()
        conn = self._connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            conn.execute(
                """
                INSERT INTO active_datasets
                (id, name, category, version_id, record_count, payload_checksum, data_json, status, created_by, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
                """,
                (ds_id, name, cat, ver, len(rows), checksum, json.dumps(rows), created_by, ts),
            )
            conn.execute("COMMIT")
            return ds_id
        finally:
            conn.close()

    def list_active_datasets(self, category=None):
        conn = self._connect()
        try:
            if category:
                rows = conn.execute(
                    "SELECT * FROM active_datasets WHERE status = 'active' AND category = ? ORDER BY created_at DESC",
                    (category,),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM active_datasets WHERE status = 'active' ORDER BY created_at DESC"
                ).fetchall()
            out = []
            for r in rows:
                d = dict(r)
                d["data"] = json.loads(d.pop("data_json"))
                out.append(d)
            return out
        finally:
            conn.close()

    def _compute_sales_source_version_hash(self, conn):
        rows = conn.execute(
            """
            SELECT id, version_id, payload_checksum, record_count
            FROM active_datasets
            WHERE status = 'active' AND category IN ('sales', 'realtime_sync')
            ORDER BY id ASC
            """
        ).fetchall()
        sig = [(r["id"], r["version_id"], r["payload_checksum"], r["record_count"]) for r in rows]
        return _sha256_json(sig)

    def _log_audit_in_tx(self, conn, actor_email, action, target_id, details):
        conn.execute(
            "INSERT INTO safe_ops_audit (id, actor_email, action, target_id, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            (str(uuid.uuid4()), actor_email, action, str(target_id), json.dumps(details or {}), _utc_iso()),
        )

    def list_audit_events(self, limit=100):
        conn = self._connect()
        try:
            rows = conn.execute(
                "SELECT * FROM safe_ops_audit ORDER BY created_at DESC LIMIT ?",
                (int(limit),),
            ).fetchall()
            return [{**dict(r), "details": json.loads(r["details_json"])} for r in rows]
        finally:
            conn.close()

    # =========================================================================
    # TASKS 2, 3, 4: STAGED VALIDATION, NON-DESTRUCTIVE PREVIEW & ATOMIC RECO
    # =========================================================================
    def _identify_target_period_records(self, conn, target_month, target_year):
        """
        Task 3: Transaction-date + calendar-year + Indian-FY identification.
        NEVER relies on filename substring matching or data[0] alone!
        Protects multi-month files by splitting non-target rows cleanly.
        Strictly ignores returns, inventory, cancellations, launch_dates, config, and fy25.
        """
        target_month_num = MONTH_TO_NUM.get(str(target_month or "").strip().lower())
        if not target_month_num:
            raise ValueError(f"Invalid target month: {target_month}")
        target_year = int(target_year)
        target_fy = expected_indian_fy_for_month_year(target_month, target_year)

        rows = conn.execute(
            """
            SELECT id, name, category, version_id, payload_checksum, data_json, created_at
            FROM active_datasets
            WHERE status = 'active' AND category IN ('sales', 'realtime_sync')
            ORDER BY created_at ASC
            """
        ).fetchall()

        matched_existing_rows = []
        affected_files = []

        for r in rows:
            data = json.loads(r["data_json"])
            in_period = []
            out_of_period = []
            for item in data:
                parsed = parse_transaction_date_ist(item.get("parsedDate") or item.get("date"))
                if parsed and parsed[0] == target_year and parsed[1] == target_month_num and parsed[3] == target_fy:
                    in_period.append(item)
                else:
                    out_of_period.append(item)

            if in_period:
                matched_existing_rows.extend(in_period)
                affected_files.append({
                    "id": r["id"],
                    "name": r["name"],
                    "category": r["category"],
                    "version_id": r["version_id"],
                    "total_rows": len(data),
                    "matched_rows": len(in_period),
                    "preserved_other_month_rows": len(out_of_period),
                    "is_multi_month_split": len(out_of_period) > 0,
                    "is_realtime_sync": r["category"] == "realtime_sync",
                    "in_period_rows": in_period,
                    "preserved_rows": out_of_period,
                })

        return matched_existing_rows, affected_files, target_fy

    def stage_reconciliation_batch(
        self,
        file_name,
        file_checksum,
        target_month,
        target_year,
        chunks,
        expected_chunks,
        expected_records,
        actor_email,
    ):
        """
        Stage replacement chunks into isolated staging tables, validate EVERY chunk
        & EVERY row, and build a non-destructive reconciliation preview WITHOUT
        touching any active dataset.
        """
        target_month_clean = str(target_month or "").strip()
        if target_month_clean.lower() not in MONTH_TO_NUM:
            raise ValueError("A valid target month (January–December) is required.")
        target_month_canon = MONTH_NAMES[MONTH_TO_NUM[target_month_clean.lower()] - 1]
        target_year_int = int(target_year)
        target_fy = expected_indian_fy_for_month_year(target_month_canon, target_year_int)
        expected_chunks = int(expected_chunks)
        expected_records = int(expected_records)

        if expected_chunks < 1 or expected_records < 1:
            raise ValueError("Expected chunks and expected records must be at least 1.")

        batch_id = f"reco_{uuid.uuid4().hex[:12]}"
        now_iso = _utc_iso()

        # 1. Validate chunk completeness & per-chunk checksums BEFORE assembling
        validation_errors = []
        validation_warnings = []
        assembled_rows = []

        if not isinstance(chunks, list) or len(chunks) != expected_chunks:
            validation_errors.append(
                f"Chunk count mismatch: expected {expected_chunks} chunk(s), received {len(chunks) if isinstance(chunks, list) else 0}."
            )

        seen_indices = set()
        for ch in (chunks or []):
            idx = ch.get("chunk_index")
            ch_rows = ch.get("rows")
            declared_count = ch.get("record_count")
            declared_checksum = ch.get("chunk_checksum")
            if idx is None or idx in seen_indices:
                validation_errors.append(f"Missing or duplicate chunk_index: {idx}.")
                continue
            seen_indices.add(idx)
            if not isinstance(ch_rows, list):
                validation_errors.append(f"Chunk {idx} rows must be a list.")
                continue
            if declared_count is not None and int(declared_count) != len(ch_rows):
                validation_errors.append(
                    f"Chunk {idx} record count mismatch: declared {declared_count}, actual {len(ch_rows)}."
                )
            computed_ch_hash = compute_rows_checksum(ch_rows)
            if declared_checksum and declared_checksum != computed_ch_hash:
                validation_errors.append(f"Chunk {idx} checksum verification failed (corrupted chunk).")
            assembled_rows.extend(ch_rows)

        if len(assembled_rows) != expected_records:
            validation_errors.append(
                f"Total record count mismatch: expected {expected_records}, received {len(assembled_rows)}."
            )

        # 2. Validate EVERY staged row's schema, transaction date, period, FY, price, SKU, duplicates
        out_of_period_rows = []
        invalid_date_rows = []
        missing_field_rows = []
        seen_oics = set()
        internal_dup_oics = []
        unmapped_channels = set()
        missing_skus = 0

        target_m_num = MONTH_TO_NUM[target_month_canon.lower()]
        for i, row in enumerate(assembled_rows):
            if not isinstance(row, dict):
                missing_field_rows.append(i + 1)
                continue
            for col in REQUIRED_SALES_COLUMNS:
                if row.get(col) is None or str(row.get(col)).strip() == "":
                    missing_field_rows.append((i + 1, col))
                    break

            parsed = parse_transaction_date_ist(row.get("parsedDate") or row.get("date"))
            if parsed is None:
                invalid_date_rows.append(i + 1)
            else:
                ry, rm, rm_name, rfy, _ = parsed
                if ry != target_year_int or rm != target_m_num or rfy != target_fy:
                    out_of_period_rows.append({
                        "row_num": i + 1,
                        "found_period": f"{rm_name} {ry} (FY{rfy[-2:]})",
                        "expected_period": f"{target_month_canon} {target_year_int} (FY{target_fy[-2:]})",
                    })

            try:
                pv = float(row.get("priceVal") if row.get("priceVal") is not None else row.get("new_sp"))
                if pv < 0:
                    missing_field_rows.append((i + 1, "negative_priceVal"))
            except (TypeError, ValueError):
                missing_field_rows.append((i + 1, "invalid_priceVal"))

            sku = str(row.get("item_color") or "").strip()
            if not sku or sku.lower() == "unknown":
                missing_skus += 1
            ch_name = str(row.get("channel_name") or "").strip()
            if not ch_name or ch_name.lower() == "unknown":
                unmapped_channels.add(ch_name or "(blank)")

            oic = extract_order_line_id(row)
            if oic:
                if oic in seen_oics:
                    internal_dup_oics.append(oic)
                else:
                    seen_oics.add(oic)

        if invalid_date_rows:
            validation_errors.append(
                f"{len(invalid_date_rows)} row(s) have invalid or missing transaction dates (first rows: {invalid_date_rows[:5]})."
            )
        if out_of_period_rows:
            sample = out_of_period_rows[:3]
            validation_errors.append(
                f"{len(out_of_period_rows)} out-of-period row(s) do not belong to {target_month_canon} {target_year_int} "
                f"(FY{target_fy[-2:]}); sample: {sample}. Out-of-period records are strictly rejected."
            )
        if missing_field_rows:
            validation_errors.append(
                f"{len(missing_field_rows)} row(s) failed required column/value validation (sample: {missing_field_rows[:5]})."
            )
        if internal_dup_oics:
            validation_warnings.append(
                f"{len(internal_dup_oics)} duplicate orderItemCode(s) found inside uploaded file."
            )
        if missing_skus > 0:
            validation_warnings.append(f"{missing_skus} row(s) have missing/Unknown SKU (item_color).")
        if unmapped_channels:
            validation_warnings.append(f"Unmapped/Unknown channel values present: {sorted(unmapped_channels)}.")

        conn = self._connect()
        try:
            conn.execute("BEGIN IMMEDIATE")

            # Check duplicate uploaded file checksum against prior activated/staged batches
            dup_batch = conn.execute(
                "SELECT batch_id, file_name, status FROM staging_batches WHERE file_checksum = ? AND status IN ('activated', 'preview_ready') LIMIT 1",
                (file_checksum,),
            ).fetchone()
            if dup_batch:
                validation_warnings.append(
                    f"Exact file checksum matches prior batch {dup_batch['batch_id']} ({dup_batch['file_name']}, status={dup_batch['status']})."
                )

            source_version_hash = self._compute_sales_source_version_hash(conn)
            existing_rows, affected_files, _ = self._identify_target_period_records(conn, target_month_canon, target_year_int)

            # Build full comparison metrics (non-destructive!)
            existing_m = _aggregate_sales_metrics(existing_rows)
            corrected_m = _aggregate_sales_metrics(assembled_rows)
            rev_diff = round(corrected_m["revenue"] - existing_m["revenue"], 2)
            rev_diff_pct = round((rev_diff / existing_m["revenue"]) * 100.0, 2) if existing_m["revenue"] > 0 else (100.0 if corrected_m["revenue"] > 0 else 0.0)
            unit_diff = corrected_m["units"] - existing_m["units"]

            all_channels = sorted(set(existing_m["by_channel_rev"].keys()) | set(corrected_m["by_channel_rev"].keys()))
            channel_diffs = [
                {
                    "channel": ch,
                    "existing_revenue": existing_m["by_channel_rev"].get(ch, 0.0),
                    "corrected_revenue": corrected_m["by_channel_rev"].get(ch, 0.0),
                    "revenue_diff": round(corrected_m["by_channel_rev"].get(ch, 0.0) - existing_m["by_channel_rev"].get(ch, 0.0), 2),
                    "existing_units": existing_m["by_channel_units"].get(ch, 0),
                    "corrected_units": corrected_m["by_channel_units"].get(ch, 0),
                    "unit_diff": corrected_m["by_channel_units"].get(ch, 0) - existing_m["by_channel_units"].get(ch, 0),
                }
                for ch in all_channels
            ]

            all_categories = sorted(set(existing_m["by_category_rev"].keys()) | set(corrected_m["by_category_rev"].keys()))
            category_diffs = [
                {
                    "category": cat,
                    "existing_revenue": existing_m["by_category_rev"].get(cat, 0.0),
                    "corrected_revenue": corrected_m["by_category_rev"].get(cat, 0.0),
                    "revenue_diff": round(corrected_m["by_category_rev"].get(cat, 0.0) - existing_m["by_category_rev"].get(cat, 0.0), 2),
                    "existing_units": existing_m["by_category_units"].get(cat, 0),
                    "corrected_units": corrected_m["by_category_units"].get(cat, 0),
                    "unit_diff": corrected_m["by_category_units"].get(cat, 0) - existing_m["by_category_units"].get(cat, 0),
                }
                for cat in all_categories
            ]

            validation_result = {
                "valid": len(validation_errors) == 0,
                "errors": validation_errors,
                "warnings": validation_warnings,
                "expected_chunks": expected_chunks,
                "received_chunks": len(seen_indices),
                "expected_records": expected_records,
                "received_records": len(assembled_rows),
                "out_of_period_count": len(out_of_period_rows),
                "invalid_date_count": len(invalid_date_rows),
                "internal_duplicate_order_lines": len(internal_dup_oics),
                "duplicate_file_checksum_match": bool(dup_batch),
            }

            affected_summary = [
                {
                    "id": af["id"],
                    "name": af["name"],
                    "category": af["category"],
                    "total_rows": af["total_rows"],
                    "matched_rows": af["matched_rows"],
                    "preserved_other_month_rows": af["preserved_other_month_rows"],
                    "is_multi_month_split": af["is_multi_month_split"],
                    "is_realtime_sync": af["is_realtime_sync"],
                }
                for af in affected_files
            ]

            preview = {
                "batch_id": batch_id,
                "target_month": target_month_canon,
                "target_year": target_year_int,
                "target_fy": target_fy,
                "file_name": file_name,
                "file_checksum": file_checksum,
                "source_version_hash": source_version_hash,
                "existing_revenue": existing_m["revenue"],
                "corrected_revenue": corrected_m["revenue"],
                "revenue_diff_inr": rev_diff,
                "revenue_diff_pct": rev_diff_pct,
                "existing_units": existing_m["units"],
                "corrected_units": corrected_m["units"],
                "unit_diff": unit_diff,
                "existing_record_count": len(existing_rows),
                "corrected_record_count": len(assembled_rows),
                "channel_diffs": channel_diffs,
                "category_diffs": category_diffs,
                "affected_files": affected_summary,
                "validation": validation_result,
            }

            batch_status = "preview_ready" if validation_result["valid"] else "failed"
            conn.execute(
                """
                INSERT INTO staging_batches
                (batch_id, op_type, target_month, target_year, target_fy, file_name, file_checksum,
                 expected_chunks, expected_records, received_chunks, source_version_hash,
                 preview_json, validation_json, status, created_by, created_at)
                VALUES (?, 'reconciliation', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    batch_id,
                    target_month_canon,
                    target_year_int,
                    target_fy,
                    file_name,
                    file_checksum,
                    expected_chunks,
                    expected_records,
                    len(seen_indices),
                    source_version_hash,
                    json.dumps(preview),
                    json.dumps(validation_result),
                    batch_status,
                    actor_email,
                    now_iso,
                ),
            )

            for ch in (chunks or []):
                ch_rows = ch.get("rows") or []
                idx = ch.get("chunk_index")
                if idx is not None:
                    conn.execute(
                        """
                        INSERT OR REPLACE INTO staging_chunks
                        (batch_id, chunk_index, record_count, chunk_checksum, data_json, uploaded_at)
                        VALUES (?, ?, ?, ?, ?, ?)
                        """,
                        (batch_id, int(idx), len(ch_rows), compute_rows_checksum(ch_rows), json.dumps(ch_rows), now_iso),
                    )

            self._log_audit_in_tx(
                conn,
                actor_email,
                "RECONCILIATION_STAGED",
                batch_id,
                {"month": target_month_canon, "year": target_year_int, "valid": validation_result["valid"], "records": len(assembled_rows)},
            )
            conn.execute("COMMIT")
            return preview
        except Exception:
            try:
                conn.execute("ROLLBACK")
            except Exception:
                pass
            raise
        finally:
            conn.close()

    def activate_reconciliation_batch(self, batch_id, actor_email, _inject_tx_failure=False):
        """
        Task 4: True single-transaction atomic activation with:
        - Sync collision guard (rejects if real-time sync holds lock)
        - Concurrent reconciliation guard (cross-process operation lock)
        - Stale preview detection (source_version_hash revalidation)
        - Multi-month file split preserving unrelated months untouched
        - Snapshot preservation for 1-click conflict-safe rollback
        - Atomic ROLLBACK on any DB error
        """
        if self._is_sync_currently_active():
            raise RuntimeError("SYNC_CONFLICT: Real-time synchronization is currently running. Retry once sync finishes.")

        lock_name = "reconciliation_global"
        acquired, lease = self.acquire_lock(lock_name=lock_name, ttl_seconds=300)
        if not acquired:
            raise RuntimeError("CONCURRENT_RECONCILIATION: Another reconciliation is currently in progress.")

        owner_id = lease["owner_id"]
        conn = self._connect()
        try:
            conn.execute("BEGIN IMMEDIATE")

            batch = conn.execute("SELECT * FROM staging_batches WHERE batch_id = ?", (batch_id,)).fetchone()
            if not batch or batch["op_type"] != "reconciliation":
                conn.execute("ROLLBACK")
                raise KeyError("Reconciliation staging batch not found.")
            if batch["status"] != "preview_ready":
                conn.execute("ROLLBACK")
                raise ValueError(f"Batch cannot be activated in status '{batch['status']}'.")

            validation = json.loads(batch["validation_json"] or "{}")
            if not validation.get("valid"):
                conn.execute("ROLLBACK")
                raise ValueError("Cannot activate batch with validation errors.")

            # Revalidate active source-data version (stale preview protection!)
            current_source_hash = self._compute_sales_source_version_hash(conn)
            if current_source_hash != batch["source_version_hash"]:
                conn.execute("ROLLBACK")
                raise RuntimeError("PREVIEW_STALE: Active sales data changed after preview generation. Re-generate preview before activating.")

            # Verify staged chunks integrity inside transaction
            chunk_rows = conn.execute(
                "SELECT chunk_index, record_count, chunk_checksum, data_json FROM staging_chunks WHERE batch_id = ? ORDER BY chunk_index ASC",
                (batch_id,),
            ).fetchall()
            if len(chunk_rows) != batch["expected_chunks"]:
                conn.execute("ROLLBACK")
                raise ValueError("Staged chunks incomplete; activation aborted.")

            staged_chunks_data = []
            total_staged = 0
            for cr in chunk_rows:
                cdata = json.loads(cr["data_json"])
                if compute_rows_checksum(cdata) != cr["chunk_checksum"]:
                    conn.execute("ROLLBACK")
                    raise ValueError(f"Chunk {cr['chunk_index']} checksum mismatch at activation.")
                staged_chunks_data.append((cr["chunk_index"], cdata, cr["chunk_checksum"]))
                total_staged += len(cdata)
            if total_staged != batch["expected_records"]:
                conn.execute("ROLLBACK")
                raise ValueError("Staged record count mismatch at activation.")

            # Identify exact affected records & preserve snapshot for rollback
            existing_rows, affected_files, target_fy = self._identify_target_period_records(
                conn, batch["target_month"], batch["target_year"]
            )
            now_iso = _utc_iso()
            prev_version_id = f"prev_{uuid.uuid4().hex[:10]}"
            new_version_id = f"reco_v_{uuid.uuid4().hex[:10]}"

            snapshot_payload = {
                "archived_file_ids": [],
                "split_created_file_ids": [],
                "new_reco_file_ids": [],
            }

            # Archive affected active files; if multi-month, preserve other-month rows atomically!
            for af in affected_files:
                conn.execute(
                    "UPDATE active_datasets SET status = 'archived', archived_at = ? WHERE id = ?",
                    (now_iso, af["id"]),
                )
                snapshot_payload["archived_file_ids"].append(af["id"])

                if af["is_multi_month_split"] and af["preserved_rows"]:
                    split_id = str(uuid.uuid4())
                    split_name = f"{af['name']} [Preserved Non-{batch['target_month']} Rows]"
                    split_rows = af["preserved_rows"]
                    conn.execute(
                        """
                        INSERT INTO active_datasets
                        (id, name, category, version_id, record_count, payload_checksum, data_json, status, created_by, created_at)
                        VALUES (?, ?, 'sales', ?, ?, ?, ?, 'active', ?, ?)
                        """,
                        (
                            split_id,
                            split_name,
                            new_version_id,
                            len(split_rows),
                            compute_rows_checksum(split_rows),
                            json.dumps(split_rows),
                            actor_email,
                            now_iso,
                        ),
                    )
                    snapshot_payload["split_created_file_ids"].append(split_id)

            # Simulate DB transaction failure mid-swap if requested by failure-simulation test
            if _inject_tx_failure:
                raise sqlite3.OperationalError("Simulated database transaction failure during atomic swap")

            # Activate replacement reconciled chunks
            num_chunks = len(staged_chunks_data)
            for idx, cdata, csum in staged_chunks_data:
                new_id = str(uuid.uuid4())
                part_name = (
                    f"[RECO] {batch['target_month']} {batch['target_year']} Reconciled Sales (Part {idx + 1}/{num_chunks})"
                    if num_chunks > 1
                    else f"[RECO] {batch['target_month']} {batch['target_year']} Reconciled Sales"
                )
                conn.execute(
                    """
                    INSERT INTO active_datasets
                    (id, name, category, version_id, record_count, payload_checksum, data_json, status, created_by, created_at)
                    VALUES (?, ?, 'sales', ?, ?, ?, ?, 'active', ?, ?)
                    """,
                    (new_id, part_name, new_version_id, len(cdata), csum, json.dumps(cdata), actor_email, now_iso),
                )
                snapshot_payload["new_reco_file_ids"].append(new_id)

            preview = json.loads(batch["preview_json"] or "{}")
            conn.execute(
                "UPDATE staging_batches SET status = 'activated', activated_by = ?, activated_at = ? WHERE batch_id = ?",
                (actor_email, now_iso, batch_id),
            )
            conn.execute(
                """
                INSERT INTO reconciliation_history
                (batch_id, target_month, target_year, target_fy, previous_version_id, new_version_id,
                 existing_revenue, corrected_revenue, revenue_diff, revenue_diff_pct,
                 existing_units, corrected_units, unit_diff, existing_records, corrected_records,
                 authorized_user, approval_timestamp, status, validation_result, snapshot_json)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'activated', ?, ?)
                """,
                (
                    batch_id,
                    batch["target_month"],
                    batch["target_year"],
                    target_fy,
                    prev_version_id,
                    new_version_id,
                    preview.get("existing_revenue", 0.0),
                    preview.get("corrected_revenue", 0.0),
                    preview.get("revenue_diff_inr", 0.0),
                    preview.get("revenue_diff_pct", 0.0),
                    preview.get("existing_units", 0),
                    preview.get("corrected_units", 0),
                    preview.get("unit_diff", 0),
                    preview.get("existing_record_count", 0),
                    preview.get("corrected_record_count", 0),
                    actor_email,
                    now_iso,
                    "PASSED",
                    json.dumps(snapshot_payload),
                ),
            )
            self._log_audit_in_tx(
                conn,
                actor_email,
                "RECONCILIATION_ACTIVATED",
                batch_id,
                {
                    "month": batch["target_month"],
                    "year": batch["target_year"],
                    "previous_version_id": prev_version_id,
                    "new_version_id": new_version_id,
                    "revenue_diff": preview.get("revenue_diff_inr", 0.0),
                    "unit_diff": preview.get("unit_diff", 0),
                },
            )
            conn.execute("COMMIT")
            return {
                "success": True,
                "batch_id": batch_id,
                "previous_version_id": prev_version_id,
                "new_version_id": new_version_id,
                "archived_files_count": len(snapshot_payload["archived_file_ids"]),
                "preserved_multi_month_files": len(snapshot_payload["split_created_file_ids"]),
                "activated_chunks": len(snapshot_payload["new_reco_file_ids"]),
                "approval_timestamp": now_iso,
            }
        except Exception:
            try:
                conn.execute("ROLLBACK")
            except Exception:
                pass
            raise
        finally:
            conn.close()
            self.release_lock(lock_name, owner_id)

    # =========================================================================
    # TASK 5: RECONCILIATION HISTORY & CONFLICT-SAFE ROLLBACK
    # =========================================================================
    def list_reconciliation_history(self, limit=50):
        conn = self._connect()
        try:
            rows = conn.execute(
                "SELECT * FROM reconciliation_history ORDER BY approval_timestamp DESC LIMIT ?",
                (int(limit),),
            ).fetchall()
            out = []
            for r in rows:
                d = dict(r)
                d.pop("snapshot_json", None)
                out.append(d)
            return out
        finally:
            conn.close()

    def rollback_reconciliation(self, batch_id, actor_email, force_conflict_override=False):
        """
        Atomically restore the previous verified dataset for a reconciliation batch.
        Blocks with ROLLBACK_CONFLICT if newer active changes exist for the same period
        unless `force_conflict_override=True` is explicitly approved.
        """
        lock_name = "reconciliation_global"
        acquired, lease = self.acquire_lock(lock_name=lock_name, ttl_seconds=300)
        if not acquired:
            raise RuntimeError("CONCURRENT_RECONCILIATION: Another reconciliation or rollback is in progress.")
        owner_id = lease["owner_id"]
        conn = self._connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            hist = conn.execute("SELECT * FROM reconciliation_history WHERE batch_id = ?", (batch_id,)).fetchone()
            if not hist:
                conn.execute("ROLLBACK")
                raise KeyError("Reconciliation history entry not found.")
            if hist["status"] != "activated":
                conn.execute("ROLLBACK")
                raise ValueError(f"Reconciliation batch is already in status '{hist['status']}'.")

            snapshot = json.loads(hist["snapshot_json"] or "{}")
            new_ids = set(snapshot.get("new_reco_file_ids", []) + snapshot.get("split_created_file_ids", []))

            # Conflict check: detect any newer active sales datasets created AFTER this reconciliation's approval
            newer_rows = conn.execute(
                """
                SELECT id, name, data_json, created_at FROM active_datasets
                WHERE status = 'active' AND category IN ('sales', 'realtime_sync') AND created_at > ?
                """,
                (hist["approval_timestamp"],),
            ).fetchall()
            target_m_num = MONTH_TO_NUM[hist["target_month"].lower()]
            target_y = int(hist["target_year"])
            conflicting_files = []
            for nr in newer_rows:
                if nr["id"] in new_ids:
                    continue
                ndata = json.loads(nr["data_json"])
                for item in ndata:
                    parsed = parse_transaction_date_ist(item.get("parsedDate") or item.get("date"))
                    if parsed and parsed[0] == target_y and parsed[1] == target_m_num:
                        conflicting_files.append({"id": nr["id"], "name": nr["name"], "created_at": nr["created_at"]})
                        break

            if conflicting_files and not force_conflict_override:
                conn.execute("ROLLBACK")
                raise RuntimeError(
                    f"ROLLBACK_CONFLICT: {len(conflicting_files)} newer valid dataset(s) affect "
                    f"{hist['target_month']} {target_y}. Explicit conflict approval is required."
                )

            now_iso = _utc_iso()
            # 1. Archive the reconciled & split rows introduced by this batch
            for fid in new_ids:
                conn.execute("UPDATE active_datasets SET status = 'archived', archived_at = ? WHERE id = ?", (now_iso, fid))
            # 2. Restore exact archived previous files
            for fid in snapshot.get("archived_file_ids", []):
                conn.execute("UPDATE active_datasets SET status = 'active', archived_at = NULL WHERE id = ?", (fid,))

            conn.execute("UPDATE reconciliation_history SET status = 'rolled_back' WHERE batch_id = ?", (batch_id,))
            conn.execute("UPDATE staging_batches SET status = 'rolled_back' WHERE batch_id = ?", (batch_id,))
            self._log_audit_in_tx(
                conn,
                actor_email,
                "RECONCILIATION_ROLLED_BACK",
                batch_id,
                {
                    "month": hist["target_month"],
                    "year": hist["target_year"],
                    "restored_file_count": len(snapshot.get("archived_file_ids", [])),
                    "conflict_override": bool(force_conflict_override),
                },
            )
            conn.execute("COMMIT")
            return {
                "success": True,
                "batch_id": batch_id,
                "restored_files": len(snapshot.get("archived_file_ids", [])),
                "rolled_back_at": now_iso,
            }
        except Exception:
            try:
                conn.execute("ROLLBACK")
            except Exception:
                pass
            raise
        finally:
            conn.close()
            self.release_lock(lock_name, owner_id)

    # =========================================================================
    # TASK 6: STAGED ATOMIC INVENTORY REPLACEMENT
    # =========================================================================
    def start_staged_inventory(self, file_name, file_checksum, expected_chunks, expected_records, actor_email):
        """Begin a staged inventory replacement without touching currently active inventory."""
        acquired, lease = self.acquire_lock(lock_name="inventory_replacement", ttl_seconds=600)
        if not acquired:
            raise RuntimeError("CONCURRENT_INVENTORY_UPLOAD: Another inventory replacement is already in progress.")

        batch_id = f"inv_{uuid.uuid4().hex[:12]}"
        now_iso = _utc_iso()
        conn = self._connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            conn.execute(
                """
                INSERT INTO staging_batches
                (batch_id, op_type, file_name, file_checksum, expected_chunks, expected_records,
                 received_chunks, source_version_hash, status, created_by, created_at)
                VALUES (?, 'inventory', ?, ?, ?, ?, 0, ?, 'staging', ?, ?)
                """,
                (batch_id, file_name, file_checksum, int(expected_chunks), int(expected_records), lease["owner_id"], actor_email, now_iso),
            )
            conn.execute("COMMIT")
            return {"batch_id": batch_id, "lock_owner": lease["owner_id"], "expected_chunks": int(expected_chunks)}
        except Exception:
            try:
                conn.execute("ROLLBACK")
            except Exception:
                pass
            self.release_lock("inventory_replacement", lease["owner_id"])
            raise
        finally:
            conn.close()

    def upload_inventory_chunk(self, batch_id, chunk_index, rows, declared_record_count, declared_checksum):
        """Upload & verify a single inventory chunk into staging (active inventory remains untouched)."""
        if not isinstance(rows, list):
            raise ValueError("Inventory chunk rows must be a list.")
        if int(declared_record_count) != len(rows):
            raise ValueError(f"Inventory chunk {chunk_index} record count mismatch.")
        actual_hash = compute_rows_checksum(rows)
        if declared_checksum and declared_checksum != actual_hash:
            raise ValueError(f"Inventory chunk {chunk_index} checksum mismatch (corrupted chunk).")

        conn = self._connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            batch = conn.execute("SELECT * FROM staging_batches WHERE batch_id = ?", (batch_id,)).fetchone()
            if not batch or batch["op_type"] != "inventory" or batch["status"] != "staging":
                conn.execute("ROLLBACK")
                raise ValueError("Invalid or inactive inventory staging batch.")
            conn.execute(
                """
                INSERT OR REPLACE INTO staging_chunks
                (batch_id, chunk_index, record_count, chunk_checksum, data_json, uploaded_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (batch_id, int(chunk_index), len(rows), actual_hash, json.dumps(rows), _utc_iso()),
            )
            cnt = conn.execute("SELECT COUNT(*) FROM staging_chunks WHERE batch_id = ?", (batch_id,)).fetchone()[0]
            conn.execute("UPDATE staging_batches SET received_chunks = ? WHERE batch_id = ?", (cnt, batch_id))
            conn.execute("COMMIT")
            return {"batch_id": batch_id, "chunk_index": int(chunk_index), "received_chunks": cnt}
        except Exception:
            try:
                conn.execute("ROLLBACK")
            except Exception:
                pass
            raise
        finally:
            conn.close()

    def activate_staged_inventory(self, batch_id, actor_email):
        """
        Validate completeness of ALL expected chunks & total record count, then
        atomically archive previous active inventory (recoverable) and activate replacement.
        """
        conn = self._connect()
        lock_owner = None
        try:
            conn.execute("BEGIN IMMEDIATE")
            batch = conn.execute("SELECT * FROM staging_batches WHERE batch_id = ?", (batch_id,)).fetchone()
            if not batch or batch["op_type"] != "inventory" or batch["status"] != "staging":
                conn.execute("ROLLBACK")
                raise ValueError("Inventory staging batch is not ready for activation.")
            lock_owner = batch["source_version_hash"]

            chunks = conn.execute(
                "SELECT chunk_index, record_count, chunk_checksum, data_json FROM staging_chunks WHERE batch_id = ? ORDER BY chunk_index ASC",
                (batch_id,),
            ).fetchall()
            if len(chunks) != batch["expected_chunks"]:
                conn.execute("UPDATE staging_batches SET status = 'failed' WHERE batch_id = ?", (batch_id,))
                conn.execute("COMMIT")
                raise ValueError(
                    f"Missing inventory chunks: expected {batch['expected_chunks']}, received {len(chunks)}. Active inventory preserved unchanged."
                )

            total_records = 0
            verified_chunks = []
            for ch in chunks:
                cdata = json.loads(ch["data_json"])
                if compute_rows_checksum(cdata) != ch["chunk_checksum"]:
                    conn.execute("UPDATE staging_batches SET status = 'failed' WHERE batch_id = ?", (batch_id,))
                    conn.execute("COMMIT")
                    raise ValueError(f"Corrupted inventory chunk {ch['chunk_index']}. Active inventory preserved unchanged.")
                total_records += len(cdata)
                verified_chunks.append((ch["chunk_index"], cdata, ch["chunk_checksum"]))

            if total_records != batch["expected_records"]:
                conn.execute("UPDATE staging_batches SET status = 'failed' WHERE batch_id = ?", (batch_id,))
                conn.execute("COMMIT")
                raise ValueError(
                    f"Total inventory record count mismatch: expected {batch['expected_records']}, actual {total_records}. Active inventory preserved unchanged."
                )

            now_iso = _utc_iso()
            new_ver = f"inv_v_{uuid.uuid4().hex[:10]}"
            prev_active = conn.execute(
                "SELECT id FROM active_datasets WHERE status = 'active' AND category = 'inventory'"
            ).fetchall()
            prev_ids = [r["id"] for r in prev_active]

            for pid in prev_ids:
                conn.execute("UPDATE active_datasets SET status = 'archived', archived_at = ? WHERE id = ?", (now_iso, pid))

            new_ids = []
            num_chunks = len(verified_chunks)
            for idx, cdata, csum in verified_chunks:
                nid = str(uuid.uuid4())
                name = (
                    f"[INVENTORY] {batch['file_name']} (Part {idx + 1}/{num_chunks})"
                    if num_chunks > 1
                    else f"[INVENTORY] {batch['file_name']}"
                )
                conn.execute(
                    """
                    INSERT INTO active_datasets
                    (id, name, category, version_id, record_count, payload_checksum, data_json, status, created_by, created_at)
                    VALUES (?, ?, 'inventory', ?, ?, ?, ?, 'active', ?, ?)
                    """,
                    (nid, name, new_ver, len(cdata), csum, json.dumps(cdata), actor_email, now_iso),
                )
                new_ids.append(nid)

            conn.execute(
                "INSERT INTO dataset_versions (version_id, op_type, dataset_key, previous_snapshot_json, new_snapshot_json, created_by, created_at, status) VALUES (?, 'inventory', 'inventory', ?, ?, ?, ?, 'active')",
                (new_ver, json.dumps(prev_ids), json.dumps(new_ids), actor_email, now_iso),
            )
            conn.execute(
                "UPDATE staging_batches SET status = 'activated', activated_by = ?, activated_at = ? WHERE batch_id = ?",
                (actor_email, now_iso, batch_id),
            )
            self._log_audit_in_tx(
                conn,
                actor_email,
                "INVENTORY_REPLACED_ATOMIC",
                batch_id,
                {"new_version_id": new_ver, "chunks": num_chunks, "records": total_records, "archived_prev_chunks": len(prev_ids)},
            )
            conn.execute("COMMIT")
            return {"success": True, "batch_id": batch_id, "version_id": new_ver, "chunks": num_chunks, "records": total_records}
        except Exception:
            try:
                conn.execute("ROLLBACK")
            except Exception:
                pass
            raise
        finally:
            conn.close()
            if lock_owner:
                self.release_lock("inventory_replacement", lock_owner)

    # =========================================================================
    # TASK 7: SAFE APPEND-ONLY SKU LIVE DATES STAGING & VALIDATION
    # =========================================================================
    def stage_and_preview_live_dates(self, file_name, file_checksum, candidate_rows, actor_email):
        """
        Validate uploaded SKU live dates against existing active [LAUNCH_DATES]:
        - Preserves append-only behavior (NEVER overwrites or deletes existing valid dates)
        - Reports invalid dates clearly
        - Surfaces conflicting dates for review
        """
        if not isinstance(candidate_rows, list) or len(candidate_rows) == 0:
            raise ValueError("Live dates upload contains no records.")

        conn = self._connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            existing_ds = conn.execute(
                "SELECT id, data_json FROM active_datasets WHERE status = 'active' AND category = 'launch_dates'"
            ).fetchall()
            existing_map = {}
            for ds in existing_ds:
                for r in json.loads(ds["data_json"]):
                    sku = str(r.get("sku") or r.get("item_color") or "").strip().upper()
                    dt = r.get("live_date")
                    if sku and dt:
                        existing_map[sku] = str(dt)

            new_entries = []
            seen_new = set()
            invalid_rows = []
            conflicting_dates = []
            already_matching = 0

            for idx, r in enumerate(candidate_rows):
                sku = str(r.get("sku") or r.get("item_color") or r.get("barcode") or "").strip().upper()
                raw_dt = r.get("live_date") or r.get("launch_date") or r.get("date")
                if not sku:
                    invalid_rows.append({"row_num": idx + 1, "reason": "Missing SKU"})
                    continue
                parsed = parse_transaction_date_ist(raw_dt)
                if not parsed:
                    invalid_rows.append({"row_num": idx + 1, "sku": sku, "raw_date": str(raw_dt), "reason": "Invalid date format"})
                    continue
                ist_date_str = datetime.fromisoformat(parsed[4]).astimezone(timezone(IST_OFFSET)).strftime("%Y-%m-%d")
                if sku in existing_map:
                    existing_parsed = parse_transaction_date_ist(existing_map[sku])
                    existing_date_str = (
                        datetime.fromisoformat(existing_parsed[4]).astimezone(timezone(IST_OFFSET)).strftime("%Y-%m-%d")
                        if existing_parsed
                        else str(existing_map[sku])[:10]
                    )
                    if existing_date_str != ist_date_str:
                        conflicting_dates.append({
                            "sku": sku,
                            "existing_date": existing_date_str,
                            "uploaded_date": ist_date_str,
                            "action": "preserved_existing_append_only",
                        })
                    else:
                        already_matching += 1
                    continue
                if sku not in seen_new:
                    seen_new.add(sku)
                    new_entries.append({"sku": sku, "live_date": ist_date_str})

            batch_id = f"ld_{uuid.uuid4().hex[:12]}"
            now_iso = _utc_iso()
            merged_rows = [{"sku": k, "live_date": v} for k, v in existing_map.items()] + new_entries
            preview = {
                "batch_id": batch_id,
                "file_name": file_name,
                "existing_sku_count": len(existing_map),
                "new_skus_to_append": len(new_entries),
                "already_matching_skus": already_matching,
                "conflicting_dates_count": len(conflicting_dates),
                "conflicting_dates": conflicting_dates[:50],
                "invalid_rows_count": len(invalid_rows),
                "invalid_rows": invalid_rows[:50],
                "total_after_append": len(merged_rows),
                "append_only_enforced": True,
                "valid": len(invalid_rows) == 0 and len(new_entries) > 0,
            }
            status = "preview_ready" if len(invalid_rows) == 0 else "failed"
            conn.execute(
                """
                INSERT INTO staging_batches
                (batch_id, op_type, file_name, file_checksum, expected_chunks, expected_records,
                 received_chunks, source_version_hash, preview_json, validation_json, status, created_by, created_at)
                VALUES (?, 'live_dates', ?, ?, 1, ?, 1, ?, ?, ?, ?, ?, ?)
                """,
                (
                    batch_id,
                    file_name,
                    file_checksum,
                    len(merged_rows),
                    _sha256_json(sorted(existing_map.items())),
                    json.dumps(preview),
                    json.dumps({"valid": len(invalid_rows) == 0, "invalid_rows": invalid_rows}),
                    status,
                    actor_email,
                    now_iso,
                ),
            )
            conn.execute(
                "INSERT INTO staging_chunks (batch_id, chunk_index, record_count, chunk_checksum, data_json, uploaded_at) VALUES (?, 0, ?, ?, ?, ?)",
                (batch_id, len(merged_rows), compute_rows_checksum(merged_rows), json.dumps(merged_rows), now_iso),
            )
            conn.execute("COMMIT")
            return preview
        except Exception:
            try:
                conn.execute("ROLLBACK")
            except Exception:
                pass
            raise
        finally:
            conn.close()

    def activate_live_dates_batch(self, batch_id, actor_email):
        """Atomically activate validated append-only SKU live dates while preserving prior version."""
        conn = self._connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            batch = conn.execute("SELECT * FROM staging_batches WHERE batch_id = ?", (batch_id,)).fetchone()
            if not batch or batch["op_type"] != "live_dates" or batch["status"] != "preview_ready":
                conn.execute("ROLLBACK")
                raise ValueError("Live dates staging batch cannot be activated (failed validation or already processed).")
            chunk = conn.execute("SELECT data_json, chunk_checksum FROM staging_chunks WHERE batch_id = ? AND chunk_index = 0", (batch_id,)).fetchone()
            merged_rows = json.loads(chunk["data_json"])

            now_iso = _utc_iso()
            new_ver = f"ld_v_{uuid.uuid4().hex[:10]}"
            prev_ids = [r["id"] for r in conn.execute("SELECT id FROM active_datasets WHERE status = 'active' AND category = 'launch_dates'").fetchall()]
            for pid in prev_ids:
                conn.execute("UPDATE active_datasets SET status = 'archived', archived_at = ? WHERE id = ?", (now_iso, pid))

            nid = str(uuid.uuid4())
            conn.execute(
                """
                INSERT INTO active_datasets
                (id, name, category, version_id, record_count, payload_checksum, data_json, status, created_by, created_at)
                VALUES (?, '[LAUNCH_DATES] SKU Live Dates.xlsx', 'launch_dates', ?, ?, ?, ?, 'active', ?, ?)
                """,
                (nid, new_ver, len(merged_rows), chunk["chunk_checksum"], chunk["data_json"], actor_email, now_iso),
            )
            conn.execute(
                "INSERT INTO dataset_versions (version_id, op_type, dataset_key, previous_snapshot_json, new_snapshot_json, created_by, created_at, status) VALUES (?, 'live_dates', 'launch_dates', ?, ?, ?, ?, 'active')",
                (new_ver, json.dumps(prev_ids), json.dumps([nid]), actor_email, now_iso),
            )
            conn.execute("UPDATE staging_batches SET status = 'activated', activated_by = ?, activated_at = ? WHERE batch_id = ?", (actor_email, now_iso, batch_id))
            self._log_audit_in_tx(conn, actor_email, "LIVE_DATES_ACTIVATED", batch_id, {"version_id": new_ver, "total_skus": len(merged_rows)})
            conn.execute("COMMIT")
            return {"success": True, "batch_id": batch_id, "version_id": new_ver, "total_skus": len(merged_rows)}
        except Exception:
            try:
                conn.execute("ROLLBACK")
            except Exception:
                pass
            raise
        finally:
            conn.close()

    # =========================================================================
    # TASK 8: SAFE RAW FILE DELETION (CHUNK-GROUP PROTECTION & RECOVERY CHECKPOINT)
    # =========================================================================
    def preview_raw_file_deletion(self, file_id):
        conn = self._connect()
        try:
            target = conn.execute("SELECT * FROM active_datasets WHERE id = ? AND status = 'active'", (file_id,)).fetchone()
            if not target:
                raise KeyError("Active file not found.")
            info = extract_chunk_group_info(target["name"])
            siblings = []
            if info["is_chunked"]:
                all_active = conn.execute("SELECT id, name, record_count, data_json FROM active_datasets WHERE status = 'active'").fetchall()
                for row in all_active:
                    if extract_chunk_group_info(row["name"])["base_name"] == info["base_name"]:
                        siblings.append(dict(row))
            else:
                siblings = [dict(target)]

            all_dates = []
            total_records = 0
            for s in siblings:
                sdata = json.loads(s["data_json"])
                total_records += len(sdata)
                for item in sdata:
                    p = parse_transaction_date_ist(item.get("parsedDate") or item.get("date"))
                    if p:
                        all_dates.append(p[4][:10])

            all_dates.sort()
            return {
                "file_id": file_id,
                "file_name": target["name"],
                "category": target["category"],
                "is_chunked_group": info["is_chunked"],
                "chunk_group_base_name": info["base_name"],
                "chunk_group_count": len(siblings),
                "chunk_group_ids": [s["id"] for s in siblings],
                "affected_records": total_records,
                "date_range": {"start": all_dates[0], "end": all_dates[-1]} if all_dates else None,
                "recoverable": True,
                "warning": (
                    f"This file is part of a {len(siblings)}-chunk upload group. Deleting all {len(siblings)} chunks together prevents partial dataset corruption."
                    if info["is_chunked"] and len(siblings) > 1
                    else "File will be moved to a recoverable checkpoint before removal from active views."
                ),
            }
        finally:
            conn.close()

    def execute_safe_raw_file_deletion(self, file_id, actor_email, delete_full_group=True):
        """
        Soft-delete file (or full chunk group) with a recoverable version checkpoint.
        Blocks partial chunk-group deletion unless explicitly rejected.
        """
        preview = self.preview_raw_file_deletion(file_id)
        if preview["is_chunked_group"] and preview["chunk_group_count"] > 1 and not delete_full_group:
            raise ValueError("Partial deletion of a multi-part chunk group is blocked to prevent data corruption.")

        ids_to_archive = preview["chunk_group_ids"] if delete_full_group else [file_id]
        now_iso = _utc_iso()
        ver_id = f"del_cp_{uuid.uuid4().hex[:10]}"
        conn = self._connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            for fid in ids_to_archive:
                conn.execute(
                    "UPDATE active_datasets SET status = 'deleted_recoverable', archived_at = ? WHERE id = ? AND status = 'active'",
                    (now_iso, fid),
                )
            conn.execute(
                "INSERT INTO dataset_versions (version_id, op_type, dataset_key, previous_snapshot_json, new_snapshot_json, created_by, created_at, status) VALUES (?, 'safe_delete', ?, ?, '[]', ?, ?, 'recoverable')",
                (ver_id, preview["chunk_group_base_name"], json.dumps(ids_to_archive), actor_email, now_iso),
            )
            self._log_audit_in_tx(
                conn,
                actor_email,
                "RAW_FILE_DELETED_SAFE",
                ver_id,
                {"file_name": preview["file_name"], "category": preview["category"], "archived_ids": ids_to_archive, "records": preview["affected_records"]},
            )
            conn.execute("COMMIT")
            return {"success": True, "checkpoint_id": ver_id, "deleted_ids": ids_to_archive, "recoverable": True}
        except Exception:
            try:
                conn.execute("ROLLBACK")
            except Exception:
                pass
            raise
        finally:
            conn.close()


_safe_ops_lock = threading.Lock()
_safe_ops_store = None


def get_safe_operations_store():
    global _safe_ops_store
    if _safe_ops_store is not None:
        return _safe_ops_store
    with _safe_ops_lock:
        if _safe_ops_store is not None:
            return _safe_ops_store
        default_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "dyno_safe_ops_local.db")
        db_path = os.environ.get("DYNO_SAFE_OPS_DB_PATH", default_path)
        from sync_reliability import get_sync_lease_store
        _safe_ops_store = SafeOperationsStore(db_path=db_path, sync_lease_store=get_sync_lease_store())
        return _safe_ops_store
