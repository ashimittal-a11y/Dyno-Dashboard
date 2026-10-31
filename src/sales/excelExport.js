import ExcelJS from 'exceljs';
import { normalizeChannelName } from './channelNormalization.js';

/**
 * Helper to determine gender from SKU/Item Color
 */
export function getGenderFromSku(itemColor) {
  if (!itemColor) return 'Unisex';
  const clean = String(itemColor).trim().toUpperCase();
  if (clean.length < 4) return 'Unisex';

  const secondLetter = clean.charAt(1);
  if (secondLetter === 'B') return 'Boys';
  if (secondLetter === 'G') return 'Girls';
  if (secondLetter === 'U') return 'Unisex';

  const fourthLetter = clean.charAt(3);
  if (fourthLetter === 'B') return 'Boys';
  if (fourthLetter === 'G') return 'Girls';
  if (fourthLetter === 'U') return 'Unisex';

  return 'Unisex';
}

/**
 * Format a Date object to YYYY-MM-DD string in local/IST time
 */
export function formatDateToYYYYMMDD(dateObj) {
  if (!dateObj) return '';
  const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
  if (isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Styling Constants
const FONT_FAMILY = 'Segoe UI';

const TITLE_FONT = {
  name: FONT_FAMILY,
  size: 15,
  bold: true,
  color: { argb: 'FFFFFFFF' }
};

const SUBTITLE_FONT = {
  name: FONT_FAMILY,
  size: 10,
  italic: true,
  color: { argb: 'FFE2E8F0' }
};

const SECTION_HEADER_FONT = {
  name: FONT_FAMILY,
  size: 11,
  bold: true,
  color: { argb: 'FFFFFFFF' }
};

const TABLE_HEADER_FONT = {
  name: FONT_FAMILY,
  size: 10.5,
  bold: true,
  color: { argb: 'FFFFFFFF' }
};

const DATA_FONT = {
  name: FONT_FAMILY,
  size: 10,
  color: { argb: 'FF1E293B' }
};

const TOTAL_FONT = {
  name: FONT_FAMILY,
  size: 10.5,
  bold: true,
  color: { argb: 'FF0F172A' }
};

const PRIMARY_HEADER_FILL = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF1E293B' } // Slate 800 Dark Navy
};

const PURPLE_HEADER_FILL = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF312E81' } // Deep Indigo
};

const TEAL_HEADER_FILL = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF0F766E' } // Deep Teal
};

const TOTAL_ROW_FILL = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF1F5F9' } // Very light gray/slate
};

const ZEBRA_ROW_FILL = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF8FAFC' }
};

const THIN_BORDER = {
  top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
};

const TOTAL_BORDER = {
  top: { style: 'thin', color: { argb: 'FF94A3B8' } },
  bottom: { style: 'double', color: { argb: 'FF0F172A' } },
  left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
};

/**
 * Applies auto-column widths to an ExcelJS worksheet
 */
function autoFitColumns(worksheet, minWidth = 12, maxWidth = 45) {
  worksheet.columns.forEach(column => {
    let maxLen = 0;
    column.eachCell({ includeEmpty: true }, (cell, rowNumber) => {
      // Don't size based on merged title rows
      if (rowNumber <= 3) return;
      const val = cell.value;
      if (val !== null && val !== undefined) {
        const text = typeof val === 'object' && val.text ? val.text : String(val);
        if (text.length > maxLen) {
          maxLen = text.length;
        }
      }
    });
    column.width = Math.max(minWidth, Math.min(maxWidth, maxLen + 4));
  });
}

/**
 * Core export function that generates the 4-sheet formatted Excel workbook
 */
