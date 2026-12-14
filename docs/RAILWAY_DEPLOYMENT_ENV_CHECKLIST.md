# DYNO 2.0 — Railway Production Deployment & Environment Checklist

> **Zero Secret Values:** Never paste real passwords, tokens, or keys into Git or frontend (`VITE_*`) variables. All credentials belong strictly in Railway **Backend** service variables.

---

## 1. Railway Backend Service (`Procfile`: `web: python server.py`)

### Build & Dependencies
- `requirements.txt` verified with: `Flask==3.1.3`, `flask-cors==6.0.2`, `pandas==3.0.2`, `openpyxl==3.1.5`, `psycopg2-binary==2.9.10`, `certifi>=2024.8.30`.

### Required Backend Environment Variables (Set in Railway → Backend → Variables)
| Variable | Value / Guidance |
| :--- | :--- |
| `DYNO_AUTH_STORE` | `postgres` |
| `DYNO_INTELLIGENCE_STORE` | `postgres` |
| `DYNO_ISOLATED_MODE` | `0` |
| `DYNO_ALLOW_PROD_WRITES` | `1` |
| `DATABASE_URL` | Rotated production Supabase PostgreSQL pooler URI (`sslmode=require` or `verify-full`) |
| `SUPABASE_URL` | `https://vvruwxrhwppozvrprcix.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | **Rotated** Supabase `service_role` key |
| `DYNO_PG_SSLMODE` | `verify-full` *(once `DYNO_PG_SSLROOTCERT_PEM` is set)* or `require` |
| `DYNO_PG_SSLROOTCERT_PEM` | Contents of Supabase's public `prod-ca-2021.crt` (downloaded from Supabase → Project Settings → Database → Download SSL Certificate) |
| `DYNO_SESSION_SECRET` | **Rotated** 64-char random hex secret |
| `UNIWARE_USERNAME` / `UNIWARE_PASSWORD` | **Rotated** backend-only Uniware credentials |
| `SMTP_USER` / `SMTP_PASSWORD` | **Rotated** SMTP App Password |
| `CORS_ALLOWED_ORIGINS` | `https://dyno-dashboard.up.railway.app` |

### Safe Initial Feature Flag States (ALL Disabled `0` on Initial Cutover)
- `DYNO_EXCLUDE_CONFIG_ARCHIVES=0`
- `DYNO_V2_SAFE_RECO=0`
- `DYNO_V2_STAGED_INVENTORY=0`
- `DYNO_V2_SAFE_LIVE_DATES=0`
- `DYNO_V2_SHARED_FINANCE_RULES=0`
- `DYNO_V2_FINANCE_FILTER_ISOLATION=0`
- `DYNO_V2_FINANCE_BLENDED_V2=0`
- `DYNO_V2_FINANCE_MULTIMONTH_V2=0`
- `DYNO_V2_PULSE_OFFICIAL_SCORE=0`
- `DYNO_V2_AI_EXTERNAL_LLM=0`
- `DYNO_DISTRIBUTED_LOCK_VALIDATED=0` *(set to `1` ONLY after `migrations/003` is applied on production)*

---

## 2. Railway Frontend Service (`Dockerfile.frontend`)
- **Build:** `npm install && npm run build` (Node 20 Alpine, exposes `8080`, runs `node frontend-server.js`).
- **Security:** `.dockerignore` excludes `*.py`, `migrations/`, `data/`, `.env*`, and `backups/`. Zero secrets in `VITE_*` variables.
- **Deployment Order:** Deploy Backend first → verify `/api/features` returns `200 OK` → deploy Frontend → run read-only smoke tests from [PRODUCTION_DEPLOYMENT_AND_ROLLBACK_RUNBOOK.md](./PRODUCTION_DEPLOYMENT_AND_ROLLBACK_RUNBOOK.md).
