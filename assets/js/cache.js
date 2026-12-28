import { sanitizeSignal } from "./signal-hygiene.js";

/** Tiered local cache (1m–24h TTLs + per-source backoff metadata). IndexedDB first, localStorage fallback. */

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
      const nowMs = Date.now();
      for (const entry of stored) {
        const { healed, changed } = sanitizeCachedEntry(entry, nowMs);
        this.memory.set(healed.sourceId, healed);
        if (changed) this.#idbPut(healed).catch(() => {});
      }
    } catch {
      this.mode = "localstorage";
      try {
        const stored = readLs();
        const nowMs = Date.now();
        let lsDirty = false;
        for (const entry of Object.values(stored)) {
          if (!entry?.sourceId) continue;
          const { healed, changed } = sanitizeCachedEntry(entry, nowMs);
          this.memory.set(healed.sourceId, healed);
          if (changed) {
            stored[healed.sourceId] = healed;
            lsDirty = true;
          }
        }
        if (lsDirty) writeLs(stored);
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
  const fetchedMs = Date.parse(entry.fetchedAt);
  if (!Number.isFinite(fetchedMs)) return false;
  const rawTtl = Number(entry.ttlMinutes);
  const ttlMinutes = Number.isFinite(rawTtl) && rawTtl > 0 ? rawTtl : 15;
  const ttl = Math.max(1, ttlMinutes) * 60 * 1000;
  return now - fetchedMs < ttl;
}

export function sanitizeCachedEntry(entry, nowMs = Date.now()) {
  if (!entry || typeof entry !== "object" || !Array.isArray(entry.signals)) {
    return { healed: entry, changed: false };
  }
  let changed = false;
  const nextSignals = entry.signals.map((sig) => {
    const clean = sanitizeSignal(sig, nowMs);
    if (clean !== sig) changed = true;
    return clean;
  });
  return changed ? { healed: { ...entry, signals: nextSignals }, changed: true } : { healed: entry, changed: false };
}
