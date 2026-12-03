/**
 * DYNO 2.0 — Master Prompt 2, Stage 1: DYNO PULSE Engine.
 * Tagline: Your Business at a Glance.
 *
 * STRICT RULES:
 * - Proposed Business Health Score weights (25/20/20/15/15/5) are configurable
 *   proposals, NOT approved official company metrics until approved.
 * - NEVER assigns a fabricated score or zero to missing metrics; excludes
 *   unavailable components and reports exact dataCoveragePct.
 * - NEVER exposes full-company scores to users lacking underlying section
 *   permissions (dashboard, finance, inventory, goals).
 * - Deterministic, data-grounded Daily Executive Summary — zero fabricated claims.
 */

import { computeExecutiveIntelligence } from '../analytics/executiveIntelligence.js';
import { computeMerchandisingIntelligence } from '../analytics/merchandisingIntelligence.js';
import { computeSalesHistoricalIntelligence } from '../analytics/salesHistoricalEngine.js';
import { calculateFinanceMetrics } from '../finance/financeMetrics.js';

export const DEFAULT_HEALTH_WEIGHTS = Object.freeze({
  salesPerformance: 25,
  financeRealization: 20,
  inventoryHealth: 20,
  targetAchievement: 15,
  returnsCancellations: 15,
  dataReliability: 5,
});

const clamp = (v, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, Math.round(v)));

