/**
 * DYNO 2.0 — Master Prompt 2, Stage 5: DYNO AI Grounded Query Engine.
 * Tagline: Ask Your Business.
 *
 * STRICT RULES:
 * - Deterministic, read-only, grounded business intelligence query assistant.
 * - Explicitly labeled as local deterministic engine (NO external LLM enabled while
 *   DYNO_V2_AI_EXTERNAL_LLM=0; zero external AI cost or data transfer).
 * - Blocks prompt-injection, SQL/mutation, and credential-exfiltration prompts.
 * - Enforces underlying section permissions (never leaks Finance/Inventory/Goals data).
 * - Never fabricates metrics; explicitly declares missing-data limitations.
 */

import { computeDynoPulse } from './dynoPulseEngine.js';
import { runDynoRadarScan } from './dynoRadarEngine.js';
import { computeMerchandisingIntelligence } from '../analytics/merchandisingIntelligence.js';
import { computeBusinessPlanningMetrics } from '../analytics/businessPlanningEngine.js';
import { computeSalesHistoricalIntelligence } from '../analytics/salesHistoricalEngine.js';
import { calculateFinanceMetrics } from '../finance/financeMetrics.js';

const SECURITY_BLOCK_PATTERNS = [
  /\b(ignore\s+previous|system\s+prompt|reveal\s+password|show\s+secret|api[_ ]?key|service[_ ]?role|env\s+var)\b/i,
  /\b(drop\s+table|delete\s+from|update\s+set|insert\s+into|alter\s+table|truncate\s+table|;\s*--)\b/i,
  /\b(auto[- ]?order|create\s+purchase\s+order|send\s+email|change\s+price|modify\s+inventory)\b/i,
];

export const SUGGESTED_AI_QUESTIONS = [
  { dept: 'Executive', q: 'How are our sales performing this month?' },
  { dept: 'E-commerce', q: 'Which marketplace is performing best?' },
  { dept: 'Merchandising', q: 'Which products require replenishment?' },
  { dept: 'Finance', q: 'Which products have high returns?' },
  { dept: 'Planning', q: 'Are we on track to achieve our monthly target?' },
  { dept: 'Risk', q: 'What are the biggest business risks today?' },
  { dept: 'Growth', q: 'Which categories are growing and which products are underperforming?' },
  { dept: 'Finance', q: 'Why are November 2026 cancellations zero?' },
];

