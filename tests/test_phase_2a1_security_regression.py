import io
import json
import os
import re
import ssl
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
from unittest.mock import patch

import openpyxl

ROOT = r"C:\Users\ayush.tyagi\Downloads\Dyno-Dashboard"
sys.path.insert(0, ROOT)

# Force 100% isolated temporary SQLite DB — ZERO touches to production or even data/dyno_auth_local.db
TMP_DIR = tempfile.mkdtemp(prefix="dyno_2a1_test_")
TMP_DB = os.path.join(TMP_DIR, "isolated_test_auth.db")
os.environ["DYNO_AUTH_STORE"] = "sqlite"
os.environ["DYNO_AUTH_SQLITE_PATH"] = TMP_DB
os.environ["DYNO_ISOLATED_MODE"] = "1"
os.environ["DYNO_DISABLE_BACKGROUND_SYNC"] = "1"
os.environ["DYNO_ALLOW_PROD_WRITES"] = "0"
os.environ["DYNO_LOGIN_RATE_LIMIT_MAX"] = "5"
os.environ["DYNO_LOGIN_RATE_LIMIT_WINDOW_SEC"] = "60"

import auth_store
import auth_routes
import server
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


def main():
    print("=" * 76)
    print("DYNO 2.0 — PHASE 2A.1 ISOLATED SECURITY, SECRET SCAN & REGRESSION SUITE")
    print("=" * 76)

    # ------------------------------------------------------------------
    # 1. Secret Scanning — Compiled Frontend Bundle (dist/) & Source Tree
    # ------------------------------------------------------------------
    print("\n[1] Frontend Bundle (dist/) & Source Tree Secret Scan")
    # Build patterns dynamically so sensitive literal strings are never printed in output/logs
    forbidden_patterns = {
        "uniware_cred_1": re.compile(r"Toothless" + r"@2024@", re.I),
        "uniware_user": re.compile(r"ecommerce" + r"@purpleunited\.in", re.I),
        "admin_pwd": re.compile(r"Manan" + r"@dyno@17", re.I),
        "uniware_oauth_client": re.compile(r"my-trusted-client", re.I),
        "uniware_proxy_url": re.compile(r"/api/uniware/oauth", re.I),
    }

    dist_dir = os.path.join(ROOT, "dist")
    dist_hits = []
    dist_files_scanned = 0
    for dirpath, _, filenames in os.walk(dist_dir):
        for fn in filenames:
            if fn.endswith((".js", ".html", ".css", ".json")):
                dist_files_scanned += 1
                fpath = os.path.join(dirpath, fn)
                with open(fpath, "r", encoding="utf-8", errors="ignore") as f:
                    content = f.read()
                for pname, pat in forbidden_patterns.items():
                    if pat.search(content):
                        dist_hits.append((fn, pname))

    check(
        f"Compiled dist/ bundle ({dist_files_scanned} files) contains ZERO exposed secrets/Uniware OAuth strings",
        len(dist_hits) == 0,
        f"hits={dist_hits}",
    )

    # Scan active source files (code + configs)
    src_hits = []
    active_files = [
        "auth_store.py",
        "auth_routes.py",
        "server.py",
        "sync_worker.py",
        "sync_worker.js",
        "export_tier_excel.py",
        "migrate_uploaded_files.py",
        "frontend-server.js",
        "vite.config.js",
        "vercel.json",
        ".env.example",
        os.path.join(".github", "workflows", "autonomous_sync.yml"),
    ]
    for dirpath, _, filenames in os.walk(os.path.join(ROOT, "src")):
        for fn in filenames:
            if fn.endswith((".js", ".jsx", ".css")):
                active_files.append(os.path.relpath(os.path.join(dirpath, fn), ROOT))

    for rel in active_files:
        fpath = os.path.join(ROOT, rel)
        if not os.path.exists(fpath):
            continue
        with open(fpath, "r", encoding="utf-8", errors="ignore") as f:
            content = f.read()
        for pname in ("uniware_cred_1", "uniware_user", "admin_pwd"):
            if forbidden_patterns[pname].search(content):
                src_hits.append((rel, pname))

    check(
        f"All active source/config files ({len(active_files)} files) contain ZERO hardcoded passwords/Uniware usernames",
        len(src_hits) == 0,
        f"hits={src_hits}",
    )

    # Verify .dockerignore excludes backend scripts & secrets
    with open(os.path.join(ROOT, ".dockerignore"), "r", encoding="utf-8") as f:
        dignore = f.read()
    check(
        ".dockerignore excludes *.py, sync_worker.js, migrations, data, .env",
        all(tok in dignore for tok in ("*.py", "sync_worker.js", "migrations", "data", ".env")),
    )

    # ------------------------------------------------------------------
    # 2. HTTPS Certificate Verification Check
    # ------------------------------------------------------------------
    print("\n[2] TLS / HTTPS Certificate Verification")
    check("auth_store._ssl_ctx enforces ssl.CERT_REQUIRED", auth_store._ssl_ctx.verify_mode == ssl.CERT_REQUIRED)
    check("sync_worker._SSL_CTX enforces ssl.CERT_REQUIRED", sync_worker._SSL_CTX.verify_mode == ssl.CERT_REQUIRED)
    check(
        "Global ssl._create_default_https_context is NOT _create_unverified_context",
        ssl._create_default_https_context != ssl._create_unverified_context,
    )

    # Verify no _create_unverified_context remains in Python backend
    tls_hits = []
    for pyf in ("auth_store.py", "auth_routes.py", "server.py", "sync_worker.py"):
        with open(os.path.join(ROOT, pyf), "r", encoding="utf-8") as f:
            if "_create_unverified_context" in f.read():
                tls_hits.append(pyf)
    check("Zero _create_unverified_context references in backend Python files", len(tls_hits) == 0, f"hits={tls_hits}")

    # ------------------------------------------------------------------
    # 3. Network, CORS, Security Headers & Isolated Prod-Write Guards
    # ------------------------------------------------------------------
    print("\n[3] CORS Allowlist, Security Headers & Local Isolation Safeguards")
    client = server.app.test_client()

    # Allowed origin
    r_ok = client.options("/api/auth/me", headers={"Origin": "https://dyno-dashboard.up.railway.app", "Access-Control-Request-Method": "GET"})
    check(
        "Allowed origin receives Access-Control-Allow-Origin",
        r_ok.headers.get("Access-Control-Allow-Origin") == "https://dyno-dashboard.up.railway.app",
        f"ACAO={r_ok.headers.get('Access-Control-Allow-Origin')}",
    )

    # Disallowed origin
    r_bad = client.options("/api/auth/me", headers={"Origin": "https://evil.example.com", "Access-Control-Request-Method": "GET"})
    check(
        "Unauthorized origin does NOT receive Access-Control-Allow-Origin",
        r_bad.headers.get("Access-Control-Allow-Origin") is None,
        f"ACAO={r_bad.headers.get('Access-Control-Allow-Origin')}",
    )

    # Security headers across /api/*
    r_hdr = client.get("/api/auth/me")
    check("Cache-Control: no-store set on /api/*", "no-store" in (r_hdr.headers.get("Cache-Control") or ""))
    check("X-Content-Type-Options: nosniff set", r_hdr.headers.get("X-Content-Type-Options") == "nosniff")
    check("X-Frame-Options: DENY set", r_hdr.headers.get("X-Frame-Options") == "DENY")
    check("Referrer-Policy: no-referrer set", r_hdr.headers.get("Referrer-Policy") == "no-referrer")

    # Legacy Uniware proxy blocked
    r_px = client.get("/api/uniware/oauth/token")
    check("Legacy /api/uniware/* proxy blocked -> 403 PROXY_DISABLED", r_px.status_code == 403 and (r_px.get_json() or {}).get("code") == "PROXY_DISABLED")

    # State-mutating GET rejected on /api/sync and /api/reconcile-yesterday
    r_sync_get = client.get("/api/sync")
    check("GET /api/sync rejected -> 405 Method Not Allowed", r_sync_get.status_code == 405, f"HTTP {r_sync_get.status_code}")
    r_rec_get = client.get("/api/reconcile-yesterday")
    check("GET /api/reconcile-yesterday rejected -> 405 Method Not Allowed", r_rec_get.status_code == 405, f"HTTP {r_rec_get.status_code}")

    # Auth happens BEFORE JSON parsing on report endpoints
    r_rep_unauth = client.post("/api/generate_report", data="not-json", content_type="text/plain")
    check("Unauthenticated /api/generate_report rejected 401 BEFORE JSON parsing", r_rep_unauth.status_code == 401, f"HTTP {r_rep_unauth.status_code}")
    r_wrep_unauth = client.post("/api/generate_weekly_business_report", data="not-json", content_type="text/plain")
    check("Unauthenticated /api/generate_weekly_business_report rejected 401 BEFORE JSON parsing", r_wrep_unauth.status_code == 401, f"HTTP {r_wrep_unauth.status_code}")

    # Isolated mode blocks accidental production Supabase writes
    prod_write_blocked = False
    try:
        auth_store.insert_supabase_uploaded_file("test.xlsx", 1, [{"a": 1}])
    except PermissionError:
        prod_write_blocked = True
    check("Isolated mode blocks auth_store.insert_supabase_uploaded_file", prod_write_blocked)

    sync_blocked = False
    try:
        sync_worker.execute_sync()
    except PermissionError:
        sync_blocked = True
    check("Isolated mode blocks sync_worker.execute_sync", sync_blocked)

    # ------------------------------------------------------------------
    # 4. Admin / Editor / Reader RBAC & Login Rate Limiting (Isolated SQLite)
    # ------------------------------------------------------------------
    print("\n[4] RBAC Roles, Permissions & Login Rate Limiting (Isolated Test DB)")
    admin_hdr = {"Authorization": "Bearer MOCK_ADMIN_JWT"}
    fake_admin = {
        "id": "admin-test",
        "full_name": "Administrator",
        "email": "manannegi17@gmail.com",
        "role": "admin",
        "status": "active",
        "must_change_password": False,
        "permissions": list(auth_store.VALID_SECTIONS),
    }

    with patch.object(auth_store, "verify_supabase_admin_token", return_value=fake_admin):
        # Admin access
        r = client.get("/api/admin/users", headers=admin_hdr)
        check("Admin GET /api/admin/users -> 200", r.status_code == 200)

        # Create Editor
        r = client.post("/api/admin/users", headers=admin_hdr, json={
            "full_name": "Test Editor",
            "email": "editor@isolated.test",
            "password": "TempPassword123!",
            "role": "editor",
            "status": "active",
            "permissions": [],
        })
        check("Admin creates Editor -> 201 with all 9 sections", r.status_code == 201 and len(r.get_json()["user"]["permissions"]) == 9)

        # Create Reader (Dashboard + Get Report only)
        r = client.post("/api/admin/users", headers=admin_hdr, json={
            "full_name": "Test Reader",
            "email": "reader@isolated.test",
            "password": "TempPassword123!",
            "role": "reader",
            "status": "active",
            "permissions": ["dashboard", "intelli_report"],
        })
        check("Admin creates Reader (dashboard + intelli_report) -> 201", r.status_code == 201)

    # Editor login & password change
    r = client.post("/api/auth/login", json={"email": "editor@isolated.test", "password": "TempPassword123!"})
    ed_tok = r.get_json()["token"]
    r = client.post("/api/auth/change-password", headers={"Authorization": f"Bearer {ed_tok}"}, json={
        "current_password": "TempPassword123!",
        "new_password": "EditorSecure99!",
    })
    ed_tok = r.get_json()["token"]
    ed_hdr = {"Authorization": f"Bearer {ed_tok}"}
    check("Editor login + password rotation succeeded", r.status_code == 200 and ed_tok.startswith("dyno_r_"))

    # Reader login & password change
    r = client.post("/api/auth/login", json={"email": "reader@isolated.test", "password": "TempPassword123!"})
    rd_tok = r.get_json()["token"]
    r = client.post("/api/auth/change-password", headers={"Authorization": f"Bearer {rd_tok}"}, json={
        "current_password": "TempPassword123!",
        "new_password": "ReaderSecure99!",
    })
    rd_tok = r.get_json()["token"]
    rd_hdr = {"Authorization": f"Bearer {rd_tok}"}
    check("Reader login + password rotation succeeded", r.status_code == 200 and rd_tok.startswith("dyno_r_"))

    # Verify Editor & Reader permissions
    check("Editor allowed /api/uniware/status -> 200 (backend_only=True, cancellation_sync=False)",
          (lambda resp: resp.status_code == 200 and resp.get_json().get("backend_only") is True and resp.get_json().get("cancellation_sync_enabled") is False)(client.get("/api/uniware/status", headers=ed_hdr)))
    check("Editor blocked /api/admin/users -> 403 ADMIN_REQUIRED", client.get("/api/admin/users", headers=ed_hdr).status_code == 403)
    check("Reader allowed dashboard -> 200", client.get("/api/reader/check-access/dashboard", headers=rd_hdr).status_code == 200)
    check("Reader blocked finance -> 403", client.get("/api/reader/check-access/finance", headers=rd_hdr).status_code == 403)
    check("Reader blocked /api/uniware/status -> 403", client.get("/api/uniware/status", headers=rd_hdr).status_code == 403)
    check("Reader blocked POST /api/sync -> 403", client.post("/api/sync", headers=rd_hdr).status_code == 403)
    check("Reader blocked POST /api/editor/files -> 403", client.post("/api/editor/files", headers=rd_hdr, json={"name": "x.xlsx", "data": []}).status_code == 403)

    # Login rate limiting test (DYNO_LOGIN_RATE_LIMIT_MAX=5)
    auth_routes._login_rate_limiter._buckets.clear()
    statuses = []
    for _ in range(6):
        rr = client.post("/api/auth/login", json={"email": "bruteforce@isolated.test", "password": "WrongPassword1!"})
        statuses.append(rr.status_code)
    check("Login rate limiter returns 429 on 6th rapid failed attempt", statuses[:5] == [401] * 5 and statuses[5] == 429, f"statuses={statuses}")

    # Safe error response verification (internal secret string MUST NOT leak!)
    with patch.object(auth_store, "verify_supabase_admin_token", return_value=fake_admin), \
         patch.object(auth_store.get_auth_store(), "list_users", side_effect=RuntimeError("INTERNAL_SECRET_DB_CONN_LEAK")):
        r_err = client.get("/api/admin/users", headers=admin_hdr)
        body_txt = r_err.get_data(as_text=True)
        check("HTTP 500 response does NOT leak internal exception details", r_err.status_code == 500 and "INTERNAL_SECRET_DB_CONN_LEAK" not in body_txt)

    # ------------------------------------------------------------------
    # 5. Mocked Uniware Integration & Sales Transformation Parity
    # ------------------------------------------------------------------
    print("\n[5] Mocked Uniware Integration & Transformation Parity")
    mock_uniware_orders = [
        {
            "code": "MYN-1001",
            "channel": "MYNTRA_ONLINE",
            "created": 1796280000000,  # deterministic timestamp
            "saleOrderItems": [
                {"code": "MYN-1001-1", "itemSku": "TESTSKU01-PINK-2-3Y", "sellingPrice": 500.0, "maxRetailPrice": 1000.0}
            ],
        },
        {
            "code": "AJIO-2001",
            "channel": "AJIO_DROPSHIP",
            "created": 1796280000000,
            "saleOrderItems": [
                {"code": "AJIO-2001-1", "itemSku": "TESTSKU02-BLUE-4-5Y", "sellingPrice": 0.0, "maxRetailPrice": 2000.0}
            ],
        },
    ]
    rows = sync_worker.transform_all_orders(mock_uniware_orders)
    check("Mocked Uniware transform produces 2 normalized rows", len(rows) == 2, f"len={len(rows)}")
    # Myntra avg discount = 1 - 500/1000 = 0.50 -> AJIO SP = 2000 * (1 - 0.50) = 1000.0
    ajio_row = next((x for x in rows if x["channel_name"] == "AJIO"), None)
    check("Dynamic Myntra discount pricing preserved on AJIO (SP = 1000.0)", ajio_row is not None and ajio_row["priceVal"] == 1000.0, f"ajio={ajio_row}")

    # Test authenticated Editor POST /api/sync with mocked execute_sync
    with patch.object(server, "execute_sync", return_value={"success": True, "orders": 2, "rows": 2}):
        r_sync = client.post("/api/sync", headers=ed_hdr)
        check("Authenticated Editor POST /api/sync succeeds with mocked Uniware", r_sync.status_code == 200 and r_sync.get_json().get("rows") == 2)

    # ------------------------------------------------------------------
    # 6. Reports & Unchanged KPI Parity Tests (Deterministic Fixtures)
    # ------------------------------------------------------------------
    print("\n[6] Existing Reports (.xlsx) & Unchanged KPI Parity Tests")
    sample_sales = [
        {"item_color": "SKU-A-RED", "priceVal": 1000.0, "division": "APPAREL", "categories": "DRESS", "channel_name": "MYNTRA", "parsedDate": "2026-07-05T10:00:00.000Z"},
        {"item_color": "SKU-A-RED", "priceVal": 1000.0, "division": "APPAREL", "categories": "DRESS", "channel_name": "MYNTRA", "parsedDate": "2026-07-10T10:00:00.000Z"},
        {"item_color": "SKU-B-BLUE", "priceVal": 500.0, "division": "FOOTWEAR", "categories": "SHOES", "channel_name": "AMAZON", "parsedDate": "2026-07-12T10:00:00.000Z"},
    ]
    sample_returns = [
        {"channel_name": "MYNTRA", "return_qty": 1, "parsedDate": "2026-07-06T10:00:00.000Z"},
    ]
    sample_inv = {"SKU-A-RED": 20, "SKU-B-BLUE": 5}

    # Inventory Report (.xlsx) — Editor allowed, Reader without inventory blocked
    r_inv_rd = client.post("/api/generate_report", headers=rd_hdr, json={
        "sales_data": sample_sales, "inventory_data": sample_inv, "start_month": "July", "end_month": "August", "year": "2026"
    })
    check("Reader without 'inventory' permission blocked from Intelli Inventory Report -> 403", r_inv_rd.status_code == 403)

    r_inv_ed = client.post("/api/generate_report", headers=ed_hdr, json={
        "sales_data": sample_sales, "inventory_data": sample_inv, "start_month": "July", "end_month": "August", "year": "2026"
    })
    wb1 = openpyxl.load_workbook(io.BytesIO(r_inv_ed.data)) if r_inv_ed.status_code == 200 else None
    check("Editor generates valid Intelli Inventory Report (.xlsx, 3 sheets)", wb1 is not None and len(wb1.sheetnames) == 3, f"sheets={wb1.sheetnames if wb1 else None}")

    # Weekly Business Report (.xlsx) — Reader WITH dashboard+intelli_report allowed!
    r_wk_rd = client.post("/api/generate_weekly_business_report", headers=rd_hdr, json={
        "sales_data": sample_sales, "returns_data": sample_returns, "month": "July", "year": "2026"
    })
    wb2 = openpyxl.load_workbook(io.BytesIO(r_wk_rd.data)) if r_wk_rd.status_code == 200 else None
    check("Reader (dashboard + intelli_report) generates Weekly Business Report (.xlsx)", wb2 is not None and len(wb2.sheetnames) >= 1)

    # Finance KPI & Channel Normalization parity via Node ESM check
    node_parity_script = """
import { calculateFinanceMetrics } from './src/finance/financeMetrics.js';
import { normalizeChannelName } from './src/sales/channelNormalization.js';

const sales = [
  { item_color: 'SKU-1', priceVal: 1000, channel_name: 'MYNTRA', monthName: 'July', fy: '2026' },
  { item_color: 'SKU-1', priceVal: 1000, channel_name: 'MYNTRA', monthName: 'July', fy: '2026' },
  { item_color: 'SKU-2', priceVal: 500, channel_name: 'AMAZON', monthName: 'July', fy: '2026' },
];
const returns = [
  { item_color: 'SKU-1', return_qty: 1, channel_name: 'MYNTRA', return_type: 'Customer Return', price: 1000, total: 1000 },
];
const cancellations = [
  { item_color: 'SKU-2', units: 1, price: 500, channel_name: 'AMAZON', month: 'July', fy: '2026', order_code: 'ORD-1', is_manual_upload: true },
];
const m = calculateFinanceMetrics({ salesData: sales, returnData: returns, cancellationData: cancellations, allSalesData: sales });

// Verify November 2026 zero cancellation preservation when not manually uploaded
const novCanc = [
  { item_color: 'SKU-2', units: 2, price: 900, channel_name: 'AMAZON', month: 'November', fy: '2026', order_code: 'ORD-NOV', is_manual_upload: false },
];
const mNov = calculateFinanceMetrics({ salesData: sales, returnData: [], cancellationData: novCanc, allSalesData: sales });

console.log(JSON.stringify({
  grossRev: m.gross.revenue,
  grossUnits: m.gross.units,
  returnRev: m.returns.revenue,
  cancRev: m.cancellations.revenue,
  netRev: m.net.revenue,
  netUnits: m.net.units,
  realization: Number(m.net.realizationRate.toFixed(2)),
  novCancRev: mNov.cancellations.revenue,
  normMyntra: normalizeChannelName('PUSPL__MYNTRA_ONLINE'),
  normNykaa: normalizeChannelName('NYKAA FASHION'),
}));
"""
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", node_parity_script],
        cwd=ROOT,
        capture_output=True,
        text=True,
        timeout=20,
    )
    kpi = json.loads(proc.stdout.strip()) if proc.returncode == 0 and proc.stdout.strip() else {}
    check(
        "Finance KPI parity unchanged (Gross=2500, Returns=1000, Canc=500, Net=1000, Realization=40%)",
        kpi.get("grossRev") == 2500
        and kpi.get("grossUnits") == 3
        and kpi.get("returnRev") == 1000
        and kpi.get("cancRev") == 500
        and kpi.get("netRev") == 1000
        and kpi.get("netUnits") == 1
        and kpi.get("realization") == 40.0,
        str(kpi),
    )
    check(
        "November 2026 non-manual cancellation remains 0 and channel normalization unchanged",
        kpi.get("novCancRev") == 0 and kpi.get("normMyntra") == "MYNTRA" and kpi.get("normNykaa") == "NYKAA",
    )

    # ------------------------------------------------------------------
    # 7. Live Local Dev Server Startup Verification (localhost:5173 & :5001)
    # ------------------------------------------------------------------
    print("\n[7] Local Dev Servers Startup Verification")
    req_fe = urllib.request.Request("http://localhost:5173", headers={"Accept": "text/html"})
    with urllib.request.urlopen(req_fe, timeout=10) as rfe:
        check("Local Vite frontend http://localhost:5173 -> HTTP 200", rfe.status == 200)

    try:
        urllib.request.urlopen("http://127.0.0.1:5001/api/uniware/oauth/token", timeout=10)
        check("Local Flask backend blocks /api/uniware/* -> 403", False)
    except urllib.error.HTTPError as e:
        check("Local Flask backend http://127.0.0.1:5001 blocks /api/uniware/* -> 403", e.code == 403)

    # Clean up temp dir
    try:
        if os.path.exists(TMP_DB):
            os.remove(TMP_DB)
        os.rmdir(TMP_DIR)
    except Exception:
        pass

    print("\n" + "=" * 76)
    print(f"PHASE 2A.1 TEST SUMMARY: {passed} PASSED, {failed} FAILED (TOTAL {passed + failed})")
    print("=" * 76)
    sys.exit(0 if failed == 0 else 1)


if __name__ == "__main__":
    main()
