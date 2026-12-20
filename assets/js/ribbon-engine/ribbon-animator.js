/**
 * Explicit, Inspectable Articulated Kinematics & Live World Weapon Pickup.
 *
 * No implicit state machines and zero per-frame allocations:
 * mutates joint THREE.Group rotation/position values directly and exposes
 * a complete inspectable state snapshot via getState().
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

/**
 * Create an explicit articulated animator for a Ribbon Character Rig.
 */
export function createRibbonAnimator(THREE, rig, equipment, materialLibrary) {
  let animation = "idle"; // 'idle' | 'walk' | 'attack' | 'pickup'
  let phase = 0;
  let attackProgress = 0;
  let pickupProgress = 0;

  // World pickup state (explicit & inspectable)
  const worldItem = {
    id: null,
    state: "none", // 'none' | 'ground' | 'picking' | 'held'
    node: null,
    pedestal: null,
    position: { x: -0.26, y: 0.22, z: 0.54 },
  };

  // Pre-allocated state snapshot object to avoid per-frame GC churn
  const jointSnapshot = {};
  for (const name of TRACKED_JOINTS) {
    jointSnapshot[name] = { x: 0, y: 0, z: 0 };
  }

  function resetJoints() {
    const j = rig.joints;
    j.pelvis.position.set(0, 0.86, 0);
    j.pelvis.rotation.set(0, 0, 0);
    j.torso.rotation.set(0, 0, 0);
    j.neck.rotation.set(0, 0, 0);
    j.head.rotation.set(0, 0, 0);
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
    if (worldItem.node && worldItem.node.parent) {
      if (worldItem.state !== "held") {
        worldItem.node.parent.remove(worldItem.node);
      }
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

  /**
   * Spawn a real 3D weapon on a ground pedestal in front of the character and
   * run the articulated pickup sequence that physically transfers the weapon
   * from the world scene into sockets.rightHand.
   */
  function startPickup(weaponId = "sword", worldParent = null) {
    const parent = worldParent || rig.root.parent || rig.root;
    clearWorldItem(parent);

    // Unequip any currently held main-hand weapon so pickup is unmistakable
    equipment.unequip("sword");
    equipment.unequip("staff");

    const weaponNode = buildEquipmentPartGroup(THREE, weaponId, 0, materialLibrary);
    weaponNode.position.set(worldItem.position.x, worldItem.position.y, worldItem.position.z);
    weaponNode.rotation.set(Math.PI * 0.42, 0.35, -0.2);
    parent.add(weaponNode);

    // Subtle glowing ground ring pedestal so user clearly sees the world item
    const ringGeom = new THREE.RingGeometry(0.14, 0.21, 24);
    ringGeom.rotateX(-Math.PI * 0.5);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
    });
    const pedestal = new THREE.Mesh(ringGeom, ringMat);
    pedestal.name = "pickup_pedestal";
    pedestal.position.set(worldItem.position.x, 0.008, worldItem.position.z);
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
    if (nextAnim !== "idle" && nextAnim !== "walk" && nextAnim !== "attack" && nextAnim !== "pickup") {
      return;
    }
    animation = nextAnim;
    if (nextAnim === "attack") attackProgress = 0;
    if (nextAnim === "pickup") pickupProgress = 0;
  }

  /**
   * Advance explicit joint kinematics by dt seconds (zero heap allocations).
   */
  function update(dt) {
    const safeDt = Math.min(0.05, Math.max(0, dt || 0));
    phase += safeDt;
    const j = rig.joints;

    if (animation === "idle") {
      const breath = Math.sin(phase * 2.2);
      const sway = Math.sin(phase * 1.1);

      j.pelvis.position.set(0, 0.86 + breath * 0.012, 0);
      j.pelvis.rotation.set(0, sway * 0.04, 0);

      j.torso.rotation.set(breath * 0.03, sway * 0.05, 0);
      j.neck.rotation.set(-breath * 0.02, 0, 0);
      j.head.rotation.set(Math.sin(phase * 1.5) * 0.04, Math.sin(phase * 0.9) * 0.12, 0);

      j.leftShoulder.rotation.set(0.08 + breath * 0.03, 0, 0.16);
      j.leftElbow.rotation.set(-0.32 - breath * 0.04, 0, 0);
      j.leftWrist.rotation.set(0, 0, 0);

      j.rightShoulder.rotation.set(-0.08 + breath * 0.03, 0, -0.16);
      j.rightElbow.rotation.set(-0.38 - breath * 0.04, 0, 0);
      j.rightWrist.rotation.set(0.12, 0, 0);

      j.leftHip.rotation.set(-0.04, 0, 0.04);
      j.leftKnee.rotation.set(0.08, 0, 0);
      j.leftAnkle.rotation.set(-0.04, 0, 0);

      j.rightHip.rotation.set(0.04, 0, -0.04);
      j.rightKnee.rotation.set(0.08, 0, 0);
      j.rightAnkle.rotation.set(-0.04, 0, 0);
    } else if (animation === "walk") {
      const w = phase * 5.4;
      const sinW = Math.sin(w);
      const cosW = Math.cos(w);
      const bob = Math.abs(sinW) * 0.048;

      j.pelvis.position.set(0, 0.855 + bob, 0);
      j.pelvis.rotation.set(0.04, -sinW * 0.12, cosW * 0.04);

      j.torso.rotation.set(0.08, sinW * 0.22, -cosW * 0.04);
      j.neck.rotation.set(-0.04, -sinW * 0.08, 0);
      j.head.rotation.set(-0.04 + Math.abs(cosW) * 0.03, -sinW * 0.12, 0);

      // Bipedal legs: alternating hip swing + knee bend during swing phase + ankle pitch
      const lHip = sinW * 0.56;
      const rHip = -sinW * 0.56;
      const lKnee = Math.max(0.06, -cosW * 0.72 + 0.18);
      const rKnee = Math.max(0.06, cosW * 0.72 + 0.18);

      j.leftHip.rotation.set(lHip, 0, 0.03);
      j.leftKnee.rotation.set(lKnee, 0, 0);
      j.leftAnkle.rotation.set(-lHip * 0.35 - lKnee * 0.35, 0, 0);

      j.rightHip.rotation.set(rHip, 0, -0.03);
      j.rightKnee.rotation.set(rKnee, 0, 0);
      j.rightAnkle.rotation.set(-rHip * 0.35 - rKnee * 0.35, 0, 0);

      // Counter-swinging articulated arms
      j.leftShoulder.rotation.set(-sinW * 0.52, 0, 0.14);
      j.leftElbow.rotation.set(-0.34 - Math.max(0, sinW) * 0.42, 0, 0);
      j.leftWrist.rotation.set(0.05, 0, 0);

      j.rightShoulder.rotation.set(sinW * 0.52, 0, -0.14);
      j.rightElbow.rotation.set(-0.34 - Math.max(0, -sinW) * 0.42, 0, 0);
      j.rightWrist.rotation.set(0.15, 0, 0);
    } else if (animation === "attack") {
      // Looping 3-phase articulated melee strike (1.15s cycle)
      attackProgress = (attackProgress + safeDt / 1.15) % 1;
      const p = attackProgress;

      let torsoY = 0;
      let torsoX = 0;
      let rShX = 0;
      let rShZ = -0.18;
      let rElX = -0.4;
      let rWrX = 0.1;
      let lShX = 0.2;
      let lElX = -0.6;
      let crouch = 0;

      if (p < 0.32) {
        // Phase 1: Windup (coil torso right, raise weapon arm overhead/back)
        const k = smoothstep(p / 0.32);
        torsoY = lerp(0, -0.55, k);
        torsoX = lerp(0, -0.12, k);
        rShX = lerp(-0.1, -2.15, k);
        rShZ = lerp(-0.16, -0.52, k);
        rElX = lerp(-0.38, -0.85, k);
        rWrX = lerp(0.1, -0.35, k);
        lShX = lerp(0.1, -0.55, k);
        lElX = lerp(-0.35, -0.95, k);
        crouch = lerp(0, 0.04, k);
      } else if (p < 0.58) {
        // Phase 2: Slash / Strike (whip torso forward-left, extend arm & wrist)
        const k = smoothstep((p - 0.32) / 0.26);
        torsoY = lerp(-0.55, 0.65, k);
        torsoX = lerp(-0.12, 0.24, k);
        rShX = lerp(-2.15, 0.72, k);
        rShZ = lerp(-0.52, 0.22, k);
        rElX = lerp(-0.85, -0.12, k);
        rWrX = lerp(-0.35, 0.55, k);
        lShX = lerp(-0.55, 0.38, k);
        lElX = lerp(-0.95, -0.45, k);
        crouch = lerp(0.04, 0.08, k);
      } else {
        // Phase 3: Follow-through & recovery to combat stance
        const k = smoothstep((p - 0.58) / 0.42);
        torsoY = lerp(0.65, 0, k);
        torsoX = lerp(0.24, 0, k);
        rShX = lerp(0.72, -0.1, k);
        rShZ = lerp(0.22, -0.16, k);
        rElX = lerp(-0.12, -0.38, k);
        rWrX = lerp(0.55, 0.1, k);
        lShX = lerp(0.38, 0.1, k);
        lElX = lerp(-0.45, -0.35, k);
        crouch = lerp(0.08, 0, k);
      }

      j.pelvis.position.set(0, 0.86 - crouch, 0);
      j.pelvis.rotation.set(crouch * 0.6, torsoY * 0.35, 0);
      j.torso.rotation.set(torsoX, torsoY, 0);
      j.neck.rotation.set(-torsoX * 0.4, -torsoY * 0.4, 0);
      j.head.rotation.set(-torsoX * 0.3, -torsoY * 0.45, 0);

      j.rightShoulder.rotation.set(rShX, 0, rShZ);
      j.rightElbow.rotation.set(rElX, 0, 0);
      j.rightWrist.rotation.set(rWrX, 0, 0);

      j.leftShoulder.rotation.set(lShX, 0, 0.25);
      j.leftElbow.rotation.set(lElX, 0, 0);
      j.leftWrist.rotation.set(0, 0, 0);

      // Planted combat stance legs flexing with crouch
      j.leftHip.rotation.set(-0.22 - crouch * 2.4, 0, 0.08);
      j.leftKnee.rotation.set(0.32 + crouch * 4.2, 0, 0);
      j.leftAnkle.rotation.set(-0.1 - crouch * 1.8, 0, 0);

      j.rightHip.rotation.set(0.24 - crouch * 1.8, 0, -0.08);
      j.rightKnee.rotation.set(0.28 + crouch * 3.8, 0, 0);
      j.rightAnkle.rotation.set(-0.2 - crouch * 1.8, 0, 0);
    } else if (animation === "pickup") {
      // Explicit 1.6s world-pickup sequence: bend & reach -> grab into rightHand -> rise
      pickupProgress = Math.min(1, pickupProgress + safeDt / 1.6);
      const p = pickupProgress;

      if (p < 0.48) {
        const k = smoothstep(p / 0.48);
        worldItem.state = "picking";
        j.pelvis.position.set(0, lerp(0.86, 0.56, k), lerp(0, 0.14, k));
        j.pelvis.rotation.set(lerp(0, 0.22, k), lerp(0, 0.15, k), 0);
        j.torso.rotation.set(lerp(0, 0.62, k), lerp(0, 0.2, k), 0);
        j.head.rotation.set(lerp(0, 0.35, k), lerp(0, -0.1, k), 0);

        j.rightShoulder.rotation.set(lerp(-0.1, -0.78, k), 0, lerp(-0.16, -0.05, k));
        j.rightElbow.rotation.set(lerp(-0.35, -0.22, k), 0, 0);
        j.rightWrist.rotation.set(lerp(0.1, 0.3, k), 0, 0);

        j.leftShoulder.rotation.set(lerp(0.1, 0.35, k), 0, lerp(0.16, 0.32, k));
        j.leftElbow.rotation.set(-0.55, 0, 0);

        j.leftHip.rotation.set(lerp(-0.04, -0.78, k), 0, 0.06);
        j.leftKnee.rotation.set(lerp(0.08, 1.32, k), 0, 0);
        j.leftAnkle.rotation.set(lerp(-0.04, -0.54, k), 0, 0);

        j.rightHip.rotation.set(lerp(0.04, -0.88, k), 0, -0.06);
        j.rightKnee.rotation.set(lerp(0.08, 1.44, k), 0, 0);
        j.rightAnkle.rotation.set(lerp(-0.04, -0.56, k), 0, 0);
      } else {
        // Physically transfer weapon from world scene into rightHand socket at p >= 0.48
        if (worldItem.state !== "held" && worldItem.id && worldItem.node) {
          equipment.equip(worldItem.id, worldItem.node);
          worldItem.state = "held";
          if (worldItem.pedestal && worldItem.pedestal.parent) {
            worldItem.pedestal.parent.remove(worldItem.pedestal);
            worldItem.pedestal = null;
          }
        }
        const k = smoothstep((p - 0.48) / 0.52);
        j.pelvis.position.set(0, lerp(0.56, 0.86, k), lerp(0.14, 0, k));
        j.pelvis.rotation.set(lerp(0.22, 0, k), lerp(0.15, 0, k), 0);
        j.torso.rotation.set(lerp(0.62, 0, k), lerp(0.2, 0, k), 0);
        j.head.rotation.set(lerp(0.35, 0, k), lerp(-0.1, 0, k), 0);

        // Heroic weapon raise as character stands up
        j.rightShoulder.rotation.set(lerp(-0.78, -0.42, k), 0, lerp(-0.05, -0.22, k));
        j.rightElbow.rotation.set(lerp(-0.22, -0.62, k), 0, 0);
        j.rightWrist.rotation.set(lerp(0.3, 0.12, k), 0, 0);

        j.leftShoulder.rotation.set(lerp(0.35, 0.08, k), 0, lerp(0.32, 0.16, k));
        j.leftElbow.rotation.set(lerp(-0.55, -0.32, k), 0, 0);

        j.leftHip.rotation.set(lerp(-0.78, -0.04, k), 0, 0.04);
        j.leftKnee.rotation.set(lerp(1.32, 0.08, k), 0, 0);
        j.leftAnkle.rotation.set(lerp(-0.54, -0.04, k), 0, 0);

        j.rightHip.rotation.set(lerp(-0.88, 0.04, k), 0, -0.04);
        j.rightKnee.rotation.set(lerp(1.44, 0.08, k), 0, 0);
        j.rightAnkle.rotation.set(lerp(-0.56, -0.04, k), 0, 0);

        if (p >= 1) {
          animation = "idle";
        }
      }
    }

    // Secondary motion on dynamic equipment (cape sway & halo float)
    const capes = equipment.getAnimatedNodes("capePivot");
    for (let i = 0; i < capes.length; i++) {
      const swayBase = animation === "walk" ? 0.22 : animation === "attack" ? 0.3 : 0.07;
      capes[i].rotation.x = swayBase + Math.sin(phase * (animation === "walk" ? 5.4 : 2.2)) * 0.09;
    }
    const halos = equipment.getAnimatedNodes("haloPivot");
    for (let i = 0; i < halos.length; i++) {
      halos[i].position.y = 0.46 + Math.sin(phase * 2.8) * 0.022;
      halos[i].rotation.y = phase * 0.7;
    }

    // Subtle idle float on un-grabbed ground item
    if (worldItem.state === "ground" || worldItem.state === "picking") {
      if (worldItem.node && worldItem.node.parent !== rig.sockets.rightHand) {
        worldItem.node.position.y = worldItem.position.y + Math.sin(phase * 3.5) * 0.02;
      }
    }
  }

  /**
   * Return an explicit, inspectable state snapshot for UI & tests.
   */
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
