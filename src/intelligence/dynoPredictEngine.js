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

function predictNaive(historyValues) {
  return historyValues.length > 0 ? Math.max(0, historyValues[historyValues.length - 1]) : 0;
}

function predictSeasonalNaive7(historyValues) {
  const n = historyValues.length;
  if (n >= 7) return Math.max(0, historyValues[n - 7]);
  return predictNaive(historyValues);
}

function predictSma7(historyValues) {
  const n = historyValues.length;
  if (n === 0) return 0;
  const win = historyValues.slice(-Math.min(7, n));
  return Math.max(0, win.reduce((s, v) => s + v, 0) / win.length);
}

function predictWma7(historyValues) {
  const n = historyValues.length;
  if (n === 0) return 0;
  const win = historyValues.slice(-Math.min(7, n));
  let wSum = 0;
  let vSum = 0;
  win.forEach((v, i) => {
    const w = i + 1;
    wSum += w;
    vSum += v * w;
  });
  return Math.max(0, vSum / wSum);
}

function predictDampedTrend(historyValues) {
  const n = historyValues.length;
  if (n === 0) return 0;
  const last = historyValues[n - 1];
  const trendWin = historyValues.slice(-Math.min(14, n));
  const tn = trendWin.length;
  if (tn < 4) return Math.max(0, last);
  const meanX = (tn - 1) / 2;
  const meanY = trendWin.reduce((s, y) => s + y, 0) / tn;
  let num = 0, den = 0;
  trendWin.forEach((y, x) => {
    num += (x - meanX) * (y - meanY);
    den += (x - meanX) ** 2;
  });
  const slope = den > 0 ? num / den : 0;
  const dampedSlope = Math.max(-last * 0.05, Math.min(last * 0.05, slope * 0.4));
  return Math.max(0, last + dampedSlope);
}

function predictNextWmaTrend(historyValues) {
  const n = historyValues.length;
  if (n === 0) return 0;
  const wma = predictWma7(historyValues);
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

const CANDIDATE_MODELS = [
  { id: 'naive', label: 'Naive Persistence', minHistory: 1, fn: predictNaive },
  { id: 'seasonal_naive_7', label: 'Seasonal Naive (7-day)', minHistory: 14, fn: predictSeasonalNaive7 },
  { id: 'sma_7', label: 'Simple Moving Average (SMA-7)', minHistory: 4, fn: predictSma7 },
  { id: 'wma_7', label: 'Weighted Moving Average (WMA-7)', minHistory: 4, fn: predictWma7 },
  { id: 'damped_trend', label: 'Damped Linear Trend (OLS-14)', minHistory: 5, fn: predictDampedTrend },
  { id: 'wma_ols_hybrid', label: 'WMA-7 + Damped OLS-14', minHistory: 5, fn: predictNextWmaTrend },
];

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

  // Rolling-origin model selection strictly inside training split (0..trainEnd) — zero holdout leakage!
  const values = actualSeries.map((d) => d.revenue);
  const valCount = Math.max(3, Math.floor(values.length * 0.25));
  const trainEnd = values.length - valCount;
  const trainValues = values.slice(0, trainEnd);

  const eligibleModels = CANDIDATE_MODELS.filter((m) => trainValues.length >= m.minHistory);
  const cvStart = Math.max(4, Math.floor(trainValues.length * 0.5));
  const modelComparison = eligibleModels.map((m) => {
    let absErr = 0;
    let actSum = 0;
    let count = 0;
    for (let i = cvStart; i < trainValues.length; i++) {
      const slice = trainValues.slice(0, i);
      const pred = m.fn(slice);
      absErr += Math.abs(trainValues[i] - pred);
      actSum += trainValues[i];
      count += 1;
    }
    const cvMAE = count > 0 ? Math.round(absErr / count) : 0;
    const cvWAPE = actSum > 0 ? Number(((absErr / actSum) * 100).toFixed(2)) : 0;
    return { id: m.id, label: m.label, cvMAE, cvWAPE, folds: count };
  }).sort((a, b) => a.cvWAPE - b.cvWAPE || a.cvMAE - b.cvMAE);

  const winningMeta = modelComparison[0] || { id: 'naive', label: 'Naive Persistence', cvMAE: 0, cvWAPE: 0, folds: 0 };
  const winningModel = CANDIDATE_MODELS.find((m) => m.id === winningMeta.id) || CANDIDATE_MODELS[0];

  // Evaluate selected model ONCE on untouched final holdout window (trainEnd..values.length)
  let modelAbsErr = 0;
  let naiveAbsErr = 0;
  let actualValSum = 0;
  const residuals = [];

  for (let i = trainEnd; i < values.length; i++) {
    const trainSlice = values.slice(0, i); // Strictly past data only
    const actual = values[i];
    const predModel = winningModel.fn(trainSlice);
    const predNaive = predictNaive(trainSlice);
    modelAbsErr += Math.abs(actual - predModel);
    naiveAbsErr += Math.abs(actual - predNaive);
    actualValSum += actual;
    residuals.push(actual - predModel);
  }

  const modelMAE = Math.round(modelAbsErr / valCount);
  const naiveMAE = Math.round(naiveAbsErr / valCount);
  const modelWAPE = actualValSum > 0 ? Number(((modelAbsErr / actualValSum) * 100).toFixed(1)) : 0;
  const naiveWAPE = actualValSum > 0 ? Number(((naiveAbsErr / actualValSum) * 100).toFixed(1)) : 0;

  // Empirical residual standard deviation for ±1σ residual band (NOT a guaranteed confidence interval)
  const meanRes = residuals.reduce((s, r) => s + r, 0) / residuals.length;
  const variance = residuals.reduce((s, r) => s + (r - meanRes) ** 2, 0) / Math.max(1, residuals.length);
  const sigma = Math.round(Math.sqrt(variance));

  // Generate forward horizon forecast using the rolling-origin selected model
  const forecastSeries = [];
  const rolling = [...values];
  const lastDate = new Date(actualSeries[actualSeries.length - 1].date + 'T00:00:00Z');

  for (let h = 1; h <= horizonDays; h++) {
    const pred = Math.round(winningModel.fn(rolling));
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
    bandLabel: 'Empirical Residual Band (±1σ — not a guaranteed confidence interval)',
    confidenceLabel,
    selectedModel: {
      id: winningMeta.id,
      label: winningMeta.label,
      cvWAPE: winningMeta.cvWAPE,
      cvMAE: winningMeta.cvMAE,
    },
    modelComparison,
    backtest: {
      trainDays: trainEnd,
      validationDays: valCount,
      selectedModelId: winningMeta.id,
      selectedModelLabel: winningMeta.label,
      modelMAE,
      naiveMAE,
      modelWAPE,
      naiveWAPE,
      beatsNaive: modelWAPE <= naiveWAPE,
      validationMethodology: 'Rolling-origin selection strictly on training split; single untouched holdout evaluation',
    },
    actualSeries: actualSeries.slice(-14),
    forecastSeries,
    marketplaceProjections,
    categoryProjections,
    stockoutProjections,
    assumptions: [
      `Selected Model: ${winningMeta.label} (chosen via rolling-origin CV across ${modelComparison.length} lightweight candidate models on training split only).`,
      'Single untouched holdout evaluation prevents future-data leakage and holdout overfitting.',
      'Empirical residual bands (±1σ) reflect historical validation spread and are NOT guaranteed confidence intervals; external campaign shocks are not modeled.',
      'Advisory planning output only — zero automated purchasing or inventory edits.',
    ],
  };
};
