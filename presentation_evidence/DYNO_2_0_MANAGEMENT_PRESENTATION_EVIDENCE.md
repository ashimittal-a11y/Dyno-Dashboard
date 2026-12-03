# DYNO 2.0 — Complete Management Presentation Evidence Pack (Sanitized)

**Prepared For:** Purple United Kids Leadership  
**Date:** December 3, 2026  
**Scope:** Master Prompt 1 + Master Prompt 2 (Complete Local Isolated Verification)  
**Sanitization Guarantee:** Zero passwords, credentials, real emails, PII, or production records exposed. All screenshots clearly display synthetic presentation-safe data.

---

## Visual Evidence Index (`presentation_evidence/`)
1. `01_dyno2_executive_dashboard_and_planning.png` — DYNO 2.0 Grouped Sidebar + Executive Dashboard + Business Planning & Target Pacing.
2. `02_dyno2_merchandising_and_product360.png` — Merchandising & Inventory Intelligence + Unified Product 360°.
3. `03_safe_reconciliation_preview.png` — Safe Reconciliation Preview, Multi-Month Safe Split & Versioned Rollback.
4. `04_dyno_pulse_and_radar.png` — **Dyno Pulse** (Circular Health Score Gauge, Daily Executive Briefing, Marketplace Leaderboard) + **Dyno Radar** (Data-Driven 6-Sector Radar Plot & Alert Table).
5. `05_dyno_actions_and_predict.png` — **Dyno Actions** (Advisory Prioritized Decision Queue) + **Dyno Predict** (Backtested MAE/WAPE Forecasting & What-If Simulator).
6. `06_dyno_ai_and_growth.png` — **Dyno AI** (Grounded Read-Only Business Assistant) + **Growth Intelligence** (Marketing, Customer & Controlled Competitor Readiness).

---

