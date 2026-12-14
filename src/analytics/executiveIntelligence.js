/**
 * DYNO 2.0 — Stage 5: Executive Dashboard Intelligence Engine.
 *
 * Pure, deterministic calculations using existing verified data & approved formulas.
 * Never fabricates missing YoY or historical figures.
 */

import { calculateFinanceMetrics } from '../finance/financeMetrics.js';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const toDateObj = (row) => {
  if (!row) return null;
  const raw = row.parsedDate || row.order_date || row.date;
  if (!raw) return null;
  const d = raw instanceof Date ? raw : new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
};

const dateKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const computeExecutiveIntelligence = ({
  salesData = [],
  returnData = [],
  cancellationData = [],
  fy25SalesData = [],
  goals = {},
  referenceDate = null,
  lastSyncTime = null,
} = {}) => {
  const datedRows = [];
  let maxDate = null;

  (salesData || []).forEach((row) => {
    const d = toDateObj(row);
    const val = parseFloat(row.priceVal ?? row.new_sp ?? 0) || 0;
    if (d) {
      datedRows.push({ row, d, dk: dateKey(d), val });
      if (!maxDate || d > maxDate) maxDate = d;
    }
  });

  const refDate = referenceDate ? new Date(referenceDate) : (maxDate || new Date());
  const todayKey = dateKey(refDate);
  const yestDate = new Date(refDate.getTime() - 86400000);
  const yestKey = dateKey(yestDate);

  let todayRev = 0, todayUnits = 0;
  let yestRev = 0, yestUnits = 0;
  let mtdRev = 0, mtdUnits = 0;
  let prevMtdRev = 0, prevMtdUnits = 0;
  let ytdRev = 0, ytdUnits = 0;

  const refMonth = refDate.getMonth();
  const refYear = refDate.getFullYear();
  const refDay = refDate.getDate();
  const prevMonthDate = new Date(refYear, refMonth - 1, 1);
  const prevMonth = prevMonthDate.getMonth();
  const prevMonthYear = prevMonthDate.getFullYear();

  const channelMap = {};
  const categoryMap = {};
  const divisionMap = { APPAREL: { revenue: 0, units: 0 }, FOOTWEAR: { revenue: 0, units: 0 }, OTHER: { revenue: 0, units: 0 } };

  datedRows.forEach(({ row, d, dk, val }) => {
    if (dk === todayKey) { todayRev += val; todayUnits += 1; }
    if (dk === yestKey) { yestRev += val; yestUnits += 1; }

    if (d.getFullYear() === refYear && d.getMonth() === refMonth && d.getDate() <= refDay) {
      mtdRev += val; mtdUnits += 1;
    }
    if (d.getFullYear() === prevMonthYear && d.getMonth() === prevMonth && d.getDate() <= refDay) {
      prevMtdRev += val; prevMtdUnits += 1;
    }

    ytdRev += val;
    ytdUnits += 1;

    const ch = String(row.channel_name || row.channel || 'OTHER').toUpperCase();
    if (!channelMap[ch]) channelMap[ch] = { name: ch, revenue: 0, units: 0 };
    channelMap[ch].revenue += val;
    channelMap[ch].units += 1;

    const cat = String(row.categories || row.category || 'Unknown').trim();
    if (!categoryMap[cat]) categoryMap[cat] = { name: cat, revenue: 0, units: 0 };
    categoryMap[cat].revenue += val;
    categoryMap[cat].units += 1;

    const div = String(row.division || '').toUpperCase();
    if (div.includes('FOOTWEAR')) { divisionMap.FOOTWEAR.revenue += val; divisionMap.FOOTWEAR.units += 1; }
    else if (div.includes('APPAREL')) { divisionMap.APPAREL.revenue += val; divisionMap.APPAREL.units += 1; }
    else { divisionMap.OTHER.revenue += val; divisionMap.OTHER.units += 1; }
  });

  // Delegated to approved FinanceMetrics for 100% KPI parity
  const financeMetrics = calculateFinanceMetrics({
    salesData,
    returnData,
    cancellationData,
    allSalesData: salesData,
  });

  // YoY comparison ONLY when FY25 data is actually loaded
  const hasFy25 = Array.isArray(fy25SalesData) && fy25SalesData.length > 0;
  let yoyRev = 0;
  let yoyUnits = 0;
  if (hasFy25) {
    fy25SalesData.forEach((r) => {
      yoyRev += parseFloat(r.priceVal ?? r.new_sp ?? 0) || 0;
      yoyUnits += 1;
    });
  }

  const totalRev = financeMetrics.gross.revenue;
  const currentMonthName = MONTH_NAMES[refMonth];
  const monthGoal = goals[currentMonthName] || goals.All || null;
  const targetRev = monthGoal ? Number(monthGoal.revenue) || 0 : 0;
  const targetAchievementPct = targetRev > 0 ? Number(((mtdRev / targetRev) * 100).toFixed(1)) : 0;

  const pctDelta = (curr, prev) => (prev > 0 ? Number((((curr - prev) / prev) * 100).toFixed(1)) : null);

  const marketplaceContribution = Object.values(channelMap)
    .map((c) => ({ ...c, revenue: Math.round(c.revenue), sharePct: totalRev > 0 ? Number(((c.revenue / totalRev) * 100).toFixed(1)) : 0 }))
    .sort((a, b) => b.revenue - a.revenue);

  const categoryDrivers = Object.values(categoryMap)
    .map((c) => ({ ...c, revenue: Math.round(c.revenue), sharePct: totalRev > 0 ? Number(((c.revenue / totalRev) * 100).toFixed(1)) : 0 }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 8);

  const datedRatio = salesData.length > 0 ? datedRows.length / salesData.length : 1;
  const confidenceLevel = datedRatio >= 0.98 ? 'High' : datedRatio >= 0.85 ? 'Moderate' : 'Review Required';

  return {
    referenceDateKey: todayKey,
    currentMonthName,
    todayVsYesterday: {
      todayRevenue: Math.round(todayRev),
      todayUnits,
      yesterdayRevenue: Math.round(yestRev),
      yesterdayUnits: yestUnits,
      revenueDeltaPct: pctDelta(todayRev, yestRev),
    },
    periodComparison: {
      mtdRevenue: Math.round(mtdRev),
      mtdUnits,
      prevMtdRevenue: Math.round(prevMtdRev),
      prevMtdUnits,
      mtdDeltaPct: pctDelta(mtdRev, prevMtdRev),
      ytdRevenue: Math.round(ytdRev),
      ytdUnits,
    },
    yoy: {
      available: hasFy25,
      fy25Revenue: Math.round(yoyRev),
      fy25Units: yoyUnits,
      revenueGrowthPct: hasFy25 ? pctDelta(ytdRev, yoyRev) : null,
    },
    revenueViews: {
      grossRevenue: Math.round(financeMetrics.gross.revenue),
      grossUnits: financeMetrics.gross.units,
      netRevenue: Math.round(financeMetrics.net.revenue),
      netUnits: financeMetrics.net.units,
      realizationRate: Number(financeMetrics.net.realizationRate.toFixed(1)),
    },
    target: {
      monthName: currentMonthName,
      targetRevenue: Math.round(targetRev),
      achievedRevenue: Math.round(mtdRev),
      achievementPct: targetAchievementPct,
    },
    marketplaceContribution,
    categoryDrivers,
    divisionMix: divisionMap,
    dataConfidence: {
      level: confidenceLevel,
      datedCoveragePct: Number((datedRatio * 100).toFixed(1)),
      lastRefresh: lastSyncTime || null,
    },
  };
};
