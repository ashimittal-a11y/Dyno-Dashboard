"""
Dyno Dashboard — DYNO 2.0 Phase 2A.2 Data Integrity & Duplicate Detection Module.

Design principles:
- Narrowly scoped, deterministic, side-effect free analysis helpers.
- Disabled-by-default feature flags for any analytical exclusion until business
  approval of exact financial impact.
- Never classifies legitimate repeated SKU purchases as duplicates.
- Never modifies or deletes historical records.
"""

import hashlib
import json
import os
import re
from collections import Counter


# =============================================================================
# FEATURE FLAGS (Conservative defaults — all Phase 2A.3 & archive exclusions DISABLED by default)
# =============================================================================
def _is_production_runtime():
    return bool(os.environ.get("RAILWAY_ENVIRONMENT") or os.environ.get("RAILWAY_PROJECT_ID"))


def is_exclude_config_archives_enabled():
    """
    When True, excludes confirmed non-sales [CONFIG] archive records from
    analytical sales aggregation. DISABLED by default until approved.
    """
    return os.environ.get("DYNO_EXCLUDE_CONFIG_ARCHIVES", "0").strip().lower() in ("1", "true", "yes")


def is_sync_reliability_enabled():
    """
    Controls Phase 2A.2 sync locking, idempotency checksum, order-line dedup,
    and bounded retry behavior inside sync_worker.

    SAFETY GUARD (Phase 2A.3): Cannot be enabled in production (Railway) unless
    a validated cross-service distributed lock is explicitly confirmed via
    DYNO_DISTRIBUTED_LOCK_VALIDATED=1.
    """
    if _is_production_runtime():
        if os.environ.get("DYNO_DISTRIBUTED_LOCK_VALIDATED", "0").strip().lower() not in ("1", "true", "yes"):
            return False
    return os.environ.get("DYNO_SYNC_RELIABILITY_ENABLED", "1").strip().lower() in ("1", "true", "yes")


def is_safe_reco_enabled():
    """DYNO_V2_SAFE_RECO — Disabled by default until approved."""
    return os.environ.get("DYNO_V2_SAFE_RECO", "0").strip().lower() in ("1", "true", "yes")


def is_staged_inventory_enabled():
    """DYNO_V2_STAGED_INVENTORY — Disabled by default until approved."""
    return os.environ.get("DYNO_V2_STAGED_INVENTORY", "0").strip().lower() in ("1", "true", "yes")


def is_safe_live_dates_enabled():
    """DYNO_V2_SAFE_LIVE_DATES — Disabled by default until approved."""
    return os.environ.get("DYNO_V2_SAFE_LIVE_DATES", "0").strip().lower() in ("1", "true", "yes")


def is_shared_finance_rules_enabled():
    """DYNO_V2_SHARED_FINANCE_RULES — Disabled by default until approved."""
    return os.environ.get("DYNO_V2_SHARED_FINANCE_RULES", "0").strip().lower() in ("1", "true", "yes")


def is_finance_filter_isolation_enabled():
    """DYNO_V2_FINANCE_FILTER_ISOLATION — Disabled by default until approved."""
    return os.environ.get("DYNO_V2_FINANCE_FILTER_ISOLATION", "0").strip().lower() in ("1", "true", "yes")


def is_finance_blended_v2_enabled():
    """DYNO_V2_FINANCE_BLENDED_V2 — Disabled by default until approved."""
    return os.environ.get("DYNO_V2_FINANCE_BLENDED_V2", "0").strip().lower() in ("1", "true", "yes")


def is_finance_multimonth_v2_enabled():
    """DYNO_V2_FINANCE_MULTIMONTH_V2 — Disabled by default until approved."""
    return os.environ.get("DYNO_V2_FINANCE_MULTIMONTH_V2", "0").strip().lower() in ("1", "true", "yes")


def is_pulse_official_score_enabled():
    """DYNO_V2_PULSE_OFFICIAL_SCORE — Proposed Business Health Score remains unofficial until approved."""
    return os.environ.get("DYNO_V2_PULSE_OFFICIAL_SCORE", "0").strip().lower() in ("1", "true", "yes")


def is_ai_external_llm_enabled():
    """DYNO_V2_AI_EXTERNAL_LLM — External generative AI provider strictly disabled by default."""
    return os.environ.get("DYNO_V2_AI_EXTERNAL_LLM", "0").strip().lower() in ("1", "true", "yes")


