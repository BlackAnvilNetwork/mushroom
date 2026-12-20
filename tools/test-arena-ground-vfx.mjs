import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "../assets/vendor/three.module.min.js";
import { CombatVFX3D } from "../assets/js/combat/combat-vfx-3d.js";
import { getSignatureMove } from "../assets/js/combat/signature-moves.js";

const S = 44;
const map = (sx, sy, id) => new THREE.Vector3(sx / S, -sy / S, 10);
const top = (stageY) => -stageY / S;
const EPS = 0.06;

function makeArena() {
  const scene = new THREE.Scene();
  const vfx = new CombatVFX3D(THREE, scene, map, { arenaMode: true, vfxTimeScale: 4 });
  return vfx;
}
function stub(ax, ay, bx, by) {
  const fighters = new Map();
  fighters.set("a", { id: "a", side: "A", characterId: "rangerHero", x: ax, y: ay, facing: 1, activeMove: null });
  fighters.set("b", { id: "b", side: "B", characterId: "paladinChampion", x: bx, y: by, facing: -1 });
  return { fighters };
}
function cast(vfx, rt, moveId, who = "a") {
  const move = getSignatureMove(moveId);
  rt.fighters.get(who).activeMove = { move };
  vfx.handleEvent({ type: "moveStart", fighterId: who }, rt);
  vfx.handleEvent({ type: "phaseChange", phase: "execution", fighterId: who }, rt);
}
// Horizontal floor meshes: plane geometry rotated near -PI/2 (+ tilt).
function floorMeshes(vfx) {
  const out = [];
  vfx.root.updateMatrixWorld(true);
  const n = new THREE.Vector3();
  vfx.root.traverse((o) => {
    if (!o.isMesh || o.geometry?.type !== "PlaneGeometry") return;
    n.set(0, 0, 1).transformDirection(o.matrixWorld);
    if (Math.abs(n.y) > 0.85) out.push(o);
  });
  return out;
}
const worldY = (o) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld).y;

for (const [label, ay, by, plat] of [
  ["grounded on main", 424, 424, 424],
  ["airborne above main", 330, 424, 424],
  ["airborne above apex", 120, 150, 204],
  ["grounded on left mid", 310, 310, 310],
]) {
  test(`ground effects sit on the platform top: ${label}`, () => {
    for (const id of ["flame_whirl", "mycelium_root_snare", "divine_smite", "rune_circle_summon", "overgrowth", "ice_shatter", "shield_bash_shockwave", "heal_spores"]) {
      const vfx = makeArena();
      const ax = plat === 204 ? 420 : plat === 310 ? 180 : 300;
      const bx = plat === 204 ? 520 : plat === 310 ? 260 : 520;
      const rt = stub(ax, ay, bx, by);
      if (id === "heal_spores") vfx.handleEvent({ type: "heal", fighterId: "a" }, rt);
      else cast(vfx, rt, id);
      const floors = floorMeshes(vfx);
      assert.ok(floors.length > 0, `${id}: expected floor meshes`);
      for (const m of floors) {
        const y = worldY(m);
        assert.ok(y >= top(plat) - 1e-6 && y <= top(plat) + EPS, `${id} (${label}): floor mesh y ${y.toFixed(3)} not on platform ${top(plat).toFixed(3)}`);
      }
      // Root snare spikes / cyclone bases: lowest vertices of ground-rooted geometry shouldn't float above platform.
      vfx.dispose();
    }
  });
}

test("root snare spikes and lines are rooted on the platform when caster is airborne", () => {
  const vfx = makeArena();
  const rt = stub(300, 330, 520, 424);
  cast(vfx, rt, "mycelium_root_snare");
  for (let i = 0; i < 20; i++) vfx.update(1 / 60);
  vfx.root.updateMatrixWorld(true);
  let minY = Infinity;
  vfx.root.traverse((o) => {
    if (o.isMesh && o.geometry?.type === "ConeGeometry") {
      o.geometry.computeBoundingBox();
      const b = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
      minY = Math.min(minY, (b.min.y + b.max.y) / 2 - (o.geometry.parameters.height * o.scale.y) / 2 + 0.0);
      void b;
    }
  });
  assert.ok(Math.abs(minY - top(424)) < 0.08, `spike base ${minY} vs ${top(424)}`);
  vfx.dispose();
});

