import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "../assets/vendor/three.module.min.js";
import {
  parseSvgPath,
  sampleSvgPath2D,
  buildRibbonBufferGeometry,
  buildLatheRibbonStrip,
  buildContinuousCapeGeometry,
  getGeometryCacheStats,
  clearGeometryCache,
  createMaterialLibrary,
  CHARACTER_HEIGHT,
  BALL_COVER_SPECS,
  SOCKET_NAMES,
  BODY_CONFIGS,
  EQUIPMENT_TABLE,
  EQUIPMENT_CATALOG,
  EQUIPMENT_IDS,
  createRibbonCharacterInstance,
} from "../assets/js/ribbon-engine/index.js";

test("SVG path parser handles M, L, Q, C, Z and samples uniform points", () => {
  const cmds = parseSvgPath("M 0 0 L 0.2 0.1 Q 0.4 0.3 0.6 0.2 C 0.7 0.1 0.8 0.4 1.0 0.5 Z");
  assert.equal(cmds.length, 5);
  assert.deepEqual(
    cmds.map((c) => c.type),
    ["M", "L", "Q", "C", "Z"],
  );
  const pts = sampleSvgPath2D("M 0 0 C 0.1 0.3 0.3 0.3 0.4 0.6", 16);
  assert.equal(pts.length, 17);
  assert.equal(pts[0].t, 0);
  assert.equal(pts[16].t, 1);
  assert.ok(Math.abs(pts[16].x - 0.4) < 1e-4);
  assert.ok(Math.abs(pts[16].y - 0.6) < 1e-4);
});

test("buildRibbonBufferGeometry & buildLatheRibbonStrip generate true 3D volumetric BufferGeometry", () => {
  clearGeometryCache();
  const sweepGeom = buildRibbonBufferGeometry(THREE, {
    id: "test-sweep",
    path: "M 0 0 C 0.1 0.2 -0.1 0.4 0 0.6",
    width: [0.08, 0.12, 0.04],
    thickness: 0.03,
    crossSection: "beveled",
    curvature: 0.2,
    depth: 0.05,
    segments: 14,
  });

  assert.ok(sweepGeom instanceof THREE.BufferGeometry);
  assert.ok(sweepGeom.attributes.position.count > 40);
  assert.ok(sweepGeom.attributes.normal.count === sweepGeom.attributes.position.count);
  assert.ok(sweepGeom.getIndex().count > 60);

  const size = new THREE.Vector3();
  sweepGeom.boundingBox.getSize(size);
  assert.ok(size.x > 0.02, `Expected positive 3D X span, got ${size.x}`);
  assert.ok(size.y > 0.4, `Expected positive 3D Y span, got ${size.y}`);
  assert.ok(size.z > 0.015, `Expected positive 3D Z thickness (not flat 2D!), got ${size.z}`);

  const latheGeom = buildLatheRibbonStrip(THREE, {
    id: "test-lathe",
    path: "M 0.35 0.10 Q 0.38 0.16 0.30 0.22",
    thickness: 0.028,
    segments: 5,
    radialSegments: 24,
  });
  const latheSize = new THREE.Vector3();
  latheGeom.boundingBox.getSize(latheSize);
  assert.ok(latheSize.x > 0.5 && latheSize.y > 0.08 && latheSize.z > 0.5);
});

test("Character rig exposes consistent anatomical skeleton & all 13 standardized sockets", () => {
  clearGeometryCache();
  const inst = createRibbonCharacterInstance(THREE);
  const { rig } = inst;

  // Verify explicit joint hierarchy
  assert.equal(rig.joints.torso.parent, rig.joints.pelvis);
  assert.equal(rig.joints.head.parent, rig.joints.neck);
  assert.equal(rig.joints.leftWrist.parent, rig.joints.leftElbow);
  assert.equal(rig.joints.rightWrist.parent, rig.joints.rightElbow);
  assert.equal(rig.joints.leftAnkle.parent, rig.joints.leftKnee);
  assert.equal(rig.joints.rightAnkle.parent, rig.joints.rightKnee);

  // Verify all 13 sockets exist and are parented to their exact anatomical joints
  assert.equal(SOCKET_NAMES.length, 13);
  for (const name of SOCKET_NAMES) {
    assert.ok(rig.sockets[name], `Missing socket: ${name}`);
  }
  assert.equal(rig.sockets.head.parent, rig.joints.head);
  assert.equal(rig.sockets.rightHand.parent, rig.joints.rightWrist);
  assert.equal(rig.sockets.leftHand.parent, rig.joints.leftWrist);
  assert.equal(rig.sockets.leftShoulder.parent, rig.joints.leftShoulder);
  assert.equal(rig.sockets.rightShoulder.parent, rig.joints.rightShoulder);
  assert.equal(rig.sockets.leftFoot.parent, rig.joints.leftAnkle);
  assert.equal(rig.sockets.rightFoot.parent, rig.joints.rightAnkle);

  // Verify parametric body configurations mutate proportions on the same rig
  for (const cfgId of Object.keys(BODY_CONFIGS)) {
    rig.applyBodyConfig(cfgId);
    assert.equal(rig.getBodyConfig(), cfgId);
  }
  inst.dispose();
});

