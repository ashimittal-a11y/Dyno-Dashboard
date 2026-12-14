"""
Standalone 24/7 Real-Time Sync Worker in Pure Python for Railway Backend
Ingests live Uniware orders from 12:01 AM IST to present with full pagination,
applies dynamic Myntra discount pricing, and updates Supabase.

All credentials are loaded strictly from backend environment variables.
"""

import json
import math
import os
import re
import ssl
import threading
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone


def _build_verified_ssl_context():
    """Return a strictly verified TLS context (never disables certificate checks)."""
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except Exception:
        return ssl.create_default_context()


_SSL_CTX = _build_verified_ssl_context()


def _load_env_file_once():
    """Safely populate unset os.environ keys from local .env during local development."""
    env_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env")
    if not os.path.exists(env_path):
        return
    try:
        with open(env_path, "r", encoding="utf-8") as fh:
            for line in fh:
                stripped = line.strip()
                if not stripped or stripped.startswith("#") or "=" not in stripped:
                    continue
                k, v = stripped.split("=", 1)
                k = k.strip()
                v = v.strip().strip('"').strip("'")
                if k and k not in os.environ:
                    os.environ[k] = v
    except Exception:
        pass


_load_env_file_once()

SUPABASE_URL = os.environ.get("SUPABASE_URL", "https://vvruwxrhwppozvrprcix.supabase.co").strip().rstrip("/")
SUPABASE_KEY = os.environ.get("SUPABASE_KEY", "").strip()
SUPABASE_SERVICE_ROLE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
ADMIN_EMAIL = os.environ.get("SUPABASE_ADMIN_EMAIL", "").strip()
ADMIN_PASSWORD = os.environ.get("SUPABASE_ADMIN_PASSWORD", "").strip()

UNIWARE_URL = os.environ.get("UNIWARE_URL", "https://purpleunited.unicommerce.com").strip().rstrip("/")
UNIWARE_USER = os.environ.get("UNIWARE_USERNAME", "").strip()
UNIWARE_PASS = os.environ.get("UNIWARE_PASSWORD", "").strip()

# Global thread-safe token cache
_token_lock = threading.Lock()
_token_cache = {"token": None, "expires_at": 0}


def _get_supabase_apikey():
    return (
        os.environ.get("SUPABASE_SERVICE_ROLE_KEY", SUPABASE_SERVICE_ROLE_KEY).strip()
        or os.environ.get("SUPABASE_KEY", SUPABASE_KEY).strip()
    )


def is_uniware_configured():
    """Return True when required backend Uniware credentials are present in env."""
    return bool(
        os.environ.get("UNIWARE_USERNAME", UNIWARE_USER).strip()
        and os.environ.get("UNIWARE_PASSWORD", UNIWARE_PASS).strip()
    )


def is_isolated_local_mode():
    """Block accidental production Supabase/Uniware writes in isolated local dev/test sessions."""
    if os.environ.get("DYNO_ISOLATED_MODE", "").strip() == "1":
        return True
    if os.environ.get("DYNO_BLOCK_PROD_WRITES", "").strip() == "1":
        return True
    is_railway = bool(os.environ.get("RAILWAY_ENVIRONMENT") or os.environ.get("RAILWAY_PROJECT_ID"))
    is_gha = os.environ.get("GITHUB_ACTIONS", "").strip().lower() == "true"
    if not is_railway and not is_gha and os.environ.get("DYNO_ALLOW_PROD_WRITES", "0").strip() != "1":
        return True
    return False


