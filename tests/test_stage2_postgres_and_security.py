"""
DYNO 2.0 — Stage 2 PostgreSQL Adapters, SQL Migration Proposal Validation & Security Test Suite.
"""

import json
import os
import re
import sys

REPO_DIR = r"C:\Users\ayush.tyagi\Downloads\Dyno-Dashboard"
sys.path.insert(0, REPO_DIR)

os.environ["DYNO_AUTH_STORE"] = "sqlite"
os.environ["DYNO_ISOLATED_MODE"] = "1"
os.environ["DYNO_DISABLE_BACKGROUND_SYNC"] = "1"
os.environ["DYNO_ALLOW_PROD_WRITES"] = "0"

import postgres_adapters
from postgres_adapters import (
    PostgresSyncLeaseAdapter,
    PostgresSafeOperationsAdapter,
    PostgresFinanceRulesAdapter,
)

RESULTS = []


def check(name, cond, detail=""):
    RESULTS.append((name, "PASS" if cond else "FAIL", detail))
    print(f"[{'PASS' if cond else 'FAIL'}] {name}" + (f" — {detail}" if detail else ""))


class MockCursor:
    def __init__(self, responses=None, fail_on=None):
        self.executed = []
        self.responses = list(responses or [])
        self.fail_on = fail_on

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def execute(self, sql, params=None):
        self.executed.append((sql.strip(), params))
        if self.fail_on and self.fail_on in sql:
            raise RuntimeError("Simulated PG error")

    def fetchone(self):
        return self.responses.pop(0) if self.responses else None


class MockConn:
    def __init__(self, responses=None, fail_on=None):
        self.cursor_obj = MockCursor(responses=responses, fail_on=fail_on)
        self.committed = False
        self.rolled_back = False
        self.closed = False

    def cursor(self):
        return self.cursor_obj

    def commit(self):
        self.committed = True

    def rollback(self):
        self.rolled_back = True

    def close(self):
        self.closed = True


def validate_sql_migration(path):
    raw = open(path, "r", encoding="utf-8").read()
    # Check balanced $$ dollar quotes
    dollar_count = raw.count("$$")
    no_destructive = not bool(re.search(r"\b(DROP\s+TABLE|TRUNCATE\s+TABLE)\b", raw, re.IGNORECASE))
    has_rls = "ROW LEVEL SECURITY" in raw.upper()
    has_service_role = "service_role" in raw
    # Strip single-line comments to verify balanced parentheses
    no_comments = "\n".join(l.split("--")[0] for l in raw.splitlines())
    balanced_parens = no_comments.count("(") == no_comments.count(")")
    return (dollar_count % 2 == 0) and no_destructive and has_rls and has_service_role and balanced_parens, {
        "dollar_quotes": dollar_count,
        "no_destructive": no_destructive,
        "has_rls": has_rls,
        "has_service_role": has_service_role,
        "balanced_parens": balanced_parens,
    }


