export type CameraPresetId =
  | 'cinema'
  | 'follow'
  | 'arch'
  | 'turtleEye'
  | 'world'
  | 'hero'
  | 'crown'
  | 'wings'
  | 'tail'
  | 'orbit';
export type FlamePaletteId = 'solar' | 'inferno' | 'supernova';
export type EnvironmentMode = 'turtle' | 'peaks' | 'void';
export type MotionMode = 'soaring' | 'hover' | 'glide' | 'freeze';
export type PhoenixActionType = 'wingBurst' | 'phoenixCry' | 'tailWhip';

export const MOTION_MODE_LIST: { id: MotionMode; label: string }[] = [
  { id: 'soaring', label: '振翅' },
  { id: 'hover', label: '悬停' },
  { id: 'glide', label: '滑翔' },
  { id: 'freeze', label: '定格' },
];

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface CameraPreset {
  id: CameraPresetId;
  label: string;
  position: Vec3Tuple;
  target: Vec3Tuple;
  fov: number;
  autoOrbit: boolean;
}

export interface FlamePalette {
  id: FlamePaletteId;
  label: string;
  swatchHex: string;
  coreHex: number;        // White-hot / incandescent core
  midHex: number;         // Molten gold / mid flame
  outerHex: number;       // Deep fiery orange / crimson flame
  featherDarkHex: number; // Deep charred crimson / mahogany base
  featherMidHex: number;  // Rich vermilion / crimson mid-vane
  featherTipHex: number;  // Luminous molten-gold tip & backlit SSS glow
  eyeHex: number;         // Glowing lava iris
  keyLightHex: number;
  coreLightHex: number;
  rimLightHex: number;
  skyTopHex: number;
  skyHorizonHex: number;
  cloudGlowHex: number;
}

export interface PhoenixSceneSettings {
  cameraPreset: CameraPresetId;
  palette: FlamePaletteId;
  environment: EnvironmentMode;
  motionMode: MotionMode;
  flameIntensity: number; // 0.4 .. 1.8
}

export const DEFAULT_SCENE_SETTINGS: PhoenixSceneSettings = {
  cameraPreset: 'cinema',
  palette: 'solar',
  environment: 'turtle',
  motionMode: 'soaring',
  flameIntensity: 1.1,
};

export const CAMERA_PRESETS: Record<CameraPresetId, CameraPreset> = {
  cinema: {
    id: 'cinema',
    label: '运镜巡游',
    position: { x: 6.8, y: 12.2, z: 34.5 },
    target: { x: 1.2, y: 10.5, z: 22.0 },
    fov: 46,
    autoOrbit: false,
  },
  follow: {
    id: 'follow',
    label: '伴飞特写',
    position: { x: 5.5, y: 13.0, z: 26.0 },
    target: { x: 0.0, y: 11.0, z: 18.0 },
    fov: 44,
    autoOrbit: false,
  },
  arch: {
    id: 'arch',
    label: '穿越沙拱',
    position: { x: 5.0, y: 13.8, z: 15.6 },
    target: { x: -0.6, y: 13.0, z: 8.0 },
    fov: 45,
    autoOrbit: false,
  },
  turtleEye: {
    id: 'turtleEye',
    label: '巨龟凝眸',
    position: { x: 16.6, y: 12.6, z: -68.4 },
    target: { x: 5.6, y: 11.4, z: -61.8 },
    fov: 38,
    autoOrbit: false,
  },
  world: {
    id: 'world',
    label: '星海全览',
    position: { x: 58.0, y: 22.0, z: 14.0 },
    target: { x: -2.0, y: 5.0, z: -22.0 },
    fov: 55,
    autoOrbit: true,
  },
  hero: {
    id: 'hero',
    label: '凌空全貌',
    position: { x: -5.8, y: 3.4, z: 14.0 },
    target: { x: 0.15, y: 0.1, z: 0.0 },
    fov: 42,
    autoOrbit: false,
  },
  crown: {
    id: 'crown',
    label: '凤冠熔瞳',
    position: { x: -3.25, y: 2.38, z: 2.15 },
    target: { x: -0.08, y: 2.18, z: 0.35 },
    fov: 35,
    autoOrbit: false,
  },
  wings: {
    id: 'wings',
    label: '炽翼细节',
    position: { x: 4.6, y: 2.35, z: 7.1 },
    target: { x: 2.1, y: 1.15, z: 0.1 },
    fov: 40,
    autoOrbit: false,
  },
  tail: {
    id: 'tail',
    label: '流火尾翎',
    position: { x: 2.65, y: -1.45, z: 8.4 },
    target: { x: 1.75, y: -1.85, z: -0.25 },
    fov: 42,
    autoOrbit: false,
  },
  orbit: {
    id: 'orbit',
    label: '自由环绕',
    position: { x: 4.8, y: 1.35, z: 12.2 },
    target: { x: 0.0, y: 0.05, z: 0.0 },
    fov: 42,
    autoOrbit: true,
  },
};

