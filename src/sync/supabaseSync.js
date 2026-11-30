import { supabase } from '../supabaseClient.js';
import { searchSaleOrders, fetchSaleOrdersWithConcurrency } from '../uniware/ordersClient.js';
import { transformRealtimeOrders } from '../sales/realtimeTransform.js';

export function getTodayStartIST() {
  const now = new Date();
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const istNow = new Date(now.getTime() + istOffsetMs);

  const istYear = istNow.getUTCFullYear();
  const istMonth = istNow.getUTCMonth();
  const istDate = istNow.getUTCDate();

  // Construct UTC timestamp corresponding to IST 00:00:00 (Start of Day)
  const istStartMs = Date.UTC(istYear, istMonth, istDate, 0, 0, 0) - istOffsetMs;
  return new Date(istStartMs).toISOString();
}

export function getTodayRealtimeFileName() {
  const now = new Date();
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const istNow = new Date(now.getTime() + istOffsetMs);
  const day = istNow.getUTCDate().toString().padStart(2, '0');
  const monthShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = monthShort[istNow.getUTCMonth()];
  const year = istNow.getUTCFullYear();
  return `[REALTIME_SYNC] ${day} ${month} ${year}`;
}

/**
 * Strict file-level exclusion check:
 * Completely excludes files whose names contain or follow the pattern [DAILY_SYNC]
 * (e.g., "[DAILY_SYNC] 01 Nov 2026", "[DAILY_SYNC] 02 Nov 2026", "[DAILY_SYNC] 03 Nov 2026")
 * Ensures they are never synced, imported, processed, or added to sales calculations.
 */
export function isExcludedDailySyncFile(fileName) {
  if (!fileName || typeof fileName !== 'string') return false;
  const trimmed = fileName.trim();
  return /^\[DAILY_SYNC\]/i.test(trimmed) || trimmed.toUpperCase().includes('[DAILY_SYNC]');
}

const COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes

export function getLastSyncTime() {
  if (typeof localStorage === 'undefined') return null;
  const saved = localStorage.getItem('dyno_last_sync_time');
  return saved ? new Date(saved) : null;
}

export function canTriggerManualSync() {
  const last = getLastSyncTime();
  if (!last) return true;
  return (Date.now() - last.getTime()) >= COOLDOWN_MS;
}

export function getCooldownRemainingSeconds() {
  const last = getLastSyncTime();
  if (!last) return 0;
  const elapsed = Date.now() - last.getTime();
  if (elapsed >= COOLDOWN_MS) return 0;
  return Math.ceil((COOLDOWN_MS - elapsed) / 1000);
}

export function fileCoversDate(fname, day, monthIndex, year) {
  if (!fname || typeof fname !== 'string') return false;
  const trimmed = fname.trim();
  if (trimmed.startsWith('[') || trimmed.toUpperCase().includes('FY25')) return false;

  const fn = trimmed.toLowerCase();
  const monthsLong = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const monthsShort = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const mLong = monthsLong[monthIndex];
  const mShort = monthsShort[monthIndex];

  if (!fn.includes(mLong) && !fn.includes(mShort)) return false;

  // 1. Range match: e.g. 26Nov-29Nov, 26-29, 26_29, 26 to 29
  const rangeRegex = /(\d{1,2})\s*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)?\s*[-_to]+\s*(\d{1,2})/gi;
  let rm;
  while ((rm = rangeRegex.exec(fn)) !== null) {
    const startD = parseInt(rm[1], 10);
    const endD = parseInt(rm[2], 10);
    if (startD <= day && day <= endD) return true;
  }

  // 2. Single day match: e.g. 30 Nov, 30Nov, Nov 30, 24 Nov
  const singleRegex = new RegExp('(^|[^\\d])0?' + day + '([^\\d]|$)', 'i');
  return singleRegex.test(fn);
}

/**
 * When a manual file is uploaded, automatically finds and deletes any [REALTIME_SYNC]
 * file whose date is covered by this manual file (both by rows and by filename).
 */
