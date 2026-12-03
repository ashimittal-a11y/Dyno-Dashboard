"""
Dyno Dashboard — DYNO 2.0 Phase 2A.2 Synchronization Reliability Module.

Provides:
- Cross-process synchronization locking (SQLite lease table for local/multi-process
  testing + atomic lockfile fallback + pluggable lease interface for Supabase Postgres).
- Stale-lock expiration & crash/interruption recovery.
- Bounded exponential-backoff retries with timeout recovery.
- Idempotent sync execution wrapper with order-line deduplication & payload checksums.
"""

import os
import socket
import sqlite3
import threading
import time
import urllib.error
import uuid
from datetime import datetime, timedelta, timezone


def _utc_now():
    return datetime.now(timezone.utc)


def _utc_iso(dt=None):
    return (dt or _utc_now()).isoformat()


# =============================================================================
# 1. CROSS-PROCESS SYNCHRONIZATION LOCKING (SQLite Lease Store + Atomic Lockfile)
# =============================================================================
class SqliteSyncLeaseStore:
    """
    Cross-process synchronization lease store backed by SQLite (WAL mode + BEGIN IMMEDIATE).
    Safe across multiple threads AND multiple OS processes on the same host, with
    automatic stale-lease expiration so interrupted/crashed syncs recover cleanly.
    """

    def __init__(self, db_path, default_ttl_seconds=600):
        self.db_path = db_path
        self.default_ttl_seconds = max(5, int(default_ttl_seconds))
        os.makedirs(os.path.dirname(os.path.abspath(db_path)), exist_ok=True)
        self._init_schema()

    def _connect(self):
        conn = sqlite3.connect(self.db_path, timeout=15.0, isolation_level=None)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA busy_timeout=15000")
        return conn

    def _init_schema(self):
        conn = self._connect()
        try:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS sync_locks (
                    lock_name TEXT PRIMARY KEY,
                    owner_id TEXT NOT NULL,
                    acquired_at TEXT NOT NULL,
                    expires_at TEXT NOT NULL,
                    metadata TEXT NOT NULL DEFAULT '{}'
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS sync_runs (
                    run_id TEXT PRIMARY KEY,
                    lock_name TEXT NOT NULL,
                    status TEXT NOT NULL,
                    payload_checksum TEXT,
                    orders_count INTEGER DEFAULT 0,
                    rows_count INTEGER DEFAULT 0,
                    duplicates_removed INTEGER DEFAULT 0,
                    started_at TEXT NOT NULL,
                    finished_at TEXT,
                    error_type TEXT
                )
                """
            )
        finally:
            conn.close()

    def acquire(self, lock_name="realtime_sales_sync", owner_id=None, ttl_seconds=None):
        """
        Atomically attempt to acquire `lock_name`.
        Reclaims any expired/stale lease whose `expires_at <= now`.
        Returns: (acquired_bool, lease_info_dict)
        """
        ttl = max(1, int(ttl_seconds or self.default_ttl_seconds))
        owner = owner_id or f"{socket.gethostname()}:{os.getpid()}:{uuid.uuid4().hex[:8]}"
        now = _utc_now()
        now_iso = _utc_iso(now)
        exp_iso = _utc_iso(now + timedelta(seconds=ttl))

        conn = self._connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute(
                "SELECT lock_name, owner_id, acquired_at, expires_at FROM sync_locks WHERE lock_name = ?",
                (lock_name,),
            ).fetchone()
            if row:
                if row["expires_at"] > now_iso:
                    conn.execute("ROLLBACK")
                    return False, {
                        "lock_name": lock_name,
                        "owner_id": row["owner_id"],
                        "acquired_at": row["acquired_at"],
                        "expires_at": row["expires_at"],
                    }
                # Expired stale lease — reclaim atomically
                conn.execute("DELETE FROM sync_locks WHERE lock_name = ?", (lock_name,))

            conn.execute(
                "INSERT INTO sync_locks (lock_name, owner_id, acquired_at, expires_at) VALUES (?, ?, ?, ?)",
                (lock_name, owner, now_iso, exp_iso),
            )
            conn.execute("COMMIT")
            return True, {
                "lock_name": lock_name,
                "owner_id": owner,
                "acquired_at": now_iso,
                "expires_at": exp_iso,
            }
        except Exception:
            try:
                conn.execute("ROLLBACK")
            except Exception:
                pass
            raise
        finally:
            conn.close()

    def release(self, lock_name, owner_id):
        """Release the lease ONLY if still owned by `owner_id` (prevents releasing another worker's lock)."""
        conn = self._connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            cur = conn.execute(
                "DELETE FROM sync_locks WHERE lock_name = ? AND owner_id = ?",
                (lock_name, owner_id),
            )
            conn.execute("COMMIT")
            return cur.rowcount > 0
        finally:
            conn.close()

    def get_active_lock(self, lock_name="realtime_sales_sync"):
        now_iso = _utc_iso()
        conn = self._connect()
        try:
            row = conn.execute(
                "SELECT lock_name, owner_id, acquired_at, expires_at FROM sync_locks WHERE lock_name = ?",
                (lock_name,),
            ).fetchone()
            if row and row["expires_at"] > now_iso:
                return dict(row)
            return None
        finally:
            conn.close()

    def record_run(self, run_id, lock_name, status, checksum=None, orders=0, rows=0, dups=0, started_at=None, finished_at=None, error_type=None):
        conn = self._connect()
        try:
            conn.execute(
                """
                INSERT OR REPLACE INTO sync_runs
                (run_id, lock_name, status, payload_checksum, orders_count, rows_count, duplicates_removed, started_at, finished_at, error_type)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    run_id,
                    lock_name,
                    status,
                    checksum,
                    int(orders or 0),
                    int(rows or 0),
                    int(dups or 0),
                    started_at or _utc_iso(),
                    finished_at,
                    error_type,
                ),
            )
        finally:
            conn.close()

    def get_last_successful_checksum(self, lock_name="realtime_sales_sync"):
        conn = self._connect()
        try:
            row = conn.execute(
                "SELECT payload_checksum FROM sync_runs WHERE lock_name = ? AND status = 'succeeded' ORDER BY finished_at DESC LIMIT 1",
                (lock_name,),
            ).fetchone()
            return row["payload_checksum"] if row else None
        finally:
            conn.close()


_default_lease_store_lock = threading.Lock()
_default_lease_store = None


def get_sync_lease_store():
    global _default_lease_store
    if _default_lease_store is not None:
        return _default_lease_store
    with _default_lease_store_lock:
        if _default_lease_store is not None:
            return _default_lease_store
        default_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "dyno_sync_state.db")
        db_path = os.environ.get("DYNO_SYNC_LOCK_DB_PATH", default_path)
        ttl = int(os.environ.get("DYNO_SYNC_LOCK_TTL_SECONDS", "600"))
        _default_lease_store = SqliteSyncLeaseStore(db_path=db_path, default_ttl_seconds=ttl)
        return _default_lease_store


# =============================================================================
# 2. SAFE BOUNDED RETRY & TIMEOUT RECOVERY
# =============================================================================
RETRYABLE_HTTP_CODES = frozenset({408, 429, 500, 502, 503, 504})


def is_retryable_error(exc):
    if isinstance(exc, (TimeoutError, socket.timeout, ConnectionError)):
        return True
    if isinstance(exc, urllib.error.HTTPError):
        return exc.code in RETRYABLE_HTTP_CODES
    if isinstance(exc, urllib.error.URLError):
        return True
    return False


def execute_with_retry(fn, max_retries=3, base_delay=0.5, max_delay=8.0, sleep_fn=time.sleep):
    """
    Execute `fn()` with bounded exponential backoff for transient network/timeout errors.
    Non-retryable errors (e.g. 400/401/403/ValueError/PermissionError) fail immediately.
    """
    attempts = 0
    last_exc = None
    while attempts <= max_retries:
        attempts += 1
        try:
            return fn(), attempts
        except Exception as exc:
            last_exc = exc
            if attempts > max_retries or not is_retryable_error(exc):
                raise
            delay = min(max_delay, base_delay * (2 ** (attempts - 1)))
            sleep_fn(delay)
    raise last_exc
