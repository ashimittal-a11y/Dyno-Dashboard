"""
Dyno Dashboard — DYNO 2.0 Phase 2A.4 Shared Finance Rules Store (Isolated Local SQLite WAL).

Provides centralized, versioned, conflict-safe storage for channel-specific financial
rules with:
- Effective month and calendar year scoping
- Immutable version history (previous_value, new_value, timestamp, actor)
- Explicit draft -> active promotion (no silent overwrites)
- One-click recoverable rollback to prior versions
- Optimistic concurrency conflict detection (RULE_EDIT_CONFLICT) when two authorized
  users edit the same rule concurrently
- Non-destructive browser-local (localStorage) rule comparison & migration preview

SECURITY & ISOLATION:
- Uses an isolated local SQLite WAL file (default: data/dyno_finance_rules_local.db,
  override via DYNO_FINANCE_RULES_DB_PATH). Never writes to production Supabase.
- Gated behind disabled-by-default feature flag DYNO_V2_SHARED_FINANCE_RULES=0.
"""

import copy
import json
import os
import sqlite3
import threading
import uuid
from datetime import datetime, timezone


VALID_CHANNELS = [
    "MYNTRA",
    "MYNTRA_SJIT",
    "MYNTRA_MNOW",
    "FLIPKART",
    "FIRSTCRY",
    "AMAZON",
    "AJIO",
    "D2C",
    "NYKAA",
]

VALID_RULE_MONTHS = [
    "April",
    "May",
    "June",
    "July",
    "August",
    "Sept",
    "September Onwards",
]

REQUIRED_RULE_FIELDS = ("marginApparel", "marginFootwear", "marketing", "logistics", "fixedFee")

