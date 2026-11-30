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
  return /^\[DAILY_SYNC\]/i.test(trimmed) || 
         trimmed.toUpperCase().includes('[DAILY_SYNC]') ||
         /^\[REALTIME_SYNC\]/i.test(trimmed) || 
         trimmed.toUpperCase().includes('[REALTIME_SYNC]');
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

/**
 * Execute real-time Uniware ingestion and persist to Supabase
 * PERMANENTLY DISABLED: Manual Excel uploads are the single source of truth.
 */
export async function syncRealtimeSalesToSupabase(options = {}) {
  console.log('[RealtimeSync] Automated real-time sync is permanently disabled per user instruction.');
  return {
    success: true,
    ordersCount: 0,
    rowsCount: 0,
    rows: [],
    timestamp: new Date()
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
