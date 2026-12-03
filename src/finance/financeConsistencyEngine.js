/**
 * Dyno Dashboard — DYNO 2.0 Phase 2A.4 Finance Consistency, Filter Isolation,
 * Mathematically Consistent All-Channels Blending & Multi-Month Rule Engine.
 *
 * IMPORTANT:
 * - All proposed methodologies in this module are strictly COMPARISON / PREVIEW ONLY
 *   and remain DISABLED by default (DYNO_V2_FINANCE_FILTER_ISOLATION=0,
 *   DYNO_V2_FINANCE_BLENDED_V2=0, DYNO_V2_FINANCE_MULTIMONTH_V2=0).
 * - Existing approved Finance metrics and UI figures are NEVER modified without
 *   explicit business approval.
 */

import { calculateFinanceMetrics } from './financeMetrics.js';
import {
  FINANCE_CHANNEL_RULES,
  normalizeFinanceChannelKey,
  normalizeFinanceMonthKey,
  calculateChannelTiles,
} from './financeRulesStorage.js';
import { normalizeChannelName } from '../sales/channelNormalization.js';

const KNOWN_CHANNELS = [
  'MYNTRA',
  'MYNTRA_SJIT',
  'MYNTRA_MNOW',
  'FLIPKART',
  'FIRSTCRY',
  'AMAZON',
  'AJIO',
  'D2C',
  'NYKAA',
];

const isFilterActive = (val, allTokens = ['All', 'All Months', 'All Channels', 'All Dates', 'All Divisions', 'All Categories', 'All Genders']) => {
  if (!val) return false;
  if (Array.isArray(val)) {
    return val.length > 0 && !val.some(v => allTokens.includes(String(v)));
  }
  return !allTokens.includes(String(val));
};

// =============================================================================
// TASK 4: FINANCE FILTER CONSISTENCY & ISOLATED FILTER CONTEXT
// =============================================================================

/**
 * Inspects all 8 dashboard filters, detects hidden filters inherited from other
 * sections that narrow Sales & Returns without equivalently filtering Cancellations,
 * and computes a Before-vs-After comparison using the exact same source datasets.
 *
 * Never allocates cancellation values to categories, genders, divisions, or SKUs
 * without reliable source-level mappings.
 */