test("All 10 modular equipment assets attach, detach, replace, and clear without rebuilding character", () => {
  clearGeometryCache();
  const inst = createRibbonCharacterInstance(THREE);
  const { rig, equipment } = inst;

  assert.ok(EQUIPMENT_IDS.length >= 19, 'Expected 19 handcrafted equipment variants');
  const baseRibbonCount = rig.getGeometryStats().ribbonCount;

  // Equip all 10 (with sword) -> verify children attached to sockets
  equipment.equipAll("sword");
  assert.ok(equipment.isEquipped("sword"));
  assert.ok(equipment.isEquipped("shield"));
  assert.ok(equipment.isEquipped("helmet"));
  assert.ok(equipment.isEquipped("chestArmor"));
  assert.ok(equipment.isEquipped("shoulderArmor"));
  assert.ok(equipment.isEquipped("boots"));
  assert.ok(equipment.isEquipped("backpack"));
  assert.ok(equipment.isEquipped("cape"));
  assert.ok(equipment.isEquipped("halo"));
  assert.ok(rig.getGeometryStats().ribbonCount > baseRibbonCount + 20);
  assert.equal(rig.sockets.leftShoulder.children.length, 1);
  assert.equal(rig.sockets.rightShoulder.children.length, 1);
  assert.equal(rig.sockets.leftFoot.children.length, 1);
  assert.equal(rig.sockets.rightFoot.children.length, 1);

  // Continuous pleated cape generates a single unbroken 3D mesh with positive X/Y/Z volume
  const capeGeom = buildContinuousCapeGeometry(THREE, { pleats: 8 });
  const capeSize = new THREE.Vector3();
  capeGeom.boundingBox.getSize(capeSize);
  assert.ok(capeSize.x >= 0.48 && capeSize.y >= 0.50 && capeSize.z >= 0.04);

  // Replace weapon: sword -> claymore -> staff cleanly swaps rightHand socket without leaking
  equipment.replaceWeapon('claymore');
  assert.equal(equipment.isEquipped('claymore'), true);
  assert.equal(equipment.isEquipped('sword'), false);
  equipment.replaceWeapon("staff");
  assert.equal(equipment.isEquipped("sword"), false);
  assert.equal(equipment.isEquipped("staff"), true);
  assert.equal(rig.sockets.rightHand.children.length, 1);

  // Remove all equipment -> returns cleanly to exact naked base ribbon count & empty sockets
  equipment.unequipAll();
  assert.equal(equipment.getEquippedIds().length, 0);
  assert.equal(rig.getGeometryStats().ribbonCount, baseRibbonCount);
  for (const s of SOCKET_NAMES) {
    assert.equal(rig.sockets[s].children.length, 0, `Socket ${s} leaked children after unequipAll`);
  }
  inst.dispose();
});

