import * as THREE from 'three';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAMERA_PRESET_LIST,
  CAMERA_PRESETS,
  FLAME_PALETTE_LIST,
  MOTION_MODE_LIST,
  clampFlameIntensity,
  computeLightingScale,
} from './presets';
import {
  CameraRelativePosState,
  DEFAULT_INTERACTION_INPUT,
  PHOENIX_WING_FREQ,
  TAIL_PLUME_SPECS,
  computeAvianGazeAngles,
  computePhoenixLegPose,
  evaluatePhoenixPose,
  sampleTailPlumePoint,
  stepCameraRelativePhoenixPosition,
} from './kinematics';
import {
  computeWingFeatherLayout,
  featherAngleToRotZ,
  sampleWingSegmentBone,
} from './wingAnatomy';

test('flame intensity clamps safely to [0.4, 1.8] and handles NaN', () => {
  assert.equal(clampFlameIntensity(0.1), 0.4);
  assert.equal(clampFlameIntensity(2.9), 1.8);
  assert.equal(clampFlameIntensity(1.25), 1.25);
  assert.ok(clampFlameIntensity(Number.NaN) >= 0.4);
});

test('lighting scale increases monotonically with flame intensity', () => {
  const low = computeLightingScale(0.5);
  const high = computeLightingScale(1.6);
  assert.ok(high.coreLight > low.coreLight);
  assert.ok(high.underwingLight > low.underwingLight);
  assert.ok(high.emissiveBoost > low.emissiveBoost);
  assert.ok(high.bloomStrength > low.bloomStrength);
  assert.ok(high.sparkSpeed > low.sparkSpeed);
});

test('all camera presets, palettes, and motion modes have unique ids and finite coordinates', () => {
  const camIds = new Set(CAMERA_PRESET_LIST.map((p) => p.id));
  assert.equal(camIds.size, CAMERA_PRESET_LIST.length);
  assert.equal(CAMERA_PRESETS.orbit.autoOrbit, true);
  assert.equal(CAMERA_PRESETS.hero.autoOrbit, false);

  for (const preset of CAMERA_PRESET_LIST) {
    assert.ok(Number.isFinite(preset.position.x));
    assert.ok(Number.isFinite(preset.position.y));
    assert.ok(Number.isFinite(preset.position.z));
    assert.ok(preset.fov >= 25 && preset.fov <= 75);
  }

  const palIds = new Set(FLAME_PALETTE_LIST.map((p) => p.id));
  assert.equal(palIds.size, FLAME_PALETTE_LIST.length);

  const motionIds = new Set(MOTION_MODE_LIST.map((m) => m.id));
  assert.equal(motionIds.size, 4);
  assert.ok(motionIds.has('soaring') && motionIds.has('hover') && motionIds.has('glide') && motionIds.has('freeze'));
});

test('soaring kinematics animate wingbeats while freeze locks wing angles', () => {
  const a = evaluatePhoenixPose(0.0, 'soaring');
  const b = evaluatePhoenixPose(1.1, 'soaring');
  assert.notEqual(a.leftWing.shoulderYaw, b.leftWing.shoulderYaw);
  assert.notEqual(a.bodyHeaveY, b.bodyHeaveY);

  const f1 = evaluatePhoenixPose(0.0, 'freeze');
  const f2 = evaluatePhoenixPose(2.5, 'freeze');
  assert.equal(f1.leftWing.shoulderYaw, f2.leftWing.shoulderYaw);
  assert.equal(f1.rightWing.shoulderYaw, f2.rightWing.shoulderYaw);
  assert.equal(f1.bodyHeaveY, 0);
  // Heart pulse and crest phase remain subtly alive even when frozen
  assert.notEqual(f1.crestWavePhase, f2.crestWavePhase);
});

test('left and right wings move with exact bilateral aerodynamic symmetry', () => {
  for (const mode of ['soaring', 'hover', 'glide', 'freeze'] as const) {
    for (const t of [0, 0.45, 1.15, 2.3, 3.7]) {
      const pose = evaluatePhoenixPose(t, mode);
      assert.deepEqual(pose.leftWing, pose.rightWing, `asymmetry detected at mode=${mode}, t=${t}`);
    }
  }
});

