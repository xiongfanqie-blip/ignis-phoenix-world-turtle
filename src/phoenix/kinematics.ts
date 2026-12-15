import { MotionMode } from './presets';

export interface WingKinematics {
  shoulderRoll: number;         // In-plane wing sweep contour (calm swept-back raptor arch)
  shoulderPitch: number;        // Airfoil pitch against gravity (+ = ventral underside faces straight down -Y) + gentle twist
  shoulderYaw: number;          // True perpendicular-to-wing-surface flap (+ = High-Back upstroke, - = Low-Forward downstroke)
  elbowRoll: number;            // Subtle in-plane mid-wing sweep contour
  elbowPitch: number;           // Gentle mid-wing helical twist on up/down strokes
  elbowYaw: number;             // Phase-lagged perpendicular flap wave (purely up-down, zero circling!)
  wristRoll: number;            // Subtle in-plane outer-wing sweep contour
  wristPitch: number;           // Gentle outer-primary helical twist on up/down strokes
  wristYaw: number;             // Phase-lagged outer-hand perpendicular flap wave (purely up-down!)
  primarySplay: number;         // Slotted outer primary separation (opens on upstroke & hover flare)
  downstrokeLoad: number;       // [0..1] aerodynamic upward lift pressure flexing feathers elastically
  venetianFeatherTwist: number; // [0..1] biomimetic Venetian-blind primary feathering during upstroke
  alulaDeploy: number;          // [0..1] thumb-wing alula slat deployment at high AoA / burst
}

export interface PhoenixInteractionInput {
  gazeX: number;           // Normalized cursor X [-1..1], +1 = viewer right
  gazeY: number;           // Normalized cursor Y [-1..1], +1 = viewer top
  wingBurst: number;       // [0..1] decaying power wingbeat gust impulse
  cryPulse: number;        // [0..1] decaying regal head-toss & crown flare impulse
  tailWhip: number;        // [0..1] decaying traveling tail whip impulse
  ruffleSide: -1 | 0 | 1;  // Wing side currently brushed by pointer (+1 = left/+X, -1 = right/-X)
  ruffleSpanU: number;     // [0..1] spanwise location of pointer brush along wing
  ruffleStrength: number;  // [0..1] decaying biomimetic feather-ruffle wave intensity
}

export const DEFAULT_INTERACTION_INPUT: PhoenixInteractionInput = {
  gazeX: 0,
  gazeY: 0,
  wingBurst: 0,
  cryPulse: 0,
  tailWhip: 0,
  ruffleSide: 0,
  ruffleSpanU: 0.5,
  ruffleStrength: 0,
};

export interface PhoenixFlightDynamics {
  flapAmp?: number;       // [0.15..1.35] modulates stroke amplitude for natural flap-and-glide rhythm
  glideBlend?: number;    // [0..1] blends smoothly into open-wing thermal glide
  climbPitch?: number;    // [-0.35..0.35] extra torso pitch responsiveness on climbs/dives
  bankRoll?: number;      // [-0.55..0.55] live flight banking angle (rad)
  flightFlow?: number;    // [0..1] 0 = solo portrait stance, 1 = full forward flight alignment along -Z wake
  airspeed?: number;      // [0..1] normalized oncoming airflow speed (0 = hover, 1 = fast cruise/dive)
  turnRate?: number;      // [-1..1] signed flight-path yaw curvature (+ = turning left/+X, - = turning right/-X)
  pitchRate?: number;     // [-1..1] vertical flight-path curvature (+ = pulling up, - = pitching down/diving)
  climbSlope?: number;    // [-1..1] current trajectory climb/dive slope
  headLookYaw?: number;   // [-0.55..0.55] anticipatory head/neck turn toward upcoming flight spline
  headLookPitch?: number; // [-0.35..0.35] anticipatory head/neck pitch toward upcoming spline/target
}

export const PHOENIX_WING_FREQ: Record<MotionMode, number> = {
  soaring: 6.8,
  hover: 8.8,
  glide: 2.2,
  freeze: 6.8,
};

export interface PhoenixPoseState {
  bodyHeaveY: number;
  bodyPitch: number;
  bodyYaw: number;
  bodyRoll: number;
  neckPitch: number;
  neckYaw: number;
  neckRoll: number;
  headPitch: number;
  headYaw: number;
  headRoll: number;
  leftWing: WingKinematics;  // Bird's left wing (+X, viewer's right)
  rightWing: WingKinematics; // Bird's right wing (-X, viewer's left)
  crestWavePhase: number;
  crestFlare: number;        // [0..1] crown plume expansion on cry / gust
  crestSweepBack: number;    // [0..1] aerodynamic backward sweep of crown & cheek plumes with airspeed
  crestTurnBend: number;     // [-1..1] lateral airflow deflection of crown plumes during banked turns
  featherAirspeed: number;   // [0..1] oncoming airflow speed driving wing/body feather stream & flutter
  flightFlow: number;        // [0..1] 0 = solo portrait stance, 1 = full forward flight alignment
  tailPitch: number;         // trajectory-coupled tail rudder pitch (climb/dive aerodynamic follow)
  tailYaw: number;           // trajectory-coupled tail rudder yaw (swings along curve wake)
  tailRoll: number;          // trajectory-coupled tail bank/rudder twist
  tailSpread: number;        // [0.65..1.25] narrow sleek tail in fast dives, wide fan in hover/braking
  tailTurnBend: number;      // [-1..1] lateral curvature sweep applied across tail fan & plumes
  tailPitchBend: number;     // [-1..1] vertical curvature sweep applied across tail fan & plumes
  legRetract: number;        // [0..1] 1 = legs & talons folded tightly back under belly in flight, 0 = extended downward for landing/hover
  talonTuck: number;
  heartPulse: number;
  tailWhipEnergy: number;    // [0..1] amplified tail S-wave energy
  ruffleSide: -1 | 0 | 1;
  ruffleSpanU: number;
  ruffleStrength: number;
}