def get_all_feature_flags():
    """
    Single authoritative source of feature flag states shared by backend and
    frontend (/api/features & /api/auth/me) so states can never drift or conflict.
    """
    return {
        "DYNO_EXCLUDE_CONFIG_ARCHIVES": is_exclude_config_archives_enabled(),
        "DYNO_SYNC_RELIABILITY_ENABLED": is_sync_reliability_enabled(),
        "DYNO_V2_SAFE_RECO": is_safe_reco_enabled(),
        "DYNO_V2_STAGED_INVENTORY": is_staged_inventory_enabled(),
        "DYNO_V2_SAFE_LIVE_DATES": is_safe_live_dates_enabled(),
        "DYNO_V2_SHARED_FINANCE_RULES": is_shared_finance_rules_enabled(),
        "DYNO_V2_FINANCE_FILTER_ISOLATION": is_finance_filter_isolation_enabled(),
        "DYNO_V2_FINANCE_BLENDED_V2": is_finance_blended_v2_enabled(),
        "DYNO_V2_FINANCE_MULTIMONTH_V2": is_finance_multimonth_v2_enabled(),
        "DYNO_V2_PULSE_OFFICIAL_SCORE": is_pulse_official_score_enabled(),
        "DYNO_V2_AI_EXTERNAL_LLM": is_ai_external_llm_enabled(),
    }


# =============================================================================
# NARROW NON-SALES ARCHIVE / CONFIG FILE CLASSIFIER
# =============================================================================
_CONFIG_PREFIX_RE = re.compile(r"^\[CONFIG\]", re.IGNORECASE)
_CONFIG_ARCHIVE_RE = re.compile(r"^\[CONFIG\]\s*duplicate\s+archive\b", re.IGNORECASE)


def is_config_archive_file(file_name):
    """
    Narrowly identifies non-sales [CONFIG] archive/configuration files
    (e.g. '[CONFIG] duplicate archive [REALTIME_SYNC] 03 Dec 2026 ...').
    Never matches legitimate sales files, [RECO], [REALTIME_SYNC], [RETURN],
    [INVENTORY], [CANCELLATION], or [LAUNCH_DATES].
    """
    if not file_name or not isinstance(file_name, str):
        return False
    trimmed = file_name.strip()
    return bool(_CONFIG_ARCHIVE_RE.match(trimmed) or _CONFIG_PREFIX_RE.match(trimmed))


# =============================================================================
# VALIDATED ORDER-LINE IDENTIFIER & DEDUPLICATION (Preserves Legit Repeated SKUs)
# =============================================================================
def extract_order_line_id(row):
    """
    Return a validated unique line-item identifier (orderItemCode / order_item_code)
    if present and non-empty. Returns None if missing so legitimate repeated SKU
    purchases without line IDs are NEVER falsely flagged as duplicates.
    """
    if not isinstance(row, dict):
        return None
    for key in ("orderItemCode", "order_item_code", "saleOrderItemCode", "sale_order_item_code"):
        val = row.get(key)
        if val is not None:
            cleaned = str(val).strip()
            if cleaned and cleaned.lower() not in ("none", "null", "nan", "unknown", "-"):
                return cleaned
    return None


def deduplicate_order_lines(rows):
    """
    Remove confirmed duplicate order lines within a batch using ONLY validated
    unique line-item identifiers (orderItemCode).

    - Distinct orderItemCodes for identical SKUs in the same order are PRESERVED.
    - Rows without an orderItemCode are PRESERVED (never silently dropped) and
      counted in `missing_id_count` for transparent reporting.

    Returns: (deduplicated_rows, stats_dict)
    """
    if not isinstance(rows, list):
        return [], {"input_count": 0, "output_count": 0, "duplicates_removed": 0, "missing_id_count": 0}

    seen_ids = set()
    output = []
    duplicates_removed = 0
    missing_id_count = 0

    for row in rows:
        line_id = extract_order_line_id(row)
        if line_id is None:
            missing_id_count += 1
            output.append(row)
            continue
        if line_id in seen_ids:
            duplicates_removed += 1
            continue
        seen_ids.add(line_id)
        output.append(row)

    return output, {
        "input_count": len(rows),
        "output_count": len(output),
        "duplicates_removed": duplicates_removed,
        "missing_id_count": missing_id_count,
    }


# =============================================================================
# CHECKSUMS FOR FILE & SYNC IDEMPOTENCY
# =============================================================================
def compute_bytes_sha256(raw_bytes):
    if isinstance(raw_bytes, str):
        raw_bytes = raw_bytes.encode("utf-8")
    return hashlib.sha256(raw_bytes or b"").hexdigest()


