/**
 * Explicit, Inspectable Articulated Kinematics & Live World Weapon Pickup
 * calibrated for the Chibi Mushroom Adventurer (pelvis y = 0.28, height ~1.38).
 */

import { getGeometryCacheStats } from "./ribbon-geometry.js";
import { buildEquipmentPartGroup } from "./ribbon-equipment.js";

const TRACKED_JOINTS = [
  "pelvis",
  "torso",
  "neck",
  "head",
  "leftShoulder",
  "leftElbow",
  "leftWrist",
  "rightShoulder",
  "rightElbow",
  "rightWrist",
  "leftHip",
  "leftKnee",
  "leftAnkle",
  "rightHip",
  "rightKnee",
  "rightAnkle",
];

const BASE_PELVIS_Y = 0.36;
const CAP_JAUNTY_TILT_Z = 0.028; // subtle ~1.6 deg organic charm tilt

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp01(x) {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function smoothstep(t) {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

function easeOutExpo(t) {
  const c = clamp01(t);
  return c >= 1 ? 1 : 1 - Math.pow(2, -10 * c);
}

function easeInQuart(t) {
  const c = clamp01(t);
  return c * c * c * c;
}

function easeOutBack(t) {
  const c = clamp01(t);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
}

const CHOREO_ONE_SHOT_DEFAULTS = {
  stance_step: 0.60,
  feint: 0.50,
  slash_sweep: 0.54,
  slash_upper: 0.52,
  heavy_cleave: 0.78,
  flurry: 0.68,
  thrust_lunge: 0.50,
  spin_kick: 0.58,
  quick_shot: 0.44,
  parry: 0.48,
  clash_lock: 0.72,
  dodge_duck: 0.48,
  dodge_backflip: 0.60,
  guard_break: 0.68,
  hit_heavy: 0.58,
  finisher_strike: 0.80,
};

const EXT_ONLY_STATES = new Set([
  "run", "jump", "cast", "hit", "victory",
  ...Object.keys(CHOREO_ONE_SHOT_DEFAULTS),
]);
const LOOP_STATES = new Set(["idle", "walk", "run"]);
const ONE_SHOT_DEFAULTS = {
  jump: 1.1, attack: 1.1, cast: 1.2, hit: 0.7, victory: 1.4,
  ...CHOREO_ONE_SHOT_DEFAULTS,
};
const ANIM_ALIASES = { attack_slash: "attack", attack_cast: "cast", hurt: "hit" };
export const ANIMATION_STATES = Object.freeze([
  "idle", "walk", "run", "jump", "attack", "attack_slash", "cast", "attack_cast", "hit", "hurt", "victory",
  ...Object.keys(CHOREO_ONE_SHOT_DEFAULTS),
]);

export function createRibbonAnimator(THREE, rig, equipment, materialLibrary) {
  let animation = "idle";
  let phase = 0;
  let attackProgress = 0;
  let pickupProgress = 0;

  // ---- Extended procedural state machine (smooth cross-faded) ----
  let resumeLoop = "idle";      // looping state to return to after a one-shot
  let oneShot = null;           // active one-shot name
  let oneShotT = 0;
  let oneShotDur = 1;
  let extActive = false;        // true while an extended state owns the pose
  let blendRate = 12;
  let extPhase = 0;
  let fightStyle = null;
  const poseTarget = {};
  const poseCurrent = {};
  for (const n of TRACKED_JOINTS) {
    poseTarget[n] = [0, 0, 0];
    poseCurrent[n] = [0, 0, 0];
  }
  const pelvisTarget = [0, BASE_PELVIS_Y, 0];
  const pelvisCurrent = [0, BASE_PELVIS_Y, 0];
  let poseSynced = false;

  const worldItem = {
    id: null,
    state: "none",
    node: null,
    pedestal: null,
    position: { x: -0.22, y: 0.14, z: 0.36 },
  };

  const jointSnapshot = {};
  for (const name of TRACKED_JOINTS) {
    jointSnapshot[name] = { x: 0, y: 0, z: 0 };
  }

  function resetJoints() {
    const j = rig.joints;
    j.pelvis.position.set(0, BASE_PELVIS_Y, 0);
    j.pelvis.rotation.set(0, 0, 0);
    j.torso.rotation.set(0, 0, 0);
    j.neck.rotation.set(0, 0, 0);
    j.head.rotation.set(0, 0, CAP_JAUNTY_TILT_Z);
    j.leftShoulder.rotation.set(0, 0, 0);
    j.leftElbow.rotation.set(0, 0, 0);
    j.leftWrist.rotation.set(0, 0, 0);
    j.rightShoulder.rotation.set(0, 0, 0);
    j.rightElbow.rotation.set(0, 0, 0);
    j.rightWrist.rotation.set(0, 0, 0);
    j.leftHip.rotation.set(0, 0, 0);
    j.leftKnee.rotation.set(0, 0, 0);
    j.leftAnkle.rotation.set(0, 0, 0);
    j.rightHip.rotation.set(0, 0, 0);
    j.rightKnee.rotation.set(0, 0, 0);
    j.rightAnkle.rotation.set(0, 0, 0);
  }

  function clearWorldItem(worldParent) {
    if (worldItem.node && worldItem.node.parent && worldItem.state !== "held") {
      worldItem.node.parent.remove(worldItem.node);
    }
    if (worldItem.pedestal && worldItem.pedestal.parent) {
      worldItem.pedestal.parent.remove(worldItem.pedestal);
    }
    if (worldParent && worldItem.pedestal && worldItem.pedestal.parent === worldParent) {
      worldParent.remove(worldItem.pedestal);
    }
    worldItem.node = null;
    worldItem.pedestal = null;
    worldItem.id = null;
    worldItem.state = "none";
  }

  function startPickup(weaponId = "sword", worldParent = null) {
    const parent = worldParent || rig.root.parent || rig.root;
    clearWorldItem(parent);

    equipment.unequip("sword");
    equipment.unequip("staff");

    const weaponNode = buildEquipmentPartGroup(THREE, weaponId, 0, materialLibrary);
    weaponNode.position.set(worldItem.position.x, worldItem.position.y, worldItem.position.z);
    weaponNode.rotation.set(Math.PI * 0.44, 0.35, -0.2);
    parent.add(weaponNode);

    const ringGeom = new THREE.RingGeometry(0.11, 0.17, 24);
    ringGeom.rotateX(-Math.PI * 0.5);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x67f2b8,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
    });
    const pedestal = new THREE.Mesh(ringGeom, ringMat);
    pedestal.name = "pickup_pedestal";
    pedestal.position.set(worldItem.position.x, 0.006, worldItem.position.z);
    parent.add(pedestal);

    worldItem.id = weaponId;
    worldItem.state = "ground";
    worldItem.node = weaponNode;
    worldItem.pedestal = pedestal;

    animation = "pickup";
    pickupProgress = 0;
    oneShot = null;
    extActive = false;
    poseSynced = false;
    return worldItem;
  }

  function setAnimation(nextAnim) {
    const canon = ANIM_ALIASES[nextAnim] || nextAnim;
    if (EXT_ONLY_STATES.has(canon) || (canon !== nextAnim)) {
      setState(nextAnim);
      return;
    }
    if (nextAnim !== "idle" && nextAnim !== "walk" && nextAnim !== "attack" && nextAnim !== "pickup") return;
    oneShot = null;
    extActive = false;
    resumeLoop = nextAnim === "walk" ? "walk" : "idle";
    animation = nextAnim;
    if (nextAnim === "attack") attackProgress = 0;
    if (nextAnim === "pickup") pickupProgress = 0;
  }


  // =========================================================================
  // Extended procedural animation library
  // =========================================================================
  function weaponKind() {
    if (!equipment.slotMap?.has("weapon")) return "none";
    const id = (equipment.slotMap.get("weapon")?.id || "").toLowerCase();
    return id.includes("staff") ? "staff" : "sword";
  }
  function hasShield() {
    return Boolean(equipment.slotMap?.has("shield"));
  }

  function stanceArms(P, breath, kind) {
    P.leftShoulder = [0.08 + breath * 0.025, 0.08, 0.26];
    P.leftElbow = [-0.30 - breath * 0.035, 0, 0];
    P.leftWrist = [0, 0, 0];
    if (kind === "staff") {
      P.rightShoulder = [-0.18 + breath * 0.02, -0.08, -0.36];
      P.rightElbow = [-0.42 - breath * 0.02, 0, 0];
      P.rightWrist = [0.56, 0.04, 0.28];
    } else if (kind === "sword") {
      P.rightShoulder = [0.16 + breath * 0.02, -0.14, -0.30];
      P.rightElbow = [-0.26 - breath * 0.03, 0, 0];
      P.rightWrist = [2.08, 0.14, 0.26];
    } else {
      P.rightShoulder = [-0.06 + breath * 0.025, -0.08, -0.26];
      P.rightElbow = [-0.32 - breath * 0.035, 0, 0];
      P.rightWrist = [0.08, 0, 0];
    }
  }

  function stanceLegs(P) {
    P.leftHip = [-0.02, 0.14, 0.09];
    P.leftKnee = [0.04, 0, 0];
    P.leftAnkle = [-0.02, 0, -0.09];
    P.rightHip = [-0.02, -0.14, -0.09];
    P.rightKnee = [0.04, 0, 0];
    P.rightAnkle = [-0.02, 0, 0.09];
  }

  function computeExtendedPose(state, t, P, pel) {
    const kind = weaponKind();
    pel[0] = 0; pel[1] = BASE_PELVIS_Y; pel[2] = 0;
    if (state === "idle") {
      const breath = Math.sin(t * (fightStyle === "flurry_brawler" ? 5.6 : fightStyle === "nimble_acrobat" ? 4.4 : 2.6));
      const sway = Math.sin(t * (fightStyle === "flurry_brawler" ? 2.8 : 1.4));
      if (fightStyle === "blade_duelist") {
        // Coiled fencer/duelist ready guard: angled torso, blade forward-high, springy knees
        pel[1] = BASE_PELVIS_Y - 0.022 + breath * 0.009;
        P.pelvis = [0.06, -0.34 + sway * 0.05, 0];
        P.torso = [0.08 + breath * 0.02, -0.22 + sway * 0.05, 0];
        P.neck = [-0.04, 0.24, 0];
        P.head = [-0.02, 0.30, CAP_JAUNTY_TILT_Z];
        P.leftShoulder = [-0.38, 0.22, 0.42];
        P.leftElbow = [-0.85, 0, 0];
        P.leftWrist = [0.1, 0, 0];
        P.rightShoulder = [-0.72 + breath * 0.04, -0.22, -0.18];
        P.rightElbow = [-0.62 - breath * 0.04, 0, 0];
        P.rightWrist = [kind === "sword" ? 1.15 : 0.32, 0.1, 0.18];
        P.leftHip = [-0.24, 0.22, 0.12]; P.leftKnee = [0.42, 0, 0]; P.leftAnkle = [-0.18, 0, -0.10];
        P.rightHip = [0.18, -0.22, -0.12]; P.rightKnee = [0.32, 0, 0]; P.rightAnkle = [-0.22, 0, 0.10];
      } else if (fightStyle === "flurry_brawler") {
        // Bobbing martial-arts guard: low rhythmic bounce, raised fists/knuckles, chin tucked
        const bounce = Math.abs(breath);
        pel[1] = BASE_PELVIS_Y - 0.038 + bounce * 0.022;
        P.pelvis = [0.10, -0.22 + sway * 0.12, sway * 0.04];
        P.torso = [0.18, -0.18 + sway * 0.14, -sway * 0.04];
        P.neck = [-0.08, 0.18, 0];
        P.head = [0.06, 0.20, CAP_JAUNTY_TILT_Z];
        P.leftShoulder = [-0.92 + breath * 0.10, 0.28, 0.24];
        P.leftElbow = [-1.45 - breath * 0.08, 0, 0];
        P.leftWrist = [0.22, 0, 0];
        P.rightShoulder = [-0.78 - breath * 0.10, -0.28, -0.24];
        P.rightElbow = [-1.35 + breath * 0.08, 0, 0];
        P.rightWrist = [kind === "sword" ? 1.45 : 0.25, 0, 0];
        P.leftHip = [-0.30, 0.18, 0.14]; P.leftKnee = [0.56, 0, 0]; P.leftAnkle = [-0.26, 0, -0.12];
        P.rightHip = [0.20, -0.18, -0.14]; P.rightKnee = [0.46, 0, 0]; P.rightAnkle = [-0.30, 0, 0.12];
      } else if (fightStyle === "heavy_breaker") {
        // Wide grounded powerhouse stance: heavy weapon rested high/ready, deep center of gravity
        pel[1] = BASE_PELVIS_Y - 0.030 + breath * 0.008;
        P.pelvis = [0.05, -0.16 + sway * 0.04, 0];
        P.torso = [0.06 + breath * 0.02, -0.14 + sway * 0.04, 0];
        P.neck = [-0.03, 0.14, 0];
        P.head = [0.02, 0.16, CAP_JAUNTY_TILT_Z];
        P.leftShoulder = [-0.25, 0.18, 0.44];
        P.leftElbow = [-0.75, 0, 0];
        P.leftWrist = [0, 0, 0];
        P.rightShoulder = [-1.38 + breath * 0.03, -0.16, -0.44];
        P.rightElbow = [-1.05, 0, 0];
        P.rightWrist = [kind === "sword" ? 0.52 : 0.35, 0.08, 0.22];
        P.leftHip = [-0.22, 0.24, 0.20]; P.leftKnee = [0.46, 0, 0]; P.leftAnkle = [-0.24, 0, -0.18];
        P.rightHip = [0.16, -0.24, -0.20]; P.rightKnee = [0.40, 0, 0]; P.rightAnkle = [-0.26, 0, 0.18];
      } else if (fightStyle === "nimble_acrobat") {
        // Low springy crouched ninja/rogue stance, poised to pounce or flip
        pel[1] = BASE_PELVIS_Y - 0.062 + Math.abs(breath) * 0.016;
        P.pelvis = [0.22, -0.28 + sway * 0.08, 0];
        P.torso = [0.30, -0.22 + sway * 0.08, 0];
        P.neck = [-0.18, 0.24, 0];
        P.head = [-0.14, 0.26, CAP_JAUNTY_TILT_Z];
        P.leftShoulder = [-0.45, 0.22, 0.52];
        P.leftElbow = [-0.88, 0, 0];
        P.leftWrist = [0.15, 0, 0];
        P.rightShoulder = [0.42 + breath * 0.05, -0.18, -0.48];
        P.rightElbow = [-0.62, 0, 0];
        P.rightWrist = [kind === "sword" ? 2.25 : 0.3, 0.1, 0.2];
        P.leftHip = [-0.46, 0.20, 0.16]; P.leftKnee = [0.84, 0, 0]; P.leftAnkle = [-0.38, 0, -0.14];
        P.rightHip = [0.28, -0.20, -0.16]; P.rightKnee = [0.68, 0, 0]; P.rightAnkle = [-0.42, 0, 0.14];
      } else if (fightStyle === "arcane_gunfu") {
        // Poised hybrid gun-fu/mystic stance: off-hand aimed forward, weapon angled low-ready
        pel[1] = BASE_PELVIS_Y - 0.015 + breath * 0.012;
        P.pelvis = [0.04, 0.24 + sway * 0.05, 0];
        P.torso = [0.04 + breath * 0.02, 0.22 + sway * 0.05, 0];
        P.neck = [-0.03, -0.20, 0];
        P.head = [-0.02, -0.24, CAP_JAUNTY_TILT_Z];
        P.leftShoulder = [-0.95 + breath * 0.04, -0.14, 0.18];
        P.leftElbow = [-0.36, 0, 0];
        P.leftWrist = [-0.15, 0, 0];
        P.rightShoulder = [-0.32 + breath * 0.03, -0.14, -0.38];
        P.rightElbow = [-0.72, 0, 0];
        P.rightWrist = [kind === "staff" ? 0.42 : 1.55, 0.08, 0.22];
        P.leftHip = [-0.18, 0.16, 0.10]; P.leftKnee = [0.32, 0, 0]; P.leftAnkle = [-0.14, 0, -0.09];
        P.rightHip = [0.16, -0.16, -0.10]; P.rightKnee = [0.28, 0, 0]; P.rightAnkle = [-0.18, 0, 0.09];
      } else {
        pel[1] = BASE_PELVIS_Y + breath * 0.01;
        P.pelvis = [0, sway * 0.04, 0];
        P.torso = [breath * 0.025, sway * 0.05, 0];
        P.neck = [-breath * 0.02, 0, 0];
        P.head = [Math.sin(t * 1.6) * 0.04, Math.sin(t * 0.95) * 0.1, CAP_JAUNTY_TILT_Z + sway * 0.02];
        stanceArms(P, breath, kind);
        stanceLegs(P);
      }
    } else if (state === "walk" || state === "run") {
      const run = state === "run";
      const w = t * (run ? 9.4 : 6.2);
      const sinW = Math.sin(w);
      const cosW = Math.cos(w);
      const bob = Math.abs(sinW) * (run ? 0.06 : 0.038);
      pel[1] = BASE_PELVIS_Y + bob - (run ? 0.012 : 0);
      P.pelvis = [run ? 0.1 : 0.05, -sinW * (run ? 0.18 : 0.14), cosW * 0.07];
      P.torso = [run ? 0.24 : 0.08, sinW * (run ? 0.26 : 0.20), -cosW * 0.05];
      P.neck = [-0.04 - (run ? 0.12 : 0), -sinW * 0.08, 0];
      P.head = [-0.03 + Math.abs(cosW) * (run ? 0.07 : 0.04), -sinW * 0.10, CAP_JAUNTY_TILT_Z + cosW * 0.06];
      const amp = run ? 0.86 : 0.58;
      const lHip = sinW * amp;
      const rHip = -sinW * amp;
      const kneeAmp = run ? 1.0 : 0.65;
      const lKnee = Math.max(0.06, -cosW * kneeAmp + (run ? 0.42 : 0.16));
      const rKnee = Math.max(0.06, cosW * kneeAmp + (run ? 0.42 : 0.16));
      P.leftHip = [lHip, 0, 0.05];
      P.leftKnee = [lKnee, 0, 0];
      P.leftAnkle = [-lHip * 0.35 - lKnee * 0.35, 0, 0];
      P.rightHip = [rHip, 0, -0.05];
      P.rightKnee = [rKnee, 0, 0];
      P.rightAnkle = [-rHip * 0.35 - rKnee * 0.35, 0, 0];
      const armAmp = run ? 0.8 : 0.56;
      // Left arm swings opposite the left leg; shield arm stays braced for Knight
      const shieldBrace = hasShield() ? 0.45 : 1;
      P.leftShoulder = [-sinW * armAmp * shieldBrace + (hasShield() ? 0.22 : 0), 0, 0.22 + (hasShield() ? 0.08 : 0)];
      P.leftElbow = [-0.32 - Math.max(0, sinW) * 0.36 * shieldBrace - (hasShield() ? 0.25 : 0), 0, 0];
      P.leftWrist = [0.05, 0, 0];
      if (kind === "staff") {
        // upright staff carry: small swing, staff stays vertical via wrist
        P.rightShoulder = [-0.18 + sinW * armAmp * 0.35, -0.08, -0.36];
        P.rightElbow = [-0.42, 0, 0];
        P.rightWrist = [0.56, 0.04, 0.28];
      } else if (kind === "sword") {
        P.rightShoulder = [0.16 + sinW * armAmp * 0.45, -0.14, -0.30];
        P.rightElbow = [-0.26 - Math.max(0, -sinW) * 0.3, 0, 0];
        P.rightWrist = [2.08, 0.14, 0.26];
      } else {
        P.rightShoulder = [sinW * armAmp, 0, -0.22];
        P.rightElbow = [-0.32 - Math.max(0, -sinW) * 0.36, 0, 0];
        P.rightWrist = [0.14, 0, 0];
      }
    } else if (state === "jump") {
      const p = clamp01(oneShotT / oneShotDur);
      let py = 0, crouch = 0, knee = 0.04, armUp = 0, tuck = 0, squash = 0;
      if (p < 0.18) { // anticipation crouch
        const k = smoothstep(p / 0.18);
        crouch = k; knee = lerp(0.04, 0.95, k);
      } else if (p < 0.40) { // launch stretch
        const k = smoothstep((p - 0.18) / 0.22);
        crouch = 1 - k; knee = lerp(0.95, 0.05, k); armUp = k;
        py = Math.sin(k * Math.PI * 0.5) * 0.26;
      } else if (p < 0.70) { // mid-air knee tuck
        const k = (p - 0.40) / 0.30;
        py = 0.26 + Math.sin(k * Math.PI) * 0.10;
        tuck = Math.sin(k * Math.PI);
        armUp = 1;
        knee = 0.05 + tuck * 1.25;
      } else if (p < 0.86) { // landing squash
        const k = smoothstep((p - 0.70) / 0.16);
        py = 0.26 * (1 - k);
        squash = k; knee = lerp(0.3, 0.9, k); armUp = 1 - k;
      } else { // recover
        const k = smoothstep((p - 0.86) / 0.14);
        squash = 1 - k; knee = lerp(0.9, 0.04, k);
      }
      pel[1] = BASE_PELVIS_Y - crouch * 0.11 - squash * 0.10 + py;
      P.pelvis = [crouch * 0.12 + squash * 0.08, 0, 0];
      P.torso = [crouch * 0.22 + squash * 0.18 - armUp * 0.06, 0, 0];
      P.neck = [-crouch * 0.1, 0, 0];
      P.head = [-armUp * 0.12 + squash * 0.1, 0, CAP_JAUNTY_TILT_Z];
      P.leftHip = [-0.02 - tuck * 0.95 - crouch * 0.55 - squash * 0.5, 0.1, 0.09];
      P.rightHip = [-0.02 - tuck * 0.95 - crouch * 0.55 - squash * 0.5, -0.1, -0.09];
      P.leftKnee = [knee + tuck * 0.3, 0, 0];
      P.rightKnee = [knee + tuck * 0.3, 0, 0];
      P.leftAnkle = [-0.02 + tuck * 0.5 - py * 0.6, 0, -0.09];
      P.rightAnkle = [-0.02 + tuck * 0.5 - py * 0.6, 0, 0.09];
      P.leftShoulder = [0.08 - crouch * 0.5 - armUp * 2.55, 0.08, 0.26 + armUp * 0.35 + crouch * 0.3];
      P.rightShoulder = [0.0 - crouch * 0.5 - armUp * 2.45, -0.08, -0.26 - armUp * 0.35 - crouch * 0.3];
      P.leftElbow = [-0.30, 0, 0];
      P.rightElbow = [-0.30, 0, 0];
      P.leftWrist = [0, 0, 0];
      P.rightWrist = kind === "sword" ? [lerp(2.08, 0.2, armUp), 0.14 * (1 - armUp), 0.26 * (1 - armUp)] : kind === "staff" ? [0.56, 0.04, 0.28] : [0.08, 0, 0];
    } else if (state === "attack") {
      const p = clamp01(oneShotT / oneShotDur);
      let torsoY = 0, torsoX = 0, rShX = 0, rShZ = -0.24, rElX = -0.35, rWrX = 0.1, lShX = 0.2, lElX = -0.5, crouch = 0;
      if (p < 0.32) {
        const k = smoothstep(p / 0.32);
        torsoY = lerp(0, -0.52, k); torsoX = lerp(0, -0.10, k);
        rShX = lerp(-0.08, -2.05, k); rShZ = lerp(-0.24, -0.55, k); rElX = lerp(-0.34, -0.78, k); rWrX = lerp(0.1, -0.3, k);
        lShX = lerp(0.1, -0.45, k); lElX = lerp(-0.28, -0.85, k); crouch = lerp(0, 0.025, k);
      } else if (p < 0.58) {
        const k = smoothstep((p - 0.32) / 0.26);
        torsoY = lerp(-0.52, 0.62, k); torsoX = lerp(-0.10, 0.22, k);
        rShX = lerp(-2.05, 0.70, k); rShZ = lerp(-0.55, 0.18, k); rElX = lerp(-0.78, -0.10, k); rWrX = lerp(-0.3, 0.48, k);
        lShX = lerp(-0.45, 0.36, k); lElX = lerp(-0.85, -0.40, k); crouch = lerp(0.025, 0.045, k);
      } else {
        const k = smoothstep((p - 0.58) / 0.42);
        torsoY = lerp(0.62, 0, k); torsoX = lerp(0.22, 0, k);
        rShX = lerp(0.70, -0.08, k); rShZ = lerp(0.18, -0.24, k); rElX = lerp(-0.10, -0.34, k); rWrX = lerp(0.48, 0.1, k);
        lShX = lerp(0.36, 0.1, k); lElX = lerp(-0.40, -0.28, k); crouch = lerp(0.045, 0, k);
      }
      pel[1] = BASE_PELVIS_Y - crouch;
      P.pelvis = [crouch * 0.8, torsoY * 0.35, 0];
      P.torso = [torsoX, torsoY, 0];
      P.neck = [-torsoX * 0.35, -torsoY * 0.35, 0];
      P.head = [-torsoX * 0.25, -torsoY * 0.42, CAP_JAUNTY_TILT_Z];
      P.rightShoulder = [rShX, 0, rShZ];
      P.rightElbow = [rElX, 0, 0];
      P.rightWrist = [kind === "sword" ? rWrX + 1.2 : rWrX, 0, 0];
      const brace = hasShield() ? smoothstep(Math.min(1, p / 0.32)) * (p > 0.85 ? 1 - smoothstep((p - 0.85) / 0.15) : 1) : 0;
      P.leftShoulder = [lShX + brace * 0.35, 0, 0.28 - brace * 0.12];
      P.leftElbow = [lElX - brace * 0.25, 0, 0];
      P.leftWrist = [0, 0, 0];
      P.leftHip = [-0.22 - crouch * 2.5, 0, 0.08];
      P.leftKnee = [0.34 + crouch * 4.5, 0, 0];
      P.leftAnkle = [-0.12 - crouch * 2.0, 0, 0];
      P.rightHip = [0.22 - crouch * 2.0, 0, -0.08];
      P.rightKnee = [0.30 + crouch * 4.0, 0, 0];
      P.rightAnkle = [-0.18 - crouch * 2.0, 0, 0];
    } else if (state === "cast") {
      const p = clamp01(oneShotT / oneShotDur);
      let raise = 0, thrust = 0;
      if (p < 0.35) raise = smoothstep(p / 0.35);
      else if (p < 0.55) { raise = 1; thrust = smoothstep((p - 0.35) / 0.20); }
      else if (p < 0.75) { raise = 1; thrust = 1; }
      else { const k = smoothstep((p - 0.75) / 0.25); raise = 1 - k; thrust = 1 - k; }
      pel[1] = BASE_PELVIS_Y - thrust * 0.015;
      pel[2] = thrust * 0.03;
      P.pelvis = [0, -raise * 0.15 + thrust * 0.2, 0];
      P.torso = [-raise * 0.08 + thrust * 0.14, -raise * 0.18 + thrust * 0.22, 0];
      P.neck = [raise * 0.05, 0, 0];
      P.head = [-raise * 0.16 - thrust * 0.04, 0, CAP_JAUNTY_TILT_Z];
      P.rightShoulder = [lerp(kind === "staff" ? -0.18 : 0.1, -1.35, raise) + thrust * 0.35, -0.08, -0.34 + raise * 0.1];
      P.rightElbow = [lerp(-0.35, -1.25, raise) + thrust * 1.05, 0, 0];
      P.rightWrist = kind === "staff" ? [0.56 - thrust * 0.5, 0.04, 0.28] : [0.2, 0, 0];
      P.leftShoulder = [-raise * 0.55 - thrust * 0.35, 0.08, 0.30 + thrust * 0.2];
      P.leftElbow = [-0.35 - raise * 0.3, 0, 0];
      P.leftWrist = [0, 0, 0];
      stanceLegs(P);
    } else if (state === "hit") {
      const p = clamp01(oneShotT / oneShotDur);
      const k = p < 0.25 ? smoothstep(p / 0.25) : 1 - smoothstep((p - 0.25) / 0.75);
      const flail = Math.sin(p * Math.PI * 3) * k;
      pel[1] = BASE_PELVIS_Y - k * 0.03;
      pel[2] = -k * 0.07;
      P.pelvis = [-k * 0.12, 0, flail * 0.05];
      P.torso = [-k * 0.38, k * 0.12, flail * 0.08];
      P.neck = [-k * 0.1, 0, 0];
      P.head = [-k * 0.30, k * 0.1, CAP_JAUNTY_TILT_Z + flail * 0.1];
      P.leftShoulder = [-k * 0.7 + flail * 0.3, 0, 0.26 + k * 0.55];
      P.leftElbow = [-0.30 - k * 0.3, 0, 0];
      P.leftWrist = [0, 0, 0];
      P.rightShoulder = [-k * 0.6 - flail * 0.3, 0, -0.26 - k * 0.55];
      P.rightElbow = [-0.32 - k * 0.3, 0, 0];
      P.rightWrist = kind === "sword" ? [2.08 - k * 0.6, 0.14, 0.26] : kind === "staff" ? [0.56, 0.04, 0.28] : [0.08, 0, 0];
      P.leftHip = [-0.02 - k * 0.25, 0.14, 0.09];
      P.leftKnee = [0.04 + k * 0.35, 0, 0];
      P.leftAnkle = [-0.02, 0, -0.09];
      P.rightHip = [-0.02 + k * 0.3, -0.14, -0.09];
      P.rightKnee = [0.04 + k * 0.2, 0, 0];
      P.rightAnkle = [-0.02, 0, 0.09];
    } else if (state === "victory") {
      const p = clamp01(oneShotT / oneShotDur);
      const hop = Math.abs(Math.sin(p * Math.PI * 2));
      const env = Math.sin(Math.min(1, p * 1.15) * Math.PI);
      const up = smoothstep(Math.min(1, p / 0.2)) * (p > 0.85 ? 1 - smoothstep((p - 0.85) / 0.15) : 1);
      pel[1] = BASE_PELVIS_Y + hop * 0.14 * env - (1 - hop) * 0.03 * env;
      P.pelvis = [0, 0, Math.sin(p * Math.PI * 4) * 0.06 * env];
      P.torso = [-0.08 * up, 0, 0];
      P.neck = [0, 0, 0];
      P.head = [-0.14 * up, 0, CAP_JAUNTY_TILT_Z];
      P.leftShoulder = [lerp(0.08, -2.7, up), 0.08, lerp(0.26, 0.55, up)];
      P.rightShoulder = [lerp(0.0, -2.7, up), -0.08, lerp(-0.26, -0.55, up)];
      P.leftElbow = [-0.30 + up * 0.1, 0, 0];
      P.rightElbow = [-0.30 + up * 0.1, 0, 0];
      P.leftWrist = [0, 0, 0];
      P.rightWrist = kind === "sword" ? [lerp(2.08, 0.1, up), 0.14 * (1 - up), 0.26 * (1 - up)] : kind === "staff" ? [0.56, 0.04, 0.28] : [0.08, 0, 0];
      P.leftHip = [-0.02 - hop * 0.35 * env, 0.14, 0.09];
      P.rightHip = [-0.02 - hop * 0.35 * env, -0.14, -0.09];
      P.leftKnee = [0.04 + hop * 0.6 * env, 0, 0];
      P.rightKnee = [0.04 + hop * 0.6 * env, 0, 0];
      P.leftAnkle = [-0.02 + hop * 0.3 * env, 0, -0.09];
      P.rightAnkle = [-0.02 + hop * 0.3 * env, 0, 0.09];
    } else if (state === "stance_step") {
      // Measured martial-arts footsies: squared guard, subtle weight shift & probe step
      const p = clamp01(oneShotT / oneShotDur);
      const shift = Math.sin(p * Math.PI);
      const breath = Math.sin(p * Math.PI * 2);
      pel[1] = BASE_PELVIS_Y - 0.036 - shift * 0.018;
      pel[2] = shift * 0.035;
      P.pelvis = [0.09 + shift * 0.04, -0.32 + breath * 0.08, 0];
      P.torso = [0.12 + shift * 0.05, -0.26 + breath * 0.08, 0];
      P.neck = [-0.06, 0.24, 0];
      P.head = [-0.03, 0.28, CAP_JAUNTY_TILT_Z];
      P.rightShoulder = [-0.88 - shift * 0.14, -0.18, -0.24];
      P.rightElbow = [-0.82 - shift * 0.10, 0, 0];
      P.rightWrist = [kind === "sword" ? 1.05 : 0.30, 0.08, 0.18];
      P.leftShoulder = [-0.58 - shift * 0.12, 0.24, 0.36];
      P.leftElbow = [-1.05, 0, 0];
      P.leftWrist = [0.14, 0, 0];
      P.leftHip = [-0.28 - shift * 0.10, 0.20, 0.14]; P.leftKnee = [0.54 + shift * 0.16, 0, 0]; P.leftAnkle = [-0.24, 0, -0.12];
      P.rightHip = [0.22 + shift * 0.08, -0.20, -0.14]; P.rightKnee = [0.40 + shift * 0.12, 0, 0]; P.rightAnkle = [-0.24, 0, 0.12];
    } else if (state === "feint") {
      // Brief coiled tension / fake-out bob before an explosive burst
      const p = clamp01(oneShotT / oneShotDur);
      const coil = p < 0.48 ? easeOutExpo(p / 0.48) : 1 - smoothstep((p - 0.48) / 0.52);
      const fake = Math.sin(p * Math.PI * 2) * 0.25;
      pel[1] = BASE_PELVIS_Y - coil * 0.065;
      pel[2] = coil * 0.055;
      P.pelvis = [coil * 0.18, -coil * 0.42 + fake, 0];
      P.torso = [coil * 0.26, -coil * 0.38 + fake, -coil * 0.08];
      P.neck = [-coil * 0.14, coil * 0.35, 0];
      P.head = [-coil * 0.12, coil * 0.42, CAP_JAUNTY_TILT_Z];
      P.rightShoulder = [-0.95 * coil - 0.1, -0.25 * coil, -0.45 * coil - 0.22];
      P.rightElbow = [-1.05 * coil - 0.3, 0, 0];
      P.rightWrist = [kind === "sword" ? lerp(1.5, 0.85, coil) : 0.25, 0.1, 0.18];
      P.leftShoulder = [-0.65 * coil + 0.05, 0.25 * coil, 0.38];
      P.leftElbow = [-1.1 * coil - 0.3, 0, 0];
      P.leftWrist = [0.1, 0, 0];
      P.leftHip = [-0.36 * coil - 0.1, 0.18, 0.14]; P.leftKnee = [0.72 * coil + 0.16, 0, 0]; P.leftAnkle = [-0.34 * coil, 0, -0.12];
      P.rightHip = [0.24 * coil + 0.06, -0.18, -0.14]; P.rightKnee = [0.58 * coil + 0.14, 0, 0]; P.rightAnkle = [-0.32 * coil, 0, 0.12];
    } else if (state === "slash_sweep") {
      // Wide horizontal sweeping slash: deep wind-up -> blinding torso whip -> dramatic follow-through
      const p = clamp01(oneShotT / oneShotDur);
      let torsoY = 0, torsoX = 0, rShX = -0.2, rShY = 0, rShZ = -0.35, rElX = -0.4, rWrX = 0.2, lShX = 0.1, lElX = -0.4, crouch = 0, fwd = 0;
      if (p < 0.30) {
        const k = easeInQuart(p / 0.30);
        torsoY = lerp(0, -1.08, k); torsoX = lerp(0, -0.08, k);
        rShX = lerp(-0.2, -1.35, k); rShY = lerp(0, -0.75, k); rShZ = lerp(-0.35, -1.15, k); rElX = lerp(-0.4, -0.72, k); rWrX = lerp(0.2, -0.35, k);
        lShX = lerp(0.1, -0.85, k); lElX = lerp(-0.4, -1.05, k); crouch = lerp(0, 0.055, k); fwd = lerp(0, -0.04, k);
      } else if (p < 0.54) {
        const k = easeOutExpo((p - 0.30) / 0.24);
        torsoY = lerp(-1.08, 1.24, k); torsoX = lerp(-0.08, 0.28, k);
        rShX = lerp(-1.35, -0.95, k); rShY = lerp(-0.75, 1.35, k); rShZ = lerp(-1.15, 0.72, k); rElX = lerp(-0.72, -0.08, k); rWrX = lerp(-0.35, 0.65, k);
        lShX = lerp(-0.85, 0.65, k); lElX = lerp(-1.05, -0.45, k); crouch = lerp(0.055, 0.075, k); fwd = lerp(-0.04, 0.14, k);
      } else {
        const k = smoothstep((p - 0.54) / 0.46);
        torsoY = lerp(1.24, 0, k); torsoX = lerp(0.28, 0, k);
        rShX = lerp(-0.95, -0.2, k); rShY = lerp(1.35, 0, k); rShZ = lerp(0.72, -0.35, k); rElX = lerp(-0.08, -0.4, k); rWrX = lerp(0.65, 0.2, k);
        lShX = lerp(0.65, 0.1, k); lElX = lerp(-0.45, -0.4, k); crouch = lerp(0.075, 0, k); fwd = lerp(0.14, 0, k);
      }
      pel[1] = BASE_PELVIS_Y - crouch;
      pel[2] = fwd;
      P.pelvis = [crouch * 1.4, torsoY * 0.42, -torsoY * 0.08];
      P.torso = [torsoX, torsoY, -torsoY * 0.10];
      P.neck = [-torsoX * 0.35, -torsoY * 0.38, 0];
      P.head = [-torsoX * 0.22, -torsoY * 0.48, CAP_JAUNTY_TILT_Z];
      P.rightShoulder = [rShX, rShY, rShZ];
      P.rightElbow = [rElX, 0, 0];
      P.rightWrist = [kind === "sword" ? rWrX + 0.95 : rWrX, 0.12, 0.25];
      P.leftShoulder = [lShX, 0.15, 0.42];
      P.leftElbow = [lElX, 0, 0];
      P.leftWrist = [0, 0, 0];
      P.leftHip = [-0.34 - crouch * 2.5, 0.2, 0.14]; P.leftKnee = [0.58 + crouch * 4.2, 0, 0]; P.leftAnkle = [-0.24, 0, -0.12];
      P.rightHip = [0.32 - crouch * 1.8, -0.2, -0.14]; P.rightKnee = [0.44 + crouch * 3.2, 0, 0]; P.rightAnkle = [-0.28, 0, 0.12];
    } else if (state === "slash_upper") {
      // Deep low coil -> explosive rising uppercut / launcher slash
      const p = clamp01(oneShotT / oneShotDur);
      let crouch = 0, lift = 0, rShX = 0, rShZ = -0.3, torsoX = 0, torsoY = 0;
      if (p < 0.28) {
        const k = easeInQuart(p / 0.28);
        crouch = lerp(0, 0.12, k); torsoX = lerp(0, 0.38, k); torsoY = lerp(0, -0.65, k);
        rShX = lerp(0.1, 0.85, k); rShZ = lerp(-0.3, -0.58, k);
      } else if (p < 0.56) {
        const k = easeOutExpo((p - 0.28) / 0.28);
        crouch = lerp(0.12, 0, k); lift = lerp(0, 0.18, k);
        torsoX = lerp(0.38, -0.34, k); torsoY = lerp(-0.65, 0.72, k);
        rShX = lerp(0.85, -2.75, k); rShZ = lerp(-0.58, 0.22, k);
      } else {
        const k = smoothstep((p - 0.56) / 0.44);
        lift = lerp(0.18, 0, k); torsoX = lerp(-0.34, 0, k); torsoY = lerp(0.72, 0, k);
        rShX = lerp(-2.75, -0.1, k); rShZ = lerp(0.22, -0.3, k);
      }
      pel[1] = BASE_PELVIS_Y - crouch + lift;
      pel[2] = lift * 0.45;
      P.pelvis = [torsoX * 0.4, torsoY * 0.38, 0];
      P.torso = [torsoX, torsoY, 0];
      P.neck = [-torsoX * 0.3, -torsoY * 0.35, 0];
      P.head = [-torsoX * 0.25, -torsoY * 0.4, CAP_JAUNTY_TILT_Z];
      P.rightShoulder = [rShX, 0.18, rShZ];
      P.rightElbow = [lerp(-0.85, -0.12, clamp01((p - 0.28) / 0.28)), 0, 0];
      P.rightWrist = [kind === "sword" ? 0.85 : 0.15, 0, 0.15];
      P.leftShoulder = [0.45 - lift * 3.5, 0.2, 0.45];
      P.leftElbow = [-0.75, 0, 0];
      P.leftWrist = [0, 0, 0];
      P.leftHip = [-0.45 * (crouch * 8) - lift * 2.4, 0.14, 0.10]; P.leftKnee = [0.85 * (crouch * 8) + lift * 2.8, 0, 0]; P.leftAnkle = [-0.25, 0, -0.10];
      P.rightHip = [0.22 - lift * 1.2, -0.14, -0.10]; P.rightKnee = [0.45 * (crouch * 8) + 0.15, 0, 0]; P.rightAnkle = [-0.22, 0, 0.10];
    } else if (state === "heavy_cleave") {
      // Dramatic overhead wind-up with brief tension hold -> thunderous slam down into deep lunge
      const p = clamp01(oneShotT / oneShotDur);
      let rShX = 0, lShX = 0, torsoX = 0, torsoY = 0, crouch = 0, lift = 0, fwd = 0;
      if (p < 0.36) {
        const k = easeOutBack(p / 0.36);
        rShX = lerp(-0.1, -2.95, k); lShX = lerp(0.1, -2.55, k);
        torsoX = lerp(0, -0.36, k); torsoY = lerp(0, -0.35, k);
        lift = lerp(0, 0.09, k); fwd = lerp(0, -0.06, k);
      } else if (p < 0.46) {
        // Tension anticipation peak hold!
        rShX = -2.95; lShX = -2.55; torsoX = -0.36; torsoY = -0.35; lift = 0.09; fwd = -0.06;
      } else if (p < 0.64) {
        const k = easeOutExpo((p - 0.46) / 0.18);
        rShX = lerp(-2.95, 1.05, k); lShX = lerp(-2.55, 0.72, k);
        torsoX = lerp(-0.36, 0.52, k); torsoY = lerp(-0.35, 0.42, k);
        lift = lerp(0.09, 0, k); crouch = lerp(0, 0.11, k); fwd = lerp(-0.06, 0.16, k);
      } else {
        const k = smoothstep((p - 0.64) / 0.36);
        rShX = lerp(1.05, -0.1, k); lShX = lerp(0.72, 0.1, k);
        torsoX = lerp(0.52, 0, k); torsoY = lerp(0.42, 0, k);
        crouch = lerp(0.11, 0, k); fwd = lerp(0.16, 0, k);
      }
      pel[1] = BASE_PELVIS_Y - crouch + lift;
      pel[2] = fwd;
      P.pelvis = [torsoX * 0.35, torsoY * 0.3, 0];
      P.torso = [torsoX, torsoY, 0];
      P.neck = [-torsoX * 0.3, -torsoY * 0.25, 0];
      P.head = [-torsoX * 0.2, -torsoY * 0.3, CAP_JAUNTY_TILT_Z];
      P.rightShoulder = [rShX, -0.12, -0.18];
      P.rightElbow = [p < 0.46 ? -0.45 : -0.12, 0, 0];
      P.rightWrist = [kind === "sword" ? (p < 0.46 ? 0.35 : 1.75) : 0.2, 0, 0.1];
      P.leftShoulder = [lShX, 0.18, 0.22];
      P.leftElbow = [p < 0.46 ? -0.55 : -0.25, 0, 0];
      P.leftWrist = [0, 0, 0];
      P.leftHip = [-0.38 - crouch * 2.5, 0.18, 0.16]; P.leftKnee = [0.68 + crouch * 4.5, 0, 0]; P.leftAnkle = [-0.30, 0, -0.14];
      P.rightHip = [0.34 - crouch * 1.6, -0.18, -0.16]; P.rightKnee = [0.46 + crouch * 3.2, 0, 0]; P.rightAnkle = [-0.30, 0, 0.14];
    } else if (state === "flurry") {
      // Rapid 4-hit alternating left-right-left-right strike barrage with intense torso whipping!
      const p = clamp01(oneShotT / oneShotDur);
      const env = p < 0.12 ? easeOutExpo(p / 0.12) : p > 0.84 ? 1 - smoothstep((p - 0.84) / 0.16) : 1;
      const whip = Math.sin(p * Math.PI * 8); // 4 full left-right cycles!
      const rPunch = Math.max(0, whip);
      const lPunch = Math.max(0, -whip);
      pel[1] = BASE_PELVIS_Y - 0.055 * env + Math.abs(whip) * 0.015;
      pel[2] = 0.09 * env + Math.abs(whip) * 0.035;
      P.pelvis = [0.14 * env, whip * 0.42 * env, -whip * 0.08 * env];
      P.torso = [0.24 * env, whip * 0.68 * env, -whip * 0.12 * env];
      P.neck = [-0.10 * env, -whip * 0.36 * env, 0];
      P.head = [-0.04 * env, -whip * 0.48 * env, CAP_JAUNTY_TILT_Z];
      P.rightShoulder = [-0.85 * env - rPunch * 0.95, -0.2 + rPunch * 0.55, -0.35 + rPunch * 0.32];
      P.rightElbow = [-1.35 + rPunch * 1.25, 0, 0];
      P.rightWrist = [kind === "sword" ? lerp(1.55, 0.65, rPunch) : 0.25, 0, 0];
      P.leftShoulder = [-0.85 * env - lPunch * 0.95, 0.2 - lPunch * 0.55, 0.35 - lPunch * 0.32];
      P.leftElbow = [-1.35 + lPunch * 1.25, 0, 0];
      P.leftWrist = [0.2, 0, 0];
      P.leftHip = [-0.36 * env, 0.18, 0.15]; P.leftKnee = [0.68 * env + 0.08, 0, 0]; P.leftAnkle = [-0.30 * env, 0, -0.14];
      P.rightHip = [0.28 * env, -0.18, -0.15]; P.rightKnee = [0.54 * env + 0.08, 0, 0]; P.rightAnkle = [-0.30 * env, 0, 0.14];
    } else if (state === "thrust_lunge") {
      // Coiled back -> explosive forward skewer/lunge
      const p = clamp01(oneShotT / oneShotDur);
      let fwd = 0, crouch = 0, rShX = 0, rElX = -0.5, torsoY = 0, torsoX = 0;
      if (p < 0.26) {
        const k = easeInQuart(p / 0.26);
        fwd = lerp(0, -0.09, k); crouch = lerp(0, 0.06, k);
        torsoY = lerp(0, -0.78, k); torsoX = lerp(0, 0.10, k);
        rShX = lerp(-0.1, 0.35, k); rElX = lerp(-0.4, -1.45, k);
      } else if (p < 0.52) {
        const k = easeOutExpo((p - 0.26) / 0.26);
        fwd = lerp(-0.09, 0.22, k); crouch = lerp(0.06, 0.09, k);
        torsoY = lerp(-0.78, 0.85, k); torsoX = lerp(0.10, 0.36, k);
        rShX = lerp(0.35, -1.48, k); rElX = lerp(-1.45, -0.04, k);
      } else {
        const k = smoothstep((p - 0.52) / 0.48);
        fwd = lerp(0.22, 0, k); crouch = lerp(0.09, 0, k);
        torsoY = lerp(0.85, 0, k); torsoX = lerp(0.36, 0, k);
        rShX = lerp(-1.48, -0.1, k); rElX = lerp(-0.04, -0.4, k);
      }
      pel[1] = BASE_PELVIS_Y - crouch;
      pel[2] = fwd;
      P.pelvis = [crouch * 1.6, torsoY * 0.45, 0];
      P.torso = [torsoX, torsoY, 0];
      P.neck = [-torsoX * 0.35, -torsoY * 0.4, 0];
      P.head = [-torsoX * 0.2, -torsoY * 0.48, CAP_JAUNTY_TILT_Z];
      P.rightShoulder = [rShX, 0.15, -0.12];
      P.rightElbow = [rElX, 0, 0];
      P.rightWrist = [kind === "sword" ? 0.65 : 0.15, 0, 0];
      P.leftShoulder = [0.55 * clamp01(fwd * 5), 0.2, 0.48];
      P.leftElbow = [-0.65, 0, 0];
      P.leftWrist = [0, 0, 0];
      P.leftHip = [-0.55 - crouch * 2.5, 0.12, 0.10]; P.leftKnee = [0.92 + crouch * 3.0, 0, 0]; P.leftAnkle = [-0.36, 0, -0.10];
      P.rightHip = [0.58, -0.12, -0.10]; P.rightKnee = [0.22, 0, 0]; P.rightAnkle = [-0.35, 0, 0.10];
    } else if (state === "spin_kick") {
      // Acrobatic airborne 360 spinning kick / aerial whip
      const p = clamp01(oneShotT / oneShotDur);
      const airEnv = Math.sin(p * Math.PI);
      const spin = easeOutExpo(clamp01((p - 0.10) / 0.68)) * Math.PI * 2;
      const kickExt = p > 0.22 && p < 0.72 ? Math.sin(((p - 0.22) / 0.50) * Math.PI) : 0;
      pel[1] = BASE_PELVIS_Y + airEnv * 0.24;
      pel[2] = airEnv * 0.08;
      P.pelvis = [-0.28 * kickExt, spin, -0.35 * kickExt];
      P.torso = [0.18 * airEnv, 0.35 * kickExt, 0.24 * kickExt];
      P.neck = [-0.1, -0.25 * kickExt, 0];
      P.head = [-0.08, -0.25 * kickExt, CAP_JAUNTY_TILT_Z];
      P.leftShoulder = [-0.75 * airEnv, 0.2, 0.75 * airEnv + 0.26];
      P.leftElbow = [-0.85, 0, 0];
      P.leftWrist = [0, 0, 0];
      P.rightShoulder = [-0.85 * airEnv, -0.2, -0.75 * airEnv - 0.26];
      P.rightElbow = [-0.85, 0, 0];
      P.rightWrist = [kind === "sword" ? 1.15 : 0.2, 0, 0];
      P.rightHip = [-1.45 * kickExt - 0.25 * airEnv, -0.15, -0.38 * kickExt];
      P.rightKnee = [0.12 + (1 - kickExt) * 0.85 * airEnv, 0, 0];
      P.rightAnkle = [0.25 * kickExt, 0, 0];
      P.leftHip = [-0.75 * airEnv, 0.15, 0.12];
      P.leftKnee = [1.25 * airEnv + 0.06, 0, 0];
      P.leftAnkle = [-0.45 * airEnv, 0, 0];
    } else if (state === "quick_shot") {
      // Snappy gun-fu / quick-draw bow or arcane bolt snap with crisp recoil kickback
      const p = clamp01(oneShotT / oneShotDur);
      const aim = p < 0.25 ? easeOutExpo(p / 0.25) : p < 0.72 ? 1 : 1 - smoothstep((p - 0.72) / 0.28);
      const recoil = p >= 0.25 && p < 0.58 ? Math.sin(((p - 0.25) / 0.33) * Math.PI) : 0;
      pel[1] = BASE_PELVIS_Y - 0.025 * aim;
      pel[2] = -recoil * 0.07;
      P.pelvis = [-recoil * 0.10, 0.45 * aim, 0];
      P.torso = [-recoil * 0.22, 0.48 * aim, 0];
      P.neck = [recoil * 0.08, -0.38 * aim, 0];
      P.head = [-recoil * 0.10, -0.45 * aim, CAP_JAUNTY_TILT_Z];
      P.leftShoulder = [-1.48 * aim - recoil * 0.35, -0.18 * aim, 0.14];
      P.leftElbow = [-0.14 - recoil * 0.42, 0, 0];
      P.leftWrist = [-0.12 - recoil * 0.25, 0, 0];
      P.rightShoulder = [-1.15 * aim - recoil * 0.25, -0.35 * aim, -0.32];
      P.rightElbow = [-1.05 * aim, 0, 0];
      P.rightWrist = [kind === "staff" ? 0.28 : 1.15, 0.08, 0.2];
      P.leftHip = [-0.26 * aim, 0.18, 0.12]; P.leftKnee = [0.46 * aim + 0.06, 0, 0]; P.leftAnkle = [-0.20 * aim, 0, -0.10];
      P.rightHip = [0.24 * aim, -0.18, -0.12]; P.rightKnee = [0.36 * aim + 0.06, 0, 0]; P.rightAnkle = [-0.24 * aim, 0, 0.10];
    } else if (state === "parry") {
      // Instant snap into diagonal cross-guard catching an incoming blow with braced stance
      const p = clamp01(oneShotT / oneShotDur);
      const guard = p < 0.18 ? easeOutExpo(p / 0.18) : p < 0.68 ? 1 : 1 - smoothstep((p - 0.68) / 0.32);
      const shock = p >= 0.15 && p < 0.48 ? Math.sin(p * 52) * 0.06 * (1 - (p - 0.15) / 0.33) : 0;
      pel[1] = BASE_PELVIS_Y - 0.065 * guard;
      pel[2] = -0.055 * guard + shock;
      P.pelvis = [0.12 * guard, -0.28 * guard, shock];
      P.torso = [-0.14 * guard, -0.24 * guard, shock * 1.4];
      P.neck = [0.06 * guard, 0.22 * guard, 0];
      P.head = [0.04 * guard, 0.26 * guard, CAP_JAUNTY_TILT_Z];
      P.rightShoulder = [-1.42 * guard + shock, 0.42 * guard, -0.18 + 0.35 * guard];
      P.rightElbow = [-1.05 * guard - 0.25, 0, 0];
      P.rightWrist = [kind === "sword" ? 0.55 : 0.25, -0.45 * guard, 0.52 * guard];
      P.leftShoulder = [-1.18 * guard - shock, 0.45 * guard, 0.12];
      P.leftElbow = [-1.22 * guard - 0.2, 0, 0];
      P.leftWrist = [0.18, 0, 0];
      P.leftHip = [-0.36 * guard, 0.22, 0.18]; P.leftKnee = [0.72 * guard + 0.08, 0, 0]; P.leftAnkle = [-0.34 * guard, 0, -0.16];
      P.rightHip = [0.30 * guard, -0.22, -0.18]; P.rightKnee = [0.56 * guard + 0.08, 0, 0]; P.rightAnkle = [-0.34 * guard, 0, 0.16];
    } else if (state === "clash_lock") {
      // Sustained blade/weapon-lock strain: leaning hard forward, trembling arms & braced legs!
      const p = clamp01(oneShotT / oneShotDur);
      const env = p < 0.15 ? easeOutExpo(p / 0.15) : p > 0.82 ? 1 - smoothstep((p - 0.82) / 0.18) : 1;
      const tremor = Math.sin(p * 64) * 0.055 * env;
      const push = Math.sin(p * Math.PI * 2) * 0.04 * env;
      pel[1] = BASE_PELVIS_Y - 0.075 * env;
      pel[2] = 0.095 * env + push;
      P.pelvis = [0.22 * env, -0.18 * env + tremor, tremor];
      P.torso = [0.34 * env + push, -0.14 * env - tremor, tremor * 1.3];
      P.neck = [-0.18 * env, 0.12 * env, 0];
      P.head = [-0.14 * env, 0.15 * env, CAP_JAUNTY_TILT_Z + tremor];
      P.rightShoulder = [-1.58 * env + tremor, 0.34 * env, -0.05 + tremor];
      P.rightElbow = [-0.72 * env - 0.2, 0, 0];
      P.rightWrist = [kind === "sword" ? 0.62 : 0.3, -0.35 * env, 0.45 * env];
      P.leftShoulder = [-1.32 * env - tremor, 0.38 * env, 0.08];
      P.leftElbow = [-0.88 * env - 0.2, 0, 0];
      P.leftWrist = [0.2, 0, 0];
      P.leftHip = [-0.46 * env, 0.22, 0.20]; P.leftKnee = [0.82 * env + 0.08, 0, 0]; P.leftAnkle = [-0.36 * env, 0, -0.18];
      P.rightHip = [0.42 * env, -0.22, -0.20]; P.rightKnee = [0.58 * env + 0.08, 0, 0]; P.rightAnkle = [-0.38 * env, 0, 0.18];
    } else if (state === "dodge_duck") {
      // Ultra-fast deep duck/slip under a high swing, coiled to spring up
      const p = clamp01(oneShotT / oneShotDur);
      const duck = p < 0.24 ? easeOutExpo(p / 0.24) : p < 0.64 ? 1 : 1 - smoothstep((p - 0.64) / 0.36);
      pel[1] = BASE_PELVIS_Y - 0.165 * duck;
      pel[2] = 0.07 * duck;
      P.pelvis = [0.38 * duck, -0.32 * duck, 0.18 * duck];
      P.torso = [0.58 * duck, -0.28 * duck, 0.22 * duck];
      P.neck = [-0.35 * duck, 0.25 * duck, 0];
      P.head = [-0.28 * duck, 0.30 * duck, CAP_JAUNTY_TILT_Z];
      P.leftShoulder = [0.35 * duck, 0.2, 0.58 * duck + 0.24];
      P.leftElbow = [-1.05 * duck - 0.3, 0, 0];
      P.leftWrist = [0, 0, 0];
      P.rightShoulder = [0.48 * duck, -0.2, -0.58 * duck - 0.24];
      P.rightElbow = [-0.95 * duck - 0.3, 0, 0];
      P.rightWrist = [kind === "sword" ? 1.85 : 0.2, 0, 0.2];
      P.leftHip = [-0.78 * duck, 0.20, 0.16]; P.leftKnee = [1.45 * duck + 0.06, 0, 0]; P.leftAnkle = [-0.65 * duck, 0, -0.14];
      P.rightHip = [-0.62 * duck, -0.20, -0.16]; P.rightKnee = [1.32 * duck + 0.06, 0, 0]; P.rightAnkle = [-0.62 * duck, 0, 0.14];
    } else if (state === "dodge_backflip") {
      // Explosive airborne backward somersault tuck & cat-like landing!
      const p = clamp01(oneShotT / oneShotDur);
      const air = p > 0.12 && p < 0.84 ? Math.sin(((p - 0.12) / 0.72) * Math.PI) : 0;
      const flipAngle = p > 0.12 && p < 0.84 ? -easeOutExpo((p - 0.12) / 0.72) * Math.PI * 2 : 0;
      const land = p >= 0.84 ? Math.sin(((p - 0.84) / 0.16) * Math.PI) : 0;
      pel[1] = BASE_PELVIS_Y + air * 0.34 - land * 0.11;
      pel[2] = -air * 0.08;
      P.pelvis = [flipAngle + land * 0.22, 0, 0];
      P.torso = [0.45 * air + land * 0.32, 0, 0];
      P.neck = [-0.15 * air, 0, 0];
      P.head = [0.22 * air, 0, CAP_JAUNTY_TILT_Z];
      P.leftShoulder = [-1.65 * air + 0.1, 0.1, 0.42];
      P.leftElbow = [-1.15 * air - 0.3, 0, 0];
      P.leftWrist = [0, 0, 0];
      P.rightShoulder = [-1.65 * air, -0.1, -0.42];
      P.rightElbow = [-1.15 * air - 0.3, 0, 0];
      P.rightWrist = [kind === "sword" ? 1.2 : 0.2, 0, 0];
      P.leftHip = [-1.15 * air - land * 0.55, 0.12, 0.10]; P.leftKnee = [1.65 * air + land * 1.05 + 0.06, 0, 0]; P.leftAnkle = [0.35 * air - land * 0.45, 0, -0.09];
      P.rightHip = [-1.15 * air - land * 0.55, -0.12, -0.10]; P.rightKnee = [1.65 * air + land * 1.05 + 0.06, 0, 0]; P.rightAnkle = [0.35 * air - land * 0.45, 0, 0.09];
    } else if (state === "guard_break") {
      // Violent guard shatter: arms flung wide open, head snapped back, stumbling stagger
      const p = clamp01(oneShotT / oneShotDur);
      const k = p < 0.22 ? easeOutExpo(p / 0.22) : 1 - smoothstep((p - 0.22) / 0.78);
      const wobble = Math.sin(p * Math.PI * 4) * k * 0.14;
      pel[1] = BASE_PELVIS_Y - 0.05 * k;
      pel[2] = -0.12 * k;
      P.pelvis = [-0.24 * k, wobble, wobble * 0.8];
      P.torso = [-0.56 * k, wobble * 1.2, wobble];
      P.neck = [-0.22 * k, 0, 0];
      P.head = [-0.46 * k, wobble, CAP_JAUNTY_TILT_Z + wobble];
      P.leftShoulder = [-0.45 * k, -0.45 * k, 1.28 * k + 0.26];
      P.leftElbow = [-0.22, 0, 0];
      P.leftWrist = [0, 0, 0];
      P.rightShoulder = [-0.45 * k, 0.45 * k, -1.28 * k - 0.26];
      P.rightElbow = [-0.22, 0, 0];
      P.rightWrist = [kind === "sword" ? 1.85 : 0.2, 0, 0];
      P.leftHip = [-0.32 * k, 0.22, 0.22]; P.leftKnee = [0.58 * k + 0.06, 0, 0]; P.leftAnkle = [-0.24 * k, 0, -0.18];
      P.rightHip = [0.38 * k, -0.22, -0.22]; P.rightKnee = [0.32 * k + 0.06, 0, 0]; P.rightAnkle = [-0.20 * k, 0, 0.18];
    } else if (state === "hit_heavy") {
      // Dramatic folded gut-punch / launch recoil lean
      const p = clamp01(oneShotT / oneShotDur);
      const k = p < 0.20 ? easeOutExpo(p / 0.20) : 1 - smoothstep((p - 0.20) / 0.80);
      const flail = Math.sin(p * Math.PI * 5) * k;
      pel[1] = BASE_PELVIS_Y - 0.04 * k + Math.sin(p * Math.PI) * 0.08;
      pel[2] = -0.14 * k;
      P.pelvis = [-0.34 * k, flail * 0.18, flail * 0.12];
      P.torso = [-0.62 * k, flail * 0.22, flail * 0.14];
      P.neck = [-0.22 * k, 0, 0];
      P.head = [-0.48 * k, flail * 0.2, CAP_JAUNTY_TILT_Z + flail * 0.16];
      P.leftShoulder = [-1.15 * k + flail * 0.35, 0, 0.92 * k + 0.26];
      P.leftElbow = [-0.45 * k - 0.2, 0, 0];
      P.leftWrist = [0, 0, 0];
      P.rightShoulder = [-1.05 * k - flail * 0.35, 0, -0.92 * k - 0.26];
      P.rightElbow = [-0.45 * k - 0.2, 0, 0];
      P.rightWrist = [kind === "sword" ? 1.55 : 0.2, 0, 0];
      P.leftHip = [-0.58 * k, 0.14, 0.12]; P.leftKnee = [0.95 * k + 0.06, 0, 0]; P.leftAnkle = [0.22 * k, 0, -0.10];
      P.rightHip = [-0.42 * k, -0.14, -0.12]; P.rightKnee = [0.82 * k + 0.06, 0, 0]; P.rightAnkle = [0.22 * k, 0, 0.10];
    } else if (state === "finisher_strike") {
      // Iconic Sakuga finisher: dramatic coil hold -> blinding diagonal spin cleave -> hero low follow-through
      const p = clamp01(oneShotT / oneShotDur);
      let torsoY = 0, torsoX = 0, spin = 0, rShX = -0.2, rShZ = -0.35, crouch = 0, fwd = 0, lift = 0;
      if (p < 0.32) {
        const k = easeInQuart(p / 0.32);
        crouch = lerp(0, 0.11, k); fwd = lerp(0, -0.09, k);
        torsoY = lerp(0, -1.22, k); torsoX = lerp(0, -0.22, k);
        rShX = lerp(-0.2, -2.85, k); rShZ = lerp(-0.35, -0.85, k);
      } else if (p < 0.56) {
        const k = easeOutExpo((p - 0.32) / 0.24);
        lift = Math.sin(k * Math.PI) * 0.16;
        crouch = lerp(0.11, 0.09, k); fwd = lerp(-0.09, 0.22, k);
        spin = k * Math.PI * 2;
        torsoY = lerp(-1.22, 1.32, k); torsoX = lerp(-0.22, 0.44, k);
        rShX = lerp(-2.85, 0.92, k); rShZ = lerp(-0.85, 0.65, k);
      } else {
        // Dramatic hero follow-through hold then smooth settle
        const k = smoothstep((p - 0.68) / 0.32);
        crouch = lerp(0.09, 0, k); fwd = lerp(0.22, 0, k);
        torsoY = lerp(1.32, 0, k); torsoX = lerp(0.44, 0, k);
        rShX = lerp(0.92, -0.2, k); rShZ = lerp(0.65, -0.35, k);
      }
      pel[1] = BASE_PELVIS_Y - crouch + lift;
      pel[2] = fwd;
      P.pelvis = [torsoX * 0.35, spin + torsoY * 0.35, -torsoY * 0.06];
      P.torso = [torsoX, torsoY, -torsoY * 0.08];
      P.neck = [-torsoX * 0.35, -torsoY * 0.35, 0];
      P.head = [-torsoX * 0.22, -torsoY * 0.45, CAP_JAUNTY_TILT_Z];
      P.rightShoulder = [rShX, 0.25, rShZ];
      P.rightElbow = [p < 0.32 ? -0.65 : -0.10, 0, 0];
      P.rightWrist = [kind === "sword" ? (p < 0.32 ? 0.45 : 1.55) : 0.25, 0.12, 0.2];
      P.leftShoulder = [p < 0.32 ? -1.45 : 0.62, 0.2, 0.46];
      P.leftElbow = [-0.55, 0, 0];
      P.leftWrist = [0, 0, 0];
      P.leftHip = [-0.46 - crouch * 2.5, 0.18, 0.16]; P.leftKnee = [0.78 + crouch * 4.0, 0, 0]; P.leftAnkle = [-0.32, 0, -0.14];
      P.rightHip = [0.44 - crouch * 1.5, -0.18, -0.16]; P.rightKnee = [0.48 + crouch * 3.0, 0, 0]; P.rightAnkle = [-0.32, 0, 0.14];
    }
  }

  function syncPoseFromRig() {
    const j = rig.joints;
    for (const n of TRACKED_JOINTS) {
      const r = j[n].rotation;
      poseCurrent[n][0] = r.x; poseCurrent[n][1] = r.y; poseCurrent[n][2] = r.z;
    }
    pelvisCurrent[0] = j.pelvis.position.x;
    pelvisCurrent[1] = j.pelvis.position.y;
    pelvisCurrent[2] = j.pelvis.position.z;
    poseSynced = true;
  }

  function applyExtended(dt) {
    const j = rig.joints;
    if (!poseSynced) syncPoseFromRig();
    extPhase += dt;
    let state;
    if (oneShot) {
      oneShotT += dt;
      state = oneShot;
      if (oneShotT >= oneShotDur) {
        oneShot = null;
        animation = resumeLoop;
        state = resumeLoop;
      }
    } else {
      state = animation;
    }
    if (state === "pickup") return;
    for (const n of TRACKED_JOINTS) { poseTarget[n][0] = 0; poseTarget[n][1] = 0; poseTarget[n][2] = 0; }
    computeExtendedPose(state, extPhase, poseProxy, pelvisTarget);
    const effectiveBlend = oneShot ? Math.max(blendRate, 18) : blendRate;
    const a = 1 - Math.exp(-effectiveBlend * dt);
    for (const n of TRACKED_JOINTS) {
      const c = poseCurrent[n];
      const tg = poseTarget[n];
      c[0] += (tg[0] - c[0]) * a;
      c[1] += (tg[1] - c[1]) * a;
      c[2] += (tg[2] - c[2]) * a;
      j[n].rotation.set(c[0], c[1], c[2]);
    }
    for (let i = 0; i < 3; i++) pelvisCurrent[i] += (pelvisTarget[i] - pelvisCurrent[i]) * a;
    j.pelvis.position.set(pelvisCurrent[0], pelvisCurrent[1], pelvisCurrent[2]);

    const capes = equipment.getAnimatedNodes("capePivot");
    const moving = state === "walk" || state === "run";
    const isKinetic = Boolean(CHOREO_ONE_SHOT_DEFAULTS[state]);
    const base = state === "run" ? 0.42 : isKinetic ? 0.34 : state === "walk" ? 0.12 : state === "jump" ? 0.2 : 0.0;
    const amp = state === "run" ? 0.10 : isKinetic ? 0.16 : state === "idle" ? 0.025 : 0.05;
    const freq = state === "run" ? 9.4 : isKinetic ? 13.5 : state === "walk" ? 6.2 : 2.4;
    for (let i = 0; i < capes.length; i++) {
      capes[i].rotation.x = base + Math.sin(extPhase * freq) * amp;
    }
    void moving;
  }

  // proxy mapping names -> poseTarget arrays
  const poseProxy = {};
  for (const n of TRACKED_JOINTS) {
    Object.defineProperty(poseProxy, n, {
      set(v) { const t = poseTarget[n]; t[0] = v[0]; t[1] = v[1]; t[2] = v[2]; },
      get() { return poseTarget[n]; },
    });
  }

  function setState(name, opts = {}) {
    const canon = ANIM_ALIASES[name] || name;
    if (!LOOP_STATES.has(canon) && !ONE_SHOT_DEFAULTS[canon]) return false;
    syncPoseFromRig();
    if (typeof opts.blendRate === "number" && opts.blendRate > 0) blendRate = opts.blendRate;
    if (LOOP_STATES.has(canon)) {
      // A looping locomotion request never cuts an active one-shot (attack/cast/jump/hit/victory)
      // short: it only retargets the state the one-shot blends back into when it finishes.
      // Pass { force: true } to explicitly cancel the active one-shot.
      if (oneShot && oneShotT < oneShotDur && opts.force !== true) {
        resumeLoop = canon;
        return true;
      }
      animation = canon;
      resumeLoop = canon;
      oneShot = null;
      extActive = canon === "run" ? true : extActive;
      if (canon === "run") extActive = true;
      return true;
    }
    // one-shot
    if (!extActive && (animation === "walk")) resumeLoop = "walk";
    else if (LOOP_STATES.has(animation)) resumeLoop = animation;
    oneShot = canon;
    oneShotT = 0;
    oneShotDur = typeof opts.duration === "number" && opts.duration > 0 ? opts.duration : (typeof opts === "number" ? opts : ONE_SHOT_DEFAULTS[canon]);
    animation = canon;
    extActive = true;
    return true;
  }

  function triggerOneShot(name, duration) {
    const opts = typeof duration === "number" ? { duration } : (duration || {});
    const canon = ANIM_ALIASES[name] || name;
    if (!ONE_SHOT_DEFAULTS[canon]) return false;
    return setState(canon, opts);
  }

  function update(dt) {
    if (extActive) {
      const safeDt0 = Math.min(0.05, Math.max(0, dt || 0));
      phase += safeDt0;
      applyExtended(safeDt0);
      return;
    }

    const safeDt = Math.min(0.05, Math.max(0, dt || 0));
    phase += safeDt;
    const j = rig.joints;

    if (animation === "idle") {
      const breath = Math.sin(phase * 2.4);
      const sway = Math.sin(phase * 1.2);

      j.pelvis.position.set(0, BASE_PELVIS_Y + breath * 0.01, 0);
      j.pelvis.rotation.set(0, sway * 0.04, 0);

      j.torso.rotation.set(breath * 0.025, sway * 0.05, 0);
      j.neck.rotation.set(-breath * 0.02, 0, 0);
      j.head.rotation.set(Math.sin(phase * 1.6) * 0.04, Math.sin(phase * 0.95) * 0.1, CAP_JAUNTY_TILT_Z + sway * 0.02);

      // Heroic wide chibi A-stance: arms angled outward with slight elbow bend
      j.leftShoulder.rotation.set(0.08 + breath * 0.025, 0.08, 0.26);
      j.leftElbow.rotation.set(-0.30 - breath * 0.035, 0, 0);
      j.leftWrist.rotation.set(0, 0, 0);

      if (equipment.slotMap?.has("weapon")) {
        const wId = equipment.slotMap.get("weapon")?.id || "";
        const isStaff = wId.toLowerCase().includes("staff");
        if (isStaff) {
          // Concept Art 2 & 3 Ranger/Mage stance: holds tall staff upright beside right side (lantern/crystal high, zero cap clipping!)
          j.rightShoulder.rotation.set(-0.18 + breath * 0.02, -0.08, -0.36);
          j.rightElbow.rotation.set(-0.42 - breath * 0.02, 0, 0);
          j.rightWrist.rotation.set(0.56, 0.04, 0.28);
        } else {
          // Concept Art 1 Knight stance: holds broadsword naturally downward-outward beside right leg
          j.rightShoulder.rotation.set(0.16 + breath * 0.02, -0.14, -0.30);
          j.rightElbow.rotation.set(-0.26 - breath * 0.03, 0, 0);
          j.rightWrist.rotation.set(2.08, 0.14, 0.26);
        }
      } else {
        j.rightShoulder.rotation.set(-0.06 + breath * 0.025, -0.08, -0.26);
        j.rightElbow.rotation.set(-0.32 - breath * 0.035, 0, 0);
        j.rightWrist.rotation.set(0.08, 0, 0);
      }

      // Sturdy heroic chibi A-stance: legs angled gently outward (~0.09 rad), toes turned slightly out (~0.14 rad), soles flat at y = 0
      j.leftHip.rotation.set(-0.02, 0.14, 0.09);
      j.leftKnee.rotation.set(0.04, 0, 0);
      j.leftAnkle.rotation.set(-0.02, 0, -0.09);

      j.rightHip.rotation.set(-0.02, -0.14, -0.09);
      j.rightKnee.rotation.set(0.04, 0, 0);
      j.rightAnkle.rotation.set(-0.02, 0, 0.09);
    } else if (animation === "walk") {
      // Bouncy, joyful chibi adventurer waddle-walk
      const w = phase * 6.2;
      const sinW = Math.sin(w);
      const cosW = Math.cos(w);
      const bob = Math.abs(sinW) * 0.038;

      j.pelvis.position.set(0, BASE_PELVIS_Y + bob, 0);
      j.pelvis.rotation.set(0.05, -sinW * 0.14, cosW * 0.07);

      j.torso.rotation.set(0.08, sinW * 0.20, -cosW * 0.05);
      j.neck.rotation.set(-0.04, -sinW * 0.08, 0);
      j.head.rotation.set(-0.03 + Math.abs(cosW) * 0.04, -sinW * 0.10, CAP_JAUNTY_TILT_Z + cosW * 0.06);

      const lHip = sinW * 0.58;
      const rHip = -sinW * 0.58;
      const lKnee = Math.max(0.06, -cosW * 0.65 + 0.16);
      const rKnee = Math.max(0.06, cosW * 0.65 + 0.16);

      j.leftHip.rotation.set(lHip, 0, 0.05);
      j.leftKnee.rotation.set(lKnee, 0, 0);
      j.leftAnkle.rotation.set(-lHip * 0.35 - lKnee * 0.35, 0, 0);

      j.rightHip.rotation.set(rHip, 0, -0.05);
      j.rightKnee.rotation.set(rKnee, 0, 0);
      j.rightAnkle.rotation.set(-rHip * 0.35 - rKnee * 0.35, 0, 0);

      j.leftShoulder.rotation.set(-sinW * 0.56, 0, 0.22);
      j.leftElbow.rotation.set(-0.32 - Math.max(0, sinW) * 0.36, 0, 0);
      j.leftWrist.rotation.set(0.05, 0, 0);

      j.rightShoulder.rotation.set(sinW * 0.56, 0, -0.22);
      j.rightElbow.rotation.set(-0.32 - Math.max(0, -sinW) * 0.36, 0, 0);
      j.rightWrist.rotation.set(0.14, 0, 0);
    } else if (animation === "attack") {
      attackProgress = (attackProgress + safeDt / 1.1) % 1;
      const p = attackProgress;

      let torsoY = 0;
      let torsoX = 0;
      let rShX = 0;
      let rShZ = -0.24;
      let rElX = -0.35;
      let rWrX = 0.1;
      let lShX = 0.2;
      let lElX = -0.5;
      let crouch = 0;

      if (p < 0.32) {
        const k = smoothstep(p / 0.32);
        torsoY = lerp(0, -0.52, k);
        torsoX = lerp(0, -0.10, k);
        rShX = lerp(-0.08, -2.05, k);
        rShZ = lerp(-0.24, -0.55, k);
        rElX = lerp(-0.34, -0.78, k);
        rWrX = lerp(0.1, -0.3, k);
        lShX = lerp(0.1, -0.45, k);
        lElX = lerp(-0.28, -0.85, k);
        crouch = lerp(0, 0.025, k);
      } else if (p < 0.58) {
        const k = smoothstep((p - 0.32) / 0.26);
        torsoY = lerp(-0.52, 0.62, k);
        torsoX = lerp(-0.10, 0.22, k);
        rShX = lerp(-2.05, 0.70, k);
        rShZ = lerp(-0.55, 0.18, k);
        rElX = lerp(-0.78, -0.10, k);
        rWrX = lerp(-0.3, 0.48, k);
        lShX = lerp(-0.45, 0.36, k);
        lElX = lerp(-0.85, -0.40, k);
        crouch = lerp(0.025, 0.045, k);
      } else {
        const k = smoothstep((p - 0.58) / 0.42);
        torsoY = lerp(0.62, 0, k);
        torsoX = lerp(0.22, 0, k);
        rShX = lerp(0.70, -0.08, k);
        rShZ = lerp(0.18, -0.24, k);
        rElX = lerp(-0.10, -0.34, k);
        rWrX = lerp(0.48, 0.1, k);
        lShX = lerp(0.36, 0.1, k);
        lElX = lerp(-0.40, -0.28, k);
        crouch = lerp(0.045, 0, k);
      }

      j.pelvis.position.set(0, BASE_PELVIS_Y - crouch, 0);
      j.pelvis.rotation.set(crouch * 0.8, torsoY * 0.35, 0);
      j.torso.rotation.set(torsoX, torsoY, 0);
      j.neck.rotation.set(-torsoX * 0.35, -torsoY * 0.35, 0);
      j.head.rotation.set(-torsoX * 0.25, -torsoY * 0.42, CAP_JAUNTY_TILT_Z);

      j.rightShoulder.rotation.set(rShX, 0, rShZ);
      j.rightElbow.rotation.set(rElX, 0, 0);
      j.rightWrist.rotation.set(rWrX, 0, 0);

      j.leftShoulder.rotation.set(lShX, 0, 0.28);
      j.leftElbow.rotation.set(lElX, 0, 0);
      j.leftWrist.rotation.set(0, 0, 0);

      j.leftHip.rotation.set(-0.22 - crouch * 2.5, 0, 0.08);
      j.leftKnee.rotation.set(0.34 + crouch * 4.5, 0, 0);
      j.leftAnkle.rotation.set(-0.12 - crouch * 2.0, 0, 0);

      j.rightHip.rotation.set(0.22 - crouch * 2.0, 0, -0.08);
      j.rightKnee.rotation.set(0.30 + crouch * 4.0, 0, 0);
      j.rightAnkle.rotation.set(-0.18 - crouch * 2.0, 0, 0);
    } else if (animation === "pickup") {
      pickupProgress = Math.min(1, pickupProgress + safeDt / 1.5);
      const p = pickupProgress;

      if (p < 0.48) {
        const k = smoothstep(p / 0.48);
        worldItem.state = "picking";
        j.pelvis.position.set(0, lerp(BASE_PELVIS_Y, 0.20, k), lerp(0, 0.08, k));
        j.pelvis.rotation.set(lerp(0, 0.22, k), lerp(0, 0.14, k), 0);
        j.torso.rotation.set(lerp(0, 0.56, k), lerp(0, 0.18, k), 0);
        j.head.rotation.set(lerp(0, 0.28, k), lerp(0, -0.08, k), CAP_JAUNTY_TILT_Z);

        j.rightShoulder.rotation.set(lerp(-0.08, -0.78, k), 0, lerp(-0.24, -0.06, k));
        j.rightElbow.rotation.set(lerp(-0.34, -0.18, k), 0, 0);
        j.rightWrist.rotation.set(lerp(0.1, 0.28, k), 0, 0);

        j.leftShoulder.rotation.set(lerp(0.1, 0.35, k), 0, lerp(0.24, 0.38, k));
        j.leftElbow.rotation.set(-0.48, 0, 0);

        j.leftHip.rotation.set(lerp(-0.04, -0.58, k), 0, 0.06);
        j.leftKnee.rotation.set(lerp(0.08, 0.98, k), 0, 0);
        j.leftAnkle.rotation.set(lerp(-0.04, -0.40, k), 0, 0);

        j.rightHip.rotation.set(lerp(0.04, -0.65, k), 0, -0.06);
        j.rightKnee.rotation.set(lerp(0.08, 1.08, k), 0, 0);
        j.rightAnkle.rotation.set(lerp(-0.04, -0.43, k), 0, 0);
      } else {
        if (worldItem.state !== "held" && worldItem.id && worldItem.node) {
          equipment.equip(worldItem.id, worldItem.node);
          worldItem.state = "held";
          if (worldItem.pedestal && worldItem.pedestal.parent) {
            worldItem.pedestal.parent.remove(worldItem.pedestal);
            worldItem.pedestal = null;
          }
        }
        const k = smoothstep((p - 0.48) / 0.52);
        j.pelvis.position.set(0, lerp(0.20, BASE_PELVIS_Y, k), lerp(0.08, 0, k));
        j.pelvis.rotation.set(lerp(0.22, 0, k), lerp(0.14, 0, k), 0);
        j.torso.rotation.set(lerp(0.56, 0, k), lerp(0.18, 0, k), 0);
        j.head.rotation.set(lerp(0.28, 0, k), lerp(-0.08, 0, k), CAP_JAUNTY_TILT_Z);

        j.rightShoulder.rotation.set(lerp(-0.78, -0.35, k), 0, lerp(-0.06, -0.26, k));
        j.rightElbow.rotation.set(lerp(-0.18, -0.52, k), 0, 0);
        j.rightWrist.rotation.set(lerp(0.28, 0.10, k), 0, 0);

        j.leftShoulder.rotation.set(lerp(0.35, 0.10, k), 0, lerp(0.38, 0.24, k));
        j.leftElbow.rotation.set(lerp(-0.48, -0.28, k), 0, 0);

        j.leftHip.rotation.set(lerp(-0.58, -0.04, k), 0, 0.05);
        j.leftKnee.rotation.set(lerp(0.98, 0.08, k), 0, 0);
        j.leftAnkle.rotation.set(lerp(-0.40, -0.04, k), 0, 0);

        j.rightHip.rotation.set(lerp(-0.65, 0.04, k), 0, -0.05);
        j.rightKnee.rotation.set(lerp(1.08, 0.08, k), 0, 0);
        j.rightAnkle.rotation.set(lerp(-0.43, -0.04, k), 0, 0);

        if (p >= 1) animation = "idle";
      }
    }

    // Secondary motion on cloak & floating halo
    const capes = equipment.getAnimatedNodes("capePivot");
    for (let i = 0; i < capes.length; i++) {
      const swayBase = animation === "walk" ? 0.06 : animation === "attack" ? 0.09 : 0.0;
      const swayAmp = animation === "idle" ? 0.012 : 0.04;
      capes[i].rotation.x = swayBase + Math.sin(phase * (animation === "walk" ? 6.2 : 2.4)) * swayAmp;
    }
    const halos = equipment.getAnimatedNodes("haloPivot");
    for (let i = 0; i < halos.length; i++) {
      halos[i].position.y = 0.62 + Math.sin(phase * 2.8) * 0.022;
      halos[i].rotation.y = phase * 0.7;
    }

    if (worldItem.state === "ground" || worldItem.state === "picking") {
      if (worldItem.node && worldItem.node.parent !== rig.sockets.rightHand) {
        worldItem.node.position.y = worldItem.position.y + Math.sin(phase * 3.5) * 0.016;
      }
    }
  }

  function getState(activeInstances = 1) {
    for (const name of TRACKED_JOINTS) {
      const g = rig.joints[name];
      jointSnapshot[name].x = Number(g.rotation.x.toFixed(3));
      jointSnapshot[name].y = Number(g.rotation.y.toFixed(3));
      jointSnapshot[name].z = Number(g.rotation.z.toFixed(3));
    }
    const geomStats = rig.getGeometryStats();
    const cacheStats = getGeometryCacheStats();
    return {
      animation,
      phase: Number(phase.toFixed(3)),
      attackProgress: Number(attackProgress.toFixed(3)),
      pickupProgress: Number(pickupProgress.toFixed(3)),
      joints: jointSnapshot,
      equipped: equipment.getSocketMap(),
      equippedIds: equipment.getEquippedIds(),
      worldItem: {
        id: worldItem.id,
        state: worldItem.state,
        position: { ...worldItem.position },
      },
      bodyConfig: rig.getBodyConfig(),
      stats: {
        ribbonCount: geomStats.ribbonCount,
        triangleCount: geomStats.triangleCount,
        cachedGeometries: cacheStats.cachedGeometries,
        cacheHits: cacheStats.cacheHits,
        activeInstances,
      },
    };
  }

  resetJoints();

  return {
    setAnimation,
    setState,
    triggerOneShot,
    setBlendRate: (r) => { if (typeof r === "number" && r > 0) blendRate = r; },
    getBlendRate: () => blendRate,
    setFightStyle: (styleId) => {
      fightStyle = styleId || null;
      if (fightStyle && animation === "idle") extActive = true;
    },
    getFightStyle: () => fightStyle,
    isOneShotActive: () => Boolean(oneShot),
    getLoopState: () => resumeLoop,
    startPickup,
    clearWorldItem,
    resetJoints,
    update,
    getState,
    getAnimation: () => animation,
  };
}
