/**
 * Dyno Dashboard — DYNO 2.0 Phase 2A.2 Sales & Returns Upload Duplicate Detection.
 *
 * Strictly read-only analysis prior to upload confirmation:
 * - SHA-256 file checksum validation (Web Crypto + deterministic fallback)
 * - Duplicate filename & checksum matching against existing uploaded files
 * - Validated order-line ID duplicate detection (orderItemCode ONLY when present)
 * - Never classifies legitimate repeated SKU purchases as duplicate orders
 * - Overlapping date-range detection
 * - Clear advisory warnings for ambiguous rows lacking order-line IDs
 * - Never auto-deletes historical records
 */

const CHECKSUM_STORE_KEY = 'dyno_upload_checksums_v1';

/**
 * Pure deterministic 64-bit hex fallback hash when Web Crypto is unavailable
 * (e.g. non-secure HTTP test context). Prefer Web Crypto SHA-256 whenever available.
 */
function fallbackHashString(input) {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(16, '0');
}

async function sha256Buffer(buffer) {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.subtle) {
      const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fall back below
  }
  const bytes = new Uint8Array(buffer);
  let str = '';
  for (let i = 0; i < bytes.length; i++) {
    str += String.fromCharCode(bytes[i]);
  }
  return `fb_${fallbackHashString(str)}`;
}

export async function computeFileChecksum(fileOrString) {
  if (!fileOrString) return '';
  if (typeof fileOrString === 'string') {
    const enc = new TextEncoder().encode(fileOrString);
    return sha256Buffer(enc.buffer);
  }
  if (typeof fileOrString.arrayBuffer === 'function') {
    const buf = await fileOrString.arrayBuffer();
    return sha256Buffer(buf);
  }
  return '';
}

export function extractOrderLineId(row) {
  if (!row || typeof row !== 'object') return null;
  const candidates = [
    row.orderItemCode,
    row.order_item_code,
    row.saleOrderItemCode,
    row.sale_order_item_code
  ];
  for (const val of candidates) {
    if (val !== undefined && val !== null) {
      const cleaned = String(val).trim();
      if (cleaned && !['none', 'null', 'nan', 'unknown', '-'].includes(cleaned.toLowerCase())) {
        return cleaned;
      }
    }
  }
  return null;
}

export function normalizeBaseUploadName(name) {
  if (!name || typeof name !== 'string') return '';
  return name
    .trim()
    .replace(/^\[(RETURN|INVENTORY|CANCELLATION|RECO)\]\s*/i, '')
    .replace(/\s*\(Part\s+\d+\/\d+\)$/i, '')
    .trim()
    .toLowerCase();
}