def compute_rows_checksum(rows):
    """
    Deterministic SHA-256 checksum over normalized sales/return rows for
    idempotent sync detection and duplicate payload detection.
    """
    if not isinstance(rows, list):
        return hashlib.sha256(b"[]").hexdigest()

    canonical_items = []
    for r in rows:
        if not isinstance(r, dict):
            continue
        canonical_items.append(
            {
                "oic": extract_order_line_id(r) or "",
                "oc": str(r.get("orderCode") or r.get("order_code") or "").strip(),
                "sku": str(r.get("item_color") or "").strip().upper(),
                "size": str(r.get("item_type_size") or "").strip(),
                "ch": str(r.get("channel_name") or "").strip().upper(),
                "dt": str(r.get("parsedDate") or "").strip(),
                "pv": round(float(r.get("priceVal") or r.get("new_sp") or 0), 2),
                "rq": round(float(r.get("return_qty") or 0), 2),
            }
        )
    canonical_items.sort(key=lambda x: (x["oic"], x["oc"], x["dt"], x["sku"], x["size"], x["ch"], x["pv"]))
    encoded = json.dumps(canonical_items, separators=(",", ":"), sort_keys=True).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


# =============================================================================
# ARCHIVE DUPLICATE VERIFICATION & FINANCIAL IMPACT ANALYZER (TASK 2)
# =============================================================================
def analyze_archive_duplicates(archive_rows, reference_sales_rows):
    """
    Row-by-row verification of candidate archive/config rows against active sales
    rows using orderItemCode, orderCode, item_color, timestamp, and priceVal.
    Does NOT assume all archive rows are duplicates; classifies every single row.
    """
    ref_by_item = {}
    for row in (reference_sales_rows or []):
        oic = extract_order_line_id(row)
        if oic:
            ref_by_item[oic] = row

    exact_matches = []
    price_drift_matches = []
    unmatched_rows = []
    missing_id_rows = []

    ch_units = Counter()
    ch_revenue = Counter()
    cat_units = Counter()
    div_units = Counter()
    sku_units = Counter()

    total_archive_rev = 0.0
    confirmed_dup_rev = 0.0

    for row in (archive_rows or []):
        pv = float(row.get("priceVal") or row.get("new_sp") or 0)
        total_archive_rev += pv
        oic = extract_order_line_id(row)
        ch = str(row.get("channel_name") or "Unknown")
        cat = str(row.get("categories") or "Unknown")
        div = str(row.get("division") or "Unknown")
        sku = str(row.get("item_color") or "Unknown")

        if oic is None:
            missing_id_rows.append(row)
            continue

        ref = ref_by_item.get(oic)
        if not ref:
            unmatched_rows.append(row)
            continue

        confirmed_dup_rev += pv
        ch_units[ch] += 1
        ch_revenue[ch] += pv
        cat_units[cat] += 1
        div_units[div] += 1
        sku_units[sku] += 1

        ref_pv = float(ref.get("priceVal") or ref.get("new_sp") or 0)
        same_fields = (
            abs(ref_pv - pv) < 0.01
            and str(ref.get("orderCode") or "") == str(row.get("orderCode") or "")
            and str(ref.get("item_color") or "").strip().upper() == sku.strip().upper()
            and str(ref.get("parsedDate") or "") == str(row.get("parsedDate") or "")
        )
        if same_fields:
            exact_matches.append(oic)
        else:
            price_drift_matches.append({"orderItemCode": oic, "archive_price": pv, "active_price": ref_pv})

    ref_rev = sum(float(r.get("priceVal") or r.get("new_sp") or 0) for r in (reference_sales_rows or []))
    ref_units = len(reference_sales_rows or [])
    combined_rev = ref_rev + total_archive_rev
    combined_units = ref_units + len(archive_rows or [])

    return {
        "archive_row_count": len(archive_rows or []),
        "confirmed_duplicate_count": len(exact_matches) + len(price_drift_matches),
        "exact_full_field_matches": len(exact_matches),
        "order_item_price_drift_matches": len(price_drift_matches),
        "unmatched_unique_count": len(unmatched_rows),
        "missing_order_item_id_count": len(missing_id_rows),
        "archive_total_revenue": round(total_archive_rev, 2),
        "confirmed_duplicate_revenue": round(confirmed_dup_rev, 2),
        "reference_revenue": round(ref_rev, 2),
        "reference_units": ref_units,
        "combined_revenue": round(combined_rev, 2),
        "combined_units": combined_units,
        "reference_asp": round(ref_rev / ref_units, 2) if ref_units else 0.0,
        "combined_asp": round(combined_rev / combined_units, 2) if combined_units else 0.0,
        "channel_units_impact": dict(ch_units),
        "channel_revenue_impact": {k: round(v, 2) for k, v in ch_revenue.items()},
        "category_units_impact": dict(cat_units),
        "division_units_impact": dict(div_units),
        "affected_sku_count": len(sku_units),
        "price_drift_details": price_drift_matches,
    }


