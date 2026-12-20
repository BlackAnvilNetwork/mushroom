/**
 * Forest Ranger ("rangerHero") Procedural 3D Equipment Archetype — v2 Chibi-Heroic Sculpt
 * Matching Concept Art 2:
 *   - Chunky dark-brown cloth/leather adventurer trousers (leftThigh / rightThigh) + pelvis breeches
 *     overlapping deeply into tall chunky laced cuffed leather boots (zero bare white stick legs!)
 *   - Wider open flared olive hooded cloak (#4c5c34) whose lower hem visibly flares wide behind BOTH legs
 *     in Front view, with thick 3D warm-gold hem & side trim (#c9963b), fuller shoulder mantle/capelet,
 *     deep chunkier 4-fold hood behind neck, and embossed golden 3-leaf emblem on lower back
 *   - Fuller multi-fold crimson neck scarf (#b52220) + larger bold gold 4-point compass/sunburst brooch
 *   - Fitted brown leather jerkin (#6b4426) with bold diagonal crimson-leather chest strap & brass rivets,
 *     puffed cream rolled-cuff sleeves, thick cuffed brown leather bracers + dark leather mitt/gloves
 *   - Chunky stitched belt + square brass buckle, prominent double-strapped boxy right-hip satchel &
 *     flapped left-hip pouch, flanking brown leather hip/skirt flaps framing a crisp cream front waist
 *     tabard with bold red geometric spiral/rune border & center emblem
 *   - Thicker gnarled twisted-root oak lantern staff mounted at gripR identity (0,0,0), grip at y=0,
 *     shaft along +Y curving outward cleanly past the wider r ~ 0.63 umbrella cap rim, cradling a
 *     ~35% larger & brighter glowing amber-gold faceted crystal lantern in a thick dark iron/gold cage
 *     with 2 larger vibrant green sculpted leaves with raised central veins.
 *
 * Pure vanilla Three.js r170 ES module (no build step).
 */

import * as DefaultTHREE from "../../../vendor/three.module.min.js";
import { createPainterlyMaterials } from "./painterly-textures.js";

// ---------------------------------------------------------------------------
// Argument & Material Resolution Helpers
// ---------------------------------------------------------------------------

function resolveThreeAndMaterials(arg1, arg2) {
  let THREE = DefaultTHREE;
  let inputMats = null;
  if (arg1 && typeof arg1 === "object" && typeof arg1.Group === "function" && typeof arg1.Mesh === "function") {
    THREE = arg1;
    inputMats = arg2 || null;
  } else {
    inputMats = arg1 || null;
  }
  return { THREE, inputMats };
}

function resolveMaterialSet(THREE, inputMats) {
  let ownsMaterials = false;
  let defaults = null;

  const ensureDefaults = () => {
    if (!defaults) {
      defaults = createPainterlyMaterials(THREE);
      ownsMaterials = true;
    }
    return defaults;
  };

  const pick = (keys, fallbackKey) => {
    if (inputMats) {
      for (const k of keys) {
        if (typeof inputMats.get === "function") {
          const found = inputMats.get(k);
          if (found) return found;
        }
        if (inputMats[k] && inputMats[k].isMaterial) {
          return inputMats[k];
        }
      }
    }
    return ensureDefaults()[fallbackKey];
  };

  const mats = {
    crimson: pick(["clothCrimson", "crimsonCloth", "royalCape"], "clothCrimson"),
    olive: pick(["clothOlive", "oliveCloth", "cape"], "clothOlive"),
    cloakEmblem: pick(["cloakLeafEmblem", "clothOlive"], "cloakLeafEmblem"),
    cream: pick(["clothCream", "creamCloth"], "clothCream"),
    tabardRune: pick(["tabardRune", "clothCream"], "tabardRune"),
    leather: pick(["leather", "brownLeather"], "leather"),
    leatherDark: pick(["leatherDark", "darkLeather", "leather"], "leatherDark"),
    trouserBrown: pick(["trouserBrown", "leatherDark", "leather"], "trouserBrown"),
    leatherStrap: pick(["leatherRedStrap", "redLeather", "leather"], "leatherRedStrap"),
    gold: pick(["gold", "antiqueGold", "filigreeGold"], "gold"),
    steel: pick(["steel", "gunmetal", "etchedSteel"], "steel"),
    darkIron: pick(["darkIron", "iron", "steel"], "darkIron"),
    oakWood: pick(["oakWood", "wood", "leatherDark"], "oakWood"),
    amberCrystal: pick(["amberCrystal", "lanternCrystal", "amberGem"], "amberCrystal"),
    amberHalo: pick(["amberHalo"], "amberHalo"),
    leafGreen: pick(["leafGreen", "foliage"], "leafGreen"),
  };

  return {
    mats,
    disposeDefaults() {
      if (ownsMaterials && defaults && typeof defaults.dispose === "function") {
        defaults.dispose();
      }
    },
  };
}

function enableShadows(root, cast = true, receive = true) {
  root.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = obj.userData.noShadowCast ? false : cast;
      obj.receiveShadow = obj.userData.noShadowReceive ? false : receive;
    }
  });
  return root;
}

function collectGeometries(root, set) {
  root.traverse((obj) => {
    if (obj.isMesh && obj.geometry) {
      set.add(obj.geometry);
    }
  });
}

// ---------------------------------------------------------------------------
// Custom Procedural Geometry Builders (zero NaN, clean normals & UVs)
// ---------------------------------------------------------------------------

function buildTaperedCurveGeometry(THREE, curve, {
  tubularSegments = 40,
  radialSegments = 12,
  radiusStart = 0.032,
  radiusEnd = 0.018,
  twistFreq = 0,
  twistAmp = 0,
  fluteCount = 4,
  radiusFn = null,
} = {}) {
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  const P = new THREE.Vector3();
  const N = new THREE.Vector3();
  const B = new THREE.Vector3();
  const v = new THREE.Vector3();

  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    curve.getPointAt(t, P);
    N.copy(frames.normals[i]);
    B.copy(frames.binormals[i]);

    const baseR = radiusFn ? radiusFn(t) : radiusStart + (radiusEnd - radiusStart) * t;

    for (let j = 0; j <= radialSegments; j++) {
      const s = j / radialSegments;
      const phi = s * Math.PI * 2;
      const flute = twistFreq > 0 ? Math.sin(phi * fluteCount + t * twistFreq) * twistAmp : 0;
      const r = Math.max(0.0025, baseR * (1 + flute));

      const cos = Math.cos(phi);
      const sin = Math.sin(phi);
      const nx = cos * N.x + sin * B.x;
      const ny = cos * N.y + sin * B.y;
      const nz = cos * N.z + sin * B.z;

      v.set(P.x + r * nx, P.y + r * ny, P.z + r * nz);
      positions.push(v.x, v.y, v.z);
      normals.push(nx, ny, nz);
      uvs.push(s, t * 4);
    }
  }

  const stride = radialSegments + 1;
  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpted 3D curved leaf blade with pronounced raised central vein ridge.
 */
