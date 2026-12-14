/**
 * DYNO 2.0 — Performance Intelligence Decision Engine.
 *
 * Dedicated executive decision-making engine (distinct from Marketplace Analytics):
 * 1. Growth Intelligence: WoW / MoM / YoY, Marketplace Growth Ranking, Division & Category Growth, SKU Momentum
 * 2. Predictive Intelligence: 30/60/90-day Revenue & Unit Forecasts, Month-End Projection vs Target, Trajectory, Seasonality
 * 3. Risk Intelligence: Marketplace Dependency (HHI), Declining Sales, Abnormal Returns/Cancellations, Leakage, Underperformers
 * 4. Growth Opportunities: High-Potential Channels, Emerging SKUs, Underexplored High-ASP Categories, Cross-Marketplace SKU Expansion
 * 5. Automated Business Insights: Evidence-backed executive recommendations with exact supporting figures
 * 6. Marketing & Customer Readiness: Honest readiness indicators (zero fabricated ROAS/CAC/CLV metrics)
 */

import { calculateFinanceMetrics } from '../finance/financeMetrics.js';
import { normalizeChannelName } from '../sales/channelNormalization.js';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FY_MONTH_ORDER = [
  'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December', 'January', 'February', 'March',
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

const fmtShortDate = (d) => `${String(d.getDate()).padStart(2, '0')} ${SHORT_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
const pctDelta = (curr, prev) => (prev > 0 ? Number((((curr - prev) / prev) * 100).toFixed(1)) : null);
const fmtINR = (v) => `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`;

export const computePerformanceIntelligence = ({
  salesData = [],
  allSalesData = null,
  returnData = [],
  cancellationData = [],
  fy25SalesData = [],
  goals = {},
  referenceDate = null,
  selectedPeriodLabel = '',
} = {}) => {
  const selectedRows = Array.isArray(salesData) ? salesData : [];
  const fullPool = Array.isArray(allSalesData) && allSalesData.length > 0 ? allSalesData : selectedRows;
  const fy25Rows = Array.isArray(fy25SalesData) ? fy25SalesData : [];
  const returns = Array.isArray(returnData) ? returnData : [];
  const cancellations = Array.isArray(cancellationData) ? cancellationData : [];

  // 1. Resolve reporting Reference Date & calendar windows
  let maxFullDate = null;
  fullPool.forEach((r) => {
    const d = toDateObj(r);
    if (d && (!maxFullDate || d > maxFullDate)) maxFullDate = d;
  });

  let rawRef = null;
  if (referenceDate) {
    const p = referenceDate instanceof Date ? referenceDate : new Date(referenceDate);
    if (!Number.isNaN(p.getTime())) rawRef = p;
  }
  const baseRef = rawRef || maxFullDate || new Date();
  const refDate = new Date(baseRef.getFullYear(), baseRef.getMonth(), baseRef.getDate(), 23, 59, 59, 999);
  const refMs = refDate.getTime();
  const refYear = refDate.getFullYear();
  const refMonth = refDate.getMonth();
  const refDay = refDate.getDate();

  const fyStartYear = refMonth >= 3 ? refYear : refYear - 1;
  const fyStart = new Date(fyStartYear, 3, 1, 0, 0, 0, 0);
  const prevFyStart = new Date(fyStartYear - 1, 3, 1, 0, 0, 0, 0);
  const prevFyEnd = new Date(refYear - 1, refMonth, refDay, 23, 59, 59, 999);

  const prevMonthFirst = new Date(refYear, refMonth - 1, 1);
  const prevMonth = prevMonthFirst.getMonth();
  const prevMonthYear = prevMonthFirst.getFullYear();
  const prevMtdCutoff = Math.min(refDay, new Date(prevMonthYear, prevMonth + 1, 0).getDate());

  const w7Start = refMs - 7 * 86400000;
  const w14Start = refMs - 14 * 86400000;
  const w28Start = refMs - 28 * 86400000;
  const w45Start = refMs - 45 * 86400000;

  // 2. Single-pass aggregation over fullPool (non-date-filtered)
  let wowCurrRev = 0, wowCurrUnits = 0, wowPrevRev = 0, wowPrevUnits = 0;
  let mtdRev = 0, mtdUnits = 0, prevMtdRev = 0, prevMtdUnits = 0;
  let ytdRev = 0, ytdUnits = 0;
  let d14Rev = 0, d14Units = 0, d45Rev = 0, d45Units = 0;

  const dailyRevMap = {};
  const mpMtd = {}, mpPrevMtd = {}, mpWowCurr = {}, mpWowPrev = {}, mpYtd = {};
  const catMtd = {}, catPrevMtd = {}, catYtd = {};
  const divMtd = { APPAREL: { rev: 0, u: 0 }, FOOTWEAR: { rev: 0, u: 0 }, OTHER: { rev: 0, u: 0 } };
  const divPrevMtd = { APPAREL: { rev: 0, u: 0 }, FOOTWEAR: { rev: 0, u: 0 }, OTHER: { rev: 0, u: 0 } };
  const skuMomentum = {}; // sku -> { recent14Rev, recent14U, prior14Rev, prior14U, totalRev, totalU, category, channels: Set }
  const fy26Monthly = {}; // monthName -> { revenue, units }
  const allChannelsSet = new Set();

  fullPool.forEach((r) => {
    const d = toDateObj(r);
    if (!d) return;
    const ms = d.getTime();
    if (ms > refMs) return;

    const val = parseFloat(r.priceVal ?? r.new_sp ?? 0) || 0;
    const ch = normalizeChannelName(r.channel_name || r.channel || 'OTHER');
    const cat = String(r.categories || r.category || 'Unknown').trim();
    const divRaw = String(r.division || '').toUpperCase();
    const divKey = divRaw.includes('FOOTWEAR') ? 'FOOTWEAR' : divRaw.includes('APPAREL') ? 'APPAREL' : 'OTHER';
    const sku = String(r.item_color || r.itemcolor || r.sku || '').trim().toUpperCase();

    allChannelsSet.add(ch);

    // Daily map for volatility & trajectory
    if (ms > w28Start) {
      const dk = dateKey(d);
      dailyRevMap[dk] = (dailyRevMap[dk] || 0) + val;
    }

    // Trailing 14d & 45d for forecasting
    if (ms > w14Start) { d14Rev += val; d14Units += 1; }
    if (ms > w45Start) { d45Rev += val; d45Units += 1; }

    // WoW (7d vs prior 7d)
    if (ms > w7Start) {
      wowCurrRev += val; wowCurrUnits += 1;
      mpWowCurr[ch] = (mpWowCurr[ch] || 0) + val;
    } else if (ms > w14Start) {
      wowPrevRev += val; wowPrevUnits += 1;
      mpWowPrev[ch] = (mpWowPrev[ch] || 0) + val;
    }

    // SKU 14d vs prior 14d momentum & cross-marketplace footprint
    if (sku && sku !== 'UNKNOWN') {
      if (!skuMomentum[sku]) {
        skuMomentum[sku] = {
          sku,
          category: cat,
          recent14Rev: 0,
          recent14U: 0,
          prior14Rev: 0,
          prior14U: 0,
          totalRev: 0,
          totalU: 0,
          channels: {},
        };
      }
      const sm = skuMomentum[sku];
      if (sm.category === 'Unknown' && cat !== 'Unknown') sm.category = cat;
      sm.totalRev += val;
      sm.totalU += 1;
      sm.channels[ch] = (sm.channels[ch] || 0) + val;
      if (ms > w14Start) { sm.recent14Rev += val; sm.recent14U += 1; }
      else if (ms > w28Start) { sm.prior14Rev += val; sm.prior14U += 1; }
    }

    // MTD vs Prior MTD
    if (d.getFullYear() === refYear && d.getMonth() === refMonth && d.getDate() <= refDay) {
      mtdRev += val; mtdUnits += 1;
      mpMtd[ch] = (mpMtd[ch] || 0) + val;
      catMtd[cat] = (catMtd[cat] || 0) + val;
      divMtd[divKey].rev += val; divMtd[divKey].u += 1;
    }
    if (d.getFullYear() === prevMonthYear && d.getMonth() === prevMonth && d.getDate() <= prevMtdCutoff) {
      prevMtdRev += val; prevMtdUnits += 1;
      mpPrevMtd[ch] = (mpPrevMtd[ch] || 0) + val;
      catPrevMtd[cat] = (catPrevMtd[cat] || 0) + val;
      divPrevMtd[divKey].rev += val; divPrevMtd[divKey].u += 1;
    }

    // YTD & Monthly Series
    if (d >= fyStart && d <= refDate) {
      ytdRev += val; ytdUnits += 1;
      mpYtd[ch] = (mpYtd[ch] || 0) + val;
      catYtd[cat] = (catYtd[cat] || 0) + val;
      const mName = r.monthName || MONTH_NAMES[d.getMonth()];
      if (!fy26Monthly[mName]) fy26Monthly[mName] = { revenue: 0, units: 0 };
      fy26Monthly[mName].revenue += val;
      fy26Monthly[mName].units += 1;
    }
  });

  // 3. FY25 historical aggregation (YoY + Seasonality)
  let fy25YtdRev = 0, fy25YtdUnits = 0;
  const mpFy25Ytd = {};
  const catFy25Ytd = {};
  const fy25Monthly = {};

  fy25Rows.forEach((r) => {
    const d = toDateObj(r);
    const val = parseFloat(r.priceVal ?? r.new_sp ?? 0) || 0;
    const ch = normalizeChannelName(r.channel_name || r.channel || 'OTHER');
    const cat = String(r.categories || r.category || 'Unknown').trim();
    if (d && d >= prevFyStart && d <= prevFyEnd) {
      fy25YtdRev += val; fy25YtdUnits += 1;
      mpFy25Ytd[ch] = (mpFy25Ytd[ch] || 0) + val;
      catFy25Ytd[cat] = (catFy25Ytd[cat] || 0) + val;
    }
    const mName = r.monthName || (d ? MONTH_NAMES[d.getMonth()] : null);
    if (mName) {
      if (!fy25Monthly[mName]) fy25Monthly[mName] = { revenue: 0, units: 0 };
      fy25Monthly[mName].revenue += val;
      fy25Monthly[mName].units += 1;
    }
  });

  // 4. Selected-Scope Aggregation (strictly respects Today / Month / Custom Range filters!)
  let selRev = 0, selUnits = 0;
  const selMpMap = {};
  const selCatMap = {};
  selectedRows.forEach((r) => {
    const val = parseFloat(r.priceVal ?? r.new_sp ?? 0) || 0;
    selRev += val; selUnits += 1;
    const ch = normalizeChannelName(r.channel_name || r.channel || 'OTHER');
    const cat = String(r.categories || r.category || 'Unknown').trim();
    if (!selMpMap[ch]) selMpMap[ch] = { name: ch, revenue: 0, units: 0 };
    selMpMap[ch].revenue += val; selMpMap[ch].units += 1;
    if (!selCatMap[cat]) selCatMap[cat] = { name: cat, revenue: 0, units: 0 };
    selCatMap[cat].revenue += val; selCatMap[cat].units += 1;
  });

  // 5. Finance / Leakage / Return Risk (strictly delegated to validated calculateFinanceMetrics)
  const fin = calculateFinanceMetrics({
    salesData: selectedRows,
    returnData: returns,
    cancellationData: cancellations,
    allSalesData: selectedRows,
  });

  const mpReturnUnits = {};
  const catReturnUnits = {};
  returns.forEach((r) => {
    const qty = parseFloat(r.return_qty) || 1;
    const ch = normalizeChannelName(r.channel_name || r.channel || 'OTHER');
    const cat = String(r.categories || r.category || 'Unknown').trim();
    mpReturnUnits[ch] = (mpReturnUnits[ch] || 0) + qty;
    catReturnUnits[cat] = (catReturnUnits[cat] || 0) + qty;
  });

  // =========================================================================
  // PILLAR 1: GROWTH INTELLIGENCE
  // =========================================================================
  const wowGrowthPct = pctDelta(wowCurrRev, wowPrevRev);
  const momGrowthPct = pctDelta(mtdRev, prevMtdRev);
  const yoyGrowthPct = fy25YtdRev > 0 ? pctDelta(ytdRev, fy25YtdRev) : null;

  const marketplaceRanking = Object.values(selMpMap)
    .map((m) => {
      const sharePct = selRev > 0 ? Number(((m.revenue / selRev) * 100).toFixed(1)) : 0;
      const asp = m.units > 0 ? Math.round(m.revenue / m.units) : 0;
      const mWow = pctDelta(mpWowCurr[m.name] || 0, mpWowPrev[m.name] || 0);
      const mMom = pctDelta(mpMtd[m.name] || 0, mpPrevMtd[m.name] || 0);
      const mYoy = fy25YtdRev > 0 ? pctDelta(mpYtd[m.name] || 0, mpFy25Ytd[m.name] || 0) : null;
      const retU = Math.round(mpReturnUnits[m.name] || 0);
      const retPct = m.units > 0 ? Number(((retU / m.units) * 100).toFixed(1)) : 0;
      // Composite momentum score (purely weighted from actual growth & share)
      const momentumScore = Number(
        ((mMom ?? 0) * 0.5 + (mWow ?? 0) * 0.3 + Math.min(100, mYoy ?? 0) * 0.2 + sharePct * 0.25).toFixed(1)
      );
      let trajectory = 'Steady';
      if ((mMom !== null && mMom >= 10) || (mWow !== null && mWow >= 15)) trajectory = 'Accelerating';
      else if ((mMom !== null && mMom <= -10) || (mWow !== null && mWow <= -15)) trajectory = 'Declining';
      return {
        name: m.name,
        revenue: Math.round(m.revenue),
        units: m.units,
        sharePct,
        asp,
        wowGrowthPct: mWow,
        momGrowthPct: mMom,
        yoyGrowthPct: mYoy,
        returnRatePct: retPct,
        momentumScore,
        trajectory,
      };
    })
    .sort((a, b) => b.momentumScore - a.momentumScore)
    .map((m, idx) => ({ ...m, rank: idx + 1 }));

  const divisionGrowth = ['APPAREL', 'FOOTWEAR', 'OTHER']
    .filter((k) => divMtd[k].u > 0 || divPrevMtd[k].u > 0)
    .map((k) => ({
      division: k,
      mtdRevenue: Math.round(divMtd[k].rev),
      mtdUnits: divMtd[k].u,
      prevMtdRevenue: Math.round(divPrevMtd[k].rev),
      momGrowthPct: pctDelta(divMtd[k].rev, divPrevMtd[k].rev),
      sharePct: mtdRev > 0 ? Number(((divMtd[k].rev / mtdRev) * 100).toFixed(1)) : 0,
    }));

  const categoryAnalysis = Object.values(selCatMap)
    .filter((c) => c.name !== 'Unknown')
    .map((c) => {
      const sharePct = selRev > 0 ? Number(((c.revenue / selRev) * 100).toFixed(1)) : 0;
      const asp = c.units > 0 ? Math.round(c.revenue / c.units) : 0;
      const cMom = pctDelta(catMtd[c.name] || 0, catPrevMtd[c.name] || 0);
      const cYoy = fy25YtdRev > 0 ? pctDelta(catYtd[c.name] || 0, catFy25Ytd[c.name] || 0) : null;
      const retPct = c.units > 0 ? Number((((catReturnUnits[c.name] || 0) / c.units) * 100).toFixed(1)) : 0;
      return {
        name: c.name,
        revenue: Math.round(c.revenue),
        units: c.units,
        sharePct,
        asp,
        momGrowthPct: cMom,
        yoyGrowthPct: cYoy,
        returnRatePct: retPct,
      };
    })
    .sort((a, b) => b.revenue - a.revenue);

  const skuList = Object.values(skuMomentum).map((s) => {
    const deltaUnits = s.recent14U - s.prior14U;
    const deltaRev = Math.round(s.recent14Rev - s.prior14Rev);
    const growthPct = pctDelta(s.recent14Rev, s.prior14Rev);
    const channelEntries = Object.entries(s.channels).sort((a, b) => b[1] - a[1]);
    return {
      sku: s.sku,
      category: s.category,
      recent14Rev: Math.round(s.recent14Rev),
      recent14Units: s.recent14U,
      prior14Rev: Math.round(s.prior14Rev),
      prior14Units: s.prior14U,
      deltaUnits,
      deltaRev,
      growthPct,
      totalRev: Math.round(s.totalRev),
      totalUnits: s.totalU,
      channelCount: channelEntries.length,
      primaryChannel: channelEntries[0]?.[0] || 'OTHER',
    };
  });

  const growingProducts = skuList
    .filter((s) => s.deltaUnits > 0 && s.recent14Units >= 3)
    .sort((a, b) => b.deltaRev - a.deltaRev)
    .slice(0, 6);

  const decliningProducts = skuList
    .filter((s) => s.deltaUnits < 0 && s.prior14Units >= 3)
    .sort((a, b) => a.deltaRev - b.deltaRev)
    .slice(0, 6);

  // =========================================================================
  // PILLAR 2: PREDICTIVE INTELLIGENCE (Clearly Marked Model Projections)
  // =========================================================================
  const pace14Rev = d14Rev / 14;
  const pace45Rev = d45Rev / 45;
  const weightedDailyRev = d14Rev > 0 && d45Rev > 0 ? pace14Rev * 0.65 + pace45Rev * 0.35 : (pace14Rev || pace45Rev || 0);

  const pace14Units = d14Units / 14;
  const pace45Units = d45Units / 45;
  const weightedDailyUnits = d14Units > 0 && d45Units > 0 ? pace14Units * 0.65 + pace45Units * 0.35 : (pace14Units || pace45Units || 0);

  // Daily volatility (CV) from trailing 28d for honest confidence interval (clamped 8%..25%)
  const dailyVals = Object.values(dailyRevMap);
  const dailyMean = dailyVals.length > 0 ? dailyVals.reduce((a, b) => a + b, 0) / dailyVals.length : 0;
  const dailyStd = dailyVals.length > 2
    ? Math.sqrt(dailyVals.reduce((a, v) => a + Math.pow(v - dailyMean, 2), 0) / dailyVals.length)
    : 0;
  const bandPct = dailyMean > 0 ? Math.max(0.08, Math.min(0.25, (dailyStd / dailyMean) * 0.35)) : 0.15;

  // Seasonal index by month from FY25 + FY26 completed months
  const monthSampleTotals = {};
  const monthSampleCounts = {};
  const addSeasonSample = (mName, rev) => {
    if (rev <= 0) return;
    monthSampleTotals[mName] = (monthSampleTotals[mName] || 0) + rev;
    monthSampleCounts[mName] = (monthSampleCounts[mName] || 0) + 1;
  };
  Object.entries(fy25Monthly).forEach(([m, v]) => addSeasonSample(m, v.revenue));
  Object.entries(fy26Monthly).forEach(([m, v]) => {
    if (m !== MONTH_NAMES[refMonth]) addSeasonSample(m, v.revenue);
  });
  const monthAvgs = {};
  Object.keys(monthSampleTotals).forEach((m) => {
    monthAvgs[m] = monthSampleTotals[m] / monthSampleCounts[m];
  });
  const avgVals = Object.values(monthAvgs);
  const overallMonthAvg = avgVals.length > 0 ? avgVals.reduce((a, b) => a + b, 0) / avgVals.length : 0;

  const seasonalDemand = FY_MONTH_ORDER.map((m) => {
    const idx = overallMonthAvg > 0 && monthAvgs[m] ? Number((monthAvgs[m] / overallMonthAvg).toFixed(2)) : 1.0;
    return {
      month: m.slice(0, 3),
      fullMonth: m,
      seasonalIndex: idx,
      label: idx >= 1.15 ? 'Peak Demand' : idx <= 0.85 ? 'Off-Peak' : 'Normal',
      historicalAvg: monthAvgs[m] ? Math.round(monthAvgs[m]) : null,
    };
  });
  const seasonalByMonth = Object.fromEntries(seasonalDemand.map((s) => [s.fullMonth, s.seasonalIndex]));

  const buildHorizonForecast = (days) => {
    // Average seasonal factor across the upcoming horizon months
    let factorSum = 0;
    for (let i = 1; i <= days; i += 10) {
      const dt = new Date(refMs + i * 86400000);
      factorSum += seasonalByMonth[MONTH_NAMES[dt.getMonth()]] || 1.0;
    }
    const samples = Math.ceil(days / 10);
    const avgFactor = Math.max(0.75, Math.min(1.35, factorSum / Math.max(1, samples)));
    const rev = Math.round(weightedDailyRev * days * avgFactor);
    const units = Math.round(weightedDailyUnits * days * avgFactor);
    return {
      days,
      projectedRevenue: rev,
      expectedUnits: units,
      lowRevenue: Math.round(rev * (1 - bandPct)),
      highRevenue: Math.round(rev * (1 + bandPct)),
      seasonalFactor: Number(avgFactor.toFixed(2)),
    };
  };

  const forecast30d = buildHorizonForecast(30);
  const forecast60d = buildHorizonForecast(60);
  const forecast90d = buildHorizonForecast(90);

  // Month-End Projection vs Target
  const daysInRefMonth = new Date(refYear, refMonth + 1, 0).getDate();
  const remainingDays = Math.max(0, daysInRefMonth - refDay);
  const monthEndProjectedRev = Math.round(mtdRev + remainingDays * weightedDailyRev);
  const monthEndProjectedUnits = Math.round(mtdUnits + remainingDays * weightedDailyUnits);
  const currentMonthName = MONTH_NAMES[refMonth];
  const monthTargetRev = Number(goals?.[currentMonthName]?.revenue || 0);
  const projectedTargetAchievementPct = monthTargetRev > 0 ? Number(((monthEndProjectedRev / monthTargetRev) * 100).toFixed(1)) : null;
  const projectedVarianceINR = monthTargetRev > 0 ? monthEndProjectedRev - monthTargetRev : null;

  // Trajectory status
  const paceDeltaPct = pctDelta(pace14Rev, pace45Rev);
  const trajectoryStatus =
    paceDeltaPct === null ? 'Insufficient History' : paceDeltaPct >= 5 ? 'Accelerating' : paceDeltaPct <= -5 ? 'Decelerating' : 'Steady';

  // Forecast Chart Series: Historical Actual Monthly Revenue -> Projected Next 3 Months
  const forecastChartSeries = [];
  FY_MONTH_ORDER.forEach((m) => {
    if (fy26Monthly[m] && fy26Monthly[m].revenue > 0) {
      const isCurrentMonth = m === currentMonthName;
      forecastChartSeries.push({
        label: isCurrentMonth ? `${m.slice(0, 3)} (MTD)` : m.slice(0, 3),
        actualRevenue: Math.round(fy26Monthly[m].revenue),
        forecastRevenue: isCurrentMonth ? monthEndProjectedRev : null,
        isForecast: false,
      });
    }
  });
  for (let offset = 1; offset <= 3; offset += 1) {
    const fDt = new Date(refYear, refMonth + offset, 1);
    const fMonthName = MONTH_NAMES[fDt.getMonth()];
    const fDays = new Date(fDt.getFullYear(), fDt.getMonth() + 1, 0).getDate();
    const sFactor = Math.max(0.75, Math.min(1.35, seasonalByMonth[fMonthName] || 1.0));
    forecastChartSeries.push({
      label: `${fMonthName.slice(0, 3)} (Est)`,
      actualRevenue: null,
      forecastRevenue: Math.round(weightedDailyRev * fDays * sFactor),
      isForecast: true,
    });
  }

  // =========================================================================
  // PILLAR 3: RISK INTELLIGENCE
  // =========================================================================
  const byRevDesc = [...marketplaceRanking].sort((a, b) => b.revenue - a.revenue);
  const top1Share = byRevDesc[0]?.sharePct || 0;
  const top2Share = Number(((byRevDesc[0]?.sharePct || 0) + (byRevDesc[1]?.sharePct || 0)).toFixed(1));
  const hhi = Math.round(byRevDesc.reduce((acc, m) => acc + Math.pow(m.sharePct, 2), 0));
  const dependencyRiskLevel = top1Share >= 50 || hhi >= 3000 ? 'High' : top1Share >= 35 || hhi >= 2200 ? 'Moderate' : 'Healthy';

  const decliningChannels = marketplaceRanking.filter(
    (m) => (m.momGrowthPct !== null && m.momGrowthPct <= -10) || (m.wowGrowthPct !== null && m.wowGrowthPct <= -15)
  );

  const portfolioReturnPct = fin.gross.units > 0 ? Number(((fin.returns.units / fin.gross.units) * 100).toFixed(1)) : 0;
  const portfolioCancPct = fin.gross.units > 0 ? Number(((fin.cancellations.units / fin.gross.units) * 100).toFixed(1)) : 0;
  const abnormalReturnChannels = marketplaceRanking.filter(
    (m) => m.units >= 10 && (m.returnRatePct >= 25 || m.returnRatePct >= portfolioReturnPct + 5)
  );

  const totalLeakageRevenue = Math.round((fin.returns.revenue || 0) + (fin.cancellations.revenue || 0));
  const totalLeakagePct = fin.gross.revenue > 0 ? Number(((totalLeakageRevenue / fin.gross.revenue) * 100).toFixed(1)) : 0;

  const underperformingCategories = categoryAnalysis
    .filter((c) => (c.momGrowthPct !== null && c.momGrowthPct <= -10) || c.returnRatePct >= 25)
    .slice(0, 6);

  // =========================================================================
  // PILLAR 4: GROWTH OPPORTUNITIES
  // =========================================================================
  const highPotentialMarketplaces = marketplaceRanking
    .filter((m) => ((m.momGrowthPct !== null && m.momGrowthPct > 0) || (m.yoyGrowthPct !== null && m.yoyGrowthPct > 15)) && m.sharePct < 40)
    .slice(0, 5);

  const overallAsp = selUnits > 0 ? Math.round(selRev / selUnits) : 0;
  const underexploredCategories = categoryAnalysis
    .filter((c) => c.sharePct < 10 && c.asp >= overallAsp && (c.momGrowthPct === null || c.momGrowthPct >= 0))
    .sort((a, b) => b.asp - a.asp)
    .slice(0, 5);

  // Cross-marketplace SKU expansion: top-selling SKUs currently active on only 1 marketplace
  const crossMarketplaceSkus = skuList
    .filter((s) => s.channelCount === 1 && s.totalUnits >= 15)
    .sort((a, b) => b.totalRev - a.totalRev)
    .slice(0, 6)
    .map((s) => ({
      ...s,
      opportunityNote: `Sold ${s.totalUnits} units (${fmtINR(s.totalRev)}) exclusively on ${s.primaryChannel}. Candidate for cross-listing on other active marketplaces.`,
    }));

  // =========================================================================
  // PILLAR 5: AUTOMATED BUSINESS INSIGHTS (Strictly Data-Backed)
  // =========================================================================
  const automatedInsights = [];

  if (momGrowthPct !== null) {
    automatedInsights.push({
      severity: momGrowthPct >= 0 ? 'positive' : 'warning',
      category: 'Growth Momentum',
      headline: momGrowthPct >= 0
        ? `MTD Revenue Accelerating (+${momGrowthPct}% vs Prior Month)`
        : `MTD Revenue Trailing Prior Month (${momGrowthPct}% MoM)`,
      figures: `MTD ${fmtINR(mtdRev)} vs Prior MTD ${fmtINR(prevMtdRev)} (${mtdRev >= prevMtdRev ? '+' : '−'}${fmtINR(Math.abs(mtdRev - prevMtdRev))})`,
      factors: decliningChannels.length > 0
        ? `Primary drag from ${decliningChannels.slice(0, 2).map((c) => `${c.name} (${c.momGrowthPct}% MoM)`).join(', ')}.`
        : `Broad-based channel performance across ${marketplaceRanking.length} active marketplaces.`,
      recommendation: momGrowthPct >= 0
        ? 'Protect stock cover on top-velocity SKUs and maintain current merchandising mix.'
        : `Focus immediate pricing, visibility, and stockout audits on ${decliningChannels[0]?.name || 'lagging channels'} to recover ${fmtINR(Math.abs(mtdRev - prevMtdRev))}.`,
    });
  }

  if (monthTargetRev > 0) {
    automatedInsights.push({
      severity: projectedTargetAchievementPct >= 95 ? 'positive' : 'warning',
      category: 'Month-End Forecast',
      headline: `${currentMonthName} Projected to Close at ${fmtINR(monthEndProjectedRev)} (${projectedTargetAchievementPct}% of Target)`,
      figures: `Weighted Run Rate: ${fmtINR(weightedDailyRev)}/day · ${remainingDays} days remaining · Target: ${fmtINR(monthTargetRev)}`,
      factors: `Trajectory is ${trajectoryStatus} (14d pace ${fmtINR(pace14Rev)}/day vs 45d pace ${fmtINR(pace45Rev)}/day).`,
      recommendation: projectedVarianceINR >= 0
        ? `On track to beat ${currentMonthName} target by ${fmtINR(projectedVarianceINR)}.`
        : `Need ${fmtINR(Math.max(0, (monthTargetRev - mtdRev) / Math.max(1, remainingDays)))}/day over remaining ${remainingDays} days to close the ${fmtINR(Math.abs(projectedVarianceINR))} gap.`,
    });
  }

  if (dependencyRiskLevel !== 'Healthy' && byRevDesc[0]) {
    automatedInsights.push({
      severity: dependencyRiskLevel === 'High' ? 'critical' : 'warning',
      category: 'Channel Concentration Risk',
      headline: `${dependencyRiskLevel} Dependency on ${byRevDesc[0].name} (${top1Share}% of Revenue)`,
      figures: `Top-1 Share: ${top1Share}% · Top-2 Share: ${top2Share}% · Concentration HHI: ${hhi}`,
      factors: `${byRevDesc[0].name} generates ${fmtINR(byRevDesc[0].revenue)} out of ${fmtINR(selRev)} in the selected scope.`,
      recommendation: highPotentialMarketplaces[0]
        ? `Diversify growth by scaling ${highPotentialMarketplaces[0].name} (${highPotentialMarketplaces[0].sharePct}% share) and cross-listing ${crossMarketplaceSkus.length} single-channel bestsellers.`
        : 'Expand assortment breadth across secondary marketplaces to reduce single-channel exposure.',
    });
  }

  if (totalLeakageRevenue > 0) {
    automatedInsights.push({
      severity: totalLeakagePct >= 25 ? 'critical' : 'warning',
      category: 'Revenue Leakage',
      headline: `${totalLeakagePct}% Gross-to-Net Revenue Leakage (${fmtINR(totalLeakageRevenue)})`,
      figures: `Returns: ${fmtINR(fin.returns.revenue)} (${portfolioReturnPct}%) · Cancellations: ${fmtINR(fin.cancellations.revenue)} (${portfolioCancPct}%) · Net Realization: ${fin.net.realizationRate.toFixed(1)}%`,
      factors: abnormalReturnChannels.length > 0
        ? `Elevated return rates flagged on ${abnormalReturnChannels.slice(0, 2).map((c) => `${c.name} (${c.returnRatePct}%)`).join(', ')}.`
        : 'Return rates are aligned with portfolio average.',
      recommendation: `Reducing return leakage by 2 percentage points would recover ~${fmtINR(fin.gross.revenue * 0.02)} in net realization.`,
    });
  }

  if (crossMarketplaceSkus.length > 0) {
    const topSingle = crossMarketplaceSkus[0];
    automatedInsights.push({
      severity: 'opportunity',
      category: 'Assortment Expansion',
      headline: `${crossMarketplaceSkus.length} Proven Bestsellers Sold Exclusively on 1 Marketplace`,
      figures: `Top candidate: ${topSingle.sku} (${topSingle.totalUnits} units / ${fmtINR(topSingle.totalRev)} on ${topSingle.primaryChannel} only)`,
      factors: 'High-converting SKUs already proven on one channel have zero recorded sales on other active marketplaces.',
      recommendation: `Cross-list top single-channel SKUs (${crossMarketplaceSkus.slice(0, 3).map((s) => s.sku).join(', ')}) onto complementary channels.`,
    });
  }

  // Pillar 6: Privacy-safe Customer & Ad Integration check
  let rowsWithCid = 0;
  const cidCounts = {};
  selectedRows.forEach((r) => {
    const cid = r.customer_id || r.customerId || r.customer_hash;
    if (cid) {
      rowsWithCid += 1;
      cidCounts[String(cid)] = (cidCounts[String(cid)] || 0) + 1;
    }
  });
  const uniqueCustomers = Object.keys(cidCounts).length;
  const repeatCustomers = Object.values(cidCounts).filter((c) => c > 1).length;
  const hasCustomerData = rowsWithCid >= 10 && uniqueCustomers > 0;

  return {
    referenceDateDisplay: fmtShortDate(refDate),
    selectedPeriodLabel: selectedPeriodLabel || fmtShortDate(refDate),
    growth: {
      wowGrowthPct,
      wowCurrRev: Math.round(wowCurrRev),
      wowPrevRev: Math.round(wowPrevRev),
      momGrowthPct,
      mtdRev: Math.round(mtdRev),
      prevMtdRev: Math.round(prevMtdRev),
      yoyGrowthPct,
      ytdRev: Math.round(ytdRev),
      fy25YtdRev: Math.round(fy25YtdRev),
      marketplaceRanking,
      divisionGrowth,
      categoryAnalysis: categoryAnalysis.slice(0, 10),
      growingProducts,
      decliningProducts,
    },
    predictive: {
      weightedDailyRev: Math.round(weightedDailyRev),
      weightedDailyUnits: Math.round(weightedDailyUnits),
      confidenceBandPct: Math.round(bandPct * 100),
      trajectoryStatus,
      paceDeltaPct,
      forecast30d,
      forecast60d,
      forecast90d,
      monthEnd: {
        monthName: currentMonthName,
        mtdRev: Math.round(mtdRev),
        projectedRevenue: monthEndProjectedRev,
        projectedUnits: monthEndProjectedUnits,
        remainingDays,
        targetRevenue: Math.round(monthTargetRev),
        projectedTargetAchievementPct,
        projectedVarianceINR,
      },
      forecastChartSeries,
      seasonalDemand,
    },
    risks: {
      dependencyRiskLevel,
      topChannelName: byRevDesc[0]?.name || 'N/A',
      top1Share,
      top2Share,
      hhi,
      decliningChannels,
      abnormalReturnChannels,
      portfolioReturnPct,
      portfolioCancPct,
      leakage: {
        grossRevenue: Math.round(fin.gross.revenue),
        returnRevenue: Math.round(fin.returns.revenue),
        cancellationRevenue: Math.round(fin.cancellations.revenue),
        netRevenue: Math.round(fin.net.revenue),
        realizationRate: Number(fin.net.realizationRate.toFixed(1)),
        totalLeakageRevenue,
        totalLeakagePct,
      },
      underperformingCategories,
      decliningProducts,
    },
    opportunities: {
      highPotentialMarketplaces,
      emergingProducts: growingProducts,
      underexploredCategories,
      crossMarketplaceSkus,
    },
    automatedInsights,
    marketingReadiness: {
      adApisConnected: false,
      adNote: 'Connect Meta Marketing API, Google Ads API & Marketplace Ads APIs to unlock live ROAS, CAC & creative attribution.',
      customerDataAvailable: hasCustomerData,
      uniqueCustomers: hasCustomerData ? uniqueCustomers : null,
      repeatRatePct: hasCustomerData ? Number(((repeatCustomers / uniqueCustomers) * 100).toFixed(1)) : null,
      customerNote: 'Add anonymized customer_id / SHA-256 hash to Shopify & Uniware exports to unlock repeat cohorts & CLV.',
    },
  };
};
