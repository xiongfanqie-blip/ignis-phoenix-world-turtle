import * as THREE from 'three';
import {
  TAIL_PLUME_SPECS,
  TailPlumeSpec,
  TailTrajectoryInput,
  PhoenixPoseState,
  computePhoenixLegPose,
  sampleTailPlumePoint,
} from './kinematics';
import { FlamePalette } from './presets';
import {
  SharedPhoenixUniforms,
  createVolumetricFlameMaterial,
  enhanceFeatherMaterialWithSSS,
} from './shaders';
import { PhoenixTextureBundle } from './textures';
import {
  WingSegmentId,
  computeWingFeatherLayout,
  featherAngleToRotZ,
  sampleWingSegmentBone,
} from './wingAnatomy';

export interface AnimatedFlightFeather {
  mesh: THREE.Mesh;
  u: number;
  isPrimary: boolean;
  baseRotX: number;
  baseRotY: number;
  baseRotZ: number;
  index: number;
}

export interface AnimatedAlulaFeather {
  mesh: THREE.Mesh;
  baseRotX: number;
  baseRotY: number;
  baseRotZ: number;
  index: number;
}

export interface AnimatedCovertFeather {
  mesh: THREE.Mesh;
  u: number;
  baseRotX: number;
  baseRotZ: number;
}

export interface WingRig {
  shoulder: THREE.Group;
  elbow: THREE.Group;
  wrist: THREE.Group;
  side: 1 | -1; // +1 = bird's left wing (viewer's right), -1 = bird's right wing (viewer's left)
  flightFeathers: AnimatedFlightFeather[];
  alulaFeathers: AnimatedAlulaFeather[];
  covertFeathers: AnimatedCovertFeather[];
}

export interface TailPlumeMesh {
  spec: TailPlumeSpec;
  geometry: THREE.BufferGeometry;
  mesh: THREE.Mesh;
  segmentsL: number;
}

export interface LegRig {
  hip: THREE.Group;
  shin: THREE.Group;
  foot: THREE.Group;
  toes: { group: THREE.Group; basePitch: number; isRear: boolean }[];
  side: 1 | -1;
  isRaisedSide: boolean;
}

export interface PhoenixRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  neckGroup: THREE.Group;
  headGroup: THREE.Group;
  crestGroup: THREE.Group;
  crestFeathers: { mesh: THREE.Mesh; baseRotX: number; baseRotZ: number; phase: number }[];
  leftWing: WingRig;
  rightWing: WingRig;
  leftLeg: LegRig;
  rightLeg: LegRig;
  tailGroup: THREE.Group;
  tailPlumes: TailPlumeMesh[];
  tailFlameRibbons: TailPlumeMesh[];
  coreHaloSprites: THREE.Sprite[];
  eyeMaterials: THREE.MeshStandardMaterial[];
  eyeHaloSprites: THREE.Sprite[];
  updatePose: (
    pose: PhoenixPoseState,
    t: number,
    frozen: boolean,
    flameIntensity: number,
    tailLocalSpine?: ReadonlyArray<{ x: number; y: number; z: number }>,
  ) => void;
  applyPalette: (palette: FlamePalette) => void;
  getWorldTailTipPositions: (out: THREE.Vector3[]) => void;
  getWorldWingTipPositions: (leftOut: THREE.Vector3, rightOut: THREE.Vector3) => void;
  getWorldHeadPosition: (out: THREE.Vector3) => void;
  dispose: () => void;
}

const _p0 = new THREE.Vector3();
const _p1 = new THREE.Vector3();
const _tangent = new THREE.Vector3();
const _side = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _upAlt = new THREE.Vector3(0, 0, 1);
const _normal = new THREE.Vector3();

/**
 * Builds a biomimetic 3D cambered avian airfoil feather mesh pivoted at quill root (y=0)
 * extending along +Y, featuring an off-center aerodynamic rachis ridge, convex lift camber,
 * trailing-edge reflex, and subtle spanwise torsional washout twist.
 * Strictly clamps v to [0, 1] before Math.pow so vertices can never become NaN.
 */
function createCurvedFeatherGeometry(
  width: number,
  length: number,
  arch: number,
  tipFlick = 0.08,
  cup = 0.06,
  segsW = 5,
  segsL = 8,
  sweepAmount = 0.14,
  asymmetricAirfoil = 0, // -1 = narrow leading edge on -X (left wing), +1 = mirrored on +X (right wing)
): THREE.BufferGeometry {
  const geom = new THREE.PlaneGeometry(width, length, segsW, segsL);
  const pos = geom.attributes.position;
  const uvAttr = geom.attributes.uv;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const rawY = pos.getY(i);
    const y = Math.max(0, rawY + length * 0.5);
    const v = Math.max(0, Math.min(1, y / length));
    const u = Math.max(-1, Math.min(1, x / (width * 0.5)));

    // Mirror texture U on right-wing primary feathers so narrow stiff leading vane always faces oncoming airflow!
    if (asymmetricAirfoil > 0) {
      uvAttr.setX(i, 1.0 - uvAttr.getX(i));
    }

    // Gentle organic sweep curve along feather length (directional for left/right wingtip upturn)
    const sweepX = x + Math.pow(v, 1.85) * width * sweepAmount;

    // Longitudinal rachis camber + aeroelastic upward tip flick
    const archZ =
      Math.sin(v * Math.PI * 0.85) * arch * length -
      Math.pow(v, 2.4) * tipFlick * length;

    // Biomimetic asymmetric airfoil cross-section: raised off-center rachis ridge + trailing-edge reflex
    const rachisU = asymmetricAirfoil === 0 ? 0 : asymmetricAirfoil * 0.20;
    const distFromRachis = Math.min(1, Math.abs(u - rachisU) / 1.2);
    const airfoilCupZ = (1 - distFromRachis * distFromRachis) * cup * width * Math.sin(v * Math.PI);

    // Subtle aeroelastic washout twist toward slender outer tip
    const twistZ = asymmetricAirfoil !== 0 ? u * asymmetricAirfoil * Math.pow(v, 1.7) * width * 0.09 : 0;

    pos.setXYZ(i, sweepX, y, archZ + airfoilCupZ + twistZ);
  }

  pos.needsUpdate = true;
  uvAttr.needsUpdate = true;
  geom.computeVertexNormals();
  geom.computeBoundingSphere();
  return geom;
}

function createTaperedTubeGeometry(
  curve: THREE.CatmullRomCurve3,
  tubularSegments: number,
  radialSegments: number,
  radiusFn: (u: number) => number,
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= tubularSegments; i++) {
    const u = i / tubularSegments;
    const pt = curve.getPointAt(u);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const r = Math.max(0.004, radiusFn(u));

    for (let j = 0; j <= radialSegments; j++) {
      const v = j / radialSegments;
      const theta = v * Math.PI * 2;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);
      const vx = pt.x + r * (cos * N.x + sin * B.x);
      const vy = pt.y + r * (cos * N.y + sin * B.y);
      const vz = pt.z + r * (cos * N.z + sin * B.z);
      positions.push(vx, vy, vz);
      uvs.push(v, u);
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

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.computeBoundingSphere();
  return geom;
}

function createDynamicRibbonGeometry(segmentsL: number): THREE.BufferGeometry {
  const cols = 3;
  const vertCount = (segmentsL + 1) * cols;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  for (let i = 0; i <= segmentsL; i++) {
    const v = i / segmentsL;
    for (let j = 0; j < cols; j++) {
      const idx = i * cols + j;
      uvs[idx * 2] = j / (cols - 1);
      uvs[idx * 2 + 1] = v;
      normals[idx * 3 + 2] = 1;
    }
  }

  for (let i = 0; i < segmentsL; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = (i + 1) * cols + (j + 1);
      const d = i * cols + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  return geom;
}

function updateDynamicRibbonGeometry(
  plume: TailPlumeMesh,
  t: number,
  frozen: boolean,
  widthMultiplier = 1.0,
  tailWhipEnergy = 0,
  trajectory?: TailTrajectoryInput,
): void {
  const posAttr = plume.geometry.attributes.position as THREE.BufferAttribute;
  const normAttr = plume.geometry.attributes.normal as THREE.BufferAttribute;
  const segs = plume.segmentsL;
  const spec = plume.spec;
  const flow = trajectory?.flightFlow ?? 0;

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const s0 = sampleTailPlumePoint(spec, u, t, frozen, tailWhipEnergy, trajectory);
    const sNext = sampleTailPlumePoint(spec, Math.min(1, u + 0.025), t, frozen, tailWhipEnergy, trajectory);
    const sPrev = sampleTailPlumePoint(spec, Math.max(0, u - 0.025), t, frozen, tailWhipEnergy, trajectory);

    _p0.set(s0.x, s0.y, s0.z);
    _p1.set(sNext.x - sPrev.x, sNext.y - sPrev.y, sNext.z - sPrev.z);
    if (_p1.lengthSq() < 1e-6) {
      _tangent.set(flow > 0.5 ? 0 : 1, -0.3, flow > 0.5 ? -1 : 0).normalize();
    } else {
      _tangent.copy(_p1).normalize();
    }

    // In flight mode (trailing along -Z), use world +Y as reference so lush broad tail ribbons face upward/dorsally;
    // in solo portrait mode (sweeping +X), use +Z bias so ribbons face the portrait camera cleanly!
    const preferY = flow > 0.45;
    const refUp = preferY
      ? Math.abs(_tangent.y) > 0.9 ? _upAlt : _up
      : Math.abs(_tangent.z) > 0.9 ? _up : _upAlt;
    _side.crossVectors(_tangent, refUp).normalize();
    _normal.crossVectors(_side, _tangent).normalize();

    const cosT = Math.cos(s0.twist);
    const sinT = Math.sin(s0.twist);
    const sx = _side.x * cosT + _normal.x * sinT;
    const sy = _side.y * cosT + _normal.y * sinT;
    const sz = _side.z * cosT + _normal.z * sinT;
    const nx = -_side.x * sinT + _normal.x * cosT;
    const ny = -_side.y * sinT + _normal.y * cosT;
    const nz = -_side.z * sinT + _normal.z * cosT;

    const halfW = spec.baseWidth * s0.widthScale * widthMultiplier;
    const ridgeLift = halfW * 0.14;

    const baseIdx = i * 3;
    posAttr.setXYZ(baseIdx, _p0.x - sx * halfW, _p0.y - sy * halfW, _p0.z - sz * halfW);
    normAttr.setXYZ(baseIdx, nx, ny, nz);

    posAttr.setXYZ(
      baseIdx + 1,
      _p0.x + nx * ridgeLift,
      _p0.y + ny * ridgeLift,
      _p0.z + nz * ridgeLift,
    );
    normAttr.setXYZ(baseIdx + 1, nx, ny, nz);

    posAttr.setXYZ(baseIdx + 2, _p0.x + sx * halfW, _p0.y + sy * halfW, _p0.z + sz * halfW);
    normAttr.setXYZ(baseIdx + 2, nx, ny, nz);
  }

  posAttr.needsUpdate = true;
  normAttr.needsUpdate = true;
}

function createFlameCrestGeometry(
  width: number,
  height: number,
  curveDepth: number,
): THREE.BufferGeometry {
  const geom = new THREE.PlaneGeometry(width, height, 10, 8);
  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = Math.max(0, pos.getY(i) + height * 0.5);
    const u = Math.max(-1, Math.min(1, x / (width * 0.5)));
    const v = Math.max(0, Math.min(1, y / height));
    const z = Math.sin(u * Math.PI * 0.5) * curveDepth + Math.sin(v * Math.PI) * curveDepth * 0.4;
    const swayX = x + Math.pow(v, 1.5) * height * 0.16;
    pos.setXYZ(i, swayX, y, z);
  }
  pos.needsUpdate = true;
  geom.computeVertexNormals();
  geom.computeBoundingSphere();
  return geom;
}