function buildLeafBladeGeometry(THREE, length = 0.19, maxWidth = 0.074, arch = 0.032) {
  const segL = 12;
  const segW = 6;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= segL; i++) {
    const t = i / segL;
    const widthProfile = Math.sin(Math.pow(t, 0.72) * Math.PI);
    const halfW = maxWidth * 0.5 * widthProfile;
    const y = t * length;
    const droopZ = Math.sin(t * Math.PI) * arch - t * t * arch * 0.55;

    for (let j = 0; j <= segW; j++) {
      const u = j / segW;
      const s = (u - 0.5) * 2; // -1..+1
      const x = s * halfW;
      // Central raised rib + natural V-fold across blade
      const veinRidge = Math.exp(-s * s * 18) * 0.0065 * (1 - t * 0.65);
      const foldZ = Math.abs(s) * halfW * 0.28 + veinRidge;
      positions.push(x, y, droopZ + foldZ);
      uvs.push(u, t);
    }
  }

  const stride = segW + 1;
  for (let i = 0; i < segL; i++) {
    for (let j = 0; j < segW; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Wide open flared olive cloak sheet whose lower hem sweeps wide past BOTH legs
 * in Front view with clean 0..1 UVs and organic pleated volume.
 */
function buildFlaredCloakSheetGeometry(THREE, {
  topWidth = 0.46,
  hemWidth = 0.88,
  length = 0.60,
  flareZ = -0.155,
  wrapArcTop = 0.78,
  wrapArcHem = 0.42,
  segU = 28,
  segV = 20,
} = {}) {
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV; // 0 = collar, 1 = hem
    const w = topWidth + (hemWidth - topWidth) * Math.pow(v, 0.80);
    const wrapArc = wrapArcTop + (wrapArcHem - wrapArcTop) * v;
    const y = -v * length;
    const baseZ = flareZ * Math.pow(v, 1.08);

    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const s = (u - 0.5) * 2; // -1..+1
      const x = s * w * 0.5;

      // Sweeps forward slightly around shoulders & flanks so edges frame both legs in Front view
      const shoulderWrapZ = (1 - Math.cos(s * wrapArc)) * 0.19;
      const pleat = Math.sin(s * Math.PI * 3.0) * 0.020 * Math.pow(v, 0.70);
      const z = baseZ + shoulderWrapZ + pleat;

      positions.push(x, y, z);
      uvs.push(u, 1 - v);
    }
  }

  const stride = segU + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * stride + iu;
      const b = (iv + 1) * stride + iu;
      const c = (iv + 1) * stride + (iu + 1);
      const d = iv * stride + (iu + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// ---------------------------------------------------------------------------
// 1. Fuller Folded Crimson Neck Scarf (#b52220) + Large Gold 4-Point Sunburst Brooch
// ---------------------------------------------------------------------------

export function buildRangerScarf(arg1, arg2) {
  const { THREE, inputMats } = resolveThreeAndMaterials(arg1, arg2);
  const { mats } = resolveMaterialSet(THREE, inputMats);

  const group = new THREE.Group();
  group.name = "ranger_scarf";
  group.userData = { slot: "scarf", socket: "chest" };

  // Neck sits at y ~ +0.15 above chest socket (torso 0.40 + chest 0.13 = 0.53; neck = 0.68)
  const collarY = 0.148;

  function makeScarfRing(radius, tubeR, yOff, phase, tiltX) {
    const pts = [];
    const count = 26;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const r = radius + Math.sin(a * 3 + phase) * 0.011;
      const y = yOff + Math.cos(a * 2 + phase) * 0.012;
      pts.push(new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r * 0.96));
    }
    const curve = new THREE.CatmullRomCurve3(pts, true);
    const geo = new THREE.TubeGeometry(curve, 48, tubeR, 12, true);
    const mesh = new THREE.Mesh(geo, mats.crimson);
    mesh.rotation.x = tiltX;
    return mesh;
  }

  // Three chunky layered wool folds wrapping snugly around neck & upper collarbone
  const topWrap = makeScarfRing(0.162, 0.040, collarY + 0.028, 0.3, 0.06);
  topWrap.name = "scarf_top_fold";
  group.add(topWrap);

  const midWrap = makeScarfRing(0.184, 0.044, collarY - 0.002, 1.8, 0.11);
  midWrap.name = "scarf_mid_fold";
  group.add(midWrap);

  const lowWrap = makeScarfRing(0.202, 0.038, collarY - 0.032, 3.1, 0.14);
  lowWrap.name = "scarf_lower_fold";
  group.add(lowWrap);

  // Fuller draped crimson scarf tail cascading over right-front chest
  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.055, collarY - 0.010, 0.195),
    new THREE.Vector3(-0.105, collarY - 0.075, 0.258),
    new THREE.Vector3(-0.125, collarY - 0.155, 0.280),
    new THREE.Vector3(-0.118, collarY - 0.225, 0.285),
  ]);
  const tailGeo = buildTaperedCurveGeometry(THREE, tailCurve, {
    tubularSegments: 20,
    radialSegments: 10,
    radiusStart: 0.032,
    radiusEnd: 0.042,
  });
  tailGeo.scale(1.38, 1.0, 0.56);
  const tailMesh = new THREE.Mesh(tailGeo, mats.crimson);
  tailMesh.name = "scarf_front_tail";
  group.add(tailMesh);

  // Larger, Bolder Gold 4-Point Compass / Sunburst Brooch Clasp right at center collar
  const brooch = new THREE.Group();
  brooch.name = "scarf_sunburst_brooch";
  brooch.position.set(0, collarY - 0.012, 0.232);

  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.048, 0.016, 22), mats.gold);
  disc.rotation.x = Math.PI * 0.5;
  brooch.add(disc);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.007, 10, 22), mats.gold);
  rim.position.z = 0.006;
  brooch.add(rim);

  const boss = new THREE.Mesh(new THREE.SphereGeometry(0.018, 14, 12), mats.gold);
  boss.scale.set(1, 1, 0.7);
  boss.position.z = 0.010;
  brooch.add(boss);

  const rayGeo = new THREE.ConeGeometry(0.013, 0.042, 4);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const ray = new THREE.Mesh(rayGeo, mats.gold);
    ray.position.set(Math.sin(a) * 0.048, Math.cos(a) * 0.048, 0.007);
    ray.rotation.z = -a;
    brooch.add(ray);
  }
  const diagRayGeo = new THREE.ConeGeometry(0.008, 0.026, 4);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const ray = new THREE.Mesh(diagRayGeo, mats.gold);
    ray.position.set(Math.sin(a) * 0.043, Math.cos(a) * 0.043, 0.006);
    ray.rotation.z = -a;
    brooch.add(ray);
  }
  group.add(brooch);

  return enableShadows(group);
}

