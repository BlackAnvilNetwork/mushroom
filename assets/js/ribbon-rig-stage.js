/**
 * Live Interactive 3D Volumetric SVG-Ribbon Mushroom Adventurer Stage
 * Integrated directly into Mushroom's Observatory (Three.js r170, vendored).
 *
 * Warm botanical fantasy studio lighting, mossy-stone turntable pedestal,
 * 360° orbit camera, and full live controls for all 10 engine proofs.
 */

import * as THREE from "../vendor/three.module.min.js";
import { RoomEnvironment } from "../vendor/RoomEnvironment.js";
import { registerThreeDisposer, unregisterThreeDisposer } from "./three-visuals.js";
import {
  BODY_CONFIGS,
  LOADOUT_PRESETS,
  EQUIPMENT_TABLE,
  EQUIPMENT_BY_ID,
  EQUIPMENT_CATALOG,
  createMaterialLibrary,
  createRibbonCharacterInstance,
} from "./ribbon-engine/index.js";

const CAMERA_PRESETS = {
  front: { yaw: 0, pitch: 0.08, dist: 2.75, targetY: 0.72, label: "Front" },
  side: { yaw: Math.PI * 0.5, pitch: 0.08, dist: 2.75, targetY: 0.72, label: "Side" },
  rear: { yaw: Math.PI, pitch: 0.10, dist: 2.75, targetY: 0.72, label: "Rear" },
  threeQuarter: { yaw: 0.54, pitch: 0.14, dist: 2.82, targetY: 0.72, label: "3/4 View" },
};

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
    else node.setAttribute(k, String(v));
  }
  const list = Array.isArray(children) ? children : [children];
  for (const c of list) {
    if (c == null || c === false) continue;
    node.append(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return node;
}

function isLightTheme() {
  return document.documentElement.dataset.theme === "light";
}

function mountRibbonRigCanvas(canvasHost, onStateTick) {
  const width = Math.max(320, canvasHost.clientWidth || 760);
  const height = Math.max(360, canvasHost.clientHeight || 480);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(width, height, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.className = "rr-canvas";
  canvasHost.replaceChildren(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 40);

  // PMREM RoomEnvironment so metallic steel & gold reflect real studio light panels instead of rendering black
  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  const envRT = pmrem.fromScene(roomEnv, 0.04);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.6;
  roomEnv.dispose();
  pmrem.dispose();

  // Exact 4-Light Lookdev Rig:
  // KEY:  directional #fff1e0 int 2.5 front-left 45 deg up, shadows ON (2048, PCFSoft, normalBias 0.02)
  // FILL: directional #b8d4ff int 0.6 front-right low, no shadows
  // RIM:  directional #cfe9ff int 2.0 behind and above, aimed at character/camera
  // HEMI: sky #cfe8ff ground #2a3b33 int 0.4
  const keyLight = new THREE.DirectionalLight(0xfff1e0, 2.5);
  keyLight.position.set(-2.6, 3.7, 2.6);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 0.5;
  keyLight.shadow.camera.far = 14;
  keyLight.shadow.camera.left = -2.6;
  keyLight.shadow.camera.right = 2.6;
  keyLight.shadow.camera.top = 2.4;
  keyLight.shadow.camera.bottom = -1.2;
  keyLight.shadow.normalBias = 0.02;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xb8d4ff, 0.6);
  fillLight.position.set(2.9, 0.85, 2.3);
  fillLight.castShadow = false;
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0xcfe9ff, 2.0);
  rimLight.position.set(0.3, 3.1, -3.4);
  rimLight.castShadow = false;
  scene.add(rimLight);

  const hemiLight = new THREE.HemisphereLight(0xcfe8ff, 0x2a3b33, 0.4);
  scene.add(hemiLight);

  // Soft radial contact shadow disc helper seated under each character's feet
  function createContactShadowMesh() {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext("2d");
    const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
    g.addColorStop(0, "rgba(6, 12, 10, 0.55)");
    g.addColorStop(0.55, "rgba(6, 12, 10, 0.24)");
    g.addColorStop(1, "rgba(6, 12, 10, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
    });
    const geo = new THREE.PlaneGeometry(0.92, 0.92);
    geo.rotateX(-Math.PI * 0.5);
    const m = new THREE.Mesh(geo, mat);
    m.position.y = 0.005;
    m.name = "contactShadow";
    return m;
  }

  // Mossy-stone turntable pedestal
  const floorGroup = new THREE.Group();
  const discGeom = new THREE.CylinderGeometry(1.45, 1.56, 0.08, 48);
  const discMat = new THREE.MeshStandardMaterial({
    color: isLightTheme() ? 0xd9d2be : 0x1b3026,
    roughness: 0.84,
    metalness: 0.06,
  });
  const disc = new THREE.Mesh(discGeom, discMat);
  disc.position.y = -0.04;
  disc.receiveShadow = true;
  floorGroup.add(disc);

  const ringGeom = new THREE.RingGeometry(1.37, 1.43, 64);
  ringGeom.rotateX(-Math.PI * 0.5);
  const ringMat = new THREE.MeshBasicMaterial({
    color: isLightTheme() ? 0x2f7556 : 0x67f2b8,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
  });
  const floorRing = new THREE.Mesh(ringGeom, ringMat);
  floorRing.position.y = 0.003;
  floorGroup.add(floorRing);
  scene.add(floorGroup);

  const sharedMaterials = createMaterialLibrary(THREE);

  const primary = createRibbonCharacterInstance(THREE, {
    name: "PrimaryMushroomAdventurer",
    materialLibrary: sharedMaterials,
    bodyConfig: "standard",
    initialAnimation: "idle",
  });
  primary.root.add(createContactShadowMesh());
  scene.add(primary.root);

  let extraInstances = [];

  function setInstanceCount(count) {
    const wantExtra = count >= 3;
    if (wantExtra && extraInstances.length === 0) {
      const leftBuddy = createRibbonCharacterInstance(THREE, {
        name: "ArcaneSageMushroom",
        materialLibrary: sharedMaterials,
        bodyConfig: "agile",
        initialEquip: LOADOUT_PRESETS.arcaneSage.items,
        initialAnimation: "walk",
      });
      leftBuddy.root.position.set(-1.46, 0, -0.22);
      leftBuddy.root.rotation.y = 0.24;
      leftBuddy.root.add(createContactShadowMesh());
      scene.add(leftBuddy.root);

      const rightBuddy = createRibbonCharacterInstance(THREE, {
        name: "PaladinChampionMushroom",
        materialLibrary: sharedMaterials,
        bodyConfig: "heavy",
        initialEquip: LOADOUT_PRESETS.paladinChampion.items,
        initialAnimation: "walk",
      });
      rightBuddy.root.position.set(1.46, 0, -0.22);
      rightBuddy.root.rotation.y = -0.24;
      rightBuddy.root.add(createContactShadowMesh());
      scene.add(rightBuddy.root);

      extraInstances = [leftBuddy, rightBuddy];
      camState.targetDist = 4.25;
    } else if (!wantExtra && extraInstances.length > 0) {
      for (const inst of extraInstances) {
        scene.remove(inst.root);
        inst.dispose();
      }
      extraInstances = [];
      camState.targetDist = 2.82;
    }
  }

  const camState = {
    yaw: CAMERA_PRESETS.threeQuarter.yaw,
    pitch: CAMERA_PRESETS.threeQuarter.pitch,
    dist: CAMERA_PRESETS.threeQuarter.dist,
    targetYaw: CAMERA_PRESETS.threeQuarter.yaw,
    targetPitch: CAMERA_PRESETS.threeQuarter.pitch,
    targetDist: CAMERA_PRESETS.threeQuarter.dist,
    targetX: 0,
    targetY: CAMERA_PRESETS.threeQuarter.targetY,
    targetZ: 0,
    turntable: false,
    dragging: false,
    lastX: 0,
    lastY: 0,
  };

  function setCameraPreset(presetKey, immediate = false) {
    const p = CAMERA_PRESETS[presetKey] || CAMERA_PRESETS.threeQuarter;
    camState.turntable = false;
    camState.targetYaw = p.yaw;
    camState.targetPitch = p.pitch;
    camState.targetDist = extraInstances.length ? Math.max(4.25, p.dist) : p.dist;
    camState.targetX = 0;
    camState.targetY = p.targetY;
    camState.targetZ = 0;
    if (immediate) {
      camState.yaw = camState.targetYaw;
      camState.pitch = camState.targetPitch;
      camState.dist = camState.targetDist;
      applyCamera();
    }
  }

  function applyCamera() {
    const cosP = Math.cos(camState.pitch);
    const x = Math.sin(camState.yaw) * cosP * camState.dist;
    const y = camState.targetY + Math.sin(camState.pitch) * camState.dist;
    const z = Math.cos(camState.yaw) * cosP * camState.dist;
    camera.position.set(x, y, z);
    camera.lookAt(0, camState.targetY, 0);
  }

  const dom = renderer.domElement;
  const onPointerDown = (e) => {
    camState.dragging = true;
    camState.turntable = false;
    camState.lastX = e.clientX;
    camState.lastY = e.clientY;
    dom.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e) => {
    if (!camState.dragging) return;
    const dx = e.clientX - camState.lastX;
    const dy = e.clientY - camState.lastY;
    camState.lastX = e.clientX;
    camState.lastY = e.clientY;
    camState.targetYaw -= dx * 0.0085;
    camState.targetPitch = Math.max(-0.22, Math.min(0.85, camState.targetPitch + dy * 0.006));
  };
  const onPointerUp = (e) => {
    camState.dragging = false;
    try { dom.releasePointerCapture?.(e.pointerId); } catch {}
  };
  const onWheel = (e) => {
    e.preventDefault();
    camState.targetDist = Math.max(1.6, Math.min(5.5, camState.targetDist + e.deltaY * 0.002));
  };

  dom.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  dom.addEventListener("wheel", onWheel, { passive: false });

  const syncTheme = () => {
    const light = isLightTheme();
    discMat.color.setHex(light ? 0xd9d2be : 0x1b3026);
    ringMat.color.setHex(light ? 0x2f7556 : 0x67f2b8);
    hemiLight.intensity = light ? 0.65 : 0.4;
  };
  const themeObs = new MutationObserver(syncTheme);
  themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  const resizeObs = new ResizeObserver(() => {
    const w = Math.max(320, canvasHost.clientWidth || 760);
    const h = Math.max(360, canvasHost.clientHeight || 480);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  });
  resizeObs.observe(canvasHost);

  let inView = true;
  const io = new IntersectionObserver(
    (entries) => { inView = entries.some((e) => e.isIntersecting); },
    { threshold: 0.05 },
  );
  io.observe(canvasHost);

  let rafId = 0;
  let lastTime = performance.now();
  let lastUiPush = 0;
  let disposed = false;

  function renderOneFrame(dt = 0.016) {
    if (camState.turntable && !camState.dragging) {
      camState.targetYaw += dt * 0.65;
    }
    camState.yaw += (camState.targetYaw - camState.yaw) * 0.14;
    camState.pitch += (camState.targetPitch - camState.pitch) * 0.14;
    camState.dist += (camState.targetDist - camState.dist) * 0.14;
    applyCamera();

    primary.animator.update(dt);
    for (let i = 0; i < extraInstances.length; i++) {
      extraInstances[i].animator.update(dt);
    }
    renderer.render(scene, camera);
  }

  function tick(now) {
    if (disposed) return;
    rafId = requestAnimationFrame(tick);
    if (!inView || document.hidden) {
      lastTime = now;
      return;
    }
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    renderOneFrame(dt);

    if (now - lastUiPush > 140) {
      lastUiPush = now;
      onStateTick?.(primary.animator.getState(1 + extraInstances.length));
    }
  }

  applyCamera();
  renderOneFrame(0.016);
  onStateTick?.(primary.animator.getState(1));
  rafId = requestAnimationFrame(tick);

  function dispose() {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(rafId);
    unregisterThreeDisposer(dispose);
    io.disconnect();
    resizeObs.disconnect();
    themeObs.disconnect();
    dom.removeEventListener("pointerdown", onPointerDown);
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    dom.removeEventListener("wheel", onWheel);
    setInstanceCount(1);
    primary.dispose();
    envRT.dispose();
    sharedMaterials.dispose();
    discGeom.dispose();
    discMat.dispose();
    ringGeom.dispose();
    ringMat.dispose();
    try { renderer.dispose(); } catch {}
    try { renderer.forceContextLoss(); } catch {}
    try { dom.remove(); } catch {}
  }

  registerThreeDisposer(dispose);

  return {
    primary,
    scene,
    camera,
    setCameraPreset,
    setCameraFocus(x, y, z, dist, yaw, pitch) {
      camState.turntable = false;
      camState.targetX = x;
      camState.targetY = y;
      camState.targetZ = z;
      camState.dist = camState.targetDist = dist;
      camState.yaw = camState.targetYaw = yaw;
      camState.pitch = camState.targetPitch = pitch;
      applyCamera();
    },
    setTurntable: (on) => { camState.turntable = Boolean(on); },
    getTurntable: () => camState.turntable,
    setInstanceCount,
    getInstanceCount: () => 1 + extraInstances.length,
    step: (dt) => {
      renderOneFrame(dt);
      onStateTick?.(primary.animator.getState(1 + extraInstances.length));
    },
    getState: () => primary.animator.getState(1 + extraInstances.length),
    dispose,
  };
}