# Exact mirror of factory defaults in src/finance/financeRulesStorage.js (Finance Sheet.xlsx)
DEFAULT_FINANCE_CHANNEL_RULES = {
    "MYNTRA": {
        "April": {"marginApparel": 0.15, "marginFootwear": 0.10, "marketing": "15% of Net Revenue", "logistics": 0.13, "fixedFee": 0.05},
        "May": {"marginApparel": 0.15, "marginFootwear": 0.10, "marketing": "15% of Net Revenue", "logistics": 0.13, "fixedFee": 0.05},
        "June": {"marginApparel": 0.15, "marginFootwear": 0.10, "marketing": "15% of Net Revenue", "logistics": 0.13, "fixedFee": 0.05},
        "July": {"marginApparel": 0.15, "marginFootwear": 0.10, "marketing": "15% of Net Revenue", "logistics": 0.13, "fixedFee": 0.05},
        "August": {"marginApparel": 0.15, "marginFootwear": 0.10, "marketing": "15% of Net Revenue", "logistics": 0.13, "fixedFee": 0.05},
        "Sept": {"marginApparel": 0.00, "marginFootwear": 0.00, "marketing": "18% of Net Revenue", "logistics": 0.13, "fixedFee": 0.05},
        "September Onwards": {"marginApparel": 0.00, "marginFootwear": 0.00, "marketing": "18% of Net Revenue", "logistics": 0.13, "fixedFee": 0.05},
    },
    "MYNTRA_SJIT": {
        "April": {"marginApparel": 0.15, "marginFootwear": 0.10, "marketing": "15% of Net Revenue", "logistics": 0.13, "fixedFee": 0.05},
        "May": {"marginApparel": 0.15, "marginFootwear": 0.10, "marketing": "15% of Net Revenue", "logistics": 0.13, "fixedFee": 0.05},
        "June": {"marginApparel": 0.15, "marginFootwear": 0.10, "marketing": "15% of Net Revenue", "logistics": 0.13, "fixedFee": 0.05},
        "July": {"marginApparel": 0.15, "marginFootwear": 0.10, "marketing": "15% of Net Revenue", "logistics": 0.13, "fixedFee": 0.05},
        "August": {"marginApparel": 0.15, "marginFootwear": 0.10, "marketing": "15% of Net Revenue", "logistics": 0.13, "fixedFee": 0.05},
        "Sept": {"marginApparel": 0.00, "marginFootwear": 0.00, "marketing": "18% of Net Revenue", "logistics": 0.13, "fixedFee": 0.05},
        "September Onwards": {"marginApparel": 0.00, "marginFootwear": 0.00, "marketing": "18% of Net Revenue", "logistics": 0.13, "fixedFee": 0.05},
    },
    "MYNTRA_MNOW": {
        "April": {"marginApparel": 0.15, "marginFootwear": 0.10, "marketing": "15% of Net Revenue", "logistics": 0.13, "fixedFee": 0.05},
        "May": {"marginApparel": 0.15, "marginFootwear": 0.10, "marketing": "15% of Net Revenue", "logistics": 0.13, "fixedFee": 0.05},
        "June": {"marginApparel": 0.15, "marginFootwear": 0.10, "marketing": "15% of Net Revenue", "logistics": 0.13, "fixedFee": 0.05},
        "July": {"marginApparel": 0.15, "marginFootwear": 0.10, "marketing": "15% of Net Revenue", "logistics": 0.13, "fixedFee": 0.05},
        "August": {"marginApparel": 0.15, "marginFootwear": 0.10, "marketing": "15% of Net Revenue", "logistics": 0.13, "fixedFee": 0.05},
        "Sept": {"marginApparel": 0.00, "marginFootwear": 0.00, "marketing": "18% of Net Revenue", "logistics": 0.13, "fixedFee": 0.05},
        "September Onwards": {"marginApparel": 0.00, "marginFootwear": 0.00, "marketing": "18% of Net Revenue", "logistics": 0.13, "fixedFee": 0.05},
    },
    "FLIPKART": {
        "April": {"marginApparel": "1% (below 999 = 0%), above 1000 = 16%", "marginFootwear": "1% (below 999 = 1%), above 1000 = 16%", "marketing": 0.12, "logistics": 0.04, "fixedFee": 0.12},
        "May": {"marginApparel": "1% (below 999 = 0%), above 1000 = 16%", "marginFootwear": "1% (below 999 = 1%), above 1000 = 16%", "marketing": 0.12, "logistics": 0.04, "fixedFee": 0.12},
        "June": {"marginApparel": "1% (below 999 = 0%), above 1000 = 16%", "marginFootwear": 0.01, "marketing": 0.12, "logistics": 0.04, "fixedFee": 0.12},
        "July": {"marginApparel": "1% (below 999 = 0%), above 1000 = 16%", "marginFootwear": 0.01, "marketing": 0.12, "logistics": 0.04, "fixedFee": 0.12},
        "August": {"marginApparel": "1% (below 999 = 0%), above 1000 = 16%", "marginFootwear": 0.01, "marketing": 0.12, "logistics": 0.04, "fixedFee": 0.12},
        "Sept": {"marginApparel": "1% (below 999 = 0%), above 1000 = 16%", "marginFootwear": 0.01, "marketing": 0.12, "logistics": 0.04, "fixedFee": 0.12},
        "September Onwards": {"marginApparel": "1% (below 999 = 0%), above 1000 = 16%", "marginFootwear": 0.068, "marketing": 0.12, "logistics": 0.04, "fixedFee": 0.05},
    },
    "FIRSTCRY": {
        m: {"marginApparel": 0.42, "marginFootwear": 0.42, "marketing": 0, "logistics": "0% (Included in Margin)", "fixedFee": "0% (Included in Margin)"}
        for m in VALID_RULE_MONTHS
    },
    "AMAZON": {
        "April": {"marginApparel": "0% (below 999 = 0%), above 1000 = 20%", "marginFootwear": "0% (below 999 = 0%), above 1000 = 13%", "marketing": 0.22, "logistics": "Rs 52", "fixedFee": "Rs 66"},
        "May": {"marginApparel": "0% (below 999 = 0%), above 1000 = 20%", "marginFootwear": "0% (below 999 = 0%), above 1000 = 13%", "marketing": 0.17, "logistics": "Rs 52", "fixedFee": "Rs 66"},
        "June": {"marginApparel": "0% (below 999 = 0%), above 1000 = 20%", "marginFootwear": "0% (below 999 = 0%), above 1000 = 13%", "marketing": 0.27, "logistics": "Rs 52", "fixedFee": "Rs 66"},
        "July": {"marginApparel": "0% (below 999 = 0%), above 1000 = 20%", "marginFootwear": "0% (below 999 = 0%), above 1000 = 13%", "marketing": 0.31, "logistics": "Rs 52", "fixedFee": "Rs 66"},
        "August": {"marginApparel": "0% (below 999 = 0%), above 1000 = 20%", "marginFootwear": "0% (below 999 = 0%), above 1000 = 13%", "marketing": 0.35, "logistics": "Rs 52", "fixedFee": "Rs 66"},
        "Sept": {"marginApparel": "0% (below 999 = 0%), above 1000 = 20%", "marginFootwear": "0% (below 999 = 0%), above 1000 = 13%", "marketing": 0.30, "logistics": "Rs 52", "fixedFee": "Rs 66"},
        "September Onwards": {"marginApparel": "0% (below 999 = 0%), above 1000 = 20%", "marginFootwear": "0% (below 999 = 0%), above 1000 = 13%", "marketing": 0.30, "logistics": "Rs 52", "fixedFee": "Rs 66"},
    },
    "AJIO": {
        m: {"marginApparel": 0.41, "marginFootwear": 0.41, "marketing": "0% (Included in Margin)", "logistics": "0% (Included in Margin)", "fixedFee": "0% (Included in Margin)"}
        for m in VALID_RULE_MONTHS
    },
    "D2C": {
        "April": {"marginApparel": 0.00, "marginFootwear": 0.00, "marketing": 0.529159, "logistics": "Rs. 100/Order", "fixedFee": 0},
        "May": {"marginApparel": 0.00, "marginFootwear": 0.00, "marketing": 0.554028, "logistics": "Rs. 100/Order", "fixedFee": 0},
        "June": {"marginApparel": 0.00, "marginFootwear": 0.00, "marketing": 0.497921, "logistics": "Rs. 100/Order", "fixedFee": 0},
        "July": {"marginApparel": 0.00, "marginFootwear": 0.00, "marketing": 0.470000, "logistics": "Rs. 100/Order", "fixedFee": 0},
        "August": {"marginApparel": 0.00, "marginFootwear": 0.00, "marketing": 0.460000, "logistics": "Rs. 100/Order", "fixedFee": 0},
        "Sept": {"marginApparel": 0.00, "marginFootwear": 0.00, "marketing": "-", "logistics": "Rs. 100/Order", "fixedFee": 0},
        "September Onwards": {"marginApparel": 0.00, "marginFootwear": 0.00, "marketing": "-", "logistics": "Rs. 100/Order", "fixedFee": 0},
    },
    "NYKAA": {
        m: {"marginApparel": 0.30, "marginFootwear": 0.30, "marketing": 0.03, "logistics": "0% (Included in Margin)", "fixedFee": "0% (Included in Margin)"}
        for m in VALID_RULE_MONTHS
    },
}