test('full 3-joint 3D wingtip moves High-Back to Low-Forward against gravity with zero circular windmilling', () => {
  // Exact 3-joint Three.js rig matching buildPhoenix.ts (bodyGroup -> shoulder -> elbow -> wrist -> outer primary tip)
  const buildTestRig = (side: 1 | -1) => {
    const body = new THREE.Group();
    const sh = new THREE.Group();
    sh.rotation.order = 'XYZ';
    sh.position.set(side * 0.50, 0.62, 0.06);
    body.add(sh);

    const eP = sampleWingSegmentBone('shoulder', 1, side);
    const el = new THREE.Group();
    el.rotation.order = 'XYZ';
    el.position.set(eP.x, eP.y, eP.z);
    sh.add(el);

    const wP = sampleWingSegmentBone('elbow', 1, side);
    const wr = new THREE.Group();
    wr.rotation.order = 'XYZ';
    wr.position.set(wP.x, wP.y, wP.z);
    el.add(wr);

    const tBone = sampleWingSegmentBone('wrist', 0.7, side);
    const tip = new THREE.Object3D();
    tip.position.set(tBone.x + side * 3.3 * Math.cos(-0.2), tBone.y + 3.3 * Math.sin(-0.2), tBone.z);
    wr.add(tip);

    return { body, sh, el, wr, tip };
  };

  const leftRig = buildTestRig(1);
  const rightRig = buildTestRig(-1);

  const evalRig = (rig: ReturnType<typeof buildTestRig>, t: number, side: 1 | -1) => {
    const pose = evaluatePhoenixPose(t, 'soaring');
    const w = side > 0 ? pose.leftWing : pose.rightWing;
    rig.body.position.y = pose.bodyHeaveY;
    rig.body.rotation.set(pose.bodyPitch, 0, 0);
    rig.sh.rotation.set(w.shoulderPitch, side * w.shoulderYaw, side * w.shoulderRoll);
    rig.el.rotation.set(w.elbowPitch, side * w.elbowYaw, side * w.elbowRoll);
    rig.wr.rotation.set(w.wristPitch, side * w.wristYaw, side * w.wristRoll);
    rig.body.updateMatrixWorld(true);
    const tip = new THREE.Vector3();
    rig.tip.getWorldPosition(tip);
    const normal = new THREE.Vector3(0, 0, 1).transformDirection(rig.el.matrixWorld);
    return { pose, w, tip, normal };
  };

  const freq = PHOENIX_WING_FREQ.soaring;
  const samples = 64;
  const dt = (Math.PI * 2) / (freq * samples);
  const points: THREE.Vector3[] = [];
  let maxY = -Infinity;
  let minY = Infinity;
  let zAtMaxY = 0;
  let zAtMinY = 0;

  for (let i = 0; i < samples; i++) {
    const s = evalRig(leftRig, i * dt, 1);
    points.push(s.tip);
    if (s.tip.y > maxY) {
      maxY = s.tip.y;
      zAtMaxY = s.tip.z;
    }
    if (s.tip.y < minY) {
      minY = s.tip.y;
      zAtMinY = s.tip.z;
    }
  }

  // 1. Exact bilateral 3D world-space mirror symmetry across all 3 joints!
  const downL = evalRig(leftRig, (Math.PI * 0.5) / freq, 1);
  const downR = evalRig(rightRig, (Math.PI * 0.5) / freq, -1);
  assert.ok(Math.abs(downL.tip.x + downR.tip.x) < 1e-5);
  assert.ok(Math.abs(downL.tip.y - downR.tip.y) < 1e-5);
  assert.ok(Math.abs(downL.tip.z - downR.tip.z) < 1e-5);

  // 2. Strong anti-gravity vertical excursion, cleanly framed inside viewport
  assert.ok(maxY - minY > 4.5, `expected strong vertical stroke > 4.5, got ${(maxY - minY).toFixed(2)}`);
  assert.ok(maxY < 5.2 && minY > -4.5, `wingtip excursion should stay nicely framed: [${minY.toFixed(2)}, ${maxY.toFixed(2)}]`);

  // 3. CORRECT WORLD-SPACE DIRECTION: High-Back (Z < -0.8) -> Low-Forward (Z > +0.45)!
  assert.ok(zAtMaxY < -0.8, `apex wingtip must be BACK (-Z), got Z=${zAtMaxY.toFixed(2)}`);
  assert.ok(zAtMinY > 0.45, `bottom wingtip must be FORWARD (+Z), got Z=${zAtMinY.toFixed(2)}`);
  assert.ok(zAtMinY - zAtMaxY > 2.2, `downstroke must sweep clearly forward (+Z), got delta=${(zAtMinY - zAtMaxY).toFixed(2)}`);

  // 4. ZERO CIRCULAR WINDMILLING: measure max perpendicular deviation from straight YZ stroke line!
  const lineDy = maxY - minY;
  const lineDz = zAtMaxY - zAtMinY;
  const lineLen = Math.hypot(lineDy, lineDz);
  let maxPerpDev = 0;
  for (const pt of points) {
    const perp = Math.abs((pt.y - minY) * lineDz - (pt.z - zAtMinY) * lineDy) / lineLen;
    maxPerpDev = Math.max(maxPerpDev, perp);
  }
  assert.ok(
    maxPerpDev < 1.15,
    `3-joint wingtip must follow a clean straight stroke plane without circular windmilling, maxPerpDev=${maxPerpDev.toFixed(2)}`,
  );

  // 5. ANTI-GRAVITY VENTRAL NORMAL + SUBTLE UP/DOWN TWIST:
  const upL = evalRig(leftRig, (Math.PI * 1.5) / freq, 1);
  assert.ok(downL.normal.y < -0.82, `downstroke underside must push strongly DOWN (-Y), got Ny=${downL.normal.y.toFixed(2)}`);
  assert.ok(downL.normal.y < upL.normal.y - 0.08, `downstroke must twist flatter against gravity than upstroke (${downL.normal.y.toFixed(2)} vs ${upL.normal.y.toFixed(2)})`);
  assert.ok(upL.normal.y < -0.45, `upstroke twist must stay gentle without flipping over, got Ny=${upL.normal.y.toFixed(2)}`);

  // 6. Torso leans forward into flight while neck + head stay level!
  assert.ok(downL.pose.bodyPitch > 0.38 && downL.pose.bodyPitch < 0.56);
  assert.ok(Math.abs(downL.pose.bodyPitch + downL.pose.neckPitch + downL.pose.headPitch) < 0.12);

  // 7. C1 smoothness across full 2*PI cycle
  let maxPitchStep = 0;
  let maxFlapStep = 0;
  let prev = evaluatePhoenixPose(0, 'soaring').leftWing;
  for (let i = 1; i <= samples; i++) {
    const curr = evaluatePhoenixPose(i * dt, 'soaring').leftWing;
    maxPitchStep = Math.max(maxPitchStep, Math.abs(curr.shoulderPitch - prev.shoulderPitch));
    maxFlapStep = Math.max(maxFlapStep, Math.abs(curr.shoulderYaw - prev.shoulderYaw));
    prev = curr;
  }
  assert.ok(maxPitchStep < 0.05 && maxFlapStep < 0.12);
});