export async function purgeRealtimeSyncForManualFile(file, normalizedData) {
  try {
    const datesInFile = new Set();
    if (Array.isArray(normalizedData)) {
      normalizedData.forEach(row => {
        if (row.parsedDate) {
          const d = new Date(row.parsedDate);
          if (!isNaN(d.getTime())) {
            datesInFile.add(`${d.getDate()}-${d.getMonth()}-${d.getFullYear()}`);
          }
        }
      });
    }

    const { data: rtFiles, error } = await supabase
      .from('uploaded_files')
      .select('id, name')
      .like('name', '[REALTIME_SYNC]%');

    if (error || !rtFiles || rtFiles.length === 0) return;

    const monthsShort = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const idsToDelete = [];

    for (const rf of rtFiles) {
      const match = rf.name.match(/^\[REALTIME_SYNC\]\s*(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})/i);
      if (match) {
        const dDay = parseInt(match[1], 10);
        const mStr = match[2].toLowerCase();
        const dYear = parseInt(match[3], 10);
        const mIndex = monthsShort.indexOf(mStr);

        const inData = datesInFile.has(`${dDay}-${mIndex}-${dYear}`);
        const inFilename = file && file.name ? fileCoversDate(file.name, dDay, mIndex, dYear) : false;

        if (inData || inFilename) {
          idsToDelete.push(rf.id);
          console.log(`[Auto-Purge] Deleting '${rf.name}' because manual file was uploaded.`);
        }
      }
    }

    if (idsToDelete.length > 0) {
      const { error: delErr } = await supabase.from('uploaded_files').delete().in('id', idsToDelete);
      if (delErr) {
        console.error('[Auto-Purge] Error deleting obsolete synced files:', delErr);
      } else {
        console.log(`[Auto-Purge] Successfully deleted ${idsToDelete.length} obsolete synced file(s).`);
      }
    }
  } catch (err) {
    console.warn('[Auto-Purge] Error during manual sync cleanup:', err);
  }
}

/**
 * Scans all uploaded files in Supabase and deletes any [REALTIME_SYNC] file
 * whose date is covered by an existing uploaded manual Excel file.
 */
export async function purgeObsoleteRealtimeSync(allFiles) {
  try {
    if (!Array.isArray(allFiles) || allFiles.length === 0) return;

    const manualFiles = allFiles.filter(f => f.name && !f.name.startsWith('[') && !f.name.includes('FY25'));
    const realtimeFiles = allFiles.filter(f => f.name && f.name.startsWith('[REALTIME_SYNC]'));

    if (realtimeFiles.length === 0 || manualFiles.length === 0) return;

    const monthsShort = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const idsToDelete = [];

    for (const rf of realtimeFiles) {
      const match = rf.name.match(/^\[REALTIME_SYNC\]\s*(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})/i);
      if (match) {
        const dDay = parseInt(match[1], 10);
        const mStr = match[2].toLowerCase();
        const dYear = parseInt(match[3], 10);
        const mIndex = monthsShort.indexOf(mStr);

        const covered = manualFiles.some(mf => fileCoversDate(mf.name, dDay, mIndex, dYear));
        if (covered) {
          idsToDelete.push(rf.id);
          console.log(`[Auto-Purge] Synced file '${rf.name}' is covered by manual file. Deleting...`);
        }
      }
    }

    if (idsToDelete.length > 0) {
      await supabase.from('uploaded_files').delete().in('id', idsToDelete);
      console.log(`[Auto-Purge] Purged ${idsToDelete.length} obsolete synced file(s).`);
    }
  } catch (err) {
    console.warn('[Auto-Purge] Error:', err);
  }
}

/**
 * Execute real-time Uniware ingestion for TODAY'S DATE ONLY and persist to Supabase.
 * If a manual file for today is already uploaded, skips sync and purges any synced file for today.
 */
