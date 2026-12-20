/**
 * Chibi-Heroic Mushroom Adventurer — Art-Direction Silhouette,
 * 17-Joint Articulated Skeleton, 13 Ball Joint Covers, Rounded Mitts & Standardized Sockets.
 *
 * Proportions calibrated directly to the Concept Art Turnaround Sheets:
 *   - Wide organic conical-domed red-orange mushroom cap (~45% of silhouette), tilted back ~6.5 deg
 *   - 36 3D sculpted warm-beige radial underside gills over dark-umber gill ceiling
 *   - Smooth warm ivory chibi head with 2 big glossy dark-brown oval eyes (512px texture, 1 round highlight)
 *   - Tapered heroic torso, articulated arms, distinct separated legs & grounded feet (y = 0)
 *
 * Coordinate System: +Y = Up (feet at y = 0.00, cap apex at y ~ 1.40), +Z = Forward, +X = Left, -X = Right
 */

import { buildRibbonMesh, sampleSvgPath2D } from "./ribbon-geometry.js";
import { getExpressionTexture } from "./ribbon-materials.js";

// Named Tunable Skeleton & Silhouette Constants
export const CHARACTER_HEIGHT = 1.40;
const CAP_TILT_BACK_RAD = -0.175;         // ~10 deg backward tilt so lush 44-gill canopy frames the chubby chibi face
const CAP_LIFT_Y = 0.022;                 // seated cleanly above the wide chibi pillow head
const CAP_DOME_PATH = "M 0.565 0.172 C 0.625 0.192 0.590 0.295 0.485 0.420 C 0.355 0.575 0.185 0.675 0.012 0.688";
const CAP_DOME_THICKNESS = 0.028;
const CAP_SCALE_X = 1.04;
const CAP_SCALE_Z = 0.99;
const CAP_GILL_COUNT = 44;
const EYE_OFFSET_X = 0.098;
const EYE_OFFSET_Y = 0.104;
const EYE_OFFSET_Z = 0.175;