test('interactive impulses (wingBurst, cryPulse, tailWhip) produce physical responses', () => {
  const baseline = evaluatePhoenixPose(0.5, 'freeze', DEFAULT_INTERACTION_INPUT);
  const burst = evaluatePhoenixPose(0.5, 'freeze', {
    ...DEFAULT_INTERACTION_INPUT,
    wingBurst: 0.5,
  });
  assert.ok(burst.leftWing.downstrokeLoad > baseline.leftWing.downstrokeLoad + 0.5);
  assert.ok(burst.leftWing.alulaDeploy > baseline.leftWing.alulaDeploy + 0.5);
  assert.ok(burst.leftWing.shoulderRoll < baseline.leftWing.shoulderRoll);
  assert.ok(burst.leftWing.shoulderYaw < baseline.leftWing.shoulderYaw);
  assert.ok(burst.bodyHeaveY > baseline.bodyHeaveY + 0.2);

  const cry = evaluatePhoenixPose(0.5, 'freeze', {
    ...DEFAULT_INTERACTION_INPUT,
    cryPulse: 0.5,
  });
  assert.ok(cry.crestFlare > 0.9);
  assert.ok(cry.headPitch < baseline.headPitch - 0.15);
  assert.ok(cry.neckPitch < baseline.neckPitch - 0.15);
  assert.ok(cry.heartPulse > baseline.heartPulse + 0.2);

  // Tail whip amplifies tip undulation while keeping root anchored
  const heroPlume = TAIL_PLUME_SPECS[0];
  const rootWhip = sampleTailPlumePoint(heroPlume, 0, 1.0, false, 0.5);
  assert.equal(rootWhip.x, heroPlume.baseOffsetX);
  assert.equal(rootWhip.y, heroPlume.baseOffsetY);
  const tipCalm = sampleTailPlumePoint(heroPlume, 1, 1.0, false, 0);
  const tipWhip = sampleTailPlumePoint(heroPlume, 1, 1.0, false, 0.5);
  const delta = Math.hypot(tipWhip.x - tipCalm.x, tipWhip.y - tipCalm.y, tipWhip.z - tipCalm.z);
  assert.ok(delta > 0.15, `expected tail whip to move tip noticeably, delta=${delta}`);
});

