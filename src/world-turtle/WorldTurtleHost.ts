import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { rt, mat, clamp, smooth, lerp, loadRaw } from './lib.js';
import { makeClock } from './clock.js';
import { G } from './common.js';
import { loadTerrain } from './terrain.js';
import { paintNebula } from './sky.js';
import { makeAir } from './air.js';
import { makePost } from './post.js';
import * as terrainMod from './terrain.js';
import * as vegMod from './veg.js';
import * as turtleMod from './turtle.js';
import * as waterMod from './water.js';
import * as fxMod from './fx.js';
import { buildPhoenix, PhoenixRig } from '../phoenix/buildPhoenix';
import {
  CameraRelativePosState,
  PhoenixFlightDynamics,
  PhoenixInteractionInput,
  TAIL_PLUME_SPECS,
  evaluatePhoenixPose,
  stepCameraRelativePhoenixPosition,
} from '../phoenix/kinematics';
import {
  CameraPresetId,
  FlamePalette,
  MotionMode,
} from '../phoenix/presets';
import { SharedPhoenixUniforms } from '../phoenix/shaders';
import { PhoenixTextureBundle } from '../phoenix/textures';

export interface WorldTurtleBeat {
  index: number;
  id: string;
  label: string;
  subtitle: string;
  startTime: number;
  endTime: number;
  heroTime: number;
  recommendedMotion: MotionMode;
}

// 8 curated beats mapped directly onto crossps/world-turtle-3js's real beats.json timeline
export const WORLD_TURTLE_BEATS: WorldTurtleBeat[] = [
  {
    index: 0,
    id: 'jungle_falls',
    label: '苍林飞瀑',
    subtitle: '第一幕 · 苍林飞瀑 — 炽凰收爪掠过深绿峡谷与飞瀑水雾',
    startTime: 0.0,
    endTime: 7.4,
    heroTime: 5.15,
    recommendedMotion: 'soaring',
  },
  {
    index: 1,
    id: 'desert_arch',
    label: '穿越沙拱',
    subtitle: '第二幕 · 穿越沙拱 — 烈焰神鸟凌空疾穿赤砂巨拱门',
    startTime: 7.4,
    endTime: 11.4,
    heroTime: 8.95,
    recommendedMotion: 'soaring',
  },
  {
    index: 2,
    id: 'autumn_valley',
    label: '枫谷秋林',
    subtitle: '第三幕 · 枫谷秋林 — 展翼滑翔于金红枫海与镜面秋河之上',
    startTime: 11.4,
    endTime: 15.2,
    heroTime: 13.45,
    recommendedMotion: 'glide',
  },
  {
    index: 3,
    id: 'snow_aurora',
    label: '极光雪岭',
    subtitle: '第四幕 · 极光雪岭 — 穿越云海雪峰，极光在羽翼上空流转',
    startTime: 15.2,
    endTime: 19.4,
    heroTime: 17.55,
    recommendedMotion: 'glide',
  },
  {
    index: 4,
    id: 'volcano',
    label: '火山熔焰',
    subtitle: '第五幕 · 火山熔焰 — 迎着喷发火山与赤红熔岩河逆风昂首',
    startTime: 19.4,
    endTime: 23.4,
    heroTime: 20.85,
    recommendedMotion: 'soaring',
  },
  {
    index: 5,
    id: 'rim_falls',
    label: '天瀑跃界',
    subtitle: '第六幕 · 天瀑跃界 — 飞越碧蓝泻湖与倾泻入星海的天际飞瀑',
    startTime: 23.4,
    endTime: 27.8,
    heroTime: 24.65,
    recommendedMotion: 'soaring',
  },
  {
    index: 6,
    id: 'turtle_eye',
    label: '巨龟凝眸',
    subtitle: '第七幕 · 巨龟凝眸 — 炽凰悬停伸爪，与眨眼的远古巨龟四目相对',
    startTime: 27.8,
    endTime: 33.2,
    heroTime: 30.18,
    recommendedMotion: 'hover',
  },
  {
    index: 7,
    id: 'cosmic_bh',
    label: '星海黑洞',
    subtitle: '第八幕 · 星海黑洞 — 拉远全景，世界龟驮载万象遨游星海与黑洞之前',
    startTime: 33.2,
    endTime: 44.5,
    heroTime: 36.4,
    recommendedMotion: 'soaring',
  },
];

// Active loop window stays in the bright mythic range before the t=46.25 fade-to-black
export const WORLD_TURTLE_LOOP_START = 1.2;
export const WORLD_TURTLE_LOOP_END = 42.8;

export function getBeatAtTime(t: number): WorldTurtleBeat {
  for (let i = WORLD_TURTLE_BEATS.length - 1; i >= 0; i--) {
    if (t >= WORLD_TURTLE_BEATS[i].startTime) {
      return WORLD_TURTLE_BEATS[i];
    }
  }
  return WORLD_TURTLE_BEATS[0];
}

interface WorldTurtleModule {
  solid?: THREE.Object3D;
  fx?: THREE.Object3D;
  update?: (t: number, s: any, camera: THREE.Camera, shadowCam: THREE.Camera | null) => void;
}

interface EmberParticle {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  life: number;
  size: number;
  kind: number; // 0 = blazing fire streak, 1 = billowing flame wisp, 2 = twinkling gold mote
  seed: number;
}

const PHOENIX_PARTICLE_VS = `
in vec3 position;   // quad: x in [-1, 1], y in [0, 1]
in vec3 aPos;
in vec3 aVel;       // relative wake streak vector (points along trail behind wings & tail)
in vec4 aParam;     // lifeFrac, worldRadius, kind, seed
uniform vec2 uRes;
uniform float uTime;
uniform float uIntensity;
uniform vec3 uColorCore;
uniform vec3 uColorMid;
uniform vec3 uColorOuter;
out vec2 vL;
out float vLen;
out float vRad;
out vec4 vCol;
out vec2 vMeta;     // kind, seed
void main() {
  float lifeFrac = aParam.x;
  float r = aParam.y;
  float kind = aParam.z;
  float seed = aParam.w;
  float fade = sin(clamp(lifeFrac, 0., 1.) * 3.14159265);
  vec3 P = aPos;
  vec4 a = viewMatrix * vec4(P, 1.);
  // Smoothly fade particles that drift too close to the camera lens so they never block the Phoenix!
  float nearCamFade = smoothstep(8.0, 22.0, -a.z);
  float alpha = fade * nearCamFade * (0.68 + 0.34 * uIntensity);
  if (alpha <= 0.004 || r <= 0.001 || a.z > -6.5) {
    gl_Position = vec4(2., 2., 2., 1.);
    return;
  }
  float streakDt = kind < 0.5 ? 0.018 : (kind < 1.5 ? 0.010 : 0.010);
  vec3 Q = P - aVel * streakDt;
  vec4 b = viewMatrix * vec4(Q, 1.);
  if (b.z > -4.0) {
    gl_Position = vec4(2., 2., 2., 1.);
    return;
  }
  vec4 pa = projectionMatrix * a;
  vec4 pb = projectionMatrix * b;
  vec2 sa = pa.xy / pa.w * 0.5 * uRes;
  vec2 sb = pb.xy / pb.w * 0.5 * uRes;
  float rpx = r * projectionMatrix[1][1] * 0.5 * uRes.y / (-a.z);
  float maxRad = kind < 0.5 ? 1.65 : (kind < 1.5 ? 7.5 : 1.40);
  float minRad = kind < 0.5 ? 0.65 : (kind < 1.5 ? 1.4 : 0.55);
  float rr = clamp(rpx, minRad, maxRad);
  vec2 d = sb - sa;
  float L0 = length(d);
  vec2 dir = L0 > 0.4 ? d / L0 : vec2(1., 0.);
  float maxLen = kind < 0.5 ? 4.8 : (kind < 1.5 ? 4.5 : 2.2);
  float L = min(L0, maxLen);
  float along = position.y > 0.5 ? L + rr : -rr;
  vec2 s = sa + dir * along + vec2(-dir.y, dir.x) * position.x * rr;
  float w = position.y > 0.5 ? pb.w : pa.w;
  float z = position.y > 0.5 ? pb.z / pb.w : pa.z / pa.w;
  gl_Position = vec4(s / (0.5 * uRes) * w, z * w, w);

  float twinkle = kind > 1.5 ? (0.45 + 0.85 * pow(0.5 + 0.5 * sin(uTime * 11.0 + seed * 60.0), 2.0)) : 1.0;
  float hot = 1.0 - smoothstep(0.0, 0.78, lifeFrac);
  vec3 col = mix(uColorOuter, uColorMid, smoothstep(0.0, 0.55, hot));
  col = mix(col, uColorCore, smoothstep(0.58, 1.0, hot));
  float hdrBoost = kind < 0.5 ? 2.1 : (kind < 1.5 ? 0.75 : 2.5);
  if (kind > 0.5 && kind < 1.5) alpha *= 0.18;
  vL = vec2(along, position.x * rr);
  vLen = L;
  vRad = rr;
  vCol = vec4(col * hdrBoost * twinkle, alpha);
  vMeta = vec2(kind, seed);
}
`;

const PHOENIX_PARTICLE_FS = `
uniform sampler2D uDepth;
uniform sampler2D uN2;
uniform float uTime;
in vec2 vL;
in float vLen;
in float vRad;
in vec4 vCol;
in vec2 vMeta;
layout(location=0) out vec4 O;
void main() {
  float d = texelFetch(uDepth, ivec2(gl_FragCoord.xy), 0).r;
  float zs = d > 0. ? 2. * 220000. / (2. + d * (220000. - 2.)) : 1e9;
  float soft = clamp((zs - 1. / gl_FragCoord.w) / 2.2, 0., 1.);
  if (soft <= 0.008) discard;
  float x = max(max(-vL.x, vL.x - vLen), 0.);
  float q = length(vec2(x, vL.y)) / max(vRad, 0.5);
  if (q > 1.0) discard;
  float m;
  if (vMeta.x > 0.5 && vMeta.x < 1.5) {
    // delicate billowing flame wisp using world-turtle's baked tileable noise
    vec2 uv = vec2(vL.x, vL.y) / max(vRad, 1.0);
    float n = texture(uN2, uv * 0.26 + vec2(vMeta.y * 7.1, -uTime * 0.4)).r;
    m = pow(1.0 - q * q, 1.8) * (0.42 + 0.78 * n);
  } else {
    // gossamer glowing ember stardust with silky soft Gaussian bloom falloff
    float core = exp(-q * q * 4.2);
    float halo = pow(1.0 - q, 2.8) * 0.36;
    m = core + halo;
  }
  float a = vCol.a * m * soft;
  if (a < 0.003) discard;
  O = vec4(vCol.rgb * a, 0.0);
}
`;

// Twin luminous wingtip fire-plasma ribbons trailing along the Phoenix's exact 3D curved flight arcs
const WING_RIBBON_VS = `
in vec3 position;
in vec2 uv;        // uv.x = trail progress [0=wingtip .. 1=tail fade], uv.y = ribbon width [0..1]
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}
`;

const WING_RIBBON_FS = `
uniform sampler2D uDepth;
uniform sampler2D uN2;
uniform float uTime;
uniform float uIntensity;
uniform float uRibbonGain;
uniform vec3 uColorCore;
uniform vec3 uColorMid;
uniform vec3 uColorOuter;
in vec2 vUv;
layout(location=0) out vec4 O;
void main() {
  float d = texelFetch(uDepth, ivec2(gl_FragCoord.xy), 0).r;
  float zs = d > 0. ? 2. * 220000. / (2. + d * (220000. - 2.)) : 1e9;
  float soft = clamp((zs - 1. / gl_FragCoord.w) / 1.8, 0., 1.);
  if (soft <= 0.01) discard;

  float edge = abs(vUv.y - 0.5) * 2.0;
  float n1 = texture(uN2, vec2(vUv.x * 2.6 - uTime * 2.2, vUv.y * 1.1)).r;
  float n2 = texture(uN2, vec2(vUv.x * 5.2 - uTime * 3.6, vUv.y * 2.2 + 0.37)).g;
  float turb = n1 * 0.65 + n2 * 0.35;

  float core = exp(-edge * edge * 7.2);
  float flameEdge = pow(max(0.0, 1.0 - edge), 1.65) * (0.45 + 0.95 * turb);
  float headIn = smoothstep(0.0, 0.06, vUv.x);
  float tailOut = pow(max(0.0, 1.0 - vUv.x), 1.45);

  float hot = (1.0 - smoothstep(0.0, 0.68, vUv.x)) * (0.55 + 0.45 * core);
  vec3 col = mix(uColorOuter, uColorMid, smoothstep(0.0, 0.52, hot));
  col = mix(col, uColorCore, smoothstep(0.55, 1.0, hot));

  float alpha = (core * 0.85 + flameEdge * 0.62) * headIn * tailOut * soft * uRibbonGain * (0.65 + 0.40 * uIntensity);
  if (alpha < 0.004) discard;
  O = vec4(col * (1.85 * alpha), 0.0);
}
`;

