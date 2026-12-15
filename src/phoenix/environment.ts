import * as THREE from 'three';
import { FlamePalette, PhoenixActionType, computeLightingScale } from './presets';
import {
  SharedPhoenixUniforms,
  createEmberParticleMaterial,
  createSkyDomeMaterial,
} from './shaders';

export interface PhoenixEnvironment {
  skyDome: THREE.Mesh;
  peaksGroup: THREE.Group;
  emberPoints: THREE.Points;
  emberMaterial: THREE.ShaderMaterial;
  lights: {
    hemi: THREE.HemisphereLight;
    key: THREE.DirectionalLight;
    rim: THREE.DirectionalLight;
    core: THREE.PointLight;
    underwing: THREE.PointLight;
    crown: THREE.PointLight;
    tail: THREE.PointLight;
  };
  update: (
    dt: number,
    t: number,
    flameIntensity: number,
    heartPulse: number,
    tailTips: THREE.Vector3[],
    leftWingTip: THREE.Vector3,
    rightWingTip: THREE.Vector3,
    envMix: number,
    downstrokeLoad?: number,
    phoenixOrigin?: THREE.Vector3,
    phoenixScale?: number,
  ) => void;
  triggerBurst: (
    action: PhoenixActionType,
    headPos: THREE.Vector3,
    leftWingTip: THREE.Vector3,
    rightWingTip: THREE.Vector3,
    tailTips: THREE.Vector3[],
  ) => void;
  applyPalette: (palette: FlamePalette, flameIntensity: number) => void;
  dispose: () => void;
}

const PARTICLE_COUNT = 820;
const TAIL_POOL_END = 340;
const WING_POOL_END = 640;

/** Deterministic pseudo-random helper for mountain ridgelines */
function mountainHeight(angle: number, ringRadius: number, seed: number): number {
  const n1 = Math.sin(angle * 3.0 + seed) * 1.4;
  const n2 = Math.sin(angle * 7.0 - seed * 1.7) * 0.85;
  const n3 = Math.cos(angle * 13.0 + seed * 0.5) * 0.45;
  const n4 = Math.sin(angle * 23.0 - seed * 2.1) * 0.22;
  const peak = Math.max(0, n1 + n2 + n3 + n4 + 1.1);
  // Taller craggy silhouettes flanking left & right foreground sides as in reference
  const flankBoost = Math.pow(Math.abs(Math.sin(angle)), 2.2) * 2.4;
  return (peak + flankBoost) * (ringRadius < 20 ? 1.15 : 0.88);
}