test("Explicit animator drives real joint angles for walk, attack, and live world weapon pickup", () => {
  clearGeometryCache();
  const scene = new THREE.Scene();
  const inst = createRibbonCharacterInstance(THREE);
  scene.add(inst.root);

  // Walk drives hip, knee, and shoulder articulation
  inst.animator.setAnimation("walk");
  inst.animator.update(0.25);
  const walkState = inst.animator.getState();
  assert.equal(walkState.animation, "walk");
  assert.ok(Math.abs(walkState.joints.leftHip.x) > 0.1 || Math.abs(walkState.joints.rightHip.x) > 0.1);
  assert.ok(Math.abs(walkState.joints.leftShoulder.x) > 0.1);

  // Attack drives torso twist & right arm windup/strike
  inst.animator.setAnimation("attack");
  for (let i = 0; i < 8; i++) inst.animator.update(0.04);
  const atkState = inst.animator.getState();
  assert.equal(atkState.animation, "attack");
  assert.ok(Math.abs(atkState.joints.rightShoulder.x) > 0.5);
  assert.ok(Math.abs(atkState.joints.torso.y) > 0.2);

  // Live world pickup spawns weapon in scene, then physically transfers it to rightHand socket
  inst.animator.startPickup("sword", scene);
  assert.equal(inst.animator.getState().worldItem.state, "ground");
  assert.equal(inst.equipment.isEquipped("sword"), false);

  for (let i = 0; i < 36; i++) inst.animator.update(0.05);
  const pickedState = inst.animator.getState();
  assert.equal(pickedState.worldItem.state, "held");
  assert.equal(inst.equipment.isEquipped("sword"), true);
  assert.equal(inst.rig.sockets.rightHand.children.length, 1);

  inst.dispose();
});

test("Geometry caching reuses compiled BufferGeometry across multiple simultaneous characters", () => {
  clearGeometryCache();
  const sharedMats = createMaterialLibrary(THREE);
  const c1 = createRibbonCharacterInstance(THREE, { materialLibrary: sharedMats, initialEquip: "all" });
  const afterFirst = getGeometryCacheStats();

  const c2 = createRibbonCharacterInstance(THREE, { materialLibrary: sharedMats, initialEquip: "all" });
  const c3 = createRibbonCharacterInstance(THREE, { materialLibrary: sharedMats, initialEquip: "all" });
  const afterThree = getGeometryCacheStats();

  assert.equal(afterThree.cachedGeometries, afterFirst.cachedGeometries, "Multiple characters should allocate 0 new BufferGeometries");
  assert.ok(afterThree.cacheHits > afterFirst.cacheHits + 100, "Expected heavy cache reuse across 3 instances");

  c1.dispose();
  c2.dispose();
  c3.dispose();
  sharedMats.dispose();
});

