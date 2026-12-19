/**
 * Mushroom Global Radio Map — 100% Stateless Live Listening & Broadcast Map
 * - Single persistent <audio> mounted on document.body (uninterrupted across all tabs)
 * - Persistent cross-page floating mini-player with Skip, Prev, Teleport & Genre switcher
 * - Reuses Mushroom's native world-atlas SVG geometry (atlas-map.js)
 * - Instant verified seed dataset (data/radio-stations.json) + on-demand Radio Browser API mirrors
 */

import { loadAtlas, landPaths, projectPoint } from "./atlas-map.js";
import { emitEvent, triggerRecalc } from "./live-motion.js";
import { mountRadioGlobeScene } from "./three-visuals.js";
import { RADIO_PLAYBACK_STATE, RADIO_PLAYBACK_TRANSITIONS, RESOURCE_STATE, RESOURCE_TRANSITIONS, transitionState } from "./state-machines.js";

const SEED_URL = "./data/radio-stations.json";
const RB_MIRRORS = [
  "https://de1.api.radio-browser.info",
  "https://fi1.api.radio-browser.info",
  "https://at1.api.radio-browser.info",
  "https://nl1.api.radio-browser.info",
];

export const RADIO_GENRES = [
  { id: "All", label: "All", slug: "all", apiTag: "" },
  { id: "News & Talk", label: "News & Talk", slug: "news-talk", apiTag: "news" },
  { id: "Electronic & House", label: "Electronic & House", slug: "electronic-house", apiTag: "house" },
  { id: "Techno & Club", label: "Techno & Club", slug: "techno-club", apiTag: "techno" },
  { id: "Ambient & Drone", label: "Ambient & Drone", slug: "ambient-drone", apiTag: "ambient" },
  { id: "Lo-Fi & Chill", label: "Lo-Fi & Chill", slug: "lofi-chill", apiTag: "lofi" },
  { id: "Synthwave & Retro", label: "Synthwave & Retro", slug: "synthwave-retro", apiTag: "synthwave" },
  { id: "Jazz & Nu-Jazz", label: "Jazz & Nu-Jazz", slug: "jazz-nujazz", apiTag: "jazz" },
  { id: "Classical", label: "Classical", slug: "classical", apiTag: "classical" },
  { id: "Rock & Alt", label: "Rock & Alt", slug: "rock-alt", apiTag: "rock" },
  { id: "Indie", label: "Indie", slug: "indie", apiTag: "indie" },
  { id: "Hip-Hop & Rap", label: "Hip-Hop & Rap", slug: "hiphop-rap", apiTag: "hiphop" },
  { id: "Funk & Soul", label: "Funk & Soul", slug: "funk-soul", apiTag: "funk" },
  { id: "Reggae & Dub", label: "Reggae & Dub", slug: "reggae-dub", apiTag: "reggae" },
  { id: "World & Folk", label: "World & Folk", slug: "world-folk", apiTag: "world" },
  { id: "Latin & Bossa", label: "Latin & Bossa", slug: "latin-bossa", apiTag: "latin" },
  { id: "Afrobeat", label: "Afrobeat", slug: "afrobeat", apiTag: "afrobeat" },
  { id: "Blues", label: "Blues", slug: "blues", apiTag: "blues" },
  { id: "Metal & Punk", label: "Metal & Punk", slug: "metal-punk", apiTag: "metal" },
  { id: "Decades (80s/90s)", label: "Decades (80s/90s)", slug: "decades", apiTag: "80s" },
];

const REGIONS = ["All", "Americas", "Europe", "Asia-Pacific", "Africa & ME"];

const MAP_W = 1000;
const MAP_H = 500;
const SVG_NS = "http://www.w3.org/2000/svg";

const radioState = {
  seedStatus: RESOURCE_STATE.IDLE,
  seedError: "",
  stations: [],
  stationMap: new Map(),
  activeStation: null,
  playState: RADIO_PLAYBACK_STATE.IDLE,
  errorMsg: "",
  volume: 0.8,
  muted: false,
  genre: "All",
  region: "All",
  search: "",
  liveSearchStatus: RESOURCE_STATE.IDLE,
  liveNote: "",
  selectedClusterKey: null,
  selectedClusterStations: [],
  selectedClusterLabel: "",
  genreDrawerOpen: false,
  zoom: 1,
  panX: 0,
  panY: 0,
  currentView: "digest",
  mapMode: "globe",
  atlasPaths: null,
  atlasCountries: null,
  atlasStatus: RESOURCE_STATE.IDLE,
  globeCtrl: null,
  hostEl: null,
  vizRaf: 0,
  vizPhase: 0,
  vizBars: new Float32Array(42),
  vizPeaks: new Float32Array(42),
  stallTimer: 0,
  onNavigateRadio: null,
  shareCopiedAt: 0,
};

function transitionResourceStatus(currentStatus, event) {
  const transition = transitionState(currentStatus, event, RESOURCE_TRANSITIONS);
  return transition.accepted ? transition.state : currentStatus;
}

function isResourceLoading(status) {
  return status === RESOURCE_STATE.LOADING;
}

function transitionRadioPlayback(event) {
  const transition = transitionState(radioState.playState, event, RADIO_PLAYBACK_TRANSITIONS);
  if (!transition.accepted) return false;
  radioState.playState = transition.state;
  return true;
}

let globalAudio = null;
let audioAnalyser = null;
let audioFreqBins = null;

function getRadioAudioEnergy() {
  if (!audioAnalyser || !audioFreqBins || radioState.playState !== "playing") return 0;
  try {
    audioAnalyser.getByteFrequencyData(audioFreqBins);
    let sum = 0;
    const len = Math.min(24, audioFreqBins.length);
    for (let i = 0; i < len; i++) sum += audioFreqBins[i];
    return sum / (len * 255);
  } catch {
    return 0;
  }
}
let miniPlayerEl = null;
let keyboardBound = false;

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "dataset") Object.assign(node.dataset, v);
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v === true) node.setAttribute(k, "");
    else node.setAttribute(k, String(v));
  }
  const list = Array.isArray(children) ? children : [children];
  for (const c of list) {
    if (c == null || c === false) continue;
    node.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return node;
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v != null) node.setAttribute(k, String(v));
  }
  return node;
}


function iconSvg(name) {
  const paths = {
    prev: "M6 6h2v12H6V6zm3.5 6l8.5 6V6l-8.5 6z",
    next: "M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z",
    play: "M8 5v14l11-7-11-7z",
    pause: "M6 5h4v14H6V5zm8 0h4v14h-4V5z",
    vol: "M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z",
    mute: "M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.796 8.796 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z",
    teleport: "M10.59 9.17L5.41 4 4 5.41l5.17 5.17 1.42-1.41zM14.5 4l2.04 2.04L4 18.59 5.41 20 17.96 7.46 20 9.5V4h-5.5zm.33 9.41l-1.41 1.41 3.13 3.13L14.5 20H20v-5.5l-2.04 2.04-3.13-3.13z",
  };
  const svg = svgEl("svg", { viewBox: "0 0 24 24", width: "16", height: "16", fill: "currentColor", "aria-hidden": "true", class: "rm-svg-icon" });
  svg.append(svgEl("path", { d: paths[name] || paths.play }));
  return svg;
}

function formatCoord(lat, lon) {
  const la = Math.abs(Number(lat) || 0).toFixed(2) + (Number(lat) >= 0 ? "°N" : "°S");
  const lo = Math.abs(Number(lon) || 0).toFixed(2) + (Number(lon) >= 0 ? "°E" : "°W");
  return `${la} · ${lo}`;
}

function stationLocation(st) {
  if (!st) return "";
  const city = (st.city || "").trim();
  const country = (st.country || st.cc || "").trim();
  if (city && country && city.toLowerCase() !== country.toLowerCase()) return `${city}, ${country}`;
  return country || city || "Global";
}

