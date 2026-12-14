/**
 * DYNO 2.0 — Master Prompt 2, Stage 2: DYNO RADAR Engine.
 * Tagline: Detect. Analyse. Respond.
 *
 * Implements all 6 validated radars:
 *   1. Sales Radar
 *   2. Inventory Radar
 *   3. Finance Radar
 *   4. Target Radar
 *   5. Data Health Radar (November 2026 zero treated as Approved Business Exception, NOT alert)
 *   6. Opportunity Radar
 *
 * STRICT RULES:
 * - Proposed thresholds are configurable and explicitly labeled as proposals.
 * - Minimum sample-size guards suppress unreliable alerts.
 * - Deterministic alertId prevents duplicate alerts.
 * - Respects section permissions (never leaks Finance/Inventory/Goals alerts to unauthorized users).
 * - Never fabricates incoming POs, lead times, safety stock, or size-level inventory.
 */

import { computeMerchandisingIntelligence } from '../analytics/merchandisingIntelligence.js';
import { computeSalesHistoricalIntelligence } from '../analytics/salesHistoricalEngine.js';
import { computeBusinessPlanningMetrics } from '../analytics/businessPlanningEngine.js';
import { calculateFinanceMetrics } from '../finance/financeMetrics.js';
import { evaluateCancellationAvailability, CANCELLATION_AVAILABILITY_STATES } from '../finance/cancellationReliability.js';

export const PROPOSED_RADAR_THRESHOLDS = Object.freeze({
  criticalStockCoverDays: 7,
  warningStockCoverDays: 15,
  revenueDeclinePct: -20,
  highReturnRatePct: 20,
  highRtoRatePct: 12,
  lowRealizationPct: 65,
  channelDependencyPct: 45,
  minSampleUnits: 5,
  staleDataHours: 24,
});

export const ALERT_STATUSES = ['Open', 'Acknowledged', 'In Progress', 'Resolved', 'Dismissed'];