export const computeDynoPulse = ({
  salesData = [],
  returnData = [],
  cancellationData = [],
  fy25SalesData = [],
  inventoryMap = {},
  liveDatesMap = {},
  goals = {},
  allowedSections = ['dashboard', 'finance', 'inventory', 'goals'],
  customWeights = DEFAULT_HEALTH_WEIGHTS,
  officialScoreApproved = false,
  referenceDate = null,
  lastSyncTime = null,
} = {}) => {
  const permSet = new Set((allowedSections || []).map((s) => String(s).toLowerCase()));
  const canSales = permSet.has('dashboard') || permSet.has('trends');
  const canFinance = permSet.has('finance');
  const canInventory = permSet.has('inventory');
  const canGoals = permSet.has('goals');
  const fullCompanyScorePermitted = canSales && canFinance && canInventory && canGoals;

  const exec = computeExecutiveIntelligence({
    salesData,
    returnData,
    cancellationData,
    fy25SalesData,
    goals,
    referenceDate,
    lastSyncTime,
  });

  const merch = computeMerchandisingIntelligence({
    salesData,
    inventoryMap,
    liveDatesMap,
    drrWindowDays: 30,
    referenceDate,
  });

  const hist = computeSalesHistoricalIntelligence({
    salesData,
    fy25SalesData,
  });

  const fin = calculateFinanceMetrics({
    salesData,
    returnData,
    cancellationData,
    allSalesData: salesData,
  });

  const w = { ...DEFAULT_HEALTH_WEIGHTS, ...(customWeights || {}) };

  // Build individual component scores (null when data unavailable OR unauthorized)
  const components = [];

  // 1. Sales Performance (25%)
  const hasSales = canSales && salesData.length > 0;
  let salesScore = null;
  if (hasSales) {
    const base = 70;
    const momAdj = hist.momGrowthPct !== null ? Math.max(-25, Math.min(25, hist.momGrowthPct * 0.5)) : 0;
    const wowAdj = hist.wowGrowthPct !== null ? Math.max(-15, Math.min(15, hist.wowGrowthPct * 0.4)) : 0;
    salesScore = clamp(base + momAdj + wowAdj);
  }
  components.push({
    key: 'salesPerformance',
    label: 'Sales Performance',
    weight: w.salesPerformance,
    available: salesScore !== null,
    authorized: canSales,
    score: salesScore,
    sourceSection: 'dashboard',
    explanation: !canSales
      ? 'Restricted by role permissions'
      : salesScore === null
        ? 'Unavailable — no sales records in selected scope'
        : `MoM: ${hist.momGrowthPct !== null ? `${hist.momGrowthPct}%` : 'N/A'}, WoW: ${hist.wowGrowthPct !== null ? `${hist.wowGrowthPct}%` : 'N/A'}`,
  });

  // 2. Finance & Realization (20%)
  const hasFin = canFinance && fin.gross.revenue > 0;
  const finScore = hasFin ? clamp(fin.net.realizationRate) : null;
  components.push({
    key: 'financeRealization',
    label: 'Finance & Realization',
    weight: w.financeRealization,
    available: finScore !== null,
    authorized: canFinance,
    score: finScore,
    sourceSection: 'finance',
    explanation: !canFinance
      ? 'Restricted by role permissions'
      : finScore === null
        ? 'Unavailable — no gross revenue in scope'
        : `Validated Realization Rate: ${fin.net.realizationRate.toFixed(1)}%`,
  });

  // 3. Inventory Health (20%)
  const hasInv = canInventory && Object.keys(inventoryMap || {}).length > 0 && merch.summary.totalSkusEvaluated > 0;
  let invScore = null;
  if (hasInv) {
    const total = merch.summary.totalSkusEvaluated;
    const riskSkus = merch.summary.bestsellerStockoutCount * 2 + merch.summary.lowStockCount + merch.summary.deadStockCount;
    invScore = clamp(100 - (riskSkus / Math.max(1, total)) * 80);
  }
  components.push({
    key: 'inventoryHealth',
    label: 'Inventory Health',
    weight: w.inventoryHealth,
    available: invScore !== null,
    authorized: canInventory,
    score: invScore,
    sourceSection: 'inventory',
    explanation: !canInventory
      ? 'Restricted by role permissions'
      : invScore === null
        ? 'Unavailable — no inventory snapshot loaded'
        : `${merch.summary.bestsellerStockoutCount} stockout risk(s), ${merch.summary.deadStockCount} dead/inv-only SKU(s)`,
  });

  // 4. Target Achievement (15%)
  const hasTarget = canGoals && exec.target.targetRevenue > 0;
  const targetScore = hasTarget ? clamp(exec.target.achievementPct) : null;
  components.push({
    key: 'targetAchievement',
    label: 'Target Achievement',
    weight: w.targetAchievement,
    available: targetScore !== null,
    authorized: canGoals,
    score: targetScore,
    sourceSection: 'goals',
    explanation: !canGoals
      ? 'Restricted by role permissions'
      : targetScore === null
        ? 'Unavailable — no approved target for selected period'
        : `${exec.target.achievementPct}% of ${exec.target.monthName} target`,
  });

  // 5. Returns & Cancellations (15%)
  const hasRetCanc = canFinance && fin.gross.units > 0;
  let retCancScore = null;
  if (hasRetCanc) {
    const combinedLossRate = fin.returns.rate + fin.cancellations.rate;
    retCancScore = clamp(100 - combinedLossRate * 2.0);
  }
  components.push({
    key: 'returnsCancellations',
    label: 'Returns & Cancellations',
    weight: w.returnsCancellations,
    available: retCancScore !== null,
    authorized: canFinance,
    score: retCancScore,
    sourceSection: 'finance',
    explanation: !canFinance
      ? 'Restricted by role permissions'
      : retCancScore === null
        ? 'Unavailable — insufficient sales/return volume'
        : `Return Rate: ${fin.returns.rate.toFixed(1)}%, Cancellation Rate: ${fin.cancellations.rate.toFixed(1)}%`,
  });

  // 6. Data Reliability (5%)
  const dataRelScore = salesData.length > 0 ? clamp(exec.dataConfidence.datedCoveragePct) : null;
  components.push({
    key: 'dataReliability',
    label: 'Data Reliability',
    weight: w.dataReliability,
    available: dataRelScore !== null,
    authorized: true,
    score: dataRelScore,
    sourceSection: 'raw_files',
    explanation: dataRelScore === null
      ? 'Unavailable — no datasets loaded'
      : `Dated record coverage: ${exec.dataConfidence.datedCoveragePct}%`,
  });

  // Renormalize composite score STRICTLY across available components (never treat missing as 0)
  const totalWeight = components.reduce((s, c) => s + c.weight, 0);
  const availableComponents = components.filter((c) => c.available);
  const availableWeight = availableComponents.reduce((s, c) => s + c.weight, 0);
  const dataCoveragePct = totalWeight > 0 ? Number(((availableWeight / totalWeight) * 100).toFixed(1)) : 0;

  let compositeScore = null;
  if (fullCompanyScorePermitted && availableWeight > 0) {
    const weightedSum = availableComponents.reduce((s, c) => s + c.score * c.weight, 0);
    compositeScore = Math.round(weightedSum / availableWeight);
  }

  const positiveContributors = availableComponents.filter((c) => c.score >= 75).sort((a, b) => b.score - a.score);
  const negativeContributors = availableComponents.filter((c) => c.score < 65).sort((a, b) => a.score - b.score);

  // Marketplace Health Leaderboard (strictly from verified channelBreakdown)
  const marketplaceLeaderboard = (canFinance ? fin.channelBreakdown : exec.marketplaceContribution.map((m) => ({
    channel: m.name,
    grossRevenue: m.revenue,
    grossUnits: m.units,
    returnUnits: 0,
    cancelledUnits: 0,
    realizationRate: null,
  }))).map((ch) => {
    const retRate = ch.grossUnits > 0 ? Number(((ch.returnUnits / ch.grossUnits) * 100).toFixed(1)) : 0;
    const cancRate = ch.grossUnits > 0 ? Number(((ch.cancelledUnits / ch.grossUnits) * 100).toFixed(1)) : 0;
    const real = ch.realizationRate !== null && ch.realizationRate !== undefined ? Number(ch.realizationRate.toFixed(1)) : null;
    const rankScore = real !== null ? clamp(real * 0.7 + Math.max(0, 100 - retRate * 2) * 0.3) : null;
    return {
      channel: ch.channel,
      grossRevenue: Math.round(ch.grossRevenue || 0),
      grossUnits: ch.grossUnits || 0,
      returnRatePct: canFinance ? retRate : null,
      cancellationRatePct: canFinance ? cancRate : null,
      realizationRatePct: real,
      healthScore: rankScore,
      explanation: real !== null
        ? `Realization ${real}% · Returns ${retRate}% · Cancellations ${cancRate}%`
        : 'Gross sales volume only (Finance section permission required for realization)',
    };
  }).sort((a, b) => b.grossRevenue - a.grossRevenue);

  // Deterministic, Data-Grounded Daily Executive Summary (zero unsupported causal explanations)
  const bestMp = marketplaceLeaderboard[0] || null;
  const bestCat = exec.categoryDrivers[0] || null;
  const dailyExecutiveSummary = {
    whatImproved: [
      exec.todayVsYesterday.revenueDeltaPct > 0 ? `Daily revenue rose +${exec.todayVsYesterday.revenueDeltaPct}% vs comparable yesterday.` : null,
      hist.wowGrowthPct > 0 ? `Week-over-week sales grew +${hist.wowGrowthPct}%.` : null,
      hist.momGrowthPct > 0 ? `Month-over-month sales increased +${hist.momGrowthPct}%.` : null,
    ].filter(Boolean),
    whatDeclined: [
      exec.todayVsYesterday.revenueDeltaPct < 0 ? `Daily revenue dipped ${exec.todayVsYesterday.revenueDeltaPct}% vs comparable yesterday.` : null,
      hist.wowGrowthPct < 0 ? `Week-over-week sales declined ${hist.wowGrowthPct}%.` : null,
      hist.momGrowthPct < 0 ? `Month-over-month sales declined ${hist.momGrowthPct}%.` : null,
    ].filter(Boolean),
    bestMarketplace: bestMp ? `${bestMp.channel} (₹${bestMp.grossRevenue.toLocaleString('en-IN')})` : 'Unavailable',
    bestCategory: bestCat ? `${bestCat.name} (₹${bestCat.revenue.toLocaleString('en-IN')})` : 'Unavailable',
    majorRisks: [
      canInventory && merch.summary.bestsellerStockoutCount > 0 ? `${merch.summary.bestsellerStockoutCount} bestseller SKU(s) at imminent stockout risk (≤10d cover).` : null,
      canFinance && fin.returns.rate > 18 ? `Elevated overall return rate (${fin.returns.rate.toFixed(1)}%).` : null,
      canGoals && exec.target.targetRevenue > 0 && exec.target.achievementPct < 70 ? `Monthly target achievement at ${exec.target.achievementPct}% (${exec.target.monthName}).` : null,
    ].filter(Boolean),
    inventoryConcerns: canInventory
      ? `${merch.summary.lowStockCount} low-stock SKU(s), ${merch.summary.deadStockCount} dead/inventory-only SKU(s), ${merch.summary.missingLiveDateCount} missing live date(s).`
      : 'Restricted by role permissions',
    recommendedPriorities: [
      canInventory && merch.summary.bestsellerStockoutCount > 0 ? 'Review replenishment for bestseller SKUs with ≤10 days cover.' : null,
      canFinance && fin.returns.rate > 15 ? 'Audit top return-rate SKUs and courier RTO lanes.' : null,
      canGoals && exec.target.targetRevenue > 0 ? `Track daily pace toward ${exec.target.monthName} target (${exec.target.achievementPct}% achieved).` : null,
    ].filter(Boolean),
  };

  return {
    tagline: 'Your Business at a Glance.',
    officialScoreApproved: Boolean(officialScoreApproved),
    fullCompanyScorePermitted,
    compositeScore,
    dataCoveragePct,
    components,
    positiveContributors,
    negativeContributors,
    overview: {
      grossRevenue: canSales ? Math.round(fin.gross.revenue) : null,
      validatedNetRevenue: canFinance ? Math.round(fin.net.revenue) : null,
      unitsSold: canSales ? fin.gross.units : null,
      asp: canSales ? Math.round(fin.gross.asp) : null,
      realizationRate: canFinance ? Number(fin.net.realizationRate.toFixed(1)) : null,
      returnRate: canFinance ? Number(fin.returns.rate.toFixed(1)) : null,
      rtoUnits: canFinance ? fin.returns.rtoUnits : null,
      cancellationRate: canFinance ? Number(fin.cancellations.rate.toFixed(1)) : null,
      targetAchievementPct: canGoals ? exec.target.achievementPct : null,
      todayVsYesterday: exec.todayVsYesterday,
      periodComparison: exec.periodComparison,
      momGrowthPct: hist.momGrowthPct,
      wowGrowthPct: hist.wowGrowthPct,
      yoy: exec.yoy,
      dataConfidence: exec.dataConfidence,
    },
    marketplaceLeaderboard,
    dailyExecutiveSummary,
  };
};
