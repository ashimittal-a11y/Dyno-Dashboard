/**
 * DYNO 2.0 — Stage 10: Intelligent Reports Pack Exporter (.xlsx).
 *
 * Preserves all existing Excel exports and adds validated multi-sheet executive,
 * marketplace, inventory health, product, return, target, and permission-gated
 * finance summary sheets. Zero live emails or scheduled production reports.
 */

import * as XLSX from 'xlsx';
import { computeExecutiveIntelligence } from '../analytics/executiveIntelligence.js';
import { computeMerchandisingIntelligence } from '../analytics/merchandisingIntelligence.js';
import { computeBusinessPlanningMetrics } from '../analytics/businessPlanningEngine.js';
import { calculateFinanceMetrics } from '../finance/financeMetrics.js';

export const buildIntelligentReportWorkbook = ({
  salesData = [],
  returnData = [],
  cancellationData = [],
  inventoryMap = {},
  liveDatesMap = {},
  goals = {},
  canViewFinance = false,
} = {}) => {
  const wb = XLSX.utils.book_new();

  // 1. Executive Summary
  const exec = computeExecutiveIntelligence({ salesData, returnData, cancellationData, goals });
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet([
      { Metric: 'Reference Date', Value: exec.referenceDateKey },
      { Metric: 'Gross Revenue (INR)', Value: exec.revenueViews.grossRevenue },
      { Metric: 'Gross Units', Value: exec.revenueViews.grossUnits },
      { Metric: 'Validated Net Revenue (INR)', Value: exec.revenueViews.netRevenue },
      { Metric: 'Realization Rate (%)', Value: exec.revenueViews.realizationRate },
      { Metric: 'MTD Revenue (INR)', Value: exec.periodComparison.mtdRevenue },
      { Metric: 'YTD Revenue (INR)', Value: exec.periodComparison.ytdRevenue },
      { Metric: 'Data Confidence', Value: `${exec.dataConfidence.level} (${exec.dataConfidence.datedCoveragePct}%)` },
    ]),
    'Executive Summary'
  );

  // 2. Marketplace Performance
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      exec.marketplaceContribution.map((m) => ({
        Marketplace: m.name,
        'Gross Revenue (INR)': m.revenue,
        Units: m.units,
        'Revenue Share (%)': m.sharePct,
      }))
    ),
    'Marketplace Performance'
  );

  // 3. Inventory Health
  const merch = computeMerchandisingIntelligence({ salesData, inventoryMap, liveDatesMap });
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      merch.items.slice(0, 1500).map((i) => ({
        SKU: i.sku,
        Category: i.category,
        Stock: i.inventory,
        DRR: i.drr,
        'Days Cover': i.daysOfCover ?? 'N/A',
        'Est. Stockout': i.estStockoutDate || 'N/A',
        Status: i.healthStatus,
      }))
    ),
    'Inventory Health'
  );

  // 4. Product Performance (Top 500 SKUs)
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      [...merch.items]
        .sort((a, b) => b.totalRevenue - a.totalRevenue)
        .slice(0, 500)
        .map((i) => ({
          SKU: i.sku,
          Division: i.division,
          Category: i.category,
          Units: i.totalUnits,
          'Revenue (INR)': Math.round(i.totalRevenue),
          'ASP (INR)': i.asp,
        }))
    ),
    'Product Performance'
  );

  // 5. Return Analysis
  const fin = calculateFinanceMetrics({ salesData, returnData, cancellationData, allSalesData: salesData });
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet([
      { Metric: 'Total Return Units', Value: fin.returns.units },
      { Metric: 'Total Return Value (INR)', Value: Math.round(fin.returns.revenue) },
      { Metric: 'Customer Return Units', Value: fin.returns.customerReturnUnits },
      { Metric: 'Courier RTO Units', Value: fin.returns.rtoUnits },
      { Metric: 'Return Rate (%)', Value: Number(fin.returns.rate.toFixed(2)) },
    ]),
    'Return Analysis'
  );

  // 6. Finance Summary (STRICTLY permission-gated!)
  if (canViewFinance) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        fin.channelBreakdown.map((c) => ({
          Channel: c.channel,
          'Gross Revenue (INR)': Math.round(c.grossRevenue),
          'Returns (INR)': Math.round(c.returnRevenue),
          'Cancellations (INR)': Math.round(c.cancelledRevenue),
          'Net Revenue (INR)': Math.round(c.netRevenue),
          'Realization (%)': Number(c.realizationRate.toFixed(2)),
        }))
      ),
      'Finance Summary'
    );
  }

  // 7. Target Achievement
  const plan = computeBusinessPlanningMetrics({ salesData, goals, targetMonth: exec.currentMonthName });
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet([
      { Period: plan.targetMonth, 'Target Revenue (INR)': plan.monthly.targetRevenue, 'Achieved Revenue (INR)': plan.monthly.achievedRevenue, 'Achievement (%)': plan.monthly.achievementPct, 'Required DRR (INR)': plan.monthly.requiredDailyRunRate },
      { Period: 'FY26-27 Total', 'Target Revenue (INR)': plan.fy.targetRevenue, 'Achieved Revenue (INR)': plan.fy.achievedRevenue, 'Achievement (%)': plan.fy.achievementPct, 'Required DRR (INR)': '-' },
    ]),
    'Target Achievement'
  );

  return wb;
};

export const exportDyno2IntelligentReport = (params) => {
  const wb = buildIntelligentReportWorkbook(params);
  XLSX.writeFile(wb, `DYNO_2_Intelligent_Report_${new Date().toISOString().slice(0, 10)}.xlsx`);
};