function buildMountainRange(disposables: { dispose: () => void }[]): THREE.Group {
  const group = new THREE.Group();
  group.name = 'VolcanicPeaksGroup';

  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x161926,
    roughness: 0.92,
    metalness: 0.08,
    flatShading: true,
  });
  disposables.push(rockMat);

  const farRockMat = new THREE.MeshStandardMaterial({
    color: 0x0e111d,
    roughness: 0.96,
    metalness: 0.04,
    flatShading: true,
  });
  disposables.push(farRockMat);

  const buildRidgeRing = (
    radius: number,
    baseY: number,
    radialDepth: number,
    segments: number,
    seed: number,
    mat: THREE.Material,
  ) => {
    const geom = new THREE.BufferGeometry();
    const positions: number[] = [];
    const indices: number[] = [];

    // 3 rings: inner valley skirt, jagged crest ridge, outer base skirt
    for (let i = 0; i <= segments; i++) {
      const u = i / segments;
      const angle = u * Math.PI * 2;
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);
      const h = mountainHeight(angle, radius, seed);

      // Inner skirt
      positions.push(ca * (radius - radialDepth), baseY - 2.4, sa * (radius - radialDepth));
      // Jagged ridge peak
      positions.push(ca * radius, baseY + h, sa * radius);
      // Outer skirt
      positions.push(ca * (radius + radialDepth * 1.4), baseY - 3.2, sa * (radius + radialDepth * 1.4));
    }

    for (let i = 0; i < segments; i++) {
      const r0 = i * 3;
      const r1 = (i + 1) * 3;
      // Inner slope facing viewer
      indices.push(r0, r1, r0 + 1);
      indices.push(r1, r1 + 1, r0 + 1);
      // Outer slope
      indices.push(r0 + 1, r1 + 1, r0 + 2);
      indices.push(r1 + 1, r1 + 2, r0 + 2);
    }

    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    disposables.push(geom);

    const mesh = new THREE.Mesh(geom, mat);
    mesh.receiveShadow = false;
    group.add(mesh);
  };

  // Mid-distance craggy volcanic mountain range framing bottom left/right
  buildRidgeRing(21.0, -9.2, 4.8, 84, 1.3, rockMat);
  // Distant alpine skyline
  buildRidgeRing(33.0, -8.8, 6.8, 96, 4.7, farRockMat);

  // Subtle low valley mist disc
  const mistGeom = new THREE.CircleGeometry(36, 48);
  mistGeom.rotateX(-Math.PI / 2);
  const mistMat = new THREE.MeshBasicMaterial({
    color: 0x151420,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  disposables.push(mistGeom, mistMat);
  const mistMesh = new THREE.Mesh(mistGeom, mistMat);
  mistMesh.position.y = -9.0;
  group.add(mistMesh);

  return group;
}

export function createPhoenixEnvironment(
  scene: THREE.Scene,
  sharedUniforms: SharedPhoenixUniforms,
  palette: FlamePalette,
  flameIntensity: number,
  isSoftwareGl: boolean,
): PhoenixEnvironment {
  const disposables: { dispose: () => void }[] = [];

  // 1. Starry Backlit Storm Cloud Sky Dome
  const skyGeom = new THREE.SphereGeometry(64, 32, 24);
  const skyMat = createSkyDomeMaterial(sharedUniforms);
  disposables.push(skyGeom, skyMat);
  const skyDome = new THREE.Mesh(skyGeom, skyMat);
  skyDome.frustumCulled = false;
  scene.add(skyDome);

  // 2. Dark Volcanic Mountain Peaks & Valley Mist
  const peaksGroup = buildMountainRange(disposables);
  scene.add(peaksGroup);

  // 3. Dramatic Point-Light & Warm/Cool Studio Rig
  const scale = computeLightingScale(flameIntensity);

  // Cool midnight-blue sky vs dark ember-earth hemisphere fill
  const hemi = new THREE.HemisphereLight(0x526fa8, 0x240c08, 0.78);
  scene.add(hemi);

  // Warm golden-amber directional key light (single shadow caster on GPU)
  const key = new THREE.DirectionalLight(palette.keyLightHex, 2.5);
  key.position.set(5.5, 8.2, 6.4);
  key.castShadow = !isSoftwareGl;
  if (!isSoftwareGl) {
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 1.0;
    key.shadow.camera.far = 26;
    const d = 7.2;
    key.shadow.camera.left = -d;
    key.shadow.camera.right = d;
    key.shadow.camera.top = d;
    key.shadow.camera.bottom = -d;
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.025;
  }
  scene.add(key);

  // Cool indigo rim light separating dark crimson feather edges from night background
  const rim = new THREE.DirectionalLight(palette.rimLightHex, 1.35);
  rim.position.set(-7.5, 4.5, -6.0);
  scene.add(rim);

  // 4 Dramatic flickering fire point lights
  const core = new THREE.PointLight(palette.coreLightHex, scale.coreLight, 18, 1.5);
  core.position.set(0.35, -0.35, -0.55);
  scene.add(core);

  const underwing = new THREE.PointLight(palette.keyLightHex, scale.underwingLight, 15, 1.6);
  underwing.position.set(-0.4, -0.95, 1.45);
  scene.add(underwing);

  const crown = new THREE.PointLight(palette.eyeHex, 4.2 * flameIntensity, 7, 1.8);
  crown.position.set(-0.85, 2.15, 0.75);
  scene.add(crown);

  const tail = new THREE.PointLight(palette.coreLightHex, 6.2 * flameIntensity, 12, 1.7);
  tail.position.set(2.3, -1.75, -0.7);
  scene.add(tail);

  // 4. Multi-Pool Radiant Golden & Crimson Ember Particle System
  const positions = new Float32Array(PARTICLE_COUNT * 3);
  const velocities = new Float32Array(PARTICLE_COUNT * 3);
  const ages = new Float32Array(PARTICLE_COUNT);
  const lifetimes = new Float32Array(PARTICLE_COUNT);
  const sizes = new Float32Array(PARTICLE_COUNT);
  const colorMixes = new Float32Array(PARTICLE_COUNT);
  const phases = new Float32Array(PARTICLE_COUNT);
  const angles = new Float32Array(PARTICLE_COUNT);
  const stretches = new Float32Array(PARTICLE_COUNT);

  const defaultOrigin = new THREE.Vector3(0, 0, 0);

  const spawnParticle = (
    i: number,
    tailTips: THREE.Vector3[] | null,
    leftTip: THREE.Vector3 | null,
    rightTip: THREE.Vector3 | null,
    initialSpread = false,
    origin: THREE.Vector3 = defaultOrigin,
    pScale = 1.0,
  ) => {
    const i3 = i * 3;
    const ox = origin.x;
    const oy = origin.y;
    const oz = origin.z;
    const s = pScale;

    phases[i] = Math.random();
    lifetimes[i] = 1.3 + Math.random() * 2.1;
    ages[i] = initialSpread ? Math.random() * lifetimes[i] : 0;

    if (i < TAIL_POOL_END) {
      // Pool A: Dense trailing radiant ember streaks streaming along the tail plumes
      const tipIdx = tailTips && tailTips.length > 0 ? i % tailTips.length : -1;
      const fracAlongTail = Math.random();
      if (tipIdx >= 0 && tailTips) {
        const tip = tailTips[tipIdx];
        positions[i3] = THREE.MathUtils.lerp(ox, tip.x, fracAlongTail) + (Math.random() - 0.5) * 0.65 * s;
        positions[i3 + 1] = THREE.MathUtils.lerp(oy - 0.4 * s, tip.y, fracAlongTail) + (Math.random() - 0.5) * 0.65 * s;
        positions[i3 + 2] = THREE.MathUtils.lerp(oz, tip.z, fracAlongTail) + (Math.random() - 0.5) * 0.55 * s;
      } else {
        positions[i3] = ox + (0.4 + Math.random() * 3.8) * s;
        positions[i3 + 1] = oy + (-0.5 - Math.random() * 2.8) * s;
        positions[i3 + 2] = oz + (-0.3 + (Math.random() - 0.5) * 1.4) * s;
      }
      velocities[i3] = (0.85 + Math.random() * 1.15) * s;
      velocities[i3 + 1] = (-0.25 + (Math.random() - 0.3) * 0.85) * s;
      velocities[i3 + 2] = (-0.35 + (Math.random() - 0.5) * 0.65) * s;
      sizes[i] = (0.24 + Math.random() * 0.52) * Math.max(0.62, s);
      colorMixes[i] = Math.random() > 0.3 ? 0.55 + Math.random() * 0.45 : Math.random() * 0.35;
      stretches[i] = 1.9 + Math.random() * 1.6;
      angles[i] = -0.35 + (Math.random() - 0.5) * 0.45;
    } else if (i < WING_POOL_END) {
      // Pool B: Wingtip vortices, leading-edge wing fire sparks, & torso sparks
      const mode = i % 3;
      if (mode === 0 && leftTip) {
        positions[i3] = leftTip.x + (Math.random() - 0.5) * 1.4 * s;
        positions[i3 + 1] = leftTip.y + (Math.random() - 0.5) * 1.2 * s;
        positions[i3 + 2] = leftTip.z + (Math.random() - 0.5) * 0.85 * s;
      } else if (mode === 1 && rightTip) {
        positions[i3] = rightTip.x + (Math.random() - 0.5) * 1.4 * s;
        positions[i3 + 1] = rightTip.y + (Math.random() - 0.5) * 1.1 * s;
        positions[i3 + 2] = rightTip.z + (Math.random() - 0.5) * 0.85 * s;
      } else {
        positions[i3] = ox + (Math.random() - 0.5) * 3.2 * s;
        positions[i3 + 1] = oy + (-0.5 + Math.random() * 2.8) * s;
        positions[i3 + 2] = oz + (Math.random() - 0.5) * 1.6 * s;
      }
      velocities[i3] = (0.45 + (Math.random() - 0.25) * 0.95) * s;
      velocities[i3 + 1] = (0.45 + Math.random() * 1.05) * s;
      velocities[i3 + 2] = (-0.25 + (Math.random() - 0.5) * 0.6) * s;
      sizes[i] = (0.18 + Math.random() * 0.42) * Math.max(0.62, s);
      colorMixes[i] = Math.random();
      stretches[i] = 1.4 + Math.random() * 1.2;
      angles[i] = 0.45 + (Math.random() - 0.5) * 0.6;
    } else {
      // Pool C: Wide cinematic foreground/midground glowing bokeh embers around the phoenix
      const spread = s < 0.7 ? 10.5 : 12.5;
      positions[i3] = ox + (Math.random() - 0.48) * spread;
      positions[i3 + 1] = oy + (Math.random() - 0.5) * (spread * 0.65);
      positions[i3 + 2] = oz + (Math.random() - 0.5) * (spread * 0.65);
      velocities[i3] = (0.35 + Math.random() * 0.55) * s;
      velocities[i3 + 1] = (0.2 + (Math.random() - 0.3) * 0.45) * s;
      velocities[i3 + 2] = (Math.random() - 0.5) * 0.25 * s;
      sizes[i] = (0.14 + Math.random() * 0.34) * Math.max(0.65, s);
      colorMixes[i] = Math.random() > 0.4 ? 0.65 + Math.random() * 0.35 : Math.random() * 0.3;
      stretches[i] = 1.15 + Math.random() * 0.9;
      angles[i] = -0.2 + (Math.random() - 0.5) * 0.6;
    }

    if (initialSpread) {
      const advance = ages[i] * 0.55;
      positions[i3] += velocities[i3] * advance;
      positions[i3 + 1] += velocities[i3 + 1] * advance;
      positions[i3 + 2] += velocities[i3 + 2] * advance;
    }
  };

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    spawnParticle(i, null, null, null, true, defaultOrigin, 1.0);
  }

  const emberGeom = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  const sizeAttr = new THREE.BufferAttribute(sizes, 1);
  const colorAttr = new THREE.BufferAttribute(colorMixes, 1);
  const phaseAttr = new THREE.BufferAttribute(phases, 1);
  const angleAttr = new THREE.BufferAttribute(angles, 1);
  const stretchAttr = new THREE.BufferAttribute(stretches, 1);

  emberGeom.setAttribute('position', posAttr);
  emberGeom.setAttribute('aSize', sizeAttr);
  emberGeom.setAttribute('aColorMix', colorAttr);
  emberGeom.setAttribute('aPhase', phaseAttr);
  emberGeom.setAttribute('aAngle', angleAttr);
  emberGeom.setAttribute('aStretch', stretchAttr);

  const emberMaterial = createEmberParticleMaterial(sharedUniforms);
  disposables.push(emberGeom, emberMaterial);

  const emberPoints = new THREE.Points(emberGeom, emberMaterial);
  emberPoints.frustumCulled = false;
  emberPoints.renderOrder = 5;
  scene.add(emberPoints);

  // Per-frame update with wing downwash vortex coupling & world-space phoenix tracking
  const update = (
    dt: number,
    t: number,
    intensity: number,
    heartPulse: number,
    tailTips: THREE.Vector3[],
    leftWingTip: THREE.Vector3,
    rightWingTip: THREE.Vector3,
    envMix: number,
    downstrokeLoad = 0,
    phoenixOrigin: THREE.Vector3 = defaultOrigin,
    phoenixScale = 1.0,
  ) => {
    const lScale = computeLightingScale(intensity);
    const flicker1 = 0.9 + 0.1 * Math.sin(t * 11.3) * Math.cos(t * 6.7);
    const flicker2 = 0.92 + 0.08 * Math.sin(t * 8.4 + 1.4);

    // Track flying Phoenix with its local warm firelight pool so it illuminates World Turtle landmarks!
    const worldBoost = phoenixScale < 0.7 ? 1.85 : 1.0;
    core.position.set(
      phoenixOrigin.x + 0.35 * phoenixScale,
      phoenixOrigin.y - 0.35 * phoenixScale,
      phoenixOrigin.z - 0.55 * phoenixScale,
    );
    core.distance = phoenixScale < 0.7 ? 32 : 18;
    core.intensity = lScale.coreLight * heartPulse * flicker1 * worldBoost;

    underwing.position.set(
      phoenixOrigin.x - 0.4 * phoenixScale,
      phoenixOrigin.y - 0.95 * phoenixScale,
      phoenixOrigin.z + 1.45 * phoenixScale,
    );
    underwing.distance = phoenixScale < 0.7 ? 24 : 15;
    underwing.intensity = lScale.underwingLight * flicker2 * (1 + downstrokeLoad * 0.25) * worldBoost;

    crown.position.set(
      phoenixOrigin.x - 0.85 * phoenixScale,
      phoenixOrigin.y + 2.15 * phoenixScale,
      phoenixOrigin.z + 0.75 * phoenixScale,
    );
    crown.intensity = 4.2 * intensity * heartPulse;

    tail.position.set(
      phoenixOrigin.x + 2.3 * phoenixScale,
      phoenixOrigin.y - 1.75 * phoenixScale,
      phoenixOrigin.z - 0.7 * phoenixScale,
    );
    tail.intensity = 6.2 * intensity * flicker2;

    // Show/hide volcanic peaks cleanly with environment mode
    peaksGroup.visible = envMix > 0.45;

    // Advance ember sparks with swirling turbulence & real physical wing downwash
    const step = Math.min(0.06, dt) * lScale.sparkSpeed;
    const downwash = Math.max(0, Math.min(1, downstrokeLoad));
    const maxDistSq = (phoenixScale < 0.7 ? 26 : 40) ** 2;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const i3 = i * 3;
      ages[i] += step;
      const dx = positions[i3] - phoenixOrigin.x;
      const dy = positions[i3 + 1] - phoenixOrigin.y;
      const dz = positions[i3 + 2] - phoenixOrigin.z;
      const tooFar = dx * dx + dy * dy + dz * dz > maxDistSq;

      if (ages[i] >= lifetimes[i] || tooFar) {
        spawnParticle(i, tailTips, leftWingTip, rightWingTip, false, phoenixOrigin, phoenixScale);
        continue;
      }

      const p = phases[i] * 6.283;
      const swirlX = Math.sin(t * 2.1 + p + positions[i3 + 1] * 0.7) * 0.35 * phoenixScale;
      const swirlY = Math.cos(t * 1.9 + p + positions[i3] * 0.6) * 0.32 * phoenixScale;
      const swirlZ = Math.sin(t * 1.6 + p * 1.3) * 0.28 * phoenixScale;

      // Wing-pool sparks react physically to downward anti-gravity air wash & outward tip vortices!
      if (i >= TAIL_POOL_END && i < WING_POOL_END && downwash > 0.05) {
        velocities[i3 + 1] -= downwash * 2.45 * step * phoenixScale;
        velocities[i3 + 2] -= downwash * 1.15 * step * phoenixScale;
        velocities[i3] += Math.sign(dx || 1) * downwash * 0.55 * step * phoenixScale;
      }

      positions[i3] += (velocities[i3] + swirlX) * step;
      positions[i3 + 1] += (velocities[i3 + 1] + swirlY) * step;
      positions[i3 + 2] += (velocities[i3 + 2] + swirlZ) * step;

      // Gentle upward thermal buoyancy
      velocities[i3 + 1] += 0.16 * step * phoenixScale;

      // Update spark streak orientation to match flight vector
      angles[i] = Math.atan2(velocities[i3 + 1] + swirlY, velocities[i3] + swirlX);
    }

    posAttr.needsUpdate = true;
    angleAttr.needsUpdate = true;
  };

  // Interactive spark burst emitter for clicks & action triggers
  const triggerBurst = (
    action: PhoenixActionType,
    headPos: THREE.Vector3,
    leftWingTip: THREE.Vector3,
    rightWingTip: THREE.Vector3,
    tailTips: THREE.Vector3[],
  ) => {
    const startIdx = action === 'tailWhip' ? 0 : TAIL_POOL_END;
    const count = 135;
    for (let k = 0; k < count; k++) {
      const i = (startIdx + k * 2) % PARTICLE_COUNT;
      const i3 = i * 3;
      ages[i] = 0;
      lifetimes[i] = 1.0 + Math.random() * 1.4;
      colorMixes[i] = 0.65 + Math.random() * 0.35;
      sizes[i] = 0.34 + Math.random() * 0.56;
      stretches[i] = 2.2 + Math.random() * 1.8;

      if (action === 'phoenixCry') {
        const theta = Math.random() * Math.PI * 2;
        const elev = (Math.random() - 0.25) * 1.4;
        const speed = 2.2 + Math.random() * 2.8;
        positions[i3] = headPos.x + (Math.random() - 0.5) * 0.45;
        positions[i3 + 1] = headPos.y + 0.25 + (Math.random() - 0.5) * 0.45;
        positions[i3 + 2] = headPos.z + (Math.random() - 0.5) * 0.45;
        velocities[i3] = Math.cos(theta) * speed;
        velocities[i3 + 1] = Math.sin(elev) * speed + 1.1;
        velocities[i3 + 2] = Math.sin(theta) * speed * 0.7;
      } else if (action === 'tailWhip') {
        const tip = tailTips[k % Math.max(1, tailTips.length)];
        const frac = 0.3 + Math.random() * 0.7;
        positions[i3] = THREE.MathUtils.lerp(0.4, tip ? tip.x : 3.5, frac) + (Math.random() - 0.5) * 0.5;
        positions[i3 + 1] = THREE.MathUtils.lerp(-0.8, tip ? tip.y : -2.0, frac) + (Math.random() - 0.5) * 0.5;
        positions[i3 + 2] = THREE.MathUtils.lerp(-0.3, tip ? tip.z : 0.0, frac) + (Math.random() - 0.5) * 0.5;
        velocities[i3] = 2.4 + Math.random() * 2.6;
        velocities[i3 + 1] = (Math.random() - 0.3) * 2.2;
        velocities[i3 + 2] = (Math.random() - 0.5) * 1.4;
      } else {
        // Wing Gust: powerful downward-and-outward aerodynamic vortex burst from both wingtips!
        const isLeft = k % 2 === 0;
        const tip = isLeft ? leftWingTip : rightWingTip;
        const spanFrac = 0.45 + Math.random() * 0.55;
        positions[i3] = tip.x * spanFrac + (Math.random() - 0.5) * 0.75;
        positions[i3 + 1] = tip.y * spanFrac + (Math.random() - 0.5) * 0.65;
        positions[i3 + 2] = tip.z + (Math.random() - 0.5) * 0.6;
        velocities[i3] = (isLeft ? 1 : -1) * (1.5 + Math.random() * 2.4);
        velocities[i3 + 1] = -2.2 - Math.random() * 2.1;
        velocities[i3 + 2] = -1.2 + (Math.random() - 0.5) * 1.2;
      }
      angles[i] = Math.atan2(velocities[i3 + 1], velocities[i3]);
    }
    posAttr.needsUpdate = true;
    sizeAttr.needsUpdate = true;
    colorAttr.needsUpdate = true;
    stretchAttr.needsUpdate = true;
    angleAttr.needsUpdate = true;
  };

  const applyPalette = (pal: FlamePalette, intensity: number) => {
    const lScale = computeLightingScale(intensity);
    key.color.setHex(pal.keyLightHex);
    rim.color.setHex(pal.rimLightHex);
    core.color.setHex(pal.coreLightHex);
    core.intensity = lScale.coreLight;
    underwing.color.setHex(pal.keyLightHex);
    underwing.intensity = lScale.underwingLight;
    crown.color.setHex(pal.eyeHex);
    tail.color.setHex(pal.coreLightHex);
  };

  const dispose = () => {
    for (const d of disposables) {
      d.dispose();
    }
  };

  return {
    skyDome,
    peaksGroup,
    emberPoints,
    emberMaterial,
    lights: { hemi, key, rim, core, underwing, crown, tail },
    update,
    triggerBurst,
    applyPalette,
    dispose,
  };
}
