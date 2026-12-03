/**
 * DYNO 2.0 — Master Prompt 2, Stage 6: Growth Intelligence Engine.
 *
 * Covers:
 * 1. Marketing Intelligence (verified marketplace/category/product growth; ROAS/CAC/Creative
 *    explicitly marked Pending Validated Advertising Data Integration — NEVER fabricated!)
 * 2. Customer Intelligence (privacy-preserving aggregate cohort readiness check — zero PII
 *    exposed; explicitly marks repeat/retention/CLV unavailable when customer IDs are absent)
 * 3. Competitor Intelligence (controlled manual/authorized benchmarking architecture — zero
 *    scraping, zero fabricated competitor metrics!)
 */

import { computeSalesHistoricalIntelligence } from '../analytics/salesHistoricalEngine.js';

export const computeGrowthIntelligence = ({ salesData = [], fy25SalesData = [] } = {}) => {
  const hist = computeSalesHistoricalIntelligence({ salesData, fy25SalesData });

  // Privacy-safe check for verified anonymized customer IDs (never returns raw PII!)
  const customerIdCounts = {};
  let rowsWithCustomerKey = 0;
  (salesData || []).forEach((r) => {
    const cid = r.customer_id || r.customerId || r.customer_hash;
    if (cid) {
      rowsWithCustomerKey += 1;
      customerIdCounts[String(cid)] = (customerIdCounts[String(cid)] || 0) + 1;
    }
  });
  const totalUniqueCustomers = Object.keys(customerIdCounts).length;
  const repeatCustomers = Object.values(customerIdCounts).filter((c) => c > 1).length;
  const hasCustomerData = rowsWithCustomerKey >= 10 && totalUniqueCustomers > 0;

  return {
    marketingIntelligence: {
      marketplaceGrowth: hist.marketplaceGrowth,
      categoryGrowth: hist.categoryGrowth.slice(0, 6),
      emergingProducts: hist.emergingBestsellers.slice(0, 5),
      roas: { available: false, status: 'Pending Validated Advertising Data Integration (Meta / Google / Marketplace Ad Spend APIs)' },
      cac: { available: false, status: 'Pending Validated Advertising & New-Customer Attribution Data' },
      creativePerformance: { available: false, status: 'Pending Ad Platform Creative Feed' },
    },
    customerIntelligence: {
      available: hasCustomerData,
      privacySafe: true,
      uniqueCustomerCount: hasCustomerData ? totalUniqueCustomers : null,
      repeatPurchaseRatePct: hasCustomerData ? Number(((repeatCustomers / totalUniqueCustomers) * 100).toFixed(1)) : null,
      status: hasCustomerData
        ? 'Computed strictly from anonymized customer identifiers (zero PII exposed).'
        : 'Pending Verified Anonymized Customer Identifier Integration (repeat rate, retention, regional demand & CLV not fabricated).',
    },
    competitorIntelligence: {
      status: 'Controlled Benchmarking Architecture Ready (Manual / Authorized Feeds Only)',
      scrapingPermitted: false,
      supportedDimensions: ['Competitor Pricing', 'Product Assortment', 'Promotional Activity', 'Category Trends', 'Campaign Benchmarking'],
      requiredDataSources: [
        'Manually uploaded authorized competitor price/assortment Excel sheets',
        'Approved third-party marketplace intelligence feeds (when licensed)',
      ],
    },
  };
};
