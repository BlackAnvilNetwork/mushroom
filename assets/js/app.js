import { encodePointer } from "./pointer-codec.js";
import { ADAPTERS } from "./adapters.js";
import { GLOBAL_ADAPTERS } from "./adapters-global.js";
import { OBSERVATION_ADAPTERS } from "./adapters-observations.js";
import { hydrateGlobalSnapshot } from "./global-snapshot.js";
import { isFresh, SignalCache } from "./cache.js";
import { buildDigest, digestMarkdown, digestPrompt } from "./digest.js";
import { loadGdeltMentions, loadGdeltWindow, normalizeArchiveEvent } from "./gdelt-live.js";
import { buildObservatory, httpUrl, loadObservatoryLive } from "./observatory.js";
import { analyze, primaryMetric } from "./stats.js";
import { buildBoard, loadBoardSeries, renderWorldBoard } from "./world-board.js";
import {
  disconnectObservatoryLazyObserver,
  markObservatorySectionMounted,
  observeObservatoryLazySections,
  placeObservatoryLazySection,
  renderObservatoryHero,
} from "./observatory-hero.js";
import { countMarketBackedSignals } from "./observatory-live-select.js";
import { closeInspector, isInspectorOpen, openInspector, openSignalInInspector } from "./inspector-drawer.js";
import {
  closeArticleSpotlight,
  closeShareStudio,
  createShareButton,
  handleDeepLinkIfPresent,
  hasPendingDeepLink,
  isArticleSpotlightOpen,
  isShareStudioOpen,
  loadShareIndex,
  settlePendingDeepLink,
  setShareRuntimeContext,
} from "./share-studio.js";
import { closeCommandPalette, initCommandPalette, isCommandPaletteOpen, openCommandPalette } from "./command-palette.js";
import { initKitNewsletter } from "./kit-newsletter.js";
import { renderGdeltPulseSvg } from "./sparklines.js";
import { getWasmStatus, initMushroomWasm } from "./mushroom-wasm.js";
import { classifyContentDesk, CONTENT_DESKS, matchesTierFilter, primeSignalRanks, rankFeed, rankSignal, renderRankBadge, renderRankingBar } from "./ranking.js";
import { buildCohortContext, buildIntelligenceProfile, renderBadgeStrip } from "./intelligence-badges.js";
import { sanitizeSignal, sanitizeSignalUrl } from "./signal-hygiene.js";
import { buildMarketIndex, isLiveOutcome, MARKET_MAX_AGE_MS, matchMarketsForSignal, refreshPolymarketLive } from "./prediction-markets.js";
import { enrichSignalsWithTension, fetchClobSparkline } from "./market-tension.js";
import { closeMarketCorrelationModal, isMarketCorrelationModalOpen, mountSignalMarketStrip } from "./prediction-markets-ui.js";
import { announceViewSwitch, beginSweep, emitEvent, endSweep, initLiveMotion, reconcileLiveNumbers, triggerRecalc, updateSweepProgress } from "./live-motion.js";
import {
  clearBackoffState,
  computeBackoffState,
  getEffectiveTtlMinutes,
  getRefreshTier,
  isInBackoff,
  isRateLimitStatus,
  isSourceDue,
  POLYMARKET_LIVE_TTL_MINUTES,
  randomJitterMs,
  selectDueAdapters,
  summarizeRefreshTiers,
  SWEEP_MS,
  yieldToMain,
} from "./refresh-scheduler.js";
import {
  applyClusterBoost,
  dedupeSignals,
  fmtAge,
  fmtClock,
  fmtPct,
  fmtUsd,
  esc,
  isBrowserBlocked,
  mapPool,
  materialize,
  PILLARS,
} from "./util.js";

const DECAY_RERANK_MS = 60 * 1000;
const LS_SWEEP = "mushroom.lastSweep";
const LS_THEME = "mushroom.theme";

// Lazy dynamic module caches — keeps initial boot JS small & avoids loading Three.js/tabs eagerly
let _combatLabMod = null;
let _threeVisualsMod = null;
let _radioMapMod = null;
let _chartsMod = null;
let _top100Mod = null;
let _bulkLiveMod = null;
let _agentHubMod = null;
let _grantsMod = null;
let grantsStore = null;
let grantsIndex = null;
let grantsLoader = null;

const GRANTS_DESK_ID = "grants";
const discoverySections = new Map([
  ["jobs", "Jobs"], ["employers", "Employer boards"], ["hackathons", "Hackathons"],
  ["bounties", "Bounties & contests"], ["airdrops", "Airdrops"], ["trends", "Platform trends"],
  ["forex", "Forex"], ["feeds", "Source directory"],
]);

function discoveryDesk() {
  if (!location.hash.startsWith("#explore&")) return null;
  const key = new URLSearchParams(location.hash.slice("#explore&".length)).get("desk");
  return discoverySections.has(key) ? key : null;
}

function discoveryLinks() {
  const current = discoveryDesk();
  return h("nav", { class: "v3-explore-desks", "aria-label": "Explore datasets" },
    [...discoverySections].map(([id, label]) =>
      h("button", { type: "button", class: id === current ? "chip on" : "chip",
        onClick: () => {
          state.pageSize = 100;
          location.hash = "explore&desk=" + id;
        },
      }, label)));
}

function renderDiscovery(section) {
  const panel = h("section", { "aria-label": discoverySections.get(section) }, [
    h("p", { class: "empty" }, "Loading " + discoverySections.get(section) + "…"),
  ]);
  const openDesk = (desk) => {
    history.replaceState(null, "", "#explore");
    setExploreDesk(desk);
    render();
  };
  const primaryLinks = h("nav", { class: "v3-explore-desks", "aria-label": "Explore content desks" }, [
    h("button", { type: "button", class: "chip", onClick: () => openDesk("all") }, "All Desks"),
    ...CONTENT_DESKS.map((d) => h("button", { type: "button", class: "chip", onClick: () => openDesk(d.id) }, d.short)),
    h("button", { type: "button", class: "chip", onClick: () => openDesk(GRANTS_DESK_ID) }, "Grants"),
    ]);
  const wrapper = h("div", { class: "view v3-explore mode-stream" }, [
    h("div", { class: "view-head" }, h("h1", {}, discoverySections.get(section))),
    h("div", { class: "v3-explore-sticky" }, [primaryLinks, discoveryLinks()]), panel,
  ]);
  const refresh = () => {
    wrapper.setAttribute("data-discovery-key", JSON.stringify([section, exploreTerms(), state.pageSize]));
    import("./discovery.js").then(module => module.mountDiscovery(panel, {
      h, select: (...args) => select(...args, refresh), section, terms: exploreTerms(), page: state.pageSize, update: refresh,
      showMore: () => { state.pageSize += 100; refresh(); },
    })).catch(() => panel.replaceChildren(h("button", { type: "button", class: "chip", onClick: refresh }, "Retry loading the directory")));
  };
  refresh();
  return wrapper;
}

const isGrantsHash = () => location.hash.replace(/^#/, "").startsWith("explore&desk=grants");

function loadGrantsDesk() {
  if (!grantsLoader) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "./assets/css/grants-desk.css";
    document.head.append(link);
    grantsLoader = import("./grants-desk.js").then((m) => {
      _grantsMod = m;
      grantsStore = m.createGrantsStore({
        onChange: () => { if (state.view === "explore") scheduleRender(); },
      });
      return m;
    }).catch((error) => { grantsLoader = null; throw error; });
  }
  return grantsLoader;
}

function ensureGrantsStore() {
  if (grantsStore && grantsStore.state !== "idle") return;
  loadGrantsDesk().then(() => grantsStore.load()).catch(() => {});
}

const loadCombatLab = () => (_combatLabMod ? Promise.resolve(_combatLabMod) : import("./combat-lab.js").then((m) => (_combatLabMod = m)));
const loadRadioMap = () => (_radioMapMod ? Promise.resolve(_radioMapMod) : import("./radio-map.js").then((m) => (_radioMapMod = m)));
const loadChartsMod = () => (_chartsMod ? Promise.resolve(_chartsMod) : import("./charts.js").then((m) => (_chartsMod = m)));
const loadTop100Mod = () => (_top100Mod ? Promise.resolve(_top100Mod) : import("./measured-top100.js").then((m) => (_top100Mod = m)));
const loadBulkLiveMod = () => (_bulkLiveMod ? Promise.resolve(_bulkLiveMod) : import("./bulk-live.js").then((m) => (_bulkLiveMod = m)));
const loadAgentHubMod = () => (_agentHubMod ? Promise.resolve(_agentHubMod) : import("./agent-hub.js").then((m) => (_agentHubMod = m)));

function openCombatLabLazy() {
  loadCombatLab().then((m) => m.openCombatLab()).catch(() => {});
}
function closeCombatLabLazy() {
  if (_combatLabMod) _combatLabMod.closeCombatLab();
}
function isCombatLabOpenLazy() {
  return Boolean(_combatLabMod && _combatLabMod.isCombatLabOpen());
}
function disposeThreeScenesIfLoaded() {
  if (_threeVisualsMod && typeof _threeVisualsMod.disposeAllThreeScenes === "function") {
    _threeVisualsMod.disposeAllThreeScenes();
  }
}


const state = {
  signals: [],
  bySource: new Map(),
  health: new Map(),
  catalog: null,
  bulkIndex: null,
  bulkLive: null,
  bulkLiveLoading: false,
  bulkLiveError: null,
  windowIndex: null,
  dayRollup: null,
  seedDigest: null,
  windowPacks: new Map(),
  exploreDensity: "cards",
  exploreDesk: "all",
  exploreViewMode: "grouped",
  exploreRankTier: "all",
  exploreRankSort: "rank",
  exploreMarketsOnly: false,
  lastDecayRerankMs: Date.now(),
  heroDesk: "all",
  heroAlertFilter: "all",
  boardRankTier: "all",
  boardRankSort: "rank",
  measuredTab: "charts",
  cryptoTop100: null,
  marketIndex: null,
  marketMatches: new Map(),
  marketMeta: null,
  marketTelemetryCache: null,
  tension: null,
  radioStations: null,
  top100Ui: { query: "", sector: "all", tier: "all", sort: "mcap" },
  feedRankTier: "all",
  feedRankSort: "rank",
  bulkRankTier: "all",
  bulkRankSort: "rank",
  bulkQuery: "",
  mapSideTab: "events",
  mapSelection: null,
  cohortCtx: null,
  badgeFilter: null,
  windowLoading: false,
  observatoryLive: null,
  observatoryLoading: false,
  selectedWindow: null,
  mapKind: "all",
  worldMode: "board",
  boardSide: "both",
  boardRole: "general",
  boardDomain: "all",
  boardPick: null,
  boardSeries: null,
  boardSeriesLoading: false,
  mapLayer: "all",
  selectedEventId: null,
  selectedPinId: null,
  mapView: null,
  leafletMap: null,
  seedReady: false,
  query: "",
  pillar: "all",
  source: "all",
  sort: "score",
  window: "all",
  view: location.hash === "#subscribe" ? "digest" : (location.hash.replace(/^#/, "").split("&")[0] || "digest"),
  pageSize: 100,
  feedStatus: "all",
  feedDesk: "all",
  feedShown: {},
  feedOpen: {},
  cacheMode: "memory",
  nextSweep: Date.now() + SWEEP_MS,
  lastSweepAt: null,
  lastSweepTier: null,
  polymarketLastFetchedAt: null,
  polymarketBackoff: null,
  sweeping: false,
  booted: false,
};

const cache = new SignalCache();
const main = () => document.querySelector("#main");
let renderQueued = false;

const VIEWS = [
  ["digest", "Observatory"],
  ["explore", "Explore"],
  ["charts", "Measured"],
  ["sources", "Feeds"],
  ["bulk", "Deep now"],
  ["agent", "Agents"],
  ["radio", "Radio"],
];

function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    const active = document.activeElement;
    // The header search lives outside #main. Skipping every search input
    // froze Explore results until blur or Enter.
    if (active && main().contains(active) && active.matches("input, textarea, select")) return;
    if (state.view === "explore" && discoveryDesk() && main().querySelector("[data-discovery-key]")?.getAttribute("data-discovery-key") === JSON.stringify([discoveryDesk(), exploreTerms(), state.pageSize])) { paintChrome(); return; }
    if (isBattleArenaVisibleOnScreen()) {
      paintChrome();
      return;
    }
    render();
  });
}

function adapterById(id) {
  return ADAPTERS.find((adapter) => adapter.id === id);
}

function isBattleArenaVisibleOnScreen() {
  const stage = main()?.querySelector(".vi-smash-stage-wrap");
  return Boolean(stage && stage.isConnected);
}

// A live sweep can monopolize the UI thread for multiple video frames.
// Keep receiving data and coalesce the expensive work until capture stops.
const recordingBrief = () => !!document.querySelector('.msh-video[data-state="recording"]');
let pendingRebuild = false;
function rebuild() {
  pendingRebuild = recordingBrief();
  if (pendingRebuild) return;
  const merged = [];
  for (const list of state.bySource.values()) merged.push(...list);
  const rebuildNowMs = Date.now();
  state.signals = applyClusterBoost(
    dedupeSignals(merged).map((sig) => sanitizeSignal(sig, rebuildNowMs)),
    rebuildNowMs,
  );
  state.lastDecayRerankMs = rebuildNowMs;
  primeSignalRanks(state.signals, state.lastDecayRerankMs);
  state.cohortCtx = buildCohortContext(state.signals);
  state.digest = buildDigest(state.signals, [...state.health.values()], new Date().toISOString(), ADAPTERS.length);
  refreshMarketTension();
  if (hasPendingDeepLink() && isArticleSpotlightOpen()) {
    handleDeepLinkIfPresent(state.signals, inspectorCtx(), { isLoading: true });
  }
  if (isBattleArenaVisibleOnScreen()) {
    paintChrome();
    dispatchSignalsUpdated(["live-rebuild"], "live");
    return;
  }
  scheduleRender();
}

function setHealth(entry) {
  state.health.set(entry.sourceId, entry);
}

let rebuildTimer = 0;
// True while runSweep() still has adapters in flight. Incoming adapter results are
// accumulated into state.bySource and merged with ONE rebuild when the sweep ends,
// instead of a 250 ms rebuild storm (each rebuild re-merges ~2,000 signals and froze
// the main thread for 300-650 ms, dropping the Battle Arena to ~3 FPS).
let sweepInFlight = false;
let sweepRebuildPending = false;
let rebuildCount = 0;

function queueRebuild() {
  if (sweepInFlight) {
    sweepRebuildPending = true;
    return;
  }
  if (rebuildTimer) return;
  rebuildTimer = setTimeout(() => {
    rebuildTimer = 0;
    if (sweepInFlight) {
      sweepRebuildPending = true;
      return;
    }
    rebuildCount += 1;
    rebuild();
  }, 250);
}

function flushSweepRebuild() {
  if (rebuildTimer) {
    clearTimeout(rebuildTimer);
    rebuildTimer = 0;
  }
  if (!sweepRebuildPending) return;
  sweepRebuildPending = false;
  rebuildCount += 1;
  rebuild();
}

function applySignals(sourceId, signals) {
  state.bySource.set(sourceId, signals);
  queueRebuild();
  if (sweepInFlight) maybeFlushSweepForEmptyArena();
}

