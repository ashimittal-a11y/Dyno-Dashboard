/**
 * Standalone 24/7 Real-Time Sync Worker for DynoDashboard (Legacy Node CLI)
 *
 * SECURITY POLICY (DYNO 2.0 Phase 2A.1):
 * - All credentials MUST be provided via backend environment variables.
 * - Never commit hardcoded passwords or keys.
 *
 * Required env vars:
 *   SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY (preferred) OR SUPABASE_KEY + SUPABASE_ADMIN_EMAIL + SUPABASE_ADMIN_PASSWORD
 *   UNIWARE_USERNAME, UNIWARE_PASSWORD, UNIWARE_URL
 */

import { createClient } from '@supabase/supabase-js';
import { searchSaleOrders, fetchSaleOrdersWithConcurrency } from './src/uniware/ordersClient.js';
import { transformRealtimeOrders } from './src/sales/realtimeTransform.js';
import { getTodayStartIST, getTodayRealtimeFileName } from './src/sync/supabaseSync.js';

const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim();
const SUPABASE_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const SUPABASE_KEY = (process.env.SUPABASE_KEY || '').trim() || SUPABASE_SERVICE_ROLE_KEY;
const ADMIN_EMAIL = (process.env.SUPABASE_ADMIN_EMAIL || '').trim();
const ADMIN_PASSWORD = (process.env.SUPABASE_ADMIN_PASSWORD || '').trim();

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error('Missing required environment variables: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_KEY).');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

async function runWorkerSync() {
  if (process.env.DYNO_ISOLATED_MODE === '1' || process.env.DYNO_BLOCK_PROD_WRITES === '1') {
    console.error('[Sync Worker] Blocked: production writes are disabled in isolated mode.');
    return;
  }

  const timestamp = new Date().toISOString();
  console.log(`\n========================================`);
  console.log(`[${timestamp}] Starting Uniware Real-Time Sync...`);

  // 1. Authenticate with Supabase if service role key is not used
  if (!SUPABASE_SERVICE_ROLE_KEY) {
    if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
      console.error('Missing SUPABASE_ADMIN_EMAIL or SUPABASE_ADMIN_PASSWORD environment variables.');
      return;
    }
    const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD
    });

    if (authError || !authData?.session) {
      console.error('Supabase authentication failed.');
      return;
    }
  }

  // 2. Rolling window starting at 00:00 IST
  const fromDate = getTodayStartIST();
  const fileName = getTodayRealtimeFileName();
  const toDate = new Date(Date.now() - 60000).toISOString();

  console.log(`Ingesting orders from ${fromDate} to ${toDate} (Target: ${fileName})...`);

  // 3. Search orders
  const searchResult = await searchSaleOrders({ fromDate, toDate });
  const orderCodes = searchResult.orderCodes || [];
  console.log(`Discovered ${orderCodes.length} order(s) in Uniware`);

  if (orderCodes.length === 0) {
    console.log('No orders found in current window.');
    return;
  }

  // 4. Fetch full order details with concurrency
  const fetchResult = await fetchSaleOrdersWithConcurrency(orderCodes, 5);
  const orders = fetchResult.orders || [];

  // 5. Transform orders with dynamic pricing & item directory lookup
  const normalizedRows = await transformRealtimeOrders(orders);
  console.log(`Transformed into ${normalizedRows.length} normalized sales rows`);

  // 6. Save/Upsert to Supabase uploaded_files
  const newFileEntry = {
    name: fileName,
    upload_date: new Date().toISOString(),
    record_count: normalizedRows.length,
    data: normalizedRows
  };

  const { data: existing } = await supabase
    .from('uploaded_files')
    .select('id')
    .eq('name', fileName);

  if (existing && existing.length > 0) {
    const { error: updateError } = await supabase
      .from('uploaded_files')
      .update(newFileEntry)
      .eq('id', existing[0].id);

    if (updateError) {
      console.error('Failed to update Supabase record.');
    } else {
      console.log(`Successfully updated '${fileName}' (${normalizedRows.length} rows) in Supabase!`);
    }
  } else {
    const { error: insertError } = await supabase
      .from('uploaded_files')
      .insert([newFileEntry]);

    if (insertError) {
      console.error('Failed to insert Supabase record.');
    } else {
      console.log(`Successfully created '${fileName}' (${normalizedRows.length} rows) in Supabase!`);
    }
  }
}

// CLI Execution Mode
const isOnce = process.argv.includes('--once');

if (isOnce) {
  runWorkerSync().then(() => process.exit(0));
} else {
  console.log('Dyno 24/7 Background Sync Worker Started (Every 5 minutes)');
  runWorkerSync();
  setInterval(runWorkerSync, 5 * 60 * 1000);
}
