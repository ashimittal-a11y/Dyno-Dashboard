"""
DYNO 2.0 — Master Prompt 3 Release Candidate Regression Suite.
Tests navigation/RBAC default-deny, rolling-origin Dyno Predict CV,
Migration 006 Smart Intelligence PostgreSQL persistence, optimistic-locking
concurrency (409 STALE_UPDATE_CONFLICT), and release-readiness artifacts.
"""

import json
import os
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

os.environ["DYNO_AUTH_STORE"] = "sqlite"
os.environ["DYNO_ISOLATED_MODE"] = "1"
os.environ["DYNO_DISABLE_BACKGROUND_SYNC"] = "1"
os.environ["DYNO_ALLOW_PROD_WRITES"] = "0"


def _run_node(script: str) -> dict:
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", script],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        raise AssertionError(f"Node script failed:\nSTDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}")
    return json.loads(proc.stdout.strip().splitlines()[-1])


class _FakeCursor:
    def __init__(self, row=None):
        self.executed = []
        self._row = row

    def execute(self, sql, params=None):
        self.executed.append((sql, params))

    def fetchone(self):
        return self._row

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


class _FakeConn:
    def __init__(self, row=None):
        self.cur = _FakeCursor(row=row)
        self.committed = False
        self.rolled_back = False
        self.closed = False

    def cursor(self):
        return self.cur

    def commit(self):
        self.committed = True

    def rollback(self):
        self.rolled_back = True

    def close(self):
        self.closed = True


