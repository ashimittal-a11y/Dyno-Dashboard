"""
DYNO 2.0 — Real Isolated Staging PostgreSQL Integration & Validation Suite.

STRICT ISOLATION GUARANTEES:
- Reads STAGING_DATABASE_URL exclusively from Git-ignored .env.staging.local.
- Hard-aborts if production Supabase project ref ('vvruwxrhwppozvrprcix') appears anywhere in DSN.
- Skips cleanly if .env.staging.local is absent (safe for CI / offline runs).
- Never prints or logs passwords or full connection strings.
- Cleans up all synthetic test rows after every test so staging stays spotless.
"""

import json
import os
import sys
import unittest
import uuid
from pathlib import Path
from urllib.parse import urlparse

import psycopg2

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

PROD_REF = "vvruwxrhwppozvrprcix"
EXPECTED_STAGING_REF = "tunodwbyadsnsyttkcvz"


def _load_staging_dsn():
    env_file = ROOT / ".env.staging.local"
    if not env_file.exists():
        return None
    for line in env_file.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line.startswith("STAGING_DATABASE_URL="):
            val = line.split("=", 1)[1].strip()
            return val or None
    return None


def _assert_safe_staging_dsn(dsn: str):
    if not dsn:
        raise RuntimeError("STAGING_DATABASE_URL is empty.")
    if PROD_REF in dsn:
        raise RuntimeError("ABORT: Production Supabase project ref detected in DSN!")
    parsed = urlparse(dsn)
    if EXPECTED_STAGING_REF not in (parsed.username or ""):
        raise RuntimeError("ABORT: DSN does not match authorized dyno-v2-staging project ref!")


