# DYNO 2.0 — Read-Only Staging PostgreSQL Verification Report

**Generated:** 2026-12-04 (IST)  
**Branch:** `dyno-v2-release-candidate`  
**Execution Mode:** Strictly Read-Only (`session readonly=True`, `sslmode=require`, `DYNO_DISABLE_BACKGROUND_SYNC=1`, `DYNO_ALLOW_PROD_WRITES=0`)  
**Mutations Performed:** None (zero migrations executed, zero rows written, zero production configurations touched)

---

## 1. Connectivity, TLS & Staging Identity

| Verification Check | Observed Result |
| :--- | :--- |
| **Host & Port** | `aws-0-ap-south-1.pooler.supabase.com:5432` |
| **Client-to-Supabase TLS** | **Active** (`libpq_ssl_in_use = true`, `sslmode = require`) — **TLSv1.3** (`TLS_AES_256_GCM_SHA384`) |
| **Internal Pooler Hop Note** | `pg_stat_ssl.ssl = false` on internal Supavisor-to-Postgres VPC hop (normal for Supabase session pooler; client transport is TLSv1.3 encrypted) |
| **PostgreSQL Version** | `PostgreSQL 17.12 on x86_64-pc-linux-gnu, compiled by gcc (GCC) 15.2.0, 64-bit` |
| **Database / Schema** | `postgres` / `public` |
| **Production Isolation** | **Confirmed** — Staging project ref (`tunodwbyadsnsyttkcvz`) is completely separate from production (`vvruwxrhwppozvrprcix`) |
| **Read-Only Session Guard** | `session_readonly_enforced = true` |

---

## 2. Existing `public` Schema Tables, RLS & Record Counts

All 5 existing tables contain **`0` rows**, confirming that the staging database is completely isolated and contains **no copied production business records**:

| Table | RLS Enabled | RLS Forced | Existing RLS Policy | Policy Roles / Cmd | Row Count |
| :--- | :---: | :---: | :--- | :--- | :---: |
| `dashboard_users` | Yes | No | `admin_only_dashboard_users` | `authenticated` / `ALL` | `0` |
| `uploaded_files` | Yes | No | `Enable all access for authenticated users` | `authenticated` / `ALL` | `0` |
| `user_audit_logs` | Yes | No | `admin_only_user_audit_logs` | `authenticated` / `ALL` | `0` |
| `user_section_permissions` | Yes | No | `admin_only_user_section_permissions` | `authenticated` / `ALL` | `0` |
| `user_sessions` | Yes | No | `admin_only_user_sessions` | `authenticated` / `ALL` | `0` |

- **Existing `public` Functions / RPCs:** `0` (`none`)

---

## 3. Migration Review (`001`–`006`) — Staging Readiness *(Not Executed Yet)*

| Migration File | Status on Staging | Required on Staging? | Technical Reason |
| :--- | :--- | :---: | :--- |
| `migrations/001_user_management.sql` | **Already Applied** | No *(verify columns only)* | All 4 auth/RBAC tables (`dashboard_users`, `user_section_permissions`, `user_sessions`, `user_audit_logs`) and `admin_only_*` policies already exist. |
| `migrations/002_uploaded_files_rls_proposal.sql` | **Not Applied** | **Yes** | `uploaded_files` still has the permissive legacy policy `"Enable all access for authenticated users"`; `002` locks down access to `service_role` / authorized backend paths. |
| `migrations/003_sync_locks_and_ingestion_metadata_proposal.sql` | **Not Applied** | **Yes** | Distributed sync lease tables and atomic lease RPCs are absent (`public_functions = []`). |
| `migrations/004_safe_reconciliation_and_versioning_proposal.sql` | **Not Applied** | **Yes** | Staged reconciliation, dataset versioning, and recoverable soft-delete checkpoint tables & RPCs are absent. |
| `migrations/005_shared_finance_rules_and_cancellations_proposal.sql` | **Not Applied** | **Yes** | Shared versioned finance rules and persisted cancellation metadata tables & RPCs are absent. |
| `migrations/006_smart_intelligence_persistence_proposal.sql` | **Not Applied** | **Yes** | Smart Intelligence tables (`intelligence_actions`, `intelligence_action_history`, `intelligence_alerts`, `intelligence_alert_history`, `intelligence_ai_audit`) and optimistic-locking RPC `dyno_v2_update_intelligence_action_status` are absent. |

---

## 4. Safety & Isolation Confirmation

- **Credentials Redacted:** Zero passwords, tokens, or connection strings appear in this report.
- **Background Sync Disabled:** `DYNO_DISABLE_BACKGROUND_SYNC=1`.
- **Production Untouched:** Zero reads, writes, migrations, or configuration changes were made to production Supabase or Railway.
- **Next Authorized Step:** Awaiting explicit approval to apply `migrations/002`–`006` on staging (`STAGING_DATABASE_URL` only) and run the live PostgreSQL integration test suite.