// ---------------------------------------------------------------------------
// 2. Wider Open Flared Olive Hooded Cloak + Shoulder Mantle + Chunky Folded Hood
// ---------------------------------------------------------------------------

export function buildRangerCloak(arg1, arg2) {
  const { THREE, inputMats } = resolveThreeAndMaterials(arg1, arg2);
  const { mats } = resolveMaterialSet(THREE, inputMats);

  const group = new THREE.Group();
  group.name = "ranger_cloak";
  // Attaches cleanly at "back" socket (torso [0, 0.16, -0.17], world Y = 0.56)
  group.userData = { slot: "cape", socket: "back" };

  const collarY = 0.12;
  const collarZ = -0.055;
  const cloakLen = 0.60;

  // Wide open flared olive cloak sheet (hemWidth 0.88 flares past BOTH legs in Front view!)
  const sheetGeo = buildFlaredCloakSheetGeometry(THREE, {
    topWidth: 0.46,
    hemWidth: 0.88,
    length: cloakLen,
    flareZ: -0.155,
  });
  const sheetMesh = new THREE.Mesh(sheetGeo, mats.cloakEmblem);
  sheetMesh.position.set(0, collarY, collarZ);
  sheetMesh.name = "cloak_sheet";
  group.add(sheetMesh);

  // Thick 3D Warm-Gold Hem Trim sweeping along bottom hem AND both front-facing side edges
  const hemPts = [];
  const hemSamples = 22;
  for (let i = 0; i <= hemSamples; i++) {
    const u = i / hemSamples;
    const s = (u - 0.5) * 2;
    const x = s * 0.44;
    const wrapZ = (1 - Math.cos(s * 0.42)) * 0.19;
    const pleat = Math.sin(s * Math.PI * 3.0) * 0.020;
    const z = collarZ - 0.155 + wrapZ + pleat;
    hemPts.push(new THREE.Vector3(x, collarY - cloakLen, z));
  }
  const hemTrim = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hemPts), 40, 0.0135, 8, false),
    mats.gold
  );
  hemTrim.name = "cloak_gold_hem_trim";
  group.add(hemTrim);

  // Left & right sweeping 3D gold front-edge trim piping
  for (const side of [-1, 1]) {
    const edgePts = [];
    for (let i = 0; i <= 14; i++) {
      const v = i / 14;
      const w = 0.46 + (0.88 - 0.46) * Math.pow(v, 0.80);
      const wrapArc = 0.78 + (0.42 - 0.78) * v;
      const x = side * w * 0.5;
      const y = collarY - v * cloakLen;
      const z = collarZ - 0.155 * Math.pow(v, 1.08) + (1 - Math.cos(side * wrapArc)) * 0.19;
      edgePts.push(new THREE.Vector3(x, y, z));
    }
    const edgeTrim = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edgePts), 24, 0.0115, 8, false),
      mats.gold
    );
    edgeTrim.name = side < 0 ? "cloak_gold_edge_right" : "cloak_gold_edge_left";
    group.add(edgeTrim);
  }

  // Embossed 3D Golden 3-Leaf Emblem on lower back of cloak
  const emblemGroup = new THREE.Group();
  emblemGroup.name = "cloak_golden_3leaf_emblem";
  emblemGroup.position.set(0, collarY - 0.425, collarZ - 0.130);
  emblemGroup.rotation.x = 0.24;
  emblemGroup.rotation.y = Math.PI;

  const leafCenterGeo = buildLeafBladeGeometry(THREE, 0.135, 0.050, 0.010);
  const leafSideGeo = buildLeafBladeGeometry(THREE, 0.108, 0.040, 0.008);

  const centerLeaf = new THREE.Mesh(leafCenterGeo, mats.gold);
  centerLeaf.position.set(0, -0.01, 0.005);
  emblemGroup.add(centerLeaf);

  const leftLeaf = new THREE.Mesh(leafSideGeo, mats.gold);
  leftLeaf.position.set(-0.010, -0.016, 0.005);
  leftLeaf.rotation.z = 0.64;
  emblemGroup.add(leftLeaf);

  const rightLeaf = new THREE.Mesh(leafSideGeo, mats.gold);
  rightLeaf.position.set(0.010, -0.016, 0.005);
  rightLeaf.rotation.z = -0.64;
  emblemGroup.add(rightLeaf);

  const emblemStem = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.006, 0.048, 8), mats.gold);
  emblemStem.position.set(0, -0.032, 0.004);
  emblemGroup.add(emblemStem);

  const emblemBoss = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8), mats.gold);
  emblemBoss.position.set(0, -0.012, 0.008);
  emblemGroup.add(emblemBoss);
  group.add(emblemGroup);

  // Fuller Layered Olive Shoulder Mantle / Capelet + Deeper Chunkier 4-Fold Sculpted Hood
  const hoodGroup = new THREE.Group();
  hoodGroup.name = "cloak_folded_hood";
  hoodGroup.position.set(0, collarY + 0.015, collarZ + 0.030);

  const hoodFoldSpecs = [
    { rx: 0.225, rz: 0.155, y: 0.038, tube: 0.052, zOff: -0.032 },
    { rx: 0.260, rz: 0.195, y: -0.004, tube: 0.058, zOff: -0.068 },
    { rx: 0.235, rz: 0.165, y: -0.048, tube: 0.052, zOff: -0.098 },
    { rx: 0.185, rz: 0.115, y: -0.082, tube: 0.042, zOff: -0.118 },
  ];
  hoodFoldSpecs.forEach((spec, idx) => {
    const pts = [];
    const steps = 18;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const ang = -Math.PI * 0.76 + t * Math.PI * 1.52;
      const x = Math.sin(ang) * spec.rx;
      const z = -Math.cos(ang) * spec.rz + spec.zOff;
      const y = spec.y + Math.cos(ang) * 0.025;
      pts.push(new THREE.Vector3(x, y, z));
    }
    const foldMesh = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 30, spec.tube, 12, false),
      mats.olive
    );
    foldMesh.name = `hood_cowl_fold_${idx}`;
    hoodGroup.add(foldMesh);
  });

  // Fuller olive shoulder mantle / capelet draping warmly over both shoulders toward collar clasp
  const mantleCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.275, -0.055, 0.04),
    new THREE.Vector3(-0.245, -0.008, 0.20),
    new THREE.Vector3(-0.140, 0.010, 0.31),
    new THREE.Vector3(0.0, -0.005, 0.345),
    new THREE.Vector3(0.140, 0.010, 0.31),
    new THREE.Vector3(0.245, -0.008, 0.20),
    new THREE.Vector3(0.275, -0.055, 0.04),
  ]);
  const mantleCollar = new THREE.Mesh(new THREE.TubeGeometry(mantleCurve, 38, 0.046, 12, false), mats.olive);
  mantleCollar.scale.set(1.0, 0.74, 1.0);
  mantleCollar.name = "cloak_shoulder_mantle";
  hoodGroup.add(mantleCollar);

  // Subtle gold trim cord edging the shoulder mantle
  const mantleGold = new THREE.Mesh(new THREE.TubeGeometry(mantleCurve, 36, 0.009, 8, false), mats.gold);
  mantleGold.position.set(0, -0.032, 0.012);
  hoodGroup.add(mantleGold);

  group.add(hoodGroup);

  return enableShadows(group);
}