function ensureGlobalAudio() {
  if (globalAudio && document.body.contains(globalAudio)) return globalAudio;
  let existing = document.getElementById("rm-global-audio");
  if (!existing) {
    existing = document.createElement("audio");
    existing.id = "rm-global-audio";
    existing.preload = "none";
    existing.setAttribute("playsinline", "");
    existing.hidden = true;
    document.body.appendChild(existing);
  }
  globalAudio = existing;
  globalAudio.volume = radioState.volume;
  globalAudio.muted = radioState.muted;

  globalAudio.addEventListener("loadstart", () => {
    if (!radioState.activeStation) return;
    transitionRadioPlayback("CONNECT");
    radioState.errorMsg = "";
    armStallTimer();
    syncPlayerUI();
  });

  globalAudio.addEventListener("playing", () => {
    clearStallTimer();
    transitionRadioPlayback("PLAY");
    radioState.errorMsg = "";
    updateMediaSession();
    syncPlayerUI();
  });

  globalAudio.addEventListener("pause", () => {
    clearStallTimer();
    if (radioState.playState !== "error" && radioState.activeStation) {
      transitionRadioPlayback("PAUSE");
    }
    updateMediaSession();
    syncPlayerUI();
  });

  globalAudio.addEventListener("waiting", () => {
    if (radioState.activeStation && !globalAudio.paused) {
      transitionRadioPlayback("CONNECT");
      armStallTimer();
      syncPlayerUI();
    }
  });

  globalAudio.addEventListener("error", () => {
    clearStallTimer();
    if (!radioState.activeStation) return;
    transitionRadioPlayback("FAIL");
    radioState.errorMsg = "Stream blocked or offline";
    syncPlayerUI();
  });

  return globalAudio;
}

function clearStallTimer() {
  if (radioState.stallTimer) {
    clearTimeout(radioState.stallTimer);
    radioState.stallTimer = 0;
  }
}

function armStallTimer() {
  clearStallTimer();
  radioState.stallTimer = window.setTimeout(() => {
    if (radioState.playState === "connecting" && radioState.activeStation) {
      transitionRadioPlayback("FAIL");
      radioState.errorMsg = "Stream timed out";
      syncPlayerUI();
    }
  }, 12000);
}

function updateMediaSession() {
  if (!("mediaSession" in navigator) || !radioState.activeStation) return;
  const st = radioState.activeStation;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: st.name,
      artist: stationLocation(st),
      album: `Mushroom Global Radio · ${st.genre}`,
    });
    navigator.mediaSession.playbackState = radioState.playState === "playing" ? "playing" : "paused";
    navigator.mediaSession.setActionHandler("play", () => togglePlayPause(true));
    navigator.mediaSession.setActionHandler("pause", () => togglePlayPause(false));
    navigator.mediaSession.setActionHandler("previoustrack", () => skipStation(-1));
    navigator.mediaSession.setActionHandler("nexttrack", () => skipStation(1));
    navigator.mediaSession.setActionHandler("stop", () => stopPlayback());
  } catch {}
}

function mergeStations(list, prepend = false) {
  const added = [];
  for (const st of list) {
    if (!st || !st.id || !st.url || !st.url.startsWith("https://")) continue;
    if (radioState.stationMap.has(st.id)) continue;
    radioState.stationMap.set(st.id, st);
    added.push(st);
  }
  if (added.length) {
    radioState.stations = prepend ? [...added, ...radioState.stations] : [...radioState.stations, ...added];
  }
  return added.length;
}