export const analyzeFinanceFilterContext = ({
  allSalesData = [],
  allReturnData = [],
  allCancellationData = [],
  filteredSalesData = [],
  filteredReturnData = [],
  filteredCancellationData = [],
  filters = {},
} = {}) => {
  const {
    selectedFY = '2026',
    selectedMonth = [],
    selectedDate = [],
    startDate = '',
    endDate = '',
    selectedChannels = [],
    selectedDivision = [],
    selectedCategories = [],
    selectedGenders = [],
  } = filters;

  const activeFilters = [
    { key: 'fy', label: 'Financial Year', value: selectedFY, visibleInFinance: true, affectsSales: true, affectsReturns: true, affectsCancellations: true, active: isFilterActive(selectedFY) },
    { key: 'month', label: 'Month', value: selectedMonth, visibleInFinance: true, affectsSales: true, affectsReturns: true, affectsCancellations: true, active: isFilterActive(selectedMonth) },
    { key: 'channel', label: 'Channel', value: selectedChannels, visibleInFinance: true, affectsSales: true, affectsReturns: true, affectsCancellations: true, active: isFilterActive(selectedChannels) },
    { key: 'date', label: 'Specific Date', value: selectedDate, visibleInFinance: false, affectsSales: true, affectsReturns: true, affectsCancellations: false, active: isFilterActive(selectedDate) },
    { key: 'dateRange', label: 'Date Range', value: startDate || endDate ? `${startDate || '...'} to ${endDate || '...'}` : '', visibleInFinance: false, affectsSales: true, affectsReturns: true, affectsCancellations: false, active: Boolean(startDate || endDate) },
    { key: 'division', label: 'Division', value: selectedDivision, visibleInFinance: false, affectsSales: true, affectsReturns: true, affectsCancellations: false, active: isFilterActive(selectedDivision) },
    { key: 'category', label: 'Category', value: selectedCategories, visibleInFinance: false, affectsSales: true, affectsReturns: true, affectsCancellations: false, active: isFilterActive(selectedCategories) },
    { key: 'gender', label: 'Gender', value: selectedGenders, visibleInFinance: false, affectsSales: true, affectsReturns: true, affectsCancellations: false, active: isFilterActive(selectedGenders) },
  ];

  const hiddenInheritedFilters = activeFilters.filter(f => f.active && !f.visibleInFinance);
  const hasFilterMismatch = hiddenInheritedFilters.length > 0;

  // Determine which cancellation dimensions are reliably populated in source rows
  const cancRows = allCancellationData || [];
  const totalCanc = cancRows.length;
  const reliableDimensionSupport = {
    fy: true,
    month: true,
    channel: true,
    date: totalCanc > 0 && cancRows.every(r => Boolean(r.parsedDate || r.cancellation_date)),
    division: false, // Never allocate cancellations to divisions without verified source-level mapping
    category: false, // Never allocate cancellations to categories without verified source-level mapping
    gender: false,   // Never allocate cancellations to genders without verified source-level mapping
    sku: false,      // Never allocate cancellations to SKUs without verified source-level mapping
  };

  // Build Proposed Isolated Finance Filter Context (FY + Month + Channel ONLY across Sales, Returns & Cancellations)
  const selMonthsLower = (Array.isArray(selectedMonth) ? selectedMonth : [selectedMonth])
    .filter(Boolean)
    .map(m => String(m).toLowerCase())
    .filter(m => m !== 'all' && m !== 'all months');
  const selChs = (Array.isArray(selectedChannels) ? selectedChannels : [selectedChannels])
    .filter(Boolean)
    .filter(c => c !== 'All' && c !== 'All Channels')
    .map(c => normalizeChannelName(c) || String(c).toUpperCase());

  const matchFinanceScope = (row) => {
    const fy = String(row.fy || row.year || '2026');
    if (selectedFY && selectedFY !== 'All' && fy !== String(selectedFY)) return false;
    const m = String(row.monthName || row.month || 'Unknown').toLowerCase();
    if (selMonthsLower.length > 0 && !selMonthsLower.includes(m)) return false;
    const ch = normalizeChannelName(row.channel_name || row.channel || row.raw_channel) || 'OTHER';
    if (selChs.length > 0 && !selChs.includes(ch)) return false;
    return true;
  };

  const isolatedSales = (allSalesData || []).filter(matchFinanceScope);
  const isolatedReturns = (allReturnData || []).filter(matchFinanceScope);
  const isolatedCancellations = (allCancellationData || []).filter(matchFinanceScope);

  const beforeMetrics = calculateFinanceMetrics({
    salesData: filteredSalesData,
    returnData: filteredReturnData,
    cancellationData: filteredCancellationData,
    allSalesData,
    selectedChannels,
  });

  const afterIsolatedMetrics = calculateFinanceMetrics({
    salesData: isolatedSales,
    returnData: isolatedReturns,
    cancellationData: isolatedCancellations,
    allSalesData,
    selectedChannels,
  });

  return {
    activeFilters,
    hiddenInheritedFilters,
    hasFilterMismatch,
    reliableDimensionSupport,
    before: {
      grossRevenue: beforeMetrics.gross.revenue,
      grossUnits: beforeMetrics.gross.units,
      returnRevenue: beforeMetrics.returns.revenue,
      cancelledRevenue: beforeMetrics.cancellations.revenue,
      netRevenue: beforeMetrics.net.revenue,
      realizationRate: Number(beforeMetrics.net.realizationRate.toFixed(2)),
    },
    afterIsolated: {
      grossRevenue: afterIsolatedMetrics.gross.revenue,
      grossUnits: afterIsolatedMetrics.gross.units,
      returnRevenue: afterIsolatedMetrics.returns.revenue,
      cancelledRevenue: afterIsolatedMetrics.cancellations.revenue,
      netRevenue: afterIsolatedMetrics.net.revenue,
      realizationRate: Number(afterIsolatedMetrics.net.realizationRate.toFixed(2)),
    },
    delta: {
      grossRevenue: afterIsolatedMetrics.gross.revenue - beforeMetrics.gross.revenue,
      netRevenue: afterIsolatedMetrics.net.revenue - beforeMetrics.net.revenue,
      realizationRatePts: Number((afterIsolatedMetrics.net.realizationRate - beforeMetrics.net.realizationRate).toFixed(2)),
    },
  };
};

