/**
 * DYNO 2.0 — Stage 7: Product 360° Unified SKU Intelligence Engine.
 *
 * Uses strictly verified sales, return, inventory, and live-date data.
 * Never fabricates MRP, lead times, or size-level inventory.
 */

export const searchProduct360Skus = (query, salesData = [], inventoryMap = {}, limit = 25) => {
  const q = String(query || '').trim().toUpperCase();
  const skuSet = new Set();
  (salesData || []).forEach((r) => {
    const s = String(r.item_color || r.itemcolor || r.sku || '').trim().toUpperCase();
    if (s && s !== 'UNKNOWN') skuSet.add(s);
  });
  Object.keys(inventoryMap || {}).forEach((k) => {
    const s = String(k || '').trim().toUpperCase();
    if (s && s !== 'UNKNOWN') skuSet.add(s);
  });
  const all = Array.from(skuSet).sort();
  if (!q) return all.slice(0, limit);
  return all.filter((s) => s.includes(q)).slice(0, limit);
};

export const buildProduct360Profile = (
  skuInput,
  { salesData = [], returnData = [], inventoryMap = {}, liveDatesMap = {}, drrWindowDays = 30 } = {}
) => {
  const sku = String(skuInput || '').trim().toUpperCase();
  if (!sku) return null;

  const matchesSku = (r) => String(r.item_color || r.itemcolor || r.sku || '').trim().toUpperCase() === sku;
  const skuSales = (salesData || []).filter(matchesSku);
  const skuReturns = (returnData || []).filter(matchesSku);

  let grossRevenue = 0;
  let mrpSum = 0;
  let mrpCount = 0;
  let category = 'Unknown';
  let division = 'Unknown';

  const marketplaceMap = {};
  const sizeMap = {};
  const monthlyMap = {};

  skuSales.forEach((r) => {
    const price = parseFloat(r.priceVal ?? r.new_sp ?? 0) || 0;
    const mrp = parseFloat(r.mrp ?? r.MRP ?? 0) || 0;
    grossRevenue += price;
    if (mrp > 0) { mrpSum += mrp; mrpCount += 1; }
    if (category === 'Unknown' && (r.categories || r.category)) category = r.categories || r.category;
    if (division === 'Unknown' && r.division) division = r.division;

    const ch = String(r.channel_name || r.channel || 'OTHER').toUpperCase();
    if (!marketplaceMap[ch]) marketplaceMap[ch] = { channel: ch, units: 0, revenue: 0 };
    marketplaceMap[ch].units += 1;
    marketplaceMap[ch].revenue += price;

    const sz = String(r.item_type_size || r.size || 'Unknown').trim();
    if (!sizeMap[sz]) sizeMap[sz] = { size: sz, units: 0, revenue: 0 };
    sizeMap[sz].units += 1;
    sizeMap[sz].revenue += price;

    const m = String(r.monthName || r.month || 'Unknown');
    if (!monthlyMap[m]) monthlyMap[m] = { month: m, units: 0, revenue: 0 };
    monthlyMap[m].units += 1;
    monthlyMap[m].revenue += price;
  });

  let customerReturns = 0;
  let rtoReturns = 0;
  skuReturns.forEach((r) => {
    const qty = parseFloat(r.return_qty) || 1;
    const rt = String(r.return_type || r.returntype || r.type || '').toLowerCase();
    if (rt.includes('courier') || rt.includes('rto')) rtoReturns += qty;
    else customerReturns += qty;
  });

  const grossUnits = skuSales.length;
  const totalReturns = customerReturns + rtoReturns;
  const returnRatePct = grossUnits > 0 ? Number(((totalReturns / grossUnits) * 100).toFixed(1)) : 0;
  const asp = grossUnits > 0 ? Math.round(grossRevenue / grossUnits) : 0;
  const avgMrp = mrpCount > 0 ? Math.round(mrpSum / mrpCount) : null;
  const safeInv = inventoryMap && typeof inventoryMap === 'object' ? inventoryMap : {};
  const safeLive = liveDatesMap && typeof liveDatesMap === 'object' ? liveDatesMap : {};
  const inventory = Number(safeInv[sku] ?? 0) || 0;
  const drr = Number((grossUnits / Math.max(1, drrWindowDays)).toFixed(2));
  const daysOfCover = drr > 0 ? Math.round(inventory / drr) : null;
  const rawLiveDate = safeLive[sku] || null;
  let liveDate = null;
  if (rawLiveDate instanceof Date) {
    liveDate = Number.isNaN(rawLiveDate.getTime()) ? null : rawLiveDate.toISOString().slice(0, 10);
  } else if (rawLiveDate) {
    const s = String(rawLiveDate).trim();
    const d = new Date(s);
    liveDate = Number.isNaN(d.getTime()) ? s : d.toISOString().slice(0, 10);
  }

  let lifecycle = 'Core';
  if (liveDate) {
    const ageDays = Math.floor((Date.now() - new Date(liveDate).getTime()) / 86400000);
    if (!Number.isNaN(ageDays) && ageDays <= 90) lifecycle = 'New Launch (≤90d)';
  }
  if (grossUnits === 0 && inventory > 0) lifecycle = 'Dead / Inventory-Only';
  else if (drr >= 1.5) lifecycle = 'Bestseller / High Growth';
  else if (drr < 0.2 && inventory > 0) lifecycle = 'Slow-Moving';

  return {
    sku,
    category,
    division,
    liveDate,
    lifecycle,
    grossRevenue: Math.round(grossRevenue),
    grossUnits,
    asp,
    avgMrp,
    inventory,
    drr,
    daysOfCover,
    returns: {
      total: totalReturns,
      customerReturns,
      rtoReturns,
      returnRatePct,
    },
    marketplacePerformance: Object.values(marketplaceMap).sort((a, b) => b.revenue - a.revenue),
    sizeBreakdown: Object.values(sizeMap).sort((a, b) => b.units - a.units),
    monthlyHistory: Object.values(monthlyMap),
  };
};

export const compareProducts360 = (skuA, skuB, context) => ({
  productA: buildProduct360Profile(skuA, context),
  productB: buildProduct360Profile(skuB, context),
});