test('computeAvianGazeAngles clamps extremes, handles NaN, and produces natural raptor head tilt', () => {
  const rightUp = computeAvianGazeAngles(0.8, 0.6);
  assert.ok(rightUp.headYaw > 0 && rightUp.neckYaw > 0);
  assert.ok(rightUp.headPitch < 0 && rightUp.neckPitch < 0);
  assert.ok(rightUp.headRoll < 0);

  const clamped = computeAvianGazeAngles(999, -999);
  const edge = computeAvianGazeAngles(1, -1);
  assert.deepEqual(clamped, edge);

  const safe = computeAvianGazeAngles(Number.NaN, Number.POSITIVE_INFINITY);
  for (const val of Object.values(safe)) {
    assert.ok(Number.isFinite(val));
  }
});

test('tail plume root remains anchored at u=0 and sweeps cleanly to u=1', () => {
  const heroPlume = TAIL_PLUME_SPECS[0];
  const rootT0 = sampleTailPlumePoint(heroPlume, 0, 0, false);
  const rootT3 = sampleTailPlumePoint(heroPlume, 0, 3.0, false);

  assert.equal(rootT0.x, heroPlume.baseOffsetX);
  assert.equal(rootT0.y, heroPlume.baseOffsetY);
  assert.equal(rootT0.z, heroPlume.baseOffsetZ);
  assert.equal(rootT0.y, rootT3.y);

  const tipT0 = sampleTailPlumePoint(heroPlume, 1, 0, false);
  const tipT1 = sampleTailPlumePoint(heroPlume, 1, 1.0, false);
  assert.ok(tipT0.x > rootT0.x + 2.0, 'tail should sweep backward/right');
  assert.notEqual(tipT0.y, tipT1.y, 'tail tip should undulate over time');

  // Ocellus plume flares wider around u=0.86 than at root
  const ocellusMid = sampleTailPlumePoint(heroPlume, 0.86, 0, false);
  assert.ok(ocellusMid.widthScale > 0.9);
});

test('wing feather layout is continuous across shoulder, elbow, and wrist with zero angle or length jumps', () => {
  const layout = computeWingFeatherLayout(30);
  assert.equal(layout.length, 30);

  let maxAngleStep = 0;
  let maxLengthStep = 0;
  let longest = layout[0];

  for (let i = 1; i < layout.length; i++) {
    const prev = layout[i - 1];
    const curr = layout[i];
    const dAngle = curr.angleFromOutward - prev.angleFromOutward;
    const dLen = Math.abs(curr.length - prev.length);

    assert.ok(dAngle > 0, `feather angle must progress monotonically outward at index ${i}`);
    maxAngleStep = Math.max(maxAngleStep, dAngle);
    maxLengthStep = Math.max(maxLengthStep, dLen);

    if (curr.length > longest.length) {
      longest = curr;
    }
  }

  assert.ok(maxAngleStep < 0.16, `unexpected angle jump across wing joints: ${maxAngleStep}`);
  assert.ok(maxLengthStep < 0.25, `unexpected length cliff across wing joints: ${maxLengthStep}`);
  assert.ok(layout[0].angleFromOutward < -1.5, 'innermost tertials should point downward-inward');
  assert.ok(layout[layout.length - 1].angleFromOutward > 0.1, 'outermost leading primary should sweep upward');
  assert.ok(
    longest.u >= 0.78 && longest.u <= 0.95 && longest.length > layout[0].length * 1.8,
    'longest hero primaries should sit near outer wingtip (P6-P9)',
  );
});

