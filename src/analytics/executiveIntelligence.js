/**
 * DYNO 2.0 — Executive Command Centre Intelligence Engine.
 *
 * Architecture:
 * - Separates `allSalesData` (non-date-filtered, respects Marketplace / Division /
 *   Category / Gender filters) from `salesData` (selected date scope).
 * - Guarantees a single-day, single-month, or custom date filter NEVER corrupts
 *   independent Today, Yesterday, MTD, YTD, Monthly Target Achievement, or YoY figures.
 * - Preserves existing validated Excel-based return & cancellation logic via
 *   `calculateFinanceMetrics`.
 * - Computes honest, multi-factor Data Confidence from actual data validation checks.
 */

import { calculateFinanceMetrics } from '../finance/financeMetrics.js';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const SHORT_MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const toDateObj = (row) => {
  if (!row) return null;
  const raw = row.parsedDate || row.order_date || row.date;
  if (!raw) return null;
  const d = raw instanceof Date ? raw : new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
};

const dateKey = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const formatDisplayDate = (d) =>
  `${String(d.getDate()).padStart(2, '0')} ${SHORT_MONTHS[d.getMonth()]} ${d.getFullYear()}`;

const getFyBounds = (refDate) => {
  const yr = refDate.getFullYear();
  const mo = refDate.getMonth(); // 0-indexed (3 = April)
  const fyStartYear = mo >= 3 ? yr : yr - 1;
  const fyStart = new Date(fyStartYear, 3, 1, 0, 0, 0, 0);
  const fyLabel = `FY ${fyStartYear}-${String((fyStartYear + 1) % 100).padStart(2, '0')}`;
  return { fyStartYear, fyStart, fyLabel };
};

const createBreakdownAccumulator = () => ({
  revenue: 0,
  units: 0,
  divisions: {
    APPAREL: { revenue: 0, units: 0 },
    FOOTWEAR: { revenue: 0, units: 0 },
    OTHER: { revenue: 0, units: 0 },
  },
  channels: {},
});

const addRowToAccumulator = (acc, row, val) => {
  acc.revenue += val;
  acc.units += 1;

  const div = String(row.division || '').toUpperCase();
  if (div.includes('FOOTWEAR')) {
    acc.divisions.FOOTWEAR.revenue += val;
    acc.divisions.FOOTWEAR.units += 1;
  } else if (div.includes('APPAREL')) {
    acc.divisions.APPAREL.revenue += val;
    acc.divisions.APPAREL.units += 1;
  } else {
    acc.divisions.OTHER.revenue += val;
    acc.divisions.OTHER.units += 1;
  }

  const ch = String(row.channel_name || row.channel || 'OTHER').toUpperCase();
  if (!acc.channels[ch]) acc.channels[ch] = { name: ch, revenue: 0, units: 0 };
  acc.channels[ch].revenue += val;
  acc.channels[ch].units += 1;
};