test("Production rigging spec: gripR, shieldMount (<=0.5H, 10 deg), 13 ball covers, rounded mitts, and single-Map equipment table", () => {
  clearGeometryCache();
  const inst = createRibbonCharacterInstance(THREE);
  const { rig, equipment, materialLibrary } = inst;
  const H = CHARACTER_HEIGHT;

  // 1. gripR child of rightWrist; sword mounted at local (0,0,0) identity with handle at origin & blade along +Y
  assert.equal(rig.gripR.name, "gripR");
  assert.equal(rig.gripR.parent, rig.joints.rightWrist);
  equipment.equip("sword");
  assert.equal(rig.gripR.children.length, 1);
  const swordNode = rig.gripR.children[0];
  assert.deepEqual(swordNode.position.toArray(), [0, 0, 0]);
  assert.deepEqual([swordNode.rotation.x, swordNode.rotation.y, swordNode.rotation.z], [0, 0, 0]);
  const swordBox = new THREE.Box3().setFromObject(swordNode);
  // Handle centered near y=0 (pommel negative, blade extending strongly along +Y)
  assert.ok(swordBox.min.y < -0.08 && swordBox.min.y > -0.25, `Expected sword handle/pommel below origin, got min.y=${swordBox.min.y}`);
  assert.ok(swordBox.max.y > 0.80, `Expected sword blade pointing strongly along +Y, got max.y=${swordBox.max.y}`);

  // 2. shieldMount child of leftElbow (left forearm), tilted 10 deg outward, shields strictly <= 0.5H tall
  assert.equal(rig.shieldMount.name, "shieldMount");
  assert.equal(rig.shieldMount.parent, rig.joints.leftElbow);
  assert.ok(Math.abs(rig.shieldMount.rotation.y - (Math.PI * 10) / 180) < 1e-5, "shieldMount must tilt 10 deg outward");

  for (const shId of ["shield", "aegis"]) {
    equipment.equip(shId);
    assert.equal(rig.shieldMount.children.length, 1);
    const shNode = rig.shieldMount.children[0];
    assert.deepEqual(shNode.position.toArray(), [0, 0, 0]);
    const shBox = new THREE.Box3().setFromObject(shNode);
    const shHeight = shBox.max.y - shBox.min.y;
    assert.ok(shHeight <= 0.5 * H + 1e-4, `Shield "${shId}" height ${shHeight.toFixed(3)} exceeds 0.5H (${(0.5 * H).toFixed(3)})`);
  }

  // 3. All 13 ball joint covers exist on their exact joints with radius = 1.05x limb
  const expectedCoverJoints = Object.keys(BALL_COVER_SPECS);
  assert.equal(expectedCoverJoints.length, 13);
  for (const jn of expectedCoverJoints) {
    const cov = rig.jointCovers[jn];
    assert.ok(cov, `Missing ball joint cover on ${jn}`);
    assert.equal(cov.mesh.parent, rig.joints[jn]);
    assert.ok(Math.abs(cov.radius - BALL_COVER_SPECS[jn].limbRadius * 1.05) < 1e-6);
  }

  // 4. Rounded mitts (scaled 1, 0.9, 0.75; 0.07H wide) + thumbs (0.03H) & 10%+ darker than body skin
  for (const side of ["left", "right"]) {
    const { mitt, thumb } = rig.hands[side];
    assert.ok(mitt && thumb);
    assert.deepEqual(mitt.scale.toArray(), [1, 0.9, 0.75]);
    assert.ok(Math.abs(mitt.userData.width - 0.07 * H) < 1e-6);
    assert.ok(Math.abs(thumb.userData.diameter - 0.03 * H) < 1e-6);
  }
  const skinLum = materialLibrary.get("stemSkin").color.getHSL({ h: 0, s: 0, l: 0 }).l;
  const mittLum = materialLibrary.get("mittSkin").color.getHSL({ h: 0, s: 0, l: 0 }).l;
  assert.ok(Math.abs(skinLum - mittLum) / skinLum >= 0.10, `Mitt must be >=10% darker/lighter than body (skin=${skinLum}, mitt=${mittLum})`);

  // 5. Single canonical EQUIPMENT_TABLE + ONE Map (slot -> item) + preset clear-all + armored joint cover sync
  assert.ok(EQUIPMENT_TABLE.length >= 30, `Expected >= 30 equipment entries (19 base + Ranger + Mage), got ${EQUIPMENT_TABLE.length}`);
  for (const row of EQUIPMENT_TABLE) {
    assert.ok(row.id && row.displayName && row.slot);
  }
  equipment.equipPreset("paladinChampion");
  assert.equal(equipment.slotMap.get("weapon")?.id, "claymore");
  assert.equal(equipment.slotMap.get("shield")?.id, "aegis");
  assert.equal(rig.jointCovers.leftShoulder.mesh.material.userData.materialKey, "etchedSteel");
  assert.equal(rig.jointCovers.leftKnee.mesh.material.userData.materialKey, "etchedSteel");

  // Equipping a second item into the same slot removes the old one
  equipment.equip("sword");
  assert.equal(equipment.slotMap.get("weapon")?.id, "sword");
  assert.equal(equipment.isEquipped("claymore"), false);
  assert.equal(rig.gripR.children.length, 1);

  // Preset clears all slots first
  equipment.equipPreset("naked");
  assert.equal(equipment.slotMap.size, 0);
  assert.equal(rig.jointCovers.leftShoulder.mesh.material.userData.materialKey, "stemSkin");

  inst.dispose();
});