test('featherAngleToRotZ is mirrored symmetrically for left and right wings', () => {
  for (const angle of [-1.7, -1.0, -0.3, 0, 0.25]) {
    assert.equal(featherAngleToRotZ(angle, 1), -featherAngleToRotZ(angle, -1));
  }
  assert.equal(featherAngleToRotZ(0, 1), -Math.PI * 0.5);
  assert.equal(featherAngleToRotZ(0, -1), Math.PI * 0.5);
});

test('phoenix legs realistically tuck tightly back in flight (soaring/glide) and extend downward when hovering to land', () => {
  for (const t of [0, 0.5, 1.3, 2.7]) {
    const soar = evaluatePhoenixPose(t, 'soaring');
    const glide = evaluatePhoenixPose(t, 'glide');
    const hover = evaluatePhoenixPose(t, 'hover');
    const freeze = evaluatePhoenixPose(t, 'freeze');

    assert.ok(soar.legRetract >= 0.9, `soaring legs should be tucked tightly back, got ${soar.legRetract}`);
    assert.equal(glide.legRetract, 1.0, 'gliding legs must be 100% tucked back');
    assert.ok(freeze.legRetract >= 0.85, `frozen mid-flight legs should stay tucked, got ${freeze.legRetract}`);
    assert.ok(hover.legRetract <= 0.12, `hover/landing legs must extend downward, got ${hover.legRetract}`);
  }
});

test('real crossps/world-turtle-3js baked assets and 8-beat choreography are intact and aligned', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { WORLD_TURTLE_BEATS, getBeatAtTime } = await import('../world-turtle/WorldTurtleHost');

  const requiredFiles = [
    'public/world-turtle/beats.json',
    'public/world-turtle/assets/n2.bin',
    'public/world-turtle/assets/n3.bin',
    'public/world-turtle/assets/terrain.json',
    'public/world-turtle/assets/terrain_relief.bin',
    'public/world-turtle/assets/terrain_ma.bin',
    'public/world-turtle/assets/terrain_mb.bin',
    'public/world-turtle/assets/terrain_light.bin',
    'public/world-turtle/assets/turtle.json',
    'public/world-turtle/assets/turtle.bin',
    'public/world-turtle/assets/scatter.json',
    'public/world-turtle/assets/scatter.bin',
  ];

  for (const rel of requiredFiles) {
    const full = path.resolve(rel);
    assert.ok(fs.existsSync(full), `missing baked world-turtle asset: ${rel}`);
    assert.ok(fs.statSync(full).size > 32, `empty baked world-turtle asset: ${rel}`);
  }

  const beatsJson = JSON.parse(fs.readFileSync(path.resolve('public/world-turtle/beats.json'), 'utf8'));
  assert.equal(beatsJson.dur, 50);
  assert.ok(Array.isArray(beatsJson.track?.camx) && beatsJson.track.camx.length > 3000);

  assert.equal(WORLD_TURTLE_BEATS.length, 8);
  for (const beat of WORLD_TURTLE_BEATS) {
    assert.equal(getBeatAtTime(beat.heroTime).index, beat.index);
  }
  // Beat 7 (Giant Blinking Turtle Eye) triggers hover so legs extend downward ready to perch
  assert.equal(WORLD_TURTLE_BEATS[6].recommendedMotion, 'hover');
  // High-speed terrain flight beats use soaring/glide so legs stay realistically tucked back
  assert.ok(WORLD_TURTLE_BEATS[0].recommendedMotion === 'soaring');
  assert.ok(WORLD_TURTLE_BEATS[1].recommendedMotion === 'soaring');
});