export const BODY_CONFIGS = {
  standard: {
    id: "standard",
    label: "Standard",
    torsoScale: [1.0, 1.0, 1.0],
    headScale: [1.0, 1.0, 1.0],
    armScale: [1.0, 1.0, 1.0],
    legScale: [1.0, 1.0, 1.0],
    shoulderOffsetX: 0.225,
    hipOffsetX: 0.115,
  },
  heavy: {
    id: "heavy",
    label: "Chonky",
    torsoScale: [1.12, 0.98, 1.12],
    headScale: [1.06, 0.98, 1.06],
    armScale: [1.10, 0.98, 1.10],
    legScale: [1.10, 0.98, 1.10],
    shoulderOffsetX: 0.248,
    hipOffsetX: 0.128,
  },
  agile: {
    id: "agile",
    label: "Nimble",
    torsoScale: [0.92, 1.04, 0.94],
    headScale: [0.96, 1.03, 0.96],
    armScale: [0.92, 1.04, 0.92],
    legScale: [0.94, 1.04, 0.94],
    shoulderOffsetX: 0.206,
    hipOffsetX: 0.105,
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

// 13 Bend-Joint Ball Covers (radius = 1.05x thicker connected limb)
export const BALL_COVER_SPECS = {
  leftShoulder:  { limbRadius: 0.052, offset: [0, 0, 0],     scale: [1, 1, 1] },
  rightShoulder: { limbRadius: 0.052, offset: [0, 0, 0],     scale: [1, 1, 1] },
  leftElbow:     { limbRadius: 0.050, offset: [0, 0, 0],     scale: [1, 1, 1] },
  rightElbow:    { limbRadius: 0.050, offset: [0, 0, 0],     scale: [1, 1, 1] },
  leftWrist:     { limbRadius: 0.044, offset: [0, 0, 0],     scale: [1, 1, 1] },
  rightWrist:    { limbRadius: 0.044, offset: [0, 0, 0],     scale: [1, 1, 1] },
  leftHip:       { limbRadius: 0.064, offset: [0, 0, 0],     scale: [1, 1, 1] },
  rightHip:      { limbRadius: 0.064, offset: [0, 0, 0],     scale: [1, 1, 1] },
  leftKnee:      { limbRadius: 0.062, offset: [0, 0, 0],     scale: [1, 1, 1] },
  rightKnee:     { limbRadius: 0.062, offset: [0, 0, 0],     scale: [1, 1, 1] },
  leftAnkle:     { limbRadius: 0.054, offset: [0, 0, 0],     scale: [1, 1, 1] },
  rightAnkle:    { limbRadius: 0.054, offset: [0, 0, 0],     scale: [1, 1, 1] },
  neck:          { limbRadius: 0.118, offset: [0, 0.015, 0], scale: [1, 0.85, 0.96] },
};

function evalCapSurface(samples, t, angle) {
  const idx = Math.max(1, Math.min(samples.length - 2, Math.round(t * (samples.length - 1))));
  const p = samples[idx];
  const prev = samples[idx - 1];
  const next = samples[idx + 1];
  const dr = next.x - prev.x;
  const dy = next.y - prev.y;
  const len = Math.hypot(dr, dy) || 1;
  const nr = dy / len;
  const ny = -dr / len;

  const outerOffset = CAP_DOME_THICKNESS * 0.5 - 0.005;
  const rSurf = p.x + nr * outerOffset;
  const ySurf = p.y + ny * outerOffset;

  const sinA = Math.sin(angle);
  const cosA = Math.cos(angle);
  const x = sinA * rSurf * CAP_SCALE_X;
  const z = cosA * rSurf * CAP_SCALE_Z;
  const tilt = Math.atan2(nr, ny);
  return { x, y: ySurf, z, tilt };
}

export function getAnatomicalRibbonDefs() {
  const defs = [];

  // =========================================================================
  // 1. ICONIC RED-ORANGE CONICAL-DOMED MUSHROOM CAP (parentSegment: 'capAnchor')
  //    Organic dome + rolled lip + 10 varied cream spots + 36 sculpted radial gills
  // =========================================================================
  defs.push(
    {
      id: "cap-dome-main",
      kind: "lathe",
      path: CAP_DOME_PATH,
      width: 0.08,
      thickness: CAP_DOME_THICKNESS,
      crossSection: "curved-shell",
      curvature: 0.14,
      depth: 0,
      segments: 22,
      radialSegments: 48,
      radiusScaleX: CAP_SCALE_X,
      radiusScaleZ: CAP_SCALE_Z,
      waveAmp: 0.010,
      waveFreq: 5,
      wavePhase: 0.4,
      material: "capPrimary",
      parentSegment: "capAnchor",
      attachment: { position: [0, 0, 0] },
    },
    // Clean softly-rolled organic umbrella rim (no thick inward sausage lip!)
    {
      id: "cap-rim-contour",
      kind: "lathe",
      path: "M 0.560 0.168 Q 0.614 0.178 0.606 0.205",
      width: 0.03,
      thickness: 0.012,
      crossSection: "curved-shell",
      curvature: 0.12,
      depth: 0,
      segments: 6,
      radialSegments: 48,
      radiusScaleX: CAP_SCALE_X,
      radiusScaleZ: CAP_SCALE_Z,
      waveAmp: 0.008,
      waveFreq: 5,
      wavePhase: 0.4,
      material: "capSecondary",
      parentSegment: "capAnchor",
      attachment: { position: [0, 0, 0] },
    },
    // Recessed dark-umber underside ceiling behind the radial gills for crisp gill groove contrast
    {
      id: "cap-gill-ceiling",
      kind: "lathe",
      path: "M 0.010 0.252 Q 0.310 0.355 0.560 0.186",
      width: 0.04,
      thickness: 0.016,
      crossSection: "curved-shell",
      segments: 10,
      radialSegments: 44,
      radiusScaleX: CAP_SCALE_X,
      radiusScaleZ: CAP_SCALE_Z,
      material: "gillGroove",
      parentSegment: "capAnchor",
      attachment: { position: [0, 0, 0] },
    },
    {
      id: "cap-gill-crown-seal",
      kind: "lathe",
      path: "M 0.140 0.175 L 0.182 0.262",
      width: 0.04,
      thickness: 0.026,
      crossSection: "curved-shell",
      segments: 5,
      radialSegments: 36,
      radiusScaleX: CAP_SCALE_X,
      radiusScaleZ: CAP_SCALE_Z,
      material: "gillGroove",
      parentSegment: "capAnchor",
      attachment: { position: [0, 0, 0] },
    },
  );

  // 12 larger, bolder, organically varied warm-cream spots seated cleanly flush on the cap dome
  const capSamples = sampleSvgPath2D(CAP_DOME_PATH, 48);
  const spotSpecs = [
    { angle: 0.36, t: 0.62, r: 0.108, sx: 1.18, sz: 0.88 },
    { angle: -0.34, t: 0.72, r: 0.088, sx: 1.12, sz: 0.90 },
    { angle: -0.68, t: 0.44, r: 0.092, sx: 1.22, sz: 0.84 },
    { angle: 0.98, t: 0.42, r: 0.086, sx: 1.16, sz: 0.86 },
    { angle: -0.10, t: 0.38, r: 0.072, sx: 1.14, sz: 0.88 },
    { angle: 1.65, t: 0.64, r: 0.084, sx: 1.15, sz: 0.88 },
    { angle: 2.38, t: 0.44, r: 0.096, sx: 1.18, sz: 0.86 },
    { angle: 3.12, t: 0.64, r: 0.092, sx: 1.14, sz: 0.88 },
    { angle: 3.88, t: 0.46, r: 0.088, sx: 1.16, sz: 0.86 },
    { angle: 4.62, t: 0.66, r: 0.078, sx: 1.12, sz: 0.90 },
    { angle: 5.32, t: 0.44, r: 0.088, sx: 1.18, sz: 0.86 },
    { angle: 2.75, t: 0.78, r: 0.064, sx: 1.10, sz: 0.92 },
  ];
  for (let i = 0; i < spotSpecs.length; i++) {
    const sp = spotSpecs[i];
    const surf = evalCapSurface(capSamples, sp.t, sp.angle);
    defs.push({
      id: `cap-spot-${i}`,
      kind: "lathe",
      path: `M ${sp.r.toFixed(3)} 0.000 Q ${(sp.r * 0.64).toFixed(3)} 0.015 0.004 0.018`,
      width: 0.04,
      thickness: 0.012,
      crossSection: "curved-shell",
      segments: 6,
      radialSegments: 22,
      radiusScaleX: sp.sx,
      radiusScaleZ: sp.sz,
      material: "capSpot",
      parentSegment: "capAnchor",
      attachment: {
        position: [surf.x, surf.y, surf.z],
        order: "YXZ",
        rotation: [surf.tilt, sp.angle, 0],
      },
    });
  }

  // 44 sculpted 3D warm-beige radial underside gills arching from head crown out to the cap lip
  for (let i = 0; i < CAP_GILL_COUNT; i++) {
    const angle = (i / CAP_GILL_COUNT) * Math.PI * 2;
    defs.push({
      id: `cap-gill-${i}`,
      kind: "sweep",
      path: "M 0.150 0.212 Q 0.365 0.322 0.565 0.174",
      width: [0.018, 0.028, 0.016],
      thickness: 0.030,
      crossSection: "beveled",
      curvature: 0.08,
      depth: 0,
      segments: 10,
      material: "capGill",
      parentSegment: "capAnchor",
      attachment: { position: [0, 0, 0], rotation: [0, angle, 0] },
    });
  }

  // =========================================================================
  // 2. CHUBBY WIDE CHIBI PILLOW HEAD & TINY CUTE MOUTH (parent: 'head')
  //    (2 GIANT glossy 512px oval eyes are built as clean SphereGeometry domes below)
  // =========================================================================
  defs.push(
    {
      id: "head-stem-shell",
      kind: "lathe",
      path: "M 0.112 -0.018 C 0.198 0.015 0.204 0.135 0.156 0.232",
      width: 0.06,
      thickness: 0.032,
      crossSection: "curved-shell",
      curvature: 0.12,
      depth: 0,
      segments: 16,
      radialSegments: 40,
      radiusScaleX: 1.07,
      radiusScaleZ: 0.97,
      material: "headFaceSkin",
      parentSegment: "head",
      attachment: { position: [0, 0, 0] },
    },
    {
      id: "face-smile",
      kind: "sweep",
      path: "M -0.010 0.046 Q 0 0.043 0.010 0.046",
      width: [0.003, 0.0045, 0.003],
      thickness: 0.005,
      crossSection: "beveled",
      curvature: 0.06,
      depth: 0.200,
      depthProfile: [-0.002, 0.002, -0.002],
      segments: 6,
      material: "browCocoa",
      parentSegment: "head",
      attachment: { position: [0, 0, 0] },
    },
  );

  // =========================================================================
  // 3. CLEAN NECK & STOCKIER HEROIC CHIBI TORSO & PELVIS
  // =========================================================================
  defs.push(
    {
      id: "neck-stem-core",
      kind: "lathe",
      path: "M 0.126 -0.02 Q 0.132 0.015 0.120 0.045",
      width: 0.04,
      thickness: 0.022,
      crossSection: "curved-shell",
      segments: 5,
      radialSegments: 24,
      material: "stemSoft",
      parentSegment: "neck",
      attachment: { position: [0, 0, 0] },
    },
    {
      id: "torso-stem-shell",
      kind: "lathe",
      path: "M 0.148 -0.02 C 0.156 0.06 0.198 0.18 0.178 0.29",
      width: 0.06,
      thickness: 0.036,
      crossSection: "curved-shell",
      curvature: 0.10,
      depth: 0,
      segments: 14,
      radialSegments: 32,
      radiusScaleX: 1.08,
      radiusScaleZ: 0.94,
      material: "stemSkin",
      parentSegment: "torso",
      attachment: { position: [0, 0, 0] },
    },
    {
      id: "pelvis-base-shell",
      kind: "lathe",
      path: "M 0.014 -0.058 C 0.126 -0.052 0.166 -0.005 0.158 0.066",
      width: 0.05,
      thickness: 0.032,
      crossSection: "curved-shell",
      curvature: 0.10,
      depth: 0,
      segments: 8,
      radialSegments: 28,
      radiusScaleX: 1.08,
      radiusScaleZ: 0.94,
      material: "stemSoft",
      parentSegment: "pelvis",
      attachment: { position: [0, 0, 0] },
    },
  );

  // =========================================================================
  // 4. ARTICULATED HEROIC ARMS (parent: left/right Shoulder, Elbow)
  // =========================================================================
  for (const side of ["left", "right"]) {
    const shSeg = `${side}Shoulder`;
    const elSeg = `${side}Elbow`;

    defs.push(
      {
        id: `${side}-uarm-shell`,
        kind: "lathe",
        path: "M 0.044 -0.158 C 0.052 -0.095 0.054 -0.015 0.042 0.032",
        width: 0.05,
        thickness: 0.022,
        crossSection: "curved-shell",
        curvature: 0.10,
        depth: 0,
        segments: 10,
        radialSegments: 22,
        material: "stemSkin",
        parentSegment: shSeg,
        attachment: { position: [0, 0, 0] },
      },
      {
        id: `${side}-farm-shell`,
        kind: "lathe",
        path: "M 0.038 -0.145 C 0.046 -0.095 0.050 -0.032 0.044 0.016",
        width: 0.05,
        thickness: 0.020,
        crossSection: "curved-shell",
        curvature: 0.10,
        depth: 0,
        segments: 10,
        radialSegments: 22,
        material: "stemSkin",
        parentSegment: elSeg,
        attachment: { position: [0, 0, 0] },
      },
    );
  }

  // =========================================================================
  // 5. DISTINCT SEPARATED HEROIC LEGS & GROUNDED FEET (sole at y = 0.00)
  // =========================================================================
  for (const side of ["left", "right"]) {
    const sign = side === "left" ? 1 : -1;
    const hipSeg = `${side}Hip`;
    const kneeSeg = `${side}Knee`;
    const ankleSeg = `${side}Ankle`;

    defs.push(
      {
        id: `${side}-thigh-shell`,
        kind: "lathe",
        path: "M 0.054 -0.165 C 0.064 -0.105 0.068 -0.035 0.058 0.024",
        width: 0.05,
        thickness: 0.026,
        crossSection: "curved-shell",
        curvature: 0.10,
        depth: 0,
        segments: 10,
        radialSegments: 22,
        material: "stemSkin",
        parentSegment: hipSeg,
        attachment: { position: [0, 0, 0] },
      },
      {
        id: `${side}-shin-shell`,
        kind: "lathe",
        path: "M 0.046 -0.145 C 0.054 -0.095 0.058 -0.035 0.054 0.018",
        width: 0.05,
        thickness: 0.024,
        crossSection: "curved-shell",
        curvature: 0.10,
        depth: 0,
        segments: 10,
        radialSegments: 22,
        material: "stemSkin",
        parentSegment: kneeSeg,
        attachment: { position: [0, 0, 0] },
      },
      {
        id: `${side}-foot-sole`,
        kind: "sweep",
        path: "M -0.058 -0.042 Q 0.032 -0.042 0.136 -0.042",
        width: [0.102, 0.132, 0.110],
        thickness: 0.028,
        crossSection: "lenticular",
        curvature: 0.08,
        depth: 0,
        plane: "yz",
        segments: 12,
        material: "stemShade",
        parentSegment: ankleSeg,
        attachment: { position: [sign * 0.006, 0, 0] },
      },
      {
        id: `${side}-foot-dome`,
        kind: "sweep",
        path: "M -0.052 -0.008 C 0.022 0.020 0.092 -0.002 0.132 -0.036",
        width: [0.096, 0.126, 0.096],
        thickness: 0.040,
        crossSection: "lenticular",
        curvature: 0.26,
        depth: 0,
        plane: "yz",
        segments: 12,
        material: "stemSkin",
        parentSegment: ankleSeg,
        attachment: { position: [sign * 0.006, 0, 0] },
      },
    );
  }

  return defs;
}

export const EXPRESSIONS = Object.freeze(["neutral", "happy", "surprised", "angry", "hurt"]);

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

  // Heroic chibi-knight proportions (standing height ~1.40, feet grounded cleanly at y = 0.00)
  joints.pelvis.position.set(0, 0.36, 0);
  root.add(joints.pelvis);

  joints.torso.position.set(0, 0.04, 0);
  joints.pelvis.add(joints.torso);

  joints.neck.position.set(0, 0.28, 0);
  joints.torso.add(joints.neck);

  joints.head.position.set(0, 0.03, 0);
  joints.neck.add(joints.head);

  // Subtle backward-tilted cap anchor child on head so both eyes stay illuminated!
  const capAnchor = new THREE.Group();
  capAnchor.name = "capAnchor";
  capAnchor.position.set(0, CAP_LIFT_Y, 0);
  capAnchor.rotation.set(CAP_TILT_BACK_RAD, 0, 0);
  joints.head.add(capAnchor);

  // Left arm (+X) — wider heroic chibi shoulders
  joints.leftShoulder.position.set(0.225, 0.24, 0.01);
  joints.torso.add(joints.leftShoulder);
  joints.leftElbow.position.set(0, -0.155, 0);
  joints.leftShoulder.add(joints.leftElbow);
  joints.leftWrist.position.set(0, -0.142, 0);
  joints.leftElbow.add(joints.leftWrist);

  // Right arm (-X)
  joints.rightShoulder.position.set(-0.225, 0.24, 0.01);
  joints.torso.add(joints.rightShoulder);
  joints.rightElbow.position.set(0, -0.155, 0);
  joints.rightShoulder.add(joints.rightElbow);
  joints.rightWrist.position.set(0, -0.142, 0);
  joints.rightElbow.add(joints.rightWrist);

  // Left leg (+X): pelvis 0.36 - 0.01 - 0.16 - 0.14 = 0.05 -> sole bottom at y = 0.00!
  joints.leftHip.position.set(0.115, -0.01, 0);
  joints.pelvis.add(joints.leftHip);
  joints.leftKnee.position.set(0, -0.16, 0);
  joints.leftHip.add(joints.leftKnee);
  joints.leftAnkle.position.set(0, -0.14, 0);
  joints.leftKnee.add(joints.leftAnkle);

  // Right leg (-X)
  joints.rightHip.position.set(-0.115, -0.01, 0);
  joints.pelvis.add(joints.rightHip);
  joints.rightKnee.position.set(0, -0.16, 0);
  joints.rightHip.add(joints.rightKnee);
  joints.rightAnkle.position.set(0, -0.14, 0);
  joints.rightKnee.add(joints.rightAnkle);

  // All 13 standardized attachment sockets + gripR + shieldMount + forearm bracer sockets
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
  addSocket("face", joints.head, [0, 0.105, 0.20]);
  addSocket("back", joints.torso, [0, 0.16, -0.19]);
  addSocket("chest", joints.torso, [0, 0.13, 0]);
  addSocket("leftShoulder", joints.leftShoulder, [0.012, 0.015, 0]);
  addSocket("rightShoulder", joints.rightShoulder, [-0.012, 0.015, 0]);
  addSocket("leftHand", joints.leftWrist, [0.012, -0.044, 0.032]);

  // Exact Weapon Socket: Object3D "gripR" as child of RIGHT HAND joint at palm
  const gripR = new THREE.Object3D();
  gripR.name = "gripR";
  gripR.position.set(-0.005, -0.046, 0.032);
  gripR.rotation.set(0, 0, 0);
  gripR.userData = { socketName: "gripR" };
  joints.rightWrist.add(gripR);
  sockets.gripR = gripR;
  sockets.rightHand = gripR;

  // Exact Shield Socket: Object3D "shieldMount" as child of LEFT FOREARM joint, facing +Z, tilted 10 deg outward
  const shieldMount = new THREE.Object3D();
  shieldMount.name = "shieldMount";
  shieldMount.position.set(0.062, -0.072, 0.044);
  shieldMount.rotation.set(0, (Math.PI * 10) / 180, 0);
  shieldMount.userData = { socketName: "shieldMount", tiltDeg: 10 };
  joints.leftElbow.add(shieldMount);
  sockets.shieldMount = shieldMount;

  addSocket("leftForearm", joints.leftElbow, [0, -0.072, 0]);
  addSocket("rightForearm", joints.rightElbow, [0, -0.072, 0]);
  addSocket("waist", joints.pelvis, [0, 0.04, 0]);
  addSocket("leftHip", joints.pelvis, [0.16, 0.02, 0]);
  addSocket("rightHip", joints.pelvis, [-0.16, 0.02, 0]);
  addSocket("leftFoot", joints.leftAnkle, [0.006, 0, 0]);
  addSocket("rightFoot", joints.rightAnkle, [-0.006, 0, 0]);
  addSocket("leftThigh", joints.leftHip, [0, 0, 0]);
  addSocket("rightThigh", joints.rightHip, [0, 0, 0]);

  // Attach anatomical volumetric ribbon meshes
  const ribbonDefs = getAnatomicalRibbonDefs();
  const anatomicalMeshes = [];
  for (const def of ribbonDefs) {
    const targetParent =
      def.parentSegment === "capAnchor" ? capAnchor : (joints[def.parentSegment] || joints.root);
    const mesh = buildRibbonMesh(THREE, def, materialLibrary);
    targetParent.add(mesh);
    anatomicalMeshes.push(mesh);
  }

  // ---- Two Large Expressive Glossy Oval Brown Eyes (512px CanvasTexture, ONE round white highlight) ----
  const eyeGeo = new THREE.SphereGeometry(1, 24, 18);
  // Rotate sphere UVs so the front pole (+Z) maps cleanly to texture center (u=0.5, v=0.5)
  const eyeMat = materialLibrary.get("eyeGlossy");
  const eyes = {};
  for (const side of ["left", "right"]) {
    const sign = side === "left" ? 1 : -1;
    const eyeMesh = new THREE.Mesh(eyeGeo, eyeMat);
    eyeMesh.name = `eye_${side}`;
    // Scale into GIANT glossy oval chibi eye dome hugging the cheek surface!
    // Note: rotated -PI/2 around Y -> local X = world Z (depth), local Y = height, local Z = world X (width)
    eyeMesh.scale.set(0.024, 0.054, 0.040);
    eyeMesh.position.set(sign * EYE_OFFSET_X, EYE_OFFSET_Y, EYE_OFFSET_Z);
    // Rotate -PI/2 around Y so sphere UV center u=0.5 faces +Z forward, tangent to chubby cheek
    eyeMesh.rotation.set(0, -Math.PI * 0.5 + sign * 0.40, 0);
    eyeMesh.castShadow = false;
    eyeMesh.receiveShadow = false;
    joints.head.add(eyeMesh);
    anatomicalMeshes.push(eyeMesh);
    eyes[side] = eyeMesh;
  }

  // ---- 13 Ball Joint Covers (radius = 1.05x thicker connected limb) ----
  const jointCovers = {};
  const skinMat = materialLibrary.get("stemSkin");
  for (const [jointName, spec] of Object.entries(BALL_COVER_SPECS)) {
    const joint = joints[jointName];
    if (!joint) continue;
    const radius = spec.limbRadius * 1.05;
    const geo = new THREE.SphereGeometry(radius, 18, 14);
    const mesh = new THREE.Mesh(geo, skinMat);
    mesh.name = `ballCover_${jointName}`;
    mesh.position.set(spec.offset[0], spec.offset[1], spec.offset[2]);
    mesh.scale.set(spec.scale[0], spec.scale[1], spec.scale[2]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = { jointCover: true, jointName, radius, baseMaterialKey: "stemSkin" };
    joint.add(mesh);
    jointCovers[jointName] = { mesh, radius, baseMaterialKey: "stemSkin" };
    anatomicalMeshes.push(mesh);
  }

  function setJointCoverMaterial(jointName, materialKey) {
    const entry = jointCovers[jointName];
    if (!entry) return;
    entry.mesh.material = materialLibrary.get(materialKey || entry.baseMaterialKey);
  }

  function resetAllJointCovers() {
    for (const entry of Object.values(jointCovers)) {
      entry.mesh.material = materialLibrary.get(entry.baseMaterialKey);
    }
  }

  // ---- Rounded Mitts + Thumbs (SphereGeometry scaled (1, 0.9, 0.75), 0.07H wide + 0.03H thumb) ----
  const H = CHARACTER_HEIGHT;
  const mittMat = materialLibrary.get("mittSkin");
  const mittGeo = new THREE.SphereGeometry(0.035 * H, 20, 16);
  const thumbGeo = new THREE.SphereGeometry(0.015 * H, 14, 12);
  const hands = {};
  for (const side of ["left", "right"]) {
    const sign = side === "left" ? 1 : -1;
    const wrist = joints[`${side}Wrist`];

    const mitt = new THREE.Mesh(mittGeo, mittMat);
    mitt.name = `mitt_${side}`;
    mitt.scale.set(1, 0.9, 0.75);
    mitt.position.set(0, -0.044, 0.008);
    mitt.castShadow = true;
    mitt.receiveShadow = true;
    mitt.userData = { roundedMitt: true, side, width: 0.07 * H };
    wrist.add(mitt);
    anatomicalMeshes.push(mitt);

    const thumb = new THREE.Mesh(thumbGeo, mittMat);
    thumb.name = `thumb_${side}`;
    thumb.position.set(-sign * 0.034, -0.036, 0.030);
    thumb.castShadow = true;
    thumb.receiveShadow = true;
    thumb.userData = { roundedThumb: true, side, diameter: 0.03 * H };
    wrist.add(thumb);
    anatomicalMeshes.push(thumb);

    hands[side] = { mitt, thumb };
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
  }

  function getGeometryStats() {
    let ribbonCount = 0;
    let triangleCount = 0;
    root.traverse((obj) => {
      if (obj.isMesh && obj.geometry && obj.name !== "contactShadow") {
        ribbonCount++;
        const idx = obj.geometry.getIndex();
        const pos = obj.geometry.attributes?.position;
        if (idx) triangleCount += idx.count / 3;
        else if (pos) triangleCount += pos.count / 3;
      }
    });
    return { ribbonCount, triangleCount: Math.round(triangleCount) };
  }

  applyBodyConfig(options.bodyConfig || "standard");

  function setBaseCapVisible(visible) {
    const show = Boolean(visible);
    capAnchor.visible = show;
    for (const m of anatomicalMeshes) {
      if (typeof m.name === "string" && m.name.startsWith("cap-")) {
        m.visible = show;
      }
    }
  }

  // =========================================================================
  // Swappable facial expressions: neutral / happy / surprised / angry / hurt
  // Lightweight pre-built mouth + eye-stroke + brow meshes toggled by visibility
  // (zero per-frame allocations). Mouth glyphs use cached 512px expression
  // textures from ribbon-materials.js.
  // =========================================================================
  let currentEyeVariant = "espresso";
  let currentExpression = "neutral";
  const faceSmileMesh = anatomicalMeshes.find((m) => m.name === "face-smile") || null;
  const expressionRoot = new THREE.Group();
  expressionRoot.name = "facialExpressions";
  joints.head.add(expressionRoot);

  const cocoaMat = materialLibrary.get("browCocoa");
  const mouthMats = {};
  for (const ex of ["happy", "surprised", "angry", "hurt"]) {
    const tex = getExpressionTexture(THREE, ex);
    mouthMats[ex] = new THREE.MeshStandardMaterial({
      color: tex ? 0xffffff : 0x4a2c1c,
      map: tex || null,
      transparent: Boolean(tex),
      alphaTest: tex ? 0.35 : 0,
      depthWrite: true,
      roughness: 0.6,
      metalness: 0.0,
      emissive: tex ? 0x000000 : 0x4a2c1c,
      emissiveIntensity: 0.2,
    });
  }

  const MOUTH_Y = 0.0455;
  const MOUTH_Z = 0.2035;
  const mouthPlanes = {};
  const mouthSizes = { happy: [0.052, 0.044], surprised: [0.040, 0.044], angry: [0.044, 0.034], hurt: [0.052, 0.036] };
  for (const [ex, [w, h]] of Object.entries(mouthSizes)) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mouthMats[ex]);
    m.name = `expr_mouth_${ex}`;
    m.position.set(0, MOUTH_Y - (ex === "happy" ? 0.006 : 0), MOUTH_Z);
    m.visible = false;
    m.userData = { expressionPart: ex };
    expressionRoot.add(m);
    mouthPlanes[ex] = m;
  }

  function strokeTube(points, radius) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    return new THREE.TubeGeometry(curve, 14, radius, 6, false);
  }

  // Eye strokes sit just in front of the cheek at the eye positions.
  const eyeStrokes = { happy: [], hurt: [], angry: [] };
  const EYE_FRONT_Z = EYE_OFFSET_Z + 0.030;
  for (const side of ["left", "right"]) {
    const sign = side === "left" ? 1 : -1;
    const ex0 = sign * EYE_OFFSET_X;
    const ey0 = EYE_OFFSET_Y;
    // happy: joyful ^ ^ closed squint arc
    const happy = new THREE.Mesh(
      strokeTube([
        [ex0 - 0.036, ey0 - 0.014, EYE_FRONT_Z],
        [ex0 - 0.018, ey0 + 0.016, EYE_FRONT_Z + 0.004],
        [ex0, ey0 + 0.026, EYE_FRONT_Z + 0.005],
        [ex0 + 0.018, ey0 + 0.016, EYE_FRONT_Z + 0.004],
        [ex0 + 0.036, ey0 - 0.014, EYE_FRONT_Z],
      ], 0.0075),
      cocoaMat,
    );
    happy.name = `expr_eye_happy_${side}`;
    // hurt: tight > < wince (left eye '>', right eye '<')
    const dir = side === "left" ? 1 : -1;
    const hurt = new THREE.Mesh(
      strokeTube([
        [ex0 - dir * 0.026, ey0 + 0.030, EYE_FRONT_Z],
        [ex0 + dir * 0.022, ey0, EYE_FRONT_Z + 0.005],
        [ex0 - dir * 0.026, ey0 - 0.030, EYE_FRONT_Z],
      ], 0.007),
      cocoaMat,
    );
    hurt.name = `expr_eye_hurt_${side}`;
    // angry: fierce angled brow sloping down toward the nose
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.070, 0.013, 0.010), cocoaMat);
    brow.name = `expr_brow_angry_${side}`;
    brow.position.set(ex0, ey0 + 0.066, EYE_OFFSET_Z + 0.022);
    brow.rotation.z = sign * 0.42;
    for (const [k, m] of [["happy", happy], ["hurt", hurt], ["angry", brow]]) {
      m.visible = false;
      m.userData = { expressionPart: k };
      expressionRoot.add(m);
      eyeStrokes[k].push(m);
    }
  }

  const EYE_BASE_SCALE = [0.024, 0.054, 0.040];

  function applyExpression(name) {
    const ex = EXPRESSIONS.includes(name) ? name : "neutral";
    currentExpression = ex;
    if (faceSmileMesh) faceSmileMesh.visible = ex === "neutral";
    for (const [k, m] of Object.entries(mouthPlanes)) m.visible = k === ex;
    for (const [k, list] of Object.entries(eyeStrokes)) for (const m of list) m.visible = k === ex;
    const showGlossyEyes = ex !== "happy" && ex !== "hurt";
    for (const side of ["left", "right"]) {
      const e = eyes[side];
      if (!e) continue;
      e.visible = showGlossyEyes;
      const k = ex === "surprised" ? 1.16 : 1;
      const squash = ex === "angry" ? 0.86 : 1;
      e.scale.set(EYE_BASE_SCALE[0] * k, EYE_BASE_SCALE[1] * k * squash, EYE_BASE_SCALE[2] * k);
    }
    return ex;
  }

  function setExpression(name = "neutral") {
    return applyExpression(name);
  }

  function setEyeVariant(variant = "espresso") {
    currentEyeVariant = variant === "violet" ? "violet" : "espresso";
    const mat = materialLibrary.get(currentEyeVariant === "violet" ? "eyeViolet" : "eyeGlossy");
    if (eyes.left) eyes.left.material = mat;
    if (eyes.right) eyes.right.material = mat;
  }

  return {
    root,
    height: CHARACTER_HEIGHT,
    joints,
    capAnchor,
    eyes,
    sockets,
    gripR,
    shieldMount,
    jointCovers,
    hands,
    setJointCoverMaterial,
    resetAllJointCovers,
    setBaseCapVisible,
    setEyeVariant,
    setExpression,
    getExpression: () => currentExpression,
    getEyeVariant: () => currentEyeVariant,
    expressionRoot,
    anatomicalMeshes,
    applyBodyConfig,
    getBodyConfig: () => currentBodyConfig,
    getGeometryStats,
  };
}