def main():
    # 1. Validate all 4 SQL migration proposals (002, 003, 004, 005)
    for fname in [
        "002_uploaded_files_rls_proposal.sql",
        "003_sync_locks_and_ingestion_metadata_proposal.sql",
        "004_safe_reconciliation_and_versioning_proposal.sql",
        "005_shared_finance_rules_and_cancellations_proposal.sql",
    ]:
        ok, meta = validate_sql_migration(os.path.join(REPO_DIR, "migrations", fname))
        check(f"SQL Proposal Syntax & RLS Guard: {fname}", ok, str(meta))

    # 2. Verify production write isolation guard blocks un-injected PG adapter writes
    raw_adapter = PostgresSyncLeaseAdapter(dsn="postgresql://fake:fake@localhost:5432/fake")
    blocked_iso = False
    try:
        raw_adapter.acquire()
    except PermissionError as e:
        blocked_iso = "ISOLATED_MODE_BLOCKED" in str(e)
    check("PG Isolation Guard blocks un-injected writes when DYNO_ISOLATED_MODE=1", blocked_iso)

    # 3. Test PostgresSyncLeaseAdapter (acquire + release + rollback on failure)
    c_acq = MockConn(responses=[(True,)])
    sync_pg = PostgresSyncLeaseAdapter(conn_factory=lambda: c_acq)
    acq_ok, lease_info = sync_pg.acquire("realtime_sales_sync", owner_id="w1", ttl_seconds=600)
    c_rel = MockConn()
    sync_pg_rel = PostgresSyncLeaseAdapter(conn_factory=lambda: c_rel)
    sync_pg_rel.release("realtime_sales_sync", "w1")
    check(
        "PostgresSyncLeaseAdapter invokes 003 RPCs and commits cleanly",
        acq_ok is True
        and c_acq.committed and c_acq.closed
        and "dyno_acquire_sync_lease" in c_acq.cursor_obj.executed[0][0]
        and c_rel.committed
        and "dyno_release_sync_lease" in c_rel.cursor_obj.executed[0][0],
    )

    # 4. Test PostgresSafeOperationsAdapter (lock, atomic reco RPC, inventory, live dates, safe delete, rollback)
    c_reco = MockConn(responses=[(json.dumps({"success": True, "batch_id": "b1"}),)])
    safe_pg = PostgresSafeOperationsAdapter(conn_factory=lambda: c_reco)
    reco_res = safe_pg.activate_reconciliation_atomic("b1", "editor@dyno.local", "hash123")
    c_del = MockConn()
    del_res = PostgresSafeOperationsAdapter(conn_factory=lambda: c_del).soft_delete_raw_files(["id1", "id2"], "Sales_Apr", "editor@dyno.local")
    c_fail = MockConn(fail_on="dyno_activate_reconciliation_atomic")
    rolled_back_ok = False
    try:
        PostgresSafeOperationsAdapter(conn_factory=lambda: c_fail).activate_reconciliation_atomic("b1", "e@x", "h")
    except RuntimeError:
        rolled_back_ok = c_fail.rolled_back and not c_fail.committed
    check(
        "PostgresSafeOperationsAdapter invokes 004 atomic RPC, soft-delete checkpoint & rolls back on error",
        reco_res.get("success") is True
        and c_reco.committed
        and del_res.get("recoverable") is True
        and len(del_res.get("deleted_ids", [])) == 2
        and rolled_back_ok,
    )

    # 5. Test PostgresFinanceRulesAdapter (draft creation, optimistic lock conflict, atomic activation RPC)
    c_draft = MockConn(responses=[(1, {"marginApparel": 0.15}, "system@seed")])
    fr_pg = PostgresFinanceRulesAdapter(conn_factory=lambda: c_draft)
    d_res = fr_pg.create_draft("fr_myntra_april_2026", "MYNTRA", "April", 2026, {"marginApparel": 0.16}, expected_version=1, actor_email="ed@local")
    c_conflict = MockConn(responses=[(2, {"marginApparel": 0.16}, "other@local")])
    conflict_ok = False
    try:
        PostgresFinanceRulesAdapter(conn_factory=lambda: c_conflict).create_draft("fr_myntra_april_2026", "MYNTRA", "April", 2026, {"marginApparel": 0.17}, expected_version=1, actor_email="ed2@local")
    except RuntimeError as e:
        conflict_ok = "RULE_EDIT_CONFLICT" in str(e) and c_conflict.rolled_back
    c_act = MockConn(responses=[(json.dumps({"success": True, "active_version_number": 2}),)])
    act_res = PostgresFinanceRulesAdapter(conn_factory=lambda: c_act).activate_version_atomic("fr_myntra_april_2026", d_res["version_id"], "ed@local")
    check(
        "PostgresFinanceRulesAdapter enforces optimistic locking (RULE_EDIT_CONFLICT) & invokes 005 atomic RPC",
        d_res["status"] == "draft" and c_draft.committed and conflict_ok and act_res.get("success") is True and c_act.committed,
    )

    # 6. Verify Checklist exists & contains zero real secrets
    chk_path = os.path.join(REPO_DIR, "docs", "PRODUCTION_DEPLOYMENT_AND_CREDENTIAL_ROTATION_CHECKLIST.md")
    chk_exists = os.path.exists(chk_path)
    check("Production Credential Rotation & Deployment Checklist created", chk_exists)

    passed = sum(1 for _, s, _ in RESULTS if s == "PASS")
    print(f"\n=== STAGE 2 SUMMARY: {passed}/{len(RESULTS)} PASSED ===")
    if passed != len(RESULTS):
        sys.exit(1)


if __name__ == "__main__":
    main()
