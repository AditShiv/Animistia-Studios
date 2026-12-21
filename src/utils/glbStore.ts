export interface StoredGlbAsset {
  assetId: string;
  fileName: string;
  buffer: ArrayBuffer;
  savedAt: number;
}

const DB_NAME = 'animistia_studios_assets_v1';
const DB_VERSION = 1;
const STORE_NAME = 'glb_files';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openAssetsDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'assetId' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      request.onblocked = () => {
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

export async function saveGlbAssetToStore(
  assetId: string,
  fileName: string,
  buffer: ArrayBuffer
): Promise<boolean> {
  const db = await openAssetsDb();
  if (!db) return false;

  const record: StoredGlbAsset = {
    assetId,
    fileName,
    buffer: buffer.slice(0),
    savedAt: Date.now(),
  };

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(record);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function getGlbAssetFromStore(
  assetId: string
): Promise<StoredGlbAsset | null> {
  const db = await openAssetsDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(assetId);
      req.onsuccess = () => {
        const result = req.result as StoredGlbAsset | undefined;
        if (result && result.buffer instanceof ArrayBuffer) {
          resolve(result);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function hasGlbAssetInStore(assetId: string): Promise<boolean> {
  const db = await openAssetsDb();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.count(assetId);
      req.onsuccess = () => resolve((req.result ?? 0) > 0);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}