/** Camera presets shown when flying inside the World Turtle cosmic realm. */
export const TURTLE_CAMERA_PRESET_LIST: CameraPreset[] = [
  CAMERA_PRESETS.cinema,
  CAMERA_PRESETS.follow,
  CAMERA_PRESETS.arch,
  CAMERA_PRESETS.turtleEye,
  CAMERA_PRESETS.world,
  CAMERA_PRESETS.orbit,
];

/** Camera presets shown when viewing the solo Phoenix in Peaks or Void studios. */
export const CAMERA_PRESET_LIST: CameraPreset[] = [
  CAMERA_PRESETS.hero,
  CAMERA_PRESETS.crown,
  CAMERA_PRESETS.wings,
  CAMERA_PRESETS.tail,
  CAMERA_PRESETS.orbit,
];

export const FLAME_PALETTES: Record<FlamePaletteId, FlamePalette> = {
  solar: {
    id: 'solar',
    label: '炽阳金焰',
    swatchHex: '#f59e0b',
    coreHex: 0xfff5cf,
    midHex: 0xff9d1a,
    outerHex: 0xb82208,
    featherDarkHex: 0x2b0503,
    featherMidHex: 0x9c1b06,
    featherTipHex: 0xffb624,
    eyeHex: 0xffcc29,
    keyLightHex: 0xffa842,
    coreLightHex: 0xff5a12,
    rimLightHex: 0x5c7ec2,
    skyTopHex: 0x050814,
    skyHorizonHex: 0x19131e,
    cloudGlowHex: 0xe8731e,
  },
  inferno: {
    id: 'inferno',
    label: '炼狱赤焰',
    swatchHex: '#dc2626',
    coreHex: 0xffcfb0,
    midHex: 0xf5380f,
    outerHex: 0x6e040e,
    featherDarkHex: 0x1c0205,
    featherMidHex: 0x7d0912,
    featherTipHex: 0xff4c1a,
    eyeHex: 0xff8c1a,
    keyLightHex: 0xff4c29,
    coreLightHex: 0xd6140a,
    rimLightHex: 0x4b5c91,
    skyTopHex: 0x06030a,
    skyHorizonHex: 0x1f0a12,
    cloudGlowHex: 0xc92210,
  },
  supernova: {
    id: 'supernova',
    label: '苍蓝星焰',
    swatchHex: '#38bdf8',
    coreHex: 0xedfaff,
    midHex: 0x38bdf8,
    outerHex: 0x1d4ed8,
    featherDarkHex: 0x060b1c,
    featherMidHex: 0x17328a,
    featherTipHex: 0x7dd3fc,
    eyeHex: 0x93e2ff,
    keyLightHex: 0x7dd3fc,
    coreLightHex: 0x2563eb,
    rimLightHex: 0xf59e0b,
    skyTopHex: 0x030611,
    skyHorizonHex: 0x0a162c,
    cloudGlowHex: 0x2e9ee6,
  },
};

export const FLAME_PALETTE_LIST: FlamePalette[] = [
  FLAME_PALETTES.solar,
  FLAME_PALETTES.inferno,
  FLAME_PALETTES.supernova,
];

export function clampFlameIntensity(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_SCENE_SETTINGS.flameIntensity;
  return Math.max(0.4, Math.min(1.8, value));
}

export function computeLightingScale(flameIntensity: number): {
  coreLight: number;
  underwingLight: number;
  emissiveBoost: number;
  bloomStrength: number;
  sparkSpeed: number;
} {
  const clamped = clampFlameIntensity(flameIntensity);
  return {
    coreLight: 10.5 * clamped,
    underwingLight: 5.2 * clamped,
    emissiveBoost: 0.65 + 0.7 * clamped,
    bloomStrength: 0.38 + 0.38 * clamped,
    sparkSpeed: 0.72 + 0.52 * clamped,
  };
}
