/**
 * Consistent Anatomical Mushroom Character Model, Hierarchical Joint Skeleton,
 * and All 13 Standardized Equipment Attachment Sockets.
 *
 * Every anatomical segment is constructed from volumetric 3D SVG-path ribbon
 * BufferGeometry (no primitive spheres/boxes/cylinders, no flat 2D cutouts).
 *
 * Coordinate System:
 *   +Y = Up (feet planted at y = 0.00, crown at y ~ 1.96)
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
    shoulderOffsetX: 0.255,
    hipOffsetX: 0.125,
  },
  heavy: {
    id: "heavy",
    label: "Heavy",
    torsoScale: [1.2, 1.02, 1.18],
    headScale: [1.08, 0.96, 1.08],
    armScale: [1.18, 1.0, 1.18],
    legScale: [1.16, 0.96, 1.16],
    shoulderOffsetX: 0.305,
    hipOffsetX: 0.145,
  },
  agile: {
    id: "agile",
    label: "Agile",
    torsoScale: [0.88, 1.06, 0.9],
    headScale: [0.95, 1.04, 0.95],
    armScale: [0.88, 1.06, 0.88],
    legScale: [0.9, 1.06, 0.9],
    shoulderOffsetX: 0.225,
    hipOffsetX: 0.112,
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
 * Data-driven anatomical ribbon descriptors grouped by parent segment.
 * Every descriptor specifies an SVG path, width, thickness, crossSection,
 * curvature, depth, material, attachment, and parentSegment.
 */