export async function ensureRadioSeed() {
  if (radioState.seedStatus === RESOURCE_STATE.READY || isResourceLoading(radioState.seedStatus)) return;
  radioState.seedStatus = transitionResourceStatus(radioState.seedStatus, "START");
  try {
    const res = await fetch(SEED_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const list = Array.isArray(data.stations) ? data.stations : [];
    mergeStations(list);
    radioState.seedError = "";
    applyHashParams(false);
    if (!radioState.activeStation && radioState.stations.length) {
      // Pre-select a featured station without auto-blasting audio until user clicks Play or Teleport
      radioState.activeStation = radioState.stations[0];
    }
    radioState.seedStatus = transitionResourceStatus(radioState.seedStatus, "READY");
  } catch (err) {
    radioState.seedError = `Could not load radio seed (${err.message})`;
    radioState.seedStatus = transitionResourceStatus(radioState.seedStatus, "FAIL");
  } finally {
    renderRadioHost();
    syncMiniPlayer();
  }
}

async function ensureAtlas() {
  if (radioState.atlasStatus === RESOURCE_STATE.READY || isResourceLoading(radioState.atlasStatus)) return;
  radioState.atlasStatus = transitionResourceStatus(radioState.atlasStatus, "START");
  try {
    const countries = await loadAtlas();
    radioState.atlasCountries = countries;
    radioState.atlasPaths = landPaths(countries, MAP_W, MAP_H);
    radioState.atlasStatus = transitionResourceStatus(radioState.atlasStatus, "READY");
  } catch {
    radioState.atlasPaths = [];
    radioState.atlasStatus = transitionResourceStatus(radioState.atlasStatus, "DEGRADED");
  } finally {
    renderMapSvg();
  }
}

export function getFilteredStations() {
  const q = radioState.search.trim().toLowerCase();
  return radioState.stations.filter((st) => {
    if (radioState.genre !== "All" && st.genre !== radioState.genre) return false;
    if (radioState.region !== "All" && st.region !== radioState.region) return false;
    if (q) {
      const hay = `${st.name} ${st.country} ${st.cc} ${st.city} ${st.genre} ${(st.tags || []).join(" ")}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function getGenreCounts() {
  const q = radioState.search.trim().toLowerCase();
  const counts = { All: 0 };
  for (const g of RADIO_GENRES) counts[g.id] = 0;
  for (const st of radioState.stations) {
    if (radioState.region !== "All" && st.region !== radioState.region) continue;
    if (q) {
      const hay = `${st.name} ${st.country} ${st.cc} ${st.city} ${st.genre} ${(st.tags || []).join(" ")}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    counts.All += 1;
    if (counts[st.genre] != null) counts[st.genre] += 1;
  }
  return counts;
}

export function tuneStation(st, autoplay = true) {
  if (!st) return;
  const audio = ensureGlobalAudio();
  const isSame = radioState.activeStation?.id === st.id;
  radioState.activeStation = st;
  radioState.errorMsg = "";

  if (!isSame || !audio.src || audio.src !== st.url) {
    audio.src = st.url;
  }
  if (autoplay) {
    transitionRadioPlayback("CONNECT");
    armStallTimer();
    const p = audio.play();
    if (p && typeof p.catch === "function") {
      p.catch(() => {
        // Browser autoplay policy or stream block; keep station selected and show paused/ready
        clearStallTimer();
        if (radioState.playState === "connecting") {
          transitionRadioPlayback("PAUSE");
          syncPlayerUI();
        }
      });
    }
  } else {
    transitionRadioPlayback("PAUSE");
  }

  updateHashIfOnRadio();
  updateMediaSession();
  syncPlayerUI();
  renderMapSvg();
  renderStationList();
  emitEvent(`Radio · ${st.name}`, { tone: "radio", meta: st.city || st.country || st.genre || "tuned", durationMs: 5000 });
}

export function togglePlayPause(forcePlay) {
  const audio = ensureGlobalAudio();
  if (!radioState.activeStation) {
    const list = getFilteredStations();
    if (!list.length) return;
    tuneStation(list[0], true);
    return;
  }
  const shouldPlay = typeof forcePlay === "boolean" ? forcePlay : audio.paused || radioState.playState === "error";
  if (shouldPlay) {
    if (!audio.src || audio.src !== radioState.activeStation.url || radioState.playState === "error") {
      audio.src = radioState.activeStation.url;
    }
    transitionRadioPlayback("CONNECT");
    radioState.errorMsg = "";
    armStallTimer();
    syncPlayerUI();
    const p = audio.play();
    if (p && typeof p.catch === "function") {
      p.catch(() => {
        clearStallTimer();
        transitionRadioPlayback("FAIL");
        radioState.errorMsg = "Playback blocked or offline";
        syncPlayerUI();
      });
    }
  } else {
    audio.pause();
    transitionRadioPlayback("PAUSE");
    syncPlayerUI();
  }
}

export function stopPlayback() {
  clearStallTimer();
  if (globalAudio) {
    globalAudio.pause();
    globalAudio.removeAttribute("src");
    globalAudio.load();
  }
  radioState.activeStation = null;
  transitionRadioPlayback("STOP");
  radioState.errorMsg = "";
  syncPlayerUI();
  renderMapSvg();
  renderStationList();
}

export function skipStation(delta = 1) {
  let list = getFilteredStations();
  if (!list.length) list = radioState.stations;
  if (!list.length) return;
  const curId = radioState.activeStation?.id;
  const idx = list.findIndex((s) => s.id === curId);
  const nextIdx = idx < 0 ? 0 : (idx + delta + list.length) % list.length;
  const next = list[nextIdx];
  radioState.selectedClusterKey = null;
  tuneStation(next, true);
}

export function teleportStation() {
  let list = getFilteredStations();
  if (!list.length) list = radioState.stations;
  if (!list.length) return;
  const cur = radioState.activeStation;
  let pool = list.filter((s) => s.id !== cur?.id);
  const diffCountry = pool.filter((s) => s.cc !== cur?.cc);
  if (diffCountry.length >= 3) pool = diffCountry;
  if (!pool.length) pool = list;
  const pick = pool[Math.floor(Math.random() * pool.length)];
  radioState.selectedClusterKey = null;
  tuneStation(pick, true);
}

export function setGenreFilter(genreId, autoTuneIfPlaying = false) {
  if (!RADIO_GENRES.some((g) => g.id === genreId)) genreId = "All";
  radioState.genre = genreId;
  radioState.selectedClusterKey = null;
  updateHashIfOnRadio();
  if (autoTuneIfPlaying) {
    const list = getFilteredStations();
    if (list.length && (!radioState.activeStation || (genreId !== "All" && radioState.activeStation.genre !== genreId))) {
      const wasPlaying = radioState.playState === "playing" || radioState.playState === "connecting";
      tuneStation(list[0], wasPlaying);
    }
  }
  renderRadioHost();
  syncMiniPlayer();
  const count = getFilteredStations().length;
  triggerRecalc({ label: `Radio · ${genreId}`, count, unit: "stations", durationMs: 2, settleSelector: ".rm-station-row" });
}

function inferRegionFromCoords(cc, lat, lon) {
  const eu = new Set(["GB","FR","DE","NL","ES","IT","SE","NO","DK","FI","CH","AT","BE","IE","PT","PL","CZ","GR","HU","RO","UA","IS","HR","BG","SK","SI","RS","LT","LV","EE","LU","RU"]);
  const am = new Set(["US","CA","MX","BR","AR","CO","CL","PE","UY","EC","VE","CR","PA","CU","JM","DO","PR"]);
  const af = new Set(["ZA","NG","KE","EG","MA","GH","SN","TZ","UG","ET","TN","DZ","AE","IL","TR","LB","JO","SA","QA","KW","OM","CY","MU"]);
  if (am.has(cc)) return "Americas";
  if (eu.has(cc)) return "Europe";
  if (af.has(cc)) return "Africa & ME";
  if (lon < -30) return "Americas";
  if (lon >= -30 && lon <= 60 && lat >= 35) return "Europe";
  if (lon >= -30 && lon <= 65 && lat < 35) return "Africa & ME";
  return "Asia-Pacific";
}

function classifyGenreClient(tagsStr, name) {
  const s = `${tagsStr} ${name}`.toLowerCase();
  if (/\b(synthwave|retrowave|vaporwave|outrun)\b/.test(s)) return "Synthwave & Retro";
  if (/\b(afrobeat|afropop|amapiano|african)\b/.test(s)) return "Afrobeat";
  if (/\b(reggae|dub|dancehall|ska)\b/.test(s)) return "Reggae & Dub";
  if (/\b(bossa|salsa|cumbia|samba|mpb|latin|tango)\b/.test(s)) return "Latin & Bossa";
  if (/\b(lofi|lo-fi|chillhop|chillout|chill|downtempo)\b/.test(s)) return "Lo-Fi & Chill";
  if (/\b(ambient|drone|meditation|sleep|soundscape)\b/.test(s)) return "Ambient & Drone";
  if (/\b(techno|minimal|rave|club|trance|dnb|drum and bass)\b/.test(s)) return "Techno & Club";
  if (/\b(house|electronic|edm|dance|electro|disco)\b/.test(s)) return "Electronic & House";
  if (/\b(metal|punk|hardcore|grunge)\b/.test(s)) return "Metal & Punk";
  if (/\b(blues)\b/.test(s)) return "Blues";
  if (/\b(funk|soul|motown|r&b|rnb)\b/.test(s)) return "Funk & Soul";
  if (/\b(hiphop|hip-hop|hip hop|rap|trap)\b/.test(s)) return "Hip-Hop & Rap";
  if (/\b(jazz|swing|bebop)\b/.test(s)) return "Jazz & Nu-Jazz";
  if (/\b(classical|symphony|opera|baroque|orchestra)\b/.test(s)) return "Classical";
  if (/\b(indie|shoegaze|britpop)\b/.test(s)) return "Indie";
  if (/\b(80s|90s|70s|oldies|retro|classic hits)\b/.test(s)) return "Decades (80s/90s)";
  if (/\b(news|talk|public radio|npr|bbc|info|politics|sport)\b/.test(s)) return "News & Talk";
  if (/\b(rock|alternative|classic rock)\b/.test(s)) return "Rock & Alt";
  return "World & Folk";
}

export async function runLiveWorldwideSearch(overrideTag = "") {
  if (isResourceLoading(radioState.liveSearchStatus)) return;
  radioState.liveSearchStatus = transitionResourceStatus(radioState.liveSearchStatus, "START");
  const q = radioState.search.trim();
  const genreObj = RADIO_GENRES.find((g) => g.id === radioState.genre);
  const tag = overrideTag || (!q && genreObj?.apiTag ? genreObj.apiTag : "");
  let terminalEvent = "DEGRADED";
  try {
    radioState.liveNote = q ? `Querying worldwide mirrors for "${q}"…` : tag ? `Fetching more ${radioState.genre} streams…` : "Querying worldwide Radio Browser mirrors…";
    renderRadioHost();
    const params = new URLSearchParams({
    has_geo_info: "true",
    hidebroken: "true",
    is_https: "true",
    order: "votes",
    reverse: "true",
    limit: "50",
  });
  if (q) params.set("name", q);
  if (tag) params.set("tag", tag);

  let raw = null;
  for (const mirror of RB_MIRRORS) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 7000);
      const res = await fetch(`${mirror}/json/stations/search?${params}`, { signal: ctrl.signal });
      clearTimeout(timer);
      if (res.ok) {
        raw = await res.json();
        break;
      }
    } catch {}
  }

  if (Array.isArray(raw)) {
    const validCodecs = new Set(["MP3", "AAC", "AAC+", "OGG", "OPUS"]);
    const mapped = [];
    for (const st of raw) {
      const url = String(st.url_resolved || st.url || "").trim();
      if (!url.startsWith("https://") || /\.(m3u8|m3u|pls)(\?|$)/i.test(url)) continue;
      const codec = String(st.codec || "").toUpperCase();
      if (!validCodecs.has(codec)) continue;
      const lat = Number(st.geo_lat);
      const lon = Number(st.geo_long);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || (Math.abs(lat) < 0.01 && Math.abs(lon) < 0.01)) continue;
      const cc = String(st.countrycode || "XX").toUpperCase();
      const name = String(st.name || "").trim();
      if (!name) continue;
      mapped.push({
        id: st.stationuuid,
        name: name.slice(0, 72),
        url,
        country: String(st.country || cc).replace(/^The /, ""),
        cc,
        city: String(st.state || "").trim().slice(0, 36),
        region: inferRegionFromCoords(cc, lat, lon),
        genre: overrideTag && radioState.genre !== "All" ? radioState.genre : classifyGenreClient(st.tags || "", name),
        tags: String(st.tags || "").split(",").map((t) => t.trim()).filter(Boolean).slice(0, 4),
        bitrate: Number(st.bitrate) || 128,
        codec,
        homepage: String(st.homepage || "").startsWith("http") ? st.homepage : "",
        votes: Number(st.votes) || 0,
        lat: Math.round(lat * 1000) / 1000,
        lon: Math.round(lon * 1000) / 1000,
      });
    }
    const added = mergeStations(mapped, true);
    radioState.liveNote = added > 0
      ? `Added ${added} live HTTPS stations to the map (${radioState.stations.length} total).`
      : `Worldwide mirrors checked — showing ${getFilteredStations().length} matching stations.`;
    terminalEvent = "READY";
  } else {
    radioState.liveNote = "Mirrors unreachable — showing verified local seed stations.";
  }

  } catch (error) {
    radioState.liveNote = error.message || "Worldwide station search failed.";
  } finally {
    radioState.liveSearchStatus = transitionResourceStatus(radioState.liveSearchStatus, terminalEvent);
    renderRadioHost();
    syncMiniPlayer();
  }
}