// =============================================================================
// SHARED SINGLE-CHANNEL RULE EVALUATOR (WITH DIVISION-WEIGHTED MARGIN)
// =============================================================================

function evaluateChannelRuleV2(rule, channelRevenue, channelUnits, channelItems = [], channelKey = '') {
  const rev = Number(channelRevenue) || 0;
  const units = Number(channelUnits) || 0;
  if (rev <= 0 && units <= 0) {
    return { marginINR: 0, marketingINR: 0, logisticsINR: 0, fixedFeeINR: 0, apparelShare: 0, footwearShare: 0 };
  }

  // 1. Division-Weighted Margin (actual Apparel vs. Footwear revenue mix, NOT 50/50 average)
  let apparelRev = 0;
  let footwearRev = 0;
  let otherRev = 0;
  (channelItems || []).forEach(r => {
    const p = parseFloat(r.priceVal ?? r.new_sp ?? 0) || 0;
    const div = String(r.division || '').toUpperCase();
    if (div.includes('FOOTWEAR')) footwearRev += p;
    else if (div.includes('APPAREL')) apparelRev += p;
    else otherRev += p;
  });
  const itemsTotalRev = apparelRev + footwearRev + otherRev;
  const scale = itemsTotalRev > 0 ? rev / itemsTotalRev : 0;
  const effApparelRev = itemsTotalRev > 0 ? (apparelRev + otherRev) * scale : rev;
  const effFootwearRev = itemsTotalRev > 0 ? footwearRev * scale : 0;

  let marginINR = 0;
  if (typeof rule.marginApparel === 'number' && typeof rule.marginFootwear === 'number') {
    marginINR = effApparelRev * rule.marginApparel + effFootwearRev * rule.marginFootwear;
  } else if (typeof rule.marginApparel === 'string') {
    const isAmazon = rule.marginApparel.includes('20%');
    const isFlipkart = rule.marginApparel.includes('16%');
    if (channelItems && channelItems.length > 0) {
      let calc = 0;
      channelItems.forEach(r => {
        const p = parseFloat(r.priceVal ?? r.new_sp ?? 0) || 0;
        const div = String(r.division || '').toUpperCase();
        if (isAmazon) {
          if (p >= 1000) calc += p * (div.includes('FOOTWEAR') ? 0.13 : 0.20);
        } else if (isFlipkart) {
          if (p >= 1000) calc += p * 0.16;
          else if (div.includes('FOOTWEAR')) calc += p * (typeof rule.marginFootwear === 'number' ? rule.marginFootwear : 0.01);
        }
      });
      marginINR = calc * (itemsTotalRev > 0 ? rev / itemsTotalRev : 1);
    }
  }

  // 2. Marketing Cost
  let marketingINR = 0;
  if (typeof rule.marketing === 'number') {
    marketingINR = rev * rule.marketing;
  } else if (typeof rule.marketing === 'string') {
    const raw = rule.marketing.trim();
    if (!raw.toLowerCase().includes('included') && raw !== '-' && raw.includes('%')) {
      const m = raw.match(/([\d.]+)%/);
      if (m) marketingINR = rev * (parseFloat(m[1]) / 100);
    }
  }

  // 3. Logistics Cost
  let logisticsINR = 0;
  if (typeof rule.logistics === 'number') {
    logisticsINR = rev * rule.logistics;
  } else if (typeof rule.logistics === 'string') {
    const low = rule.logistics.toLowerCase();
    if (!low.includes('included') && low.includes('rs')) {
      const m = rule.logistics.match(/(\d+)/);
      if (m) logisticsINR = units * parseInt(m[1], 10);
    }
  }

  // 4. Fixed Fee
  let fixedFeeINR = 0;
  if (typeof rule.fixedFee === 'number') {
    fixedFeeINR = rev * rule.fixedFee;
  } else if (typeof rule.fixedFee === 'string') {
    const low = rule.fixedFee.toLowerCase();
    if (!low.includes('included') && low.includes('rs')) {
      const m = rule.fixedFee.match(/(\d+)/);
      if (m) fixedFeeINR = units * parseInt(m[1], 10);
    }
  }

  return {
    marginINR,
    marketingINR,
    logisticsINR,
    fixedFeeINR,
    apparelShare: rev > 0 ? Number(((effApparelRev / rev) * 100).toFixed(1)) : 0,
    footwearShare: rev > 0 ? Number(((effFootwearRev / rev) * 100).toFixed(1)) : 0,
  };
}