export function getAnatomicalRibbonDefs() {
  const defs = [];

  // =========================================================================
  // 1. MUSHROOM CAP & HEAD (parentSegment: 'head')
  //    8 overlapping sculptural dome ribbon tiers + 12 radial 3D gill ribbons
  //    + organic cream cap-spot contour ribbons + sculpted face stem ribbons
  // =========================================================================
  const capTiers = [
    { id: "cap-brim-1", path: "M 0.40 0.16 Q 0.43 0.19 0.40 0.23", thickness: 0.032, material: "capPrimary", waveAmp: 0.014, waveFreq: 5, wavePhase: 0.2 },
    { id: "cap-tier-2", path: "M 0.39 0.21 Q 0.40 0.25 0.36 0.29", thickness: 0.030, material: "capSecondary", waveAmp: 0.010, waveFreq: 5, wavePhase: 0.8 },
    { id: "cap-tier-3", path: "M 0.36 0.27 Q 0.35 0.32 0.31 0.35", thickness: 0.029, material: "capPrimary", waveAmp: 0.007, waveFreq: 4, wavePhase: 1.4 },
    { id: "cap-tier-4", path: "M 0.31 0.33 Q 0.29 0.37 0.25 0.41", thickness: 0.028, material: "capSecondary", waveAmp: 0.005, waveFreq: 4, wavePhase: 2.1 },
    { id: "cap-tier-5", path: "M 0.25 0.39 Q 0.22 0.43 0.18 0.46", thickness: 0.026, material: "capPrimary", waveAmp: 0.003, waveFreq: 3, wavePhase: 0.5 },
    { id: "cap-tier-6", path: "M 0.18 0.44 Q 0.15 0.48 0.11 0.50", thickness: 0.025, material: "capSecondary", waveAmp: 0, waveFreq: 0, wavePhase: 0 },
    { id: "cap-crown-7", path: "M 0.11 0.48 Q 0.07 0.52 0.025 0.53", thickness: 0.024, material: "capPrimary", waveAmp: 0, waveFreq: 0, wavePhase: 0 },
  ];
  for (const tier of capTiers) {
    defs.push({
      id: tier.id,
      kind: "lathe",
      path: tier.path,
      width: 0.06,
      thickness: tier.thickness,
      crossSection: "curved-shell",
      curvature: 0.25,
      depth: 0,
      segments: 6,
      radialSegments: 32,
      waveAmp: tier.waveAmp,
      waveFreq: tier.waveFreq,
      wavePhase: tier.wavePhase,
      material: tier.material,
      parentSegment: "head",
      attachment: { position: [0, 0, 0] },
    });
  }

  // Sculptural meridian crest ribbons sweeping over the mushroom dome
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2 + 0.25;
    defs.push({
      id: `cap-meridian-${i}`,
      kind: "sweep",
      path: "M 0.39 0.18 C 0.37 0.32 0.24 0.47 0.05 0.52",
      width: [0.048, 0.055, 0.028],
      thickness: 0.018,
      crossSection: "lenticular",
      curvature: 0.18,
      depth: 0,
      segments: 14,
      material: i % 2 === 0 ? "capSpot" : "capPrimary",
      parentSegment: "head",
      attachment: { position: [0, 0.005, 0], rotation: [0, angle, 0] },
    });
  }

  // 12 radial 3D volumetric gill ribbons underneath the mushroom cap brim
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2;
    defs.push({
      id: `cap-gill-${i}`,
      kind: "sweep",
      path: "M 0.13 0.15 Q 0.26 0.14 0.38 0.17",
      width: [0.026, 0.036, 0.02],
      thickness: 0.012,
      crossSection: "beveled",
      curvature: 0.1,
      depth: 0,
      segments: 8,
      material: "capGill",
      parentSegment: "head",
      attachment: { position: [0, 0, 0], rotation: [0, angle, 0] },
    });
  }

  // Sculpted head / face stem contour ribbons (volumetric layered rings + jaw)
  const headRings = [
    { id: "head-jaw-ring", path: "M 0.115 0.00 Q 0.135 0.035 0.142 0.07", thickness: 0.024, material: "stemShade" },
    { id: "head-cheek-ring", path: "M 0.142 0.065 Q 0.152 0.105 0.145 0.14", thickness: 0.026, material: "stemSkin" },
    { id: "head-brow-ring", path: "M 0.144 0.13 Q 0.148 0.16 0.138 0.18", thickness: 0.024, material: "stemSkin" },
  ];
  for (const r of headRings) {
    defs.push({
      id: r.id,
      kind: "lathe",
      path: r.path,
      width: 0.05,
      thickness: r.thickness,
      crossSection: "curved-shell",
      curvature: 0.15,
      depth: 0,
      segments: 5,
      radialSegments: 24,
      radiusScaleX: 0.96,
      radiusScaleZ: 1.04,
      material: r.material,
      parentSegment: "head",
      attachment: { position: [0, 0, 0] },
    });
  }

  // =========================================================================
  // 2. FACE (parentSegment: 'head') — Sculpted 3D ribbon brow, eyes & cheek bands
  // =========================================================================
  defs.push(
    {
      id: "face-brow-ridge",
      kind: "sweep",
      path: "M -0.095 0.128 Q 0 0.145 0.095 0.128",
      width: [0.018, 0.026, 0.018],
      thickness: 0.018,
      crossSection: "beveled",
      curvature: 0.2,
      depth: 0.168,
      depthProfile: [-0.028, 0.008, -0.028],
      segments: 12,
      material: "browDark",
      parentSegment: "head",
      attachment: { position: [0, 0, 0] },
    },
    {
      id: "face-eye-left",
      kind: "sweep",
      path: "M 0.024 0.092 Q 0.054 0.108 0.084 0.094",
      width: [0.018, 0.032, 0.018],
      thickness: 0.018,
      crossSection: "lenticular",
      curvature: 0.15,
      depth: 0.172,
      depthProfile: [0.002, 0.008, -0.012],
      segments: 10,
      material: "eyeGlow",
      parentSegment: "head",
      attachment: { position: [0, 0, 0] },
    },
    {
      id: "face-eye-right",
      kind: "sweep",
      path: "M -0.084 0.094 Q -0.054 0.108 -0.024 0.092",
      width: [0.018, 0.032, 0.018],
      thickness: 0.018,
      crossSection: "lenticular",
      curvature: 0.15,
      depth: 0.172,
      depthProfile: [-0.012, 0.008, 0.002],
      segments: 10,
      material: "eyeGlow",
      parentSegment: "head",
      attachment: { position: [0, 0, 0] },
    },
    {
      id: "face-cheek-guard",
      kind: "sweep",
      path: "M -0.082 0.055 Q 0 0.042 0.082 0.055",
      width: [0.016, 0.022, 0.016],
      thickness: 0.016,
      crossSection: "beveled",
      curvature: 0.15,
      depth: 0.162,
      depthProfile: [-0.024, 0.006, -0.024],
      segments: 10,
      material: "stemShade",
      parentSegment: "head",
      attachment: { position: [0, 0, 0] },
    },
  );

  // =========================================================================
  // 3. NECK (parentSegment: 'neck') — Sculptural collared ribbon bands
  // =========================================================================
  defs.push(
    {
      id: "neck-collar-lower",
      kind: "lathe",
      path: "M 0.105 0.00 Q 0.092 0.03 0.088 0.055",
      width: 0.04,
      thickness: 0.022,
      crossSection: "curved-shell",
      curvature: 0.1,
      depth: 0,
      segments: 4,
      radialSegments: 20,
      material: "darkCore",
      parentSegment: "neck",
      attachment: { position: [0, 0, 0] },
    },
    {
      id: "neck-collar-upper",
      kind: "lathe",
      path: "M 0.090 0.045 Q 0.095 0.068 0.106 0.085",
      width: 0.04,
      thickness: 0.020,
      crossSection: "curved-shell",
      curvature: 0.1,
      depth: 0,
      segments: 4,
      radialSegments: 20,
      material: "stemShade",
      parentSegment: "neck",
      attachment: { position: [0, 0, 0] },
    },
  );

  // =========================================================================
  // 4. TORSO & PELVIS (parentSegment: 'torso' & 'pelvis')
  //    Interlocking sculptural V-taper ribcage/abdomen/pelvis ribbon bands
  //    plus sternum & spine vertical structural ribbons
  // =========================================================================
  defs.push(
    {
      id: "pelvis-hip-band",
      kind: "lathe",
      path: "M 0.155 -0.05 Q 0.175 0.01 0.152 0.075",
      width: 0.06,
      thickness: 0.026,
      crossSection: "curved-shell",
      curvature: 0.2,
      depth: 0,
      segments: 5,
      radialSegments: 26,
      radiusScaleX: 1.06,
      radiusScaleZ: 0.84,
      material: "darkCore",
      parentSegment: "pelvis",
      attachment: { position: [0, 0, 0] },
    },
    {
      id: "pelvis-belt-ribbon",
      kind: "lathe",
      path: "M 0.156 0.045 Q 0.165 0.068 0.152 0.09",
      width: 0.04,
      thickness: 0.022,
      crossSection: "beveled",
      curvature: 0.1,
      depth: 0,
      segments: 4,
      radialSegments: 24,
      radiusScaleX: 1.05,
      radiusScaleZ: 0.86,
      material: "stemShade",
      parentSegment: "pelvis",
      attachment: { position: [0, 0, 0] },
    },
  );

  const torsoBands = [
    { id: "torso-abs-1", path: "M 0.138 0.00 Q 0.148 0.05 0.155 0.10", thickness: 0.025, material: "stemShade", rx: 1.04, rz: 0.80 },
    { id: "torso-ribs-2", path: "M 0.152 0.09 Q 0.174 0.145 0.184 0.20", thickness: 0.027, material: "stemSkin", rx: 1.08, rz: 0.82 },
    { id: "torso-chest-3", path: "M 0.180 0.19 Q 0.205 0.255 0.202 0.31", thickness: 0.029, material: "stemSkin", rx: 1.12, rz: 0.84 },
    { id: "torso-clavicle-4", path: "M 0.198 0.30 Q 0.182 0.365 0.132 0.415", thickness: 0.028, material: "darkCore", rx: 1.12, rz: 0.82 },
  ];
  for (const b of torsoBands) {
    defs.push({
      id: b.id,
      kind: "lathe",
      path: b.path,
      width: 0.06,
      thickness: b.thickness,
      crossSection: "curved-shell",
      curvature: 0.2,
      depth: 0,
      segments: 5,
      radialSegments: 26,
      radiusScaleX: b.rx,
      radiusScaleZ: b.rz,
      material: b.material,
      parentSegment: "torso",
      attachment: { position: [0, 0, 0] },
    });
  }

  // Sternum & spine structural ribbons wrapping the torso front and back
  defs.push(
    {
      id: "torso-sternum-ribbon",
      kind: "sweep",
      path: "M 0 0.02 C 0 0.14 0 0.28 0 0.41",
      width: [0.055, 0.082, 0.062],
      thickness: 0.022,
      crossSection: "beveled",
      curvature: 0.22,
      depth: 0.158,
      depthProfile: [-0.025, 0.022, -0.015],
      segments: 14,
      material: "capPrimary",
      parentSegment: "torso",
      attachment: { position: [0, 0, 0] },
    },
    {
      id: "torso-spine-ribbon",
      kind: "sweep",
      path: "M 0 0.02 C 0 0.14 0 0.28 0 0.41",
      width: [0.05, 0.072, 0.058],
      thickness: 0.022,
      crossSection: "beveled",
      curvature: -0.22,
      depth: -0.152,
      depthProfile: [0.02, -0.02, 0.018],
      segments: 14,
      material: "darkCore",
      parentSegment: "torso",
      attachment: { position: [0, 0, 0] },
    },
  );

  // =========================================================================
  // 5-7. ARMS: UPPER ARMS, FOREARMS, HANDS (Left & Right)
  //      Built from stacked volumetric curved limb ribbons + sculptural wraps
  // =========================================================================
  for (const side of ["left", "right"]) {
    const sign = side === "left" ? 1 : -1;
    const shSeg = `${side}Shoulder`;
    const elSeg = `${side}Elbow`;
    const wrSeg = `${side}Wrist`;

    // Upper arm (parent: leftShoulder / rightShoulder, spans y = 0.04 down to -0.25)
    defs.push(
      {
        id: `${side}-deltoid-cap`,
        kind: "lathe",
        path: "M 0.072 0.03 Q 0.088 -0.01 0.068 -0.07",
        width: 0.05,
        thickness: 0.022,
        crossSection: "curved-shell",
        curvature: 0.2,
        depth: 0,
        segments: 5,
        radialSegments: 20,
        material: "capPrimary",
        parentSegment: shSeg,
        attachment: { position: [sign * 0.01, 0, 0] },
      },
      {
        id: `${side}-bicep-band-1`,
        kind: "lathe",
        path: "M 0.066 -0.06 Q 0.072 -0.115 0.058 -0.165",
        width: 0.05,
        thickness: 0.020,
        crossSection: "curved-shell",
        curvature: 0.15,
        depth: 0,
        segments: 5,
        radialSegments: 18,
        material: "stemSkin",
        parentSegment: shSeg,
        attachment: { position: [0, 0, 0] },
      },
      {
        id: `${side}-bicep-band-2`,
        kind: "lathe",
        path: "M 0.058 -0.155 Q 0.056 -0.20 0.050 -0.245",
        width: 0.05,
        thickness: 0.019,
        crossSection: "curved-shell",
        curvature: 0.15,
        depth: 0,
        segments: 5,
        radialSegments: 18,
        material: "darkCore",
        parentSegment: shSeg,
        attachment: { position: [0, 0, 0] },
      },
      {
        id: `${side}-upper-arm-strip`,
        kind: "sweep",
        path: "M 0 0.02 Q 0.02 -0.11 0 -0.24",
        width: [0.042, 0.052, 0.036],
        thickness: 0.016,
        crossSection: "lenticular",
        curvature: 0.18,
        depth: 0,
        segments: 12,
        material: "stemShade",
        parentSegment: shSeg,
        attachment: { position: [sign * 0.058, 0, 0], rotation: [0, sign * Math.PI * 0.5, 0] },
      },
    );

    // Forearm (parent: leftElbow / rightElbow, spans y = 0.01 down to -0.23)
    defs.push(
      {
        id: `${side}-forearm-band-1`,
        kind: "lathe",
        path: "M 0.054 0.00 Q 0.062 -0.055 0.052 -0.115",
        width: 0.05,
        thickness: 0.019,
        crossSection: "curved-shell",
        curvature: 0.15,
        depth: 0,
        segments: 5,
        radialSegments: 18,
        material: "stemSkin",
        parentSegment: elSeg,
        attachment: { position: [0, 0, 0] },
      },
      {
        id: `${side}-forearm-band-2`,
        kind: "lathe",
        path: "M 0.052 -0.105 Q 0.050 -0.165 0.040 -0.225",
        width: 0.05,
        thickness: 0.018,
        crossSection: "beveled",
        curvature: 0.15,
        depth: 0,
        segments: 5,
        radialSegments: 18,
        material: "stemShade",
        parentSegment: elSeg,
        attachment: { position: [0, 0, 0] },
      },
      {
        id: `${side}-forearm-crest`,
        kind: "sweep",
        path: "M 0 -0.01 Q 0.015 -0.11 0 -0.22",
        width: [0.036, 0.044, 0.03],
        thickness: 0.014,
        crossSection: "beveled",
        curvature: 0.15,
        depth: 0,
        segments: 10,
        material: "darkCore",
        parentSegment: elSeg,
        attachment: { position: [sign * 0.048, 0, 0], rotation: [0, sign * Math.PI * 0.5, 0] },
      },
    );

    // Hand (parent: leftWrist / rightWrist, spans y = 0.0 down to -0.095)
    defs.push(
      {
        id: `${side}-hand-palm`,
        kind: "sweep",
        path: "M 0 0.00 Q 0 -0.045 0 -0.085",
        width: [0.068, 0.076, 0.058],
        thickness: 0.038,
        crossSection: "beveled",
        curvature: 0.18,
        depth: 0.01,
        depthProfile: [0, 0.012, 0.025],
        segments: 8,
        material: "stemSkin",
        parentSegment: wrSeg,
        attachment: { position: [0, 0, 0] },
      },
      {
        id: `${side}-hand-knuckle-wrap`,
        kind: "sweep",
        path: "M -0.038 -0.055 Q 0 -0.062 0.038 -0.055",
        width: 0.034,
        thickness: 0.020,
        crossSection: "curved-shell",
        curvature: 0.25,
        depth: 0.036,
        depthProfile: [-0.018, 0.01, -0.018],
        segments: 8,
        material: "darkCore",
        parentSegment: wrSeg,
        attachment: { position: [0, 0, 0] },
      },
    );
  }

  // =========================================================================
  // 8-10. LEGS: THIGHS, LOWER LEGS, FEET (Left & Right)
  //       Feet planted cleanly at world y = 0.00 (local y = -0.11 from ankle)
  // =========================================================================
  for (const side of ["left", "right"]) {
    const sign = side === "left" ? 1 : -1;
    const hipSeg = `${side}Hip`;
    const kneeSeg = `${side}Knee`;
    const ankleSeg = `${side}Ankle`;

    // Thigh (parent: leftHip / rightHip, spans y = 0.02 down to -0.38)
    defs.push(
      {
        id: `${side}-thigh-band-1`,
        kind: "lathe",
        path: "M 0.092 0.01 Q 0.098 -0.065 0.084 -0.14",
        width: 0.06,
        thickness: 0.024,
        crossSection: "curved-shell",
        curvature: 0.18,
        depth: 0,
        segments: 5,
        radialSegments: 20,
        material: "darkCore",
        parentSegment: hipSeg,
        attachment: { position: [0, 0, 0] },
      },
      {
        id: `${side}-thigh-band-2`,
        kind: "lathe",
        path: "M 0.084 -0.13 Q 0.082 -0.21 0.072 -0.28",
        width: 0.06,
        thickness: 0.022,
        crossSection: "curved-shell",
        curvature: 0.16,
        depth: 0,
        segments: 5,
        radialSegments: 20,
        material: "stemSkin",
        parentSegment: hipSeg,
        attachment: { position: [0, 0, 0] },
      },
      {
        id: `${side}-thigh-band-3`,
        kind: "lathe",
        path: "M 0.072 -0.27 Q 0.068 -0.33 0.062 -0.38",
        width: 0.05,
        thickness: 0.020,
        crossSection: "curved-shell",
        curvature: 0.15,
        depth: 0,
        segments: 5,
        radialSegments: 18,
        material: "stemShade",
        parentSegment: hipSeg,
        attachment: { position: [0, 0, 0] },
      },
      {
        id: `${side}-thigh-quad-strip`,
        kind: "sweep",
        path: "M 0 -0.02 Q 0 -0.19 0 -0.36",
        width: [0.055, 0.064, 0.044],
        thickness: 0.018,
        crossSection: "lenticular",
        curvature: 0.2,
        depth: 0.078,
        depthProfile: [0.008, 0.016, -0.008],
        segments: 12,
        material: "stemSkin",
        parentSegment: hipSeg,
        attachment: { position: [0, 0, 0] },
      },
    );

    // Lower leg / shin (parent: leftKnee / rightKnee, spans y = 0.01 down to -0.35)
    defs.push(
      {
        id: `${side}-shin-band-1`,
        kind: "lathe",
        path: "M 0.064 0.00 Q 0.074 -0.08 0.066 -0.165",
        width: 0.06,
        thickness: 0.021,
        crossSection: "curved-shell",
        curvature: 0.16,
        depth: 0,
        segments: 5,
        radialSegments: 20,
        material: "stemSkin",
        parentSegment: kneeSeg,
        attachment: { position: [0, 0, 0] },
      },
      {
        id: `${side}-shin-band-2`,
        kind: "lathe",
        path: "M 0.064 -0.155 Q 0.060 -0.25 0.048 -0.345",
        width: 0.05,
        thickness: 0.019,
        crossSection: "curved-shell",
        curvature: 0.15,
        depth: 0,
        segments: 5,
        radialSegments: 18,
        material: "stemShade",
        parentSegment: kneeSeg,
        attachment: { position: [0, 0, 0] },
      },
      {
        id: `${side}-shin-crest`,
        kind: "sweep",
        path: "M 0 -0.01 Q 0 -0.17 0 -0.33",
        width: [0.046, 0.042, 0.032],
        thickness: 0.016,
        crossSection: "beveled",
        curvature: 0.18,
        depth: 0.062,
        depthProfile: [0.006, 0.008, -0.008],
        segments: 10,
        material: "darkCore",
        parentSegment: kneeSeg,
        attachment: { position: [0, 0, 0] },
      },
    );

    // Foot (parent: leftAnkle / rightAnkle, sole sits cleanly at local y = -0.11 -> world y = 0.00)
    defs.push(
      {
        id: `${side}-foot-sole`,
        kind: "sweep",
        path: "M -0.055 -0.095 Q 0.03 -0.095 0.145 -0.095",
        width: [0.092, 0.105, 0.082],
        thickness: 0.030,
        crossSection: "beveled",
        curvature: 0.08,
        depth: 0,
        plane: "yz",
        segments: 10,
        material: "darkCore",
        parentSegment: ankleSeg,
        attachment: { position: [sign * 0.005, 0, 0] },
      },
      {
        id: `${side}-foot-arch`,
        kind: "sweep",
        path: "M -0.045 -0.03 C 0.02 -0.01 0.085 -0.045 0.14 -0.082",
        width: [0.082, 0.096, 0.072],
        thickness: 0.026,
        crossSection: "curved-shell",
        curvature: 0.24,
        depth: 0,
        plane: "yz",
        segments: 10,
        material: "stemSkin",
        parentSegment: ankleSeg,
        attachment: { position: [sign * 0.005, 0, 0] },
      },
    );
  }

  return defs;
}

