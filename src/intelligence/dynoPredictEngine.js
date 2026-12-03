/**
 * DYNO 2.0 — Master Prompt 2, Stage 4: DYNO PREDICT Engine.
 * Tagline: Plan Ahead with Data.
 *
 * Transparent statistical forecasting & walk-forward backtesting engine:
 * - Weighted Moving Average (WMA-7) + damped linear trend (no black-box claims).
 * - Strict train/validation split preventing future-data leakage.
 * - Compares accuracy against Naive (last-day carry-forward) baseline using MAE & WAPE.
 * - Computes ±1σ prediction intervals from historical residuals.
 * - Strictly suppresses forecasts when historical coverage < 10 dated days.
 * - Zero automatic purchasing or operational data modification.
 */

import { computeMerchandisingIntelligence } from '../analytics/merchandisingIntelligence.js';

const MIN_DAYS_FOR_FORECAST = 10;

const toDate = (r) => {
  const raw = r?.parsedDate || r?.order_date || r?.date;
  if (!raw) return null;
  const d = raw instanceof Date ? raw : new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
};

const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function predictNextWmaTrend(historyValues) {
  const n = historyValues.length;
  if (n === 0) return 0;
  const window = historyValues.slice(-Math.min(7, n));
  let wSum = 0;
  let vSum = 0;
  window.forEach((v, i) => {
    const w = i + 1;
    wSum += w;
    vSum += v * w;
  });
  const wma = vSum / wSum;
  // Lightly damped OLS slope over last 14 days (prevents runaway extrapolation)
  const trendWin = historyValues.slice(-Math.min(14, n));
  const tn = trendWin.length;
  if (tn < 4) return Math.max(0, wma);
  const meanX = (tn - 1) / 2;
  const meanY = trendWin.reduce((s, y) => s + y, 0) / tn;
  let num = 0, den = 0;
  trendWin.forEach((y, x) => {
    num += (x - meanX) * (y - meanY);
    den += (x - meanX) ** 2;
  });
  const slope = den > 0 ? num / den : 0;
  const dampedSlope = Math.max(-wma * 0.05, Math.min(wma * 0.05, slope * 0.35));
  return Math.max(0, wma + dampedSlope);
}

