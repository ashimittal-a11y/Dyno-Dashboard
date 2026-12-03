# DYNO 1.0 vs DYNO 2.0 — Verified Before-and-After Technical Comparison

| Dimension | Dyno 1.0 Baseline | DYNO 2.0 Release Candidate |
| :--- | :--- | :--- |
| Security & Secrets | Hardcoded credentials, browser Uniware proxy, unverified SSL | Zero hardcoded secrets, proxy blocked (403), TLS CERT_REQUIRED, CORS allowlist, rate limit |
| Navigation & RBAC | Flat 12-item menu | 5-group hierarchy + Executive Dashboard default landing + default-deny Smart Intelligence RBAC |
| Main JS Bundle | 409.86 kB (87.42 kB gzip) | 297.94 kB (68.89 kB gzip) — -27.3% raw |
| Main CSS Bundle | 47.33 kB (9.00 kB gzip) | 28.95 kB (6.03 kB gzip) — -38.8% raw |
| Item Directory Load | Synchronous initial block (~11.1 MB) | 0 kB synchronous; 11,096.28 kB async lazy chunk |
| Reconciliation Safety | Direct overwrite without preview | Staged impact preview, atomic activation, conflict-safe rollback (flag-gated) |
| Finance Governance | Local browser rules; implicit missing states | Shared versioned rules proposal (005), 6 explicit cancellation states, Nov 2026 = 0 locked |
| Intelligence & Forecasting | None | Dyno Pulse, 6-Sector Radar, Advisory Actions (PG 006), 6-Model CV Predict, Grounded Local AI |
| Automated Regression Tests | 0 | 144 / 144 passed across 8 reproducible repository test suites |

*Note: Original Dyno 1.0 production screenshots were not fabricated where unavailable; all DYNO 2.0 screenshots in screenshots/ are rendered from the live local build using explicitly labeled synthetic presentation data.*