test("Step 2 cape spec: shoulder width = torso width, hem = 1.2x shoulder, hem 0.04H above ground, outward flare <= 5 deg", () => {
  clearGeometryCache();
  const inst = createRibbonCharacterInstance(THREE);
  const { rig, equipment } = inst;
  const H = CHARACTER_HEIGHT;

  for (const capeId of ["cape", "royalCape"]) {
    equipment.equip(capeId);
    rig.root.updateMatrixWorld(true);
    const capeGroup = equipment.slotMap.get("cape").nodes[0].group;
    const capeMesh = capeGroup.children.find((c) => c.name.includes("continuous"));
    assert.ok(capeMesh, `Missing continuous cape mesh for ${capeId}`);

    const box = new THREE.Box3().setFromObject(capeMesh);
    const hemY = box.min.y;
    const targetHemY = 0.04 * H;
    assert.ok(
      Math.abs(hemY - targetHemY) <= 0.015,
      `${capeId} hem world Y (${hemY.toFixed(4)}) must be ~0.04H (${targetHemY.toFixed(4)})`,
    );

    // Check top width vs bottom width from geometry positions directly
    const pos = capeMesh.geometry.attributes.position;
    let topMinX = Infinity, topMaxX = -Infinity, botMinX = Infinity, botMaxX = -Infinity;
    let topZ = 0, botZ = 0, topCount = 0, botCount = 0;
    let maxY = -Infinity, minY = Infinity;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y > maxY) maxY = y;
      if (y < minY) minY = y;
    }
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (y > maxY - 0.01) {
        if (x < topMinX) topMinX = x;
        if (x > topMaxX) topMaxX = x;
        topZ += z; topCount++;
      }
      if (y < minY + 0.02) {
        if (x < botMinX) botMinX = x;
        if (x > botMaxX) botMaxX = x;
        botZ += z; botCount++;
      }
    }
    const shoulderW = topMaxX - topMinX;
    const hemW = botMaxX - botMinX;
    const ratio = hemW / shoulderW;
    if (capeId === "royalCape") {
      // Concept Art Knight hero cape intentionally flares wide behind both legs/knees (triangular silhouette)
      assert.ok(ratio >= 1.8 && ratio <= 2.2, `${capeId} heroic hem/shoulder ratio (${ratio.toFixed(3)}) must be in [1.8, 2.2]`);
    } else {
      assert.ok(Math.abs(ratio - 1.2) < 0.03, `${capeId} hem/shoulder ratio (${ratio.toFixed(3)}) must be ~1.2`);
    }

    const dropLen = maxY - minY;
    const deltaZ = Math.abs(botZ / botCount - topZ / topCount);
    const flareDeg = (Math.atan2(deltaZ, dropLen) * 180) / Math.PI;
    const maxFlare = capeId === "royalCape" ? 8.0 : 5.0;
    assert.ok(flareDeg <= maxFlare, `${capeId} outward flare (${flareDeg.toFixed(2)} deg) must be <= ${maxFlare} deg`);
  }
  inst.dispose();
});

test("All 3 concept-art archetypes (Knight, Forest Ranger, Purple Arcane Mage) equip cleanly, swap cap/eyes, and restore on switch", () => {
  clearGeometryCache();
  const inst = createRibbonCharacterInstance(THREE);
  const { rig, equipment } = inst;

  // 1. Mushroom Knight (paladinChampion)
  assert.equal(equipment.equipPreset("paladinChampion"), true);
  assert.equal(rig.capAnchor.visible, true);
  assert.equal(rig.eyes.left.material.userData.materialKey, "eyeGlossy");
  assert.equal(equipment.slotMap.get("weapon")?.id, "claymore");
  assert.equal(rig.sockets.leftThigh.children.length, 1);
  assert.equal(rig.sockets.rightThigh.children.length, 1);

  // 2. Forest Ranger (rangerHero)
  assert.equal(equipment.equipPreset("rangerHero"), true);
  assert.equal(rig.capAnchor.visible, true);
  assert.equal(rig.eyes.left.material.userData.materialKey, "eyeGlossy");
  assert.equal(equipment.slotMap.get("weapon")?.id, "rangerLanternStaff");
  assert.equal(equipment.slotMap.get("cape")?.id, "rangerCloak");
  assert.equal(rig.gripR.children.length, 1);

  // 3. Purple Arcane Mage (arcaneSage) — hides red base cap & switches eyes to violet
  assert.equal(equipment.equipPreset("arcaneSage"), true);
  assert.equal(rig.capAnchor.visible, false);
  assert.equal(rig.eyes.left.material.userData.materialKey, "eyeViolet");
  assert.equal(equipment.slotMap.get("head")?.id, "mageWizardCap");
  assert.equal(equipment.slotMap.get("weapon")?.id, "mageAmethystStaff");
  assert.equal(rig.gripR.children.length, 1);

  // 4. Switching back to naked restores red base cap & warm espresso eyes
  assert.equal(equipment.equipPreset("naked"), true);
  assert.equal(rig.capAnchor.visible, true);
  assert.equal(rig.eyes.left.material.userData.materialKey, "eyeGlossy");
  assert.equal(equipment.slotMap.size, 0);

  inst.dispose();
});

