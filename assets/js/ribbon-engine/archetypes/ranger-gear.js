/**
 * Forest Ranger ("rangerHero") Procedural 3D Equipment Archetype
 * Matching Concept Art 2:
 *   - Draped crimson neck scarf (#b52220)
 *   - Olive-green hooded cloak (#4c5c34) with folded hood, warm gold-trim hem (#c9963b),
 *     stylized golden 3-leaf emblem on lower back, and round gold 4-point sunburst brooch
 *   - Layered forest tunic: cream rolled-cuff sleeves (#e8dfd0), fitted brown leather jerkin (#6b4426)
 *     with diagonal red-brown chest strap, wide belt + square brass buckle, two 3D boxy hip satchels
 *     (larger right hip, smaller left hip), and cream front waist tabard with red spiral/rune border
 *   - Brown leather gauntlets/bracers + dark leather fingerless/mitt gloves
 *   - Chunky laced brown leather adventurer boots with cuffed tops
 *   - Gnarled twisted oak lantern staff mounted at gripR identity (0,0,0), handle at y=0, shaft along +Y,
 *     intertwined crook branches cradling a glowing amber-gold faceted crystal lantern in a dark iron/gold cage
 *     with two vibrant green leaves sprouting off the upper-left branch.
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

  // Support either a plain material dictionary OR ribbon-materials' MaterialLibrary (.get(key))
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

/**
 * Build a tapered organic tube along a CatmullRomCurve3 with optional bark twist.
 */
function buildTaperedCurveGeometry(THREE, curve, {
  tubularSegments = 36,
  radialSegments = 10,
  radiusStart = 0.025,
  radiusEnd = 0.015,
  twistFreq = 0,
  twistAmp = 0,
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
      const flute = twistFreq > 0 ? Math.sin(phi * 3 + t * twistFreq) * twistAmp : 0;
      const r = Math.max(0.002, baseR * (1 + flute));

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
 * Build a sculpted 3D curved leaf blade with central rib fold.
 */
function buildLeafBladeGeometry(THREE, length = 0.14, maxWidth = 0.052, arch = 0.022) {
  const segL = 10;
  const segW = 4;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= segL; i++) {
    const t = i / segL;
    // Pointed organic leaf silhouette
    const widthProfile = Math.sin(Math.pow(t, 0.72) * Math.PI);
    const halfW = maxWidth * 0.5 * widthProfile;
    const y = t * length;
    const droopZ = Math.sin(t * Math.PI) * arch - t * t * arch * 0.55;

    for (let j = 0; j <= segW; j++) {
      const u = j / segW; // 0..1 across width
      const s = (u - 0.5) * 2; // -1..+1
      const x = s * halfW;
      // Gentle V-fold along central leaf vein
      const foldZ = Math.abs(s) * halfW * 0.24;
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
 * Build a flared, softly pleated cloak back sheet with clean 0..1 UVs
 * for the cloakLeafEmblem texture and zero back/belt clipping.
 */
function buildFlaredCloakSheetGeometry(THREE, {
  topWidth = 0.42,
  hemWidth = 0.58,
  length = 0.55,
  flareZ = -0.14,
  wrapArcTop = 0.72,
  wrapArcHem = 0.48,
  segU = 24,
  segV = 18,
} = {}) {
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV; // 0 = collar top, 1 = bottom hem
    const w = topWidth + (hemWidth - topWidth) * Math.pow(v, 0.85);
    const wrapArc = wrapArcTop + (wrapArcHem - wrapArcTop) * v;
    const y = -v * length;
    const baseZ = flareZ * Math.pow(v, 1.15);

    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU; // 0..1 left-to-right
      const s = (u - 0.5) * 2; // -1..+1
      const x = s * w * 0.5;

      // Wrap forward slightly around shoulders at top, relax into pleated drape at hem
      const shoulderWrapZ = (1 - Math.cos(s * wrapArc)) * 0.14;
      // Soft vertical cloth pleats increasing toward the hem
      const pleat = Math.sin(s * Math.PI * 2.5) * 0.016 * Math.pow(v, 0.75);
      const z = baseZ + shoulderWrapZ + pleat;

      positions.push(x, y, z);
      // Flip V so canvas top (y=0) maps to cloak collar (v=0) and hem emblem sits on lower back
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
// 1. Draped Crimson Neck Scarf (#b52220)
// ---------------------------------------------------------------------------

export function buildRangerScarf(arg1, arg2) {
  const { THREE, inputMats } = resolveThreeAndMaterials(arg1, arg2);
  const { mats } = resolveMaterialSet(THREE, inputMats);

  const group = new THREE.Group();
  group.name = "ranger_scarf";
  group.userData = { slot: "scarf", socket: "chest" };

  // Two layered sculpted torus rings wrapping snug around neck collar (y ~ +0.155 above chest socket)
  const collarY = 0.155;

  function makeScarfRing(radius, tubeR, yOff, phase, tiltX) {
    const pts = [];
    const count = 24;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const r = radius + Math.sin(a * 3 + phase) * 0.008;
      const y = yOff + Math.cos(a * 2 + phase) * 0.010;
      pts.push(new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r * 0.96));
    }
    const curve = new THREE.CatmullRomCurve3(pts, true);
    const geo = new THREE.TubeGeometry(curve, 44, tubeR, 12, true);
    const mesh = new THREE.Mesh(geo, mats.crimson);
    mesh.rotation.x = tiltX;
    return mesh;
  }

  const upperWrap = makeScarfRing(0.172, 0.036, collarY + 0.016, 0.4, 0.08);
  upperWrap.name = "scarf_upper_fold";
  group.add(upperWrap);

  const lowerWrap = makeScarfRing(0.186, 0.038, collarY - 0.016, 1.9, 0.12);
  lowerWrap.name = "scarf_lower_fold";
  group.add(lowerWrap);

  // Softly draped front/side scarf tail resting neatly over right-front chest
  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.06, collarY - 0.01, 0.185),
    new THREE.Vector3(-0.105, collarY - 0.075, 0.255),
    new THREE.Vector3(-0.125, collarY - 0.155, 0.285),
    new THREE.Vector3(-0.115, collarY - 0.235, 0.292),
  ]);
  const tailGeo = buildTaperedCurveGeometry(THREE, tailCurve, {
    tubularSegments: 18,
    radialSegments: 10,
    radiusStart: 0.026,
    radiusEnd: 0.034,
  });
  tailGeo.scale(1.35, 1.0, 0.55);
  const tailMesh = new THREE.Mesh(tailGeo, mats.crimson);
  tailMesh.name = "scarf_front_tail";
  group.add(tailMesh);

  // Small subtle fringe knot at front overlap
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 10), mats.crimson);
  knot.scale.set(1.25, 0.85, 0.85);
  knot.position.set(-0.045, collarY - 0.012, 0.198);
  knot.name = "scarf_knot";
  group.add(knot);

  return enableShadows(group);
}