test('in-flight tail plumes align symmetrically along trailing -Z and bend cleanly along a 3D trajectory spine', () => {
  const centerPlume = TAIL_PLUME_SPECS[0];
  const straightTip = sampleTailPlumePoint(centerPlume, 1, 1.0, false, 0, {
    flightFlow: 1.0,
    turnBend: 0,
    pitchBend: 0,
    tailSpread: 1.0,
    airspeed: 0.75,
  });

  // Must stream backward along -Z (not sideways along +X as in solo 3/4 portrait!)
  assert.ok(straightTip.z < -4.0, `expected trailing -Z tail tip < -4.0, got z=${straightTip.z.toFixed(2)}`);
  assert.ok(Math.abs(straightTip.x) < 1.2, `expected center tail plume centered in X, got x=${straightTip.x.toFixed(2)}`);

  // Curved 16-node local spine curving toward +X (left turn wake) must genuinely bend the plume tip toward +X!
  const curvedSpine = Array.from({ length: 16 }, (_, i) => ({
    x: (i / 15) * (i / 15) * 3.2,
    y: -(i / 15) * 0.6,
    z: -i * 0.62,
  }));
  const curvedTip = sampleTailPlumePoint(centerPlume, 1, 1.0, false, 0, {
    flightFlow: 1.0,
    turnBend: 0.4,
    pitchBend: 0,
    tailSpread: 1.0,
    airspeed: 0.75,
    localSpine: curvedSpine,
  });
  assert.ok(
    curvedTip.x > straightTip.x + 1.4,
    `expected curved trajectory spine to bend tail tip toward +X (straight=${straightTip.x.toFixed(2)}, curved=${curvedTip.x.toFixed(2)})`,
  );
});

test('full-body flight kinematics couple torso, anticipatory head/neck, wings, crest, and tail rudder to turn & airspeed', () => {
  const straight = evaluatePhoenixPose(0.8, 'soaring', DEFAULT_INTERACTION_INPUT, {
    flightFlow: 1.0,
    airspeed: 0.55,
    turnRate: 0,
    pitchRate: 0,
    headLookYaw: 0,
    headLookPitch: 0,
  });
  assert.deepEqual(straight.leftWing, straight.rightWing, 'straight flight must keep exact wing symmetry');

  const bankedDive = evaluatePhoenixPose(0.8, 'soaring', DEFAULT_INTERACTION_INPUT, {
    flightFlow: 1.0,
    airspeed: 0.96,
    turnRate: 0.95,
    pitchRate: -0.45,
    climbSlope: -0.25,
    headLookYaw: 0.48,
    headLookPitch: -0.18,
  });

  // Anticipatory neck/head gaze turns into the curve
  assert.ok(bankedDive.neckYaw > straight.neckYaw + 0.12);
  assert.ok(bankedDive.headYaw > straight.headYaw + 0.15);
  // Asymmetric aerodynamic wing trim during turn
  assert.notEqual(bankedDive.leftWing.shoulderRoll, bankedDive.rightWing.shoulderRoll);
  // Crest sweeps back harder at high dive airspeed & bends with turn
  assert.ok(bankedDive.crestSweepBack > straight.crestSweepBack + 0.15);
  assert.ok(Math.abs(bankedDive.crestTurnBend) > 0.05);
  // Tail rudder responds to turn, streamlines in straight high-speed dive, and fans wide in hover
  assert.ok(Math.abs(bankedDive.tailYaw) > 0.08);
  const straightDive = evaluatePhoenixPose(0.8, 'soaring', DEFAULT_INTERACTION_INPUT, {
    flightFlow: 1.0,
    airspeed: 0.98,
    turnRate: 0,
  });
  const hoverFlare = evaluatePhoenixPose(0.8, 'hover', DEFAULT_INTERACTION_INPUT, {
    flightFlow: 1.0,
    airspeed: 0.2,
    turnRate: 0,
  });
  assert.ok(straightDive.tailSpread < straight.tailSpread);
  assert.ok(hoverFlare.tailSpread > straight.tailSpread);
});

