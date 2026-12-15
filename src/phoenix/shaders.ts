import * as THREE from 'three';
import { FlamePalette } from './presets';

export interface SharedPhoenixUniforms {
  uTime: { value: number };
  uFlameIntensity: { value: number };
  uCorePos: { value: THREE.Vector3 };
  uKeyLightDir: { value: THREE.Vector3 };
  uCoreColor: { value: THREE.Color };
  uMidColor: { value: THREE.Color };
  uOuterColor: { value: THREE.Color };
  uFeatherDark: { value: THREE.Color };
  uFeatherMid: { value: THREE.Color };
  uFeatherTip: { value: THREE.Color };
  uSkyTop: { value: THREE.Color };
  uSkyHorizon: { value: THREE.Color };
  uCloudGlow: { value: THREE.Color };
  uEnvironmentMix: { value: number };
}

export function createSharedPhoenixUniforms(
  palette: FlamePalette,
  flameIntensity: number,
  envMix: number,
): SharedPhoenixUniforms {
  return {
    uTime: { value: 0 },
    uFlameIntensity: { value: flameIntensity },
    uCorePos: { value: new THREE.Vector3(0.35, -0.35, -0.45) },
    uKeyLightDir: { value: new THREE.Vector3(0.45, 0.72, 0.52).normalize() },
    uCoreColor: { value: new THREE.Color(palette.coreHex) },
    uMidColor: { value: new THREE.Color(palette.midHex) },
    uOuterColor: { value: new THREE.Color(palette.outerHex) },
    uFeatherDark: { value: new THREE.Color(palette.featherDarkHex) },
    uFeatherMid: { value: new THREE.Color(palette.featherMidHex) },
    uFeatherTip: { value: new THREE.Color(palette.featherTipHex) },
    uSkyTop: { value: new THREE.Color(palette.skyTopHex) },
    uSkyHorizon: { value: new THREE.Color(palette.skyHorizonHex) },
    uCloudGlow: { value: new THREE.Color(palette.cloudGlowHex) },
    uEnvironmentMix: { value: envMix },
  };
}

export function applyPaletteToUniforms(
  uniforms: SharedPhoenixUniforms,
  palette: FlamePalette,
): void {
  uniforms.uCoreColor.value.setHex(palette.coreHex);
  uniforms.uMidColor.value.setHex(palette.midHex);
  uniforms.uOuterColor.value.setHex(palette.outerHex);
  uniforms.uFeatherDark.value.setHex(palette.featherDarkHex);
  uniforms.uFeatherMid.value.setHex(palette.featherMidHex);
  uniforms.uFeatherTip.value.setHex(palette.featherTipHex);
  uniforms.uSkyTop.value.setHex(palette.skyTopHex);
  uniforms.uSkyHorizon.value.setHex(palette.skyHorizonHex);
  uniforms.uCloudGlow.value.setHex(palette.cloudGlowHex);
}

/**
 * Extends a Three.js MeshPhysicalMaterial via `onBeforeCompile` with:
 * - Dynamic palette remapping (dark -> mid -> luminous tip)
 * - Subsurface Scattering (SSS) backlit translucency from inner phoenix core & key light
 * - Grazing-angle emissive Fresnel highlight for Octane-render rim drama
 * - Subtle animated heat pulse traveling along feather vanes
 */