// ---------------------------------------------------------------------------
// 2. Olive-Green Hooded Cloak + Folded Hood + Gold 3-Leaf Emblem + Sunburst Brooch
// ---------------------------------------------------------------------------

export function buildRangerCloak(arg1, arg2) {
  const { THREE, inputMats } = resolveThreeAndMaterials(arg1, arg2);
  const { mats } = resolveMaterialSet(THREE, inputMats);

  const group = new THREE.Group();
  group.name = "ranger_cloak";
  // Designed to attach cleanly at the "back" socket (torso [0, 0.18, -0.24])
  group.userData = { slot: "cape", socket: "back" };

  const collarY = 0.11;
  const collarZ = -0.058;

  // Main flared olive cloak sheet with painted golden 3-leaf emblem & gold trim hem
  const sheetGeo = buildFlaredCloakSheetGeometry(THREE, {
    topWidth: 0.43,
    hemWidth: 0.60,
    length: 0.555,
    flareZ: -0.135,
  });
  const sheetMesh = new THREE.Mesh(sheetGeo, mats.cloakEmblem);
  sheetMesh.position.set(0, collarY, collarZ);
  sheetMesh.name = "cloak_sheet";
  group.add(sheetMesh);

  // 3D Warm Gold-Trim Hem piping along the bottom hem of the cloak
  const hemPts = [];
  const hemSamples = 18;
  for (let i = 0; i <= hemSamples; i++) {
    const u = i / hemSamples;
    const s = (u - 0.5) * 2;
    const x = s * 0.30;
    const shoulderWrapZ = (1 - Math.cos(s * 0.48)) * 0.14;
    const pleat = Math.sin(s * Math.PI * 2.5) * 0.016;
    const z = collarZ - 0.135 + shoulderWrapZ + pleat;
    hemPts.push(new THREE.Vector3(x, collarY - 0.555, z));
  }
  const hemCurve = new THREE.CatmullRomCurve3(hemPts);
  const hemTrim = new THREE.Mesh(new THREE.TubeGeometry(hemCurve, 32, 0.0085, 8, false), mats.gold);
  hemTrim.name = "cloak_gold_hem_trim";
  group.add(hemTrim);

  // Stylized 3D Embossed Golden 3-Leaf Emblem on the lower back of the cloak
  const emblemGroup = new THREE.Group();
  emblemGroup.name = "cloak_golden_3leaf_emblem";
  // Positioned cleanly on the outer back face of the lower cloak sheet
  emblemGroup.position.set(0, collarY - 0.395, collarZ - 0.112);
  emblemGroup.rotation.x = 0.22; // matches cloak slope
  emblemGroup.rotation.y = Math.PI; // faces -Z (outward back)

  const leafCenterGeo = buildLeafBladeGeometry(THREE, 0.115, 0.042, 0.008);
  const leafSideGeo = buildLeafBladeGeometry(THREE, 0.092, 0.034, 0.007);

  const centerLeaf = new THREE.Mesh(leafCenterGeo, mats.gold);
  centerLeaf.position.set(0, -0.01, 0.004);
  emblemGroup.add(centerLeaf);

  const leftLeaf = new THREE.Mesh(leafSideGeo, mats.gold);
  leftLeaf.position.set(-0.008, -0.015, 0.004);
  leftLeaf.rotation.z = 0.62;
  emblemGroup.add(leftLeaf);

  const rightLeaf = new THREE.Mesh(leafSideGeo, mats.gold);
  rightLeaf.position.set(0.008, -0.015, 0.004);
  rightLeaf.rotation.z = -0.62;
  emblemGroup.add(rightLeaf);

  const emblemStem = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.005, 0.042, 8), mats.gold);
  emblemStem.position.set(0, -0.030, 0.003);
  emblemGroup.add(emblemStem);

  const emblemBoss = new THREE.Mesh(new THREE.SphereGeometry(0.010, 10, 8), mats.gold);
  emblemBoss.position.set(0, -0.012, 0.006);
  emblemGroup.add(emblemBoss);
  group.add(emblemGroup);

  // Thick Folded Olive Hood resting naturally behind the neck/shoulders
  const hoodGroup = new THREE.Group();
  hoodGroup.name = "cloak_folded_hood";
  hoodGroup.position.set(0, collarY + 0.015, collarZ + 0.035);

  const hoodFoldSpecs = [
    { rx: 0.215, rz: 0.145, y: 0.025, tube: 0.044, zOff: -0.035 },
    { rx: 0.240, rz: 0.175, y: -0.012, tube: 0.048, zOff: -0.062 },
    { rx: 0.195, rz: 0.125, y: -0.042, tube: 0.038, zOff: -0.085 },
  ];
  hoodFoldSpecs.forEach((spec, idx) => {
    const pts = [];
    const steps = 16;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      // Horseshoe cowl arc wrapping behind the neck from right shoulder -> back -> left shoulder
      const ang = -Math.PI * 0.72 + t * Math.PI * 1.44;
      const x = Math.sin(ang) * spec.rx;
      const z = -Math.cos(ang) * spec.rz + spec.zOff;
      const y = spec.y + Math.cos(ang) * 0.022;
      pts.push(new THREE.Vector3(x, y, z));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const foldMesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 28, spec.tube, 10, false), mats.olive);
    foldMesh.name = `hood_cowl_fold_${idx}`;
    hoodGroup.add(foldMesh);
  });

  // Soft shoulder mantle drape wrapping forward toward collar clasp
  const mantleCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.22, -0.02, 0.06),
    new THREE.Vector3(-0.19, 0.01, 0.24),
    new THREE.Vector3(0.0, 0.005, 0.37),
    new THREE.Vector3(0.19, 0.01, 0.24),
    new THREE.Vector3(0.22, -0.02, 0.06),
  ]);
  const mantleCollar = new THREE.Mesh(new THREE.TubeGeometry(mantleCurve, 32, 0.030, 10, false), mats.olive);
  mantleCollar.scale.set(1, 0.75, 1);
  mantleCollar.name = "cloak_shoulder_mantle";
  hoodGroup.add(mantleCollar);
  group.add(hoodGroup);

  // Round Gold 4-Point Sunburst Brooch Clasp at the front collar
  // (back socket is at z=-0.24 relative to torso, so front collar is at z=+0.455 in back-socket space)
  const brooch = new THREE.Group();
  brooch.name = "cloak_sunburst_brooch";
  brooch.position.set(0, collarY - 0.005, 0.448);

  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.037, 0.012, 20), mats.gold);
  disc.rotation.x = Math.PI * 0.5;
  brooch.add(disc);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.005, 8, 20), mats.gold);
  rim.position.z = 0.004;
  brooch.add(rim);

  const boss = new THREE.Mesh(new THREE.SphereGeometry(0.013, 12, 10), mats.gold);
  boss.scale.set(1, 1, 0.65);
  boss.position.z = 0.007;
  brooch.add(boss);

  // 4 crisp golden sunburst points (N, S, E, W) + 4 subtle diagonal rays
  const rayGeo = new THREE.ConeGeometry(0.009, 0.030, 4);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const ray = new THREE.Mesh(rayGeo, mats.gold);
    ray.position.set(Math.sin(a) * 0.038, Math.cos(a) * 0.038, 0.005);
    ray.rotation.z = -a;
    brooch.add(ray);
  }
  const smallRayGeo = new THREE.ConeGeometry(0.0055, 0.018, 4);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const ray = new THREE.Mesh(smallRayGeo, mats.gold);
    ray.position.set(Math.sin(a) * 0.034, Math.cos(a) * 0.034, 0.004);
    ray.rotation.z = -a;
    brooch.add(ray);
  }
  group.add(brooch);

  return enableShadows(group);
}

