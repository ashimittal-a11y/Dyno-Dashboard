# DYNO 2.0 — Safe Production Deployment, Feature Flag Governance & Rollback Runbook

> **STATUS:** Release Candidate Runbook (Branch: `dyno-v2-release-candidate`).
> **EXECUTION POLICY:** Production database migrations, credential rotation, application deployment, and business calculation flag activations are **separate approval-controlled operations**. Never execute automatically.

---

## A. Pre-Deployment Checklist (Mandatory Gates)

- [ ] Verified release candidate commit on `dyno-v2-release-candidate` with clean `git status`.
- [ ] All local cumulative regression suites pass (`0` failures).
- [ ] **Mandatory Staging PostgreSQL Gate:** Migration proposals `002`–`006` executed and verified on an isolated staging Supabase PostgreSQL branch (not production).
- [ ] **Mandatory Distributed Lock Gate:** Cross-instance PostgreSQL lease acquisition, renewal, expiry, and contention verified in staging before setting `DYNO_DISTRIBUTED_LOCK_VALIDATED=1`.
- [ ] **Mandatory Security Remediation Gate:** All previously exposed credentials rotated per [PRODUCTION_DEPLOYMENT_AND_CREDENTIAL_ROTATION_CHECKLIST.md](./PRODUCTION_DEPLOYMENT_AND_CREDENTIAL_ROTATION_CHECKLIST.md).
- [ ] **Production Backup & Recovery Drill:** Verified Supabase point-in-time recovery (PITR) / logical dump taken immediately before any migration, with restore verified in staging.
- [ ] **KPI Baseline Snapshot:** Capture read-only baseline of current-month Gross Revenue, Gross Units, Returns, RTO, Manual Excel Cancellations (confirming November 2026 = `0`), Net Revenue, and Targets prior to cutover.
- [ ] **Existing User Preservation:** Verify all existing production Admin, Editor, and Reader accounts and their section-wise permissions remain intact (Smart Intelligence defaults to denied for existing Readers).

---

## B. Database Deployment Plan (Proposals `002`–`006`)

Execute in strict order **only after staging validation** on a verified production backup:

1. `migrations/002_uploaded_files_rls_proposal.sql` — Enforces RLS & service-role isolation on `uploaded_files`.
2. `migrations/003_sync_locks_and_ingestion_metadata_proposal.sql` — Adds distributed sync lease tables & atomic RPCs.
3. `migrations/004_safe_reconciliation_and_versioning_proposal.sql` — Adds staged reconciliation, dataset versioning, and recoverable soft-delete checkpoints.
4. `migrations/005_shared_finance_rules_and_cancellations_proposal.sql` — Adds version-controlled shared finance rules & persisted cancellation metadata.
5. `migrations/006_smart_intelligence_persistence_proposal.sql` — Adds `intelligence_actions`, `intelligence_action_history`, `intelligence_alerts`, `intelligence_alert_history`, `intelligence_ai_audit`, and optimistic-locking RPC `dyno_v2_update_intelligence_action_status`.

**Migration Failure Handling:** Every proposal wraps DDL in `BEGIN ... COMMIT` with `IF NOT EXISTS` idempotency and zero `DROP`/`TRUNCATE`/`DELETE` statements. If any migration fails, PostgreSQL rolls back the transaction cleanly without touching existing operational tables.

---

## C. Application Deployment Plan (Coordinated Backend + Frontend)

1. **Coordinated Credential Rotation:** Update Railway backend secrets and GitHub Actions secrets per the Credential Rotation Checklist (never place secrets in `VITE_*` frontend variables).
2. **Single Authoritative Synchronization Scheduler:** Retire any duplicate/legacy sync cron jobs so only one authoritative scheduler runs, guarded by `DYNO_DISTRIBUTED_LOCK_VALIDATED=1` after staging lock verification.
3. **Backend Deployment (Railway):** Deploy Flask backend first with all calculation-changing flags set to `0`, `DYNO_AUTH_STORE=postgres`, `DYNO_INTELLIGENCE_STORE=postgres`, `DYNO_ISOLATED_MODE=0`, and `DYNO_ALLOW_PROD_WRITES=1`.
4. **Frontend Deployment (Railway):** Deploy Vite production build (`npm run build`) immediately after backend `/api/features` responds `200 OK`.
5. **Initial Production Feature Flag State:** All 10 unapproved flags remain `0` on initial release (see Section F below).

---

## D. Read-Only Production Smoke Tests (Post-Deployment)