export function enhanceFeatherMaterialWithSSS(
  material: THREE.MeshPhysicalMaterial,
  shared: SharedPhoenixUniforms,
  options: {
    sssStrength?: number;
    rimStrength?: number;
    emissiveScale?: number;
    cacheKey: string;
  },
): THREE.MeshPhysicalMaterial {
  const sssStrength = options.sssStrength ?? 1.15;
  const rimStrength = options.rimStrength ?? 0.95;
  const emissiveScale = options.emissiveScale ?? 1.0;

  material.customProgramCacheKey = () => `phoenix_sss_${options.cacheKey}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = shared.uTime;
    shader.uniforms.uFlameIntensity = shared.uFlameIntensity;
    shader.uniforms.uCorePos = shared.uCorePos;
    shader.uniforms.uKeyLightDir = shared.uKeyLightDir;
    shader.uniforms.uCoreColor = shared.uCoreColor;
    shader.uniforms.uMidColor = shared.uMidColor;
    shader.uniforms.uOuterColor = shared.uOuterColor;
    shader.uniforms.uFeatherDark = shared.uFeatherDark;
    shader.uniforms.uFeatherMid = shared.uFeatherMid;
    shader.uniforms.uFeatherTip = shared.uFeatherTip;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vPhoenixWorldPos;
        varying vec3 vPhoenixLocalPos;
        varying vec3 vPhoenixWorldNormal;
        varying vec2 vPhoenixUv;
        `,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 pWorldPos = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          pWorldPos = instanceMatrix * pWorldPos;
        #endif
        vPhoenixLocalPos = pWorldPos.xyz;
        pWorldPos = modelMatrix * pWorldPos;
        vPhoenixWorldPos = pWorldPos.xyz;

        vec3 pLocalNormal = objectNormal;
        #ifdef USE_INSTANCING
          pLocalNormal = mat3(instanceMatrix) * pLocalNormal;
        #endif
        vPhoenixWorldNormal = normalize(mat3(modelMatrix) * pLocalNormal);
        vPhoenixUv = uv;
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform float uFlameIntensity;
        uniform vec3 uCorePos;
        uniform vec3 uKeyLightDir;
        uniform vec3 uCoreColor;
        uniform vec3 uMidColor;
        uniform vec3 uOuterColor;
        uniform vec3 uFeatherDark;
        uniform vec3 uFeatherMid;
        uniform vec3 uFeatherTip;
        varying vec3 vPhoenixWorldPos;
        varying vec3 vPhoenixLocalPos;
        varying vec3 vPhoenixWorldNormal;
        varying vec2 vPhoenixUv;
        `,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        // Remap feather albedo luminance cleanly onto deep crimson -> fiery orange -> molten gold
        float lum = clamp(dot(diffuseColor.rgb, vec3(0.32, 0.52, 0.16)), 0.0, 1.0);
        vec3 palBase = mix(uFeatherDark, uFeatherMid, smoothstep(0.08, 0.54, lum));
        palBase = mix(palBase, uFeatherTip, smoothstep(0.56, 0.96, lum));
        diffuseColor.rgb = mix(diffuseColor.rgb, palBase, 0.90);
        `,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        vec3 viewDirW = normalize(cameraPosition - vPhoenixWorldPos);
        vec3 normW = normalize(vPhoenixWorldNormal);
        if (!gl_FrontFacing) normW = -normW;

        // 1. Subsurface Scattering (SSS) backlit translucency from phoenix inner fire core
        vec3 toCore = uCorePos - vPhoenixWorldPos;
        float coreDist = length(toCore);
        vec3 coreDir = toCore / max(coreDist, 0.001);
        float coreAtten = 1.0 / (1.0 + 0.18 * coreDist * coreDist);
        float backScatterCore = pow(clamp(dot(viewDirW, -coreDir + normW * 0.35), 0.0, 1.0), 2.5);
        float wrapCore = clamp((dot(normW, coreDir) + 0.45) / 1.45, 0.0, 1.0);

        float backScatterKey = pow(clamp(dot(viewDirW, -uKeyLightDir + normW * 0.3), 0.0, 1.0), 3.0);

        // Thinness concentrated at feather edges & tips (keeps dense central vanes richly shadowed)
        float edgeThin = smoothstep(0.24, 0.98, abs(vPhoenixUv.x - 0.5) * 1.85 + vPhoenixUv.y * 0.55);

        // Object-local phase prevents high-speed cosmic travel from strobing feather emission!
        float heatWave = 0.88 + 0.12 * sin(vPhoenixUv.y * 9.0 - uTime * 3.8 + vPhoenixLocalPos.x * 1.6);

        float eLum = clamp(dot(totalEmissiveRadiance, vec3(0.35, 0.50, 0.15)), 0.0, 2.0);
        vec3 mappedEmissive = mix(uOuterColor, uMidColor, smoothstep(0.18, 0.68, eLum));
        mappedEmissive = mix(mappedEmissive, uCoreColor, smoothstep(0.68, 1.25, eLum));

        // 2. Grazing Fresnel emissive rim highlight
        float fresnel = pow(1.0 - clamp(abs(dot(normW, viewDirW)), 0.0, 1.0), 3.0);
        vec3 rimGlow = mix(uOuterColor, uMidColor, edgeThin) * fresnel * (${rimStrength.toFixed(2)}) * (0.28 + 0.72 * edgeThin);

        // Combine SSS translucency + glowing feather margins
        vec3 sssColor = mix(uOuterColor, uMidColor, edgeThin * 0.72 + 0.28);
        vec3 sssGlow = sssColor * (backScatterCore * 1.15 + wrapCore * 0.38) * coreAtten * (${sssStrength.toFixed(2)}) * (0.30 + 0.70 * edgeThin);
        sssGlow += uFeatherTip * backScatterKey * 0.32 * edgeThin;

        totalEmissiveRadiance = (mappedEmissive * pow(eLum, 1.15) * (${emissiveScale.toFixed(2)}) + sssGlow + rimGlow) * heatWave * (0.55 + 0.50 * uFlameIntensity);
        `,
      );
  };

  return material;
}

/**
 * Creates an animated volumetric flame shader material for curved flame shells,
 * wing crests, torso fire mantle, and trailing flame ribbons.
 */
export function createVolumetricFlameMaterial(
  shared: SharedPhoenixUniforms,
  options: {
    speed?: number;
    scale?: number;
    opacity?: number;
    tipFade?: number;
    fresnelSoftness?: number;
  } = {},
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
      uFlameIntensity: shared.uFlameIntensity,
      uCoreColor: shared.uCoreColor,
      uMidColor: shared.uMidColor,
      uOuterColor: shared.uOuterColor,
      uSpeed: { value: options.speed ?? 1.9 },
      uScale: { value: options.scale ?? 3.6 },
      uOpacity: { value: options.opacity ?? 0.85 },
      uTipFade: { value: options.tipFade ?? 0.88 },
      uFresnelSoftness: { value: options.fresnelSoftness ?? 1.2 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uSpeed;
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      void main() {
        vUv = uv;
        vec3 pos = position;
        // Organic flickering billow increasing from base (uv.y=0) to flame tip (uv.y=1)
        float billow = pow(uv.y, 1.35);
        float wave1 = sin(uv.y * 6.5 - uTime * uSpeed * 2.2 + uv.x * 7.0);
        float wave2 = cos(uv.y * 4.2 - uTime * uSpeed * 1.5 - uv.x * 5.0);
        pos += normal * (wave1 * 0.08 + wave2 * 0.05) * billow;

        vec4 worldPos = modelMatrix * vec4(pos, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uFlameIntensity;
      uniform vec3 uCoreColor;
      uniform vec3 uMidColor;
      uniform vec3 uOuterColor;
      uniform float uSpeed;
      uniform float uScale;
      uniform float uOpacity;
      uniform float uTipFade;
      uniform float uFresnelSoftness;

      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.5);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float amp = 0.52;
        mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
        for (int i = 0; i < 4; i++) {
          v += amp * vnoise(p);
          p = rot * p * 2.08 + vec2(1.7, 3.1);
          amp *= 0.5;
        }
        return v;
      }

      void main() {
        vec2 uv = vUv;
        float t = uTime * uSpeed;

        // Domain-warped rising fire turbulence
        vec2 q = vec2(
          fbm(uv * vec2(uScale, uScale * 0.75) - vec2(0.0, t * 1.15)),
          fbm(uv * vec2(uScale * 1.15, uScale * 0.9) - vec2(0.3, t * 1.45) + 4.2)
        );
        float n = fbm(uv * vec2(uScale * 1.3, uScale * 0.85) + q * 1.35 - vec2(0.0, t * 1.8));

        // Soft tapered flame envelope (wide at base, licking tongues at tip)
        float edgeX = 1.0 - abs(uv.x * 2.0 - 1.0);
        float horizMask = smoothstep(0.0, 0.42, edgeX);
        float baseFade = smoothstep(0.0, 0.14, uv.y);
        float tipMask = smoothstep(1.0, 1.0 - uTipFade, uv.y + (n - 0.5) * 0.55);

        float density = (n * 1.25 + (1.0 - uv.y) * 0.45 - 0.36) * horizMask * baseFade * tipMask;
        density = clamp(density * 1.45, 0.0, 1.0);

        // Soften silhouette normal angle so curved volumetric meshes have no sharp edges
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float facing = abs(dot(normalize(vWorldNormal), viewDir));
        float softEdge = pow(clamp(facing * 1.35, 0.0, 1.0), uFresnelSoftness * 0.45);

        float alpha = smoothstep(0.06, 0.78, density) * softEdge * uOpacity * clamp(uFlameIntensity, 0.4, 1.8);
        if (alpha < 0.01) discard;

        // Blackbody temperature ramp: outer crimson -> molten orange/gold -> white-hot core
        float heat = clamp(density * (1.25 - uv.y * 0.45) * (0.8 + 0.3 * uFlameIntensity), 0.0, 1.0);
        vec3 col = mix(uOuterColor, uMidColor, smoothstep(0.15, 0.58, heat));
        col = mix(col, uCoreColor, smoothstep(0.58, 0.94, heat));

        gl_FragColor = vec4(col * (1.15 + 0.55 * heat), alpha);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/**
 * Creates a custom GLSL material for elongated radiant golden & crimson ember spark streaks.
 */
export function createEmberParticleMaterial(shared: SharedPhoenixUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
      uFlameIntensity: shared.uFlameIntensity,
      uCoreColor: shared.uCoreColor,
      uMidColor: shared.uMidColor,
      uOuterColor: shared.uOuterColor,
      uPixelRatio: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aColorMix;
      attribute float aPhase;
      attribute float aAngle;
      attribute float aStretch;

      uniform float uTime;
      uniform float uPixelRatio;

      varying float vColorMix;
      varying float vTwinkle;
      varying float vAngle;
      varying float vStretch;

      void main() {
        vColorMix = aColorMix;
        vAngle = aAngle;
        vStretch = aStretch;
        vTwinkle = 0.62 + 0.38 * sin(uTime * 5.2 + aPhase * 12.56);

        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float dist = max(1.2, -mvPosition.z);
        gl_PointSize = clamp(aSize * uPixelRatio * (185.0 / dist), 2.0, 44.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uFlameIntensity;
      uniform vec3 uCoreColor;
      uniform vec3 uMidColor;
      uniform vec3 uOuterColor;

      varying float vColorMix;
      varying float vTwinkle;
      varying float vAngle;
      varying float vStretch;

      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        float ca = cos(vAngle);
        float sa = sin(vAngle);
        vec2 ruv = vec2(ca * uv.x - sa * uv.y, sa * uv.x + ca * uv.y);

        // Stretch into fiery ember streak along motion direction
        ruv.x /= max(1.0, vStretch);
        ruv.y *= (1.0 + (vStretch - 1.0) * 0.45);

        float d = length(ruv) * 2.0;
        if (d > 1.0) discard;

        float core = exp(-d * d * 7.5);
        float halo = pow(1.0 - d, 2.2) * 0.65;

        // Mix between crimson sparks (vColorMix ~ 0) and brilliant golden-white sparks (vColorMix ~ 1)
        vec3 baseCol = mix(uOuterColor, uMidColor, smoothstep(0.15, 0.72, vColorMix));
        vec3 col = mix(baseCol, uCoreColor, clamp(core * 0.9 + vColorMix * 0.35, 0.0, 1.0));

        float alpha = clamp((core + halo) * vTwinkle * (0.65 + 0.45 * uFlameIntensity), 0.0, 1.0);
        gl_FragColor = vec4(col * (1.3 + 0.6 * core), alpha);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
}

/**
 * Creates a moody dark twilight sky dome with starry zenith, dramatic storm cloud banks,
 * and warm golden-amber backlighting radiating behind the phoenix silhouette.
 */
export function createSkyDomeMaterial(shared: SharedPhoenixUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
      uFlameIntensity: shared.uFlameIntensity,
      uSkyTop: shared.uSkyTop,
      uSkyHorizon: shared.uSkyHorizon,
      uCloudGlow: shared.uCloudGlow,
      uEnvironmentMix: shared.uEnvironmentMix,
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uFlameIntensity;
      uniform vec3 uSkyTop;
      uniform vec3 uSkyHorizon;
      uniform vec3 uCloudGlow;
      uniform float uEnvironmentMix;

      varying vec3 vDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(234.34, 435.345));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 5; i++) {
          v += a * noise2(p);
          p = m * p * 2.02 + vec2(2.3, 1.7);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vDir);
        float h = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);

        // Obsidian studio void fallback
        vec3 voidCol = mix(vec3(0.022, 0.018, 0.03), vec3(0.008, 0.009, 0.015), smoothstep(0.3, 0.9, h));

        // Night Peaks atmospheric sky matching reference
        vec3 skyCol = mix(uSkyHorizon, uSkyTop, smoothstep(0.38, 0.88, h));

        // Subtle starfield concentrated in the upper night sky
        vec2 starUv = vec2(atan(dir.x, dir.z) * 28.0, dir.y * 55.0);
        vec2 starCell = floor(starUv);
        vec2 starLocal = fract(starUv) - 0.5;
        float starSeed = hash21(starCell);
        if (starSeed > 0.968 && dir.y > 0.05) {
          float starDist = length(starLocal);
          float twinkle = 0.65 + 0.35 * sin(uTime * 2.2 + starSeed * 60.0);
          float starBright = smoothstep(0.24, 0.02, starDist) * twinkle * smoothstep(0.05, 0.35, dir.y);
          skyCol += vec3(0.82, 0.88, 1.0) * starBright * 0.95;
        }

        // Volumetric backlit dramatic storm clouds framing the phoenix
        vec2 cloudUv = vec2(dir.x / max(0.35, abs(dir.z) + 0.55), dir.y) * 2.6;
        float cloud1 = fbm(cloudUv + vec2(uTime * 0.012, -0.15));
        float cloud2 = fbm(cloudUv * 2.1 - vec2(uTime * 0.018, 0.4));
        float cloudDensity = smoothstep(0.36, 0.78, cloud1 * 0.7 + cloud2 * 0.3);
        float cloudBand = smoothstep(-0.25, 0.15, dir.y) * smoothstep(0.75, 0.15, dir.y);

        // Phoenix center glow falls on nearby cloud rims (facing -Z behind phoenix)
        vec3 phoenixBackDir = normalize(vec3(0.04, 0.02, -1.0));
        float glowProximity = pow(max(0.0, dot(dir, phoenixBackDir)), 3.2);
        float rimLit = smoothstep(0.34, 0.65, cloud1) * (1.0 - smoothstep(0.62, 0.9, cloud1));

        vec3 darkCloud = uSkyTop * 0.55 + vec3(0.04, 0.045, 0.065);
        vec3 litCloud = mix(darkCloud, uCloudGlow * (0.48 + 0.25 * uFlameIntensity), clamp(glowProximity * 1.4 + rimLit * glowProximity * 1.8, 0.0, 0.88));
        skyCol = mix(skyCol, litCloud, cloudDensity * cloudBand * 0.85);

        // Warm soft atmospheric scatter halo behind the phoenix core
        skyCol += uCloudGlow * pow(max(0.0, dot(dir, phoenixBackDir)), 5.5) * 0.24 * uFlameIntensity;

        // Also add very faint warm glow even in Obsidian Void for Octane studio contrast
        voidCol += uCloudGlow * pow(max(0.0, dot(dir, phoenixBackDir)), 7.0) * 0.12 * uFlameIntensity;

        vec3 finalCol = mix(voidCol, skyCol, uEnvironmentMix);
        gl_FragColor = vec4(finalCol, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
}