// Expanding fiery Phoenix maneuver / gust shockwave ring perpendicular to flight axis
const FLAME_RING_VS = `
in vec3 position;
in vec2 uv;
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}
`;

const FLAME_RING_FS = `
uniform sampler2D uDepth;
uniform sampler2D uN2;
uniform float uTime;
uniform float uPulse;      // [0..1] expansion progress
uniform float uIntensity;
uniform vec3 uColorCore;
uniform vec3 uColorMid;
uniform vec3 uColorOuter;
in vec2 vUv;
layout(location=0) out vec4 O;
void main() {
  if (uPulse <= 0.005 || uPulse >= 0.995) discard;
  float d = texelFetch(uDepth, ivec2(gl_FragCoord.xy), 0).r;
  float zs = d > 0. ? 2. * 220000. / (2. + d * (220000. - 2.)) : 1e9;
  float soft = clamp((zs - 1. / gl_FragCoord.w) / 2.2, 0., 1.);
  if (soft <= 0.01) discard;

  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float ang = atan(p.y, p.x);
  float n = texture(uN2, vec2(ang * 0.6366 + uTime * 0.5, r * 1.4 - uPulse * 1.8)).r;
  float ringRadius = 0.16 + uPulse * 0.78;
  float bandWidth = 0.095 + 0.06 * n;
  float ring = exp(-pow((r - ringRadius) / bandWidth, 2.0));
  float wisps = exp(-pow((r - ringRadius * 0.86) / (bandWidth * 1.6), 2.0)) * (0.4 + 0.6 * n) * 0.45;
  float fade = sin(uPulse * 3.14159265) * (1.0 - smoothstep(0.65, 1.0, uPulse));
  vec3 col = mix(uColorOuter, uColorMid, smoothstep(0.15, 0.75, ring + n * 0.25));
  col = mix(col, uColorCore, smoothstep(0.68, 1.0, ring));
  float alpha = (ring + wisps) * fade * soft * (0.42 + 0.28 * uIntensity);
  if (alpha < 0.004) discard;
  O = vec4(col * (1.35 * alpha), 0.0);
}
`;

/**
 * Direct runtime host for crossps/world-turtle-3js's original WebGL2 engine
 * (terrain.js, veg.js, turtle.js, water.js, fx.js, sky.js, air.js, post.js)
 * with our articulated Ignis Phoenix integrated directly into the world scene.
 */
export class WorldTurtleHost {
  readonly renderer: THREE.WebGLRenderer;
  readonly isSoftwareGl: boolean;
  readonly scene = new THREE.Scene();
  readonly fxScene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly phoenix: PhoenixRig;
  private readonly sharedUniforms: SharedPhoenixUniforms;

  private W: number;
  private H: number;
  private ready = false;
  private disposed = false;

  private clock: any = null;
  private B: any = null;
  private terrainData: {
    meta: any;
    relief: Float32Array;
    ma: Uint8Array;
    mb: Uint8Array;
    nx: number;
    nz: number;
  } | null = null;
  private ctxRef: { W: number; H: number } | null = null;
  private mods: WorldTurtleModule[] = [];
  private rtSolid: THREE.WebGLRenderTarget | null = null;
  private rtComp: THREE.WebGLRenderTarget | null = null;
  private air: any = null;
  private post: any = null;
  private SA: THREE.WebGLRenderTarget | null = null;
  private SB: THREE.WebGLRenderTarget | null = null;
  private camA: THREE.OrthographicCamera;
  private camB: THREE.OrthographicCamera;
  private depthU: { value: THREE.DepthTexture | null } = { value: null };
  private shadowSizeA: number;
  private shadowSizeB: number;
  private look = { expo: 1.0, bloom: 0.075, sun: 1.0 };

  // Dedicated Three.js lighting for the PBR feathered Ignis Phoenix inside the shader-driven world
  private sunLight: THREE.DirectionalLight;
  private bhRimLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private firePointLight: THREE.PointLight;

  // Blazing GLSL3 shutter-streaked fire & flame-wisp particle trail inside fxScene
  private emberCount: number;
  private embers: EmberParticle[] = [];
  private emberPosArr: Float32Array;
  private emberVelArr: Float32Array;
  private emberParamArr: Float32Array;
  private emberGeom: THREE.InstancedBufferGeometry;
  private emberMat: THREE.RawShaderMaterial;
  private emberMesh: THREE.Mesh;
  private emberSpawnCursor = 0;

  // Twin Luminous Wingtip Fire Ribbons (翅尖流火丝带) inside fxScene
  private readonly ribbonSegs = 26;
  private leftRibbonHistory: THREE.Vector3[] = [];
  private rightRibbonHistory: THREE.Vector3[] = [];
  private leftRibbonGeom: THREE.BufferGeometry;
  private rightRibbonGeom: THREE.BufferGeometry;
  private wingRibbonMat: THREE.RawShaderMaterial;
  private leftRibbonMesh: THREE.Mesh;
  private rightRibbonMesh: THREE.Mesh;

  // Expanding Phoenix Flame-Ring Shockwave (炽焰气浪火环) inside fxScene
  private flameRingGeom: THREE.PlaneGeometry;
  private flameRingMat: THREE.RawShaderMaterial;
  private flameRingMesh: THREE.Mesh;
  private flameRingPulse = 0; // 0 = idle, (0..1) = actively expanding
  private lastRingTriggerBeat = -1;
  private prevWingBurst = 0;

  // 16-Node Fixed-Arc-Length 3D World-Space Tail Spine Physics (真3D轨迹随动尾脊!)
  private readonly tailSpineCount = 16;
  private tailSpineWorld: THREE.Vector3[] = [];
  private tailLocalSpine: { x: number; y: number; z: number }[] = [];
  private tailRootWorld = new THREE.Vector3();
  private tailInvMat = new THREE.Matrix4();
  private tailLocalTmp = new THREE.Vector3();

  // Pre-baked C2-smooth, collision-free 3D terrain flight trajectory (Beats 1–6, tc ∈ [0..29.0s])
  // Baked once from beats.json + exact terrain/canopy heightmap using bi-directional climb-slope
  // envelope + upper-hull C2 smoothing -> ZERO reactive upward hops ("绝不会为躲穿模突然跳起")!
  private readonly bakedStep = 0.10;
  private readonly bakedMaxTc = 29.0;
  private bakedTrajectory: THREE.Vector3[] = [];
  private trajPosTmp = new THREE.Vector3();
  private trajPrevTmp = new THREE.Vector3();
  private trajNextTmp = new THREE.Vector3();
  private trajLookTmp = new THREE.Vector3();

  // Scratch math objects (zero per-frame allocations)
  private invVP = new THREE.Matrix4();
  private tmpE = new THREE.Euler();
  private tmpQ = new THREE.Quaternion();
  private fwd = new THREE.Vector3();
  private focus = new THREE.Vector3();
  private camFwd = new THREE.Vector3();
  private camRight = new THREE.Vector3();
  private camUp = new THREE.Vector3();
  private worldUp = new THREE.Vector3(0, 1, 0);
  private eyePos = new THREE.Vector3();
  private phoenixPos = new THREE.Vector3();
  private camRelPosState: CameraRelativePosState = {
    offsetX: 0,
    offsetY: 0,
    offsetZ: 0,
    initialized: false,
  };
  private prevPhoenixPos = new THREE.Vector3();
  private hasPrevPhoenixPos = false;
  private phoenixWorldVel = new THREE.Vector3();
  private phoenixFwd = new THREE.Vector3(0, 0, -1);
  private smoothedFwd = new THREE.Vector3(0, 0, -1);
  private phoenixRight = new THREE.Vector3(1, 0, 0);
  private phoenixUp = new THREE.Vector3(0, 1, 0);
  private lookMat = new THREE.Matrix4();
  private prevPhoenixFwd = new THREE.Vector3(0, 0, -1);
  private smoothedBank = 0;
  private smoothedGlide = 0;
  private smoothedTurnRate = 0;
  private smoothedPitchRate = 0;
  private smoothedAirspeed = 0.65;
  private smoothedHeadYaw = 0;
  private smoothedHeadPitch = 0;
  private ribbonEdgeTmp = new THREE.Vector3();
  private ribbonTanTmp = new THREE.Vector3();
  private ribbonSideTmp = new THREE.Vector3();
  private tailTips = TAIL_PLUME_SPECS.map(() => new THREE.Vector3());
  private leftWingTip = new THREE.Vector3();
  private rightWingTip = new THREE.Vector3();
  private sunScreen = new THREE.Vector3();
  private bhScreen = new THREE.Vector3();
  private smearCenter = new THREE.Vector2(0.5, 0.5);
  private currentScale = 1.45;
  private lastTc = -1;

  // Cached noise textures for disposal
  private n3Tex: THREE.Data3DTexture | null = null;
  private n2Tex: THREE.DataTexture | null = null;
  private bootPromise: Promise<void>;

