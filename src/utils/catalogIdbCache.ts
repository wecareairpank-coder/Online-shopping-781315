import type { Product } from '../types';

const DB_NAME = 'brand_store_catalog_cache_v1';
const STORE_NAME = 'catalog';
const KEY = 'products';

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Persists the full product catalog (including HD base64 images) in IndexedDB,
 * avoiding the ~5 MB localStorage limit so products stay visible offline or during quota resets.
 */
export async function saveCatalogToIdb(products: Product[]): Promise<boolean> {
  if (!Array.isArray(products) || products.length === 0) return false;
  const db = await openCacheDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(products, KEY);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
      tx.onabort = () => {
        db.close();
        resolve(false);
      };
    } catch {
      try {
        db.close();
      } catch {
        // ignore close errors
      }
      resolve(false);
    }
  });
}

/**
 * Loads the last cached full product catalog from IndexedDB immediately on startup.
 */
export async function loadCatalogFromIdb(): Promise<Product[] | null> {
  const db = await openCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(KEY);
      req.onsuccess = () => {
        db.close();
        const val = req.result;
        if (Array.isArray(val) && val.length > 0) {
          resolve(val as Product[]);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      try {
        db.close();
      } catch {
        // ignore close errors
      }
      resolve(null);
    }
  });
}