// ---------------------------------------------------------------------------
// 3. Chunky Dark-Brown Cloth/Leather Adventurer Trousers (Zero Bare White Legs!)
// ---------------------------------------------------------------------------

export function buildRangerTrousers(arg1, arg2) {
  const { THREE, inputMats } = resolveThreeAndMaterials(arg1, arg2);
  const { mats } = resolveMaterialSet(THREE, inputMats);

  function buildTrouserLeg(side) {
    const g = new THREE.Group();
    g.name = `ranger_trouser_${side}`;
    g.userData = { slot: "trousers", socket: side === "left" ? "leftThigh" : "rightThigh" };

    // Covers from y = +0.06 (inside pelvis/jerkin) all the way down to y = -0.25
    // (deeply inside chunky boot cuff which rises to y = -0.14 below hip -> 11 cm overlap!)
    const profile = [
      new THREE.Vector2(0.072, -0.250),
      new THREE.Vector2(0.088, -0.205),
      new THREE.Vector2(0.096, -0.145), // slightly bloused over knee
      new THREE.Vector2(0.092, -0.080),
      new THREE.Vector2(0.104, -0.010), // chunky upper thigh
      new THREE.Vector2(0.098, 0.055),
    ];
    const legGeo = new THREE.LatheGeometry(profile, 20);
    const legMesh = new THREE.Mesh(legGeo, mats.trouserBrown);
    legMesh.name = `ranger_trouser_cloth_${side}`;
    g.add(legMesh);

    // Sculpted stitched leather knee patch on front (+Z) of knee (y = -0.145)
    const kneePad = new THREE.Mesh(new THREE.SphereGeometry(0.052, 14, 10), mats.leatherDark);
    kneePad.scale.set(1.05, 1.15, 0.45);
    kneePad.position.set(0, -0.145, 0.078);
    kneePad.name = `ranger_knee_patch_${side}`;
    g.add(kneePad);

    return enableShadows(g);
  }

  const group = new THREE.Group();
  group.name = "ranger_trousers";
  const left = buildTrouserLeg("left");
  const right = buildTrouserLeg("right");
  group.left = left;
  group.right = right;
  group.add(left, right);
  return group;
}

// ---------------------------------------------------------------------------
// 4. Layered Forest Tunic, Leather Jerkin, Belt, Prominent Hip Pouches,
//    Side Leather Hip Flaps, Rune Tabard & Puffed Cream Rolled-Cuff Sleeves
// ---------------------------------------------------------------------------

function buildHipSatchel(THREE, mats, { width, height, depth, doubleStrap = false, name }) {
  const pouch = new THREE.Group();
  pouch.name = name;

  const body = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), mats.leather);
  body.name = `${name}_body`;
  pouch.add(body);

  // Overhanging chunky rounded leather flap
  const flap = new THREE.Mesh(new THREE.BoxGeometry(width * 1.10, height * 0.46, depth * 1.16), mats.leatherDark);
  flap.position.set(0, height * 0.33, depth * 0.05);
  flap.rotation.z = 0.05;
  pouch.add(flap);

  if (doubleStrap) {
    // Two bold vertical leather buckle straps + brass studs (Concept Art 2 right-hip satchel!)
    for (const sx of [-0.26, 0.26]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(width * 0.14, height * 0.88, depth * 0.18), mats.leatherDark);
      strap.position.set(sx * width, height * 0.04, depth * 0.56);
      pouch.add(strap);

      const buckle = new THREE.Mesh(new THREE.BoxGeometry(width * 0.20, height * 0.17, depth * 0.24), mats.gold);
      buckle.position.set(sx * width, -height * 0.06, depth * 0.62);
      pouch.add(buckle);

      const stud = new THREE.Mesh(new THREE.SphereGeometry(width * 0.055, 8, 6), mats.gold);
      stud.position.set(sx * width, height * 0.32, depth * 0.64);
      pouch.add(stud);
    }
  } else {
    const clasp = new THREE.Mesh(new THREE.BoxGeometry(width * 0.28, height * 0.22, depth * 0.26), mats.gold);
    clasp.position.set(0, height * 0.06, depth * 0.58);
    pouch.add(clasp);
  }

  for (const s of [-0.28, 0.28]) {
    const loop = new THREE.Mesh(new THREE.BoxGeometry(width * 0.17, 0.048, depth * 0.44), mats.leatherDark);
    loop.position.set(s * width, height * 0.64, -depth * 0.14);
    pouch.add(loop);
  }

  return pouch;
}

