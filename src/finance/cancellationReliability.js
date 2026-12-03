/**
 * Dyno Dashboard — DYNO 2.0 Phase 2A.4 Cancellation Data Reliability Module.
 *
 * Guarantees:
 * - Preserves `is_manual_upload` and source metadata across Supabase-style hydration,
 *   browser reload, login/logout, multi-session loads, and month/channel filtering.
 * - Introduces 6 explicit cancellation data availability states so missing files are
 *   NEVER silently interpreted as confirmed zero.
 * - Prevents July default fallback data from leaking to any other month or channel.
 * - Strictly locks November 2026 as an APPROVED_BUSINESS_EXCEPTION (0 units, ₹0):
 *   no uploaded, cached, or synchronized record may override November 2026 zero.
 * - Never fetches cancellation data from Uniware.
 */

import { normalizeChannelName } from '../sales/channelNormalization.js';

export const CANCELLATION_AVAILABILITY_STATES = Object.freeze({
  DATA_AVAILABLE: 'DATA_AVAILABLE',
  CONFIRMED_ZERO: 'CONFIRMED_ZERO',
  MISSING_SOURCE_FILE: 'MISSING_SOURCE_FILE',
  INCOMPLETE_UPLOAD: 'INCOMPLETE_UPLOAD',
  INVALID_SOURCE_FILE: 'INVALID_SOURCE_FILE',
  APPROVED_BUSINESS_EXCEPTION: 'APPROVED_BUSINESS_EXCEPTION',
});

export const AVAILABILITY_LABELS = Object.freeze({
  DATA_AVAILABLE: 'Data Available',
  CONFIRMED_ZERO: 'Confirmed Zero',
  MISSING_SOURCE_FILE: 'Missing Source File',
  INCOMPLETE_UPLOAD: 'Incomplete Upload',
  INVALID_SOURCE_FILE: 'Invalid Source File',
  APPROVED_BUSINESS_EXCEPTION: 'Approved Business Exception (Zero)',
});

/**
 * Checks whether a (month, year/fy) pair refers to the protected November 2026 exception.
 */
export const isNovember2026Exception = (month, yearOrFy = '2026') => {
  const m = String(month || '').trim().toLowerCase();
  const y = String(yearOrFy || '2026').trim();
  return (m === 'november' || m === 'nov') && y === '2026';
};

/**
 * Hydrates a persisted cancellation row (from Supabase uploaded_files, cache, or API)
 * WITHOUT dropping `is_manual_upload` or provenance metadata.
 */
export const hydrateCancellationRow = (row, fileMeta = {}) => {
  if (!row || typeof row !== 'object') return null;

  let dateObj = null;
  if (row.parsedDate instanceof Date && !Number.isNaN(row.parsedDate.getTime())) {
    dateObj = row.parsedDate;
  } else if (row.parsedDate) {
    const d = new Date(row.parsedDate);
    if (!Number.isNaN(d.getTime())) dateObj = d;
  }

  const sku = row.item_sku || row.itemSku || row.barcode || '';
  const itemColor = row.item_color || row.itemcolor || row.itemName || 'Unknown';
  const units = parseFloat(row.units ?? row.cancelledQuantity ?? row.quantity ?? 1) || 0;
  const price = parseFloat(row.price ?? row.new_sp ?? row.priceVal ?? row.sellingPrice ?? row.totalPrice ?? 0) || 0;
  const monthName = row.monthName || row.month || 'Unknown';
  const fy = String(row.fy || row.year || '2026');

  // Preserve explicit manual-upload provenance across hydration/reload/sessions
  const isManualUpload = row.is_manual_upload === true;

  return {
    order_code: row.order_code || row.orderCode || row.displayOrderCode || '',
    order_item_code: row.order_item_code || row.orderItemCode || row.code || '',
    parsedDate: dateObj,
    cancellation_date: row.cancellation_date || (dateObj ? dateObj.toISOString() : null),
    monthName,
    formattedDate: row.formattedDate || 'Unknown',
    month: row.month || monthName,
    fy,
    year: String(row.year || fy),
    channel_name: normalizeChannelName(row.channel_name || row.channel || row.raw_channel) || 'OTHER',
    raw_channel: row.raw_channel || row.channel_name || '',
    item_color: itemColor,
    item_sku: sku,
    units,
    price,
    new_sp: price,
    priceVal: price,
    status: 'CANCELLED',
    division: row.division || 'Unknown',
    categories: row.categories || row.category || 'Unknown',
    is_cancellation: true,
    is_manual_upload: isManualUpload,
    is_confirmed_zero: row.is_confirmed_zero === true,
    source_file_name: row.source_file_name || fileMeta.name || '',
    upload_source: row.upload_source || (isManualUpload ? 'manual_excel' : 'legacy_hydrated'),
  };
};

/**
 * Filters hydrated cancellation rows safely:
 * - Strictly blocks ALL November 2026 cancellation records (uploaded, cached, or synced)
 *   to preserve the approved zero business exception.
 * - Prevents July default fallback records from ever leaking into other months or channels.
 */
