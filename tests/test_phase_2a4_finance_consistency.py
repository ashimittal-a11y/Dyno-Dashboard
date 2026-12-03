"""
DYNO 2.0 — Phase 2A.4 Finance Data Consistency & Reliability Test Suite.

Tests:
- Task 2: Shared Finance Rules SQLite WAL store, version history, explicit activation,
  recoverable rollback, optimistic concurrency conflict (409 RULE_EDIT_CONFLICT),
  non-destructive localStorage comparison preview, and independent RBAC enforcement.
- Task 3: Cancellation metadata hydration (`is_manual_upload`), all 6 explicit
  availability states, July fallback non-leakage, and strict November 2026 zero lock.
- Task 4: Finance filter consistency, hidden inherited filter detection, and
  before-vs-after isolated filter context comparison.
- Task 5: All Channels zero-sales phantom allocation reproduction & mathematically
  consistent V2 side-by-side comparison.
- Task 6: Multi-month rule handling (first-month legacy vs. transaction effective-month V2).

100% isolated localhost execution. Zero production writes.
"""

import json
import os
import subprocess
import sys
import tempfile
import urllib.request
from unittest.mock import patch

REPO_DIR = r"C:\Users\ayush.tyagi\Downloads\Dyno-Dashboard"
sys.path.insert(0, REPO_DIR)

# Enforce strict local isolation
os.environ["DYNO_AUTH_STORE"] = "sqlite"
os.environ["DYNO_ISOLATED_MODE"] = "1"
os.environ["DYNO_DISABLE_BACKGROUND_SYNC"] = "1"
os.environ["DYNO_ALLOW_PROD_WRITES"] = "0"
os.environ.setdefault("DYNO_AUTH_SECRET", "phase2a4_isolated_test_secret_key_987654321")

for _flag in [
    "DYNO_V2_SHARED_FINANCE_RULES",
    "DYNO_V2_FINANCE_FILTER_ISOLATION",
    "DYNO_V2_FINANCE_BLENDED_V2",
    "DYNO_V2_FINANCE_MULTIMONTH_V2",
    "DYNO_V2_SAFE_RECO",
    "DYNO_V2_STAGED_INVENTORY",
    "DYNO_V2_SAFE_LIVE_DATES",
    "DYNO_EXCLUDE_CONFIG_ARCHIVES",
]:
    os.environ.pop(_flag, None)

import data_integrity
import finance_rules_store

RESULTS = []


def check(name, condition, detail=""):
    status = "PASS" if condition else "FAIL"
    RESULTS.append((name, status, detail))
    print(f"[{status}] {name}" + (f" — {detail}" if detail else ""))


