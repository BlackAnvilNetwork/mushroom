/**
 * Chibi Organic Mushroom Adventurer — Procedural 3D Volumetric Ribbon Anatomy,
 * 17-Joint Hierarchical Skeleton & All 13 Standardized Equipment Sockets.
 *
 * Art Direction:
 *   - Immediately recognizable, adorable chibi mushroom creature (height ~1.38m)
 *   - Oversized velvety scarlet-coral mushroom cap built from 20 flowing
 *     longitudinal sculptural petal-ribbons (NO stair-stepped horizontal rings!),
 *     organic cream spots, and 24 warm radiating underside gill ribbons
 *   - Plump creamy-ivory teardrop/pear mushroom stem body built from flowing
 *     longitudinal ribbons + botanical neck veil ruffle (ZERO robot pipes or
 *     black mechanical seams!)
 *   - Warm, expressive face with glossy espresso eyes, crisp white catchlights,
 *     rosy peach cheeks, tiny brows, and a cute adventurer smile
 *   - Short, plump chibi arms/hands and sturdy grounded mushroom-root feet
 *
 * Coordinate System:
 *   +Y = Up (feet planted cleanly at y = 0.00, cap crown at y ~ 1.38)
 *   +Z = Forward (character faces +Z)
 *   +X = Character Left, -X = Character Right
 */

import { buildRibbonMesh } from "./ribbon-geometry.js";

export const BODY_CONFIGS = {
  standard: {
    id: "standard",
    label: "Standard",
    torsoScale: [1.0, 1.0, 1.0],
    headScale: [1.0, 1.0, 1.0],
    armScale: [1.0, 1.0, 1.0],
    legScale: [1.0, 1.0, 1.0],
    shoulderOffsetX: 0.215,
    hipOffsetX: 0.11,
  },
  heavy: {
    id: "heavy",
    label: "Chonky",
    torsoScale: [1.16, 0.98, 1.16],
    headScale: [1.1, 0.97, 1.1],
    armScale: [1.14, 0.98, 1.14],
    legScale: [1.14, 0.96, 1.14],
    shoulderOffsetX: 0.25,
    hipOffsetX: 0.128,
  },
  agile: {
    id: "agile",
    label: "Nimble",
    torsoScale: [0.9, 1.06, 0.92],
    headScale: [0.96, 1.04, 0.96],
    armScale: [0.9, 1.05, 0.9],
    legScale: [0.92, 1.06, 0.92],
    shoulderOffsetX: 0.195,
    hipOffsetX: 0.1,
  },
};

export const SOCKET_NAMES = [
  "head",
  "face",
  "back",
  "chest",
  "leftShoulder",
  "rightShoulder",
  "leftHand",
  "rightHand",
  "waist",
  "leftHip",
  "rightHip",
  "leftFoot",
  "rightFoot",
];

/**
 * Helper: build a smooth longitudinal organic shell out of N overlapping
 * curved SVG-path ribbons arranged radially around the Y axis.
 */
function pushLongitudinalShell(defs, {
  prefix,
  count,
  path,
  width,
  thickness,
  crossSection = "lenticular",
  curvature = 0.18,
  segments = 16,
  materials = ["stemSkin"],
  parentSegment,
  scaleX = 1,
  scaleZ = 1,
  yOffset = 0,
  tiltZ = 0,
  tiltX = 0,
  waveAmp = 0,
  waveFreq = 0,
}) {
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const mat = materials[i % materials.length];
    const rMod = waveAmp ? 1 + Math.sin(angle * waveFreq + 0.5) * waveAmp : 1;
    const radialScale = Math.hypot(Math.cos(angle) * scaleX, Math.sin(angle) * scaleZ) * rMod;
    defs.push({
      id: `${prefix}-${i}`,
      kind: "sweep",
      path,
      width,
      thickness,
      crossSection,
      curvature,
      roll: Math.PI * 0.5,
      depth: 0,
      segments,
      material: mat,
      parentSegment,
      attachment: {
        position: [0, yOffset, 0],
        rotation: [tiltX, angle, tiltZ],
        scale: [radialScale, 1, 1],
      },
    });
  }
}