# =============================================================================
# SALES & RETURNS FILE UPLOAD DUPLICATE PRE-CHECK (TASK 4 — BACKEND SUPPORT)
# =============================================================================
def check_upload_duplicates(
    file_name,
    file_checksum,
    candidate_rows,
    existing_files_meta=None,
    existing_rows=None,
    upload_type="sales",
):
    """
    Analyze a candidate Sales or Returns upload against existing files & rows.
    Returns a structured warning preview without mutating any data:
    - exact_file_duplicate: matching checksum or identical base name + record count
    - duplicate_order_line_ids: confirmed duplicate orderItemCodes (only when present!)
    - overlapping_dates: dates already present in existing dataset
    - missing_id_rows: rows without reliable orderItemCode (flagged as ambiguous, NOT duplicates)
    - warnings: human-readable advisory list
    """
    existing_files_meta = existing_files_meta or []
    existing_rows = existing_rows or []
    candidate_rows = candidate_rows or []

    def _base_name(n):
        s = re.sub(r"^\[(RETURN|INVENTORY|CANCELLATION|RECO)\]\s*", "", str(n or "").strip(), flags=re.I)
        s = re.sub(r"\s*\(Part\s+\d+\/\d+\)$", "", s, flags=re.I)
        return s.strip().lower()

    cand_base = _base_name(file_name)
    cand_count = len(candidate_rows)
    payload_checksum = compute_rows_checksum(candidate_rows)

    matching_file_names = []
    exact_checksum_match = False
    for mf in existing_files_meta:
        if file_checksum and mf.get("file_checksum") and mf.get("file_checksum") == file_checksum:
            exact_checksum_match = True
            matching_file_names.append(mf.get("name"))
        elif payload_checksum and mf.get("payload_checksum") and mf.get("payload_checksum") == payload_checksum:
            exact_checksum_match = True
            matching_file_names.append(mf.get("name"))
        elif cand_base and _base_name(mf.get("name")) == cand_base:
            matching_file_names.append(mf.get("name"))

    # Order-line duplicate detection ONLY where reliable orderItemCode exists
    existing_oics = set()
    existing_dates = Counter()
    for er in existing_rows:
        oic = extract_order_line_id(er)
        if oic:
            existing_oics.add(oic)
        d_key = str(er.get("parsedDate") or "")[:10]
        if d_key and len(d_key) == 10:
            existing_dates[d_key] += 1

    cand_seen_oics = set()
    internal_dup_oics = []
    cross_file_dup_oics = []
    missing_id_count = 0
    cand_dates = Counter()

    for cr in candidate_rows:
        d_key = str(cr.get("parsedDate") or "")[:10]
        if d_key and len(d_key) == 10:
            cand_dates[d_key] += 1
        oic = extract_order_line_id(cr)
        if oic is None:
            missing_id_count += 1
            continue
        if oic in cand_seen_oics:
            internal_dup_oics.append(oic)
        else:
            cand_seen_oics.add(oic)
        if oic in existing_oics:
            cross_file_dup_oics.append(oic)

    overlapping_dates = sorted(set(cand_dates.keys()) & set(existing_dates.keys()))
    warnings = []
    if exact_checksum_match:
        warnings.append("Exact file/content checksum matches a previously uploaded file.")
    elif matching_file_names:
        warnings.append(f"Filename matches existing uploaded file(s): {', '.join(matching_file_names[:3])}.")
    if cross_file_dup_oics:
        warnings.append(f"{len(cross_file_dup_oics)} confirmed duplicate order-line ID(s) already exist in the database.")
    if internal_dup_oics:
        warnings.append(f"{len(internal_dup_oics)} duplicate order-line ID(s) detected inside this file.")
    if overlapping_dates:
        warnings.append(
            f"Uploaded {upload_type} file overlaps {len(overlapping_dates)} existing date(s) "
            f"({overlapping_dates[0]} to {overlapping_dates[-1]})."
        )
    if missing_id_count > 0:
        warnings.append(
            f"{missing_id_count} of {cand_count} row(s) do not contain unique order-line IDs; "
            "repeated SKU rows are preserved as ambiguous and NOT treated as confirmed duplicates."
        )

    has_potential_duplicates = bool(
        exact_checksum_match or matching_file_names or cross_file_dup_oics or internal_dup_oics or overlapping_dates
    )

    return {
        "upload_type": upload_type,
        "file_name": file_name,
        "file_checksum": file_checksum or "",
        "payload_checksum": payload_checksum,
        "row_count": cand_count,
        "has_potential_duplicates": has_potential_duplicates,
        "exact_checksum_match": exact_checksum_match,
        "matching_file_names": matching_file_names[:10],
        "confirmed_duplicate_line_count": len(cross_file_dup_oics),
        "internal_duplicate_line_count": len(internal_dup_oics),
        "overlapping_dates": overlapping_dates,
        "missing_order_id_count": missing_id_count,
        "warnings": warnings,
    }
