/**
 * DYNO 2.0 — Stage 6: Performance & Growth Intelligence Engine.
 *
 * Strictly grounded in verified sales, return, cancellation, and FY25 data:
 * - Marketplace-wise growth % (MoM & YoY), Revenue Contribution %, ASP, Return %
 * - Month-on-Month (MoM) & Year-over-Year (YoY) Growth (equivalent-period)
 * - Category-wise revenue, units, share %, ASP, MoM % & YoY %
 * - Top-Performing vs Declining Marketplaces
 * - Monthly Sales Trend series (FY26 vs FY25) & data-backed Growth Opportunities
 * - Cancellation & Return Impact on Revenue (via validated calculateFinanceMetrics)
 * - Zero fabricated/dummy metrics for ROAS, CAC, Customer Retention/CLV, or Competitor Intel.
 */

import { computeSalesHistoricalIntelligence } from '../analytics/salesHistoricalEngine.js';
import { calculateFinanceMetrics } from '../finance/financeMetrics.js';
import { normalizeChannelName } from '../sales/channelNormalization.js';

const FY_MONTH_ORDER = [
  'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December', 'January', 'February', 'March',
];
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const toDateObj = (row) => {
  if (!row) return null;
  const raw = row.parsedDate || row.order_date || row.date;
  if (!raw) return null;
  const d = raw instanceof Date ? raw : new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
};