export async function exportCompleteSalesReport({
  salesData = [],
  returnRows = [],
  filterMeta = {}
}) {
  if (!salesData || salesData.length === 0) {
    throw new Error('No sales records available for the selected filters and date range.');
  }

  // 1. Resolve Start Date and End Date for report & filename
  let startDateStr = filterMeta.startDate || '';
  let endDateStr = filterMeta.endDate || '';

  if (!startDateStr || !endDateStr) {
    // Determine min and max date from dataset
    let minTime = Infinity;
    let maxTime = -Infinity;
    salesData.forEach(row => {
      if (row.parsedDate) {
        const d = row.parsedDate instanceof Date ? row.parsedDate : new Date(row.parsedDate);
        const t = d.getTime();
        if (!isNaN(t)) {
          if (t < minTime) minTime = t;
          if (t > maxTime) maxTime = t;
        }
      }
    });

    if (minTime !== Infinity && maxTime !== -Infinity) {
      if (!startDateStr) startDateStr = formatDateToYYYYMMDD(new Date(minTime));
      if (!endDateStr) endDateStr = formatDateToYYYYMMDD(new Date(maxTime));
    } else {
      const today = formatDateToYYYYMMDD(new Date());
      if (!startDateStr) startDateStr = today;
      if (!endDateStr) endDateStr = today;
    }
  }

  const fileName = `Sales_Report_${startDateStr}_to_${endDateStr}.xlsx`;

  // 2. Compute Dashboard Overview Metrics
  const totalUnits = salesData.length;
  let totalRevenue = 0;
  const channelSet = new Set();
  const categorySet = new Set();
  const orderCodesSet = new Set();

  salesData.forEach(row => {
    const rev = typeof row.priceVal === 'number' ? row.priceVal : (parseFloat(row.priceVal) || 0);
    totalRevenue += rev;
    if (row.channel_name) channelSet.add(row.channel_name);
    if (row.categories) categorySet.add(row.categories);
    const orderId = row.orderCode || row.order_id || row.order_number;
    if (orderId) orderCodesSet.add(orderId);
  });

  const totalOrders = orderCodesSet.size > 0 ? orderCodesSet.size : totalUnits;
  const aov = totalOrders > 0 ? totalRevenue / totalOrders : 0;
  const asp = totalUnits > 0 ? totalRevenue / totalUnits : 0;

  let totalReturns = 0;
  if (Array.isArray(returnRows)) {
    returnRows.forEach(ret => {
      totalReturns += (Number(ret.return_qty) || 0);
    });
  }
  const returnRate = totalUnits > 0 ? (totalReturns / totalUnits) * 100 : 0;

  // 3. Compute Aggregations for Insights
  const byDateMap = {};
  const byChannelMap = {};
  const byDivisionMap = {};
  const byCategoryMap = {};
  const byGenderMap = { 'Girls': { revenue: 0, units: 0 }, 'Boys': { revenue: 0, units: 0 }, 'Unisex': { revenue: 0, units: 0 } };
  const bySkuMap = {};

  salesData.forEach(row => {
    const rev = typeof row.priceVal === 'number' ? row.priceVal : (parseFloat(row.priceVal) || 0);
    const dateKey = row.formattedDate || (row.parsedDate ? formatDateToYYYYMMDD(row.parsedDate) : 'Unknown');
    const channel = row.channel_name || 'OTHER';
    const division = row.division || 'Unknown';
    const category = row.categories || 'Unknown';
    const sku = row.item_color || 'Unknown';
    const gender = getGenderFromSku(sku);

    // Date
    if (!byDateMap[dateKey]) {
      byDateMap[dateKey] = {
        date: dateKey,
        fy: row.fy || filterMeta.selectedFY || '2026',
        month: row.monthName || '',
        revenue: 0,
        units: 0,
        timestamp: row.parsedDate ? new Date(row.parsedDate).getTime() : 0
      };
    }
    byDateMap[dateKey].revenue += rev;
    byDateMap[dateKey].units += 1;

    // Channel
    if (!byChannelMap[channel]) byChannelMap[channel] = { channel, revenue: 0, units: 0 };
    byChannelMap[channel].revenue += rev;
    byChannelMap[channel].units += 1;

    // Division
    if (!byDivisionMap[division]) byDivisionMap[division] = { division, revenue: 0, units: 0 };
    byDivisionMap[division].revenue += rev;
    byDivisionMap[division].units += 1;

    // Category
    if (!byCategoryMap[category]) byCategoryMap[category] = { category, revenue: 0, units: 0 };
    byCategoryMap[category].revenue += rev;
    byCategoryMap[category].units += 1;

    // Gender
    byGenderMap[gender].revenue += rev;
    byGenderMap[gender].units += 1;

    // SKU
    if (!bySkuMap[sku]) {
      bySkuMap[sku] = {
        sku,
        division,
        category,
        revenue: 0,
        units: 0
      };
    }
    bySkuMap[sku].revenue += rev;
    bySkuMap[sku].units += 1;
  });

  const dateRows = Object.values(byDateMap).sort((a, b) => a.timestamp - b.timestamp);
  const channelRows = Object.values(byChannelMap).sort((a, b) => b.revenue - a.revenue);
  const divisionRows = Object.values(byDivisionMap).sort((a, b) => b.revenue - a.revenue);
  const categoryRows = Object.values(byCategoryMap).sort((a, b) => b.revenue - a.revenue);
  const genderRows = Object.entries(byGenderMap)
    .map(([gender, data]) => ({ gender, ...data }))
    .filter(g => g.units > 0)
    .sort((a, b) => b.revenue - a.revenue);

  const topSkusByRevenue = Object.values(bySkuMap).sort((a, b) => b.revenue - a.revenue).slice(0, 15);
  const topSkusByUnits = Object.values(bySkuMap).sort((a, b) => b.units - a.units).slice(0, 15);

  // 4. Initialize Workbook
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Dyno Intelligence Platform';
  workbook.lastModifiedBy = 'Dyno Dashboard';
  workbook.created = new Date();
  workbook.modified = new Date();

  // ==========================================
  // SHEET 1: Sales Overview
  // ==========================================
  const ws1 = workbook.addWorksheet('Sales Overview', {
    views: [{ showGridLines: true }]
  });

  // Header Title
  ws1.mergeCells('A1:E1');
  const titleCell = ws1.getCell('A1');
  titleCell.value = 'DYNO SALES & MERCHANDISING INTELLIGENCE PLATFORM';
  titleCell.font = TITLE_FONT;
  titleCell.fill = PRIMARY_HEADER_FILL;
  titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
  ws1.getRow(1).height = 34;

  ws1.mergeCells('A2:E2');
  const subCell = ws1.getCell('A2');
  subCell.value = `Executive Sales Overview Report | Selected Range: ${startDateStr} to ${endDateStr}`;
  subCell.font = SUBTITLE_FONT;
  subCell.fill = PURPLE_HEADER_FILL;
  subCell.alignment = { vertical: 'middle', horizontal: 'center' };
  ws1.getRow(2).height = 22;

  // Filter Metadata block
  ws1.addRow([]);
  const metaStartRow = 4;
  const metaEntries = [
    ['Report Period (Start Date)', startDateStr, 'Fiscal Year', filterMeta.selectedFY || '2026'],
    ['Report Period (End Date)', endDateStr, 'Active Divisions', filterMeta.selectedDivision || 'All Divisions'],
    ['Active Channels', filterMeta.selectedChannels?.length ? filterMeta.selectedChannels.join(', ') : 'All Channels', 'Export Generated At', new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' IST'],
    ['Active Categories', filterMeta.selectedCategories?.length ? filterMeta.selectedCategories.join(', ') : 'All Categories', 'Total Raw Records Ingested', totalUnits]
  ];

  metaEntries.forEach(entry => {
    const r = ws1.addRow(entry);
    r.font = DATA_FONT;
    r.getCell(1).font = { ...DATA_FONT, bold: true, color: { argb: 'FF475569' } };
    r.getCell(3).font = { ...DATA_FONT, bold: true, color: { argb: 'FF475569' } };
    r.getCell(1).fill = ZEBRA_ROW_FILL;
    r.getCell(3).fill = ZEBRA_ROW_FILL;
    r.getCell(1).border = THIN_BORDER;
    r.getCell(2).border = THIN_BORDER;
    r.getCell(3).border = THIN_BORDER;
    r.getCell(4).border = THIN_BORDER;
  });

  ws1.addRow([]);

  // Key KPI Overview Table
  const kpiHeaderRow = ws1.addRow(['KEY PERFORMANCE INDICATOR (KPI)', 'METRIC VALUE', 'UNIT / FORMAT', 'DESCRIPTION & BENCHMARK']);
  kpiHeaderRow.height = 26;
  kpiHeaderRow.eachCell(cell => {
    cell.font = TABLE_HEADER_FONT;
    cell.fill = PURPLE_HEADER_FILL;
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = THIN_BORDER;
  });

  const kpis = [
    ['Total Gross Revenue', totalRevenue, '₹ Currency', 'Gross sales value across all channels in date range'],
    ['Total Units Sold', totalUnits, 'Units', 'Net count of physical line items sold'],
    ['Total Sales Orders', totalOrders, 'Orders', 'Distinct order count processed in period'],
    ['Average Order Value (AOV)', aov, '₹ / Order', 'Mean revenue generated per unique customer order'],
    ['Average Selling Price (ASP)', asp, '₹ / Unit', 'Weighted average net selling price per individual unit'],
    ['Total Return Units', totalReturns, 'Units', 'Recorded customer return / cancellation units'],
    ['Overall Return Rate', returnRate / 100, '% Percentage', 'Ratio of returned units to total sales volume'],
    ['Active Sales Channels', channelSet.size, 'Channels', 'Count of unique marketplaces & D2C stores contributing sales'],
    ['Active SKU Categories', categorySet.size, 'Categories', 'Number of diverse merchandise product categories sold']
  ];

  kpis.forEach(([name, val, unit, desc], idx) => {
    const r = ws1.addRow([name, val, unit, desc]);
    r.height = 22;
    r.font = DATA_FONT;
    r.getCell(1).font = { ...DATA_FONT, bold: true };
    r.getCell(1).border = THIN_BORDER;
    r.getCell(2).border = THIN_BORDER;
    r.getCell(3).border = THIN_BORDER;
    r.getCell(4).border = THIN_BORDER;

    if (idx % 2 === 1) {
      r.getCell(1).fill = ZEBRA_ROW_FILL;
      r.getCell(2).fill = ZEBRA_ROW_FILL;
      r.getCell(3).fill = ZEBRA_ROW_FILL;
      r.getCell(4).fill = ZEBRA_ROW_FILL;
    }

    // Number formatting
    if (unit === '₹ Currency' || unit === '₹ / Order' || unit === '₹ / Unit') {
      r.getCell(2).numFmt = '₹#,##0.00';
      r.getCell(2).alignment = { horizontal: 'right' };
    } else if (unit === '% Percentage') {
      r.getCell(2).numFmt = '0.0%';
      r.getCell(2).alignment = { horizontal: 'right' };
    } else {
      r.getCell(2).numFmt = '#,##0';
      r.getCell(2).alignment = { horizontal: 'right' };
    }
  });

  // Channel Contribution Summary Table on Sheet 1
  ws1.addRow([]);
  const channelSumHeader = ws1.addRow(['Channel', 'Revenue (₹)', 'Units Sold', 'ASP (₹)', '% Revenue Share']);
  channelSumHeader.height = 24;
  channelSumHeader.eachCell(cell => {
    cell.font = TABLE_HEADER_FONT;
    cell.fill = TEAL_HEADER_FILL;
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = THIN_BORDER;
  });

  channelRows.forEach((ch, idx) => {
    const chShare = totalRevenue > 0 ? ch.revenue / totalRevenue : 0;
    const chAsp = ch.units > 0 ? ch.revenue / ch.units : 0;
    const r = ws1.addRow([ch.channel, ch.revenue, ch.units, chAsp, chShare]);
    r.height = 20;
    r.font = DATA_FONT;
    r.getCell(1).border = THIN_BORDER;
    r.getCell(2).border = THIN_BORDER;
    r.getCell(3).border = THIN_BORDER;
    r.getCell(4).border = THIN_BORDER;
    r.getCell(5).border = THIN_BORDER;

    r.getCell(2).numFmt = '₹#,##0.00';
    r.getCell(3).numFmt = '#,##0';
    r.getCell(4).numFmt = '₹#,##0.00';
    r.getCell(5).numFmt = '0.0%';

    if (idx % 2 === 1) {
      r.eachCell(c => c.fill = ZEBRA_ROW_FILL);
    }
  });

  // Channel summary total row
  const chTotRow = ws1.addRow(['Total All Channels', totalRevenue, totalUnits, asp, 1.0]);
  chTotRow.height = 22;
  chTotRow.font = TOTAL_FONT;
  chTotRow.eachCell(c => {
    c.fill = TOTAL_ROW_FILL;
    c.border = TOTAL_BORDER;
  });
  chTotRow.getCell(2).numFmt = '₹#,##0.00';
  chTotRow.getCell(3).numFmt = '#,##0';
  chTotRow.getCell(4).numFmt = '₹#,##0.00';
  chTotRow.getCell(5).numFmt = '0.0%';

  autoFitColumns(ws1, 14, 50);

  // ==========================================
  // SHEET 2: Revenue Insights
  // ==========================================
  const ws2 = workbook.addWorksheet('Revenue Insights', {
    views: [{ showGridLines: true }]
  });

  // Title
  ws2.mergeCells('A1:G1');
  const titleCell2 = ws2.getCell('A1');
  titleCell2.value = 'REVENUE INSIGHTS & MULTI-DIMENSIONAL FINANCIAL BREAKDOWN';
  titleCell2.font = TITLE_FONT;
  titleCell2.fill = PRIMARY_HEADER_FILL;
  titleCell2.alignment = { vertical: 'middle', horizontal: 'center' };
  ws2.getRow(1).height = 32;

  ws2.mergeCells('A2:G2');
  const subCell2 = ws2.getCell('A2');
  subCell2.value = `Date Range: ${startDateStr} to ${endDateStr} | Total Filtered Revenue: ₹${totalRevenue.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  subCell2.font = SUBTITLE_FONT;
  subCell2.fill = PURPLE_HEADER_FILL;
  subCell2.alignment = { vertical: 'middle', horizontal: 'center' };
  ws2.getRow(2).height = 20;

  ws2.addRow([]);

  // Section 1: Revenue by Date
  const dateSecHeader = ws2.addRow(['1. Revenue Breakdown by Date']);
  dateSecHeader.font = { ...SECTION_HEADER_FONT, color: { argb: 'FF1E293B' }, size: 12 };

  const dateHeader = ws2.addRow(['Date', 'Fiscal Year', 'Month', 'Revenue (₹)', 'Units Sold', 'ASP (₹)', '% of Revenue']);
  dateHeader.height = 24;
  dateHeader.eachCell(c => {
    c.font = TABLE_HEADER_FONT;
    c.fill = PRIMARY_HEADER_FILL;
    c.alignment = { vertical: 'middle', horizontal: 'center' };
    c.border = THIN_BORDER;
  });

  dateRows.forEach((item, idx) => {
    const itemAsp = item.units > 0 ? item.revenue / item.units : 0;
    const share = totalRevenue > 0 ? item.revenue / totalRevenue : 0;
    const r = ws2.addRow([item.date, item.fy, item.month, item.revenue, item.units, itemAsp, share]);
    r.font = DATA_FONT;
    r.height = 20;
    r.eachCell(c => c.border = THIN_BORDER);
    r.getCell(4).numFmt = '₹#,##0.00';
    r.getCell(5).numFmt = '#,##0';
    r.getCell(6).numFmt = '₹#,##0.00';
    r.getCell(7).numFmt = '0.0%';
    if (idx % 2 === 1) r.eachCell(c => c.fill = ZEBRA_ROW_FILL);
  });

  // Date Total Row
  const dateTot = ws2.addRow(['Total by Date', '-', '-', totalRevenue, totalUnits, asp, 1.0]);
  dateTot.height = 22;
  dateTot.font = TOTAL_FONT;
  dateTot.eachCell(c => {
    c.fill = TOTAL_ROW_FILL;
    c.border = TOTAL_BORDER;
  });
  dateTot.getCell(4).numFmt = '₹#,##0.00';
  dateTot.getCell(5).numFmt = '#,##0';
  dateTot.getCell(6).numFmt = '₹#,##0.00';
  dateTot.getCell(7).numFmt = '0.0%';

  ws2.addRow([]);

  // Section 2: Revenue by Channel & Division side-by-side or stacked
  const channelSecHeader = ws2.addRow(['2. Revenue Breakdown by Channel']);
  channelSecHeader.font = { ...SECTION_HEADER_FONT, color: { argb: 'FF1E293B' }, size: 12 };

  const chHeader2 = ws2.addRow(['Channel', 'Revenue (₹)', 'Units Sold', 'ASP (₹)', '% Contribution']);
  chHeader2.height = 24;
  chHeader2.eachCell(c => {
    c.font = TABLE_HEADER_FONT;
    c.fill = PURPLE_HEADER_FILL;
    c.alignment = { vertical: 'middle', horizontal: 'center' };
    c.border = THIN_BORDER;
  });

  channelRows.forEach((ch, idx) => {
    const chShare = totalRevenue > 0 ? ch.revenue / totalRevenue : 0;
    const chAsp = ch.units > 0 ? ch.revenue / ch.units : 0;
    const r = ws2.addRow([ch.channel, ch.revenue, ch.units, chAsp, chShare]);
    r.font = DATA_FONT;
    r.height = 20;
    r.eachCell(c => c.border = THIN_BORDER);
    r.getCell(2).numFmt = '₹#,##0.00';
    r.getCell(3).numFmt = '#,##0';
    r.getCell(4).numFmt = '₹#,##0.00';
    r.getCell(5).numFmt = '0.0%';
    if (idx % 2 === 1) r.eachCell(c => c.fill = ZEBRA_ROW_FILL);
  });

  const chTot2 = ws2.addRow(['Total Channels', totalRevenue, totalUnits, asp, 1.0]);
  chTot2.height = 22;
  chTot2.font = TOTAL_FONT;
  chTot2.eachCell(c => {
    c.fill = TOTAL_ROW_FILL;
    c.border = TOTAL_BORDER;
  });
  chTot2.getCell(2).numFmt = '₹#,##0.00';
  chTot2.getCell(3).numFmt = '#,##0';
  chTot2.getCell(4).numFmt = '₹#,##0.00';
  chTot2.getCell(5).numFmt = '0.0%';

  ws2.addRow([]);

  // Section 3: Revenue by Division & Category
  const divSecHeader = ws2.addRow(['3. Revenue Breakdown by Merchandise Division']);
  divSecHeader.font = { ...SECTION_HEADER_FONT, color: { argb: 'FF1E293B' }, size: 12 };

  const divHeader = ws2.addRow(['Division', 'Revenue (₹)', 'Units Sold', 'ASP (₹)', '% Contribution']);
  divHeader.height = 24;
  divHeader.eachCell(c => {
    c.font = TABLE_HEADER_FONT;
    c.fill = TEAL_HEADER_FILL;
    c.alignment = { vertical: 'middle', horizontal: 'center' };
    c.border = THIN_BORDER;
  });

  divisionRows.forEach((div, idx) => {
    const divShare = totalRevenue > 0 ? div.revenue / totalRevenue : 0;
    const divAsp = div.units > 0 ? div.revenue / div.units : 0;
    const r = ws2.addRow([div.division, div.revenue, div.units, divAsp, divShare]);
    r.font = DATA_FONT;
    r.height = 20;
    r.eachCell(c => c.border = THIN_BORDER);
    r.getCell(2).numFmt = '₹#,##0.00';
    r.getCell(3).numFmt = '#,##0';
    r.getCell(4).numFmt = '₹#,##0.00';
    r.getCell(5).numFmt = '0.0%';
    if (idx % 2 === 1) r.eachCell(c => c.fill = ZEBRA_ROW_FILL);
  });

  const divTot = ws2.addRow(['Total Divisions', totalRevenue, totalUnits, asp, 1.0]);
  divTot.height = 22;
  divTot.font = TOTAL_FONT;
  divTot.eachCell(c => {
    c.fill = TOTAL_ROW_FILL;
    c.border = TOTAL_BORDER;
  });
  divTot.getCell(2).numFmt = '₹#,##0.00';
  divTot.getCell(3).numFmt = '#,##0';
  divTot.getCell(4).numFmt = '₹#,##0.00';
  divTot.getCell(5).numFmt = '0.0%';

  ws2.addRow([]);

  // Section 4: Revenue by Category
  const catSecHeader = ws2.addRow(['4. Revenue Breakdown by Category (Top Categories)']);
  catSecHeader.font = { ...SECTION_HEADER_FONT, color: { argb: 'FF1E293B' }, size: 12 };

  const catHeader = ws2.addRow(['Category', 'Revenue (₹)', 'Units Sold', 'ASP (₹)', '% Contribution']);
  catHeader.height = 24;
  catHeader.eachCell(c => {
    c.font = TABLE_HEADER_FONT;
    c.fill = PRIMARY_HEADER_FILL;
    c.alignment = { vertical: 'middle', horizontal: 'center' };
    c.border = THIN_BORDER;
  });

  categoryRows.forEach((cat, idx) => {
    const catShare = totalRevenue > 0 ? cat.revenue / totalRevenue : 0;
    const catAsp = cat.units > 0 ? cat.revenue / cat.units : 0;
    const r = ws2.addRow([cat.category, cat.revenue, cat.units, catAsp, catShare]);
    r.font = DATA_FONT;
    r.height = 20;
    r.eachCell(c => c.border = THIN_BORDER);
    r.getCell(2).numFmt = '₹#,##0.00';
    r.getCell(3).numFmt = '#,##0';
    r.getCell(4).numFmt = '₹#,##0.00';
    r.getCell(5).numFmt = '0.0%';
    if (idx % 2 === 1) r.eachCell(c => c.fill = ZEBRA_ROW_FILL);
  });

  const catTot = ws2.addRow(['Total Categories', totalRevenue, totalUnits, asp, 1.0]);
  catTot.height = 22;
  catTot.font = TOTAL_FONT;
  catTot.eachCell(c => {
    c.fill = TOTAL_ROW_FILL;
    c.border = TOTAL_BORDER;
  });
  catTot.getCell(2).numFmt = '₹#,##0.00';
  catTot.getCell(3).numFmt = '#,##0';
  catTot.getCell(4).numFmt = '₹#,##0.00';
  catTot.getCell(5).numFmt = '0.0%';

  ws2.addRow([]);

  // Section 5: Top 15 Products by Revenue
  const topSkuSecHeader = ws2.addRow(['5. Top 15 Highest Revenue Products']);
  topSkuSecHeader.font = { ...SECTION_HEADER_FONT, color: { argb: 'FF1E293B' }, size: 12 };

  const topSkuHeader = ws2.addRow(['Rank', 'Product SKU / Color', 'Division', 'Category', 'Revenue (₹)', 'Units Sold', 'ASP (₹)']);
  topSkuHeader.height = 24;
  topSkuHeader.eachCell(c => {
    c.font = TABLE_HEADER_FONT;
    c.fill = PURPLE_HEADER_FILL;
    c.alignment = { vertical: 'middle', horizontal: 'center' };
    c.border = THIN_BORDER;
  });

  topSkusByRevenue.forEach((skuItem, idx) => {
    const itemAsp = skuItem.units > 0 ? skuItem.revenue / skuItem.units : 0;
    const r = ws2.addRow([idx + 1, skuItem.sku, skuItem.division, skuItem.category, skuItem.revenue, skuItem.units, itemAsp]);
    r.font = DATA_FONT;
    r.height = 20;
    r.eachCell(c => c.border = THIN_BORDER);
    r.getCell(1).alignment = { horizontal: 'center' };
    r.getCell(5).numFmt = '₹#,##0.00';
    r.getCell(6).numFmt = '#,##0';
    r.getCell(7).numFmt = '₹#,##0.00';
    if (idx % 2 === 1) r.eachCell(c => c.fill = ZEBRA_ROW_FILL);
  });

  autoFitColumns(ws2, 14, 45);

  // ==========================================
  // SHEET 3: Unit Insights
  // ==========================================
  const ws3 = workbook.addWorksheet('Unit Insights', {
    views: [{ showGridLines: true }]
  });

  // Title
  ws3.mergeCells('A1:G1');
  const titleCell3 = ws3.getCell('A1');
  titleCell3.value = 'UNIT INSIGHTS & SALES VOLUME INTELLIGENCE';
  titleCell3.font = TITLE_FONT;
  titleCell3.fill = PRIMARY_HEADER_FILL;
  titleCell3.alignment = { vertical: 'middle', horizontal: 'center' };
  ws3.getRow(1).height = 32;

  ws3.mergeCells('A2:G2');
  const subCell3 = ws3.getCell('A2');
  subCell3.value = `Date Range: ${startDateStr} to ${endDateStr} | Total Volume: ${totalUnits.toLocaleString('en-IN')} units sold`;
  subCell3.font = SUBTITLE_FONT;
  subCell3.fill = TEAL_HEADER_FILL;
  subCell3.alignment = { vertical: 'middle', horizontal: 'center' };
  ws3.getRow(2).height = 20;

  ws3.addRow([]);

  // Section 1: Units by Date
  const dateUnitsSec = ws3.addRow(['1. Unit Sales Volume by Date']);
  dateUnitsSec.font = { ...SECTION_HEADER_FONT, color: { argb: 'FF1E293B' }, size: 12 };

  const dateUnitsHeader = ws3.addRow(['Date', 'Fiscal Year', 'Month', 'Units Sold', '% of Total Units', 'Revenue (₹)', 'ASP (₹)']);
  dateUnitsHeader.height = 24;
  dateUnitsHeader.eachCell(c => {
    c.font = TABLE_HEADER_FONT;
    c.fill = PRIMARY_HEADER_FILL;
    c.alignment = { vertical: 'middle', horizontal: 'center' };
    c.border = THIN_BORDER;
  });

  dateRows.forEach((item, idx) => {
    const itemAsp = item.units > 0 ? item.revenue / item.units : 0;
    const unitShare = totalUnits > 0 ? item.units / totalUnits : 0;
    const r = ws3.addRow([item.date, item.fy, item.month, item.units, unitShare, item.revenue, itemAsp]);
    r.font = DATA_FONT;
    r.height = 20;
    r.eachCell(c => c.border = THIN_BORDER);
    r.getCell(4).numFmt = '#,##0';
    r.getCell(5).numFmt = '0.0%';
    r.getCell(6).numFmt = '₹#,##0.00';
    r.getCell(7).numFmt = '₹#,##0.00';
    if (idx % 2 === 1) r.eachCell(c => c.fill = ZEBRA_ROW_FILL);
  });

  const dateUnitsTot = ws3.addRow(['Total by Date', '-', '-', totalUnits, 1.0, totalRevenue, asp]);
  dateUnitsTot.height = 22;
  dateUnitsTot.font = TOTAL_FONT;
  dateUnitsTot.eachCell(c => {
    c.fill = TOTAL_ROW_FILL;
    c.border = TOTAL_BORDER;
  });
  dateUnitsTot.getCell(4).numFmt = '#,##0';
  dateUnitsTot.getCell(5).numFmt = '0.0%';
  dateUnitsTot.getCell(6).numFmt = '₹#,##0.00';
  dateUnitsTot.getCell(7).numFmt = '₹#,##0.00';

  ws3.addRow([]);

  // Section 2: Units by Channel
  const channelUnitsSec = ws3.addRow(['2. Unit Volume Breakdown by Channel']);
  channelUnitsSec.font = { ...SECTION_HEADER_FONT, color: { argb: 'FF1E293B' }, size: 12 };

  const chUnitsHeader = ws3.addRow(['Channel', 'Units Sold', '% Volume Share', 'Revenue (₹)', 'ASP (₹)']);
  chUnitsHeader.height = 24;
  chUnitsHeader.eachCell(c => {
    c.font = TABLE_HEADER_FONT;
    c.fill = PURPLE_HEADER_FILL;
    c.alignment = { vertical: 'middle', horizontal: 'center' };
    c.border = THIN_BORDER;
  });

  const channelUnitsSorted = [...channelRows].sort((a, b) => b.units - a.units);
  channelUnitsSorted.forEach((ch, idx) => {
    const chShare = totalUnits > 0 ? ch.units / totalUnits : 0;
    const chAsp = ch.units > 0 ? ch.revenue / ch.units : 0;
    const r = ws3.addRow([ch.channel, ch.units, chShare, ch.revenue, chAsp]);
    r.font = DATA_FONT;
    r.height = 20;
    r.eachCell(c => c.border = THIN_BORDER);
    r.getCell(2).numFmt = '#,##0';
    r.getCell(3).numFmt = '0.0%';
    r.getCell(4).numFmt = '₹#,##0.00';
    r.getCell(5).numFmt = '₹#,##0.00';
    if (idx % 2 === 1) r.eachCell(c => c.fill = ZEBRA_ROW_FILL);
  });

  const chUnitsTot = ws3.addRow(['Total Channels', totalUnits, 1.0, totalRevenue, asp]);
  chUnitsTot.height = 22;
  chUnitsTot.font = TOTAL_FONT;
  chUnitsTot.eachCell(c => {
    c.fill = TOTAL_ROW_FILL;
    c.border = TOTAL_BORDER;
  });
  chUnitsTot.getCell(2).numFmt = '#,##0';
  chUnitsTot.getCell(3).numFmt = '0.0%';
  chUnitsTot.getCell(4).numFmt = '₹#,##0.00';
  chUnitsTot.getCell(5).numFmt = '₹#,##0.00';

  ws3.addRow([]);

  // Section 3: Units by Division
  const divUnitsSec = ws3.addRow(['3. Unit Volume by Merchandise Division']);
  divUnitsSec.font = { ...SECTION_HEADER_FONT, color: { argb: 'FF1E293B' }, size: 12 };

  const divUnitsHeader = ws3.addRow(['Division', 'Units Sold', '% Volume Share', 'Revenue (₹)', 'ASP (₹)']);
  divUnitsHeader.height = 24;
  divUnitsHeader.eachCell(c => {
    c.font = TABLE_HEADER_FONT;
    c.fill = TEAL_HEADER_FILL;
    c.alignment = { vertical: 'middle', horizontal: 'center' };
    c.border = THIN_BORDER;
  });

  const divisionUnitsSorted = [...divisionRows].sort((a, b) => b.units - a.units);
  divisionUnitsSorted.forEach((div, idx) => {
    const divShare = totalUnits > 0 ? div.units / totalUnits : 0;
    const divAsp = div.units > 0 ? div.revenue / div.units : 0;
    const r = ws3.addRow([div.division, div.units, divShare, div.revenue, divAsp]);
    r.font = DATA_FONT;
    r.height = 20;
    r.eachCell(c => c.border = THIN_BORDER);
    r.getCell(2).numFmt = '#,##0';
    r.getCell(3).numFmt = '0.0%';
    r.getCell(4).numFmt = '₹#,##0.00';
    r.getCell(5).numFmt = '₹#,##0.00';
    if (idx % 2 === 1) r.eachCell(c => c.fill = ZEBRA_ROW_FILL);
  });

  const divUnitsTot = ws3.addRow(['Total Divisions', totalUnits, 1.0, totalRevenue, asp]);
  divUnitsTot.height = 22;
  divUnitsTot.font = TOTAL_FONT;
  divUnitsTot.eachCell(c => {
    c.fill = TOTAL_ROW_FILL;
    c.border = TOTAL_BORDER;
  });
  divUnitsTot.getCell(2).numFmt = '#,##0';
  divUnitsTot.getCell(3).numFmt = '0.0%';
  divUnitsTot.getCell(4).numFmt = '₹#,##0.00';
  divUnitsTot.getCell(5).numFmt = '₹#,##0.00';

  ws3.addRow([]);

  // Section 4: Units by Gender
  const genderSec = ws3.addRow(['4. Unit Volume Breakdown by Gender']);
  genderSec.font = { ...SECTION_HEADER_FONT, color: { argb: 'FF1E293B' }, size: 12 };

  const genderHeader = ws3.addRow(['Gender', 'Units Sold', '% Volume Share', 'Revenue (₹)', 'ASP (₹)']);
  genderHeader.height = 24;
  genderHeader.eachCell(c => {
    c.font = TABLE_HEADER_FONT;
    c.fill = PRIMARY_HEADER_FILL;
    c.alignment = { vertical: 'middle', horizontal: 'center' };
    c.border = THIN_BORDER;
  });

  const genderSortedUnits = [...genderRows].sort((a, b) => b.units - a.units);
  genderSortedUnits.forEach((g, idx) => {
    const gShare = totalUnits > 0 ? g.units / totalUnits : 0;
    const gAsp = g.units > 0 ? g.revenue / g.units : 0;
    const r = ws3.addRow([g.gender, g.units, gShare, g.revenue, gAsp]);
    r.font = DATA_FONT;
    r.height = 20;
    r.eachCell(c => c.border = THIN_BORDER);
    r.getCell(2).numFmt = '#,##0';
    r.getCell(3).numFmt = '0.0%';
    r.getCell(4).numFmt = '₹#,##0.00';
    r.getCell(5).numFmt = '₹#,##0.00';
    if (idx % 2 === 1) r.eachCell(c => c.fill = ZEBRA_ROW_FILL);
  });

  const genderTot = ws3.addRow(['Total Gender Demographics', totalUnits, 1.0, totalRevenue, asp]);
  genderTot.height = 22;
  genderTot.font = TOTAL_FONT;
  genderTot.eachCell(c => {
    c.fill = TOTAL_ROW_FILL;
    c.border = TOTAL_BORDER;
  });
  genderTot.getCell(2).numFmt = '#,##0';
  genderTot.getCell(3).numFmt = '0.0%';
  genderTot.getCell(4).numFmt = '₹#,##0.00';
  genderTot.getCell(5).numFmt = '₹#,##0.00';

  ws3.addRow([]);

  // Section 5: Top 15 Products by Volume
  const topSkuUnitSec = ws3.addRow(['5. Top 15 Products by Sales Volume (Bestsellers)']);
  topSkuUnitSec.font = { ...SECTION_HEADER_FONT, color: { argb: 'FF1E293B' }, size: 12 };

  const topSkuUnitHeader = ws3.addRow(['Rank', 'Product SKU / Color', 'Division', 'Category', 'Units Sold', 'Revenue (₹)', 'ASP (₹)']);
  topSkuUnitHeader.height = 24;
  topSkuUnitHeader.eachCell(c => {
    c.font = TABLE_HEADER_FONT;
    c.fill = PURPLE_HEADER_FILL;
    c.alignment = { vertical: 'middle', horizontal: 'center' };
    c.border = THIN_BORDER;
  });

  topSkusByUnits.forEach((skuItem, idx) => {
    const itemAsp = skuItem.units > 0 ? skuItem.revenue / skuItem.units : 0;
    const r = ws3.addRow([idx + 1, skuItem.sku, skuItem.division, skuItem.category, skuItem.units, skuItem.revenue, itemAsp]);
    r.font = DATA_FONT;
    r.height = 20;
    r.eachCell(c => c.border = THIN_BORDER);
    r.getCell(1).alignment = { horizontal: 'center' };
    r.getCell(5).numFmt = '#,##0';
    r.getCell(6).numFmt = '₹#,##0.00';
    r.getCell(7).numFmt = '₹#,##0.00';
    if (idx % 2 === 1) r.eachCell(c => c.fill = ZEBRA_ROW_FILL);
  });

  autoFitColumns(ws3, 14, 45);

  // ==========================================
  // SHEET 4: Detailed Sales Data
  // ==========================================
  const ws4 = workbook.addWorksheet('Detailed Sales Data', {
    views: [
      {
        state: 'frozen',
        xSplit: 0,
        ySplit: 1,
        topLeftCell: 'A2',
        activeCell: 'A2',
        showGridLines: true
      }
    ]
  });

  const detailHeaders = [
    'Order Code',
    'Item Code',
    'Order Date',
    'Formatted Date',
    'Fiscal Year',
    'Month',
    'Channel',
    'SKU / Item Color',
    'Category',
    'Division',
    'Gender',
    'Size',
    'MRP (₹)',
    'Selling Price (₹)'
  ];

  const detailHeaderRow = ws4.addRow(detailHeaders);
  detailHeaderRow.height = 26;
  detailHeaderRow.eachCell(c => {
    c.font = TABLE_HEADER_FONT;
    c.fill = PRIMARY_HEADER_FILL;
    c.alignment = { vertical: 'middle', horizontal: 'center' };
    c.border = THIN_BORDER;
  });

  salesData.forEach((row, idx) => {
    const orderCode = row.orderCode || row.order_id || row.order_number || '-';
    const itemCode = row.orderItemCode || row.item_code || '-';
    const dateFormatted = row.parsedDate ? formatDateToYYYYMMDD(row.parsedDate) : (row.formattedDate || '-');
    const formattedDate = row.formattedDate || '-';
    const fy = row.fy || filterMeta.selectedFY || '2026';
    const month = row.monthName || '-';
    const channel = row.channel_name || '-';
    const sku = row.item_color || '-';
    const category = row.categories || '-';
    const division = row.division || '-';
    const gender = getGenderFromSku(sku);
    const size = row.item_type_size || '-';
    const mrp = typeof row.mrp === 'number' ? row.mrp : (parseFloat(row.mrp) || row.priceVal || 0);
    const sp = typeof row.priceVal === 'number' ? row.priceVal : (parseFloat(row.priceVal) || 0);

    const r = ws4.addRow([
      orderCode,
      itemCode,
      dateFormatted,
      formattedDate,
      fy,
      month,
      channel,
      sku,
      category,
      division,
      gender,
      size,
      mrp,
      sp
    ]);

    r.height = 19;
    r.font = DATA_FONT;
    r.eachCell(c => c.border = THIN_BORDER);

    // Number formats
    r.getCell(13).numFmt = '₹#,##0.00';
    r.getCell(14).numFmt = '₹#,##0.00';

    if (idx % 2 === 1) {
      r.eachCell(c => c.fill = ZEBRA_ROW_FILL);
    }
  });

  // Enable AutoFilter on detailed sheet
  ws4.autoFilter = {
    from: 'A1',
    to: `N${salesData.length + 1}`
  };

  autoFitColumns(ws4, 12, 35);

  // 5. Generate and Trigger Download
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const downloadUrl = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = downloadUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(downloadUrl);

  return {
    fileName,
    totalRecords: salesData.length,
    totalRevenue,
    startDate: startDateStr,
    endDate: endDateStr
  };
}
