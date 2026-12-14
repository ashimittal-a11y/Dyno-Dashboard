"""
Dyno Dashboard — DYNO 2.0 Stage 2 PostgreSQL-Compatible Adapters.

Provides drop-in PostgreSQL/Supabase adapters aligned with migration proposals
003, 004, and 005 for:
- Distributed synchronization locking (PostgresSyncLeaseAdapter)
- Atomic reconciliation, staged inventory, safe live dates & recoverable raw-file
  deletion (PostgresSafeOperationsAdapter)
- Version-controlled shared finance rules (PostgresFinanceRulesAdapter)

SAFETY & ISOLATION:
- Blocks ALL writes when DYNO_ISOLATED_MODE=1 or DYNO_ALLOW_PROD_WRITES=0 unless
  an explicit in-memory test connection factory is injected for isolated unit tests.
- Uses strictly parameterized SQL queries (zero string interpolation of user input).
- Never logs connection strings, DSNs, or credentials.
"""

import json
import os
import tempfile
import uuid
from datetime import datetime, timezone
from pathlib import Path

try:
    import psycopg2
    import psycopg2.extras
except ImportError:  # pragma: no cover
    psycopg2 = None

_CACHED_CA_FILE = None


def resolve_pg_ssl_kwargs():
    """
    Build strict PostgreSQL TLS connection kwargs:
    - If DYNO_PG_SSLROOTCERT (file path), DYNO_PG_SSLROOTCERT_PEM (inline PEM env var
      for Railway), or certs/supabase-ca.crt exists -> enforces sslmode='verify-full'
      with certificate chain AND hostname validation.
    - Otherwise enforces sslmode='require' (never 'disable' or 'allow').
    """
    global _CACHED_CA_FILE
    ca_path = os.environ.get("DYNO_PG_SSLROOTCERT", "").strip()
    if not ca_path:
        pem_inline = os.environ.get("DYNO_PG_SSLROOTCERT_PEM", "").strip()
        if pem_inline:
            if not _CACHED_CA_FILE or not os.path.exists(_CACHED_CA_FILE):
                fd, tmp_path = tempfile.mkstemp(prefix="dyno_pg_ca_", suffix=".crt")
                with os.fdopen(fd, "w", encoding="utf-8") as fh:
                    fh.write(pem_inline.replace("\\n", "\n"))
                _CACHED_CA_FILE = tmp_path
            ca_path = _CACHED_CA_FILE
    if not ca_path:
        default_ca = Path(__file__).resolve().parent / "certs" / "supabase-ca.crt"
        if default_ca.exists():
            ca_path = str(default_ca)

    requested_mode = os.environ.get("DYNO_PG_SSLMODE", "").strip().lower()
    if requested_mode in ("disable", "allow", "prefer"):
        raise ValueError(f"Insecure DYNO_PG_SSLMODE='{requested_mode}' is forbidden.")

    if ca_path:
        return {"sslmode": requested_mode or "verify-full", "sslrootcert": ca_path}
    return {"sslmode": requested_mode or "require"}


def _utc_iso():
    return datetime.now(timezone.utc).isoformat()


def _enforce_prod_write_guard(is_injected_test_conn=False):
    """Prevents accidental production PostgreSQL writes from isolated local sessions."""
    if is_injected_test_conn:
        return
    if os.environ.get("DYNO_ISOLATED_MODE", "0").strip().lower() in ("1", "true", "yes"):
        raise PermissionError("ISOLATED_MODE_BLOCKED: PostgreSQL write blocked while DYNO_ISOLATED_MODE=1.")
    if os.environ.get("DYNO_ALLOW_PROD_WRITES", "1").strip().lower() in ("0", "false", "no"):
        raise PermissionError("PROD_WRITES_DISABLED: PostgreSQL write blocked while DYNO_ALLOW_PROD_WRITES=0.")


