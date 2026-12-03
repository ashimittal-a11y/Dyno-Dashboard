import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

import openpyxl

ROOT = r"C:\Users\ayush.tyagi\Downloads\Dyno-Dashboard"
sys.path.insert(0, ROOT)

TMP_DIR = tempfile.mkdtemp(prefix="dyno_2a2_test_")
TMP_AUTH_DB = os.path.join(TMP_DIR, "auth.db")
TMP_SYNC_DB = os.path.join(TMP_DIR, "sync.db")

os.environ["DYNO_AUTH_STORE"] = "sqlite"
os.environ["DYNO_AUTH_SQLITE_PATH"] = TMP_AUTH_DB
os.environ["DYNO_SYNC_LOCK_DB_PATH"] = TMP_SYNC_DB
os.environ["DYNO_ISOLATED_MODE"] = "1"
os.environ["DYNO_DISABLE_BACKGROUND_SYNC"] = "1"
os.environ["DYNO_ALLOW_PROD_WRITES"] = "0"
os.environ["DYNO_EXCLUDE_CONFIG_ARCHIVES"] = "0"

import auth_store
import data_integrity
import server
import sync_reliability
import sync_worker

passed = 0
failed = 0


def check(name, cond, detail=""):
    global passed, failed
    if cond:
        passed += 1
        print(f"  [PASS] {name}" + (f" ({detail})" if detail else ""))
    else:
        failed += 1
        print(f"  [FAIL] {name}" + (f" ({detail})" if detail else ""))


def make_mock_orders():
    return [
        # Legitimate order with 2 IDENTICAL SKUs (distinct orderItemCodes!)
        {
            "code": "NYK-100",
            "channel": "NYKAA",
            "created": 1796280000000,
            "saleOrderItems": [
                {"code": "NYK-100~1-1", "itemSku": "TBCABS001632-BLUE-8", "sellingPrice": 495.0, "maxRetailPrice": 1499.0},
                {"code": "NYK-100~1-2", "itemSku": "TBCABS001632-BLUE-8", "sellingPrice": 495.0, "maxRetailPrice": 1499.0},
            ],
        },
        # Myntra order establishing 50% avg discount
        {
            "code": "MYN-200",
            "channel": "MYNTRA_ONLINE",
            "created": 1796280100000,
            "saleOrderItems": [
                {"code": "MYN-200~1-1", "itemSku": "PGDNGA003012-DK. BLUE-3-4Y", "sellingPrice": 500.0, "maxRetailPrice": 1000.0},
            ],
        },
        # Exact duplicate orderItemCode injected by a flaky upstream pagination overlap
        {
            "code": "MYN-200",
            "channel": "MYNTRA_ONLINE",
            "created": 1796280100000,
            "saleOrderItems": [
                {"code": "MYN-200~1-1", "itemSku": "PGDNGA003012-DK. BLUE-3-4Y", "sellingPrice": 500.0, "maxRetailPrice": 1000.0},
            ],
        },
    ]


