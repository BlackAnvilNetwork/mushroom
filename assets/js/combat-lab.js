/**
 * In-Game 3D Combat Lab powered by the real CombatRuntime + Three.js r170 CombatStage3D
 * + Custom GLSL CombatVFX3D (with offline HDR Selective Bloom & ACES Filmic Tone Mapping).
 *
 * Pick Character, Weapon, Element; browse all 20 named moves or procedurally generate
 * new variations from a seed; inspect phases, 3D collision volumes, 3D weapon paths, and
 * studio-grade 3D VFX (with VFX On/Off toggle); tweak timing/trajectories; save, replay
 * from seed, and export JSON.
 */

import {
  CHARACTER_PROFILES,
  CHARACTER_IDS,
  WEAPONS,
  WEAPON_IDS,
  ELEMENTS,
  ELEMENT_IDS,
  SIGNATURE_MOVES_LIST,
  SIGNATURE_MOVES_BY_ID,
  getAvailableMoveIdsForLoadout,
  applyMoveTweaks,
  cloneMoveDefinition,
  computeMoveTimeline,
  sampleMovePhase,
  serializeMoveCanonical,
  validateMove,
  generateMove,
  generateThreeClassShowcase,
  CombatRuntime,
  CombatStage3D,
} from "./combat/index.js";

const STORAGE_KEY = "mushroom.combatLab.savedMoves.v1";

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  for (const c of Array.isArray(children) ? children : [children]) {
    if (c === null || c === undefined) continue;
    node.append(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return node;
}

function loadSavedMoves() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistSavedMoves(list) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 32)));
  } catch { /* ignore */ }
}

let singletonLab = null;

export function openCombatLab(initialOptions = {}) {
  if (!singletonLab) {
    singletonLab = createCombatLabInstance();
  }
  singletonLab.open(initialOptions);
  return singletonLab;
}

export function closeCombatLab() {
  singletonLab?.close();
}

export function isCombatLabOpen() {
  return Boolean(singletonLab?.isOpen());
}