/**
 * Builds a sleek volumetric flame ribbon tightly anchored along a 3D wing bone curve,
 * rising organically off the upper leading edge and tapering cleanly to zero at both ends
 * so fire licks delicately off the feathers instead of floating as blocky rectangles.
 */
function createWingEdgeFlameGeometry(
  curve: THREE.CatmullRomCurve3,
  maxHeight: number,
  startFade: number,
  endFade: number,
  side: 1 | -1,
  segsU = 14,
  segsV = 6,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= segsV; iv++) {
    const v = iv / segsV; // 0 = anchored inside leading-edge coverts, 1 = delicate licking flame tip
    for (let iu = 0; iu <= segsU; iu++) {
      const u = iu / segsU;
      const pt = curve.getPointAt(u);
      // Smooth envelope along segment so flame never terminates with a hard vertical edge
      const envStart = startFade > 0 ? Math.min(1, u / startFade) : 1;
      const envEnd = endFade > 0 ? Math.min(1, (1 - u) / endFade) : 1;
      const env = Math.sin(Math.min(envStart, envEnd) * Math.PI * 0.5);
      const h = maxHeight * (0.35 + 0.65 * env);

      const liftY = v * h;
      const driftX = side * Math.pow(v, 1.5) * h * 0.22;
      const driftZ = -Math.pow(v, 1.4) * h * 0.24;

      positions.push(pt.x + driftX, pt.y + 0.04 + liftY, pt.z - 0.02 + driftZ);
      uvs.push(u, v);
    }
  }

  const stride = segsU + 1;
  for (let iv = 0; iv < segsV; iv++) {
    for (let iu = 0; iu < segsU; iu++) {
      const a = iv * stride + iu;
      const b = iv * stride + (iu + 1);
      const c = (iv + 1) * stride + (iu + 1);
      const d = (iv + 1) * stride + iu;
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.computeBoundingSphere();
  return geom;
}

/**
 * Sculpts a sleek, straight, sharp mythological phoenix mandible (upper or lower)
 * extending proudly forward along +Z with a crisp dorsal/ventral ridge and razor tip.
 * Zero downward hook — regal, straight, slender, and commanding.
 */
function createStraightPhoenixMandible(
  length: number,
  baseWidth: number,
  baseHeight: number,
  isUpper: boolean,
): THREE.BufferGeometry {
  const segsZ = 14;
  const ringPts = 8; // Octagonal faceted cross-section for crisp dorsal ridge & sharp tomia edges
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segsZ; i++) {
    const u = i / segsZ; // 0 = base, 1 = sharp tip
    const z = u * length;
    // Sleek straight taper with very subtle graceful refinement at the razor tip
    const widthProfile = Math.pow(1 - u, 0.88);
    const heightProfile = Math.pow(1 - u, 0.94);
    const w = Math.max(0.0025, baseWidth * widthProfile);
    const h = Math.max(0.0025, baseHeight * heightProfile);

    // Proud straight axis (tiny micro-lift on upper ridge near base for noble silhouette, straight tip!)
    const yCenter = isUpper
      ? 0.012 * Math.sin(u * Math.PI) - 0.008 * u * u
      : -0.006 * Math.sin(u * Math.PI) + 0.006 * u;

    for (let j = 0; j <= ringPts; j++) {
      const a = (j / ringPts) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);

      let lx = ca * w;
      let ly = sa * h;

      if (isUpper) {
        // Sharp keeled dorsal ridge on top (+Y), flat crisp biting plane on bottom (-Y)
        if (ly < 0) ly *= 0.24;
        else ly = Math.pow(ly / Math.max(0.001, h), 0.78) * h * 1.15;
        // Pinch top ridge slightly for razor culmen highlight
        if (sa > 0.5) lx *= 0.72;
      } else {
        // Flat biting plane on top (+Y), sleek keeled chin ridge on bottom (-Y)
        if (ly > 0) ly *= 0.22;
        else ly = -Math.pow(-ly / Math.max(0.001, h), 0.82) * h * 1.05;
        if (sa < -0.5) lx *= 0.76;
      }

      positions.push(lx, yCenter + ly, z);
      uvs.push(j / ringPts, u);
    }
  }

  const stride = ringPts + 1;
  for (let i = 0; i < segsZ; i++) {
    for (let j = 0; j < ringPts; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.computeBoundingSphere();
  return geom;
}

export function buildPhoenix(
  textures: PhoenixTextureBundle,
  sharedUniforms: SharedPhoenixUniforms,
  palette: FlamePalette,
): PhoenixRig {
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // --- Materials (Calibrated for deep crimson/mahogany shadows vs blazing golden SSS highlights) ---
  const primaryFeatherMat = track(
    enhanceFeatherMaterialWithSSS(
      new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        map: textures.flightFeather.map,
        alphaMap: textures.flightFeather.alphaMap,
        alphaTest: 0.42,
        bumpMap: textures.flightFeather.bumpMap,
        bumpScale: 0.024,
        emissive: 0xffffff,
        emissiveMap: textures.flightFeather.emissiveMap,
        emissiveIntensity: 1.15,
        roughness: 0.46,
        metalness: 0.14,
        sheen: 0.8,
        sheenRoughness: 0.36,
        sheenColor: new THREE.Color(palette.midHex),
        side: THREE.DoubleSide,
      }),
      sharedUniforms,
      { sssStrength: 1.25, rimStrength: 0.95, emissiveScale: 1.05, cacheKey: 'primary' },
    ),
  );

  const covertFeatherMat = track(
    enhanceFeatherMaterialWithSSS(
      new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        map: textures.flightFeather.map,
        alphaMap: textures.flightFeather.alphaMap,
        alphaTest: 0.44,
        bumpMap: textures.flightFeather.bumpMap,
        bumpScale: 0.026,
        emissive: 0xffffff,
        emissiveMap: textures.flightFeather.emissiveMap,
        emissiveIntensity: 0.62,
        roughness: 0.58,
        metalness: 0.12,
        sheen: 0.6,
        sheenRoughness: 0.44,
        sheenColor: new THREE.Color(palette.outerHex),
        side: THREE.DoubleSide,
      }),
      sharedUniforms,
      { sssStrength: 0.72, rimStrength: 0.75, emissiveScale: 0.62, cacheKey: 'covert' },
    ),
  );

  const crownFeatherMat = track(
    enhanceFeatherMaterialWithSSS(
      new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        map: textures.flightFeather.map,
        alphaMap: textures.flightFeather.alphaMap,
        alphaTest: 0.36,
        bumpMap: textures.flightFeather.bumpMap,
        bumpScale: 0.018,
        emissive: 0xffffff,
        emissiveMap: textures.flightFeather.emissiveMap,
        emissiveIntensity: 1.75,
        roughness: 0.32,
        metalness: 0.18,
        side: THREE.DoubleSide,
      }),
      sharedUniforms,
      { sssStrength: 1.55, rimStrength: 1.25, emissiveScale: 1.55, cacheKey: 'crown' },
    ),
  );

  const tailOcellusMat = track(
    enhanceFeatherMaterialWithSSS(
      new THREE.MeshPhysicalMaterial({
        color: 0xffd6a6,
        map: textures.tailOcellus.map,
        alphaMap: textures.tailOcellus.alphaMap,
        alphaTest: 0.34,
        bumpMap: textures.tailOcellus.bumpMap,
        bumpScale: 0.024,
        emissive: 0xffffff,
        emissiveMap: textures.tailOcellus.emissiveMap,
        emissiveIntensity: 1.55,
        roughness: 0.58,
        metalness: 0.04,
        sheen: 0.22,
        sheenRoughness: 0.45,
        sheenColor: new THREE.Color(palette.midHex),
        side: THREE.DoubleSide,
      }),
      sharedUniforms,
      { sssStrength: 1.35, rimStrength: 0.85, emissiveScale: 1.38, cacheKey: 'tail_ocellus' },
    ),
  );

  const tailStreamerMat = track(
    enhanceFeatherMaterialWithSSS(
      new THREE.MeshPhysicalMaterial({
        color: 0xffcf99,
        map: textures.tailStreamer.map,
        alphaMap: textures.tailStreamer.alphaMap,
        alphaTest: 0.34,
        bumpMap: textures.tailStreamer.bumpMap,
        bumpScale: 0.024,
        emissive: 0xffffff,
        emissiveMap: textures.tailStreamer.emissiveMap,
        emissiveIntensity: 1.48,
        roughness: 0.58,
        metalness: 0.04,
        sheen: 0.20,
        sheenRoughness: 0.45,
        sheenColor: new THREE.Color(palette.outerHex),
        side: THREE.DoubleSide,
      }),
      sharedUniforms,
      { sssStrength: 1.3, rimStrength: 0.82, emissiveScale: 1.32, cacheKey: 'tail_streamer' },
    ),
  );

  const bodyPlumageMat = track(
    enhanceFeatherMaterialWithSSS(
      new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        map: textures.bodyPlumage.map,
        bumpMap: textures.bodyPlumage.bumpMap,
        bumpScale: 0.065,
        emissive: 0xffffff,
        emissiveMap: textures.bodyPlumage.emissiveMap,
        emissiveIntensity: 0.52,
        roughness: 0.62,
        metalness: 0.08,
        sheen: 0.55,
        sheenRoughness: 0.5,
        sheenColor: new THREE.Color(palette.outerHex),
      }),
      sharedUniforms,
      { sssStrength: 0.65, rimStrength: 0.65, emissiveScale: 0.52, cacheKey: 'body' },
    ),
  );

  // Burnished imperial golden-bronze horn material for the straight phoenix beak & eye trim
  const beakMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xe3a849,
      emissive: 0x5c2604,
      emissiveIntensity: 0.35,
      roughness: 0.22,
      metalness: 0.58,
      clearcoat: 0.85,
      clearcoatRoughness: 0.14,
    }),
  );

  // Dark obsidian liner for fierce Danfeng eyeliner & inner eye socket contrast
  const eyeRimMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x160908,
      roughness: 0.28,
      metalness: 0.45,
      clearcoat: 0.7,
    }),
  );

  const talonScaleMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xd99234,
      emissive: 0x451703,
      emissiveIntensity: 0.34,
      map: textures.talonScale.map,
      bumpMap: textures.talonScale.bumpMap,
      bumpScale: 0.085,
      roughness: 0.30,
      metalness: 0.58,
      clearcoat: 0.65,
      clearcoatRoughness: 0.20,
    }),
  );

  const clawMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x24110b,
      emissive: 0x421404,
      emissiveIntensity: 0.30,
      roughness: 0.14,
      metalness: 0.86,
      clearcoat: 0.96,
      clearcoatRoughness: 0.08,
    }),
  );

  const eyeIrisMat = track(
    new THREE.MeshStandardMaterial({
      color: palette.eyeHex,
      emissive: palette.eyeHex,
      emissiveIntensity: 2.35,
      roughness: 0.12,
      metalness: 0.15,
    }),
  );

  const pupilMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x080201,
    }),
  );

  const bodyFlameMat = track(
    createVolumetricFlameMaterial(sharedUniforms, {
      speed: 2.1,
      scale: 3.8,
      opacity: 0.62,
      tipFade: 0.86,
      fresnelSoftness: 1.2,
    }),
  );

  const wingFlameMat = track(
    createVolumetricFlameMaterial(sharedUniforms, {
      speed: 2.5,
      scale: 5.0,
      opacity: 0.34,
      tipFade: 0.92,
      fresnelSoftness: 1.25,
    }),
  );

  const tailFlameMat = track(
    createVolumetricFlameMaterial(sharedUniforms, {
      speed: 2.8,
      scale: 4.5,
      opacity: 0.22,
      tipFade: 0.92,
      fresnelSoftness: 1.25,
    }),
  );

  // --- Shared Biomimetic 3D Airfoil Feather Geometries ---
  // Left primaries have narrow stiff leading vane on -X (facing oncoming airflow when rotated outward to +X),
  // Right primaries are mirrored (+1) so BOTH wings present true symmetric leading-edge airfoils!
  const primaryGeomLeft = track(createCurvedFeatherGeometry(0.45, 1.0, 0.07, 0.14, 0.08, 5, 10, -0.38, -1));
  const primaryGeomRight = track(createCurvedFeatherGeometry(0.45, 1.0, 0.07, 0.14, 0.08, 5, 10, 0.38, 1));
  const secondaryGeomLeft = track(createCurvedFeatherGeometry(0.56, 1.0, 0.08, 0.04, 0.08, 5, 8, -0.04, -1));
  const secondaryGeomRight = track(createCurvedFeatherGeometry(0.56, 1.0, 0.08, 0.04, 0.08, 5, 8, 0.04, 1));
  const secondaryGeom = secondaryGeomLeft;
  const covertGeom = track(createCurvedFeatherGeometry(0.48, 1.0, 0.10, 0.02, 0.09, 3, 6, 0.0, 0));
  const hackleGeom = track(createCurvedFeatherGeometry(0.32, 1.0, 0.08, 0.02, 0.06, 3, 5, 0.0, 0));
  const crownGeom = track(createCurvedFeatherGeometry(0.25, 1.0, 0.24, 0.18, 0.06, 3, 8, 0.14, 0));

  // --- Root Hierarchy ---
  const root = new THREE.Group();
  root.name = 'PhoenixRoot';
  // Proud, level, upright imperial phoenix stance (摆正端庄，水平舒展不倾斜)
  root.rotation.order = 'YXZ';
  root.rotation.set(0.0, -0.14, 0.0);
  root.position.set(0.0, 0.16, 0.0);

  const bodyGroup = new THREE.Group();
  bodyGroup.name = 'BodyGroup';
  bodyGroup.userData.phoenixRegion = 'body';
  root.add(bodyGroup);

  // =========================================================================
  // 1. FULL, ROUNDED, PROUD UPRIGHT PHOENIX TORSO (丰盈圆润挺拔凤躯)
  // =========================================================================
  // Upright noble avian chest (~14° forward lift) with fuller rounded pectorals and smooth belly taper.
  const torsoPitch = 0.24;
  const torsoProfile = [
    new THREE.Vector2(0.05, -1.12), // tapered rump flowing into tail root
    new THREE.Vector2(0.28, -0.84), // rounded lower pelvis
    new THREE.Vector2(0.48, -0.44), // full sculpted abdomen
    new THREE.Vector2(0.62, 0.00),  // generous rounded mid-torso
    new THREE.Vector2(0.67, 0.42),  // proud full rounded pectoral breast
    new THREE.Vector2(0.56, 0.78),  // sturdy rounded upper chest / shoulders
    new THREE.Vector2(0.40, 1.06),  // plush rounded collar blending smoothly into neck
    new THREE.Vector2(0.26, 1.20),
  ];
  const torsoGeom = track(new THREE.LatheGeometry(torsoProfile, 28));
  const tPos = torsoGeom.attributes.position;
  for (let i = 0; i < tPos.count; i++) {
    let x = tPos.getX(i);
    const y = tPos.getY(i);
    let z = tPos.getZ(i);
    // Softly rounded, full-bodied imperial phoenix proportions (圆润饱满，不消瘦)
    x *= 0.94;
    if (z > 0) {
      const keelArch = Math.exp(-Math.pow((y - 0.32) / 0.68, 2));
      z *= 1.08 + 0.16 * keelArch;
    } else {
      z *= 0.95;
    }
    tPos.setXYZ(i, x, y, z);
  }
  tPos.needsUpdate = true;
  torsoGeom.computeVertexNormals();

  const torsoMesh = new THREE.Mesh(torsoGeom, bodyPlumageMat);
  torsoMesh.rotation.x = torsoPitch;
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  bodyGroup.add(torsoMesh);

  // Plush, full-coverage shingled breast, keel, flank & dorsal plumage following exact rounded torso profile
  const breastPlumesGroup = new THREE.Group();
  breastPlumesGroup.rotation.x = torsoPitch;
  bodyGroup.add(breastPlumesGroup);

  const sampleTorsoRadius = (y: number): { rx: number; rzFront: number; rzBack: number } => {
    let baseR = torsoProfile[0].x;
    for (let k = 0; k < torsoProfile.length - 1; k++) {
      const p0 = torsoProfile[k];
      const p1 = torsoProfile[k + 1];
      if (y >= p0.y && y <= p1.y) {
        const f = (y - p0.y) / Math.max(1e-4, p1.y - p0.y);
        baseR = p0.x + (p1.x - p0.x) * f;
        break;
      }
      if (y > p1.y) baseR = p1.x;
    }
    const keelArch = Math.exp(-Math.pow((y - 0.32) / 0.68, 2));
    return {
      rx: baseR * 0.94 + 0.055,
      rzFront: baseR * (1.08 + 0.16 * keelArch) + 0.085,
      rzBack: baseR * 0.95 + 0.048,
    };
  };

  const breastTiers = 13;
  for (let tier = 0; tier < breastTiers; tier++) {
    const fracT = tier / (breastTiers - 1);
    const ty = 1.14 - fracT * 2.02;
    const { rx, rzFront, rzBack } = sampleTorsoRadius(ty);
    const count = 18 + (tier % 2);

    for (let i = 0; i < count; i++) {
      const angle = ((i + (tier % 2) * 0.5) / count) * Math.PI * 2;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const rz = cosA >= 0 ? rzFront : rzBack;
      const fx = sinA * rx;
      const fz = cosA * rz;

      // Rich layered crimson-scarlet torso plumage with warm golden chest shimmer
      const isCenterKeel = cosA > 0.62 && tier >= 1 && tier <= 9;
      const fMesh = new THREE.Mesh(
        hackleGeom,
        isCenterKeel ? primaryFeatherMat : covertFeatherMat,
      );
      fMesh.position.set(fx, ty, fz);
      const lenScale = 0.56 + (1 - Math.abs(fracT - 0.45)) * 0.18;
      const widthBoost = tier <= 4 ? 1.18 : 1.06;
      fMesh.scale.set(widthBoost, lenScale, 1.0);
      fMesh.rotation.order = 'YXZ';
      fMesh.rotation.y = angle;
      // Follow chest slope cleanly: flare slightly outward over upper expanding chest, tuck inward down lower belly
      const slopeTilt = tier <= 4 ? 0.11 - tier * 0.04 : -0.11 - (tier - 4) * 0.011;
      fMesh.rotation.x = Math.PI + slopeTilt;
      fMesh.rotation.z = -sinA * 0.05;
      breastPlumesGroup.add(fMesh);
    }
  }

  // =========================================================================
  // 2. FULLER, BALANCED, GRACEFUL PHOENIX NECK & REGAL HEAD (圆润匀称凤颈 · 端庄威武凤首)
  // =========================================================================
  const neckGroup = new THREE.Group();
  // Anchored cleanly atop the full rounded chest collar of the upright torso
  neckGroup.position.set(0, 0.94, 0.28);
  bodyGroup.add(neckGroup);

  // Shorter, fuller, softly curved imperial phoenix neck (圆润匀称，不过长过细!)
  const neckCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.22, -0.06),
    new THREE.Vector3(0, 0.18, 0.14),
    new THREE.Vector3(0, 0.54, 0.10),
    new THREE.Vector3(0, 0.86, 0.14),
  ]);
  const neckGeom = track(
    createTaperedTubeGeometry(neckCurve, 20, 18, (u) => 0.36 * (1 - u * 0.40)),
  );
  const neckMesh = new THREE.Mesh(neckGeom, bodyPlumageMat);
  neckMesh.castShadow = true;
  neckGroup.add(neckMesh);

  // Plush, lushly overlapping golden-crimson neck ruff & hackle rings
  const neckTangents = new THREE.Vector3();
  for (let ring = 0; ring < 8; ring++) {
    const u = 0.04 + ring * 0.125;
    const pt = neckCurve.getPointAt(u);
    neckCurve.getTangentAt(u, neckTangents);
    const tangentPitch = Math.atan2(neckTangents.z, neckTangents.y);
    const r = 0.36 * (1 - u * 0.39) + 0.025;
    const count = 12;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + ring * 0.26;
      const hackle = new THREE.Mesh(
        hackleGeom,
        Math.cos(ang) > 0.25 ? primaryFeatherMat : covertFeatherMat,
      );
      hackle.position.set(pt.x + Math.sin(ang) * r, pt.y, pt.z + Math.cos(ang) * r);
      hackle.scale.set(0.72, 0.38 + (1 - u) * 0.14, 1.0);
      hackle.rotation.order = 'YXZ';
      hackle.rotation.y = ang;
      hackle.rotation.x = Math.PI - 0.14 + Math.cos(ang) * tangentPitch * 0.35;
      neckGroup.add(hackle);
    }
  }

  // Proud, Regal, Majestic Phoenix Head Group (balanced atop the fuller rounded neck!)
  const headGroup = new THREE.Group();
  headGroup.name = 'HeadGroup';
  headGroup.userData.phoenixRegion = 'head';
  headGroup.position.set(0, 0.88, 0.15);
  headGroup.scale.setScalar(1.12);
  // Proud level poised gaze turned slightly 3/4 left (昂首端庄威武)
  headGroup.rotation.order = 'YXZ';
  headGroup.rotation.set(0.02, -0.32, 0.0);
  neckGroup.add(headGroup);

  // 2A. Sleek sculpted crane/golden-pheasant cranium tapering seamlessly into the straight beak bridge
  const skullGeom = track(new THREE.SphereGeometry(0.25, 22, 16));
  const sPos = skullGeom.attributes.position;
  for (let i = 0; i < sPos.count; i++) {
    let x = sPos.getX(i);
    let y = sPos.getY(i);
    let z = sPos.getZ(i);

    // Elongated regal aerodynamic head (narrow cheeks, proud sloped forehead, sleek sculpted chin)
    z *= z > 0 ? 1.70 : 1.24;
    const snoutTaper = Math.max(0, z) / 0.44;
    x *= Math.max(0.26, 0.66 - snoutTaper * 0.34);
    y *= Math.max(0.42, 0.78 - snoutTaper * 0.22);

    // Sculpted proud forehead crest ridge & strong brow shelves
    if (y > 0.04 && z > -0.05) {
      y += 0.036 * (1 - snoutTaper * 0.5);
      if (Math.abs(x) > 0.08) x *= 1.12;
    }
    // Sleek tucked swallow-like jawline (燕颔)
    if (y < -0.03) {
      y *= 0.82;
      if (z > 0.04) y += 0.03 * snoutTaper;
    }

    sPos.setXYZ(i, x, y, z);
  }
  sPos.needsUpdate = true;
  skullGeom.computeVertexNormals();
  const skullMesh = new THREE.Mesh(skullGeom, bodyPlumageMat);
  skullMesh.castShadow = true;
  headGroup.add(skullMesh);

  // Sculpted forehead plumage cap & nasal crest feathers (completely eliminates bare round ball look!)
  for (let i = 0; i < 9; i++) {
    const u = i / 8;
    const capF = new THREE.Mesh(hackleGeom, i < 4 ? crownFeatherMat : primaryFeatherMat);
    capF.position.set(0, 0.14 + u * 0.07, 0.28 - u * 0.44);
    capF.scale.set(0.46 - u * 0.08, 0.38 + u * 0.14, 1.0);
    capF.rotation.order = 'YXZ';
    capF.rotation.set(-1.38 - u * 0.18, 0, 0);
    headGroup.add(capF);
  }

  // Side cranial & cheek armor feathers sculpting a fierce, sleek, noble face silhouette
  for (const side of [-1, 1] as const) {
    // Sweeping golden-crimson Flame Brow Ridge (威武凤眉 / 龙眉) arching high above the eye!
    for (let k = 0; k < 6; k++) {
      const kf = k / 5;
      const browPlume = new THREE.Mesh(
        crownGeom,
        k < 3 ? crownFeatherMat : primaryFeatherMat,
      );
      browPlume.position.set(
        side * (0.08 + kf * 0.095),
        0.105 + kf * 0.055,
        0.26 - kf * 0.22,
      );
      browPlume.scale.set(0.55 - kf * 0.1, 0.44 + kf * 0.36, 1.0);
      browPlume.rotation.order = 'YXZ';
      browPlume.rotation.set(-1.32 - kf * 0.12, side * (0.18 + kf * 0.26), side * (-0.28 - kf * 0.18));
      headGroup.add(browPlume);
    }

    // Sleek layered cheek & ear-covert plumes (凤颊羽) sweeping back dynamically
    for (let k = 0; k < 5; k++) {
      const kf = k / 4;
      const cheekF = new THREE.Mesh(hackleGeom, k % 2 === 0 ? primaryFeatherMat : covertFeatherMat);
      cheekF.position.set(
        side * (0.135 + kf * 0.03),
        -0.025 - kf * 0.02,
        0.19 - kf * 0.24,
      );
      cheekF.scale.set(0.46, 0.40 + kf * 0.18, 1.0);
      cheekF.rotation.order = 'YXZ';
      cheekF.rotation.set(-1.62 - kf * 0.08, side * (0.34 + kf * 0.12), side * -0.18);
      headGroup.add(cheekF);
    }

    // Two long majestic sweeping facial/cheek streamer plumes (飘逸凤须羽 / 颊翎)
    for (let s = 0; s < 2; s++) {
      const streamer = new THREE.Mesh(crownGeom, crownFeatherMat);
      streamer.position.set(side * (0.145 + s * 0.015), -0.045 - s * 0.035, 0.06 - s * 0.05);
      streamer.scale.set(0.64 - s * 0.12, 0.92 + s * 0.26, 1.0);
      streamer.rotation.order = 'YXZ';
      streamer.rotation.set(-1.68 - s * 0.1, side * (0.32 + s * 0.14), side * (-0.18 - s * 0.1));
      headGroup.add(streamer);
    }
  }

  // Occipital & rear-skull swept feathers completely cloaking the back of the head (zero bare ball!)
  for (let ring = 0; ring < 2; ring++) {
    const count = 8;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const occF = new THREE.Mesh(hackleGeom, ring === 0 ? primaryFeatherMat : covertFeatherMat);
      occF.position.set(
        Math.sin(a) * (0.145 - ring * 0.02),
        0.04 - ring * 0.07 + Math.cos(a) * 0.04,
        -0.06 - ring * 0.12 - Math.abs(Math.cos(a)) * 0.05,
      );
      occF.scale.set(0.46, 0.42 + ring * 0.10, 1.0);
      occF.rotation.order = 'YXZ';
      occF.rotation.set(-1.58 - ring * 0.14, Math.sin(a) * 0.42, -Math.sin(a) * 0.28);
      headGroup.add(occF);
    }
  }

  // Chin / throat hackle beard feathers (燕颔羽)
  for (let c = 0; c < 4; c++) {
    const frac = c / 3 - 0.5;
    const chinF = new THREE.Mesh(hackleGeom, primaryFeatherMat);
    chinF.position.set(frac * 0.14, -0.10, 0.22 - Math.abs(frac) * 0.08);
    chinF.scale.set(0.42, 0.42, 1.0);
    chinF.rotation.order = 'YXZ';
    chinF.rotation.set(-2.15, frac * 0.35, 0);
    headGroup.add(chinF);
  }

  // 2B. STRAIGHT, SHARP, PROPORTIONED IMPERIAL PHOENIX BEAK (直锐匀称的金色凤喙 — NOT hooked, NOT needle-long!)
  const beakGroup = new THREE.Group();
  beakGroup.position.set(0, 0.01, 0.30);
  headGroup.add(beakGroup);

  // Upper straight sharp phoenix mandible (balanced golden-pheasant/phoenix proportion)
  const upperBeakGeom = track(createStraightPhoenixMandible(0.48, 0.098, 0.092, true));
  const upperBeakMesh = new THREE.Mesh(upperBeakGeom, beakMat);
  upperBeakMesh.position.set(0, 0.012, 0);
  upperBeakMesh.rotation.x = -0.02;
  upperBeakMesh.castShadow = true;
  beakGroup.add(upperBeakMesh);

  // Lower straight sharp phoenix mandible (crisply proportioned)
  const lowerBeakGeom = track(createStraightPhoenixMandible(0.41, 0.082, 0.068, false));
  const lowerBeakMesh = new THREE.Mesh(lowerBeakGeom, beakMat);
  lowerBeakMesh.position.set(0, -0.022, -0.015);
  lowerBeakMesh.rotation.x = 0.048;
  lowerBeakMesh.castShadow = true;
  beakGroup.add(lowerBeakMesh);

  // Sculpted golden frontal cere shield & sleek nasal ridge blending beak seamlessly into forehead
  const cereGeom = track(new THREE.ConeGeometry(0.102, 0.22, 8));
  cereGeom.rotateX(Math.PI * 0.5);
  cereGeom.scale(0.88, 0.72, 1.0);
  const cereMesh = new THREE.Mesh(cereGeom, beakMat);
  cereMesh.position.set(0, 0.042, 0.04);
  beakGroup.add(cereMesh);

  // 2C. FIERCE UPTURNED ALMOND PHOENIX EYES (威武神气的丹凤眼 · 炽金熔岩瞳)
  const eyeMaterials: THREE.MeshStandardMaterial[] = [eyeIrisMat];
  const eyeHaloSprites: THREE.Sprite[] = [];

  // Elongated almond eye iris
  const eyeGeom = track(new THREE.SphereGeometry(0.052, 16, 12));
  eyeGeom.scale(0.62, 0.58, 1.18);

  // Sharp fierce vertical-slit dark pupil
  const pupilGeom = track(new THREE.SphereGeometry(0.026, 10, 8));
  pupilGeom.scale(0.45, 0.92, 0.75);

  // Tiny bright golden-white catchlight glint for sharp intelligent gaze
  const glintGeom = track(new THREE.SphereGeometry(0.011, 8, 6));
  const glintMat = track(new THREE.MeshBasicMaterial({ color: 0xfffdf0 }));

  // Sculpted upturned willow-leaf (丹凤眼) upper & lower eyelid curves!
  const upperLidCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.075, -0.018, 0.012), // sharp inner corner (toward beak)
    new THREE.Vector3(-0.01, 0.036, 0.032),   // proud upper arch
    new THREE.Vector3(0.068, 0.034, 0.016),   // upturned outer phoenix wing corner!
    new THREE.Vector3(0.115, 0.058, -0.008),  // sweeping eyeliner tail!
  ]);
  const upperLidGeom = track(
    createTaperedTubeGeometry(upperLidCurve, 12, 8, (u) => 0.015 * Math.sin(u * Math.PI * 0.85) + 0.004),
  );

  const lowerLidCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.072, -0.018, 0.012),
    new THREE.Vector3(0.0, -0.032, 0.028),
    new THREE.Vector3(0.068, 0.012, 0.016),
    new THREE.Vector3(0.095, 0.038, 0.0),
  ]);
  const lowerLidGeom = track(
    createTaperedTubeGeometry(lowerLidCurve, 10, 8, (u) => 0.011 * Math.sin(u * Math.PI * 0.9) + 0.003),
  );

  // Golden metallic accent brow trim hugging right over the upper eyelid
  const goldTrimCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.085, -0.006, 0.015),
    new THREE.Vector3(0.0, 0.052, 0.036),
    new THREE.Vector3(0.085, 0.055, 0.014),
    new THREE.Vector3(0.145, 0.088, -0.015),
  ]);
  const goldTrimGeom = track(
    createTaperedTubeGeometry(goldTrimCurve, 12, 8, (u) => 0.013 * (1 - u * 0.65)),
  );

  for (const side of [-1, 1] as const) {
    const eyeSocket = new THREE.Group();
    // Recessed cleanly on the sculpted temple facing 3/4 forward-outward
    eyeSocket.position.set(side * 0.132, 0.055, 0.175);
    // Align local +X backward along temple & local +Z outward from head
    eyeSocket.rotation.order = 'YXZ';
    eyeSocket.rotation.set(0.0, side * (Math.PI * 0.5 - 0.42), 0.0);
    // Mirror X on the opposite side so inner corner (-X) always faces the beak!
    if (side < 0) {
      eyeSocket.scale.x = -1;
    }
    headGroup.add(eyeSocket);

    const eyeMesh = new THREE.Mesh(eyeGeom, eyeIrisMat);
    eyeMesh.rotation.y = Math.PI * 0.5; // Align elongated almond Z along eye fissure X
    eyeSocket.add(eyeMesh);

    const pupilMesh = new THREE.Mesh(pupilGeom, pupilMat);
    pupilMesh.position.set(-0.005, 0.002, 0.030);
    eyeSocket.add(pupilMesh);

    const glintMesh = new THREE.Mesh(glintGeom, glintMat);
    glintMesh.position.set(-0.018, 0.015, 0.042);
    eyeSocket.add(glintMesh);

    // Upturned obsidian Danfeng eyelids + burnished gold imperial brow eyeliner
    eyeSocket.add(new THREE.Mesh(upperLidGeom, eyeRimMat));
    eyeSocket.add(new THREE.Mesh(lowerLidGeom, eyeRimMat));
    eyeSocket.add(new THREE.Mesh(goldTrimGeom, beakMat));

    const eyeHaloMat = track(
      new THREE.SpriteMaterial({
        map: textures.glowSprite,
        color: palette.eyeHex,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        opacity: 0.56,
      }),
    );
    const eyeHalo = new THREE.Sprite(eyeHaloMat);
    eyeHalo.position.set(0, 0.005, 0.042);
    eyeHalo.scale.set(0.24, 0.14, 1);
    eyeSocket.add(eyeHalo);
    eyeHaloSprites.push(eyeHalo);
  }

  // 2D. GRAND MULTI-TIER IMPERIAL PHOENIX CROWN (华丽威武的火焰凤冠 & 双长翎冠羽)
  const crestGroup = new THREE.Group();
  crestGroup.position.set(0, 0.18, 0.08);
  headGroup.add(crestGroup);

  // Sculpted golden imperial crown diadem base resting proudly atop the forehead (凤冠金基)
  const diademCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.02, 0.22),
    new THREE.Vector3(0, 0.14, 0.14),
    new THREE.Vector3(0, 0.28, -0.04),
    new THREE.Vector3(0, 0.24, -0.22),
  ]);
  const diademGeom = track(
    createTaperedTubeGeometry(diademCurve, 14, 8, (u) => 0.046 * (1 - u * 0.72)),
  );
  diademGeom.scale(0.65, 1.0, 1.0);
  crestGroup.add(new THREE.Mesh(diademGeom, beakMat));

  // Curved S-streamers geometry for the iconic twin long imperial phoenix crown plumes (双长翎凤冠)
  const longStreamerGeom = track(createCurvedFeatherGeometry(0.22, 1.0, 0.32, 0.26, 0.05, 3, 12, 0.12));

  const crestFeathers: { mesh: THREE.Mesh; baseRotX: number; baseRotZ: number; phase: number }[] = [];
  const crestSpecs = [
    // Tier 1: Tall central imperial flame crest spire (高昂火焰主冠)
    { x: 0.0, y: 0.03, z: 0.20, len: 0.78, w: 0.85, rx: -0.32, ry: 0.0, rz: 0.0, long: false },
    { x: 0.0, y: 0.08, z: 0.12, len: 1.25, w: 1.08, rx: -0.58, ry: 0.0, rz: 0.0, long: false },
    { x: -0.04, y: 0.06, z: 0.10, len: 1.15, w: 0.94, rx: -0.62, ry: -0.12, rz: 0.10, long: false },
    { x: 0.04, y: 0.06, z: 0.10, len: 1.15, w: 0.94, rx: -0.62, ry: 0.12, rz: -0.10, long: false },
    { x: 0.0, y: 0.06, z: 0.0, len: 1.56, w: 1.15, rx: -0.86, ry: 0.0, rz: 0.0, long: false },

    // Tier 2: Iconic Twin Long Imperial Crown Streamers (双长翎凤冠 — sweeping far back with regal C-arch!)
    { x: -0.05, y: 0.05, z: -0.04, len: 2.15, w: 0.95, rx: -1.04, ry: -0.16, rz: 0.14, long: true },
    { x: 0.05, y: 0.05, z: -0.04, len: 2.15, w: 0.95, rx: -1.04, ry: 0.16, rz: -0.14, long: true },
    { x: -0.09, y: 0.02, z: -0.10, len: 1.92, w: 0.84, rx: -1.24, ry: -0.26, rz: 0.22, long: true },
    { x: 0.09, y: 0.02, z: -0.10, len: 1.92, w: 0.84, rx: -1.24, ry: 0.26, rz: -0.22, long: true },

    // Tier 3: Flanking regal temple crest fans framing the head powerfully
    { x: -0.11, y: 0.02, z: 0.06, len: 1.05, w: 0.85, rx: -0.82, ry: -0.34, rz: 0.28, long: false },
    { x: 0.11, y: 0.02, z: 0.06, len: 1.05, w: 0.85, rx: -0.82, ry: 0.34, rz: -0.28, long: false },
    { x: -0.13, y: -0.02, z: -0.06, len: 1.32, w: 0.88, rx: -1.16, ry: -0.42, rz: 0.35, long: false },
    { x: 0.13, y: -0.02, z: -0.06, len: 1.32, w: 0.88, rx: -1.16, ry: 0.42, rz: -0.35, long: false },

    // Tier 4: Rear flowing golden nape crown plumes
    { x: -0.05, y: -0.05, z: -0.18, len: 1.48, w: 0.88, rx: -1.36, ry: -0.15, rz: 0.12, long: false },
    { x: 0.05, y: -0.05, z: -0.18, len: 1.48, w: 0.88, rx: -1.36, ry: 0.15, rz: -0.12, long: false },
    { x: 0.0, y: -0.08, z: -0.24, len: 1.62, w: 0.96, rx: -1.46, ry: 0.0, rz: 0.0, long: false },
  ];

  crestSpecs.forEach((c, idx) => {
    const f = new THREE.Mesh(
      c.long ? longStreamerGeom : crownGeom,
      c.long ? tailOcellusMat : crownFeatherMat,
    );
    f.position.set(c.x, c.y, c.z);
    f.scale.set(c.w, c.len, 1.0);
    f.rotation.order = 'YXZ';
    f.rotation.set(c.rx, c.ry, c.rz);
    crestGroup.add(f);
    crestFeathers.push({
      mesh: f,
      baseRotX: c.rx,
      baseRotZ: c.rz,
      phase: idx * 0.5,
    });
  });

  const crownFlameGeom = track(createFlameCrestGeometry(0.56, 1.05, 0.14));
  const crownFlame = new THREE.Mesh(crownFlameGeom, wingFlameMat);
  crownFlame.position.set(0, 0.12, -0.06);
  crownFlame.rotation.x = -0.9;
  crestGroup.add(crownFlame);

  // =========================================================================
  // 3. ANATOMICALLY CONTINUOUS PHOENIX WINGS (TERTIALS -> SECONDARIES -> PRIMARIES)
  //    Single C1-smooth leading-edge arch + 30 unbroken flight feathers + 4 sculpted
  //    covert tiers + wrist alula + thin bone-hugging leading-edge flame ribbons.
  // =========================================================================
  const featherPlacements = computeWingFeatherLayout(30);

  const buildBoneCurve = (segment: WingSegmentId, side: 1 | -1): THREE.CatmullRomCurve3 => {
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 6; k++) {
      const p = sampleWingSegmentBone(segment, k / 6, side);
      pts.push(new THREE.Vector3(p.x, p.y, p.z));
    }
    return new THREE.CatmullRomCurve3(pts);
  };

  const buildWing = (side: 1 | -1): WingRig => {
    const regionTag = side > 0 ? 'leftWing' : 'rightWing';
    const shoulder = new THREE.Group();
    shoulder.name = side > 0 ? 'LeftWingShoulder' : 'RightWingShoulder';
    shoulder.userData.phoenixRegion = regionTag;
    // XYZ order: Rx(pitch) sets the forward-flying airfoil plane, Ry(s*flap) drives the wing
    // PURELY PERPENDICULAR to its feather surface (High-Back <-> Low-Forward against gravity!),
    // and Rz(s*sweep) holds the sleek swept-wing silhouette with zero circular windmilling.
    shoulder.rotation.order = 'XYZ';
    // Anchored solidly into the fuller rounded upper shoulders of the phoenix torso
    shoulder.position.set(side * 0.50, 0.62, 0.06);
    bodyGroup.add(shoulder);

    // 3A. Slim concealed leading-edge wing bone (fully cloaked inside overlapping coverts — zero bare pipe!)
    const upperArmCurve = buildBoneCurve('shoulder', side);
    const upperArmGeom = track(
      createTaperedTubeGeometry(upperArmCurve, 12, 8, (u) => 0.088 * (1 - u * 0.22)),
    );
    shoulder.add(new THREE.Mesh(upperArmGeom, bodyPlumageMat));

    const elbowEnd = sampleWingSegmentBone('shoulder', 1, side);
    const elbow = new THREE.Group();
    elbow.userData.phoenixRegion = regionTag;
    elbow.rotation.order = 'XYZ';
    elbow.position.set(elbowEnd.x, elbowEnd.y, elbowEnd.z);
    shoulder.add(elbow);

    const forearmCurve = buildBoneCurve('elbow', side);
    const forearmGeom = track(
      createTaperedTubeGeometry(forearmCurve, 12, 8, (u) => 0.068 * (1 - u * 0.28)),
    );
    elbow.add(new THREE.Mesh(forearmGeom, bodyPlumageMat));

    const wristEnd = sampleWingSegmentBone('elbow', 1, side);
    const wrist = new THREE.Group();
    wrist.userData.phoenixRegion = regionTag;
    wrist.rotation.order = 'XYZ';
    wrist.position.set(wristEnd.x, wristEnd.y, wristEnd.z);
    elbow.add(wrist);

    const handCurve = buildBoneCurve('wrist', side);
    const handGeom = track(
      createTaperedTubeGeometry(handCurve, 10, 6, (u) => 0.046 * (1 - u * 0.68)),
    );
    wrist.add(new THREE.Mesh(handGeom, bodyPlumageMat));

    const segmentParents: Record<WingSegmentId, THREE.Group> = {
      shoulder,
      elbow,
      wrist,
    };

    const primaryGeomForSide = side > 0 ? primaryGeomLeft : primaryGeomRight;
    const secondaryGeomForSide = side > 0 ? secondaryGeomLeft : secondaryGeomRight;
    const flightFeathers: AnimatedFlightFeather[] = [];
    const alulaFeathers: AnimatedAlulaFeather[] = [];
    const covertFeathers: AnimatedCovertFeather[] = [];

    // 3B. Continuous uninterrupted flight feathers + 4 sculpted avian covert tiers
    for (const fp of featherPlacements) {
      const parent = segmentParents[fp.segment];
      const pt = sampleWingSegmentBone(fp.segment, fp.localU, side);
      const rotZ = featherAngleToRotZ(fp.angleFromOutward, side);
      const rotY = side * fp.shingleYaw;
      // Progressive Z-shingling prevents Z-fighting and reproduces real overlapping bird plumage
      const zShingle = -0.02 - fp.index * 0.0032;

      // 1. Biomimetic Airfoil Flight Feather (Tertial -> Secondary -> Slotted Emarginated Primary)
      const fGeom = fp.isPrimary ? primaryGeomForSide : secondaryGeomForSide;
      const flightMesh = new THREE.Mesh(fGeom, primaryFeatherMat);
      flightMesh.position.set(pt.x, pt.y - 0.015, pt.z + zShingle);
      flightMesh.scale.set(fp.widthScale, fp.length, 1.0);
      // ZXY applies local rachis twist (Y) & dorsal lift bend (X) in feather space BEFORE wing-plane fan angle (Z)!
      flightMesh.rotation.order = 'ZXY';
      flightMesh.rotation.set(fp.camberPitch, rotY, rotZ);
      flightMesh.userData.phoenixRegion = regionTag;
      flightMesh.userData.wingSpanU = fp.u;
      flightMesh.castShadow = true;
      parent.add(flightMesh);

      flightFeathers.push({
        mesh: flightMesh,
        u: fp.u,
        isPrimary: fp.isPrimary,
        baseRotX: fp.camberPitch,
        baseRotY: rotY,
        baseRotZ: rotZ,
        index: fp.index,
      });

      // 2. Greater Coverts (Front): covers upper ~56% of tertials/secondaries and ~44% of primaries
      if (fp.u < 0.94) {
        const covRatio = fp.isPrimary ? 0.46 - (fp.u - 0.62) * 0.34 : 0.56;
        const gCov = new THREE.Mesh(covertGeom, covertFeatherMat);
        gCov.position.set(pt.x, pt.y + 0.045, pt.z + 0.068 - fp.index * 0.002);
        gCov.scale.set(fp.widthScale * 1.02, fp.length * Math.max(0.28, covRatio), 1.0);
        gCov.rotation.order = 'YXZ';
        const gBaseRotX = fp.camberPitch + 0.06;
        const gBaseRotZ = rotZ + side * 0.03;
        gCov.rotation.set(gBaseRotX, rotY * 0.9, gBaseRotZ);
        gCov.userData.phoenixRegion = regionTag;
        gCov.userData.wingSpanU = fp.u;
        parent.add(gCov);
        covertFeathers.push({
          mesh: gCov,
          u: fp.u,
          baseRotX: gBaseRotX,
          baseRotZ: gBaseRotZ,
        });

        // Back Dorsal Greater Coverts (full 3D sculptural volume for 360° orbit!)
        const bCov = new THREE.Mesh(covertGeom, covertFeatherMat);
        bCov.position.set(pt.x, pt.y + 0.045, pt.z - 0.088 - fp.index * 0.002);
        bCov.scale.set(fp.widthScale * 0.98, fp.length * Math.max(0.26, covRatio * 0.96), 1.0);
        bCov.rotation.order = 'YXZ';
        bCov.rotation.set(fp.camberPitch - 0.12, rotY * 0.85, rotZ + side * 0.03);
        parent.add(bCov);
      }

      // 3. Median Coverts (Front upper shingled scarlet-crimson armor band)
      if (fp.u < 0.88) {
        const mCov = new THREE.Mesh(covertGeom, covertFeatherMat);
        mCov.position.set(pt.x, pt.y + 0.095, pt.z + 0.095 - fp.index * 0.0016);
        mCov.scale.set(fp.widthScale * 0.98, fp.length * 0.38, 1.0);
        mCov.rotation.order = 'YXZ';
        mCov.rotation.set(fp.camberPitch + 0.10, rotY * 0.85, rotZ + side * 0.08);
        parent.add(mCov);
      }

      // 4. Marginal Leading-Edge Coverts (Wraps cleanly OVER the top leading edge ridge — zero bare pipe!)
      if (fp.u < 0.84) {
        const margFront = new THREE.Mesh(hackleGeom, covertFeatherMat);
        margFront.position.set(pt.x, pt.y + 0.13, pt.z + 0.085 - fp.index * 0.0012);
        margFront.scale.set(1.22, 0.58 + (1 - fp.u) * 0.16, 1.0);
        margFront.rotation.order = 'YXZ';
        margFront.rotation.set(0.14, side * 0.14, rotZ + side * 0.28);
        parent.add(margFront);

        const margTop = new THREE.Mesh(hackleGeom, covertFeatherMat);
        margTop.position.set(pt.x, pt.y + 0.12, pt.z - 0.045 - fp.index * 0.0012);
        margTop.scale.set(1.18, 0.54 + (1 - fp.u) * 0.14, 1.0);
        margTop.rotation.order = 'YXZ';
        margTop.rotation.set(-0.22, side * 0.12, rotZ + side * 0.28);
        parent.add(margTop);
      }
    }

    // 3C. Shoulder Scapular Plumes (blends wing root seamlessly into torso & dorsal mantle!)
    for (let s = 0; s < 5; s++) {
      const su = s / 4;
      const scap = new THREE.Mesh(covertGeom, s % 2 === 0 ? covertFeatherMat : primaryFeatherMat);
      scap.position.set(side * (0.04 + su * 0.36), 0.14 + su * 0.10, 0.06 - su * 0.04);
      scap.scale.set(0.88, 0.85 + su * 0.25, 1.0);
      scap.rotation.order = 'YXZ';
      scap.rotation.set(-0.12, side * 0.18, featherAngleToRotZ(-1.68 + su * 0.18, side));
      shoulder.add(scap);
    }

    // 3D. Alula (小翼羽 — dynamic aerodynamic leading-edge slat at the carpal wrist bend!)
    for (let a = 0; a < 3; a++) {
      const af = a / 2;
      const alulaPt = sampleWingSegmentBone('wrist', 0.04 + af * 0.12, side);
      const alula = new THREE.Mesh(hackleGeom, primaryFeatherMat);
      alula.position.set(alulaPt.x, alulaPt.y + 0.08, alulaPt.z + 0.08);
      alula.scale.set(0.62, 0.64 + af * 0.24, 1.0);
      alula.rotation.order = 'YXZ';
      const aBaseRotX = 0.06;
      const aBaseRotY = side * 0.14;
      const aBaseRotZ = featherAngleToRotZ(0.08 + af * 0.14, side);
      alula.rotation.set(aBaseRotX, aBaseRotY, aBaseRotZ);
      wrist.add(alula);
      alulaFeathers.push({
        mesh: alula,
        baseRotX: aBaseRotX,
        baseRotY: aBaseRotY,
        baseRotZ: aBaseRotZ,
        index: a,
      });
    }

    // 3E. Delicate Bone-Hugging Volumetric Flame Ribbons (licking softly off the leading wing crest)
    const shoulderFlameGeom = track(createWingEdgeFlameGeometry(upperArmCurve, 0.42, 0.38, 0.0, side));
    const shoulderFlame = new THREE.Mesh(shoulderFlameGeom, wingFlameMat);
    shoulderFlame.renderOrder = 3;
    shoulder.add(shoulderFlame);

    const forearmFlameGeom = track(createWingEdgeFlameGeometry(forearmCurve, 0.48, 0.0, 0.0, side));
    const forearmFlame = new THREE.Mesh(forearmFlameGeom, wingFlameMat);
    forearmFlame.renderOrder = 3;
    elbow.add(forearmFlame);

    const handFlameGeom = track(createWingEdgeFlameGeometry(handCurve, 0.40, 0.0, 0.48, side));
    const handFlame = new THREE.Mesh(handFlameGeom, wingFlameMat);
    handFlame.renderOrder = 3;
    wrist.add(handFlame);

    return {
      shoulder,
      elbow,
      wrist,
      side,
      flightFeathers,
      alulaFeathers,
      covertFeathers,
    };
  };

  const leftWing = buildWing(1);
  const rightWing = buildWing(-1);

  // =========================================================================
  // 4. ARTICULATED REALISTIC PHOENIX LEGS & TALONS (飞行收脚、降落悬停伸爪!)
  // =========================================================================
  const buildLeg = (side: 1 | -1): LegRig => {
    const legGroup = new THREE.Group();
    const isRaisedSide = side < 0;
    legGroup.position.set(
      side * 0.27,
      isRaisedSide ? -0.50 : -0.60,
      isRaisedSide ? 0.18 : 0.08,
    );
    legGroup.rotation.set(
      isRaisedSide ? 0.08 : 0.22,
      side * 0.26,
      side * -0.11,
    );
    bodyGroup.add(legGroup);

    // 4A. Muscular Feathered Raptor Thigh ("雄鹰腿裤覆羽")
    const thighCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.08, 0.0),
      new THREE.Vector3(side * 0.04, -0.22, 0.10),
      new THREE.Vector3(side * 0.05, -0.48, -0.04),
    ]);
    const thighGeom = track(
      createTaperedTubeGeometry(thighCurve, 10, 12, (u) => 0.25 * (1 - u * 0.44)),
    );
    legGroup.add(new THREE.Mesh(thighGeom, bodyPlumageMat));

    // Two dense overlapping rings of glowing crimson-gold thigh plumes cloaking the muscular leg down to the hock
    for (let tier = 0; tier < 2; tier++) {
      const count = 10;
      const ty = -0.06 - tier * 0.19;
      const rad = 0.22 - tier * 0.04;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + tier * 0.32;
        const tf = new THREE.Mesh(
          hackleGeom,
          tier === 1 && Math.cos(a) > 0.05 ? primaryFeatherMat : covertFeatherMat,
        );
        tf.position.set(
          side * 0.04 + Math.sin(a) * rad,
          ty,
          0.04 + Math.cos(a) * rad,
        );
        tf.scale.set(0.76, 0.56 + tier * 0.10, 1.0);
        tf.rotation.order = 'YXZ';
        tf.rotation.y = a;
        tf.rotation.x = Math.PI - 0.18;
        legGroup.add(tf);
      }
    }

    // Dramatic swept-back golden-crimson hock warrior plumes (胫后飘逸神羽!)
    for (let k = 0; k < 5; k++) {
      const kf = k / 4;
      const hockPlume = new THREE.Mesh(crownGeom, k < 3 ? crownFeatherMat : primaryFeatherMat);
      hockPlume.position.set(side * (0.05 + kf * 0.03), -0.46 - kf * 0.07, -0.06 - kf * 0.04);
      hockPlume.scale.set(0.58 - kf * 0.08, 0.74 + kf * 0.22, 1.0);
      hockPlume.rotation.order = 'YXZ';
      hockPlume.rotation.set(-2.45 - kf * 0.10, side * (0.26 + kf * 0.10), side * -0.18);
      legGroup.add(hockPlume);
    }

    // 4B. Articulated Hock Pivot (shinGroup) — folds tarsus + talons cleanly back under belly in flight!
    const hockX = side * 0.05;
    const hockY = -0.45;
    const hockZ = -0.04;
    const shinGroup = new THREE.Group();
    shinGroup.position.set(hockX, hockY, hockZ);
    legGroup.add(shinGroup);

    const shinCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(side * 0.02, -0.33, 0.26),
      new THREE.Vector3(side * 0.04, -0.65, 0.46),
    ]);
    const shinGeom = track(
      createTaperedTubeGeometry(
        shinCurve,
        14,
        12,
        (u) => 0.112 * (1 - u * 0.32) + Math.exp(-Math.pow((u - 0.96) / 0.09, 2)) * 0.016,
      ),
    );
    const shinMesh = new THREE.Mesh(shinGeom, talonScaleMat);
    shinMesh.castShadow = true;
    shinGroup.add(shinMesh);

    // Fierce curved rear imperial warrior spur (凤距) on the back of the tarsus
    const spurCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.02, -0.37, 0.22),
      new THREE.Vector3(side * 0.02, -0.33, 0.04),
      new THREE.Vector3(side * 0.02, -0.23, -0.10),
    ]);
    const spurGeom = track(
      createTaperedTubeGeometry(spurCurve, 8, 8, (u) => Math.max(0.005, 0.040 * Math.pow(1 - u, 0.85))),
    );
    shinGroup.add(new THREE.Mesh(spurGeom, clawMat));

    // 4C. Commanding Predatory Grasping Talons pivoted at ankle (rel to hock)
    const footGroup = new THREE.Group();
    footGroup.position.set(side * 0.04, -0.65, 0.46);
    footGroup.rotation.set(0.24, 0, 0);
    shinGroup.add(footGroup);

    const padGeom = track(new THREE.SphereGeometry(0.092, 12, 10));
    padGeom.scale(1.18, 0.78, 1.20);
    footGroup.add(new THREE.Mesh(padGeom, talonScaleMat));

    const toeConfigs = [
      { yaw: -0.58, len: 0.44, curl: 1.18, pitch: 0.06, thick: 0.056, isRear: false },
      { yaw: 0.0, len: 0.56, curl: 1.24, pitch: -0.02, thick: 0.064, isRear: false },
      { yaw: 0.58, len: 0.44, curl: 1.18, pitch: 0.06, thick: 0.056, isRear: false },
      { yaw: Math.PI, len: 0.40, curl: 1.14, pitch: 0.10, thick: 0.058, isRear: true },
    ];

    const toes: { group: THREE.Group; basePitch: number; isRear: boolean }[] = [];
    for (const toe of toeConfigs) {
      const toeHolder = new THREE.Group();
      toeHolder.rotation.order = 'YXZ';
      toeHolder.rotation.set(toe.pitch, toe.yaw, 0);
      footGroup.add(toeHolder);
      toes.push({ group: toeHolder, basePitch: toe.pitch, isRear: toe.isRear });

      const toeCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 0.05, toe.len * 0.36),
        new THREE.Vector3(0, -0.08 * toe.curl, toe.len * 0.74),
        new THREE.Vector3(0, -0.26 * toe.curl, toe.len * 0.94),
      ]);
      const toeGeom = track(
        createTaperedTubeGeometry(toeCurve, 14, 10, (u) => {
          const base = toe.thick * (1 - u * 0.34);
          const joint1 = Math.exp(-Math.pow((u - 0.38) / 0.11, 2)) * 0.011;
          const joint2 = Math.exp(-Math.pow((u - 0.74) / 0.10, 2)) * 0.009;
          return base + joint1 + joint2;
        }),
      );
      toeHolder.add(new THREE.Mesh(toeGeom, talonScaleMat));

      const clawCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -0.26 * toe.curl, toe.len * 0.94),
        new THREE.Vector3(0, -0.46 * toe.curl, toe.len * 1.02),
        new THREE.Vector3(0, -0.58 * toe.curl, toe.len * 0.72),
      ]);
      const clawGeom = track(
        createTaperedTubeGeometry(clawCurve, 12, 8, (u) => Math.max(0.005, 0.044 * Math.pow(1 - u, 0.80))),
      );
      toeHolder.add(new THREE.Mesh(clawGeom, clawMat));
    }

    return { hip: legGroup, shin: shinGroup, foot: footGroup, toes, side, isRaisedSide };
  };

  const leftLeg = buildLeg(1);
  const rightLeg = buildLeg(-1);

  // =========================================================================
  // 5. LUSH 3-TIER SWEEPING FEATHERED TAIL FAN (羽毛化凤尾盘) & BARBED PLUMES
  // =========================================================================
  const tailGroup = new THREE.Group();
  tailGroup.name = 'TailGroup';
  tailGroup.userData.phoenixRegion = 'tail';
  tailGroup.rotation.order = 'YXZ';
  // Anchored seamlessly beneath the upright rounded rump
  tailGroup.position.set(0.06, -0.92, -0.34);
  tailGroup.rotation.set(0.08, 0.24, -0.02);
  bodyGroup.add(tailGroup);

  // 5A. Sculpted 3-Tier Feathered Tail Fan ("尾盘") — dynamically transitions between solo portrait side-fan
  //     and true symmetric trailing aerodynamic rudder fan behind the bird along -Z!
  interface AnimatedTailFanFeather {
    mesh: THREE.Mesh;
    tierIdx: number;
    centeredFrac: number; // [-1..1] symmetric fan slot (left <-> right)
    soloPos: [number, number, number];
    soloRot: [number, number, number];
    flightPos: [number, number, number];
    phase: number;
  }
  const tailFanFeathers: AnimatedTailFanFeather[] = [];
  const tailFanTiers = [
    // Tier 1: Dense Upper Tail Coverts wrapping the rump-to-tail collar seamlessly
    { count: 12, lenMin: 0.96, lenMax: 1.44, width: 0.78, zOff: 0.14, yOff: 0.16, arcStart: -1.84, arcEnd: -0.36, geom: covertGeom, mat: covertFeatherMat },
    // Tier 2: Rich Mid Tail-Fan Disc (尾盘中层主扇羽) sweeping boldly outward in crimson-gold layers
    { count: 14, lenMin: 1.56, lenMax: 2.34, width: 0.82, zOff: 0.06, yOff: 0.08, arcStart: -1.80, arcEnd: -0.30, geom: secondaryGeom, mat: primaryFeatherMat },
    // Tier 3: Outer Sculpted Feathered Skirt Plumes bridging seamlessly into the 9 long sweeping feathered tail plumes
    { count: 12, lenMin: 2.20, lenMax: 3.25, width: 0.76, zOff: -0.04, yOff: 0.0, arcStart: -1.68, arcEnd: -0.26, geom: primaryGeomLeft, mat: primaryFeatherMat },
  ];

  for (let tIdx = 0; tIdx < tailFanTiers.length; tIdx++) {
    const tier = tailFanTiers[tIdx];
    for (let i = 0; i < tier.count; i++) {
      const frac = i / (tier.count - 1);
      const centeredFrac = frac * 2 - 1; // -1 (right) .. 0 (center) .. +1 (left)
      const centerWeight = Math.sin(frac * Math.PI);
      const angle = tier.arcStart + frac * (tier.arcEnd - tier.arcStart);
      const len = tier.lenMin + (0.35 * frac + 0.65 * centerWeight) * (tier.lenMax - tier.lenMin);

      const mat = tIdx === 1 && i % 3 === 1 ? covertFeatherMat : tier.mat;

      const f = new THREE.Mesh(tier.geom, mat);
      const soloPos: [number, number, number] = [
        -0.06 + frac * 0.42,
        tier.yOff + (frac - 0.5) * 0.14,
        tier.zOff - i * 0.008 + (0.5 - Math.abs(frac - 0.5)) * 0.08,
      ];
      const soloRot: [number, number, number] = [
        0.08 - tIdx * 0.05,
        (frac - 0.4) * 0.44,
        angle - Math.PI * 0.5,
      ];
      const flightPos: [number, number, number] = [
        centeredFrac * (0.20 + tIdx * 0.06),
        tier.yOff * 0.65 - Math.abs(centeredFrac) * 0.06 - tIdx * 0.04,
        tier.zOff * 0.6 - tIdx * 0.14 - Math.abs(centeredFrac) * 0.08,
      ];
      f.position.set(soloPos[0], soloPos[1], soloPos[2]);
      f.scale.set(tier.width, len, 1.0);
      f.rotation.order = 'YXZ';
      f.rotation.set(soloRot[0], soloRot[1], soloRot[2]);
      f.castShadow = true;
      tailGroup.add(f);
      tailFanFeathers.push({
        mesh: f,
        tierIdx: tIdx,
        centeredFrac,
        soloPos,
        soloRot,
        flightPos,
        phase: i * 0.42 + tIdx * 1.1,
      });
    }
  }

  // 5B. 9 Long Lacy-Barbed Flowing Phoenix Tail Plumes (5 feathered ocellus plumes + 4 dedicated feathered streamers)
  const tailPlumes: TailPlumeMesh[] = [];
  const tailSegments = 30;
  for (const spec of TAIL_PLUME_SPECS) {
    const geom = track(createDynamicRibbonGeometry(tailSegments));
    // Dedicated feathered alpha textures for BOTH ocellus plumes AND long streamers (zero stretched smooth ribbons!)
    const mat = spec.hasOcellus ? tailOcellusMat : tailStreamerMat;
    const mesh = new THREE.Mesh(geom, mat);
    mesh.frustumCulled = false;
    tailGroup.add(mesh);
    const entry: TailPlumeMesh = { spec, geometry: geom, mesh, segmentsL: tailSegments };
    updateDynamicRibbonGeometry(entry, 0, false, 1.0);
    tailPlumes.push(entry);
  }

  // Subtle narrow flame wisps trailing softly alongside the upper/mid hero tail plumes (never curling under the feet!)
  const tailFlameRibbons: TailPlumeMesh[] = [];
  for (const plumeIdx of [0, 1, 3]) {
    const baseSpec = TAIL_PLUME_SPECS[plumeIdx];
    const flameSpec: TailPlumeSpec = {
      ...baseSpec,
      baseOffsetY: baseSpec.baseOffsetY + 0.08,
      baseWidth: baseSpec.baseWidth * 0.46,
      phaseOffset: baseSpec.phaseOffset + 0.5,
      waveAmp: baseSpec.waveAmp * 1.12,
    };
    const geom = track(createDynamicRibbonGeometry(22));
    const mesh = new THREE.Mesh(geom, tailFlameMat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    tailGroup.add(mesh);
    const entry: TailPlumeMesh = { spec: flameSpec, geometry: geom, mesh, segmentsL: 22 };
    updateDynamicRibbonGeometry(entry, 0, false, 0.52);
    tailFlameRibbons.push(entry);
  }

  // =========================================================================
  // 6. VOLUMETRIC BODY FLAME MANTLE & INCANDESCENT BACKLIT CORE HALO
  // =========================================================================
  const dorsalFlameConfigs = [
    { pos: [0, 0.62, -0.34], rot: [-0.30, 0.0, 0.0], size: [1.15, 1.55, 0.22] },
    { pos: [0.24, 0.12, -0.46], rot: [-0.26, 0.45, -0.14], size: [1.25, 1.65, 0.24] },
    { pos: [-0.24, 0.12, -0.46], rot: [-0.26, -0.45, 0.14], size: [1.25, 1.65, 0.24] },
    { pos: [0, -0.48, -0.52], rot: [-0.22, 0.08, 0.0], size: [1.45, 1.75, 0.26] },
  ];

  for (const cfg of dorsalFlameConfigs) {
    const fGeom = track(createFlameCrestGeometry(cfg.size[0], cfg.size[1], cfg.size[2]));
    const fMesh = new THREE.Mesh(fGeom, bodyFlameMat);
    fMesh.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
    fMesh.rotation.set(cfg.rot[0], cfg.rot[1], cfg.rot[2]);
    fMesh.renderOrder = 3;
    bodyGroup.add(fMesh);
  }

  // Backlit golden core radiance behind lower back/rump & underwings
  const coreHaloSprites: THREE.Sprite[] = [];
  const haloDefs = [
    { pos: [0.06, -0.48, -0.62], scale: 3.6, colorHex: palette.midHex, opacity: 0.50 },
    { pos: [0.06, -0.48, -0.62], scale: 1.75, colorHex: palette.coreHex, opacity: 0.58 },
    { pos: [0.0, 0.45, -0.32], scale: 2.2, colorHex: palette.outerHex, opacity: 0.30 },
  ];

  for (const h of haloDefs) {
    const sMat = track(
      new THREE.SpriteMaterial({
        map: textures.glowSprite,
        color: h.colorHex,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        opacity: h.opacity,
      }),
    );
    const sprite = new THREE.Sprite(sMat);
    sprite.position.set(h.pos[0], h.pos[1], h.pos[2]);
    sprite.scale.set(h.scale, h.scale, 1);
    sprite.renderOrder = 2;
    bodyGroup.add(sprite);
    coreHaloSprites.push(sprite);
  }

  const leftTipAnchor = new THREE.Object3D();
  leftTipAnchor.position.set(3.4, 0.72, -0.08);
  leftWing.wrist.add(leftTipAnchor);

  const rightTipAnchor = new THREE.Object3D();
  rightTipAnchor.position.set(-3.4, 0.72, -0.08);
  rightWing.wrist.add(rightTipAnchor);

  // =========================================================================
  // REAL-TIME AERODYNAMIC POSE, BIOMIMETIC FEATHER AEROELASTICITY & PALETTE
  // =========================================================================
  const updateWing = (
    wing: WingRig,
    k: PhoenixPoseState['leftWing'],
    t: number,
    pose: PhoenixPoseState,
  ) => {
    const s = wing.side;
    // Physically decoupled XYZ avian wing joints (perpendicular-to-airfoil flapping!):
    // - Local X (pitch): tilts broad ventral surface downward against gravity + subtle helical twist on up/down
    // - Local Y (yaw):   true perpendicular-to-surface flap (+ = High-Back upstroke, - = Low-Forward downstroke!)
    // - Local Z (roll):  calm in-plane swept-wing contour & gentle carpal tuck (zero forward-back circling)
    wing.shoulder.rotation.set(k.shoulderPitch, s * k.shoulderYaw, s * k.shoulderRoll);
    wing.elbow.rotation.set(k.elbowPitch, s * k.elbowYaw, s * k.elbowRoll);
    wing.wrist.rotation.set(k.wristPitch, s * k.wristYaw, s * k.wristRoll);

    const hasRuffle = pose.ruffleSide === s && pose.ruffleStrength > 0.005;
    const airspeed = pose.featherAirspeed;
    const flow = pose.flightFlow;

    // Per-feather biomimetic aeroelasticity + airflow speed sweep + turn slipstream flutter + pointer ruffle
    for (const ff of wing.flightFeathers) {
      // 1. Elastic upward tip bow during downstroke & high-speed airflow load
      const aeroFlexX = -(k.downstrokeLoad + flow * airspeed * 0.22) * Math.pow(ff.u, 1.55) * 0.17;

      // 2. Progressive feathering twist on outer slotted primaries during upstroke
      const primaryFrac = ff.isPrimary ? Math.max(0, (ff.u - 0.62) / 0.38) : 0;
      const venetianRotY = ff.isPrimary
        ? s * k.venetianFeatherTwist * (0.10 + 0.16 * primaryFrac)
        : s * k.venetianFeatherTwist * 0.025 * ff.u;
      // Airspeed sweeps outer feathers sleekly backward; banked turns deflect feathers slightly into slipstream
      const airflowSweepZ = -s * flow * (airspeed * 0.095 * ff.u) + flow * pose.tailTurnBend * 0.055 * ff.u;
      const splayRotZ =
        (ff.isPrimary ? s * (k.primarySplay - 1.0) * (0.07 + 0.14 * primaryFrac) : 0) +
        airflowSweepZ;

      // 3. Organic high-speed slipstream micro-ripple along trailing edge
      const flutterFreq = 6.0 + flow * airspeed * 7.5;
      const airFlutter =
        Math.sin(t * flutterFreq - ff.u * 7.5 + ff.index * 0.32) *
        (0.008 + k.downstrokeLoad * 0.012 + k.venetianFeatherTwist * 0.010 + flow * airspeed * 0.014);

      // 4. Localized interactive pointer-brush feather ruffle wave (抚羽仿生波纹)
      let ruffleX = 0;
      let ruffleY = 0;
      let ruffleZ = 0;
      if (hasRuffle) {
        const dist = (ff.u - pose.ruffleSpanU) / 0.16;
        const gaussian = Math.exp(-dist * dist) * pose.ruffleStrength;
        const ripple = Math.sin(t * 14.0 - ff.u * 12.0);
        ruffleX = gaussian * (0.14 + 0.08 * ripple);
        ruffleY = s * gaussian * 0.14 * ripple;
        ruffleZ = s * gaussian * 0.07;
      }

      ff.mesh.rotation.set(
        ff.baseRotX + aeroFlexX + airFlutter + ruffleX,
        ff.baseRotY + venetianRotY + ruffleY,
        ff.baseRotZ + splayRotZ + ruffleZ,
      );
    }

    // Alula (小翼羽) subtle leading-edge slat lift on peak downstroke / wing burst
    for (const af of wing.alulaFeathers) {
      const deploy = k.alulaDeploy * (0.7 + af.index * 0.15);
      af.mesh.rotation.set(
        af.baseRotX + deploy * 0.14,
        af.baseRotY - s * deploy * 0.12,
        af.baseRotZ + s * deploy * 0.13,
      );
    }

    // Covert plumage airflow wave & localized pointer ruffle
    const covFreq = 6.4 + flow * airspeed * 6.5;
    for (const cf of wing.covertFeathers) {
      const covFlutter =
        Math.sin(t * covFreq - cf.u * 7.5) *
        (0.008 + k.downstrokeLoad * 0.014 + flow * airspeed * 0.012);
      let covRuffleX = 0;
      let covRuffleZ = 0;
      if (hasRuffle) {
        const dist = (cf.u - pose.ruffleSpanU) / 0.18;
        const gaussian = Math.exp(-dist * dist) * pose.ruffleStrength;
        covRuffleX = gaussian * 0.22;
        covRuffleZ = s * gaussian * 0.09;
      }
      cf.mesh.rotation.x = cf.baseRotX + covFlutter + covRuffleX;
      cf.mesh.rotation.z = cf.baseRotZ + covRuffleZ;
    }
  };

  bodyGroup.rotation.order = 'YXZ';
  neckGroup.rotation.order = 'YXZ';
  const tailTrajectoryScratch: TailTrajectoryInput = {
    flightFlow: 0,
    tailSpread: 1,
    turnBend: 0,
    pitchBend: 0,
    airspeed: 0.55,
    localSpine: undefined,
  };

  const updatePose = (
    pose: PhoenixPoseState,
    t: number,
    frozen: boolean,
    flameIntensity: number,
    tailLocalSpine?: ReadonlyArray<{ x: number; y: number; z: number }>,
  ) => {
    const flow = pose.flightFlow;
    bodyGroup.position.y = pose.bodyHeaveY;
    bodyGroup.rotation.set(pose.bodyPitch, pose.bodyYaw, pose.bodyRoll);

    neckGroup.rotation.set(pose.neckPitch, pose.neckYaw, pose.neckRoll);
    // In solo portrait mode (flow=0), keep classic -0.32 3/4 gaze; in flight (flow=1), look actively along trajectory!
    const portraitYawBias = -0.32 * (1 - flow);
    headGroup.rotation.set(0.02 + pose.headPitch, portraitYawBias + pose.headYaw, pose.headRoll);

    updateWing(leftWing, pose.leftWing, t, pose);
    updateWing(rightWing, pose.rightWing, t, pose);

    // Crown crest plumes stream sleekly backward with oncoming airflow & bend gracefully into turns!
    for (const cf of crestFeathers) {
      const flutter =
        Math.sin(pose.crestWavePhase + cf.phase) *
        (0.065 + pose.crestFlare * 0.06 + flow * pose.featherAirspeed * 0.055);
      const flareLift = -pose.crestFlare * 0.22;
      const windSweepBack = -pose.crestSweepBack * 0.34;
      const turnDeflectZ = pose.crestTurnBend * 0.22;
      cf.mesh.rotation.x = cf.baseRotX + flutter + flareLift + windSweepBack;
      cf.mesh.rotation.z =
        cf.baseRotZ * (1 + pose.crestFlare * 0.35 - pose.crestSweepBack * 0.20) +
        turnDeflectZ +
        Math.cos(pose.crestWavePhase * 0.8 + cf.phase) * (0.035 + pose.crestFlare * 0.04);
    }

    // Realistic avian leg articulation:
    //   - legRetract ≈ 1 (soaring/glide): legs & talons fold cleanly back UNDER the belly/under-tail coverts
    //   - legRetract ≈ 0 (hover/landing): legs reach downward & forward with talons splayed open to perch
    const updateLeg = (leg: LegRig, tuckSign: number) => {
      const lp = computePhoenixLegPose(
        pose.legRetract,
        pose.bodyPitch,
        pose.talonTuck,
        leg.side,
        leg.isRaisedSide,
        tuckSign,
      );
      leg.hip.position.set(lp.hipX, lp.hipY, lp.hipZ);
      leg.hip.rotation.set(lp.hipRotX, lp.hipRotY, lp.hipRotZ);
      leg.shin.rotation.x = lp.shinRotX;
      leg.foot.rotation.x = lp.footRotX;

      for (const toe of leg.toes) {
        if (toe.isRear) {
          toe.group.rotation.x = toe.basePitch + lp.rearToeDeltaX;
        } else {
          toe.group.rotation.x = toe.basePitch + lp.frontToeDeltaX;
        }
      }
    };

    updateLeg(leftLeg, 1);
    updateLeg(rightLeg, -0.8);

    // Trajectory-coupled tail rudder orientation & centered anchor in flight
    tailGroup.position.set(
      THREE.MathUtils.lerp(0.06, 0.0, flow),
      THREE.MathUtils.lerp(-0.92, -0.82, flow),
      THREE.MathUtils.lerp(-0.34, -0.42, flow),
    );
    tailGroup.rotation.set(
      0.08 - pose.bodyPitch * (0.35 + flow * 0.30) + pose.tailPitch,
      THREE.MathUtils.lerp(0.24, 0.0, flow) + pose.tailYaw,
      THREE.MathUtils.lerp(-0.02, 0.0, flow) + pose.tailRoll,
    );

    // 3-Tier sculpted tail fan feathers smoothly align along -Z flight wake, spread/narrow with speed & bend in turns!
    const fanFlutterFreq = 5.5 + flow * pose.featherAirspeed * 6.0;
    for (const tf of tailFanFeathers) {
      const sp = tf.soloPos;
      const fp = tf.flightPos;
      tf.mesh.position.set(
        THREE.MathUtils.lerp(sp[0], fp[0] * pose.tailSpread, flow),
        THREE.MathUtils.lerp(sp[1], fp[1], flow),
        THREE.MathUtils.lerp(sp[2], fp[2], flow),
      );

      // In flight mode (YXZ order): Rx ≈ -Math.PI/2 points local +Y feather shaft straight back along -Z!
      const fanYaw = tf.centeredFrac * (0.58 * pose.tailSpread) + pose.tailTurnBend * (0.24 + tf.tierIdx * 0.09);
      const fanFlutter =
        Math.sin(t * fanFlutterFreq + tf.phase) * (0.025 + pose.featherAirspeed * 0.045) * flow;
      const flightRx =
        -Math.PI * 0.52 +
        tf.tierIdx * 0.05 +
        pose.tailPitchBend * (0.22 + tf.tierIdx * 0.08) +
        fanFlutter;
      const flightRy = -fanYaw;
      const flightRz = tf.centeredFrac * 0.14 * pose.tailSpread + pose.tailTurnBend * 0.10;

      tf.mesh.rotation.set(
        THREE.MathUtils.lerp(tf.soloRot[0], flightRx, flow),
        THREE.MathUtils.lerp(tf.soloRot[1], flightRy, flow),
        THREE.MathUtils.lerp(tf.soloRot[2], flightRz, flow),
      );
    }

    tailTrajectoryScratch.flightFlow = flow;
    tailTrajectoryScratch.tailSpread = pose.tailSpread;
    tailTrajectoryScratch.turnBend = pose.tailTurnBend;
    tailTrajectoryScratch.pitchBend = pose.tailPitchBend;
    tailTrajectoryScratch.airspeed = pose.featherAirspeed;
    tailTrajectoryScratch.localSpine = tailLocalSpine;

    for (const tp of tailPlumes) {
      updateDynamicRibbonGeometry(tp, t, frozen, 1.0, pose.tailWhipEnergy, tailTrajectoryScratch);
    }
    for (const fr of tailFlameRibbons) {
      updateDynamicRibbonGeometry(fr, t * 1.18, frozen, 0.50, pose.tailWhipEnergy, tailTrajectoryScratch);
    }

    const intensityScale = 0.55 + 0.55 * flameIntensity;
    coreHaloSprites[0].scale.setScalar(3.7 * pose.heartPulse * (0.85 + 0.2 * flameIntensity));
    coreHaloSprites[0].material.opacity = Math.min(0.86, 0.54 * intensityScale + pose.crestFlare * 0.14);
    coreHaloSprites[1].scale.setScalar(1.9 * pose.heartPulse);
    coreHaloSprites[1].material.opacity = Math.min(0.95, 0.64 * intensityScale + pose.crestFlare * 0.16);
    coreHaloSprites[2].material.opacity = Math.min(0.64, 0.34 * intensityScale + pose.crestFlare * 0.14);

    eyeIrisMat.emissiveIntensity =
      (2.1 + 0.45 * pose.heartPulse + pose.crestFlare * 1.45) * (0.78 + 0.32 * flameIntensity);
    for (const eh of eyeHaloSprites) {
      eh.scale.set(
        0.22 + 0.04 * pose.heartPulse + pose.crestFlare * 0.12,
        0.17 + 0.03 * pose.heartPulse + pose.crestFlare * 0.09,
        1,
      );
      eh.material.opacity = Math.min(0.95, 0.55 * intensityScale + pose.crestFlare * 0.28);
    }
  };

  const applyPalette = (pal: FlamePalette) => {
    primaryFeatherMat.sheenColor.setHex(pal.midHex);
    covertFeatherMat.sheenColor.setHex(pal.outerHex);
    tailOcellusMat.sheenColor.setHex(pal.midHex);
    tailStreamerMat.sheenColor.setHex(pal.outerHex);
    bodyPlumageMat.sheenColor.setHex(pal.outerHex);
    eyeIrisMat.color.setHex(pal.eyeHex);
    eyeIrisMat.emissive.setHex(pal.eyeHex);
    for (const eh of eyeHaloSprites) {
      eh.material.color.setHex(pal.eyeHex);
    }
    coreHaloSprites[0].material.color.setHex(pal.midHex);
    coreHaloSprites[1].material.color.setHex(pal.coreHex);
    coreHaloSprites[2].material.color.setHex(pal.outerHex);
  };

  const getWorldTailTipPositions = (out: THREE.Vector3[]) => {
    tailGroup.updateMatrixWorld(true);
    for (let i = 0; i < Math.min(out.length, tailPlumes.length); i++) {
      const posAttr = tailPlumes[i].geometry.attributes.position as THREE.BufferAttribute;
      const tipIdx = tailPlumes[i].segmentsL * 3 + 1;
      out[i].set(posAttr.getX(tipIdx), posAttr.getY(tipIdx), posAttr.getZ(tipIdx));
      tailGroup.localToWorld(out[i]);
    }
  };

  const getWorldWingTipPositions = (leftOut: THREE.Vector3, rightOut: THREE.Vector3) => {
    leftTipAnchor.getWorldPosition(leftOut);
    rightTipAnchor.getWorldPosition(rightOut);
  };

  const getWorldHeadPosition = (out: THREE.Vector3) => {
    headGroup.getWorldPosition(out);
  };

  const dispose = () => {
    for (const d of disposables) {
      d.dispose();
    }
  };

  return {
    root,
    bodyGroup,
    neckGroup,
    headGroup,
    crestGroup,
    crestFeathers,
    leftWing,
    rightWing,
    leftLeg,
    rightLeg,
    tailGroup,
    tailPlumes,
    tailFlameRibbons,
    coreHaloSprites,
    eyeMaterials,
    eyeHaloSprites,
    updatePose,
    applyPalette,
    getWorldTailTipPositions,
    getWorldWingTipPositions,
    getWorldHeadPosition,
    dispose,
  };
}