export const computeDynoPredict = ({
  salesData = [],
  inventoryMap = {},
  liveDatesMap = {},
  goals = {},
  targetMonth = 'April',
  horizonDays = 14,
} = {}) => {
  const dailyMap = {};
  const channelRev = {};
  const categoryRev = {};

  (salesData || []).forEach((r) => {
    const d = toDate(r);
    const val = parseFloat(r.priceVal ?? r.new_sp ?? 0) || 0;
    if (d) {
      const dk = dayKey(d);
      if (!dailyMap[dk]) dailyMap[dk] = { date: dk, revenue: 0, units: 0 };
      dailyMap[dk].revenue += val;
      dailyMap[dk].units += 1;
    }
    const ch = String(r.channel_name || r.channel || 'OTHER').toUpperCase();
    channelRev[ch] = (channelRev[ch] || 0) + val;
    const cat = String(r.categories || r.category || 'Unknown').trim();
    categoryRev[cat] = (categoryRev[cat] || 0) + val;
  });

  const actualSeries = Object.values(dailyMap)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => ({ ...d, revenue: Math.round(d.revenue), type: 'actual' }));

  const merch = computeMerchandisingIntelligence({ salesData, inventoryMap, liveDatesMap, drrWindowDays: 30 });
  const stockoutProjections = merch.items
    .filter((i) => i.estStockoutDate && i.daysOfCover !== null && i.daysOfCover <= 30)
    .slice(0, 10)
    .map((i) => ({
      sku: i.sku,
      category: i.category,
      stock: i.inventory,
      drr: i.drr,
      daysOfCover: i.daysOfCover,
      estStockoutDate: i.estStockoutDate,
    }));

  // Strict insufficient-data suppression (never fabricate forecasts!)
  if (actualSeries.length < MIN_DAYS_FOR_FORECAST) {
    return {
      tagline: 'Plan Ahead with Data.',
      available: false,
      suppressedReason: `Insufficient historical coverage: ${actualSeries.length} dated day(s) found; minimum ${MIN_DAYS_FOR_FORECAST} dated days required for backtested forecasting.`,
      historicalDaysCount: actualSeries.length,
      horizonDays,
      actualSeries,
      forecastSeries: [],
      backtest: null,
      stockoutProjections,
      assumptions: [
        'Forecasts are automatically suppressed below 10 dated days to prevent unreliable projections.',
      ],
    };
  }

  // Walk-forward backtest on final 25% holdout window (strictly NO future leakage!)
  const values = actualSeries.map((d) => d.revenue);
  const valCount = Math.max(3, Math.floor(values.length * 0.25));
  const trainEnd = values.length - valCount;

  let modelAbsErr = 0;
  let naiveAbsErr = 0;
  let actualValSum = 0;
  const residuals = [];

  for (let i = trainEnd; i < values.length; i++) {
    const trainSlice = values.slice(0, i); // Strictly past data only
    const actual = values[i];
    const predModel = predictNextWmaTrend(trainSlice);
    const predNaive = trainSlice[trainSlice.length - 1];
    modelAbsErr += Math.abs(actual - predModel);
    naiveAbsErr += Math.abs(actual - predNaive);
    actualValSum += actual;
    residuals.push(actual - predModel);
  }

  const modelMAE = Math.round(modelAbsErr / valCount);
  const naiveMAE = Math.round(naiveAbsErr / valCount);
  const modelWAPE = actualValSum > 0 ? Number(((modelAbsErr / actualValSum) * 100).toFixed(1)) : 0;
  const naiveWAPE = actualValSum > 0 ? Number(((naiveAbsErr / actualValSum) * 100).toFixed(1)) : 0;

  // Residual standard deviation for ±1σ prediction interval
  const meanRes = residuals.reduce((s, r) => s + r, 0) / residuals.length;
  const variance = residuals.reduce((s, r) => s + (r - meanRes) ** 2, 0) / Math.max(1, residuals.length);
  const sigma = Math.round(Math.sqrt(variance));

  // Generate forward horizon forecast
  const forecastSeries = [];
  const rolling = [...values];
  const lastDate = new Date(actualSeries[actualSeries.length - 1].date + 'T00:00:00Z');

  for (let h = 1; h <= horizonDays; h++) {
    const pred = Math.round(predictNextWmaTrend(rolling));
    rolling.push(pred);
    const nextD = new Date(lastDate.getTime() + h * 86400000);
    forecastSeries.push({
      date: nextD.toISOString().slice(0, 10),
      forecastRevenue: pred,
      lowerBound: Math.max(0, pred - sigma),
      upperBound: pred + sigma,
      type: 'forecast',
    });
  }

  const projectedHorizonRevenue = forecastSeries.reduce((s, f) => s + f.forecastRevenue, 0);
  const totalHistRev = values.reduce((s, v) => s + v, 0);

  // Marketplace & Category projections proportional to verified historical share
  const marketplaceProjections = Object.entries(channelRev)
    .map(([ch, rev]) => ({
      channel: ch,
      sharePct: totalHistRev > 0 ? Number(((rev / totalHistRev) * 100).toFixed(1)) : 0,
      projectedRevenue: totalHistRev > 0 ? Math.round((rev / totalHistRev) * projectedHorizonRevenue) : 0,
    }))
    .sort((a, b) => b.projectedRevenue - a.projectedRevenue);

  const categoryProjections = Object.entries(categoryRev)
    .map(([cat, rev]) => ({
      category: cat,
      sharePct: totalHistRev > 0 ? Number(((rev / totalHistRev) * 100).toFixed(1)) : 0,
      projectedRevenue: totalHistRev > 0 ? Math.round((rev / totalHistRev) * projectedHorizonRevenue) : 0,
    }))
    .sort((a, b) => b.projectedRevenue - a.projectedRevenue)
    .slice(0, 6);

  const monthGoalRev = Number((goals[targetMonth] || goals.All || {}).revenue) || 0;
  const avgDailyForecast = forecastSeries.length > 0 ? projectedHorizonRevenue / forecastSeries.length : 0;
  const projected30DayRevenue = Math.round(avgDailyForecast * 30);
  const forecastTargetAchievementPct = monthGoalRev > 0 ? Number(((projected30DayRevenue / monthGoalRev) * 100).toFixed(1)) : null;

  const confidenceLabel = modelWAPE <= 15 ? 'High' : modelWAPE <= 30 ? 'Moderate' : 'Low (High Variance)';

  return {
    tagline: 'Plan Ahead with Data.',
    available: true,
    suppressedReason: null,
    historicalDaysCount: actualSeries.length,
    horizonDays,
    projectedHorizonRevenue,
    projected30DayRevenue,
    forecastTargetAchievementPct,
    sigma,
    confidenceLabel,
    backtest: {
      trainDays: trainEnd,
      validationDays: valCount,
      modelMAE,
      naiveMAE,
      modelWAPE,
      naiveWAPE,
      beatsNaive: modelWAPE <= naiveWAPE,
    },
    actualSeries: actualSeries.slice(-14),
    forecastSeries,
    marketplaceProjections,
    categoryProjections,
    stockoutProjections,
    assumptions: [
      'Model: 7-day Weighted Moving Average + lightly damped 14-day OLS linear trend.',
      'Walk-forward backtesting uses strictly past training observations (zero future-data leakage).',
      'Prediction intervals reflect ±1σ historical validation residuals; external campaign shocks are not modeled.',
      'Advisory planning output only — zero automated purchasing or inventory edits.',
    ],
  };
};
