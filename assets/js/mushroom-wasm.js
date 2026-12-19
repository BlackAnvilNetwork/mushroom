/**
 * Mushroom Phase 1 — Zero-dependency Universal Browser & Node ES Loader for mushroom_core.wasm
 *
 * - Browser: WebAssembly.instantiateStreaming(fetch(new URL("../wasm/mushroom_core.wasm", import.meta.url)))
 *   with automatic ArrayBuffer fallback if the static host lacks application/wasm MIME type.
 * - Node.js: fs/promises readFile + WebAssembly.instantiate.
 * - Never throws unhandled errors: any load or call failure cleanly marks WASM unavailable so
 *   callers fall back to pure JS seamlessly.
 */

import { WASM_STATE, WASM_TRANSITIONS, transitionState } from "./state-machines.js";

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8");

let wasmExports = null;
let initPromise = null;

const status = {
  phase: WASM_STATE.IDLE,
  engine: "js-fallback",
  loadMs: null,
  error: null,
};

function transitionWasm(event) {
  const transition = transitionState(status.phase, event, WASM_TRANSITIONS);
  if (!transition.accepted) return false;
  status.phase = transition.state;
  return true;
}

function publishGlobalStatus() {
  try {
    if (typeof globalThis !== "undefined") {
      const snapshot = getWasmStatus();
      globalThis.__MUSHROOM_WASM_READY__ = snapshot.ready;
      globalThis.__MUSHROOM_WASM_STATUS__ = snapshot;
    }
  } catch {
    /* ignore */
  }
}

function isNodeRuntime() {
  return typeof process !== "undefined" && process.versions != null && process.versions.node != null;
}

async function instantiateWasm(wasmUrlOrPath) {
  const defaultUrl = new URL("../wasm/mushroom_core.wasm", import.meta.url);
  const target = wasmUrlOrPath ?? defaultUrl;

  if (isNodeRuntime()) {
    const { readFile } = await import("node:fs/promises");
    const { fileURLToPath } = await import("node:url");
    const fsPath =
      target instanceof URL
        ? fileURLToPath(target)
        : String(target).startsWith("file://")
          ? fileURLToPath(target)
          : target;
    const bytes = await readFile(fsPath);
    const mod = await WebAssembly.instantiate(bytes, {});
    return mod.instance;
  }

  const resp = await fetch(target);
  if (!resp.ok) {
    throw new Error(`Failed to fetch mushroom_core.wasm: HTTP ${resp.status}`);
  }

  if (typeof WebAssembly.instantiateStreaming === "function") {
    try {
      const mod = await WebAssembly.instantiateStreaming(resp.clone(), {});
      return mod.instance;
    } catch {
      // Static hosts without application/wasm MIME type fall back cleanly to ArrayBuffer
      const bytes = await resp.arrayBuffer();
      const mod = await WebAssembly.instantiate(bytes, {});
      return mod.instance;
    }
  }

  const bytes = await resp.arrayBuffer();
  const mod = await WebAssembly.instantiate(bytes, {});
  return mod.instance;
}

/**
 * Initialize the Rust WASM core once. Safe to call multiple times; never throws.
 * @param {string | URL} [wasmUrlOrPath]
 * @returns {Promise<boolean>} true if WASM is ready, false if running in JS fallback mode
 */
export function initMushroomWasm(wasmUrlOrPath) {
  if (status.phase === WASM_STATE.READY && wasmExports) return Promise.resolve(true);
  if (initPromise) return initPromise;
  if (!transitionWasm("START")) return Promise.resolve(false);

  status.error = null;
  publishGlobalStatus();

  const started = typeof performance !== "undefined" ? performance.now() : Date.now();
  initPromise = instantiateWasm(wasmUrlOrPath)
    .then((instance) => {
      const exp = instance?.exports;
      if (
        !exp ||
        typeof exp.alloc !== "function" ||
        typeof exp.dealloc !== "function" ||
        typeof exp.last_result_len !== "function" ||
        typeof exp.process_signals_json !== "function" ||
        typeof exp.process_crypto_json !== "function" ||
        !exp.memory
      ) {
        throw new Error("mushroom_core.wasm missing required exports");
      }
      wasmExports = exp;
      transitionWasm("SUCCESS");
      status.engine = "mushroom-wasm-v1";
      status.loadMs = Number(((typeof performance !== "undefined" ? performance.now() : Date.now()) - started).toFixed(2));
      status.error = null;
      publishGlobalStatus();
      return true;
    })
    .catch((err) => {
      wasmExports = null;
      transitionWasm("FAILURE");
      status.engine = "js-fallback";
      status.loadMs = Number(((typeof performance !== "undefined" ? performance.now() : Date.now()) - started).toFixed(2));
      status.error = err instanceof Error ? err.message : String(err);
      initPromise = null;
      publishGlobalStatus();
      return false;
    });

  return initPromise;
}

export function isWasmReady() {
  return status.phase === WASM_STATE.READY && wasmExports !== null;
}

export function getWasmStatus() {
  return {
    ...status,
    ready: status.phase === WASM_STATE.READY,
    loading: status.phase === WASM_STATE.LOADING,
  };
}

function callWasmJson(fnName, payload, extraArgs = []) {
  if (!isWasmReady()) return null;
  let inPtr = 0;
  let outPtr = 0;
  let outLen = 0;
  let inputBytes = null;
  try {
    inputBytes = encoder.encode(JSON.stringify(payload));
    inPtr = wasmExports.alloc(inputBytes.length);
    new Uint8Array(wasmExports.memory.buffer, inPtr, inputBytes.length).set(inputBytes);

    outPtr = wasmExports[fnName](inPtr, inputBytes.length, ...extraArgs);
    outLen = wasmExports.last_result_len();
    const outBytes = new Uint8Array(wasmExports.memory.buffer, outPtr, outLen);
    const parsed = JSON.parse(decoder.decode(outBytes));
    if (parsed && typeof parsed === "object" && typeof parsed.error === "string") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  } finally {
    if (inPtr && inputBytes) {
      try {
        wasmExports.dealloc(inPtr, inputBytes.length);
      } catch {
        /* ignore */
      }
    }
    if (outPtr && outLen) {
      try {
        wasmExports.dealloc(outPtr, outLen);
      } catch {
        /* ignore */
      }
    }
  }
}

/**
 * Process a batch of signals through mushroom_core.wasm (classify, rank, timestamp gate, dedup).
 * Returns null if WASM is not initialized so callers fall back to pure JS.
 *
 * @param {Array<Record<string, any>>} signals
 * @param {number} [nowMs]
 */
export function processSignalsWasm(signals, nowMs) {
  if (!isWasmReady() || !Array.isArray(signals)) return null;
  const explicitNow = typeof nowMs === "number" && Number.isFinite(nowMs) ? nowMs : Date.now();
  return callWasmJson("process_signals_json", signals, [explicitNow]);
}

/**
 * Process a batch of crypto coins through mushroom_core.wasm.
 * Returns null if WASM is not initialized so callers fall back to pure JS.
 *
 * @param {Array<Record<string, any>>} coins
 */
export function processCryptoWasm(coins) {
  if (!isWasmReady() || !Array.isArray(coins)) return null;
  return callWasmJson("process_crypto_json", coins, []);
}