export const runDynoRadarScan = ({
  salesData = [],
  returnData = [],
  cancellationData = [],
  uploadedFiles = [],
  inventoryMap = {},
  liveDatesMap = {},
  goals = {},
  selectedMonth = 'April',
  selectedFY = '2026',
  allowedSections = ['dashboard', 'finance', 'inventory', 'goals'],
  thresholds = PROPOSED_RADAR_THRESHOLDS,
  lastSyncTime = null,
  referenceDate = null,
} = {}) => {
  const t = { ...PROPOSED_RADAR_THRESHOLDS, ...(thresholds || {}) };
  const permSet = new Set((allowedSections || []).map((s) => String(s).toLowerCase()));
  const canSales = permSet.has('dashboard') || permSet.has('trends');
  const canFinance = permSet.has('finance');
  const canInventory = permSet.has('inventory');
  const canGoals = permSet.has('goals');

  const nowIso = (referenceDate ? new Date(referenceDate) : new Date()).toISOString();
  const seenIds = new Set();
  const alerts = [];

  const pushAlert = (a) => {
    if (seenIds.has(a.alertId)) return; // Duplicate alert prevention
    seenIds.add(a.alertId);
    alerts.push({
      status: 'Open',
      detectedAt: nowIso,
      dataConfidence: 'High',
      ...a,
    });
  };

  // =========================================================================
  // 1. SALES RADAR
  // =========================================================================
  if (canSales && salesData.length >= t.minSampleUnits) {
    const hist = computeSalesHistoricalIntelligence({ salesData });
    const totalRev = salesData.reduce((s, r) => s + (parseFloat(r.priceVal ?? r.new_sp ?? 0) || 0), 0);

    if (hist.wowGrowthPct !== null && hist.wowGrowthPct <= t.revenueDeclinePct) {
      pushAlert({
        alertId: 'sales_wow_decline',
        category: 'Sales Radar',
        severity: 'Critical',
        entity: 'Overall Sales (WoW)',
        actualMetric: `${hist.wowGrowthPct}% WoW`,
        thresholdUsed: `<= ${t.revenueDeclinePct}% (Proposed)`,
        evidence: { wowGrowthPct: hist.wowGrowthPct, daysEvaluated: hist.dailySeries.length },
        sourceSection: 'trends',
        department: 'E-commerce',
        explanation: `Week-over-week revenue declined by ${hist.wowGrowthPct}% across comparable 7-day windows.`,
        recommendedNextStep: 'Audit top declining marketplaces and hero SKU availability in Sales Intelligence.',
      });
    }

    // Channel concentration risk
    hist.marketplaceGrowth.forEach((mp) => {
      const share = totalRev > 0 ? Number(((mp.revenue / totalRev) * 100).toFixed(1)) : 0;
      if (share >= t.channelDependencyPct && mp.units >= t.minSampleUnits) {
        pushAlert({
          alertId: `sales_channel_dep_${mp.name}`,
          category: 'Sales Radar',
          severity: 'Warning',
          entity: mp.name,
          actualMetric: `${share}% revenue share`,
          thresholdUsed: `>= ${t.channelDependencyPct}% (Proposed)`,
          evidence: { channel: mp.name, revenue: mp.revenue, sharePct: share },
          sourceSection: 'insights',
          department: 'E-commerce',
          explanation: `${mp.name} accounts for ${share}% of total revenue, indicating elevated single-marketplace dependency.`,
          recommendedNextStep: 'Review growth levers on secondary marketplaces to diversify revenue mix.',
        });
      }
    });

    // Opportunity Radar: Emerging bestsellers
    hist.emergingBestsellers.slice(0, 3).forEach((eb) => {
      if (eb.deltaUnits >= t.minSampleUnits) {
        pushAlert({
          alertId: `opp_emerging_${eb.sku}`,
          category: 'Opportunity Radar',
          severity: 'Opportunity',
          entity: eb.sku,
          actualMetric: `+${eb.deltaUnits} units momentum`,
          thresholdUsed: `>= +${t.minSampleUnits} units (Proposed)`,
          evidence: eb,
          sourceSection: 'product_level',
          department: 'Marketing',
          explanation: `SKU ${eb.sku} accelerated from ${eb.firstHalfUnits} to ${eb.secondHalfUnits} units in the second half of the period.`,
          recommendedNextStep: 'Verify stock cover and consider controlled visibility boost if inventory is healthy.',
        });
      }
    });
  }

  // =========================================================================
  // 2. INVENTORY RADAR
  // =========================================================================
  if (canInventory && Object.keys(inventoryMap || {}).length > 0) {
    const merch = computeMerchandisingIntelligence({
      salesData,
      inventoryMap,
      liveDatesMap,
      drrWindowDays: 30,
      referenceDate,
    });

    merch.items.forEach((item) => {
      if (item.drr >= 1.0 && item.daysOfCover !== null && item.daysOfCover < t.criticalStockCoverDays) {
        pushAlert({
          alertId: `inv_critical_stockout_${item.sku}`,
          category: 'Inventory Radar',
          severity: 'Critical',
          entity: item.sku,
          actualMetric: `${item.daysOfCover} days cover (DRR ${item.drr}/d)`,
          thresholdUsed: `< ${t.criticalStockCoverDays} days cover (Proposed)`,
          evidence: { sku: item.sku, stock: item.inventory, drr: item.drr, estStockoutDate: item.estStockoutDate },
          sourceSection: 'inventory',
          department: 'Merchandising',
          explanation: `Bestseller ${item.sku} has only ${item.inventory} units left (~${item.daysOfCover}d cover, est. stockout ${item.estStockoutDate || 'imminent'}).`,
          recommendedNextStep: 'Review manual replenishment plan (read-only advisory; existing PO formula unchanged).',
        });
      } else if (item.drr > 0 && item.daysOfCover !== null && item.daysOfCover >= t.criticalStockCoverDays && item.daysOfCover <= t.warningStockCoverDays) {
        pushAlert({
          alertId: `inv_low_cover_${item.sku}`,
          category: 'Inventory Radar',
          severity: 'Warning',
          entity: item.sku,
          actualMetric: `${item.daysOfCover} days cover`,
          thresholdUsed: `${t.criticalStockCoverDays}–${t.warningStockCoverDays} days (Proposed)`,
          evidence: { sku: item.sku, stock: item.inventory, drr: item.drr },
          sourceSection: 'inventory',
          department: 'Merchandising',
          explanation: `SKU ${item.sku} is entering low-stock territory (${item.daysOfCover} days cover at ${item.drr} u/day).`,
          recommendedNextStep: 'Monitor sell-through velocity and review replenishment timing.',
        });
      }
    });

    if (merch.summary.inventoryOnlyCount > 0) {
      pushAlert({
        alertId: 'inv_dead_stock_group',
        category: 'Inventory Radar',
        severity: 'Warning',
        entity: `${merch.summary.inventoryOnlyCount} Dead / Inventory-Only SKUs`,
        actualMetric: `${merch.summary.inventoryOnlyCount} SKUs with 0 sales`,
        thresholdUsed: '> 0 stock & 0 sales in window (Proposed)',
        evidence: { count: merch.summary.inventoryOnlyCount, sample: merch.deadStock.slice(0, 5).map((d) => d.sku) },
        sourceSection: 'inventory',
        department: 'Merchandising',
        explanation: `${merch.summary.inventoryOnlyCount} SKU(s) hold on-hand stock with zero sales recorded in the selected window.`,
        recommendedNextStep: 'Review listing live status and evaluate promotional clearance candidates.',
      });
    }

    if (merch.summary.missingLiveDateCount > 0) {
      pushAlert({
        alertId: 'data_missing_live_dates',
        category: 'Data Health Radar',
        severity: 'Warning',
        entity: `${merch.summary.missingLiveDateCount} SKUs Missing Live Dates`,
        actualMetric: `${merch.summary.missingLiveDateCount} SKUs`,
        thresholdUsed: '> 0 missing live dates',
        evidence: { count: merch.summary.missingLiveDateCount },
        sourceSection: 'inventory',
        department: 'Operations',
        explanation: `${merch.summary.missingLiveDateCount} active SKU(s) do not have recorded launch dates, affecting 90-day new-launch tracking.`,
        recommendedNextStep: 'Upload verified SKU live-date sheet in Merchandising Corner.',
      });
    }
  }

  // =========================================================================
  // 3. FINANCE RADAR
  // =========================================================================
  if (canFinance && salesData.length >= t.minSampleUnits) {
    const fin = calculateFinanceMetrics({ salesData, returnData, cancellationData, allSalesData: salesData });

    if (fin.returns.rate >= t.highReturnRatePct) {
      pushAlert({
        alertId: 'fin_high_return_rate',
        category: 'Finance Radar',
        severity: 'Warning',
        entity: 'Overall Returns',
        actualMetric: `${fin.returns.rate.toFixed(1)}% return rate`,
        thresholdUsed: `>= ${t.highReturnRatePct}% (Proposed)`,
        evidence: { returnUnits: fin.returns.units, customerReturns: fin.returns.customerReturnUnits, rtoUnits: fin.returns.rtoUnits },
        sourceSection: 'finance',
        department: 'Finance',
        explanation: `Combined return rate reached ${fin.returns.rate.toFixed(1)}% (${fin.returns.customerReturnUnits} customer returns, ${fin.returns.rtoUnits} courier RTO).`,
        recommendedNextStep: 'Inspect top return-rate SKUs in Product 360° and courier RTO lanes in Finance.',
      });
    }

    if (fin.net.realizationRate < t.lowRealizationPct && fin.gross.revenue > 0) {
      pushAlert({
        alertId: 'fin_low_realization',
        category: 'Finance Radar',
        severity: 'Critical',
        entity: 'Net Revenue Realization',
        actualMetric: `${fin.net.realizationRate.toFixed(1)}% realization`,
        thresholdUsed: `< ${t.lowRealizationPct}% (Proposed)`,
        evidence: { grossRevenue: Math.round(fin.gross.revenue), netRevenue: Math.round(fin.net.revenue) },
        sourceSection: 'finance',
        department: 'Finance',
        explanation: `Validated net revenue realization dropped to ${fin.net.realizationRate.toFixed(1)}%.`,
        recommendedNextStep: 'Audit returns, RTO, and manual cancellation files in Finance & Profitability.',
      });
    }
  }

  // =========================================================================
  // 4. TARGET RADAR
  // =========================================================================
  if (canGoals && goals && Object.keys(goals).length > 0 && salesData.length > 0) {
    const plan = computeBusinessPlanningMetrics({ salesData, goals, targetMonth: selectedMonth });
    if (plan.monthly.targetRevenue > 0 && plan.monthly.variancePct <= -10) {
      pushAlert({
        alertId: `target_shortfall_${plan.targetMonth}`,
        category: 'Target Radar',
        severity: plan.monthly.variancePct <= -20 ? 'Critical' : 'Warning',
        entity: `${plan.targetMonth} Revenue Target`,
        actualMetric: `${plan.monthly.variancePct}% projected variance`,
        thresholdUsed: '<= -10% projected shortfall (Proposed)',
        evidence: plan.monthly,
        sourceSection: 'goals',
        department: 'E-commerce',
        explanation: `Current pace projects ₹${plan.monthly.projectedMonthEnd.toLocaleString('en-IN')} vs ₹${plan.monthly.targetRevenue.toLocaleString('en-IN')} target (${plan.monthly.variancePct}%).`,
        recommendedNextStep: plan.recoveryPlan,
      });
    }
  }

  // =========================================================================
  // 5. DATA HEALTH RADAR (November 2026 Zero = Approved Exception, NOT Alert!)
  // =========================================================================
  const cancAvail = evaluateCancellationAvailability({
    month: selectedMonth,
    year: selectedFY,
    uploadedFiles,
    cancellationRows: cancellationData,
  });
  if (
    cancAvail.state === CANCELLATION_AVAILABILITY_STATES.MISSING_SOURCE_FILE ||
    cancAvail.state === CANCELLATION_AVAILABILITY_STATES.INCOMPLETE_UPLOAD ||
    cancAvail.state === CANCELLATION_AVAILABILITY_STATES.INVALID_SOURCE_FILE
  ) {
    pushAlert({
      alertId: `data_canc_${cancAvail.state.toLowerCase()}_${selectedMonth}_${selectedFY}`,
      category: 'Data Health Radar',
      severity: cancAvail.state === CANCELLATION_AVAILABILITY_STATES.INVALID_SOURCE_FILE ? 'Critical' : 'Warning',
      entity: `Cancellations (${selectedMonth} ${selectedFY})`,
      actualMetric: cancAvail.label,
      thresholdUsed: 'Manual Excel cancellation source required (excl. Nov 2026 exception)',
      evidence: { state: cancAvail.state, month: selectedMonth, year: selectedFY },
      sourceSection: 'finance',
      department: 'Operations',
      explanation: cancAvail.description,
      recommendedNextStep: 'Upload verified manual cancellation Excel file in Finance (never fetched from Uniware).',
    });
  }

  if (lastSyncTime) {
    const syncMs = new Date(lastSyncTime).getTime();
    const refMs = (referenceDate ? new Date(referenceDate) : new Date()).getTime();
    if (!Number.isNaN(syncMs)) {
      const ageHours = (refMs - syncMs) / 3600000;
      if (ageHours > t.staleDataHours) {
        pushAlert({
          alertId: 'data_stale_refresh',
          category: 'Data Health Radar',
          severity: 'Warning',
          entity: 'Sales Data Freshness',
          actualMetric: `${Math.round(ageHours)}h since last refresh`,
          thresholdUsed: `> ${t.staleDataHours}h (Proposed)`,
          evidence: { ageHours: Math.round(ageHours), lastSyncTime },
          sourceSection: 'raw_files',
          department: 'Operations',
          explanation: `Last data synchronization was ${Math.round(ageHours)} hours ago.`,
          recommendedNextStep: 'Verify manual upload or authorized sync schedule in Data Management.',
        });
      }
    }
  }

  // Build real data-driven radar sector summary (ZERO decorative random points!)
  const sectors = [
    'Sales Radar',
    'Inventory Radar',
    'Finance Radar',
    'Target Radar',
    'Data Health Radar',
    'Opportunity Radar',
  ].map((name) => {
    const sectorAlerts = alerts.filter((a) => a.category === name);
    return {
      sector: name,
      total: sectorAlerts.length,
      critical: sectorAlerts.filter((a) => a.severity === 'Critical').length,
      warning: sectorAlerts.filter((a) => a.severity === 'Warning').length,
      opportunity: sectorAlerts.filter((a) => a.severity === 'Opportunity').length,
    };
  });

  const severityOrder = { Critical: 0, Warning: 1, Opportunity: 2 };
  alerts.sort((a, b) => (severityOrder[a.severity] ?? 9) - (severityOrder[b.severity] ?? 9));

  return {
    tagline: 'Detect. Analyse. Respond.',
    thresholdsProposed: t,
    summary: {
      total: alerts.length,
      critical: alerts.filter((a) => a.severity === 'Critical').length,
      warning: alerts.filter((a) => a.severity === 'Warning').length,
      opportunity: alerts.filter((a) => a.severity === 'Opportunity').length,
    },
    sectors,
    alerts,
  };
};
