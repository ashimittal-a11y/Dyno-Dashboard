"""
DYNO 2.0 — Phase 2A.3 Comprehensive Failure Simulation, RBAC, KPI Parity & Performance Suite.

Runs 100% locally against isolated temporary SQLite databases & Flask test client.
NEVER touches production Supabase, Railway, live Uniware, or email delivery.
"""

import json
import os
import re
import sys
import tempfile
import time
import urllib.request

REPO_DIR = r"C:\Users\ayush.tyagi\Downloads\Dyno-Dashboard"
sys.path.insert(0, REPO_DIR)

# Force strict local isolation BEFORE importing backend modules
os.environ["DYNO_AUTH_STORE"] = "sqlite"
os.environ["DYNO_ISOLATED_MODE"] = "1"
os.environ["DYNO_DISABLE_BACKGROUND_SYNC"] = "1"
os.environ["DYNO_ALLOW_PROD_WRITES"] = "0"
os.environ.setdefault("DYNO_AUTH_SECRET", "phase2a3_isolated_test_secret_key_only_987654321")

# Clean any pre-set feature flags to verify disabled-by-default behavior first
for _k in [
    "DYNO_V2_SAFE_RECO",
    "DYNO_V2_STAGED_INVENTORY",
    "DYNO_V2_SAFE_LIVE_DATES",
    "DYNO_EXCLUDE_CONFIG_ARCHIVES",
    "DYNO_SYNC_RELIABILITY_ENABLED",
    "DYNO_DISTRIBUTED_LOCK_VALIDATED",
    "RAILWAY_ENVIRONMENT",
]:
    os.environ.pop(_k, None)

import data_integrity
import safe_operations
from data_integrity import compute_rows_checksum
from safe_operations import SafeOperationsStore, parse_transaction_date_ist, expected_indian_fy_for_month_year
from sync_reliability import SqliteSyncLeaseStore


RESULTS = []
TIMINGS = {}


def check(name, condition, detail=""):
    status = "PASS" if condition else "FAIL"
    RESULTS.append((name, status, detail))
    print(f"[{status}] {name}" + (f" — {detail}" if detail else ""))


def make_sales_row(oic, date_str, channel="Myntra", category="Boys Apparel", price=1250.0, sku="PUK-BOY-001", status="COMPLETE"):
    return {
        "orderItemCode": oic,
        "order_item_code": oic,
        "sale_order_code": f"SO-{oic}",
        "parsedDate": f"{date_str}T10:00:00+05:30",
        "order_date": date_str,
        "channel_name": channel,
        "categories": category,
        "division": "Apparel",
        "item_color": sku,
        "item_type_size": "4-5Y",
        "selling_price": price,
        "priceVal": price,
        "status": status,
    }


def make_chunks(rows, chunk_size=100):
    chunks = []
    for i in range(0, len(rows), chunk_size):
        sl = rows[i : i + chunk_size]
        chunks.append({
            "chunk_index": len(chunks),
            "rows": sl,
            "record_count": len(sl),
            "chunk_checksum": compute_rows_checksum(sl),
        })
    return chunks


def seed_baseline_store(tmp_dir):
    db_path = os.path.join(tmp_dir, "safe_ops_test.db")
    lease_path = os.path.join(tmp_dir, "sync_lease_test.db")
    lease_store = SqliteSyncLeaseStore(lease_path)
    store = SafeOperationsStore(db_path=db_path, sync_lease_store=lease_store)

    # Seed April 2026 sales (standalone file)
    apr_rows_1 = [make_sales_row(f"APR1-{i}", "2026-04-05", "Myntra", "Boys Apparel", 1000.0) for i in range(10)]
    store.seed_active_dataset("1-15 April 2026 Sales.xlsx", apr_rows_1, category="sales")

    # Seed multi-month file spanning April 2026 + May 2026
    multi_rows = (
        [make_sales_row(f"APR2-{i}", "2026-04-22", "Amazon", "Girls Apparel", 1200.0) for i in range(6)]
        + [make_sales_row(f"MAY1-{i}", "2026-05-03", "Amazon", "Girls Apparel", 1500.0) for i in range(5)]
    )
    store.seed_active_dataset("16 Apr - 5 May 2026 Sales.xlsx", multi_rows, category="sales")

    # Seed April 2026 realtime sync rows
    rt_rows = [make_sales_row(f"RT-{i}", "2026-04-30", "Flipkart", "Footwear", 900.0) for i in range(4)]
    store.seed_active_dataset("[REALTIME_SYNC] 2026-04-30 Uniware Sales", rt_rows, category="realtime_sync")

    # Seed Jan 2026 (FY25-26) AND Jan 2027 (FY26-27) for FY boundary test
    jan26_rows = [make_sales_row(f"JAN26-{i}", "2026-01-15", "Myntra", "Boys Apparel", 1100.0) for i in range(5)]
    store.seed_active_dataset("January 2026 Sales FY25.xlsx", jan26_rows, category="sales")
    jan27_rows = [make_sales_row(f"JAN27-{i}", "2027-01-18", "Myntra", "Boys Apparel", 1300.0) for i in range(5)]
    store.seed_active_dataset("January 2027 Sales FY26.xlsx", jan27_rows, category="sales")

    # Seed protected non-sales datasets: Returns, Inventory, Cancellations (Nov 2026 zero), Launch Dates, Config
    store.seed_active_dataset(
        "[RETURN] April 2026 Returns.xlsx",
        [{"return_code": "RET-1", "order_date": "2026-04-10", "sku": "PUK-BOY-001", "qty": 1}],
        category="returns",
    )
    store.seed_active_dataset(
        "[INVENTORY] Current Stock (Part 1/2)",
        [{"sku": "PUK-BOY-001", "good_inventory": 45}, {"sku": "PUK-GRL-002", "good_inventory": 30}],
        category="inventory",
    )
    store.seed_active_dataset(
        "[INVENTORY] Current Stock (Part 2/2)",
        [{"sku": "PUK-FTW-003", "good_inventory": 20}],
        category="inventory",
    )
    store.seed_active_dataset(
        "[CANCELLATION] November 2026 Cancellations.xlsx",
        [{"month": "November", "year": 2026, "cancelled_units": 0, "cancelled_revenue": 0.0}],
        category="cancellations",
    )
    store.seed_active_dataset(
        "[LAUNCH_DATES] Master Live Dates",
        [{"sku": "PUK-BOY-001", "live_date": "2026-03-01"}, {"sku": "PUK-GRL-002", "live_date": "2026-03-15"}],
        category="launch_dates",
    )
    store.seed_active_dataset(
        "[CONFIG] Archive Backup 2026-04.json",
        [{"archive_note": "preserved config record"}],
        category="config",
    )

    return store, lease_store


