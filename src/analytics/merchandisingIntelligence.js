/**
 * DYNO 2.0 — Stage 6: Merchandising & Inventory Intelligence Engine.
 *
 * STRICT RULES:
 * - Preserves existing launch-based PO calculation untouched.
 * - Inventory-based reorder advisories are strictly READ-ONLY / informational.
 * - NEVER fabricates procurement lead times, incoming POs, safety stock, or
 *   size-level inventory. NEVER auto-raises purchase orders.
 */

const formatSafeLiveDate = (raw) => {
  if (!raw) return null;
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? null : raw.toISOString().slice(0, 10);
  }
  const str = String(raw).trim();
  if (!str) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? str : parsed.toISOString().slice(0, 10);
};

export const computeMerchandisingIntelligence = ({
  salesData = [],
  inventoryMap = {},
  liveDatesMap = {},
  drrWindowDays = 30,
  referenceDate = null,
} = {}) => {
  const safeInventoryMap = inventoryMap && typeof inventoryMap === 'object' ? inventoryMap : {};
  const safeLiveDatesMap = liveDatesMap && typeof liveDatesMap === 'object' ? liveDatesMap : {};
  const refDate = referenceDate ? new Date(referenceDate) : new Date();
  const windowDays = Math.max(1, Number(drrWindowDays) || 30);
  const windowStartMs = refDate.getTime() - windowDays * 86400000;

  const skuStats = {};
  const ensureSku = (sku) => {
    const key = String(sku || '').trim().toUpperCase();
    if (!key || key === 'UNKNOWN') return null;
    if (!skuStats[key]) {
      skuStats[key] = {
        sku: key,
        category: 'Unknown',
        division: 'Unknown',
        windowUnits: 0,
        totalUnits: 0,
        totalRevenue: 0,
        inventory: Number(safeInventoryMap[key] ?? safeInventoryMap[sku] ?? 0) || 0,
        liveDate: formatSafeLiveDate(safeLiveDatesMap[key] ?? safeLiveDatesMap[sku] ?? null),
      };
    }
    return skuStats[key];
  };

  // Seed all inventory SKUs (catches inventory-only & dead stock products!)
  Object.entries(safeInventoryMap).forEach(([sku, qty]) => {
    const rec = ensureSku(sku);
    if (rec) rec.inventory = Number(qty) || 0;
  });

  (salesData || []).forEach((row) => {
    const rec = ensureSku(row.item_color || row.itemcolor || row.sku);
    if (!rec) return;
    const price = parseFloat(row.priceVal ?? row.new_sp ?? 0) || 0;
    rec.totalUnits += 1;
    rec.totalRevenue += price;
    if (rec.category === 'Unknown' && (row.categories || row.category)) rec.category = row.categories || row.category;
    if (rec.division === 'Unknown' && row.division) rec.division = row.division;

    const rawDt = row.parsedDate || row.order_date || row.date;
    const d = rawDt ? new Date(rawDt) : null;
    if (!d || Number.isNaN(d.getTime()) || d.getTime() >= windowStartMs) {
      rec.windowUnits += 1;
    }
  });

  const items = [];
  const lowStock = [];
  const bestsellerStockouts = [];
  const excessInventory = [];
  const deadStock = [];
  const slowMoving = [];
  const inventoryOnly = [];
  const newLaunches = [];
  const missingLiveDates = [];

  const opportunityMatrix = {
    star_protect_stock: [],   // High velocity + Low cover
    star_healthy: [],         // High velocity + Healthy cover
    slow_liquidate: [],       // Low velocity + High cover
    tail_monitor: [],         // Low velocity + Low cover
  };

  Object.values(skuStats).forEach((s) => {
    const drr = Number((s.windowUnits / windowDays).toFixed(2));
    const daysOfCover = drr > 0 ? Math.round(s.inventory / drr) : (s.inventory > 0 ? 999 : 0);
    let estStockoutDate = null;
    if (drr > 0 && s.inventory > 0 && daysOfCover < 365) {
      const dt = new Date(refDate.getTime() + daysOfCover * 86400000);
      estStockoutDate = dt.toISOString().slice(0, 10);
    }

    let daysSinceLive = null;
    let isNewLaunch = false;
    if (s.liveDate) {
      const ld = new Date(s.liveDate);
      if (!Number.isNaN(ld.getTime())) {
        daysSinceLive = Math.max(0, Math.floor((refDate.getTime() - ld.getTime()) / 86400000));
        isNewLaunch = daysSinceLive <= 90;
      }
    }

    let healthStatus = 'Healthy';
    let advisoryExplanation = 'Balanced stock velocity and cover. Existing launch-based PO formula preserved unchanged.';

    if (s.inventory > 0 && s.totalUnits === 0) {
      healthStatus = 'Inventory-Only / Dead Stock';
      advisoryExplanation = 'Stock on hand with 0 recorded sales in selected window. Review listing visibility & pricing before ordering.';
    } else if (drr >= 1.0 && daysOfCover <= 10) {
      healthStatus = 'Bestseller Stockout Risk';
      advisoryExplanation = `High velocity (${drr} u/day) with only ${daysOfCover} days cover (est. stockout ${estStockoutDate || 'imminent'}). Read-only advisory: review replenishment.`;
    } else if (drr > 0 && daysOfCover <= 15) {
      healthStatus = 'Low Stock';
      advisoryExplanation = `Low stock cover (${daysOfCover} days at ${drr} u/day). Read-only advisory: monitor stock depletion.`;
    } else if (s.inventory > 0 && daysOfCover > 120) {
      healthStatus = drr < 0.2 ? 'Slow-Moving / Excess' : 'Excess Inventory';
      advisoryExplanation = `Over 120 days of cover (${daysOfCover === 999 ? '∞' : daysOfCover} days). Consider promotional liquidation rather than fresh PO.`;
    }

    const enriched = {
      ...s,
      drr,
      daysOfCover: daysOfCover === 999 ? null : daysOfCover,
      estStockoutDate,
      daysSinceLive,
      isNewLaunch,
      missingLiveDate: !s.liveDate,
      healthStatus,
      advisoryExplanation,
      asp: s.totalUnits > 0 ? Math.round(s.totalRevenue / s.totalUnits) : 0,
    };

    items.push(enriched);

    if (enriched.missingLiveDate) missingLiveDates.push(enriched);
    if (isNewLaunch) newLaunches.push(enriched);
    if (s.inventory > 0 && s.totalUnits === 0) {
      inventoryOnly.push(enriched);
      deadStock.push(enriched);
    } else if (drr >= 1.0 && daysOfCover <= 10) {
      bestsellerStockouts.push(enriched);
      lowStock.push(enriched);
    } else if (drr > 0 && daysOfCover <= 15) {
      lowStock.push(enriched);
    } else if (s.inventory > 0 && daysOfCover > 120) {
      excessInventory.push(enriched);
      if (drr < 0.2) slowMoving.push(enriched);
    }

    // 4-Quadrant Product Opportunity Matrix
    const highVelocity = drr >= 0.5;
    const lowCover = daysOfCover <= 30;
    if (highVelocity && lowCover) opportunityMatrix.star_protect_stock.push(enriched);
    else if (highVelocity && !lowCover) opportunityMatrix.star_healthy.push(enriched);
    else if (!highVelocity && !lowCover) opportunityMatrix.slow_liquidate.push(enriched);
    else opportunityMatrix.tail_monitor.push(enriched);
  });

  items.sort((a, b) => b.drr - a.drr);

  return {
    summary: {
      totalSkusEvaluated: items.length,
      lowStockCount: lowStock.length,
      bestsellerStockoutCount: bestsellerStockouts.length,
      excessInventoryCount: excessInventory.length,
      deadStockCount: deadStock.length,
      slowMovingCount: slowMoving.length,
      inventoryOnlyCount: inventoryOnly.length,
      newLaunchCount: newLaunches.length,
      missingLiveDateCount: missingLiveDates.length,
    },
    opportunityMatrixCounts: {
      starProtectStock: opportunityMatrix.star_protect_stock.length,
      starHealthy: opportunityMatrix.star_healthy.length,
      slowLiquidate: opportunityMatrix.slow_liquidate.length,
      tailMonitor: opportunityMatrix.tail_monitor.length,
    },
    bestsellerStockouts: bestsellerStockouts.slice(0, 25),
    lowStock: lowStock.slice(0, 25),
    excessInventory: excessInventory.slice(0, 25),
    deadStock: deadStock.slice(0, 25),
    items,
    advisoryNotice: 'Read-only inventory intelligence. Existing launch-based PO formula is preserved unchanged; no lead times, incoming POs, safety stock, or size-level inventory are fabricated.',
  };
};