export function buildRangerTunicAndBelt(arg1, arg2) {
  const { THREE, inputMats } = resolveThreeAndMaterials(arg1, arg2);
  const { mats } = resolveMaterialSet(THREE, inputMats);

  // Mounts cleanly at "chest" socket (torso [0, 0.13, 0], world Y = 0.53)
  const chestGroup = new THREE.Group();
  chestGroup.name = "ranger_tunic_and_belt";
  chestGroup.userData = { slot: "chest", socket: "chest" };

  // Dark-brown pelvis breeches tucked cleanly below belt so zero bare white pelvis shows
  const breechesGeo = new THREE.SphereGeometry(0.245, 22, 16);
  breechesGeo.scale(1.06, 0.62, 0.96);
  const breeches = new THREE.Mesh(breechesGeo, mats.trouserBrown);
  breeches.position.set(0, -0.175, 0);
  breeches.name = "ranger_pelvis_breeches";
  chestGroup.add(breeches);

  // Cream under-tunic peeking cleanly at collar & lower hem
  const underProfile = [
    new THREE.Vector2(0.266, -0.165),
    new THREE.Vector2(0.278, -0.105),
    new THREE.Vector2(0.274, -0.020),
    new THREE.Vector2(0.250, 0.085),
    new THREE.Vector2(0.195, 0.155),
  ];
  const underGeo = new THREE.LatheGeometry(underProfile, 32);
  underGeo.scale(1.04, 1.0, 0.98);
  const underTunic = new THREE.Mesh(underGeo, mats.cream);
  underTunic.name = "ranger_cream_undertunic";
  chestGroup.add(underTunic);

  // Fitted brown leather jerkin / vest (#6b4426) for chibi-heroic torso
  const jerkinProfile = [
    new THREE.Vector2(0.276, -0.118),
    new THREE.Vector2(0.288, -0.032),
    new THREE.Vector2(0.278, 0.055),
    new THREE.Vector2(0.238, 0.125),
    new THREE.Vector2(0.192, 0.152),
  ];
  const jerkinGeo = new THREE.LatheGeometry(jerkinProfile, 32);
  jerkinGeo.scale(1.05, 1.0, 0.99);
  const jerkin = new THREE.Mesh(jerkinGeo, mats.leather);
  jerkin.name = "ranger_leather_jerkin";
  chestGroup.add(jerkin);

  // Front V-lacing placket + bold brass rivets down center chest
  const placket = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.195, 0.028), mats.leatherDark);
  placket.position.set(0, 0.020, 0.272);
  placket.rotation.x = -0.18;
  chestGroup.add(placket);

  for (let i = 0; i < 4; i++) {
    const ry = -0.042 + i * 0.042;
    const rz = 0.288 - i * 0.008;
    for (const sx of [-0.020, 0.020]) {
      const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.0075, 8, 6), mats.gold);
      rivet.position.set(sx, ry, rz);
      chestGroup.add(rivet);
    }
  }

  // Bold Diagonal Crimson-Leather Chest Strap across torso + brass buckle
  const strapPts = [];
  const strapSteps = 22;
  for (let i = 0; i <= strapSteps; i++) {
    const t = i / strapSteps;
    const ang = -Math.PI * 0.25 + t * Math.PI * 2;
    const y = -0.095 + Math.sin(t * Math.PI) * 0.240;
    const r = 0.296 - Math.max(0, y) * 0.26;
    strapPts.push(new THREE.Vector3(Math.sin(ang) * r * 1.05, y, Math.cos(ang) * r * 1.01));
  }
  const chestStrap = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(strapPts, true), 48, 0.023, 10, true),
    mats.leatherStrap
  );
  chestStrap.name = "ranger_diagonal_chest_strap";
  chestGroup.add(chestStrap);

  const strapBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.048, 0.020), mats.gold);
  strapBuckle.position.set(0.085, 0.052, 0.276);
  strapBuckle.rotation.set(-0.18, 0.30, -0.45);
  chestGroup.add(strapBuckle);

  // Chunky Stitched Brown Leather Waist Belt (y = -0.115)
  const beltY = -0.115;
  const beltGeo = new THREE.CylinderGeometry(0.288, 0.292, 0.084, 32, 1, true);
  beltGeo.scale(1.05, 1.0, 1.01);
  const beltMesh = new THREE.Mesh(beltGeo, mats.leatherDark);
  beltMesh.position.y = beltY;
  beltMesh.name = "ranger_leather_belt";
  chestGroup.add(beltMesh);

  for (const dy of [-0.042, 0.042]) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.292, 0.010, 8, 32), mats.leather);
    rim.rotation.x = Math.PI * 0.5;
    rim.scale.set(1.05, 1.01, 1.0);
    rim.position.y = beltY + dy;
    chestGroup.add(rim);
  }

  // Bold 3D Square Brass Belt Buckle centered on front (+Z)
  const buckleGroup = new THREE.Group();
  buckleGroup.name = "ranger_belt_buckle";
  buckleGroup.position.set(0, beltY, 0.302);

  const barH = new THREE.BoxGeometry(0.106, 0.019, 0.020);
  const barV = new THREE.BoxGeometry(0.019, 0.096, 0.020);
  const topBar = new THREE.Mesh(barH, mats.gold);
  topBar.position.y = 0.040;
  const botBar = new THREE.Mesh(barH, mats.gold);
  botBar.position.y = -0.040;
  const leftBar = new THREE.Mesh(barV, mats.gold);
  leftBar.position.x = -0.044;
  const rightBar = new THREE.Mesh(barV, mats.gold);
  rightBar.position.x = 0.044;
  const prong = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.056, 8), mats.gold);
  prong.rotation.z = Math.PI * 0.5;
  prong.position.set(-0.014, 0, 0.007);
  buckleGroup.add(topBar, botBar, leftBar, rightBar, prong);
  chestGroup.add(buckleGroup);

  // Flanking Brown Leather Hip / Skirt Flaps framing the center front rune tabard
  for (const side of [-1, 1]) {
    const flapGeo = new THREE.BoxGeometry(0.145, 0.185, 0.024);
    const flap = new THREE.Mesh(flapGeo, mats.leather);
    flap.position.set(side * 0.188, beltY - 0.118, 0.215);
    flap.rotation.set(-0.18, side * 0.55, side * 0.12);
    flap.name = side < 0 ? "ranger_hip_flap_right" : "ranger_hip_flap_left";
    chestGroup.add(flap);

    const flapTrim = new THREE.Mesh(new THREE.BoxGeometry(0.150, 0.018, 0.028), mats.leatherDark);
    flapTrim.position.set(0, -0.085, 0);
    flap.add(flapTrim);
  }

  // Prominent 3D Boxy Flapped Hip Pouches
  const packGroup = new THREE.Group();
  packGroup.name = "ranger_hip_satchels";

  // Larger double-strapped boxy satchel on right hip (-X)
  const rightSatchel = buildHipSatchel(THREE, mats, {
    width: 0.165,
    height: 0.155,
    depth: 0.090,
    doubleStrap: true,
    name: "ranger_satchel_right_large",
  });
  rightSatchel.position.set(-0.325, beltY - 0.068, 0.032);
  rightSatchel.rotation.set(0.06, -Math.PI * 0.46, -0.15);
  packGroup.add(rightSatchel);

  // Smaller boxy flapped pouch on left hip (+X)
  const leftPouch = buildHipSatchel(THREE, mats, {
    width: 0.120,
    height: 0.122,
    depth: 0.074,
    doubleStrap: false,
    name: "ranger_pouch_left_small",
  });
  leftPouch.position.set(0.312, beltY - 0.056, 0.048);
  leftPouch.rotation.set(0.05, Math.PI * 0.45, 0.13);
  packGroup.add(leftPouch);

  chestGroup.add(packGroup);

  // Crisp Cream Center Front Waist Tabard with Bold Red Geometric Spiral/Rune Border
  // Cleanly pitched forward so it clears trousers & legs with zero clipping!
  const tabardGeo = new THREE.PlaneGeometry(0.195, 0.255, 8, 10);
  const pos = tabardGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const vNorm = (0.1275 - y) / 0.255;
    const curveZ = -Math.pow(x / 0.195, 2) * 0.026 + vNorm * 0.036;
    pos.setZ(i, curveZ);
  }
  tabardGeo.computeVertexNormals();
  const tabardMesh = new THREE.Mesh(tabardGeo, mats.tabardRune);
  tabardMesh.position.set(0, beltY - 0.145, 0.298);
  tabardMesh.name = "ranger_front_tabard";
  chestGroup.add(tabardMesh);

  // Puffed Cream Fabric Sleeves with Voluminous Painterly Puffs & Rolled Cuffs (shoulderOffsetX: 0.195..0.225)
  function buildRolledSleeve(side) {
    const sg = new THREE.Group();
    sg.name = `ranger_sleeve_${side}`;
    sg.userData = { slot: "shoulders", socket: side === "left" ? "leftShoulder" : "rightShoulder" };

    // Voluminous puffed cream upper sleeve
    const puff = new THREE.Mesh(new THREE.SphereGeometry(0.106, 18, 14), mats.cream);
    puff.scale.set(1.02, 1.15, 1.02);
    puff.position.set(0, -0.048, 0);
    sg.add(puff);

    // Thick rolled cloth cuff ring at elbow
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.026, 10, 22), mats.cream);
    cuff.rotation.x = Math.PI * 0.5;
    cuff.position.set(0, -0.122, 0);
    sg.add(cuff);

    // Stitched leather shoulder seam ring
    const seam = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.008, 8, 18), mats.leatherDark);
    seam.rotation.x = Math.PI * 0.5;
    seam.position.set(0, 0.014, 0);
    sg.add(seam);

    return enableShadows(sg);
  }

  const shouldersGroup = new THREE.Group();
  shouldersGroup.name = "ranger_rolled_sleeves";
  const leftSleeve = buildRolledSleeve("left");
  const rightSleeve = buildRolledSleeve("right");
  shouldersGroup.left = leftSleeve;
  shouldersGroup.right = rightSleeve;
  shouldersGroup.add(leftSleeve, rightSleeve);

  return {
    chest: enableShadows(chestGroup),
    shoulders: shouldersGroup,
    pack: enableShadows(packGroup),
  };
}