// =============================================================================
// TASK 5: ALL CHANNELS MATHEMATICALLY CONSISTENT BLENDED ECONOMICS (V2 PROPOSAL)
// =============================================================================

/**
 * Proposed mathematically consistent All-Channels blended economics:
 * - Zero-sales channels receive 0 weight and ₹0 cost/margin (NO phantom totalRev/9 allocation).
 * - Consistent weighting base: active channel net revenue (or gross if net unavailable),
 *   guaranteed to sum to exactly 100.0%.
 * - Division-weighted margin based on actual Apparel vs. Footwear revenue mix.
 * - Missing rules are explicitly surfaced in `missingRuleChannels` instead of silently
 *   falling back to MYNTRA rules.
 */
export const calculateBlendedChannelEconomicsV2 = ({
  monthKey = 'September Onwards',
  salesData = [],
  channelBreakdown = [],
  customRules = null,
  weightBasis = 'net', // 'net' (default, consistent with marketing/net revenue) or 'gross'
} = {}) => {
  const rules = customRules || FINANCE_CHANNEL_RULES;
  const normMonth = normalizeFinanceMonthKey(monthKey);

  // Group sales rows by normalized finance channel
  const salesByCh = {};
  (salesData || []).forEach(row => {
    const ch = normalizeFinanceChannelKey(row.channel_name || row.channel || '');
    if (!ch || ch === 'All') return;
    if (!salesByCh[ch]) salesByCh[ch] = { grossRevenue: 0, grossUnits: 0, items: [] };
    salesByCh[ch].grossRevenue += parseFloat(row.priceVal ?? row.new_sp ?? 0) || 0;
    salesByCh[ch].grossUnits += 1;
    salesByCh[ch].items.push(row);
  });

  // Build channel base revenue/units from channelBreakdown (if provided) or salesByCh
  const activeChannelMap = {};
  if (Array.isArray(channelBreakdown) && channelBreakdown.length > 0) {
    channelBreakdown.forEach(cb => {
      const ch = normalizeFinanceChannelKey(cb.channel);
      if (!ch || ch === 'All') return;
      const rev = weightBasis === 'gross' ? (cb.grossRevenue || 0) : (cb.netRevenue || 0);
      const u = weightBasis === 'gross' ? (cb.grossUnits || 0) : (cb.netUnits || 0);
      if (rev > 0 || u > 0) {
        if (!activeChannelMap[ch]) activeChannelMap[ch] = { revenue: 0, units: 0, items: [] };
        activeChannelMap[ch].revenue += rev;
        activeChannelMap[ch].units += u;
        if (salesByCh[ch]) activeChannelMap[ch].items.push(...salesByCh[ch].items);
      }
    });
  } else {
    Object.entries(salesByCh).forEach(([ch, v]) => {
      if (v.grossRevenue > 0 || v.grossUnits > 0) {
        activeChannelMap[ch] = { revenue: v.grossRevenue, units: v.grossUnits, items: v.items };
      }
    });
  }

  const totalBaseRevenue = Object.values(activeChannelMap).reduce((s, c) => s + c.revenue, 0);
  const totalBaseUnits = Object.values(activeChannelMap).reduce((s, c) => s + c.units, 0);

  let totalMarginINR = 0;
  let totalMarketingINR = 0;
  let totalLogisticsINR = 0;
  let totalFixedFeeINR = 0;

  const missingRuleChannels = [];
  const zeroSalesChannelsExcluded = KNOWN_CHANNELS.filter(ch => !activeChannelMap[ch] || activeChannelMap[ch].revenue <= 0);
  const channelDetails = [];

  Object.entries(activeChannelMap).forEach(([ch, info]) => {
    const chRuleSet = rules[ch] || FINANCE_CHANNEL_RULES[ch];
    const rule = chRuleSet ? (chRuleSet[normMonth] || chRuleSet['September Onwards']) : null;
    if (!rule) {
      missingRuleChannels.push(ch);
      channelDetails.push({
        channel: ch,
        revenue: info.revenue,
        units: info.units,
        weightPct: totalBaseRevenue > 0 ? Number(((info.revenue / totalBaseRevenue) * 100).toFixed(2)) : 0,
        ruleMissing: true,
        marginINR: 0,
        marketingINR: 0,
        logisticsINR: 0,
        fixedFeeINR: 0,
      });
      return;
    }

    const res = evaluateChannelRuleV2(rule, info.revenue, info.units, info.items, ch);
    totalMarginINR += res.marginINR;
    totalMarketingINR += res.marketingINR;
    totalLogisticsINR += res.logisticsINR;
    totalFixedFeeINR += res.fixedFeeINR;

    channelDetails.push({
      channel: ch,
      revenue: Math.round(info.revenue),
      units: info.units,
      weightPct: totalBaseRevenue > 0 ? Number(((info.revenue / totalBaseRevenue) * 100).toFixed(2)) : 0,
      ruleMissing: false,
      apparelShare: res.apparelShare,
      footwearShare: res.footwearShare,
      marginINR: Math.round(res.marginINR),
      marketingINR: Math.round(res.marketingINR),
      logisticsINR: Math.round(res.logisticsINR),
      fixedFeeINR: Math.round(res.fixedFeeINR),
    });
  });

  const weightSumPct = Number(channelDetails.reduce((s, c) => s + c.weightPct, 0).toFixed(2));

  return {
    methodology: 'proposed_v2_consistent_blended',
    weightBasis,
    monthKey: normMonth,
    totalBaseRevenue: Math.round(totalBaseRevenue),
    totalBaseUnits,
    weightSumPct,
    zeroSalesChannelsExcluded,
    missingRuleChannels,
    margin: { inr: Math.round(totalMarginINR), pct: totalBaseRevenue > 0 ? Number(((totalMarginINR / totalBaseRevenue) * 100).toFixed(2)) : 0 },
    marketing: { inr: Math.round(totalMarketingINR), pct: totalBaseRevenue > 0 ? Number(((totalMarketingINR / totalBaseRevenue) * 100).toFixed(2)) : 0 },
    logistics: { inr: Math.round(totalLogisticsINR), pct: totalBaseRevenue > 0 ? Number(((totalLogisticsINR / totalBaseRevenue) * 100).toFixed(2)) : 0 },
    fixedFee: { inr: Math.round(totalFixedFeeINR), pct: totalBaseRevenue > 0 ? Number(((totalFixedFeeINR / totalBaseRevenue) * 100).toFixed(2)) : 0 },
    channelDetails,
  };
};