// ---------------------------------------------------------------------------
// 3. Layered Forest Tunic, Leather Jerkin, Belt, Hip Satchels & Tabard
// ---------------------------------------------------------------------------

function buildHipSatchel(THREE, mats, { width, height, depth, name }) {
  const pouch = new THREE.Group();
  pouch.name = name;

  // Boxy leather body with slightly rounded edges
  const body = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), mats.leather);
  body.name = `${name}_body`;
  pouch.add(body);

  // Overhanging curved leather flap on top & outer face
  const flap = new THREE.Mesh(new THREE.BoxGeometry(width * 1.08, height * 0.42, depth * 1.12), mats.leatherDark);
  flap.position.set(0, height * 0.34, depth * 0.04);
  flap.rotation.z = 0.06;
  pouch.add(flap);

  // Brass clasp buckle / stud on outer face
  const clasp = new THREE.Mesh(new THREE.BoxGeometry(width * 0.24, height * 0.20, depth * 0.24), mats.gold);
  clasp.position.set(0, height * 0.08, depth * 0.56);
  pouch.add(clasp);

  // Two leather belt hanger loops on top
  for (const s of [-0.28, 0.28]) {
    const loop = new THREE.Mesh(new THREE.BoxGeometry(width * 0.16, 0.042, depth * 0.42), mats.leatherDark);
    loop.position.set(s * width, height * 0.62, -depth * 0.15);
    pouch.add(loop);
  }

  return pouch;
}