Execute **strictly read-only** checks (never trigger destructive uploads, deletions, or live emails):
1. Verify HTTPS availability, TLS certificate, CORS allowlist, and `X-Frame-Options: DENY` / `Cache-Control: no-store`.
2. Verify `/api/uniware/*` legacy proxy returns `403 PROXY_DISABLED`.
3. Verify `/api/features` returns expected authoritative backend flag states (`0` for all unapproved flags).
4. Log in with an authorized Admin, Editor, and restricted Reader account:
   - Confirm Executive Dashboard loads as default landing page for authorized users and redirects unauthorized users to their first allowed section.
   - Confirm restricted Readers do NOT see Smart Intelligence tabs unless explicitly granted.
   - Confirm all 12 original sections (`Dashboard`, `Finance`, `Trends`, `Insights`, `Merchandising Corner`, `Product Level`, `Target & Goals`, `Previous Years`, `Get Report`, `Raw Files`, `Reco Section`, `User Management`) render cleanly.
   - Confirm all 5 Smart Intelligence views (`Dyno Pulse`, `Dyno Radar`, `Dyno Actions`, `Dyno Predict`, `Dyno AI`) + `Growth Intelligence` render cleanly for authorized users.
5. Verify KPI Parity against pre-deployment snapshot (Gross, Net, Returns, RTO, Manual Excel Cancellations, November 2026 = `0`, Targets, PO formulas).
6. Verify Dyno AI returns `Local Deterministic Engine — External LLM Disabled` and blocks unauthorized section queries.

---

## E. Safe Rollback Strategy

1. **Feature-Level Rollback (Verified Safe for Read/UI/Shadow Flags):** Flip any newly activated feature flag back to `0` in Railway environment variables and restart backend.
   - *Operational Caveat:* Flags that write new relational rows (`DYNO_V2_SAFE_RECO`, `DYNO_V2_SHARED_FINANCE_RULES`) preserve existing legacy tables untouched, so disabling them restores legacy behavior without deleting historical records.
2. **Secure Code Rollback:** Roll back Railway deployment **only** to a verified post-Phase-2A.1 secure commit (never roll back to pre-Phase-2A.1 commits that contained exposed credentials or the insecure `/api/uniware/*` proxy).
3. **Database Recovery Warning:** Do **NOT** assume a full point-in-time database restore is harmless — restoring an older snapshot can discard newer legitimate operational sales/upload transactions created after deployment. Always export post-deployment deltas first and prefer forward-fix or additive rollback.
4. **Intelligence Metadata Preservation:** Because `intelligence_*` tables (Migration `006`) are completely isolated from operational tables, operational recovery never corrupts intelligence audit logs and vice versa.

---

## F. Feature Flag Governance Matrix

| Flag | Default | Purpose | Technical Prerequisites | Business Approval Required | Reversible? |
| :--- | :---: | :--- | :--- | :--- | :--- |
| `DYNO_EXCLUDE_CONFIG_ARCHIVES` | `0` | Exclude verified duplicate `[CONFIG]` archive rows | Full 43-row audit verification | Yes (Finance + Ops) | Yes (read-filter toggle) |
| `DYNO_V2_SAFE_RECO` | `0` | Staged atomic reconciliation + rollback | Migration `004` on staging PG | Ops sign-off | Yes (falls back to guarded legacy) |
| `DYNO_V2_STAGED_INVENTORY` | `0` | Checksummed staged inventory upload | Migration `004` on staging PG | Ops sign-off | Yes |
| `DYNO_V2_SAFE_LIVE_DATES` | `0` | Append-only SKU live-date protection | Migration `004` on staging PG | Merchandising sign-off | Yes |
| `DYNO_V2_SHARED_FINANCE_RULES` | `0` | Versioned shared DB finance rules | Migration `005` on staging PG | Finance sign-off | Yes |
| `DYNO_V2_FINANCE_FILTER_ISOLATION` | `0` | Fix inherited filter mismatch on cancellations | Shadow comparison sign-off | Explicit Finance approval | Yes (calculation toggle) |
| `DYNO_V2_FINANCE_BLENDED_V2` | `0` | Weighted division economics (zero-sales fix) | Shadow comparison sign-off | Explicit Finance approval | Yes (calculation toggle) |
| `DYNO_V2_FINANCE_MULTIMONTH_V2` | `0` | Per-month finance rules across multi-month ranges | Shadow comparison sign-off | Explicit Finance approval | Yes (calculation toggle) |
| `DYNO_V2_PULSE_OFFICIAL_SCORE` | `0` | Promote Business Health Score from Proposed to Official | Weighting sign-off | Explicit Management approval | Yes (label/governance toggle) |
| `DYNO_V2_AI_EXTERNAL_LLM` | `0` | Enable governed external LLM provider | Privacy/cost review + API key | Explicit Management approval | Yes (reverts to local deterministic) |
| `DYNO_SYNC_RELIABILITY_ENABLED` | Guarded | Enable distributed sync lease lock | Real PG multi-instance test + `DYNO_DISTRIBUTED_LOCK_VALIDATED=1` | Engineering sign-off | Yes |