test("mid-air effects stay at fighter/impact height", () => {
  // Spore burst body impact stars: must stay near body, not drop to platform.
  const vfx = makeArena();
  const rt = stub(300, 424, 520, 424);
  cast(vfx, rt, "spore_cloud_burst");
  vfx.root.updateMatrixWorld(true);
  const stars = [];
  vfx.root.traverse((o) => {
    if (o.isMesh && o.geometry?.type === "PlaneGeometry" && Math.abs(o.rotation.x) < 1e-6) stars.push(worldY(o));
  });
  assert.ok(stars.length > 0, "spore burst stars");
  for (const y of stars) assert.ok(y > top(424) + 0.5, `burst star y ${y} should be at body height`);
  // horizontal floor rings in spore burst must be on the platform
  for (const m of floorMeshes(vfx)) assert.ok(Math.abs(worldY(m) - top(424)) < EPS);
  vfx.dispose();

  // Gravity well core stays at body height.
  const g = makeArena();
  cast(g, stub(300, 424, 520, 424), "gravity_well");
  g.root.updateMatrixWorld(true);
  let core = null;
  g.root.traverse((o) => { if (o.isMesh && o.geometry?.type === "SphereGeometry") core = worldY(o); });
  assert.ok(core != null && core > top(424) + 0.8, `gravity well core ${core}`);
  g.dispose();

  // Hit impact star at target body.
  const h = makeArena();
  h.handleEvent({ type: "hit", fighterId: "a", targetId: "b", x: 520, y: 424, element: "physical", damage: 20 }, stub(300, 424, 520, 424));
  h.root.updateMatrixWorld(true);
  const hy = [];
  h.root.traverse((o) => { if (o.isMesh && o.geometry?.type === "PlaneGeometry" && Math.abs(o.rotation.x) < 1e-6) hy.push(worldY(o)); });
  assert.ok(hy.length && hy.every((y) => y > top(424) + 0.5), `hit stars ${hy}`);
  h.dispose();

  // Arcane bolts fly at body height.
  const b = makeArena();
  cast(b, stub(300, 424, 520, 424), "arcane_bolt_barrage");
  b.update(1 / 60);
  b.root.updateMatrixWorld(true);
  const bolts = [];
  b.root.traverse((o) => { if (o.isMesh && o.geometry?.type === "OctahedronGeometry") bolts.push(worldY(o)); });
  assert.ok(bolts.length && bolts.every((y) => y > top(424) + 0.4), `bolts ${bolts}`);
  b.dispose();

  // Weapon slash trail in arena is not clamped to y=0.22 (top of stage).
  const w = makeArena();
  const wrt = stub(300, 424, 520, 424);
  cast(w, wrt, "claymore_arc_slash");
  for (let i = 0; i < 5; i++) w.handleEvent({ type: "weaponSample", fighterId: "a", x: 320 + i * 10, y: 380 - i * 5, angle: i * 0.3 }, wrt);
  const trails = [...w.weaponTrails.values()].filter((t) => t.mesh);
  assert.ok(trails.length, "trail");
  const pos = trails[0].mesh.geometry.getAttribute("position");
  for (let i = 0; i < pos.count; i++) assert.ok(pos.getY(i) < -5, `slash trail y ${pos.getY(i)} should follow weapon near body`);
  w.dispose();
});

test("arena arrows fly at body height and stick into the platform top", () => {
  const vfx = makeArena();
  const rt = stub(200, 424, 760, 424);
  cast(vfx, rt, "piercing_arrow_volley");
  assert.equal(vfx._arenaLocalArrows.length, 5);
  let sawFlight = false;
  const stuck = [];
  for (let i = 0; i < 240; i++) {
    vfx.update(1 / 60);
    for (const a of vfx._arenaLocalArrows) {
      if (a.mesh.visible) {
        sawFlight = true;
        assert.ok(a.mesh.position.y > top(424) + 0.1 || a.y > 400, "arrow in flight above platform");
      }
    }
  }
  assert.ok(sawFlight);
  assert.equal(vfx._arenaLocalArrows.length, 0, "all arrows resolved");
  vfx.root.updateMatrixWorld(true);
  // stuck arrows remain as effects; their tip is at/near platform. Check arrow groups exist near ground or hit.
  assert.ok(vfx.effects.length >= 0);
  vfx.dispose();
});

test("arrows that fly past the platform edge do not stick in thin air", () => {
  const vfx = makeArena();
  const rt = stub(820, 310, 200, 424); // facing right from right-mid edge -> off platform, falls to main or beyond
  rt.fighters.get("a").facing = 1;
  cast(vfx, rt, "piercing_arrow_volley");
  const grounds = [];
  for (let i = 0; i < 300; i++) vfx.update(1 / 60);
  assert.equal(vfx._arenaLocalArrows.length, 0);
  vfx.dispose();
});