## 23-Slide Management Deck Content Outline
1. **Original Dyno 1.0 Capabilities:** 12 core operational & reporting sections, manual Excel uploads, Uniware sales sync, 3-role RBAC (Admin, Editor, Reader), Excel exports.
2. **Challenges Identified in Phase 1 Audit:** Hardcoded credentials, disabled TLS verification, wildcard CORS, destructive delete-before-upload reconciliation, `fetchReaderFileBatch` Editor crash, browser-only finance rules, `is_manual_upload` hydration drop, 11.1 MB eager `item_directory` bundle, zero-sales phantom channel weighting.
3. **Security Improvements (Phase 2A.1 & Stage 2):** Zero hardcoded secrets (`dist/` secret scan = 0 hits), backend-only Uniware, verified TLS, explicit CORS allowlist, login rate limiting, safe HTTP 500s, RBAC enforcement across every API, PostgreSQL adapters (`postgres_adapters.py`), and credential rotation checklist.
4. **Data Integrity Improvements (Phase 2A.2):** Cross-process sync locking, idempotent sync checksums, order-line dedup preserving legitimate repeated SKUs, duplicate upload warning modal, disabled-by-default `[CONFIG]` archive exclusion.
5. **Reconciliation Safety Improvements (Phase 2A.3):** Non-destructive Safe Reconciliation Preview, IST transaction-date & Indian FY matching, multi-month file split preservation, atomic SQLite WAL swap (`20.29 ms`), conflict-safe rollback (`19.44 ms`), staged inventory replacement, safe raw-file deletion with chunk-group protection.
6. **Finance Consistency Improvements (Phase 2A.4):** Versioned Shared Finance Rules store with optimistic concurrency (`409 RULE_EDIT_CONFLICT`), non-destructive local comparison preview, `is_manual_upload` hydration fix, 6 explicit cancellation availability states, strict November 2026 zero lock, hidden-filter transparency strip, and side-by-side V2 All Channels & Multi-Month comparisons (disabled until approved).
7. **Actual Measured Performance Improvements (Stage 3):** Main `index-*.js` reduced `-32.0%` at Stage 3 (`409.86 kB → 278.60 kB`) and stays `-27.4%` smaller (`297.67 kB`) even after adding all DYNO 2.0 + Master Prompt 2 modules; 11.1 MB `item_directory.json` lazy-loaded after first paint; IndexedDB LRU/TTL eviction fixed; concurrent `GET` requests deduplicated.
8. **Dyno 1.0 vs. Dyno 2.0 Navigation:** Flat 12-item list upgraded to collapsible grouped dark-purple BI navigation (`BUSINESS OVERVIEW`, `PRODUCT & OPERATIONS`, `GROWTH INTELLIGENCE`, `SYSTEM & MANAGEMENT`, `SMART INTELLIGENCE`) preserving all 12 routes & RBAC keys.
9. **Executive Dashboard:** Today vs comparable yesterday, MTD/YTD/YoY, Gross vs Validated Net toggle, Target Achievement, Marketplace & Category Growth Drivers, clickable drill-down, Data Confidence badge.
10. **Merchandising & Inventory Intelligence:** Days of cover, stockout dates, bestseller stockout risk, dead/inventory-only detection, missing live dates, 4-quadrant Opportunity Matrix, Excel export, read-only PO explanations (existing launch-based PO formula preserved).
11. **Product 360°:** Unified SKU search, sales/marketplace/size breakdown, returns & RTO, stock cover, lifecycle badge, side-by-side 2-SKU comparison.
12. **Business Planning:** Monthly & FY pacing, Remaining Target, Required Daily Run Rate (RDRR), Month-End Projection, Recovery Plan, read-only Target Version History prototype.
13. **Dyno Pulse (*Your Business at a Glance*):** Proposed weighted Business Health Score (25/20/20/15/15/5 — excludes missing metrics without scoring 0, respects section permissions), Marketplace Health Leaderboard, deterministic Daily Executive Briefing (`159 ms` cold / `<5 ms` warm).
14. **Dyno Radar (*Detect. Analyse. Respond*):** 6 validated radars (Sales, Inventory, Finance, Target, Data Health, Opportunity), duplicate alert prevention, November 2026 approved zero exception, real data-driven SVG radar plot (`2.58 ms`).
15. **Dyno Actions (*Turn Insights into Action*):** Strictly advisory prioritized queue across 5 departments backed by isolated local SQLite intelligence store & RBAC API (`Reader` read-only, `Editor`/`Admin` workflow audit trail).
16. **Dyno Predict (*Plan Ahead with Data*):** Walk-forward backtested statistical baseline (MAE & WAPE vs Naive), ±1σ prediction intervals, insufficient-data suppression (`<10` days), What-If velocity simulator (`2.03 ms`).
17. **Dyno AI (*Ask Your Business*):** Grounded deterministic read-only Q&A assistant (`DYNO_V2_AI_EXTERNAL_LLM=0`), prompt-injection & SQL-mutation guard, strict section-wise RBAC enforcement (`5.59 ms`).
18. **Growth Intelligence:** Verified Marketplace/Category/Product growth; ROAS/CAC/Creative, Customer Cohorts (zero PII), and Competitor Benchmarking cleanly architected and explicitly marked pending verified data feeds.
19. **Regression Testing History:** `44` (2A.1) → `65` (2A.2) → `91` (2A.3) → `106` (2A.4) → `121` (MP1) → **`132 / 132 PASSED (0 FAILED)`** (MP2).
20. **Business Benefits by Department:** Leadership (unified Pulse & Predict), Merchandising (stockout prevention & dead-stock visibility), Finance (versioned rules, cancellation transparency, zero data loss), E-commerce/Marketing (marketplace mix & emerging bestsellers), Operations (safe reconciliation & data health radar).
21. **Completed Locally vs. Pending Proposals:** All MP1 & MP2 modules verified locally; Finance V2 calculation corrections, official Pulse score, external LLM, and SQL proposals `002`–`005` remain disabled/unexecuted pending approval.
22. **Production Deployment Prerequisites:** Rotate credentials, execute `002`–`005` on staging Supabase first, validate live PostgreSQL adapters on staging, keep all rollout flags `0` initially.
23. **Future Roadmap:** Staging Supabase validation, approved gradual flag enablement, optional validated Ad Spend / anonymized Customer Cohort / licensed LLM integrations.
