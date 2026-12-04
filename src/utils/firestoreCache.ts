/**
 * Smart IndexedDB & TTL Cache + Request Deduplication Guard for Cloud Firestore
 * Helps eliminate redundant full-collection reads across page reloads, StrictMode double-mounts,
 * and excessive onSnapshot listener triggers without altering any database records.
 */

const DB_NAME = 'smart_conduct_firestore_cache_v1';
const DB_VERSION = 1;
const STORE_NAME = 'collections';

export type CachedCollectionKey =
  | 'students'
  | 'conduct_logs'
  | 'app_users'
  | 'student_access_grants'
  | 'homeroom_advisors'
  | 'standard_conduct_behaviors'
  | 'dormitories'
  | 'settings_global_config';

export interface CachedPayload<T> {
  key: CachedCollectionKey;
  data: T;
  cachedAt: number;
}

// Default TTLs (in milliseconds) to minimize Firestore Read spikes while keeping data fresh
export const CACHE_TTL_MS: Record<CachedCollectionKey, number> = {
  students: 15 * 60 * 1000, // 15 minutes
  conduct_logs: 15 * 60 * 1000, // 15 minutes
  student_access_grants: 10 * 60 * 1000, // 10 minutes
  app_users: 30 * 60 * 1000, // 30 minutes
  homeroom_advisors: 30 * 60 * 1000, // 30 minutes
  standard_conduct_behaviors: 30 * 60 * 1000, // 30 minutes
  dormitories: 30 * 60 * 1000, // 30 minutes
  settings_global_config: 30 * 60 * 1000 // 30 minutes
};

export const MANUAL_SYNC_COOLDOWN_MS = 15 * 1000; // 15s cooldown against rapid repeated clicks

const LAST_FULL_SYNC_KEY = 'conduct_last_cloud_sync_at';

// In-memory request deduplication map (prevents React StrictMode / concurrent duplicate reads)
const inflightRequests = new Map<string, Promise<any>>();

export function dedupeRequest<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = inflightRequests.get(key);
  if (existing) {
    return existing as Promise<T>;
  }
  const promise = fn().finally(() => {
    inflightRequests.delete(key);
  });
  inflightRequests.set(key, promise);
  return promise;
}

function openCacheDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function getCachedCollection<T>(key: CachedCollectionKey): Promise<CachedPayload<T> | null> {
  const db = await openCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        resolve((req.result as CachedPayload<T>) || null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function setCachedCollection<T>(key: CachedCollectionKey, data: T): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put({
        key,
        data,
        cachedAt: Date.now()
      } satisfies CachedPayload<T>);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearAllSmartCache(): Promise<void> {
  try {
    localStorage.removeItem(LAST_FULL_SYNC_KEY);
  } catch {}
  const db = await openCacheDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function isCacheFresh(cachedAt: number | undefined, key: CachedCollectionKey): boolean {
  if (!cachedAt) return false;
  return Date.now() - cachedAt < CACHE_TTL_MS[key];
}

export function getLastCloudSyncTime(): number | null {
  try {
    const raw = localStorage.getItem(LAST_FULL_SYNC_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function setLastCloudSyncTime(ts: number = Date.now()): void {
  try {
    localStorage.setItem(LAST_FULL_SYNC_KEY, String(ts));
  } catch {}
}