async function loadJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path} HTTP ${response.status}`);
  return response.json();
}

function getSignalMarketMatch(signal) {
  if (!signal || !state.marketIndex) return null;
  const key = signal.id || signal.url || signal.title;
  if (!key) return null;
  if (state.marketMatches.has(key)) {
    const cached = state.marketMatches.get(key);
    if (!cached || cached.matches.every(({ market }) => isLiveOutcome(market))) return cached;
  }
  const match = matchMarketsForSignal(signal, state.marketIndex);
  state.marketMatches.set(key, match);
  return match;
}

let nextMarketExpiry = Infinity;
function refreshMarketTension() {
  if (!state.marketIndex || !Array.isArray(state.marketIndex.markets) || !state.signals.length) return null;
  const nowMs = Date.now();
  nextMarketExpiry = Infinity;
  for (const {market} of state.marketIndex.markets) {
    if (isLiveOutcome(market, nowMs)) nextMarketExpiry = Math.min(nextMarketExpiry,
      Date.parse(market.closeTime), Date.parse(market.quoteAsOf) + MARKET_MAX_AGE_MS);
  }
  const res = enrichSignalsWithTension(state.signals, state.marketIndex.markets, {
    nowMs,
    getMarketMatch: (sig) => getSignalMarketMatch(sig),
  });
  state.tension = {
    darkMovers: res.darkMovers,
    topTensions: res.topTensions,
    counts: res.counts,
    updatedAt: new Date(nowMs).toISOString(),
  };
  if (typeof window !== "undefined") {
    window.__MUSHROOM_TENSION__ = {
      darkMovers: res.darkMovers,
      topTensions: res.topTensions,
      counts: res.counts,
      updatedAt: state.tension.updatedAt,
      fetchClobSparkline,
    };
  }
  return state.tension;
}

function getCachedMarketTelemetry() {
  if (!state.marketIndex || !state.signals.length) return null;
  const sigCount = state.signals.length;
  const mktCount = state.marketIndex.markets ? state.marketIndex.markets.length : 0;
  if (
    state.marketTelemetryCache &&
    state.marketTelemetryCache.sigCount === sigCount &&
    state.marketTelemetryCache.mktCount === mktCount
  ) {
    return state.marketTelemetryCache;
  }
  let matchedSignals = 0;
  let dualVenueSignals = 0;
  for (const sig of state.signals) {
    const m = getSignalMarketMatch(sig);
    if (!m) continue;
    matchedSignals++;
    if (m.polymarket && m.kalshi) dualVenueSignals++;
  }
  state.marketTelemetryCache = { sigCount, mktCount, matchedSignals, dualVenueSignals };
  return state.marketTelemetryCache;
}

function getRefreshTelemetry(nowMs = Date.now()) {
  const summary = summarizeRefreshTiers(ADAPTERS, (id) => cache.get(id), nowMs);
  const pmBackedOff = isInBackoff(state.polymarketBackoff, nowMs) ? 1 : 0;
  return {
    sweepIntervalMs: SWEEP_MS,
    tierCounts: summary.tierCounts,
    liveSources: summary.live,
    snapshotSources: summary.snapshotOnly,
    backedOffCount: summary.backedOffCount + pmBackedOff,
    lastSweepAt: state.lastSweepAt,
    nextSweepAt: state.nextSweep ? new Date(state.nextSweep).toISOString() : null,
  };
}

function dispatchSignalsUpdated(updatedSources, sweepTier) {
  if (!updatedSources || !updatedSources.length) return;
  if (typeof window === "undefined" || typeof CustomEvent !== "function") return;
  window.dispatchEvent(
    new CustomEvent("mushroom:signals-updated", {
      detail: {
        updatedSources,
        signals: state.signals,
        totalSignals: state.signals.length,
        sweepTier,
        timestamp: new Date().toISOString(),
      },
    }),
  );
}

if (typeof window !== "undefined") {
  window.__MUSHROOM_PERF__ = {
    get rebuildCount() { return rebuildCount; },
    get sweepInFlight() { return sweepInFlight; },
    get sweepRebuildPending() { return sweepRebuildPending; },
    get bootSweepDelayMs() { return BOOT_SWEEP_DELAY_MS; },
  };
}

function agentRuntimeState() {
  return {
    signals: state.signals,
    cohortCtx: state.cohortCtx,
    marketIndex: state.marketIndex,
    marketMatches: state.marketMatches,
    getSignalMarketMatch,
    getMarketTelemetry: getCachedMarketTelemetry,
    tension: state.tension,
    cryptoTop100: state.cryptoTop100,
    radioStations: state.radioStations,
    seedGeneratedAt: state.seedGeneratedAt || null,
    wasmStatus: getWasmStatus(),
    refresh: getRefreshTelemetry(),
  };
}

async function boot() {
  bindShell();
  initKitNewsletter();
  import("./newsletter-outpost.js").catch(() => {});
  setShareRuntimeContext(() => inspectorCtx());
  loadShareIndex();
  if (isGrantsHash()) {
    state.view = "explore";
    state.exploreDesk = GRANTS_DESK_ID;
  }
  loadJson("./data/grants/index.json")
    .then((index) => {
      grantsIndex = index;
      if (state.view === "explore") scheduleRender();
    })
    .catch(() => {});
  // Support ?q=<term> SearchAction deep link
  try {
    const qParam = new URLSearchParams(location.search).get("q");
    if (qParam && qParam.trim()) {
      state.query = qParam.trim();
      const inp = document.querySelector("#search");
      if (inp) inp.value = state.query;
      syncSearchFormUi();
      if (!location.hash || location.hash === "#digest") state.view = "explore";
    }
  } catch {
    /* ignore */
  }
  // Install agent hub API on idle so initial boot stays lean
  const installAgentIdle = () => loadAgentHubMod().then((m) => m.installMushroomAgent(agentRuntimeState)).catch(() => {});
  if (typeof requestIdleCallback === "function") requestIdleCallback(installAgentIdle, { timeout: 1500 });
  else setTimeout(installAgentIdle, 400);
  loadJson("./data/radio-stations.json")
    .then((snap) => {
      if (snap && Array.isArray(snap.stations)) {
        state.radioStations = snap.stations;
        if (state.view === "agent") scheduleRender();
      }
    })
    .catch(() => {});
  const wasmPromise = initMushroomWasm();
  try {
    const savedMode = localStorage.getItem("mushroom.worldMode");
    if (savedMode === "map" || savedMode === "cards" || savedMode === "board") state.worldMode = savedMode;
  } catch {
    /* ignore */
  }
  const windowPromise = loadJson("./data/windows/index.json").catch(() => null);
  const rollupPromise = loadJson("./data/windows/day-rollup.json").catch(() => null);
  const digestSeedPromise = loadJson("./data/digest.json").catch(() => null);
  const top100Promise = loadJson("./data/crypto-top100.json").catch(() => null);
  loadJson("./data/prediction-markets.json")
    .then((snap) => {
      if (!snap || !Array.isArray(snap.markets) || !snap.markets.length) return;
      state.marketIndex = buildMarketIndex(snap.markets);
      state.marketIndex.snapshotAt = snap.generated_at || null;
      state.marketMeta = snap.venues || null;
      state.marketMatches.clear();
      state.marketTelemetryCache = null;
      refreshMarketTension();
      scheduleRender();
      refreshPolymarketIfDue({ force: true }).catch(() => {});
    })
    .catch(() => {});
  // Stage 1: Fetch lightweight <120 KB hero-seed.json first for fast LCP
  const heroSeedPromise = loadJson("./data/hero-seed.json").catch(() => null);
  const [windowIndex, dayRollup, seedDigest, cryptoTop100, heroSeed] = await Promise.all([
    windowPromise,
    rollupPromise,
    digestSeedPromise,
    top100Promise,
    heroSeedPromise,
  ]);
  state.windowIndex = windowIndex;
  state.dayRollup = dayRollup;
  state.seedDigest = seedDigest;
  state.cryptoTop100 = cryptoTop100;
  state.selectedWindow = windowIndex?.newest
    ? (windowIndex.windows || []).find((row) => row.window_iso === windowIndex.newest)?.window || windowIndex.windows?.[0]?.window
    : windowIndex?.windows?.[0]?.window || null;

  if (heroSeed && Array.isArray(heroSeed.signals) && heroSeed.signals.length) {
    for (const signal of heroSeed.signals) {
      if (!state.bySource.has(signal.sourceId)) state.bySource.set(signal.sourceId, []);
      state.bySource.get(signal.sourceId).push(signal);
    }
    for (const row of heroSeed.health || []) setHealth(row);
    state.seedGeneratedAt = heroSeed.generated_at || null;
    state.seedReady = true;
    rebuild();
    handleDeepLinkIfPresent(state.signals, inspectorCtx(), { isLoading: true });
  } else {
    render();
  }
  if (state.selectedWindow) ensureWindowPack(state.selectedWindow);

  // Stage 2: Hydrate full 4 MB seed-snapshot.json after first paint + yield between chunks for INP < 200ms
  await yieldToMain();
  const supplemental = loadJson("./data/global-sources-snapshot.json").catch(() => null);
  const [seed] = await Promise.all([
    loadJson("./data/seed-snapshot.json").catch((error) => ({ signals: [], health: [], error: error.message })),
    wasmPromise,
  ]);
  if (typeof window !== "undefined") {
    const ws = getWasmStatus();
    window.__MUSHROOM_WASM_READY__ = ws.ready;
    window.__MUSHROOM_WASM_STATUS__ = ws;
  }
  if (Array.isArray(seed.signals) && seed.signals.length) {
    // Build the full map off-state across yieldToMain() slices, then swap atomically
    // so concurrent callbacks/renders never observe a cleared or half-populated bySource.
    const nextBySource = new Map();
    const list = seed.signals;
    for (let i = 0; i < list.length; i++) {
      const signal = list[i];
      if (!nextBySource.has(signal.sourceId)) nextBySource.set(signal.sourceId, []);
      nextBySource.get(signal.sourceId).push(signal);
      if (i > 0 && i % 600 === 0) await yieldToMain();
    }
    state.bySource = nextBySource;
    for (const row of seed.health || []) setHealth(row);
    state.seedGeneratedAt = seed.generated_at || null;
    state.seedReady = true;
    rebuild();
    handleDeepLinkIfPresent(state.signals, inspectorCtx(), { isLoading: true });
  }
  const globalIds = new Set([...GLOBAL_ADAPTERS, ...OBSERVATION_ADAPTERS].map(a => a.id));
  if (hydrateGlobalSnapshot(await supplemental, state.bySource, state.health, globalIds)) rebuild();
  ensureBoardSeries();
  state.cacheMode = await cache.open();
  let cacheHits = 0;
  const hydrateNowMs = Date.now();
  for (const entry of cache.entries()) {
    const seedRow = state.health.get(entry.sourceId);
    const cacheTime = safeTimeMs(entry.fetchedAt);
    const seedTime = safeTimeMs(seedRow?.fetchedAt);
    if (entry.signals?.length && cacheTime >= seedTime) {
      state.bySource.set(
        entry.sourceId,
        entry.signals.map((sig) => sanitizeSignal(sig, hydrateNowMs)),
      );
      setHealth(entry);
      cacheHits += 1;
    }
  }
  if (cacheHits) rebuild();
  if (hasPendingDeepLink()) {
    handleDeepLinkIfPresent(state.signals, inspectorCtx(), { isLoading: true });
  }
  state.booted = true;
  refreshObservatoryLive();
  const stored = Number(localStorage.getItem(LS_SWEEP) || 0);
  const nowBoot = Date.now();
  state.nextSweep = stored && stored + SWEEP_MS > nowBoot ? stored + SWEEP_MS : nowBoot + SWEEP_MS;
  if (hasPendingDeepLink()) {
    if (document.visibilityState === "visible" && !sweepLock) {
      // Unresolved deep-link: run live feed sweep promptly instead of waiting 18s
      refreshStale();
    } else {
      settlePendingDeepLink(state.signals, inspectorCtx());
    }
  } else if ((!stored || nowBoot >= stored + SWEEP_MS) && document.visibilityState === "visible") {
    // Let the initial Observatory paint and Battle Arena run at full frame rate first;
    // the automatic boot sweep (100+ adapters) starts after a short grace period.
    // Manual "Refresh all" still runs immediately at any time.
    scheduleBootSweep();
  }
  setInterval(tick, 1000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && !state.sweeping && Date.now() >= state.nextSweep) {
      refreshStale();
    }
  });
}

async function ensureBoardSeries() {
  if (state.boardSeriesLoading) return;
  state.boardSeriesLoading = true;
  scheduleRender();
  try {
    state.boardSeries = await loadBoardSeries(state.signals);
  } catch (error) {
    state.boardSeries = { series: [], error: error.message || "Series refresh failed." };
  }
  state.boardSeriesLoading = false;
  scheduleRender();
}

function setWorldMode(mode) {
  markObservatorySectionMounted("world");
  state.worldMode = mode;
  try {
    localStorage.setItem("mushroom.worldMode", mode);
  } catch {
    /* ignore */
  }
  if (mode === "board") ensureBoardSeries();
  render();
}

function currentWindowPack() {
  return state.windowPacks.get(state.selectedWindow) || null;
}

async function ensureWindowPack(stamp) {
  if (!stamp || state.windowPacks.get(stamp)?.ready) return state.windowPacks.get(stamp);
  if (state.windowPacks.get(stamp)?.loading) return state.windowPacks.get(stamp);
  state.windowPacks.set(stamp, { loading: true, events: [], mentions: null, ready: false });
  state.windowLoading = true;
  if (!isBattleArenaVisibleOnScreen()) scheduleRender();
  let events = [];
  try {
    const local = await loadJson(`./data/windows/${stamp}.json`).catch(() => null);
    if (Array.isArray(local?.events) && local.events.length) {
      events = local.events.map(normalizeArchiveEvent).filter((event) => httpUrl(event.url));
    } else {
      events = await loadGdeltWindow(stamp);
    }
  } catch {
    events = [];
  }
  state.windowPacks.set(stamp, { loading: true, events, mentions: null, ready: false });
  state.windowLoading = false;
  if (!isBattleArenaVisibleOnScreen()) scheduleRender();
  try {
    const mentions = await loadGdeltMentions(stamp);
    state.windowPacks.set(stamp, { loading: false, events, mentions, ready: true });
  } catch {
    state.windowPacks.set(stamp, { loading: false, events, mentions: null, ready: true });
  }
  if (!isBattleArenaVisibleOnScreen()) scheduleRender();
  return state.windowPacks.get(stamp);
}

function rerankLiveSignals() {
  if (recordingBrief()) {
    pendingRebuild = true;
    return;
  }
  if (!state.signals.length) return;
  const t0 = performance.now();
  const nowMs = Date.now();
  state.lastDecayRerankMs = nowMs;
  primeSignalRanks(state.signals, nowMs);
  state.digest = buildDigest(state.signals, [...state.health.values()], new Date(nowMs).toISOString(), ADAPTERS.length);
  if (isBattleArenaVisibleOnScreen()) {
    paintChrome();
    dispatchSignalsUpdated(["rerank"], "live");
  } else {
    scheduleRender();
  }
  requestAnimationFrame(() => {
    reconcileLiveNumbers(main(), { forceFlash: true });
    triggerRecalc({ label: "Recalculated desks", count: state.signals.length, unit: "signals", durationMs: performance.now() - t0 });
  });
}

function tick() {
  if (recordingBrief()) return;
  if (pendingRebuild) rebuild();
  if (Date.now() >= nextMarketExpiry) {
    state.marketMatches.clear();
    state.marketTelemetryCache = null;
    refreshMarketTension();
    scheduleRender();
  }
  const node = document.querySelector("#countdown");
  if (!node) return;
  const nowMs = Date.now();
  const remain = Math.max(0, state.nextSweep - nowMs);
  node.textContent = state.sweeping ? "Sweeping…" : `Next pulse ${fmtClock(remain)}`;
  updateSweepProgress(remain, SWEEP_MS);
  if (!state.sweeping && remain <= 0 && document.visibilityState === "visible") {
    refreshStale();
    return;
  }
  if (
    state.booted &&
    !state.sweeping &&
    document.visibilityState === "visible" &&
    (state.view === "digest" || state.view === "explore") &&
    nowMs - state.lastDecayRerankMs >= DECAY_RERANK_MS
  ) {
    rerankLiveSignals();
  }
}

function serveSnapshot(adapter) {
  const existing = state.health.get(adapter.id);
  if (existing?.attemptedAt && existing.status !== "snapshot") return;
  setHealth({
    sourceId: adapter.id,
    name: adapter.name,
    status: "snapshot",
    fetchedAt: existing?.fetchedAt || state.seedGeneratedAt,
    ttlMinutes: getEffectiveTtlMinutes(adapter),
    refreshTier: getRefreshTier(adapter),
    count: (state.bySource.get(adapter.id) || []).length,
    latencyMs: null,
    error: null,
    delivery: "snapshot_json",
  });
}

function adapterIsSnapshotOnly(adapter) {
  return adapter.delivery !== "browser_direct" || isBrowserBlocked(adapter.url);
}

async function refreshPolymarketIfDue({ force = false } = {}) {
  if (!state.marketIndex) return { updated: false, skipped: true };
  const nowMs = Date.now();
  const pmEntry = {
    fetchedAt: state.polymarketLastFetchedAt,
    backoffCount: state.polymarketBackoff?.backoffCount || 0,
    backoffUntil: state.polymarketBackoff?.backoffUntil || 0,
    lastStatus: state.polymarketBackoff?.lastStatus || 200,
  };
  const pmAdapter = {
    id: "polymarket_live",
    ttlMinutes: POLYMARKET_LIVE_TTL_MINUTES,
    url: "https://gamma-api.polymarket.com/markets",
    delivery: "browser_direct",
  };
  if (!isSourceDue(pmAdapter, pmEntry, nowMs, { force })) {
    return { updated: false, skipped: true };
  }
  const res = await refreshPolymarketLive(state.marketIndex);
  if (!res?.updatedCount) {
    state.marketMatches.clear();
    state.marketTelemetryCache = null;
    refreshMarketTension();
    scheduleRender();
  }
  if (res && isRateLimitStatus(res.status, res.retryAfter)) {
    state.polymarketBackoff = computeBackoffState(state.polymarketBackoff, {
      status: res.status,
      retryAfter: res.retryAfter,
      nowMs: Date.now(),
    });
    return { updated: false, rateLimited: true };
  }
  if (res && res.updatedCount > 0) {
    state.polymarketLastFetchedAt = res.fetchedAt || new Date().toISOString();
    state.polymarketBackoff = clearBackoffState();
    state.marketMatches.clear();
    state.marketTelemetryCache = null;
    refreshMarketTension();
    if (isBattleArenaVisibleOnScreen()) {
      paintChrome();
      dispatchSignalsUpdated(["polymarket_live"], "live");
    } else {
      scheduleRender();
    }
    return { updated: true, updatedCount: res.updatedCount };
  }
  return { updated: false };
}

async function runAdapter(adapter, { force = false, jitter = false } = {}) {
  if (adapterIsSnapshotOnly(adapter)) {
    serveSnapshot(adapter);
    return { updated: false, skipped: true };
  }
  const ttlMinutes = getEffectiveTtlMinutes(adapter);
  const refreshTier = getRefreshTier(adapter);
  const cached = cache.get(adapter.id);
  const nowMs = Date.now();

  if (!isSourceDue(adapter, cached, nowMs, { force })) {
    if (cached && !isInBackoff(cached, nowMs) && cached.signals?.length) {
      if (!state.bySource.has(adapter.id)) applySignals(adapter.id, cached.signals);
      setHealth({ ...cached, ttlMinutes, refreshTier });
    }
    return { updated: false, skipped: true };
  }

  if (jitter) {
    await new Promise((resolve) => setTimeout(resolve, randomJitterMs(50, 350)));
  }

  const started = performance.now();
  try {
    const raw = await adapter.collect();
    if (String(adapter.url).includes("coingecko")) await new Promise((resolve) => setTimeout(resolve, 400));
    const fetchedAt = new Date().toISOString();
    const signals = await materialize(adapter, raw, fetchedAt);
    if (!signals.length) throw new Error("No items parsed");
    const entry = {
      sourceId: adapter.id,
      name: adapter.name,
      fetchedAt,
      ttlMinutes,
      refreshTier,
      signals,
      status: "ok",
      latencyMs: Math.round(performance.now() - started),
      error: null,
      count: signals.length,
      delivery: "browser_direct",
      ...clearBackoffState(),
    };
    await cache.put(entry);
    setHealth(entry);
    applySignals(adapter.id, signals);
    return { updated: true, sourceId: adapter.id, tier: refreshTier };
  } catch (error) {
    const previous = state.bySource.get(adapter.id) || [];
    const latencyMs = Math.round(performance.now() - started);
    const rateLimited = isRateLimitStatus(error?.status, error?.retryAfter);
    const prevFetchedAt = cached?.fetchedAt || state.health.get(adapter.id)?.fetchedAt || null;

    if (rateLimited) {
      const backoff = computeBackoffState(cached, {
        status: error.status,
        retryAfter: error.retryAfter,
        nowMs: Date.now(),
      });
      const cooldownMin = Math.max(1, Math.round(backoff.cooldownMs / 60000));
      const backedEntry = {
        ...(cached || {}),
        sourceId: adapter.id,
        name: adapter.name,
        fetchedAt: prevFetchedAt,
        ttlMinutes,
        refreshTier,
        signals: cached?.signals || previous,
        status: previous.length ? "degraded" : "error",
        latencyMs,
        error: `HTTP ${error.status} (backed off ${cooldownMin}m)`,
        count: previous.length,
        delivery: "browser_direct",
        backoffCount: backoff.backoffCount,
        backoffUntil: backoff.backoffUntil,
        lastStatus: backoff.lastStatus,
      };
      await cache.put(backedEntry);
      setHealth(backedEntry);
    } else {
      setHealth({
        sourceId: adapter.id,
        name: adapter.name,
        fetchedAt: prevFetchedAt,
        ttlMinutes,
        refreshTier,
        status: previous.length ? "degraded" : "error",
        latencyMs,
        error: error.message || "Fetch failed",
        count: previous.length,
        delivery: "browser_direct",
        backoffCount: cached?.backoffCount || 0,
        backoffUntil: cached?.backoffUntil || 0,
        lastStatus: Number(error?.status) || 0,
      });
    }
    if (!isBattleArenaVisibleOnScreen()) scheduleRender();
    return { updated: false, rateLimited, error: error.message || "Fetch failed" };
  }
}

function adapterNeedsSweepBoost(adapter) {
  const count = (state.bySource.get(adapter.id) || []).length;
  if (!count) return true;
  const status = state.health.get(adapter.id)?.status;
  return status === "error" || status === "degraded";
}

function sortSweepQueue(adapters) {
  const tierRank = { fast: 0, medium: 1, standard: 2, slow: 3 };
  return [...adapters].sort((a, b) => {
    const tA = tierRank[getRefreshTier(a)] ?? 2;
    const tB = tierRank[getRefreshTier(b)] ?? 2;
    if (tA !== tB) return tA - tB;
    const boostA = adapterNeedsSweepBoost(a) ? 0 : 1;
    const boostB = adapterNeedsSweepBoost(b) ? 0 : 1;
    if (boostA !== boostB) return boostA - boostB;
    return a.priority - b.priority;
  });
}

let sweepLock = false;

function showCountdown() {
  // Never clear the sweep-active guard while adapters are still in flight.
  if (!sweepInFlight) state.sweeping = false;
  const node = document.querySelector("#countdown");
  if (!node) return;
  const remain = Math.max(0, state.nextSweep - Date.now());
  node.textContent = `Next pulse ${fmtClock(remain)}`;
}

async function runSweep(forceLive) {
  if (sweepLock) return;
  if (!forceLive && typeof document !== "undefined" && document.visibilityState !== "visible") {
    return;
  }
  sweepLock = true;
  sweepInFlight = true;
  state.sweeping = true;
  // A manual "Refresh all" (or any sweep) satisfies the delayed boot sweep.
  if (bootSweepTimer) {
    clearTimeout(bootSweepTimer);
    bootSweepTimer = 0;
  }
  const sweepStartMs = Date.now();
  state.nextSweep = sweepStartMs + SWEEP_MS;
  beginSweep(forceLive ? "Recalculating live feeds…" : "Pulsing due live feeds…");
  const countdown = document.querySelector("#countdown");
  if (countdown) countdown.textContent = "Sweeping…";
  // Keep "Sweeping…" (and state.sweeping) accurate for the whole sweep; the finally
  // block below releases it once every adapter has settled.
  const updatedSources = [];
  const updatedTiers = new Set();
  try {
    // Ensure snapshot-only sources have health metadata recorded once
    for (const adapter of ADAPTERS) {
      if (adapterIsSnapshotOnly(adapter) && !state.health.has(adapter.id)) {
        serveSnapshot(adapter);
      }
    }

    // Select ONLY due live browser-direct sources (respecting per-source TTL + 429 backoff)
    const dueAdapters = selectDueAdapters(ADAPTERS, (id) => cache.get(id), sweepStartMs, {
      force: Boolean(forceLive),
    });
    const queue = sortSweepQueue(dueAdapters);

    if (queue.length) {
      const results = await mapPool(
        queue,
        (adapter) => runAdapter(adapter, { force: Boolean(forceLive), jitter: !forceLive }),
        { concurrency: 4 },
      );
      for (const res of results) {
        if (res && res.updated && res.sourceId) {
          updatedSources.push(res.sourceId);
          if (res.tier) updatedTiers.add(res.tier);
        }
      }
    }

    // Polymarket live CORS odds refresh once per 5-minute sweep (backoff-protected)
    if (state.marketIndex) {
      try {
        const pmRes = await refreshPolymarketIfDue({ force: Boolean(forceLive) });
        if (pmRes && pmRes.updated) {
          updatedSources.push("polymarket_live");
          updatedTiers.add("fast");
        }
      } catch {
        /* non-blocking */
      }
    }

    if (forceLive) {
      refreshObservatoryLive();
    }

    const sweepEndMs = Date.now();
    state.lastSweepAt = new Date(sweepEndMs).toISOString();
    state.nextSweep = sweepEndMs + SWEEP_MS;
    const sweepTier = forceLive
      ? "all"
      : updatedTiers.has("slow")
        ? "slow"
        : updatedTiers.has("standard")
          ? "standard"
          : updatedTiers.has("medium")
            ? "medium"
            : "fast";
    state.lastSweepTier = sweepTier;
    localStorage.setItem(LS_SWEEP, String(sweepEndMs));

    if (updatedSources.length > 0) {
      dispatchSignalsUpdated(updatedSources, sweepTier);
    }
  } finally {
    sweepLock = false;
    sweepInFlight = false;
    // Single flush: merge every adapter result accumulated during the sweep once.
    flushSweepRebuild();
    if (hasPendingDeepLink()) {
      handleDeepLinkIfPresent(state.signals, inspectorCtx(), { isLoading: false });
    }
    showCountdown();
    rerankLiveSignals();
    endSweep("Synced");
  }
}

// Normally the boot sweep waits so the arena can run at full frame rate first.
// When the arena mounted with no fighters (stale seed and no cached roster), start
// the live sweep almost immediately so fresh signals reach the empty stage sooner.
const BOOT_SWEEP_DELAY_MS = 18000;
const BOOT_SWEEP_EMPTY_ARENA_DELAY_MS = 1200;
let bootSweepTimer = 0;

function scheduleBootSweep() {
  if (bootSweepTimer) return;
  bootSweepScheduledAt = Date.now();
  bootSweepTimer = setTimeout(() => {
    bootSweepTimer = 0;
    if (document.visibilityState !== "visible") {
      // Try again shortly once the tab is visible (visibilitychange also re-checks).
      bootSweepTimer = setTimeout(() => {
        bootSweepTimer = 0;
        if (document.visibilityState === "visible" && !sweepLock) refreshStale();
        else if (!sweepLock) scheduleBootSweep();
      }, 2000);
      return;
    }
    if (bootSweepShouldWaitLonger()) {
      bootSweepTimer = setTimeout(() => {
        bootSweepTimer = 0;
        scheduleBootSweepFire();
      }, 1000);
      return;
    }
    if (!sweepLock) refreshStale();
  }, BOOT_SWEEP_EMPTY_ARENA_DELAY_MS);
}

function scheduleBootSweepFire() {
  if (document.visibilityState !== "visible") {
    bootSweepTimer = setTimeout(() => {
      bootSweepTimer = 0;
      if (document.visibilityState === "visible" && !sweepLock) refreshStale();
      else if (!sweepLock) scheduleBootSweepFire();
    }, 2000);
    return;
  }
  if (bootSweepShouldWaitLonger()) {
    bootSweepTimer = setTimeout(() => {
      bootSweepTimer = 0;
      scheduleBootSweepFire();
    }, 1000);
    return;
  }
  if (!sweepLock) refreshStale();
}

let bootSweepScheduledAt = 0;
// Decide at fire time: the arena mounts asynchronously, so at scheduling time it
// usually does not exist yet. Empty arena -> sweep now; otherwise keep the 18s grace.
function bootSweepShouldWaitLonger() {
  if (arenaMountedEmpty()) return false;
  return Date.now() - bootSweepScheduledAt < BOOT_SWEEP_DELAY_MS;
}

function arenaMountedEmpty() {
  const sec = document.querySelector(".vi-arena-section");
  if (!sec) return false;
  const dbg = sec.getArenaDebug?.();
  return Boolean(dbg && dbg.contenders === 0);
}

// While a sweep is in flight, rebuilds are batched until it ends. If the arena is
// still empty, fold in freshly arrived sources as they land (throttled) so the
// fighters spawn as soon as the first fresh signals arrive instead of after the
// whole 100+ source sweep finishes.
let emptyArenaFlushTimer = 0;
let emptyArenaFlushAt = 0;
function maybeFlushSweepForEmptyArena() {
  if (!sweepInFlight || !sweepRebuildPending || emptyArenaFlushTimer) return;
  if (!arenaMountedEmpty()) return;
  const wait = Math.max(0, 1500 - (Date.now() - emptyArenaFlushAt));
  emptyArenaFlushTimer = setTimeout(() => {
    emptyArenaFlushTimer = 0;
    if (!sweepInFlight || !sweepRebuildPending || !arenaMountedEmpty()) return;
    emptyArenaFlushAt = Date.now();
    sweepRebuildPending = false;
    rebuildCount += 1;
    rebuild();
  }, wait);
}

async function refreshStale() {
  if (recordingBrief()) {
    state.nextSweep = Date.now();
    return;
  }
  return runSweep(false);
}

async function refreshAll() {
  const btn = document.querySelector("#refresh");
  if (btn) {
    btn.setAttribute("aria-busy", "true");
    btn.disabled = true;
  }
  try {
    return await runSweep(true);
  } finally {
    if (btn) {
      btn.removeAttribute("aria-busy");
      btn.disabled = false;
    }
  }
}

function haystack(signal) {
  if (!signal._hay) {
    signal._hay = [signal.title, signal.summary, signal.soundByte, signal.source, signal.category, ...(signal.tags || [])]
      .join(" ")
      .toLowerCase();
  }
  return signal._hay;
}

const GDELT_GENERIC = /^(actor|media|university|chamber|government|police|citizen|official|employee|student|civilian|lawyer|business|company|men|women|people|group|minister|spokesman|organization|organisation)$/i;

function noisyGdelt(signal) {
  if (signal.sourceId !== "gdelt_events_15m") return false;
  const title = String(signal.title || "");
  const parts = title.split(/\s*↔\s*/);
  if (parts.length < 2) return false;
  const left = parts[0].trim();
  const right = parts[1].trim().split(/\s+/)[0] || "";
  if (/^actor$/i.test(left)) return true;
  return GDELT_GENERIC.test(left) && GDELT_GENERIC.test(right);
}

function sameText(left, right) {
  const norm = (value) => String(value || "").toLowerCase().replace(/\s+/g, " ").trim();
  const a = norm(left);
  const b = norm(right);
  return Boolean(a) && a === b;
}

function cardCopy(signal) {
  const title = String(signal.title || "").trim();
  for (const candidate of [signal.soundByte, signal.summary]) {
    const text = String(candidate || "").trim();
    if (!text || sameText(text, title)) continue;
    if (text.toLowerCase().startsWith(title.toLowerCase()) && text.length < title.length + 16) continue;
    return text;
  }
  return "";
}

function decodeEntities(text) {
  return String(text || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&ndash;/g, "–")
    .replace(/&mdash;/g, "—")
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function pctText(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "";
  return fmtPct(n);
}

function compactNum(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "";
  return n.toLocaleString("en-US");
}

/* Explore cards: fuller 2–3 line context built from the summary plus metrics/tags
   that the title, metric line, and badges do not already spell out. */
function exploreCardCopy(signal) {
  const title = decodeEntities(signal.title);
  const metrics = signal.metrics || {};
  const summary = decodeEntities(signal.summary);
  const sound = decodeEntities(signal.soundByte);
  const usable = (text) => text && !sameText(text, title) && !/^https?:\/\//i.test(text);
  let base = "";
  // Summaries carry the extra descriptors (sector, category); sound bites mostly restate the title.
  if (usable(summary)) base = summary;
  else if (usable(sound)) base = sound;
  else if (usable(summary)) base = summary;
  else if (usable(sound)) base = sound;
  // Drop a leading repeat of the title ("Morpho Midnight TVL …" -> "TVL …").
  if (base && title && base.toLowerCase().startsWith(title.toLowerCase())) {
    const rest = base.slice(title.length).replace(/^[\s:·,–—-]+/, "");
    if (rest.length >= 8) base = rest.charAt(0).toUpperCase() + rest.slice(1);
  }
  base = base.replace(/^In this 15-minute world window,\s*/i, "");
  base = base.replace(/^GDELT 15-min event \d+:\s*/i, "");
  // GDELT sound bites restate the headline after the window prefix; keep only the facts after it.
  if (base && title && base.toLowerCase().startsWith(title.toLowerCase())) {
    const rest = base.slice(title.length).replace(/^[\s:·,;.–—-]+/, "");
    base = rest.length >= 4 ? rest.charAt(0).toUpperCase() + rest.slice(1) : "";
  } else if (base && title && title.toLowerCase().startsWith(base.toLowerCase().replace(/…$/, "").trim())) {
    base = "";
  }
  if (base) base = base.charAt(0).toUpperCase() + base.slice(1);

  const lower = base.toLowerCase();
  const extras = [];
  const add = (label, present) => { if (!present && !extras.some((e) => e.toLowerCase() === String(label).toLowerCase())) extras.push(label); };
  const has = (re) => re.test(lower);
  if (metrics.change_1h != null && metrics.change_1h !== "") add(pctText(metrics.change_1h) + " 1h", has(/\b1h\b/));
  if (metrics.change_7d != null && metrics.change_7d !== "") add(pctText(metrics.change_7d) + " 7d", has(/\b7d\b/));
  if (metrics.market_cap != null && Number(metrics.market_cap) > 0) add("mcap " + fmtUsd(Number(metrics.market_cap)), has(/mcap|market cap/));
  if (metrics.volume_usd != null && Number(metrics.volume_usd) > 0) add("vol " + fmtUsd(Number(metrics.volume_usd)), has(/\bvol/));
  if (metrics.rank != null && metrics.rank !== "") add("rank #" + metrics.rank, has(/rank/));
  if (metrics.cvss != null && metrics.cvss !== "") add("CVSS " + metrics.cvss, has(/cvss/));
  if (metrics.epss != null && metrics.epss !== "") add("EPSS " + (Number(metrics.epss) * 100).toFixed(1) + "%", has(/epss/));
  if (metrics.severity && !metrics.cvss) add(String(metrics.severity), lower.includes(String(metrics.severity).toLowerCase()));
  if (metrics.points != null) add(compactNum(metrics.points) + " points", has(/point/));
  if (metrics.comments != null) add(compactNum(metrics.comments) + " comments", has(/comment/));
  if (metrics.tone != null && metrics.tone !== "") add("tone " + Number(metrics.tone).toFixed(1), has(/tone/));
  if (metrics.sources != null && Number(metrics.sources) > 1) add(metrics.sources + " outlets", has(/outlet|sources/));
  if (metrics.followers != null) add(compactNum(metrics.followers) + " followers", has(/follower/));
  if (metrics.uses != null && metrics.change_pct != null) add(pctText(metrics.change_pct) + " vs prior day", has(/versus|vs/));

  const skipTag = /^(gdelt|15min|defi|job|nvd|cve|security|mastodon|hacker-news|top|best|new|ashby|remotive|arbeitnow|world|\d+|[a-z]{2})$/i;
  const hay = lower + " " + title.toLowerCase();
  const tags = (Array.isArray(signal.tags) ? signal.tags : [])
    .map((t) => decodeEntities(t))
    .filter((t) => t && t.length > 2 && t.length <= 28 && !skipTag.test(t) && !(t.length <= 5 && t === t.toUpperCase() && /[A-Z]/.test(t)) && !hay.includes(t.toLowerCase()) &&
      !(metrics.symbol && t.toUpperCase() === String(metrics.symbol).toUpperCase()) &&
      !extras.some((e) => e.toLowerCase() === t.toLowerCase()));
  if (tags.length) extras.push(tags.slice(0, 2).join(", "));

  const parts = [];
  if (base) parts.push(base.replace(/[\s.]+$/, ""));
  if (extras.length) parts.push(extras.join(" · "));
  let text = parts.join(" · ");
  if (text && !/[.!?…]$/.test(text)) text += ".";
  return text;
}

function rundownText(signal) {
  if (noisyGdelt(signal)) return "";
  const metrics = signal.metrics || {};
  if (signal.categoryId === "markets") {
    const move = metrics.change_pct != null && metrics.change_pct !== "" ? fmtPct(Number(metrics.change_pct)) : "";
    const price = metrics.price_usd != null ? fmtUsd(metrics.price_usd) : metrics.tvl_usd != null ? `${fmtUsd(metrics.tvl_usd)} TVL` : "";
    const sentence = String(signal.soundByte || "").trim();
    const title = String(signal.title || "").trim();
    if (sentence && !sameText(sentence, title) && sentence.length > title.length + 8) return sentence;
    const name = metrics.symbol && !title.toUpperCase().includes(String(metrics.symbol).toUpperCase()) ? `${title} (${metrics.symbol})` : title;
    return [name, price, move].filter(Boolean).join(" · ");
  }
  return signal.title;
}

function exploreTerms() {
  return state.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

function visibleSignals({ pillar = state.pillar } = {}) {
  const terms = exploreTerms();
  let rows = state.signals.filter((signal) => !noisyGdelt(signal));
  if (pillar !== "all") rows = rows.filter((signal) => signal.categoryId === pillar);
  if (state.source !== "all") rows = rows.filter((signal) => signal.sourceId === state.source);
  if (state.window !== "all") {
    const span = state.window === "24h" ? 864e5 : state.window === "7d" ? 7 * 864e5 : 30 * 864e5;
    const cut = Date.now() - span;
    rows = rows.filter((signal) => Date.parse(signal.timestamp) >= cut);
  }
  if (terms.length) rows = rows.filter((signal) => terms.every((term) => haystack(signal).includes(term)));
  rows = rows.slice();
  if (state.sort === "time") rows.sort((a, b) => safeSortTimeMs(b.timestamp) - safeSortTimeMs(a.timestamp));
  else if (state.sort === "relevance" && terms.length) {
    rows.sort((a, b) => relevance(b, terms) - relevance(a, terms) || b.score - a.score);
  } else rows.sort((a, b) => b.score - a.score || safeTimeMs(b.timestamp) - safeTimeMs(a.timestamp));
  return rows;
}

function safeTimeMs(val) {
  if (val === null || val === undefined || val === "") return 0;
  const ms = typeof val === "number" ? val : Date.parse(val);
  return Number.isFinite(ms) ? ms : 0;
}

function safeSortTimeMs(val, nowMs = Date.now()) {
  const ms = safeTimeMs(val);
  if (!ms) return 0;
  // Unallowlisted future timestamps must never sort above current breaking news
  return ms > nowMs + 5 * 60_000 ? 0 : ms;
}

function syncSearchFormUi() {
  const form = document.querySelector("#search-form");
  const input = document.querySelector("#search");
  if (form && input) form.classList.toggle("has-value", Boolean(input.value));
}

function clearSearchQueryParam() {
  try {
    const url = new URL(location.href);
    if (url.searchParams.has("q")) {
      url.searchParams.delete("q");
      history.replaceState(null, "", url.pathname + url.search + url.hash);
    }
  } catch {
    /* ignore */
  }
}

function filtersAreActive() {
  return Boolean(state.query.trim()) || state.pillar !== "all" || state.source !== "all" || state.window !== "all" || state.sort !== "score";
}

function clearExploreFilters() {
  state.query = "";
  state.pillar = "all";
  state.source = "all";
  state.window = "all";
  state.sort = "score";
  state.pageSize = 100;
  const input = document.querySelector("#search");
  if (input) input.value = "";
  syncSearchFormUi();
  clearSearchQueryParam();
  render();
}

function relevance(signal, terms) {
  const hay = haystack(signal);
  return terms.reduce((sum, term) => sum + (hay.includes(term) ? 1 : 0), 0) + signal.score;
}

function h(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
    else node.setAttribute(key, value);
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child == null || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

document.addEventListener("mushroom:lazy-world-mounted", () => {
  if (state.view === "digest" && state.worldMode === "map") mountAtlasMap();
});

function render() {
  initLiveMotion();
  paintChrome();
  disposeThreeScenesIfLoaded();
  const root = main();
  root.replaceChildren();
  if (state.view === "explore") root.append(renderExplore());
  else if (state.view === "charts") root.append(renderChartView());
  else if (state.view === "sources") root.append(renderSources());
  else if (state.view === "bulk") {
    root.append(renderBulk());
    ensureBulkLive();
  } else if (state.view === "agent") root.append(renderAgent());
  else if (state.view === "radio") {
    if (_radioMapMod) {
      root.append(_radioMapMod.renderRadioView());
    } else {
      const radioHost = h("div", { class: "view" }, [h("p", { class: "empty" }, "Loading Global Radio Map…")]);
      root.append(radioHost);
      loadRadioMap().then(() => { if (state.view === "radio") render(); }).catch(() => {});
    }
  }
  else {
    root.append(renderDigest());
    observeObservatoryLazySections(root);
  }
  if (state.view === "digest" && state.worldMode === "map") mountAtlasMap();
  if (_radioMapMod) {
    _radioMapMod.setRadioHostView(state.view, () => {
      state.view = "radio";
      location.hash = "radio";
      announceViewSwitch("radio");
      render();
    });
  }
  reconcileLiveNumbers(root);
}

function syncAppbarHeight() {
  const header = document.querySelector("header.top");
  if (!header) return;
  const h = Math.ceil(header.getBoundingClientRect().height);
  if (h > 0) document.documentElement.style.setProperty("--appbar-h", `${h}px`);
}

function scrollActiveTabIntoView() {
  const nav = document.querySelector("nav.tabs");
  const active = nav?.querySelector('button[aria-current="page"]');
  if (!nav || !active || nav.scrollWidth <= nav.clientWidth + 2) return;
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  active.scrollIntoView({ inline: "center", block: "nearest", behavior: reduced ? "auto" : "smooth" });
}

function paintChrome() {
  document.querySelectorAll("[data-view]").forEach((button) => {
    button.setAttribute("aria-current", button.dataset.view === state.view ? "page" : "false");
  });
  syncAppbarHeight();
  scrollActiveTabIntoView();
  const live = document.querySelector("#live-stats");
  if (live) {
    const windowIso = state.windowIndex?.newest || state.selectedWindow || "";
    live.textContent = windowIso ? `Window ${String(windowIso).replace("T", " ").replace("Z", " UTC")}` : "Loading window…";
  }
  const search = document.querySelector("#search");
  if (search && search.value !== state.query && document.activeElement !== search) search.value = state.query;
  syncSearchFormUi();
}

async function refreshObservatoryLive() {
  if (state.observatoryLoading) return;
  state.observatoryLoading = true;
  try {
    state.observatoryLive = await loadObservatoryLive();
  } catch {
    state.observatoryLive = state.observatoryLive || { liveTopics: [], starlink: [], github: [] };
  } finally {
    state.observatoryLoading = false;
    if (!isBattleArenaVisibleOnScreen()) scheduleRender();
  }
}

function intelCard(title, rows) {
  const list = h("ul", { class: "measured-list" });
  const linked = rows.filter((row) => httpUrl(row.url));
  if (!linked.length) list.append(h("li", { class: "muted" }, "No linked readings in this pull."));
  for (const row of linked) {
    list.append(
      h("li", {}, [
        h("a", { class: "row-link", href: row.url, target: "_blank", rel: "noreferrer" }, [
          h("strong", {}, row.title),
          row.value ? h("span", {}, row.value) : null,
          row.detail ? h("small", { class: "muted" }, row.detail) : null,
        ]),
      ]),
    );
  }
  return h("section", { class: "panel tight" }, [h("h2", {}, title), list]);
}

function kindColor(kind) {
  if (kind === "conflict") return "#ff6d4a";
  if (kind === "protest") return "#e4b15a";
  if (kind === "cooperation") return "#7dcea0";
  return "#7eb6ff";
}

function filteredWorldEvents(world) {
  return (world.events || []).filter((event) => state.mapKind === "all" || event.kind === state.mapKind);
}

function articleCards(event) {
  const seen = new Set();
  const articles = [];
  for (const article of event.articles || []) {
    const key = article.source || article.url;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    articles.push(article);
  }
  if (articles.length <= 1) return null;
  return h(
    "div",
    { class: "outlet-row" },
    articles.slice(0, 8).map((article) =>
      h("a", { class: "outlet-chip", href: article.url, target: "_blank", rel: "noreferrer" }, article.source || "Article"),
    ),
  );
}

function groupStories(events) {
  const groups = [];
  const index = new Map();
  for (const event of events) {
    const key = String(event.readable?.headline || event.url || event.id).toLowerCase();
    if (!index.has(key)) {
      const story = { ...event, related: [event], articles: [...(event.articles || [])] };
      index.set(key, story);
      groups.push(story);
      continue;
    }
    const story = index.get(key);
    story.related.push(event);
    for (const article of event.articles || []) {
      if (!story.articles.some((row) => row.url === article.url)) story.articles.push(article);
    }
  }
  return groups;
}

function queryTerms() {
  return state.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

function queryHit(...parts) {
  const terms = queryTerms();
  if (!terms.length) return true;
  const hay = parts.filter(Boolean).join(" ").toLowerCase();
  return terms.every((term) => hay.includes(term));
}

function storyHref(event) {
  const primary = event.articles?.find((article) => article.url === event.url) || event.articles?.[0];
  return primary?.url || event.url;
}

function storyCard(event, { selected = false } = {}) {
  const readable = event.readable || {};
  const headline = readable.headline || event.headline || event.title;
  return h("article", { class: selected ? "story-card selected" : "story-card" }, [
    h("p", { class: "kicker" }, [event.kind || "event", readable.place || readable.country].filter(Boolean).join(" · ")),
    h("h3", {}, [h("a", { href: storyHref(event), target: "_blank", rel: "noreferrer" }, headline)]),
    readable.sentence && readable.sentence !== headline ? h("p", { class: "story-sentence" }, readable.sentence) : null,
    articleCards(event),
  ]);
}

function storyTile(event) {
  const readable = event.readable || {};
  return h("article", { class: "story-tile" }, [
    h("p", { class: "kicker" }, [event.kind || "event", readable.place || readable.country].filter(Boolean).join(" · ")),
    h("a", { href: storyHref(event), target: "_blank", rel: "noreferrer" }, readable.headline || event.headline || event.title),
    articleCards(event),
  ]);
}

function denseRows(rows) {
  const list = h("div", { class: "dense-list" });
  const linked = rows.filter((row) => httpUrl(row.url) && queryHit(row.title, row.value, row.detail));
  if (!linked.length) list.append(h("p", { class: "muted" }, "No linked readings yet."));
  for (const row of linked) {
    list.append(
      h("a", { class: "dense-row", href: row.url, target: "_blank", rel: "noreferrer" }, [
        h("strong", {}, row.title),
        h("span", {}, [row.value, row.detail].filter(Boolean).join(" · ")),
      ]),
    );
  }
  return list;
}

function densePanel(title, rows) {
  const linked = rows.filter((row) => httpUrl(row.url) && queryHit(row.title, row.value, row.detail));
  if (!linked.length) return null;
  return h("section", { class: "dense-panel" }, [h("h2", {}, title), denseRows(rows)]);
}

function readingValue(signal) {
  const metrics = signal.metrics || {};
  if (metrics.magnitude != null) return `M${Number(metrics.magnitude).toFixed(1)}`;
  if (metrics.cvss != null) return `CVSS ${Number(metrics.cvss).toFixed(1)}`;
  if (metrics.epss != null && Number(metrics.epss) > 0) return `EPSS ${(Number(metrics.epss) * 100).toFixed(1)}%`;
  if (metrics.ransomware) return "ransomware";
  if (metrics.price_usd != null) return fmtUsd(metrics.price_usd);
  if (metrics.rate != null) return String(metrics.rate);
  if (metrics.debt_usd != null) return fmtUsd(metrics.debt_usd);
  if (metrics.views != null) return `${Number(metrics.views).toLocaleString("en-US")} views`;
  if (metrics.posts != null && metrics.followers == null) return `${Number(metrics.posts).toLocaleString("en-US")} posts`;
  if (metrics.followers != null) return `${Number(metrics.followers).toLocaleString("en-US")} followers`;
  if (metrics.listens != null) return `${Number(metrics.listens).toLocaleString("en-US")} listens`;
  if (metrics.uses != null) return `${Number(metrics.uses).toLocaleString("en-US")} uses`;
  if (metrics.rank != null) return `#${metrics.rank}`;
  if (metrics.traffic) return String(metrics.traffic);
  if (metrics.cited_by != null) return `${metrics.cited_by} cites`;
  if (metrics.stars != null) return `★ ${metrics.stars}`;
  if (metrics.change_pct != null) return fmtPct(metrics.change_pct);
  if (metrics.min_salary || metrics.max_salary) {
    return `${Number(metrics.min_salary || 0).toLocaleString("en-US")}–${Number(metrics.max_salary || 0).toLocaleString("en-US")}`;
  }
  if (metrics.pair) return metrics.pair;
  return "";
}

