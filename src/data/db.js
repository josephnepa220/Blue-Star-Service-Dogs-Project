// @ts-check
// Thin promise wrapper around IndexedDB. Every store uses `id` as its key.

export const DB_VERSION = 3;

/**
 * Store name -> secondary indexes.
 * Version 2 came in two forms: one added accounts, sign-in state, task
 * feedback, and the Library subsections; the training-program release added
 * people, behaviors, and behavior checks. Version 3 has all of them, so a
 * device on either version 2 (or on version 1) gets whatever it is missing.
 * Upgrading only creates the missing stores; existing records are never
 * touched and no store is ever removed.
 */
export const STORES = {
  dogs: [],
  careTasks: ['dogId'],
  taskOverrides: ['taskId'],
  taskCompletions: ['taskId', 'dogId'],
  trainingCategories: [],
  trainingCommands: ['categoryId'],
  videoAssets: [],
  commandProgress: ['dogId', 'commandId'],
  trainingSessions: ['dogId', 'commandId'],
  settings: [],
  users: ['username'],
  authState: [],
  taskFeedback: ['taskId', 'dogId', 'studentId'],
  standardTasks: [],
  manualSections: [],
  homework: ['dogId', 'studentId'],
  // From the training-program release (handlers and trainers, the behavior
  // checklist). Kept so its saved records stay on the device and in backups.
  people: [],
  behaviors: [],
  behaviorChecks: ['dogId'],
};
export const STORE_NAMES = /** @type {(keyof typeof STORES)[]} */ (Object.keys(STORES));
/** Sign-in sessions and lockouts belong to one device, so backups leave them out. */
export const LOCAL_ONLY_STORES = ['authState'];
export const BACKUP_STORE_NAMES = STORE_NAMES.filter((n) => !LOCAL_ONLY_STORES.includes(n));

/** @param {IDBRequest} req */
function promisify(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Turns low-level storage errors into messages a person can act on.
 * @param {any} err
 */
export function friendlyStorageError(err) {
  const name = err && err.name;
  if (name === 'QuotaExceededError') {
    return new Error('This device is out of storage space for the app. Large stored videos are the usual cause. See Settings, Backup and storage.');
  }
  if (name === 'UnknownError' && /blob|file/i.test(String(err.message || ''))) {
    return new Error("This browser can't save video or photo files here. Private Browsing on an iPad or iPhone does this. Open the app in a normal Safari tab, or use a video link instead.");
  }
  if (name === 'InvalidStateError' || name === 'UnknownError') {
    return new Error('The browser could not open the app storage. Private browsing mode can cause this.');
  }
  return err instanceof Error ? err : new Error(String(err));
}

export class Database {
  /** @param {IDBDatabase} idb @param {string} name */
  constructor(idb, name) {
    this.idb = idb;
    this.name = name;
    idb.onversionchange = () => idb.close();
  }

  /** @param {string} store @param {IDBValidKey} key */
  get(store, key) {
    return this.tx([store], 'readonly', (t) => t.get(store, key));
  }

  /** @param {string} store @returns {Promise<any[]>} */
  getAll(store) {
    return this.tx([store], 'readonly', (t) => t.getAll(store));
  }

  /** @param {string} store @param {string} index @param {IDBValidKey} value @returns {Promise<any[]>} */
  getAllBy(store, index, value) {
    return this.tx([store], 'readonly', (t) => t.getAllBy(store, index, value));
  }

  /** @param {string} store @param {any} value */
  put(store, value) {
    return this.tx([store], 'readwrite', (t) => t.put(store, value));
  }

  /** @param {string} store @param {IDBValidKey} key */
  delete(store, key) {
    return this.tx([store], 'readwrite', (t) => t.delete(store, key));
  }

  /**
   * Runs fn inside one transaction. Only await the helper's methods inside fn,
   * never timers or network calls, or the transaction will auto-commit.
   * Resolves with fn's return value once the transaction has committed.
   * @template T
   * @param {string[]} stores
   * @param {IDBTransactionMode} mode
   * @param {(t: TxHelper) => Promise<T>|T} fn
   * @returns {Promise<T>}
   */
  tx(stores, mode, fn) {
    return new Promise((resolve, reject) => {
      /** @type {IDBTransaction} */
      let t;
      try {
        t = this.idb.transaction(stores, mode);
      } catch (e) {
        reject(friendlyStorageError(e));
        return;
      }
      const helper = new TxHelper(t);
      /** @type {any} */
      let value;
      let failed = false;
      t.oncomplete = () => { if (!failed) resolve(value); };
      t.onerror = () => { failed = true; reject(friendlyStorageError(t.error)); };
      t.onabort = () => { failed = true; reject(friendlyStorageError(t.error || new Error('The change was not saved.'))); };
      Promise.resolve()
        .then(() => fn(helper))
        .then(
          (v) => { value = v; },
          (err) => {
            failed = true;
            try { t.abort(); } catch { /* already finished */ }
            // A failed request inside the transaction reaches here first, as a
            // raw storage error; app errors (sign-in, validation) pass through.
            reject(friendlyStorageError(err));
          },
        );
    });
  }

  close() {
    this.idb.close();
  }
}

export class TxHelper {
  /** @param {IDBTransaction} t */
  constructor(t) { this.t = t; }
  /** @param {string} s @param {IDBValidKey} k */
  get(s, k) { return promisify(this.t.objectStore(s).get(k)); }
  /** @param {string} s @returns {Promise<any[]>} */
  getAll(s) { return promisify(this.t.objectStore(s).getAll()); }
  /** @param {string} s @param {string} i @param {IDBValidKey} v @returns {Promise<any[]>} */
  getAllBy(s, i, v) { return promisify(this.t.objectStore(s).index(i).getAll(v)); }
  /** @param {string} s @param {any} v */
  put(s, v) { return promisify(this.t.objectStore(s).put(v)); }
  /** @param {string} s @param {IDBValidKey} k */
  delete(s, k) { return promisify(this.t.objectStore(s).delete(k)); }
  /** @param {string} s */
  clear(s) { return promisify(this.t.objectStore(s).clear()); }
}

/** @param {string} [name] @returns {Promise<Database>} */
export function openDatabase(name = 'sdc') {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('This browser does not support offline storage. Try a current version of Safari, Chrome, Edge, or Firefox.'));
      return;
    }
    let req;
    try {
      req = indexedDB.open(name, DB_VERSION);
    } catch (e) {
      reject(friendlyStorageError(e));
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const [store, indexes] of Object.entries(STORES)) {
        if (db.objectStoreNames.contains(store)) continue;
        const os = db.createObjectStore(store, { keyPath: 'id' });
        for (const ix of indexes) os.createIndex(ix, ix, { unique: false });
      }
    };
    req.onsuccess = () => resolve(new Database(req.result, name));
    req.onerror = () => reject(friendlyStorageError(req.error));
    req.onblocked = () => reject(new Error('Another tab is updating the app. Close other tabs of this app and reload.'));
  });
}

/** @param {string} name */
export function deleteDatabase(name) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve(undefined);
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve(undefined);
  });
}