/**
 * Construct a complete volumetric 3D ribbon Mushroom Character rig with
 * explicit hierarchical joints, all 13 standardized sockets, and parametric
 * bodyConfig support.
 */
export function createRibbonCharacterRig(THREE, materialLibrary, options = {}) {
  const root = new THREE.Group();
  root.name = options.name || "RibbonMushroomCharacter";

  // Build explicit hierarchical joint graph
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

  // Wire anatomical hierarchy & pivot offsets (feet planted at y = 0.00)
  joints.pelvis.position.set(0, 0.86, 0);
  root.add(joints.pelvis);

  joints.torso.position.set(0, 0.08, 0);
  joints.pelvis.add(joints.torso);

  joints.neck.position.set(0, 0.42, 0);
  joints.torso.add(joints.neck);

  joints.head.position.set(0, 0.075, 0);
  joints.neck.add(joints.head);

  // Left arm chain (+X)
  joints.leftShoulder.position.set(0.255, 0.36, 0);
  joints.torso.add(joints.leftShoulder);
  joints.leftElbow.position.set(0, -0.25, 0);
  joints.leftShoulder.add(joints.leftElbow);
  joints.leftWrist.position.set(0, -0.23, 0);
  joints.leftElbow.add(joints.leftWrist);

  // Right arm chain (-X)
  joints.rightShoulder.position.set(-0.255, 0.36, 0);
  joints.torso.add(joints.rightShoulder);
  joints.rightElbow.position.set(0, -0.25, 0);
  joints.rightShoulder.add(joints.rightElbow);
  joints.rightWrist.position.set(0, -0.23, 0);
  joints.rightElbow.add(joints.rightWrist);

  // Left leg chain (+X)
  joints.leftHip.position.set(0.125, -0.02, 0);
  joints.pelvis.add(joints.leftHip);
  joints.leftKnee.position.set(0, -0.38, 0);
  joints.leftHip.add(joints.leftKnee);
  joints.leftAnkle.position.set(0, -0.35, 0);
  joints.leftKnee.add(joints.leftAnkle);

  // Right leg chain (-X)
  joints.rightHip.position.set(-0.125, -0.02, 0);
  joints.pelvis.add(joints.rightHip);
  joints.rightKnee.position.set(0, -0.38, 0);
  joints.rightHip.add(joints.rightKnee);
  joints.rightAnkle.position.set(0, -0.35, 0);
  joints.rightKnee.add(joints.rightAnkle);

  // Build all 13 standardized attachment sockets parented to their exact joints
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

  addSocket("head", joints.head, [0, 0.16, 0]);
  addSocket("face", joints.head, [0, 0.10, 0.15]);
  addSocket("back", joints.torso, [0, 0.25, -0.155]);
  addSocket("chest", joints.torso, [0, 0.20, 0]);
  addSocket("leftShoulder", joints.leftShoulder, [0.02, 0.02, 0]);
  addSocket("rightShoulder", joints.rightShoulder, [-0.02, 0.02, 0]);
  addSocket("leftHand", joints.leftWrist, [0.03, -0.055, 0.03]);
  addSocket("rightHand", joints.rightWrist, [-0.015, -0.055, 0.04]);
  addSocket("waist", joints.pelvis, [0, 0.055, 0]);
  addSocket("leftHip", joints.pelvis, [0.175, 0.01, 0]);
  addSocket("rightHip", joints.pelvis, [-0.175, 0.01, 0]);
  addSocket("leftFoot", joints.leftAnkle, [0.005, 0, 0]);
  addSocket("rightFoot", joints.rightAnkle, [-0.005, 0, 0]);

  // Attach anatomical volumetric ribbon meshes to their parent segments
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