// ---------------------------------------------------------------------------
// Knight grip fix + procedural animation library + facial expressions
// ---------------------------------------------------------------------------
import { ANIMATION_STATES, EXPRESSIONS } from "../assets/js/ribbon-engine/index.js";

function snapshotJoints(rig) {
  const out = [];
  for (const n of ["pelvis", "torso", "head", "leftShoulder", "rightShoulder", "leftHip", "rightHip", "leftKnee", "rightKnee"]) {
    const j = rig.joints[n];
    out.push(j.rotation.x, j.rotation.y, j.rotation.z, j.position.y);
  }
  return out;
}
function allFinite(rig) {
  let ok = true;
  rig.root.traverse((o) => {
    for (const v of [o.position.x, o.position.y, o.position.z, o.rotation.x, o.rotation.y, o.rotation.z, o.quaternion.w]) {
      if (!Number.isFinite(v)) ok = false;
    }
  });
  return ok;
}

test("Knight broadsword grip is rotated in-hand and kite shield is held forward without arm clipping", () => {
  const inst = createRibbonCharacterInstance(THREE);
  inst.equipment.equipPreset("paladinChampion");
  for (let i = 0; i < 60; i++) inst.animator.update(0.016);
  inst.root.updateMatrixWorld(true);
  const sword = inst.rig.gripR.children[0];
  const swordInner = sword.children.find((c) => c.userData?.gripAdjust);
  assert.ok(swordInner, "claymore has an inner gripAdjust group");
  assert.ok(Math.abs(swordInner.rotation.x) > 0.2, "broadsword is rotated within the grip");
  assert.deepEqual(sword.position.toArray(), [0, 0, 0], "socket group stays at gripR origin");
  const q = new THREE.Quaternion();
  swordInner.getWorldQuaternion(q);
  const blade = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
  assert.ok(blade.y < -0.4, `blade points downward, got y=${blade.y.toFixed(3)}`);
  assert.ok(blade.z > 0.3, `blade points slightly forward, got z=${blade.z.toFixed(3)}`);

  const shield = inst.rig.shieldMount.children[0];
  const shieldInner = shield.children.find((c) => c.userData?.gripAdjust);
  assert.ok(shieldInner, "aegis has an inner gripAdjust group");
  assert.ok(shieldInner.position.z > 0.1, "shield shifted forward (+Z)");
  const shBox = new THREE.Box3().setFromObject(shield);
  const armMeshes = [];
  inst.rig.joints.leftShoulder.traverse((o) => {
    if (o.isMesh && !o.name.startsWith("ae-")) armMeshes.push(o);
  });
  const v = new THREE.Vector3();
  let inside = 0;
  for (const m of armMeshes) {
    const p = m.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
      if (shBox.containsPoint(v)) inside++;
    }
  }
  assert.equal(inside, 0, "no left-arm vertices inside the shield bounding box");
  inst.dispose();
});