/**
 * Data-driven anatomical ribbon descriptors for our Chibi Mushroom Adventurer.
 * Every single anatomical form is built from smooth volumetric 3D SVG ribbons.
 */
export function getAnatomicalRibbonDefs() {
  const defs = [];

  // =========================================================================
  // 1. OVERSIZED ORGANIC MUSHROOM CAP (parentSegment: 'head')
  //    20 overlapping longitudinal curved petal-ribbons sweeping smoothly from
  //    the plush dome apex outward and curling softly under the rolled rim!
  //    NO stair-stepped horizontal rings!
  // =========================================================================
  pushLongitudinalShell(defs, {
    prefix: "cap-petal",
    count: 20,
    path: "M 0.02 0.72 C 0.25 0.73 0.51 0.56 0.57 0.32 C 0.60 0.22 0.55 0.16 0.47 0.19",
    width: [0.06, 0.20, 0.27, 0.25, 0.19],
    thickness: [0.034, 0.042, 0.046, 0.042, 0.034],
    crossSection: "lenticular",
    curvature: 0.20,
    segments: 18,
    materials: ["capPrimary", "capSecondary"],
    parentSegment: "head",
    scaleX: 1.03,
    scaleZ: 0.99,
    yOffset: 0.035,
    waveAmp: 0.045,
    waveFreq: 5,
  });

  // Soft plush apex button closing the crown seamlessly
  defs.push({
    id: "cap-apex-button",
    kind: "lathe",
    path: "M 0.004 0.745 Q 0.06 0.74 0.11 0.715",
    width: 0.05,
    thickness: 0.034,
    crossSection: "curved-shell",
    segments: 5,
    radialSegments: 20,
    material: "capPrimary",
    parentSegment: "head",
    attachment: { position: [0, 0.035, 0] },
  });

  // 9 organic sculpted cream mushroom spots nestled flush onto the cap dome
  const capSpots = [
    { angle: 0.35, y: 0.56, r: 0.45, tilt: 0.74, w: 0.135, len: 0.125 },
    { angle: 1.18, y: 0.66, r: 0.33, tilt: 0.50, w: 0.115, len: 0.105 },
    { angle: 1.92, y: 0.52, r: 0.50, tilt: 0.84, w: 0.145, len: 0.135 },
    { angle: 2.65, y: 0.68, r: 0.30, tilt: 0.44, w: 0.105, len: 0.098 },
    { angle: 3.35, y: 0.54, r: 0.49, tilt: 0.78, w: 0.140, len: 0.128 },
    { angle: 4.15, y: 0.64, r: 0.36, tilt: 0.54, w: 0.120, len: 0.110 },
    { angle: 4.95, y: 0.50, r: 0.52, tilt: 0.86, w: 0.130, len: 0.118 },
    { angle: 5.65, y: 0.65, r: 0.34, tilt: 0.52, w: 0.110, len: 0.100 },
    { angle: 0.88, y: 0.45, r: 0.56, tilt: 0.98, w: 0.098, len: 0.090 },
  ];
  for (let i = 0; i < capSpots.length; i++) {
    const sp = capSpots[i];
    const rad = sp.w * 0.52;
    defs.push({
      id: `cap-spot-${i}`,
      kind: "lathe",
      path: `M 0.004 0.020 Q ${(rad * 0.65).toFixed(3)} 0.018 ${rad.toFixed(3)} 0.002`,
      width: 0.04,
      thickness: 0.020,
      crossSection: "curved-shell",
      segments: 4,
      radialSegments: 16,
      material: "capSpot",
      parentSegment: "head",
      attachment: {
        position: [Math.sin(sp.angle) * sp.r, sp.y, Math.cos(sp.angle) * sp.r],
        rotation: [sp.tilt, sp.angle, 0],
      },
    });
  }

  // 24 delicate warm honey-cream underside gill ribbons radiating from stem to rolled lip
  for (let i = 0; i < 24; i++) {
    const angle = (i / 24) * Math.PI * 2;
    defs.push({
      id: `cap-gill-${i}`,
      kind: "sweep",
      path: "M 0.17 0.285 Q 0.35 0.305 0.50 0.24",
      width: [0.032, 0.044, 0.022],
      thickness: 0.015,
      crossSection: "beveled",
      curvature: 0.08,
      depth: 0,
      segments: 10,
      material: "capGill",
      parentSegment: "head",
      attachment: { position: [0, 0, 0], rotation: [0, angle, 0] },
    });
  }

  // =========================================================================
  // 2. PLUMP CREAMY MUSHROOM-STEM HEAD & ADORABLE EXPRESSIVE FACE (parent: 'head')
  //    16 overlapping smooth longitudinal cheek ribbons (zero seams!)
  // =========================================================================
  pushLongitudinalShell(defs, {
    prefix: "head-cheek",
    count: 18,
    path: "M 0.16 -0.04 C 0.24 0.02 0.245 0.16 0.19 0.29",
    width: [0.11, 0.155, 0.12],
    thickness: 0.034,
    crossSection: "curved-shell",
    curvature: 0.14,
    segments: 14,
    materials: ["stemSkin", "stemSoft"],
    parentSegment: "head",
    scaleX: 1.04,
    scaleZ: 1.0,
  });

  // Adorable Expressive Face (glossy dark espresso eyes + crisp white catchlights + rosy cheeks + warm smile)
  for (const side of ["left", "right"]) {
    const s = side === "left" ? 1 : -1;
    // Large glossy oval eye ribbon
    defs.push({
      id: `face-eye-${side}`,
      kind: "sweep",
      path: `M ${(s * 0.084).toFixed(3)} 0.086 Q ${(s * 0.082).toFixed(3)} 0.126 ${(s * 0.080).toFixed(3)} 0.164`,
      width: [0.024, 0.062, 0.024],
      thickness: 0.028,
      crossSection: "lenticular",
      curvature: 0.22,
      depth: 0.236,
      depthProfile: [-0.008, 0.012, -0.01],
      segments: 12,
      material: "eyeDark",
      parentSegment: "head",
      attachment: { position: [0, 0, 0] },
    });

    // Primary bright white catchlight droplet (upper-left of each eye)
    defs.push({
      id: `face-catchlight-main-${side}`,
      kind: "sweep",
      path: `M ${(s * 0.082 - 0.012).toFixed(3)} 0.132 L ${(s * 0.082 - 0.012).toFixed(3)} 0.152`,
      width: [0.010, 0.022, 0.010],
      thickness: 0.014,
      crossSection: "lenticular",
      curvature: 0.1,
      depth: 0.256,
      segments: 6,
      material: "eyeCatchlight",
      parentSegment: "head",
      attachment: { position: [0, 0, 0] },
    });

    // Secondary tiny sparkle catchlight dot (lower-right of each eye)
    defs.push({
      id: `face-catchlight-sub-${side}`,
      kind: "sweep",
      path: `M ${(s * 0.082 + 0.014).toFixed(3)} 0.100 L ${(s * 0.082 + 0.014).toFixed(3)} 0.111`,
      width: [0.006, 0.012, 0.006],
      thickness: 0.010,
      crossSection: "lenticular",
      curvature: 0.1,
      depth: 0.254,
      segments: 4,
      material: "eyeCatchlight",
      parentSegment: "head",
      attachment: { position: [0, 0, 0] },
    });

    // Soft rosy coral-peach cheek blush
    defs.push({
      id: `face-blush-${side}`,
      kind: "sweep",
      path: `M ${(s * 0.115).toFixed(3)} 0.064 Q ${(s * 0.145).toFixed(3)} 0.062 ${(s * 0.175).toFixed(3)} 0.068`,
      width: [0.014, 0.032, 0.014],
      thickness: 0.014,
      crossSection: "lenticular",
      curvature: 0.18,
      depth: 0.222,
      depthProfile: [0.004, -0.006, -0.028],
      segments: 8,
      material: "cheekBlush",
      parentSegment: "head",
      attachment: { position: [0, 0, 0] },
    });

    // Gentle warm tiny eyebrow arc
    defs.push({
      id: `face-brow-${side}`,
      kind: "sweep",
      path: `M ${(s * 0.056).toFixed(3)} 0.182 Q ${(s * 0.084).toFixed(3)} 0.194 ${(s * 0.112).toFixed(3)} 0.180`,
      width: [0.008, 0.014, 0.008],
      thickness: 0.012,
      crossSection: "beveled",
      curvature: 0.15,
      depth: 0.228,
      depthProfile: [0.004, 0.002, -0.014],
      segments: 8,
      material: "browCocoa",
      parentSegment: "head",
      attachment: { position: [0, 0, 0] },
    });
  }

  // Cute warm curved adventurer smile
  defs.push({
    id: "face-smile",
    kind: "sweep",
    path: "M -0.034 0.066 Q 0 0.046 0.034 0.066",
    width: [0.008, 0.014, 0.008],
    thickness: 0.013,
    crossSection: "beveled",
    curvature: 0.12,
    depth: 0.244,
    depthProfile: [-0.006, 0.005, -0.006],
    segments: 10,
    material: "browCocoa",
    parentSegment: "head",
    attachment: { position: [0, 0, 0] },
  });

  // =========================================================================
  // 3. BOTANICAL MYCELIUM VEIL / NECK RUFFLE (parentSegment: 'neck')
  //    Organic mushroom annulus ruffle hiding the neck joint gracefully
  // =========================================================================
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2;
    defs.push({
      id: `neck-veil-${i}`,
      kind: "sweep",
      path: "M 0.14 0.055 Q 0.205 0.035 0.225 -0.015",
      width: [0.075, 0.115, 0.095],
      thickness: 0.018,
      crossSection: "curved-shell",
      curvature: 0.18,
      roll: Math.PI * 0.5,
      depth: 0,
      segments: 8,
      material: i % 2 === 0 ? "stemSkin" : "stemSoft",
      parentSegment: "neck",
      attachment: { position: [0, 0, 0], rotation: [0, angle, 0] },
    });
  }

  // =========================================================================
  // 4. PLUMP ORGANIC TEARDROP/PEAR MUSHROOM-STEM TORSO & PELVIS
  //    16 flowing longitudinal curved ribbons — ZERO horizontal robot bands!
  // =========================================================================
  pushLongitudinalShell(defs, {
    prefix: "torso-stem",
    count: 18,
    path: "M 0.185 -0.04 C 0.265 0.04 0.255 0.20 0.175 0.34",
    width: [0.12, 0.168, 0.115],
    thickness: 0.036,
    crossSection: "curved-shell",
    curvature: 0.14,
    segments: 16,
    materials: ["stemSkin", "stemSoft"],
    parentSegment: "torso",
    scaleX: 1.03,
    scaleZ: 0.96,
  });

  // Soft rounded under-belly / pelvis base (same warm creamy mushroom flesh)
  pushLongitudinalShell(defs, {
    prefix: "pelvis-base",
    count: 12,
    path: "M 0.06 -0.06 C 0.17 -0.05 0.245 0.02 0.235 0.10",
    width: [0.06, 0.13, 0.12],
    thickness: 0.034,
    crossSection: "lenticular",
    curvature: 0.20,
    segments: 10,
    materials: ["stemSoft", "stemSkin"],
    parentSegment: "pelvis",
    scaleX: 1.02,
    scaleZ: 0.95,
  });

  // =========================================================================
  // 5-7. SHORT, PLUMP ORGANIC CHIBI ARMS & CUTE ROUNDED MITTEN HANDS
  // =========================================================================
  for (const side of ["left", "right"]) {
    const sign = side === "left" ? 1 : -1;
    const shSeg = `${side}Shoulder`;
    const elSeg = `${side}Elbow`;
    const wrSeg = `${side}Wrist`;

    // Plump organic upper arm (8 longitudinal cream ribbons)
    pushLongitudinalShell(defs, {
      prefix: `${side}-uarm`,
      count: 8,
      path: "M 0.055 0.035 C 0.072 -0.01 0.068 -0.10 0.054 -0.165",
      width: [0.045, 0.062, 0.048],
      thickness: 0.024,
      crossSection: "lenticular",
      curvature: 0.2,
      segments: 10,
      materials: ["stemSkin", "stemSoft"],
      parentSegment: shSeg,
    });

    // Plump organic forearm overlapping elbow cleanly
    pushLongitudinalShell(defs, {
      prefix: `${side}-farm`,
      count: 8,
      path: "M 0.054 0.015 C 0.064 -0.04 0.058 -0.10 0.046 -0.145",
      width: [0.046, 0.056, 0.042],
      thickness: 0.022,
      crossSection: "lenticular",
      curvature: 0.2,
      segments: 10,
      materials: ["stemSkin", "stemSoft"],
      parentSegment: elSeg,
    });

    // Cute plump rounded mitten hand + sculpted thumb
    defs.push(
      {
        id: `${side}-hand-mitten`,
        kind: "sweep",
        path: "M 0 0.01 C 0 -0.03 0 -0.065 0 -0.088",
        width: [0.068, 0.088, 0.058],
        thickness: [0.052, 0.066, 0.044],
        crossSection: "lenticular",
        curvature: 0.16,
        depth: 0.012,
        depthProfile: [0, 0.01, 0.018],
        segments: 10,
        material: "stemSkin",
        parentSegment: wrSeg,
        attachment: { position: [0, 0, 0] },
      },
      {
        id: `${side}-hand-thumb`,
        kind: "sweep",
        path: `M ${(-sign * 0.026).toFixed(3)} -0.022 Q ${(-sign * 0.048).toFixed(3)} -0.042 ${(-sign * 0.042).toFixed(3)} -0.066`,
        width: [0.026, 0.030, 0.020],
        thickness: 0.024,
        crossSection: "tubular",
        curvature: 0.1,
        depth: 0.034,
        segments: 8,
        material: "stemSoft",
        parentSegment: wrSeg,
        attachment: { position: [0, 0, 0] },
      },
    );
  }

  // =========================================================================
  // 8-10. SHORT, STURDY CHIBI LEGS & BIG ADORABLE GROUNDED FEET
  //       Feet planted firmly at world y = 0.00 (local y = -0.065 from ankle)
  // =========================================================================
  for (const side of ["left", "right"]) {
    const sign = side === "left" ? 1 : -1;
    const hipSeg = `${side}Hip`;
    const kneeSeg = `${side}Knee`;
    const ankleSeg = `${side}Ankle`;

    // Plump chibi thigh
    pushLongitudinalShell(defs, {
      prefix: `${side}-thigh`,
      count: 8,
      path: "M 0.072 0.025 C 0.088 -0.03 0.084 -0.085 0.068 -0.125",
      width: [0.062, 0.076, 0.058],
      thickness: 0.026,
      crossSection: "lenticular",
      curvature: 0.2,
      segments: 8,
      materials: ["stemSkin", "stemSoft"],
      parentSegment: hipSeg,
    });

    // Plump chibi lower leg
    pushLongitudinalShell(defs, {
      prefix: `${side}-shin`,
      count: 8,
      path: "M 0.068 0.015 C 0.074 -0.035 0.068 -0.075 0.058 -0.105",
      width: [0.058, 0.066, 0.052],
      thickness: 0.024,
      crossSection: "lenticular",
      curvature: 0.2,
      segments: 8,
      materials: ["stemSkin", "stemSoft"],
      parentSegment: kneeSeg,
    });

    // Big adorable rounded mushroom-root chibi foot (sole planted at local y = -0.065 -> world y = 0.00)
    defs.push(
      {
        id: `${side}-foot-sole`,
        kind: "sweep",
        path: "M -0.065 -0.048 Q 0.03 -0.048 0.145 -0.048",
        width: [0.105, 0.138, 0.112],
        thickness: 0.034,
        crossSection: "lenticular",
        curvature: 0.08,
        depth: 0,
        plane: "yz",
        segments: 12,
        material: "stemShade",
        parentSegment: ankleSeg,
        attachment: { position: [sign * 0.008, 0, 0] },
      },
      {
        id: `${side}-foot-dome`,
        kind: "sweep",
        path: "M -0.055 -0.012 C 0.02 0.018 0.095 -0.004 0.142 -0.042",
        width: [0.098, 0.132, 0.096],
        thickness: 0.042,
        crossSection: "lenticular",
        curvature: 0.26,
        depth: 0,
        plane: "yz",
        segments: 12,
        material: "stemSkin",
        parentSegment: ankleSeg,
        attachment: { position: [sign * 0.008, 0, 0] },
      },
    );
  }

  return defs;
}