export function buildRangerTunicAndBelt(arg1, arg2) {
  const { THREE, inputMats } = resolveThreeAndMaterials(arg1, arg2);
  const { mats } = resolveMaterialSet(THREE, inputMats);

  // Main chest group mounts at "chest" socket (torso [0, 0.14, 0])
  const chestGroup = new THREE.Group();
  chestGroup.name = "ranger_tunic_and_belt";
  chestGroup.userData = { slot: "chest", socket: "chest" };

  // Cream under-tunic skirt/hem peaking cleanly below the leather jerkin
  const underProfile = [
    new THREE.Vector2(0.282, -0.175),
    new THREE.Vector2(0.295, -0.115),
    new THREE.Vector2(0.292, -0.025),
    new THREE.Vector2(0.268, 0.085),
    new THREE.Vector2(0.208, 0.162),
  ];
  const underGeo = new THREE.LatheGeometry(underProfile, 32);
  underGeo.scale(1.03, 1.0, 0.98);
  const underTunic = new THREE.Mesh(underGeo, mats.cream);
  underTunic.name = "ranger_cream_undertunic";
  chestGroup.add(underTunic);

  // Fitted brown leather jerkin / vest (#6b4426) contouring smoothly over the torso
  const jerkinProfile = [
    new THREE.Vector2(0.292, -0.125),
    new THREE.Vector2(0.306, -0.035),
    new THREE.Vector2(0.296, 0.055),
    new THREE.Vector2(0.252, 0.128),
    new THREE.Vector2(0.205, 0.155),
  ];
  const jerkinGeo = new THREE.LatheGeometry(jerkinProfile, 32);
  jerkinGeo.scale(1.04, 1.0, 0.99);
  const jerkin = new THREE.Mesh(jerkinGeo, mats.leather);
  jerkin.name = "ranger_leather_jerkin";
  chestGroup.add(jerkin);

  // Front V-lacing placket trim + brass rivets down center chest
  const placket = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.19, 0.024), mats.leatherDark);
  placket.position.set(0, 0.02, 0.288);
  placket.rotation.x = -0.18;
  chestGroup.add(placket);

  for (let i = 0; i < 4; i++) {
    const ry = -0.04 + i * 0.042;
    const rz = 0.302 - i * 0.008;
    for (const sx of [-0.018, 0.018]) {
      const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.0065, 8, 6), mats.gold);
      rivet.position.set(sx, ry, rz);
      chestGroup.add(rivet);
    }
  }

  // Diagonal red-brown leather chest strap across torso (left shoulder -> right hip)
  const strapPts = [];
  const strapSteps = 20;
  for (let i = 0; i <= strapSteps; i++) {
    const t = i / strapSteps;
    const ang = -Math.PI * 0.25 + t * Math.PI * 2;
    const y = -0.095 + Math.sin(t * Math.PI) * 0.245;
    const r = 0.312 - Math.max(0, y) * 0.28;
    strapPts.push(new THREE.Vector3(Math.sin(ang) * r * 1.04, y, Math.cos(ang) * r * 1.00));
  }
  const strapCurve = new THREE.CatmullRomCurve3(strapPts, true);
  const strapGeo = new THREE.TubeGeometry(strapCurve, 44, 0.018, 8, true);
  const chestStrap = new THREE.Mesh(strapGeo, mats.leatherStrap);
  chestStrap.scale.set(1, 1, 1.02);
  chestStrap.name = "ranger_diagonal_chest_strap";
  chestGroup.add(chestStrap);

  // Brass chest strap buckle slide on front-left chest
  const strapBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.042, 0.016), mats.gold);
  strapBuckle.position.set(0.085, 0.055, 0.286);
  strapBuckle.rotation.set(-0.18, 0.30, -0.45);
  chestGroup.add(strapBuckle);

  // Wide Stitched Brown Leather Belt wrapping lower waist (y = -0.115 in chest socket)
  const beltY = -0.115;
  const beltGeo = new THREE.CylinderGeometry(0.304, 0.306, 0.072, 32, 1, true);
  beltGeo.scale(1.04, 1.0, 1.00);
  const beltMesh = new THREE.Mesh(beltGeo, mats.leatherDark);
  beltMesh.position.y = beltY;
  beltMesh.name = "ranger_leather_belt";
  chestGroup.add(beltMesh);

  // Thick beveled belt rim top & bottom
  for (const dy of [-0.036, 0.036]) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.306, 0.008, 8, 32), mats.leather);
    rim.rotation.x = Math.PI * 0.5;
    rim.scale.set(1.04, 1.00, 1.0);
    rim.position.y = beltY + dy;
    chestGroup.add(rim);
  }

  // Crisp 3D Square Brass Belt Buckle centered on front (+Z)
  const buckleGroup = new THREE.Group();
  buckleGroup.name = "ranger_belt_buckle";
  buckleGroup.position.set(0, beltY, 0.312);

  const barH = new THREE.BoxGeometry(0.092, 0.016, 0.016);
  const barV = new THREE.BoxGeometry(0.016, 0.084, 0.016);
  const topBar = new THREE.Mesh(barH, mats.gold);
  topBar.position.y = 0.036;
  const botBar = new THREE.Mesh(barH, mats.gold);
  botBar.position.y = -0.036;
  const leftBar = new THREE.Mesh(barV, mats.gold);
  leftBar.position.x = -0.038;
  const rightBar = new THREE.Mesh(barV, mats.gold);
  rightBar.position.x = 0.038;
  const prong = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.048, 8), mats.gold);
  prong.rotation.z = Math.PI * 0.5;
  prong.position.set(-0.012, 0, 0.005);
  buckleGroup.add(topBar, botBar, leftBar, rightBar, prong);
  chestGroup.add(buckleGroup);

  // Two 3D Boxy Brown Leather Hip Satchels hanging from the belt
  // Right hip (-X): larger expedition satchel; Left hip (+X): smaller utility pouch
  const packGroup = new THREE.Group();
  packGroup.name = "ranger_hip_satchels";

  const rightSatchel = buildHipSatchel(THREE, mats, {
    width: 0.135,
    height: 0.130,
    depth: 0.072,
    name: "ranger_satchel_right_large",
  });
  rightSatchel.position.set(-0.335, beltY - 0.055, 0.025);
  rightSatchel.rotation.set(0.05, -Math.PI * 0.48, -0.14);
  packGroup.add(rightSatchel);

  const leftPouch = buildHipSatchel(THREE, mats, {
    width: 0.098,
    height: 0.102,
    depth: 0.058,
    name: "ranger_pouch_left_small",
  });
  leftPouch.position.set(0.326, beltY - 0.048, 0.042);
  leftPouch.rotation.set(0.04, Math.PI * 0.46, 0.12);
  packGroup.add(leftPouch);

  chestGroup.add(packGroup);

  // Cream Front Waist Tabard with Red Geometric Spiral/Rune Border (#b52220)
  // Hangs cleanly down the front center below the belt
  const tabardGeo = new THREE.PlaneGeometry(0.185, 0.235, 8, 10);
  const pos = tabardGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i); // +0.1175 top -> -0.1175 bottom
    const vNorm = (0.1175 - y) / 0.235; // 0 at belt, 1 at bottom hem
    // Slight cylindrical wrap + gentle outward sway at bottom so it clears legs cleanly
    const curveZ = -Math.pow(x / 0.185, 2) * 0.028 + vNorm * 0.024;
    pos.setZ(i, curveZ);
  }
  tabardGeo.computeVertexNormals();
  const tabardMesh = new THREE.Mesh(tabardGeo, mats.tabardRune);
  tabardMesh.position.set(0, beltY - 0.132, 0.308);
  tabardMesh.name = "ranger_front_tabard";
  chestGroup.add(tabardMesh);

  // Cream Rolled-Cuff Sleeves (left & right shoulder groups)
  function buildRolledSleeve(side) {
    const sg = new THREE.Group();
    sg.name = `ranger_sleeve_${side}`;
    sg.userData = { slot: "shoulders", socket: side === "left" ? "leftShoulder" : "rightShoulder" };

    // Puffed cream upper sleeve
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.098, 0.135, 18), mats.cream);
    sleeve.position.set(0, -0.055, 0);
    sg.add(sleeve);

    // Rounded shoulder cap
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.090, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), mats.cream);
    cap.position.set(0, 0.008, 0);
    sg.add(cap);

    // Thick rolled cuff ring at elbow end
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.022, 10, 20), mats.cream);
    cuff.rotation.x = Math.PI * 0.5;
    cuff.position.set(0, -0.118, 0);
    sg.add(cuff);

    // Subtle olive shoulder welt seam
    const seam = new THREE.Mesh(new THREE.TorusGeometry(0.086, 0.007, 8, 18), mats.leatherDark);
    seam.rotation.x = Math.PI * 0.5;
    seam.position.set(0, 0.005, 0);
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
// 4. Brown Leather Bracers & Dark Fingerless/Mitt Gloves
// ---------------------------------------------------------------------------

