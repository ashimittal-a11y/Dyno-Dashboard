/**
 * High-Performance IndexedDB Cache for Dyno Dashboard
 * Stores parsed historical dataset files locally in the browser to eliminate
 * massive redundant network downloads on subsequent visits and page reloads.
 */

const DB_NAME = 'DynoDashboardDB';
const DB_VERSION = 2;
const STORE_NAME = 'file_cache';
const MAX_CACHE_ENTRIES = 1500; // Holds all historical + inventory + FY25 files without thrashing
const MAX_CACHE_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

let dbPromise = null;

function getDB() {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return Promise.resolve(null);
  }

  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const req = window.indexedDB.open(DB_NAME, DB_VERSION);

        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (db.objectStoreNames.contains(STORE_NAME)) {
            db.deleteObjectStore(STORE_NAME);
          }
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          }
        };

        req.onsuccess = (e) => {
          resolve(e.target.result);
        };

        req.onerror = (e) => {
          console.warn('[dbCache] IndexedDB open error:', e.target.error);
          resolve(null);
        };

        req.onblocked = () => {
          console.warn('[dbCache] IndexedDB blocked');
          resolve(null);
        };
      } catch (err) {
        console.warn('[dbCache] IndexedDB initialization failed:', err);
        resolve(null);
      }
    });
  }

  return dbPromise;
}

/**
 * Retrieve cached files matching the current metadata list.
 * Compares upload_date to ensure 100% cache freshness:
 * If a file was re-uploaded or modified in Supabase, upload_date differs
 * and the cache entry is automatically treated as a miss.
 *
 * @param {Array<{ id: string, name: string, upload_date: string, uploadDate: Date }>} metaFiles
 * @returns {Promise<{ cachedMap: Object.<string, Array>, missingFiles: Array }>}
 */
export async function getCachedFiles(metaFiles) {
  const cachedMap = {};
  const missingFiles = [];

  if (!Array.isArray(metaFiles) || metaFiles.length === 0) {
    return { cachedMap, missingFiles: [] };
  }

  const db = await getDB();
  if (!db) {
    return { cachedMap: {}, missingFiles: metaFiles };
  }

  try {
    const tx = db.transaction([STORE_NAME], 'readonly');
    const store = tx.objectStore(STORE_NAME);

    // Read all records in parallel
    await Promise.all(
      metaFiles.map((file) => {
        return new Promise((resolve) => {
          const req = store.get(file.id);

          req.onsuccess = () => {
            const entry = req.result;
            const targetDateStr = file.upload_date || (file.uploadDate instanceof Date ? file.uploadDate.toISOString() : String(file.uploadDate || ''));

            if (entry && entry.upload_date === targetDateStr && Array.isArray(entry.data) && entry.data.length > 0) {
              cachedMap[file.id] = entry.data;
            } else {
              missingFiles.push(file);
            }
            resolve();
          };

          req.onerror = () => {
            missingFiles.push(file);
            resolve();
          };
        });
      })
    );
  } catch (err) {
    console.warn('[dbCache] Read error, falling back to network:', err);
    return { cachedMap: {}, missingFiles: metaFiles };
  }

  return { cachedMap, missingFiles };
}

/**
 * Save newly downloaded file datasets into IndexedDB in a single transaction.
 *
 * @param {Array<{ id: string, name: string, upload_date: string, uploadDate: Date, data: Array }>} files
 */
export async function saveFilesToCache(files) {
  if (!Array.isArray(files) || files.length === 0) return;

  const db = await getDB();
  if (!db) return;

  try {
    const tx = db.transaction([STORE_NAME], 'readwrite');
    const store = tx.objectStore(STORE_NAME);

    const nowMs = Date.now();
    files.forEach((file) => {
      if (!file || !file.id || !Array.isArray(file.data) || file.data.length === 0) return;

      const dateStr = file.upload_date || (file.uploadDate instanceof Date ? file.uploadDate.toISOString() : String(file.uploadDate || ''));
      store.put({
        id: file.id,
        name: file.name,
        upload_date: dateStr,
        cachedAt: nowMs,
        lastAccessedAt: nowMs,
        data: file.data
      });
    });

    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = reject;
      tx.onabort = reject;
    });
  } catch (err) {
    console.warn('[dbCache] Write error:', err);
  }
}

/**
 * Remove stale cached entries for files that were deleted from Supabase.
 *
 * @param {Set<string>|Array<string>} activeIds
 */
export async function pruneOldCache(activeIds) {
  const db = await getDB();
  if (!db) return { deleted: 0 };

  try {
    const validSet = activeIds instanceof Set ? activeIds : new Set(activeIds || []);
    // Safety guard: never wipe cache if activeIds is empty (e.g., transient network failure)
    if (validSet.size === 0) {
      return { deleted: 0, skipped: 'empty_active_set' };
    }

    const tx = db.transaction([STORE_NAME], 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const nowMs = Date.now();
    const retained = [];
    let deleted = 0;

    await new Promise((resolve) => {
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor) {
          const val = cursor.value || {};
          const age = val.cachedAt ? (nowMs - val.cachedAt) : 0;
          if (!validSet.has(cursor.key) || age > MAX_CACHE_AGE_MS) {
            cursor.delete();
            deleted += 1;
          } else {
            retained.push({ key: cursor.key, ts: val.lastAccessedAt || val.cachedAt || 0 });
          }
          cursor.continue();
        } else {
          // Enforce bounded LRU cap (keep newest MAX_CACHE_ENTRIES)
          if (retained.length > MAX_CACHE_ENTRIES) {
            retained.sort((a, b) => a.ts - b.ts);
            const overflow = retained.slice(0, retained.length - MAX_CACHE_ENTRIES);
            overflow.forEach(item => {
              store.delete(item.key);
              deleted += 1;
            });
          }
          resolve();
        }
      };
      cursorReq.onerror = () => resolve();
    });

    await new Promise((resolve) => {
      tx.oncomplete = resolve;
      tx.onerror = resolve;
      tx.onabort = resolve;
    });
    return { deleted };
  } catch (err) {
    console.warn('[dbCache] Prune error:', err);
    return { deleted: 0 };
  }
}

/**
 * Wipe all cached file datasets from IndexedDB.
 * Called on logout or user switch to prevent cross-user data leakage.
 */
export async function clearFileCache() {
  const db = await getDB();
  if (!db) return;

  try {
    const tx = db.transaction([STORE_NAME], 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.clear();
    await new Promise((resolve) => {
      tx.oncomplete = resolve;
      tx.onerror = resolve;
      tx.onabort = resolve;
    });
  } catch (err) {
    console.warn('[dbCache] Clear error:', err);
  }
}