export async function syncRealtimeSalesToSupabase(options = {}) {
  const { force = false } = options;

  if (!force && !canTriggerManualSync()) {
    const remaining = getCooldownRemainingSeconds();
    throw new Error(`Sync cooldown active. Please wait ${remaining}s before syncing again.`);
  }

  const now = new Date();
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const istNow = new Date(now.getTime() + istOffsetMs);
  const todayDay = istNow.getUTCDate();
  const todayMonth = istNow.getUTCMonth();
  const todayYear = istNow.getUTCFullYear();

  const fromDate = getTodayStartIST();
  const fileName = getTodayRealtimeFileName();
  const toDate = new Date(now.getTime() - 60000).toISOString();

  console.log(`[RealtimeSync] Syncing orders for today (${fileName}) from ${fromDate} to ${toDate}...`);

  // 1. Check if a manual verified Excel file exists in Supabase for today
  const { data: allFiles } = await supabase
    .from('uploaded_files')
    .select('id, name')
    .order('upload_date', { ascending: false });

  if (allFiles && allFiles.length > 0) {
    // Purge any obsolete past sync files whose manual files were uploaded
    purgeObsoleteRealtimeSync(allFiles).catch(() => {});

    const manualFiles = allFiles.filter(f => f.name && !f.name.startsWith('[') && !f.name.includes('FY25'));
    const manualExistsForToday = manualFiles.some(mf => fileCoversDate(mf.name, todayDay, todayMonth, todayYear));

    if (manualExistsForToday) {
      console.log(`[RealtimeSync] Manual file already exists for today. Deleting any synced file for today.`);
      const todayRt = allFiles.find(f => f.name === fileName);
      if (todayRt) {
        await supabase.from('uploaded_files').delete().eq('id', todayRt.id);
      }
      return {
        success: true,
        skipped: true,
        reason: 'Manual file already exists for today',
        timestamp: new Date()
      };
    }
  }

  // 2. Search Uniware orders for today
  const searchResult = await searchSaleOrders({ fromDate, toDate, dateType: 'CREATED' });
  const orderCodes = searchResult.orderCodes || [];
  console.log(`[RealtimeSync] Discovered ${orderCodes.length} order(s) for today`);

  if (orderCodes.length === 0) {
    localStorage.setItem('dyno_last_sync_time', new Date().toISOString());
    return {
      success: true,
      ordersCount: 0,
      rowsCount: 0,
      timestamp: new Date()
    };
  }

  // 3. Fetch full details with concurrency
  const fetchResult = await fetchSaleOrdersWithConcurrency(orderCodes, 5);
  const orders = fetchResult.orders || [];

  // 4. Transform to Dyno Normalized Sales Rows with live catalog enrichment & dynamic SP
  const normalizedRows = await transformRealtimeOrders(orders);
  console.log(`[RealtimeSync] Transformed into ${normalizedRows.length} sales rows for today`);

  // 5. Persist to Supabase uploaded_files table under [REALTIME_SYNC] <Today's Date>
  const newFileEntry = {
    name: fileName,
    upload_date: new Date().toISOString(),
    record_count: normalizedRows.length,
    data: normalizedRows
  };

  const { data: existingFiles } = await supabase
    .from('uploaded_files')
    .select('id')
    .eq('name', fileName);

  if (existingFiles && existingFiles.length > 0) {
    const id = existingFiles[0].id;
    await supabase
      .from('uploaded_files')
      .update({
        upload_date: newFileEntry.upload_date,
        record_count: newFileEntry.record_count,
        data: newFileEntry.data
      })
      .eq('id', id);
  } else {
    await supabase
      .from('uploaded_files')
      .insert([newFileEntry]);
  }

  const syncTimestamp = new Date();
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem('dyno_last_sync_time', syncTimestamp.toISOString());
  }

  return {
    success: true,
    ordersCount: orders.length,
    rowsCount: normalizedRows.length,
    rows: normalizedRows,
    timestamp: syncTimestamp
  };
}

/**
 * Returns full 24-hour window from 00:00:00 IST to 23:59:59 IST for a past day
 */
export function getPastDayWindowIST(daysAgo = 1) {
  const now = new Date();
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const istNow = new Date(now.getTime() + istOffsetMs);
  const targetDate = new Date(istNow.getTime() - daysAgo * 24 * 60 * 60 * 1000);

  const year = targetDate.getUTCFullYear();
  const month = targetDate.getUTCMonth();
  const date = targetDate.getUTCDate();

  const startUtcMs = Date.UTC(year, month, date, 0, 0, 0) - istOffsetMs;
  const endUtcMs = Date.UTC(year, month, date, 23, 59, 59) - istOffsetMs;

  const dayStr = date.toString().padStart(2, '0');
  const monthShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthName = monthShort[month];
  const fileName = `[REALTIME_SYNC] ${dayStr} ${monthName} ${year}`;

  return {
    fromDate: new Date(startUtcMs).toISOString(),
    toDate: new Date(endUtcMs).toISOString(),
    fileName,
    day: date,
    month: month,
    year: year
  };
}

/**
 * Client-Side Audit & Reconciliation Engine:
 * PERMANENTLY DISABLED: Manual Excel uploads are the single source of truth.
 */
export async function reconcileYesterdayClientSide(options = {}) {
  console.log('[Client Reconcile] Automated real-time yesterday reconcile is permanently disabled per user instruction.');
  return [];
}

/**
 * Cancellation Data Policy:
 * Cancellation data is sourced strictly and exclusively from manually uploaded Excel sheets.
 * Uniware cancellation fetching and fallbacks are completely disabled.
 */
export async function syncRealtimeCancellationsToSupabase() {
  return {
    success: true,
    ordersCount: 0,
    rowsCount: 0,
    rows: [],
    timestamp: new Date()
  };
}