const fmtShortDate = (d) => `${String(d.getDate()).padStart(2, '0')} ${SHORT_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
const pctDelta = (curr, prev) => (prev > 0 ? Number((((curr - prev) / prev) * 100).toFixed(1)) : null);

export const computeGrowthIntelligence = ({
  salesData = [],
  allSalesData = null,
  returnData = [],
  cancellationData = [],
  fy25SalesData = [],
  referenceDate = null,
  selectedPeriodLabel = '',
} = {}) => {
  const selectedRows = Array.isArray(salesData) ? salesData : [];
  const fullPool = Array.isArray(allSalesData) && allSalesData.length > 0 ? allSalesData : selectedRows;
  const fy25Rows = Array.isArray(fy25SalesData) ? fy25SalesData : [];
  const returns = Array.isArray(returnData) ? returnData : [];
  const cancellations = Array.isArray(cancellationData) ? cancellationData : [];

  const hist = computeSalesHistoricalIntelligence({ salesData: selectedRows, fy25SalesData: fy25Rows });

  // 1. Resolve reporting Reference Date & FY bounds
  let maxDate = null;
  fullPool.forEach((r) => {
    const d = toDateObj(r);
    if (d && (!maxDate || d > maxDate)) maxDate = d;
  });
  let rawRef = null;
  if (referenceDate) {
    const p = referenceDate instanceof Date ? referenceDate : new Date(referenceDate);
    if (!Number.isNaN(p.getTime())) rawRef = p;
  }
  const baseRef = rawRef || maxDate || new Date();
  const refDate = new Date(baseRef.getFullYear(), baseRef.getMonth(), baseRef.getDate(), 23, 59, 59, 999);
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

  // 2. Selected-Scope Revenue, Units, Marketplace & Category Totals (strictly respects Today / Month / Custom Date filters!)
  let selectedRevenue = 0;
  let selectedUnits = 0;
  const selMpMap = {};
  const selCatMap = {};

  selectedRows.forEach((r) => {
    const val = parseFloat(r.priceVal ?? r.new_sp ?? 0) || 0;
    selectedRevenue += val;
    selectedUnits += 1;

    const ch = normalizeChannelName(r.channel_name || r.channel || 'OTHER');
    if (!selMpMap[ch]) selMpMap[ch] = { name: ch, revenue: 0, units: 0 };
    selMpMap[ch].revenue += val;
    selMpMap[ch].units += 1;

    const cat = String(r.categories || r.category || 'Unknown').trim();
    if (!selCatMap[cat]) selCatMap[cat] = { name: cat, revenue: 0, units: 0 };
    selCatMap[cat].revenue += val;
    selCatMap[cat].units += 1;
  });

  // 3. Independent MTD vs Prior MTD & FY26 YTD vs FY25 Equiv YTD + Monthly Trend (from fullPool & fy25Rows)
  let mtdRev = 0, prevMtdRev = 0, ytdRev = 0, fy25YtdRev = 0;
  const mpMtd = {}, mpPrevMtd = {}, mpYtd = {}, mpFy25 = {};
  const catMtd = {}, catPrevMtd = {}, catYtd = {}, catFy25 = {};
  const fy26Monthly = {};
  const fy25Monthly = {};

  fullPool.forEach((r) => {
    const d = toDateObj(r);
    if (!d) return;
    const val = parseFloat(r.priceVal ?? r.new_sp ?? 0) || 0;
    const ch = normalizeChannelName(r.channel_name || r.channel || 'OTHER');
    const cat = String(r.categories || r.category || 'Unknown').trim();

    if (d.getFullYear() === refYear && d.getMonth() === refMonth && d.getDate() <= refDay) {
      mtdRev += val;
      mpMtd[ch] = (mpMtd[ch] || 0) + val;
      catMtd[cat] = (catMtd[cat] || 0) + val;
    }
    if (d.getFullYear() === prevMonthYear && d.getMonth() === prevMonth && d.getDate() <= prevMtdCutoff) {
      prevMtdRev += val;
      mpPrevMtd[ch] = (mpPrevMtd[ch] || 0) + val;
      catPrevMtd[cat] = (catPrevMtd[cat] || 0) + val;
    }
    if (d >= fyStart && d <= refDate) {
      ytdRev += val;
      mpYtd[ch] = (mpYtd[ch] || 0) + val;
      catYtd[cat] = (catYtd[cat] || 0) + val;
      const mName = r.monthName || FY_MONTH_ORDER[(d.getMonth() + 9) % 12];
      if (!fy26Monthly[mName]) fy26Monthly[mName] = { revenue: 0, units: 0 };
      fy26Monthly[mName].revenue += val;
      fy26Monthly[mName].units += 1;
    }
  });

  fy25Rows.forEach((r) => {
    const d = toDateObj(r);
    const val = parseFloat(r.priceVal ?? r.new_sp ?? 0) || 0;
    const ch = normalizeChannelName(r.channel_name || r.channel || 'OTHER');
    const cat = String(r.categories || r.category || 'Unknown').trim();
    if (d && d >= prevFyStart && d <= prevFyEnd) {
      fy25YtdRev += val;
      mpFy25[ch] = (mpFy25[ch] || 0) + val;
      catFy25[cat] = (catFy25[cat] || 0) + val;
    }
    const mName = r.monthName || (d ? FY_MONTH_ORDER[(d.getMonth() + 9) % 12] : null);
    if (mName) {
      if (!fy25Monthly[mName]) fy25Monthly[mName] = { revenue: 0, units: 0 };
      fy25Monthly[mName].revenue += val;
      fy25Monthly[mName].units += 1;
    }
  });

  // 4. Validated Cancellation & Return Impact on Revenue (preserves existing Excel-based logic!)
  const fin = calculateFinanceMetrics({
    salesData: selectedRows,
    returnData: returns,
    cancellationData: cancellations,
    allSalesData: selectedRows,
  });

  const mpReturns = {};
  returns.forEach((r) => {
    const ch = normalizeChannelName(r.channel_name || r.channel || 'OTHER');
    const qty = parseFloat(r.return_qty) || 1;
    mpReturns[ch] = (mpReturns[ch] || 0) + qty;
  });

  // 5. Enriched Marketplace Growth Table
  const marketplaceGrowth = Object.values(selMpMap)
    .map((m) => {
      const sharePct = selectedRevenue > 0 ? Number(((m.revenue / selectedRevenue) * 100).toFixed(1)) : 0;
      const asp = m.units > 0 ? Math.round(m.revenue / m.units) : 0;
      const momGrowthPct = pctDelta(mpMtd[m.name] || 0, mpPrevMtd[m.name] || 0);
      const yoyGrowthPct = fy25YtdRev > 0 ? pctDelta(mpYtd[m.name] || 0, mpFy25[m.name] || 0) : null;
      const retUnits = Math.round(mpReturns[m.name] || 0);
      const returnRatePct = m.units > 0 ? Number(((retUnits / m.units) * 100).toFixed(1)) : 0;
      let trendStatus = 'Stable';
      if ((momGrowthPct !== null && momGrowthPct >= 10) || (yoyGrowthPct !== null && yoyGrowthPct >= 25)) {
        trendStatus = 'Top Performer';
      } else if (momGrowthPct !== null && momGrowthPct <= -10) {
        trendStatus = 'Declining';
      }
      return {
        name: m.name,
        revenue: Math.round(m.revenue),
        units: m.units,
        sharePct,
        asp,
        momGrowthPct,
        yoyGrowthPct,
        mtdRevenue: Math.round(mpMtd[m.name] || 0),
        prevMtdRevenue: Math.round(mpPrevMtd[m.name] || 0),
        returnUnits: retUnits,
        returnRatePct,
        trendStatus,
      };
    })
    .sort((a, b) => b.revenue - a.revenue);

  const topPerformingMarketplaces = marketplaceGrowth
    .filter((m) => (m.momGrowthPct !== null && m.momGrowthPct > 0) || (m.yoyGrowthPct !== null && m.yoyGrowthPct > 0))
    .sort((a, b) => (b.momGrowthPct ?? b.yoyGrowthPct ?? 0) - (a.momGrowthPct ?? a.yoyGrowthPct ?? 0))
    .slice(0, 4);

  const decliningMarketplaces = marketplaceGrowth
    .filter((m) => m.momGrowthPct !== null && m.momGrowthPct < 0)
    .sort((a, b) => a.momGrowthPct - b.momGrowthPct)
    .slice(0, 4);

  // 6. Enriched Category-Wise Growth Table
  const categoryGrowth = Object.values(selCatMap)
    .map((c) => ({
      name: c.name,
      revenue: Math.round(c.revenue),
      units: c.units,
      sharePct: selectedRevenue > 0 ? Number(((c.revenue / selectedRevenue) * 100).toFixed(1)) : 0,
      asp: c.units > 0 ? Math.round(c.revenue / c.units) : 0,
      momGrowthPct: pctDelta(catMtd[c.name] || 0, catPrevMtd[c.name] || 0),
      yoyGrowthPct: fy25YtdRev > 0 ? pctDelta(catYtd[c.name] || 0, catFy25[c.name] || 0) : null,
    }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 10);

  // 7. Monthly Sales Trend Series (FY26 vs FY25)
  const monthlyTrend = FY_MONTH_ORDER
    .filter((m) => fy26Monthly[m] || fy25Monthly[m])
    .map((m) => ({
      month: m.slice(0, 3),
      fullMonth: m,
      fy26Revenue: Math.round(fy26Monthly[m]?.revenue || 0),
      fy26Units: fy26Monthly[m]?.units || 0,
      fy25Revenue: Math.round(fy25Monthly[m]?.revenue || 0),
      fy25Units: fy25Monthly[m]?.units || 0,
    }));

  // 8. Data-Backed Growth Opportunities (strictly quantified from real records)
  const growthOpportunities = [];
  if (topPerformingMarketplaces.length > 0) {
    const top = topPerformingMarketplaces[0];
    const gTxt = top.momGrowthPct !== null ? `${top.momGrowthPct >= 0 ? '+' : ''}${top.momGrowthPct}% MoM` : `${top.yoyGrowthPct >= 0 ? '+' : ''}${top.yoyGrowthPct}% YoY`;
    growthOpportunities.push({
      type: 'momentum',
      title: `Scale High-Momentum Channel: ${top.name}`,
      detail: `${top.name} is growing ${gTxt} at ₹${top.asp.toLocaleString('en-IN')} ASP (${top.sharePct}% revenue share). Prioritize inventory allocation & top-SKU availability.`,
    });
  }
  if (decliningMarketplaces.length > 0) {
    const dec = decliningMarketplaces[0];
    const diff = Math.abs(dec.mtdRevenue - dec.prevMtdRevenue);
    growthOpportunities.push({
      type: 'recovery',
      title: `Recover Declining Channel: ${dec.name}`,
      detail: `${dec.name} is down ${dec.momGrowthPct}% MoM (−₹${diff.toLocaleString('en-IN')} vs prior MTD). Audit pricing competitiveness, listing visibility & stockouts.`,
    });
  }
  const growingCats = categoryGrowth.filter((c) => c.momGrowthPct !== null && c.momGrowthPct > 5 && c.name !== 'Unknown');
  if (growingCats.length > 0) {
    const bestCat = [...growingCats].sort((a, b) => b.momGrowthPct - a.momGrowthPct)[0];
    growthOpportunities.push({
      type: 'category',
      title: `Expand Fast-Growing Category: ${bestCat.name}`,
      detail: `${bestCat.name} grew +${bestCat.momGrowthPct}% MoM with ₹${bestCat.revenue.toLocaleString('en-IN')} revenue (${bestCat.sharePct}% share, ₹${bestCat.asp.toLocaleString('en-IN')} ASP).`,
    });
  }
  const totalLeakage = Math.round((fin.returns.revenue || 0) + (fin.cancellations.revenue || 0));
  if (totalLeakage > 0 && fin.gross.revenue > 0) {
    const leakPct = Number(((totalLeakage / fin.gross.revenue) * 100).toFixed(1));
    growthOpportunities.push({
      type: 'leakage',
      title: `Reduce Return & Cancellation Leakage (${leakPct}% of Gross)`,
      detail: `Returns (₹${Math.round(fin.returns.revenue).toLocaleString('en-IN')}) + Cancellations (₹${Math.round(fin.cancellations.revenue).toLocaleString('en-IN')}) reduce realization to ${fin.net.realizationRate.toFixed(1)}%.`,
    });
  }

  // 9. Privacy-safe check for verified anonymized customer IDs (never exposes raw PII)
  const customerIdCounts = {};
  let rowsWithCustomerKey = 0;
  selectedRows.forEach((r) => {
    const cid = r.customer_id || r.customerId || r.customer_hash;
    if (cid) {
      rowsWithCustomerKey += 1;
      customerIdCounts[String(cid)] = (customerIdCounts[String(cid)] || 0) + 1;
    }
  });
  const totalUniqueCustomers = Object.keys(customerIdCounts).length;
  const repeatCustomers = Object.values(customerIdCounts).filter((c) => c > 1).length;
  const hasCustomerData = rowsWithCustomerKey >= 10 && totalUniqueCustomers > 0;

  const mtdPeriodLabel = `${fmtShortDate(new Date(refYear, refMonth, 1))} – ${fmtShortDate(refDate)}`;
  const yoyPeriodLabel = `${fmtShortDate(fyStart)} – ${fmtShortDate(refDate)} vs FY${String(fyStartYear - 1).slice(-2)}-${String(fyStartYear).slice(-2)}`;

  return {
    selectedPeriodLabel: selectedPeriodLabel || fmtShortDate(refDate),
    summary: {
      selectedRevenue: Math.round(selectedRevenue),
      selectedUnits,
      selectedAsp: selectedUnits > 0 ? Math.round(selectedRevenue / selectedUnits) : 0,
      mtdRevenue: Math.round(mtdRev),
      prevMtdRevenue: Math.round(prevMtdRev),
      momGrowthPct: pctDelta(mtdRev, prevMtdRev),
      mtdPeriodLabel,
      ytdRevenue: Math.round(ytdRev),
      fy25YtdRevenue: Math.round(fy25YtdRev),
      yoyGrowthPct: fy25YtdRev > 0 ? pctDelta(ytdRev, fy25YtdRev) : null,
      yoyPeriodLabel,
    },
    revenueImpact: {
      grossRevenue: Math.round(fin.gross.revenue),
      grossUnits: fin.gross.units,
      returnRevenue: Math.round(fin.returns.revenue),
      returnUnits: fin.returns.units,
      returnRatePct: fin.gross.units > 0 ? Number(((fin.returns.units / fin.gross.units) * 100).toFixed(1)) : 0,
      cancellationRevenue: Math.round(fin.cancellations.revenue),
      cancellationUnits: fin.cancellations.units,
      cancellationRatePct: fin.gross.units > 0 ? Number(((fin.cancellations.units / fin.gross.units) * 100).toFixed(1)) : 0,
      netRevenue: Math.round(fin.net.revenue),
      netUnits: fin.net.units,
      realizationRate: Number(fin.net.realizationRate.toFixed(1)),
      totalLeakageRevenue: totalLeakage,
    },
    marketingIntelligence: {
      marketplaceGrowth,
      topPerformingMarketplaces,
      decliningMarketplaces,
      categoryGrowth,
      monthlyTrend,
      growthOpportunities,
      emergingProducts: hist.emergingBestsellers.slice(0, 5),
      roas: { available: false, status: 'Requires Meta Marketing API (META_ACCESS_TOKEN, META_AD_ACCOUNT_ID), Google Ads API (GOOGLE_ADS_DEVELOPER_TOKEN, CUSTOMER_ID), and Marketplace Ads APIs (Myntra / Flipkart / Amazon Ads).' },
      cac: { available: false, status: 'Requires verified Ad Spend APIs + anonymized new-vs-repeat customer attribution.' },
      creativePerformance: { available: false, status: 'Requires Meta Ads Creative Insights & Google Ads Asset Performance API feeds.' },
    },
    customerIntelligence: {
      available: hasCustomerData,
      privacySafe: true,
      uniqueCustomerCount: hasCustomerData ? totalUniqueCustomers : null,
      repeatPurchaseRatePct: hasCustomerData ? Number(((repeatCustomers / totalUniqueCustomers) * 100).toFixed(1)) : null,
      status: hasCustomerData
        ? 'Computed strictly from anonymized customer identifiers (zero PII exposed).'
        : 'Requires anonymized customer_id / SHA-256 customer hash in Shopify & Uniware order exports (repeat rate, retention cohorts & CLV are never fabricated).',
    },
    competitorIntelligence: {
      status: 'Controlled Benchmarking Architecture Ready (Manual / Authorized Feeds Only)',
      scrapingPermitted: false,
      supportedDimensions: ['Competitor Pricing', 'Product Assortment', 'Promotional Activity', 'Category Trends', 'Campaign Benchmarking'],
      requiredDataSources: [
        'Authorized manual competitor price/assortment Excel uploads',
        'Licensed third-party marketplace intelligence feeds (e.g. Similarweb / Jungle Scout / Stackline)',
      ],
    },
  };
};