def main():
    print("=" * 78)
    print("DYNO 2.0 — PHASE 2A.2 DATA INTEGRITY, SYNC RELIABILITY & KPI PARITY SUITE")
    print("=" * 78)

    # ------------------------------------------------------------------
    # 1. Repeated Sync with Identical Data (Idempotency) & Repeated SKUs
    # ------------------------------------------------------------------
    print("\n[1] Idempotent Sync, Repeated Identical SKUs & Order-Line Dedup")
    lease_store = sync_reliability.SqliteSyncLeaseStore(TMP_SYNC_DB, default_ttl_seconds=30)
    persisted_calls = []

    def mock_persist(fname, rows, checksum):
        persisted_calls.append((fname, len(rows), checksum))
        return {"saved": True}

    res1 = sync_worker.execute_sync_pipeline(
        fetch_orders_fn=make_mock_orders,
        persist_rows_fn=mock_persist,
        lease_store=lease_store,
        file_name="[REALTIME_SYNC] 03 Dec 2026",
        sleep_fn=lambda _: None,
    )
    check(
        "First sync keeps BOTH legit identical SKUs (NYK-100~1-1 & ~1-2) and removes 1 duplicate orderItemCode",
        res1["success"] is True and res1["rows"] == 3 and res1["duplicates_removed"] == 1 and res1["idempotent_noop"] is False,
        f"rows={res1.get('rows')}, dups={res1.get('duplicates_removed')}",
    )
    check("First sync persisted exactly once", len(persisted_calls) == 1)

    # Repeated sync with identical data -> idempotent_noop=True, ZERO extra DB writes!
    res2 = sync_worker.execute_sync_pipeline(
        fetch_orders_fn=make_mock_orders,
        persist_rows_fn=mock_persist,
        lease_store=lease_store,
        file_name="[REALTIME_SYNC] 03 Dec 2026",
        sleep_fn=lambda _: None,
    )
    check(
        "Repeated sync with identical data is idempotent_noop (zero redundant writes)",
        res2["success"] is True and res2["idempotent_noop"] is True and len(persisted_calls) == 1,
        f"idempotent_noop={res2.get('idempotent_noop')}, persist_calls={len(persisted_calls)}",
    )

    # ------------------------------------------------------------------
    # 2. Two Simultaneous Sync Requests (Multi-Thread + Cross-Process!)
    # ------------------------------------------------------------------
    print("\n[2] Concurrent Sync Locking (Multi-Thread & True Cross-Process)")
    barrier = threading.Event()
    started = threading.Event()

    def slow_fetch():
        started.set()
        barrier.wait(timeout=5)
        return make_mock_orders()

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(
            sync_worker.execute_sync_pipeline,
            slow_fetch,
            mock_persist,
            lease_store,
            "concurrent_lock_test",
            30,
            1,
            0.01,
            lambda _: None,
            "[REALTIME_SYNC] 03 Dec 2026",
        )
        started.wait(timeout=3)
        f2 = pool.submit(
            sync_worker.execute_sync_pipeline,
            make_mock_orders,
            mock_persist,
            lease_store,
            "concurrent_lock_test",
            30,
            1,
            0.01,
            lambda _: None,
            "[REALTIME_SYNC] 03 Dec 2026",
        )
        r2 = f2.result(timeout=5)
        barrier.set()
        r1 = f1.result(timeout=5)

    check(
        "Simultaneous in-process sync: 1 succeeds, 2nd skipped with SYNC_IN_PROGRESS",
        r1["success"] and not r1.get("skipped") and r2["success"] and r2.get("skipped") and r2.get("code") == "SYNC_IN_PROGRESS",
        f"r1_skipped={r1.get('skipped')}, r2_code={r2.get('code')}",
    )

    # True cross-process lock verification via child Python OS process!
    acq, lease_parent = lease_store.acquire(lock_name="cross_proc_lock", ttl_seconds=30)
    child_code = (
        f"import sys; sys.path.insert(0, r'{ROOT}'); "
        f"import sync_reliability; "
        f"s = sync_reliability.SqliteSyncLeaseStore(r'{TMP_SYNC_DB}'); "
        f"ok, info = s.acquire(lock_name='cross_proc_lock', ttl_seconds=30); "
        f"print('ACQ=' + str(ok))"
    )
    child_proc = subprocess.run([sys.executable, "-c", child_code], capture_output=True, text=True, timeout=15)
    lease_store.release("cross_proc_lock", lease_parent["owner_id"])
    check(
        "True cross-process OS lock blocks second OS process while lease is active",
        acq is True and "ACQ=False" in child_proc.stdout,
        f"child_out={child_proc.stdout.strip()}",
    )

    # ------------------------------------------------------------------
    # 3. Interrupted Sync & Stale Lock Recovery + Timeout Retry
    # ------------------------------------------------------------------
    print("\n[3] Interrupted Halfway Recovery & Network Timeout Retry")
    # 3a. Interrupted halfway (raises RuntimeError mid-persist) -> lock MUST be released in finally!
    def failing_persist(*_):
        raise RuntimeError("Simulated mid-sync crash")

    crashed = False
    try:
        sync_worker.execute_sync_pipeline(
            fetch_orders_fn=make_mock_orders,
            persist_rows_fn=failing_persist,
            lease_store=lease_store,
            lock_name="interrupt_test_lock",
            sleep_fn=lambda _: None,
        )
    except RuntimeError:
        crashed = True
    check(
        "Interrupted sync releases lock cleanly in finally block",
        crashed and lease_store.get_active_lock("interrupt_test_lock") is None,
    )

    # 3b. Simulate hard SIGKILL leaving an un-released stale lock (TTL=1s) -> reclaimed after expiry!
    acq_stale, _ = lease_store.acquire(lock_name="stale_crash_lock", ttl_seconds=1)
    time.sleep(1.2)
    acq_reclaimed, reclaimed_lease = lease_store.acquire(lock_name="stale_crash_lock", ttl_seconds=30)
    lease_store.release("stale_crash_lock", reclaimed_lease["owner_id"])
    check("Stale lock from crashed worker is automatically reclaimed after TTL expiry", acq_stale and acq_reclaimed)

    # 3c. Network timeout x2 followed by recovery on 3rd attempt
    timeout_counter = {"n": 0}
    sleep_delays = []

    def flaky_fetch():
        timeout_counter["n"] += 1
        if timeout_counter["n"] <= 2:
            raise TimeoutError("Simulated Uniware socket timeout")
        return make_mock_orders()

    res_retry = sync_worker.execute_sync_pipeline(
        fetch_orders_fn=flaky_fetch,
        persist_rows_fn=mock_persist,
        lease_store=lease_store,
        lock_name="retry_test_lock",
        max_retries=3,
        retry_base_delay=0.25,
        sleep_fn=lambda d: sleep_delays.append(d),
    )
    check(
        "Network timeout x2 retries with exponential backoff and succeeds on attempt 3",
        res_retry["success"] is True and res_retry["attempts"] == 3 and sleep_delays == [0.25, 0.5],
        f"attempts={res_retry.get('attempts')}, delays={sleep_delays}",
    )

    # Non-retryable 403 fails immediately without retrying
    non_retry_calls = {"n": 0}
    def forbidden_fn():
        non_retry_calls["n"] += 1
        raise urllib.error.HTTPError("https://example.test", 403, "Forbidden", {}, None)
    try:
        sync_reliability.execute_with_retry(forbidden_fn, max_retries=3, sleep_fn=lambda _: None)
    except urllib.error.HTTPError:
        pass
    check("Non-retryable HTTP 403 fails immediately (1 attempt, no spin)", non_retry_calls["n"] == 1)

    # ------------------------------------------------------------------
    # 4. Archive Records Mixed With Valid Sales & Feature Flag Default State
    # ------------------------------------------------------------------
    print("\n[4] [CONFIG] Archive Exclusion Feature Flag & Exact Financial Impact")
    check("Feature flag DYNO_EXCLUDE_CONFIG_ARCHIVES is DISABLED by default", data_integrity.is_exclude_config_archives_enabled() is False)
    check(
        "With flag OFF (default), [CONFIG] duplicate archive classified as sales_current (100% baseline parity)",
        auth_store.classify_uploaded_file("[CONFIG] duplicate archive [REALTIME_SYNC] 03 Dec 2026 abc") == "sales_current",
    )

    # Turn flag ON temporarily in test env
    os.environ["DYNO_EXCLUDE_CONFIG_ARCHIVES"] = "1"
    try:
        check(
            "With flag ON, [CONFIG] duplicate archive classified as excluded_config",
            auth_store.classify_uploaded_file("[CONFIG] duplicate archive [REALTIME_SYNC] 03 Dec 2026 abc") == "excluded_config",
        )
        check(
            "With flag ON, legitimate sales / [RECO] / [REALTIME_SYNC] / [RETURN] / [CANCELLATION] remain untouched",
            auth_store.classify_uploaded_file("03Dec_Sales.xlsx") == "sales_current"
            and auth_store.classify_uploaded_file("[RECO] August 2026 Reconciled Sales") == "sales_current"
            and auth_store.classify_uploaded_file("[REALTIME_SYNC] 03 Dec 2026") == "sales_current"
            and auth_store.classify_uploaded_file("[RETURN] July.xlsx") == "returns"
            and auth_store.classify_uploaded_file("[CANCELLATION] October 2026") == "cancellations",
        )
    finally:
        os.environ["DYNO_EXCLUDE_CONFIG_ARCHIVES"] = "0"

    # Row-by-row archive verification with mixed duplicates + 1 unique unmatched row + 1 missing-ID row
    active_sales_fixture = [
        {"orderItemCode": "NYK-48255745~1-1", "orderCode": "NYK-48255745", "item_color": "TBCABS001632-BLUE", "item_type_size": "8", "priceVal": 495.0, "parsedDate": "2026-12-02T18:30:24.000Z", "channel_name": "NYKAA", "division": "FOOTWEAR", "categories": "CASUAL SHOES"},
        {"orderItemCode": "MYN-1001~1-1", "orderCode": "MYN-1001", "item_color": "PGDNGA003012-DK. BLUE", "item_type_size": "3-4Y", "priceVal": 1200.0, "parsedDate": "2026-12-02T19:00:00.000Z", "channel_name": "MYNTRA", "division": "APPAREL", "categories": "DUNGAREE"},
    ]
    archive_fixture = [
        # Exact duplicate of active row 1
        {"orderItemCode": "NYK-48255745~1-1", "orderCode": "NYK-48255745", "item_color": "TBCABS001632-BLUE", "item_type_size": "8", "priceVal": 495.0, "parsedDate": "2026-12-02T18:30:24.000Z", "channel_name": "NYKAA", "division": "FOOTWEAR", "categories": "CASUAL SHOES"},
        # Unmatched row (must NOT be falsely counted as confirmed duplicate!)
        {"orderItemCode": "AMZ-9999~1-1", "orderCode": "AMZ-9999", "item_color": "SKU-UNIQ-1", "item_type_size": "6", "priceVal": 800.0, "parsedDate": "2026-12-02T20:00:00.000Z", "channel_name": "AMAZON", "division": "FOOTWEAR", "categories": "SHOES"},
        # Missing orderItemCode row (flagged as missing ID, NOT assumed duplicate!)
        {"orderCode": "NO-ID-1", "item_color": "SKU-NOID-1", "item_type_size": "4-5Y", "priceVal": 600.0, "parsedDate": "2026-12-02T20:05:00.000Z", "channel_name": "D2C", "division": "APPAREL", "categories": "DRESS"},
    ]
    impact = data_integrity.analyze_archive_duplicates(archive_fixture, active_sales_fixture)
    check(
        "Archive analyzer distinguishes exact duplicates (1), unmatched unique (1), and missing-ID (1) without assumptions",
        impact["confirmed_duplicate_count"] == 1
        and impact["unmatched_unique_count"] == 1
        and impact["missing_order_item_id_count"] == 1
        and impact["confirmed_duplicate_revenue"] == 495.0,
        str(impact),
    )

    # ------------------------------------------------------------------
    # 5. Sales & Returns Duplicate Upload Detection (Backend + Frontend JS)
    # ------------------------------------------------------------------
    print("\n[5] Sales & Returns Duplicate Upload Detection & Missing ID Handling")
    client = server.app.test_client()
    fake_admin = {"id": "adm", "full_name": "Admin", "email": "manannegi17@gmail.com", "role": "admin", "status": "active", "must_change_password": False, "permissions": list(auth_store.VALID_SECTIONS)}
    admin_hdr = {"Authorization": "Bearer MOCK_ADMIN"}

    with patch.object(auth_store, "verify_supabase_admin_token", return_value=fake_admin):
        r_ed = client.post("/api/admin/users", headers=admin_hdr, json={"full_name": "Ed", "email": "ed2@test.local", "password": "TempPassword123!", "role": "editor", "status": "active", "permissions": []})
        r_rd = client.post("/api/admin/users", headers=admin_hdr, json={"full_name": "Rd", "email": "rd2@test.local", "password": "TempPassword123!", "role": "reader", "status": "active", "permissions": ["dashboard"]})

    ed_tok = client.post("/api/auth/login", json={"email": "ed2@test.local", "password": "TempPassword123!"}).get_json()["token"]
    ed_tok = client.post("/api/auth/change-password", headers={"Authorization": f"Bearer {ed_tok}"}, json={"current_password": "TempPassword123!", "new_password": "EdStrong99!"}).get_json()["token"]
    ed_hdr = {"Authorization": f"Bearer {ed_tok}"}

    rd_tok = client.post("/api/auth/login", json={"email": "rd2@test.local", "password": "TempPassword123!"}).get_json()["token"]
    rd_tok = client.post("/api/auth/change-password", headers={"Authorization": f"Bearer {rd_tok}"}, json={"current_password": "TempPassword123!", "new_password": "RdStrong99!"}).get_json()["token"]
    rd_hdr = {"Authorization": f"Bearer {rd_tok}"}

    # RBAC check on new /api/editor/uploads/check-duplicate endpoint
    check("Unauthenticated /api/editor/uploads/check-duplicate -> 401", client.post("/api/editor/uploads/check-duplicate", json={}).status_code == 401)
    check("Reader blocked from /api/editor/uploads/check-duplicate -> 403", client.post("/api/editor/uploads/check-duplicate", headers=rd_hdr, json={"file_name": "a.xlsx", "rows": []}).status_code == 403)

    # Duplicate manual sales check via Editor endpoint
    r_dup_sales = client.post("/api/editor/uploads/check-duplicate", headers=ed_hdr, json={
        "file_name": "02Dec_Sales.xlsx",
        "file_checksum": "sha256_demo_1",
        "upload_type": "sales",
        "existing_files_meta": [{"name": "02Dec_Sales.xlsx", "file_checksum": "sha256_demo_1"}],
        "existing_rows": active_sales_fixture,
        "rows": [
            {"orderItemCode": "NYK-48255745~1-1", "item_color": "TBCABS001632-BLUE", "parsedDate": "2026-12-02T18:30:24.000Z", "priceVal": 495.0},
            {"item_color": "SKU-REPEAT", "parsedDate": "2026-12-02T19:00:00.000Z", "priceVal": 700.0},
            {"item_color": "SKU-REPEAT", "parsedDate": "2026-12-02T19:00:00.000Z", "priceVal": 700.0},
        ],
    })
    rep_s = (r_dup_sales.get_json() or {}).get("report", {})
    check(
        "Duplicate manual sales file detected (checksum + 1 confirmed order-line dup + 2 ambiguous missing-ID rows preserved)",
        r_dup_sales.status_code == 200
        and rep_s.get("exact_checksum_match") is True
        and rep_s.get("confirmed_duplicate_line_count") == 1
        and rep_s.get("missing_order_id_count") == 2
        and "2026-12-02" in rep_s.get("overlapping_dates", []),
        str(rep_s),
    )

    # Duplicate returns file check via Editor endpoint
    r_dup_ret = client.post("/api/editor/uploads/check-duplicate", headers=ed_hdr, json={
        "file_name": "Nov_Returns.xlsx",
        "file_checksum": "sha256_ret_1",
        "upload_type": "returns",
        "existing_files_meta": [{"name": "[RETURN] Nov_Returns.xlsx"}],
        "existing_rows": [{"orderItemCode": "RET-101", "item_color": "SKU-1", "parsedDate": "2026-11-15T10:00:00.000Z", "return_qty": 1}],
        "rows": [{"orderItemCode": "RET-101", "item_color": "SKU-1", "parsedDate": "2026-11-15T10:00:00.000Z", "return_qty": 1}],
    })
    rep_r = (r_dup_ret.get_json() or {}).get("report", {})
    check(
        "Duplicate returns file detected (filename match + 1 confirmed duplicate line + date overlap)",
        r_dup_ret.status_code == 200 and rep_r.get("has_potential_duplicates") is True and rep_r.get("confirmed_duplicate_line_count") == 1,
        str(rep_r),
    )

    # Frontend JS module test (uploadDuplicateDetector.js) via Node ESM
    node_js_test = """
import { analyzeUploadDuplicates, computeFileChecksum } from './src/sync/uploadDuplicateDetector.js';
import { isExcludedConfigArchiveFile, isExcludeConfigArchivesEnabled } from './src/sync/supabaseSync.js';

const cs1 = await computeFileChecksum('sample-excel-bytes-v1');
const cs2 = await computeFileChecksum('sample-excel-bytes-v1');

// Legitimate repeated identical SKUs with DIFFERENT orderItemCodes -> 0 confirmed duplicates!
const legitReport = analyzeUploadDuplicates({
  fileName: '04Dec_Sales.xlsx',
  fileChecksum: 'fresh_hash',
  uploadType: 'sales',
  existingFiles: [{ name: '02Dec_Sales.xlsx' }],
  existingRows: [{ orderItemCode: 'ORD-1~1-1', item_color: 'SKU-A', parsedDate: '2026-12-02T10:00:00.000Z', priceVal: 500 }],
  candidateRows: [
    { orderItemCode: 'ORD-2~1-1', item_color: 'SKU-A', parsedDate: '2026-12-04T10:00:00.000Z', priceVal: 500 },
    { orderItemCode: 'ORD-2~1-2', item_color: 'SKU-A', parsedDate: '2026-12-04T10:00:00.000Z', priceVal: 500 },
  ],
  savedChecksums: {}
});

// Exact duplicate re-upload with renamed file -> caught via checksum!
const dupReport = analyzeUploadDuplicates({
  fileName: 'Renamed_Copy.xlsx',
  fileChecksum: cs1,
  uploadType: 'sales',
  existingFiles: [{ name: '02Dec_Sales.xlsx' }],
  existingRows: [{ orderItemCode: 'ORD-1~1-1', item_color: 'SKU-A', parsedDate: '2026-12-02T10:00:00.000Z', priceVal: 500 }],
  candidateRows: [
    { orderItemCode: 'ORD-1~1-1', item_color: 'SKU-A', parsedDate: '2026-12-02T10:00:00.000Z', priceVal: 500 },
    { item_color: 'SKU-NO-ID', parsedDate: '2026-12-02T11:00:00.000Z', priceVal: 600 },
  ],
  savedChecksums: { [cs2]: { fileName: '02Dec_Sales.xlsx', uploadedAt: '2026-12-02T12:00:00.000Z' } }
});

console.log(JSON.stringify({
  csMatch: cs1 === cs2 && cs1.length >= 16,
  legitHasDup: legitReport.hasPotentialDuplicates,
  legitConfDup: legitReport.confirmedDuplicateLineCount,
  dupExactCs: dupReport.exactChecksumMatch,
  dupConfLines: dupReport.confirmedDuplicateLineCount,
  dupMissingIds: dupReport.missingOrderIdCount,
  cfgDetected: isExcludedConfigArchiveFile('[CONFIG] duplicate archive [REALTIME_SYNC] 03 Dec 2026'),
  cfgLegitFalse: isExcludedConfigArchiveFile('[REALTIME_SYNC] 03 Dec 2026'),
  cfgFlagDefaultOff: isExcludeConfigArchivesEnabled() === false,
}));
"""
    proc_js = subprocess.run(["node", "--input-type=module", "-e", node_js_test], cwd=ROOT, capture_output=True, text=True, timeout=20)
    js_out = json.loads(proc_js.stdout.strip()) if proc_js.returncode == 0 and proc_js.stdout.strip() else {}
    check(
        "Frontend JS uploadDuplicateDetector preserves legit repeated SKUs & catches renamed checksum duplicates",
        js_out.get("csMatch") is True
        and js_out.get("legitHasDup") is False
        and js_out.get("legitConfDup") == 0
        and js_out.get("dupExactCs") is True
        and js_out.get("dupConfLines") == 1
        and js_out.get("dupMissingIds") == 1
        and js_out.get("cfgDetected") is True
        and js_out.get("cfgLegitFalse") is False
        and js_out.get("cfgFlagDefaultOff") is True,
        str(js_out),
    )

    # ------------------------------------------------------------------
    # 6. Full KPI Parity (Baseline vs Flag OFF vs Flag ON) & Nov 2026 Zero
    # ------------------------------------------------------------------
    print("\n[6] Full Multi-Section KPI Comparison (Flag OFF vs Flag ON) & Nov 2026 Zero")
    node_kpi_compare = """
import { calculateFinanceMetrics } from './src/finance/financeMetrics.js';
import { isExcludedConfigArchiveFile } from './src/sync/supabaseSync.js';

const files = [
  {
    name: '[REALTIME_SYNC] 03 Dec 2026',
    data: [
      { orderItemCode: 'NYK-1~1-1', item_color: 'SKU-F1', division: 'FOOTWEAR', categories: 'CASUAL SHOES', channel_name: 'NYKAA', priceVal: 495, fy: '2026', monthName: 'December', parsedDate: '2026-12-03T06:00:00.000Z' },
      { orderItemCode: 'MYN-2~1-1', item_color: 'SKU-A1', division: 'APPAREL', categories: 'DRESS', channel_name: 'MYNTRA', priceVal: 1200, fy: '2026', monthName: 'December', parsedDate: '2026-12-03T07:00:00.000Z' },
    ],
  },
  {
    name: '[CONFIG] duplicate archive [REALTIME_SYNC] 03 Dec 2026 abc',
    data: [
      { orderItemCode: 'NYK-1~1-1', item_color: 'SKU-F1', division: 'FOOTWEAR', categories: 'CASUAL SHOES', channel_name: 'NYKAA', priceVal: 495, fy: '2026', monthName: 'December', parsedDate: '2026-12-03T06:00:00.000Z' },
    ],
  },
  {
    name: 'FY25_April.xlsx',
    data: [
      { item_color: 'SKU-OLD', division: 'APPAREL', categories: 'DRESS', channel_name: 'MYNTRA', priceVal: 900, fy: '2025', monthName: 'April', parsedDate: '2025-04-10T06:00:00.000Z' },
    ],
  },
];
const returns = [
  { item_color: 'SKU-A1', return_qty: 1, channel_name: 'MYNTRA', return_type: 'Customer Return', price: 1200, total: 1200, fy: '2026', monthName: 'December' },
];
const novCancellations = [
  { item_color: 'SKU-F1', units: 2, price: 990, channel_name: 'NYKAA', month: 'November', fy: '2026', order_code: 'NOV-1', is_manual_upload: false },
];

function computeAll(excludeCfg) {
  const sales = files
    .filter(f => !(excludeCfg && isExcludedConfigArchiveFile(f.name)))
    .flatMap(f => f.data);
  const fy26 = sales.filter(r => r.fy === '2026');
  const fy25 = sales.filter(r => r.fy === '2025');
  const fin = calculateFinanceMetrics({ salesData: fy26, returnData: returns, cancellationData: novCancellations, allSalesData: fy26 });
  const byChannel = {};
  const byCategory = {};
  const bySku = {};
  let apparel = 0, footwear = 0;
  for (const r of fy26) {
    byChannel[r.channel_name] = (byChannel[r.channel_name] || 0) + r.priceVal;
    byCategory[r.categories] = (byCategory[r.categories] || 0) + r.priceVal;
    bySku[r.item_color] = (bySku[r.item_color] || 0) + 1;
    if (r.division === 'FOOTWEAR') footwear += 1; else apparel += 1;
  }
  return {
    grossRev: fin.gross.revenue,
    units: fin.gross.units,
    asp: Number((fin.gross.revenue / fin.gross.units).toFixed(2)),
    returnUnits: fin.returns.units,
    returnRev: fin.returns.revenue,
    novCancRev: fin.cancellations.revenue,
    netRev: fin.net.revenue,
    fy25Rev: fy25.reduce((a, b) => a + b.priceVal, 0),
    byChannel,
    byCategory,
    bySku,
    apparel,
    footwear,
  };
}

console.log(JSON.stringify({ flagOff: computeAll(false), flagOn: computeAll(true) }));
"""
    proc_kpi = subprocess.run(["node", "--input-type=module", "-e", node_kpi_compare], cwd=ROOT, capture_output=True, text=True, timeout=20)
    cmp_res = json.loads(proc_kpi.stdout.strip()) if proc_kpi.returncode == 0 and proc_kpi.stdout.strip() else {}
    off_k = cmp_res.get("flagOff", {})
    on_k = cmp_res.get("flagOn", {})
    check(
        "KPI comparison: Flag OFF includes archive (2190, 3u); Flag ON excludes ONLY confirmed duplicate (-495, -1u -> 1695, 2u), preserving returns, FY25, and Nov 2026 zero",
        off_k.get("grossRev") == 2190
        and off_k.get("units") == 3
        and on_k.get("grossRev") == 1695
        and on_k.get("units") == 2
        and off_k.get("returnRev") == on_k.get("returnRev") == 1200
        and off_k.get("novCancRev") == on_k.get("novCancRev") == 0
        and off_k.get("fy25Rev") == on_k.get("fy25Rev") == 900
        and on_k.get("netRev") == 495,
        f"OFF={off_k} | ON={on_k}",
    )

    # ------------------------------------------------------------------
    # 7. Local Performance Benchmark (10,000-row Dedup + Checksum + Upload Pre-Check)
    # ------------------------------------------------------------------
    print("\n[7] Local Performance Benchmark (10,000-Row Fixture)")
    big_rows = [
        {"orderItemCode": f"ORD-{i}~1-1", "orderCode": f"ORD-{i}", "item_color": f"SKU-{i % 500}", "item_type_size": "4-5Y", "channel_name": "MYNTRA", "parsedDate": f"2026-12-{(i % 28) + 1:02d}T10:00:00.000Z", "priceVal": 750.0}
        for i in range(10000)
    ]
    t0 = time.perf_counter()
    deduped_big, _ = data_integrity.deduplicate_order_lines(big_rows)
    t1 = time.perf_counter()
    _ = data_integrity.compute_rows_checksum(deduped_big)
    t2 = time.perf_counter()
    _ = data_integrity.check_upload_duplicates("big_10k.xlsx", "hash10k", big_rows[:2000], existing_rows=big_rows)
    t3 = time.perf_counter()
    dedup_ms = (t1 - t0) * 1000
    checksum_ms = (t2 - t1) * 1000
    precheck_ms = (t3 - t2) * 1000
    check(
        "10,000-row dedup + checksum + 2k/10k upload duplicate check completes fast (< 1500 ms total)",
        (dedup_ms + checksum_ms + precheck_ms) < 1500,
        f"dedup={dedup_ms:.1f}ms, checksum={checksum_ms:.1f}ms, precheck={precheck_ms:.1f}ms",
    )

    # Cleanup isolated temp dir
    try:
        shutil.rmtree(TMP_DIR, ignore_errors=True)
    except Exception:
        pass

    print("\n" + "=" * 78)
    print(f"PHASE 2A.2 TEST SUMMARY: {passed} PASSED, {failed} FAILED (TOTAL {passed + failed})")
    print("=" * 78)
    sys.exit(0 if failed == 0 else 1)


if __name__ == "__main__":
    main()
