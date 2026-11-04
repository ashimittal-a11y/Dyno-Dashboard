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

def audit_and_reconcile_yesterday(admin_token, threshold_diff=10, force=False):
    """
    Automated Audit Engine:
    Checks real Uniware numbers every morning (and periodically).
    Compares real Uniware orders against stored Supabase dataset for yesterday.
    If the discrepancy is greater than threshold_diff (10 orders), automatically fetches 
    full 24-hour details and updates Supabase. If difference <= 10, leaves it.
    """
    now = datetime.now(timezone.utc)
    ist_offset = timedelta(hours=5, minutes=30)
    ist_now = now + ist_offset

    reconciled_any = False

    for days_ago in [1]:
        from_date, to_date, file_name, target_ist = get_day_window_ist(days_ago)
        print(f"\n[Audit Engine] Auditing {file_name} ({from_date} to {to_date})...")

        # 1. Fetch latest files list from Supabase
        get_req = urllib.request.Request(
            f"{SUPABASE_URL}/rest/v1/uploaded_files?select=id,name,record_count,upload_date&order=upload_date.desc&limit=100",
            headers={"apikey": SUPABASE_KEY, "Authorization": f"Bearer {admin_token}"}
        )
        try:
            with urllib.request.urlopen(get_req, timeout=30) as resp:
                all_files = json.loads(resp.read().decode('utf-8'))
                # Filter out excluded [DAILY_SYNC] files at source
                all_files = [f for f in all_files if "[DAILY_SYNC]" not in (f.get("name") or "").upper()]
        except Exception as e:
            print(f"[Audit Engine] Error querying Supabase metadata: {e}")
            continue

        # 2. Check if a manual verified Excel file exists for this date (handles single days and ranges like (27-29)-August)
        month_names_long = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
        month_names_short = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
        target_day = target_ist.day
        y_month_long = month_names_long[target_ist.month - 1].lower()
        y_month_short = month_names_short[target_ist.month - 1].lower()

        manual_file_found = None
        for f in all_files:
            fname = f.get("name", "")
            if (fname.startswith("[REALTIME_SYNC]") or fname.startswith("[INVENTORY]") or 
                fname.startswith("[LAUNCH_DATES]") or fname.startswith("[RETURN]") or "FY25" in fname or "[DAILY_SYNC]" in fname.upper()):
                continue
            
            fname_lower = fname.lower()
            if y_month_long in fname_lower or y_month_short in fname_lower:
                # 1. Check range matches like (27-29), 27-29, 27_29, 27 to 29
                range_matches = re.findall(r"\(?(\d{1,2})\s*[-_to]+\s*(\d{1,2})\)?", fname_lower)
                is_in_range = False
                for start_str, end_str in range_matches:
                    try:
                        start_d, end_d = int(start_str), int(end_str)
                        if start_d <= target_day <= end_d:
                            is_in_range = True
                            break
                    except ValueError:
                        pass
                
                # 2. Check single exact day match
                single_match = bool(re.search(rf"(^|[^\d])0?{target_day}([^\d]|$)", fname_lower))

                if is_in_range or single_match:
                    manual_file_found = f
                    break

        if manual_file_found and not force:
            print(f"[Audit Engine] Manual verified file exists for {target_ist.strftime('%d %b %Y')}: '{manual_file_found['name']}' ({manual_file_found.get('record_count', 0)} rows). Skipping.")
            continue

        # 3. Query Uniware real order count for this 24-hr window
        uniware_total_orders = get_uniware_order_count(from_date, to_date)
        print(f"[Audit Engine] Uniware real orders count: {uniware_total_orders}")

        if uniware_total_orders == 0:
            print(f"[Audit Engine] No orders on Uniware for {file_name}. Skipping.")
            continue

        # 4. Check what is currently in Supabase for [REALTIME_SYNC] <date>
        existing_realtime = [f for f in all_files if f.get("name") == file_name]
        stored_record_count = existing_realtime[0].get("record_count", 0) if existing_realtime else 0

        stored_unique_orders = 0
        if existing_realtime:
            file_id = existing_realtime[0]["id"]
            data_req = urllib.request.Request(
                f"{SUPABASE_URL}/rest/v1/uploaded_files?id=eq.{file_id}&select=data",
                headers={"apikey": SUPABASE_KEY, "Authorization": f"Bearer {admin_token}"}
            )
            try:
                with urllib.request.urlopen(data_req, timeout=30) as resp:
                    data_res = json.loads(resp.read().decode('utf-8'))
                    if data_res and data_res[0].get("data"):
                        data_rows = data_res[0]["data"]
                        stored_unique_orders = len(set(r.get("orderCode") for r in data_rows if r.get("orderCode")))
                        stored_record_count = len(data_rows)
            except Exception as e:
                print(f"[Audit Engine] Error inspecting data rows: {e}")

        # Compute difference
        diff = abs(uniware_total_orders - stored_unique_orders)
        print(f"[Audit Engine] Comparison for {file_name}: Uniware Orders = {uniware_total_orders}, Stored Orders = {stored_unique_orders} (Stored Units = {stored_record_count}), Discrepancy = {diff} orders")

        # 5. Apply threshold rule: if diff > 10 (or force / empty), fetch full 24-hr data
        if diff > threshold_diff or force or (stored_record_count == 0):
            print(f"[Audit Engine] Discrepancy of {diff} > threshold {threshold_diff}. Commencing full 24-hour ingestion from Uniware...")
            order_codes = search_all_uniware_orders(from_date, to_date)
            if order_codes:
                orders = fetch_orders_concurrently(order_codes, max_workers=10)
                rows = transform_all_orders(orders)
                new_file_entry = {
                    "name": file_name,
                    "upload_date": datetime.now(timezone.utc).isoformat(),
                    "record_count": len(rows),
                    "data": rows
                }
                if existing_realtime:
                    file_id = existing_realtime[0]["id"]
                    update_req = urllib.request.Request(
                        f"{SUPABASE_URL}/rest/v1/uploaded_files?id=eq.{file_id}",
                        data=json.dumps(new_file_entry).encode('utf-8'),
                        headers={"apikey": SUPABASE_KEY, "Authorization": f"Bearer {admin_token}", "Content-Type": "application/json"},
                        method="PATCH"
                    )
                    with urllib.request.urlopen(update_req, timeout=45) as resp:
                        print(f"[Audit Engine] Successfully reconciled {file_name} with {len(rows)} units across {len(orders)} orders in Supabase!")
                        reconciled_any = True
                else:
                    insert_req = urllib.request.Request(
                        f"{SUPABASE_URL}/rest/v1/uploaded_files",
                        data=json.dumps([new_file_entry]).encode('utf-8'),
                        headers={"apikey": SUPABASE_KEY, "Authorization": f"Bearer {admin_token}", "Content-Type": "application/json"},
                        method="POST"
                    )
                    with urllib.request.urlopen(insert_req, timeout=45) as resp:
                        print(f"[Audit Engine] Successfully created reconciled {file_name} with {len(rows)} units in Supabase!")
                        reconciled_any = True
        else:
            print(f"[Audit Engine] Difference ({diff}) <= {threshold_diff}. Data is accurate, no fetch needed.")

    return reconciled_any