export function getSavedUploadChecksums() {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(CHECKSUM_STORE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function recordUploadedFileChecksum({ checksum, fileName, uploadType = 'sales', rowCount = 0 }) {
  if (!checksum || typeof localStorage === 'undefined') return;
  try {
    const existing = getSavedUploadChecksums();
    existing[checksum] = {
      fileName,
      uploadType,
      rowCount,
      uploadedAt: new Date().toISOString()
    };
    // Keep bounded to last 300 entries
    const keys = Object.keys(existing);
    if (keys.length > 300) {
      keys.slice(0, keys.length - 300).forEach((k) => delete existing[k]);
    }
    localStorage.setItem(CHECKSUM_STORE_KEY, JSON.stringify(existing));
  } catch {
    // Ignore storage quota errors
  }
}

function extractDateKey(row) {
  if (!row || !row.parsedDate) return null;
  const s = String(row.parsedDate);
  if (s.length >= 10 && /^\d{4}-\d{2}-\d{2}/.test(s)) {
    return s.slice(0, 10);
  }
  const d = new Date(s);
  if (isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

/**
 * Analyze a candidate Sales or Returns file upload against existing loaded data
 * and previously recorded checksums without mutating any records.
 */
export function analyzeUploadDuplicates({
  fileName,
  fileChecksum = '',
  candidateRows = [],
  existingFiles = [],
  existingRows = [],
  uploadType = 'sales',
  savedChecksums = null
}) {
  const checksumMap = savedChecksums || getSavedUploadChecksums();
  const candBase = normalizeBaseUploadName(fileName);

  // 1. Exact file checksum match
  const matchedChecksumEntry = fileChecksum && checksumMap[fileChecksum] ? checksumMap[fileChecksum] : null;
  const exactChecksumMatch = Boolean(matchedChecksumEntry);

  // 2. Existing filename match (scoped to same uploadType)
  const relevantFiles = (existingFiles || []).filter((f) => {
    const n = String(f?.name || '');
    if (uploadType === 'returns') return n.startsWith('[RETURN]');
    return (
      !n.startsWith('[RETURN]') &&
      !n.startsWith('[INVENTORY]') &&
      !n.startsWith('[CANCELLATION]') &&
      !n.startsWith('[LAUNCH_DATES]') &&
      !n.startsWith('[CONFIG]')
    );
  });

  const matchingFileNames = Array.from(
    new Set(
      relevantFiles
        .filter((f) => candBase && normalizeBaseUploadName(f.name) === candBase)
        .map((f) => f.name)
    )
  );

  // 3. Build existing orderItemCode set & existing date counts
  const existingOrderLineIds = new Set();
  const existingDateCounts = {};
  (existingRows || []).forEach((er) => {
    const oic = extractOrderLineId(er);
    if (oic) existingOrderLineIds.add(oic);
    const dk = extractDateKey(er);
    if (dk) existingDateCounts[dk] = (existingDateCounts[dk] || 0) + 1;
  });

  // 4. Inspect candidate rows — ONLY treat validated orderItemCode collisions as confirmed duplicates
  const seenCandidateIds = new Set();
  const internalDuplicateIds = [];
  const crossFileDuplicateIds = [];
  const candidateDateCounts = {};
  let missingOrderIdCount = 0;

  (candidateRows || []).forEach((cr) => {
    const dk = extractDateKey(cr);
    if (dk) candidateDateCounts[dk] = (candidateDateCounts[dk] || 0) + 1;

    const oic = extractOrderLineId(cr);
    if (!oic) {
      missingOrderIdCount += 1;
      return;
    }
    if (seenCandidateIds.has(oic)) {
      internalDuplicateIds.push(oic);
    } else {
      seenCandidateIds.add(oic);
    }
    if (existingOrderLineIds.has(oic)) {
      crossFileDuplicateIds.push(oic);
    }
  });

  const candidateDates = Object.keys(candidateDateCounts).sort();
  const overlappingDates = candidateDates.filter((d) => Boolean(existingDateCounts[d]));

  // 5. Build clear advisory warnings
  const warnings = [];
  if (exactChecksumMatch) {
    warnings.push(
      `Exact file checksum matches a previous upload ("${matchedChecksumEntry.fileName}" on ${String(matchedChecksumEntry.uploadedAt || '').slice(0, 10)}).`
    );
  } else if (matchingFileNames.length > 0) {
    warnings.push(`A file with the same base name already exists: ${matchingFileNames.slice(0, 3).join(', ')}.`);
  }

  if (crossFileDuplicateIds.length > 0) {
    warnings.push(
      `${crossFileDuplicateIds.length} confirmed duplicate order-line ID(s) already exist in loaded ${uploadType} data.`
    );
  }
  if (internalDuplicateIds.length > 0) {
    warnings.push(`${internalDuplicateIds.length} duplicate order-line ID(s) found inside this file.`);
  }
  if (overlappingDates.length > 0) {
    warnings.push(
      `Date range overlaps ${overlappingDates.length} existing ${uploadType} date(s): ${overlappingDates[0]}${overlappingDates.length > 1 ? ` to ${overlappingDates[overlappingDates.length - 1]}` : ''}.`
    );
  }
  if (missingOrderIdCount > 0) {
    warnings.push(
      `${missingOrderIdCount} of ${candidateRows.length} row(s) have no unique order-line ID (orderItemCode). Repeated SKU rows are treated as ambiguous and are NOT automatically classified as duplicates.`
    );
  }

  const hasPotentialDuplicates = Boolean(
    exactChecksumMatch ||
      matchingFileNames.length > 0 ||
      crossFileDuplicateIds.length > 0 ||
      internalDuplicateIds.length > 0 ||
      overlappingDates.length > 0
  );

  return {
    uploadType,
    fileName,
    fileChecksum,
    rowCount: candidateRows.length,
    dateRange: candidateDates.length > 0 ? { start: candidateDates[0], end: candidateDates[candidateDates.length - 1] } : null,
    hasPotentialDuplicates,
    exactChecksumMatch,
    matchedChecksumEntry,
    matchingFileNames,
    confirmedDuplicateLineCount: crossFileDuplicateIds.length,
    internalDuplicateLineCount: internalDuplicateIds.length,
    overlappingDates,
    missingOrderIdCount,
    warnings
  };
}