// ---------------------------------------------------------------------------
// 5. Thick Cuffed Brown Leather Gauntlets/Bracers + Dark Leather Mitt Gloves
// ---------------------------------------------------------------------------

export function buildRangerBracers(arg1, arg2) {
  const { THREE, inputMats } = resolveThreeAndMaterials(arg1, arg2);
  const { mats } = resolveMaterialSet(THREE, inputMats);

  function buildSingleBracer(side) {
    const g = new THREE.Group();
    g.name = `ranger_bracer_${side}`;
    g.userData = { slot: "bracers", socket: side === "left" ? "leftForearm" : "rightForearm" };

    // Chunky flared brown leather gauntlet cuff
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.080, 0.066, 0.128, 18), mats.leather);
    cuff.position.set(0, 0.002, 0);
    g.add(cuff);

    // Chunky folded top & bottom leather trim rims
    for (const [y, r, tr] of [[0.060, 0.082, 0.013], [-0.056, 0.068, 0.010]]) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(r, tr, 8, 18), mats.leatherDark);
      band.rotation.x = Math.PI * 0.5;
      band.position.y = y;
      g.add(band);
    }

    // Two stitched leather wrist straps + brass buckles on outer forearm
    const sign = side === "left" ? 1 : -1;
    for (const y of [-0.024, 0.024]) {
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.007, 6, 18), mats.leatherDark);
      strap.rotation.x = Math.PI * 0.5;
      strap.position.y = y;
      g.add(strap);

      const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.019, 0.022), mats.gold);
      buckle.position.set(sign * 0.078, y, 0.010);
      g.add(buckle);
    }

    // Dark fingerless / mitt leather hand cover at wrist end
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.060, 16, 12), mats.leatherDark);
    glove.scale.set(1.04, 0.90, 0.84);
    glove.position.set(0, -0.092, 0.008);
    glove.name = `ranger_glove_${side}`;
    g.add(glove);

    return enableShadows(g);
  }

  const group = new THREE.Group();
  group.name = "ranger_bracers";
  const left = buildSingleBracer("left");
  const right = buildSingleBracer("right");
  group.left = left;
  group.right = right;
  group.add(left, right);
  return group;
}

// ---------------------------------------------------------------------------
// 6. Chunky Laced Brown Leather Adventurer Boots (Grounded Cleanly at y = 0)
// ---------------------------------------------------------------------------

export function buildRangerBoots(arg1, arg2) {
  const { THREE, inputMats } = resolveThreeAndMaterials(arg1, arg2);
  const { mats } = resolveMaterialSet(THREE, inputMats);

  function buildSingleBoot(side) {
    const g = new THREE.Group();
    g.name = `ranger_boot_${side}`;
    g.userData = { slot: "boots", socket: side === "left" ? "leftFoot" : "rightFoot" };

    // Ankle sits at world y = 0.05 -> bottom of sole at local y = -0.050 sits EXACTLY at world y = 0.00!
    // Thick stepped dark leather sole rim
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.162, 0.028, 0.246), mats.leatherDark);
    sole.position.set(0, -0.036, 0.044);
    g.add(sole);

    // Chunky heel block
    const heel = new THREE.Mesh(new THREE.BoxGeometry(0.156, 0.022, 0.088), mats.leatherDark);
    heel.position.set(0, -0.039, -0.034);
    g.add(heel);

    // Beefy chunky rounded leather toe-box + vamp
    const toeBox = new THREE.Mesh(new THREE.SphereGeometry(0.086, 20, 14), mats.leather);
    toeBox.scale.set(0.98, 0.72, 1.38);
    toeBox.position.set(0, 0.004, 0.068);
    g.add(toeBox);

    // Taller sturdy boot shaft reaching up to y = +0.16 (overlaps deeply into trousers!)
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.094, 0.084, 0.155, 20), mats.leather);
    shaft.position.set(0, 0.058, 0.002);
    g.add(shaft);

    // Wide chunky folded leather top cuff
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.114, 0.102, 0.068, 20), mats.leatherDark);
    cuff.position.set(0, 0.126, 0.002);
    g.add(cuff);

    const cuffLip = new THREE.Mesh(new THREE.TorusGeometry(0.108, 0.018, 10, 22), mats.leatherDark);
    cuffLip.rotation.x = Math.PI * 0.5;
    cuffLip.position.set(0, 0.156, 0.002);
    g.add(cuffLip);

    // Bold criss-cross cream/tan leather laces + brass eyelets across front vamp (4 X-pairs)
    const laceGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.088, 6);
    for (let i = 0; i < 4; i++) {
      const ly = 0.002 + i * 0.025;
      const lz = 0.106 - i * 0.007;

      const laceA = new THREE.Mesh(laceGeo, mats.cream);
      laceA.position.set(0, ly, lz);
      laceA.rotation.set(0.24, 0, Math.PI * 0.36);
      g.add(laceA);

      const laceB = new THREE.Mesh(laceGeo, mats.cream);
      laceB.position.set(0, ly, lz);
      laceB.rotation.set(0.24, 0, -Math.PI * 0.36);
      g.add(laceB);

      for (const sx of [-0.038, 0.038]) {
        const eyelet = new THREE.Mesh(new THREE.SphereGeometry(0.0065, 6, 6), mats.gold);
        eyelet.position.set(sx, ly, lz - 0.002);
        g.add(eyelet);
      }
    }

    return enableShadows(g);
  }

  const group = new THREE.Group();
  group.name = "ranger_boots";
  const left = buildSingleBoot("left");
  const right = buildSingleBoot("right");
  group.left = left;
  group.right = right;
  group.add(left, right);
  return group;
}