export const filterReliableCancellationRows = ({
  rows = [],
  selectedMonth = [],
  selectedFY = '2026',
  selectedChannels = [],
} = {}) => {
  const seen = new Set();
  const selMonths = (Array.isArray(selectedMonth) ? selectedMonth : [selectedMonth])
    .filter(Boolean)
    .map(m => String(m).trim().toLowerCase())
    .filter(m => m !== 'all' && m !== 'all months');
  const hasMonthFilter = selMonths.length > 0;

  const selChs = (Array.isArray(selectedChannels) ? selectedChannels : [selectedChannels])
    .filter(Boolean)
    .filter(c => c !== 'All' && c !== 'All Channels')
    .map(c => normalizeChannelName(c) || String(c).toUpperCase());
  const hasChannelFilter = selChs.length > 0;

  return (rows || []).filter(row => {
    if (!row || typeof row !== 'object') return false;
    const month = String(row.monthName || row.month || 'Unknown').trim();
    const fy = String(row.fy || row.year || '2026').trim();

    // STRICT BUSINESS EXCEPTION: November 2026 cancellations MUST remain zero
    // regardless of whether a record was uploaded, cached, or synchronized.
    if (isNovember2026Exception(month, fy)) {
      return false;
    }

    // Prevent July seed/fallback rows from leaking into non-July selections
    if (row.is_july_default_fallback && hasMonthFilter && !selMonths.includes('july')) {
      return false;
    }

    if (selectedFY && selectedFY !== 'All' && fy !== String(selectedFY)) {
      return false;
    }

    if (hasMonthFilter && !selMonths.includes(month.toLowerCase())) {
      return false;
    }

    const ch = normalizeChannelName(row.channel_name || row.channel || row.raw_channel) || 'OTHER';
    if (hasChannelFilter && !selChs.includes(ch)) {
      return false;
    }

    const itemCode = row.order_item_code || row.orderItemCode || row.code;
    if (itemCode) {
      const key = `${fy}_${month.toLowerCase()}_${itemCode}`;
      if (seen.has(key)) return false;
      seen.add(key);
    }

    return true;
  });
};

/**
 * Evaluates the exact cancellation data availability state for a given period/channel filter.
 * Never interprets a missing file as confirmed zero.
 */
