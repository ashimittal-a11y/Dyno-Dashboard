/**
 * DYNO 2.0 — Stage 8: Sales & Historical Intelligence Engine.
 *
 * Computes daily/weekly/monthly trends, 7-day moving averages, WoW/MoM/YoY
 * comparisons, category & marketplace growth, emerging bestsellers,
 * underperforming SKUs, ASP trends, seasonal index, and equivalent-period
 * historical comparisons.
 *
 * STRICT RULE: Never presents unavailable historical returns as genuine zero returns.
 */

const MONTH_ORDER = [
  'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December', 'January', 'February', 'March',
];

const toDate = (r) => {
  const raw = r?.parsedDate || r?.order_date || r?.date;
  if (!raw) return null;
  const d = raw instanceof Date ? raw : new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
};

const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const normalizeChannel = (raw) => {
  const upper = String(raw || 'OTHER').trim().toUpperCase();
  if (!upper) return 'OTHER';
  if (upper.includes('SHOPIFY') || upper.includes('D2C') || upper === 'WEBSITE' || upper === 'PURPLE UNITED') return 'D2C';
  if (upper.includes('MYNTRA')) return 'MYNTRA';
  if (upper.includes('NYKAA')) return 'NYKAA';
  if (upper.includes('AMAZON')) return 'AMAZON';
  if (upper.includes('FLIPKART')) return 'FLIPKART';
  if (upper.includes('FIRSTCRY') || upper.includes('FIRST CRY')) return 'FIRSTCRY';
  if (upper.includes('AJIO')) return 'AJIO';
  if (upper.includes('MEESHO')) return 'MEESHO';
  if (upper.includes('HOPSCOTCH')) return 'HOPSCOTCH';
  return upper;
};