test('3D leg forward kinematics keep tucked thighs, shins, feet, and all claws strictly under the belly (never bent onto back)', () => {
  const measureLegWorld = (
    pose: ReturnType<typeof evaluatePhoenixPose>,
    side: 1 | -1,
    tuckSign: number,
  ) => {
    const isRaisedSide = side < 0;
    const lp = computePhoenixLegPose(
      pose.legRetract,
      pose.bodyPitch,
      pose.talonTuck,
      side,
      isRaisedSide,
      tuckSign,
    );

    const body = new THREE.Group();
    body.rotation.set(pose.bodyPitch, 0, 0);

    const hip = new THREE.Group();
    hip.position.set(lp.hipX, lp.hipY, lp.hipZ);
    hip.rotation.set(lp.hipRotX, lp.hipRotY, lp.hipRotZ);
    body.add(hip);

    const shin = new THREE.Group();
    shin.position.set(side * 0.05, -0.45, -0.04);
    shin.rotation.x = lp.shinRotX;
    hip.add(shin);

    const foot = new THREE.Group();
    foot.position.set(side * 0.04, -0.65, 0.46);
    foot.rotation.x = lp.footRotX;
    shin.add(foot);

    const toeSpecs = [
      { yaw: -0.58, len: 0.44, curl: 1.18, pitch: 0.06, isRear: false },
      { yaw: 0.0, len: 0.56, curl: 1.24, pitch: -0.02, isRear: false },
      { yaw: 0.58, len: 0.44, curl: 1.18, pitch: 0.06, isRear: false },
      { yaw: Math.PI, len: 0.40, curl: 1.14, pitch: 0.10, isRear: true },
    ];
    const clawTipNodes: THREE.Object3D[] = [];
    for (const toe of toeSpecs) {
      const holder = new THREE.Group();
      holder.rotation.order = 'YXZ';
      holder.rotation.set(
        toe.pitch + (toe.isRear ? lp.rearToeDeltaX : lp.frontToeDeltaX),
        toe.yaw,
        0,
      );
      foot.add(holder);
      const knuckle = new THREE.Object3D();
      knuckle.position.set(0, -0.26 * toe.curl, toe.len * 0.94);
      holder.add(knuckle);
      const tip = new THREE.Object3D();
      tip.position.set(0, -0.58 * toe.curl, toe.len * 0.72);
      holder.add(tip);
      clawTipNodes.push(knuckle, tip);
    }

    body.updateMatrixWorld(true);
    const hipW = new THREE.Vector3();
    const hockW = new THREE.Vector3();
    const footW = new THREE.Vector3();
    hip.getWorldPosition(hipW);
    shin.getWorldPosition(hockW);
    foot.getWorldPosition(footW);
    const tipsW = clawTipNodes.map((n) => n.getWorldPosition(new THREE.Vector3()));
    return { hipW, hockW, footW, tipsW };
  };

  // Test soaring, gliding, and steep high-speed dive across both legs
  const flightPoses = [
    evaluatePhoenixPose(0.5, 'soaring', DEFAULT_INTERACTION_INPUT, { flightFlow: 1, airspeed: 0.65 }),
    evaluatePhoenixPose(1.1, 'glide', DEFAULT_INTERACTION_INPUT, { flightFlow: 1, airspeed: 0.9 }),
    evaluatePhoenixPose(1.7, 'soaring', DEFAULT_INTERACTION_INPUT, {
      flightFlow: 1,
      airspeed: 1.0,
      climbPitch: 0.25,
    }),
  ];

  for (const pose of flightPoses) {
    for (const [side, sign] of [
      [1, 1],
      [-1, -0.8],
    ] as const) {
      const m = measureLegWorld(pose, side, sign);
      // Every joint must sit strictly below the torso belly line and trail monotonically backward
      assert.ok(m.hockW.y < m.hipW.y - 0.15, `hock must sit below hip: ${m.hockW.y} vs ${m.hipW.y}`);
      assert.ok(m.footW.y < m.hockW.y - 0.05, `foot must sit below hock (never angled up into back): ${m.footW.y} vs ${m.hockW.y}`);
      assert.ok(m.footW.y < -0.75, `tucked foot must stay cleanly beneath belly: ${m.footW.y}`);
      assert.ok(m.footW.z < m.hockW.z - 0.45 && m.hockW.z < m.hipW.z - 0.15, 'tucked leg must trail smoothly backward along -Z');
      for (const tip of m.tipsW) {
        assert.ok(
          tip.y < -0.50,
          `every tucked toe/claw point must stay strictly beneath the belly/tail, got y=${tip.y.toFixed(3)}`,
        );
      }
    }
  }

  // Hovering/landing must extend feet strongly downward and forward
  const hoverPose = evaluatePhoenixPose(0.5, 'hover', DEFAULT_INTERACTION_INPUT, { flightFlow: 1, airspeed: 0.15 });
  const hoverLeft = measureLegWorld(hoverPose, 1, 1);
  assert.ok(hoverLeft.footW.y < -1.35, `hovering foot should reach far downward: ${hoverLeft.footW.y}`);
  assert.ok(hoverLeft.footW.z > 0.15, `hovering foot should reach forward to perch: ${hoverLeft.footW.z}`);
});

