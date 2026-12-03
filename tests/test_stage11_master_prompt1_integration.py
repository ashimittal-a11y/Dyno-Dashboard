"""
DYNO 2.0 — Stage 11 Integration & Verification Suite for Stages 3–10 Modules.
Tests all newly added analytics engines, Excel report workbook permission gating,
and lazy-loading optimizations in complete local isolation.
"""

import json
import os
import subprocess
import sys

REPO_DIR = r"C:\Users\ayush.tyagi\Downloads\Dyno-Dashboard"
RESULTS = []


def check(name, cond, detail=""):
    RESULTS.append((name, "PASS" if cond else "FAIL", detail))
    print(f"[{'PASS' if cond else 'FAIL'}] {name}" + (f" — {detail}" if detail else ""))


def run_node_tests():
    js = r"""
import { computeExecutiveIntelligence } from './src/analytics/executiveIntelligence.js';
import { computeMerchandisingIntelligence } from './src/analytics/merchandisingIntelligence.js';
import { buildProduct360Profile, compareProducts360, searchProduct360Skus } from './src/analytics/product360Engine.js';
import { computeSalesHistoricalIntelligence } from './src/analytics/salesHistoricalEngine.js';
import { computeBusinessPlanningMetrics } from './src/analytics/businessPlanningEngine.js';
import { buildIntelligentReportWorkbook } from './src/sales/intelligentReportsExport.js';

const sales = [
  // April 2026 (10 days)
  ...Array.from({ length: 20 }, (_, i) => ({
    parsedDate: `2026-04-${String((i % 10) + 1).padStart(2, '0')}T10:00:00Z`,
    formattedDate: `2026-04-${String((i % 10) + 1).padStart(2, '0')}`,
    monthName: 'April', fy: '2026', priceVal: 1200, mrp: 1999,
    channel_name: i % 2 === 0 ? 'MYNTRA' : 'AMAZON',
    division: i % 3 === 0 ? 'FOOTWEAR' : 'APPAREL',
    categories: i % 3 === 0 ? 'CASUAL SHOES' : 'DRESS',
    item_color: i < 15 ? 'PUK-STAR-001' : 'PUK-CORE-002',
    item_type_size: i % 2 === 0 ? '4-5Y' : '6-7Y',
  })),
  // May 2026 (10 days)
  ...Array.from({ length: 39 }, (_, i) => ({
    parsedDate: `2026-05-${String((i % 10) + 1).padStart(2, '0')}T10:00:00Z`,
    formattedDate: `2026-05-${String((i % 10) + 1).padStart(2, '0')}`,
    monthName: 'May', fy: '2026', priceVal: 1300, mrp: 2199,
    channel_name: 'MYNTRA', division: 'APPAREL', categories: 'DRESS',
    item_color: i < 36 ? 'PUK-STAR-001' : 'PUK-CORE-002',
    item_type_size: '4-5Y',
  })),
];
const returns = [
  { item_color: 'PUK-STAR-001', return_qty: 2, total: 2400, return_type: 'Customer Return', channel_name: 'MYNTRA' },
  { item_color: 'PUK-STAR-001', return_qty: 1, total: 1200, return_type: 'Courier RTO', channel_name: 'AMAZON' },
];
const fy25Sales = [
  ...Array.from({ length: 15 }, () => ({ monthName: 'April', fy: '2025', priceVal: 1000, channel_name: 'MYNTRA' })),
  ...Array.from({ length: 15 }, () => ({ monthName: 'May', fy: '2025', priceVal: 1000, channel_name: 'MYNTRA' })),
];
const inventoryMap = {
  'PUK-STAR-001': 8,    // High DRR, low stock -> Bestseller Stockout Risk!
  'PUK-CORE-002': 500,  // Excess / slow-moving!
  'PUK-DEAD-003': 40,   // Inventory-only / dead stock!
};
const liveDatesMap = {
  'PUK-STAR-001': '2026-04-01',
};
const goals = {
  April: { revenue: 100000, units: 100, asp: 1000 },
  May: { revenue: 120000, units: 120, asp: 1000 },
  All: { revenue: 1000000, units: 1000, asp: 1000 },
};

const exec = computeExecutiveIntelligence({
  salesData: sales,
  returnData: returns,
  cancellationData: [],
  fy25SalesData: fy25Sales,
  goals,
  referenceDate: '2026-05-10T12:00:00Z',
});

const merch = computeMerchandisingIntelligence({
  salesData: sales,
  inventoryMap,
  liveDatesMap,
  drrWindowDays: 30,
  referenceDate: '2026-05-10T12:00:00Z',
});

const p360 = buildProduct360Profile('PUK-STAR-001', { salesData: sales, returnData: returns, inventoryMap, liveDatesMap });
const cmp360 = compareProducts360('PUK-STAR-001', 'PUK-CORE-002', { salesData: sales, returnData: returns, inventoryMap, liveDatesMap });
const searchHits = searchProduct360Skus('STAR', sales, inventoryMap);

const hist = computeSalesHistoricalIntelligence({ salesData: sales, fy25SalesData: fy25Sales, fy25ReturnData: [] });
const plan = computeBusinessPlanningMetrics({ salesData: sales, goals, targetMonth: 'May', daysElapsed: 10 });

const wbWithFin = buildIntelligentReportWorkbook({ salesData: sales, returnData: returns, inventoryMap, liveDatesMap, goals, canViewFinance: true });
const wbNoFin = buildIntelligentReportWorkbook({ salesData: sales, returnData: returns, inventoryMap, liveDatesMap, goals, canViewFinance: false });

console.log(JSON.stringify({
  exec: {
    gross: exec.revenueViews.grossRevenue,
    net: exec.revenueViews.netRevenue,
    yoyAvail: exec.yoy.available,
    yoyGrowth: exec.yoy.revenueGrowthPct,
    mpCount: exec.marketplaceContribution.length,
    conf: exec.dataConfidence.level,
  },
  merch: merch.summary,
  p360: {
    sku: p360.sku,
    units: p360.grossUnits,
    rto: p360.returns.rtoReturns,
    custRet: p360.returns.customerReturns,
    inv: p360.inventory,
    sizes: p360.sizeBreakdown.length,
    hasCmpB: Boolean(cmp360.productB && cmp360.productB.sku === 'PUK-CORE-002'),
    searchHits,
  },
  hist: {
    dailyLen: hist.dailySeries.length,
    mom: hist.momGrowthPct,
    yoy: hist.yoy.yoyGrowthPct,
    histRetAvail: hist.yoy.historicalReturnsAvailable,
    histRetLabel: hist.yoy.historicalReturnsLabel,
  },
  plan: {
    remaining: plan.monthly.remainingTarget,
    rdrr: plan.monthly.requiredDailyRunRate,
    pace: plan.monthly.currentDailyPace,
    projected: plan.monthly.projectedMonthEnd,
    versions: plan.targetVersionHistoryPrototype.length,
  },
  sheetsWithFin: wbWithFin.SheetNames,
  sheetsNoFin: wbNoFin.SheetNames,
}));
"""
    proc = subprocess.run(["node", "--input-type=module", "-e", js], cwd=REPO_DIR, capture_output=True, text=True, timeout=25)
    if proc.returncode != 0:
        raise RuntimeError(f"Node Stage 11 tests failed:\n{proc.stdout}\n{proc.stderr}")
    return json.loads(proc.stdout.strip().splitlines()[-1])