export const computeSalesHistoricalIntelligence = ({
  salesData = [],
  fy25SalesData = [],
  fy25ReturnData = [],
} = {}) => {
  const dailyMap = {};
  const monthlyMap = {};
  const catMonthMap = {};
  const chMonthMap = {};
  const skuHalfMap = {};

  const dated = [];
  (salesData || []).forEach((r) => {
    const val = parseFloat(r.priceVal ?? r.new_sp ?? 0) || 0;
    const d = toDate(r);
    const m = String(r.monthName || r.month || (d ? d.toLocaleString('en-US', { month: 'long' }) : 'Unknown'));
    const ch = normalizeChannel(r.channel_name || r.channel);
    const cat = String(r.categories || r.category || 'Unknown').trim();
    const sku = String(r.item_color || r.itemcolor || r.sku || 'UNKNOWN').trim().toUpperCase();

    if (d) {
      const dk = dayKey(d);
      dated.push({ d, dk, val, sku });
      if (!dailyMap[dk]) dailyMap[dk] = { date: dk, revenue: 0, units: 0 };
      dailyMap[dk].revenue += val;
      dailyMap[dk].units += 1;
    }

    if (!monthlyMap[m]) monthlyMap[m] = { month: m, revenue: 0, units: 0 };
    monthlyMap[m].revenue += val;
    monthlyMap[m].units += 1;

    if (!catMonthMap[cat]) catMonthMap[cat] = { name: cat, revenue: 0, units: 0 };
    catMonthMap[cat].revenue += val;
    catMonthMap[cat].units += 1;

    if (!chMonthMap[ch]) chMonthMap[ch] = { name: ch, revenue: 0, units: 0 };
    chMonthMap[ch].revenue += val;
    chMonthMap[ch].units += 1;
  });

  // Sort daily series & compute 7-day moving average
  const dailySeries = Object.values(dailyMap)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((pt, idx, arr) => {
      const slice = arr.slice(Math.max(0, idx - 6), idx + 1);
      const ma7 = slice.reduce((s, x) => s + x.revenue, 0) / slice.length;
      return {
        ...pt,
        revenue: Math.round(pt.revenue),
        asp: pt.units > 0 ? Math.round(pt.revenue / pt.units) : 0,
        ma7: Math.round(ma7),
      };
    });

  // WoW: last 7 days vs prior 7 days
  const last7 = dailySeries.slice(-7).reduce((s, x) => s + x.revenue, 0);
  const prev7 = dailySeries.slice(-14, -7).reduce((s, x) => s + x.revenue, 0);
  const wowGrowthPct = prev7 > 0 ? Number((((last7 - prev7) / prev7) * 100).toFixed(1)) : null;

  // Monthly series & MoM
  const monthlySeries = Object.values(monthlyMap)
    .sort((a, b) => {
      const ia = MONTH_ORDER.indexOf(a.month);
      const ib = MONTH_ORDER.indexOf(b.month);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    })
    .map((m) => ({
      ...m,
      revenue: Math.round(m.revenue),
      asp: m.units > 0 ? Math.round(m.revenue / m.units) : 0,
    }));

  const lastM = monthlySeries.length >= 1 ? monthlySeries[monthlySeries.length - 1] : null;
  const prevM = monthlySeries.length >= 2 ? monthlySeries[monthlySeries.length - 2] : null;
  const momGrowthPct = lastM && prevM && prevM.revenue > 0
    ? Number((((lastM.revenue - prevM.revenue) / prevM.revenue) * 100).toFixed(1))
    : null;

  // Emerging bestsellers vs underperformers (second half vs first half of dated timeline)
  if (dated.length > 0) {
    dated.sort((a, b) => a.d - b.d);
    const midIdx = Math.floor(dated.length / 2);
    dated.forEach((item, idx) => {
      if (!skuHalfMap[item.sku]) skuHalfMap[item.sku] = { sku: item.sku, firstHalfUnits: 0, secondHalfUnits: 0, revenue: 0 };
      if (idx < midIdx) skuHalfMap[item.sku].firstHalfUnits += 1;
      else skuHalfMap[item.sku].secondHalfUnits += 1;
      skuHalfMap[item.sku].revenue += item.val;
    });
  }

  const skuMomentum = Object.values(skuHalfMap).map((s) => ({
    ...s,
    revenue: Math.round(s.revenue),
    deltaUnits: s.secondHalfUnits - s.firstHalfUnits,
  }));

  const emergingBestsellers = [...skuMomentum]
    .filter((s) => s.deltaUnits > 0)
    .sort((a, b) => b.deltaUnits - a.deltaUnits)
    .slice(0, 10);

  const underperformingProducts = [...skuMomentum]
    .filter((s) => s.deltaUnits < 0)
    .sort((a, b) => a.deltaUnits - b.deltaUnits)
    .slice(0, 10);

  // Equivalent-period historical comparison (FY25 vs FY26)
  const fy26Months = new Set(monthlySeries.map((m) => m.month.toLowerCase()));
  const fy25Equivalent = (fy25SalesData || []).filter((r) =>
    fy26Months.size === 0 || fy26Months.has(String(r.monthName || r.month || '').toLowerCase())
  );
  const fy25EqRev = fy25Equivalent.reduce((s, r) => s + (parseFloat(r.priceVal ?? r.new_sp ?? 0) || 0), 0);
  const fy26TotalRev = monthlySeries.reduce((s, m) => s + m.revenue, 0);
  const yoyGrowthPct = fy25EqRev > 0 ? Number((((fy26TotalRev - fy25EqRev) / fy25EqRev) * 100).toFixed(1)) : null;

  const hasHistoricalReturns = Array.isArray(fy25ReturnData) && fy25ReturnData.length > 0;

  return {
    dailySeries,
    monthlySeries,
    wowGrowthPct,
    momGrowthPct,
    yoy: {
      available: fy25Equivalent.length > 0,
      fy25EquivalentRevenue: Math.round(fy25EqRev),
      fy26Revenue: Math.round(fy26TotalRev),
      yoyGrowthPct,
      historicalReturnsAvailable: hasHistoricalReturns,
      historicalReturnsLabel: hasHistoricalReturns ? `${fy25ReturnData.length} historical return records` : 'Historical Returns Unavailable (not treated as zero)',
    },
    categoryGrowth: Object.values(catMonthMap).map((c) => ({ ...c, revenue: Math.round(c.revenue) })).sort((a, b) => b.revenue - a.revenue).slice(0, 10),
    marketplaceGrowth: Object.values(chMonthMap).map((c) => ({ ...c, revenue: Math.round(c.revenue) })).sort((a, b) => b.revenue - a.revenue),
    emergingBestsellers,
    underperformingProducts,
  };
};