test('camera-relative Phoenix tracking stays rock-steady with zero snaps or near-plane clipping across real Beat 7–8 6,149 m/s cosmic pullback', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const B = JSON.parse(fs.readFileSync(path.resolve('public/world-turtle/beats.json'), 'utf8'));
  const K = B.track;
  const hz = B.hz;
  const t0 = B.t0;
  const n = K.camx.length;
  const at = (t: number) => {
    const u = Math.min(Math.max((t - t0) * hz, 0), n - 1.001);
    const i = Math.floor(u);
    const f = u - i;
    const lerpK = (arr: number[]) => arr[i] + (arr[i + 1] - arr[i]) * f;
    const camP = new THREE.Vector3(lerpK(K.camx), lerpK(K.camy), lerpK(K.camz));
    const camQ = new THREE.Quaternion(lerpK(K.qx), lerpK(K.qy), lerpK(K.qz), lerpK(K.qw)).normalize();
    return { camP, camQ };
  };

  const state: CameraRelativePosState = { offsetX: 0, offsetY: 0, offsetZ: 0, initialized: false };
  const camFwd = new THREE.Vector3();
  const camRight = new THREE.Vector3();
  const camUp = new THREE.Vector3();
  const desired = new THREE.Vector3();
  const prevRel = new THREE.Vector3();
  const curRel = new THREE.Vector3();

  let minFwdDist = Infinity;
  let maxFwdDist = -Infinity;
  let maxRelJumpPerFrame = 0;
  let stepIndex = 0;

  for (let tc = 29.0; tc <= 42.8; tc += 0.016 * 0.78) {
    const { camP, camQ } = at(tc);
    camFwd.set(0, 0, -1).applyQuaternion(camQ).normalize();
    camRight.set(1, 0, 0).applyQuaternion(camQ).normalize();
    camUp.set(0, 1, 0).applyQuaternion(camQ).normalize();

    const dist = tc < 33.2 ? 58.0 : 74.0;
    desired
      .copy(camP)
      .addScaledVector(camFwd, dist)
      .addScaledVector(camRight, -14.0 + Math.sin((tc - 33.0) * 0.45) * 4.0)
      .addScaledVector(camUp, 6.2 + Math.cos((tc - 33.0) * 0.52) * 2.4);

    const pos = stepCameraRelativePhoenixPosition(state, camP, desired, 0.016, false, 10.0);
    curRel.set(pos.x - camP.x, pos.y - camP.y, pos.z - camP.z);
    const fwdDist = curRel.dot(camFwd);

    if (fwdDist < minFwdDist) minFwdDist = fwdDist;
    if (fwdDist > maxFwdDist) maxFwdDist = fwdDist;
    if (stepIndex > 0) {
      const jump = curRel.distanceTo(prevRel);
      if (jump > maxRelJumpPerFrame) maxRelJumpPerFrame = jump;
    }
    prevRel.copy(curRel);
    stepIndex++;
  }

  assert.ok(minFwdDist > 52.0, `Phoenix must never lag behind near plane (got minFwdDist=${minFwdDist.toFixed(1)}m)`);
  assert.ok(maxFwdDist < 80.0, `Phoenix must never lag far away during cosmic pullback (got maxFwdDist=${maxFwdDist.toFixed(1)}m)`);
  assert.ok(maxRelJumpPerFrame < 4.5, `Phoenix must never snap/flash relative to camera (got maxRelJump=${maxRelJumpPerFrame.toFixed(2)}m)`);
});