/**
 * Side-by-side comparison of Legacy All-Channels blending vs. Proposed V2 on identical inputs.
 */
export const compareAllChannelsEconomics = ({
  monthKey = 'April',
  salesData = [],
  channelBreakdown = [],
  revenue = 0,
  units = 0,
  customRules = null,
} = {}) => {
  const legacy = calculateChannelTiles({
    channelKey: 'All',
    monthKey,
    salesData,
    revenue,
    units,
    customRules,
  });

  const proposed = calculateBlendedChannelEconomicsV2({
    monthKey,
    salesData,
    channelBreakdown,
    customRules,
    weightBasis: channelBreakdown.length > 0 ? 'net' : 'gross',
  });

  const makeRow = (metric, legObj, propObj) => ({
    metric,
    legacyINR: legObj.inr,
    legacyPct: parseFloat(legObj.mainDisplay) || 0,
    proposedINR: propObj.inr,
    proposedPct: propObj.pct,
    deltaINR: propObj.inr - legObj.inr,
    deltaPctPts: Number((propObj.pct - (parseFloat(legObj.mainDisplay) || 0)).toFixed(2)),
  });

  return {
    monthKey: normalizeFinanceMonthKey(monthKey),
    zeroSalesChannelsInflatedByLegacy: proposed.zeroSalesChannelsExcluded,
    legacyWeightInflationFactorPct: Number(((1 + proposed.zeroSalesChannelsExcluded.length / KNOWN_CHANNELS.length) * 100).toFixed(1)),
    proposedWeightSumPct: proposed.weightSumPct,
    comparison: [
      makeRow('Margin', legacy.margin, proposed.margin),
      makeRow('Marketing', legacy.marketing, proposed.marketing),
      makeRow('Logistics', legacy.logistics, proposed.logistics),
      makeRow('Fixed Fee', legacy.fixedFee, proposed.fixedFee),
    ],
    legacy,
    proposed,
  };
};