def get_uniware_token(force_refresh=False):
    now = time.time()
    with _token_lock:
        if not force_refresh and _token_cache["token"] and now < _token_cache["expires_at"] - 60:
            return _token_cache["token"]

    user = os.environ.get("UNIWARE_USERNAME", UNIWARE_USER).strip()
    pwd = os.environ.get("UNIWARE_PASSWORD", UNIWARE_PASS).strip()
    base_url = os.environ.get("UNIWARE_URL", UNIWARE_URL).strip().rstrip("/")
    if not user or not pwd:
        raise RuntimeError(
            "Uniware credentials are not configured. Set UNIWARE_USERNAME and UNIWARE_PASSWORD in backend environment variables."
        )

    url = (
        f"{base_url}/oauth/token?grant_type=password&client_id=my-trusted-client"
        f"&username={urllib.parse.quote(user)}&password={urllib.parse.quote(pwd)}"
    )
    req = urllib.request.Request(url, headers={"Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30, context=_SSL_CTX) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            access_token = data["access_token"]
            expires_in = data.get("expires_in", 3600)
            with _token_lock:
                _token_cache["token"] = access_token
                _token_cache["expires_at"] = time.time() + expires_in
            return access_token
    except Exception as exc:
        raise RuntimeError(f"Uniware OAuth token request failed ({type(exc).__name__}).") from None


def get_supabase_admin_token():
    service_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", SUPABASE_SERVICE_ROLE_KEY).strip()
    if service_key:
        return service_key

    sb_url = os.environ.get("SUPABASE_URL", SUPABASE_URL).strip().rstrip("/")
    sb_key = os.environ.get("SUPABASE_KEY", SUPABASE_KEY).strip()
    email = os.environ.get("SUPABASE_ADMIN_EMAIL", ADMIN_EMAIL).strip()
    pwd = os.environ.get("SUPABASE_ADMIN_PASSWORD", ADMIN_PASSWORD).strip()
    if not sb_key or not email or not pwd:
        raise RuntimeError(
            "Supabase backend credentials are not configured. Set SUPABASE_SERVICE_ROLE_KEY (recommended) "
            "or SUPABASE_KEY, SUPABASE_ADMIN_EMAIL, and SUPABASE_ADMIN_PASSWORD in backend environment variables."
        )

    url = f"{sb_url}/auth/v1/token?grant_type=password"
    payload = json.dumps({"email": email, "password": pwd}).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=payload,
        headers={
            "apikey": sb_key,
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=30, context=_SSL_CTX) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return data["access_token"]
    except Exception as exc:
        raise RuntimeError(f"Supabase backend authentication failed ({type(exc).__name__}).") from None

def get_today_start_ist():
    # 00:00:00 IST
    now = datetime.now(timezone.utc)
    ist_offset = timedelta(hours=5, minutes=30)
    ist_now = now + ist_offset
    ist_start = datetime(ist_now.year, ist_now.month, ist_now.day, 0, 0, 0, tzinfo=timezone.utc) - ist_offset
    return ist_start.strftime("%Y-%m-%dT%H:%M:%S.000Z")

def get_today_realtime_file_name():
    now = datetime.now(timezone.utc)
    ist_now = now + timedelta(hours=5, minutes=30)
    months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    return f"[REALTIME_SYNC] {ist_now.day:02d} {months[ist_now.month - 1]} {ist_now.year}"

def normalize_channel_name(raw_name):
    if not raw_name:
        return "Unknown"
    upper = str(raw_name).strip().upper()
    if "MYNTRA_ONLINE" in upper or "MYNTRA_ONL" in upper or upper == "PUSPL _MYNTRA_ONL" or upper == "PUSPL__MYNTRA_ONLINE":
        return "MYNTRA"
    if upper == "FIRSTCRY":
        return "FIRSTCRY"
    if "SHOPIFY" in upper or "D2C" in upper or upper == "D2C_SHOPIFY" or upper == "D2C SHOPIFY":
        return "D2C"
    if "COCOBLU_ONLINE" in upper or "COCOBLU_ON" in upper or upper == "PUSPL _COCOBLU_ON" or upper == "AMAZON_COCOBLU" or upper == "COCOBLU":
        return "AMAZON_COCOBLU"
    if upper in ["AMAZON_FLEX_API", "AMAZON_IN_API", "AMAZON"]:
        return "AMAZON"
    if "AJIO" in upper:
        return "AJIO"
    if "FLIPKART" in upper:
        return "FLIPKART"
    if "NYKAA" in upper:
        return "NYKAA"
    if upper == "AMAZON_FBA":
        return "AMAZON_FBA"
    if upper == "MYNTRA_SJIT":
        return "MYNTRA_SJIT"
    return str(raw_name).strip()

def search_all_uniware_orders(from_date, to_date):
    token = get_uniware_token()
    all_codes = []
    display_start = 0
    display_length = 500
    has_more = True

    while has_more:
        url = f"{UNIWARE_URL}/services/rest/v1/oms/saleOrder/search"
        payload = json.dumps({
            "fromDate": from_date,
            "toDate": to_date,
            "dateType": "CREATED",
            "searchOptions": {
                "displayStart": display_start,
                "displayLength": display_length
            }
        }).encode('utf-8')

        success = False
        attempts = 0
        while not success and attempts < 3:
            attempts += 1
            req = urllib.request.Request(url, data=payload, headers={
                "Content-Type": "application/json",
                "Accept": "application/json",
                "Authorization": f"Bearer {token}"
            })

            try:
                with urllib.request.urlopen(req, timeout=45, context=_SSL_CTX) as resp:
                    data = json.loads(resp.read().decode('utf-8'))
                    elements = data.get("elements", [])
                    total_records = data.get("totalRecords", 0)
                    all_codes.extend([el["code"] for el in elements if "code" in el])

                    if len(elements) < display_length or len(all_codes) >= total_records:
                        has_more = False
                    else:
                        display_start += display_length
                    success = True
            except Exception as e:
                print(f"[Python Sync Worker] Search attempt {attempts} failed at {display_start}: {e}")
                if attempts >= 3:
                    has_more = False
                else:
                    token = get_uniware_token(force_refresh=True)
                    time.sleep(1.0 * attempts)

    return all_codes

def fetch_single_order(code, max_retries=2):
    attempts = 0
    while attempts <= max_retries:
        attempts += 1
        try:
            token = get_uniware_token()
            url = f"{UNIWARE_URL}/services/rest/v1/oms/saleorder/get"
            payload = json.dumps({"code": str(code).strip()}).encode('utf-8')
            req = urllib.request.Request(url, data=payload, headers={
                "Content-Type": "application/json",
                "Accept": "application/json",
                "Authorization": f"Bearer {token}"
            })
            with urllib.request.urlopen(req, timeout=30, context=_SSL_CTX) as resp:
                data = json.loads(resp.read().decode('utf-8'))
                if data.get("successful") and "saleOrderDTO" in data:
                    return data["saleOrderDTO"]
        except Exception:
            if attempts <= max_retries:
                time.sleep(0.3 * attempts)
    return None

def fetch_orders_concurrently(order_codes, max_workers=8):
    orders = []
    with ThreadPoolExecutor(max_workers=max_workers) as executor:
        results = executor.map(fetch_single_order, order_codes)
        for res in results:
            if res:
                orders.append(res)
    return orders

import os

_item_directory_cache = {}

def load_item_directory():
    global _item_directory_cache
    if _item_directory_cache:
        return _item_directory_cache

    possible_paths = [
        os.path.join(os.path.dirname(__file__), "src", "data", "item_directory.json"),
        os.path.join("src", "data", "item_directory.json"),
        "item_directory.json"
    ]
    for p in possible_paths:
        if os.path.exists(p):
            try:
                with open(p, "r", encoding="utf-8") as f:
                    _item_directory_cache = json.load(f)
                by_sku_cnt = len(_item_directory_cache.get("by_sku", {}))
                by_color_cnt = len(_item_directory_cache.get("by_color", {}))
                print(f"[Python Sync Worker] Loaded {by_sku_cnt} SKUs and {by_color_cnt} color styles from Item Directory ({p})")
                break
            except Exception as e:
                print(f"[Python Sync Worker] Error reading {p}: {e}")
    return _item_directory_cache

def deduce_category_and_division(code_str):
    if not code_str:
        return "CLOTHING SET", "APPAREL"
    c = str(code_str).strip().upper()
    style = c.split("-")[0].strip()
    import re
    clean = re.sub(r'[^A-Z0-9]', '', style)

    # 1. Check Accessories (CP = Cap, SO/SX = Socks, MU = Muffler)
    if "CP" in clean or clean.startswith("PUCP") or clean.startswith("PBCP") or clean.startswith("PGCP"):
        return "CAP", "ACCESSORIES"
    if "SO" in clean or "SX" in clean or clean.startswith("PUSO") or clean.startswith("PBSO"):
        return "SOCKS", "ACCESSORIES"
    if "MU" in clean or clean.startswith("PUMU"):
        return "MUFFLER", "ACCESSORIES"

    # 2. Footwear Infixes (Moulds, Casual Shoes, Slides, Sandals, Sneakers, Canvas, Boots, Ballerinas, Flip Flops)
    # Prefixes: T (Toddler/Teen footwear), B (Boys footwear), M (Men/Moulds), or MAPBMO
    if clean.startswith("T") or clean.startswith("B") or clean.startswith("MAPBMO") or clean.startswith("M"):
        cat = "CASUAL SHOES"
        if "CA" in clean or "CASUAL" in clean:
            cat = "CASUAL SHOES"
        elif "MO" in clean or "MOULD" in clean:
            cat = "MOULDS"
        elif "SL" in clean or "SLIDE" in clean:
            cat = "SLIDES"
        elif "SA" in clean or "SANDAL" in clean:
            cat = "FASHION SANDALS"
        elif "SN" in clean or "SNEAKER" in clean:
            cat = "SNEAKERS"
        elif "CN" in clean or "CANVAS" in clean:
            cat = "CANVAS SHOES"
        elif "BT" in clean or "BO" in clean or "BOOT" in clean:
            cat = "BOOTS"
        elif "BA" in clean or "BALL" in clean:
            cat = "BALLERINAS"
        elif "FL" in clean or "FF" in clean or "FLIP" in clean:
            cat = "FLIP FLOPS"
        elif "SP" in clean or "SPORT" in clean:
            cat = "SPORTS SHOES"
        elif "LY" in clean or "LYCRA" in clean:
            cat = "LYCRA SHOES"
        elif "BK" in clean or "BOOTIE" in clean:
            cat = "BOOTIES"
        return cat, "FOOTWEAR"

    # 3. Apparel Infixes (P = Purple United Apparel)
    cat = "CLOTHING SET"
    if "DN" in clean or "JEAN" in clean:
        cat = "JEANS"
    elif "CS" in clean or "SET" in clean:
        cat = "CLOTHING SET"
    elif "DU" in clean:
        cat = "DUNGAREE"
    elif "PL" in clean:
        cat = "POLO T-SHIRT"
    elif "TS" in clean:
        cat = "T-SHIRT"
    elif "SH" in clean:
        cat = "SHIRT"
    elif "SW" in clean:
        cat = "SWEATSHIRT"
    elif "JK" in clean:
        cat = "JACKET"
    elif "TR" in clean:
        cat = "TRACKPANT"
    elif "DR" in clean:
        cat = "DRESS"
    elif "SK" in clean:
        cat = "SKIRT"
    elif "LE" in clean:
        cat = "LEGGINGS"
    elif "JG" in clean:
        cat = "JEGGING"
    elif "NS" in clean:
        cat = "NIGHTSUIT"
    elif "RM" in clean:
        cat = "ROMPER"
    elif "JM" in clean:
        cat = "JUMPSUIT"
    elif "ST" in clean:
        cat = "SHORTS"
    elif "TP" in clean:
        cat = "TOP"

    return cat, "APPAREL"

def lookup_item_details(item_sku, item_color_str):
    item_dir = load_item_directory()
    by_sku = item_dir.get("by_sku", item_dir)
    by_color = item_dir.get("by_color", {})
    
    # 1. Lookup by clean SKU
    if item_sku:
        clean_sku = str(item_sku).strip()
        if clean_sku in by_sku:
            entry = by_sku[clean_sku]
            cat = entry.get("categories") or entry.get("category")
            div = entry.get("division")
            if cat and div and str(cat).strip().upper() != "UNKNOWN" and str(div).strip().upper() != "UNKNOWN":
                return str(cat).strip().upper(), str(div).strip().upper()

    # 2. Lookup by exact item_color
    if item_color_str:
        clean_color = str(item_color_str).strip().upper()
        if clean_color in by_color:
            entry = by_color[clean_color]
            cat = entry.get("categories") or entry.get("category")
            div = entry.get("division")
            if cat and div and str(cat).strip().upper() != "UNKNOWN" and str(div).strip().upper() != "UNKNOWN":
                return str(cat).strip().upper(), str(div).strip().upper()
        # Also try style before dash
        style_only = clean_color.split("-")[0].strip()
        if style_only in by_color:
            entry = by_color[style_only]
            cat = entry.get("categories") or entry.get("category")
            div = entry.get("division")
            if cat and div and str(cat).strip().upper() != "UNKNOWN" and str(div).strip().upper() != "UNKNOWN":
                return str(cat).strip().upper(), str(div).strip().upper()

    # 3. Fallback: Intelligent Prefix Deduction
    return deduce_category_and_division(item_color_str or item_sku)

def transform_all_orders(orders):
    month_names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

    # 1. Compute Myntra Average Discount
    myntra_discounts = []
    for o in orders:
        ch = normalize_channel_name(o.get("channel"))
        if ch in ["MYNTRA", "MYNTRA_SJIT"]:
            for it in o.get("saleOrderItems", []):
                sp = float(it.get("sellingPrice") or 0)
                mrp = float(it.get("maxRetailPrice") or it.get("mrp") or sp)
                if mrp > 0 and sp > 0:
                    disc = 1.0 - (sp / mrp)
                    if 0.0 <= disc <= 0.95:
                        myntra_discounts.append(disc)

    avg_myntra_disc = sum(myntra_discounts) / len(myntra_discounts) if myntra_discounts else 0.5115

    rows = []
    for o in orders:
        ch = normalize_channel_name(o.get("channel"))
        
        # Parse created date into IST
        created_raw = o.get("created")
        try:
            if isinstance(created_raw, (int, float)):
                dt = datetime.fromtimestamp(created_raw / 1000.0, tz=timezone.utc)
            elif isinstance(created_raw, str):
                dt = datetime.fromisoformat(created_raw.replace("Z", "+00:00"))
            else:
                dt = datetime.now(timezone.utc)
        except Exception:
            dt = datetime.now(timezone.utc)

        ist_dt = dt + timedelta(hours=5, minutes=30)
        formatted_date = f"{ist_dt.day:02d} {month_names[ist_dt.month - 1]}"
        month_name = month_names[ist_dt.month - 1]
        fy = str(ist_dt.year if ist_dt.month >= 4 else ist_dt.year - 1)

        for it in o.get("saleOrderItems", []):
            raw_sp = float(it.get("sellingPrice") or 0)
            raw_mrp = float(it.get("maxRetailPrice") or it.get("mrp") or raw_sp)

            # Dynamic pricing for Ajio, Cocoblu, Flipkart
            if ch in ["AJIO", "AMAZON_COCOBLU", "FLIPKART"]:
                final_sp = round(raw_mrp - (raw_mrp * avg_myntra_disc), 2)
            else:
                final_sp = round(raw_sp, 2)

            item_name = str(it.get("itemName") or "").strip()
            color = str(it.get("color") or "").strip()
            item_sku = str(it.get("itemSku") or "").strip()
            if item_name and color:
                item_color = f"{item_name}-{color}"
            elif item_name:
                item_color = item_name
            else:
                item_color = item_sku or "Unknown"

            cat, div = lookup_item_details(item_sku, item_color)
            size = it.get("size") or "Unknown"

            rows.append({
                "fy": fy,
                "new_sp": final_sp,
                "priceVal": final_sp,
                "division": div,
                "categories": cat,
                "monthName": month_name,
                "formattedDate": formatted_date,
                "parsedDate": dt.strftime("%Y-%m-%dT%H:%M:%S.000Z"),
                "channel_name": ch,
                "item_color": item_color,
                "item_type_size": str(size),
                "mrp": raw_mrp,
                "orderCode": o.get("code"),
                "orderItemCode": str(it.get("code") or "")
            })

    return rows

def get_uniware_order_count(from_date, to_date):
    """
    Fast 1-request check to get exact totalRecords in Uniware for a time window.
    """
    token = get_uniware_token()
    url = f"{UNIWARE_URL}/services/rest/v1/oms/saleOrder/search"
    payload = json.dumps({
        "fromDate": from_date,
        "toDate": to_date,
        "dateType": "CREATED",
        "searchOptions": {
            "displayStart": 0,
            "displayLength": 1
        }
    }).encode('utf-8')

    for attempt in range(2):
        try:
            req = urllib.request.Request(url, data=payload, headers={
                "Content-Type": "application/json",
                "Accept": "application/json",
                "Authorization": f"Bearer {token}"
            })
            with urllib.request.urlopen(req, timeout=25, context=_SSL_CTX) as resp:
                data = json.loads(resp.read().decode('utf-8'))
                return int(data.get("totalRecords", 0))
        except Exception as e:
            print(f"[Uniware Count Attempt {attempt+1}] Error: {e}")
            token = get_uniware_token(force_refresh=True)
            time.sleep(1)
    return 0

def check_manual_file_covers_date(fname, day, month_idx, year):
    """
    Checks if a manual filename covers a specific day, month (1-12), and year.
    Matches single day (e.g. '30 Nov', '30Nov') and date ranges (e.g. '26Nov-30Nov', '26-30 Nov').
    """
    if not fname:
        return False
    fname_str = str(fname).strip()
    if fname_str.startswith("[") or "FY25" in fname_str or "[DAILY_SYNC]" in fname_str.upper():
        return False
    
    fname_lower = fname_str.lower()
    months_long = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"]
    months_short = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
    m_long = months_long[month_idx - 1]
    m_short = months_short[month_idx - 1]
    
    if m_long not in fname_lower and m_short not in fname_lower:
        return False
        
    # 1. Range match: e.g. 26Nov-29Nov, 26-29, 26_29, 26 to 29
    range_matches = re.findall(r"(\d{1,2})\s*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)?\s*[-_to]+\s*(\d{1,2})", fname_lower)
    for start_str, end_str in range_matches:
        try:
            start_d, end_d = int(start_str), int(end_str)
            if start_d <= day <= end_d:
                return True
        except ValueError:
            pass

    # 2. Single day match: e.g. 30 Nov, 30Nov, Nov 30, 24 Nov
    single_match = bool(re.search(rf"(^|[^\d])0?{day}([^\d]|$)", fname_lower))
    return single_match

def purge_obsolete_realtime_files(admin_token, all_files):
    """
    Deletes any [REALTIME_SYNC] file from Supabase whose date is already covered
    by an uploaded manual Excel file.
    """
    months_short = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
    realtime_files = [f for f in all_files if (f.get("name") or "").startswith("[REALTIME_SYNC]")]
    manual_files = [f for f in all_files if not (f.get("name") or "").startswith("[") and "FY25" not in (f.get("name") or "")]

    ids_to_delete = []
    for rf in realtime_files:
        rf_name = rf.get("name", "")
        m = re.match(r"^\[REALTIME_SYNC\]\s*(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})", rf_name, re.I)
        if m:
            d_day = int(m.group(1))
            m_str = m.group(2).lower()
            d_year = int(m.group(3))
            if m_str in months_short:
                m_idx = months_short.index(m_str) + 1
                is_covered = any(check_manual_file_covers_date(mf.get("name", ""), d_day, m_idx, d_year) for mf in manual_files)
                if is_covered:
                    print(f"[Auto-Purge] Synced file '{rf_name}' is covered by an uploaded manual file. Marking for deletion...")
                    ids_to_delete.append(rf["id"])

    for fid in ids_to_delete:
        try:
            del_req = urllib.request.Request(
                f"{SUPABASE_URL}/rest/v1/uploaded_files?id=eq.{fid}",
                headers={"apikey": _get_supabase_apikey(), "Authorization": f"Bearer {admin_token}"},
                method="DELETE"
            )
            with urllib.request.urlopen(del_req, timeout=20, context=_SSL_CTX) as resp:
                print(f"[Auto-Purge] Deleted obsolete synced file ID {fid}")
        except Exception as e:
            print(f"[Auto-Purge] Error deleting file {fid}: {e}")

def execute_sync():
    """
    Syncs live Uniware orders for TODAY's date only (e.g. [REALTIME_SYNC] 30 Nov 2026).
    If a manual file for today's date has already been uploaded, skips sync and purges any synced file.
    Also purges any past [REALTIME_SYNC] file whose manual file has been uploaded.
    """
    if is_isolated_local_mode():
        raise PermissionError(
            "Live production Uniware synchronization is blocked in isolated local development mode."
        )
    from data_integrity import is_sync_reliability_enabled
    from sync_reliability import get_sync_lease_store
    _lease_store = get_sync_lease_store() if is_sync_reliability_enabled() else None
    _lease_owner = None
    if _lease_store is not None:
        _acquired, _lease = _lease_store.acquire(lock_name="realtime_sales_sync")
        if not _acquired:
            return {
                "success": True,
                "skipped": True,
                "code": "SYNC_IN_PROGRESS",
                "reason": "Synchronization is already in progress by another worker.",
            }
        _lease_owner = _lease["owner_id"]
    try:
        return _execute_sync_unlocked()
    finally:
        if _lease_store is not None and _lease_owner:
            _lease_store.release("realtime_sales_sync", _lease_owner)


def _execute_sync_unlocked():
    timestamp = datetime.now(timezone.utc).isoformat()
    print(f"\n[{timestamp}] [Python Sync] Checking real-time sync for today...")

    admin_token = get_supabase_admin_token()

    # 1. Fetch current files in Supabase
    get_req = urllib.request.Request(
        f"{SUPABASE_URL}/rest/v1/uploaded_files?select=id,name,record_count,upload_date&order=upload_date.desc&limit=200",
        headers={"apikey": _get_supabase_apikey(), "Authorization": f"Bearer {admin_token}"}
    )
    with urllib.request.urlopen(get_req, timeout=30, context=_SSL_CTX) as resp:
        all_files = json.loads(resp.read().decode('utf-8'))

    # 2. Purge any obsolete [REALTIME_SYNC] files whose manual files are already uploaded
    purge_obsolete_realtime_files(admin_token, all_files)

    # 3. Check today's date in IST
    now = datetime.now(timezone.utc)
    ist_now = now + timedelta(hours=5, minutes=30)
    today_day = ist_now.day
    today_month = ist_now.month
    today_year = ist_now.year
    file_name = get_today_realtime_file_name()

    # 4. Check if a manual verified Excel file exists for TODAY
    manual_files = [f for f in all_files if not (f.get("name") or "").startswith("[") and "FY25" not in (f.get("name") or "")]
    manual_for_today = any(check_manual_file_covers_date(mf.get("name", ""), today_day, today_month, today_year) for mf in manual_files)

    if manual_for_today:
        print(f"[Python Sync] Manual file already exists for today ({file_name}). Skipping Uniware sync.")
        # Ensure any leftover sync file for today is deleted
        existing_today_rt = [f for f in all_files if f.get("name") == file_name]
        for f in existing_today_rt:
            try:
                del_req = urllib.request.Request(
                    f"{SUPABASE_URL}/rest/v1/uploaded_files?id=eq.{f['id']}",
                    headers={"apikey": _get_supabase_apikey(), "Authorization": f"Bearer {admin_token}"},
                    method="DELETE"
                )
                with urllib.request.urlopen(del_req, timeout=20, context=_SSL_CTX):
                    print(f"[Python Sync] Deleted {file_name} because manual file was uploaded.")
            except Exception as e:
                print(f"[Python Sync] Error deleting: {e}")
        return {"success": True, "skipped": True, "reason": "Manual file uploaded for today"}

    # 5. Ingest today's live orders from 00:00:00 IST to present
    from_date = get_today_start_ist()
    now_dt = datetime.now(timezone.utc) - timedelta(minutes=1)
    to_date = now_dt.strftime("%Y-%m-%dT%H:%M:%S.000Z")

    print(f"[Python Sync] Ingesting orders for today ({file_name}) from {from_date} to {to_date}...")
    order_codes = search_all_uniware_orders(from_date, to_date)
    print(f"[Python Sync] Total orders discovered for today: {len(order_codes)}")

    if not order_codes:
        print("[Python Sync] No orders found for today so far.")
        return {"success": True, "orders": 0, "rows": 0}

    orders = fetch_orders_concurrently(order_codes, max_workers=8)
    print(f"[Python Sync] Fetched {len(orders)} order details.")

    rows = transform_all_orders(orders)
    from data_integrity import deduplicate_order_lines, is_sync_reliability_enabled
    if is_sync_reliability_enabled():
        rows, dedup_stats = deduplicate_order_lines(rows)
        if dedup_stats["duplicates_removed"] > 0:
            print(f"[Python Sync] Removed {dedup_stats['duplicates_removed']} duplicate order line(s) by orderItemCode.")
    print(f"[Python Sync] Generated {len(rows)} normalized rows.")

    # Save/upsert to Supabase
    new_file_entry = {
        "name": file_name,
        "upload_date": datetime.now(timezone.utc).isoformat(),
        "record_count": len(rows),
        "data": rows
    }

    # Check if exists
    existing = [f for f in all_files if f.get("name") == file_name]
    if existing:
        file_id = existing[0]["id"]
        update_req = urllib.request.Request(
            f"{SUPABASE_URL}/rest/v1/uploaded_files?id=eq.{file_id}",
            data=json.dumps(new_file_entry).encode('utf-8'),
            headers={
                "apikey": _get_supabase_apikey(),
                "Authorization": f"Bearer {admin_token}",
                "Content-Type": "application/json"
            },
            method="PATCH"
        )
        with urllib.request.urlopen(update_req, timeout=30, context=_SSL_CTX) as resp:
            print(f"[Python Sync] Successfully updated '{file_name}' ({len(rows)} rows) in Supabase!")
    else:
        insert_req = urllib.request.Request(
            f"{SUPABASE_URL}/rest/v1/uploaded_files",
            data=json.dumps([new_file_entry]).encode('utf-8'),
            headers={
                "apikey": _get_supabase_apikey(),
                "Authorization": f"Bearer {admin_token}",
                "Content-Type": "application/json"
            },
            method="POST"
        )
        with urllib.request.urlopen(insert_req, timeout=30, context=_SSL_CTX) as resp:
            print(f"[Python Sync] Successfully inserted '{file_name}' ({len(rows)} rows) in Supabase!")

    return {"success": True, "orders": len(orders), "rows": len(rows)}

def execute_sync_pipeline(
    fetch_orders_fn,
    persist_rows_fn,
    lease_store=None,
    lock_name="realtime_sales_sync",
    lock_ttl_seconds=600,
    max_retries=3,
    retry_base_delay=0.5,
    sleep_fn=time.sleep,
    file_name=None,
):
    """
    Phase 2A.2 Reliable & Idempotent Synchronization Pipeline:
    1. Acquires cross-process synchronization lease (rejects concurrent overlapping runs cleanly).
    2. Fetches orders using bounded exponential-backoff retry & timeout recovery.
    3. Normalizes orders via existing `transform_all_orders` (unchanged pricing & channel logic).
    4. Deduplicates confirmed duplicate order lines by `orderItemCode` (preserving repeated SKUs).
    5. Computes canonical SHA-256 payload checksum — skips redundant writes when identical to last run.
    6. Always releases lease in `finally` (and stale leases auto-expire on crash/interruption).
    """
    import uuid
    from data_integrity import compute_rows_checksum, deduplicate_order_lines
    from sync_reliability import execute_with_retry, get_sync_lease_store

    store = lease_store or get_sync_lease_store()
    run_id = uuid.uuid4().hex
    started_at = datetime.now(timezone.utc).isoformat()
    target_name = file_name or get_today_realtime_file_name()

    acquired, lease = store.acquire(lock_name=lock_name, ttl_seconds=lock_ttl_seconds)
    if not acquired:
        return {
            "success": True,
            "skipped": True,
            "code": "SYNC_IN_PROGRESS",
            "reason": "Synchronization is already in progress by another worker.",
            "active_lock_owner": lease.get("owner_id"),
            "lock_expires_at": lease.get("expires_at"),
        }

    owner_id = lease["owner_id"]
    store.record_run(run_id, lock_name, status="running", started_at=started_at)
    try:
        orders, fetch_attempts = execute_with_retry(
            fetch_orders_fn,
            max_retries=max_retries,
            base_delay=retry_base_delay,
            sleep_fn=sleep_fn,
        )
        orders = orders or []
        if not orders:
            finished_at = datetime.now(timezone.utc).isoformat()
            store.record_run(run_id, lock_name, status="succeeded", checksum=None, orders=0, rows=0, dups=0, started_at=started_at, finished_at=finished_at)
            return {
                "success": True,
                "orders": 0,
                "rows": 0,
                "duplicates_removed": 0,
                "attempts": fetch_attempts,
                "idempotent_noop": False,
            }

        raw_rows = transform_all_orders(orders)
        deduped_rows, dedup_stats = deduplicate_order_lines(raw_rows)
        payload_checksum = compute_rows_checksum(deduped_rows)

        prev_checksum = store.get_last_successful_checksum(lock_name=lock_name)
        if prev_checksum and prev_checksum == payload_checksum:
            finished_at = datetime.now(timezone.utc).isoformat()
            store.record_run(
                run_id,
                lock_name,
                status="succeeded",
                checksum=payload_checksum,
                orders=len(orders),
                rows=len(deduped_rows),
                dups=dedup_stats["duplicates_removed"],
                started_at=started_at,
                finished_at=finished_at,
            )
            return {
                "success": True,
                "idempotent_noop": True,
                "file_name": target_name,
                "orders": len(orders),
                "rows": len(deduped_rows),
                "duplicates_removed": dedup_stats["duplicates_removed"],
                "missing_id_count": dedup_stats["missing_id_count"],
                "checksum": payload_checksum,
                "attempts": fetch_attempts,
            }

        persist_result, persist_attempts = execute_with_retry(
            lambda: persist_rows_fn(target_name, deduped_rows, payload_checksum),
            max_retries=max_retries,
            base_delay=retry_base_delay,
            sleep_fn=sleep_fn,
        )
        finished_at = datetime.now(timezone.utc).isoformat()
        store.record_run(
            run_id,
            lock_name,
            status="succeeded",
            checksum=payload_checksum,
            orders=len(orders),
            rows=len(deduped_rows),
            dups=dedup_stats["duplicates_removed"],
            started_at=started_at,
            finished_at=finished_at,
        )
        return {
            "success": True,
            "idempotent_noop": False,
            "file_name": target_name,
            "orders": len(orders),
            "rows": len(deduped_rows),
            "duplicates_removed": dedup_stats["duplicates_removed"],
            "missing_id_count": dedup_stats["missing_id_count"],
            "checksum": payload_checksum,
            "attempts": fetch_attempts,
            "persist_attempts": persist_attempts,
            "persist_result": persist_result,
        }
    except Exception as exc:
        finished_at = datetime.now(timezone.utc).isoformat()
        store.record_run(
            run_id,
            lock_name,
            status="failed",
            started_at=started_at,
            finished_at=finished_at,
            error_type=type(exc).__name__,
        )
        raise
    finally:
        store.release(lock_name=lock_name, owner_id=owner_id)


def audit_and_reconcile_yesterday(admin_token=None, threshold_diff=10, force=False):
    # Yesterday reconciliation disabled per user instruction. Manual Excel upload handles yesterday.
    return False

if __name__ == "__main__":
    execute_sync()
