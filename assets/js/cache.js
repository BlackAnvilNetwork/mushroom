/** 15-minute local cache. IndexedDB first, localStorage if IndexedDB is unavailable. */

const DB_NAME = "mushroom";
const DB_VERSION = 1;
const STORE = "sources";
const LS_KEY = "mushroom.cache.v1";

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "sourceId" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB failed"));
  });
}

function readLs() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeLs(map) {
  localStorage.setItem(LS_KEY, JSON.stringify(map));
}

export class SignalCache {
  constructor() {
    this.mode = "memory";
    this.db = null;
    this.memory = new Map();
  }

  async open() {
    try {
      this.db = await openDb();
      this.mode = "indexeddb";
      const stored = await this.#idbAll();
      for (const entry of stored) this.memory.set(entry.sourceId, entry);
    } catch {
      this.mode = "localstorage";
      try {
        const stored = readLs();
        for (const entry of Object.values(stored)) {
          if (entry?.sourceId) this.memory.set(entry.sourceId, entry);
        }
      } catch {
        this.mode = "memory";
      }
    }
    return this.mode;
  }

  get(sourceId) {
    return this.memory.get(sourceId) || null;
  }

  entries() {
    return [...this.memory.values()];
  }

  async put(entry) {
    this.memory.set(entry.sourceId, entry);
    if (this.mode === "indexeddb" && this.db) {
      await this.#idbPut(entry);
      return;
    }
    if (this.mode === "localstorage") {
      try {
        const map = readLs();
        map[entry.sourceId] = entry;
        writeLs(map);
      } catch {
        this.mode = "memory";
      }
    }
  }

  #idbAll() {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(STORE, "readonly");
      const request = tx.objectStore(STORE).getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
  }

  #idbPut(entry) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}

export function isFresh(entry, now = Date.now()) {
  if (!entry?.fetchedAt) return false;
  const ttl = Math.max(1, entry.ttlMinutes || 15) * 60 * 1000;
  return now - Date.parse(entry.fetchedAt) < ttl;
}