class _BasePostgresAdapter:
    def __init__(self, dsn=None, conn_factory=None):
        self._dsn = dsn or os.environ.get("DATABASE_URL") or os.environ.get("SUPABASE_DB_URL")
        self._conn_factory = conn_factory
        self._is_injected = conn_factory is not None

    def _connect(self, write=False):
        if write:
            _enforce_prod_write_guard(is_injected_test_conn=self._is_injected)
        if self._conn_factory is not None:
            return self._conn_factory()
        if psycopg2 is None:
            raise RuntimeError("psycopg2 is required for PostgreSQL connections.")
        if not self._dsn:
            raise RuntimeError("PostgreSQL DSN is not configured (set DATABASE_URL or SUPABASE_DB_URL).")
        ssl_kwargs = resolve_pg_ssl_kwargs()
        conn = psycopg2.connect(self._dsn, **ssl_kwargs)
        conn.autocommit = False
        return conn


# =============================================================================
# 1. DISTRIBUTED SYNCHRONIZATION LOCKING ADAPTER (Migration 003)
# =============================================================================
class PostgresSyncLeaseAdapter(_BasePostgresAdapter):
    """Cross-instance distributed sync lease backed by Migration 003 RPCs."""

    def acquire(self, lock_name="realtime_sales_sync", owner_id=None, ttl_seconds=600):
        owner = owner_id or f"pg-worker-{uuid.uuid4().hex[:10]}"
        conn = self._connect(write=True)
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT public.dyno_acquire_sync_lease(%s, %s, %s)",
                    (lock_name, owner, int(ttl_seconds)),
                )
                row = cur.fetchone()
            conn.commit()
            acquired = bool(row[0]) if row else False
            return acquired, {"lock_name": lock_name, "owner_id": owner, "ttl_seconds": int(ttl_seconds)}
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def release(self, lock_name, owner_id):
        conn = self._connect(write=True)
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT public.dyno_release_sync_lease(%s, %s)",
                    (lock_name, owner_id),
                )
                row = cur.fetchone()
            conn.commit()
            return bool(row[0]) if row is not None else True
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def is_locked(self, lock_name="realtime_sales_sync"):
        conn = self._connect(write=False)
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT owner_id, expires_at FROM public.dyno_sync_locks WHERE lock_name = %s AND expires_at > NOW()",
                    (lock_name,),
                )
                row = cur.fetchone()
            return row is not None
        finally:
            conn.close()


# =============================================================================
# 2. ATOMIC RECONCILIATION, STAGED INVENTORY, LIVE DATES & SAFE DELETE (Migration 004)
# =============================================================================
class PostgresSafeOperationsAdapter(_BasePostgresAdapter):
    """PostgreSQL adapter aligned with Migration 004 atomic PL/pgSQL RPCs."""

    def acquire_operation_lock(self, lock_name, owner_id=None, ttl_seconds=300):
        owner = owner_id or f"pg-op-{uuid.uuid4().hex[:10]}"
        conn = self._connect(write=True)
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT public.dyno_acquire_operation_lock(%s, %s, %s)",
                    (lock_name, owner, int(ttl_seconds)),
                )
                row = cur.fetchone()
            conn.commit()
            return bool(row[0]) if row else False, {"lock_name": lock_name, "owner_id": owner}
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def release_operation_lock(self, lock_name, owner_id):
        conn = self._connect(write=True)
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT public.dyno_release_operation_lock(%s, %s)", (lock_name, owner_id))
            conn.commit()
            return True
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def activate_reconciliation_atomic(self, batch_id, actor_email, expected_source_hash):
        conn = self._connect(write=True)
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT public.dyno_activate_reconciliation_atomic(%s, %s, %s)",
                    (batch_id, actor_email, expected_source_hash),
                )
                row = cur.fetchone()
            conn.commit()
            payload = row[0] if row else {}
            return json.loads(payload) if isinstance(payload, str) else payload
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def stage_inventory_batch(self, batch_id, file_name, file_checksum, expected_chunks, expected_records, actor_email):
        conn = self._connect(write=True)
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO public.dyno_staging_batches
                    (batch_id, op_type, file_name, file_checksum, expected_chunks, expected_records, status, created_by)
                    VALUES (%s, 'inventory', %s, %s, %s, %s, 'staging', %s)
                    """,
                    (batch_id, file_name, file_checksum, int(expected_chunks), int(expected_records), actor_email),
                )
            conn.commit()
            return {"batch_id": batch_id, "status": "staging"}
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def stage_live_dates_batch(self, batch_id, file_name, file_checksum, merged_rows, actor_email):
        conn = self._connect(write=True)
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO public.dyno_staging_batches
                    (batch_id, op_type, file_name, file_checksum, expected_chunks, expected_records, received_chunks, status, created_by)
                    VALUES (%s, 'live_dates', %s, %s, 1, %s, 1, 'preview_ready', %s)
                    """,
                    (batch_id, file_name, file_checksum, len(merged_rows), actor_email),
                )
            conn.commit()
            return {"batch_id": batch_id, "status": "preview_ready", "record_count": len(merged_rows)}
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def soft_delete_raw_files(self, file_ids, base_name, actor_email):
        if not file_ids:
            raise ValueError("file_ids cannot be empty.")
        cp_id = f"del_cp_{uuid.uuid4().hex[:10]}"
        conn = self._connect(write=True)
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE public.uploaded_files SET dataset_status = 'deleted_recoverable', archived_at = NOW() WHERE id = ANY(%s)",
                    (list(file_ids),),
                )
                cur.execute(
                    """
                    INSERT INTO public.dyno_dataset_versions
                    (version_id, op_type, dataset_key, previous_snapshot_json, new_snapshot_json, created_by, status)
                    VALUES (%s, 'safe_delete', %s, %s::jsonb, '[]'::jsonb, %s, 'recoverable')
                    """,
                    (cp_id, base_name, json.dumps(list(file_ids)), actor_email),
                )
            conn.commit()
            return {"success": True, "checkpoint_id": cp_id, "deleted_ids": list(file_ids), "recoverable": True}
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()


