"""
Standalone 24/7 Real-Time Sync Worker in Pure Python for Railway Backend
Ingests live Uniware orders from 12:01 AM IST to present with full pagination,
applies dynamic Myntra discount pricing, and updates Supabase.
"""

import json
import re
import time
import math
from datetime import datetime, timezone, timedelta
import urllib.request
import urllib.parse
from concurrent.futures import ThreadPoolExecutor

SUPABASE_URL = "https://vvruwxrhwppozvrprcix.supabase.co"
SUPABASE_KEY = "sb_publishable_wEN47XUvThFsrpIZcPX35A_xkPbdJQ1"
ADMIN_EMAIL = "manannegi17@gmail.com"
ADMIN_PASSWORD = "Manan@dyno@17"

UNIWARE_URL = "https://purpleunited.unicommerce.com"
UNIWARE_USER = "ecommerce@purpleunited.in"
UNIWARE_PASS = "Toothless@2024@"

# Global token cache
_token_cache = {"token": None, "expires_at": 0}

def get_uniware_token(force_refresh=False):
    now = time.time()
    if not force_refresh and _token_cache["token"] and now < _token_cache["expires_at"] - 60:
        return _token_cache["token"]

    url = f"{UNIWARE_URL}/oauth/token?grant_type=password&client_id=my-trusted-client&username={urllib.parse.quote(UNIWARE_USER)}&password={urllib.parse.quote(UNIWARE_PASS)}"
    req = urllib.request.Request(url, headers={"Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = json.loads(resp.read().decode('utf-8'))
        _token_cache["token"] = data["access_token"]
        _token_cache["expires_at"] = now + data.get("expires_in", 3600)
        return _token_cache["token"]

def get_supabase_admin_token():
    url = f"{SUPABASE_URL}/auth/v1/token?grant_type=password"
    payload = json.dumps({"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD}).encode('utf-8')
    req = urllib.request.Request(url, data=payload, headers={
        "apikey": SUPABASE_KEY,
        "Content-Type": "application/json"
    })
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = json.loads(resp.read().decode('utf-8'))
        return data["access_token"]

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
                with urllib.request.urlopen(req, timeout=45) as resp:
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
            with urllib.request.urlopen(req, timeout=30) as resp:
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
            with urllib.request.urlopen(req, timeout=25) as resp:
                data = json.loads(resp.read().decode('utf-8'))
                return int(data.get("totalRecords", 0))
        except Exception as e:
            print(f"[Uniware Count Attempt {attempt+1}] Error: {e}")
            token = get_uniware_token(force_refresh=True)
            time.sleep(1)
    return 0

def get_day_window_ist(days_ago=1):
    """
    Returns full 24-hour UTC window from 00:00:00 IST to 23:59:59 IST for a past day.
    """
    now = datetime.now(timezone.utc)
    ist_offset = timedelta(hours=5, minutes=30)
    ist_now = now + ist_offset
    target_ist = ist_now - timedelta(days=days_ago)

    start_utc = datetime(target_ist.year, target_ist.month, target_ist.day, 0, 0, 0, tzinfo=timezone.utc) - ist_offset
    end_utc = datetime(target_ist.year, target_ist.month, target_ist.day, 23, 59, 59, tzinfo=timezone.utc) - ist_offset

    months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    file_name = f"[REALTIME_SYNC] {target_ist.day:02d} {months[target_ist.month - 1]} {target_ist.year}"

    return start_utc.strftime("%Y-%m-%dT%H:%M:%S.000Z"), end_utc.strftime("%Y-%m-%dT%H:%M:%S.000Z"), file_name, target_ist

def audit_and_reconcile_yesterday(admin_token=None, threshold_diff=10, force=False):
    print('[Audit Engine] Automated real-time sync is permanently disabled per user instruction.')
    return False

def execute_sync(force_reconcile_yesterday=False):
    print('[Python Sync] Automated real-time sync is permanently disabled per user instruction.')
    return {'success': True, 'disabled': True, 'orders': 0, 'rows': 0}

