/**
 * Chibi Organic Mushroom Adventurer — Simplified, Solid, Fully Opaque
 * Procedural 3D Volumetric SVG-Ribbon Anatomy, 17-Joint Skeleton & 13 Sockets.
 *
 * Uses smooth closed 360° revolved SVG-Bezier ribbon shells (buildLatheRibbonStrip)
 * for seamless, plush, opaque mushroom anatomy (cap, cheeks, pear torso, chubby
 * limbs) paired with flush mathematically-seated cream cap spots, radiating
 * underside gills, a soft botanical neck veil, and an expressive cute face.
 *
 * Coordinate System:
 *   +Y = Up (feet planted cleanly at y = 0.00, cap crown at y ~ 1.40)
 *   +Z = Forward (character faces +Z)
 *   +X = Character Left, -X = Character Right
 */

import { buildRibbonMesh, sampleSvgPath2D } from "./ribbon-geometry.js";

export const BODY_CONFIGS = {
  standard: {
    id: "standard",
    label: "Standard",
    torsoScale: [1.0, 1.0, 1.0],
    headScale: [1.0, 1.0, 1.0],
    armScale: [1.0, 1.0, 1.0],
    legScale: [1.0, 1.0, 1.0],
    shoulderOffsetX: 0.22,
    hipOffsetX: 0.11,
  },
  heavy: {
    id: "heavy",
    label: "Chonky",
    torsoScale: [1.16, 0.98, 1.16],
    headScale: [1.1, 0.97, 1.1],
    armScale: [1.14, 0.98, 1.14],
    legScale: [1.14, 0.96, 1.14],
    shoulderOffsetX: 0.255,
    hipOffsetX: 0.128,
  },
  agile: {
    id: "agile",
    label: "Nimble",
    torsoScale: [0.9, 1.06, 0.92],
    headScale: [0.96, 1.04, 0.96],
    armScale: [0.9, 1.05, 0.9],
    legScale: [0.92, 1.06, 0.92],
    shoulderOffsetX: 0.198,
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

export const CHARACTER_HEIGHT = 1.38;

export const BALL_COVER_SPECS = {
  leftShoulder:  { limbRadius: 0.072, offset: [0, 0, 0],     scale: [1, 1, 1] },
  rightShoulder: { limbRadius: 0.072, offset: [0, 0, 0],     scale: [1, 1, 1] },
  leftElbow:     { limbRadius: 0.072, offset: [0, 0, 0],     scale: [1, 1, 1] },
  rightElbow:    { limbRadius: 0.072, offset: [0, 0, 0],     scale: [1, 1, 1] },
  leftWrist:     { limbRadius: 0.056, offset: [0, 0, 0],     scale: [1, 1, 1] },
  rightWrist:    { limbRadius: 0.056, offset: [0, 0, 0],     scale: [1, 1, 1] },
  leftHip:       { limbRadius: 0.088, offset: [0, 0, 0],     scale: [1, 1, 1] },
  rightHip:      { limbRadius: 0.088, offset: [0, 0, 0],     scale: [1, 1, 1] },
  leftKnee:      { limbRadius: 0.088, offset: [0, 0, 0],     scale: [1, 1, 1] },
  rightKnee:     { limbRadius: 0.088, offset: [0, 0, 0],     scale: [1, 1, 1] },
  leftAnkle:     { limbRadius: 0.072, offset: [0, 0, 0],     scale: [1, 1, 1] },
  rightAnkle:    { limbRadius: 0.072, offset: [0, 0, 0],     scale: [1, 1, 1] },
  neck:          { limbRadius: 0.155, offset: [0, 0.015, 0], scale: [1, 0.85, 0.96] },
};

// Bottom-to-top SVG Bezier profile of the plush oversized mushroom cap dome
const CAP_DOME_PATH = "M 0.48 0.22 C 0.57 0.20 0.60 0.28 0.57 0.37 C 0.51 0.58 0.26 0.76 0.008 0.76";
const CAP_DOME_THICKNESS = 0.036;
const CAP_SCALE_X = 1.02;
const CAP_SCALE_Z = 0.99;

/**
 * Evaluate exact outer surface point & outward normal on the cap dome at
 * normalized profile parameter t (0 = rolled brim, 1 = apex) and azimuth angle.
 */
function evalCapSurface(samples, t, angle) {
  const idx = Math.max(1, Math.min(samples.length - 2, Math.round(t * (samples.length - 1))));
  const p = samples[idx];
  const prev = samples[idx - 1];
  const next = samples[idx + 1];
  const dr = next.x - prev.x;
  const dy = next.y - prev.y;
  const len = Math.hypot(dr, dy) || 1;
  // Outward normal in (r, y) plane for bottom-to-top profile
  const nr = dy / len;
  const ny = -dr / len;

  // Seat spot base slightly (-0.006) inside the outer dome surface so it is 100% flush!
  const outerOffset = CAP_DOME_THICKNESS * 0.5 - 0.006;
  const rSurf = p.x + nr * outerOffset;
  const ySurf = p.y + ny * outerOffset;

  const sinA = Math.sin(angle);
  const cosA = Math.cos(angle);
  const x = sinA * rSurf * CAP_SCALE_X;
  const z = cosA * rSurf * CAP_SCALE_Z;
  const tilt = Math.atan2(nr, ny);
  return { x, y: ySurf, z, tilt };
}

/**
 * Data-driven anatomical ribbon descriptors for our Chibi Mushroom Adventurer.
 * Clean, solid, fully opaque volumetric 3D SVG-ribbon geometry.
 */
export function getAnatomicalRibbonDefs() {
  const defs = [];

  // =========================================================================
  // 1. OVERSIZED SMOOTH VELVETY MUSHROOM CAP (parentSegment: 'head')
  //    Continuous 360° revolved organic SVG-Bezier dome + flush cream spots
  //    + 20 warm honey-cream underside gill ribbons
  // =========================================================================
  defs.push(
    {
      id: "cap-dome-main",
      kind: "lathe",
      path: CAP_DOME_PATH,
      width: 0.08,
      thickness: CAP_DOME_THICKNESS,
      crossSection: "curved-shell",
      curvature: 0.15,
      depth: 0,
      segments: 20,
      radialSegments: 44,
      radiusScaleX: CAP_SCALE_X,
      radiusScaleZ: CAP_SCALE_Z,
      waveAmp: 0.011,
      waveFreq: 5,
      wavePhase: 0.4,
      material: "capPrimary",
      parentSegment: "head",
      attachment: { position: [0, 0, 0] },
    },
    // Soft plush rim lip ribbon adding subtle sculptural fullness along the cap edge
    {
      id: "cap-rim-contour",
      kind: "lathe",
      path: "M 0.52 0.215 Q 0.59 0.245 0.575 0.305",
      width: 0.05,
      thickness: 0.032,
      crossSection: "curved-shell",
      curvature: 0.15,
      depth: 0,
      segments: 6,
      radialSegments: 44,
      radiusScaleX: CAP_SCALE_X,
      radiusScaleZ: CAP_SCALE_Z,
      waveAmp: 0.011,
      waveFreq: 5,
      wavePhase: 0.4,
      material: "capSecondary",
      parentSegment: "head",
      attachment: { position: [0, 0, 0] },
    },
  );

  // 9 organic sculpted cream mushroom spots seated 100% flush on the exact cap normal
  const capSamples = sampleSvgPath2D(CAP_DOME_PATH, 40);
  const spotSpecs = [
    { angle: 0.34, t: 0.56, r: 0.068 },
    { angle: 1.15, t: 0.72, r: 0.056 },
    { angle: 1.94, t: 0.48, r: 0.072 },
    { angle: 2.68, t: 0.74, r: 0.052 },
    { angle: 3.38, t: 0.52, r: 0.070 },
    { angle: 4.18, t: 0.68, r: 0.060 },
    { angle: 4.96, t: 0.46, r: 0.066 },
    { angle: 5.64, t: 0.70, r: 0.055 },
    { angle: 0.86, t: 0.36, r: 0.048 },
  ];
  for (let i = 0; i < spotSpecs.length; i++) {
    const sp = spotSpecs[i];
    const surf = evalCapSurface(capSamples, sp.t, sp.angle);
    defs.push({
      id: `cap-spot-${i}`,
      kind: "lathe",
      path: `M ${sp.r.toFixed(3)} 0.000 Q ${(sp.r * 0.62).toFixed(3)} 0.016 0.004 0.019`,
      width: 0.04,
      thickness: 0.018,
      crossSection: "curved-shell",
      segments: 5,
      radialSegments: 20,
      material: "capSpot",
      parentSegment: "head",
      attachment: {
        position: [surf.x, surf.y, surf.z],
        order: "YXZ",
        rotation: [surf.tilt, sp.angle, 0],
      },
    });
  }

  // 20 warm honey-cream underside gill ribbons radiating cleanly under the cap
  for (let i = 0; i < 20; i++) {
    const angle = (i / 20) * Math.PI * 2;
    defs.push({
      id: `cap-gill-${i}`,
      kind: "sweep",
      path: "M 0.17 0.28 Q 0.35 0.30 0.51 0.235",
      width: [0.032, 0.042, 0.020],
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
  // 2. SMOOTH, SOLID, OPAQUE CREAM HEAD & ADORABLE EXPRESSIVE FACE (parent: 'head')
  // =========================================================================
  defs.push({
    id: "head-stem-shell",
    kind: "lathe",
    path: "M 0.155 -0.04 C 0.242 0.02 0.248 0.16 0.185 0.29",
    width: 0.08,
    thickness: 0.042,
    crossSection: "curved-shell",
    curvature: 0.12,
    depth: 0,
    segments: 14,
    radialSegments: 36,
    radiusScaleX: 1.04,
    radiusScaleZ: 1.0,
    material: "stemSkin",
    parentSegment: "head",
    attachment: { position: [0, 0, 0] },
  });

  // Expressive Cute Face sitting cleanly on the silky-smooth cream cheek surface
  for (const side of ["left", "right"]) {
    const s = side === "left" ? 1 : -1;
    defs.push(
      {
        id: `face-eye-${side}`,
        kind: "sweep",
        path: `M ${(s * 0.084).toFixed(3)} 0.086 Q ${(s * 0.082).toFixed(3)} 0.126 ${(s * 0.080).toFixed(3)} 0.164`,
        width: [0.024, 0.062, 0.024],
        thickness: 0.028,
        crossSection: "lenticular",
        curvature: 0.22,
        depth: 0.244,
        depthProfile: [-0.008, 0.012, -0.01],
        segments: 12,
        material: "eyeDark",
        parentSegment: "head",
        attachment: { position: [0, 0, 0] },
      },
      {
        id: `face-catchlight-main-${side}`,
        kind: "sweep",
        path: `M ${(s * 0.082 - 0.012).toFixed(3)} 0.132 L ${(s * 0.082 - 0.012).toFixed(3)} 0.152`,
        width: [0.010, 0.022, 0.010],
        thickness: 0.014,
        crossSection: "lenticular",
        curvature: 0.1,
        depth: 0.264,
        segments: 6,
        material: "eyeCatchlight",
        parentSegment: "head",
        attachment: { position: [0, 0, 0] },
      },
      {
        id: `face-catchlight-sub-${side}`,
        kind: "sweep",
        path: `M ${(s * 0.082 + 0.014).toFixed(3)} 0.100 L ${(s * 0.082 + 0.014).toFixed(3)} 0.111`,
        width: [0.006, 0.012, 0.006],
        thickness: 0.010,
        crossSection: "lenticular",
        curvature: 0.1,
        depth: 0.262,
        segments: 4,
        material: "eyeCatchlight",
        parentSegment: "head",
        attachment: { position: [0, 0, 0] },
      },
      {
        id: `face-blush-${side}`,
        kind: "sweep",
        path: `M ${(s * 0.115).toFixed(3)} 0.064 Q ${(s * 0.145).toFixed(3)} 0.062 ${(s * 0.175).toFixed(3)} 0.068`,
        width: [0.014, 0.032, 0.014],
        thickness: 0.014,
        crossSection: "lenticular",
        curvature: 0.18,
        depth: 0.230,
        depthProfile: [0.004, -0.006, -0.028],
        segments: 8,
        material: "cheekBlush",
        parentSegment: "head",
        attachment: { position: [0, 0, 0] },
      },
      {
        id: `face-brow-${side}`,
        kind: "sweep",
        path: `M ${(s * 0.056).toFixed(3)} 0.182 Q ${(s * 0.084).toFixed(3)} 0.194 ${(s * 0.112).toFixed(3)} 0.180`,
        width: [0.008, 0.014, 0.008],
        thickness: 0.012,
        crossSection: "beveled",
        curvature: 0.15,
        depth: 0.236,
        depthProfile: [0.004, 0.002, -0.014],
        segments: 8,
        material: "browCocoa",
        parentSegment: "head",
        attachment: { position: [0, 0, 0] },
      },
    );
  }

  defs.push({
    id: "face-smile",
    kind: "sweep",
    path: "M -0.034 0.066 Q 0 0.046 0.034 0.066",
    width: [0.008, 0.014, 0.008],
    thickness: 0.013,
    crossSection: "beveled",
    curvature: 0.12,
    depth: 0.252,
    depthProfile: [-0.006, 0.005, -0.006],
    segments: 10,
    material: "browCocoa",
    parentSegment: "head",
    attachment: { position: [0, 0, 0] },
  });

  // =========================================================================
  // 3. SOFT BOTANICAL NECK VEIL / ANNULUS COLLAR (parentSegment: 'neck')
  // =========================================================================
  defs.push({
    id: "neck-veil-collar",
    kind: "lathe",
    path: "M 0.215 -0.015 Q 0.205 0.030 0.155 0.055",
    width: 0.05,
    thickness: 0.024,
    crossSection: "curved-shell",
    curvature: 0.15,
    depth: 0,
    segments: 6,
    radialSegments: 36,
    radiusScaleX: 1.04,
    radiusScaleZ: 0.99,
    waveAmp: 0.012,
    waveFreq: 8,
    material: "stemSoft",
    parentSegment: "neck",
    attachment: { position: [0, 0, 0] },
  });

  // =========================================================================
  // 4. SMOOTH, SOLID, OPAQUE PEAR-SHAPED MUSHROOM-STEM TORSO & PELVIS
  //    Clean continuous 360° volumetric shells — zero vertical rib gaps!
  // =========================================================================
  defs.push(
    {
      id: "torso-stem-shell",
      kind: "lathe",
      path: "M 0.195 -0.04 C 0.270 0.04 0.258 0.20 0.175 0.34",
      width: 0.08,
      thickness: 0.045,
      crossSection: "curved-shell",
      curvature: 0.12,
      depth: 0,
      segments: 16,
      radialSegments: 36,
      radiusScaleX: 1.03,
      radiusScaleZ: 0.96,
      material: "stemSkin",
      parentSegment: "torso",
      attachment: { position: [0, 0, 0] },
    },
    {
      id: "pelvis-base-shell",
      kind: "lathe",
      path: "M 0.012 -0.062 C 0.160 -0.058 0.252 0.01 0.242 0.10",
      width: 0.08,
      thickness: 0.042,
      crossSection: "curved-shell",
      curvature: 0.12,
      depth: 0,
      segments: 12,
      radialSegments: 32,
      radiusScaleX: 1.02,
      radiusScaleZ: 0.95,
      material: "stemSkin",
      parentSegment: "pelvis",
      attachment: { position: [0, 0, 0] },
    },
  );

  // =========================================================================
  // 5-7. SMOOTH, SOLID, OPAQUE PLUMP CHIBI ARMS & CUTE MITTEN HANDS
  // =========================================================================
  for (const side of ["left", "right"]) {
    const sign = side === "left" ? 1 : -1;
    const shSeg = `${side}Shoulder`;
    const elSeg = `${side}Elbow`;
    const wrSeg = `${side}Wrist`;

    defs.push(
      // Smooth solid upper arm
      {
        id: `${side}-uarm-shell`,
        kind: "lathe",
        path: "M 0.054 -0.165 C 0.068 -0.10 0.072 -0.01 0.048 0.042",
        width: 0.06,
        thickness: 0.028,
        crossSection: "curved-shell",
        curvature: 0.12,
        depth: 0,
        segments: 10,
        radialSegments: 24,
        material: "stemSkin",
        parentSegment: shSeg,
        attachment: { position: [0, 0, 0] },
      },
      // Smooth solid forearm overlapping elbow cleanly
      {
        id: `${side}-farm-shell`,
        kind: "lathe",
        path: "M 0.046 -0.145 C 0.058 -0.095 0.064 -0.035 0.054 0.018",
        width: 0.06,
        thickness: 0.026,
        crossSection: "curved-shell",
        curvature: 0.12,
        depth: 0,
        segments: 10,
        radialSegments: 24,
        material: "stemSkin",
        parentSegment: elSeg,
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
  // 8-10. SMOOTH, SOLID, OPAQUE STURDY CHIBI LEGS & BIG ADORABLE FEET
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
        path: "M 0.068 -0.125 C 0.084 -0.085 0.088 -0.03 0.072 0.028",
        width: 0.06,
        thickness: 0.030,
        crossSection: "curved-shell",
        curvature: 0.12,
        depth: 0,
        segments: 10,
        radialSegments: 24,
        material: "stemSkin",
        parentSegment: hipSeg,
        attachment: { position: [0, 0, 0] },
      },
      {
        id: `${side}-shin-shell`,
        kind: "lathe",
        path: "M 0.058 -0.105 C 0.068 -0.075 0.074 -0.035 0.068 0.018",
        width: 0.06,
        thickness: 0.028,
        crossSection: "curved-shell",
        curvature: 0.12,
        depth: 0,
        segments: 10,
        radialSegments: 24,
        material: "stemSkin",
        parentSegment: kneeSeg,
        attachment: { position: [0, 0, 0] },
      },
      // Big adorable rounded mushroom-root chibi foot (sole planted at world y = 0.00)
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

  // Compact, adorable chibi proportions (total height ~1.40m, feet planted at y = 0.00)
  joints.pelvis.position.set(0, 0.28, 0);
  root.add(joints.pelvis);

  joints.torso.position.set(0, 0.04, 0);
  joints.pelvis.add(joints.torso);

  joints.neck.position.set(0, 0.30, 0);
  joints.torso.add(joints.neck);

  joints.head.position.set(0, 0.03, 0);
  joints.neck.add(joints.head);

  // Left chibi arm (+X)
  joints.leftShoulder.position.set(0.22, 0.24, 0.01);
  joints.torso.add(joints.leftShoulder);
  joints.leftElbow.position.set(0, -0.155, 0);
  joints.leftShoulder.add(joints.leftElbow);
  joints.leftWrist.position.set(0, -0.135, 0);
  joints.leftElbow.add(joints.leftWrist);

  // Right chibi arm (-X)
  joints.rightShoulder.position.set(-0.22, 0.24, 0.01);
  joints.torso.add(joints.rightShoulder);
  joints.rightElbow.position.set(0, -0.155, 0);
  joints.rightShoulder.add(joints.rightElbow);
  joints.rightWrist.position.set(0, -0.135, 0);
  joints.rightElbow.add(joints.rightWrist);

  // Left chibi leg (+X)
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
  addSocket("face", joints.head, [0, 0.12, 0.25]);
  addSocket("back", joints.torso, [0, 0.18, -0.24]);
  addSocket("chest", joints.torso, [0, 0.14, 0]);
  addSocket("leftShoulder", joints.leftShoulder, [0.02, 0.02, 0]);
  addSocket("rightShoulder", joints.rightShoulder, [-0.02, 0.02, 0]);
  addSocket("leftHand", joints.leftWrist, [0.015, -0.048, 0.034]);

  // Exact Weapon Socket: Object3D "gripR" as child of RIGHT HAND joint at palm (weapons mount at 0,0,0 identity!)
  const gripR = new THREE.Object3D();
  gripR.name = "gripR";
  gripR.position.set(-0.006, -0.048, 0.036);
  gripR.rotation.set(0, 0, 0);
  gripR.userData = { socketName: "gripR" };
  joints.rightWrist.add(gripR);
  sockets.gripR = gripR;
  sockets.rightHand = gripR;

  // Exact Shield Socket: Object3D "shieldMount" as child of LEFT FOREARM joint, centered on forearm,
  // facing forward (+Z), tilted 10 deg outward
  const shieldMount = new THREE.Object3D();
  shieldMount.name = "shieldMount";
  shieldMount.position.set(0.072, -0.072, 0.048);
  shieldMount.rotation.set(0, (Math.PI * 10) / 180, 0);
  shieldMount.userData = { socketName: "shieldMount", tiltDeg: 10 };
  joints.leftElbow.add(shieldMount);
  sockets.shieldMount = shieldMount;
  addSocket("leftForearm", joints.leftElbow, [0, -0.072, 0]);
  addSocket("rightForearm", joints.rightElbow, [0, -0.072, 0]);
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

  // ---- 13 Ball Joint Covers (radius = 1.05x thicker connected limb, parented directly to joint) ----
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
    for (const [name, entry] of Object.entries(jointCovers)) {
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
    mitt.position.set(0, -0.048, 0.010);
    mitt.castShadow = true;
    mitt.receiveShadow = true;
    mitt.userData = { roundedMitt: true, side, width: 0.07 * H };
    wrist.add(mitt);
    anatomicalMeshes.push(mitt);

    const thumb = new THREE.Mesh(thumbGeo, mittMat);
    thumb.name = `thumb_${side}`;
    thumb.position.set(-sign * 0.036, -0.038, 0.032);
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
    height: CHARACTER_HEIGHT,
    joints,
    sockets,
    gripR,
    shieldMount,
    jointCovers,
    hands,
    setJointCoverMaterial,
    resetAllJointCovers,
    anatomicalMeshes,
    applyBodyConfig,
    getBodyConfig: () => currentBodyConfig,
    getGeometryStats,
  };
}