def run_node_esm_checks():
    js_script = r"""
import {
  CANCELLATION_AVAILABILITY_STATES,
  hydrateCancellationRow,
  filterReliableCancellationRows,
  evaluateCancellationAvailability,
} from './src/finance/cancellationReliability.js';
import {
  analyzeFinanceFilterContext,
  compareAllChannelsEconomics,
  compareMultiMonthEconomics,
} from './src/finance/financeConsistencyEngine.js';
import { calculateFinanceMetrics } from './src/finance/financeMetrics.js';

const out = {};

// --- TASK 3: Cancellation Hydration, 6 States, July Non-Leak, Nov 2026 Lock ---
const hydratedManual = hydrateCancellationRow({
  order_code: 'ORD-101',
  order_item_code: 'OIC-101',
  channel_name: 'Myntra',
  monthName: 'October',
  fy: '2026',
  units: 2,
  price: 1800,
  is_manual_upload: true,
}, { name: '[CANCELLATION] October 2026' });

const hydratedLegacy = hydrateCancellationRow({
  order_code: 'ORD-102',
  order_item_code: 'OIC-102',
  channel_name: 'Amazon',
  monthName: 'October',
  fy: '2026',
  units: 1,
  price: 900,
}, { name: '[CANCELLATION] October 2026' });

// November 2026 attempted override (even with is_manual_upload: true) MUST be blocked!
const novAttemptRows = [
  hydrateCancellationRow({
    order_code: 'NOV-OVR-1',
    order_item_code: 'NOV-OIC-1',
    channel_name: 'Myntra',
    monthName: 'November',
    fy: '2026',
    units: 5,
    price: 5000,
    is_manual_upload: true,
  }, { name: '[CANCELLATION] November 2026' }),
];
const novFiltered = filterReliableCancellationRows({ rows: novAttemptRows, selectedMonth: ['November'], selectedFY: '2026' });
const novMetrics = calculateFinanceMetrics({
  salesData: [{ priceVal: 10000, channel_name: 'MYNTRA', item_color: 'SKU1' }],
  returnData: [],
  cancellationData: novAttemptRows,
});

// July fallback row must NOT leak to August
const julyFallbackRow = {
  order_item_code: 'JUL-DEF-1',
  channel_name: 'MYNTRA',
  monthName: 'July',
  fy: '2026',
  units: 3,
  price: 2700,
  is_july_default_fallback: true,
  is_manual_upload: false,
};
const augFromJuly = filterReliableCancellationRows({ rows: [julyFallbackRow], selectedMonth: ['August'], selectedFY: '2026' });

// Evaluate all 6 availability states
const stAvailable = evaluateCancellationAvailability({
  month: 'October', year: '2026',
  uploadedFiles: [{ name: '[CANCELLATION] October 2026', data: [hydratedManual] }],
  cancellationRows: [hydratedManual],
});
const stConfirmedZero = evaluateCancellationAvailability({
  month: 'September', year: '2026',
  uploadedFiles: [{ name: '[CANCELLATION] September 2026', is_confirmed_zero: true, data: [{ units: 0, price: 0, is_confirmed_zero: true }] }],
  cancellationRows: [],
});
const stMissing = evaluateCancellationAvailability({
  month: 'August', year: '2026',
  uploadedFiles: [],
  cancellationRows: [],
});
const stIncomplete = evaluateCancellationAvailability({
  month: 'December', year: '2026',
  uploadedFiles: [{ name: '[CANCELLATION] December 2026 (Part 1/3)', data: [] }],
  cancellationRows: [],
});
const stInvalid = evaluateCancellationAvailability({
  month: 'June', year: '2026',
  uploadedFiles: [{ name: '[CANCELLATION] June 2026', data: [] }],
  cancellationRows: [{ monthName: 'June', fy: '2026', channel_name: 'MYNTRA', units: -4, price: -1000 }],
});
const stNovException = evaluateCancellationAvailability({
  month: 'November', year: '2026',
  uploadedFiles: [{ name: '[CANCELLATION] November 2026', data: novAttemptRows }],
  cancellationRows: novAttemptRows,
});

out.task3 = {
  manualPreserved: hydratedManual.is_manual_upload === true && hydratedLegacy.is_manual_upload === false,
  novFilteredCount: novFiltered.length,
  novMetricsCancUnits: novMetrics.cancellations.units,
  novMetricsCancRev: novMetrics.cancellations.revenue,
  julyLeakedToAugust: augFromJuly.length,
  states: {
    available: stAvailable.state,
    confirmedZero: stConfirmedZero.state,
    missing: stMissing.state,
    missingIsZeroConfirmed: stMissing.isZeroConfirmed,
    incomplete: stIncomplete.state,
    invalid: stInvalid.state,
    novException: stNovException.state,
    novBlockedCount: stNovException.blockedOverrideCount,
  },
};

// --- TASK 4: Finance Filter Consistency & Hidden Filter Before/After ---
const allSalesT4 = [
  { priceVal: 2000, channel_name: 'MYNTRA', monthName: 'October', fy: '2026', division: 'APPAREL', categories: 'DRESS', item_color: 'A1' },
  { priceVal: 3000, channel_name: 'MYNTRA', monthName: 'October', fy: '2026', division: 'APPAREL', categories: 'TOPS', item_color: 'A2' },
  { priceVal: 5000, channel_name: 'MYNTRA', monthName: 'October', fy: '2026', division: 'FOOTWEAR', categories: 'CASUAL SHOES', item_color: 'F1' },
];
const allReturnsT4 = [
  { total: 1000, return_qty: 1, return_type: 'Customer Return', channel_name: 'MYNTRA', monthName: 'October', fy: '2026', division: 'FOOTWEAR', categories: 'CASUAL SHOES', item_color: 'F1' },
];
const allCancT4 = [
  { price: 1500, units: 2, channel_name: 'MYNTRA', monthName: 'October', fy: '2026', is_manual_upload: true },
];
// Simulate user inheriting hidden filter Division=['FOOTWEAR'] from Dashboard -> only Footwear sales/returns passed, while ALL Myntra cancellations passed!
const filteredSalesHidden = allSalesT4.filter(r => r.division === 'FOOTWEAR');
const filteredReturnsHidden = allReturnsT4.filter(r => r.division === 'FOOTWEAR');
const t4 = analyzeFinanceFilterContext({
  allSalesData: allSalesT4,
  allReturnData: allReturnsT4,
  allCancellationData: allCancT4,
  filteredSalesData: filteredSalesHidden,
  filteredReturnData: filteredReturnsHidden,
  filteredCancellationData: allCancT4,
  filters: {
    selectedFY: '2026',
    selectedMonth: ['October'],
    selectedChannels: ['MYNTRA'],
    selectedDivision: ['FOOTWEAR'],
  },
});
out.task4 = t4;

// --- TASK 5: All Channels Blended Economics (Legacy Phantom Allocation vs Proposed V2) ---
// Only 4 of 9 channels have sales (MYNTRA, AMAZON, FLIPKART, FIRSTCRY); 5 channels have ZERO sales!
const salesT5 = [
  // MYNTRA: 80% Apparel (₹40,000), 20% Footwear (₹10,000) -> Total ₹50,000
  ...Array.from({ length: 40 }, () => ({ priceVal: 1000, channel_name: 'MYNTRA', division: 'APPAREL', monthName: 'April', fy: '2026' })),
  ...Array.from({ length: 10 }, () => ({ priceVal: 1000, channel_name: 'MYNTRA', division: 'FOOTWEAR', monthName: 'April', fy: '2026' })),
  // AMAZON: ₹30,000 (20 units @ ₹1,500 Apparel)
  ...Array.from({ length: 20 }, () => ({ priceVal: 1500, channel_name: 'AMAZON', division: 'APPAREL', monthName: 'April', fy: '2026' })),
  // FLIPKART: ₹15,000 (15 units @ ₹1,000 Apparel)
  ...Array.from({ length: 15 }, () => ({ priceVal: 1000, channel_name: 'FLIPKART', division: 'APPAREL', monthName: 'April', fy: '2026' })),
  // FIRSTCRY: ₹5,000 (5 units @ ₹1,000 Apparel)
  ...Array.from({ length: 5 }, () => ({ priceVal: 1000, channel_name: 'FIRSTCRY', division: 'APPAREL', monthName: 'April', fy: '2026' })),
];
const t5 = compareAllChannelsEconomics({
  monthKey: 'April',
  salesData: salesT5,
  revenue: 100000,
  units: 90,
});
out.task5 = {
  zeroSalesChannelsInflatedByLegacy: t5.zeroSalesChannelsInflatedByLegacy,
  legacyWeightInflationFactorPct: t5.legacyWeightInflationFactorPct,
  proposedWeightSumPct: t5.proposedWeightSumPct,
  comparison: t5.comparison,
  myntraDetail: t5.proposed.channelDetails.find(c => c.channel === 'MYNTRA'),
};

// --- TASK 6: Multi-Month Finance Rule Handling (April + September on MYNTRA) ---
// April MYNTRA: 15% Apparel / 10% Footwear margin, 15% marketing
// Sept MYNTRA:  0% Apparel / 0% Footwear margin, 18% marketing
const salesT6 = [
  ...Array.from({ length: 50 }, () => ({ priceVal: 1000, channel_name: 'MYNTRA', division: 'APPAREL', monthName: 'April', fy: '2026' })),     // ₹50,000
  ...Array.from({ length: 50 }, () => ({ priceVal: 1000, channel_name: 'MYNTRA', division: 'APPAREL', monthName: 'September', fy: '2026' })), // ₹50,000
];
const t6 = compareMultiMonthEconomics({
  selectedMonths: ['April', 'September'],
  channelKey: 'MYNTRA',
  salesData: salesT6,
});
out.task6 = {
  legacyRuleMonthApplied: t6.legacyRuleMonthApplied,
  totalRevenue: t6.totalRevenue,
  comparison: t6.comparison,
  perMonthBreakdown: t6.perMonthBreakdown,
};

console.log(JSON.stringify(out));
"""
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", js_script],
        cwd=REPO_DIR,
        capture_output=True,
        text=True,
        timeout=25,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"Node ESM checks failed:\nSTDOUT: {proc.stdout}\nSTDERR: {proc.stderr}")
    return json.loads(proc.stdout.strip().splitlines()[-1])


