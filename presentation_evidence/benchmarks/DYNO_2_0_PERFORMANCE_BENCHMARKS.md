# DYNO 2.0 — Verified Local Performance Benchmarks

> **Important Distinction:** Bundle-size reductions are verified from compiled `vite build` output. Engine and HTTP timings below are **measured locally** on `localhost` (5 trials per metric, 1,200 synthetic sales rows across 30 days & 25 SKUs). Production latency remains unverified until staging/production deployment.

## 1. Compiled Production Bundle Comparison (`npm run build`, Vite 8, `4.89s`)

| Asset | Pre-Stage 3 Baseline | Release Candidate (`5550119`) | Improvement |
| :--- | ---: | ---: | :---: |
| Main JS Bundle (`index-*.js`) | `409.86 kB` (`87.42 kB` gzip) | `297.94 kB` (`68.89 kB` gzip) | **-27.3% raw / -21.2% gzip** |
| Main CSS Bundle (`index-*.css`) | `47.33 kB` (`9.00 kB` gzip) | `28.95 kB` (`6.03 kB` gzip) | **-38.8% raw / -33.0% gzip** |
| Item Directory (`data-item-directory-*.js`) | Synchronous initial load | `0 kB` initial sync (`11,096.28 kB` async lazy) | **100% deferred off critical path** |
| Lazy Smart Intelligence Chunks | N/A | Pulse `9.26 kB`, Radar `8.13 kB`, Actions `6.13 kB`, Predict `11.88 kB`, AI `15.67 kB`, Growth `4.90 kB` | Loaded strictly on-demand |

## 2. Multi-Trial Local Runtime & Engine Timings (5 Trials, 1,200 Rows)

| Operation | Median (ms) | Min (ms) | Max (ms) | Scope |
| :--- | ---: | ---: | ---: | :--- |
| Local Vite HTTP Shell (`http://localhost:5173/`) | `9.97` | `5.97` | `430.67` (cold) | Local dev server |
| Local Flask `/api/features` (`http://localhost:5001`) | `20.27` | `14.75` | `215.30` (cold) | Isolated SQLite backend |
| Executive Intelligence Engine | `9.46` | `8.26` | `22.68` | In-memory analytics |
| Merchandising Intelligence Engine | `5.63` | `3.17` | `9.63` | 25 SKUs / 30d DRR |
| Dyno Pulse Engine | `478.54` | `443.66` | `657.90` | Full 6-pillar composite |
| Dyno Radar Engine (6 Radars) | `350.31` | `309.99` | `407.85` | All 6 risk/opportunity engines |
| Dyno Predict (6-Model Rolling-Origin CV + 14d Forecast) | `6.34` | `4.07` | `9.80` | Training CV + holdout |
| Dyno AI Grounded Query Engine | `0.19` | `0.16` | `5.08` | Local deterministic Q&A |
| Safe Reconciliation (Phase 2A.3 verified) | `9.67` stage / `20.29` activate / `19.44` rollback | — | — | Isolated SQLite WAL |