// ---------------------------------------------------------------------------
// 7. Thicker Gnarled Twisted-Root Oak Lantern Staff (Exact gripR Identity Alignment,
//    Crook Curving Outward Cleanly Outside Wider r ~ 0.63 Umbrella Cap Rim!)
// ---------------------------------------------------------------------------

export function buildOakLanternStaff(arg1, arg2) {
  const { THREE, inputMats } = resolveThreeAndMaterials(arg1, arg2);
  const { mats } = resolveMaterialSet(THREE, inputMats);

  const staff = new THREE.Group();
  staff.name = "ranger_oak_lantern_staff";
  // EXACT SOCKET ALIGNMENT: mounts at gripR identity local (0, 0, 0)
  staff.position.set(0, 0, 0);
  staff.rotation.set(0, 0, 0);
  staff.userData = {
    slot: "weapon",
    socket: "gripR",
    gripOrigin: [0, 0, 0],
    shaftAxis: "+Y",
    capRimClearance: "outward -X crook clears r=0.63 umbrella cap",
  };

  // Noticeably thicker gnarled oak trunk: butt at y = -0.58, grip at (0,0,0),
  // curving outward toward -X above y = 0.55 so crook + lantern clear the r ~ 0.63 cap rim cleanly!
  const mainCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.006, -0.58, -0.006),
    new THREE.Vector3(-0.010, -0.28, 0.008),
    new THREE.Vector3(0.000, 0.00, 0.000),   // exact grip center at (0,0,0)
    new THREE.Vector3(-0.018, 0.28, 0.012),
    new THREE.Vector3(-0.065, 0.56, 0.024),
    new THREE.Vector3(-0.155, 0.80, 0.036),
    new THREE.Vector3(-0.265, 1.02, 0.044),  // outward arch clearing cap rim
    new THREE.Vector3(-0.365, 1.19, 0.046),  // high crook crest
    new THREE.Vector3(-0.465, 1.16, 0.042),  // outer overhanging tip above lantern
    new THREE.Vector3(-0.485, 1.05, 0.038),  // curled hook tip
  ]);

  const mainShaftGeo = buildTaperedCurveGeometry(THREE, mainCurve, {
    tubularSegments: 72,
    radialSegments: 14,
    twistFreq: 20,
    twistAmp: 0.14,
    fluteCount: 5,
    radiusFn: (t) => {
      if (t < 0.08) return 0.024 + (t / 0.08) * 0.012;
      if (t > 0.72) return 0.039 * (1 - ((t - 0.72) / 0.28) * 0.52);
      return 0.036 + Math.sin(t * Math.PI * 5) * 0.0045;
    },
  });
  const mainShaft = new THREE.Mesh(mainShaftGeo, mats.oakWood);
  mainShaft.name = "staff_oak_shaft";
  staff.add(mainShaft);

  // Thick intertwining secondary twisted-root vine spiraling tightly around the trunk & crook
  const vineCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.024, -0.34, 0.022),
    new THREE.Vector3(-0.028, -0.10, -0.026),
    new THREE.Vector3(0.026, 0.18, 0.024),
    new THREE.Vector3(-0.056, 0.44, -0.016),
    new THREE.Vector3(-0.082, 0.68, 0.056),
    new THREE.Vector3(-0.215, 0.88, 0.010),
    new THREE.Vector3(-0.285, 1.08, 0.064),
    new THREE.Vector3(-0.375, 1.15, 0.022),
  ]);
  const vineGeo = buildTaperedCurveGeometry(THREE, vineCurve, {
    tubularSegments: 48,
    radialSegments: 9,
    radiusStart: 0.016,
    radiusEnd: 0.009,
    twistFreq: 14,
    twistAmp: 0.10,
  });
  const vineBranch = new THREE.Mesh(vineGeo, mats.oakWood);
  vineBranch.name = "staff_intertwined_branch";
  staff.add(vineBranch);

  // Outer branch twig sprouting off upper-left/outer crook to carry 2 larger vibrant green leaves
  const twigCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.245, 0.99, 0.044),
    new THREE.Vector3(-0.185, 1.06, 0.062),
    new THREE.Vector3(-0.135, 1.12, 0.072),
  ]);
  const twigGeo = buildTaperedCurveGeometry(THREE, twigCurve, {
    tubularSegments: 14,
    radialSegments: 8,
    radiusStart: 0.014,
    radiusEnd: 0.005,
  });
  const twigMesh = new THREE.Mesh(twigGeo, mats.oakWood);
  twigMesh.name = "staff_leaf_twig";
  staff.add(twigMesh);

  // Two Larger Vibrant Green Sculpted Leaves with Raised Central Veins
  const leafGroup = new THREE.Group();
  leafGroup.name = "staff_green_leaves";

  const leafLargeGeo = buildLeafBladeGeometry(THREE, 0.195, 0.078, 0.032);
  const leaf1 = new THREE.Mesh(leafLargeGeo, mats.leafGreen);
  leaf1.name = "staff_leaf_upper";
  leaf1.position.set(-0.165, 1.08, 0.064);
  leaf1.rotation.set(0.24, 0.32, -0.68);
  leafGroup.add(leaf1);

  const leafSmallGeo = buildLeafBladeGeometry(THREE, 0.155, 0.064, 0.025);
  const leaf2 = new THREE.Mesh(leafSmallGeo, mats.leafGreen);
  leaf2.name = "staff_leaf_lower";
  leaf2.position.set(-0.205, 1.03, 0.058);
  leaf2.rotation.set(-0.18, -0.35, -1.25);
  leafGroup.add(leaf2);

  staff.add(leafGroup);

  // Stitched Leather Grip Wrap centered at y = 0 (-0.115 .. +0.115) + antique gold ferrules
  const gripWrap = new THREE.Mesh(new THREE.CylinderGeometry(0.041, 0.041, 0.22, 18), mats.leatherDark);
  gripWrap.position.set(0, 0, 0);
  gripWrap.name = "staff_leather_grip";
  staff.add(gripWrap);

  for (const ry of [-0.075, -0.025, 0.025, 0.075]) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.0415, 0.0055, 6, 18), mats.leather);
    band.rotation.x = Math.PI * 0.5;
    band.position.y = ry;
    staff.add(band);
  }
  for (const ry of [-0.114, 0.114]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.0075, 8, 18), mats.gold);
    ring.rotation.x = Math.PI * 0.5;
    ring.position.y = ry;
    staff.add(ring);
  }

  // Brass butt cap ferrule at bottom of staff
  const buttCap = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.075, 12), mats.gold);
  buttCap.rotation.x = Math.PI;
  buttCap.position.set(0.006, -0.608, -0.006);
  buttCap.name = "staff_butt_ferrule";
  staff.add(buttCap);

  // ~35% Larger & Brighter Glowing Warm-Amber Faceted Crystal Lantern hanging cleanly outside cap rim
  const lantern = new THREE.Group();
  lantern.name = "staff_amber_crystal_lantern";
  lantern.position.set(-0.425, 0.965, 0.042);

  // Thick brass hanging bail ring & chain link suspended from outer crook tip
  const hookRing = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.0055, 8, 18), mats.gold);
  hookRing.position.set(0, 0.188, 0);
  lantern.add(hookRing);

  const link = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.046, 8), mats.gold);
  link.position.set(0, 0.156, 0);
  lantern.add(link);

  // Thicker dark iron & antique gold hexagonal lantern cap + bottom finial dish
  const topCap = new THREE.Mesh(new THREE.ConeGeometry(0.094, 0.064, 6), mats.darkIron);
  topCap.position.set(0, 0.112, 0);
  lantern.add(topCap);

  const topGoldRing = new THREE.Mesh(new THREE.TorusGeometry(0.090, 0.009, 8, 20), mats.gold);
  topGoldRing.rotation.x = Math.PI * 0.5;
  topGoldRing.position.set(0, 0.084, 0);
  lantern.add(topGoldRing);

  const botDish = new THREE.Mesh(new THREE.CylinderGeometry(0.080, 0.030, 0.046, 6), mats.darkIron);
  botDish.position.set(0, -0.114, 0);
  lantern.add(botDish);

  const botGoldRing = new THREE.Mesh(new THREE.TorusGeometry(0.080, 0.0085, 8, 20), mats.gold);
  botGoldRing.rotation.x = Math.PI * 0.5;
  botGoldRing.position.set(0, -0.092, 0);
  lantern.add(botGoldRing);

  const finial = new THREE.Mesh(new THREE.ConeGeometry(0.019, 0.048, 6), mats.gold);
  finial.rotation.x = Math.PI;
  finial.position.set(0, -0.154, 0);
  lantern.add(finial);

  // 4 thicker curved dark iron lantern cage ribs
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const ribCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(ca * 0.086, 0.084, sa * 0.086),
      new THREE.Vector3(ca * 0.102, 0.0, sa * 0.102),
      new THREE.Vector3(ca * 0.076, -0.092, sa * 0.076),
    ]);
    const rib = new THREE.Mesh(new THREE.TubeGeometry(ribCurve, 14, 0.0072, 8, false), mats.darkIron);
    lantern.add(rib);
  }

  // ~35% Larger Bright Glowing Warm-Amber Faceted Crystal Core (#ffb833)
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.076, 0), mats.amberCrystal);
  crystal.scale.set(0.88, 1.40, 0.88);
  crystal.position.set(0, -0.004, 0);
  crystal.name = "staff_amber_crystal";
  lantern.add(crystal);

  // Larger translucent warm amber outer glow halo
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.104, 18, 14), mats.amberHalo);
  halo.scale.set(0.96, 1.20, 0.96);
  halo.position.set(0, -0.004, 0);
  halo.userData = { noShadowCast: true, noShadowReceive: true };
  halo.name = "staff_amber_halo";
  lantern.add(halo);

  staff.add(lantern);

  return enableShadows(staff);
}