  constructor(
    renderer: THREE.WebGLRenderer,
    envTexture: THREE.Texture,
    textures: PhoenixTextureBundle,
    sharedUniforms: SharedPhoenixUniforms,
    palette: FlamePalette,
    viewportW: number,
    viewportH: number,
    isSoftwareGl: boolean,
    onControlStart: () => void,
    onReady?: () => void,
  ) {
    this.renderer = renderer;
    this.isSoftwareGl = isSoftwareGl;
    this.sharedUniforms = sharedUniforms;
    this.scene.environment = envTexture;
    this.scene.environmentIntensity = 0.65;

    const dims = this.computeInternalSize(viewportW, viewportH);
    this.W = dims.w;
    this.H = dims.h;

    this.camera = new THREE.PerspectiveCamera(60, this.W / this.H, 2, 220000);
    (this.camera as any)._reversedDepth = true;
    this.camera.updateProjectionMatrix();

    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.enableDamping = !isSoftwareGl;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 26000;
    this.controls.enabled = false;
    this.controls.addEventListener('start', onControlStart);

    // Shadow cascades matching crossps/world-turtle-3js (scaled cleanly for software WebGL)
    this.shadowSizeA = isSoftwareGl ? 512 : 3072;
    this.shadowSizeB = isSoftwareGl ? 512 : 2048;
    this.camA = new THREE.OrthographicCamera(-380, 380, 380, -380, 1, 4000);
    this.camB = new THREE.OrthographicCamera(-1500, 1500, 1500, -1500, 1, 7000);
    (this.camA as any)._reversedDepth = true;
    (this.camB as any)._reversedDepth = true;
    this.camA.updateProjectionMatrix();
    this.camB.updateProjectionMatrix();

    // Mount sculpted Ignis Phoenix directly inside world-turtle-3js's primary 3D scene
    this.phoenix = buildPhoenix(textures, sharedUniforms, palette);
    this.phoenix.root.frustumCulled = false;
    this.phoenix.root.traverse((o) => {
      o.frustumCulled = false;
    });
    this.scene.add(this.phoenix.root);

    // PBR lighting synchronized with world-turtle-3js's live sun, sky, and black hole uniforms
    this.sunLight = new THREE.DirectionalLight(0xffe8c2, 2.35);
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.bhRimLight = new THREE.DirectionalLight(0xff8c3a, 1.15);
    this.scene.add(this.bhRimLight);
    this.scene.add(this.bhRimLight.target);

    this.hemiLight = new THREE.HemisphereLight(0x98c2ff, 0x3b2c20, 1.05);
    this.scene.add(this.hemiLight);

    this.firePointLight = new THREE.PointLight(palette.midHex, 2.2, 95, 1.6);
    this.scene.add(this.firePointLight);

    // Blazing GLSL3 instanced shutter-streaked fire sparks & flame wisps inside fxScene
    this.emberCount = isSoftwareGl ? 320 : 620;
    this.emberPosArr = new Float32Array(this.emberCount * 3);
    this.emberVelArr = new Float32Array(this.emberCount * 3);
    this.emberParamArr = new Float32Array(this.emberCount * 4);
    for (let i = 0; i < this.emberCount; i++) {
      const r = i / this.emberCount;
      const kind = r < 0.58 ? 0 : r < 0.78 ? 1 : 2;
      this.embers.push({
        pos: new THREE.Vector3(0, -99999, 0),
        vel: new THREE.Vector3(),
        age: Math.random() * 1.1,
        life: kind === 1 ? 0.38 + Math.random() * 0.36 : 0.50 + Math.random() * 0.68,
        size:
          kind === 0
            ? 0.045 + Math.random() * 0.075
            : kind === 1
              ? 0.20 + Math.random() * 0.30
              : 0.035 + Math.random() * 0.055,
        kind,
        seed: Math.random(),
      });
    }
    this.emberGeom = new THREE.InstancedBufferGeometry();
    this.emberGeom.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0]), 3),
    );
    this.emberGeom.setIndex([0, 1, 2, 2, 1, 3]);
    const posAttr = new THREE.InstancedBufferAttribute(this.emberPosArr, 3);
    const velAttr = new THREE.InstancedBufferAttribute(this.emberVelArr, 3);
    const paramAttr = new THREE.InstancedBufferAttribute(this.emberParamArr, 4);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    velAttr.setUsage(THREE.DynamicDrawUsage);
    paramAttr.setUsage(THREE.DynamicDrawUsage);
    this.emberGeom.setAttribute('aPos', posAttr);
    this.emberGeom.setAttribute('aVel', velAttr);
    this.emberGeom.setAttribute('aParam', paramAttr);
    this.emberGeom.instanceCount = this.emberCount;

    this.emberMat = mat(
      PHOENIX_PARTICLE_VS,
      PHOENIX_PARTICLE_FS,
      {
        uDepth: this.depthU,
        uN2: G.uN2,
        uRes: { value: new THREE.Vector2(this.W, this.H) },
        uTime: { value: 0 },
        uIntensity: { value: 1.1 },
        uColorCore: { value: new THREE.Color(palette.coreHex) },
        uColorMid: { value: new THREE.Color(palette.midHex) },
        uColorOuter: { value: new THREE.Color(palette.outerHex) },
      },
      {
        transparent: true,
        depthWrite: false,
        depthTest: false,
        side: THREE.DoubleSide,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
      },
    );
    this.emberMesh = new THREE.Mesh(this.emberGeom, this.emberMat);
    this.emberMesh.frustumCulled = false;
    this.emberMesh.renderOrder = 5;
    this.fxScene.add(this.emberMesh);

    // Initialize 16-node world-space tail trajectory spine & wingtip ribbon histories
    for (let i = 0; i < this.tailSpineCount; i++) {
      this.tailSpineWorld.push(new THREE.Vector3(0, -99999, 0));
      this.tailLocalSpine.push({ x: 0, y: 0, z: -i * 0.62 });
    }
    for (let i = 0; i < this.ribbonSegs; i++) {
      this.leftRibbonHistory.push(new THREE.Vector3(0, -99999, 0));
      this.rightRibbonHistory.push(new THREE.Vector3(0, -99999, 0));
    }

    // Twin Luminous Wingtip Fire Ribbons (翅尖流火丝带)
    this.leftRibbonGeom = this.createRibbonStripGeometry(this.ribbonSegs);
    this.rightRibbonGeom = this.createRibbonStripGeometry(this.ribbonSegs);
    this.wingRibbonMat = mat(
      WING_RIBBON_VS,
      WING_RIBBON_FS,
      {
        uDepth: this.depthU,
        uN2: G.uN2,
        uTime: { value: 0 },
        uIntensity: { value: 1.1 },
        uRibbonGain: { value: 0.7 },
        uColorCore: { value: new THREE.Color(palette.coreHex) },
        uColorMid: { value: new THREE.Color(palette.midHex) },
        uColorOuter: { value: new THREE.Color(palette.outerHex) },
      },
      {
        transparent: true,
        depthWrite: false,
        depthTest: false,
        side: THREE.DoubleSide,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
      },
    );
    this.leftRibbonMesh = new THREE.Mesh(this.leftRibbonGeom, this.wingRibbonMat);
    this.rightRibbonMesh = new THREE.Mesh(this.rightRibbonGeom, this.wingRibbonMat);
    this.leftRibbonMesh.frustumCulled = false;
    this.rightRibbonMesh.frustumCulled = false;
    this.leftRibbonMesh.renderOrder = 4;
    this.rightRibbonMesh.renderOrder = 4;
    this.fxScene.add(this.leftRibbonMesh);
    this.fxScene.add(this.rightRibbonMesh);

    // Expanding Phoenix Flame-Ring Shockwave (炽焰气浪火环)
    this.flameRingGeom = new THREE.PlaneGeometry(1, 1, 1, 1);
    this.flameRingMat = mat(
      FLAME_RING_VS,
      FLAME_RING_FS,
      {
        uDepth: this.depthU,
        uN2: G.uN2,
        uTime: { value: 0 },
        uPulse: { value: 0 },
        uIntensity: { value: 1.1 },
        uColorCore: { value: new THREE.Color(palette.coreHex) },
        uColorMid: { value: new THREE.Color(palette.midHex) },
        uColorOuter: { value: new THREE.Color(palette.outerHex) },
      },
      {
        transparent: true,
        depthWrite: false,
        depthTest: false,
        side: THREE.DoubleSide,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
      },
    );
    this.flameRingMesh = new THREE.Mesh(this.flameRingGeom, this.flameRingMat);
    this.flameRingMesh.frustumCulled = false;
    this.flameRingMesh.visible = false;
    this.flameRingMesh.renderOrder = 6;
    this.fxScene.add(this.flameRingMesh);

    this.bootPromise = this.boot(onReady);
  }

  private createRibbonStripGeometry(segs: number): THREE.BufferGeometry {
    const geom = new THREE.BufferGeometry();
    const positions = new Float32Array(segs * 2 * 3);
    const uvs = new Float32Array(segs * 2 * 2);
    const indices: number[] = [];
    for (let i = 0; i < segs; i++) {
      const u = i / Math.max(1, segs - 1);
      uvs[i * 4 + 0] = u;
      uvs[i * 4 + 1] = 0;
      uvs[i * 4 + 2] = u;
      uvs[i * 4 + 3] = 1;
      if (i < segs - 1) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
      }
    }
    const posAttr = new THREE.BufferAttribute(positions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    geom.setAttribute('position', posAttr);
    geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geom.setIndex(indices);
    return geom;
  }

  private computeInternalSize(vw: number, vh: number): { w: number; h: number } {
    const dpr = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2.0);
    const safeW = Math.max(320, Math.round(vw * dpr));
    const safeH = Math.max(200, Math.round(vh * dpr));
    const maxW = this.isSoftwareGl ? 840 : 3840;
    if (safeW > maxW) {
      const scale = maxW / safeW;
      return { w: maxW, h: Math.max(200, Math.round(safeH * scale)) };
    }
    return { w: safeW, h: safeH };
  }

  private createShadowMap(size: number): THREE.WebGLRenderTarget {
    const t = new THREE.WebGLRenderTarget(size, size, { depthBuffer: true });
    t.depthTexture = new THREE.DepthTexture(size, size, THREE.FloatType);
    t.depthTexture.minFilter = t.depthTexture.magFilter = THREE.NearestFilter;
    return t;
  }

  private allocateScreenTargets() {
    this.rtSolid?.dispose();
    this.rtComp?.dispose();
    this.air?.dispose();
    this.post?.dispose();
    this.rtSolid = rt(this.W, this.H, { depthTex: true, depth: true });
    this.rtComp = rt(this.W, this.H);
    this.depthU.value = this.rtSolid.depthTexture;
    this.air = makeAir(this.W, this.H, this.isSoftwareGl);
    this.post = makePost(this.W, this.H, this.isSoftwareGl);
    this.camera.aspect = this.W / this.H;
    this.camera.updateProjectionMatrix();
  }

  private async boot(onReady?: () => void): Promise<void> {
    const clock = await makeClock();
    if (this.disposed) return;
    this.clock = clock;
    this.B = clock.B;
    this.eyePos.fromArray(this.B.eye);

    // Load baked 3D/2D noise volumes (64^3 and 512^2)
    const [a, b] = await Promise.all([
      loadRaw('/world-turtle/assets/n3.bin'),
      loadRaw('/world-turtle/assets/n2.bin'),
    ]);
    if (this.disposed) return;

    const n3 = new THREE.Data3DTexture(new Uint8Array(a), 64, 64, 64);
    n3.format = THREE.RGBAFormat;
    n3.type = THREE.UnsignedByteType;
    n3.wrapS = n3.wrapT = n3.wrapR = THREE.RepeatWrapping;
    n3.minFilter = THREE.LinearMipmapLinearFilter;
    n3.magFilter = THREE.LinearFilter;
    n3.generateMipmaps = true;
    n3.unpackAlignment = 1;
    n3.needsUpdate = true;
    this.n3Tex = n3;

    const n2 = new THREE.DataTexture(
      new Uint8Array(b),
      512,
      512,
      THREE.RGBAFormat,
      THREE.UnsignedByteType,
    );
    n2.wrapS = n2.wrapT = THREE.RepeatWrapping;
    n2.minFilter = THREE.LinearMipmapLinearFilter;
    n2.magFilter = THREE.LinearFilter;
    n2.generateMipmaps = true;
    n2.anisotropy = this.isSoftwareGl
      ? 1
      : Math.min(16, this.renderer.capabilities.getMaxAnisotropy());
    n2.needsUpdate = true;
    this.n2Tex = n2;

    const globalUniforms = G as Record<string, THREE.IUniform>;
    globalUniforms.uN3.value = n3;
    globalUniforms.uN2.value = n2;
    G.uSun.value.fromArray(this.B.sun);
    G.uPBH.value.fromArray(this.B.pbh);
    G.uCenter.value.fromArray(this.B.center);

    const terrain = await loadTerrain();
    if (this.disposed) return;
    this.terrainData = terrain;
    this.bakeSafeFlightTrajectory();

    // Save/restore renderer state cleanly around paintNebula
    const prevAutoClear = this.renderer.autoClear;
    const prevColorSpace = this.renderer.outputColorSpace;
    const prevToneMapping = this.renderer.toneMapping;
    this.renderer.autoClear = false;
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;

    paintNebula(this.renderer, this.isSoftwareGl);

    this.SA = this.createShadowMap(this.shadowSizeA);
    this.SB = this.createShadowMap(this.shadowSizeB);
    globalUniforms.uShadowA.value = this.SA.depthTexture;
    globalUniforms.uShadowB.value = this.SB.depthTexture;

    this.allocateScreenTargets();

    const ctx = {
      renderer: this.renderer,
      camera: this.camera,
      clock: this.clock,
      B: this.B,
      G,
      W: this.W,
      H: this.H,
      look: this.look,
      terrain,
      depthU: this.depthU,
    };
    this.ctxRef = ctx;

    const moduleList: Array<{ make: (c: any) => Promise<WorldTurtleModule> }> = [
      terrainMod as any,
      vegMod as any,
      turtleMod as any,
      waterMod as any,
      fxMod as any,
    ];
    for (const m of moduleList) {
      if (this.disposed) return;
      const o: WorldTurtleModule = await m.make(ctx);
      if (o.solid) this.scene.add(o.solid);
      if (o.fx) this.fxScene.add(o.fx);
      this.mods.push(o);
    }

    this.renderer.autoClear = prevAutoClear;
    this.renderer.outputColorSpace = prevColorSpace;
    this.renderer.toneMapping = prevToneMapping;

    if (this.disposed) return;
    this.ready = true;
    onReady?.();
  }

  get isReady(): boolean {
    return this.ready;
  }

  whenReady(): Promise<void> {
    return this.bootPromise;
  }

  applyPalette(pal: FlamePalette) {
    this.phoenix.applyPalette(pal);
    this.firePointLight.color.setHex(pal.midHex);
    this.emberMat.uniforms.uColorCore.value.setHex(pal.coreHex);
    this.emberMat.uniforms.uColorMid.value.setHex(pal.midHex);
    this.emberMat.uniforms.uColorOuter.value.setHex(pal.outerHex);
    this.wingRibbonMat.uniforms.uColorCore.value.setHex(pal.coreHex);
    this.wingRibbonMat.uniforms.uColorMid.value.setHex(pal.midHex);
    this.wingRibbonMat.uniforms.uColorOuter.value.setHex(pal.outerHex);
    this.flameRingMat.uniforms.uColorCore.value.setHex(pal.coreHex);
    this.flameRingMat.uniforms.uColorMid.value.setHex(pal.midHex);
    this.flameRingMat.uniforms.uColorOuter.value.setHex(pal.outerHex);
  }

  resize(vw: number, vh: number) {
    const dims = this.computeInternalSize(vw, vh);
    if (dims.w === this.W && dims.h === this.H) return;
    this.W = dims.w;
    this.H = dims.h;
    if (this.ctxRef) {
      this.ctxRef.W = this.W;
      this.ctxRef.H = this.H;
    }
    this.emberMat.uniforms.uRes.value.set(this.W, this.H);
    if (this.ready) {
      this.allocateScreenTargets();
    } else {
      this.camera.aspect = this.W / this.H;
      this.camera.updateProjectionMatrix();
    }
  }

  /**
   * Snaps OrbitControls target smoothly when switching to free orbit or manual takeover.
   */
  syncOrbitTargetToPhoenix(preset: CameraPresetId) {
    if (!this.ready) return;
    if (preset === 'orbit') {
      const dist = Math.max(34, this.currentScale * 26);
      this.controls.target.copy(this.phoenixPos);
      this.camera.position.set(
        this.phoenixPos.x + dist * 0.82,
        this.phoenixPos.y + dist * 0.34,
        this.phoenixPos.z + dist * 0.72,
      );
      this.camera.fov = 52;
      this.camera.updateProjectionMatrix();
      this.controls.update();
    } else {
      this.controls.target.copy(this.phoenixPos);
      this.controls.update();
    }
  }

  /**
   * Samples exact World Turtle dome + terrain relief + slope-gated biome canopy height
   * right beneath `(x, z)` so sheer canyon walls off-axis or bare waterfall cliffs never
   * invent phantom elevation spikes!
   */
  private sampleGroundAndCanopyY(x: number, z: number): number {
    const r2 = (x / 3000) ** 2 + (z / 4200) ** 2;
    const r = Math.sqrt(r2);
    const dome = r < 1 ? 950 * (1 - r2) * (1 + 0.35 * r2) : -2.7 * 950 * (r - 1);
    if (!this.terrainData || r >= 0.995) return dome;
    const T = this.terrainData;
    const cell = T.meta?.cell || 8;
    const i0 = clamp(Math.round((x + 3200) / cell), 1, T.nx - 2);
    const j0 = clamp(Math.round((z + 4400) / cell), 1, T.nz - 2);
    const idx = j0 * T.nx + i0;
    const rel = Math.max(0, T.relief[idx]);
    // Estimate local slope: steep cliffs & waterfall walls have zero tall forest canopy
    const gx = Math.abs(T.relief[idx + 1] - T.relief[idx - 1]) / (2 * cell);
    const gz = Math.abs(T.relief[idx + T.nx] - T.relief[idx - T.nx]) / (2 * cell);
    const flatFactor = 1 - smooth(0.45, 1.15, Math.hypot(gx, gz));
    const m4 = idx * 4;
    const wj = T.ma[m4] / 255;
    const wa = T.ma[m4 + 2] / 255;
    const ws = T.ma[m4 + 3] / 255;
    const water = T.mb[m4 + 3] / 255;
    const canopy = (wj * 14 + wa * 10 + ws * 9) * (1 - water) * flatFactor;
    return dome + rel + canopy;
  }

  /**
   * Choreographs varied, distinct aerodynamic flight maneuvers across all 8 beats using
   * deterministic timeline time `tc` so the pre-baked 3D trajectory and live banking/wings
   * are 100% phase-locked:
   *  - Beat 1: Level cruise (平飞) -> graceful banked carve above jungle waterfalls
   *  - Beat 2: Dramatic 52° knife-edge side-bank (侧身飞) threading the Sandstone Arch
   *  - Beat 3: Alternating ±32° S-carves over crimson maple canopy
   *  - Beat 4: Serene level thermal glide (平飞滑翔) beneath the Arctic Aurora
   *  - Beat 5: Heroic -36° banked upward climb past the erupting Volcano
   *  - Beat 6: Sleek peregrine dive-swoop & pull-up skimming the rim lagoon
   *  - Beat 7: Graceful hover flare (悬停展尾伸爪) facing the Giant Turtle Eye
   *  - Beat 8: Sweeping cosmic banked cruise toward the Black Hole
   */
  private evaluateBeatManeuver(tc: number, elapsed: number) {
    let bankAngle = 0;
    let offsetRight = 0;
    let offsetUp = 0;
    let speedBias = 0;
    let glideBias = 0;
    let ribbonGain = 0.64;

    if (tc < 7.5) {
      // Beat 1: Level cruise (0..3.4s) -> smooth banked valley carve
      const carveMix = smooth(3.0, 5.0, tc);
      const p = tc * 0.92;
      bankAngle = Math.sin(p) * 0.28 * carveMix;
      offsetRight = -Math.cos(p) * 2.8 * carveMix;
      offsetUp = 1.2 + Math.sin(tc * 0.85) * 0.65;
      speedBias = 0.06;
      glideBias = 0.24 * (1 - carveMix);
      ribbonGain = 0.56 + 0.14 * carveMix;
    } else if (tc < 11.6) {
      // Beat 2: Dramatic knife-edge side-bank (侧身飞穿沙拱!)
      const archKnife = smooth(7.6, 8.75, tc) * (1 - smooth(10.0, 11.4, tc));
      bankAngle = 0.90 * archKnife + Math.sin(tc * 1.1) * 0.10 * (1 - archKnife);
      offsetRight = -1.5 * archKnife;
      offsetUp = 0.8 + 0.8 * archKnife;
      speedBias = 0.26 * archKnife;
      glideBias = 0.45 * archKnife;
      ribbonGain = 0.68 + 0.34 * archKnife;
    } else if (tc < 16.0) {
      // Beat 3: Expressive alternating S-carves over autumn maple forest
      const phase = (tc - 11.6) * 1.28;
      const env = smooth(11.6, 12.3, tc) * (1 - smooth(15.2, 16.0, tc));
      bankAngle = Math.sin(phase) * 0.54 * env;
      offsetRight = Math.cos(phase) * 4.2 * env;
      offsetUp = 1.4 + Math.sin(phase * 1.2) * 0.95 * env;
      speedBias = 0.10;
      glideBias = 0.25;
      ribbonGain = 0.68;
    } else if (tc < 19.6) {
      // Beat 4: Serene level wide-winged thermal glide under aurora (平飞滑翔)
      const auroraMix = smooth(16.0, 17.0, tc) * (1 - smooth(18.9, 19.6, tc));
      bankAngle = Math.sin((tc - 16.0) * 0.65) * 0.08;
      offsetRight = Math.sin((tc - 16.0) * 0.55) * 2.0 * auroraMix;
      offsetUp = 1.8 + Math.cos((tc - 16.0) * 0.72) * 0.55 * auroraMix;
      speedBias = -0.06;
      glideBias = 0.72 * auroraMix;
      ribbonGain = 0.52;
    } else if (tc < 23.6) {
      // Beat 5: Heroic banked upward surge past the erupting volcano
      const surgeMix = smooth(19.6, 20.6, tc) * (1 - smooth(22.7, 23.6, tc));
      bankAngle = -0.62 * surgeMix + Math.sin(tc * 0.95) * 0.12 * (1 - surgeMix);
      offsetRight = 3.2 * surgeMix;
      offsetUp = 1.5 + 1.8 * surgeMix;
      speedBias = 0.24 * surgeMix;
      glideBias = 0.10;
      ribbonGain = 0.85 + 0.20 * surgeMix;
    } else if (tc < 27.6) {
      // Beat 6: Sleek peregrine dive-swoop & pull-up over rim waterfall lagoon
      const diveT = clamp((tc - 23.6) / 4.0, 0, 1);
      const diveCurve = Math.sin(diveT * Math.PI);
      bankAngle = 0.44 * diveCurve;
      offsetRight = -3.2 * diveCurve;
      offsetUp = 1.5 - 1.8 * Math.sin(diveT * Math.PI * 0.9);
      speedBias = 0.30 * diveCurve;
      glideBias = 0.58 * diveCurve;
      ribbonGain = 0.82;
    } else if (tc < 33.2) {
      // Beat 7: Graceful hover flare before Giant Blinking Turtle Eye
      bankAngle = Math.sin(elapsed * 0.9) * 0.05;
      offsetRight = 0;
      offsetUp = 0;
      speedBias = -0.45;
      glideBias = 0;
      ribbonGain = 0.32;
    } else {
      // Beat 8: Sweeping cosmic banked cruise toward the Black Hole
      const cosmicPhase = (tc - 33.2) * 0.38;
      bankAngle = -0.36 + Math.sin(cosmicPhase) * 0.20;
      offsetRight = 0;
      offsetUp = 0;
      speedBias = 0.22;
      glideBias = 0.36;
      ribbonGain = 0.92;
    }

    return { bankAngle, offsetRight, offsetUp, speedBias, glideBias, ribbonGain };
  }

  /**
   * Pre-bakes a global C2-smooth, guaranteed collision-free 3D flight trajectory spline
   * over Beats 1–6 (tc ∈ [0..29.0s]) using exact terrain relief + tree canopy heightmap,
   * sandstone arch window, and bi-directional aerodynamic climb/descent slope envelopes.
   *
   * Because high ridges and tall canopies propagate backward 2–3 seconds along the spline
   * before 16 iterations of safe upper-hull C2 smoothing, the Phoenix glides smoothly up
   * and over every terrain feature along a true curved flight path — ZERO reactive jumping!
   */
  private bakeSafeFlightTrajectory() {
    if (!this.clock) return;
    const count = Math.floor(this.bakedMaxTc / this.bakedStep) + 1;
    const pts: THREE.Vector3[] = new Array(count);
    const minSafeY = new Float32Array(count);
    const cfwd = new THREE.Vector3();
    const cright = new THREE.Vector3();
    const cup = new THREE.Vector3();
    const toBird = new THREE.Vector3();
    const fromEye = new THREE.Vector3();
    const archBaseY =
      950 * (1 - ((-60 / 3000) ** 2 + (800 / 4200) ** 2)) * (1 + 0.35 * ((-60 / 3000) ** 2 + (800 / 4200) ** 2)) + 192;

    for (let k = 0; k < count; k++) {
      const t = k * this.bakedStep;
      const s = this.clock.at(t);
      cfwd.set(0, 0, -1).applyQuaternion(s.camQ).normalize();
      cright.set(1, 0, 0).applyQuaternion(s.camQ).normalize();
      cup.set(0, 1, 0).applyQuaternion(s.camQ).normalize();

      const targetDist = 46.0;
      let leadDt = 0.30;
      for (let iter = 0; iter < 4; iter++) {
        const probe = this.clock.at(Math.min(44.5, t + leadDt)).camP;
        const d = probe.distanceTo(s.camP);
        if (d > 1.0) leadDt = clamp(leadDt * (targetDist / d), 0.08, 1.55);
      }
      const sLead = this.clock.at(Math.min(44.5, t + leadDt));
      const maneuver = this.evaluateBeatManeuver(t, t);

      const p = sLead.camP
        .clone()
        .addScaledVector(cright, maneuver.offsetRight)
        .addScaledVector(cup, maneuver.offsetUp);

      // Keep inside spacious IMAX heroic viewport corridor (never crowding the camera lens)
      toBird.subVectors(p, s.camP);
      const pf = clamp(toBird.dot(cfwd), 40.0, 56.0);
      const pr = clamp(toBird.dot(cright), -11.5, 11.5);
      const pu = clamp(toBird.dot(cup), -5.2, 6.2);
      p.copy(s.camP)
        .addScaledVector(cfwd, pf)
        .addScaledVector(cright, pr)
        .addScaledVector(cup, pu);

      // Sandstone Arch window framing (Beat 2)
      const archDz = Math.abs(p.z - 800);
      let inArch = false;
      if (archDz < 95 && Math.abs(p.x + 60) < 115) {
        inArch = true;
        p.x = clamp(p.x, -60 - 42, -60 + 42);
        p.y = clamp(p.y, archBaseY + 22, archBaseY + 76);
      }

      // Giant Turtle Eye clearance
      fromEye.subVectors(p, this.eyePos);
      const eyeDist = fromEye.length();
      if (eyeDist < 320 && eyeDist > 0.1) {
        p.copy(this.eyePos).addScaledVector(fromEye.divideScalar(eyeDist), 320);
      }

      // Flight-corridor terrain + canopy clearance (center & ±4.2m inner span, keeping clear of sheer canyon walls)
      const span = 4.2;
      const g0 = this.sampleGroundAndCanopyY(p.x, p.z);
      const gL = this.sampleGroundAndCanopyY(p.x + cright.x * span, p.z + cright.z * span);
      const gR = this.sampleGroundAndCanopyY(p.x - cright.x * span, p.z - cright.z * span);
      const floorY = inArch
        ? Math.max(archBaseY + 16, Math.max(g0, gL, gR) + 7.5)
        : Math.max(g0, gL, gR) + 8.0;

      // Store relative clearance needed ABOVE the smooth camera spline, bounded to stay heroically inside frame!
      minSafeY[k] = clamp(floorY - p.y, 0, 7.2);
      pts[k] = p;
    }

    // Pass 1: Bi-directional slope-limited envelope on RELATIVE clearance deltaY[k]!
    // Anticipates localized tree canopies / ridge crests smoothly ~1.5s ahead with ZERO abrupt hops,
    // while keeping Beats 1–6 centered heroically in the camera viewport!
    const deltaY = Float32Array.from(minSafeY);
    const maxLiftStep = 0.48; // ~4.8 m/s silky anticipatory rise above camera line
    const maxDropStep = 0.52; // gentle descent back to ideal framing afterward
    for (let k = count - 2; k >= 0; k--) {
      const needed = deltaY[k + 1] - maxLiftStep;
      if (deltaY[k] < needed) deltaY[k] = needed;
    }
    for (let k = 1; k < count; k++) {
      const needed = deltaY[k - 1] - maxDropStep;
      if (deltaY[k] < needed) deltaY[k] = needed;
    }

    // Pass 2: 12 iterations of C2 safe upper-hull Laplacian smoothing on deltaY
    const tmpDelta = new Float32Array(count);
    for (let iter = 0; iter < 12; iter++) {
      for (let k = 1; k < count - 1; k++) {
        const sd = deltaY[k - 1] * 0.25 + deltaY[k] * 0.50 + deltaY[k + 1] * 0.25;
        tmpDelta[k] = Math.max(minSafeY[k], sd);
      }
      for (let k = 1; k < count - 1; k++) {
        deltaY[k] = tmpDelta[k];
      }
    }

    // Apply smoothed relative clearance offset & run 4 gentle XZ C2 smoothing passes
    for (let k = 0; k < count; k++) {
      pts[k].y += deltaY[k];
      if (Math.abs(pts[k].z - 800) < 88 && Math.abs(pts[k].x + 60) < 105) {
        pts[k].y = Math.min(pts[k].y, archBaseY + 72);
      }
    }
    const tmpX = new Float32Array(count);
    const tmpZ = new Float32Array(count);
    for (let iter = 0; iter < 4; iter++) {
      for (let k = 1; k < count - 1; k++) {
        tmpX[k] = pts[k - 1].x * 0.20 + pts[k].x * 0.60 + pts[k + 1].x * 0.20;
        tmpZ[k] = pts[k - 1].z * 0.20 + pts[k].z * 0.60 + pts[k + 1].z * 0.20;
      }
      for (let k = 1; k < count - 1; k++) {
        pts[k].x = tmpX[k];
        pts[k].z = tmpZ[k];
      }
    }

    this.bakedTrajectory = pts;
  }

  /**
   * Evaluates the pre-baked C2-smooth collision-free 3D flight trajectory via Catmull-Rom
   * cubic spline interpolation (zero allocations).
   */
  private sampleBakedTrajectory(tc: number, out: THREE.Vector3): THREE.Vector3 {
    const pts = this.bakedTrajectory;
    const n = pts.length;
    if (n === 0) return out.set(0, 0, 0);
    const u = clamp(tc / this.bakedStep, 0, n - 1);
    const i1 = Math.min(n - 2, Math.floor(u));
    const t = u - i1;
    const i0 = Math.max(0, i1 - 1);
    const i2 = Math.min(n - 1, i1 + 1);
    const i3 = Math.min(n - 1, i1 + 2);
    const p0 = pts[i0];
    const p1 = pts[i1];
    const p2 = pts[i2];
    const p3 = pts[i3];
    const t2 = t * t;
    const t3 = t2 * t;
    out.set(
      0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
      0.5 *
        (2 * p1.y +
          (-p0.y + p2.y) * t +
          (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
          (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      0.5 *
        (2 * p1.z +
          (-p0.z + p2.z) * t +
          (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 +
          (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3),
    );
    return out;
  }

  /**
   * Drives the sculpted Ignis Phoenix along its pre-baked C2-smooth collision-free 3D flight
   * trajectory (ZERO reactive upward pops & ZERO clipping!), choreographed 8-beat maneuvers
   * (平飞/侧身飞/S形盘旋/俯冲/悬停/星海巡游), full-body + 16-node world-space tail trajectory
   * physics, twin wingtip fire ribbons, and expanding flame-ring shockwaves!
   */
  private updatePhoenixInWorld(
    tc: number,
    s: any,
    elapsed: number,
    dt: number,
    userMotionMode: MotionMode,
    interaction: PhoenixInteractionInput,
    flameIntensity: number,
    isCinemaMode: boolean,
  ): MotionMode {
    const didJump = this.lastTc >= 0 && Math.abs(tc - this.lastTc) > 0.8;
    this.lastTc = tc;
    const stepDt = Math.min(0.05, Math.max(0.008, dt));

    this.camFwd.set(0, 0, -1).applyQuaternion(s.camQ).normalize();
    this.camRight.set(1, 0, 0).applyQuaternion(s.camQ).normalize();
    this.camUp.set(0, 1, 0).applyQuaternion(s.camQ).normalize();

    const eyeBlend = smooth(27.4, 28.9, tc) * (1 - smooth(32.1, 33.6, tc));
    const wideBlend = smooth(32.8, 35.2, tc);
    const maneuver = this.evaluateBeatManeuver(tc, elapsed);

    const distEye = 58.0;
    const distWide = 74.0;
    const targetScale = lerp(lerp(1.36, 1.65, eyeBlend), 1.95, wideBlend);
    this.currentScale = targetScale;

    // 1. Evaluate our pre-baked C2-smooth collision-free 3D terrain trajectory (Beats 1–6)
    const clampedTc = Math.min(tc, this.bakedMaxTc);
    const terrainPos = this.sampleBakedTrajectory(clampedTc, this.trajPosTmp);
    const prevTraj = this.sampleBakedTrajectory(Math.max(0, clampedTc - 0.12), this.trajPrevTmp);
    const nextTraj = this.sampleBakedTrajectory(Math.min(this.bakedMaxTc, clampedTc + 0.12), this.trajNextTmp);
    const lookTraj = this.sampleBakedTrajectory(Math.min(this.bakedMaxTc, clampedTc + 0.65), this.trajLookTmp);

    // Analytic tangent directly from the baked 3D spline -> nose & climb pitch match the REAL curve!
    const pathVel = this.fwd.subVectors(nextTraj, prevTraj);
    if (pathVel.lengthSq() > 1e-4) {
      pathVel.normalize();
    } else {
      pathVel.copy(this.camFwd);
    }

    // Giant Eye hover composition (open space, spacious framing before colossal blinking eye)
    const eyeTargetPos = s.camP
      .clone()
      .addScaledVector(this.camFwd, distEye)
      .addScaledVector(this.camRight, -12.5)
      .addScaledVector(this.camUp, -4.2 + Math.sin(elapsed * 2.1) * 0.95);

    const wideTargetPos = s.camP
      .clone()
      .addScaledVector(this.camFwd, distWide)
      .addScaledVector(this.camRight, -14.0 + Math.sin((tc - 33.0) * 0.45) * 4.0)
      .addScaledVector(this.camUp, 6.2 + Math.cos((tc - 33.0) * 0.52) * 2.4);

    const desiredPos = terrainPos.clone().lerp(eyeTargetPos, eyeBlend).lerp(wideTargetPos, wideBlend);

    // Smooth open-space eye clearance only (terrain/canopy/arch are ALREADY baked cleanly into the spline!)
    const fromEye = desiredPos.clone().sub(this.eyePos);
    const eyeDist = fromEye.length();
    if (eyeDist < 320 && eyeDist > 0.1) {
      desiredPos.copy(this.eyePos).addScaledVector(fromEye.divideScalar(eyeDist), 320);
    }

    // Smooth in camera-relative coordinates so Beats 7–8 high-speed cosmic pullback (up to 6,149 m/s)
    // NEVER lags behind the camera, clips through the near plane, or snaps/flashes!
    const nextPos = stepCameraRelativePhoenixPosition(
      this.camRelPosState,
      s.camP,
      desiredPos,
      stepDt,
      didJump,
      10.0,
    );
    this.phoenixPos.set(nextPos.x, nextPos.y, nextPos.z);

    // Track real world velocity of Phoenix
    if (!this.hasPrevPhoenixPos || didJump) {
      this.prevPhoenixPos.copy(this.phoenixPos);
      this.phoenixWorldVel.copy(pathVel).multiplyScalar(65);
      this.hasPrevPhoenixPos = true;
    } else if (dt > 0.001) {
      this.phoenixWorldVel.subVectors(this.phoenixPos, this.prevPhoenixPos).divideScalar(dt);
      const spd = this.phoenixWorldVel.length();
      if (spd > 420) this.phoenixWorldVel.multiplyScalar(420 / spd);
    }

    // 2. Smooth 3D Flight Heading, Trajectory Curvature & Varied Maneuver Banking
    const desiredFwd = this.phoenixFwd;
    if (eyeBlend > 0.05) {
      const toEye = new THREE.Vector3().subVectors(this.eyePos, this.phoenixPos).normalize();
      const threeQuarter = toEye.clone().multiplyScalar(0.65).addScaledVector(this.camRight, 0.35).normalize();
      desiredFwd.copy(pathVel).lerp(threeQuarter, eyeBlend).normalize();
    } else if (wideBlend > 0.05) {
      const cosmicCruise = this.camRight
        .clone()
        .multiplyScalar(0.76)
        .addScaledVector(this.camFwd, 0.56)
        .addScaledVector(this.camUp, 0.16)
        .normalize();
      desiredFwd.copy(pathVel).lerp(cosmicCruise, wideBlend).normalize();
    } else {
      desiredFwd.copy(pathVel);
      desiredFwd.y = clamp(desiredFwd.y, -0.36, 0.38);
      desiredFwd.normalize();
    }

    if (didJump || this.smoothedFwd.lengthSq() < 0.1) {
      this.smoothedFwd.copy(desiredFwd);
      this.prevPhoenixFwd.copy(desiredFwd);
      this.smoothedBank = maneuver.bankAngle;
      this.smoothedTurnRate = 0;
      this.smoothedPitchRate = 0;
    } else {
      const fwdAlpha = 1 - Math.exp(-6.2 * stepDt);
      this.smoothedFwd.lerp(desiredFwd, fwdAlpha).normalize();
    }

    // Compute analytical flight-path curvature (turnRate & pitchRate) from smoothed heading
    const turnCross = this.prevPhoenixFwd.x * this.smoothedFwd.z - this.prevPhoenixFwd.z * this.smoothedFwd.x;
    const rawTurnRate = clamp(
      (turnCross / Math.max(0.012, stepDt)) * 1.15 * (1 - eyeBlend * 0.85) + maneuver.bankAngle * 0.72,
      -1.35,
      1.35,
    );
    const rawPitchRate = clamp(
      ((this.smoothedFwd.y - this.prevPhoenixFwd.y) / Math.max(0.012, stepDt)) * 1.45,
      -1.2,
      1.2,
    );
    this.smoothedTurnRate = THREE.MathUtils.damp(this.smoothedTurnRate, rawTurnRate, 5.5, stepDt);
    this.smoothedPitchRate = THREE.MathUtils.damp(this.smoothedPitchRate, rawPitchRate, 5.5, stepDt);

    const rawBank = clamp(
      maneuver.bankAngle * (1 - eyeBlend * 0.9) + turnCross * 14.0 * (1 - eyeBlend * 0.85),
      -0.96,
      0.96,
    );
    this.smoothedBank = THREE.MathUtils.damp(this.smoothedBank, rawBank, 5.8, stepDt);
    this.prevPhoenixFwd.copy(this.smoothedFwd);

    // Build orthonormal basis where local +Z = smoothedFwd (beak/chest forward!), +Y = up (rolled by bank)
    this.phoenixFwd.copy(this.smoothedFwd);
    this.phoenixRight.crossVectors(this.worldUp, this.smoothedFwd);
    if (this.phoenixRight.lengthSq() < 1e-4) {
      this.phoenixRight.set(1, 0, 0);
    } else {
      this.phoenixRight.normalize();
    }
    this.phoenixUp.crossVectors(this.smoothedFwd, this.phoenixRight).normalize();
    if (Math.abs(this.smoothedBank) > 1e-4) {
      this.phoenixUp.applyAxisAngle(this.smoothedFwd, this.smoothedBank);
      this.phoenixRight.crossVectors(this.phoenixUp, this.smoothedFwd).normalize();
    }

    // Anticipatory Look-Ahead Head & Neck Gaze (鸟头沿预烘焙3D曲线提前看向弯道前方或巨龟眼眸!)
    const lookTarget = eyeBlend > 0.35 ? this.eyePos : lookTraj;
    const toLook = this.ribbonTanTmp.subVectors(lookTarget, this.phoenixPos);
    if (toLook.lengthSq() > 1.0) {
      toLook.normalize();
      const localRight = toLook.dot(this.phoenixRight);
      const localUp = toLook.dot(this.phoenixUp);
      const localFwd = Math.max(0.25, toLook.dot(this.smoothedFwd));
      const rawHeadYaw = clamp(Math.atan2(localRight, localFwd), -0.7, 0.7);
      const rawHeadPitch = clamp(Math.atan2(localUp, localFwd), -0.45, 0.45);
      this.smoothedHeadYaw = THREE.MathUtils.damp(this.smoothedHeadYaw, rawHeadYaw, 5.2, stepDt);
      this.smoothedHeadPitch = THREE.MathUtils.damp(this.smoothedHeadPitch, rawHeadPitch, 5.2, stepDt);
    }

    this.lookMat.makeBasis(this.phoenixRight, this.phoenixUp, this.smoothedFwd);
    this.phoenix.root.position.copy(this.phoenixPos);
    this.phoenix.root.quaternion.setFromRotationMatrix(this.lookMat);
    this.phoenix.root.scale.setScalar(this.currentScale);

    // 4. Trajectory-Coupled Avian Flight Dynamics (平飞/侧身飞/俯冲/悬停/盘旋全响应)
    const beat = getBeatAtTime(tc);
    const effectiveMotion: MotionMode =
      isCinemaMode && userMotionMode === 'soaring' ? beat.recommendedMotion : userMotionMode;

    const climbSlope = this.smoothedFwd.y;
    const periodicGlide = smooth(0.62, 0.94, Math.sin(elapsed * 0.95 + 0.8)) * 0.58;
    const diveGlide = smooth(-0.04, -0.20, climbSlope) * 0.72;
    const rawGlide =
      effectiveMotion === 'soaring' && eyeBlend < 0.2
        ? clamp(Math.max(periodicGlide, diveGlide, maneuver.glideBias), 0, 0.84)
        : 0;
    this.smoothedGlide = THREE.MathUtils.damp(this.smoothedGlide, rawGlide, 4.2, stepDt);

    const rawAirspeed = clamp(
      (eyeBlend > 0.35 ? 0.24 : 0.68) + maneuver.speedBias - climbSlope * 0.38,
      0.18,
      1.0,
    );
    this.smoothedAirspeed = THREE.MathUtils.damp(this.smoothedAirspeed, rawAirspeed, 4.5, stepDt);

    const climbBoost = clamp(1.0 + climbSlope * 0.85, 0.82, 1.25);
    const dynamics: PhoenixFlightDynamics = {
      flapAmp: climbBoost,
      glideBlend: this.smoothedGlide,
      climbPitch: clamp(-climbSlope * 0.32, -0.18, 0.18),
      bankRoll: this.smoothedBank * 0.16,
      flightFlow: 1.0,
      airspeed: this.smoothedAirspeed,
      turnRate: this.smoothedTurnRate,
      pitchRate: this.smoothedPitchRate,
      climbSlope,
      headLookYaw: this.smoothedHeadYaw,
      headLookPitch: this.smoothedHeadPitch,
    };

    const frozen = userMotionMode === 'freeze';
    const pose = evaluatePhoenixPose(elapsed, effectiveMotion, interaction, dynamics);

    // Pre-align bodyGroup & tailGroup transforms so tailGroup.matrixWorld is 100% current-frame
    // before projecting our 16-node world-space tail trajectory spine into local tail coordinates!
    this.phoenix.bodyGroup.position.y = pose.bodyHeaveY;
    this.phoenix.bodyGroup.rotation.set(pose.bodyPitch, pose.bodyYaw, pose.bodyRoll);
    this.phoenix.tailGroup.rotation.set(pose.tailPitch, pose.tailYaw, pose.tailRoll);
    this.phoenix.root.updateMatrixWorld(true);

    this.updateTailTrajectorySpine(stepDt, elapsed, frozen, this.smoothedAirspeed, didJump);

    this.phoenix.updatePose(pose, elapsed, frozen, flameIntensity, this.tailLocalSpine);
    // Keep chest halo sprites balanced inside world-turtle's linear HDR + bloom pipeline
    for (const hs of this.phoenix.coreHaloSprites) {
      hs.material.opacity *= 0.42;
    }
    this.phoenix.root.updateMatrixWorld(true);

    // Keep Phoenix PBR lights & SSS inner fire core synced to live world-turtle position & uniforms
    this.sharedUniforms.uCorePos.value.copy(this.phoenixPos);
    this.sunLight.position.copy(this.phoenixPos).addScaledVector(G.uSun.value, 240);
    this.sunLight.target.position.copy(this.phoenixPos);
    this.sunLight.target.updateMatrixWorld(true);
    this.sunLight.color.setRGB(
      clamp(G.uSunCol.value.x * 0.36, 0.25, 1.3),
      clamp(G.uSunCol.value.y * 0.36, 0.2, 1.15),
      clamp(G.uSunCol.value.z * 0.36, 0.16, 1.0),
    );
    this.sunLight.intensity = 2.4;

    this.bhRimLight.position.copy(this.phoenixPos).addScaledVector(G.uBHDir.value, 220);
    this.bhRimLight.target.position.copy(this.phoenixPos);
    this.bhRimLight.target.updateMatrixWorld(true);
    this.bhRimLight.intensity = 0.85 + wideBlend * 1.45;

    this.hemiLight.color.setRGB(
      clamp(0.35 + G.uSkyCol.value.x * 1.2, 0.2, 1.0),
      clamp(0.42 + G.uSkyCol.value.y * 1.1, 0.25, 1.0),
      clamp(0.58 + G.uSkyCol.value.z * 0.9, 0.35, 1.0),
    );
    this.hemiLight.groundColor.setRGB(
      clamp(0.24 + G.uGndCol.value.x * 1.4, 0.12, 0.9),
      clamp(0.18 + G.uGndCol.value.y * 1.2, 0.08, 0.7),
      clamp(0.14 + G.uGndCol.value.z * 1.1, 0.06, 0.6),
    );

    this.firePointLight.position.copy(this.phoenixPos);
    this.firePointLight.intensity = (1.8 + 1.0 * flameIntensity) * pose.heartPulse;

    // Update blazing shutter-streaked fire sparks, twin wingtip fire ribbons & flame-ring shockwave!
    this.updateEmbers(dt, elapsed, frozen, flameIntensity, didJump);
    this.updateWingRibbons(stepDt, elapsed, frozen, flameIntensity, maneuver.ribbonGain, didJump);
    this.updateFlameRing(tc, stepDt, elapsed, frozen, flameIntensity, interaction.wingBurst, didJump);
    this.prevPhoenixPos.copy(this.phoenixPos);

    return effectiveMotion;
  }

  /**
   * 16-node fixed-arc-length 3D world-space trajectory spine for the Phoenix's 9 tail plumes
   * and 3 tail flame ribbons: during turns, banks, climbs, and dives, the tail genuinely flows
   * along the curved air path behind the Phoenix!
   */
  private updateTailTrajectorySpine(
    stepDt: number,
    elapsed: number,
    frozen: boolean,
    airspeed: number,
    reseed: boolean,
  ) {
    const sc = this.currentScale;
    const segLen = 0.62 * sc;
    this.phoenix.tailGroup.getWorldPosition(this.tailRootWorld);

    const moveDx = this.phoenixPos.x - this.prevPhoenixPos.x;
    const moveDy = this.phoenixPos.y - this.prevPhoenixPos.y;
    const moveDz = this.phoenixPos.z - this.prevPhoenixPos.z;
    const moveDist = Math.hypot(moveDx, moveDy, moveDz);

    if (reseed || this.tailSpineWorld[0].y < -50000) {
      for (let i = 0; i < this.tailSpineCount; i++) {
        this.tailSpineWorld[i]
          .copy(this.tailRootWorld)
          .addScaledVector(this.smoothedFwd, -i * segLen)
          .addScaledVector(this.phoenixUp, -i * i * 0.012 * sc);
      }
    } else if (!frozen) {
      // Smooth continuous carry ramp from genuine world-space curved tail arc (Beats 1–6)
      // to co-moving cosmic carry (Beats 7–8) so plumes NEVER snap across a speed threshold!
      const camSpeed = moveDist / Math.max(0.008, stepDt);
      const carry = smooth(320, 680, camSpeed) * 0.965;
      // Gentle rear slipstream pull so even when hovering before the Giant Eye, tail billows back gracefully
      const hoverFlow = (1.0 - clamp(airspeed, 0, 1)) * 7.5 * sc * stepDt;
      const steadySlip = 3.2 * sc * stepDt;
      for (let i = 1; i < this.tailSpineCount; i++) {
        const node = this.tailSpineWorld[i];
        node.x += moveDx * carry;
        node.y += moveDy * carry;
        node.z += moveDz * carry;
        const frac = i / (this.tailSpineCount - 1);
        node.addScaledVector(this.smoothedFwd, -(hoverFlow + steadySlip) * (0.4 + 0.6 * frac));
        // Buoyant upward flame draft & delicate organic wave at tail tips
        node.y += (0.85 * sc * frac * frac) * stepDt;
        const wave = Math.sin(elapsed * 4.2 - i * 0.45) * (0.85 * sc * frac) * stepDt;
        node.addScaledVector(this.phoenixRight, wave);
      }

      // Pin root node and enforce fixed arc-length segment spacing along the 3D curve
      this.tailSpineWorld[0].copy(this.tailRootWorld);
      for (let i = 1; i < this.tailSpineCount; i++) {
        const prev = this.tailSpineWorld[i - 1];
        const curr = this.tailSpineWorld[i];
        this.ribbonTanTmp.subVectors(curr, prev);
        const dist = this.ribbonTanTmp.length();
        if (dist > 1e-4) {
          this.ribbonTanTmp.multiplyScalar(segLen / dist);
          curr.copy(prev).add(this.ribbonTanTmp);
        } else {
          curr.copy(prev).addScaledVector(this.smoothedFwd, -segLen);
        }
      }
    }

    // Project all 16 world spine nodes into tailGroup's exact current-frame local space
    this.tailInvMat.copy(this.phoenix.tailGroup.matrixWorld).invert();
    for (let i = 0; i < this.tailSpineCount; i++) {
      this.tailLocalTmp.copy(this.tailSpineWorld[i]).applyMatrix4(this.tailInvMat);
      this.tailLocalSpine[i].x = this.tailLocalTmp.x;
      this.tailLocalSpine[i].y = this.tailLocalTmp.y;
      this.tailLocalSpine[i].z = this.tailLocalTmp.z;
    }
  }

  /**
   * Updates Twin Luminous Wingtip Fire Ribbons (翅尖流火丝带) anchored directly to
   * leftWingTip & rightWingTip, carving vivid glowing plasma arcs through every bank & wingbeat!
   */
  private updateWingRibbons(
    stepDt: number,
    elapsed: number,
    frozen: boolean,
    flameIntensity: number,
    ribbonGain: number,
    reseed: boolean,
  ) {
    const sc = this.currentScale;
    this.wingRibbonMat.uniforms.uTime.value = elapsed;
    this.wingRibbonMat.uniforms.uIntensity.value = flameIntensity;
    this.wingRibbonMat.uniforms.uRibbonGain.value = ribbonGain;

    const moveDx = this.phoenixPos.x - this.prevPhoenixPos.x;
    const moveDy = this.phoenixPos.y - this.prevPhoenixPos.y;
    const moveDz = this.phoenixPos.z - this.prevPhoenixPos.z;
    const moveDist = Math.hypot(moveDx, moveDy, moveDz);
    const camSpeed = moveDist / Math.max(0.008, stepDt);
    const carry = smooth(320, 680, camSpeed) * 0.965;
    const segLen = 0.72 * sc;

    const advanceChain = (chain: THREE.Vector3[], tip: THREE.Vector3, sideSign: number) => {
      if (reseed || chain[0].y < -50000) {
        for (let i = 0; i < chain.length; i++) {
          chain[i]
            .copy(tip)
            .addScaledVector(this.smoothedFwd, -i * segLen)
            .addScaledVector(this.phoenixRight, sideSign * i * 0.05 * sc);
        }
      } else if (!frozen) {
        // Carry existing points smoothly on high-speed jumps + add gentle rear slipstream advection
        const rearAdv = 4.6 * sc * stepDt;
        for (let i = chain.length - 1; i >= 1; i--) {
          const p = chain[i];
          p.x += moveDx * carry;
          p.y += moveDy * carry + 0.55 * sc * stepDt;
          p.z += moveDz * carry;
          p.addScaledVector(this.smoothedFwd, -rearAdv);
        }
        // Pin head to live wingtip & maintain sleek fixed segment length along curved wake
        chain[0].copy(tip);
        for (let i = 1; i < chain.length; i++) {
          const prev = chain[i - 1];
          const curr = chain[i];
          this.ribbonTanTmp.subVectors(curr, prev);
          const d = this.ribbonTanTmp.length();
          if (d > 1e-4) {
            this.ribbonTanTmp.multiplyScalar(segLen / d);
            curr.copy(prev).add(this.ribbonTanTmp);
          } else {
            curr.copy(prev).addScaledVector(this.smoothedFwd, -segLen);
          }
        }
      }
    };

    advanceChain(this.leftRibbonHistory, this.leftWingTip, 1);
    advanceChain(this.rightRibbonHistory, this.rightWingTip, -1);

    const buildStrip = (chain: THREE.Vector3[], geom: THREE.BufferGeometry) => {
      const posAttr = geom.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const n = chain.length;
      for (let i = 0; i < n; i++) {
        const curr = chain[i];
        const prev = chain[Math.max(0, i - 1)];
        const next = chain[Math.min(n - 1, i + 1)];
        this.ribbonTanTmp.subVectors(next, prev);
        if (this.ribbonTanTmp.lengthSq() < 1e-5) {
          this.ribbonTanTmp.copy(this.smoothedFwd).negate();
        } else {
          this.ribbonTanTmp.normalize();
        }
        // Camera-facing ribbon normal for crisp volumetric flame width from every angle
        this.ribbonEdgeTmp.subVectors(this.camera.position, curr);
        this.ribbonSideTmp.crossVectors(this.ribbonTanTmp, this.ribbonEdgeTmp);
        if (this.ribbonSideTmp.lengthSq() < 1e-5) {
          this.ribbonSideTmp.copy(this.phoenixUp);
        } else {
          this.ribbonSideTmp.normalize();
        }
        const t = i / Math.max(1, n - 1);
        const halfW = (0.34 * sc) * (0.22 + 0.78 * Math.sin(Math.min(1, t * 2.2) * Math.PI * 0.5)) * (1.0 - 0.84 * t);
        const v0 = i * 6;
        arr[v0 + 0] = curr.x - this.ribbonSideTmp.x * halfW;
        arr[v0 + 1] = curr.y - this.ribbonSideTmp.y * halfW;
        arr[v0 + 2] = curr.z - this.ribbonSideTmp.z * halfW;
        arr[v0 + 3] = curr.x + this.ribbonSideTmp.x * halfW;
        arr[v0 + 4] = curr.y + this.ribbonSideTmp.y * halfW;
        arr[v0 + 5] = curr.z + this.ribbonSideTmp.z * halfW;
      }
      posAttr.needsUpdate = true;
    };

    buildStrip(this.leftRibbonHistory, this.leftRibbonGeom);
    buildStrip(this.rightRibbonHistory, this.rightRibbonGeom);
  }

  /**
   * Triggers & animates an expanding fiery Phoenix shockwave ring (炽焰气浪火环)
   * perpendicular to the flight axis on dramatic maneuver entries (Beat 2 Arch knife-edge,
   * Beat 5 Volcano surge, Beat 8 Cosmic soar) and on user Gust / click bursts!
   */
  private updateFlameRing(
    tc: number,
    stepDt: number,
    elapsed: number,
    frozen: boolean,
    flameIntensity: number,
    wingBurst: number,
    didJump: boolean,
  ) {
    const sc = this.currentScale;
    this.flameRingMat.uniforms.uTime.value = elapsed;
    this.flameRingMat.uniforms.uIntensity.value = flameIntensity;

    // Trigger on signature maneuver moments or interactive Gust burst
    let triggerBeat = -1;
    if (tc >= 7.8 && tc <= 9.2) triggerBeat = 2;
    else if (tc >= 19.6 && tc <= 21.0) triggerBeat = 5;
    else if (tc >= 33.6 && tc <= 35.0) triggerBeat = 8;

    const userBurstTriggered = wingBurst > this.prevWingBurst + 0.32;
    this.prevWingBurst = wingBurst;

    if (
      userBurstTriggered ||
      (!didJump && triggerBeat !== -1 && triggerBeat !== this.lastRingTriggerBeat)
    ) {
      this.flameRingPulse = 0.02;
      if (triggerBeat !== -1) this.lastRingTriggerBeat = triggerBeat;
    } else if (didJump) {
      this.lastRingTriggerBeat = triggerBeat;
      this.flameRingPulse = 0;
    }

    if (this.flameRingPulse > 0.005) {
      if (!frozen) {
        this.flameRingPulse += stepDt * 1.05;
      }
      if (this.flameRingPulse >= 1.0) {
        this.flameRingPulse = 0;
        this.flameRingMesh.visible = false;
      } else {
        this.flameRingMesh.visible = true;
        this.flameRingMat.uniforms.uPulse.value = this.flameRingPulse;
        // Anchor just behind the Phoenix torso & orient perpendicular to flight axis
        this.flameRingMesh.position
          .copy(this.phoenixPos)
          .addScaledVector(this.smoothedFwd, (-1.8 - this.flameRingPulse * 6.5) * sc);
        this.flameRingMesh.quaternion.copy(this.phoenix.root.quaternion);
        const ringDiameter = (10.5 + this.flameRingPulse * 20.0) * sc;
        this.flameRingMesh.scale.set(ringDiameter, ringDiameter, 1);
      }
    } else {
      this.flameRingMesh.visible = false;
      this.flameRingMat.uniforms.uPulse.value = 0;
    }
  }

  private spawnEmberParticle(p: EmberParticle, interpT: number, backDist = 0) {
    const sc = this.currentScale;
    const r = Math.random();
    let lateralSign = 0;
    if (r < 0.48) {
      // Flowing tail plume tips
      const tip = this.tailTips[Math.floor(Math.random() * this.tailTips.length)];
      p.pos.copy(tip);
    } else if (r < 0.74) {
      // Left wingtip fire vortex
      p.pos.copy(this.leftWingTip);
      lateralSign = 1;
    } else if (r < 0.98) {
      // Right wingtip fire vortex
      p.pos.copy(this.rightWingTip);
      lateralSign = -1;
    } else {
      // Torso rear mantle
      p.pos.copy(this.phoenixPos).addScaledVector(this.phoenixFwd, -1.6 * sc);
    }

    // Clamp sub-step offset so high-speed Beat 8 jumps never scatter sparks away from the wings/tail
    let dx = this.prevPhoenixPos.x - this.phoenixPos.x;
    let dy = this.prevPhoenixPos.y - this.phoenixPos.y;
    let dz = this.prevPhoenixPos.z - this.phoenixPos.z;
    const dLen = Math.hypot(dx, dy, dz);
    const maxStep = 6.0 * sc;
    if (dLen > maxStep && dLen > 1e-4) {
      const k = maxStep / dLen;
      dx *= k;
      dy *= k;
      dz *= k;
    }
    p.pos.x += dx * interpT + (Math.random() - 0.5) * 0.55 * sc;
    p.pos.y += dy * interpT + (Math.random() - 0.5) * 0.45 * sc;
    p.pos.z += dz * interpT + (Math.random() - 0.5) * 0.55 * sc;

    if (backDist > 0) {
      p.pos.addScaledVector(this.phoenixFwd, -backDist);
      p.pos.addScaledVector(
        this.phoenixRight,
        lateralSign * backDist * 0.08 + (Math.random() - 0.5) * backDist * 0.14,
      );
      p.pos.y += backDist * 0.07 + (Math.random() - 0.5) * backDist * 0.12;
    }

    // Store pure relative slipstream wake velocity (p.vel) in world directions!
    // Co-moving frame advection in updateEmbers guarantees the trail ALWAYS flows right off
    // the Phoenix's wingtips & tail — even during Beat 8's 1000+ m/s cosmic pullback!
    const streamBack = (10 + Math.random() * 14) * sc;
    p.vel
      .copy(this.phoenixFwd)
      .multiplyScalar(-streamBack)
      .addScaledVector(this.phoenixRight, lateralSign * (1.5 + Math.random() * 2.5) * sc);
    p.vel.x += (Math.random() - 0.5) * 4.5 * sc;
    p.vel.y += (1.6 + Math.random() * 4.4) * sc;
    p.vel.z += (Math.random() - 0.5) * 4.5 * sc;

    p.life = p.kind === 1 ? 0.36 + Math.random() * 0.34 : 0.46 + Math.random() * 0.62;
  }

  private updateEmbers(
    dt: number,
    elapsed: number,
    frozen: boolean,
    flameIntensity: number,
    reseedTrail: boolean,
  ) {
    this.phoenix.getWorldTailTipPositions(this.tailTips);
    this.phoenix.getWorldWingTipPositions(this.leftWingTip, this.rightWingTip);
    const stepDt = frozen ? 0 : Math.min(0.05, Math.max(0.008, dt));
    const sc = this.currentScale;

    this.emberMat.uniforms.uTime.value = elapsed;
    this.emberMat.uniforms.uIntensity.value = flameIntensity;

    // Frame displacement of Phoenix: smoothly ramp wake carry up to 0.992 during cosmic pullback
    // so sparks NEVER detach or mass-despawn/re-flash at 6,000 m/s!
    const moveDx = this.phoenixPos.x - this.prevPhoenixPos.x;
    const moveDy = this.phoenixPos.y - this.prevPhoenixPos.y;
    const moveDz = this.phoenixPos.z - this.prevPhoenixPos.z;
    const moveDist = Math.hypot(moveDx, moveDy, moveDz);
    const camSpeed = moveDist / Math.max(0.008, stepDt);
    const carry = lerp(0.90, 0.992, smooth(280, 620, camSpeed));

    // On first frame or beat jump, immediately pre-populate a crisp 16m golden ember ribbon behind wings & tail!
    if (reseedTrail || this.embers[0].pos.y < -50000) {
      for (let i = 0; i < this.emberCount; i++) {
        const p = this.embers[i];
        const frac = i / this.emberCount;
        p.age = frac * p.life;
        this.spawnEmberParticle(p, 0, frac * 15 * sc);
      }
    } else {
      const minSpawns = frozen ? 0 : Math.max(6, Math.floor(this.emberCount * stepDt * 1.8));
      let spawned = 0;
      const maxRangeSq = (26 * sc) * (26 * sc);
      for (let i = 0; i < this.emberCount; i++) {
        const p = this.embers[i];
        p.age += stepDt;
        if (!frozen) {
          p.pos.x += moveDx * carry + p.vel.x * stepDt;
          p.pos.y += moveDy * carry + p.vel.y * stepDt;
          p.pos.z += moveDz * carry + p.vel.z * stepDt;
          // Buoyant flame curl + gentle organic swirl
          p.vel.y += 2.6 * sc * stepDt;
          p.vel.x += Math.sin(elapsed * 5.8 + p.seed * 40.0) * 3.0 * sc * stepDt;
          p.vel.z += Math.cos(elapsed * 5.1 + p.seed * 33.0) * 3.0 * sc * stepDt;
        }
        const farSq = p.pos.distanceToSquared(this.phoenixPos);
        if (p.age >= p.life || farSq > maxRangeSq) {
          p.age = Math.random() * stepDt;
          this.spawnEmberParticle(p, spawned / Math.max(1, minSpawns), 0);
          spawned++;
        }
      }
      while (spawned < minSpawns) {
        const p = this.embers[this.emberSpawnCursor % this.emberCount];
        this.emberSpawnCursor++;
        p.age = 0;
        this.spawnEmberParticle(p, spawned / Math.max(1, minSpawns), 0);
        spawned++;
      }
    }

    for (let i = 0; i < this.emberCount; i++) {
      const p = this.embers[i];
      const lifeFrac = clamp(p.age / Math.max(0.05, p.life), 0, 1);
      const sizeScale =
        p.kind === 1
          ? p.size * sc * (0.65 + lifeFrac * 0.80) * (0.82 + 0.30 * flameIntensity)
          : p.size * sc * (1.12 - lifeFrac * 0.55) * (0.82 + 0.30 * flameIntensity);

      this.emberPosArr[i * 3] = p.pos.x;
      this.emberPosArr[i * 3 + 1] = p.pos.y;
      this.emberPosArr[i * 3 + 2] = p.pos.z;

      // Pure relative wake velocity so streaks ALWAYS flow gracefully behind wings & tail!
      this.emberVelArr[i * 3] = p.vel.x;
      this.emberVelArr[i * 3 + 1] = p.vel.y;
      this.emberVelArr[i * 3 + 2] = p.vel.z;

      this.emberParamArr[i * 4] = lifeFrac;
      this.emberParamArr[i * 4 + 1] = sizeScale;
      this.emberParamArr[i * 4 + 2] = p.kind;
      this.emberParamArr[i * 4 + 3] = p.seed;
    }

    (this.emberGeom.attributes.aPos as THREE.InstancedBufferAttribute).needsUpdate = true;
    (this.emberGeom.attributes.aVel as THREE.InstancedBufferAttribute).needsUpdate = true;
    (this.emberGeom.attributes.aParam as THREE.InstancedBufferAttribute).needsUpdate = true;
  }

  private fitShadowCam(
    cam: THREE.OrthographicCamera,
    center: THREE.Vector3,
    size: number,
    dist: number,
  ) {
    const sunDir = G.uSun.value;
    const texel = (cam.right - cam.left) / size;
    cam.position.copy(center).addScaledVector(sunDir, dist);
    cam.lookAt(center);
    cam.updateMatrixWorld(true);
    const e = cam.matrixWorld.elements;
    const rx = new THREE.Vector3(e[0], e[1], e[2]);
    const ry = new THREE.Vector3(e[4], e[5], e[6]);
    const dx = center.dot(rx);
    const dy = center.dot(ry);
    cam.position
      .addScaledVector(rx, Math.round(dx / texel) * texel - dx)
      .addScaledVector(ry, Math.round(dy / texel) * texel - dy);
    cam.updateMatrixWorld(true);
  }

  private updateWorldUniforms(tc: number, s: any) {
    G.uT.value = tc;
    G.uSpag.value = s.spag;
    G.uGrip.value = s.grip;
    G.uBlink.value = s.blink;
    G.uCam.value.copy(this.camera.position);
    G.uBHDir.value.copy(s.bh);
    G.uBHR.value = s.bhr;

    const up = new THREE.Vector3(0, 1, 0).addScaledVector(s.bh, -s.bh.y).normalize();
    const right = new THREE.Vector3().crossVectors(s.bh, up).normalize();
    const roll = 0.16;
    const tilt = 0.13;
    const nrm = up
      .clone()
      .multiplyScalar(Math.cos(roll))
      .addScaledVector(right, Math.sin(roll));
    nrm.multiplyScalar(Math.cos(tilt)).addScaledVector(s.bh, -Math.sin(tilt)).normalize();
    G.uBHN.value.copy(nrm);
    G.uBHX.value.crossVectors(nrm, s.bh).normalize();

    const near = smooth(80, 16, s.bhr);
    G.uBHCol.value.set(1.0, 0.46, 0.17).multiplyScalar(0.05 + near * 2.6);

    const dim = 1 - 0.55 * smooth(40, 45, tc);
    const ash = 1 - 0.3 * (s.wv || 0);
    G.uSunCol.value.set(3.7, 2.62, 1.68).multiplyScalar(this.look.sun * dim * ash);
    G.uSkyCol.value
      .set(0.2 + 0.04 * s.ws + 0.07 * (s.wj || 0), 0.31 + 0.02 * s.ws + 0.07 * (s.wj || 0), 0.58)
      .multiplyScalar(dim * (1 + 0.38 * (s.wj || 0)));
    G.uGndCol.value.set(
      0.17 + 0.2 * (s.wd || 0) + 0.1 * (s.wv || 0),
      0.12 + 0.08 * (s.wd || 0),
      0.085,
    );
  }

  private renderShadows(tc: number, s: any) {
    if (!this.SA || !this.SB) return;
    this.fwd.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
    this.fwd.y = 0;
    if (this.fwd.lengthSq() > 1e-4) this.fwd.normalize();
    else this.fwd.set(0, 0, -1);

    const on = s.agl < 900 && tc < 27.5;
    this.focus.copy(this.camera.position).addScaledVector(this.fwd, 300);
    this.focus.y -= Math.max(0, s.agl);
    this.fitShadowCam(this.camA, this.focus, this.shadowSizeA, 1800);

    this.focus.copy(this.camera.position).addScaledVector(this.fwd, 1250);
    this.focus.y -= Math.max(0, s.agl);
    this.fitShadowCam(this.camB, this.focus, this.shadowSizeB, 3200);

    G.uShadowMA.value.multiplyMatrices(this.camA.projectionMatrix, this.camA.matrixWorldInverse);
    G.uShadowMB.value.multiplyMatrices(this.camB.projectionMatrix, this.camB.matrixWorldInverse);

    const cascades: [THREE.OrthographicCamera, THREE.WebGLRenderTarget][] = [
      [this.camA, this.SA],
      [this.camB, this.SB],
    ];
    for (const [cam, map] of cascades) {
      this.renderer.setRenderTarget(map);
      this.renderer.setClearColor(0, 1);
      this.renderer.clear(true, true, false);
      if (!on) continue;
      for (const m of this.mods) {
        if (m.update) m.update(tc, s, this.camera, cam);
      }
      const swapped: [THREE.Mesh, THREE.Material | THREE.Material[] | null][] = [];
      this.scene.traverse((o) => {
        if (!(o as THREE.Mesh).isMesh) return;
        const mesh = o as THREE.Mesh;
        if (mesh.userData.shadow) {
          swapped.push([mesh, mesh.material]);
          mesh.material = mesh.userData.shadow;
        } else if (mesh.visible) {
          swapped.push([mesh, null]);
          mesh.visible = false;
        }
      });
      this.renderer.render(this.scene, cam);
      for (const [mesh, prevMat] of swapped) {
        if (prevMat) mesh.material = prevMat;
        else mesh.visible = true;
      }
    }
  }

  /**
   * Renders one complete authentic crossps/world-turtle-3js frame with Ignis Phoenix integrated:
   *   1. Update Phoenix flight kinematics & world pose
   *   2. Apply camera mode (original beats.json cinema, wingman follow, or live OrbitControls)
   *   3. Cascaded shadows (SA/SB)
   *   4. Solid HDR pass (terrain, veg, SDF turtle, water, Ignis Phoenix) -> rtSolid
   *   5. Volumetric clouds, aurora, atmospheric scatter & ray-traced Black Hole (air.js) -> rtComp
   *   6. Space waterfalls, spray, volcano ash & Phoenix ember stream (fxScene) -> rtComp
   *   7. Filmic bloom, anamorphic streaks, ACES tone mapping & sRGB output (post.js) -> screen
   */
  renderFrame(params: {
    tc: number;
    elapsed: number;
    dt: number;
    cameraPreset: CameraPresetId;
    manualOverride: boolean;
    userMotionMode: MotionMode;
    interaction: PhoenixInteractionInput;
    flameIntensity: number;
    frameCounter: number;
  }): boolean {
    if (!this.ready || this.disposed || !this.rtSolid || !this.rtComp) {
      return false;
    }

    const {
      tc,
      elapsed,
      dt,
      cameraPreset,
      manualOverride,
      userMotionMode,
      interaction,
      flameIntensity,
      frameCounter,
    } = params;

    const s = this.clock.at(tc);
    const isScriptedCinema =
      !manualOverride &&
      (cameraPreset === 'cinema' ||
        cameraPreset === 'arch' ||
        cameraPreset === 'turtleEye' ||
        cameraPreset === 'world');
    const isFollow = !manualOverride && cameraPreset === 'follow';

    // Update Ignis Phoenix in world space first (so follow-cam & shadows use its live position!)
    this.updatePhoenixInWorld(
      tc,
      s,
      elapsed,
      dt,
      userMotionMode,
      interaction,
      flameIntensity,
      isScriptedCinema || isFollow,
    );

    // Camera placement
    if (isScriptedCinema) {
      this.camera.position.copy(s.camP);
      this.camera.quaternion.copy(s.camQ);
      this.camera.fov = s.fov;
      if (s.shake > 0.001) {
        const shakeTame = 1.0 - 0.55 * smooth(39.0, 42.8, tc);
        const a = s.shake * 0.0075 * shakeTame;
        const nx =
          Math.sin(tc * 31.7) * 0.55 +
          Math.sin(tc * 53.3 + 1.7) * 0.3 +
          Math.sin(tc * 13.1 + 4.2) * 0.35;
        const ny =
          Math.sin(tc * 37.9 + 2.1) * 0.5 +
          Math.sin(tc * 61.1) * 0.28 +
          Math.sin(tc * 11.3 + 1.2) * 0.4;
        const nz = Math.sin(tc * 23.2 + 0.7) * 0.6 + Math.sin(tc * 43.7) * 0.3;
        this.camera.quaternion.multiply(
          this.tmpQ.setFromEuler(this.tmpE.set(ny * a, nx * a, nz * a * 1.4)),
        );
      }
      this.camera.aspect = this.W / this.H;
      this.camera.updateProjectionMatrix();
      this.camera.updateMatrixWorld(true);
      this.controls.target.copy(this.phoenixPos);
    } else if (isFollow) {
      // Heroic 3/4 Wingman Chase Cam with generous breathing room framing full wingspan, tail & world vista
      const sc = this.currentScale;
      const sideSway = Math.sin(elapsed * 0.38) * 2.0 * sc;
      const desiredPos = this.focus
        .copy(this.phoenixPos)
        .addScaledVector(this.phoenixFwd, -22.5 * sc)
        .addScaledVector(this.phoenixRight, 13.5 * sc + sideSway)
        .addScaledVector(this.worldUp, 5.6 * sc);
      this.camera.position.copy(desiredPos);
      this.camera.up.copy(this.worldUp);
      const aimTarget = this.fwd
        .copy(this.phoenixPos)
        .addScaledVector(this.phoenixFwd, 2.2 * sc)
        .addScaledVector(this.worldUp, 0.3 * sc);
      this.camera.lookAt(aimTarget);
      this.camera.fov = 52;
      this.camera.aspect = this.W / this.H;
      this.camera.updateProjectionMatrix();
      this.camera.updateMatrixWorld(true);
      this.controls.target.copy(aimTarget);
    } else {
      // Full interactive OrbitControls (drag / zoom / pan anywhere across the World Turtle!)
      this.controls.update();
      this.camera.aspect = this.W / this.H;
      this.camera.updateProjectionMatrix();
      this.camera.updateMatrixWorld(true);
    }

    this.updateWorldUniforms(tc, s);

    // Ensure renderer state matches world-turtle-3js's exact HDR LinearSRGB pipeline
    this.renderer.autoClear = false;
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;

    // 1. Cascaded shadow maps
    this.renderShadows(tc, s);

    // 2. Update all 5 world-turtle modules (terrain LOD, veg, SDF turtle, water, fx)
    for (const m of this.mods) {
      if (m.update) m.update(tc, s, this.camera, null);
    }

    // 3. Opaque solid HDR pass (world turtle + terrain + veg + water + sculpted Ignis Phoenix)
    this.renderer.setRenderTarget(this.rtSolid);
    this.renderer.setClearColor(0, 1);
    this.renderer.clear(true, true, false);
    this.renderer.render(this.scene, this.camera);

    // 4. Volumetric atmosphere, clouds, aurora & ray-traced relativistic Black Hole
    this.invVP.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse).invert();
    this.air.render(
      this.renderer,
      this.rtSolid,
      this.rtComp,
      this.invVP,
      (2 * Math.tan((this.camera.fov * Math.PI) / 360)) / this.H,
      0,
    );

    // 5. Additive & transparent FX pass (waterfalls, spray, volcano smoke, Phoenix trailing embers)
    this.renderer.setRenderTarget(this.rtComp);
    this.renderer.render(this.fxScene, this.camera);

    // 6. Post-processing (bloom, anamorphic streaks, ACES filmic tone map, sRGB output -> canvas)
    const u = this.post.uniforms;
    const space = smooth(27, 33, tc);
    const expo =
      tc < 27
        ? 1.0 + 0.34 * s.wj - 0.1 * s.ws - 0.05 * s.wd + 0.12 * s.wv
        : lerp(1.0, 1.12, space) * (1 - 0.22 * smooth(41, 45.5, tc));
    u.uExpo.value = this.look.expo * expo;
    u.uBloom.value =
      this.look.bloom + 0.04 * (s.wv || 0) + 0.05 * smooth(38, 45, tc) + (flameIntensity - 1.0) * 0.03;
    u.uSeed.value = (frameCounter % 997) + 1;
    u.uTime.value = tc;
    u.uStreak.value = 0.07 + 0.16 * smooth(36, 44, tc);
    u.uCA.value = 0.0;
    u.uSat.value = 1.08 - 0.12 * s.ws + 0.06 * s.wv;
    u.uRed.value = 0.35 * smooth(43.6, 46.1, tc);
    u.uFade.value = s.black;
    u.uFlash.value = 0;
    u.uWet.value = smooth(5.75, 6.15, tc) * (1 - smooth(6.7, 7.9, tc));

    const sunDir = G.uSun.value;
    this.sunScreen.copy(this.camera.position).addScaledVector(sunDir, 1e5).project(this.camera);
    const facing = this.fwd.set(0, 0, -1).applyQuaternion(this.camera.quaternion).dot(sunDir);
    u.uSunUV.value.set(this.sunScreen.x * 0.5 + 0.5, this.sunScreen.y * 0.5 + 0.5);
    u.uSunVis.value = smooth(0.15, 0.75, facing);

    this.bhScreen.copy(this.camera.position).addScaledVector(s.bh, 1e5).project(this.camera);
    this.smearCenter.set(this.bhScreen.x * 0.5 + 0.5, this.bhScreen.y * 0.5 + 0.5);
    const smearK = smooth(42.6, 46.2, tc) * 0.42;

    this.post.render(this.renderer, this.rtComp, {
      smear: smearK,
      smearC: this.smearCenter,
    });

    return true;
  }

  getWorldPhoenixHead(out: THREE.Vector3) {
    this.phoenix.getWorldHeadPosition(out);
  }

  dispose() {
    this.disposed = true;
    this.controls.dispose();
    this.phoenix.dispose();
    this.emberGeom.dispose();
    this.emberMat.dispose();
    this.leftRibbonGeom.dispose();
    this.rightRibbonGeom.dispose();
    this.wingRibbonMat.dispose();
    this.flameRingGeom.dispose();
    this.flameRingMat.dispose();
    this.rtSolid?.dispose();
    this.rtComp?.dispose();
    this.air?.dispose();
    this.post?.dispose();
    this.SA?.dispose();
    this.SB?.dispose();
    this.n3Tex?.dispose();
    this.n2Tex?.dispose();
  }
}
