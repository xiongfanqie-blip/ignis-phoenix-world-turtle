export type WingSegmentId = 'shoulder' | 'elbow' | 'wrist';

export interface WingFeatherPlacement {
  index: number;
  u: number;           // Normalized span position 0 (shoulder) .. 1 (hand tip)
  segment: WingSegmentId;
  localU: number;      // Normalized position within its parent segment [0, 1]
  length: number;      // Flight feather length
  widthScale: number;  // Feather width multiplier
  angleFromOutward: number; // Angle in radians in wing XY plane relative to outward span (+side*X): -PI/2 = straight down, 0 = straight outward, +0.4 = sweeping upward!
  camberPitch: number; // Backward sweep / aerodynamic camber rotation around X
  shingleYaw: number;  // Subtle overlapping roof-tile twist around Y
  tipUpCurve: number;  // Upward tip flick (stronger on slotted outer primaries)
  isPrimary: boolean;
}

export interface WingSpanGeometrySpec {
  upperArmLength: number;
  forearmLength: number;
  handLength: number;
  shoulderEndU: number;
  elbowEndU: number;
}

export const WING_SPAN_SPEC: WingSpanGeometrySpec = {
  upperArmLength: 1.28,
  forearmLength: 1.56,
  handLength: 1.22,
  shoulderEndU: 0.28,
  elbowEndU: 0.62,
};

/**
 * Evaluates a point along the continuous anatomical leading-edge wing arch
 * for a given wing segment (local coordinates relative to segment joint).
 */
export function sampleWingSegmentBone(
  segment: WingSegmentId,
  localU: number,
  side: 1 | -1,
): { x: number; y: number; z: number } {
  const u = Math.max(0, Math.min(1, localU));

  if (segment === 'shoulder') {
    // Humerus rises smoothly outward & slightly backward toward elbow arch
    const L = WING_SPAN_SPEC.upperArmLength;
    return {
      x: side * L * u,
      y: Math.sin(u * Math.PI * 0.5) * 0.34,
      z: -0.10 * u,
    };
  }

  if (segment === 'elbow') {
    // Forearm arches cleanly outward & gently forward to the proud carpal wrist bend
    const L = WING_SPAN_SPEC.forearmLength;
    return {
      x: side * L * u,
      y: 0.24 * Math.sin(u * Math.PI * 0.62),
      z: 0.14 * Math.sin(u * Math.PI * 0.5),
    };
  }

  // Wrist/hand tapers gracefully outward & slightly upward-forward as primaries sweep up & out
  const L = WING_SPAN_SPEC.handLength;
  return {
    x: side * L * u,
    y: 0.04 * u + 0.06 * Math.sin(u * Math.PI),
    z: -0.07 * u,
  };
}

/**
 * Smoothstep helper for C1-continuous transitions across anatomical wing zones.
 */
function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Computes the continuous anatomical layout of all flight feathers (tertials -> secondaries -> primaries)
 * along one bird wing so feather angle, length, width, and overlap flow smoothly with ZERO pinch or jump at the wrist.
 */
export function computeWingFeatherLayout(count = 30): WingFeatherPlacement[] {
  const placements: WingFeatherPlacement[] = [];
  const { shoulderEndU, elbowEndU } = WING_SPAN_SPEC;

  for (let i = 0; i < count; i++) {
    const u = i / (count - 1); // 0.0 (innermost shoulder tertial) .. 1.0 (outermost primary tip)

    let segment: WingSegmentId;
    let localU: number;
    if (u < shoulderEndU) {
      segment = 'shoulder';
      localU = u / shoulderEndU;
    } else if (u < elbowEndU) {
      segment = 'elbow';
      localU = (u - shoulderEndU) / (elbowEndU - shoulderEndU);
    } else {
      segment = 'wrist';
      localU = (u - elbowEndU) / (1 - elbowEndU);
    }

    // 1. Continuous anatomical angle progression (in wing XY plane relative to outward span +side*X):
    //    u=0.00 (inner tertials):   -1.72 rad (tucked downward along flank)
    //    u=0.35 (mid secondaries):  -1.36 rad (sweeping cleanly down-outward)
    //    u=0.62 (wrist transition): -0.94 rad (smoothly fanning outward — NO abrupt jump!)
    //    u=0.85 (hero primaries):   -0.24 rad (sweeping boldly outward)
    //    u=1.00 (leading wingtip):  +0.30 rad (graceful phoenix upward-swept leading primary!)
    const primaryBlend = smoothstep(0.40, 1.0, u);
    const angleFromOutward =
      -1.72 +
      0.84 * u +
      1.18 * Math.pow(primaryBlend, 1.12);

    // 2. Continuous anatomical length envelope (smooth C1 bell at outer primaries — zero tip cliff):
    //    Innermost tertials (~1.32) -> broad mid-secondaries (~2.02) ->
    //    dramatic sweeping outer primaries P6-P9 (~3.38 at u≈0.86) ->
    //    sleek outermost leading primary P10 (~2.96 at u=1.0)
    const secondaryArc = 1.32 + 0.72 * Math.sin(Math.min(1, u / 0.72) * Math.PI * 0.65);
    const primarySurge = 1.42 * Math.exp(-Math.pow((u - 0.87) / 0.25, 2));
    const outerTipTrim = 0.14 * smoothstep(0.84, 1.0, u);
    const length = secondaryArc + primarySurge - outerTipTrim;

    // 3. Feather width: broader overlapping secondaries, sleeker fingered phoenix outer primaries
    const primarySlot = smoothstep(0.66, 1.0, u);
    const widthScale = 1.0 - 0.38 * primarySlot;

    // 4. Aerodynamic camber & shingle overlap
    const camberPitch = -0.22 + 0.24 * smoothstep(0.55, 1.0, u);
    const shingleYaw = 0.14 - 0.08 * u;
    const tipUpCurve = 0.04 + 0.16 * primarySlot;

    placements.push({
      index: i,
      u,
      segment,
      localU,
      length,
      widthScale,
      angleFromOutward,
      camberPitch,
      shingleYaw,
      tipUpCurve,
      isPrimary: u >= elbowEndU,
    });
  }

  return placements;
}

/**
 * Converts `angleFromOutward` (relative to +side*X) into a Three.js Z-rotation
 * for a feather geometry whose quill extends along +Y from (0,0,0) to (0,length,0).
 *
 * Verification:
 * - For side = +1 (left wing extending along +X):
 *   +Y rotated by rotZ = -PI/2 points to +X (angleFromOutward = 0).
 *   In general, +Y rotated by rotZ points to (-sin(rotZ), cos(rotZ)).
 *   We want direction (cos(a), sin(a)) => rotZ = a - PI/2.
 * - For side = -1 (right wing extending along -X):
 *   We want direction (-cos(a), sin(a)) => rotZ = PI/2 - a = -(a - PI/2).
 */
export function featherAngleToRotZ(angleFromOutward: number, side: 1 | -1): number {
  return side * (angleFromOutward - Math.PI * 0.5);
}