export function renderRibbonRigStageSection() {
  const section = el("section", {
    class: "v2-bento-card rr-stage-section",
    id: "ribbon-3d-engine",
    "aria-label": "3D Volumetric SVG-Ribbon Mushroom Adventurer Engine",
  });

  const canvasHost = el("div", { class: "rr-canvas-host" });
  const readoutEl = el("div", { class: "rr-readout" }, "Initializing 3D Ribbon Engine…");

  const buttons = {
    view: {},
    anim: {},
    weapon: {},
    gear: {},
    body: {},
    instances: {},
    turntable: null,
  };

  let ctrl = null;

  function syncButtonStates() {
    if (!ctrl) return;
    const st = ctrl.getState();
    for (const [k, btn] of Object.entries(buttons.anim)) {
      btn.classList.toggle("is-active", st.animation === k);
    }
    const eq = new Set(st.equippedIds);
    const hasWep = eq.has("sword") || eq.has("claymore") || eq.has("staff") || eq.has("astralStaff");
    buttons.weapon.none.classList.toggle("is-active", !hasWep);
    for (const wid of ["sword", "claymore", "staff", "astralStaff"]) {
      if (buttons.weapon[wid]) buttons.weapon[wid].classList.toggle("is-active", eq.has(wid));
    }

    for (const [id, btn] of Object.entries(buttons.gear)) {
      btn.classList.toggle("is-active", eq.has(id));
    }
    for (const [id, btn] of Object.entries(buttons.body)) {
      btn.classList.toggle("is-active", st.bodyConfig === id);
    }
    const count = ctrl.getInstanceCount();
    buttons.instances[1].classList.toggle("is-active", count === 1);
    buttons.instances[3].classList.toggle("is-active", count === 3);
    if (buttons.turntable) {
      buttons.turntable.classList.toggle("is-active", ctrl.getTurntable());
    }
  }

  function updateReadout(st) {
    const equippedSummary = st.equippedIds.length
      ? st.equippedIds.map((id) => EQUIPMENT_BY_ID.get(id)?.displayName || id).join(", ")
      : "none (naked base)";
    const rSh = st.joints.rightShoulder;
    const lHip = st.joints.leftHip;
    const pickupTag = st.worldItem.state !== "none" ? ` · pickup:${st.worldItem.id}(${st.worldItem.state})` : "";
    readoutEl.textContent =
      `anim:${st.animation} · body:${st.bodyConfig} · instances:${st.stats.activeInstances} · ` +
      `ribbons:${st.stats.ribbonCount} · tris:${st.stats.triangleCount} · cache:${st.stats.cachedGeometries} (${st.stats.cacheHits} hits)` +
      `${pickupTag} | rShoulder:(${rSh.x},${rSh.z}) lHip:(${lHip.x}) | equipped: [${equippedSummary}]`;
  }

  const makeBtn = (label, onClick, extraClass = "") =>
    el("button", { type: "button", class: `rr-btn ${extraClass}`.trim(), onClick }, label);

  const viewRow = el("div", { class: "rr-btn-row" });
  for (const [key, cfg] of Object.entries(CAMERA_PRESETS)) {
    const b = makeBtn(cfg.label, () => {
      ctrl?.setCameraPreset(key);
      for (const [k, ob] of Object.entries(buttons.view)) ob.classList.toggle("is-active", k === key);
      syncButtonStates();
    });
    if (key === "threeQuarter") b.classList.add("is-active");
    buttons.view[key] = b;
    viewRow.append(b);
  }
  buttons.turntable = makeBtn("Turntable", () => {
    if (!ctrl) return;
    ctrl.setTurntable(!ctrl.getTurntable());
    syncButtonStates();
  });
  viewRow.append(buttons.turntable);

  const animRow = el("div", { class: "rr-btn-row" });
  for (const [key, label] of [
    ["idle", "Idle"],
    ["walk", "Walk"],
    ["attack", "Attack"],
  ]) {
    const b = makeBtn(label, () => {
      ctrl?.primary.animator.setAnimation(key);
      syncButtonStates();
    });
    buttons.anim[key] = b;
    animRow.append(b);
  }
  const pickupBtn = makeBtn(
    "Pick Up Sword",
    () => {
      if (!ctrl) return;
      ctrl.primary.animator.startPickup("sword", ctrl.scene);
      syncButtonStates();
    },
    "is-accent",
  );
  buttons.anim.pickup = pickupBtn;
  animRow.append(pickupBtn);

  const loadoutRow = el("div", { class: "rr-btn-row" }, [
    makeBtn("Naked Base", () => {
      ctrl?.primary.equipment.unequipAll();
      syncButtonStates();
      updateReadout(ctrl.getState());
    }),
    makeBtn("Ranger Hero", () => {
      ctrl?.primary.equipment.equipPreset("rangerHero");
      syncButtonStates();
      updateReadout(ctrl.getState());
    }, "is-accent"),
    makeBtn("Paladin Champion", () => {
      ctrl?.primary.equipment.equipPreset("paladinChampion");
      syncButtonStates();
      updateReadout(ctrl.getState());
    }, "is-accent"),
    makeBtn("Arcane Sage", () => {
      ctrl?.primary.equipment.equipPreset("arcaneSage");
      syncButtonStates();
      updateReadout(ctrl.getState());
    }, "is-accent"),
  ]);

  // ONE canonical EQUIPMENT_TABLE ({ id, displayName, slot }) feeds all weapon & gear UI buttons
  const weaponRow = el("div", { class: "rr-btn-row" });
  const noneBtn = makeBtn("None", () => {
    ctrl?.primary.equipment.replaceWeapon("none");
    syncButtonStates();
    updateReadout(ctrl.getState());
  });
  buttons.weapon.none = noneBtn;
  weaponRow.append(noneBtn);
  for (const row of EQUIPMENT_TABLE.filter((r) => r.slot === "weapon")) {
    const b = makeBtn(row.displayName, () => {
      ctrl?.primary.equipment.replaceWeapon(row.id);
      syncButtonStates();
      updateReadout(ctrl.getState());
    });
    buttons.weapon[row.id] = b;
    weaponRow.append(b);
  }

  const gearRow = el("div", { class: "rr-btn-row" });
  for (const row of EQUIPMENT_TABLE.filter((r) => r.slot !== "weapon")) {
    const b = makeBtn(row.displayName, () => {
      if (!ctrl) return;
      if (ctrl.primary.equipment.isEquipped(row.id)) ctrl.primary.equipment.unequip(row.id);
      else ctrl.primary.equipment.equip(row.id);
      syncButtonStates();
      updateReadout(ctrl.getState());
    });
    buttons.gear[row.id] = b;
    gearRow.append(b);
  }

  const bodyRow = el("div", { class: "rr-btn-row" });
  for (const cfg of Object.values(BODY_CONFIGS)) {
    const b = makeBtn(cfg.label, () => {
      ctrl?.primary.rig.applyBodyConfig(cfg.id);
      syncButtonStates();
      updateReadout(ctrl.getState());
    });
    buttons.body[cfg.id] = b;
    bodyRow.append(b);
  }
  const inst1 = makeBtn("1 Char", () => {
    ctrl?.setInstanceCount(1);
    syncButtonStates();
    updateReadout(ctrl.getState());
  });
  const inst3 = makeBtn("3 Chars (Shared Cache)", () => {
    ctrl?.setInstanceCount(3);
    syncButtonStates();
    updateReadout(ctrl.getState());
  });
  buttons.instances[1] = inst1;
  buttons.instances[3] = inst3;
  bodyRow.append(inst1, inst3);

  const controlsPanel = el("div", { class: "rr-controls" }, [
    el("div", { class: "rr-ctrl-group" }, [el("span", { class: "rr-ctrl-label" }, "3D Camera & Rotation (drag canvas to orbit)"), viewRow]),
    el("div", { class: "rr-ctrl-group" }, [el("span", { class: "rr-ctrl-label" }, "Explicit Articulation & Live World Pickup"), animRow]),
    el("div", { class: "rr-ctrl-group" }, [el("span", { class: "rr-ctrl-label" }, "Loadout & Weapon Socket (works mid-animation)"), loadoutRow, weaponRow]),
    el("div", { class: "rr-ctrl-group" }, [el("span", { class: "rr-ctrl-label" }, "Modular Storybook Gear (13 sockets)"), gearRow]),
    el("div", { class: "rr-ctrl-group" }, [el("span", { class: "rr-ctrl-label" }, "Body Config & Multi-Character Instancing"), bodyRow]),
  ]);

  section.append(
    el("header", { class: "v2-card-head rr-head" }, [
      el("div", { class: "rr-title-wrap" }, [
        el("span", { class: "v2-kicker" }, "Procedural 3D Volumetric SVG-Ribbon Character Engine"),
        el("h2", { class: "rr-title" }, "Mushroom Adventurer · Sculptural Ribbon Geometry · 17 Joints · 13 Sockets · 19 Handcrafted Gear Variants"),
      ]),
      el("span", { class: "v2-pill is-good" }, "Three.js r170 · Zero-Alloc Loop"),
    ]),
    el("div", { class: "rr-layout" }, [canvasHost, controlsPanel]),
    readoutEl,
  );

  queueMicrotask(() => {
    ctrl = mountRibbonRigCanvas(canvasHost, (st) => {
      updateReadout(st);
      syncButtonStates();
    });
    syncButtonStates();
    window.__ribbonStage = {
      ...ctrl,
      syncUi: () => {
        syncButtonStates();
        updateReadout(ctrl.getState());
      },
    };
  });

  return section;
}
