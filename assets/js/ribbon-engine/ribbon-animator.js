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

export function createRibbonAnimator(THREE, rig, equipment, materialLibrary) {
  let animation = "idle";
  let phase = 0;
  let attackProgress = 0;
  let pickupProgress = 0;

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
    return worldItem;
  }

  function setAnimation(nextAnim) {
    if (nextAnim !== "idle" && nextAnim !== "walk" && nextAnim !== "attack" && nextAnim !== "pickup") return;
    animation = nextAnim;
    if (nextAnim === "attack") attackProgress = 0;
    if (nextAnim === "pickup") pickupProgress = 0;
  }

  function update(dt) {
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
    startPickup,
    clearWorldItem,
    resetJoints,
    update,
    getState,
    getAnimation: () => animation,
  };
}