def run_all_tests():
    # =========================================================================
    # 1. Feature Flags Disabled by Default
    # =========================================================================
    flags = data_integrity.get_all_feature_flags()
    check(
        "F1: All Phase 2A.4 & prior rollout feature flags disabled by default",
        flags["DYNO_V2_SHARED_FINANCE_RULES"] is False
        and flags["DYNO_V2_FINANCE_FILTER_ISOLATION"] is False
        and flags["DYNO_V2_FINANCE_BLENDED_V2"] is False
        and flags["DYNO_V2_FINANCE_MULTIMONTH_V2"] is False
        and flags["DYNO_V2_SAFE_RECO"] is False
        and flags["DYNO_EXCLUDE_CONFIG_ARCHIVES"] is False,
        f"phase2a4_flags={{k:v for k,v in flags.items() if 'FINANCE' in k}} -> "
        + str({k: v for k, v in flags.items() if "FINANCE" in k}),
    )

    # Static check: App.jsx preserves is_manual_upload on hydration
    with open(os.path.join(REPO_DIR, "src", "App.jsx"), "r", encoding="utf-8") as f:
        app_src = f.read()
    check(
        "F2: src/App.jsx preserves is_manual_upload across Supabase hydration",
        "is_manual_upload: row.is_manual_upload === true" in app_src,
        "hydration fix verified in App.jsx",
    )

    # =========================================================================
    # 2. Task 2: Shared Finance Rules Store, Versioning, Concurrency & RBAC
    # =========================================================================
    with tempfile.TemporaryDirectory(prefix="dyno_2a4_") as tmp_dir:
        os.environ["DYNO_FINANCE_RULES_DB_PATH"] = os.path.join(tmp_dir, "finance_rules_test.db")
        os.environ["DYNO_AUTH_SQLITE_PATH"] = os.path.join(tmp_dir, "auth_2a4_test.db")
        finance_rules_store._finance_rules_store = None

        store = finance_rules_store.get_finance_rules_store()
        active_initial = store.list_active_rules(effective_year=2026)
        check(
            "T2.1: Shared Finance Rules seeds all 9 channels x 7 months (63 rules)",
            len(active_initial["records"]) == 63 and len(active_initial["rules"]) == 9,
            f"seeded_rules={len(active_initial['records'])}, channels={len(active_initial['rules'])}",
        )

        # Stage draft by Editor (v1 -> draft v2)
        new_myntra_apr = {
            "marginApparel": 0.16,
            "marginFootwear": 0.11,
            "marketing": "14% of Net Revenue",
            "logistics": 0.13,
            "fixedFee": 0.05,
        }
        draft_editor = store.create_rule_draft(
            channel_key="MYNTRA",
            effective_month="April",
            effective_year=2026,
            new_value=new_myntra_apr,
            expected_version_number=1,
            actor_email="editor@dyno.local",
            change_reason="Q1 revised Myntra rate card",
        )
        # Active rule must STILL be v1 before explicit activation!
        still_v1 = store.list_active_rules(effective_year=2026, channel_key="MYNTRA")["rules"]["MYNTRA"]["April"]
        check(
            "T2.2: Creating draft does NOT overwrite active rule until explicit activation",
            draft_editor["status"] == "draft" and still_v1["marginApparel"] == 0.15,
            f"draft_v={draft_editor['version_number']}, active_margin={still_v1['marginApparel']}",
        )

        # Simulate concurrent second user (Admin) also creating draft from v1
        draft_admin = store.create_rule_draft(
            channel_key="MYNTRA",
            effective_month="April",
            effective_year=2026,
            new_value={**new_myntra_apr, "marginApparel": 0.17},
            expected_version_number=1,
            actor_email="admin@dyno.local",
            change_reason="Concurrent admin edit",
        )

        # Editor activates draft_editor first -> succeeds (v1 -> v2)
        act_res = store.activate_rule_version(draft_editor["rule_id"], draft_editor["version_id"], "editor@dyno.local")
        # Admin attempts to activate stale draft_admin (based on v1 while active is now v2) -> MUST FAIL with RULE_EDIT_CONFLICT!
        conflict_caught = False
        try:
            store.activate_rule_version(draft_admin["rule_id"], draft_admin["version_id"], "admin@dyno.local")
        except RuntimeError as e:
            conflict_caught = "RULE_EDIT_CONFLICT" in str(e)

        # Also stale draft creation with expected_version_number=1 must fail with RULE_EDIT_CONFLICT
        stale_draft_caught = False
        try:
            store.create_rule_draft("MYNTRA", "April", 2026, new_myntra_apr, expected_version_number=1, actor_email="admin@dyno.local")
        except RuntimeError as e:
            stale_draft_caught = "RULE_EDIT_CONFLICT" in str(e)

        check(
            "T2.3: Explicit activation & concurrent-edit conflict detection (RULE_EDIT_CONFLICT)",
            act_res["success"] is True
            and act_res["active_version_number"] == 2
            and conflict_caught is True
            and stale_draft_caught is True,
            f"activated_v={act_res['active_version_number']}, activation_conflict={conflict_caught}, draft_conflict={stale_draft_caught}",
        )

        # Recoverable rollback back to v1 (0.15 / 0.10)
        rb_res = store.rollback_rule_version(draft_editor["rule_id"], target_version_number=1, actor_email="admin@dyno.local", reason="Revert test edit")
        after_rb = store.list_active_rules(effective_year=2026, channel_key="MYNTRA")["rules"]["MYNTRA"]["April"]
        hist = store.get_rule_history(rule_id=draft_editor["rule_id"])
        check(
            "T2.4: Recoverable rollback restores v1 values & preserves immutable version history",
            rb_res["success"] is True
            and after_rb["marginApparel"] == 0.15
            and len(hist) >= 3
            and hist[0]["previous_value"]["marginApparel"] == 0.16
            and hist[0]["new_value"]["marginApparel"] == 0.15,
            f"restored_margin={after_rb['marginApparel']}, history_entries={len(hist)}",
        )

        # Non-destructive browser-local comparison & migration preview
        local_browser_rules = json.loads(json.dumps(active_initial["rules"]))
        local_browser_rules["AMAZON"]["April"]["marketing"] = 0.25  # Browser diff vs central 0.22
        local_browser_rules["D2C"]["May"]["logistics"] = "Rs. 115/Order"
        cmp_prev = store.compare_local_rules(local_browser_rules, effective_year=2026)
        central_unchanged = store.list_active_rules(effective_year=2026, channel_key="AMAZON")["rules"]["AMAZON"]["April"]["marketing"] == 0.22
        check(
            "T2.5: Browser-local rule comparison detects 2 conflicts without auto-uploading or mutating DB",
            cmp_prev["read_only_preview"] is True
            and cmp_prev["auto_migrated"] is False
            and cmp_prev["conflict_count"] == 2
            and cmp_prev["identical_rules_count"] == 61
            and central_unchanged is True,
            f"conflicts={cmp_prev['conflict_count']}, identical={cmp_prev['identical_rules_count']}",
        )

        # End-to-End Flask RBAC & Feature Flag Enforcement on /api/finance/rules/*
        import auth_store
        import server as dyno_server

        auth_store._store_instance = None
        auth_db = auth_store.get_auth_store()
        auth_db.create_user("Editor User", "editor@2a4.local", "TempPass!2026", "active", [], "admin@2a4.local", role="editor")
        auth_db.create_user("Finance Reader", "finreader@2a4.local", "TempPass!2026", "active", ["dashboard", "finance"], "admin@2a4.local", role="reader")
        auth_db.create_user("Dashboard Only Reader", "dashreader@2a4.local", "TempPass!2026", "active", ["dashboard"], "admin@2a4.local", role="reader")

        client = dyno_server.app.test_client()

        def login_rot(email):
            r = client.post("/api/auth/login", json={"email": email, "password": "TempPass!2026"})
            tok = r.get_json()["token"]
            r2 = client.post("/api/auth/change-password", headers={"Authorization": f"Bearer {tok}"}, json={"current_password": "TempPass!2026", "new_password": "RotatedPass!2026"})
            return r2.get_json()["token"]

        ed_tok = login_rot("editor@2a4.local")
        fin_rd_tok = login_rot("finreader@2a4.local")
        dash_rd_tok = login_rot("dashreader@2a4.local")

        # Feature flag OFF -> 403 FEATURE_DISABLED
        r_off = client.get("/api/finance/rules", headers={"Authorization": f"Bearer {ed_tok}"})
        r_unauth = client.get("/api/finance/rules")

        # Enable flag ONLY in this isolated test process to verify RBAC matrix
        os.environ["DYNO_V2_SHARED_FINANCE_RULES"] = "1"
        r_dash_rd_get = client.get("/api/finance/rules", headers={"Authorization": f"Bearer {dash_rd_tok}"})
        r_fin_rd_get = client.get("/api/finance/rules", headers={"Authorization": f"Bearer {fin_rd_tok}"})
        r_fin_rd_draft = client.post("/api/finance/rules/draft", headers={"Authorization": f"Bearer {fin_rd_tok}"}, json={})
        r_fin_rd_cmp = client.post("/api/finance/rules/compare-local", headers={"Authorization": f"Bearer {fin_rd_tok}"}, json={"local_rules": {}})
        r_ed_get = client.get("/api/finance/rules", headers={"Authorization": f"Bearer {ed_tok}"})
        r_ed_cmp = client.post("/api/finance/rules/compare-local", headers={"Authorization": f"Bearer {ed_tok}"}, json={"local_rules": local_browser_rules})
        os.environ.pop("DYNO_V2_SHARED_FINANCE_RULES", None)

        check(
            "T2.6: Flask RBAC & flag gating (Unauth 401, Flag-Off 403, Non-Finance Reader 403, Finance Reader read-only, Editor full)",
            r_unauth.status_code == 401
            and r_off.status_code == 403
            and (r_off.get_json() or {}).get("code") == "FEATURE_DISABLED"
            and r_dash_rd_get.status_code == 403
            and r_fin_rd_get.status_code == 200
            and r_fin_rd_draft.status_code == 403
            and r_fin_rd_cmp.status_code == 403
            and r_ed_get.status_code == 200
            and r_ed_cmp.status_code == 200,
            f"statuses=(unauth={r_unauth.status_code}, off={r_off.status_code}, dash_rd={r_dash_rd_get.status_code}, fin_rd_get={r_fin_rd_get.status_code}, fin_rd_mut={r_fin_rd_draft.status_code}, ed_get={r_ed_get.status_code})",
        )

    # =========================================================================
    # 3. Tasks 3, 4, 5 & 6 (Node ESM Verification & Exact Side-by-Side Comparisons)
    # =========================================================================
    js_res = run_node_esm_checks()

    t3 = js_res["task3"]
    check(
        "T3.1: Cancellation hydration preserves is_manual_upload across reload/sessions",
        t3["manualPreserved"] is True,
        "manual=True, legacy=False preserved cleanly",
    )
    check(
        "T3.2: All 6 cancellation availability states verified & missing file NEVER treated as confirmed zero",
        t3["states"]["available"] == "DATA_AVAILABLE"
        and t3["states"]["confirmedZero"] == "CONFIRMED_ZERO"
        and t3["states"]["missing"] == "MISSING_SOURCE_FILE"
        and t3["states"]["missingIsZeroConfirmed"] is False
        and t3["states"]["incomplete"] == "INCOMPLETE_UPLOAD"
        and t3["states"]["invalid"] == "INVALID_SOURCE_FILE"
        and t3["states"]["novException"] == "APPROVED_BUSINESS_EXCEPTION",
        f"states={t3['states']}",
    )
    check(
        "T3.3: July default fallback does not leak & November 2026 zero lock blocks all override attempts",
        t3["julyLeakedToAugust"] == 0
        and t3["novFilteredCount"] == 0
        and t3["novMetricsCancUnits"] == 0
        and t3["novMetricsCancRev"] == 0
        and t3["states"]["novBlockedCount"] == 1,
        f"july_leak={t3['julyLeakedToAugust']}, nov_units={t3['novMetricsCancUnits']}, blocked={t3['states']['novBlockedCount']}",
    )

    t4 = js_res["task4"]
    check(
        "T4: Hidden inherited filter mismatch detected, cancellations never allocated to divisions/categories, before/after computed",
        t4["hasFilterMismatch"] is True
        and len(t4["hiddenInheritedFilters"]) == 1
        and t4["hiddenInheritedFilters"][0]["key"] == "division"
        and t4["reliableDimensionSupport"]["division"] is False
        and t4["reliableDimensionSupport"]["category"] is False
        and t4["reliableDimensionSupport"]["gender"] is False
        and t4["before"]["grossRevenue"] == 5000
        and t4["afterIsolated"]["grossRevenue"] == 10000
        and t4["before"]["realizationRate"] == 50.0
        and t4["afterIsolated"]["realizationRate"] == 75.0,
        f"before_realization={t4['before']['realizationRate']}%, after_isolated={t4['afterIsolated']['realizationRate']}%",
    )

    t5 = js_res["task5"]
    check(
        "T5: All Channels legacy zero-sales phantom inflation reproduced (155.6%) & V2 sums to exact 100.0% with division-weighted margin",
        len(t5["zeroSalesChannelsInflatedByLegacy"]) == 5
        and t5["legacyWeightInflationFactorPct"] == 155.6
        and t5["proposedWeightSumPct"] == 100.0
        and t5["myntraDetail"]["apparelShare"] == 80.0
        and t5["myntraDetail"]["footwearShare"] == 20.0
        and t5["myntraDetail"]["marginINR"] == 7000,  # 40000*0.15 + 10000*0.10 = 6000 + 1000 = 7000 (vs legacy 50/50 = 6250)
        f"legacy_weight={t5['legacyWeightInflationFactorPct']}%, proposed_weight={t5['proposedWeightSumPct']}%, myntra_margin_v2={t5['myntraDetail']['marginINR']}",
    )

    t6 = js_res["task6"]
    t6_margin = next(c for c in t6["comparison"] if c["metric"] == "Margin")
    t6_mkt = next(c for c in t6["comparison"] if c["metric"] == "Marketing")
    check(
        "T6: Multi-month rule engine replaces legacy first-month rule (April) with per-month effective rules (April + Sept)",
        t6["legacyRuleMonthApplied"] == "April"
        and t6_margin["legacyINR"] == 12500   # Legacy: 100k * 12.5% (April 50/50)
        and t6_margin["proposedINR"] == 7500  # Proposed: 50k*15% (Apr Apparel) + 50k*0% (Sept) = 7500
        and t6_mkt["legacyINR"] == 15000      # Legacy: 100k * 15% (April)
        and t6_mkt["proposedINR"] == 16500,   # Proposed: 50k*15% (Apr) + 50k*18% (Sept) = 7500 + 9000 = 16500
        f"margin(legacy={t6_margin['legacyINR']}, v2={t6_margin['proposedINR']}), mkt(legacy={t6_mkt['legacyINR']}, v2={t6_mkt['proposedINR']})",
    )

    # Live local isolated daemon check
    live_ok = False
    try:
        urllib.request.urlopen("http://localhost:5001/api/finance/rules", timeout=3)
    except urllib.error.HTTPError as he:
        live_ok = he.code == 401
    except Exception:
        live_ok = False
    check(
        "LIVE: Isolated localhost:5001 registers /api/finance/rules and enforces 401 unauthenticated",
        live_ok,
        "http://localhost:5001/api/finance/rules -> 401",
    )

    passed = sum(1 for _, s, _ in RESULTS if s == "PASS")
    total = len(RESULTS)
    print(f"\n=== PHASE 2A.4 SUMMARY: {passed}/{total} PASSED ===")
    print("=== TASK 5 COMPARISON JSON ===")
    print(json.dumps(t5["comparison"]))
    print("=== TASK 6 COMPARISON JSON ===")
    print(json.dumps(t6["comparison"]))
    if passed != total:
        sys.exit(1)


if __name__ == "__main__":
    run_all_tests()
