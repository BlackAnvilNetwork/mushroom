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

// Named Tunable Skeleton & Silhouette Constants
export const CHARACTER_HEIGHT = 1.40;
const CAP_TILT_BACK_RAD = -0.115;         // ~6.6 deg backward tilt so both eyes stay clearly illuminated
const CAP_LIFT_Y = 0.028;                 // lifted slightly to clear the face cleanly
const CAP_DOME_PATH = "M 0.43 0.21 C 0.52 0.20 0.53 0.27 0.49 0.36 C 0.40 0.56 0.20 0.72 0.012 0.73";
const CAP_DOME_THICKNESS = 0.032;
const CAP_SCALE_X = 1.03;
const CAP_SCALE_Z = 0.99;
const CAP_GILL_COUNT = 36;
const EYE_OFFSET_X = 0.074;
const EYE_OFFSET_Y = 0.122;
const EYE_OFFSET_Z = 0.158;

export const BODY_CONFIGS = {
  standard: {
    id: "standard",
    label: "Standard",
    torsoScale: [1.0, 1.0, 1.0],
    headScale: [1.0, 1.0, 1.0],
    armScale: [1.0, 1.0, 1.0],
    legScale: [1.0, 1.0, 1.0],
    shoulderOffsetX: 0.195,
    hipOffsetX: 0.092,
  },
  heavy: {
    id: "heavy",
    label: "Chonky",
    torsoScale: [1.12, 0.98, 1.12],
    headScale: [1.06, 0.98, 1.06],
    armScale: [1.10, 0.98, 1.10],
    legScale: [1.10, 0.98, 1.10],
    shoulderOffsetX: 0.218,
    hipOffsetX: 0.104,
  },
  agile: {
    id: "agile",
    label: "Nimble",
    torsoScale: [0.92, 1.04, 0.94],
    headScale: [0.96, 1.03, 0.96],
    armScale: [0.92, 1.04, 0.92],
    legScale: [0.94, 1.04, 0.94],
    shoulderOffsetX: 0.180,
    hipOffsetX: 0.084,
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
    {
      id: "cap-rim-contour",
      kind: "lathe",
      path: "M 0.455 0.205 Q 0.530 0.232 0.515 0.285",
      width: 0.05,
      thickness: 0.028,
      crossSection: "curved-shell",
      curvature: 0.14,
      depth: 0,
      segments: 6,
      radialSegments: 48,
      radiusScaleX: CAP_SCALE_X,
      radiusScaleZ: CAP_SCALE_Z,
      waveAmp: 0.010,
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
      path: "M 0.010 0.252 Q 0.240 0.318 0.458 0.228",
      width: 0.04,
      thickness: 0.018,
      crossSection: "curved-shell",
      segments: 10,
      radialSegments: 36,
      radiusScaleX: CAP_SCALE_X,
      radiusScaleZ: CAP_SCALE_Z,
      material: "gillGroove",
      parentSegment: "capAnchor",
      attachment: { position: [0, 0, 0] },
    },
    {
      id: "cap-gill-crown-seal",
      kind: "lathe",
      path: "M 0.125 0.195 L 0.150 0.258",
      width: 0.04,
      thickness: 0.022,
      crossSection: "curved-shell",
      segments: 5,
      radialSegments: 32,
      radiusScaleX: CAP_SCALE_X,
      radiusScaleZ: CAP_SCALE_Z,
      material: "gillGroove",
      parentSegment: "capAnchor",
      attachment: { position: [0, 0, 0] },
    },
  );

  // 10 varied-size organic warm cream spots seated 100% flush on the cap dome
  const capSamples = sampleSvgPath2D(CAP_DOME_PATH, 40);
  const spotSpecs = [
    { angle: 0.28, t: 0.62, r: 0.072 },
    { angle: -0.45, t: 0.46, r: 0.058 },
    { angle: 1.05, t: 0.42, r: 0.062 },
    { angle: 1.78, t: 0.66, r: 0.056 },
    { angle: 2.52, t: 0.44, r: 0.068 },
    { angle: 3.24, t: 0.64, r: 0.062 },
    { angle: 3.98, t: 0.46, r: 0.060 },
    { angle: 4.76, t: 0.68, r: 0.054 },
    { angle: 5.42, t: 0.42, r: 0.064 },
    { angle: 0.88, t: 0.78, r: 0.044 },
  ];
  for (let i = 0; i < spotSpecs.length; i++) {
    const sp = spotSpecs[i];
    const surf = evalCapSurface(capSamples, sp.t, sp.angle);
    defs.push({
      id: `cap-spot-${i}`,
      kind: "lathe",
      path: `M ${sp.r.toFixed(3)} 0.000 Q ${(sp.r * 0.62).toFixed(3)} 0.014 0.004 0.016`,
      width: 0.04,
      thickness: 0.014,
      crossSection: "curved-shell",
      segments: 5,
      radialSegments: 20,
      material: "capSpot",
      parentSegment: "capAnchor",
      attachment: {
        position: [surf.x, surf.y, surf.z],
        order: "YXZ",
        rotation: [surf.tilt, sp.angle, 0],
      },
    });
  }

  // 36 sculpted warm-beige radial underside gills arching from head top out to the cap lip
  for (let i = 0; i < CAP_GILL_COUNT; i++) {
    const angle = (i / CAP_GILL_COUNT) * Math.PI * 2;
    defs.push({
      id: `cap-gill-${i}`,
      kind: "sweep",
      path: "M 0.125 0.236 Q 0.305 0.286 0.462 0.214",
      width: [0.016, 0.022, 0.014],
      thickness: 0.024,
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
  // 2. SMOOTH WARM IVORY CHIBI HEAD & SUBTLE CUTE MOUTH (parent: 'head')
  //    (2 large glossy 512px oval brown eyes are built as clean SphereGeometry domes below)
  // =========================================================================
  defs.push(
    {
      id: "head-stem-shell",
      kind: "lathe",
      path: "M 0.115 -0.02 C 0.175 0.02 0.180 0.16 0.145 0.27",
      width: 0.06,
      thickness: 0.036,
      crossSection: "curved-shell",
      curvature: 0.12,
      depth: 0,
      segments: 14,
      radialSegments: 36,
      radiusScaleX: 1.05,
      radiusScaleZ: 0.98,
      material: "stemSkin",
      parentSegment: "head",
      attachment: { position: [0, 0, 0] },
    },
    {
      id: "face-smile",
      kind: "sweep",
      path: "M -0.018 0.056 Q 0 0.048 0.018 0.056",
      width: [0.004, 0.007, 0.004],
      thickness: 0.008,
      crossSection: "beveled",
      curvature: 0.08,
      depth: 0.182,
      depthProfile: [-0.003, 0.003, -0.003],
      segments: 8,
      material: "browCocoa",
      parentSegment: "head",
      attachment: { position: [0, 0, 0] },
    },
  );

  // =========================================================================
  // 3. CLEAN NECK & TAPERED HEROIC CHIBI TORSO & PELVIS (NO FAT BARREL!)
  // =========================================================================
  defs.push(
    {
      id: "neck-stem-core",
      kind: "lathe",
      path: "M 0.118 -0.02 Q 0.122 0.015 0.112 0.045",
      width: 0.04,
      thickness: 0.020,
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
      path: "M 0.132 -0.02 C 0.136 0.06 0.172 0.18 0.156 0.29",
      width: 0.06,
      thickness: 0.036,
      crossSection: "curved-shell",
      curvature: 0.10,
      depth: 0,
      segments: 14,
      radialSegments: 32,
      radiusScaleX: 1.06,
      radiusScaleZ: 0.90,
      material: "stemSkin",
      parentSegment: "torso",
      attachment: { position: [0, 0, 0] },
    },
    {
      id: "pelvis-base-shell",
      kind: "lathe",
      path: "M 0.012 -0.055 C 0.110 -0.050 0.148 -0.005 0.142 0.065",
      width: 0.05,
      thickness: 0.032,
      crossSection: "curved-shell",
      curvature: 0.10,
      depth: 0,
      segments: 8,
      radialSegments: 28,
      radiusScaleX: 1.05,
      radiusScaleZ: 0.92,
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
        path: "M -0.055 -0.042 Q 0.028 -0.042 0.128 -0.042",
        width: [0.088, 0.114, 0.094],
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
        path: "M -0.048 -0.010 C 0.02 0.016 0.085 -0.004 0.125 -0.036",
        width: [0.082, 0.108, 0.080],
        thickness: 0.036,
        crossSection: "lenticular",
        curvature: 0.24,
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

  // Left arm (+X)
  joints.leftShoulder.position.set(0.195, 0.24, 0.01);
  joints.torso.add(joints.leftShoulder);
  joints.leftElbow.position.set(0, -0.155, 0);
  joints.leftShoulder.add(joints.leftElbow);
  joints.leftWrist.position.set(0, -0.142, 0);
  joints.leftElbow.add(joints.leftWrist);

  // Right arm (-X)
  joints.rightShoulder.position.set(-0.195, 0.24, 0.01);
  joints.torso.add(joints.rightShoulder);
  joints.rightElbow.position.set(0, -0.155, 0);
  joints.rightShoulder.add(joints.rightElbow);
  joints.rightWrist.position.set(0, -0.142, 0);
  joints.rightElbow.add(joints.rightWrist);

  // Left leg (+X): pelvis 0.36 - 0.01 - 0.16 - 0.14 = 0.05 -> sole bottom at y = 0.00!
  joints.leftHip.position.set(0.092, -0.01, 0);
  joints.pelvis.add(joints.leftHip);
  joints.leftKnee.position.set(0, -0.16, 0);
  joints.leftHip.add(joints.leftKnee);
  joints.leftAnkle.position.set(0, -0.14, 0);
  joints.leftKnee.add(joints.leftAnkle);

  // Right leg (-X)
  joints.rightHip.position.set(-0.092, -0.01, 0);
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
  addSocket("face", joints.head, [0, 0.12, 0.18]);
  addSocket("back", joints.torso, [0, 0.16, -0.17]);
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
    // Scale into large adorable oval eye dome matching Concept Art 1/2/3
    eyeMesh.scale.set(0.044, 0.056, 0.024);
    eyeMesh.position.set(sign * EYE_OFFSET_X, EYE_OFFSET_Y, EYE_OFFSET_Z);
    // Rotate -PI/2 around Y so sphere UV center u=0.5 faces +Z forward!
    eyeMesh.rotation.set(0, -Math.PI * 0.5 + sign * 0.22, 0);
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

  function setEyeVariant(variant = "espresso") {
    const matKey = variant === "violet" ? "eyeViolet" : "eyeGlossy";
    const mat = materialLibrary.get(matKey);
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
    anatomicalMeshes,
    applyBodyConfig,
    getBodyConfig: () => currentBodyConfig,
    getGeometryStats,
  };
}
