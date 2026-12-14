# DYNO 2.0 — Controlled Single-Command Final Migration Runbook (`MERGE DYNO 2.0`)

> **Trigger Phrase:** `MERGE DYNO 2.0`  
> **Scope:** Promotes the verified `dyno-v2-release-candidate` release to the original live production URL (`https://dyno-dashboard.up.railway.app`) while preserving 100% of existing historical data, users, RBAC permissions, approved calculations, and integrations.  
> **Safety Rule:** NEVER execute without explicit user instruction **`MERGE DYNO 2.0`**.

---

## Pre-Migration State
- **Existing Production (Dyno 1.0):** Live & untouched on Railway `production` (`https://dyno-dashboard.up.railway.app` + `https://backend-production-bbaa.up.railway.app`) from Git branch `main`.
- **Separate DYNO 2.0 Preview:** Live & isolated on Railway `dyno-v2-preview` (`dyno-v2-frontend` + `dyno-v2-backend`, `DYNO_ISOLATED_MODE=1`, `DYNO_DISABLE_BACKGROUND_SYNC=1`, zero production writes).

---

## Exact Execution Sequence Upon Receiving `MERGE DYNO 2.0`

### Step 1 — Pre-Migration Validation & Backup Verification
1. Verify clean `git status` on `dyno-v2-release-candidate` and confirm latest cumulative regression suite (`154/154`) passes.
2. Confirm a fresh, green Supabase production backup exists under **Supabase (`DynoDashboard` / `main PRODUCTION`) → PLATFORM → Backups**.
3. Capture read-only KPI baseline snapshot (current-month Gross Revenue, Gross Units, Returns, RTO, Manual Excel Cancellations, November 2026 = `0`, Net Revenue, Targets).

### Step 2 — Additive Production Migrations (`003` → `004` → `005` → `006`)
- Execute `migrations/003`, `004`, `005`, `006` in **Supabase SQL Editor** (100% additive `CREATE TABLE IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS`; zero impact on live Dyno 1.0).

### Step 3 — Promote `dyno-v2-release-candidate` → `main` & Deploy Production
1. Fast-forward/merge `dyno-v2-release-candidate` → `main` and push `main` to GitHub.
2. Verify Railway `production` `backend` environment variables are configured (`DYNO_AUTH_STORE=supabase`, `SUPABASE_SERVICE_ROLE_KEY`, `UNIWARE_*`, `ALLOWED_ORIGINS=https://dyno-dashboard.up.railway.app`, all 10 unapproved feature flags = `0`).
3. Deploy Railway `production` `backend` first → verify `/api/features` returns `200 OK` and `/api/uniware/*` returns `403 PROXY_DISABLED`.
4. Deploy Railway `production` `frontend` → confirm `https://dyno-dashboard.up.railway.app` serves DYNO 2.0 with the Purple United / Engineers footer.

### Step 4 — Final RLS Hardening (`002`) & Coordinated Credential Rotation
1. Once DYNO 2.0 is verified live on `https://dyno-dashboard.up.railway.app`, apply `migrations/002_uploaded_files_rls_proposal.sql` in Supabase SQL Editor (removes permissive legacy policy on `uploaded_files`).
2. Rotate any previously exposed credentials (Uniware / Supabase service_role) in Railway `production` + GitHub Actions Secrets (`autonomous_sync.yml`).

### Step 5 — Post-Migration Production Verification & Retirement of Preview
1. Run read-only smoke tests on `https://dyno-dashboard.up.railway.app`:
   - Admin, Editor, and Reader login & section-wise RBAC (default-deny Smart Intelligence for existing Readers).
   - All 12 legacy sections + all 5 Smart Intelligence views + Growth Intelligence.
   - Exact KPI parity vs. Step 1 snapshot + Manual Excel cancellations + November 2026 = `0`.
2. Only after user sign-off on live production, retire the temporary `dyno-v2-preview` Railway environment (`railway environment delete dyno-v2-preview --yes`).

---

## Instant Rollback Plan (If Any Issue Occurs)
- **Feature-Flag Rollback (< 1 min):** All 10 unapproved V2 flags start at `0`; any newly enabled flag can be toggled back to `0` instantly.
- **Application Rollback:** Redeploy previous Railway deployment ID (`cb990641-4e93-4bf3-81a4-323d97b7889d` or latest secure commit) on Railway `production`.
- **Database Safety:** Because `003`–`006` are purely additive, rolling back application code never corrupts or deletes existing operational tables (`uploaded_files`, `dashboard_users`, etc.).