// =============================================================================
// TASK 6: MULTI-MONTH EFFECTIVE-RULE CALCULATION ENGINE (V2 PROPOSAL)
// =============================================================================

/**
 * Proposed month-specific calculation approach for multi-month selections:
 * Each transaction uses the exact rules effective for its own transaction month
 * (April..Sept or September Onwards) rather than the first selected month's rules.
 */
export const calculateMultiMonthChannelEconomicsV2 = ({
  channelKey = 'All',
  salesData = [],
  customRules = null,
} = {}) => {
  const rules = customRules || FINANCE_CHANNEL_RULES;
  const normChFilter = normalizeFinanceChannelKey(channelKey);

  // Bucket transactions by effective rule month -> channel
  const monthBuckets = {};
  (salesData || []).forEach(row => {
    const ch = normalizeFinanceChannelKey(row.channel_name || row.channel || '');
    if (!ch || ch === 'All') return;
    if (normChFilter !== 'All' && ch !== normChFilter) return;

    const effMonth = normalizeFinanceMonthKey(row.monthName || row.month || 'September Onwards');
    if (!monthBuckets[effMonth]) monthBuckets[effMonth] = {};
    if (!monthBuckets[effMonth][ch]) monthBuckets[effMonth][ch] = { revenue: 0, units: 0, items: [] };

    const p = parseFloat(row.priceVal ?? row.new_sp ?? 0) || 0;
    monthBuckets[effMonth][ch].revenue += p;
    monthBuckets[effMonth][ch].units += 1;
    monthBuckets[effMonth][ch].items.push(row);
  });

  let totalRevenue = 0;
  let totalUnits = 0;
  let totalMarginINR = 0;
  let totalMarketingINR = 0;
  let totalLogisticsINR = 0;
  let totalFixedFeeINR = 0;
  const perMonthBreakdown = [];

  Object.entries(monthBuckets).forEach(([effMonth, chMap]) => {
    let mRev = 0;
    let mUnits = 0;
    let mMargin = 0;
    let mMarketing = 0;
    let mLogistics = 0;
    let mFixedFee = 0;

    Object.entries(chMap).forEach(([ch, info]) => {
      const chRuleSet = rules[ch] || FINANCE_CHANNEL_RULES[ch];
      const rule = chRuleSet ? (chRuleSet[effMonth] || chRuleSet['September Onwards']) : null;
      mRev += info.revenue;
      mUnits += info.units;
      if (!rule) return;
      const res = evaluateChannelRuleV2(rule, info.revenue, info.units, info.items, ch);
      mMargin += res.marginINR;
      mMarketing += res.marketingINR;
      mLogistics += res.logisticsINR;
      mFixedFee += res.fixedFeeINR;
    });

    totalRevenue += mRev;
    totalUnits += mUnits;
    totalMarginINR += mMargin;
    totalMarketingINR += mMarketing;
    totalLogisticsINR += mLogistics;
    totalFixedFeeINR += mFixedFee;

    perMonthBreakdown.push({
      effectiveMonth: effMonth,
      revenue: Math.round(mRev),
      units: mUnits,
      marginINR: Math.round(mMargin),
      marketingINR: Math.round(mMarketing),
      logisticsINR: Math.round(mLogistics),
      fixedFeeINR: Math.round(mFixedFee),
    });
  });

  return {
    methodology: 'proposed_v2_effective_month_rules',
    channelKey: normChFilter,
    monthsEvaluated: perMonthBreakdown.map(m => m.effectiveMonth),
    totalRevenue: Math.round(totalRevenue),
    totalUnits,
    margin: { inr: Math.round(totalMarginINR), pct: totalRevenue > 0 ? Number(((totalMarginINR / totalRevenue) * 100).toFixed(2)) : 0 },
    marketing: { inr: Math.round(totalMarketingINR), pct: totalRevenue > 0 ? Number(((totalMarketingINR / totalRevenue) * 100).toFixed(2)) : 0 },
    logistics: { inr: Math.round(totalLogisticsINR), pct: totalRevenue > 0 ? Number(((totalLogisticsINR / totalRevenue) * 100).toFixed(2)) : 0 },
    fixedFee: { inr: Math.round(totalFixedFeeINR), pct: totalRevenue > 0 ? Number(((totalFixedFeeINR / totalRevenue) * 100).toFixed(2)) : 0 },
    perMonthBreakdown,
  };
};

