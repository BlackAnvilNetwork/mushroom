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

const EXT_ONLY_STATES = new Set(["run", "jump", "cast", "hit", "victory"]);
const LOOP_STATES = new Set(["idle", "walk", "run"]);
const ONE_SHOT_DEFAULTS = { jump: 1.1, attack: 1.1, cast: 1.2, hit: 0.7, victory: 1.4 };
const ANIM_ALIASES = { attack_slash: "attack", attack_cast: "cast", hurt: "hit" };
export const ANIMATION_STATES = Object.freeze(["idle", "walk", "run", "jump", "attack", "attack_slash", "cast", "attack_cast", "hit", "hurt", "victory"]);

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
      const breath = Math.sin(t * 2.4);
      const sway = Math.sin(t * 1.2);
      pel[1] = BASE_PELVIS_Y + breath * 0.01;
      P.pelvis = [0, sway * 0.04, 0];
      P.torso = [breath * 0.025, sway * 0.05, 0];
      P.neck = [-breath * 0.02, 0, 0];
      P.head = [Math.sin(t * 1.6) * 0.04, Math.sin(t * 0.95) * 0.1, CAP_JAUNTY_TILT_Z + sway * 0.02];
      stanceArms(P, breath, kind);
      stanceLegs(P);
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
    const a = 1 - Math.exp(-blendRate * dt);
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
    const base = state === "run" ? 0.42 : state === "walk" ? 0.12 : state === "jump" ? 0.2 : 0.0;
    const amp = state === "run" ? 0.10 : state === "idle" ? 0.025 : 0.05;
    const freq = state === "run" ? 9.4 : state === "walk" ? 6.2 : 2.4;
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