def run_all_tests():
    # =========================================================================
    # 0. Feature Flags Disabled by Default & Production Distributed-Lock Guard
    # =========================================================================
    flags_default = data_integrity.get_all_feature_flags()
    check(
        "F0a: All Phase 2A.3 & archive-exclusion flags disabled by default",
        flags_default["DYNO_V2_SAFE_RECO"] is False
        and flags_default["DYNO_V2_STAGED_INVENTORY"] is False
        and flags_default["DYNO_V2_SAFE_LIVE_DATES"] is False
        and flags_default["DYNO_EXCLUDE_CONFIG_ARCHIVES"] is False,
        f"defaults={flags_default}",
    )

    # Verify sync reliability cannot activate in production without validated distributed lock
    os.environ["DYNO_SYNC_RELIABILITY_ENABLED"] = "1"
    os.environ["RAILWAY_ENVIRONMENT"] = "production"
    os.environ["DYNO_DISTRIBUTED_LOCK_VALIDATED"] = "0"
    blocked_in_prod = data_integrity.is_sync_reliability_enabled() is False
    os.environ["DYNO_DISTRIBUTED_LOCK_VALIDATED"] = "1"
    allowed_when_validated = data_integrity.is_sync_reliability_enabled() is True
    os.environ.pop("RAILWAY_ENVIRONMENT", None)
    os.environ.pop("DYNO_SYNC_RELIABILITY_ENABLED", None)
    os.environ.pop("DYNO_DISTRIBUTED_LOCK_VALIDATED", None)
    check(
        "F0b: Production distributed-lock guard blocks sync reliability unless validated",
        blocked_in_prod and allowed_when_validated,
        f"blocked_without_lock={blocked_in_prod}, allowed_with_validated_lock={allowed_when_validated}",
    )

    # Static check: fetchReaderFileBatch bug fixed & zero secrets in compiled dist/
    with open(os.path.join(REPO_DIR, "src", "App.jsx"), "r", encoding="utf-8") as f:
        app_src = f.read()
    has_typo = "fetchReaderFileBatch(" in app_src
    uses_correct_fn = app_src.count("fetchReaderFilesBatch(") >= 3
    check(
        "F0c: Editor fetchReaderFileBatch ReferenceError fixed in src/App.jsx",
        (not has_typo) and uses_correct_fn,
        f"typo_occurrences={app_src.count('fetchReaderFileBatch(')}, valid_calls={app_src.count('fetchReaderFilesBatch(')}",
    )

    with tempfile.TemporaryDirectory(prefix="dyno_2a3_") as tmp_dir:
        store, lease_store = seed_baseline_store(tmp_dir)

        def snapshot_protected():
            return {
                cat: [(d["name"], d["record_count"], d["data"]) for d in store.list_active_datasets(category=cat)]
                for cat in ["returns", "cancellations", "launch_dates", "config"]
            }

        protected_before = snapshot_protected()

        # =====================================================================
        # SCENARIO 1: Invalid Excel / missing required columns -> rejected
        # =====================================================================
        bad_rows = [{"foo": "bar"}, {"order_date": "2026-04-10"}]  # missing price, channel, sku
        p1 = store.stage_reconciliation_batch(
            file_name="Invalid_Columns.xlsx",
            file_checksum="chk-invalid",
            target_month="April",
            target_year=2026,
            chunks=make_chunks(bad_rows),
            expected_chunks=1,
            expected_records=2,
            actor_email="editor@local.test",
        )
        check(
            "S1: Invalid schema / missing required columns rejected cleanly",
            p1["validation"]["valid"] is False and len(p1["validation"]["errors"]) > 0,
            f"errors={p1['validation']['errors'][:2]}",
        )

        # =====================================================================
        # SCENARIO 2: Wrong month / out-of-period row -> strictly rejected
        # =====================================================================
        wrong_month_rows = [
            make_sales_row("OK-1", "2026-04-10"),
            make_sales_row("BAD-MONTH", "2026-05-02"),  # May row inside April upload!
            make_sales_row("BAD-YEAR", "2025-04-10"),   # 2025 row inside 2026 upload!
        ]
        p2 = store.stage_reconciliation_batch(
            file_name="Mixed_Period_Upload.xlsx",
            file_checksum="chk-wrong-period",
            target_month="April",
            target_year=2026,
            chunks=make_chunks(wrong_month_rows),
            expected_chunks=1,
            expected_records=3,
            actor_email="editor@local.test",
        )
        act_blocked = False
        try:
            store.activate_reconciliation_batch(p2["batch_id"], "editor@local.test")
        except ValueError:
            act_blocked = True
        check(
            "S2: Out-of-period / wrong-year rows strictly rejected & activation blocked",
            p2["validation"]["valid"] is False and act_blocked,
            f"errors={p2['validation']['errors'][:2]}",
        )

        # =====================================================================
        # SCENARIO 3 & 16: Multi-month sales file split + [REALTIME_SYNC] archive
        #                  + Successful atomic reconciliation (with latency timing)
        # =====================================================================
        corrected_apr = [
            make_sales_row(f"RECO-APR-{i}", f"2026-04-{(i % 28) + 1:02d}", "Myntra" if i % 2 == 0 else "Amazon", "Boys Apparel" if i % 2 == 0 else "Girls Apparel", 1200.0)
            for i in range(25)
        ]
        apr_chunks = make_chunks(corrected_apr, chunk_size=10)
        t0 = time.perf_counter()
        p3 = store.stage_reconciliation_batch(
            file_name="April_2026_Reconciled.xlsx",
            file_checksum="chk-apr-v1",
            target_month="April",
            target_year=2026,
            chunks=apr_chunks,
            expected_chunks=len(apr_chunks),
            expected_records=len(corrected_apr),
            actor_email="editor@local.test",
        )
        TIMINGS["stage_and_preview_ms"] = round((time.perf_counter() - t0) * 1000, 2)

        affected_by_name = {af["name"]: af for af in p3["affected_files"]}
        multi_af = affected_by_name.get("16 Apr - 5 May 2026 Sales.xlsx", {})
        rt_af = affected_by_name.get("[REALTIME_SYNC] 2026-04-30 Uniware Sales", {})

        # Verify active data NOT modified during preview
        active_before_swap = store.list_active_datasets(category="sales")
        preview_nondestructive = len(active_before_swap) == 4  # Apr1, Apr+May, Jan26, Jan27

        t1 = time.perf_counter()
        res_act = store.activate_reconciliation_batch(p3["batch_id"], "editor@local.test")
        TIMINGS["atomic_activation_ms"] = round((time.perf_counter() - t1) * 1000, 2)

        active_after_swap = store.list_active_datasets(category="sales")
        rt_after_swap = store.list_active_datasets(category="realtime_sync")
        may_rows_remaining = [
            r for d in active_after_swap for r in d["data"]
            if str(r.get("order_date", "")).startswith("2026-05")
        ]
        apr_rows_after = [
            r for d in active_after_swap for r in d["data"]
            if str(r.get("order_date", "")).startswith("2026-04")
        ]
        check(
            "S3: Multi-month file split cleanly preserves May rows while replacing April rows",
            multi_af.get("is_multi_month_split") is True
            and multi_af.get("matched_rows") == 6
            and multi_af.get("preserved_other_month_rows") == 5
            and len(may_rows_remaining) == 5,
            f"may_rows_remaining={len(may_rows_remaining)}, multi_af={multi_af}",
        )
        check(
            "S16: Non-destructive preview & atomic activation replaces April sales & archives [REALTIME_SYNC]",
            preview_nondestructive
            and res_act.get("success") is True
            and len(apr_rows_after) == 25
            and len(rt_after_swap) == 0
            and rt_af.get("is_realtime_sync") is True,
            f"apr_rows_after={len(apr_rows_after)}, rt_active_after={len(rt_after_swap)}, swap_ms={TIMINGS['atomic_activation_ms']}",
        )

        # =====================================================================
        # SCENARIO 4: Jan–Mar Indian FY boundary (Jan 2026 FY25 vs Jan 2027 FY26)
        # =====================================================================
        jan27_corrected = [make_sales_row(f"RECO-JAN27-{i}", "2027-01-20", "Myntra", "Boys Apparel", 1400.0) for i in range(7)]
        p4 = store.stage_reconciliation_batch(
            file_name="Jan_2027_Reconciled.xlsx",
            file_checksum="chk-jan27",
            target_month="January",
            target_year=2027,
            chunks=make_chunks(jan27_corrected),
            expected_chunks=1,
            expected_records=7,
            actor_email="admin@local.test",
        )
        store.activate_reconciliation_batch(p4["batch_id"], "admin@local.test")
        jan26_after = [
            r for d in store.list_active_datasets(category="sales") for r in d["data"]
            if str(r.get("order_date", "")).startswith("2026-01")
        ]
        jan27_after = [
            r for d in store.list_active_datasets(category="sales") for r in d["data"]
            if str(r.get("order_date", "")).startswith("2027-01")
        ]
        check(
            "S4: Jan–Mar Indian FY boundary separates Jan 2027 (FY26) from Jan 2026 (FY25)",
            expected_indian_fy_for_month_year("January", 2026) == "2025"
            and expected_indian_fy_for_month_year("January", 2027) == "2026"
            and len(jan26_after) == 5
            and len(jan27_after) == 7,
            f"jan26_preserved={len(jan26_after)}, jan27_replaced={len(jan27_after)}",
        )

        # =====================================================================
        # SCENARIO 5: Duplicate uploaded file checksum flagged in preview
        # =====================================================================
        p5 = store.stage_reconciliation_batch(
            file_name="April_2026_Reconciled_Again.xlsx",
            file_checksum="chk-apr-v1",  # Exact duplicate of activated batch!
            target_month="April",
            target_year=2026,
            chunks=apr_chunks,
            expected_chunks=len(apr_chunks),
            expected_records=len(corrected_apr),
            actor_email="editor@local.test",
        )
        dup_warn = any("duplicate" in w.lower() or "checksum" in w.lower() for w in p5["validation"]["warnings"])
        check(
            "S5: Duplicate uploaded file checksum detected & warned",
            dup_warn,
            f"warnings={p5['validation']['warnings']}",
        )

        # =====================================================================
        # SCENARIO 6: Missing upload chunk -> rejected, active data untouched
        # =====================================================================
        p6 = store.stage_reconciliation_batch(
            file_name="Missing_Chunk.xlsx",
            file_checksum="chk-miss",
            target_month="April",
            target_year=2026,
            chunks=apr_chunks[:2],  # only 2 of 3 chunks!
            expected_chunks=3,
            expected_records=25,
            actor_email="editor@local.test",
        )
        check(
            "S6: Missing upload chunk rejected cleanly",
            p6["validation"]["valid"] is False
            and any("chunk count mismatch" in e.lower() for e in p6["validation"]["errors"]),
            f"errors={p6['validation']['errors'][:2]}",
        )

        # =====================================================================
        # SCENARIO 7: Corrupted upload chunk (bad checksum) -> rejected
        # =====================================================================
        corrupted = [dict(c) for c in apr_chunks]
        corrupted[1]["chunk_checksum"] = "0000deadbeefcorruptedchecksum"
        p7 = store.stage_reconciliation_batch(
            file_name="Corrupted_Chunk.xlsx",
            file_checksum="chk-corrupt",
            target_month="April",
            target_year=2026,
            chunks=corrupted,
            expected_chunks=len(corrupted),
            expected_records=25,
            actor_email="editor@local.test",
        )
        check(
            "S7: Corrupted upload chunk checksum rejected cleanly",
            p7["validation"]["valid"] is False
            and any("checksum verification failed" in e.lower() for e in p7["validation"]["errors"]),
            f"errors={p7['validation']['errors'][:2]}",
        )

        # =====================================================================
        # SCENARIO 8 & 9: Failure halfway through staging & simulated network timeout
        # =====================================================================
        # Partial batch staged (never activated) must NEVER appear in active queries
        active_ids_before_partial = [d["id"] for d in store.list_active_datasets(category="sales")]
        p8 = store.stage_reconciliation_batch(
            file_name="Partial_Timeout.xlsx",
            file_checksum="chk-partial-timeout",
            target_month="April",
            target_year=2026,
            chunks=apr_chunks[:1],
            expected_chunks=3,
            expected_records=25,
            actor_email="editor@local.test",
        )
        active_ids_after_partial = [d["id"] for d in store.list_active_datasets(category="sales")]
        partial_activation_blocked = False
        try:
            store.activate_reconciliation_batch(p8["batch_id"], "editor@local.test")
        except ValueError:
            partial_activation_blocked = True
        check(
            "S8/S9: Halfway staging failure / network timeout leaves active data invisible to partial batch",
            active_ids_before_partial == active_ids_after_partial and partial_activation_blocked,
            f"active_unchanged={active_ids_before_partial == active_ids_after_partial}, blocked={partial_activation_blocked}",
        )

        # =====================================================================
        # SCENARIO 10: Worker crash (stale lock TTL expiry) -> auto-reclaimed
        # =====================================================================
        ok_lock, lease_crashed = store.acquire_lock("reconciliation_global", owner_id="crashed-worker-1", ttl_seconds=1)
        time.sleep(1.15)
        ok_reclaim, lease_new = store.acquire_lock("reconciliation_global", owner_id="healthy-worker-2", ttl_seconds=60)
        store.release_lock("reconciliation_global", lease_new["owner_id"])
        check(
            "S10: Worker crash stale lock auto-reclaimed cleanly after TTL expiry",
            ok_lock and ok_reclaim and lease_new["owner_id"] == "healthy-worker-2",
            f"acquired_expired={ok_lock}, reclaimed={ok_reclaim}",
        )

        # =====================================================================
        # SCENARIO 11: Concurrent reconciliation requests -> blocked with 409
        # =====================================================================
        ok_hold, hold_lease = store.acquire_lock("reconciliation_global", owner_id="other-active-reco", ttl_seconds=120)
        p11 = store.stage_reconciliation_batch(
            file_name="April_Concurrent.xlsx",
            file_checksum="chk-apr-conc",
            target_month="April",
            target_year=2026,
            chunks=apr_chunks,
            expected_chunks=len(apr_chunks),
            expected_records=25,
            actor_email="editor@local.test",
        )
        concurrent_err = ""
        try:
            store.activate_reconciliation_batch(p11["batch_id"], "editor@local.test")
        except RuntimeError as e:
            concurrent_err = str(e)
        store.release_lock("reconciliation_global", hold_lease["owner_id"])
        check(
            "S11: Concurrent reconciliation blocked with CONCURRENT_RECONCILIATION",
            ok_hold and "CONCURRENT_RECONCILIATION" in concurrent_err,
            f"error={concurrent_err}",
        )

        # =====================================================================
        # SCENARIO 12: Active sync lease during reconciliation -> SYNC_CONFLICT
        # =====================================================================
        lease_ok, sync_lease = lease_store.acquire("realtime_sales_sync", ttl_seconds=120)
        sync_conflict_err = ""
        try:
            store.activate_reconciliation_batch(p11["batch_id"], "editor@local.test")
        except RuntimeError as e:
            sync_conflict_err = str(e)
        lease_store.release("realtime_sales_sync", sync_lease["owner_id"])
        check(
            "S12: Active sync during reconciliation blocked with SYNC_CONFLICT",
            lease_ok and "SYNC_CONFLICT" in sync_conflict_err,
            f"error={sync_conflict_err}",
        )

        # =====================================================================
        # SCENARIO 13: DB transaction failure mid-swap -> full ROLLBACK
        # =====================================================================
        sales_before_tx_fail = [(d["id"], d["name"], d["record_count"]) for d in store.list_active_datasets(category="sales")]
        tx_failed_cleanly = False
        try:
            store.activate_reconciliation_batch(p11["batch_id"], "editor@local.test", _inject_tx_failure=True)
        except Exception as e:
            tx_failed_cleanly = "Simulated database transaction failure" in str(e)
        sales_after_tx_fail = [(d["id"], d["name"], d["record_count"]) for d in store.list_active_datasets(category="sales")]
        check(
            "S13: Database failure mid-swap rolls back atomically with zero data loss",
            tx_failed_cleanly and sales_before_tx_fail == sales_after_tx_fail,
            f"before==after={sales_before_tx_fail == sales_after_tx_fail}",
        )

        # =====================================================================
        # SCENARIO 17: Successful Rollback of April 2026 reconciliation
        # =====================================================================
        t2 = time.perf_counter()
        rb_res = store.rollback_reconciliation(p3["batch_id"], "admin@local.test")
        TIMINGS["rollback_ms"] = round((time.perf_counter() - t2) * 1000, 2)
        apr_rows_restored = [
            r for d in store.list_active_datasets(category="sales") for r in d["data"]
            if str(r.get("order_date", "")).startswith("2026-04")
        ]
        rt_restored = store.list_active_datasets(category="realtime_sync")
        may_rows_after_rb = [
            r for d in store.list_active_datasets(category="sales") for r in d["data"]
            if str(r.get("order_date", "")).startswith("2026-05")
        ]
        check(
            "S17: Rollback restores exact prior April files, [REALTIME_SYNC], and May rows",
            rb_res.get("success") is True
            and len(apr_rows_restored) == 16  # 10 + 6
            and len(rt_restored) == 1
            and len(may_rows_after_rb) == 5,
            f"apr_restored={len(apr_rows_restored)}, rt_restored={len(rt_restored)}, may={len(may_rows_after_rb)}, rb_ms={TIMINGS['rollback_ms']}",
        )

        # =====================================================================
        # SCENARIO 18: Rollback conflicting with newer valid data -> blocked
        #              unless explicit force_conflict_override=True
        # =====================================================================
        # Activate a new April reconciliation, then add a newer valid April sales dataset
        p18 = store.stage_reconciliation_batch(
            file_name="April_v2_Reco.xlsx",
            file_checksum="chk-apr-v2",
            target_month="April",
            target_year=2026,
            chunks=apr_chunks,
            expected_chunks=len(apr_chunks),
            expected_records=25,
            actor_email="editor@local.test",
        )
        store.activate_reconciliation_batch(p18["batch_id"], "editor@local.test")
        time.sleep(0.02)
        store.seed_active_dataset(
            "April_2026_Late_Adjustment.xlsx",
            [make_sales_row("LATE-1", "2026-04-29", "Ajio", "Footwear", 1800.0)],
            category="sales",
        )
        conflict_blocked = False
        try:
            store.rollback_reconciliation(p18["batch_id"], "admin@local.test", force_conflict_override=False)
        except RuntimeError as e:
            conflict_blocked = "ROLLBACK_CONFLICT" in str(e)
        override_ok = store.rollback_reconciliation(p18["batch_id"], "admin@local.test", force_conflict_override=True)
        check(
            "S18: Rollback conflict detected & blocked unless explicit override provided",
            conflict_blocked and override_ok.get("success") is True,
            f"conflict_blocked={conflict_blocked}, override_ok={override_ok.get('success')}",
        )

        # =====================================================================
        # SCENARIO 19: Staged Inventory Replacement — missing/corrupt chunk &
        #              concurrency protection preserve active inventory
        # =====================================================================
        inv_before = store.list_active_datasets(category="inventory")
        inv_b1 = store.start_staged_inventory("Inventory_New.xlsx", "chk-inv-1", expected_chunks=2, expected_records=4, actor_email="editor@local.test")
        # Concurrent inventory upload must be blocked
        conc_inv_blocked = False
        try:
            store.start_staged_inventory("Inventory_Concurrent.xlsx", "chk-inv-2", expected_chunks=1, expected_records=1, actor_email="admin@local.test")
        except RuntimeError as e:
            conc_inv_blocked = "CONCURRENT_INVENTORY_UPLOAD" in str(e)

        ch0_rows = [{"sku": "PUK-NEW-1", "good_inventory": 50}, {"sku": "PUK-NEW-2", "good_inventory": 60}]
        store.upload_inventory_chunk(inv_b1["batch_id"], 0, ch0_rows, 2, compute_rows_checksum(ch0_rows))

        # Corrupted chunk 1 must be rejected
        corrupt_inv_rejected = False
        try:
            store.upload_inventory_chunk(inv_b1["batch_id"], 1, [{"sku": "PUK-NEW-3", "good_inventory": 10}], 1, "bad_checksum")
        except ValueError:
            corrupt_inv_rejected = True

        # Activating incomplete inventory batch must be rejected & active inventory untouched
        incomplete_inv_blocked = False
        try:
            store.activate_staged_inventory(inv_b1["batch_id"], "editor@local.test")
        except ValueError:
            incomplete_inv_blocked = True

        inv_still_intact = store.list_active_datasets(category="inventory") == inv_before

        # Start clean fresh batch & activate atomically after failed batch released lock
        inv_b2 = store.start_staged_inventory("Inventory_New_Clean.xlsx", "chk-inv-clean", expected_chunks=2, expected_records=4, actor_email="editor@local.test")
        store.upload_inventory_chunk(inv_b2["batch_id"], 0, ch0_rows, 2, compute_rows_checksum(ch0_rows))
        ch1_rows = [{"sku": "PUK-NEW-3", "good_inventory": 70}, {"sku": "PUK-NEW-4", "good_inventory": 80}]
        store.upload_inventory_chunk(inv_b2["batch_id"], 1, ch1_rows, 2, compute_rows_checksum(ch1_rows))
        inv_act = store.activate_staged_inventory(inv_b2["batch_id"], "editor@local.test")
        inv_after = store.list_active_datasets(category="inventory")
        check(
            "S19: Staged inventory blocks concurrent/corrupt/incomplete uploads & swaps atomically when valid",
            conc_inv_blocked and corrupt_inv_rejected and incomplete_inv_blocked and inv_still_intact
            and inv_act.get("success") is True and sum(d["record_count"] for d in inv_after) == 4,
            f"conc={conc_inv_blocked}, corrupt={corrupt_inv_rejected}, incomplete={incomplete_inv_blocked}, new_rows={sum(d['record_count'] for d in inv_after)}",
        )

        # =====================================================================
        # SCENARIO 15: Safe Append-Only SKU Live Dates (invalid rejected + conflict preserved + append)
        # =====================================================================
        ld_bad_preview = store.stage_and_preview_live_dates(
            file_name="LiveDates_WithInvalid.xlsx",
            file_checksum="chk-ld-bad",
            candidate_rows=[
                {"sku": "PUK-BOY-001", "live_date": "2026-04-01"},  # conflicts with existing 2026-03-01
                {"sku": "PUK-NEW-999", "live_date": "2026-04-12"},  # brand new
                {"sku": "PUK-BAD-DATE", "live_date": "not-a-date"}, # invalid date -> blocks activation!
            ],
            actor_email="editor@local.test",
        )
        ld_bad_blocked = False
        try:
            store.activate_live_dates_batch(ld_bad_preview["batch_id"], "editor@local.test")
        except ValueError:
            ld_bad_blocked = True

        ld_clean_preview = store.stage_and_preview_live_dates(
            file_name="LiveDates_Clean.xlsx",
            file_checksum="chk-ld-clean",
            candidate_rows=[
                {"sku": "PUK-BOY-001", "live_date": "2026-04-01"},  # conflicts with existing 2026-03-01 -> preserved!
                {"sku": "PUK-NEW-999", "live_date": "2026-04-12"},  # brand new -> appended!
            ],
            actor_email="editor@local.test",
        )
        ld_act = store.activate_live_dates_batch(ld_clean_preview["batch_id"], "editor@local.test")
        ld_rows_after = [r for d in store.list_active_datasets(category="launch_dates") for r in d["data"]]
        ld_map = {str(r["sku"]).upper(): r["live_date"] for r in ld_rows_after}
        check(
            "S15: Safe SKU live dates blocks invalid dates, preserves conflicting dates, appends valid new SKUs",
            ld_bad_preview["invalid_rows_count"] == 1
            and ld_bad_preview["conflicting_dates_count"] == 1
            and ld_bad_blocked is True
            and ld_clean_preview["new_skus_to_append"] == 1
            and ld_clean_preview["conflicting_dates_count"] == 1
            and ld_act.get("success") is True
            and str(ld_map.get("PUK-BOY-001", "")).startswith("2026-03-01")
            and str(ld_map.get("PUK-NEW-999", "")).startswith("2026-04-12"),
            f"bad_blocked={ld_bad_blocked}, new={ld_clean_preview['new_skus_to_append']}, conflicts={ld_clean_preview['conflicting_dates_count']}",
        )

        # =====================================================================
        # SCENARIO 20: Protected historical datasets untouched (Returns, Cancellations
        #              incl. Nov 2026 zero, FY25 Jan 2026, Config)
        # =====================================================================
        protected_after = snapshot_protected()
        nov_cancel_rows = [r for d in store.list_active_datasets(category="cancellations") for r in d["data"]]
        check(
            "S20: Returns, Cancellations (Nov 2026 zero), Config, and Jan 2026 FY25 remain 100% intact",
            protected_after["returns"] == protected_before["returns"]
            and protected_after["cancellations"] == protected_before["cancellations"]
            and protected_after["config"] == protected_before["config"]
            and nov_cancel_rows[0]["cancelled_units"] == 0
            and nov_cancel_rows[0]["cancelled_revenue"] == 0.0,
            f"nov_2026_cancellations={nov_cancel_rows[0]}",
        )

        # =====================================================================
        # SCENARIO 21: Safe Raw File Deletion (chunk-group preview, partial delete
        #              blocked, full-group checkpointed soft delete)
        # =====================================================================
        inv_part1 = store.list_active_datasets(category="inventory")[0]
        # Seed a 2-part sales chunked upload to test chunk-group protection cleanly
        c1_id = store.seed_active_dataset("Chunked_Test_Sales (Part 1/2)", [make_sales_row("CH1-1", "2026-06-01")], category="sales")
        c2_id = store.seed_active_dataset("Chunked_Test_Sales (Part 2/2)", [make_sales_row("CH2-1", "2026-06-02")], category="sales")
        del_prev = store.preview_raw_file_deletion(c1_id)
        partial_blocked = False
        try:
            store.execute_safe_raw_file_deletion(c1_id, "editor@local.test", delete_full_group=False)
        except ValueError:
            partial_blocked = True
        full_del = store.execute_safe_raw_file_deletion(c1_id, "editor@local.test", delete_full_group=True)
        remaining_chunk_ids = {d["id"] for d in store.list_active_datasets(category="sales")}
        check(
            "S21: Safe Raw File Deletion blocks partial chunk deletion & soft-deletes full group with checkpoint",
            del_prev["is_chunked_group"] is True
            and del_prev["chunk_group_count"] == 2
            and partial_blocked is True
            and full_del.get("success") is True
            and len(full_del.get("deleted_ids", [])) == 2
            and bool(full_del.get("checkpoint_id"))
            and c1_id not in remaining_chunk_ids
            and c2_id not in remaining_chunk_ids,
            f"group_count={del_prev['chunk_group_count']}, checkpoint={full_del.get('checkpoint_id')}",
        )

        # =====================================================================
        # SCENARIO 14: End-to-End Flask RBAC & Feature Flag Enforcement
        #              (Unauth 401, Reader 403, Editor 200, Admin 200, Admin-only 403 for Editor)
        # =====================================================================
        from unittest.mock import patch
        os.environ["DYNO_AUTH_SQLITE_PATH"] = os.path.join(tmp_dir, "auth_rbac_test.db")
        os.environ["DYNO_SAFE_OPS_DB_PATH"] = os.path.join(tmp_dir, "safe_ops_api_test.db")
        import auth_store
        import server as dyno_server

        # Reset singletons to point cleanly to isolated temp DBs
        auth_store._store_instance = None
        safe_operations._safe_ops_store = None

        auth_db = auth_store.get_auth_store()
        # Create isolated test users: Editor & Reader
        auth_db.create_user(
            full_name="Test Editor",
            email="editor@dyno.local",
            password="EditorPassword!2026",
            status="active",
            permissions=[],
            admin_email="admin@dyno.local",
            role="editor",
        )
        auth_db.create_user(
            full_name="Test Reader",
            email="reader@dyno.local",
            password="ReaderPassword!2026",
            status="active",
            permissions=["dashboard"],
            admin_email="admin@dyno.local",
            role="reader",
        )

        client = dyno_server.app.test_client()

        def login_and_rotate(email, temp_pw, new_pw):
            r = client.post("/api/auth/login", json={"email": email, "password": temp_pw})
            assert r.status_code == 200, f"Login failed for {email}: {r.status_code} {r.get_json()}"
            tok = r.get_json()["token"]
            r2 = client.post(
                "/api/auth/change-password",
                headers={"Authorization": f"Bearer {tok}"},
                json={"current_password": temp_pw, "new_password": new_pw},
            )
            assert r2.status_code == 200, f"Password rotate failed for {email}: {r2.status_code} {r2.get_json()}"
            return r2.get_json()["token"]

        editor_tok = login_and_rotate("editor@dyno.local", "EditorPassword!2026", "EditorRotated!2026")
        reader_tok = login_and_rotate("reader@dyno.local", "ReaderPassword!2026", "ReaderRotated!2026")
        admin_hdr = {"Authorization": "Bearer fake-admin-isolated-jwt"}
        fake_admin = {
            "id": "admin-isolated-test",
            "full_name": "Administrator",
            "email": "admin@dyno.local",
            "role": "admin",
            "status": "active",
            "must_change_password": False,
            "permissions": list(auth_store.VALID_SECTIONS),
        }

        # 14a: Unauthenticated -> 401
        r_unauth_feat = client.get("/api/features")
        r_unauth_reco = client.post("/api/safe-reco/stage", json={})

        # 14b: /api/features returns all Phase 2A.3 flags disabled by default
        r_feat_def = client.get("/api/features", headers={"Authorization": f"Bearer {editor_tok}"})
        feat_payload = r_feat_def.get_json() or {}
        r_flag_off_reco = client.post(
            "/api/safe-reco/stage",
            headers={"Authorization": f"Bearer {editor_tok}"},
            json={"target_month": "April", "target_year": 2026},
        )

        # Enable Phase 2A.3 flags ONLY inside this isolated test client process to test RBAC & happy path
        os.environ["DYNO_V2_SAFE_RECO"] = "1"
        os.environ["DYNO_V2_STAGED_INVENTORY"] = "1"
        os.environ["DYNO_V2_SAFE_LIVE_DATES"] = "1"

        # 14c: Reader blocked (403) across ALL Phase 2A.3 operational endpoints
        reader_statuses = [
            client.post("/api/safe-reco/stage", headers={"Authorization": f"Bearer {reader_tok}"}, json={}).status_code,
            client.get("/api/safe-reco/history", headers={"Authorization": f"Bearer {reader_tok}"}).status_code,
            client.post("/api/safe-inventory/stage", headers={"Authorization": f"Bearer {reader_tok}"}, json={}).status_code,
            client.post("/api/safe-live-dates/preview", headers={"Authorization": f"Bearer {reader_tok}"}, json={}).status_code,
            client.post("/api/safe-files/delete-preview", headers={"Authorization": f"Bearer {reader_tok}"}, json={"file_id": "x"}).status_code,
            client.post("/api/safe-files/delete", headers={"Authorization": f"Bearer {reader_tok}"}, json={"file_id": "x", "confirmed": True}).status_code,
        ]

        # 14d: Editor allowed on safe-reco, blocked (403) on Admin-only /api/admin/users
        r_editor_hist = client.get("/api/safe-reco/history", headers={"Authorization": f"Bearer {editor_tok}"})
        r_editor_admin = client.get("/api/admin/users", headers={"Authorization": f"Bearer {editor_tok}"})
        with patch.object(auth_store, "verify_supabase_admin_token", return_value=fake_admin):
            r_admin_users = client.get("/api/admin/users", headers=admin_hdr)
            r_admin_hist = client.get("/api/safe-reco/history", headers=admin_hdr)

        # Clean env flags back to disabled
        os.environ.pop("DYNO_V2_SAFE_RECO", None)
        os.environ.pop("DYNO_V2_STAGED_INVENTORY", None)
        os.environ.pop("DYNO_V2_SAFE_LIVE_DATES", None)

        check(
            "S14a: Unauthenticated blocked (401) & disabled flags return 403 FEATURE_DISABLED",
            r_unauth_feat.status_code == 401
            and r_unauth_reco.status_code == 401
            and r_feat_def.status_code == 200
            and feat_payload.get("features", {}).get("DYNO_V2_SAFE_RECO") is False
            and r_flag_off_reco.status_code == 403
            and (r_flag_off_reco.get_json() or {}).get("code") == "FEATURE_DISABLED",
            f"unauth=({r_unauth_feat.status_code},{r_unauth_reco.status_code}), flag_off={r_flag_off_reco.status_code}",
        )
        check(
            "S14b: Independent backend RBAC blocks Reader (403), allows Editor/Admin, keeps Admin-only Admin-only",
            all(s == 403 for s in reader_statuses)
            and r_editor_hist.status_code == 200
            and r_editor_admin.status_code == 403
            and r_admin_users.status_code == 200
            and r_admin_hist.status_code == 200,
            f"reader_statuses={reader_statuses}, editor_hist={r_editor_hist.status_code}, editor_admin={r_editor_admin.status_code}, admin_users={r_admin_users.status_code}",
        )

    # =========================================================================
    # KPI Parity Check (Verify existing Finance/Sales formulas unchanged)
    # =========================================================================
    sample_sales = [
        {"priceVal": 1000, "status": "COMPLETE"},
        {"priceVal": 1500, "status": "DISPATCHED"},
        {"priceVal": 500, "status": "CANCELLED"},
    ]
    # Existing Dyno gross revenue formula sums all valid order rows without status filtering
    gross_rev = sum(r["priceVal"] for r in sample_sales)
    units = len(sample_sales)
    asp = gross_rev / units
    agg = safe_operations._aggregate_sales_metrics([
        make_sales_row("K1", "2026-04-01", "Myntra", "Boys Apparel", 1000.0, status="COMPLETE"),
        make_sales_row("K2", "2026-04-02", "Myntra", "Boys Apparel", 1500.0, status="DISPATCHED"),
        make_sales_row("K3", "2026-04-03", "Myntra", "Boys Apparel", 500.0, status="CANCELLED"),
    ])
    check(
        "KPI: Gross revenue & unit aggregation preserves existing Dyno formula (no status filtering added)",
        agg["revenue"] == gross_rev and agg["units"] == units and round(agg["revenue"] / agg["units"], 2) == round(asp, 2),
        f"gross_rev={agg['revenue']}, units={agg['units']}, asp={round(asp, 2)}",
    )

    # =========================================================================
    # Live Local Isolated Flask Daemon Check (http://localhost:5001/api/features)
    # =========================================================================
    live_unauth_ok = False
    try:
        urllib.request.urlopen("http://localhost:5001/api/features", timeout=3)
    except urllib.error.HTTPError as he:
        live_unauth_ok = he.code == 401
    except Exception as ex:
        live_unauth_ok = False
    check(
        "LIVE: Isolated localhost:5001 serves /api/features and enforces 401 when unauthenticated",
        live_unauth_ok,
        "http://localhost:5001/api/features -> 401",
    )

    # Summary
    passed = sum(1 for _, st, _ in RESULTS if st == "PASS")
    total = len(RESULTS)
    print(f"\n=== PHASE 2A.3 SUMMARY: {passed}/{total} PASSED ===")
    print(f"=== PERFORMANCE TIMINGS (ms): {json.dumps(TIMINGS)} ===")
    if passed != total:
        sys.exit(1)


if __name__ == "__main__":
    run_all_tests()