function updateHashIfOnRadio() {
  if (radioState.currentView !== "radio") return;
  const parts = ["radio"];
  if (radioState.activeStation?.id) parts.push(`station=${encodeURIComponent(radioState.activeStation.id)}`);
  if (radioState.genre && radioState.genre !== "All") {
    const g = RADIO_GENRES.find((x) => x.id === radioState.genre);
    if (g) parts.push(`genre=${encodeURIComponent(g.slug)}`);
  }
  const target = "#" + parts.join("&");
  if (location.hash !== target) {
    history.replaceState(null, "", target);
  }
}

export function applyHashParams(autoplay = false) {
  const raw = location.hash.replace(/^#/, "");
  if (!raw.startsWith("radio")) return;
  const parts = raw.split("&").slice(1);
  let stationId = "";
  let genreSlug = "";
  for (const p of parts) {
    const [k, v] = p.split("=");
    if (k === "station" && v) stationId = decodeURIComponent(v);
    if (k === "genre" && v) genreSlug = decodeURIComponent(v).toLowerCase();
  }
  if (genreSlug) {
    const g = RADIO_GENRES.find((x) => x.slug === genreSlug || x.id.toLowerCase() === genreSlug);
    if (g) radioState.genre = g.id;
  }
  if (stationId && radioState.stationMap.has(stationId)) {
    const st = radioState.stationMap.get(stationId);
    if (radioState.activeStation?.id !== st.id) {
      tuneStation(st, autoplay);
    }
  }
}

export function setRadioHostView(view, onNavigateRadio) {
  radioState.currentView = view;
  if (onNavigateRadio) radioState.onNavigateRadio = onNavigateRadio;
  if (view === "radio") {
    applyHashParams(false);
  }
  syncMiniPlayer();
}

function buildClusters(stations, zoom) {
  // Cluster radius in SVG map units shrinks smoothly as zoom increases
  const radius = Math.max(8, 28 / Math.pow(zoom, 0.85));
  const r2 = radius * radius;
  const clusters = [];

  for (const st of stations) {
    const pt = projectPoint(st.lat, st.lon, MAP_W, MAP_H);
    let matched = null;
    for (const c of clusters) {
      const dx = pt.x - c.x;
      const dy = pt.y - c.y;
      if (dx * dx + dy * dy <= r2) {
        matched = c;
        break;
      }
    }
    if (matched) {
      const n = matched.stations.length;
      matched.x = (matched.x * n + pt.x) / (n + 1);
      matched.y = (matched.y * n + pt.y) / (n + 1);
      matched.stations.push(st);
    } else {
      clusters.push({
        key: `${Math.round(pt.x / 4)}_${Math.round(pt.y / 4)}_${st.cc}`,
        x: pt.x,
        y: pt.y,
        stations: [st],
      });
    }
  }
  return clusters;
}

function clampPan() {
  const maxPanX = ((radioState.zoom - 1) * MAP_W) / (2 * radioState.zoom);
  const maxPanY = ((radioState.zoom - 1) * MAP_H) / (2 * radioState.zoom);
  radioState.panX = Math.max(-maxPanX, Math.min(maxPanX, radioState.panX));
  radioState.panY = Math.max(-maxPanY, Math.min(maxPanY, radioState.panY));
}

function setMapZoom(nextZoom) {
  radioState.zoom = Math.max(1, Math.min(6, Math.round(nextZoom * 100) / 100));
  if (radioState.zoom === 1) {
    radioState.panX = 0;
    radioState.panY = 0;
  } else {
    clampPan();
  }
  if (radioState.mapMode === "globe" && radioState.globeCtrl) radioState.globeCtrl.setZoom(radioState.zoom);
  renderMapSvg();
}

function syncRadioGlobe() {
  const host = radioState.hostEl;
  if (!host) return;
  const globeHost = host.querySelector("#rm-globe-host");
  const svgElNode = host.querySelector("#rm-map-svg");
  if (!globeHost || !svgElNode) return;

  const isGlobe = radioState.mapMode === "globe";
  globeHost.hidden = !isGlobe;
  svgElNode.style.display = isGlobe ? "none" : "block";

  if (!isGlobe) {
    if (radioState.globeCtrl) {
      radioState.globeCtrl.dispose();
      radioState.globeCtrl = null;
    }
    return;
  }

  const filtered = getFilteredStations();
  if (!radioState.globeCtrl || !globeHost.firstElementChild) {
    const tip = host.querySelector("#rm-map-tooltip");
    radioState.globeCtrl = mountRadioGlobeScene(globeHost, {
      stations: filtered,
      activeStation: radioState.activeStation,
      countries: radioState.atlasCountries || [],
      playState: radioState.playState,
      getAudioEnergy: getRadioAudioEnergy,
      onSelectStation: (st) => {
        if (st) tuneStation(st, true);
      },
      onHoverStation: (st, cx, cy) => {
        if (!tip) return;
        if (!st) {
          tip.hidden = true;
          return;
        }
        const rect = globeHost.getBoundingClientRect();
        tip.hidden = false;
        tip.style.left = Math.min(rect.width - 210, Math.max(10, cx - rect.left + 12)) + "px";
        tip.style.top = Math.max(10, cy - rect.top - 12) + "px";
        tip.textContent = st.name + " · " + (st.city ? st.city + ", " : "") + st.country + " (" + st.genre + ")";
      },
    });
  } else {
    radioState.globeCtrl.update({
      stations: filtered,
      activeStation: radioState.activeStation,
      countries: radioState.atlasCountries || [],
      playState: radioState.playState,
    });
  }
}

function renderMapSvg() {
  syncRadioGlobe();
  const svg = radioState.hostEl?.querySelector("#rm-map-svg");
  if (!svg) return;
  const zoomLabel = radioState.hostEl?.querySelector("#rm-zoom-readout");
  if (zoomLabel) zoomLabel.textContent = `${radioState.zoom.toFixed(1)}×`;

  svg.replaceChildren();

  const defs = svgEl("defs");
  const glow = svgEl("filter", { id: "rm-beacon-glow", x: "-60%", y: "-60%", width: "220%", height: "220%" });
  const blur = svgEl("feGaussianBlur", { stdDeviation: "2.4", result: "coloredBlur" });
  const merge = svgEl("feMerge");
  merge.append(svgEl("feMergeNode", { in: "coloredBlur" }), svgEl("feMergeNode", { in: "SourceGraphic" }));
  glow.append(blur, merge);
  defs.append(glow);
  svg.append(defs);

  // Viewport transform group
  const cx = MAP_W / 2;
  const cy = MAP_H / 2;
  const tx = cx + radioState.panX * radioState.zoom;
  const ty = cy + radioState.panY * radioState.zoom;
  const vp = svgEl("g", {
    class: "rm-map-vp",
    transform: `translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${radioState.zoom.toFixed(3)}) translate(${-cx} ${-cy})`,
  });

  // Ocean rect
  vp.append(svgEl("rect", { x: 0, y: 0, width: MAP_W, height: MAP_H, class: "rm-ocean" }));

  // Graticule
  const gridG = svgEl("g", { class: "rm-graticule" });
  for (let lon = -150; lon <= 150; lon += 30) {
    const x = ((lon + 180) / 360) * MAP_W;
    gridG.append(svgEl("line", { x1: x, y1: 0, x2: x, y2: MAP_H, "stroke-width": (0.7 / radioState.zoom).toFixed(2) }));
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    const y = ((90 - lat) / 180) * MAP_H;
    gridG.append(svgEl("line", { x1: 0, y1: y, x2: MAP_W, y2: y, "stroke-width": (0.7 / radioState.zoom).toFixed(2) }));
  }
  vp.append(gridG);

  // Land outlines from Mushroom's native world-atlas
  const landG = svgEl("g", { class: "rm-land-layer" });
  const paths = radioState.atlasPaths || [];
  const coastW = (0.75 / radioState.zoom).toFixed(2);
  for (const d of paths) {
    landG.append(svgEl("path", { d, class: "rm-land", "stroke-width": coastW }));
  }
  vp.append(landG);

  // Clusters & Beacons
  const filtered = getFilteredStations();
  const clusters = buildClusters(filtered, radioState.zoom);
  const beaconG = svgEl("g", { class: "rm-beacons" });
  const invZ = 1 / radioState.zoom;

  const tooltip = radioState.hostEl?.querySelector("#rm-map-tooltip");

  for (const c of clusters) {
    const count = c.stations.length;
    const hasActive = radioState.activeStation && c.stations.some((s) => s.id === radioState.activeStation.id);
    const isSelected = radioState.selectedClusterKey === c.key;
    const baseR = count === 1 ? 4.8 : Math.min(13.5, 6.2 + Math.log2(count) * 2.5);
    const r = baseR * invZ;

    const g = svgEl("g", {
      class: `rm-beacon${hasActive ? " is-active" : ""}${isSelected ? " is-selected" : ""}${count > 1 ? " is-cluster" : ""}`,
      transform: `translate(${c.x.toFixed(2)} ${c.y.toFixed(2)})`,
      tabindex: "0",
      role: "button",
      "aria-label": count === 1 ? `${c.stations[0].name} — ${stationLocation(c.stations[0])}` : `${count} stations near ${stationLocation(c.stations[0])}`,
    });

    // Subtle outer halo
    g.append(svgEl("circle", { r: (r * 1.55).toFixed(2), class: "rm-beacon-halo" }));
    // Core circle
    g.append(svgEl("circle", {
      r: r.toFixed(2),
      class: "rm-beacon-core",
      "stroke-width": (1.2 * invZ).toFixed(2),
    }));

    if (count > 1) {
      const txt = svgEl("text", {
        class: "rm-beacon-count",
        "font-size": (Math.max(8, Math.min(11, baseR * 0.9)) * invZ).toFixed(2),
        "text-anchor": "middle",
        "dominant-baseline": "central",
      });
      txt.textContent = String(count);
      g.append(txt);
    }

    const showTip = (evt) => {
      if (!tooltip) return;
      const top = c.stations[0];
      const title = count === 1 ? top.name : `${count} live stations`;
      const sub = count === 1 ? `${stationLocation(top)} · ${top.genre} · ${top.bitrate}k` : `${stationLocation(top)} · Click to inspect in tuner`;
      tooltip.replaceChildren(
        el("strong", {}, title),
        el("span", {}, sub)
      );
      tooltip.hidden = false;
      const rect = svg.getBoundingClientRect();
      const px = Math.min(rect.width - 210, Math.max(10, evt.clientX - rect.left + 12));
      const py = Math.max(10, evt.clientY - rect.top - 52);
      tooltip.style.left = `${px}px`;
      tooltip.style.top = `${py}px`;
    };

    const hideTip = () => {
      if (tooltip) tooltip.hidden = true;
    };

    const handleSelect = (evt) => {
      evt.stopPropagation();
      // NON-ZOOMING cluster click: highlight beacon & populate right-hand tuner panel without changing zoom!
      if (count === 1) {
        radioState.selectedClusterKey = c.key;
        radioState.selectedClusterStations = c.stations;
        radioState.selectedClusterLabel = stationLocation(c.stations[0]);
        tuneStation(c.stations[0], true);
      } else {
        radioState.selectedClusterKey = c.key;
        radioState.selectedClusterStations = c.stations;
        const countries = [...new Set(c.stations.map((s) => s.country))];
        radioState.selectedClusterLabel = countries.length === 1 ? countries[0] : `${countries.slice(0, 2).join(" / ")} cluster`;
        renderMapSvg();
        renderStationList();
      }
    };

    g.addEventListener("mouseenter", showTip);
    g.addEventListener("mousemove", showTip);
    g.addEventListener("mouseleave", hideTip);
    g.addEventListener("click", handleSelect);
    g.addEventListener("keydown", (evt) => {
      if (evt.key === "Enter" || evt.key === " ") {
        evt.preventDefault();
        handleSelect(evt);
      }
    });

    beaconG.append(g);
  }

  // Active Station Animated Radar Pulse (always on top!)
  if (radioState.activeStation) {
    const st = radioState.activeStation;
    const pt = projectPoint(st.lat, st.lon, MAP_W, MAP_H);
    const radar = svgEl("g", {
      class: `rm-radar-group${radioState.playState === "playing" ? " is-live" : ""}`,
      transform: `translate(${pt.x.toFixed(2)} ${pt.y.toFixed(2)})`,
      "pointer-events": "none",
    });
    radar.append(svgEl("circle", { r: (12 * invZ).toFixed(2), class: "rm-radar-ring rm-radar-r1", "stroke-width": (1.6 * invZ).toFixed(2) }));
    radar.append(svgEl("circle", { r: (22 * invZ).toFixed(2), class: "rm-radar-ring rm-radar-r2", "stroke-width": (1.1 * invZ).toFixed(2) }));
    radar.append(svgEl("circle", { r: (5.5 * invZ).toFixed(2), class: "rm-radar-core", "stroke-width": (1.5 * invZ).toFixed(2) }));
    beaconG.append(radar);
  }

  vp.append(beaconG);
  svg.append(vp);
}

function bindMapInteractions(svg) {
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let origPanX = 0;
  let origPanY = 0;

  svg.addEventListener("pointerdown", (evt) => {
    if (evt.target.closest(".rm-beacon")) return;
    if (radioState.zoom <= 1) return;
    dragging = true;
    startX = evt.clientX;
    startY = evt.clientY;
    origPanX = radioState.panX;
    origPanY = radioState.panY;
    svg.setPointerCapture(evt.pointerId);
    svg.classList.add("is-dragging");
  });

  svg.addEventListener("pointermove", (evt) => {
    if (!dragging) return;
    const rect = svg.getBoundingClientRect();
    const scaleX = MAP_W / rect.width;
    const scaleY = MAP_H / rect.height;
    radioState.panX = origPanX + ((evt.clientX - startX) * scaleX) / radioState.zoom;
    radioState.panY = origPanY + ((evt.clientY - startY) * scaleY) / radioState.zoom;
    clampPan();
    renderMapSvg();
  });

  const endDrag = () => {
    dragging = false;
    svg.classList.remove("is-dragging");
  };
  svg.addEventListener("pointerup", endDrag);
  svg.addEventListener("pointercancel", endDrag);

  svg.addEventListener("wheel", (evt) => {
    evt.preventDefault();
    const factor = evt.deltaY < 0 ? 1.25 : 0.8;
    setMapZoom(radioState.zoom * factor);
  }, { passive: false });
}

function startVisualizerLoop() {
  if (radioState.vizRaf) cancelAnimationFrame(radioState.vizRaf);
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

  const tick = () => {
    const canvas = radioState.hostEl?.querySelector("#rm-viz-canvas");
    if (!canvas || !document.body.contains(canvas)) {
      radioState.vizRaf = 0;
      return;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 320;
    const h = canvas.clientHeight || 46;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const style = getComputedStyle(document.documentElement);
    const accent = style.getPropertyValue("--accent").trim() || "#e4b15a";
    const good = style.getPropertyValue("--good").trim() || "#7dcea0";
    const faint = style.getPropertyValue("--line").trim() || "#34423a";

    const bars = radioState.vizBars.length;
    const gap = 3;
    const barW = Math.max(2, (w - gap * (bars - 1)) / bars);
    const isPlaying = radioState.playState === "playing";
    const isConnecting = radioState.playState === "connecting";

    radioState.vizPhase += isPlaying ? 0.085 : isConnecting ? 0.06 : 0.02;
    const ph = radioState.vizPhase;

    const grad = ctx.createLinearGradient(0, h, 0, 0);
    grad.addColorStop(0, accent);
    grad.addColorStop(1, good);

    for (let i = 0; i < bars; i++) {
      let target = 0.08;
      if (isPlaying && !reduced) {
        const norm = i / bars;
        const env = Math.sin(norm * Math.PI) * 0.55 + 0.45;
        const wave =
          Math.abs(Math.sin(ph * 1.3 + i * 0.42)) * 0.45 +
          Math.abs(Math.cos(ph * 2.1 - i * 0.27)) * 0.35 +
          Math.abs(Math.sin(ph * 0.7 + i * 0.85)) * 0.22;
        target = Math.min(0.96, Math.max(0.14, wave * env));
      } else if (isPlaying && reduced) {
        target = 0.3 + (i % 4) * 0.14;
      } else if (isConnecting) {
        const scan = (Math.sin(ph * 2 - i * 0.35) + 1) * 0.5;
        target = 0.1 + scan * 0.38;
      } else if (radioState.activeStation) {
        target = 0.11 + Math.sin(i * 0.55) * 0.04;
      }

      radioState.vizBars[i] += (target - radioState.vizBars[i]) * 0.22;
      if (radioState.vizBars[i] > radioState.vizPeaks[i]) {
        radioState.vizPeaks[i] = radioState.vizBars[i];
      } else {
        radioState.vizPeaks[i] = Math.max(radioState.vizBars[i], radioState.vizPeaks[i] - 0.014);
      }

      const bh = Math.max(3, radioState.vizBars[i] * (h - 6));
      const x = i * (barW + gap);
      const y = h - bh;

      ctx.fillStyle = isPlaying || isConnecting ? grad : faint;
      ctx.beginPath();
      ctx.roundRect(x, y, barW, bh, 2);
      ctx.fill();

      if (isPlaying) {
        const py = h - Math.max(4, radioState.vizPeaks[i] * (h - 6)) - 2;
        ctx.fillStyle = good;
        ctx.fillRect(x, Math.max(0, py), barW, 1.8);
      }
    }

    radioState.vizRaf = requestAnimationFrame(tick);
  };

  radioState.vizRaf = requestAnimationFrame(tick);
}

function renderStationList() {
  const listWrap = radioState.hostEl?.querySelector("#rm-station-list");
  const headWrap = radioState.hostEl?.querySelector("#rm-tuner-head");
  if (!listWrap || !headWrap) return;

  const filtered = getFilteredStations();
  const inCluster = radioState.selectedClusterKey && radioState.selectedClusterStations.length > 0;
  const shown = inCluster ? radioState.selectedClusterStations : filtered;

  const headNodes = [
    el("div", { class: "rm-tuner-title" }, [
      el("strong", {}, inCluster ? radioState.selectedClusterLabel : "Global Tuner Queue"),
      el("span", { class: "rm-count-pill" }, `${shown.length} station${shown.length === 1 ? "" : "s"}`),
    ]),
  ];
  if (inCluster) {
    headNodes.push(
      el("button", {
        type: "button",
        class: "rm-clear-cluster",
        onClick: () => {
          radioState.selectedClusterKey = null;
          radioState.selectedClusterStations = [];
          renderMapSvg();
          renderStationList();
        },
      }, "Show all")
    );
  }
  headWrap.replaceChildren(...headNodes);

  listWrap.replaceChildren();
  if (!shown.length) {
    listWrap.append(
      el("div", { class: "rm-empty" }, [
        el("p", {}, "No stations match the current filters."),
        el("button", {
          type: "button",
          class: "rm-btn rm-btn-accent",
          onClick: () => runLiveWorldwideSearch(),
        }, "Search Live Worldwide API"),
      ])
    );
    return;
  }

  for (const st of shown.slice(0, 120)) {
    const isActive = radioState.activeStation?.id === st.id;
    const isPlaying = isActive && radioState.playState === "playing";
    const row = el("button", {
      type: "button",
      class: `rm-station-row${isActive ? " is-active" : ""}${isPlaying ? " is-playing" : ""}`,
      onClick: () => {
        if (isActive) togglePlayPause();
        else tuneStation(st, true);
      },
    }, [
      el("span", { class: "rm-row-eq", "aria-hidden": "true" }, [
        el("i"), el("i"), el("i"),
      ]),
      el("span", { class: "rm-row-body" }, [
        el("strong", { class: "rm-row-name" }, st.name),
        el("span", { class: "rm-row-sub" }, [
          el("span", {}, stationLocation(st)),
          el("span", { class: "rm-dot" }, "·"),
          el("span", { class: "rm-row-genre" }, st.genre),
        ]),
      ]),
      el("span", { class: "rm-row-tech" }, `${st.bitrate}k ${st.codec}`),
    ]);
    listWrap.append(row);
  }
}

function renderBroadcastDeck() {
  const deck = radioState.hostEl?.querySelector("#rm-deck");
  if (!deck) return;
  const st = radioState.activeStation;
  const ps = radioState.playState;

  const statusText =
    ps === "playing" ? "ON AIR" :
    ps === "connecting" ? "CONNECTING…" :
    ps === "error" ? (radioState.errorMsg || "STREAM OFFLINE") :
    st ? "READY" : "SELECT A STATION";

  const statusClass =
    ps === "playing" ? "is-live" :
    ps === "connecting" ? "is-connecting" :
    ps === "error" ? "is-error" : "is-idle";

  const copied = Date.now() - radioState.shareCopiedAt < 2200;

  deck.replaceChildren(
    el("div", { class: "rm-deck-main" }, [
      el("div", { class: "rm-deck-transport" }, [
        el("button", {
          type: "button",
          class: "rm-icon-btn",
          "aria-label": "Previous station",
          title: "Previous station ([)",
          onClick: () => skipStation(-1),
        }, iconSvg("prev")),
        el("button", {
          type: "button",
          class: `rm-play-btn ${statusClass}`,
          "aria-label": ps === "playing" ? "Pause stream" : "Play stream",
          title: ps === "playing" ? "Pause (Space)" : "Play (Space)",
          onClick: () => togglePlayPause(),
        }, ps === "playing" ? iconSvg("pause") : ps === "connecting" ? "◌" : iconSvg("play")),
        el("button", {
          type: "button",
          class: "rm-icon-btn",
          "aria-label": "Skip to next station",
          title: "Skip to next station (])",
          onClick: () => skipStation(1),
        }, iconSvg("next")),
        el("button", {
          type: "button",
          class: "rm-teleport-btn",
          title: "Teleport to a random station worldwide (T)",
          onClick: () => teleportStation(),
        }, [iconSvg("teleport"), el("span", {}, "Teleport")]),
      ]),

      el("div", { class: "rm-deck-meta" }, [
        el("div", { class: "rm-deck-status-row" }, [
          el("span", { class: `rm-air-badge ${statusClass}` }, [
            el("span", { class: "rm-air-dot" }),
            statusText,
          ]),
          st ? el("span", { class: "rm-coord-readout" }, formatCoord(st.lat, st.lon)) : null,
          st ? el("span", { class: "rm-tech-badge" }, `${st.bitrate} kbps · ${st.codec}`) : null,
        ]),
        el("h2", { class: "rm-station-title" }, st ? st.name : "Tune any beacon on Earth"),
        el("div", { class: "rm-station-meta-line" }, [
          st ? el("span", { class: "rm-loc-badge" }, `${st.cc} · ${stationLocation(st)}`) : el("span", {}, "210+ live verified HTTPS streams across 76 countries"),
          st ? el("span", { class: "rm-genre-tag" }, st.genre) : null,
          ...(st?.tags || []).slice(0, 2).map((t) => el("span", { class: "rm-micro-tag" }, `#${t}`)),
        ]),
        ps === "error"
          ? el("div", { class: "rm-error-recovery" }, [
              el("span", {}, "Stream blocked or offline — "),
              el("button", {
                type: "button",
                class: "rm-link-btn",
                onClick: () => skipStation(1),
              }, "Try next station →"),
            ])
          : null,
      ]),

      el("div", { class: "rm-deck-viz-wrap" }, [
        el("canvas", { id: "rm-viz-canvas", class: "rm-viz-canvas", "aria-hidden": "true" }),
      ]),

      el("div", { class: "rm-deck-actions" }, [
        el("div", { class: "rm-vol-wrap" }, [
          el("button", {
            type: "button",
            class: "rm-icon-btn rm-vol-btn",
            "aria-label": radioState.muted ? "Unmute" : "Mute",
            onClick: () => {
              radioState.muted = !radioState.muted;
              if (globalAudio) globalAudio.muted = radioState.muted;
              syncPlayerUI();
            },
          }, radioState.muted || radioState.volume === 0 ? iconSvg("mute") : iconSvg("vol")),
          el("input", {
            type: "range",
            class: "rm-vol-slider",
            min: "0",
            max: "1",
            step: "0.02",
            value: String(radioState.muted ? 0 : radioState.volume),
            "aria-label": "Volume",
            onInput: (evt) => {
              const v = Number(evt.target.value);
              radioState.volume = v;
              radioState.muted = v === 0;
              if (globalAudio) {
                globalAudio.volume = v;
                globalAudio.muted = radioState.muted;
              }
              syncMiniPlayer();
            },
          }),
        ]),
        st
          ? el("button", {
              type: "button",
              class: "rm-btn rm-btn-ghost",
              onClick: async () => {
                const url = `${location.origin}${location.pathname}#radio&station=${encodeURIComponent(st.id)}`;
                try { await navigator.clipboard.writeText(url); } catch {}
                radioState.shareCopiedAt = Date.now();
                renderBroadcastDeck();
                setTimeout(() => renderBroadcastDeck(), 2300);
              },
            }, copied ? "✓ Copied!" : "Share Tune")
          : null,
        st?.homepage
          ? el("a", {
              href: st.homepage,
              target: "_blank",
              rel: "noopener noreferrer",
              class: "rm-btn rm-btn-ghost",
            }, "Homepage ↗")
          : null,
      ]),
    ])
  );

  startVisualizerLoop();
}

function syncPlayerUI() {
  renderBroadcastDeck();
  syncMiniPlayer();
}

export function syncMiniPlayer() {
  if (!miniPlayerEl || !document.body.contains(miniPlayerEl)) {
    miniPlayerEl = document.getElementById("rm-mini-player");
    if (!miniPlayerEl) {
      miniPlayerEl = document.createElement("aside");
      miniPlayerEl.id = "rm-mini-player";
      miniPlayerEl.className = "rm-mini";
      miniPlayerEl.setAttribute("aria-label", "Persistent global radio player");
      document.body.appendChild(miniPlayerEl);
    }
  }

  const st = radioState.activeStation;
  const shouldShow = Boolean(st && radioState.currentView !== "radio");
  miniPlayerEl.hidden = !shouldShow;
  document.body.classList.toggle("has-rm-mini", shouldShow);
  if (!shouldShow) return;

  const ps = radioState.playState;
  const isPlaying = ps === "playing";
  const counts = getGenreCounts();

  const genreSelect = el("select", {
    class: "rm-mini-genre",
    "aria-label": "Switch radio genre",
    title: "Switch radio genre from any page",
    onChange: (evt) => {
      setGenreFilter(evt.target.value, true);
    },
  }, RADIO_GENRES.map((g) => {
    const opt = el("option", { value: g.id }, `${g.label} (${counts[g.id] || 0})`);
    if (g.id === radioState.genre) opt.selected = true;
    return opt;
  }));

  miniPlayerEl.replaceChildren(
    el("div", { class: "rm-mini-left" }, [
      el("span", { class: `rm-mini-eq${isPlaying ? " is-playing" : ""}`, "aria-hidden": "true" }, [
        el("i"), el("i"), el("i"), el("i"),
      ]),
      el("button", {
        type: "button",
        class: "rm-mini-info",
        title: "Open Global Radio Map",
        onClick: () => {
          if (radioState.onNavigateRadio) radioState.onNavigateRadio();
          else location.hash = "radio";
        },
      }, [
        el("strong", { class: "rm-mini-title" }, st.name),
        el("span", { class: "rm-mini-sub" }, `${ps === "playing" ? "ON AIR" : ps === "connecting" ? "CONNECTING…" : ps === "error" ? "OFFLINE" : "PAUSED"} · ${stationLocation(st)}`),
      ]),
    ]),

    el("div", { class: "rm-mini-controls" }, [
      el("button", {
        type: "button",
        class: "rm-mini-btn",
        "aria-label": "Previous station",
        title: "Previous station",
        onClick: () => skipStation(-1),
      }, iconSvg("prev")),
      el("button", {
        type: "button",
        class: `rm-mini-btn rm-mini-play${isPlaying ? " is-live" : ""}`,
        "aria-label": isPlaying ? "Pause radio" : "Play radio",
        onClick: () => togglePlayPause(),
      }, isPlaying ? iconSvg("pause") : ps === "connecting" ? "◌" : iconSvg("play")),
      el("button", {
        type: "button",
        class: "rm-mini-btn",
        "aria-label": "Skip to next station",
        title: "Skip to next station",
        onClick: () => skipStation(1),
      }, iconSvg("next")),
      el("button", {
        type: "button",
        class: "rm-mini-btn",
        "aria-label": "Teleport to random station",
        title: "Random Teleport",
        onClick: () => teleportStation(),
      }, iconSvg("teleport")),
      genreSelect,
      el("button", {
        type: "button",
        class: "rm-mini-btn",
        "aria-label": radioState.muted ? "Unmute" : "Mute",
        title: radioState.muted ? "Unmute" : "Mute",
        onClick: () => {
          radioState.muted = !radioState.muted;
          if (globalAudio) globalAudio.muted = radioState.muted;
          syncMiniPlayer();
        },
      }, radioState.muted ? iconSvg("mute") : iconSvg("vol")),
      el("button", {
        type: "button",
        class: "rm-mini-open",
        onClick: () => {
          if (radioState.onNavigateRadio) radioState.onNavigateRadio();
          else location.hash = "radio";
        },
      }, "Radio"),
      el("button", {
        type: "button",
        class: "rm-mini-close",
        "aria-label": "Stop radio and close mini-player",
        title: "Stop & Close",
        onClick: () => stopPlayback(),
      }, "×"),
    ])
  );
}

function bindGlobalKeyboard() {
  if (keyboardBound) return;
  keyboardBound = true;
  document.addEventListener("keydown", (evt) => {
    if (radioState.currentView !== "radio") return;
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (evt.metaKey || evt.ctrlKey || evt.altKey) return;
    if (evt.key === " ") {
      evt.preventDefault();
      togglePlayPause();
    } else if (evt.key === "]" || evt.key === "n") {
      skipStation(1);
    } else if (evt.key === "[" || evt.key === "p") {
      skipStation(-1);
    } else if (evt.key === "t") {
      teleportStation();
    }
  });
}

function renderRadioHost() {
  const host = radioState.hostEl;
  if (!host) return;
  if (radioState.globeCtrl) {
    radioState.globeCtrl.dispose();
    radioState.globeCtrl = null;
  }

  const filtered = getFilteredStations();
  const counts = getGenreCounts();
  const uniqueCountries = new Set(filtered.map((s) => s.cc)).size;

  host.replaceChildren(
    // Header
    el("div", { class: "view-head rm-view-head" }, [
      el("div", {}, [
        el("h1", {}, "Global Radio Map"),
        el("p", { class: "rm-subtitle" }, "Stateless live shortwave & internet radio across the planet — uninterrupted across every Mushroom tab."),
      ]),
      el("div", { class: "rm-head-kpis" }, [
        el("span", { class: "rm-kpi" }, [el("strong", {}, String(filtered.length)), " stations"]),
        el("span", { class: "rm-kpi" }, [el("strong", {}, String(uniqueCountries)), " countries"]),
        el("span", { class: "rm-kpi" }, [el("strong", {}, "19"), " genres"]),
      ]),
    ]),

    // Broadcast Deck (Top)
    el("section", { id: "rm-deck", class: "rm-deck", "aria-label": "Live broadcast deck" }),

    // Controls: Search + Region + Live Search + Teleport
    el("section", { class: "rm-controls", "aria-label": "Radio search and filters" }, [
      el("div", { class: "rm-search-row" }, [
        el("form", {
          class: "rm-search-form",
          onSubmit: (evt) => {
            evt.preventDefault();
            runLiveWorldwideSearch();
          },
        }, [
          el("input", {
            type: "search",
            id: "rm-search-input",
            class: "rm-search-input",
            value: radioState.search,
            placeholder: "Search stations, cities, countries, languages, tags…",
            autocomplete: "off",
            onInput: (evt) => {
              radioState.search = evt.target.value;
              radioState.selectedClusterKey = null;
              renderMapSvg();
              renderStationList();
            },
          }),
          el("button", {
            type: "submit",
            class: "rm-btn rm-btn-accent",
            disabled: isResourceLoading(radioState.liveSearchStatus),
          }, isResourceLoading(radioState.liveSearchStatus) ? "Searching…" : "Live Worldwide Search"),
        ]),
        el("div", { class: "rm-region-pills", role: "group", "aria-label": "Region filter" },
          REGIONS.map((r) =>
            el("button", {
              type: "button",
              class: `rm-pill${radioState.region === r ? " is-active" : ""}`,
              onClick: () => {
                radioState.region = r;
                radioState.selectedClusterKey = null;
                renderRadioHost();
              },
            }, r)
          )
        ),
      ]),

      // Genre strip + All 19 Genres expandable matrix toggle
      el("div", { class: "rm-genre-bar" }, [
        el("div", { class: "rm-genre-strip", role: "group", "aria-label": "Genre filter" },
          RADIO_GENRES.map((g) =>
            el("button", {
              type: "button",
              class: `rm-genre-pill${radioState.genre === g.id ? " is-active" : ""}`,
              dataset: { genre: g.id },
              onClick: () => setGenreFilter(g.id, false),
            }, [
              el("span", {}, g.label),
              el("em", { class: "rm-genre-cnt" }, String(counts[g.id] || 0)),
            ])
          )
        ),
        el("button", {
          type: "button",
          class: `rm-genre-toggle${radioState.genreDrawerOpen ? " is-open" : ""}`,
          "aria-expanded": String(radioState.genreDrawerOpen),
          onClick: () => {
            radioState.genreDrawerOpen = !radioState.genreDrawerOpen;
            renderRadioHost();
          },
        }, radioState.genreDrawerOpen ? "Hide Genres ▴" : "All 19 Genres ▾"),
      ]),

      // Expandable All-Genres Grid
      radioState.genreDrawerOpen
        ? el("div", { class: "rm-genre-grid", role: "region", "aria-label": "All radio genres" }, [
            ...RADIO_GENRES.map((g) =>
              el("button", {
                type: "button",
                class: `rm-genre-tile${radioState.genre === g.id ? " is-active" : ""}`,
                onClick: () => {
                  radioState.genreDrawerOpen = false;
                  setGenreFilter(g.id, false);
                },
              }, [
                el("strong", {}, g.label),
                el("span", {}, `${counts[g.id] || 0} live`),
              ])
            ),
            radioState.genre !== "All"
              ? el("button", {
                  type: "button",
                  class: "rm-genre-tile rm-genre-fetch-more",
                  onClick: () => runLiveWorldwideSearch(RADIO_GENRES.find((x) => x.id === radioState.genre)?.apiTag || ""),
                }, [
                  el("strong", {}, `+ Load more ${radioState.genre}`),
                  el("span", {}, "Query Radio Browser API"),
                ])
              : null,
          ])
        : null,

      radioState.liveNote ? el("p", { class: "rm-live-note" }, radioState.liveNote) : null,
      radioState.seedError ? el("p", { class: "rm-live-note is-error" }, radioState.seedError) : null,
    ]),

    // Main Split: World Map + Right-Hand Tuner Panel
    el("section", { class: "rm-workspace" }, [
      el("div", { class: "rm-map-card" }, [
        el("div", { class: "rm-map-stage" }, [
          el("div", { class: "rm-mode-toggle", role: "tablist", "aria-label": "Map projection mode" }, [
            el("button", {
              type: "button",
              class: "rm-mode-btn" + (radioState.mapMode === "globe" ? " is-active" : ""),
              "data-rm-mode": "globe",
              onClick: () => {
                if (radioState.mapMode === "globe") return;
                radioState.mapMode = "globe";
                renderRadioHost();
              },
            }, "3D Globe"),
            el("button", {
              type: "button",
              class: "rm-mode-btn" + (radioState.mapMode === "atlas" ? " is-active" : ""),
              "data-rm-mode": "atlas",
              onClick: () => {
                if (radioState.mapMode === "atlas") return;
                radioState.mapMode = "atlas";
                if (radioState.globeCtrl) {
                  radioState.globeCtrl.dispose();
                  radioState.globeCtrl = null;
                }
                renderRadioHost();
              },
            }, "2D Atlas"),
          ]),
          el("div", { id: "rm-globe-host", class: "rm-globe-host", hidden: radioState.mapMode !== "globe" }),
          svgEl("svg", {
            id: "rm-map-svg",
            class: "rm-map-svg",
            viewBox: `0 0 ${MAP_W} ${MAP_H}`,
            role: "img",
            "aria-label": "Interactive global radio station map",
          }),
          el("div", { id: "rm-map-tooltip", class: "rm-map-tooltip", hidden: true }),
          el("div", { class: "rm-map-ctrls", role: "group", "aria-label": "Map zoom controls" }, [
            el("button", { type: "button", "aria-label": "Zoom out", onClick: () => setMapZoom(radioState.zoom / 1.35) }, "−"),
            el("span", { id: "rm-zoom-readout", class: "rm-zoom-readout" }, `${radioState.zoom.toFixed(1)}×`),
            el("button", { type: "button", "aria-label": "Zoom in", onClick: () => setMapZoom(radioState.zoom * 1.35) }, "+"),
            el("button", {
              type: "button",
              class: "rm-zoom-reset",
              onClick: () => {
                radioState.zoom = 1;
                radioState.panX = 0;
                radioState.panY = 0;
                if (radioState.mapMode === "globe" && radioState.globeCtrl) radioState.globeCtrl.resetView();
                renderMapSvg();
              },
            }, "Reset"),
          ]),
          el("div", { class: "rm-map-legend" }, [
            el("span", { class: "rm-leg-item" }, [el("i", { class: "rm-leg-dot is-station" }), "Station"]),
            el("span", { class: "rm-leg-item" }, [el("i", { class: "rm-leg-dot is-cluster" }), "Cluster"]),
            el("span", { class: "rm-leg-item" }, [el("i", { class: "rm-leg-dot is-live" }), "On Air"]),
          ]),
        ]),
      ]),

      el("aside", { class: "rm-tuner-panel", "aria-label": "Station tuner list" }, [
        el("div", { id: "rm-tuner-head", class: "rm-tuner-head" }),
        el("div", { id: "rm-station-list", class: "rm-station-list" }),
      ]),
    ])
  );

  const svg = host.querySelector("#rm-map-svg");
  if (svg) bindMapInteractions(svg);

  renderBroadcastDeck();
  renderMapSvg();
  renderStationList();
}

export function renderRadioView() {
  ensureGlobalAudio();
  bindGlobalKeyboard();
  const host = el("div", { class: "rm-root" });
  radioState.hostEl = host;
  renderRadioHost();
  ensureRadioSeed();
  ensureAtlas();
  syncMiniPlayer();
  return host;
}

// Expose read-only debug hooks for automated QA
window.__mushroomRadio = {
  getState: () => ({
    stationCount: radioState.stations.length,
    filteredCount: getFilteredStations().length,
    genre: radioState.genre,
    region: radioState.region,
    zoom: radioState.zoom,
    activeStation: radioState.activeStation,
    playState: radioState.playState,
    audioMountedOnBody: Boolean(globalAudio && globalAudio.parentElement === document.body),
    miniPlayerVisible: Boolean(miniPlayerEl && !miniPlayerEl.hidden),
  }),
  skipStation,
  teleportStation,
  setGenreFilter,
  tuneStation,
};