const finalizeBreakdown = (acc) => {
  const totalRev = acc.revenue;
  const channels = Object.values(acc.channels)
    .map((c) => ({
      name: c.name,
      revenue: Math.round(c.revenue),
      units: c.units,
      sharePct: totalRev > 0 ? Number(((c.revenue / totalRev) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue);

  return {
    revenue: Math.round(acc.revenue),
    units: acc.units,
    divisions: {
      APPAREL: { revenue: Math.round(acc.divisions.APPAREL.revenue), units: acc.divisions.APPAREL.units },
      FOOTWEAR: { revenue: Math.round(acc.divisions.FOOTWEAR.revenue), units: acc.divisions.FOOTWEAR.units },
      OTHER: { revenue: Math.round(acc.divisions.OTHER.revenue), units: acc.divisions.OTHER.units },
    },
    channels,
  };
};

export const computeExecutiveIntelligence = ({
  salesData = [],
  allSalesData = null,
  returnData = [],
  cancellationData = [],
  fy25SalesData = [],
  goals = {},
  referenceDate = null,
  selectedPeriodLabel = '',
  lastSyncTime = null,
  isFy25Loading = false,
  canAccessFy25 = true,
} = {}) => {
  const selectedRows = Array.isArray(salesData) ? salesData : [];
  // Fallback to salesData only for callers (e.g., unit tests) that don't pass allSalesData
  const fullPoolRows = Array.isArray(allSalesData) && allSalesData.length > 0 ? allSalesData : selectedRows;

  // 1. Parse dated rows from the full non-date-filtered pool
  const fullDatedRows = [];
  let maxFullDate = null;
  let unmappedCategoryCount = 0;

  fullPoolRows.forEach((row) => {
    const d = toDateObj(row);
    const val = parseFloat(row.priceVal ?? row.new_sp ?? 0) || 0;
    const cat = String(row.categories || row.category || '').trim().toUpperCase();
    if (!cat || cat === 'UNKNOWN') unmappedCategoryCount += 1;
    if (d) {
      fullDatedRows.push({ row, d, dk: dateKey(d), val });
      if (!maxFullDate || d > maxFullDate) maxFullDate = d;
    }
  });

  // Parse selected scope rows for maxDate fallback & selected scope drivers
  let maxSelectedDate = null;
  const channelMap = {};
  const categoryMap = {};
  const selectedAcc = createBreakdownAccumulator();
  let selectedDatedCount = 0;

  selectedRows.forEach((row) => {
    const d = toDateObj(row);
    const val = parseFloat(row.priceVal ?? row.new_sp ?? 0) || 0;
    if (d) {
      selectedDatedCount += 1;
      if (!maxSelectedDate || d > maxSelectedDate) maxSelectedDate = d;
    }
    addRowToAccumulator(selectedAcc, row, val);

    const ch = String(row.channel_name || row.channel || 'OTHER').toUpperCase();
    if (!channelMap[ch]) channelMap[ch] = { name: ch, revenue: 0, units: 0 };
    channelMap[ch].revenue += val;
    channelMap[ch].units += 1;

    const cat = String(row.categories || row.category || 'Unknown').trim();
    if (!categoryMap[cat]) categoryMap[cat] = { name: cat, revenue: 0, units: 0 };
    categoryMap[cat].revenue += val;
    categoryMap[cat].units += 1;
  });

  // 2. Resolve reporting Reference Date cleanly (local midnight-normalized)
  let rawRef = null;
  if (referenceDate) {
    const parsedRef = referenceDate instanceof Date ? referenceDate : new Date(referenceDate);
    if (!Number.isNaN(parsedRef.getTime())) rawRef = parsedRef;
  }
  const effectiveBase = rawRef || maxSelectedDate || maxFullDate || new Date();
  const refDate = new Date(effectiveBase.getFullYear(), effectiveBase.getMonth(), effectiveBase.getDate(), 23, 59, 59, 999);
  const todayKey = dateKey(refDate);

  const yestDate = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate() - 1, 23, 59, 59, 999);
  const yestKey = dateKey(yestDate);

  const refYear = refDate.getFullYear();
  const refMonth = refDate.getMonth();
  const refDay = refDate.getDate();

  const prevMonthFirst = new Date(refYear, refMonth - 1, 1);
  const prevMonth = prevMonthFirst.getMonth();
  const prevMonthYear = prevMonthFirst.getFullYear();
  const prevMonthLastDay = new Date(prevMonthYear, prevMonth + 1, 0).getDate();
  const prevMtdCutoffDay = Math.min(refDay, prevMonthLastDay);

  const { fyStartYear, fyStart, fyLabel } = getFyBounds(refDate);

  // 3. Independent Today, Yesterday, MTD, Prior MTD, and YTD accumulators (from full non-date-filtered pool!)
  const todayAcc = createBreakdownAccumulator();
  const yestAcc = createBreakdownAccumulator();
  const mtdAcc = createBreakdownAccumulator();
  const prevMtdAcc = createBreakdownAccumulator();
  const ytdAcc = createBreakdownAccumulator();

  fullDatedRows.forEach(({ row, d, dk, val }) => {
    if (dk === todayKey) addRowToAccumulator(todayAcc, row, val);
    if (dk === yestKey) addRowToAccumulator(yestAcc, row, val);

    if (d.getFullYear() === refYear && d.getMonth() === refMonth && d.getDate() <= refDay) {
      addRowToAccumulator(mtdAcc, row, val);
    }
    if (d.getFullYear() === prevMonthYear && d.getMonth() === prevMonth && d.getDate() <= prevMtdCutoffDay) {
      addRowToAccumulator(prevMtdAcc, row, val);
    }
    if (d >= fyStart && d <= refDate) {
      addRowToAccumulator(ytdAcc, row, val);
    }
  });

  // 4. Delegated to approved FinanceMetrics for 100% KPI parity on Selected Scope
  const financeMetrics = calculateFinanceMetrics({
    salesData: selectedRows,
    returnData,
    cancellationData,
    allSalesData: selectedRows,
  });

  // 5. Equivalent-Period Year-over-Year comparison (previous FY: 1 Apr (fyStartYear-1) .. same calendar day last year)
  const hasFy25 = Array.isArray(fy25SalesData) && fy25SalesData.length > 0;
  const prevFyStart = new Date(fyStartYear - 1, 3, 1, 0, 0, 0, 0);
  const prevFyEnd = new Date(refYear - 1, refMonth, refDay, 23, 59, 59, 999);
  const prevFyLabel = `FY ${fyStartYear - 1}-${String(fyStartYear % 100).padStart(2, '0')}`;

  const yoyYtdAcc = createBreakdownAccumulator();
  const yoyMtdAcc = createBreakdownAccumulator();
  let fy25TotalRev = 0;
  let fy25TotalUnits = 0;

  if (hasFy25) {
    fy25SalesData.forEach((r) => {
      const val = parseFloat(r.priceVal ?? r.new_sp ?? 0) || 0;
      fy25TotalRev += val;
      fy25TotalUnits += 1;
      const d = toDateObj(r);
      if (d) {
        if (d >= prevFyStart && d <= prevFyEnd) {
          addRowToAccumulator(yoyYtdAcc, r, val);
        }
        if (d.getFullYear() === refYear - 1 && d.getMonth() === refMonth && d.getDate() <= refDay) {
          addRowToAccumulator(yoyMtdAcc, r, val);
        }
      }
    });
  }

  // Use equivalent-period FY25 YTD if dated rows match, otherwise fall back to full FY25 only when dates aren't present
  const fy25BaselineRev = yoyYtdAcc.units > 0 ? yoyYtdAcc.revenue : 0;
  const fy25BaselineUnits = yoyYtdAcc.units > 0 ? yoyYtdAcc.units : 0;

  const pctDelta = (curr, prev) => (prev > 0 ? Number((((curr - prev) / prev) * 100).toFixed(1)) : null);

  const currentMonthName = MONTH_NAMES[refMonth];
  const monthGoal = goals[currentMonthName] || goals.All || null;
  const targetRev = monthGoal ? Number(monthGoal.revenue) || 0 : 0;
  const targetAchievementPct = targetRev > 0 ? Number(((mtdAcc.revenue / targetRev) * 100).toFixed(1)) : 0;

  const totalSelectedRev = financeMetrics.gross.revenue;
  const marketplaceContribution = Object.values(channelMap)
    .map((c) => ({
      ...c,
      revenue: Math.round(c.revenue),
      sharePct: totalSelectedRev > 0 ? Number(((c.revenue / totalSelectedRev) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue);

  const categoryDrivers = Object.values(categoryMap)
    .map((c) => ({
      ...c,
      revenue: Math.round(c.revenue),
      sharePct: totalSelectedRev > 0 ? Number(((c.revenue / totalSelectedRev) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 8);

  // 6. Real Multi-Factor Data Confidence (never hardcoded 100%!)
  const datedRatio = fullPoolRows.length > 0 ? fullDatedRows.length / fullPoolRows.length : 0;
  const mappedCategoryRatio = fullPoolRows.length > 0 ? (fullPoolRows.length - unmappedCategoryCount) / fullPoolRows.length : 0;
  const hasReturns = Array.isArray(returnData) && returnData.length > 0;
  const hasCancellations = Array.isArray(cancellationData) && cancellationData.length > 0;
  let isFresh = false;
  if (lastSyncTime) {
    const syncDt = new Date(lastSyncTime);
    if (!Number.isNaN(syncDt.getTime())) {
      isFresh = (Date.now() - syncDt.getTime()) <= 24 * 3600 * 1000;
    }
  } else if (maxFullDate) {
    isFresh = (Date.now() - maxFullDate.getTime()) <= 48 * 3600 * 1000;
  }

  const scoreDated = Math.round(datedRatio * 25);
  const scoreCategory = Math.round(mappedCategoryRatio * 20);
  const scoreFinanceFiles = (hasReturns ? 10 : 0) + (hasCancellations ? 10 : 0);
  const scoreHistorical = hasFy25 ? 15 : 0;
  const scoreFreshness = isFresh ? 20 : 8;
  const confidenceScore = Math.min(99, scoreDated + scoreCategory + scoreFinanceFiles + scoreHistorical + scoreFreshness);
  const confidenceLevel = confidenceScore >= 85 ? 'High' : confidenceScore >= 65 ? 'Moderate' : 'Review Required';

  const confidenceChecks = [
    { label: 'Dated Sales Coverage', value: `${(datedRatio * 100).toFixed(1)}%`, passed: datedRatio >= 0.98 },
    { label: 'SKU Category Mapping', value: `${(mappedCategoryRatio * 100).toFixed(1)}%`, passed: mappedCategoryRatio >= 0.90 },
    { label: 'Return Data Loaded', value: hasReturns ? `${returnData.length.toLocaleString('en-IN')} rows` : 'None in scope', passed: hasReturns },
    { label: 'Cancellation Data Loaded', value: hasCancellations ? `${cancellationData.length.toLocaleString('en-IN')} rows` : 'None in scope', passed: hasCancellations },
    { label: 'FY25 Historical Baseline', value: hasFy25 ? `${fy25TotalUnits.toLocaleString('en-IN')} rows` : (isFy25Loading ? 'Loading...' : 'Not loaded'), passed: hasFy25 },
    { label: 'Sync Freshness (≤24h)', value: isFresh ? 'Fresh' : 'Stale / Unknown', passed: isFresh },
  ];

  // Period labels displayed below every KPI
  const todayLabel = formatDisplayDate(refDate);
  const yestLabel = formatDisplayDate(yestDate);
  const mtdStart = new Date(refYear, refMonth, 1);
  const mtdLabel = `${formatDisplayDate(mtdStart)} – ${todayLabel}`;
  const prevMtdStart = new Date(prevMonthYear, prevMonth, 1);
  const prevMtdEnd = new Date(prevMonthYear, prevMonth, prevMtdCutoffDay);
  const prevMtdLabel = `${formatDisplayDate(prevMtdStart)} – ${formatDisplayDate(prevMtdEnd)}`;
  const ytdLabel = `${formatDisplayDate(fyStart)} – ${todayLabel} (${fyLabel})`;
  const yoyPeriodLabel = `${formatDisplayDate(prevFyStart)} – ${formatDisplayDate(prevFyEnd)} (${prevFyLabel})`;
  const resolvedSelectedLabel = selectedPeriodLabel || (selectedRows.length === fullPoolRows.length ? `All Dates (${fyLabel})` : todayLabel);

  const drilldowns = {
    today: {
      title: `Today Revenue (${todayLabel})`,
      period: todayLabel,
      ...finalizeBreakdown(todayAcc),
      comparisonNote: `Comparable Yesterday (${yestLabel}): ₹${Math.round(yestAcc.revenue).toLocaleString('en-IN')} (${yestAcc.units.toLocaleString('en-IN')} units)`,
    },
    mtd: {
      title: `MTD Revenue (${mtdLabel})`,
      period: mtdLabel,
      ...finalizeBreakdown(mtdAcc),
      comparisonNote: `Prior Month MTD (${prevMtdLabel}): ₹${Math.round(prevMtdAcc.revenue).toLocaleString('en-IN')} (${prevMtdAcc.units.toLocaleString('en-IN')} units)`,
    },
    ytd: {
      title: `YTD Revenue (${ytdLabel})`,
      period: ytdLabel,
      ...finalizeBreakdown(ytdAcc),
      comparisonNote: hasFy25 && fy25BaselineRev > 0
        ? `Prior FY Equivalent (${yoyPeriodLabel}): ₹${Math.round(fy25BaselineRev).toLocaleString('en-IN')} (${fy25BaselineUnits.toLocaleString('en-IN')} units)`
        : `Financial Year started ${formatDisplayDate(fyStart)}`,
    },
    revenue: {
      title: `Selected Period Revenue (${resolvedSelectedLabel})`,
      period: resolvedSelectedLabel,
      ...finalizeBreakdown(selectedAcc),
      comparisonNote: `Validated Net Revenue: ₹${Math.round(financeMetrics.net.revenue).toLocaleString('en-IN')} (${financeMetrics.net.realizationRate.toFixed(1)}% realization after validated returns & Excel cancellations)`,
    },
    target: {
      title: `${currentMonthName} ${refYear} Target Achievement`,
      period: mtdLabel,
      ...finalizeBreakdown(mtdAcc),
      comparisonNote: `Monthly Target: ₹${Math.round(targetRev).toLocaleString('en-IN')} · Achieved MTD: ₹${Math.round(mtdAcc.revenue).toLocaleString('en-IN')} (${targetAchievementPct}%) · Remaining: ₹${Math.max(0, Math.round(targetRev - mtdAcc.revenue)).toLocaleString('en-IN')}`,
    },
    yoy: {
      title: `Year-over-Year Comparison (${fyLabel} vs ${prevFyLabel})`,
      period: `${formatDisplayDate(fyStart)} – ${todayLabel} vs ${yoyPeriodLabel}`,
      ...finalizeBreakdown(ytdAcc),
      comparisonNote: hasFy25
        ? `FY25 Equivalent YTD (${yoyPeriodLabel}): ₹${Math.round(fy25BaselineRev).toLocaleString('en-IN')} (${fy25BaselineUnits.toLocaleString('en-IN')} u) · FY25 Equiv MTD: ₹${Math.round(yoyMtdAcc.revenue).toLocaleString('en-IN')} (${yoyMtdAcc.units.toLocaleString('en-IN')} u)`
        : (isFy25Loading ? 'Loading FY25 historical records automatically in background...' : 'FY25 historical data not available for current account permissions.'),
    },
  };

  return {
    referenceDateKey: todayKey,
    referenceDateDisplay: todayLabel,
    currentMonthName,
    fyLabel,
    prevFyLabel,
    selectedPeriodLabel: resolvedSelectedLabel,
    todayVsYesterday: {
      todayRevenue: Math.round(todayAcc.revenue),
      todayUnits: todayAcc.units,
      todayLabel,
      yesterdayRevenue: Math.round(yestAcc.revenue),
      yesterdayUnits: yestAcc.units,
      yesterdayLabel: yestLabel,
      revenueDeltaPct: pctDelta(todayAcc.revenue, yestAcc.revenue),
    },
    periodComparison: {
      mtdRevenue: Math.round(mtdAcc.revenue),
      mtdUnits: mtdAcc.units,
      mtdLabel,
      prevMtdRevenue: Math.round(prevMtdAcc.revenue),
      prevMtdUnits: prevMtdAcc.units,
      prevMtdLabel,
      mtdDeltaPct: pctDelta(mtdAcc.revenue, prevMtdAcc.revenue),
      ytdRevenue: Math.round(ytdAcc.revenue),
      ytdUnits: ytdAcc.units,
      ytdLabel,
    },
    yoy: {
      available: hasFy25 && fy25BaselineRev > 0,
      hasFy25Loaded: hasFy25,
      isLoading: Boolean(isFy25Loading),
      canAccess: Boolean(canAccessFy25),
      fy25Revenue: Math.round(fy25BaselineRev),
      fy25Units: fy25BaselineUnits,
      fy25MtdRevenue: Math.round(yoyMtdAcc.revenue),
      fy25MtdUnits: yoyMtdAcc.units,
      mtdGrowthPct: hasFy25 && yoyMtdAcc.revenue > 0 ? pctDelta(mtdAcc.revenue, yoyMtdAcc.revenue) : null,
      revenueGrowthPct: hasFy25 && fy25BaselineRev > 0 ? pctDelta(ytdAcc.revenue, fy25BaselineRev) : null,
      periodLabel: yoyPeriodLabel,
    },
    revenueViews: {
      grossRevenue: Math.round(financeMetrics.gross.revenue),
      grossUnits: financeMetrics.gross.units,
      netRevenue: Math.round(financeMetrics.net.revenue),
      netUnits: financeMetrics.net.units,
      realizationRate: Number(financeMetrics.net.realizationRate.toFixed(1)),
      periodLabel: resolvedSelectedLabel,
    },
    target: {
      monthName: `${currentMonthName} ${refYear}`,
      periodLabel: mtdLabel,
      targetRevenue: Math.round(targetRev),
      achievedRevenue: Math.round(mtdAcc.revenue),
      achievementPct: targetAchievementPct,
    },
    marketplaceContribution,
    categoryDrivers,
    divisionMix: selectedAcc.divisions,
    drilldowns,
    dataConfidence: {
      level: confidenceLevel,
      scorePct: confidenceScore,
      datedCoveragePct: Number((datedRatio * 100).toFixed(1)),
      checks: confidenceChecks,
      lastRefresh: lastSyncTime || null,
    },
  };
};