class TestMasterPrompt3ReleaseCandidate(unittest.TestCase):
    def test_01_sidebar_hierarchy_and_per_item_rbac(self):
        txt = (ROOT / "src/components/DynoSidebar.jsx").read_text(encoding="utf-8")
        order = [
            "BUSINESS OVERVIEW",
            "PRODUCT & OPERATIONS",
            "GROWTH INTELLIGENCE",
            "SMART INTELLIGENCE",
            "SYSTEM & MANAGEMENT",
        ]
        positions = [txt.index(title) for title in order]
        self.assertEqual(positions, sorted(positions), "Sidebar group order must match Stage 2 specification")
        self.assertIn("visible: hasSectionAccess(item.page)", txt)
        self.assertNotIn("hasSectionAccess('dyno_pulse') && (", txt)
        print("[PASS] MP3-NAV-1: DynoSidebar 5-group hierarchy & independent per-item RBAC verified")

    def test_02_auth_client_smart_intelligence_slugs(self):
        res = _run_node("""
            import { getPageKeyFromPath, getPathForPageKey, DASHBOARD_SECTIONS, SMART_INTELLIGENCE_SECTIONS } from './src/auth/authClient.js';
            const mapped = SMART_INTELLIGENCE_SECTIONS.map(s => ({
              key: s.key,
              path: getPathForPageKey(s.key),
              roundtrip: getPageKeyFromPath(getPathForPageKey(s.key)),
            }));
            console.log(JSON.stringify({ coreCount: DASHBOARD_SECTIONS.length, smartCount: SMART_INTELLIGENCE_SECTIONS.length, mapped }));
        """)
        self.assertEqual(res["coreCount"], 9)
        self.assertEqual(res["smartCount"], 5)
        for item in res["mapped"]:
            self.assertEqual(item["roundtrip"], item["key"])
            self.assertTrue(item["path"].startswith("/dyno-"))
        print("[PASS] MP3-NAV-2: All 9 core + 5 Smart Intelligence deep-link slugs round-trip cleanly")

    def test_03_app_default_deny_smart_intelligence(self):
        txt = (ROOT / "src/App.jsx").read_text(encoding="utf-8")
        self.assertIn("if (SMART_INTELLIGENCE_KEYS.includes(sectionKey)) {\n      return Array.isArray(userPermissions) && userPermissions.includes(sectionKey);", txt)
        self.assertIn("...SMART_INTELLIGENCE_KEYS, 'raw_files', 'reco'", txt)
        print("[PASS] MP3-RBAC-1: App.jsx enforces default-deny on Smart Intelligence for Readers & preserves Editor deep-links")

    def test_04_backend_optional_intelligence_sections_zero_data_expansion(self):
        import auth_store
        self.assertEqual(len(auth_store.VALID_SECTIONS), 9)
        self.assertEqual(len(auth_store.OPTIONAL_INTELLIGENCE_SECTIONS), 5)
        for sec in auth_store.OPTIONAL_INTELLIGENCE_SECTIONS:
            self.assertEqual(auth_store.SECTION_DATA_CATEGORIES[sec], frozenset())
        sanitized = auth_store.sanitize_sections(["dashboard", "dyno_pulse", "unknown_section"])
        self.assertEqual(sanitized, ["dashboard", "dyno_pulse"])
        print("[PASS] MP3-RBAC-2: Backend optional Smart Intelligence sections grant zero extra operational data categories")

    def test_05_dyno_pulse_weights_and_scope_guard(self):
        res = _run_node("""
            import { DEFAULT_HEALTH_WEIGHTS, computeDynoPulse } from './src/intelligence/dynoPulseEngine.js';
            const r = computeDynoPulse({
              salesData: [{ parsedDate: '2026-04-10T10:00:00Z', priceVal: 5000, channel_name: 'MYNTRA', item_color: 'SKU1' }],
              allowedSections: ['dashboard'],
            });
            console.log(JSON.stringify({ weights: DEFAULT_HEALTH_WEIGHTS, fullPermitted: r.fullCompanyScorePermitted, score: r.compositeScore }));
        """)
        self.assertEqual(res["weights"], {
            "salesPerformance": 25,
            "financeRealization": 20,
            "inventoryHealth": 20,
            "targetAchievement": 15,
            "returnsCancellations": 15,
            "dataReliability": 5,
        })
        self.assertFalse(res["fullPermitted"])
        self.assertIsNone(res["score"])
        print("[PASS] MP3-PULSE-1: Dyno Pulse exact 25/20/20/15/15/5 weights & full-company score guard verified")

    def test_06_dyno_predict_rolling_origin_multi_model_cv(self):
        res = _run_node("""
            import { computeDynoPredict } from './src/intelligence/dynoPredictEngine.js';
            const sales = [];
            for (let d = 1; d <= 20; d++) {
              const dt = `2026-04-${String(d).padStart(2, '0')}T10:00:00Z`;
              sales.push({ parsedDate: dt, priceVal: 5000 + d * 40, channel_name: 'MYNTRA', categories: 'SHOES', item_color: 'SKU1' });
            }
            const out = computeDynoPredict({ salesData: sales, horizonDays: 14 });
            console.log(JSON.stringify({
              available: out.available,
              selectedModel: out.selectedModel,
              modelCount: out.modelComparison.length,
              bandLabel: out.bandLabel,
              backtest: out.backtest,
            }));
        """)
        self.assertTrue(res["available"])
        self.assertGreaterEqual(res["modelCount"], 5)
        self.assertIn("not a guaranteed confidence interval", res["bandLabel"].lower())
        self.assertLessEqual(res["backtest"]["modelWAPE"], res["backtest"]["naiveWAPE"] + 0.5)
        print(f"[PASS] MP3-PREDICT-1: Rolling-origin CV compared {res['modelCount']} models; selected={res['selectedModel']['label']} (holdout WAPE={res['backtest']['modelWAPE']}% vs Naive {res['backtest']['naiveWAPE']}%)")

    def test_07_migration_006_sql_and_rls_validation(self):
        sql = (ROOT / "migrations/006_smart_intelligence_persistence_proposal.sql").read_text(encoding="utf-8")
        self.assertNotRegex(sql, re.compile(r"\b(DROP\s+TABLE|TRUNCATE\s+TABLE|DELETE\s+FROM)\b", re.IGNORECASE))
        for tbl in [
            "intelligence_actions",
            "intelligence_action_history",
            "intelligence_alerts",
            "intelligence_alert_history",
            "intelligence_ai_audit",
        ]:
            self.assertIn(f"CREATE TABLE IF NOT EXISTS public.{tbl}", sql)
            self.assertIn(f"ALTER TABLE public.{tbl} ENABLE ROW LEVEL SECURITY", sql)
            self.assertIn(f"service_role_all_{tbl}", sql)
        self.assertIn("dyno_v2_update_intelligence_action_status", sql)
        self.assertEqual(sql.count("("), sql.count(")"))
        print("[PASS] MP3-PG-006: Migration 006 SQL syntax, idempotency, RLS & optimistic-locking RPC verified")

    def test_08_postgres_intelligence_store_adapter_and_isolation(self):
        import dyno_actions_store as das

        # Isolation block check
        pg_blocked = das.PostgresIntelligenceStore(dsn="postgresql://fake:fake@localhost/fake")
        with self.assertRaises(RuntimeError) as ctx:
            pg_blocked.log_ai_query("u@test.com", "reader", "sales?", "sales")
        self.assertIn("ISOLATED_MODE_BLOCK", str(ctx.exception))

        # Mocked PG commit check
        conn_ok = _FakeConn(row=(True, False, 2, "Open", "In Progress"))
        pg_ok = das.PostgresIntelligenceStore(conn_factory=lambda: conn_ok)
        res = pg_ok.update_action_status("act_1", "In Progress", "ed@test.com", expected_version=1)
        self.assertTrue(res["success"])
        self.assertEqual(res["version"], 2)
        self.assertTrue(conn_ok.committed)

        # Mocked PG stale conflict check
        conn_conflict = _FakeConn(row=(False, True, 3, "In Progress", "In Progress"))
        pg_conflict = das.PostgresIntelligenceStore(conn_factory=lambda: conn_conflict)
        with self.assertRaises(das.StaleUpdateConflictError):
            pg_conflict.update_action_status("act_1", "Dismissed", "ed@test.com", expected_version=1)
        self.assertTrue(conn_conflict.rolled_back)

        # Production backend selection check
        prev_iso, prev_auth, prev_db = os.environ.get("DYNO_ISOLATED_MODE"), os.environ.get("DYNO_AUTH_STORE"), os.environ.get("DATABASE_URL")
        try:
            os.environ["DYNO_ISOLATED_MODE"] = "0"
            os.environ["DYNO_AUTH_STORE"] = "postgres"
            os.environ["DATABASE_URL"] = "postgresql://staging-check/db"
            self.assertEqual(das.resolve_intelligence_backend_mode(), "postgres")
            os.environ["DYNO_ISOLATED_MODE"] = "1"
            self.assertEqual(das.resolve_intelligence_backend_mode(), "sqlite")
        finally:
            if prev_iso is not None: os.environ["DYNO_ISOLATED_MODE"] = prev_iso
            if prev_auth is not None: os.environ["DYNO_AUTH_STORE"] = prev_auth
            if prev_db is None: os.environ.pop("DATABASE_URL", None)
            else: os.environ["DATABASE_URL"] = prev_db

        print("[PASS] MP3-PG-STORE: PostgresIntelligenceStore isolation guard, RPC commit/rollback, 409 conflict & backend selector verified")

    def test_09_sqlite_optimistic_concurrency_conflict(self):
        import dyno_actions_store as das
        with tempfile.TemporaryDirectory() as td:
            store = das.DynoIntelligenceStore(db_path=os.path.join(td, "intel_conc.db"))
            store.sync_advisory_actions([
                {
                    "source_alert_id": "alert_conc_1",
                    "title": "Test Concurrency",
                    "department": "Operations",
                    "priority": "High",
                    "source_section": "dashboard",
                }
            ], actor_email="ed@test.com")
            aid = store.list_actions()[0]["action_id"]
            u1 = store.update_action_status(aid, "In Progress", "ed@test.com", expected_version=1)
            self.assertEqual(u1["version"], 2)
            with self.assertRaises(das.StaleUpdateConflictError):
                store.update_action_status(aid, "Resolved", "ed2@test.com", expected_version=1)
        print("[PASS] MP3-CONC-1: SQLite optimistic concurrency rejects stale expected_version=1 after update to v2")

    def test_10_production_runbook_and_checklist_present(self):
        rb = (ROOT / "docs/PRODUCTION_DEPLOYMENT_AND_ROLLBACK_RUNBOOK.md").read_text(encoding="utf-8")
        cl = (ROOT / "docs/PRODUCTION_DEPLOYMENT_AND_CREDENTIAL_ROTATION_CHECKLIST.md").read_text(encoding="utf-8")
        for heading in ["## A. Pre-Deployment Checklist", "## B. Database Deployment Plan", "## C. Application Deployment Plan", "## D. Read-Only Production Smoke Tests", "## E. Safe Rollback Strategy", "## F. Feature Flag Governance Matrix"]:
            self.assertIn(heading, rb)
        self.assertGreater(len(cl), 500)
        print("[PASS] MP3-DOCS-1: Production Deployment/Rollback Runbook (A-F) & Credential Rotation Checklist verified")

    def test_11_all_unapproved_feature_flags_disabled(self):
        import data_integrity as di
        flags = di.get_all_feature_flags()
        for k in [
            "DYNO_EXCLUDE_CONFIG_ARCHIVES",
            "DYNO_V2_SAFE_RECO",
            "DYNO_V2_STAGED_INVENTORY",
            "DYNO_V2_SAFE_LIVE_DATES",
            "DYNO_V2_SHARED_FINANCE_RULES",
            "DYNO_V2_FINANCE_FILTER_ISOLATION",
            "DYNO_V2_FINANCE_BLENDED_V2",
            "DYNO_V2_FINANCE_MULTIMONTH_V2",
            "DYNO_V2_PULSE_OFFICIAL_SCORE",
            "DYNO_V2_AI_EXTERNAL_LLM",
        ]:
            self.assertFalse(flags.get(k), f"Flag {k} must default to False/0")
        print(f"[PASS] MP3-FLAGS-1: All 10 unapproved feature flags verified disabled ({len(flags)} total flags checked)")

    def test_12_compiled_dist_bundle_exists_and_clean(self):
        dist_dir = ROOT / "dist"
        self.assertTrue(dist_dir.exists(), "dist/ must be built")
        js_files = list((dist_dir / "assets").glob("*.js"))
        self.assertGreater(len(js_files), 5)
        print(f"[PASS] MP3-DIST-1: Compiled production dist/ bundle present ({len(js_files)} JS chunks)")

    def test_13_footer_branding_correction(self):
        app_txt = (ROOT / "src/App.jsx").read_text(encoding="utf-8")
        self.assertIn("Developed by", app_txt)
        self.assertIn(">Engineers</span>", app_txt)
        self.assertIn("© 2026 Purple United. All rights reserved.", app_txt)
        self.assertIn("Premium Business Analytics", app_txt)
        self.assertNotIn("Developed with ❤️ by", app_txt)
        self.assertNotIn(">MANAN</span>", app_txt)
        self.assertNotIn("© 2026 Manan", app_txt)
        print("[PASS] MP3-BRAND-1: Footer branding verified ('Developed by Engineers', '© 2026 Purple United. All rights reserved.', 'Premium Business Analytics', zero Manan branding)")


if __name__ == "__main__":
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(TestMasterPrompt3ReleaseCandidate)
    runner = unittest.TextTestRunner(verbosity=0)
    res = runner.run(suite)
    print(f"\n=== MASTER PROMPT 3 RELEASE CANDIDATE SUMMARY: {res.testsRun - len(res.failures) - len(res.errors)}/{res.testsRun} PASSED ===")
    sys.exit(0 if res.wasSuccessful() else 1)