def execute_sync(force_reconcile_yesterday=False):
    timestamp = datetime.now(timezone.utc).isoformat()
    print(f"\n[{timestamp}] [Python Sync] Starting sync...")

    admin_token = get_supabase_admin_token()

    # 1. Audit & Reconcile yesterday against Uniware
    try:
        audit_and_reconcile_yesterday(admin_token, threshold_diff=10, force=force_reconcile_yesterday)
    except Exception as e:
        print(f"[Audit Engine] Exception during audit: {e}")

    # 2. Ingest today's live orders from 00:00:00 IST to present
    from_date = get_today_start_ist()
    file_name = get_today_realtime_file_name()
    now_dt = datetime.now(timezone.utc) - timedelta(minutes=1)
    to_date = now_dt.strftime("%Y-%m-%dT%H:%M:%S.000Z")

    print(f"[Python Sync] Searching orders from {from_date} to {to_date}...")
    order_codes = search_all_uniware_orders(from_date, to_date)
    print(f"[Python Sync] Total orders discovered: {len(order_codes)}")

    if not order_codes:
        print("[Python Sync] No orders found.")
        return {"success": True, "orders": 0, "rows": 0}

    orders = fetch_orders_concurrently(order_codes, max_workers=8)
    print(f"[Python Sync] Fetched {len(orders)} order details.")

    rows = transform_all_orders(orders)
    print(f"[Python Sync] Generated {len(rows)} normalized rows.")

    # Save to Supabase
    new_file_entry = {
        "name": file_name,
        "upload_date": datetime.now(timezone.utc).isoformat(),
        "record_count": len(rows),
        "data": rows
    }

    # Check if exists
    get_req = urllib.request.Request(
        f"{SUPABASE_URL}/rest/v1/uploaded_files?name=eq.{urllib.parse.quote(file_name)}&select=id",
        headers={"apikey": SUPABASE_KEY, "Authorization": f"Bearer {admin_token}"}
    )
    with urllib.request.urlopen(get_req, timeout=30) as resp:
        existing = json.loads(resp.read().decode('utf-8'))

    if existing:
        file_id = existing[0]["id"]
        update_req = urllib.request.Request(
            f"{SUPABASE_URL}/rest/v1/uploaded_files?id=eq.{file_id}",
            data=json.dumps(new_file_entry).encode('utf-8'),
            headers={
                "apikey": SUPABASE_KEY,
                "Authorization": f"Bearer {admin_token}",
                "Content-Type": "application/json"
            },
            method="PATCH"
        )
        with urllib.request.urlopen(update_req, timeout=30) as resp:
            print(f"[Python Sync] Successfully updated '{file_name}' ({len(rows)} rows) in Supabase!")
    else:
        insert_req = urllib.request.Request(
            f"{SUPABASE_URL}/rest/v1/uploaded_files",
            data=json.dumps([new_file_entry]).encode('utf-8'),
            headers={
                "apikey": SUPABASE_KEY,
                "Authorization": f"Bearer {admin_token}",
                "Content-Type": "application/json"
            },
            method="POST"
        )
        with urllib.request.urlopen(insert_req, timeout=30) as resp:
            print(f"[Python Sync] Successfully inserted '{file_name}' ({len(rows)} rows) in Supabase!")

    return {"success": True, "orders": len(orders), "rows": len(rows)}

if __name__ == "__main__":
    import sys
    force_reconcile = "--force" in sys.argv or "--force-reconcile" in sys.argv
    loop_mode = "--loop" in sys.argv
    
    if loop_mode:
        print("[Python Sync Worker] Running continuous 5-minute loop...")
        while True:
            try:
                execute_sync(force_reconcile_yesterday=force_reconcile)
            except Exception as e:
                print(f"[Loop Exception] {e}")
            time.sleep(300)
    else:
        execute_sync(force_reconcile_yesterday=force_reconcile)