function signalHref(signal) {
  if (signal.sourceId === "gleif_lei") {
    if (/search\.gleif\.org\/#\/record\//i.test(signal.url || "")) return signal.url;
    const lei =
      String(signal.summary || "").match(/\bLEI\s+([A-Z0-9]{20})\b/i)?.[1] ||
      (/^[A-Z0-9]{20}$/i.test(signal.key || "") ? signal.key : "");
    if (lei) return `https://search.gleif.org/#/record/${lei}`;
  }
  if (signal.sourceId === "github_advisories") {
    const ghsa = String(signal.url || signal.key || "").match(/GHSA-[a-z0-9-]+/i)?.[0];
    if (ghsa) return `https://github.com/advisories/${ghsa}`;
  }
  if ((signal.sourceId === "frankfurter" || signal.sourceId === "ecb_data_api") && signal.metrics?.pair) {
    const match = String(signal.metrics.pair).match(/([A-Z]{3})\s*\/\s*([A-Z]{3})/);
    if (match) return `https://www.google.com/finance/quote/${match[1]}-${match[2]}`;
  }
  return sanitizeSignalUrl(signal.url) || httpUrl(signal.url);
}

function signalTitle(signal) {
  if (
    signal.sourceId === "github_advisories" &&
    signal.summary &&
    !/^GitHub security advisories/i.test(signal.summary) &&
    !/CVE-|GHSA-/i.test(signal.title || "")
  ) {
    return signal.summary;
  }
  const title = String(signal.title || "").trim();
  if (/^https?:\/\//i.test(title)) {
    const summary = String(signal.summary || "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (summary && !/^https?:\/\//i.test(summary)) return summary;
  }
  return title;
}

function keepSignal(signal) {
  const url = signalHref(signal);
  if (!httpUrl(url)) return false;
  if (/wiki|pageview/.test(signal.sourceId) && /^(Main Page|Hauptseite|Portada|Special:|Spezial:|Especial:|Wikipedia:|Portal:|File:|Datei:|Category:|Kategorie:|Help:)/i.test(signal.title || "")) {
    return false;
  }
  if (/^PubMed \d+$/i.test(signal.title || "")) return false;
  if (String(signal.sourceId).startsWith("sec_")) {
    const title = signal.title || "";
    if (signal.sourceId === "sec_current_form4_atom" || /\bFORM\s*[34]\b/i.test(title) || /^[34]\s+-/.test(title) || /\b144\b/.test(title)) {
      return false;
    }
  }
  if (signal.sourceId === "gdelt_events_15m") return false;
  if (/^https?:\/\//i.test(signalTitle(signal))) return false;
  if (/^undefined\b/i.test(signalTitle(signal))) return false;
  return true;
}

function signalRow(signal) {
  const metrics = signal.metrics || {};
  const detail = [
    metrics.ransomware ? "ransomware" : "",
    metrics.due ? `due ${metrics.due}` : "",
    metrics.epss != null && metrics.cvss != null && Number(metrics.epss) > 0 ? `EPSS ${(Number(metrics.epss) * 100).toFixed(1)}%` : "",
    metrics.change_pct != null ? `${metrics.change_pct >= 0 ? "+" : ""}${Math.round(metrics.change_pct)}% vs prior day` : "",
    typeof metrics.status === "string" ? metrics.status : "",
    metrics.likes != null ? `${Number(metrics.likes).toLocaleString("en-US")} likes` : "",
    signal.source || "",
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    title: signalTitle(signal),
    url: signalHref(signal),
    value: readingValue(signal),
    detail,
  };
}

const PULL_DOMAINS = [
  { title: "Exploited", test: (signal) => /cisa_kev|euvd_exploited/.test(signal.sourceId) },
  {
    title: "Vulnerabilities",
    test: (signal) => /nvd_cves|github_advisories|cve_circl|osv_vulns|euvd_critical|msrc_/.test(signal.sourceId),
  },
  { title: "Threat intel", test: (signal) => /feodo_/.test(signal.sourceId) },
  {
    title: "Security news",
    test: (signal) =>
      /cccs_|sans_isc|news_krebs|news_bleeping|news_hackernews_thn|news_securityweek|news_therecord|news_darkreading|news_register_security|news_schneier|news_techcrunch_security|news_wired_security/.test(
        signal.sourceId,
      ),
  },
  {
    title: "Trend analysis",
    test: (signal) => /google_trends|bsky_trends|wiki_trend_|wiki_top_pageviews|wikipedia_pageviews|mastodon_tag_velocity|mastodon_trending_tags/.test(signal.sourceId),
  },
  { title: "Creators", test: (signal) => /bsky_creators|mastodon_creators|listenbrainz_artists/.test(signal.sourceId) },
  {
    title: "Content charts",
    test: (signal) => /apple_|listenbrainz_recordings|bsky_whats_hot|mastodon_trending$|mastodon_trending_links/.test(signal.sourceId),
  },
  { title: "Earthquakes", test: (signal) => /usgs_|quake_emsc/.test(signal.sourceId) },
  {
    title: "Earth",
    test: (signal) => /eonet|gdacs|nws_|volcano|swpc|open_meteo|noaa_|usgs_water|epic_earth|waqi|metno|sunrise_/.test(signal.sourceId),
  },
  { title: "Field science", test: (signal) => /inat_|gbif_/.test(signal.sourceId) },
  { title: "Filings", test: (signal) => /^sec_|gleif_/.test(signal.sourceId) },
  { title: "Markets", test: (signal) => signal.categoryId === "markets" || /frankfurter|ecb_data|treasury_/.test(signal.sourceId) },
  {
    title: "Research",
    test: (signal) => /openalex|crossref|arxiv|pubmed|biorxiv|nature_rss|science_rss|reactome|string_/.test(signal.sourceId),
  },
  { title: "Jobs", test: (signal) => signal.categoryId === "jobs" },
  { title: "News", test: (signal) => /rss|gnews|guardian|bbc_|france24|aljazeera|nyt_|cnbc_/.test(signal.sourceId) },
  { title: "Attention", test: (signal) => /wiki|wikimedia|mastodon|hn_|reddit|pageviews|commons_/.test(signal.sourceId) },
  { title: "Software", test: (signal) => /github_|hf_|stackoverflow|npm_|pypi|peeringdb/.test(signal.sourceId) },
  { title: "Trials", test: (signal) => /clinicaltrials|pubmed_clinical/.test(signal.sourceId) },
  { title: "Orbit", test: (signal) => /celestrak|iss_|starlink|spacex/.test(signal.sourceId) },
  { title: "Business", test: (signal) => signal.categoryId === "business" },
  { title: "Tech", test: (signal) => signal.categoryId === "tech" },
  { title: "World", test: (signal) => signal.categoryId === "world" },
  { title: "Trending", test: (signal) => signal.categoryId === "trending" },
];

function trendTokens(title) {
  return String(title || "")
    .toLowerCase()
    .replace(/·.*$/, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length >= 5 && !/^(about|after|their|there|these|those|which|where|trending)$/.test(word));
}

function crossTrendRows() {
  const buckets = [
    { label: "Google", test: (id) => /google_trends/.test(id) },
    { label: "Bluesky", test: (id) => id === "bsky_trends" },
    { label: "Wikipedia", test: (id) => /wiki_trend_|wiki_top_pageviews|wikipedia_pageviews/.test(id) },
    { label: "Mastodon", test: (id) => /mastodon_tag_velocity|mastodon_trending_tags/.test(id) },
  ];
  const hits = [];
  for (const signal of state.signals) {
    if (!keepSignal(signal)) continue;
    const bucket = buckets.find((row) => row.test(signal.sourceId));
    if (!bucket) continue;
    hits.push({ signal, label: bucket.label, tokens: new Set(trendTokens(signalTitle(signal))) });
  }
  const rows = [];
  const seen = new Set();
  for (let i = 0; i < hits.length; i += 1) {
    for (let j = i + 1; j < hits.length; j += 1) {
      if (hits[i].label === hits[j].label) continue;
      const shared = [...hits[i].tokens].filter((token) => hits[j].tokens.has(token));
      if (shared.length < 2) continue;
      const key = [signalTitle(hits[i].signal), signalTitle(hits[j].signal)].map((title) => title.toLowerCase()).sort().join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({
        title: `${signalTitle(hits[i].signal)} ↔ ${signalTitle(hits[j].signal)}`,
        url: signalHref(hits[i].signal),
        value: shared.slice(0, 3).join(", "),
        detail: `${hits[i].label} and ${hits[j].label}`,
      });
      if (rows.length >= 16) return rows;
    }
  }
  return rows;
}

function pullBoards(obs) {
  const used = new Set();
  const boards = [];
  const cross = densePanel("Across platforms", crossTrendRows());
  if (cross) boards.push(cross);
  for (const domain of PULL_DOMAINS) {
    const rows = [];
    const seenUrl = new Set();
    const seenTitle = new Set();
    for (const signal of state.signals) {
      if (used.has(signal.id) || !keepSignal(signal) || !domain.test(signal)) continue;
      used.add(signal.id);
      const row = signalRow(signal);
      if (seenUrl.has(row.url)) continue;
      seenUrl.add(row.url);
      const titleKey = String(row.title || "").toLowerCase();
      if ((domain.title === "Field science" || domain.title === "Filings" || domain.title === "Exploited" || domain.title === "Vulnerabilities" || domain.title === "Trend analysis") && seenTitle.has(titleKey)) continue;
      const cve = String(row.title || "").match(/CVE-\d{4}-\d+/i)?.[0];
      if ((domain.title === "Exploited" || domain.title === "Vulnerabilities") && cve && seenTitle.has(cve)) continue;
      if (cve) seenTitle.add(cve);
      seenTitle.add(titleKey);
      rows.push({ ...row, timestamp: signal.timestamp });
    }
    if (domain.title === "Exploited") {
      rows.sort((a, b) => Number(/CISA KEV/.test(b.detail)) - Number(/CISA KEV/.test(a.detail)) || Date.parse(b.timestamp || 0) - Date.parse(a.timestamp || 0));
    } else if (["Vulnerabilities", "Threat intel", "Security news"].includes(domain.title)) {
      rows.sort((a, b) => Date.parse(b.timestamp || 0) - Date.parse(a.timestamp || 0));
    } else if (domain.title === "Trend analysis" || domain.title === "Creators") {
      const heat = (row) => {
        const match = String(row.value || "").replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
        return match ? Number(match[0]) : 0;
      };
      const group = (row) => {
        const detail = row.detail || "";
        if (/Google Trends daily|Google Trends US/.test(detail)) return 0;
        if (/Google Trends UK/.test(detail)) return 1;
        if (/Bluesky/.test(detail)) return 2;
        if (/Mastodon/.test(detail)) return 3;
        if (/Wikipedia/.test(detail)) return 4;
        if (/ListenBrainz/.test(detail)) return 5;
        return 6;
      };
      rows.sort((a, b) => group(a) - group(b) || heat(b) - heat(a) || Date.parse(b.timestamp || 0) - Date.parse(a.timestamp || 0));
    } else if (domain.title === "Content charts") {
      const rank = (row) => {
        const match = String(row.value || "").match(/^#(\d+)/);
        return match ? Number(match[1]) : 999;
      };
      const group = (row) => {
        const detail = row.detail || "";
        if (/Apple top songs US/.test(detail)) return 0;
        if (/Apple top songs UK/.test(detail)) return 1;
        if (/Apple top songs Japan/.test(detail)) return 2;
        if (/Apple top albums/.test(detail)) return 3;
        if (/Apple top podcasts/.test(detail)) return 4;
        if (/Apple top free apps/.test(detail)) return 5;
        if (/Apple top movies/.test(detail)) return 6;
        if (/ListenBrainz/.test(detail)) return 7;
        if (/Bluesky/.test(detail)) return 8;
        return 9;
      };
      rows.sort((a, b) => group(a) - group(b) || rank(a) - rank(b));
    }
    if (domain.title === "Software" && state.observatoryLive?.github?.length) {
      for (const repo of state.observatoryLive.github) {
        if (!httpUrl(repo.html_url)) continue;
        rows.unshift({
          title: repo.full_name,
          url: repo.html_url,
          value: repo.stargazers_count != null ? `★ ${repo.stargazers_count}` : "",
          detail: "GitHub",
        });
      }
    }
    if (domain.title === "Orbit") {
      for (const sat of obs.space?.sample || obs.space?.newest || []) {
        if (!httpUrl(sat.url)) continue;
        rows.unshift({
          title: sat.name,
          url: sat.url,
          value: sat.norad ? `NORAD ${sat.norad}` : "",
          detail: sat.epoch ? String(sat.epoch).slice(0, 16).replace("T", " ") : "CelesTrak",
        });
      }
    }
    const panel = densePanel(domain.title, rows);
    if (panel) boards.push(panel);
  }
  return boards;
}

function pinLayer(signal) {
  if (/usgs_|quake_emsc/.test(signal.sourceId)) return "quakes";
  if (/eonet|gdacs|nws_|volcano|swpc|open_meteo|noaa_|usgs_water|epic_earth|waqi|metno|sunrise_/.test(signal.sourceId)) return "earth";
  if (/inat_|gbif_/.test(signal.sourceId)) return "science";
  if (signal.sourceId === "gdelt_events_15m") return "events";
  return "other";
}

function systemPins(obs) {
  const pins = [];
  const seen = new Set();
  const add = (pin) => {
    if (pin.lat == null || pin.lon == null || !httpUrl(pin.url)) return;
    if (!queryHit(pin.title, pin.detail, pin.kind)) return;
    const key = `${pin.url}|${Number(pin.lat).toFixed(3)}|${Number(pin.lon).toFixed(3)}`;
    if (seen.has(key)) return;
    seen.add(key);
    pins.push(pin);
  };
  for (const story of groupStories(obs.world.events || [])) {
    add({
      id: `event:${story.id || story.url}`,
      layer: "events",
      kind: story.kind || "event",
      title: story.readable?.headline || story.title,
      detail: story.readable?.place || story.readable?.sentence || "",
      url: storyHref(story),
      lat: story.lat,
      lon: story.lon,
      event: story,
    });
  }
  for (const signal of state.signals) {
    if (signal.sourceId === "gdelt_events_15m" || !keepSignal(signal)) continue;
    const lat = Number(signal.geo?.lat);
    const lon = Number(signal.geo?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const layer = pinLayer(signal);
    add({
      id: `sig:${signal.id}`,
      layer,
      kind: layer === "quakes" ? "quake" : signal.categoryId || "other",
      title: signalTitle(signal),
      detail: [signal.source, readingValue(signal)].filter(Boolean).join(" · "),
      url: signalHref(signal),
      lat,
      lon,
    });
  }
  return pins;
}

function filteredPins(obs) {
  const pins = systemPins(obs);
  if (state.mapLayer === "all") return pins;
  return pins.filter((pin) => pin.layer === state.mapLayer);
}

function renderWorldStage(world) {
  const kinds = ["all", "conflict", "cooperation", "protest", "diplomacy"];
  const windows = state.windowIndex?.windows || [];
  const idx = Math.max(0, windows.findIndex((row) => row.window === state.selectedWindow));
  const events = filteredWorldEvents(world);
  const stage = h("section", { class: "panel world-stage" }, [
    h("div", { class: "world-toolbar" }, [
      h("div", {}, [h("h2", {}, "World events"), h("p", { class: "muted" }, "Readable stories from this 15-minute window. Pins and cards open the articles.")]),
      h("div", { class: "mode-toggle", role: "tablist", "aria-label": "World view" }, [
        h(
          "button",
          {
            type: "button",
            class: state.worldMode === "cards" ? "chip on" : "chip",
            onClick: () => {
              state.worldMode = "cards";
              markObservatorySectionMounted("world");
              try {
                localStorage.setItem("mushroom.worldMode", "cards");
              } catch {
                /* ignore */
              }
              render();
            },
          },
          "Cards",
        ),
        h(
          "button",
          {
            type: "button",
            class: state.worldMode === "map" ? "chip on" : "chip",
            onClick: () => {
              state.worldMode = "map";
              markObservatorySectionMounted("world");
              try {
                localStorage.setItem("mushroom.worldMode", "map");
              } catch {
                /* ignore */
              }
              render();
            },
          },
          "World map",
        ),
      ]),
    ]),
    h(
      "div",
      { class: "map-filters" },
      kinds.map((kind) =>
        h(
          "button",
          {
            type: "button",
            class: state.mapKind === kind ? "chip on" : "chip",
            onClick: () => {
              state.mapKind = kind;
              render();
            },
          },
          kind,
        ),
      ),
    ),
  ]);

  if (state.windowLoading && !events.length) {
    stage.append(h("p", { class: "muted" }, "Loading this window’s events…"));
  }

  if (state.worldMode === "map") {
    stage.append(h("div", { id: "world-leaflet", class: "world-leaflet", role: "img", "aria-label": "World event map" }));
    stage.append(
      h("div", { class: "map-legend" }, [
        h("span", {}, [h("i", { class: "dot conflict" }), "Conflict"]),
        h("span", {}, [h("i", { class: "dot protest" }), "Protest"]),
        h("span", {}, [h("i", { class: "dot cooperation" }), "Cooperation"]),
        h("span", {}, [h("i", { class: "dot diplomacy" }), "Diplomacy"]),
      ]),
    );
    const selected = events.find((event) => String(event.id) === String(state.selectedEventId)) || events.find((event) => event.lat != null);
    if (selected) stage.append(storyCard(selected, { selected: true }));
  } else {
    const grid = h("div", { class: "story-grid" });
    if (!events.length) grid.append(h("p", { class: "muted" }, state.seedReady ? "No events in this window." : "Loading world events…"));
    for (const event of groupStories(events).slice(0, 16)) grid.append(storyCard(event));
    stage.append(grid);
  }

  if (windows.length) {
    stage.append(
      h("label", { class: "map-slider" }, [
        `Window ${windows[idx]?.window_iso || ""}`,
        h("input", {
          type: "range",
          min: "0",
          max: String(windows.length - 1),
          value: String(idx),
          onChange: (event) => {
            const next = windows[Number(event.target.value)];
            if (!next) return;
            state.selectedWindow = next.window;
            state.selectedEventId = null;
            ensureWindowPack(next.window);
            render();
          },
        }),
      ]),
    );
  }
  return stage;
}

let leafletLoader = null;
async function ensureLeaflet() {
  if (window.L) return window.L;
  if (!leafletLoader) {
    leafletLoader = new Promise((resolve, reject) => {
      if (!document.querySelector("link[data-leaflet]")) {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
        link.dataset.leaflet = "1";
        document.head.append(link);
      }
      const script = document.createElement("script");
      script.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
      script.onload = () => resolve(window.L);
      script.onerror = () => reject(new Error("Leaflet failed to load"));
      document.head.append(script);
    });
  }
  return leafletLoader;
}

function pinColor(pin) {
  if (pin.layer === "quakes") return "#ffb020";
  if (pin.layer === "earth") return "#7dcea0";
  if (pin.layer === "science") return "#c4a1ff";
  if (pin.kind === "conflict") return "#ff6d4a";
  if (pin.kind === "protest") return "#e4b15a";
  if (pin.kind === "cooperation") return "#7dcea0";
  if (pin.layer === "events") return "#7eb6ff";
  return "#9ad0ff";
}

async function mountAtlasMap() {
  const host = document.querySelector("#world-atlas");
  if (!host) return;
  const width = 960;
  const height = 480;
  host.textContent = "Loading world map…";
  try {
    // atlas-map.js is only needed once the World Map Cockpit actually mounts.
    const { landPaths, loadAtlas, projectPoint } = await import("./atlas-map.js");
    if (!document.querySelector("#world-atlas")) return;
    const countries = await loadAtlas();
    if (!document.querySelector("#world-atlas")) return;
    const obs = buildObservatory(state.signals, state.windowIndex, state.selectedWindow, state.observatoryLive, currentWindowPack());
    const pins = filteredPins(obs);
    const land = landPaths(countries, width, height)
      .map((d) => `<path d="${d}" fill="#1d3a2a" stroke="#3f6b52" stroke-width="0.6"></path>`)
      .join("");
    const dots = pins
      .map((pin) => {
        const { x, y } = projectPoint(pin.lat, pin.lon, width, height);
        const selected = pin.id === state.selectedPinId ? ' stroke="#f4efe4" stroke-width="1.5"' : "";
        return `<circle class="atlas-pin" data-pin="${esc(pin.id)}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${pin.layer === "events" ? 4.2 : 3.2}" fill="${pinColor(pin)}"${selected}><title>${esc(pin.title)}</title></circle>`;
      })
      .join("");
    host.innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="World map of this pull">
      <rect width="${width}" height="${height}" fill="#0b1720"></rect>
      ${land}
      ${dots}
    </svg>`;
    host.querySelectorAll(".atlas-pin").forEach((node) => {
      node.addEventListener("click", () => {
        state.selectedPinId = node.getAttribute("data-pin");
        render();
      });
    });
  } catch (error) {
    host.textContent = error.message || "Map failed to load";
  }
}

function applyBadgeFilter(badge) {
  if (!badge) return;
  state.badgeFilter = {
    family: badge.family,
    label: badge.label,
    value: badge.interaction?.filterValue || badge.label,
    color: badge.color || null,
  };
  state.view = "explore";
  state.exploreDesk = "all";
  state.exploreViewMode = "stream";
  location.hash = "explore";
  window.scrollTo({ top: 0, behavior: "instant" });
  render();
}

function inspectorCtx() {
  return {
    signals: state.signals,
    boardSeries: state.boardSeries,
    cohortCtx: state.cohortCtx,
    onBadgeFilter: applyBadgeFilter,
    getMarketMatch: getSignalMarketMatch,
  };
}

function renderDigest() {
  const book = analyze(state.signals);
  const liveDigest = digestNow();
  const mergedDigest = {
    ...liveDigest,
    briefing: state.seedDigest?.briefing || liveDigest.briefing,
    alerts: liveDigest.alerts?.length ? liveDigest.alerts : (state.seedDigest?.alerts || []),
    analysis: { ...(state.seedDigest?.analysis || {}), ...(liveDigest.analysis || {}), ...book, curve: book.curve?.bill != null ? book.curve : (state.seedDigest?.analysis?.curve || null) },
  };
  const wrap = h("div", { class: "view observatory v2-observatory" });

  // v2 Bento Executive Briefing Hero + Sparkline Market Ticker
  wrap.append(
    renderObservatoryHero({
      book,
      digest: mergedDigest,
      signals: state.signals,
      marketIndex: state.marketIndex,
      getSignalMarketMatch,
      boardSeries: state.boardSeries,
      windowIndex: state.windowIndex,
      dayRollup: state.dayRollup,
      activeDesk: state.heroDesk,
      onDeskChange: (desk) => { state.heroDesk = desk; render(); },
      alertFilter: state.heroAlertFilter,
      onAlertFilter: (f) => { state.heroAlertFilter = f; render(); },
      onInspect: (item) => openInspector(item, inspectorCtx()),
      cohortCtx: state.cohortCtx,
      onBadgeFilter: applyBadgeFilter,
      onInspectSignal: (sig) => openSignalInInspector(sig, inspectorCtx()),
      onJumpView: (mode) => setWorldMode(mode),
      onOpenMarketBacked: () => {
        state.view = "explore";
        state.exploreDesk = "all";
        state.exploreRankTier = "all";
        state.exploreMarketsOnly = true;
        state.pageSize = 100;
        location.hash = "explore";
        window.scrollTo({ top: 0, behavior: "instant" });
        render();
      },
      onOpenTop100: () => {
        state.view = "charts";
        state.measuredTab = "top100";
        location.hash = "charts";
        window.scrollTo({ top: 0, behavior: "instant" });
        render();
      },
      nowMs: Date.now(),
    }),
  );

  // World Board / Cards / World Map Cockpit sit below the desks: lazy on landing.
  const worldLabel =
    state.worldMode === "map" ? "World Map Cockpit" : state.worldMode === "cards" ? "Cross-Domain Cards" : "World Board";
  if (state.heroDesk === "all") {
    // Arena view: the World Board / Map Cockpit is reached from the desk tabs,
    // so never stack it below the arena (even after it was mounted in a tab).
    return wrap;
  }
  const worldPlaceholder = placeObservatoryLazySection(
    wrap,
    "world",
    worldLabel,
    () => {
      const frag = document.createDocumentFragment();
      appendObservatorySurface(frag);
      return [...frag.childNodes];
    },
    "msh-lazy-world",
  );
  // placeObservatoryLazySection already appended either the placeholder or the
  // built surface (when mounted), so never append the surface a second time.
  return wrap;
}

function appendObservatorySurface(wrap) {
  // Clean Observatory surface switcher
  wrap.append(
    h("div", { class: "view-head dense-head v2-mode-bar" }, [
      h("div", {}, [
        h("h1", {}, state.worldMode === "map" ? "World Map Cockpit" : state.worldMode === "cards" ? "Cross-Domain Cards" : "World Board"),
        h("p", {}, state.worldMode === "map"
          ? "Geo-located events, 24-hour GDELT activity pulse, and 120-country intensity heatmap."
          : state.worldMode === "cards"
            ? "High-density cross-domain stories and alerts from this 15-minute sweep."
            : "Signed directional readings, active hazards, and multi-day statistical trends."),
      ]),
      h("div", { class: "mode-toggle v2-segmented", role: "tablist", "aria-label": "Observatory view" }, [
        h("button", { type: "button", class: state.worldMode === "board" ? "chip on" : "chip", onClick: () => setWorldMode("board") }, "Board"),
        h("button", { type: "button", class: state.worldMode === "cards" ? "chip on" : "chip", onClick: () => setWorldMode("cards") }, "Cards"),
        h("button", { type: "button", class: state.worldMode === "map" ? "chip on" : "chip", onClick: () => setWorldMode("map") }, "World map"),
      ]),
    ]),
  );

  const windows = state.windowIndex?.windows || [];
  const idx = Math.max(0, windows.findIndex((row) => row.window === state.selectedWindow));
  const slider = windows.length
    ? h("label", { class: "map-slider" }, [
        `Window ${windows[idx]?.window_iso || ""}`,
        h("input", {
          type: "range",
          min: "0",
          max: String(windows.length - 1),
          value: String(idx),
          onChange: (event) => {
            const next = windows[Number(event.target.value)];
            if (!next) return;
            state.selectedWindow = next.window;
            state.selectedEventId = null;
            state.selectedPinId = null;
            ensureWindowPack(next.window);
            render();
          },
        }),
      ])
    : null;

  if (state.worldMode === "board") {
    const board = buildBoard(state.signals, state.boardSeries, state.seedGeneratedAt || new Date().toISOString());
    wrap.append(
      renderWorldBoard(board, state, {
        setSide: (side) => {
          state.boardSide = side;
          render();
        },
        setRole: (role) => {
          state.boardRole = role;
          render();
        },
        setDomain: (domain) => {
          state.boardDomain = domain;
          render();
        },
        setRankTier: (tier) => {
          state.boardRankTier = tier;
          render();
        },
        setRankSort: (sort) => {
          state.boardRankSort = sort;
          render();
        },
        onBadgeFilter: applyBadgeFilter,
        pick: (id) => {
          state.boardPick = id;
          render();
        },
        inspect: (reading, domainLabel) => {
          state.boardPick = reading.id;
          openInspector(
            {
              id: reading.id,
              title: reading.title,
              category: domainLabel || reading.domain,
              kind: reading.hazard ? "Active Hazard" : "Domain Reading",
              source: reading.source,
              url: reading.url,
              tone: reading.hazard || reading.overdue ? "danger" : reading.signed > 0 ? "good" : reading.signed < 0 ? "danger" : "accent",
              subtitle: reading.exposure?.note || reading.rankLabel || "",
              summary: reading.exposure
                ? `Who gains: ${reading.exposure.beneficiary} · Who pays: ${reading.exposure.victim}`
                : "",
              metrics: {
                domain: domainLabel || reading.domain,
                direction: reading.signed > 0 ? "Positive" : reading.signed < 0 ? "Negative" : "Hazard / Mixed",
                who_gains: reading.exposure?.beneficiary || "—",
                who_pays: reading.exposure?.victim || "—",
                second_order: reading.exposure?.second || "—",
                ...(reading.overdue ? { status: `Overdue ${Math.abs(reading.daysLeft)}d` } : {}),
              },
              raw: reading,
            },
            inspectorCtx(),
          );
        },
      }),
    );
    if (!state.seedReady) wrap.append(h("p", { class: "muted" }, "Loading the rest of this pull…"));
    return wrap;
  }

  const obs = buildObservatory(state.signals, state.windowIndex, state.selectedWindow, state.observatoryLive, currentWindowPack());
  const worldStories = groupStories(filteredWorldEvents(obs.world)).filter((story) =>
    queryHit(story.readable?.headline, story.readable?.place, story.readable?.sentence, story.title),
  );
  const boards = pullBoards(obs);
  const worldPanel = worldStories.length
    ? h("section", { class: "dense-panel dense-world" }, [
        h("h2", {}, "World stories"),
        h(
          "div",
          { class: "dense-stories" },
          worldStories.map((story) => storyTile(story)),
        ),
      ])
    : h("section", { class: "dense-panel dense-world" }, [
        h("h2", {}, "World stories"),
        h("p", { class: "muted" }, state.windowLoading || !state.selectedWindow ? "Loading world events…" : "No events in this window."),
      ]);
  const board = h("div", { class: "dense-board" }, [worldPanel, ...boards]);

  if (state.worldMode === "map") {
    const layers = ["all", "events", "quakes", "earth", "science", "other"];
    const pins = filteredPins(obs);
    const selected = pins.find((pin) => pin.id === state.selectedPinId) || pins[0] || null;
    wrap.append(
      h("div", { class: "map-filters" }, [
        ...layers.map((layer) =>
          h(
            "button",
            {
              type: "button",
              class: state.mapLayer === layer ? "chip on" : "chip",
              onClick: () => {
                state.mapLayer = layer;
                render();
              },
            },
            layer,
          ),
        ),
        h("span", { class: "muted" }, `${pins.length} pins`),
      ]),
    );
    const pulseBar = renderGdeltPulseSvg(windows, state.selectedWindow, (win) => {
      state.selectedWindow = win;
      state.selectedEventId = null;
      state.selectedPinId = null;
      ensureWindowPack(win);
      render();
    });
    const countryEntries = Object.entries(state.dayRollup?.country_heatmap || {})
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12);
    const maxCountryVal = Math.max(1, countryEntries[0]?.[1] || 1);

    const pinById = new Map(pins.map((p) => [p.id, p]));
    const sidePanel = h("aside", { class: "v2-map-side", "aria-label": "Map intelligence panel" });

    const renderPinRow = (pin) => {
      const pinTs = pin.timestamp || pin.ts || pin.event?.timestamp || pin.event?.ts || state.dayRollup?.generated_at || state.seedGeneratedAt || null;
      const r = rankSignal({
        title: pin.title,
        source: pin.layer,
        kind: pin.layer === "quakes" ? "earthquake" : "event",
        url: pin.url,
        timestamp: pinTs,
        score: pin.event?.score ? Math.min(1, pin.event.score / 500) : 0.55,
      });
      return h("li", {}, [
        h(
          "button",
          {
            type: "button",
            class: `v2-map-event-btn${selected && pin.id === selected.id ? " is-selected" : ""}`,
            onClick: () => {
              state.selectedPinId = pin.id;
              openInspector(
                {
                  id: pin.id,
                  title: pin.title,
                  category: `World Map · ${pin.layer}`,
                  kind: pin.layer,
                  url: pin.url,
                  timestamp: pinTs,
                  tone: pin.layer === "quakes" ? "danger" : "info",
                  rank: r,
                  summary: pin.detail || pin.event?.readable?.sentence || "",
                  metrics: {
                    layer: pin.layer,
                    lat: Number(pin.lat).toFixed(2),
                    lon: Number(pin.lon).toFixed(2),
                    ...(pin.event?.mentions ? { mentions: pin.event.mentions } : {}),
                    ...(pin.event?.tone != null ? { tone: Number(pin.event.tone).toFixed(2) } : {}),
                  },
                  raw: pin,
                },
                inspectorCtx(),
              );
            },
          },
          [
            h("span", { class: `v2-pin-dot layer-${pin.layer}` }),
            h("div", { class: "v3-map-row-body" }, [
              h("div", { class: "v3-map-row-top" }, [
                renderRankBadge(r),
                renderBadgeStrip(buildIntelligenceProfile(pin, state.cohortCtx), { maxPrimary: 1, maxSecondary: 1 }),
                h("span", { class: "v3-map-row-layer" }, pin.layer),
              ]),
              h("span", { class: "v2-map-event-title" }, pin.title),
            ]),
          ],
        ),
      ]);
    };

    const paintSidePanel = () => {
      const sel = state.mapSelection;
      const selPins = sel?.pinIds?.length
        ? sel.pinIds.map((id) => pinById.get(id)).filter(Boolean)
        : null;

      sidePanel.replaceChildren(
        h("div", { class: "v2-map-side-tabs" }, [
          h(
            "button",
            {
              type: "button",
              class: state.mapSideTab === "events" ? "chip on" : "chip",
              onClick: () => {
                state.mapSideTab = "events";
                paintSidePanel();
              },
            },
            `Events (${pins.length})`,
          ),
          h(
            "button",
            {
              type: "button",
              class: state.mapSideTab === "countries" ? "chip on" : "chip",
              onClick: () => {
                state.mapSideTab = "countries";
                paintSidePanel();
              },
            },
            `Countries (${Object.keys(state.dayRollup?.country_heatmap || {}).length})`,
          ),
        ]),
        selPins && state.mapSideTab === "events"
          ? h("div", { class: "v3-map-sel-bar", role: "status" }, [
              h("strong", {}, sel.label || `Selected · ${selPins.length} items`),
              h(
                "button",
                {
                  type: "button",
                  class: "v3-map-clear-btn",
                  onClick: () => {
                    state.mapSelection = null;
                    paintSidePanel();
                  },
                },
                `Show all (${pins.length})`,
              ),
            ])
          : null,
        state.mapSideTab === "countries"
          ? h(
              "div",
              { class: "v2-country-list" },
              countryEntries.length
                ? countryEntries.map(([code, count]) =>
                    h("div", { class: "v2-country-row" }, [
                      h("div", { class: "v2-country-meta" }, [
                        h("strong", {}, code),
                        h("span", {}, Number(count).toLocaleString("en-US")),
                      ]),
                      h("div", { class: "v2-bar-track" }, [
                        h("span", { style: `width:${Math.max(4, Math.round((count / maxCountryVal) * 100))}%` }),
                      ]),
                    ]),
                  )
                : [h("p", { class: "muted" }, "Country heatmap loading…")],
            )
          : h(
              "ul",
              { class: "v2-map-event-list" },
              (selPins || pins.slice(0, 20)).map(renderPinRow),
            ),
      );
    };
    paintSidePanel();

    const mapWorkspace = h("div", { class: "map-workspace v2-map-cockpit" }, [
      h("div", { class: "map-main" }, [
        h("div", { id: "world-atlas", class: "world-atlas" }),
        pulseBar ? h("div", { class: "v2-pulse-wrap" }, [h("span", { class: "v2-pulse-label" }, "24h GDELT 15-min pulse (click any bar)"), pulseBar]) : null,
        slider,
      ]),
      sidePanel,
    ]);

    // Listen for non-zooming cluster/pin clicks from atlas-map.js and update right panel IN-PLACE!
    mapWorkspace.addEventListener("mushroom:map-select", (event) => {
      state.mapSelection = event.detail || null;
      state.mapSideTab = "events";
      paintSidePanel();
    });

    wrap.append(mapWorkspace);
    wrap.append(board);
  } else {
    wrap.append(board);
    if (slider) wrap.append(slider);
  }

  if (!state.seedReady) wrap.append(h("p", { class: "muted" }, "Loading the rest of this pull…"));
  return wrap;
}

function regimeFormula(book) {
  if (!book.regime.parts.length) return "Score needs the fear index, a liquid coin book, and a BTC print.";
  const terms = book.regime.parts.map((part) => `${part.weight}×${part.input.toFixed(2)} (${part.name})`);
  return terms.join(" + ") + ` = ${book.regime.score}`;
}

function statCell(label, value, note) {
  return h("div", { class: "stat" }, [h("span", {}, label), h("b", {}, value), h("small", {}, note)]);
}

function digestNow() {
  return (
    state.digest ||
    buildDigest(state.signals, [...state.health.values()], new Date().toISOString(), ADAPTERS.length)
  );
}

function renderAlertsSection(alerts) {
  if (!alerts?.length) return null;
  const row = h("div", { class: "alert-row" });
  for (const alert of alerts) {
    row.append(
      h("a", { href: alert.url || "#", target: "_blank", rel: "noreferrer" }, [
        h("em", {}, alert.kind),
        h("b", {}, alert.title),
        h("small", {}, alert.severity != null ? String(alert.severity) : ""),
      ]),
    );
  }
  return h("section", { class: "panel tight" }, [h("h2", {}, `Alerts · ${alerts.length}`), row]);
}

function renderPillarGrid(categories) {
  const grid = h("div", { class: "pillar-grid" });
  let columns = 0;
  for (const pillar of PILLARS) {
    const bytes = categories?.[pillar.id] || [];
    if (!bytes.length) continue;
    columns += 1;
    const col = h("article", { class: `pillar pillar-${pillar.id}` }, [
      h("header", {}, [h("h2", {}, pillar.label), h("span", { class: "pill" }, String(bytes.length))]),
      ...bytes.map((item) =>
        h("div", { class: "msh-row-with-share" }, [
          h("a", { class: "byte", href: item.url, target: "_blank", rel: "noreferrer" }, [
            h("strong", {}, item.title),
            h("span", {}, item.why_it_matters),
            h("small", {}, `${item.source} · ${item.score != null ? Number(item.score).toFixed(2) : "—"}`),
          ]),
          createShareButton({ ...item, category: pillar.label, categoryId: pillar.id }, { compact: true, title: `Share "${item.title}"` }),
        ]),
      ),
    ]);
    grid.append(col);
  }
  if (!columns) return null;
  return h("section", { class: "panel" }, [h("h2", {}, "Desks"), grid]);
}

function renderOpportunitiesSection(opportunities) {
  if (!opportunities?.length) return null;
  const list = h("div", { class: "feed" });
  for (const item of opportunities) {
    list.append(
      h("article", { class: "card pillar-jobs" }, [
        h("header", {}, [
          h("span", { class: "pill" }, item.kind || "opportunity"),
          h("div", { class: "msh-card-foot-actions" }, [
            h("small", {}, item.source || ""),
            createShareButton({ ...item, category: "Jobs & Talent", categoryId: "jobs" }, { compact: true, title: `Share "${item.title}"` }),
          ]),
        ]),
        h("a", { href: item.url, target: "_blank", rel: "noreferrer" }, h("h3", {}, item.title)),
        h("p", {}, item.why_it_matters),
      ]),
    );
  }
  return h("section", { class: "panel" }, [h("h2", {}, `Opportunities · ${opportunities.length}`), list]);
}

function renderMoversStrip(movers) {
  const crypto = movers?.crypto || [];
  const fx = movers?.fx || [];
  if (!crypto.length && !fx.length) return null;
  const row = h("div", { class: "mover-row" });
  for (const coin of crypto) {
    const change = Number(coin.change_pct);
    row.append(
      h("a", { class: `mover ${change >= 0 ? "up" : "down"}`, href: coin.url || "#", target: "_blank", rel: "noreferrer" }, [
        h("b", {}, coin.symbol || coin.name),
        h("span", {}, fmtPct(change)),
        h("small", {}, coin.price_usd != null ? fmtUsd(coin.price_usd) : ""),
      ]),
    );
  }
  for (const pair of fx) {
    row.append(
      h("a", { class: "mover", href: pair.url || "#", target: "_blank", rel: "noreferrer" }, [
        h("b", {}, pair.pair),
        h("span", {}, pair.rate != null ? Number(pair.rate).toFixed(4) : "—"),
        h("small", {}, "FX"),
      ]),
    );
  }
  return h("section", { class: "panel tight" }, [h("h2", {}, "Movers"), row]);
}

function adapterHealthStatus(adapter) {
  const row = state.health.get(adapter.id);
  if (!row || row.status === "pending") return "missing";
  if (row.status === "ok" || row.status === "snapshot") return row.status;
  if (row.status === "degraded" || row.status === "error") return "error";
  return "missing";
}

function adapterIsSilent(adapter) {
  return !(state.bySource.get(adapter.id) || []).length;
}

function agentDigestExport(digest) {
  const payload = {
    generated_at: digest.generated_at,
    window_minutes: digest.window_minutes,
    headline: digest.headline,
    briefing: digest.briefing,
    categories: digest.categories,
    alerts: digest.alerts,
    opportunities: digest.opportunities,
    movers: digest.movers,
    stats: digest.stats,
  };
  if (digest.coverage) payload.coverage = digest.coverage;
  if (digest.analysis) payload.analysis = digest.analysis;
  if (digest.gdelt) payload.gdelt = digest.gdelt;
  return payload;
}

function buildSignalIndexExport() {
  const digest =
    state.digest ||
    buildDigest(state.signals, [...state.health.values()], new Date().toISOString(), ADAPTERS.length);
  const bySource = {};
  for (const adapter of ADAPTERS) bySource[adapter.id] = (state.bySource.get(adapter.id) || []).length;
  for (const [id, list] of state.bySource) {
    if (bySource[id] == null) bySource[id] = list.length;
  }
  return {
    generated_at: digest.generated_at || state.seedGeneratedAt || new Date().toISOString(),
    count: state.signals.length,
    bySource,
    sample: state.signals.slice(0, 200).map((signal) => ({
      id: signal.id,
      title: signal.title,
      url: signal.url,
    })),
  };
}

function renderDeskRundown() {
  const section = h("section", { class: "desk-rundown panel tight" }, [
    h("h2", {}, "Desk rundown"),
    h("p", { class: "muted" }, "Top stories and moves per desk. Markets show the price or TVL move, not a bare ticker."),
  ]);
  const grid = h("div", { class: "desk-rundown-grid" });
  for (const pillar of PILLARS) {
    const ranked = state.signals
      .filter((signal) => signal.categoryId === pillar.id && !noisyGdelt(signal))
      .sort((a, b) => b.score - a.score || Date.parse(b.timestamp) - Date.parse(a.timestamp));
    const top = [];
    for (const signal of ranked) {
      const text = rundownText(signal);
      if (!text) continue;
      top.push({ signal, text });
      if (top.length === 3) break;
    }
    grid.append(
      h("article", { class: `desk-rundown-col pillar-${pillar.id}` }, [
        h("h3", {}, pillar.label),
        h(
          "ol",
          {},
          top.length
            ? top.map(({ signal, text }) =>
                h("li", { class: "msh-row-with-share" }, [
                  signal.url
                    ? h(
                        "a",
                        {
                          href: signal.url,
                          target: "_blank",
                          rel: "noreferrer",
                          onClick: (event) => event.stopPropagation(),
                        },
                        text,
                      )
                    : h("span", {}, text),
                  createShareButton(signal, { compact: true, title: `Share "${signal.title}"` }),
                ]),
              )
            : [h("li", { class: "muted" }, "No signals yet")],
        ),
      ]),
    );
  }
  section.append(grid);
  return section;
}

function grantsCount() {
  if (grantsStore?.grants.length) return grantsStore.grants.length;
  return grantsIndex?.total || 0;
}

function setExploreDesk(desk) {
  state.exploreDesk = desk;
  state.pageSize = 100;
  const next = desk === GRANTS_DESK_ID ? "#explore&desk=grants" : "#explore";
  if (location.hash !== next && (desk === GRANTS_DESK_ID || isGrantsHash())) history.replaceState(null, "", next);
}

function openGrantsDesk() {
  state.view = "explore";
  state.exploreDesk = GRANTS_DESK_ID;
  location.hash = "explore&desk=grants";
  window.scrollTo({ top: 0, behavior: "instant" });
  render();
}

function renderGrantsExplore(deskTabs) {
  ensureGrantsStore();
  const wrap = h("div", { class: "view v2-explore v3-explore mode-stream is-grants" });
  const ready = _grantsMod && grantsStore;
  const rows = ready ? _grantsMod.filteredGrants(grantsStore, state.query) : [];
  const regions = new Set((ready ? grantsStore.grants : []).map((g) => g.region)).size || Object.keys(grantsIndex?.regions || {}).length;
  wrap.append(
    h("div", { class: "view-head v3-explore-head" }, [
      h("div", {}, [
        h("h1", {}, "Grants Desk"),
        h("p", {}, `${grantsCount().toLocaleString("en-US")} open and upcoming grants from ${regions || "several"} regions, with award amounts, funders, deadlines and eligibility. Use the search bar to find a topic or funder.`),
      ]),
    ]),
  );
  const sticky = h("div", { class: "v3-explore-sticky" }, [deskTabs, discoveryLinks()]);
  wrap.append(sticky);
  if (!ready) {
    wrap.append(h("p", { class: "empty" }, "Loading grants…"));
    return wrap;
  }
  if (grantsStore.grants.length) sticky.append(_grantsMod.renderGrantsFilterBar(grantsStore, { shown: rows.length, rerender: render }));
  wrap.append(_grantsMod.renderGrantsBody(grantsStore, { rows, query: state.query.trim(), rerender: render }));
  requestAnimationFrame(() => {
    const chip = deskTabs.querySelector('[data-desk="grants"]');
    if (chip && deskTabs.isConnected && deskTabs.scrollWidth > deskTabs.clientWidth) deskTabs.scrollLeft = chip.offsetLeft - deskTabs.offsetLeft - 40;
  });
  return wrap;
}

function renderExplore() {
  const section = discoveryDesk();
  if (section) return renderDiscovery(section);
  const baseRows = visibleSignals({ pillar: "all" });
  const enriched = baseRows.map((sig) => ({
    ...sig,
    _desk: classifyContentDesk(sig),
    _rank: rankSignal(sig),
    _intel: buildIntelligenceProfile(sig, state.cohortCtx),
  }));

  // Count per Content-Aware Desk
  const deskCounts = Object.fromEntries(CONTENT_DESKS.map((d) => [d.id, 0]));
  for (const s of enriched) {
    if (deskCounts[s._desk] != null) deskCounts[s._desk] += 1;
  }

  const marketBackedCount = state.marketIndex
    ? countMarketBackedSignals(enriched, { getMatch: getSignalMarketMatch })
    : 0;

  // Filter by selected desk + rank tier + Related Markets toggle + active Intelligence Badge filter
  const filtered = enriched.filter((s) => {
    if (state.exploreDesk !== "all" && s._desk !== state.exploreDesk) return false;
    if (!matchesTierFilter(s._rank.score, state.exploreRankTier)) return false;
    if (state.exploreMarketsOnly) {
      const pm = getSignalMarketMatch(s);
      if (!pm || !pm.matches?.length) return false;
    }
    if (state.badgeFilter) {
      const bf = state.badgeFilter;
      const hit = (s._intel?.badges || []).some((b) =>
        b.label.toUpperCase() === String(bf.label).toUpperCase() ||
        (b.family === bf.family && String(b.interaction?.filterValue || "").toUpperCase() === String(bf.value).toUpperCase()),
      );
      if (!hit) return false;
    }
    return true;
  });

  // Sort (use safeSortTimeMs so synthetic future dates never outrank real breaking news)
  const sortNowMs = Date.now();
  filtered.sort((a, b) => {
    if (state.exploreRankSort === "newest") return safeSortTimeMs(b.timestamp, sortNowMs) - safeSortTimeMs(a.timestamp, sortNowMs);
    if (state.exploreRankSort === "move") {
      const ma = Math.abs(Number(a.metrics?.change_pct ?? a.metrics?.magnitude ?? 0));
      const mb = Math.abs(Number(b.metrics?.change_pct ?? b.metrics?.magnitude ?? 0));
      return mb - ma || b._rank.score - a._rank.score;
    }
    if (state.exploreRankSort === "source") return String(a.source || "").localeCompare(String(b.source || ""));
    return b._rank.score - a._rank.score || safeSortTimeMs(b.timestamp, sortNowMs) - safeSortTimeMs(a.timestamp, sortNowMs);
  });

  const wrap = h("div", { class: `view v2-explore v3-explore mode-${state.exploreViewMode}` });
  const sources = [...new Set(state.signals.map((signal) => signal.sourceId))].sort();

  // Header
  wrap.append(
    h("div", { class: "view-head v3-explore-head" }, [
      h("div", {}, [
        h("h1", {}, "Intelligence Explorer"),
        h("p", {}, `${filtered.length.toLocaleString("en-US")} ranked signals across 6 content-aware desks, plus Grants · click any item to inspect.`),
      ]),
      h("div", { class: "mode-toggle v2-segmented", role: "tablist", "aria-label": "Explore layout" }, [
        h("button", { type: "button", class: state.exploreViewMode === "grouped" ? "chip on" : "chip", onClick: () => { state.exploreViewMode = "grouped"; render(); } }, "Grouped by Desk"),
        h("button", { type: "button", class: state.exploreViewMode === "stream" ? "chip on" : "chip", onClick: () => { state.exploreViewMode = "stream"; render(); } }, "Ranked Stream"),
        h("button", { type: "button", class: state.exploreViewMode === "table" ? "chip on" : "chip", onClick: () => { state.exploreViewMode = "table"; render(); } }, "Compact Table"),
      ]),
    ]),
  );

  // Sticky Faceted Control Bar (Content-Aware Desks + Universal Ranking Bar + Source/Window filters)
  const deskTabs = h("div", { class: "v3-explore-desks", role: "tablist", "aria-label": "Filter by content desk" }, [
    h(
      "button",
      {
        type: "button",
        class: state.exploreDesk === "all" ? "chip on" : "chip",
        onClick: () => { setExploreDesk("all"); render(); },
      },
      `All Desks (${enriched.length.toLocaleString("en-US")})`,
    ),
    ...CONTENT_DESKS.map((d) =>
      h(
        "button",
        {
          type: "button",
          class: state.exploreDesk === d.id ? "chip on" : "chip",
          onClick: () => { setExploreDesk(state.exploreDesk === d.id ? "all" : d.id); render(); },
        },
        `${d.short} (${(deskCounts[d.id] || 0).toLocaleString("en-US")})`,
      ),
    ),
    h(
      "button",
      {
        type: "button",
        "data-desk": GRANTS_DESK_ID,
        class: state.exploreDesk === GRANTS_DESK_ID ? "chip on" : "chip",
        onClick: () => { setExploreDesk(state.exploreDesk === GRANTS_DESK_ID ? "all" : GRANTS_DESK_ID); render(); },
      },
      grantsCount() ? `Grants (${grantsCount().toLocaleString("en-US")})` : "Grants",
    ),
    state.marketIndex && state.exploreDesk !== GRANTS_DESK_ID
      ? h(
          "button",
          {
            type: "button",
            class: state.exploreMarketsOnly ? "chip on v3-mb-filter-chip" : "chip v3-mb-filter-chip",
            "aria-pressed": state.exploreMarketsOnly ? "true" : "false",
            title: "Show only signals with related Polymarket or Kalshi prediction markets",
            onClick: () => {
              state.exploreMarketsOnly = !state.exploreMarketsOnly;
              state.pageSize = 100;
              render();
            },
          },
          [
            h("span", { class: "pm-strip-label-dot", "aria-hidden": "true" }),
            `Related Markets (${marketBackedCount.toLocaleString("en-US")})`,
          ],
        )
      : null,
  ]);

  if (state.exploreDesk === GRANTS_DESK_ID) return renderGrantsExplore(deskTabs);

  const srcSelect = select(
    "source",
    [["all", "All sources"], ...sources.map((id) => [id, adapterById(id)?.name || id])],
    state.source,
    (value) => { state.source = value; state.pageSize = 100; },
  );
  srcSelect.className = "v3-rank-select";

  const winSelect = select(
    "window",
    [["all", "Any time"], ["24h", "Past 24h"], ["7d", "Past 7d"], ["30d", "Past 30d"]],
    state.window,
    (value) => { state.window = value; state.pageSize = 100; },
  );
  winSelect.className = "v3-rank-select";

  const activeBadgeChip = state.badgeFilter
    ? h("button", {
        type: "button",
        class: "v3-badge-filter-chip",
        dataset: state.badgeFilter.color ? { ibColor: state.badgeFilter.color } : undefined,
        title: "Clear badge filter",
        onClick: () => { state.badgeFilter = null; render(); },
      }, `Badge: ${state.badgeFilter.label} ✕`)
    : null;
  const clearBtn = state.badgeFilter || state.exploreMarketsOnly || state.exploreDesk !== "all" || state.exploreRankTier !== "all" || state.source !== "all" || state.window !== "all" || state.query
    ? h("button", {
        type: "button",
        class: "v3-clear-btn",
        onClick: () => {
          state.badgeFilter = null;
          state.exploreMarketsOnly = false;
          state.exploreDesk = "all";
          state.exploreRankTier = "all";
          clearExploreFilters();
        },
      }, "Reset filters")
    : null;

  wrap.append(
    h("div", { class: "v3-explore-sticky" }, [
      deskTabs,
      discoveryLinks(),
      renderRankingBar({
        count: filtered.length,
        total: enriched.length,
        tier: state.exploreRankTier,
        onTier: (t) => { state.exploreRankTier = t; render(); },
        sort: state.exploreRankSort,
        sortOptions: [
          ["rank", "Sort: Signal Rank (0–100)"],
          ["newest", "Sort: Newest"],
          ["move", "Sort: Largest Move / Mag"],
          ["source", "Sort: Source A–Z"],
        ],
        onSort: (s) => { state.exploreRankSort = s; render(); },
        extra: [activeBadgeChip, srcSelect, winSelect, clearBtn],
      }),
    ]),
  );

  if (!filtered.length) {
    wrap.append(h("p", { class: "empty" }, "No signals match these desk and rank filters."));
    return wrap;
  }

  const renderRankedCard = (signal) => {
    const metricTxt = primaryMetric(signal) || signal.kind;
    return h(
      "article",
      {
        class: `card v3-exp-card desk-${signal._desk}${signal._rank?.tier === "S" ? " is-tier-s" : ""}`,
        "data-dark-mover": (signal.isDarkMover || /dark.?mover/i.test(String(signal.source || "")) || (Array.isArray(signal.tags) && signal.tags.includes("dark-mover"))) ? "true" : null,
        "data-critical": ["critical", "extreme"].includes(String(signal.severity || "").toLowerCase()) ? "true" : null,
        tabIndex: "0",
        onClick: () => openSignalInInspector(signal, inspectorCtx()),
        onKeydown: (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openSignalInInspector(signal, inspectorCtx());
          }
        },
      },
      [
        h("header", { class: "v3-exp-card-head" }, [
          h("div", { class: "v3-exp-badges" }, [
            h("span", { class: "vi-rank-meter" }, [
              renderRankBadge(signal._rank),
              h("span", { class: "vi-rank-track", title: `Signal rank ${signal._rank?.score ?? 0}/100` }, [
                h("span", { class: `vi-rank-fill is-${String(signal._rank?.tier || "b").toLowerCase()}`, style: `width:${Math.max(10, Math.min(100, Number(signal._rank?.score) || 50))}%` }),
              ]),
            ]),
            renderBadgeStrip(signal._intel, { maxPrimary: 1, maxSecondary: 2, onBadgeClick: applyBadgeFilter }),
          ]),
          h("span", { class: "meta" }, `${signal.source} · ${fmtAge(signal.timestamp)}`),
        ]),
        h("h3", {}, signal.title),
        metricTxt ? h("p", { class: "metric-line" }, metricTxt) : null,
        exploreCardCopy(signal) ? h("p", { class: "v3-exp-copy" }, exploreCardCopy(signal)) : null,
        (() => {
          const pm = getSignalMarketMatch(signal);
          return pm ? mountSignalMarketStrip(signal, pm) : null;
        })(),
        h("footer", {}, [
          h("span", { class: "v3-exp-cat" }, signal.category),
          h("div", { class: "msh-card-foot-actions" }, [
            createShareButton(signal, { label: "Share", title: `Share "${signal.title}"` }),
            signal.url
              ? h("a", { href: signal.url, target: "_blank", rel: "noreferrer", onClick: (e) => e.stopPropagation() }, "Source ↗")
              : null,
          ]),
        ]),
      ],
    );
  };

  if (state.exploreViewMode === "table") {
    const tableWrap = h("div", { class: "v2-table-scroll v3-exp-table-wrap" });
    const tbody = h("tbody");
    for (const sig of filtered.slice(0, state.pageSize)) {
      tbody.append(
        h(
          "tr",
          {
            class: "v3-coin-row",
            tabindex: "0",
            onClick: () => openSignalInInspector(sig, inspectorCtx()),
          },
          [
            h("td", {}, renderRankBadge(sig._rank)),
            h("td", { class: "v3-tbl-desk" }, CONTENT_DESKS.find((d) => d.id === sig._desk)?.short || sig._desk),
            h("td", { class: "v3-tbl-title" }, sig.title),
            h("td", { class: "v3-tbl-metric" }, primaryMetric(sig) || sig.kind || "—"),
            h("td", {}, sig.source),
            h("td", { class: "num" }, fmtAge(sig.timestamp)),
          ],
        ),
      );
    }
    tableWrap.append(
      h("table", { class: "ledger v3-exp-table" }, [
        h("thead", {}, [
          h("tr", {}, [
            h("th", {}, "Rank"),
            h("th", {}, "Desk"),
            h("th", {}, "Signal"),
            h("th", {}, "Reading"),
            h("th", {}, "Source"),
            h("th", { class: "num" }, "Age"),
          ]),
        ]),
        tbody,
      ]),
    );
    wrap.append(tableWrap);
  } else if (state.exploreViewMode === "grouped" && state.exploreDesk === "all") {
    // Group cleanly into content-aware domain bands (Markets NEVER mixed with Earth/Seismic!)
    for (const desk of CONTENT_DESKS) {
      const items = filtered.filter((s) => s._desk === desk.id);
      if (!items.length) continue;
      const grid = h("div", { class: "grid v3-exp-grid" }, items.slice(0, 6).map(renderRankedCard));
      wrap.append(
        h("section", { class: `v3-exp-band desk-${desk.id}` }, [
          h("header", { class: "v3-exp-band-head" }, [
            h("div", { class: "v3-desk-title-row" }, [
              h("h2", {}, desk.label),
              h("span", { class: "v2-pill is-neutral" }, `${items.length.toLocaleString("en-US")} signals`),
            ]),
            h(
              "button",
              {
                type: "button",
                class: "v2-link-btn",
                onClick: () => {
                  state.exploreDesk = desk.id;
                  state.exploreViewMode = "stream";
                  window.scrollTo({ top: 0, behavior: "instant" });
                  render();
                },
              },
              `View all ${items.length} in ${desk.short} →`,
            ),
          ]),
          grid,
        ]),
      );
    }
    const plainBrowse = !state.query.trim() && state.exploreRankTier === "all" && !state.exploreMarketsOnly && !state.badgeFilter && state.source === "all" && state.window === "all";
    if (plainBrowse && grantsIndex?.featured?.length) {
      if (_grantsMod) {
        const band = _grantsMod.renderGrantsBand(grantsIndex.featured, grantsCount(), openGrantsDesk);
        if (band) wrap.append(band);
      } else {
        loadGrantsDesk().then(() => { if (state.view === "explore") scheduleRender(); }).catch(() => {});
      }
    }
  } else {
    const shown = filtered.slice(0, state.pageSize);
    wrap.append(h("div", { class: "grid v3-exp-grid" }, shown.map(renderRankedCard)));
    if (filtered.length > shown.length) {
      wrap.append(
        h(
          "button",
          {
            type: "button",
            class: "load-more",
            onClick: () => {
              state.pageSize += 100;
              render();
            },
          },
          `Show more · ${filtered.length - shown.length} left`,
        ),
      );
    }
  }

  return wrap;
}
function signalCard(signal) {
  return h(
    "article",
    {
      class: `card pillar-${signal.categoryId}${signal._rank?.tier === "S" ? " is-tier-s" : ""}`,
      "data-dark-mover": (signal.isDarkMover || /dark.?mover/i.test(String(signal.source || "")) || (Array.isArray(signal.tags) && signal.tags.includes("dark-mover"))) ? "true" : null,
      tabIndex: "0",
      onClick: () => openDetail(signal.id),
      onKeydown: (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openDetail(signal.id);
        }
      },
    },
    [
      h("header", {}, [
        h("span", { class: "pill" }, signal.category),
        h("span", { class: "meta" }, `${signal.source} · ${fmtAge(signal.timestamp)}`),
      ]),
      h("h3", {}, signal.title),
      h("p", { class: "metric-line" }, primaryMetric(signal) || signal.kind),
      cardCopy(signal) ? h("p", {}, cardCopy(signal)) : null,
      (() => {
        const pm = getSignalMarketMatch(signal);
        return pm ? mountSignalMarketStrip(signal, pm) : null;
      })(),
      h("footer", {}, [
        h("span", {}, signal.source),
        h("div", { class: "msh-card-foot-actions" }, [
          createShareButton(signal, { label: "Share", title: `Share "${signal.title}"` }),
          signal.url
            ? h("a", { href: signal.url, target: "_blank", rel: "noreferrer", onClick: (event) => event.stopPropagation() }, "Open")
            : null,
        ]),
      ]),
    ],
  );
}

function select(name, options, current, onChange, refresh = render) {
  const node = h(
    "select",
    {
      name,
      onChange: (event) => {
        onChange(event.target.value);
        refresh();
      },
    },
    options.map(([value, label]) => h("option", { value, selected: value === current ? "selected" : null }, label)),
  );
  return node;
}

function renderChartView() {
  const wrap = h("div", { class: "view v2-measured v3-measured" });
  const book = analyze(state.signals);
  const quakeCount = book.quakes?.n ?? state.signals.filter((s) => /quake/i.test(s.sourceId || "")).length;
  const maxMag = book.quakes?.max;
  const seriesCount = state.boardSeries?.series?.length || 11;
  const top100Count = state.cryptoTop100?.coins?.length || 100;

  wrap.append(
    h("div", { class: "view-head dense-head" }, [
      h("div", {}, [
        h("h1", {}, "Measured"),
        h("p", {}, "Live quantitative charts, seismic & treasury telemetry, and the ranked Top 100 Cryptocurrencies."),
      ]),
      h("div", { class: "mode-toggle v2-segmented", role: "tablist", "aria-label": "Measured section" }, [
        h(
          "button",
          {
            type: "button",
            class: state.measuredTab === "charts" ? "chip on" : "chip",
            onClick: () => { state.measuredTab = "charts"; render(); },
          },
          "Overview & Charts",
        ),
        h(
          "button",
          {
            type: "button",
            class: state.measuredTab === "top100" ? "chip on" : "chip",
            onClick: () => { state.measuredTab = "top100"; render(); },
          },
          `Top 100 Cryptos (${top100Count})`,
        ),
        h("button", { type: "button", class: "chip",
          onClick: () => { location.hash = "explore&desk=forex"; },
        }, "Forex"),
      ]),
    ]),
  );

  if (state.measuredTab === "top100") {
    if (!_top100Mod) {
      wrap.append(h("p", { class: "empty" }, "Loading Top 100 Crypto panel…"));
      loadTop100Mod().then(() => { if (state.view === "charts" && state.measuredTab === "top100") render(); }).catch(() => {});
      return wrap;
    }
    wrap.append(
      _top100Mod.renderTop100CryptoPanel({
        data: state.cryptoTop100,
        boardSeries: state.boardSeries,
        cohortCtx: state.cohortCtx,
        uiState: state.top100Ui,
        onChange: (patch) => {
          state.top100Ui = { ...state.top100Ui, ...patch };
          render();
          if (patch.keepFocus) {
            const inp = document.querySelector(".v3-top100-search");
            if (inp) {
              inp.focus();
              inp.setSelectionRange(inp.value.length, inp.value.length);
            }
          }
        },
        onInspect: (item) => openInspector(item, inspectorCtx()),
      }),
    );
    return wrap;
  }

  wrap.append(
    h("div", { class: "v2-kpi-strip" }, [
      h("div", { class: "v2-kpi-card" }, [h("span", {}, "Numeric signals"), h("strong", {}, state.signals.length.toLocaleString("en-US"))]),
      h("div", { class: "v2-kpi-card" }, [h("span", {}, "Seismic events"), h("strong", {}, quakeCount ? `${quakeCount} (max M${Number(maxMag || 0).toFixed(1)})` : "Live")]),
      h("button", { type: "button", class: "v2-kpi-card is-good", onClick: () => { state.measuredTab = "top100"; render(); } }, [
        h("span", {}, "Top 100 Cryptos"),
        h("strong", {}, `${top100Count} ranked`),
        h("small", {}, "Click to open full Top 100 →"),
      ]),
      h("div", { class: "v2-kpi-card" }, [h("span", {}, "Market regime"), h("strong", {}, `${book.regime?.score ?? "—"}/100 · ${book.regime?.label || "—"}`)]),
    ]),
  );

  // "Who's Winning" Sector / Movers Visual Ribbon
  const moverCoins = (state.cryptoTop100?.coins?.length ? state.cryptoTop100.coins : (book.tape || []).map((t) => ({
    symbol: t.metrics?.symbol || t.title,
    change_24h: Number(t.metrics?.change_pct),
  }))).filter((c) => c && Number.isFinite(Number(c.change_24h)));
  if (moverCoins.length >= 2) {
    const upList = moverCoins.filter((c) => Number(c.change_24h) > 0).sort((a, b) => Number(b.change_24h) - Number(a.change_24h));
    const dnList = moverCoins.filter((c) => Number(c.change_24h) < 0).sort((a, b) => Number(a.change_24h) - Number(b.change_24h));
    const avgUp = upList.length ? upList.reduce((s, c) => s + Number(c.change_24h), 0) / upList.length : 0;
    const avgDn = dnList.length ? dnList.reduce((s, c) => s + Number(c.change_24h), 0) / dnList.length : 0;
    const maxMag = Math.max(1, ...upList.slice(0, 3).map((c) => Math.abs(Number(c.change_24h))), ...dnList.slice(0, 3).map((c) => Math.abs(Number(c.change_24h))));
    wrap.append(
      h("section", { class: "vi-winners-ribbon", "aria-label": "Top winners vs losers" }, [
        h("div", { class: "vi-ribbon-col" }, [
          h("div", { class: "vi-ribbon-head is-win" }, [
            h("span", {}, `▲ WINNERS (${upList.length})`),
            h("span", {}, `Avg +${avgUp.toFixed(2)}%`),
          ]),
          ...upList.slice(0, 3).map((c) =>
            h("div", { class: "vi-ribbon-row" }, [
              h("span", { class: "vi-ribbon-sym" }, c.symbol),
              h("div", { class: "vi-ribbon-track" }, [
                h("div", { class: "vi-ribbon-bar-up", style: `width:${Math.max(8, Math.round((Math.abs(Number(c.change_24h)) / maxMag) * 100))}%` }),
              ]),
              h("span", { class: "vi-ribbon-val up" }, `+${Number(c.change_24h).toFixed(2)}%`),
            ])
          ),
        ]),
        h("div", { class: "vi-ribbon-col" }, [
          h("div", { class: "vi-ribbon-head is-lose" }, [
            h("span", {}, `▼ LOSERS (${dnList.length})`),
            h("span", {}, `Avg ${avgDn.toFixed(2)}%`),
          ]),
          ...dnList.slice(0, 3).map((c) =>
            h("div", { class: "vi-ribbon-row" }, [
              h("span", { class: "vi-ribbon-sym" }, c.symbol),
              h("div", { class: "vi-ribbon-track" }, [
                h("div", { class: "vi-ribbon-bar-down", style: `width:${Math.max(8, Math.round((Math.abs(Number(c.change_24h)) / maxMag) * 100))}%` }),
              ]),
              h("span", { class: "vi-ribbon-val down" }, `${Number(c.change_24h).toFixed(2)}%`),
            ])
          ),
        ]),
      ]),
    );
  }
  const grid = h("div", { class: "measured-grid" });
  if (_chartsMod) {
    grid.innerHTML = _chartsMod.renderCharts(state.signals, state.health);
    wrap.append(grid);
    _chartsMod.mountMeasured(grid);
  } else {
    grid.innerHTML = '<p class="empty">Loading Measured charts…</p>';
    wrap.append(grid);
    loadChartsMod().then((m) => {
      if (state.view === "charts" && grid.isConnected) {
        grid.innerHTML = m.renderCharts(state.signals, state.health);
        m.mountMeasured(grid);
      }
    }).catch(() => {});
  }
  return wrap;
}
function looksLikeUrl(value) {
  return /^https?:\/\//i.test(String(value || "").trim());
}

function readableFeedTitle(signal, adapter) {
  const title = String(signal?.title || "").replace(/\s+/g, " ").trim();
  const summary = String(signal?.summary || "").replace(/\s+/g, " ").trim();
  if (title && !looksLikeUrl(title) && !title.includes("api.weather.gov/alerts/")) return title;
  if (summary && !looksLikeUrl(summary) && !summary.includes("api.weather.gov/alerts/")) return summary;
  const source = adapter?.name || signal?.source || "Feed";
  if (/nws|weather/i.test(source)) return `Weather alert · ${source.replace(/^NWS active alerts:\s*/i, "")}`;
  return source;
}

function readableFeedBlurb(signal, title) {
  const raw = String(signal?.soundByte || signal?.summary || "").replace(/\s+/g, " ").trim();
  if (!raw || looksLikeUrl(raw) || raw.includes("api.weather.gov/alerts/")) return "";
  if (sameText(raw, title)) return "";
  return raw;
}

function explainFeedError(message) {
  const text = String(message || "");
  if (/snapshot-only|mixed content|cors|failed to fetch|networkerror|typeerror/i.test(text)) {
    return "The browser cannot reach this source. The last committed snapshot is kept instead.";
  }
  if (/HTTP 401|HTTP 403/i.test(text)) return "The source refused the browser request.";
  if (/HTTP 404/i.test(text)) return "The source URL no longer exists.";
  if (/HTTP 429/i.test(text)) return "The source asked us to slow down.";
  if (/HTTP 5\d\d/i.test(text)) return "The source is temporarily unavailable.";
  if (/abort|timed out|timeout/i.test(text)) return "The source did not answer in time.";
  if (/no items parsed/i.test(text)) return "The source answered, but nothing could be read from it.";
  if (/not json/i.test(text)) return "The source answered in an unexpected format.";
  if (!text) return "This feed has not returned a reading.";
  return text.length > 160 ? `${text.slice(0, 157)}…` : text;
}

function feedCard(adapter) {
  const row = state.health.get(adapter.id);
  const status = adapterHealthStatus(adapter);
  const silent = adapterIsSilent(adapter);
  const signals = state.bySource.get(adapter.id) || [];
  const latest = [...signals].sort((a, b) => Date.parse(b.timestamp || 0) - Date.parse(a.timestamp || 0))[0];
  const remain = row?.fetchedAt ? adapter.ttlMinutes * 60000 - (Date.now() - Date.parse(row.fetchedAt)) : null;
  const title = latest ? readableFeedTitle(latest, adapter) : "";
  const blurb = latest ? readableFeedBlurb(latest, title) : "";
  const problem = status === "error" ? explainFeedError(row?.error) : "";
  const snapshotNote = adapterIsSnapshotOnly(adapter);
  return h("article", { class: `health health-${status}${silent ? " health-silent" : ""}` }, [
    h("header", {}, [
      renderRankBadge(rankFeed(adapter, row, (state.bySource.get(adapter.id) || []).length)),
      h("strong", {}, adapter.name),
      h("span", { class: `status status-${status}` }, status),
      silent ? h("span", { class: "status status-silent" }, "silent") : null,
    ]),
    latest
      ? h("p", {}, [
          h("a", { href: latest.url || "#", target: "_blank", rel: "noreferrer" }, title),
        ])
      : h("p", { class: "muted" }, problem || "No data in this pull yet."),
    blurb ? h("p", { class: "muted feed-blurb" }, blurb) : null,
    problem && latest ? h("p", { class: "feed-reason" }, problem) : null,
    h("p", { class: "muted" }, [
      latest?.timestamp ? `${latest.timestamp.slice(0, 16).replace("T", " ")}Z` : "",
      remain != null ? `${latest?.timestamp ? " · " : ""}${remain > 0 ? `${fmtClock(remain)} left` : "due"}` : "",
    ]),
    snapshotNote
      ? h("span", { class: "muted" }, "Served from the committed snapshot.")
      : h(
          "button",
          {
            type: "button",
            class: "text-btn",
            onClick: () => runAdapter(adapter, { force: true }),
          },
          "Refresh source",
        ),
  ]);
}

function renderSources() {
  const wrap = h("div", { class: "view feeds-view" });
  const query = (state.sourceQuery || "").trim().toLowerCase();
  const counts = { all: ADAPTERS.length, ok: 0, snapshot: 0, error: 0 };
  for (const adapter of ADAPTERS) {
    const status = adapterHealthStatus(adapter);
    if (status === "ok") counts.ok += 1;
    else if (status === "snapshot") counts.snapshot += 1;
    else if (status === "error") counts.error += 1;
  }
  const latencies = [...state.health.values()].map((r) => Number(r.latencyMs)).filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
  const medLatency = latencies.length ? latencies[Math.floor(latencies.length / 2)] : null;
  const reportingPct = counts.all ? Math.round(((counts.ok + counts.snapshot) / counts.all) * 100) : 0;
  wrap.append(
    h("div", { class: "view-head" }, [
      h("h1", {}, "Feeds & Telemetry"),
      h("p", {}, "Ranked feeds, delivery modes and snapshot fallbacks."),
      h("a", { class: "chip", href: "#explore&desk=feeds" }, "Opportunity, trend and forex sources ↗"),
    ]),
  );
  wrap.append(
    h("div", { class: "v2-kpi-strip v2-feeds-kpis" }, [
      h("button", { type: "button", class: "v2-kpi-card is-good", onClick: () => { state.feedStatus = "ok"; render(); } }, [
        h("span", {}, "Direct live OK"),
        h("strong", {}, String(counts.ok)),
        h("small", {}, `${reportingPct}% reporting overall`),
      ]),
      h("button", { type: "button", class: "v2-kpi-card is-info", onClick: () => { state.feedStatus = "snapshot"; render(); } }, [
        h("span", {}, "Snapshot backed"),
        h("strong", {}, String(counts.snapshot)),
        h("small", {}, "15-min static fallback"),
      ]),
      h("button", { type: "button", class: "v2-kpi-card is-danger", onClick: () => { state.feedStatus = "error"; render(); } }, [
        h("span", {}, "Degraded / error"),
        h("strong", {}, String(counts.error)),
        h("small", {}, "Click to inspect errors"),
      ]),
      h("div", { class: "v2-kpi-card" }, [
        h("span", {}, "Median latency"),
        h("strong", {}, medLatency != null ? `${medLatency} ms` : "—"),
        h("small", {}, `${state.signals.length.toLocaleString("en-US")} active signals`),
      ]),
    ]),
  );
  const okPct = counts.all ? (counts.ok / counts.all) * 100 : 0;
  const snapPct = counts.all ? (counts.snapshot / counts.all) * 100 : 0;
  const errPct = counts.all ? (counts.error / counts.all) * 100 : 0;
  wrap.append(
    h("div", { class: "vi-fleet-health", "aria-label": "Live fleet health proportion" }, [
      h("div", { class: "vi-fleet-head" }, [
        h("span", {}, `FLEET HEALTH · ${counts.all} ADAPTERS`),
        h("div", { class: "vi-fleet-legend" }, [
          h("span", { class: "ok" }, `${Math.round(okPct)}% Live`),
          h("span", { class: "snap" }, `${Math.round(snapPct)}% Snapshot`),
          h("span", { class: "err" }, `${Math.round(errPct)}% Degraded`),
        ]),
      ]),
      h("div", { class: "vi-fleet-bar" }, [
        okPct > 0 ? h("span", { class: "vi-fleet-seg-ok", style: `width:${okPct.toFixed(1)}%` }) : null,
        snapPct > 0 ? h("span", { class: "vi-fleet-seg-snap", style: `width:${snapPct.toFixed(1)}%` }) : null,
        errPct > 0 ? h("span", { class: "vi-fleet-seg-err", style: `width:${errPct.toFixed(1)}%` }) : null,
      ]),
    ]),
  );
  const chips = h("div", { class: "feed-chips" });
  for (const [id, label] of [
    ["all", `All ${counts.all}`],
    ["ok", `Live ${counts.ok}`],
    ["snapshot", `Snapshot ${counts.snapshot}`],
    ["error", `Problem ${counts.error}`],
  ]) {
    chips.append(
      h(
        "button",
        {
          type: "button",
          class: state.feedStatus === id ? "chip on" : "chip",
          onClick: () => {
            state.feedStatus = id;
            state.focusSourceSearch = true;
            render();
          },
        },
        label,
      ),
    );
  }
  wrap.append(chips);
  const desks = h("div", { class: "feed-chips" });
  desks.append(
    h(
      "button",
      {
        type: "button",
        class: state.feedDesk === "all" ? "chip on" : "chip",
        onClick: () => {
          state.feedDesk = "all";
          state.focusSourceSearch = true;
          render();
        },
      },
      "All desks",
    ),
  );
  for (const pillar of PILLARS) {
    desks.append(
      h(
        "button",
        {
          type: "button",
          class: state.feedDesk === pillar.id ? "chip on" : "chip",
          onClick: () => {
            state.feedDesk = pillar.id;
            state.focusSourceSearch = true;
            render();
          },
        },
        pillar.label,
      ),
    );
  }
  wrap.append(desks);
  wrap.append(
    h("div", { class: "filters" }, [
      h("label", {}, [
        "Search",
        h("input", {
          type: "search",
          value: state.sourceQuery || "",
          placeholder: "Feed name or id",
          id: "source-search",
          onInput: (event) => {
            state.sourceQuery = event.target.value;
            state.focusSourceSearch = true;
            render();
          },
        }),
      ]),
    ]),
  );

  const rankedAdapters = ADAPTERS.map((adapter) => {
    const row = state.health.get(adapter.id);
    const sigCount = (state.bySource.get(adapter.id) || []).length;
    return { adapter, row, sigCount, _rank: rankFeed(adapter, row, sigCount) };
  });
  const matches = ({ adapter, _rank }) => {
    const status = adapterHealthStatus(adapter);
    if (state.feedStatus !== "all" && status !== state.feedStatus) return false;
    if (state.feedDesk !== "all" && adapter.categoryId !== state.feedDesk) return false;
    if (!matchesTierFilter(_rank.score, state.feedRankTier)) return false;
    if (!query) return true;
    return `${adapter.name} ${adapter.id} ${adapter.categoryLabel}`.toLowerCase().includes(query);
  };
  const filteredAdapters = rankedAdapters.filter(matches);
  filteredAdapters.sort((a, b) => {
    if (state.feedRankSort === "signals") return b.sigCount - a.sigCount || b._rank.score - a._rank.score;
    if (state.feedRankSort === "latency") return (Number(a.row?.latencyMs) || 99999) - (Number(b.row?.latencyMs) || 99999);
    if (state.feedRankSort === "name") return a.adapter.name.localeCompare(b.adapter.name);
    return b._rank.score - a._rank.score || b.sigCount - a.sigCount;
  });
  wrap.append(
    renderRankingBar({
      count: filteredAdapters.length,
      total: rankedAdapters.length,
      tier: state.feedRankTier,
      onTier: (t) => { state.feedRankTier = t; render(); },
      sort: state.feedRankSort,
      sortOptions: [
        ["rank", "Sort: Feed Quality Rank"],
        ["signals", "Sort: Signal Yield"],
        ["latency", "Sort: Fastest Latency"],
        ["name", "Sort: Name A–Z"],
      ],
      onSort: (s) => { state.feedRankSort = s; render(); },
    }),
  );
  const groups = [
    ...PILLARS.map((pillar) => ({ ...pillar, items: [] })),
    { id: "other", label: "Other", items: [] },
  ];
  let matched = filteredAdapters.length;
  for (const entry of filteredAdapters) {
    const group = groups.find((item) => item.id === entry.adapter.categoryId) || groups[groups.length - 1];
    group.items.push(entry.adapter);
  }
  const filtering = state.feedStatus !== "all" || state.feedDesk !== "all" || Boolean(query);
  wrap.append(h("h2", { class: "feed-count" }, `Readings · ${matched}`));
  if (!matched) wrap.append(h("p", { class: "empty" }, "No feeds match these filters."));
  for (const group of groups) {
    if (!group.items.length) continue;
    const limit = state.feedShown[group.id] || 18;
    const visible = group.items.slice(0, limit);
    const list = h("div", { class: "health-list" });
    for (const adapter of visible) list.append(feedCard(adapter));
    const open = filtering || state.feedDesk === group.id || state.feedOpen[group.id];
    const details = h("details", {
      class: "feed-group",
      open: open ? "" : null,
      onToggle: (event) => {
        state.feedOpen[group.id] = event.currentTarget.open;
      },
    }, [
      h("summary", {}, [
        h("span", { class: "vi-group-summary" }, (() => {
          let gOk = 0, gSnap = 0, gErr = 0;
          for (const a of group.items) {
            const st = adapterHealthStatus(a);
            if (st === "ok") gOk += 1;
            else if (st === "snapshot") gSnap += 1;
            else gErr += 1;
          }
          const gTot = Math.max(1, group.items.length);
          return [
            h("span", {}, `${group.label} · ${group.items.length}`),
            h("span", { class: "vi-group-mini-bar", title: `${gOk} live, ${gSnap} snapshot, ${gErr} degraded` }, [
              gOk ? h("span", { class: "vi-fleet-seg-ok", style: `width:${(gOk / gTot) * 100}%` }) : null,
              gSnap ? h("span", { class: "vi-fleet-seg-snap", style: `width:${(gSnap / gTot) * 100}%` }) : null,
              gErr ? h("span", { class: "vi-fleet-seg-err", style: `width:${(gErr / gTot) * 100}%` }) : null,
            ]),
            h("span", { class: "vi-group-mini-meta" }, `${gOk} ok`),
          ];
        })()),
      ]),
      list,
      group.items.length > visible.length
        ? h(
            "button",
            {
              type: "button",
              class: "text-btn",
              onClick: (event) => {
                event.preventDefault();
                state.feedShown[group.id] = limit + 18;
                state.focusSourceSearch = true;
                render();
              },
            },
            `Show more · ${group.items.length - visible.length} left`,
          )
        : null,
    ]);
    wrap.append(details);
  }
  if (state.focusSourceSearch) {
    queueMicrotask(() => {
      const field = document.querySelector("#source-search");
      if (!field) return;
      const pos = field.value.length;
      field.focus();
      field.setSelectionRange(pos, pos);
      state.focusSourceSearch = false;
    });
  }
  return wrap;
}

function ensureBulkLive(force = false) {
  if (state.bulkLiveLoading) return;
  if (!force && state.bulkLive?.desks?.length) return;
  refreshBulkLive();
}

async function refreshBulkLive() {
  if (state.bulkLiveLoading) return;
  state.bulkLiveLoading = true;
  state.bulkLiveError = null;
  scheduleRender();
  try {
    const digest = digestNow();
    const bulkMod = await loadBulkLiveMod();
    state.bulkLive = await bulkMod.loadAllBulkDesks(digest, state.signals);
  } catch (error) {
    state.bulkLiveError = error.message || String(error);
  } finally {
    state.bulkLiveLoading = false;
    scheduleRender();
  }
}

function renderBulk() {
  const wrap = h("div", { class: "view" });
  const digest = digestNow();
  const ctx = state.bulkLive?.ctx || (_bulkLiveMod ? _bulkLiveMod.extractBulkContext(digest, state.signals) : { query: "Loading bulk context…", places: [], topics: [], terms: [], entities: [], countries: [], tickers: [], quakes: [], topTerms: [] });
  const desks = state.bulkLive?.desks || [];

  wrap.append(
    h("div", { class: "view-head" }, [
      h("h1", {}, "Deep archives · now"),
      h("p", {}, "Not a warehouse inventory. Each desk queries the live edge of a bulk corpus against this 15-minute window — what to read, file, or check next."),
    ]),
  );

  wrap.append(
    h("section", { class: "bulk-hero bulk-now-hero" }, [
      h("p", { class: "kicker" }, "Query context from Digest"),
      h("p", { class: "bulk-query" }, ctx.query || "—"),
      h("p", { class: "muted" }, [
        ctx.places.length ? `Places: ${ctx.places.join(", ")} · ` : "",
        ctx.topics.length ? `Topics: ${ctx.topics.slice(0, 6).join(", ")} · ` : "",
        ctx.window ? `GDELT ${ctx.window}` : "Waiting on GDELT window",
      ]),
      h("div", { class: "bulk-toolbar" }, [
        h(
          "button",
          {
            type: "button",
            disabled: state.bulkLiveLoading ? "disabled" : null,
            onClick: () => refreshBulkLive(),
          },
          state.bulkLiveLoading ? "Querying corpora…" : "Refresh live slices",
        ),
        state.bulkLive?.fetchedAt
          ? h("span", { class: "muted" }, `Fetched ${state.bulkLive.fetchedAt.slice(0, 19).replace("T", " ")}Z`)
          : h("span", { class: "muted" }, "Open this tab to pull live hits"),
      ]),
      state.bulkLiveError ? h("p", { class: "danger" }, state.bulkLiveError) : null,
    ]),
  );

  if (!desks.length && state.bulkLiveLoading) {
    wrap.append(h("p", { class: "muted" }, "Pulling OpenAlex, Crossref, Wikipedia attention, SEC filings, GDELT, and the rest against this window…"));
  }

  const bulkSearchInput = h("input", {
    type: "search",
    class: "v3-top100-search",
    placeholder: "Filter live archive hits across all research desks…",
    value: state.bulkQuery || "",
    "aria-label": "Filter Deep now archive hits",
    onInput: (e) => {
      state.bulkQuery = e.target.value;
      render();
      const inp = document.querySelector(".v3-bulk-search-live");
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    },
  });
  bulkSearchInput.classList.add("v3-bulk-search-live");
  const totalBulkHits = desks.reduce((s, d) => s + (d.hits?.length || 0), 0);
  wrap.append(
    h("div", { class: "v3-bulk-controls" }, [
      bulkSearchInput,
      renderRankingBar({
        count: totalBulkHits,
        total: totalBulkHits,
        tier: state.bulkRankTier,
        onTier: (t) => { state.bulkRankTier = t; render(); },
        sort: state.bulkRankSort,
        sortOptions: [
          ["rank", "Sort: Archive Signal Rank"],
          ["title", "Sort: Title A–Z"],
        ],
        onSort: (s) => { state.bulkRankSort = s; render(); },
      }),
    ]),
  );
  const bq = (state.bulkQuery || "").trim().toLowerCase();
  const grid = h("div", { class: "bulk-now-grid" });
  for (const desk of desks) {
    const list = h("ul", { class: "bulk-hits" });
    if (!desk.hits?.length) {
      list.append(h("li", { class: "muted" }, desk.error ? `No live hits (${desk.error})` : "No live hits yet — refresh or wait for seed signals."));
    } else {
      const rankedHits = desk.hits
        .map((row) => ({ ...row, _rank: rankSignal({ title: row.title, source: desk.name, url: row.url, summary: row.why, timestamp: row.timestamp || row.ts || row.publishedAt || row.date || desk.fetchedAt || state.bulkLive?.fetchedAt || state.seedGeneratedAt || null }) }))
        .filter((row) => (!bq || `${row.title} ${row.why || ""} ${row.meta || ""}`.toLowerCase().includes(bq)) && matchesTierFilter(row._rank.score, state.bulkRankTier));
      if (state.bulkRankSort === "title") rankedHits.sort((a, b) => String(a.title || "").localeCompare(String(b.title || "")));
      else rankedHits.sort((a, b) => b._rank.score - a._rank.score);
      for (const row of rankedHits.slice(0, 7)) {
        list.append(
          h("li", {}, [
            renderRankBadge(row._rank),
            h("a", { href: row.url || "#", target: "_blank", rel: "noreferrer" }, row.title),
            row.why ? h("span", {}, row.why) : null,
            row.meta ? h("small", { class: "muted" }, row.meta) : null,
          ]),
        );
      }
    }
    grid.append(
      h("article", { class: "bulk-now" }, [
        h("header", {}, [
          h("p", { class: "kicker" }, desk.cadence),
          h("h2", {}, desk.name),
          h("p", { class: "bulk-action" }, desk.action),
        ]),
        list,
        h("footer", { class: "bulk-now-foot" }, [
          h("a", { href: desk.endpoint, target: "_blank", rel: "noreferrer" }, "Open live endpoint"),
          desk.error ? h("span", { class: "danger" }, desk.error) : null,
        ]),
      ]),
    );
  }
  wrap.append(grid);
  return wrap;
}

function renderAgent() {
  if (_agentHubMod) return _agentHubMod.renderAgentHub(agentRuntimeState);
  const host = h("div", { class: "view" }, [h("p", { class: "empty" }, "Loading Agent Hub…")]);
  loadAgentHubMod().then(() => { if (state.view === "agent") render(); }).catch(() => {});
  return host;
}

async function copyText(text, message) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = h("textarea", { class: "offscreen" }, text);
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
  const status = document.querySelector("#copy-status");
  if (status) status.textContent = message;
  emitEvent(message || "Copied to clipboard", { tone: "synced", durationMs: 2800 });
}

function openDetail(id) {
  const signal = state.signals.find((item) => item.id === id);
  if (!signal) return;
  openSignalInInspector(signal, inspectorCtx());
}
function formatMetric(key, value) {
  if (typeof value === "number" && /usd|price|tvl|debt|market_cap|amount/i.test(key)) return fmtUsd(value);
  if (typeof value === "number" && /pct|change/i.test(key)) return `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
  if (typeof value === "number") return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return String(value);
}

function bindShell() {
  document.querySelectorAll("[data-view]").forEach((button) => {
    button.addEventListener("click", () => {
      state.view = button.dataset.view;
      if (state.view !== "explore") {
        state.query = "";
        input.value = "";
        syncSearchFormUi();
        clearSearchQueryParam();
      }
      location.hash = state.view;
      window.scrollTo({ top: 0, behavior: "instant" });
      announceViewSwitch(state.view);
      render();
    });
  });
  const form = document.querySelector("#search-form");
  const input = document.querySelector("#search");
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    state.query = input.value;
    const stayOnGrants = state.view === "explore" && state.exploreDesk === GRANTS_DESK_ID;
    state.view = "explore";
    if (!stayOnGrants && !discoveryDesk()) location.hash = "explore";
    state.pageSize = 100;
    render();
  });
  const syncSearchClass = () => {
    form.classList.toggle("has-value", Boolean(input.value));
  };
  let searchTimer = 0;
  const onSearchInput = () => {
    state.query = input.value;
    syncSearchClass();
    if (state.view !== "explore") {
      if (!input.value.trim()) return;
      state.view = "explore";
      location.hash = "explore";
    }
    state.pageSize = 100;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => render(), 140);
  };
  input.addEventListener("input", onSearchInput);
  input.addEventListener("search", onSearchInput);
  syncSearchClass();
  document.querySelector("#refresh").addEventListener("click", () => refreshAll());
  const cmdkTrigger = document.querySelector("#cmdk-trigger");
  if (cmdkTrigger) cmdkTrigger.addEventListener("click", () => openCommandPalette(input.value || ""));
  initCommandPalette(() => {
    const book = analyze(state.signals);
    return {
      signals: state.signals,
      adapters: ADAPTERS,
      alerts: state.seedDigest?.alerts || digestNow().alerts || [],
      clusters: book.clusters || state.seedDigest?.analysis?.clusters || [],
      goView: (view, worldMode) => {
        state.view = view;
        if (worldMode) setWorldMode(worldMode);
        location.hash = view;
        render();
      },
      goFeed: (name) => {
        state.view = "sources";
        state.sourceQuery = name;
        location.hash = "sources";
        render();
      },
      searchExplore: (q) => {
        if (state.exploreDesk === GRANTS_DESK_ID) state.exploreDesk = "all";
        state.query = q;
        input.value = q;
        state.view = "explore";
        location.hash = "explore";
        state.pageSize = 100;
        render();
      },
      inspectSignal: (sig) => openSignalInInspector(sig, inspectorCtx()),
      inspectAlert: (alert) => openInspector({ title: alert.title, category: "Active Hazard", kind: alert.kind, tone: "danger", url: alert.url, metrics: { kind: alert.kind, severity: alert.severity ?? "Active" }, raw: alert }, inspectorCtx()),
      inspectCluster: (c) => openInspector({ title: c.label, category: "Narrative Cluster", badge: `${c.count} sources`, kind: c.channel || "Cluster", tone: "info", summary: `Repeated across ${c.count} outlets.`, metrics: { outlets: c.count, channel: c.channel || "—", books: c.books || "—" }, raw: c }, inspectorCtx()),
      toggleTheme: () => document.querySelector("#theme")?.click(),
      refreshAll: () => refreshAll(),
      openGrants: openGrantsDesk,
    };
  });
  const themeButton = document.querySelector("#theme");
  const syncThemeUi = (theme) => {
    const isLight = theme === "light";
    themeButton.textContent = isLight ? "Dark" : "Light";
    themeButton.setAttribute("aria-pressed", isLight ? "true" : "false");
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", isLight ? "#f3eee3" : "#0c100b");
  };
  themeButton.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    localStorage.setItem(LS_THEME, next);
    syncThemeUi(next);
  });
  syncThemeUi(document.documentElement.dataset.theme === "light" ? "light" : "dark");
  window.addEventListener("resize", () => syncAppbarHeight(), { passive: true });
  syncAppbarHeight();
  const backToTop = document.querySelector("#back-to-top");
  if (backToTop) {
    const updateBackToTop = () => {
      backToTop.hidden = window.scrollY < Math.max(600, window.innerHeight * 1.4);
    };
    window.addEventListener("scroll", updateBackToTop, { passive: true });
    backToTop.addEventListener("click", () => {
      const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
      window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
    });
    updateBackToTop();
  }
  window.addEventListener("hashchange", () => {
    if (/^#signal[\/=\:]/i.test(location.hash)) {
      handleDeepLinkIfPresent(state.signals, inspectorCtx());
      return;
    }
    if (isGrantsHash()) {
      state.view = "explore";
      state.exploreDesk = GRANTS_DESK_ID;
      render();
      return;
    }
    if (discoveryDesk() || location.hash === "#explore") {
      state.view = "explore";
      if (state.exploreDesk === GRANTS_DESK_ID) state.exploreDesk = "all";
      state.pageSize = 100;
      render();
      return;
    }
    const rawNext = location.hash.replace(/^#/, "").split("&")[0];
    const next = rawNext || "digest";
    if (VIEWS.some(([id]) => id === next) && next !== state.view) {
      state.view = next;
      render();
    } else if (next === "radio") {
      loadRadioMap().then((m) => m.applyHashParams(false)).catch(() => {});
    } else if (next === "combat-lab") {
      openCombatLabLazy();
    }
  });
  document.addEventListener("keydown", (event) => {
    const tag = document.activeElement?.tagName;
    if (event.key === "/" && tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
      event.preventDefault();
      openCommandPalette("");
    }
    if (event.key === "Escape") {
      if (isShareStudioOpen()) {
        closeShareStudio();
        return;
      }
      if (isArticleSpotlightOpen()) {
        closeArticleSpotlight();
        return;
      }
      if (isCombatLabOpenLazy()) {
        closeCombatLabLazy();
        return;
      }
      if (isMarketCorrelationModalOpen()) {
        closeMarketCorrelationModal();
        return;
      }
      if (isCommandPaletteOpen()) {
        closeCommandPalette();
        return;
      }
      if (isInspectorOpen()) {
        closeInspector();
        return;
      }
      const detail = document.querySelector("#detail");
      if (detail?.open) {
        detail.close();
        return;
      }
      if (document.activeElement === input) {
        if (input.value) {
          input.value = "";
          state.query = "";
          syncSearchClass();
          clearSearchQueryParam();
          if (state.view === "explore") render();
        } else {
          input.blur();
        }
      }
    }
  });
  document.querySelector("#detail").addEventListener("click", (event) => {
    if (event.target.id === "detail") event.currentTarget.close();
  });
}

if (location.hash.replace(/^#/, "").split("&")[0] === "combat-lab") {
  setTimeout(() => openCombatLabLazy(), 150);
}

// Canonicalize short signal query links only after the document has a stable
// base URL. Keep the query route if history or base setup is unavailable.
function restoreFriendlySignalPath() {
  try {
    const url = new URL(location.href);
    const base = new URL(document.baseURI);
    const sid = url.searchParams.get("s");
    if (!sid || !/^[0-9a-f]{12}$/i.test(sid)) return;
    if (base.origin !== url.origin || !base.pathname.endsWith("/")) return;
    if (url.pathname !== base.pathname && url.pathname !== base.pathname + "index.html") return;
    // Keep the short query until share-studio supports path-based resolution.
    url.pathname = base.pathname + encodePointer(sid);
    history.replaceState(history.state, "", url.pathname + url.search + url.hash);
  } catch {
    // The existing query route remains usable.
  }
}

restoreFriendlySignalPath();

boot().catch((error) => {
  main().replaceChildren(h("p", { class: "empty" }, `Mushroom failed to start: ${error.message}`));
});

