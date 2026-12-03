# DYNO 2.0 — Production Credential Rotation & Deployment Readiness Checklist

> **STATUS:** Pre-deployment checklist only. Do **NOT** execute against production until explicit business approval and staging sign-off are completed.

## 1. Mandatory Credential Rotation (Before Production Promotion)

Rotate every credential previously exposed in legacy git history (remediated in Phase 2A.1):

- [ ] **Uniware API Password / OAuth Credentials:** Reset password in Uniware admin console; store ONLY in Railway Backend service environment (`UNIWARE_USERNAME`, `UNIWARE_PASSWORD`, `UNIWARE_TENANT`). Never place in frontend `VITE_*` variables.
- [ ] **Supabase Service Role Key & Anon Key:** Confirm `SUPABASE_SERVICE_ROLE_KEY` is configured ONLY on the Railway Backend service. Keep frontend `VITE_SUPABASE_ANON_KEY` strictly scoped with Row-Level Security.
- [ ] **SMTP / Email Credentials:** Rotate app password and configure strictly in Railway Backend environment variables.
- [ ] **DYNO_AUTH_SECRET:** Generate a 64-byte CSPRNG secret (`python -c "import secrets; print(secrets.token_hex(32))"`) and set on Railway Backend.

## 2. Staging & Production Database Migration Order (Reviewable Proposals)

Execute ONLY in this exact order on a **staging Supabase branch first**, verify all regression checks, then promote to production during a maintenance window:

1. [ ] `migrations/002_uploaded_files_rls_proposal.sql` — Restricts `public.uploaded_files` writes to `service_role`; blocks direct anon mutations.
2. [ ] `migrations/003_sync_locks_and_ingestion_metadata_proposal.sql` — Adds `dyno_sync_locks` and `dyno_acquire_sync_lease` / `dyno_release_sync_lease` RPCs.
3. [ ] `migrations/004_safe_reconciliation_and_versioning_proposal.sql` — Adds staging batches/chunks, dataset versions, reconciliation history, operation locks, and `dyno_activate_reconciliation_atomic` RPC.
4. [ ] `migrations/005_shared_finance_rules_and_cancellations_proposal.sql` — Adds `dyno_finance_rules`, `dyno_finance_rule_versions`, `dyno_finance_rule_audit`, `dyno_cancellation_batches`, and `dyno_activate_finance_rule_atomic` RPC.

## 3. Railway Backend Environment Variables (Safe Initial Rollout)

- [ ] `DYNO_AUTH_STORE=supabase`
- [ ] `DYNO_ISOLATED_MODE=0`
- [ ] `DYNO_ALLOW_PROD_WRITES=1`
- [ ] `DYNO_CORS_ORIGINS=https://dyno-dashboard.up.railway.app`
- [ ] Keep all Phase 2A.2 / 2A.3 / 2A.4 rollout flags **disabled (`0`) initially**:
  - `DYNO_EXCLUDE_CONFIG_ARCHIVES=0`
  - `DYNO_V2_SAFE_RECO=0`
  - `DYNO_V2_STAGED_INVENTORY=0`
  - `DYNO_V2_SAFE_LIVE_DATES=0`
  - `DYNO_V2_SHARED_FINANCE_RULES=0`
  - `DYNO_V2_FINANCE_FILTER_ISOLATION=0`
  - `DYNO_V2_FINANCE_BLENDED_V2=0`
  - `DYNO_V2_FINANCE_MULTIMONTH_V2=0`
  - `DYNO_DISTRIBUTED_LOCK_VALIDATED=0` (set `1` ONLY after `003` RPCs are validated on staging!)

## 4. Staged Flag Activation & Instant Rollback

- [ ] Verify existing 12 dashboard sections, RBAC logins (Admin/Editor/Reader), and November 2026 zero cancellations after deploy with all flags `0`.
- [ ] Enable flags **one at a time** only after explicit business sign-off on each feature's financial/operational impact.
- [ ] **Instant Rollback:** Setting any flag back to `0` immediately restores legacy behavior without requiring a code rollback.
