"""
Dyno Dashboard — DYNO 2.0 Master Prompt 2 Intelligence Metadata Store (Isolated SQLite WAL).

Stores DYNO RADAR / DYNO ACTIONS / DYNO AI operational metadata strictly SEPARATELY
from core operational sales/finance/inventory data:
- intelligence_actions (advisory decision queue, deduplicated by source_alert_id)
- intelligence_action_history (immutable workflow audit trail & resolution comments)
- intelligence_ai_audit (safe read-only AI query audit log)

STRICT RULES:
- Strictly advisory: NEVER executes automatic POs, price edits, emails, or target changes.
- Uses isolated local SQLite WAL file (DYNO_INTELLIGENCE_DB_PATH).
"""

import json
import os
import sqlite3
import threading
import uuid
from datetime import datetime, timezone

VALID_DEPARTMENTS = ("E-commerce", "Merchandising", "Finance", "Marketing", "Operations")
VALID_PRIORITIES = ("P1 - Critical", "P2 - High", "P3 - Opportunity")
VALID_ACTION_STATUSES = ("Open", "Acknowledged", "In Progress", "Resolved", "Dismissed")


def _utc_iso():
    return datetime.now(timezone.utc).isoformat()


class DynoIntelligenceStore:
    def __init__(self, db_path):
        self.db_path = db_path
        os.makedirs(os.path.dirname(os.path.abspath(db_path)), exist_ok=True)
        self._init_schema()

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
                CREATE TABLE IF NOT EXISTS intelligence_actions (
                    action_id TEXT PRIMARY KEY,
                    source_alert_id TEXT NOT NULL UNIQUE,
                    title TEXT NOT NULL,
                    department TEXT NOT NULL,
                    priority TEXT NOT NULL,
                    source_section TEXT NOT NULL,
                    supporting_metrics_json TEXT NOT NULL,
                    reason TEXT NOT NULL,
                    expected_benefit TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'Open',
                    assigned_to TEXT,
                    before_metric TEXT,
                    after_metric TEXT,
                    created_by TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS intelligence_action_history (
                    event_id TEXT PRIMARY KEY,
                    action_id TEXT NOT NULL,
                    previous_status TEXT,
                    new_status TEXT NOT NULL,
                    assigned_to TEXT,
                    comment TEXT,
                    actor_email TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY(action_id) REFERENCES intelligence_actions(action_id)
                );

                CREATE TABLE IF NOT EXISTS intelligence_ai_audit (
                    query_id TEXT PRIMARY KEY,
                    actor_email TEXT NOT NULL,
                    actor_role TEXT NOT NULL,
                    question_text TEXT NOT NULL,
                    intent TEXT NOT NULL,
                    blocked_reason TEXT,
                    created_at TEXT NOT NULL
                );
                """
            )
        finally:
            conn.close()

    def sync_advisory_actions(self, actions, actor_email):
        """Idempotently upsert advisory actions by source_alert_id without duplicating existing items."""
        if not isinstance(actions, list):
            raise ValueError("actions must be a list.")
        now = _utc_iso()
        created = 0
        skipped_existing = 0
        conn = self._connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            for a in actions:
                src_id = str(a.get("sourceAlertId") or a.get("source_alert_id") or "").strip()
                if not src_id:
                    continue
                exists = conn.execute(
                    "SELECT action_id FROM intelligence_actions WHERE source_alert_id = ?",
                    (src_id,),
                ).fetchone()
                if exists:
                    skipped_existing += 1
                    continue
                dept = str(a.get("department") or "Operations").strip()
                if dept not in VALID_DEPARTMENTS:
                    dept = "Operations"
                prio = str(a.get("priority") or "P2 - High").strip()
                if prio not in VALID_PRIORITIES:
                    prio = "P2 - High"
                action_id = f"act_{uuid.uuid4().hex[:12]}"
                conn.execute(
                    """
                    INSERT INTO intelligence_actions
                    (action_id, source_alert_id, title, department, priority, source_section,
                     supporting_metrics_json, reason, expected_benefit, status, before_metric,
                     created_by, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Open', ?, ?, ?, ?)
                    """,
                    (
                        action_id,
                        src_id,
                        str(a.get("title") or "Advisory Recommendation").strip(),
                        dept,
                        prio,
                        str(a.get("sourceSection") or a.get("source_section") or "dashboard").strip(),
                        json.dumps(a.get("supportingMetrics") or {}),
                        str(a.get("reason") or "").strip(),
                        str(a.get("expectedBenefit") or "").strip(),
                        str(a.get("beforeMetric") or "").strip(),
                        actor_email,
                        now,
                        now,
                    ),
                )
                conn.execute(
                    "INSERT INTO intelligence_action_history (event_id, action_id, previous_status, new_status, comment, actor_email, created_at) VALUES (?, ?, NULL, 'Open', 'Advisory action created from verified Dyno Radar alert', ?, ?)",
                    (f"ev_{uuid.uuid4().hex[:10]}", action_id, actor_email, now),
                )
                created += 1
            conn.execute("COMMIT")
            return {"success": True, "created": created, "skipped_existing": skipped_existing}
        except Exception:
            try:
                conn.execute("ROLLBACK")
            except Exception:
                pass
            raise
        finally:
            conn.close()

    def list_actions(self, allowed_sections=None, department=None, status=None):
        conn = self._connect()
        try:
            rows = conn.execute("SELECT * FROM intelligence_actions ORDER BY priority ASC, created_at DESC").fetchall()
            allowed_set = set(s.lower() for s in allowed_sections) if allowed_sections is not None else None
            out = []
            for r in rows:
                if allowed_set is not None and r["source_section"].lower() not in allowed_set:
                    continue
                if department and department != "All" and r["department"] != department:
                    continue
                if status and status != "All" and r["status"] != status:
                    continue
                d = dict(r)
                d["supporting_metrics"] = json.loads(d.pop("supporting_metrics_json") or "{}")
                out.append(d)
            return out
        finally:
            conn.close()

    def update_action_status(
        self,
        action_id,
        new_status,
        actor_email,
        comment="",
        assigned_to=None,
        after_metric=None,
        expected_version=None,
    ):
        if new_status not in VALID_ACTION_STATUSES:
            raise ValueError(f"Invalid status '{new_status}'. Allowed: {', '.join(VALID_ACTION_STATUSES)}.")
        now = _utc_iso()
        conn = self._connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute("SELECT * FROM intelligence_actions WHERE action_id = ?", (action_id,)).fetchone()
            if not row:
                conn.execute("ROLLBACK")
                raise KeyError("Action not found.")
            row_dict = dict(row)
            # Optimistic concurrency guard using updated_at / version token when supplied
            current_ver = int(row_dict.get("version") or 1)
            if expected_version is not None and int(expected_version) != current_ver:
                conn.execute("ROLLBACK")
                raise StaleUpdateConflictError(
                    f"Stale update rejected for {action_id}: expected version {expected_version}, current is {current_ver}."
                )
            prev_status = row_dict["status"]
            next_assignee = assigned_to if assigned_to is not None else row_dict["assigned_to"]
            next_after = after_metric if after_metric is not None else row_dict["after_metric"]
            next_ver = current_ver + 1
            try:
                conn.execute(
                    "UPDATE intelligence_actions SET status = ?, assigned_to = ?, after_metric = ?, version = ?, updated_at = ? WHERE action_id = ?",
                    (new_status, next_assignee, next_after, next_ver, now, action_id),
                )
            except sqlite3.OperationalError:
                conn.execute("ALTER TABLE intelligence_actions ADD COLUMN version INTEGER NOT NULL DEFAULT 1")
                conn.execute(
                    "UPDATE intelligence_actions SET status = ?, assigned_to = ?, after_metric = ?, version = ?, updated_at = ? WHERE action_id = ?",
                    (new_status, next_assignee, next_after, next_ver, now, action_id),
                )
            conn.execute(
                "INSERT INTO intelligence_action_history (event_id, action_id, previous_status, new_status, assigned_to, comment, actor_email, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (f"ev_{uuid.uuid4().hex[:10]}", action_id, prev_status, new_status, next_assignee, str(comment or "").strip(), actor_email, now),
            )
            conn.execute("COMMIT")
            return {
                "success": True,
                "action_id": action_id,
                "previous_status": prev_status,
                "new_status": new_status,
                "assigned_to": next_assignee,
                "after_metric": next_after,
                "version": next_ver,
                "updated_at": now,
            }
        except Exception:
            try:
                conn.execute("ROLLBACK")
            except Exception:
                pass
            raise
        finally:
            conn.close()

    def get_action_history(self, action_id):
        conn = self._connect()
        try:
            rows = conn.execute(
                "SELECT * FROM intelligence_action_history WHERE action_id = ? ORDER BY created_at DESC",
                (action_id,),
            ).fetchall()
            return [dict(r) for r in rows]
        finally:
            conn.close()

    def log_ai_query(self, actor_email, actor_role, question_text, intent, blocked_reason=None):
        now = _utc_iso()
        qid = f"aiq_{uuid.uuid4().hex[:12]}"
        conn = self._connect()
        try:
            conn.execute(
                "INSERT INTO intelligence_ai_audit (query_id, actor_email, actor_role, question_text, intent, blocked_reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (qid, actor_email, actor_role, str(question_text)[:500], intent, blocked_reason, now),
            )
            return qid
        finally:
            conn.close()


class StaleUpdateConflictError(RuntimeError):
    """Raised when an optimistic concurrency check detects a stale update."""


class PostgresIntelligenceStore:
    """
    Production-compatible PostgreSQL adapter for Smart Intelligence metadata
    (Migration 006: intelligence_actions, intelligence_action_history,
    intelligence_alerts, intelligence_alert_history, intelligence_ai_audit).

    Enforces isolation guard when DYNO_ISOLATED_MODE=1 unless an explicit test
    connection factory is injected.
    """

    backend_type = "postgres"

    def __init__(self, dsn=None, conn_factory=None):
        self.dsn = dsn or os.environ.get("DATABASE_URL", "")
        self._conn_factory = conn_factory

    def _connect(self):
        if self._conn_factory is not None:
            return self._conn_factory()
        if os.environ.get("DYNO_ISOLATED_MODE", "0") == "1":
            raise RuntimeError(
                "ISOLATED_MODE_BLOCK: PostgresIntelligenceStore cannot connect to external PostgreSQL when DYNO_ISOLATED_MODE=1."
            )
        if not self.dsn:
            raise RuntimeError("DATABASE_URL is required for PostgresIntelligenceStore.")
        import psycopg2
        from postgres_adapters import resolve_pg_ssl_kwargs
        return psycopg2.connect(self.dsn, **resolve_pg_ssl_kwargs())

    def update_action_status(
        self,
        action_id,
        new_status,
        actor_email,
        comment="",
        assigned_to=None,
        after_metric=None,
        expected_version=None,
        actor_role="editor",
    ):
        if new_status not in VALID_ACTION_STATUSES:
            raise ValueError(f"Invalid status '{new_status}'.")
        conn = self._connect()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT ok, conflict, current_version, previous_status, new_status "
                    "FROM public.dyno_v2_update_intelligence_action_status(%s, %s, %s, %s, %s, %s)",
                    (action_id, new_status, actor_email, actor_role, str(comment or "").strip(), expected_version),
                )
                row = cur.fetchone()
            if not row:
                conn.rollback()
                raise KeyError("Action not found.")
            ok, conflict, curr_ver, prev_status, next_status = row
            if conflict:
                conn.rollback()
                raise StaleUpdateConflictError(
                    f"Stale update conflict on {action_id}: current version is {curr_ver}."
                )
            if not ok:
                conn.rollback()
                raise KeyError("Action not found.")
            conn.commit()
            return {
                "success": True,
                "action_id": action_id,
                "previous_status": prev_status,
                "new_status": next_status,
                "version": curr_ver,
                "backend": "postgres",
            }
        except Exception:
            try:
                conn.rollback()
            except Exception:
                pass
            raise
        finally:
            conn.close()

    def log_ai_query(self, actor_email, actor_role, question_text, intent, blocked_reason=None, permitted_sections=None):
        conn = self._connect()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "INSERT INTO public.intelligence_ai_audit "
                    "(actor_email, actor_role, intent, status, engine_mode, query_preview, permitted_sections) "
                    "VALUES (%s, %s, %s, %s, %s, %s, %s) RETURNING id",
                    (
                        actor_email,
                        actor_role,
                        str(intent or "unknown"),
                        "blocked" if blocked_reason else "answered",
                        "deterministic_local",
                        str(question_text or "")[:160],
                        list(permitted_sections or []),
                    ),
                )
                row = cur.fetchone()
            conn.commit()
            return row[0] if row else None
        except Exception:
            try:
                conn.rollback()
            except Exception:
                pass
            raise
        finally:
            conn.close()


def resolve_intelligence_backend_mode():
    """Determines whether PostgreSQL or isolated local SQLite is selected."""
    if os.environ.get("DYNO_ISOLATED_MODE", "0") == "1":
        return "sqlite"
    auth_mode = os.environ.get("DYNO_AUTH_STORE", "sqlite").strip().lower()
    intel_mode = os.environ.get("DYNO_INTELLIGENCE_STORE", auth_mode).strip().lower()
    if intel_mode in ("postgres", "postgresql", "supabase") and os.environ.get("DATABASE_URL"):
        return "postgres"
    return "sqlite"


_intel_lock = threading.Lock()
_intel_store = None


def get_intelligence_store():
    global _intel_store
    if _intel_store is not None:
        return _intel_store
    with _intel_lock:
        if _intel_store is None:
            mode = resolve_intelligence_backend_mode()
            if mode == "postgres":
                _intel_store = PostgresIntelligenceStore()
            else:
                default_path = os.path.join(
                    os.path.dirname(os.path.abspath(__file__)),
                    "data",
                    "dyno_intelligence_local.db",
                )
                _intel_store = DynoIntelligenceStore(db_path=os.environ.get("DYNO_INTELLIGENCE_DB_PATH", default_path))
    return _intel_store