/**
 * Side-by-side comparison of Legacy first-month rule application vs. Proposed
 * transaction-level effective-month rules on a multi-month dataset.
 */
export const compareMultiMonthEconomics = ({
  selectedMonths = ['April', 'September'],
  channelKey = 'MYNTRA',
  salesData = [],
  customRules = null,
} = {}) => {
  const normCh = normalizeFinanceChannelKey(channelKey);
  const scopedSales = (salesData || []).filter(r => {
    if (normCh === 'All') return true;
    return normalizeFinanceChannelKey(r.channel_name || r.channel || '') === normCh;
  });
  const totalRev = scopedSales.reduce((s, r) => s + (parseFloat(r.priceVal ?? r.new_sp ?? 0) || 0), 0);
  const totalUnits = scopedSales.length;

  // Legacy applies ONLY selectedMonths[0] rule to ALL months' revenue!
  const legacy = calculateChannelTiles({
    channelKey: normCh,
    monthKey: selectedMonths,
    salesData: scopedSales,
    revenue: totalRev,
    units: totalUnits,
    customRules,
  });

  const proposed = calculateMultiMonthChannelEconomicsV2({
    channelKey: normCh,
    salesData: scopedSales,
    customRules,
  });

  return {
    selectedMonths,
    legacyRuleMonthApplied: legacy.monthKey,
    channelKey: normCh,
    totalRevenue: Math.round(totalRev),
    totalUnits,
    comparison: [
      { metric: 'Margin', legacyINR: legacy.margin.inr, proposedINR: proposed.margin.inr, deltaINR: proposed.margin.inr - legacy.margin.inr },
      { metric: 'Marketing', legacyINR: legacy.marketing.inr, proposedINR: proposed.marketing.inr, deltaINR: proposed.marketing.inr - legacy.marketing.inr },
      { metric: 'Logistics', legacyINR: legacy.logistics.inr, proposedINR: proposed.logistics.inr, deltaINR: proposed.logistics.inr - legacy.logistics.inr },
      { metric: 'Fixed Fee', legacyINR: legacy.fixedFee.inr, proposedINR: proposed.fixedFee.inr, deltaINR: proposed.fixedFee.inr - legacy.fixedFee.inr },
    ],
    perMonthBreakdown: proposed.perMonthBreakdown,
    legacy,
    proposed,
  };
};