export function buildRangerBracers(arg1, arg2) {
  const { THREE, inputMats } = resolveThreeAndMaterials(arg1, arg2);
  const { mats } = resolveMaterialSet(THREE, inputMats);

  function buildSingleBracer(side) {
    const g = new THREE.Group();
    g.name = `ranger_bracer_${side}`;
    g.userData = { slot: "bracers", socket: side === "left" ? "leftForearm" : "rightForearm" };

    // Fitted tapered brown leather forearm cuff
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.062, 0.115, 18), mats.leather);
    cuff.position.set(0, 0.002, 0);
    g.add(cuff);

    // Top & bottom stitched trim bands
    for (const [y, r] of [[0.056, 0.073], [-0.052, 0.063]]) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(r, 0.0085, 8, 18), mats.leatherDark);
      band.rotation.x = Math.PI * 0.5;
      band.position.y = y;
      g.add(band);
    }

    // Two buckle strap accents on outer forearm
    const sign = side === "left" ? 1 : -1;
    for (const y of [-0.022, 0.024]) {
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.069, 0.0055, 6, 18), mats.leatherDark);
      strap.rotation.x = Math.PI * 0.5;
      strap.position.y = y;
      g.add(strap);

      const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.016, 0.018), mats.gold);
      buckle.position.set(sign * 0.071, y, 0.010);
      g.add(buckle);
    }

    // Dark fingerless / mitt leather hand wrap near wrist end
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.056, 16, 12), mats.leatherDark);
    glove.scale.set(1.02, 0.88, 0.82);
    glove.position.set(0, -0.088, 0.008);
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
// 5. Chunky Laced Brown Leather Adventurer Boots with Cuffed Tops
// ---------------------------------------------------------------------------