export const evaluateCancellationAvailability = ({
  month = 'All Months',
  year = '2026',
  selectedChannels = [],
  uploadedFiles = [],
  cancellationRows = [],
} = {}) => {
  const mClean = String(month || 'All Months').trim();
  const mLower = mClean.toLowerCase();
  const yrStr = String(year || '2026').trim();

  // 1. Approved Business Exception (November 2026 strictly zero)
  if (isNovember2026Exception(mClean, yrStr)) {
    const blockedAttempts = (cancellationRows || []).filter(r =>
      isNovember2026Exception(r.monthName || r.month, r.fy || r.year || yrStr)
    ).length;

    return {
      state: CANCELLATION_AVAILABILITY_STATES.APPROVED_BUSINESS_EXCEPTION,
      label: AVAILABILITY_LABELS.APPROVED_BUSINESS_EXCEPTION,
      description: 'November 2026 cancellations are locked at zero per approved business exception. Uploaded, cached, or synced records cannot override this value.',
      isZeroConfirmed: true,
      isApprovedException: true,
      month: 'November',
      year: '2026',
      recordCount: 0,
      totalUnits: 0,
      totalRevenue: 0,
      blockedOverrideCount: blockedAttempts,
      sourceFiles: [],
      warnings: blockedAttempts > 0
        ? [`Blocked ${blockedAttempts} non-authorized cancellation row(s) attempting to override November 2026 zero.`]
        : [],
    };
  }

  // Locate matching [CANCELLATION] uploaded files for this period
  const matchingFiles = (uploadedFiles || []).filter(f => {
    const name = String(f.name || '');
    if (!name.startsWith('[CANCELLATION]')) return false;
    if (mLower === 'all' || mLower === 'all months') return true;
    const lower = name.toLowerCase();
    return lower.includes(mLower) && (lower.includes(yrStr) || !/\b202\d\b/.test(lower));
  });

  // 2. Detect Incomplete Chunked Upload (e.g., Part 1/3 present, Parts 2 & 3 missing)
  const chunkGroups = {};
  matchingFiles.forEach(f => {
    const match = String(f.name || '').match(/^(.*)\s+\(Part\s+(\d+)\/(\d+)\)\s*$/i);
    if (match) {
      const base = match[1].trim();
      const expected = parseInt(match[3], 10);
      if (!chunkGroups[base]) chunkGroups[base] = { expected, received: new Set() };
      chunkGroups[base].received.add(parseInt(match[2], 10));
    }
  });
  for (const [base, info] of Object.entries(chunkGroups)) {
    if (info.received.size < info.expected) {
      return {
        state: CANCELLATION_AVAILABILITY_STATES.INCOMPLETE_UPLOAD,
        label: AVAILABILITY_LABELS.INCOMPLETE_UPLOAD,
        description: `Incomplete cancellation upload detected for "${base}" (${info.received.size}/${info.expected} chunks received).`,
        isZeroConfirmed: false,
        isApprovedException: false,
        month: mClean,
        year: yrStr,
        recordCount: 0,
        totalUnits: 0,
        totalRevenue: 0,
        blockedOverrideCount: 0,
        sourceFiles: matchingFiles.map(f => f.name),
        warnings: [`Missing ${info.expected - info.received.size} chunk(s) for ${base}.`],
      };
    }
  }

  // Filter rows for this period & channel
  const periodRows = filterReliableCancellationRows({
    rows: cancellationRows,
    selectedMonth: mLower === 'all' || mLower === 'all months' ? [] : [mClean],
    selectedFY: yrStr,
    selectedChannels,
  });

  // 3. Detect Invalid Source File (corrupt rows with negative/NaN units or price, or missing channel on all rows)
  const invalidRows = periodRows.filter(r => {
    const u = Number(r.units);
    const p = Number(r.price ?? r.priceVal);
    return Number.isNaN(u) || Number.isNaN(p) || u < 0 || p < 0;
  });
  if (invalidRows.length > 0) {
    return {
      state: CANCELLATION_AVAILABILITY_STATES.INVALID_SOURCE_FILE,
      label: AVAILABILITY_LABELS.INVALID_SOURCE_FILE,
      description: `${invalidRows.length} cancellation row(s) contain invalid or negative unit/price values.`,
      isZeroConfirmed: false,
      isApprovedException: false,
      month: mClean,
      year: yrStr,
      recordCount: periodRows.length,
      totalUnits: 0,
      totalRevenue: 0,
      blockedOverrideCount: 0,
      sourceFiles: matchingFiles.map(f => f.name),
      warnings: [`Invalid cancellation source values detected in ${invalidRows.length} row(s).`],
    };
  }

  // 4. Data Available
  const totalUnits = periodRows.reduce((s, r) => s + (Number(r.units) || 0), 0);
  const totalRevenue = periodRows.reduce((s, r) => s + (Number(r.price ?? r.priceVal) || 0), 0);

  if (periodRows.length > 0 && (totalUnits > 0 || totalRevenue > 0)) {
    const manualCount = periodRows.filter(r => r.is_manual_upload === true).length;
    return {
      state: CANCELLATION_AVAILABILITY_STATES.DATA_AVAILABLE,
      label: AVAILABILITY_LABELS.DATA_AVAILABLE,
      description: `${periodRows.length} cancellation record(s) loaded (${manualCount} verified manual Excel rows).`,
      isZeroConfirmed: false,
      isApprovedException: false,
      month: mClean,
      year: yrStr,
      recordCount: periodRows.length,
      totalUnits,
      totalRevenue,
      manualUploadRowCount: manualCount,
      blockedOverrideCount: 0,
      sourceFiles: matchingFiles.map(f => f.name),
      warnings: [],
    };
  }

  // 5. Confirmed Zero (only when an explicit zero-cancellation source file or confirmed-zero marker exists)
  const hasExplicitZeroFile =
    matchingFiles.length > 0 &&
    matchingFiles.some(f => f.is_confirmed_zero === true || (Array.isArray(f.data) && f.data.some(r => r.is_confirmed_zero === true || (Number(r.units) === 0 && Number(r.price ?? r.priceVal ?? 0) === 0))));

  if (hasExplicitZeroFile || periodRows.some(r => r.is_confirmed_zero === true)) {
    return {
      state: CANCELLATION_AVAILABILITY_STATES.CONFIRMED_ZERO,
      label: AVAILABILITY_LABELS.CONFIRMED_ZERO,
      description: `Confirmed zero cancellations for ${mClean} ${yrStr} backed by uploaded source file.`,
      isZeroConfirmed: true,
      isApprovedException: false,
      month: mClean,
      year: yrStr,
      recordCount: 0,
      totalUnits: 0,
      totalRevenue: 0,
      blockedOverrideCount: 0,
      sourceFiles: matchingFiles.map(f => f.name),
      warnings: [],
    };
  }

  // 6. Missing Source File (NEVER silently treated as Confirmed Zero!)
  return {
    state: CANCELLATION_AVAILABILITY_STATES.MISSING_SOURCE_FILE,
    label: AVAILABILITY_LABELS.MISSING_SOURCE_FILE,
    description: `No manual cancellation Excel file has been uploaded for ${mClean} ${yrStr}. Shown as ₹0 in current view, but NOT confirmed zero.`,
    isZeroConfirmed: false,
    isApprovedException: false,
    month: mClean,
    year: yrStr,
    recordCount: 0,
    totalUnits: 0,
    totalRevenue: 0,
    blockedOverrideCount: 0,
    sourceFiles: [],
    warnings: [`Missing cancellation source file for ${mClean} ${yrStr} — upload manual Excel file to confirm.`],
  };
};