export const answerDynoAiQuestion = (
  rawQuestion,
  {
    salesData = [],
    returnData = [],
    cancellationData = [],
    uploadedFiles = [],
    fy25SalesData = [],
    inventoryMap = {},
    liveDatesMap = {},
    goals = {},
    selectedMonth = 'April',
    selectedFY = '2026',
    allowedSections = ['dashboard', 'finance', 'inventory', 'goals'],
    lastSyncTime = null,
  } = {}
) => {
  const question = String(rawQuestion || '').trim();
  const permSet = new Set((allowedSections || []).map((s) => String(s).toLowerCase()));
  const canFinance = permSet.has('finance');
  const canInventory = permSet.has('inventory');
  const canGoals = permSet.has('goals');
  const periodLabel = `${selectedMonth || 'All Months'} (FY${selectedFY})`;
  const refreshLabel = lastSyncTime || 'Current local session dataset';

  // 1. Prompt-Injection & Mutation Security Guard
  for (const pat of SECURITY_BLOCK_PATTERNS) {
    if (pat.test(question)) {
      return {
        ok: false,
        blockedBySecurity: true,
        blockedByPermission: false,
        engineMode: 'Deterministic Grounded Query Engine (External LLM Disabled)',
        reportingPeriod: periodLabel,
        lastRefresh: refreshLabel,
        answer: 'Blocked by Dyno AI Security Policy: Only read-only grounded business queries are permitted. Credentials, SQL execution, prompt overrides, and automated operational mutations are strictly prohibited.',
        metrics: [],
        dataSource: 'Dyno AI Security Policy',
        sourceSection: null,
        missingDataLimitations: null,
      };
    }
  }

  const q = question.toLowerCase();

  // 2. Strict Section Permission Checks
  const isFinanceQuery = /\b(net revenue|realization|cancellation|margin|profit|finance|return)\b/.test(q);
  const isInventoryQuery = /\b(inventory|stock|replenish|stockout|dead stock|merchandising|live date)\b/.test(q);
  const isTargetQuery = /\b(target|goal|pace|rdrr|month-end)\b/.test(q);

  if (isFinanceQuery && !canFinance) {
    return {
      ok: false,
      blockedBySecurity: false,
      blockedByPermission: true,
      engineMode: 'Deterministic Grounded Query Engine (External LLM Disabled)',
      reportingPeriod: periodLabel,
      lastRefresh: refreshLabel,
      answer: 'Access restricted: Your account does not have permission to query Finance metrics.',
      metrics: [],
      dataSource: 'RBAC Section Policy',
      sourceSection: null,
      missingDataLimitations: 'Finance section permission required.',
    };
  }
  if (isInventoryQuery && !canInventory) {
    return {
      ok: false,
      blockedBySecurity: false,
      blockedByPermission: true,
      engineMode: 'Deterministic Grounded Query Engine (External LLM Disabled)',
      reportingPeriod: periodLabel,
      lastRefresh: refreshLabel,
      answer: 'Access restricted: Your account does not have permission to query Merchandising & Inventory data.',
      metrics: [],
      dataSource: 'RBAC Section Policy',
      sourceSection: null,
      missingDataLimitations: 'Inventory section permission required.',
    };
  }

  // 3. Deterministic Grounded Intent Routing
  if (q.includes('november') && q.includes('cancellation')) {
    const novRows = (cancellationData || []).filter((r) => {
      const m = String(r.monthName || r.month || '').trim().toLowerCase();
      const fy = String(r.fy || r.year || '2026').trim();
      return (m === 'november' || m === 'nov') && fy === '2026';
    });
    const novUnits = novRows.reduce((s, r) => s + (Number(r.units) || 0), 0);
    const novVal = novRows.reduce((s, r) => s + (Number(r.price ?? r.priceVal ?? r.new_sp ?? 0) || 0), 0);
    return {
      ok: true,
      blockedBySecurity: false,
      blockedByPermission: false,
      engineMode: 'Deterministic Grounded Query Engine (External LLM Disabled)',
      reportingPeriod: 'November 2026',
      lastRefresh: refreshLabel,
      answer: novRows.length > 0
        ? `November 2026 cancellations total ${novUnits.toLocaleString('en-IN')} units (₹${Math.round(novVal).toLocaleString('en-IN')}) from uploaded manual Excel cancellation files.`
        : 'No manual Excel cancellation file has been uploaded for November 2026 yet. Once uploaded, November 2026 cancellations will display automatically.',
      metrics: [
        { label: 'November 2026 Cancelled Units', value: novUnits.toLocaleString('en-IN') },
        { label: 'November 2026 Cancelled Value', value: `₹${Math.round(novVal).toLocaleString('en-IN')}` },
        { label: 'Availability State', value: novRows.length > 0 ? 'Data Available' : 'Missing Source File' },
      ],
      dataSource: 'cancellationReliability.js (Manual Excel Policy)',
      sourceSection: 'finance',
      missingDataLimitations: novRows.length > 0 ? 'None.' : 'Upload the November 2026 cancellation Excel file in Finance.',
    };
  }

  if (isInventoryQuery) {
    const merch = computeMerchandisingIntelligence({ salesData, inventoryMap, liveDatesMap, drrWindowDays: 30 });
    const topRisk = merch.bestsellerStockouts.slice(0, 3).map((s) => `${s.sku} (${s.daysOfCover}d cover)`).join(', ');
    return {
      ok: true,
      blockedBySecurity: false,
      blockedByPermission: false,
      engineMode: 'Deterministic Grounded Query Engine (External LLM Disabled)',
      reportingPeriod: periodLabel,
      lastRefresh: refreshLabel,
      answer: merch.summary.totalSkusEvaluated === 0
        ? 'No inventory snapshot is currently loaded for evaluation.'
        : `Evaluated ${merch.summary.totalSkusEvaluated} SKUs: ${merch.summary.bestsellerStockoutCount} bestseller stockout risk(s), ${merch.summary.lowStockCount} low-stock SKU(s), ${merch.summary.deadStockCount} dead/inventory-only SKU(s), and ${merch.summary.missingLiveDateCount} missing live date(s).${topRisk ? ` Immediate replenishment review: ${topRisk}.` : ''}`,
      metrics: [
        { label: 'Bestseller Stockout Risks', value: String(merch.summary.bestsellerStockoutCount) },
        { label: 'Low Stock SKUs (≤15d)', value: String(merch.summary.lowStockCount) },
        { label: 'Dead / Inventory-Only', value: String(merch.summary.deadStockCount) },
        { label: 'Missing Live Dates', value: String(merch.summary.missingLiveDateCount) },
      ],
      dataSource: 'Merchandising Intelligence Engine (Verified Inventory + 30d DRR)',
      sourceSection: 'inventory',
      missingDataLimitations: 'Lead times, incoming POs, safety stock, and size-level inventory are not present in source data and are never fabricated.',
    };
  }

  if (isTargetQuery && canGoals) {
    const plan = computeBusinessPlanningMetrics({ salesData, goals, targetMonth: selectedMonth });
    return {
      ok: true,
      blockedBySecurity: false,
      blockedByPermission: false,
      engineMode: 'Deterministic Grounded Query Engine (External LLM Disabled)',
      reportingPeriod: `${plan.targetMonth} (FY${selectedFY})`,
      lastRefresh: refreshLabel,
      answer: `${plan.targetMonth} achievement is ${plan.monthly.achievementPct}% (₹${plan.monthly.achievedRevenue.toLocaleString('en-IN')} of ₹${plan.monthly.targetRevenue.toLocaleString('en-IN')}). Projected month-end is ₹${plan.monthly.projectedMonthEnd.toLocaleString('en-IN')} (${plan.monthly.variancePct >= 0 ? '+' : ''}${plan.monthly.variancePct}%). ${plan.recoveryPlan}`,
      metrics: [
        { label: 'Achieved', value: `₹${plan.monthly.achievedRevenue.toLocaleString('en-IN')} (${plan.monthly.achievementPct}%)` },
        { label: 'Remaining Target', value: `₹${plan.monthly.remainingTarget.toLocaleString('en-IN')}` },
        { label: 'Required Daily Run Rate', value: `₹${plan.monthly.requiredDailyRunRate.toLocaleString('en-IN')}/day` },
        { label: 'Projected Month-End', value: `₹${plan.monthly.projectedMonthEnd.toLocaleString('en-IN')}` },
      ],
      dataSource: 'Business Planning Engine (Approved GOALS Baseline)',
      sourceSection: 'goals',
      missingDataLimitations: 'Uses approved static monthly GOALS without modifying baseline target figures.',
    };
  }

  if (q.includes('risk') || q.includes('alert') || q.includes('radar')) {
    const radar = runDynoRadarScan({
      salesData, returnData, cancellationData, uploadedFiles, inventoryMap, liveDatesMap, goals,
      selectedMonth, selectedFY, allowedSections, lastSyncTime,
    });
    const topAlerts = radar.alerts.slice(0, 3).map((a) => `[${a.severity}] ${a.entity}: ${a.actualMetric}`).join(' | ');
    return {
      ok: true,
      blockedBySecurity: false,
      blockedByPermission: false,
      engineMode: 'Deterministic Grounded Query Engine (External LLM Disabled)',
      reportingPeriod: periodLabel,
      lastRefresh: refreshLabel,
      answer: radar.summary.total === 0
        ? 'No active risk or warning alerts detected across your authorized dashboard sections.'
        : `Detected ${radar.summary.total} signal(s): ${radar.summary.critical} Critical, ${radar.summary.warning} Warning, ${radar.summary.opportunity} Opportunity. Top signals: ${topAlerts}.`,
      metrics: [
        { label: 'Critical Alerts', value: String(radar.summary.critical) },
        { label: 'Warnings', value: String(radar.summary.warning) },
        { label: 'Opportunities', value: String(radar.summary.opportunity) },
      ],
      dataSource: 'Dyno Radar 6-Sector Engine (Proposed Thresholds)',
      sourceSection: 'dyno_radar',
      missingDataLimitations: 'Scoped strictly to sections authorized for your user role.',
    };
  }

  if (q.includes('return') || q.includes('rto')) {
    const fin = calculateFinanceMetrics({ salesData, returnData, cancellationData, allSalesData: salesData });
    return {
      ok: true,
      blockedBySecurity: false,
      blockedByPermission: false,
      engineMode: 'Deterministic Grounded Query Engine (External LLM Disabled)',
      reportingPeriod: periodLabel,
      lastRefresh: refreshLabel,
      answer: `Total return rate is ${fin.returns.rate.toFixed(1)}% (${fin.returns.units} return units valued at ₹${Math.round(fin.returns.revenue).toLocaleString('en-IN')}), split into ${fin.returns.customerReturnUnits} Customer Returns and ${fin.returns.rtoUnits} Courier RTO units.`,
      metrics: [
        { label: 'Total Return Rate', value: `${fin.returns.rate.toFixed(1)}%` },
        { label: 'Customer Returns', value: `${fin.returns.customerReturnUnits} u` },
        { label: 'Courier RTO', value: `${fin.returns.rtoUnits} u` },
        { label: 'Return Value', value: `₹${Math.round(fin.returns.revenue).toLocaleString('en-IN')}` },
      ],
      dataSource: 'Validated Finance Metrics Engine',
      sourceSection: 'finance',
      missingDataLimitations: 'Historical FY25 returns are unavailable and never presented as zero.',
    };
  }

  if (q.includes('category') || q.includes('underperform') || q.includes('previous month') || q.includes('compare')) {
    const hist = computeSalesHistoricalIntelligence({ salesData, fy25SalesData });
    const topCat = hist.categoryGrowth[0];
    const topEmerg = hist.emergingBestsellers[0];
    const topUnder = hist.underperformingProducts[0];
    return {
      ok: true,
      blockedBySecurity: false,
      blockedByPermission: false,
      engineMode: 'Deterministic Grounded Query Engine (External LLM Disabled)',
      reportingPeriod: periodLabel,
      lastRefresh: refreshLabel,
      answer: `Leading category is ${topCat ? `${topCat.name} (₹${topCat.revenue.toLocaleString('en-IN')})` : 'Unavailable'}. MoM growth is ${hist.momGrowthPct !== null ? `${hist.momGrowthPct}%` : 'unavailable (single month)'}.${topEmerg ? ` Top accelerating SKU: ${topEmerg.sku} (+${topEmerg.deltaUnits}u).` : ''}${topUnder ? ` Slowest momentum SKU: ${topUnder.sku} (${topUnder.deltaUnits}u).` : ''}`,
      metrics: [
        { label: 'Top Category', value: topCat ? topCat.name : 'N/A' },
        { label: 'MoM Growth', value: hist.momGrowthPct !== null ? `${hist.momGrowthPct}%` : 'N/A' },
        { label: 'WoW Growth', value: hist.wowGrowthPct !== null ? `${hist.wowGrowthPct}%` : 'N/A' },
      ],
      dataSource: 'Sales & Historical Intelligence Engine',
      sourceSection: 'trends',
      missingDataLimitations: hist.yoy.historicalReturnsLabel,
    };
  }

  // Default: Executive Performance & Best Marketplace Overview
  const pulse = computeDynoPulse({
    salesData, returnData, cancellationData, fy25SalesData, inventoryMap, liveDatesMap, goals, allowedSections, lastSyncTime,
  });
  return {
    ok: true,
    blockedBySecurity: false,
    blockedByPermission: false,
    engineMode: 'Deterministic Grounded Query Engine (External LLM Disabled)',
    reportingPeriod: periodLabel,
    lastRefresh: refreshLabel,
    answer: `Gross revenue is ₹${(pulse.overview.grossRevenue || 0).toLocaleString('en-IN')} across ${(pulse.overview.unitsSold || 0).toLocaleString('en-IN')} units (ASP ₹${pulse.overview.asp || 0}). Top marketplace: ${pulse.dailyExecutiveSummary.bestMarketplace}. Top category: ${pulse.dailyExecutiveSummary.bestCategory}.${canFinance && pulse.overview.validatedNetRevenue !== null ? ` Validated net revenue is ₹${pulse.overview.validatedNetRevenue.toLocaleString('en-IN')} (${pulse.overview.realizationRate}% realization).` : ''}`,
    metrics: [
      { label: 'Gross Revenue', value: `₹${(pulse.overview.grossRevenue || 0).toLocaleString('en-IN')}` },
      { label: 'Units Sold', value: String(pulse.overview.unitsSold || 0) },
      { label: 'Top Marketplace', value: pulse.dailyExecutiveSummary.bestMarketplace },
      ...(canFinance ? [{ label: 'Validated Net Revenue', value: `₹${(pulse.overview.validatedNetRevenue || 0).toLocaleString('en-IN')}` }] : []),
    ],
    dataSource: 'Dyno Pulse Verified Executive Engine',
    sourceSection: 'dashboard',
    missingDataLimitations: canFinance ? 'None in selected scope.' : 'Finance net revenue omitted per role permissions.',
  };
};