// ---------------------------------------------------------------------------
// Complete Forest Ranger Gear Bundle: buildRangerGear(materials)
// Also accepts buildRangerGear(THREE, materials)
// ---------------------------------------------------------------------------

export function buildRangerGear(arg1, arg2) {
  const { THREE, inputMats } = resolveThreeAndMaterials(arg1, arg2);
  const { mats, disposeDefaults } = resolveMaterialSet(THREE, inputMats);

  const scarf = buildRangerScarf(THREE, mats);
  const cloak = buildRangerCloak(THREE, mats);
  const tunicParts = buildRangerTunicAndBelt(THREE, mats);
  const trousers = buildRangerTrousers(THREE, mats);
  const bracers = buildRangerBracers(THREE, mats);
  const boots = buildRangerBoots(THREE, mats);
  const lanternStaff = buildOakLanternStaff(THREE, mats);

  const bySlot = {
    weapon: { group: lanternStaff, socket: "gripR", offset: [0, 0, 0] },
    cape: { group: cloak, socket: "back", offset: [0, 0, 0] },
    chest: { group: tunicParts.chest, socket: "chest", offset: [0, 0, 0] },
    scarf: { group: scarf, socket: "chest", offset: [0, 0, 0] },
    trousers: {
      group: trousers,
      left: { group: trousers.left, socket: "leftThigh", offset: [0, 0, 0] },
      right: { group: trousers.right, socket: "rightThigh", offset: [0, 0, 0] },
    },
    shoulders: {
      group: tunicParts.shoulders,
      left: { group: tunicParts.shoulders.left, socket: "leftShoulder", offset: [0, 0, 0] },
      right: { group: tunicParts.shoulders.right, socket: "rightShoulder", offset: [0, 0, 0] },
    },
    bracers: {
      group: bracers,
      left: { group: bracers.left, socket: "leftForearm", offset: [0, 0, 0] },
      right: { group: bracers.right, socket: "rightForearm", offset: [0, 0, 0] },
    },
    boots: {
      group: boots,
      left: { group: boots.left, socket: "leftFoot", offset: [0, 0, 0] },
      right: { group: boots.right, socket: "rightFoot", offset: [0, 0, 0] },
    },
    pack: { group: tunicParts.pack, socket: "chest", offset: [0, 0, 0] },
  };

  function dispose() {
    const geos = new Set();
    for (const grp of [scarf, cloak, tunicParts.chest, tunicParts.shoulders, trousers, bracers, boots, lanternStaff]) {
      collectGeometries(grp, geos);
    }
    for (const g of geos) {
      if (typeof g.dispose === "function") g.dispose();
    }
    disposeDefaults();
  }

  return {
    // Canonical EquipmentManager slot aliases
    weapon: lanternStaff,
    cape: cloak,
    chest: tunicParts.chest,
    shoulders: tunicParts.shoulders,
    trousers,
    boots,
    pack: tunicParts.pack,
    // Named piece references
    scarf,
    cloak,
    tunic: tunicParts.chest,
    bracers,
    lanternStaff,
    bySlot,
    dispose,
  };
}