def _utc_iso():
    return datetime.now(timezone.utc).isoformat()


def _validate_rule_payload(rule_value):
    if not isinstance(rule_value, dict):
        raise ValueError("Rule value must be a JSON object.")
    missing = [f for f in REQUIRED_RULE_FIELDS if f not in rule_value]
    if missing:
        raise ValueError(f"Rule value missing required fields: {', '.join(missing)}.")
    cleaned = {}
    for f in REQUIRED_RULE_FIELDS:
        v = rule_value[f]
        if not isinstance(v, (int, float, str)):
            raise ValueError(f"Field '{f}' must be a number or string.")
        cleaned[f] = v
    return cleaned


class FinanceRulesStore:
    """Isolated SQLite WAL store for centralized, versioned finance channel rules."""

    def __init__(self, db_path):
        self.db_path = db_path
        os.makedirs(os.path.dirname(os.path.abspath(db_path)), exist_ok=True)
        self._init_schema()
        self._seed_defaults_if_empty()

    def _connect(self):
        conn = sqlite3.connect(self.db_path, timeout=30.0, isolation_level=None)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA foreign_keys=ON")
        return conn

    def _init_schema(self):
        conn = self._connect()
        try:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS finance_rules (
                    rule_id TEXT PRIMARY KEY,
                    channel_key TEXT NOT NULL,
                    effective_month TEXT NOT NULL,
                    effective_year INTEGER NOT NULL,
                    active_version_number INTEGER NOT NULL DEFAULT 1,
                    active_value_json TEXT NOT NULL,
                    updated_by TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    UNIQUE(channel_key, effective_month, effective_year)
                );

                CREATE TABLE IF NOT EXISTS finance_rule_versions (
                    version_id TEXT PRIMARY KEY,
                    rule_id TEXT NOT NULL,
                    channel_key TEXT NOT NULL,
                    effective_month TEXT NOT NULL,
                    effective_year INTEGER NOT NULL,
                    version_number INTEGER NOT NULL,
                    base_version_number INTEGER NOT NULL,
                    previous_value_json TEXT,
                    new_value_json TEXT NOT NULL,
                    status TEXT NOT NULL,
                    change_reason TEXT,
                    created_by TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    activated_by TEXT,
                    activated_at TEXT,
                    FOREIGN KEY(rule_id) REFERENCES finance_rules(rule_id)
                );

                CREATE TABLE IF NOT EXISTS finance_rule_audit (
                    event_id TEXT PRIMARY KEY,
                    rule_id TEXT NOT NULL,
                    version_id TEXT,
                    action TEXT NOT NULL,
                    actor_email TEXT NOT NULL,
                    details_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                """
            )
        finally:
            conn.close()

    def _seed_defaults_if_empty(self, effective_year=2026):
        conn = self._connect()
        try:
            cnt = conn.execute("SELECT COUNT(*) AS c FROM finance_rules").fetchone()["c"]
            if cnt > 0:
                return
            now = _utc_iso()
            conn.execute("BEGIN IMMEDIATE")
            for ch, months in DEFAULT_FINANCE_CHANNEL_RULES.items():
                for m, val in months.items():
                    rule_id = f"fr_{ch.lower()}_{m.lower().replace(' ', '_')}_{effective_year}"
                    ver_id = f"frv_{uuid.uuid4().hex[:12]}"
                    val_json = json.dumps(val, sort_keys=True)
                    conn.execute(
                        """
                        INSERT INTO finance_rules
                        (rule_id, channel_key, effective_month, effective_year, active_version_number, active_value_json, updated_by, updated_at)
                        VALUES (?, ?, ?, ?, 1, ?, 'system@seed', ?)
                        """,
                        (rule_id, ch, m, effective_year, val_json, now),
                    )
                    conn.execute(
                        """
                        INSERT INTO finance_rule_versions
                        (version_id, rule_id, channel_key, effective_month, effective_year, version_number, base_version_number,
                         previous_value_json, new_value_json, status, change_reason, created_by, created_at, activated_by, activated_at)
                        VALUES (?, ?, ?, ?, ?, 1, 0, NULL, ?, 'active', 'Initial factory seed from Finance Sheet.xlsx', 'system@seed', ?, 'system@seed', ?)
                        """,
                        (ver_id, rule_id, ch, m, effective_year, val_json, now, now),
                    )
            conn.execute("COMMIT")
        except Exception:
            try:
                conn.execute("ROLLBACK")
            except Exception:
                pass
            raise
        finally:
            conn.close()

    def list_active_rules(self, effective_year=2026, channel_key=None):
        conn = self._connect()
        try:
            if channel_key:
                rows = conn.execute(
                    "SELECT * FROM finance_rules WHERE effective_year = ? AND channel_key = ? ORDER BY channel_key, effective_month",
                    (int(effective_year), str(channel_key).upper()),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM finance_rules WHERE effective_year = ? ORDER BY channel_key, effective_month",
                    (int(effective_year),),
                ).fetchall()

            nested = {}
            records = []
            for r in rows:
                val = json.loads(r["active_value_json"])
                nested.setdefault(r["channel_key"], {})[r["effective_month"]] = val
                records.append({
                    "rule_id": r["rule_id"],
                    "channel_key": r["channel_key"],
                    "effective_month": r["effective_month"],
                    "effective_year": r["effective_year"],
                    "active_version_number": r["active_version_number"],
                    "value": val,
                    "updated_by": r["updated_by"],
                    "updated_at": r["updated_at"],
                })
            return {"effective_year": int(effective_year), "rules": nested, "records": records}
        finally:
            conn.close()

    def create_rule_draft(
        self,
        channel_key,
        effective_month,
        effective_year,
        new_value,
        expected_version_number,
        actor_email,
        change_reason="",
    ):
        """
        Stage a draft rule change WITHOUT activating it.
        Enforces optimistic concurrency conflict detection: if expected_version_number
        does not match the current active_version_number, raises RuntimeError('RULE_EDIT_CONFLICT: ...').
        """
        ch = str(channel_key or "").strip().upper()
        if ch not in VALID_CHANNELS:
            raise ValueError(f"Unsupported channel_key '{ch}'.")
        month = str(effective_month or "").strip()
        if month not in VALID_RULE_MONTHS:
            raise ValueError(f"Unsupported effective_month '{month}'.")
        yr = int(effective_year)
        cleaned = _validate_rule_payload(new_value)
        exp_ver = int(expected_version_number)
        now = _utc_iso()

        conn = self._connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            rule = conn.execute(
                "SELECT * FROM finance_rules WHERE channel_key = ? AND effective_month = ? AND effective_year = ?",
                (ch, month, yr),
            ).fetchone()
            if not rule:
                conn.execute("ROLLBACK")
                raise KeyError(f"Finance rule not found for {ch} / {month} / {yr}.")

            current_ver = int(rule["active_version_number"])
            if current_ver != exp_ver:
                conn.execute("ROLLBACK")
                raise RuntimeError(
                    f"RULE_EDIT_CONFLICT: Rule '{rule['rule_id']}' was modified by '{rule['updated_by']}' "
                    f"(expected version {exp_ver}, current active version {current_ver}). Reload latest rules before saving."
                )

            max_ver = conn.execute(
                "SELECT COALESCE(MAX(version_number), 0) AS mv FROM finance_rule_versions WHERE rule_id = ?",
                (rule["rule_id"],),
            ).fetchone()["mv"]
            next_ver = int(max_ver) + 1
            ver_id = f"frv_{uuid.uuid4().hex[:12]}"

            conn.execute(
                """
                INSERT INTO finance_rule_versions
                (version_id, rule_id, channel_key, effective_month, effective_year, version_number, base_version_number,
                 previous_value_json, new_value_json, status, change_reason, created_by, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)
                """,
                (
                    ver_id,
                    rule["rule_id"],
                    ch,
                    month,
                    yr,
                    next_ver,
                    current_ver,
                    rule["active_value_json"],
                    json.dumps(cleaned, sort_keys=True),
                    str(change_reason or "").strip(),
                    actor_email,
                    now,
                ),
            )
            conn.execute(
                "INSERT INTO finance_rule_audit (event_id, rule_id, version_id, action, actor_email, details_json, created_at) VALUES (?, ?, ?, 'DRAFT_CREATED', ?, ?, ?)",
                (
                    f"fra_{uuid.uuid4().hex[:10]}",
                    rule["rule_id"],
                    ver_id,
                    actor_email,
                    json.dumps({"base_version": current_ver, "draft_version": next_ver, "reason": change_reason}),
                    now,
                ),
            )
            conn.execute("COMMIT")
            return {
                "version_id": ver_id,
                "rule_id": rule["rule_id"],
                "channel_key": ch,
                "effective_month": month,
                "effective_year": yr,
                "base_version_number": current_ver,
                "version_number": next_ver,
                "previous_value": json.loads(rule["active_value_json"]),
                "new_value": cleaned,
                "status": "draft",
                "created_by": actor_email,
                "created_at": now,
            }
        except Exception:
            try:
                conn.execute("ROLLBACK")
            except Exception:
                pass
            raise
        finally:
            conn.close()

    def activate_rule_version(self, rule_id, version_id, actor_email):
        """
        Explicitly activate a draft rule version in a single atomic transaction.
        Re-checks optimistic concurrency (base_version_number == current active_version_number)
        so two concurrent drafts cannot silently overwrite each other.
        """
        now = _utc_iso()
        conn = self._connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            rule = conn.execute("SELECT * FROM finance_rules WHERE rule_id = ?", (rule_id,)).fetchone()
            if not rule:
                conn.execute("ROLLBACK")
                raise KeyError("Finance rule not found.")
            ver = conn.execute(
                "SELECT * FROM finance_rule_versions WHERE version_id = ? AND rule_id = ?",
                (version_id, rule_id),
            ).fetchone()
            if not ver:
                conn.execute("ROLLBACK")
                raise KeyError("Draft rule version not found.")
            if ver["status"] != "draft":
                conn.execute("ROLLBACK")
                raise ValueError(f"Version cannot be activated from status '{ver['status']}'.")

            if int(ver["base_version_number"]) != int(rule["active_version_number"]):
                conn.execute("ROLLBACK")
                raise RuntimeError(
                    f"RULE_EDIT_CONFLICT: Another user ('{rule['updated_by']}') activated version {rule['active_version_number']} "
                    f"after this draft was created from version {ver['base_version_number']}."
                )

            conn.execute(
                "UPDATE finance_rule_versions SET status = 'superseded' WHERE rule_id = ? AND status = 'active'",
                (rule_id,),
            )
            conn.execute(
                "UPDATE finance_rule_versions SET status = 'active', activated_by = ?, activated_at = ? WHERE version_id = ?",
                (actor_email, now, version_id),
            )
            conn.execute(
                "UPDATE finance_rules SET active_version_number = ?, active_value_json = ?, updated_by = ?, updated_at = ? WHERE rule_id = ?",
                (ver["version_number"], ver["new_value_json"], actor_email, now, rule_id),
            )
            conn.execute(
                "INSERT INTO finance_rule_audit (event_id, rule_id, version_id, action, actor_email, details_json, created_at) VALUES (?, ?, ?, 'VERSION_ACTIVATED', ?, ?, ?)",
                (
                    f"fra_{uuid.uuid4().hex[:10]}",
                    rule_id,
                    version_id,
                    actor_email,
                    json.dumps({"from_version": rule["active_version_number"], "to_version": ver["version_number"]}),
                    now,
                ),
            )
            conn.execute("COMMIT")
            return {
                "success": True,
                "rule_id": rule_id,
                "version_id": version_id,
                "active_version_number": ver["version_number"],
                "previous_value": json.loads(rule["active_value_json"]),
                "new_value": json.loads(ver["new_value_json"]),
                "activated_by": actor_email,
                "activated_at": now,
            }
        except Exception:
            try:
                conn.execute("ROLLBACK")
            except Exception:
                pass
            raise
        finally:
            conn.close()

    def rollback_rule_version(self, rule_id, target_version_number, actor_email, reason="Manual rollback"):
        """Restore a prior recoverable version cleanly as a new active version (preserving full history)."""
        now = _utc_iso()
        conn = self._connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            rule = conn.execute("SELECT * FROM finance_rules WHERE rule_id = ?", (rule_id,)).fetchone()
            if not rule:
                conn.execute("ROLLBACK")
                raise KeyError("Finance rule not found.")
            target = conn.execute(
                "SELECT * FROM finance_rule_versions WHERE rule_id = ? AND version_number = ?",
                (rule_id, int(target_version_number)),
            ).fetchone()
            if not target:
                conn.execute("ROLLBACK")
                raise KeyError(f"Target version {target_version_number} not found for rule '{rule_id}'.")

            max_ver = conn.execute(
                "SELECT COALESCE(MAX(version_number), 0) AS mv FROM finance_rule_versions WHERE rule_id = ?",
                (rule_id,),
            ).fetchone()["mv"]
            new_ver_num = int(max_ver) + 1
            new_ver_id = f"frv_{uuid.uuid4().hex[:12]}"

            conn.execute(
                "UPDATE finance_rule_versions SET status = 'rolled_back' WHERE rule_id = ? AND status = 'active'",
                (rule_id,),
            )
            conn.execute(
                """
                INSERT INTO finance_rule_versions
                (version_id, rule_id, channel_key, effective_month, effective_year, version_number, base_version_number,
                 previous_value_json, new_value_json, status, change_reason, created_by, created_at, activated_by, activated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)
                """,
                (
                    new_ver_id,
                    rule_id,
                    rule["channel_key"],
                    rule["effective_month"],
                    rule["effective_year"],
                    new_ver_num,
                    rule["active_version_number"],
                    rule["active_value_json"],
                    target["new_value_json"],
                    f"Rollback to v{target_version_number}: {reason}",
                    actor_email,
                    now,
                    actor_email,
                    now,
                ),
            )
            conn.execute(
                "UPDATE finance_rules SET active_version_number = ?, active_value_json = ?, updated_by = ?, updated_at = ? WHERE rule_id = ?",
                (new_ver_num, target["new_value_json"], actor_email, now, rule_id),
            )
            conn.execute(
                "INSERT INTO finance_rule_audit (event_id, rule_id, version_id, action, actor_email, details_json, created_at) VALUES (?, ?, ?, 'VERSION_ROLLED_BACK', ?, ?, ?)",
                (
                    f"fra_{uuid.uuid4().hex[:10]}",
                    rule_id,
                    new_ver_id,
                    actor_email,
                    json.dumps({"restored_from_version": int(target_version_number), "new_active_version": new_ver_num}),
                    now,
                ),
            )
            conn.execute("COMMIT")
            return {
                "success": True,
                "rule_id": rule_id,
                "restored_from_version": int(target_version_number),
                "new_active_version_number": new_ver_num,
                "restored_value": json.loads(target["new_value_json"]),
                "actor_email": actor_email,
                "rolled_back_at": now,
            }
        except Exception:
            try:
                conn.execute("ROLLBACK")
            except Exception:
                pass
            raise
        finally:
            conn.close()

    def get_rule_history(self, rule_id=None, limit=100):
        conn = self._connect()
        try:
            if rule_id:
                rows = conn.execute(
                    "SELECT * FROM finance_rule_versions WHERE rule_id = ? ORDER BY version_number DESC LIMIT ?",
                    (rule_id, int(limit)),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM finance_rule_versions ORDER BY created_at DESC LIMIT ?",
                    (int(limit),),
                ).fetchall()
            out = []
            for r in rows:
                out.append({
                    "version_id": r["version_id"],
                    "rule_id": r["rule_id"],
                    "channel_key": r["channel_key"],
                    "effective_month": r["effective_month"],
                    "effective_year": r["effective_year"],
                    "version_number": r["version_number"],
                    "base_version_number": r["base_version_number"],
                    "previous_value": json.loads(r["previous_value_json"]) if r["previous_value_json"] else None,
                    "new_value": json.loads(r["new_value_json"]),
                    "status": r["status"],
                    "change_reason": r["change_reason"],
                    "created_by": r["created_by"],
                    "created_at": r["created_at"],
                    "activated_by": r["activated_by"],
                    "activated_at": r["activated_at"],
                })
            return out
        finally:
            conn.close()

    def compare_local_rules(self, local_rules, effective_year=2026):
        """
        Non-destructive migration preview comparing a browser's localStorage finance rules
        against the central database WITHOUT writing, overwriting, or deleting anything.
        """
        if not isinstance(local_rules, dict):
            raise ValueError("local_rules must be a channel -> month -> rule dictionary.")

        central = self.list_active_rules(effective_year=effective_year)["rules"]
        identical_count = 0
        conflicts = []
        local_only = []
        central_only = []

        all_channels = sorted(set(central.keys()) | set(local_rules.keys()))
        for ch in all_channels:
            c_months = central.get(ch) or {}
            l_months = local_rules.get(ch) or {}
            all_months = sorted(set(c_months.keys()) | set(l_months.keys()))
            for m in all_months:
                c_val = c_months.get(m)
                l_val = l_months.get(m)
                if c_val is not None and l_val is None:
                    central_only.append({"channel_key": ch, "effective_month": m, "central_value": c_val})
                elif c_val is None and l_val is not None:
                    local_only.append({"channel_key": ch, "effective_month": m, "local_value": l_val})
                else:
                    field_diffs = []
                    for field in REQUIRED_RULE_FIELDS:
                        if c_val.get(field) != l_val.get(field):
                            field_diffs.append({
                                "field": field,
                                "central_value": c_val.get(field),
                                "local_value": l_val.get(field),
                            })
                    if field_diffs:
                        conflicts.append({
                            "channel_key": ch,
                            "effective_month": m,
                            "effective_year": int(effective_year),
                            "central_value": c_val,
                            "local_value": l_val,
                            "field_diffs": field_diffs,
                        })
                    else:
                        identical_count += 1

        return {
            "effective_year": int(effective_year),
            "read_only_preview": True,
            "auto_migrated": False,
            "identical_rules_count": identical_count,
            "conflict_count": len(conflicts),
            "local_only_count": len(local_only),
            "central_only_count": len(central_only),
            "conflicts": conflicts,
            "local_only": local_only,
            "central_only": central_only,
        }


_finance_rules_lock = threading.Lock()
_finance_rules_store = None


def get_finance_rules_store():
    global _finance_rules_store
    if _finance_rules_store is not None:
        return _finance_rules_store
    with _finance_rules_lock:
        if _finance_rules_store is None:
            default_path = os.path.join(
                os.path.dirname(os.path.abspath(__file__)),
                "data",
                "dyno_finance_rules_local.db",
            )
            db_path = os.environ.get("DYNO_FINANCE_RULES_DB_PATH", default_path)
            _finance_rules_store = FinanceRulesStore(db_path=db_path)
    return _finance_rules_store