class TestStagingPostgresLive(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dsn = _load_staging_dsn()
        if not cls.dsn:
            raise unittest.SkipTest(".env.staging.local not found — skipping live staging PG tests.")
        _assert_safe_staging_dsn(cls.dsn)
        os.environ["DYNO_DISABLE_BACKGROUND_SYNC"] = "1"
        os.environ["DYNO_ISOLATED_MODE"] = "0"
        os.environ["DYNO_ALLOW_PROD_WRITES"] = "1"

    @classmethod
    def tearDownClass(cls):
        os.environ["DYNO_ISOLATED_MODE"] = "1"
        os.environ["DYNO_ALLOW_PROD_WRITES"] = "0"

    def _connect(self, sslmode="require"):
        return psycopg2.connect(self.dsn, sslmode=sslmode, connect_timeout=15)

    def test_01_staging_identity_and_tls_validation(self):
        # Verify TLS transport & test verify-full certificate/hostname check if CA available
        verify_full_ok = False
        verify_full_note = ""
        try:
            import certifi
            c_vf = psycopg2.connect(self.dsn, sslmode="verify-full", sslrootcert=certifi.where(), connect_timeout=15)
            c_vf.close()
            verify_full_ok = True
        except Exception as e:
            verify_full_note = str(e).splitlines()[0]

        conn = self._connect(sslmode="require")
        try:
            self.assertTrue(conn.info.ssl_in_use)
            proto = conn.info.ssl_attribute("protocol")
            cipher = conn.info.ssl_attribute("cipher")
            with conn.cursor() as cur:
                cur.execute("SELECT current_database(), version()")
                db, ver = cur.fetchone()
            self.assertEqual(db, "postgres")
            self.assertIn("PostgreSQL 17", ver)
            print(
                f"[PASS] STG-01: Staging identity & TLS verified (proto={proto}, cipher={cipher}, "
                f"verify_full={verify_full_ok}{'' if verify_full_ok else f' [{verify_full_note}]'})"
            )
        finally:
            conn.close()

    def test_02_migration_001_compatibility(self):
        conn = self._connect()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT table_name FROM information_schema.tables
                    WHERE table_schema = 'public'
                      AND table_name IN ('dashboard_users', 'user_section_permissions', 'user_sessions', 'user_audit_logs', 'uploaded_files')
                    ORDER BY table_name
                    """
                )
                found = [r[0] for r in cur.fetchall()]
            self.assertEqual(
                found,
                ["dashboard_users", "uploaded_files", "user_audit_logs", "user_section_permissions", "user_sessions"],
            )
            print("[PASS] STG-02: Migration 001 compatibility verified (all 5 core tables present on staging)")
        finally:
            conn.close()

    def test_03_execute_migrations_002_to_006_and_verify_idempotency(self):
        migration_files = [
            "migrations/002_uploaded_files_rls_proposal.sql",
            "migrations/003_sync_locks_and_ingestion_metadata_proposal.sql",
            "migrations/004_safe_reconciliation_and_versioning_proposal.sql",
            "migrations/005_shared_finance_rules_and_cancellations_proposal.sql",
            "migrations/006_smart_intelligence_persistence_proposal.sql",
        ]
        # Execute twice to prove 100% idempotency on real PostgreSQL 17
        for pass_num in (1, 2):
            conn = self._connect()
            conn.autocommit = True
            try:
                with conn.cursor() as cur:
                    for mf in migration_files:
                        sql = (ROOT / mf).read_text(encoding="utf-8")
                        cur.execute(sql)
            finally:
                conn.close()
        print("[PASS] STG-03: Migrations 002–006 executed cleanly on staging & verified 100% idempotent (2/2 passes)")

    def test_04_real_rls_enforcement_on_all_tables(self):
        conn = self._connect()
        try:
            with conn.cursor() as cur:
                # Confirm legacy permissive policy on uploaded_files is GONE
                cur.execute(
                    """
                    SELECT policyname FROM pg_policies
                    WHERE schemaname = 'public' AND tablename = 'uploaded_files'
                    """
                )
                uf_policies = {r[0] for r in cur.fetchall()}
                self.assertNotIn("Enable all access for authenticated users", uf_policies)
                self.assertIn("admin_only_uploaded_files", uf_policies)
                self.assertIn("service_role_all_uploaded_files", uf_policies)

                # Confirm RLS enabled on all DYNO 2.0 tables
                expected_rls_tables = [
                    "uploaded_files",
                    "dyno_sync_locks",
                    "sync_runs",
                    "upload_checksums",
                    "dyno_staging_batches",
                    "dyno_staging_chunks",
                    "dyno_dataset_versions",
                    "dyno_reconciliation_history",
                    "dyno_operation_locks",
                    "dyno_finance_rules",
                    "dyno_finance_rule_versions",
                    "dyno_finance_rule_audit",
                    "dyno_cancellation_batches",
                    "intelligence_actions",
                    "intelligence_action_history",
                    "intelligence_alerts",
                    "intelligence_alert_history",
                    "intelligence_ai_audit",
                ]
                cur.execute(
                    """
                    SELECT c.relname, c.relrowsecurity
                    FROM pg_class c
                    JOIN pg_namespace n ON n.oid = c.relnamespace
                    WHERE n.nspname = 'public' AND c.relname = ANY(%s)
                    """,
                    (expected_rls_tables,),
                )
                rls_map = dict(cur.fetchall())
                for tbl in expected_rls_tables:
                    self.assertTrue(rls_map.get(tbl), f"RLS must be enabled on public.{tbl}")
            print(f"[PASS] STG-04: Real PostgreSQL RLS verified across all {len(expected_rls_tables)} tables & legacy permissive policy removed")
        finally:
            conn.close()

    def test_05_real_cross_instance_distributed_sync_locking(self):
        from postgres_adapters import PostgresSyncLeaseAdapter

        lock_key = f"stg_lock_{uuid.uuid4().hex[:8]}"
        adapter_a = PostgresSyncLeaseAdapter(dsn=self.dsn)
        adapter_b = PostgresSyncLeaseAdapter(dsn=self.dsn)

        # Worker A acquires lock
        ok_a1, _ = adapter_a.acquire(lock_key, "worker-A", ttl_seconds=60)
        self.assertTrue(ok_a1)
        # Independent Worker B (separate connection) MUST be blocked
        ok_b1, _ = adapter_b.acquire(lock_key, "worker-B", ttl_seconds=60)
        self.assertFalse(ok_b1)
        # Worker A renews its own lease -> succeeds
        ok_a2, _ = adapter_a.acquire(lock_key, "worker-A", ttl_seconds=90)
        self.assertTrue(ok_a2)
        # Worker B cannot release Worker A's lock
        self.assertFalse(adapter_b.release(lock_key, "worker-B"))
        # Worker A releases lock -> Worker B can now acquire & release
        self.assertTrue(adapter_a.release(lock_key, "worker-A"))
        ok_b2, _ = adapter_b.acquire(lock_key, "worker-B", ttl_seconds=60)
        self.assertTrue(ok_b2)
        self.assertTrue(adapter_b.release(lock_key, "worker-B"))
        print("[PASS] STG-05: Real cross-instance PostgreSQL distributed sync locking verified (acquire, contention block, renew, owner-verified release)")

    def test_06_real_safe_reconciliation_and_dataset_versioning(self):
        from postgres_adapters import PostgresSafeOperationsAdapter

        ops = PostgresSafeOperationsAdapter(dsn=self.dsn)
        batch_id = f"stg_batch_{uuid.uuid4().hex[:8]}"
        try:
            st = ops.stage_inventory_batch(batch_id, "stg_inv.xlsx", "chk_stg_1", 1, 10, "stg@test.com")
            self.assertEqual(st["status"], "staging")
            act = ops.activate_reconciliation_atomic(batch_id, "stg@test.com", "")
            self.assertTrue(act.get("success"))
            self.assertEqual(act.get("status"), "activated")
        finally:
            conn = self._connect()
            conn.autocommit = True
            with conn.cursor() as cur:
                cur.execute("DELETE FROM public.dyno_staging_batches WHERE batch_id = %s", (batch_id,))
            conn.close()
        print("[PASS] STG-06: Real PostgreSQL staged batch & atomic reconciliation RPC verified and cleaned up")

    def test_07_real_shared_finance_rules_and_optimistic_locking(self):
        from postgres_adapters import PostgresFinanceRulesAdapter

        fin = PostgresFinanceRulesAdapter(dsn=self.dsn)
        rule_id = f"stg_rule_{uuid.uuid4().hex[:8]}"
        try:
            conn = self._connect()
            conn.autocommit = True
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO public.dyno_finance_rules
                    (rule_id, channel_key, effective_month, effective_year, active_version_number, active_value_json, updated_by)
                    VALUES (%s, 'MYNTRA', 'April', 2026, 1, '{"marginPct": 20.0}'::jsonb, 'seed@test.com')
                    """,
                    (rule_id,),
                )
            conn.close()

            d1 = fin.create_draft(rule_id, "MYNTRA", "April", 2026, {"marginPct": 22.5}, expected_version=1, actor_email="fin@test.com", reason="staging test")
            self.assertEqual(d1["version_number"], 2)
            # Optimistic lock conflict test: stale expected_version=99 must raise RULE_EDIT_CONFLICT
            with self.assertRaises(RuntimeError) as ctx:
                fin.create_draft(rule_id, "MYNTRA", "April", 2026, {"marginPct": 25.0}, expected_version=99, actor_email="fin2@test.com")
            self.assertIn("RULE_EDIT_CONFLICT", str(ctx.exception))
            act = fin.activate_version_atomic(rule_id, d1["version_id"], "fin@test.com")
            self.assertTrue(act.get("success") or act.get("activated") or act.get("version_number") == 2)
        finally:
            conn = self._connect()
            conn.autocommit = True
            with conn.cursor() as cur:
                cur.execute("DELETE FROM public.dyno_finance_rule_audit WHERE rule_id = %s", (rule_id,))
                cur.execute("DELETE FROM public.dyno_finance_rule_versions WHERE rule_id = %s", (rule_id,))
                cur.execute("DELETE FROM public.dyno_finance_rules WHERE rule_id = %s", (rule_id,))
            conn.close()
        print("[PASS] STG-07: Real PostgreSQL shared finance rules draft, activation & RULE_EDIT_CONFLICT verified")

    def test_08_real_smart_intelligence_persistence_and_409_conflict(self):
        from dyno_actions_store import PostgresIntelligenceStore, StaleUpdateConflictError

        store = PostgresIntelligenceStore(dsn=self.dsn)
        aid = f"stg_act_{uuid.uuid4().hex[:8]}"
        dedup = f"stg_dedup_{uuid.uuid4().hex[:8]}"
        ai_id = None
        try:
            # Insert synthetic action
            conn = self._connect()
            conn.autocommit = True
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO public.intelligence_actions (action_id, dedup_key, title, department, priority, status, source_section)
                    VALUES (%s, %s, 'Staging Optimistic Lock Test', 'Operations', 'High', 'Open', 'dashboard')
                    """,
                    (aid, dedup),
                )
            conn.close()

            # Valid transition v1 -> v2
            u1 = store.update_action_status(aid, "In Progress", "ed@test.com", comment="staging verified", expected_version=1)
            self.assertTrue(u1["success"])
            self.assertEqual(u1["version"], 2)

            # Stale transition with expected_version=1 MUST raise StaleUpdateConflictError
            with self.assertRaises(StaleUpdateConflictError):
                store.update_action_status(aid, "Resolved", "ed2@test.com", expected_version=1)

            # Minimized AI audit log insert
            ai_id = store.log_ai_query("ed@test.com", "editor", "How are sales today?", "sales_summary", permitted_sections=["dashboard"])
            self.assertIsNotNone(ai_id)
        finally:
            conn = self._connect()
            conn.autocommit = True
            with conn.cursor() as cur:
                cur.execute("DELETE FROM public.intelligence_actions WHERE action_id = %s", (aid,))
                if ai_id is not None:
                    cur.execute("DELETE FROM public.intelligence_ai_audit WHERE id = %s", (ai_id,))
            conn.close()
        print("[PASS] STG-08: Real PostgreSQL Smart Intelligence persistence, optimistic-lock 409 & AI audit verified")

    def test_09_real_backup_snapshot_and_transactional_recovery(self):
        aid = f"stg_bkp_{uuid.uuid4().hex[:8]}"
        dedup = f"stg_bkp_d_{uuid.uuid4().hex[:8]}"
        conn = self._connect()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "INSERT INTO public.intelligence_actions (action_id, dedup_key, title, department) VALUES (%s, %s, 'Backup Drill Row', 'Finance')",
                    (aid, dedup),
                )
            conn.commit()

            # 1. Logical JSON snapshot export
            with conn.cursor() as cur:
                cur.execute("SELECT action_id, dedup_key, title, department, status, version FROM public.intelligence_actions WHERE action_id = %s", (aid,))
                snap = cur.fetchone()
            self.assertIsNotNone(snap)

            # 2. Simulate accidental deletion inside transaction and verify ROLLBACK recovery
            with conn.cursor() as cur:
                cur.execute("DELETE FROM public.intelligence_actions WHERE action_id = %s", (aid,))
            conn.rollback()

            with conn.cursor() as cur:
                cur.execute("SELECT title FROM public.intelligence_actions WHERE action_id = %s", (aid,))
                restored = cur.fetchone()
            self.assertEqual(restored[0], "Backup Drill Row")
        finally:
            conn.rollback()
            with conn.cursor() as cur:
                cur.execute("DELETE FROM public.intelligence_actions WHERE action_id = %s", (aid,))
            conn.commit()
            conn.close()
        print("[PASS] STG-09: Real PostgreSQL logical backup snapshot & transactional rollback recovery drill verified")


if __name__ == "__main__":
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(TestStagingPostgresLive)
    runner = unittest.TextTestRunner(verbosity=0)
    res = runner.run(suite)
    print(f"\n=== LIVE STAGING POSTGRESQL VALIDATION SUMMARY: {res.testsRun - len(res.failures) - len(res.errors)}/{res.testsRun} PASSED ===")
    sys.exit(0 if res.wasSuccessful() else 1)