# =============================================================================
# 3. VERSION-CONTROLLED SHARED FINANCE RULES ADAPTER (Migration 005)
# =============================================================================
class PostgresFinanceRulesAdapter(_BasePostgresAdapter):
    """PostgreSQL adapter aligned with Migration 005 versioned finance rules."""

    def create_draft(self, rule_id, channel_key, effective_month, effective_year, new_value, expected_version, actor_email, reason=""):
        ver_id = f"frv_{uuid.uuid4().hex[:12]}"
        conn = self._connect(write=True)
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT active_version_number, active_value_json, updated_by FROM public.dyno_finance_rules WHERE rule_id = %s FOR UPDATE",
                    (rule_id,),
                )
                row = cur.fetchone()
                if not row:
                    raise KeyError(f"Finance rule '{rule_id}' not found.")
                active_ver, active_val, updated_by = int(row[0]), row[1], row[2]
                if active_ver != int(expected_version):
                    raise RuntimeError(
                        f"RULE_EDIT_CONFLICT: Rule '{rule_id}' modified by '{updated_by}' (expected v{expected_version}, active v{active_ver})."
                    )
                next_ver = active_ver + 1
                cur.execute(
                    """
                    INSERT INTO public.dyno_finance_rule_versions
                    (version_id, rule_id, channel_key, effective_month, effective_year, version_number, base_version_number,
                     previous_value_json, new_value_json, status, change_reason, created_by)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s::jsonb, 'draft', %s, %s)
                    """,
                    (
                        ver_id, rule_id, channel_key, effective_month, int(effective_year),
                        next_ver, active_ver,
                        active_val if isinstance(active_val, str) else json.dumps(active_val),
                        json.dumps(new_value, sort_keys=True),
                        reason, actor_email,
                    ),
                )
            conn.commit()
            return {"version_id": ver_id, "rule_id": rule_id, "version_number": next_ver, "status": "draft"}
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def activate_version_atomic(self, rule_id, version_id, actor_email):
        conn = self._connect(write=True)
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT public.dyno_activate_finance_rule_atomic(%s, %s, %s)",
                    (rule_id, version_id, actor_email),
                )
                row = cur.fetchone()
            conn.commit()
            payload = row[0] if row else {}
            return json.loads(payload) if isinstance(payload, str) else payload
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()