test("Procedural animation library: idle/walk/run loops and jump/attack/cast/hit/victory one-shots are finite, distinct and recover grounded", () => {
  for (const s of ["idle", "walk", "run", "jump", "attack", "cast", "hit", "victory"]) {
    assert.ok(ANIMATION_STATES.includes(s), `ANIMATION_STATES lists ${s}`);
  }
  for (const preset of ["paladinChampion"]) {
    const inst = createRibbonCharacterInstance(THREE);
    inst.equipment.equipPreset(preset);
    const A = inst.animator;
    const signatures = {};
    for (const st of ["idle", "walk", "run", "jump", "attack", "attack_slash", "cast", "attack_cast", "hit", "hurt", "victory"]) {
      A.setState("idle");
      for (let i = 0; i < 90; i++) A.update(1 / 60);
      assert.equal(A.setState(st), true, `setState(${st}) accepted`);
      let maxPelvis = -Infinity;
      const samples = [];
      for (let i = 0; i < 30; i++) {
        A.update(1 / 60);
        assert.ok(allFinite(inst.rig), `${st} finite at frame ${i}`);
        maxPelvis = Math.max(maxPelvis, inst.rig.joints.pelvis.position.y);
        if (i === 14 || i === 26) samples.push(...snapshotJoints(inst.rig).map((x) => Number(x.toFixed(2))));
      }
      signatures[st] = samples.join(",");
      for (let i = 0; i < 240; i++) A.update(1 / 60);
      assert.ok(allFinite(inst.rig), `${st} finite after recovery`);
      assert.equal(A.isOneShotActive(), false, `${st} one-shot finished`);
      const py = inst.rig.joints.pelvis.position.y;
      assert.ok(py > 0.33 && py < 0.41, `${st} recovered grounded (pelvis y=${py.toFixed(3)})`);
      if (st === "jump") assert.ok(maxPelvis > 0.5, `jump leaves the ground (max pelvis ${maxPelvis.toFixed(3)})`);
      if (st === "victory") assert.ok(maxPelvis > 0.42, `victory hops (max pelvis ${maxPelvis.toFixed(3)})`);
    }
    const distinct = new Set(["idle", "walk", "run", "jump", "attack", "cast", "hit", "victory"].map((s) => signatures[s]));
    assert.equal(distinct.size, 8, "all 8 core states produce distinct joint transforms");
    // Aliases resolve to the same underlying motion (compare canonical state names)
    for (const [alias, canon] of [["attack_slash", "attack"], ["attack_cast", "cast"], ["hurt", "hit"]]) {
      A.setState(alias);
      assert.equal(A.getState().animation, canon, `${alias} -> ${canon}`);
      for (let i = 0; i < 200; i++) A.update(1 / 60);
    }

    // triggerOneShot returns to the looping state it interrupted
    A.setState("run");
    for (let i = 0; i < 30; i++) A.update(1 / 60);
    assert.equal(A.triggerOneShot("jump", 0.8), true);
    assert.equal(A.isOneShotActive(), true);
    for (let i = 0; i < 90; i++) A.update(1 / 60);
    assert.equal(A.getState().animation, "run", "returns to run after jump");

    // Crossfade: a state change never snaps (first frame moves only part-way)
    A.setState("idle");
    for (let i = 0; i < 60; i++) A.update(1 / 60);
    const before = inst.rig.joints.rightShoulder.rotation.x;
    A.setState("victory");
    A.update(1 / 60);
    const after = inst.rig.joints.rightShoulder.rotation.x;
    assert.ok(Math.abs(after - before) < 0.6, "crossfade avoids snapping on transition");

    // Legacy API still works after extended states
    A.setAnimation("walk");
    A.update(0.25);
    assert.equal(A.getState().animation, "walk");
    inst.dispose();
  }
});

test("Five facial expressions swap cleanly across espresso and violet eye variants", () => {
  assert.deepEqual([...EXPRESSIONS], ["neutral", "happy", "surprised", "angry", "hurt"]);
  const inst = createRibbonCharacterInstance(THREE);
  const rig = inst.rig;
  assert.equal(typeof rig.setExpression, "function");
  assert.equal(rig.getExpression(), "neutral");
  for (const variant of ["espresso", "violet"]) {
    rig.setEyeVariant(variant);
    const seen = new Set();
    for (const ex of EXPRESSIONS) {
      rig.setExpression(ex);
      assert.equal(rig.getExpression(), ex);
      assert.equal(rig.getEyeVariant(), variant, "expression keeps the eye variant");
      const vis = rig.expressionRoot.children.filter((c) => c.visible).map((c) => c.name).sort();
      seen.add(vis.join("|"));
      const closed = ex === "happy" || ex === "hurt";
      assert.equal(rig.eyes.left.visible, !closed, `${ex}: glossy eye visibility`);
      assert.equal(rig.eyes.right.visible, !closed, `${ex}: glossy eye visibility`);
      for (const c of rig.expressionRoot.children) {
        if (c.visible) assert.equal(c.userData.expressionPart, ex, `${c.name} belongs to ${ex}`);
      }
      if (ex !== "neutral") assert.ok(vis.some((n) => n.startsWith("expr_mouth_")), `${ex} shows a mouth`);
    }
    assert.equal(seen.size, 5, "each expression shows a distinct set of face parts");
  }
  rig.setExpression("happy");
  rig.setEyeVariant("espresso");
  assert.equal(rig.getExpression(), "happy", "changing eye variant keeps the expression");
  rig.setExpression("bogus");
  assert.equal(rig.getExpression(), "neutral", "unknown expression falls back to neutral");
  inst.dispose();
});