export interface TailSamplePoint {
  x: number;
  y: number;
  z: number;
  widthScale: number;
  twist: number;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

function clampRange(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(min, Math.min(max, v));
}

export interface PhoenixLegPose {
  hipX: number;
  hipY: number;
  hipZ: number;
  hipRotX: number;
  hipRotY: number;
  hipRotZ: number;
  shinRotX: number;
  footRotX: number;
  frontToeDeltaX: number;
  rearToeDeltaX: number;
}

/**
 * Computes realistic avian leg joint angles for both in-flight tucked posture (`legRetract = 1`)
 * and hover/landing extended posture (`legRetract = 0`).
 *
 * Explicitly compensates for `bodyPitch` so that even during steep high-speed dives, the thigh,
 * tarsus (shin), foot, and closed talons stay strictly UNDERNEATH the belly/tail coverts and
 * trail aerodynamically backward along `-Z` (never folding upward onto the back!).
 */
export function computePhoenixLegPose(
  legRetract: number,
  bodyPitch: number,
  talonTuck: number,
  side: 1 | -1,
  isRaisedSide: boolean,
  tuckSign: number,
): PhoenixLegPose {
  const r = clamp01(legRetract);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

  const extX = side * 0.27;
  const extY = isRaisedSide ? -0.50 : -0.60;
  const extZ = isRaisedSide ? 0.18 : 0.08;

  const tuckX = side * 0.21;
  const tuckY = -0.56;
  const tuckZ = 0.02;

  const extHipX = (isRaisedSide ? -0.14 : -0.02) - bodyPitch * 0.85 + talonTuck * tuckSign;
  const tuckHipX = 0.66 - bodyPitch * 0.92 + talonTuck * 0.10 * tuckSign;

  return {
    hipX: lerp(extX, tuckX, r),
    hipY: lerp(extY, tuckY, r),
    hipZ: lerp(extZ, tuckZ, r),
    hipRotX: lerp(extHipX, tuckHipX, r),
    hipRotY: side * lerp(0.24, 0.08, r),
    hipRotZ: side * lerp(-0.11, -0.04, r),
    shinRotX: lerp(-0.06, 1.20, r),
    footRotX: lerp(0.14, 0.22, r),
    frontToeDeltaX: lerp(-0.16, 0.18, r),
    rearToeDeltaX: lerp(-0.18, 0.92, r),
  };
}

/**
 * Pure biomimetic avian gaze solver: converts normalized viewport pointer [-1..1]
 * into anatomically bounded neck + head yaw, pitch, and curious raptor head-tilt roll.
 */
export function computeAvianGazeAngles(gazeX: number, gazeY: number): {
  neckYaw: number;
  neckPitch: number;
  headYaw: number;
  headPitch: number;
  headRoll: number;
} {
  const gx = clampRange(gazeX, -1, 1);
  const gy = clampRange(gazeY, -1, 1);
  // Subtle non-linear curve keeps center calm while tracking outer quadrants eagerly
  const sx = Math.sign(gx) * Math.pow(Math.abs(gx), 0.85);
  const sy = Math.sign(gy) * Math.pow(Math.abs(gy), 0.85);

  return {
    neckYaw: sx * 0.24,
    neckPitch: -sy * 0.14,
    headYaw: sx * 0.36,
    headPitch: -sy * 0.24,
    headRoll: -sx * 0.14,
  };
}

/**
 * Evaluates a single wing's physically verified 3D anti-gravity wingbeat
 * mounted on a forward-leaning flying torso (`baseBodyPitch`) using `XYZ` joint order:
 * - `Rx(bodyPitch + shoulderPitch)` aligns the broad wing airfoil ~63° toward horizontal so its
 *   ventral underside pushes directly DOWN against gravity (-Y) and trailing feathers stream BACK (-Z).
 * - `Ry(s * flap)` on shoulder, elbow, and wrist flexes the wing PURELY PERPENDICULAR to the
 *   feather surface: +flap lifts HIGH-BACK (+Y, -Z), -flap drives LOW-FORWARD (-Y, +Z)!
 * - Supports trajectory-coupled dive sweep (`speedSweep`) and subtle asymmetric turn trim (`turnTrim`).
 */
function evaluateWingAerodynamics(
  phase: number,
  mode: MotionMode,
  wingBurst: number,
  baseBodyPitch: number,
  flapAmp = 1.0,
  glideBlend = 0.0,
  speedSweep = 0.0,
  turnTrim = 0.0,
): WingKinematics {
  const burst = clamp01(wingBurst);
  const burstPowerStroke = Math.pow(Math.sin(burst * Math.PI), 1.35);
  const sweep = clampRange(speedSweep, -0.18, 0.28);
  const trim = clampRange(turnTrim, -0.25, 0.25);

  if (mode === 'freeze') {
    const targetAlpha = 1.04;
    const basePitch = targetAlpha - baseBodyPitch;
    return {
      shoulderPitch: basePitch + burstPowerStroke * 0.14,
      shoulderYaw: 0.22 - burstPowerStroke * 0.44,
      shoulderRoll: -0.14 - burstPowerStroke * 0.08,
      elbowPitch: 0.02 + burstPowerStroke * 0.05,
      elbowYaw: 0.08 - burstPowerStroke * 0.16,
      elbowRoll: -0.06,
      wristPitch: 0.02 + burstPowerStroke * 0.06,
      wristYaw: 0.06 - burstPowerStroke * 0.14,
      wristRoll: -0.04,
      primarySplay: 1.04 + burstPowerStroke * 0.08,
      downstrokeLoad: burstPowerStroke * 0.85,
      venetianFeatherTwist: 0,
      alulaDeploy: 0.12 + burstPowerStroke * 0.65,
    };
  }

  if (mode === 'glide') {
    const thermal = Math.sin(phase * 0.55);
    const micro = Math.sin(phase * 1.25 + 0.6);
    const load = clamp01(0.45 + 0.14 * thermal + sweep * 0.35 + burstPowerStroke * 0.55);
    const basePitch = 1.12 - baseBodyPitch;
    return {
      shoulderPitch: basePitch + micro * 0.025 + trim * 0.08 + burstPowerStroke * 0.14,
      shoulderYaw: 0.12 + thermal * 0.06 + trim * 0.14 - burstPowerStroke * 0.44,
      shoulderRoll: -0.16 - sweep * 0.22 + trim * 0.08 - burstPowerStroke * 0.06,
      elbowPitch: 0.02 + trim * 0.04 + burstPowerStroke * 0.05,
      elbowYaw: 0.05 - thermal * 0.03 + trim * 0.09 - burstPowerStroke * 0.16,
      elbowRoll: -0.07 - sweep * 0.16,
      wristPitch: 0.02 + micro * 0.025 + burstPowerStroke * 0.06,
      wristYaw: 0.06 + micro * 0.04 + trim * 0.08 - burstPowerStroke * 0.14,
      wristRoll: -0.05 - sweep * 0.14,
      primarySplay: 1.08 + 0.03 * thermal - sweep * 0.08 + burstPowerStroke * 0.08,
      downstrokeLoad: load,
      venetianFeatherTwist: 0.02,
      alulaDeploy: clamp01(0.16 + Math.max(0, -sweep) * 0.35 + burstPowerStroke * 0.60),
    };
  }

  const isHover = mode === 'hover';
  const gb = clamp01(glideBlend);
  const amp = clampRange(flapAmp, 0.15, 1.35) * (1.0 - gb * 0.78);

  // Agile avian waveform inspired by world-turtle bird flocks:
  // brisk power downstroke + elastic whip-like outer-wing lag (shoulder -> elbow -> wrist)!
  const shoulderWave = Math.cos(phase) + 0.12 * Math.sin(phase * 2.0);
  const dShoulder = -Math.sin(phase) + 0.24 * Math.cos(phase * 2.0);

  const smoothDown = 0.5 * (1.0 + Math.tanh(-dShoulder / 0.48));
  const smoothUp = 1.0 - smoothDown;

  const downstrokeLoad = clamp01(
    smoothDown * (0.55 + 0.40 * amp) + gb * 0.42 + sweep * 0.25 + burstPowerStroke * 0.65,
  );
  const venetianFeatherTwist = clamp01(
    smoothUp * (isHover ? 0.62 : 0.48) * amp * (1.0 - burstPowerStroke * 0.7),
  );

  // 1. SUPPLE 3-JOINT PERPENDICULAR ANTI-GRAVITY WAVE (Ry in XYZ order!):
  //    Inner wing leads while elbow (lag 0.44 rad) & wrist (lag 0.80 rad) whip fluidly behind,
  //    strictly in the anti-gravity High-Back <-> Low-Forward plane!
  const elbowWave = Math.cos(phase - 0.44) + 0.08 * Math.sin((phase - 0.44) * 2.0);
  const wristWave = Math.cos(phase - 0.80) + 0.05 * Math.sin((phase - 0.80) * 2.0);

  const shoulderYaw =
    0.06 +
    gb * 0.08 +
    trim * 0.14 +
    shoulderWave * (isHover ? 0.54 : 0.50) * amp -
    burstPowerStroke * 0.38;

  const elbowYaw =
    0.03 +
    trim * 0.08 +
    elbowWave * (isHover ? 0.27 : 0.25) * amp -
    burstPowerStroke * 0.14;

  const wristYaw =
    0.03 +
    trim * 0.06 +
    wristWave * (isHover ? 0.25 : 0.23) * amp -
    burstPowerStroke * 0.12;

  // 2. SUBTLE HELICAL WING TWIST ON UP & DOWN (轻柔翼面扭转，切风提速):
  const targetAlpha = isHover ? 1.04 : 1.10;
  const baseShoulderPitch = targetAlpha - baseBodyPitch;
  const pitchWave = Math.sin(phase);

  const shoulderPitch =
    baseShoulderPitch +
    trim * 0.06 +
    pitchWave * (isHover ? 0.035 : 0.025) * amp +
    burstPowerStroke * 0.10;

  const elbowPitch =
    0.01 +
    trim * 0.03 +
    Math.sin(phase - 0.14) * (isHover ? 0.10 : 0.085) * amp +
    burstPowerStroke * 0.06;

  const wristPitch =
    0.01 +
    Math.sin(phase - 0.28) * (isHover ? 0.12 : 0.095) * amp +
    burstPowerStroke * 0.07;

  // 3. AGILE CARPAL TUCK & SPEED SWEEP (wings sweep sleekly back in high-speed dives, open wide on hover!)
  const shoulderRoll =
    -0.14 -
    sweep * 0.20 +
    trim * 0.06 -
    shoulderWave * 0.03 * amp -
    gb * 0.04 -
    burstPowerStroke * 0.06;

  const elbowRoll = -0.06 - sweep * 0.14 - smoothUp * 0.04 * amp;
  const wristRoll = -0.04 - sweep * 0.12 - smoothUp * 0.05 * amp;

  // 4. COHESIVE BIOMIMETIC PRIMARY FEATHERING
  const primarySplay =
    1.02 +
    smoothUp * (isHover ? 0.12 : 0.09) * amp +
    gb * 0.06 -
    sweep * 0.06 +
    burstPowerStroke * 0.08;

  const alulaDeploy = clamp01(
    smoothDown * (isHover ? 0.55 : 0.40) * amp + Math.max(0, -sweep) * 0.30 + burstPowerStroke * 0.50,
  );

  return {
    shoulderRoll,
    shoulderPitch,
    shoulderYaw,
    elbowRoll,
    elbowPitch,
    elbowYaw,
    wristRoll,
    wristPitch,
    wristYaw,
    primarySplay,
    downstrokeLoad,
    venetianFeatherTwist,
    alulaDeploy,
  };
}

/**
 * Evaluates the phoenix's physically grounded aerodynamic pose at elapsed time `t` (seconds),
 * coupling torso, neck, head, wings, crest, tail rudder, and feathers to the live 3D flight trajectory.
 */
export function evaluatePhoenixPose(
  t: number,
  modeOrFrozen: MotionMode | boolean = 'soaring',
  interaction: PhoenixInteractionInput = DEFAULT_INTERACTION_INPUT,
  flightDynamics?: PhoenixFlightDynamics,
): PhoenixPoseState {
  const mode: MotionMode =
    typeof modeOrFrozen === 'boolean'
      ? modeOrFrozen
        ? 'freeze'
        : 'soaring'
      : modeOrFrozen;

  const frozen = mode === 'freeze';
  const freq = PHOENIX_WING_FREQ[mode];
  const animT = frozen ? 0.38 : t;
  const phase = animT * freq;

  const burst = clamp01(interaction.wingBurst);
  const cry = clamp01(interaction.cryPulse);
  const tailWhip = clamp01(interaction.tailWhip);
  const burstWave = Math.sin(burst * Math.PI);
  const cryWave = Math.sin(cry * Math.PI);

  const glideBlend = clamp01(flightDynamics?.glideBlend ?? 0);
  const flapAmp = clampRange(flightDynamics?.flapAmp ?? 1.0, 0.15, 1.35);
  const extraPitch = clampRange(flightDynamics?.climbPitch ?? 0, -0.28, 0.28);
  const extraRoll = clampRange(flightDynamics?.bankRoll ?? 0, -0.50, 0.50);
  const flightFlow = clamp01(flightDynamics?.flightFlow ?? 0);
  const airspeed = clamp01(
    flightDynamics?.airspeed ?? (mode === 'hover' ? 0.18 : mode === 'glide' ? 0.72 : 0.58),
  );
  const turnRate = clampRange(flightDynamics?.turnRate ?? 0, -1, 1);
  const pitchRate = clampRange(flightDynamics?.pitchRate ?? 0, -1, 1);
  const climbSlope = clampRange(flightDynamics?.climbSlope ?? 0, -1, 1);
  const headLookYaw = clampRange(flightDynamics?.headLookYaw ?? 0, -0.55, 0.55);
  const headLookPitch = clampRange(flightDynamics?.headLookPitch ?? 0, -0.35, 0.35);

  // Authentic forward-leaning flying body pitch: streamlines further in fast dives, lifts chest on hover flare
  const speedStreamline = flightFlow * (airspeed - 0.45) * 0.24;
  const baseBodyPitch =
    (mode === 'glide'
      ? 0.56
      : mode === 'soaring'
        ? 0.44 + glideBlend * 0.10
        : mode === 'hover'
          ? 0.28
          : 0.36) +
    extraPitch +
    speedStreamline;

  // Trajectory-coupled wing sweep (dives sweep wings sleekly back) & subtle asymmetric turn trim
  const speedSweep = flightFlow * (airspeed * 0.55 - climbSlope * 0.45 - 0.18);
  const turnTrim = flightFlow * turnRate * 0.22;

  // Left (+X) & right (-X) wings: exact bilateral symmetry when flying straight (turnRate === 0),
  // subtle outer-wing lift & inner-wing dip when banking sharply into turns!
  const leftWing = evaluateWingAerodynamics(
    phase,
    mode,
    burst,
    baseBodyPitch,
    flapAmp,
    glideBlend,
    speedSweep,
    -turnTrim,
  );
  const rightWing = evaluateWingAerodynamics(
    phase,
    mode,
    burst,
    baseBodyPitch,
    flapAmp,
    glideBlend,
    speedSweep,
    turnTrim,
  );

  // Newton's 3rd law anti-gravity body reaction: body surges UPWARD right as wings drive air DOWN!
  const motionScale = frozen ? 0.0 : 1.0;
  const isHover = mode === 'hover';
  const liftHeavePhase = phase - 0.45;
  const effectiveAmp = flapAmp * (1.0 - glideBlend * 0.72);
  const downstrokeLiftWave =
    mode === 'glide'
      ? Math.sin(phase * 0.55) * 0.10
      : Math.sin(liftHeavePhase) * (isHover ? 0.34 : 0.28) * effectiveAmp;

  const bodyHeaveY =
    motionScale === 0 && burst === 0
      ? 0
      : downstrokeLiftWave * motionScale + burstWave * 0.34;

  const gaze = computeAvianGazeAngles(interaction.gazeX, interaction.gazeY);
  const bodyPitch =
    baseBodyPitch +
    (mode === 'glide' ? 0.0 : (isHover ? 0.065 : 0.05) * effectiveAmp * Math.sin(liftHeavePhase)) *
      motionScale -
    pitchRate * 0.12 * flightFlow -
    cryWave * 0.14 -
    burstWave * 0.08;
  const bodyYaw = turnRate * 0.15 * flightFlow * motionScale;
  const bodyRoll =
    ((mode === 'glide' ? -clampRange(interaction.gazeX, -1, 1) * 0.10 : 0.022 * Math.sin(phase * 0.5)) +
      extraRoll) *
    motionScale;

  // Avian S-neck stabilization + anticipatory trajectory look-ahead:
  // Neck & head actively turn into upcoming curves, pitch with climbs/dives, and counter-roll for horizon stability!
  const neckPitch =
    -baseBodyPitch * 0.58 -
    0.03 * Math.sin(liftHeavePhase) * motionScale +
    headLookPitch * 0.46 * flightFlow +
    gaze.neckPitch -
    cryWave * 0.20;
  const neckYaw =
    0.02 * Math.sin(animT * 0.65) * motionScale +
    (headLookYaw * 0.48 + turnRate * 0.18) * flightFlow +
    gaze.neckYaw;
  const neckRoll = -extraRoll * 0.26 * flightFlow;

  const headPitch =
    -baseBodyPitch * 0.42 +
    0.025 * Math.sin(liftHeavePhase + 0.3) * motionScale +
    headLookPitch * 0.54 * flightFlow +
    gaze.headPitch -
    cryWave * 0.24;
  const headYaw =
    -0.02 * Math.sin(animT * 0.6) * motionScale +
    (headLookYaw * 0.52 + turnRate * 0.16) * flightFlow +
    gaze.headYaw;
  const headRoll = gaze.headRoll - extraRoll * 0.44 * flightFlow;

  // Aerodynamic tail rudder & trailing curvature coupling:
  // Tail swings opposite turnRate (trailing along the path just flown), counters climb/dive slope,
  // twists as a banking rudder, narrows sleekly at speed, and fans wide during hover braking!
  const tailYaw = -turnRate * 0.42 * flightFlow;
  const tailPitch =
    (-pitchRate * 0.34 - climbSlope * 0.24 + (isHover ? 0.32 : 0) * flightFlow) * flightFlow;
  const tailRoll = (turnRate * 0.30 + extraRoll * 0.25) * flightFlow;
  const tailSpread =
    flightFlow > 0.01
      ? clampRange(
          1.0 + (isHover ? 0.24 : 0) - airspeed * 0.30 + Math.abs(turnRate) * 0.16 + burstWave * 0.14,
          0.66,
          1.28,
        )
      : 1.0;
  const tailTurnBend = clampRange(-turnRate * 1.15, -1, 1) * flightFlow;
  const tailPitchBend = clampRange(-pitchRate * 0.95 - climbSlope * 0.45, -1, 1) * flightFlow;

  // Crest & feather airflow coupling
  const crestSweepBack = clamp01(flightFlow * (0.20 + airspeed * 0.78) * (1 - cryWave * 0.75));
  const crestTurnBend = clampRange(-turnRate * 0.9, -1, 1) * flightFlow;

  // Realistic avian leg articulation:
  //   - Soaring / Gliding: legs & talons fold tightly back flush against the belly/under-tail coverts (aerodynamic!)
  //   - Hover (landing / perching): legs reach downward & forward with talons splayed open to grasp
  const legRetract =
    mode === 'glide'
      ? 1.0
      : mode === 'soaring'
        ? clamp01(0.95 - burstWave * 0.08)
        : mode === 'freeze'
          ? 0.90
          : clamp01(0.04 + Math.sin(phase * 0.5) * 0.04);

  const talonTuck =
    (Math.sin(phase + 0.6) * (isHover ? 0.11 : 0.04) + burstWave * 0.12) *
    (frozen && burst === 0 ? 0 : 1);

  const heartPulse =
    0.88 +
    0.12 * Math.sin(t * 3.8) +
    0.05 * Math.sin(t * 8.7) +
    burstWave * 0.28 +
    cryWave * 0.32;

  return {
    bodyHeaveY,
    bodyPitch,
    bodyYaw,
    bodyRoll,
    neckPitch,
    neckYaw,
    neckRoll,
    headPitch,
    headYaw,
    headRoll,
    leftWing,
    rightWing,
    crestWavePhase: t * (3.4 + airspeed * 4.2 * flightFlow + cryWave * 2.2 + burstWave * 1.4),
    crestFlare: clamp01(cryWave * 1.0 + burstWave * 0.45 + (isHover ? 0.22 * flightFlow : 0)),
    crestSweepBack,
    crestTurnBend,
    featherAirspeed: airspeed,
    flightFlow,
    tailPitch,
    tailYaw,
    tailRoll,
    tailSpread,
    tailTurnBend,
    tailPitchBend,
    legRetract,
    talonTuck,
    heartPulse,
    tailWhipEnergy: tailWhip,
    ruffleSide: interaction.ruffleSide,
    ruffleSpanU: clamp01(interaction.ruffleSpanU),
    ruffleStrength: clamp01(interaction.ruffleStrength),
  };
}

export interface TailPlumeSpec {
  id: number;
  length: number;
  baseWidth: number;
  baseOffsetX: number;
  baseOffsetY: number;
  baseOffsetZ: number;
  sweepX: number;
  droopY: number;
  curlZ: number;
  phaseOffset: number;
  waveAmp: number;
  hasOcellus: boolean;
}

// 9 long, lacy, feathered phoenix tail plumes (5 glowing barbed ocellus plumes + 4 delicate golden feather streamers)
export const TAIL_PLUME_SPECS: TailPlumeSpec[] = [
  // 0. Hero high-sweeping golden ocellus tail plume (curving gracefully back upward-right)
  {
    id: 0,
    length: 6.4,
    baseWidth: 0.44,
    baseOffsetX: 0.08,
    baseOffsetY: 0.05,
    baseOffsetZ: -0.04,
    sweepX: 4.55,
    droopY: -0.75,
    curlZ: -0.32,
    phaseOffset: 0.0,
    waveAmp: 0.34,
    hasOcellus: true,
  },
  // 1. Longest grand sweeping central phoenix ocellus plume
  {
    id: 1,
    length: 7.4,
    baseWidth: 0.46,
    baseOffsetX: 0.08,
    baseOffsetY: -0.02,
    baseOffsetZ: 0.03,
    sweepX: 5.55,
    droopY: -1.45,
    curlZ: 0.08,
    phaseOffset: 1.0,
    waveAmp: 0.42,
    hasOcellus: true,
  },
  // 2. Graceful deep lower S-curve golden ocellus plume
  {
    id: 2,
    length: 6.2,
    baseWidth: 0.42,
    baseOffsetX: 0.06,
    baseOffsetY: -0.08,
    baseOffsetZ: 0.08,
    sweepX: 3.45,
    droopY: -2.30,
    curlZ: 0.30,
    phaseOffset: 2.1,
    waveAmp: 0.35,
    hasOcellus: true,
  },
  // 3. Far-trailing upper-mid phoenix ocellus plume
  {
    id: 3,
    length: 7.0,
    baseWidth: 0.42,
    baseOffsetX: 0.14,
    baseOffsetY: 0.02,
    baseOffsetZ: -0.14,
    sweepX: 5.15,
    droopY: -2.02,
    curlZ: -0.40,
    phaseOffset: 3.1,
    waveAmp: 0.40,
    hasOcellus: true,
  },
  // 4. Sweeping lower-right ocellus plume completing the 5-plume imperial phoenix tail fan (五彩凤尾)
  {
    id: 4,
    length: 5.8,
    baseWidth: 0.40,
    baseOffsetX: 0.08,
    baseOffsetY: -0.06,
    baseOffsetZ: 0.10,
    sweepX: 4.25,
    droopY: -2.55,
    curlZ: 0.24,
    phaseOffset: 4.2,
    waveAmp: 0.34,
    hasOcellus: true,
  },
  // 5. Delicate upper fiery feather streamer
  {
    id: 5,
    length: 5.5,
    baseWidth: 0.36,
    baseOffsetX: 0.08,
    baseOffsetY: 0.09,
    baseOffsetZ: -0.12,
    sweepX: 4.05,
    droopY: -0.35,
    curlZ: -0.48,
    phaseOffset: 0.7,
    waveAmp: 0.30,
    hasOcellus: false,
  },
  // 6. Slender mid-lower glowing feather streamer sweeping gracefully with the tail fan
  {
    id: 6,
    length: 5.4,
    baseWidth: 0.36,
    baseOffsetX: 0.06,
    baseOffsetY: -0.08,
    baseOffsetZ: 0.12,
    sweepX: 3.05,
    droopY: -2.25,
    curlZ: 0.34,
    phaseOffset: 1.7,
    waveAmp: 0.28,
    hasOcellus: false,
  },
  // 7. Flowing mid filigree tail plume
  {
    id: 7,
    length: 6.1,
    baseWidth: 0.36,
    baseOffsetX: 0.08,
    baseOffsetY: -0.03,
    baseOffsetZ: -0.06,
    sweepX: 4.70,
    droopY: -1.15,
    curlZ: -0.18,
    phaseOffset: 2.6,
    waveAmp: 0.36,
    hasOcellus: false,
  },
  // 8. Graceful cascading inner lower feather streamer (sweeps cleanly right away from talons!)
  {
    id: 8,
    length: 5.0,
    baseWidth: 0.34,
    baseOffsetX: 0.06,
    baseOffsetY: -0.10,
    baseOffsetZ: 0.14,
    sweepX: 2.55,
    droopY: -2.10,
    curlZ: 0.38,
    phaseOffset: 3.8,
    waveAmp: 0.24,
    hasOcellus: false,
  },
];

export interface TailTrajectoryInput {
  flightFlow: number;     // [0..1] 0 = solo portrait side-sweep, 1 = full trailing aerodynamic flight along -Z
  tailSpread: number;     // [0.65..1.28] lateral fan width multiplier (narrow in dives, wide in hover)
  turnBend: number;       // [-1..1] aerodynamic lateral wake curve
  pitchBend: number;      // [-1..1] aerodynamic vertical wake curve
  airspeed: number;       // [0..1] oncoming airflow speed (controls wave speed & hover droop)
  localSpine?: ReadonlyArray<{ x: number; y: number; z: number }>; // optional 3D trajectory chain in tailGroup local space
}

// Symmetric aerodynamic flight fan layout for the 9 phoenix tail plumes (paired around centerline X=0, trailing along -Z)
const FLIGHT_TAIL_LAYOUT: ReadonlyArray<{ fanX: number; fanY: number; lenScale: number }> = [
  { fanX: 0.0, fanY: 0.22, lenScale: 1.05 },   // 0. Hero central upper ocellus plume
  { fanX: 0.42, fanY: 0.06, lenScale: 1.12 },  // 1. Long inner-left ocellus plume
  { fanX: -0.42, fanY: 0.06, lenScale: 1.12 }, // 2. Long inner-right ocellus plume
  { fanX: 0.88, fanY: -0.14, lenScale: 1.02 }, // 3. Outer-left sweeping ocellus plume
  { fanX: -0.88, fanY: -0.14, lenScale: 1.02 },// 4. Outer-right sweeping ocellus plume
  { fanX: 0.24, fanY: 0.28, lenScale: 0.90 },  // 5. Delicate upper-left golden streamer
  { fanX: -0.24, fanY: 0.28, lenScale: 0.90 }, // 6. Delicate upper-right golden streamer
  { fanX: 0.66, fanY: -0.22, lenScale: 0.96 }, // 7. Mid-left filigree streamer
  { fanX: -0.66, fanY: -0.22, lenScale: 0.96 },// 8. Mid-right filigree streamer
];

/**
 * Evaluates a point along a sinuous, richly feathered phoenix tail plume for normalized parameter u in [0, 1].
 * When `trajectory` has `flightFlow > 0`, plumes align behind the phoenix along `-Z` and follow the
 * live 3D flight trajectory spine (`localSpine`) + aerodynamic turn/pitch curvature + speed-dependent fan spread!
 */
export function sampleTailPlumePoint(
  spec: TailPlumeSpec,
  u: number,
  t: number,
  frozen: boolean,
  tailWhipEnergy = 0,
  trajectory?: TailTrajectoryInput,
): TailSamplePoint {
  const clampedU = Math.max(0, Math.min(1, u));
  const whip = clamp01(tailWhipEnergy);
  const flow = clamp01(trajectory?.flightFlow ?? 0);
  const airspeed = clamp01(trajectory?.airspeed ?? 0.55);
  const animT = frozen ? t * 0.28 : t;
  const speedFreq = 5.2 + flow * airspeed * 4.2 + whip * 4.0;
  const wavePhase = clampedU * (4.8 + whip * 2.2) - animT * speedFreq + spec.phaseOffset;

  const envelope = clampedU * clampedU;
  const whipBoost = 1.0 + Math.sin(whip * Math.PI) * 1.45;

  // --- A. Solo portrait sweeping silhouette (u=0 -> +X side fan for showcase viewing) ---
  const sCurveDip = -Math.sin(clampedU * Math.PI) * 0.72;
  const tipUpturn = Math.pow(clampedU, 2.35) * (1.48 + Math.sin(whip * Math.PI) * 0.45);
  const waveY = Math.sin(wavePhase) * spec.waveAmp * whipBoost * envelope;
  const waveZ = Math.cos(wavePhase * 0.85 + 0.6) * spec.waveAmp * whipBoost * 0.62 * envelope;
  const waveX = Math.sin(wavePhase * 0.6) * spec.waveAmp * whipBoost * 0.26 * envelope;

  const soloX = spec.baseOffsetX + spec.sweepX * Math.pow(clampedU, 0.94) + waveX;
  const soloY =
    spec.baseOffsetY +
    spec.droopY * Math.pow(clampedU, 0.86) +
    sCurveDip +
    tipUpturn +
    waveY;
  const soloZ = spec.baseOffsetZ + spec.curlZ * clampedU + waveZ;

  let x = soloX;
  let y = soloY;
  let z = soloZ;

  // --- B. True aerodynamic 3D trajectory-following flight plumes (trailing cleanly along -Z wake!) ---
  if (flow > 0.001 && trajectory) {
    const layout = FLIGHT_TAIL_LAYOUT[spec.id % FLIGHT_TAIL_LAYOUT.length];
    const spread = clampRange(trajectory.tailSpread, 0.62, 1.32);
    const plumeLen = spec.length * layout.lenScale * 0.94;

    // Base trailing spine: either sampled from real 3D world-space flight path history (`localSpine`)
    // or synthesized from live aerodynamic curvature (`turnBend`, `pitchBend`)
    let spineX = 0;
    let spineY = 0;
    let spineZ = -plumeLen * clampedU;

    const spine = trajectory.localSpine;
    if (spine && spine.length >= 2) {
      // Map normalized plume distance along the 16-node fixed-arc-length 3D flight spine (length ~7.5 units)
      const spineMaxLen = 7.5;
      const spineFrac = Math.min(1, (clampedU * plumeLen) / spineMaxLen);
      const fIdx = spineFrac * (spine.length - 1);
      const idx0 = Math.floor(fIdx);
      const idx1 = Math.min(spine.length - 1, idx0 + 1);
      const frac = fIdx - idx0;
      const p0 = spine[idx0];
      const p1 = spine[idx1];
      spineX = p0.x + (p1.x - p0.x) * frac;
      spineY = p0.y + (p1.y - p0.y) * frac;
      spineZ = p0.z + (p1.z - p0.z) * frac;
    } else {
      const turnCurve = trajectory.turnBend * 2.15 * envelope;
      const pitchCurve = trajectory.pitchBend * 1.45 * envelope;
      const hoverDroop = (1 - airspeed) * 1.55 * Math.pow(clampedU, 1.35);
      spineX = turnCurve;
      spineY = pitchCurve - hoverDroop;
    }

    // Individual plume radial fan spread + silky traveling slipstream ripple
    const fanProfile = Math.pow(clampedU, 0.78) * spread;
    const slipFlutterScale = (0.58 + 0.55 * (1 - airspeed * 0.35)) * whipBoost * envelope;
    const flightWaveX = Math.sin(wavePhase * 0.9 + spec.id * 0.7) * spec.waveAmp * 0.85 * slipFlutterScale;
    const flightWaveY = Math.cos(wavePhase * 1.05) * spec.waveAmp * 1.05 * slipFlutterScale;
    const archLift = Math.sin(clampedU * Math.PI) * 0.35 * (0.4 + 0.6 * airspeed);

    const flightX =
      layout.fanX * 0.16 * (1 - clampedU) +
      spineX +
      layout.fanX * 1.55 * fanProfile +
      flightWaveX;
    const flightY =
      spec.baseOffsetY * 0.4 +
      spineY +
      layout.fanY * 1.05 * fanProfile +
      archLift +
      flightWaveY;
    const flightZ = spineZ;

    x = soloX + (flightX - soloX) * flow;
    y = soloY + (flightY - soloY) * flow;
    z = soloZ + (flightZ - soloZ) * flow;
  }

  // Lush feathered frond shaft width flaring gracefully into an elongated barbed fire-ocellus near tip
  let widthScale = Math.sin(Math.pow(clampedU, 0.56) * Math.PI) * 0.78 + 0.34;
  if (spec.hasOcellus) {
    const ocellusBump = Math.exp(-Math.pow((clampedU - 0.86) / 0.098, 2)) * 1.05;
    widthScale = widthScale * 0.74 + ocellusBump;
  }
  const tipTaper = 1.0 - Math.pow(Math.max(0, (clampedU - 0.93) / 0.07), 1.5);
  widthScale = Math.max(0.05, widthScale * tipTaper);

  // Subtle aerodynamic roll twist along the flight curve
  const twist =
    Math.sin(wavePhase * 0.7) * 0.24 * clampedU +
    (spec.id - 4) * 0.05 * (1 - flow * 0.5) +
    (trajectory ? trajectory.turnBend * 0.35 * clampedU * flow : 0);

  return { x, y, z, widthScale, twist };
}

export interface CameraRelativePosState {
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  initialized: boolean;
}

/**
 * Smooths the Phoenix's position in camera-relative coordinates (`desiredWorldPos - camPos`)
 * rather than world coordinates. During World Turtle's cosmic pullback (Beats 7–8, up to
 * 6,149 m/s camera speed), world-space exponential smoothing lags hundreds of meters behind
 * the camera, clips through the near plane, and repeatedly snaps—causing violent flashing.
 * Camera-relative damping guarantees zero snaps and rock-steady framing at any camera speed.
 */
export function stepCameraRelativePhoenixPosition(
  state: CameraRelativePosState,
  camPos: { x: number; y: number; z: number },
  desiredWorldPos: { x: number; y: number; z: number },
  stepDt: number,
  reseed: boolean,
  lambda = 10.0,
): { x: number; y: number; z: number } {
  const targetOffX = desiredWorldPos.x - camPos.x;
  const targetOffY = desiredWorldPos.y - camPos.y;
  const targetOffZ = desiredWorldPos.z - camPos.z;

  if (!state.initialized || reseed) {
    state.offsetX = targetOffX;
    state.offsetY = targetOffY;
    state.offsetZ = targetOffZ;
    state.initialized = true;
  } else {
    const safeDt = Math.max(0.001, Math.min(0.1, Number.isFinite(stepDt) ? stepDt : 0.016));
    const alpha = 1 - Math.exp(-lambda * safeDt);
    state.offsetX += (targetOffX - state.offsetX) * alpha;
    state.offsetY += (targetOffY - state.offsetY) * alpha;
    state.offsetZ += (targetOffZ - state.offsetZ) * alpha;
  }

  return {
    x: camPos.x + state.offsetX,
    y: camPos.y + state.offsetY,
    z: camPos.z + state.offsetZ,
  };
}