function createCombatLabInstance() {
  const runtime = new CombatRuntime({ bounds: { minX: 60, maxX: 740, groundY: 270 } });

  let isOpenFlag = false;
  let playing = true;
  let playbackRate = 1.0;
  let rafId = 0;
  let lastTs = 0;
  let vfxEnabled = true;
  let showHitboxes = true;

  let currentCharacterId = "paladinChampion";
  let currentWeaponId = "claymore";
  let currentElementId = "divine";
  let currentSeed = 2026;
  let currentDummyMode = "stand"; // stand | block | parry | dodge | move | multi
  let baseMove = cloneMoveDefinition(SIGNATURE_MOVES_BY_ID.divine_smite);
  let activeMove = cloneMoveDefinition(baseMove);
  let generatedMoves = [];
  let savedMoves = loadSavedMoves();
  let tweaks = { anticipationScale: 1, executionScale: 1, recoveryScale: 1, reachScale: 1, arcScale: 1, spinBonus: 0 };

  let stage3d = null;
  let stageInitPromise = null;

  function setupFighters() {
    runtime.fighters.clear();
    runtime.zones.length = 0;
    runtime.projectiles.length = 0;
    stage3d?.clearVfx();

    runtime.addFighter({
      id: "hero",
      name: CHARACTER_PROFILES[currentCharacterId].name,
      team: "A",
      characterId: currentCharacterId,
      weaponId: currentWeaponId,
      element: currentElementId,
      x: 245,
      y: 270,
      facing: 1,
    });

    if (currentDummyMode === "multi") {
      runtime.addFighter({ id: "dummy_1", name: "Target A", team: "B", characterId: "rangerHero", weaponId: "oakLanternStaff", x: 395, y: 270, facing: -1, aiBehavior: "stand", maxHp: 220, hp: 220 });
      runtime.addFighter({ id: "dummy_2", name: "Target B", team: "B", characterId: "arcaneSage", weaponId: "arcaneStaff", x: 465, y: 270, facing: -1, aiBehavior: "stand", maxHp: 220, hp: 220 });
      runtime.addFighter({ id: "dummy_3", name: "Target C", team: "B", characterId: "paladinChampion", weaponId: "swordAndShield", x: 525, y: 270, facing: -1, aiBehavior: "stand", maxHp: 220, hp: 220 });
    } else {
      const dist = activeMove.primitives?.attack?.[0] === "projectile" ? 440 : 375;
      const dummyChar = currentCharacterId === "paladinChampion" ? "rangerHero" : "paladinChampion";
      runtime.addFighter({
        id: "dummy_1",
        name: "Training Dummy",
        team: "B",
        characterId: dummyChar,
        weaponId: CHARACTER_PROFILES[dummyChar].defaultWeaponId,
        x: dist,
        y: 270,
        facing: -1,
        aiBehavior: currentDummyMode,
        maxHp: 260,
        hp: 260,
      });
    }
    stage3d?.syncFighters(runtime);
  }

  // ---- Build DOM ----
  const backdrop = el("div", { class: "clab-backdrop", id: "combat-lab-modal", role: "dialog", "aria-modal": "true", "aria-label": "Mushroom Procedural Combat Lab" });
  const modal = el("div", { class: "clab-modal" });

  const headerBadge = el("span", { class: "clab-badge" }, "THREE.JS r170 · HDR BLOOM · GLSL 3D VFX · REAL RUNTIME");
  const closeBtn = el("button", { type: "button", class: "clab-close", onClick: () => close() }, "Close (Esc)");
  const header = el("div", { class: "clab-header" }, [
    el("div", { class: "clab-title-wrap" }, [
      el("h2", { class: "clab-title" }, "Mushroom 3D Combat Lab"),
      headerBadge,
    ]),
    closeBtn,
  ]);

  // Left panel: Character / Weapon / Element / Move Picker / Generator
  const charSelect = el("select", { class: "clab-select", "data-clab": "character" });
  for (const id of CHARACTER_IDS) {
    charSelect.append(el("option", { value: id }, `${CHARACTER_PROFILES[id].name} (${CHARACTER_PROFILES[id].archetype})`));
  }

  const weaponSelect = el("select", { class: "clab-select", "data-clab": "weapon" });
  for (const id of WEAPON_IDS) {
    weaponSelect.append(el("option", { value: id }, `${WEAPONS[id].name} (reach ${WEAPONS[id].reach})`));
  }

  const elemSelect = el("select", { class: "clab-select", "data-clab": "element" });
  for (const id of ELEMENT_IDS) {
    elemSelect.append(el("option", { value: id }, `${ELEMENTS[id].label}`));
  }

  const moveSelect = el("select", { class: "clab-select", "data-clab": "move" });
  const seedInput = el("input", { type: "number", class: "clab-input", value: String(currentSeed), "data-clab": "seed" });
  const availHint = el("div", { class: "clab-meta" });

  const btnGenerate = el("button", { type: "button", class: "clab-btn is-primary", "data-clab": "generate" }, "Generate Variation");
  const btnShowcase = el("button", { type: "button", class: "clab-btn", "data-clab": "showcase" }, "3-Class Showcase");
  const btnReplaySeed = el("button", { type: "button", class: "clab-btn", "data-clab": "replay-seed" }, "Replay Seed");

  const savedListEl = el("div", { class: "clab-saved-list" });
  const btnSaveMove = el("button", { type: "button", class: "clab-btn" }, "Save Move");
  const btnExportJson = el("button", { type: "button", class: "clab-btn" }, "Export JSON");
  const btnImportJson = el("button", { type: "button", class: "clab-btn" }, "Import JSON");
  const statusNote = el("div", { class: "clab-meta" });

  const leftPanel = el("div", { class: "clab-panel" }, [
    el("h3", {}, "Loadout & Procedural Generator"),
    el("div", { class: "clab-field" }, [el("label", {}, "Character Profile"), charSelect]),
    el("div", { class: "clab-field" }, [el("label", {}, "Equipped Weapon"), weaponSelect]),
    el("div", { class: "clab-field" }, [el("label", {}, "Elemental Affinity"), elemSelect]),
    el("div", { class: "clab-field" }, [el("label", {}, "Move (20 Named + Generated)"), moveSelect]),
    availHint,
    el("div", { class: "clab-field" }, [el("label", {}, "Deterministic Seed"), seedInput]),
    el("div", { class: "clab-row" }, [btnGenerate, btnShowcase, btnReplaySeed]),
    el("h3", {}, "Saved Library & Export"),
    el("div", { class: "clab-row" }, [btnSaveMove, btnExportJson, btnImportJson]),
    savedListEl,
    statusNote,
  ]);

  // Center panel: Full-Bleed Real 3D Three.js Stage + Non-Overlapping Floating HUD
  const hudAttackerName = el("div", { class: "clab-hud-name" }, "Paladin Champion");
  const hudAttackerState = el("span", { class: "clab-hud-state" }, "IDLE");
  const hudAttackerHpBar = el("div", { class: "clab-hud-bar-fill is-hero" });
  const hudAttackerEnBar = el("div", { class: "clab-hud-bar-fill is-energy" });
  const hudAttacker = el("div", { class: "clab-hud-card is-left" }, [
    el("div", { class: "clab-hud-top" }, [hudAttackerName, hudAttackerState]),
    el("div", { class: "clab-hud-bar" }, [hudAttackerHpBar]),
    el("div", { class: "clab-hud-bar is-thin" }, [hudAttackerEnBar]),
  ]);

  const hudTargetName = el("div", { class: "clab-hud-name" }, "Training Dummy");
  const hudTargetState = el("span", { class: "clab-hud-state" }, "IDLE");
  const hudTargetHpBar = el("div", { class: "clab-hud-bar-fill is-target" });
  const hudTargetStatuses = el("div", { class: "clab-hud-statuses" });
  const hudTarget = el("div", { class: "clab-hud-card is-right" }, [
    el("div", { class: "clab-hud-top" }, [hudTargetName, hudTargetState]),
    el("div", { class: "clab-hud-bar" }, [hudTargetHpBar]),
    hudTargetStatuses,
  ]);

  const hudTelemetry = el("div", { class: "clab-hud-telemetry" }, "Drag to orbit · Scroll to zoom");
  const camPresetBtns = el("div", { class: "clab-hud-cams" }, [
    el("button", { type: "button", class: "clab-cam-btn", onClick: () => stage3d?.setCameraPreset("action") }, "Action 3/4"),
    el("button", { type: "button", class: "clab-cam-btn", onClick: () => stage3d?.setCameraPreset("closeup") }, "Close-Up"),
    el("button", { type: "button", class: "clab-cam-btn", onClick: () => stage3d?.setCameraPreset("topdown") }, "Top-Down"),
  ]);

  const stageMount = el("div", { class: "clab-stage-3d-mount" });
  const stageWrap = el("div", { class: "clab-stage-wrap" }, [
    stageMount,
    hudAttacker,
    hudTarget,
    hudTelemetry,
    camPresetBtns,
  ]);

  const phasePills = {
    anticipation: el("div", { class: "clab-phase-pill" }, "Anticipation"),
    execution: el("div", { class: "clab-phase-pill" }, "Execution"),
    collision: el("div", { class: "clab-phase-pill" }, "Collision"),
    followThrough: el("div", { class: "clab-phase-pill" }, "Follow-Thru"),
    recovery: el("div", { class: "clab-phase-pill" }, "Recovery"),
  };
  const phaseBar = el("div", { class: "clab-phase-bar" }, Object.values(phasePills));

  const btnExecute = el("button", { type: "button", class: "clab-btn is-primary", "data-clab": "execute" }, "Execute Move");
  const btnPeakImpact = el("button", { type: "button", class: "clab-btn", "data-clab": "peak-impact" }, "Peak Impact");
  const btnPlayPause = el("button", { type: "button", class: "clab-btn is-active" }, "Pause");
  const btnStep = el("button", { type: "button", class: "clab-btn" }, "Step +16ms");
  const btnResetStage = el("button", { type: "button", class: "clab-btn" }, "Reset Dummy");
  const btnSpeed = el("button", { type: "button", class: "clab-btn" }, "Speed: 1x");
  const btnToggleVfx = el("button", { type: "button", class: "clab-btn is-active", "data-clab": "toggle-vfx" }, "VFX: ON");
  const btnToggleHitbox = el("button", { type: "button", class: "clab-btn is-active", "data-clab": "toggle-hitbox" }, "3D Hitboxes: ON");

  const dummySelect = el("select", { class: "clab-select", style: "width:auto;" }, [
    el("option", { value: "stand" }, "Dummy: Stand"),
    el("option", { value: "block" }, "Dummy: Block"),
    el("option", { value: "parry" }, "Dummy: Parry"),
    el("option", { value: "dodge" }, "Dummy: Dodge"),
    el("option", { value: "move" }, "Dummy: Strafe"),
    el("option", { value: "multi" }, "Dummy: 3x Multi-Target"),
  ]);

  const moveDescEl = el("div", { class: "clab-meta" });
  const eventLogEl = el("div", { class: "clab-log" });

  const centerPanel = el("div", { class: "clab-panel clab-center-panel" }, [
    stageWrap,
    phaseBar,
    el("div", { class: "clab-row" }, [btnExecute, btnPeakImpact, btnPlayPause, btnStep, btnSpeed, btnResetStage, btnToggleVfx, btnToggleHitbox, dummySelect]),
    moveDescEl,
    el("h3", {}, "Runtime Combat Events (Decoupled from 3D VFX)"),
    eventLogEl,
  ]);

  // Right panel: Timing/Trajectory Tweakers + 7-Axis Validation Report
  function makeSlider(label, key, min, max, step, unit = "x") {
    const valSpan = el("span", {}, `1.00${unit}`);
    const input = el("input", { type: "range", class: "clab-slider", min, max, step, value: String(tweaks[key]) });
    input.addEventListener("input", () => {
      tweaks[key] = Number(input.value);
      valSpan.textContent = `${tweaks[key].toFixed(2)}${unit}`;
      rebuildTweakedMove();
    });
    return {
      row: el("div", { class: "clab-field" }, [el("label", {}, [label, valSpan]), input]),
      reset() {
        const def = key === "spinBonus" ? 0 : 1;
        tweaks[key] = def;
        input.value = String(def);
        valSpan.textContent = `${def.toFixed(2)}${unit}`;
      },
    };
  }

  const sliders = [
    makeSlider("Anticipation Scale", "anticipationScale", "0.5", "1.8", "0.05"),
    makeSlider("Execution Scale", "executionScale", "0.5", "1.8", "0.05"),
    makeSlider("Recovery Scale", "recoveryScale", "0.5", "1.8", "0.05"),
    makeSlider("Reach / Lunge Scale", "reachScale", "0.65", "1.45", "0.05"),
    makeSlider("Arc Sweep Scale", "arcScale", "0.65", "1.6", "0.05"),
    makeSlider("Extra Spin Turns", "spinBonus", "0", "2", "0.25", "t"),
  ];
  const btnResetTweaks = el("button", { type: "button", class: "clab-btn" }, "Reset Tweaks");
  const valGrid = el("div", { class: "clab-val-grid" });

  const rightPanel = el("div", { class: "clab-panel" }, [
    el("h3", {}, "Timing & Trajectory Tweakers"),
    ...sliders.map((s) => s.row),
    btnResetTweaks,
    el("h3", {}, "7-Axis Move Validation"),
    valGrid,
  ]);

  modal.append(header, el("div", { class: "clab-body" }, [leftPanel, centerPanel, rightPanel]));
  backdrop.append(modal);
  document.body.append(backdrop);

  // ---- Helpers ----
  function populateMoveSelect() {
    const all = [...SIGNATURE_MOVES_LIST, ...generatedMoves, ...savedMoves];
    const compatIds = new Set(getAvailableMoveIdsForLoadout(currentCharacterId, currentWeaponId, all));
    moveSelect.replaceChildren();

    const groups = new Map();
    for (const m of all) {
      const g = m.group || "Other";
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(m);
    }

    for (const [gName, list] of groups.entries()) {
      const og = el("optgroup", { label: gName });
      for (const m of list) {
        const compat = compatIds.has(m.id);
        og.append(el("option", { value: m.id }, `${compat ? "✓ " : "⚠ "}${m.name} [${m.element}]`));
      }
      moveSelect.append(og);
    }

    if (all.some((m) => m.id === baseMove.id)) {
      moveSelect.value = baseMove.id;
    }
    const weapon = WEAPONS[currentWeaponId];
    availHint.textContent = `Weapon combos (${weapon.name}): ${weapon.availableCombos.join(", ")}`;
  }

  function renderSavedList() {
    savedListEl.replaceChildren();
    if (!savedMoves.length) {
      savedListEl.append(el("div", { class: "clab-meta" }, "No saved moves yet. Click Save Move."));
      return;
    }
    for (const m of savedMoves) {
      const loadBtn = el("button", { type: "button", class: "clab-btn", onClick: () => selectMoveObject(m) }, "Load");
      savedListEl.append(el("div", { class: "clab-saved-item" }, [el("span", {}, `${m.name} (#${m.seed || 0})`), loadBtn]));
    }
  }

  function rebuildTweakedMove() {
    activeMove = applyMoveTweaks(baseMove, tweaks);
    updateValidationUI();
    moveDescEl.textContent = `${activeMove.name} (${activeMove.category}) · ${activeMove.description || ""}`;
  }

  function updateValidationUI() {
    const report = validateMove(activeMove, {
      character: CHARACTER_PROFILES[currentCharacterId],
      weapon: WEAPONS[currentWeaponId],
    });
    valGrid.replaceChildren();
    for (const [axis, info] of Object.entries(report.axes)) {
      valGrid.append(
        el("div", { class: "clab-val-item " + (info.ok ? "is-ok" : "is-fail") }, [
          el("span", { class: info.ok ? "clab-val-ok" : "clab-val-fail" }, `${info.ok ? "PASS" : "FAIL"} ${axis}`),
          el("span", {}, info.detail),
        ])
      );
    }
  }

  function selectMoveObject(m) {
    baseMove = cloneMoveDefinition(m);
    for (const s of sliders) s.reset();
    if (m.element && ELEMENTS[m.element]) {
      currentElementId = m.element;
      elemSelect.value = currentElementId;
    }
    rebuildTweakedMove();
    populateMoveSelect();
    setupFighters();
  }

  function executeActiveMove() {
    setupFighters();
    const hero = runtime.fighters.get("hero");
    if (!hero) return;
    runtime.startMove("hero", activeMove, { targetId: "dummy_1", force: true });
    statusNote.textContent = `Executing "${activeMove.name}" (seed #${activeMove.seed || 0})`;
  }

  function jumpToPeakImpact(extraMs = 0) {
    executeActiveMove();
    const tl = computeMoveTimeline(activeMove);
    const exeDur = Math.max(120, tl.executionEndMs - tl.executionStartMs);
    const targetMs = tl.executionStartMs + Math.min(exeDur * 0.72, 260) + extraMs;
    const steps = Math.max(1, Math.ceil(targetMs / 16));
    playing = false;
    btnPlayPause.textContent = "Play";
    btnPlayPause.classList.remove("is-active");
    for (let i = 0; i < steps; i++) {
      runtime.step(16);
      stage3d?.stepSimulation(0.016, runtime);
    }
    stage3d?.renderFrame();
    updateHUD();
  }

  function renderEventLog() {
    const recent = runtime.eventLog.slice(-8).reverse();
    eventLogEl.textContent = recent
      .map((e) => `[${e.timeMs}ms] ${e.type}${e.phase ? " (" + e.phase + ")" : ""}${e.damage ? " dmg=" + e.damage : ""}${e.element ? " [" + e.element + "]" : ""}`)
      .join("\n");
  }

  function updateHUD() {
    const hero = runtime.fighters.get("hero");
    const dummy = runtime.fighters.get("dummy_1");
    if (hero) {
      hudAttackerName.textContent = hero.name;
      hudAttackerState.textContent = hero.state.toUpperCase();
      hudAttackerHpBar.style.width = `${Math.max(0, Math.min(100, (hero.hp / hero.maxHp) * 100))}%`;
      hudAttackerEnBar.style.width = `${Math.max(0, Math.min(100, (hero.energy / hero.maxEnergy) * 100))}%`;
    }
    if (dummy) {
      hudTargetName.textContent = currentDummyMode === "multi" ? "3x Multi-Targets" : dummy.name;
      hudTargetState.textContent = dummy.state.toUpperCase();
      hudTargetHpBar.style.width = `${Math.max(0, Math.min(100, (dummy.hp / dummy.maxHp) * 100))}%`;
      const badges = [];
      for (const [k, s] of Object.entries(dummy.statuses || {})) {
        if (s && s.remainingMs > 0) badges.push(k.toUpperCase());
      }
      hudTargetStatuses.textContent = badges.length ? badges.join(" · ") : "NO STATUS";
    }
    hudTelemetry.textContent = `${activeMove.name} · VFX ${vfxEnabled ? "ON" : "OFF"} · ${runtime.timeScale.toFixed(2)}x · Hitstop ${Math.round(runtime.hitstopMs)}ms`;

    for (const p of Object.values(phasePills)) p.classList.remove("is-active", "is-hit");
    if (hero?.activeMove) {
      const s = sampleMovePhase(hero.activeMove.move, hero.activeMove.elapsedMs);
      phasePills[s.phase]?.classList.add("is-active");
      if (s.inCollision) phasePills.collision.classList.add("is-hit");
    }
    renderEventLog();
  }

  // ---- Wire Controls ----
  charSelect.addEventListener("change", () => {
    currentCharacterId = charSelect.value;
    currentWeaponId = CHARACTER_PROFILES[currentCharacterId].defaultWeaponId;
    currentElementId = CHARACTER_PROFILES[currentCharacterId].elementalAffinity.primary;
    weaponSelect.value = currentWeaponId;
    elemSelect.value = currentElementId;
    populateMoveSelect();
    updateValidationUI();
    setupFighters();
  });

  weaponSelect.addEventListener("change", () => {
    currentWeaponId = weaponSelect.value;
    populateMoveSelect();
    updateValidationUI();
    setupFighters();
  });

  elemSelect.addEventListener("change", () => {
    currentElementId = elemSelect.value;
    setupFighters();
  });

  moveSelect.addEventListener("change", () => {
    const all = [...SIGNATURE_MOVES_LIST, ...generatedMoves, ...savedMoves];
    const found = all.find((m) => m.id === moveSelect.value);
    if (found) selectMoveObject(found);
  });

  btnGenerate.addEventListener("click", () => {
    currentSeed = Number(seedInput.value) || 1337;
    const { move, validation } = generateMove({
      characterId: currentCharacterId,
      weaponId: currentWeaponId,
      element: currentElementId,
      seed: currentSeed,
    });
    generatedMoves = [move, ...generatedMoves.filter((x) => x.id !== move.id)].slice(0, 12);
    selectMoveObject(move);
    executeActiveMove();
    statusNote.textContent = `Generated "${move.name}" from seed #${currentSeed} — valid: ${validation.valid}`;
    seedInput.value = String(currentSeed + 1);
  });

  btnShowcase.addEventListener("click", () => {
    const base = Number(seedInput.value) || 2026;
    const batch = generateThreeClassShowcase(base);
    generatedMoves = [...batch.map((b) => b.move), ...generatedMoves].slice(0, 15);
    const first = batch[0].move;
    currentCharacterId = first.archetype;
    currentWeaponId = first.weaponId;
    currentElementId = first.element;
    charSelect.value = currentCharacterId;
    weaponSelect.value = currentWeaponId;
    elemSelect.value = currentElementId;
    selectMoveObject(first);
    executeActiveMove();
    statusNote.textContent = `Generated 3-class showcase: ${batch.map((b) => b.move.name).join(" | ")}`;
  });

  btnReplaySeed.addEventListener("click", () => {
    const s = activeMove.seed || Number(seedInput.value) || 2026;
    const cfg = activeMove.config?.characterId
      ? { ...activeMove.config, seed: s }
      : { characterId: currentCharacterId, weaponId: currentWeaponId, element: currentElementId, seed: s };
    const { move: replayed } = generateMove(cfg);
    const identical = activeMove.category === "procedural" && serializeMoveCanonical(replayed) === serializeMoveCanonical(baseMove);
    selectMoveObject(replayed);
    executeActiveMove();
    statusNote.textContent = identical ? `Seed #${s} replayed byte-for-byte identically!` : `Replayed seed #${s} → "${replayed.name}"`;
  });

  btnSaveMove.addEventListener("click", () => {
    const copy = cloneMoveDefinition(activeMove);
    savedMoves = [copy, ...savedMoves.filter((x) => x.id !== copy.id)].slice(0, 24);
    persistSavedMoves(savedMoves);
    renderSavedList();
    populateMoveSelect();
    statusNote.textContent = `Saved "${copy.name}" to local library.`;
  });

  btnExportJson.addEventListener("click", () => {
    const json = JSON.stringify(activeMove, null, 2);
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(json).catch(() => {});
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${activeMove.id}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    statusNote.textContent = `Exported ${activeMove.id}.json.`;
  });

  btnImportJson.addEventListener("click", () => {
    const raw = window.prompt("Paste fixed Move Definition JSON:");
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed.id || !parsed.phases) throw new Error("Missing id or phases");
      savedMoves = [parsed, ...savedMoves.filter((x) => x.id !== parsed.id)];
      persistSavedMoves(savedMoves);
      renderSavedList();
      selectMoveObject(parsed);
      statusNote.textContent = `Imported "${parsed.name || parsed.id}".`;
    } catch (err) {
      statusNote.textContent = `Import failed: ${err.message}`;
    }
  });

  btnExecute.addEventListener("click", () => {
    playing = true;
    btnPlayPause.textContent = "Pause";
    btnPlayPause.classList.add("is-active");
    executeActiveMove();
  });
  btnPeakImpact.addEventListener("click", () => jumpToPeakImpact());
  btnResetStage.addEventListener("click", () => setupFighters());
  btnResetTweaks.addEventListener("click", () => {
    for (const s of sliders) s.reset();
    rebuildTweakedMove();
  });

  btnPlayPause.addEventListener("click", () => {
    playing = !playing;
    btnPlayPause.textContent = playing ? "Pause" : "Play";
    btnPlayPause.classList.toggle("is-active", playing);
  });

  btnStep.addEventListener("click", () => {
    playing = false;
    btnPlayPause.textContent = "Play";
    btnPlayPause.classList.remove("is-active");
    runtime.step(16);
    stage3d?.updateAndRender(0.016, runtime);
    updateHUD();
  });

  const speeds = [1.0, 0.5, 0.25];
  btnSpeed.addEventListener("click", () => {
    const idx = (speeds.indexOf(playbackRate) + 1) % speeds.length;
    playbackRate = speeds[idx];
    btnSpeed.textContent = `Speed: ${playbackRate}x`;
  });

  btnToggleVfx.addEventListener("click", () => {
    vfxEnabled = !vfxEnabled;
    stage3d?.setVfxEnabled(vfxEnabled);
    btnToggleVfx.textContent = vfxEnabled ? "VFX: ON" : "VFX: OFF";
    btnToggleVfx.classList.toggle("is-active", vfxEnabled);
    updateHUD();
  });

  btnToggleHitbox.addEventListener("click", () => {
    showHitboxes = !showHitboxes;
    stage3d?.setShowHitboxes(showHitboxes);
    btnToggleHitbox.textContent = showHitboxes ? "3D Hitboxes: ON" : "3D Hitboxes: OFF";
    btnToggleHitbox.classList.toggle("is-active", showHitboxes);
  });

  dummySelect.addEventListener("change", () => {
    currentDummyMode = dummySelect.value;
    setupFighters();
  });

  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) close();
  });

  window.addEventListener("keydown", (e) => {
    if (isOpenFlag && e.key === "Escape") close();
  });

  function loop(ts) {
    if (!isOpenFlag) return;
    if (!lastTs) lastTs = ts;
    const rawDt = Math.min(48, Math.max(0, ts - lastTs));
    lastTs = ts;
    if (playing) {
      const simDt = rawDt * playbackRate;
      runtime.step(simDt);
      stage3d?.updateAndRender(simDt / 1000, runtime);
    }
    updateHUD();
    rafId = requestAnimationFrame(loop);
  }

  function ensureStage3D() {
    if (!stage3d) {
      stage3d = new CombatStage3D(stageMount, { vfxEnabled, showHitboxes });
      stageInitPromise = stage3d.init(runtime).then(() => {
        stage3d.resize();
        stage3d.syncFighters(runtime);
      });
    }
    return stageInitPromise;
  }

  const api = {
    open(opts = {}) {
      if (opts.characterId && CHARACTER_PROFILES[opts.characterId]) {
        currentCharacterId = opts.characterId;
        charSelect.value = currentCharacterId;
        currentWeaponId = CHARACTER_PROFILES[currentCharacterId].defaultWeaponId;
        weaponSelect.value = currentWeaponId;
      }
      isOpenFlag = true;
      backdrop.classList.add("is-open");
      populateMoveSelect();
      renderSavedList();
      rebuildTweakedMove();
      setupFighters();
      ensureStage3D().then(() => {
        stage3d?.resize();
        stage3d?.syncFighters(runtime);
      });
      lastTs = 0;
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(loop);
      window.__combatLab = api;
    },
    close() {
      isOpenFlag = false;
      backdrop.classList.remove("is-open");
      cancelAnimationFrame(rafId);
      rafId = 0;
    },
    isOpen: () => isOpenFlag,
    ready: () => ensureStage3D(),
    setCharacter(charId) {
      if (!CHARACTER_PROFILES[charId]) return;
      currentCharacterId = charId;
      charSelect.value = charId;
      currentWeaponId = CHARACTER_PROFILES[charId].defaultWeaponId;
      weaponSelect.value = currentWeaponId;
      currentElementId = CHARACTER_PROFILES[charId].elementalAffinity.primary;
      elemSelect.value = currentElementId;
      populateMoveSelect();
      updateValidationUI();
      setupFighters();
    },
    selectMove(moveId) {
      const m = SIGNATURE_MOVES_BY_ID[moveId] || generatedMoves.find((x) => x.id === moveId);
      if (m) selectMoveObject(m);
    },
    setVfx(on) {
      vfxEnabled = Boolean(on);
      stage3d?.setVfxEnabled(vfxEnabled);
      btnToggleVfx.textContent = vfxEnabled ? "VFX: ON" : "VFX: OFF";
      btnToggleVfx.classList.toggle("is-active", vfxEnabled);
      updateHUD();
    },
    setHitboxes(on) {
      showHitboxes = Boolean(on);
      stage3d?.setShowHitboxes(showHitboxes);
      btnToggleHitbox.textContent = showHitboxes ? "3D Hitboxes: ON" : "3D Hitboxes: OFF";
      btnToggleHitbox.classList.toggle("is-active", showHitboxes);
    },
    setDummyMode(mode) {
      currentDummyMode = mode;
      dummySelect.value = mode;
      setupFighters();
    },
    setCameraPreset(preset) {
      stage3d?.setCameraPreset(preset);
    },
    executeActiveMove,
    jumpToPeakImpact,
    getRuntime: () => runtime,
    getStage: () => stage3d,
  };

  return api;
}