/**
 * Construct a complete volumetric 3D ribbon Chibi Mushroom Adventurer rig
 * with 17 explicit hierarchical joints, all 13 standardized sockets, and
 * parametric bodyConfig support.
 */
export function createRibbonCharacterRig(THREE, materialLibrary, options = {}) {
  const root = new THREE.Group();
  root.name = options.name || "RibbonMushroomAdventurer";

  const joints = {
    root,
    pelvis: new THREE.Group(),
    torso: new THREE.Group(),
    neck: new THREE.Group(),
    head: new THREE.Group(),
    leftShoulder: new THREE.Group(),
    leftElbow: new THREE.Group(),
    leftWrist: new THREE.Group(),
    rightShoulder: new THREE.Group(),
    rightElbow: new THREE.Group(),
    rightWrist: new THREE.Group(),
    leftHip: new THREE.Group(),
    leftKnee: new THREE.Group(),
    leftAnkle: new THREE.Group(),
    rightHip: new THREE.Group(),
    rightKnee: new THREE.Group(),
    rightAnkle: new THREE.Group(),
  };

  for (const [name, group] of Object.entries(joints)) {
    group.name = `joint_${name}`;
  }

  // Compact, adorable chibi proportions (total height ~1.38m, feet planted at y = 0.00)
  joints.pelvis.position.set(0, 0.28, 0);
  root.add(joints.pelvis);

  joints.torso.position.set(0, 0.04, 0); // world y = 0.32..0.64
  joints.pelvis.add(joints.torso);

  joints.neck.position.set(0, 0.30, 0); // world y = 0.62
  joints.torso.add(joints.neck);

  joints.head.position.set(0, 0.03, 0); // world y = 0.65, cap crown at y ~ 1.38
  joints.neck.add(joints.head);

  // Left chibi arm (+X)
  joints.leftShoulder.position.set(0.215, 0.24, 0.01); // world y = 0.56
  joints.torso.add(joints.leftShoulder);
  joints.leftElbow.position.set(0, -0.155, 0);
  joints.leftShoulder.add(joints.leftElbow);
  joints.leftWrist.position.set(0, -0.135, 0);
  joints.leftElbow.add(joints.leftWrist);

  // Right chibi arm (-X)
  joints.rightShoulder.position.set(-0.215, 0.24, 0.01);
  joints.torso.add(joints.rightShoulder);
  joints.rightElbow.position.set(0, -0.155, 0);
  joints.rightShoulder.add(joints.rightElbow);
  joints.rightWrist.position.set(0, -0.135, 0);
  joints.rightElbow.add(joints.rightWrist);

  // Left chibi leg (+X) -> ankle at world y = 0.065, sole at y = 0.00
  joints.leftHip.position.set(0.11, -0.015, 0);
  joints.pelvis.add(joints.leftHip);
  joints.leftKnee.position.set(0, -0.11, 0);
  joints.leftHip.add(joints.leftKnee);
  joints.leftAnkle.position.set(0, -0.09, 0);
  joints.leftKnee.add(joints.leftAnkle);

  // Right chibi leg (-X)
  joints.rightHip.position.set(-0.11, -0.015, 0);
  joints.pelvis.add(joints.rightHip);
  joints.rightKnee.position.set(0, -0.11, 0);
  joints.rightHip.add(joints.rightKnee);
  joints.rightAnkle.position.set(0, -0.09, 0);
  joints.rightKnee.add(joints.rightAnkle);

  // All 13 standardized attachment sockets parented to their exact joints
  const sockets = {};
  const addSocket = (name, parent, pos, rot = [0, 0, 0]) => {
    const s = new THREE.Object3D();
    s.name = `socket_${name}`;
    s.position.set(pos[0], pos[1], pos[2]);
    s.rotation.set(rot[0], rot[1], rot[2]);
    s.userData = { socketName: name };
    parent.add(s);
    sockets[name] = s;
  };

  addSocket("head", joints.head, [0, 0.22, 0]);
  addSocket("face", joints.head, [0, 0.12, 0.24]);
  addSocket("back", joints.torso, [0, 0.18, -0.23]);
  addSocket("chest", joints.torso, [0, 0.14, 0]);
  addSocket("leftShoulder", joints.leftShoulder, [0.02, 0.02, 0]);
  addSocket("rightShoulder", joints.rightShoulder, [-0.02, 0.02, 0]);
  addSocket("leftHand", joints.leftWrist, [0.03, -0.055, 0.035]);
  addSocket("rightHand", joints.rightWrist, [-0.015, -0.055, 0.045]);
  addSocket("waist", joints.pelvis, [0, 0.04, 0]);
  addSocket("leftHip", joints.pelvis, [0.24, 0.02, 0]);
  addSocket("rightHip", joints.pelvis, [-0.24, 0.02, 0]);
  addSocket("leftFoot", joints.leftAnkle, [0.008, 0, 0]);
  addSocket("rightFoot", joints.rightAnkle, [-0.008, 0, 0]);

  // Attach anatomical volumetric ribbon meshes to their parent joints
  const ribbonDefs = getAnatomicalRibbonDefs();
  const anatomicalMeshes = [];
  for (const def of ribbonDefs) {
    const targetJoint = joints[def.parentSegment] || joints.root;
    const mesh = buildRibbonMesh(THREE, def, materialLibrary);
    targetJoint.add(mesh);
    anatomicalMeshes.push(mesh);
  }

  let currentBodyConfig = BODY_CONFIGS.standard.id;

  function applyBodyConfig(configId = "standard") {
    const cfg = BODY_CONFIGS[configId] || BODY_CONFIGS.standard;
    currentBodyConfig = cfg.id;
    joints.torso.scale.set(...cfg.torsoScale);
    joints.head.scale.set(...cfg.headScale);
    joints.leftShoulder.position.x = cfg.shoulderOffsetX;
    joints.rightShoulder.position.x = -cfg.shoulderOffsetX;
    joints.leftShoulder.scale.set(...cfg.armScale);
    joints.rightShoulder.scale.set(...cfg.armScale);
    joints.leftHip.position.x = cfg.hipOffsetX;
    joints.rightHip.position.x = -cfg.hipOffsetX;
    joints.leftHip.scale.set(...cfg.legScale);
    joints.rightHip.scale.set(...cfg.legScale);
    return cfg;
  }

  applyBodyConfig(options.bodyConfig || "standard");

  function getGeometryStats() {
    let ribbonCount = 0;
    let triangleCount = 0;
    root.traverse((obj) => {
      if (obj.isMesh && obj.geometry) {
        ribbonCount++;
        const idx = obj.geometry.getIndex();
        if (idx) triangleCount += Math.floor(idx.count / 3);
        else if (obj.geometry.attributes.position) {
          triangleCount += Math.floor(obj.geometry.attributes.position.count / 3);
        }
      }
    });
    return { ribbonCount, triangleCount };
  }

  return {
    root,
    joints,
    sockets,
    anatomicalMeshes,
    applyBodyConfig,
    getBodyConfig: () => currentBodyConfig,
    getGeometryStats,
  };
}