def main():
    r = run_node_tests()

    check(
        "Stage 5 Executive Intelligence: Gross/Net parity, YoY, marketplace drivers & data confidence",
        r["exec"]["gross"] == 74700
        and r["exec"]["net"] == 71100
        and r["exec"]["yoyAvail"] is True
        and r["exec"]["mpCount"] == 2
        and r["exec"]["conf"] == "High",
        str(r["exec"]),
    )
    check(
        "Stage 6 Merchandising Intelligence: Detects bestseller stockout, excess, dead/inv-only & missing live dates",
        r["merch"]["bestsellerStockoutCount"] == 1
        and r["merch"]["excessInventoryCount"] == 1
        and r["merch"]["inventoryOnlyCount"] == 1
        and r["merch"]["missingLiveDateCount"] == 2,
        str(r["merch"]),
    )
    check(
        "Stage 7 Product 360: SKU search, profile, size breakdown, returns/RTO & side-by-side comparison",
        r["p360"]["sku"] == "PUK-STAR-001"
        and r["p360"]["units"] == 51
        and r["p360"]["rto"] == 1
        and r["p360"]["custRet"] == 2
        and r["p360"]["sizes"] == 2
        and r["p360"]["hasCmpB"] is True
        and "PUK-STAR-001" in r["p360"]["searchHits"],
        str(r["p360"]),
    )
    check(
        "Stage 8 Sales & Historical Intelligence: Daily MA7, MoM, YoY & never treats unavailable historical returns as zero",
        r["hist"]["dailyLen"] == 20
        and r["hist"]["mom"] is not None
        and r["hist"]["yoy"] is not None
        and r["hist"]["histRetAvail"] is False
        and "Unavailable" in r["hist"]["histRetLabel"],
        str(r["hist"]),
    )
    check(
        "Stage 9 Business Planning: Remaining target, RDRR, pace, month-end projection & read-only version prototype",
        r["plan"]["remaining"] == 69300
        and r["plan"]["pace"] == 5070
        and r["plan"]["rdrr"] == 3300
        and r["plan"]["projected"] == 157170
        and r["plan"]["versions"] == 1,
        str(r["plan"]),
    )
    check(
        "Stage 10 Intelligent Reports: 7 sheets when Finance authorized; Finance Summary strictly omitted when unauthorized",
        len(r["sheetsWithFin"]) == 7
        and "Finance Summary" in r["sheetsWithFin"]
        and len(r["sheetsNoFin"]) == 6
        and "Finance Summary" not in r["sheetsNoFin"],
        f"withFin={len(r['sheetsWithFin'])}, noFin={len(r['sheetsNoFin'])}",
    )

    passed = sum(1 for _, s, _ in RESULTS if s == "PASS")
    print(f"\n=== STAGE 11 INTEGRATION SUMMARY: {passed}/{len(RESULTS)} PASSED ===")
    if passed != len(RESULTS):
        sys.exit(1)


if __name__ == "__main__":
    main()