export function buildRangerBoots(arg1, arg2) {
  const { THREE, inputMats } = resolveThreeAndMaterials(arg1, arg2);
  const { mats } = resolveMaterialSet(THREE, inputMats);

  function buildSingleBoot(side) {
    const g = new THREE.Group();
    g.name = `ranger_boot_${side}`;
    g.userData = { slot: "boots", socket: side === "left" ? "leftFoot" : "rightFoot" };

    // Thick dark leather adventurer sole (bottom rests cleanly near y = -0.065)
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.146, 0.032, 0.228), mats.leatherDark);
    sole.position.set(0, -0.048, 0.042);
    g.add(sole);

    // Chunky heel block
    const heel = new THREE.Mesh(new THREE.BoxGeometry(0.142, 0.022, 0.082), mats.leatherDark);
    heel.position.set(0, -0.054, -0.030);
    g.add(heel);

    // Sculpted chunky rounded toe-box + vamp
    const toeBox = new THREE.Mesh(new THREE.SphereGeometry(0.076, 18, 14), mats.leather);
    toeBox.scale.set(0.98, 0.68, 1.38);
    toeBox.position.set(0, -0.012, 0.068);
    g.add(toeBox);

    // Boot ankle shaft
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.084, 0.076, 0.125, 18), mats.leather);
    shaft.position.set(0, 0.038, 0.002);
    g.add(shaft);

    // Thick folded cuffed leather boot top
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.090, 0.056, 18), mats.leatherDark);
    cuff.position.set(0, 0.092, 0.002);
    g.add(cuff);

    const cuffLip = new THREE.Mesh(new THREE.TorusGeometry(0.094, 0.014, 10, 20), mats.leatherDark);
    cuffLip.rotation.x = Math.PI * 0.5;
    cuffLip.position.set(0, 0.118, 0.002);
    g.add(cuffLip);

    // Criss-cross leather laces + tiny brass eyelets across the front vamp
    const laceGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.078, 6);
    for (let i = 0; i < 3; i++) {
      const ly = -0.006 + i * 0.026;
      const lz = 0.094 - i * 0.008;

      const laceA = new THREE.Mesh(laceGeo, mats.cream);
      laceA.position.set(0, ly, lz);
      laceA.rotation.set(0.24, 0, Math.PI * 0.36);
      g.add(laceA);

      const laceB = new THREE.Mesh(laceGeo, mats.cream);
      laceB.position.set(0, ly, lz);
      laceB.rotation.set(0.24, 0, -Math.PI * 0.36);
      g.add(laceB);

      for (const sx of [-0.034, 0.034]) {
        const eyelet = new THREE.Mesh(new THREE.SphereGeometry(0.005, 6, 6), mats.gold);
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
// 6. Gnarled Twisted Oak Lantern Staff (Exact gripR Identity Alignment!)
//    Handle centered at y = 0, shaft extending cleanly along +Y,
//    intertwined crook branches cradling an amber-gold faceted crystal lantern
//    in a dark iron/gold cage + 2 vibrant green leaves on upper-left branch.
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
  };

  // Main gnarled twisted oak shaft: butt at y = -0.56, grip at y = 0, curving into crook at y = +0.86..+1.16
  const mainCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.004, -0.56, -0.004),
    new THREE.Vector3(-0.008, -0.28, 0.006),
    new THREE.Vector3(0.000, 0.00, 0.000),  // exact grip center at (0,0,0)!
    new THREE.Vector3(0.010, 0.28, 0.008),
    new THREE.Vector3(-0.012, 0.56, -0.008),
    new THREE.Vector3(-0.042, 0.78, 0.006),
    new THREE.Vector3(-0.105, 0.96, 0.014), // upper-left arch
    new THREE.Vector3(-0.055, 1.12, 0.010), // high crook crest
    new THREE.Vector3(0.058, 1.13, 0.004),  // overhanging tip above lantern
    new THREE.Vector3(0.108, 1.05, 0.000),  // hook point
  ]);

  const mainShaftGeo = buildTaperedCurveGeometry(THREE, mainCurve, {
    tubularSegments: 64,
    radialSegments: 12,
    twistFreq: 18,
    twistAmp: 0.11,
    radiusFn: (t) => {
      // Taper gently toward bottom ferrule and upper crook tip, sturdy at grip
      if (t < 0.08) return 0.018 + (t / 0.08) * 0.008;
      if (t > 0.70) return 0.028 * (1 - ((t - 0.70) / 0.30) * 0.52);
      return 0.026 + Math.sin(t * Math.PI * 5) * 0.0028;
    },
  });
  const mainShaft = new THREE.Mesh(mainShaftGeo, mats.oakWood);
  mainShaft.name = "staff_oak_shaft";
  staff.add(mainShaft);

  // Secondary intertwined gnarled branch spiraling up upper half & cradling lantern from below
  const vineCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.016, 0.38, -0.014),
    new THREE.Vector3(0.022, 0.54, 0.018),
    new THREE.Vector3(-0.024, 0.70, 0.022),
    new THREE.Vector3(0.028, 0.80, -0.016),
    new THREE.Vector3(0.105, 0.84, -0.010),
    new THREE.Vector3(0.132, 0.94, 0.008),
  ]);
  const vineGeo = buildTaperedCurveGeometry(THREE, vineCurve, {
    tubularSegments: 36,
    radialSegments: 8,
    radiusStart: 0.012,
    radiusEnd: 0.006,
    twistFreq: 10,
    twistAmp: 0.08,
  });
  const vineBranch = new THREE.Mesh(vineGeo, mats.oakWood);
  vineBranch.name = "staff_intertwined_branch";
  staff.add(vineBranch);

  // Upper-left twig sprouting outward to carry the 2 vibrant green leaves
  const twigCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.095, 0.94, 0.012),
    new THREE.Vector3(-0.155, 0.99, 0.022),
    new THREE.Vector3(-0.195, 1.04, 0.026),
  ]);
  const twigGeo = buildTaperedCurveGeometry(THREE, twigCurve, {
    tubularSegments: 14,
    radialSegments: 7,
    radiusStart: 0.011,
    radiusEnd: 0.004,
  });
  const twigMesh = new THREE.Mesh(twigGeo, mats.oakWood);
  twigMesh.name = "staff_leaf_twig";
  staff.add(twigMesh);

  // Two Vibrant Green Sculpted Leaves sprouting off the upper-left branch
  const leafGroup = new THREE.Group();
  leafGroup.name = "staff_green_leaves";

  const leafLargeGeo = buildLeafBladeGeometry(THREE, 0.135, 0.056, 0.024);
  const leaf1 = new THREE.Mesh(leafLargeGeo, mats.leafGreen);
  leaf1.name = "staff_leaf_upper";
  leaf1.position.set(-0.168, 1.005, 0.024);
  leaf1.rotation.set(0.28, -0.35, 0.88);
  leafGroup.add(leaf1);

  const leafSmallGeo = buildLeafBladeGeometry(THREE, 0.105, 0.045, 0.018);
  const leaf2 = new THREE.Mesh(leafSmallGeo, mats.leafGreen);
  leaf2.name = "staff_leaf_lower";
  leaf2.position.set(-0.145, 0.975, 0.018);
  leaf2.rotation.set(-0.22, 0.42, 1.48);
  leafGroup.add(leaf2);

  staff.add(leafGroup);

  // Stitched Leather Grip Wrap centered at y = 0 (-0.11 .. +0.11) + brass ferrules
  const gripWrap = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.030, 0.21, 16), mats.leatherDark);
  gripWrap.position.set(0, 0, 0);
  gripWrap.name = "staff_leather_grip";
  staff.add(gripWrap);

  for (const ry of [-0.07, -0.025, 0.025, 0.07]) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.0305, 0.0042, 6, 16), mats.leather);
    band.rotation.x = Math.PI * 0.5;
    band.position.y = ry;
    staff.add(band);
  }
  for (const ry of [-0.108, 0.108]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.031, 0.006, 8, 16), mats.gold);
    ring.rotation.x = Math.PI * 0.5;
    ring.position.y = ry;
    staff.add(ring);
  }

  // Brass butt cap ferrule at bottom of staff
  const buttCap = new THREE.Mesh(new THREE.ConeGeometry(0.021, 0.065, 12), mats.gold);
  buttCap.rotation.x = Math.PI;
  buttCap.position.set(0.004, -0.585, -0.004);
  buttCap.name = "staff_butt_ferrule";
  staff.add(buttCap);

  // Glowing Warm Amber-Gold Faceted Crystal Lantern suspended inside the crook cradle
  const lantern = new THREE.Group();
  lantern.name = "staff_amber_crystal_lantern";
  lantern.position.set(0.056, 0.965, 0.004);

  // Brass suspension ring & short chain link hanging from crook crest (y = +1.13)
  const hookRing = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.004, 8, 16), mats.gold);
  hookRing.position.set(0, 0.148, 0);
  lantern.add(hookRing);

  const link = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.036, 8), mats.gold);
  link.position.set(0, 0.122, 0);
  lantern.add(link);

  // Dark iron & antique gold lantern cap dome + bottom finial dish
  const topCap = new THREE.Mesh(new THREE.ConeGeometry(0.068, 0.048, 6), mats.darkIron);
  topCap.position.set(0, 0.088, 0);
  lantern.add(topCap);

  const topGoldRing = new THREE.Mesh(new THREE.TorusGeometry(0.066, 0.0065, 8, 18), mats.gold);
  topGoldRing.rotation.x = Math.PI * 0.5;
  topGoldRing.position.set(0, 0.065, 0);
  lantern.add(topGoldRing);

  const botDish = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.022, 0.034, 6), mats.darkIron);
  botDish.position.set(0, -0.088, 0);
  lantern.add(botDish);

  const botGoldRing = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.006, 8, 18), mats.gold);
  botGoldRing.rotation.x = Math.PI * 0.5;
  botGoldRing.position.set(0, -0.070, 0);
  lantern.add(botGoldRing);

  const finial = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.036, 6), mats.gold);
  finial.rotation.x = Math.PI;
  finial.position.set(0, -0.118, 0);
  lantern.add(finial);

  // 4 curved dark iron lantern cage ribs
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const ribCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(ca * 0.062, 0.064, sa * 0.062),
      new THREE.Vector3(ca * 0.074, 0.0, sa * 0.074),
      new THREE.Vector3(ca * 0.055, -0.070, sa * 0.055),
    ]);
    const rib = new THREE.Mesh(new THREE.TubeGeometry(ribCurve, 12, 0.0048, 6, false), mats.darkIron);
    lantern.add(rib);
  }

  // Glowing Warm Amber-Gold Faceted Crystal Core (#ffb833)
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.056, 0), mats.amberCrystal);
  crystal.scale.set(0.86, 1.38, 0.86);
  crystal.position.set(0, -0.002, 0);
  crystal.name = "staff_amber_crystal";
  lantern.add(crystal);

  // Soft translucent warm amber inner glow halo
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.074, 16, 14), mats.amberHalo);
  halo.scale.set(0.95, 1.18, 0.95);
  halo.position.set(0, -0.002, 0);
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
  const bracers = buildRangerBracers(THREE, mats);
  const boots = buildRangerBoots(THREE, mats);
  const lanternStaff = buildOakLanternStaff(THREE, mats);

  // Canonical EquipmentManager slot map + standalone groups
  const bySlot = {
    weapon: { group: lanternStaff, socket: "gripR", offset: [0, 0, 0] },
    cape: { group: cloak, socket: "back", offset: [0, 0, 0] },
    chest: { group: tunicParts.chest, socket: "chest", offset: [0, 0, 0] },
    scarf: { group: scarf, socket: "chest", offset: [0, 0, 0] },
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
    for (const grp of [scarf, cloak, tunicParts.chest, tunicParts.shoulders, bracers, boots, lanternStaff]) {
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
