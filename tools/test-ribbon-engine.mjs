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
  SOCKET_NAMES,
  BODY_CONFIGS,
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
  assert.ok(capeSize.x > 0.6 && capeSize.y > 0.5 && capeSize.z > 0.15);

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
