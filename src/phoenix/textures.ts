import * as THREE from 'three';

export interface FeatherTextureSet {
  map: THREE.CanvasTexture;
  alphaMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  dispose: () => void;
}

export interface PhoenixTextureBundle {
  flightFeather: FeatherTextureSet;
  tailOcellus: FeatherTextureSet;
  tailStreamer: FeatherTextureSet;
  bodyPlumage: {
    map: THREE.CanvasTexture;
    bumpMap: THREE.CanvasTexture;
    emissiveMap: THREE.CanvasTexture;
    dispose: () => void;
  };
  talonScale: {
    map: THREE.CanvasTexture;
    bumpMap: THREE.CanvasTexture;
    dispose: () => void;
  };
  glowSprite: THREE.CanvasTexture;
  disposeAll: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Failed to create 2D canvas context');
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  maxAnisotropy: number,
  repeat = false,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = Math.max(1, maxAnisotropy);
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  } else {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  tex.needsUpdate = true;
  return tex;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates high-contrast, intricate flight feather textures with deep crimson-mahogany
 * shafts/bases transitioning into glowing burnt-orange & incandescent molten-gold fringes.
 */
function createFlightFeatherTextures(maxAnisotropy: number): FeatherTextureSet {
  const W = 512;
  const H = 1024;
  const rand = mulberry32(4207);

  const [albedoC, aCtx] = makeCanvas(W, H);
  const [alphaC, alCtx] = makeCanvas(W, H);
  const [bumpC, bCtx] = makeCanvas(W, H);
  const [emisC, eCtx] = makeCanvas(W, H);

  // Warm deep ember fill prevents dark charcoal edge bleeding under alphaTest filtering
  aCtx.fillStyle = '#7c1c04';
  aCtx.fillRect(0, 0, W, H);
  alCtx.fillStyle = '#000000';
  alCtx.fillRect(0, 0, W, H);
  bCtx.fillStyle = '#181818';
  bCtx.fillRect(0, 0, W, H);
  eCtx.fillStyle = '#240501';
  eCtx.fillRect(0, 0, W, H);

  // Biomimetic off-center curved rachis (偏心羽轴): narrow aerodynamic leading vane (~36%) vs broad trailing vane (~64%)
  const spineX = (v: number) => W * 0.40 + Math.sin(v * Math.PI * 0.92) * 18;

  const smoothstep01 = (e0: number, e1: number, x: number): number => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  const vaneWidth = (v: number, side: -1 | 1): number => {
    if (v < 0.04) return 0;
    const t = (v - 0.04) / 0.96;
    const baseEnvelope = Math.sin(Math.pow(t, 0.54) * Math.PI);
    const tipSharp = Math.pow(1 - Math.max(0, (t - 0.72) / 0.28), 0.78);
    // Asymmetric avian airfoil: narrow stiff leading outer vane (-1) vs wider inner vane (+1)
    // Plus authentic raptor emargination step (飞羽缺刻) on outer third of trailing vane to form wingtip slots!
    const emargination = side > 0 ? 1.0 - 0.30 * smoothstep01(0.58, 0.72, v) : 1.0;
    const asym = side < 0 ? 0.68 : 1.24 * emargination;
    return W * 0.41 * baseEnvelope * tipSharp * asym;
  };

  const notches: { v: number; side: -1 | 1; depth: number; spread: number }[] = [
    { v: 0.34, side: 1, depth: 0.24, spread: 0.025 },
    { v: 0.56, side: 1, depth: 0.34, spread: 0.024 },
    { v: 0.76, side: 1, depth: 0.28, spread: 0.020 },
    { v: 0.48, side: -1, depth: 0.16, spread: 0.016 },
    { v: 0.72, side: -1, depth: 0.20, spread: 0.016 },
  ];

  const numSteps = 300;
  for (let i = 0; i <= numSteps; i++) {
    const v = 0.03 + (i / numSteps) * 0.96;
    const y0 = (1 - v) * H;
    const x0 = spineX(v);
    // Plumulaceous downy filaments (基部绒羽) near root transition into crisp interlocking pennaceous barbs (正羽羽支)
    const isDownyBase = v < 0.15;

    for (const side of [-1, 1] as const) {
      let w = vaneWidth(v, side);
      if (w < 3) continue;

      for (const n of notches) {
        if (n.side === side) {
          const d = Math.abs(v - n.v);
          if (d < n.spread) {
            const cut = 1 - d / n.spread;
            w *= 1 - n.depth * cut * cut;
          }
        }
      }

      const jitter = (rand() - 0.5) * (isDownyBase ? 20 : 8);
      const len = Math.max(4, w + jitter);
      // Stiffer tighter barb sweep on narrow leading edge, loftier sweep on broad trailing edge
      const angleUp =
        (side < 0 ? 0.56 : 0.40) +
        v * 0.46 +
        (isDownyBase ? (rand() - 0.5) * 0.22 : (rand() - 0.5) * 0.04);
      const x1 = x0 + side * len;
      const y1 = y0 - len * angleUp;
      const cx = x0 + side * len * (side < 0 ? 0.48 : 0.56);
      const cy = y0 - len * angleUp * (isDownyBase ? 0.16 : 0.35);

      // High-contrast fiery feather gradient: dark charred crimson base -> deep scarlet -> blazing gold edge
      const gradA = aCtx.createLinearGradient(x0, y0, x1, y1);
      const tipBoost = Math.pow(v, 1.9);
      const barbuleShimmer = i % 7 === 0 ? 18 : 0;
      const rMid = Math.min(255, Math.round(138 + tipBoost * 105 + barbuleShimmer));
      const gMid = Math.min(255, Math.round(20 + tipBoost * 108 + barbuleShimmer * 0.6));
      const bMid = Math.round(6 + tipBoost * 24);

      const darkRoot = v < 0.42 ? '#240402' : '#520d05';
      gradA.addColorStop(0.0, darkRoot);
      gradA.addColorStop(0.45, `rgb(${rMid},${gMid},${bMid})`);
      gradA.addColorStop(0.80, v > 0.50 ? '#f27012' : '#be2808');
      gradA.addColorStop(1.0, v > 0.32 ? '#ffd966' : '#ea5e10');

      const barbWidth = isDownyBase ? 2.1 : 3.2 + (1 - v) * 1.4;

      aCtx.strokeStyle = gradA;
      aCtx.lineWidth = barbWidth;
      aCtx.lineCap = 'round';
      aCtx.beginPath();
      aCtx.moveTo(x0, y0);
      aCtx.quadraticCurveTo(cx, cy, x1, y1);
      aCtx.stroke();

      const gradAlpha = alCtx.createLinearGradient(x0, y0, x1, y1);
      gradAlpha.addColorStop(0.0, '#ffffff');
      gradAlpha.addColorStop(0.86, '#f6f6f6');
      gradAlpha.addColorStop(1.0, v > 0.85 ? '#d0d0d0' : '#909090');
      alCtx.strokeStyle = gradAlpha;
      alCtx.lineWidth = barbWidth + 1.2;
      alCtx.lineCap = 'round';
      alCtx.beginPath();
      alCtx.moveTo(x0, y0);
      alCtx.quadraticCurveTo(cx, cy, x1, y1);
      alCtx.stroke();

      const shade = Math.round(110 + (i % 2 === 0 ? 85 : -28) + rand() * 30);
      bCtx.strokeStyle = `rgb(${shade},${shade},${shade})`;
      bCtx.lineWidth = 2.0;
      bCtx.beginPath();
      bCtx.moveTo(x0, y0);
      bCtx.quadraticCurveTo(cx, cy, x1, y1);
      bCtx.stroke();

      // Emissive map concentrated sharply along glowing outer fringes & incandescent tip!
      const gradE = eCtx.createLinearGradient(x0, y0, x1, y1);
      const tipGlow = Math.pow(v, 1.75);
      gradE.addColorStop(0.0, `rgba(45, 5, 2, ${0.06 + tipGlow * 0.25})`);
      gradE.addColorStop(0.62, `rgba(180, 38, 6, ${0.14 + tipGlow * 0.55})`);
      gradE.addColorStop(0.86, `rgba(255, 138, 20, ${0.45 + tipGlow * 0.52})`);
      gradE.addColorStop(1.0, `rgba(255, 224, 120, ${0.62 + tipGlow * 0.38})`);

      eCtx.strokeStyle = gradE;
      eCtx.lineWidth = barbWidth;
      eCtx.lineCap = 'round';
      eCtx.beginPath();
      eCtx.moveTo(x0, y0);
      eCtx.quadraticCurveTo(cx, cy, x1, y1);
      eCtx.stroke();
    }
  }

  // Dark mahogany-obsidian central quill shaft for crisp feather-by-feather definition
  for (let i = 0; i < 120; i++) {
    const v0 = i / 120;
    const v1 = (i + 1) / 120;
    const x0 = spineX(v0);
    const y0 = (1 - v0) * H;
    const x1 = spineX(v1);
    const y1 = (1 - v1) * H;
    const thickness = Math.max(2.0, (1 - v0 * 0.82) * 16);

    aCtx.strokeStyle = v0 > 0.78 ? '#6b1806' : '#1b0302';
    aCtx.lineWidth = thickness;
    aCtx.beginPath();
    aCtx.moveTo(x0, y0);
    aCtx.lineTo(x1, y1);
    aCtx.stroke();

    aCtx.strokeStyle = 'rgba(255, 165, 65, 0.36)';
    aCtx.lineWidth = thickness * 0.25;
    aCtx.beginPath();
    aCtx.moveTo(x0 - thickness * 0.2, y0);
    aCtx.lineTo(x1 - thickness * 0.2, y1);
    aCtx.stroke();

    alCtx.strokeStyle = '#ffffff';
    alCtx.lineWidth = thickness + 2;
    alCtx.beginPath();
    alCtx.moveTo(x0, y0);
    alCtx.lineTo(x1, y1);
    alCtx.stroke();

    bCtx.strokeStyle = '#ffffff';
    bCtx.lineWidth = thickness;
    bCtx.beginPath();
    bCtx.moveTo(x0, y0);
    bCtx.lineTo(x1, y1);
    bCtx.stroke();
  }

  const map = configureTexture(albedoC, true, maxAnisotropy);
  const alphaMap = configureTexture(alphaC, false, maxAnisotropy);
  const bumpMap = configureTexture(bumpC, false, maxAnisotropy);
  const emissiveMap = configureTexture(emisC, true, maxAnisotropy);

  return {
    map,
    alphaMap,
    bumpMap,
    emissiveMap,
    dispose: () => {
      map.dispose();
      alphaMap.dispose();
      bumpMap.dispose();
      emissiveMap.dispose();
    },
  };
}

/**
 * Generates intricate, unmistakably feathered phoenix tail ocellus plume textures:
 * bold sweeping fiery feather frond barbs along the entire shaft, deep organic vane
 * notches, warm ember canvas fill (zero black alpha-edge halo!), and a glowing barbed
 * golden fire-ocellus eye near the tip.
 */
function createTailOcellusTextures(maxAnisotropy: number): FeatherTextureSet {
  const W = 512;
  const H = 1024;
  const rand = mulberry32(9913);

  const [albedoC, aCtx] = makeCanvas(W, H);
  const [alphaC, alCtx] = makeCanvas(W, H);
  const [bumpC, bCtx] = makeCanvas(W, H);
  const [emisC, eCtx] = makeCanvas(W, H);

  // Warm fiery ember base fill prevents dark charcoal edge halos during bilinear alphaTest filtering!
  aCtx.fillStyle = '#e06312';
  aCtx.fillRect(0, 0, W, H);
  alCtx.fillStyle = '#000000';
  alCtx.fillRect(0, 0, W, H);
  bCtx.fillStyle = '#202020';
  bCtx.fillRect(0, 0, W, H);
  eCtx.fillStyle = '#5a1604';
  eCtx.fillRect(0, 0, W, H);

  const cx = W * 0.5;
  const splits = [0.10, 0.19, 0.29, 0.39, 0.49, 0.59, 0.68, 0.91];
  const steps = 68;

  for (let i = 0; i <= steps; i++) {
    const v = 0.015 + (i / steps) * 0.965;
    const y0 = (1 - v) * H;

    // Generous sweeping feather frond width along the entire shaft + lush ocellus flare near tip
    const shaftFringe = 0.30 + 0.10 * Math.sin(v * Math.PI);
    const eyeFlare = Math.exp(-Math.pow((v - 0.84) / 0.12, 2)) * 0.18;
    const tipTaper = 1 - Math.pow(Math.max(0, (v - 0.91) / 0.09), 1.4);
    const baseHalfW = W * Math.min(0.47, (shaftFringe + eyeFlare) * tipTaper);

    for (const side of [-1, 1] as const) {
      let halfW = baseHalfW;

      // Deep natural V-splits along the feather vane so feathery fronds read boldly even at full-body view!
      for (let s = 0; s < splits.length; s++) {
        const sp = splits[s] + (side > 0 ? 0.018 : -0.018);
        const dist = Math.abs(v - sp);
        if (dist < 0.028) {
          const cut = 1 - dist / 0.028;
          halfW *= 1 - 0.64 * cut * cut;
        }
      }

      const isEyeZone = Math.abs(v - 0.84) < 0.13;
      const tuftPulse = i % 3 === 0 ? 1.12 : i % 3 === 1 ? 0.86 : 0.98;
      const len = Math.max(16, halfW * tuftPulse + (rand() - 0.5) * 18);
      const lift = (isEyeZone ? 0.44 : 0.68) + v * 0.24 + (rand() - 0.5) * 0.05;
      const x1 = cx + side * len;
      const y1 = y0 - len * lift;
      const midX = cx + side * len * 0.54;
      const midY = y0 - len * lift * 0.28;

      const gradA = aCtx.createLinearGradient(cx, y0, x1, y1);
      gradA.addColorStop(0.0, '#6e1003');
      gradA.addColorStop(0.36, '#c92e06');
      gradA.addColorStop(0.74, '#f57e12');
      gradA.addColorStop(1.0, '#ffe073');

      const strokeW = isEyeZone ? 6.4 : 5.6 + (i % 2 === 0 ? 1.8 : 0.0);
      aCtx.strokeStyle = gradA;
      aCtx.lineWidth = strokeW;
      aCtx.lineCap = 'round';
      aCtx.beginPath();
      aCtx.moveTo(cx, y0);
      aCtx.quadraticCurveTo(midX, midY, x1, y1);
      aCtx.stroke();

      // Crisp deeply serrated alpha frond silhouette (each separated barb cuts cleanly against dark sky)
      const gradAl = alCtx.createLinearGradient(cx, y0, x1, y1);
      gradAl.addColorStop(0.0, '#ffffff');
      gradAl.addColorStop(0.76, '#f2f2f2');
      gradAl.addColorStop(1.0, isEyeZone ? '#c8c8c8' : '#858585');
      alCtx.strokeStyle = gradAl;
      alCtx.lineWidth = strokeW * 0.88;
      alCtx.lineCap = 'round';
      alCtx.beginPath();
      alCtx.moveTo(cx, y0);
      alCtx.quadraticCurveTo(midX, midY, x1, y1);
      alCtx.stroke();

      const shade = Math.round(115 + (i % 2 === 0 ? 95 : -28) + rand() * 24);
      bCtx.strokeStyle = `rgb(${shade},${shade},${shade})`;
      bCtx.lineWidth = 4.2;
      bCtx.beginPath();
      bCtx.moveTo(cx, y0);
      bCtx.quadraticCurveTo(midX, midY, x1, y1);
      bCtx.stroke();

      const gradE = eCtx.createLinearGradient(cx, y0, x1, y1);
      gradE.addColorStop(0.0, 'rgba(130, 22, 4, 0.35)');
      gradE.addColorStop(0.48, 'rgba(225, 76, 10, 0.65)');
      gradE.addColorStop(0.82, 'rgba(255, 168, 30, 0.88)');
      gradE.addColorStop(1.0, 'rgba(255, 232, 128, 0.98)');
      eCtx.strokeStyle = gradE;
      eCtx.lineWidth = strokeW;
      eCtx.lineCap = 'round';
      eCtx.beginPath();
      eCtx.moveTo(cx, y0);
      eCtx.quadraticCurveTo(midX, midY, x1, y1);
      eCtx.stroke();
    }
  }

  // Paint the glowing fire-ocellus medallion with warm feathered barb striations (zero black outline!)
  const eyeY = (1 - 0.84) * H;
  const paintOcellus = (ctx: CanvasRenderingContext2D, isEmissive: boolean) => {
    ctx.save();
    ctx.translate(cx, eyeY);
    ctx.scale(1.0, 1.54);
    const rad = W * 0.255;
    const grad = ctx.createRadialGradient(0, 0, rad * 0.05, 0, 0, rad);
    if (isEmissive) {
      grad.addColorStop(0.0, '#fff9d6');
      grad.addColorStop(0.24, '#ffd44d');
      grad.addColorStop(0.48, '#4a0802');
      grad.addColorStop(0.72, '#f05e0a');
      grad.addColorStop(0.92, '#ffd052');
      grad.addColorStop(1.0, 'rgba(255, 155, 32, 0)');
    } else {
      grad.addColorStop(0.0, '#fff2b2');
      grad.addColorStop(0.28, '#f7a41c');
      grad.addColorStop(0.50, '#420702');
      grad.addColorStop(0.74, '#c92e06');
      grad.addColorStop(0.92, '#ffb638');
      grad.addColorStop(1.0, 'rgba(235, 105, 18, 0)');
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, rad, 0, Math.PI * 2);
    ctx.fill();

    // Fine golden & fiery-crimson feather barb striations radiating across the ocellus eye
    for (let k = 0; k < 44; k++) {
      const a = (k / 44) * Math.PI * 2;
      ctx.strokeStyle = isEmissive
        ? k % 2 === 0
          ? 'rgba(255, 215, 95, 0.34)'
          : 'rgba(85, 12, 3, 0.28)'
        : k % 2 === 0
          ? 'rgba(255, 195, 78, 0.34)'
          : 'rgba(72, 10, 3, 0.30)';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * rad * 0.16, Math.sin(a) * rad * 0.16);
      ctx.lineTo(Math.cos(a) * rad * 1.02, Math.sin(a) * rad * 1.02);
      ctx.stroke();
    }
    ctx.restore();
  };

  paintOcellus(aCtx, false);
  paintOcellus(eCtx, true);

  // Feathered alpha core under eye (inner core solid, outer rim stays jagged & feathered!)
  alCtx.save();
  alCtx.translate(cx, eyeY);
  alCtx.scale(1.0, 1.52);
  alCtx.fillStyle = '#f2f2f2';
  alCtx.beginPath();
  alCtx.arc(0, 0, W * 0.175, 0, Math.PI * 2);
  alCtx.fill();
  alCtx.restore();

  // Crisp tapering central golden-crimson quill shaft
  for (let i = 0; i < 80; i++) {
    const v0 = i / 80;
    const v1 = (i + 1) / 80;
    const y0 = (1 - v0) * H;
    const y1 = (1 - v1) * H;
    const w = Math.max(2.5, (1 - v0 * 0.68) * 10.5);
    aCtx.strokeStyle = v0 > 0.55 ? '#f0941e' : '#7a1905';
    aCtx.lineWidth = w;
    aCtx.beginPath();
    aCtx.moveTo(cx, y0);
    aCtx.lineTo(cx, y1);
    aCtx.stroke();

    alCtx.strokeStyle = '#ffffff';
    alCtx.lineWidth = w + 3.0;
    alCtx.beginPath();
    alCtx.moveTo(cx, y0);
    alCtx.lineTo(cx, y1);
    alCtx.stroke();
  }

  const map = configureTexture(albedoC, true, maxAnisotropy);
  const alphaMap = configureTexture(alphaC, false, maxAnisotropy);
  const bumpMap = configureTexture(bumpC, false, maxAnisotropy);
  const emissiveMap = configureTexture(emisC, true, maxAnisotropy);

  return {
    map,
    alphaMap,
    bumpMap,
    emissiveMap,
    dispose: () => {
      map.dispose();
      alphaMap.dispose();
      bumpMap.dispose();
      emissiveMap.dispose();
    },
  };
}

/**
 * Generates lush, deeply serrated fiery feather-frond textures tailored specifically for
 * the long sweeping non-ocellus phoenix tail streamers (replaces stretched solid ribbons
 * with crisp individual crimson-to-gold feather barbs from base to flame-tipped apex!).
 */
function createTailStreamerTextures(maxAnisotropy: number): FeatherTextureSet {
  const W = 512;
  const H = 1024;
  const rand = mulberry32(4177);

  const [albedoC, aCtx] = makeCanvas(W, H);
  const [alphaC, alCtx] = makeCanvas(W, H);
  const [bumpC, bCtx] = makeCanvas(W, H);
  const [emisC, eCtx] = makeCanvas(W, H);

  aCtx.fillStyle = '#df6210';
  aCtx.fillRect(0, 0, W, H);
  alCtx.fillStyle = '#000000';
  alCtx.fillRect(0, 0, W, H);
  bCtx.fillStyle = '#202020';
  bCtx.fillRect(0, 0, W, H);
  eCtx.fillStyle = '#5c1804';
  eCtx.fillRect(0, 0, W, H);

  const cx = W * 0.5;
  const splits = [0.12, 0.23, 0.35, 0.47, 0.59, 0.71, 0.83];
  const steps = 66;

  for (let i = 0; i <= steps; i++) {
    const v = 0.015 + (i / steps) * 0.965;
    const y0 = (1 - v) * H;
    const env = Math.sin(Math.pow(v, 0.65) * Math.PI);
    const tipTaper = 1 - Math.pow(Math.max(0, (v - 0.86) / 0.14), 1.35);
    const baseHalfW = W * (0.24 + 0.22 * env) * tipTaper;

    for (const side of [-1, 1] as const) {
      let halfW = baseHalfW;
      for (let s = 0; s < splits.length; s++) {
        const sp = splits[s] + (side > 0 ? 0.016 : -0.016);
        const dist = Math.abs(v - sp);
        if (dist < 0.030) {
          const cut = 1 - dist / 0.030;
          halfW *= 1 - 0.68 * cut * cut;
        }
      }

      const tuftPulse = i % 3 === 0 ? 1.15 : i % 3 === 1 ? 0.84 : 1.0;
      const len = Math.max(14, halfW * tuftPulse + (rand() - 0.5) * 16);
      const lift = 0.72 + v * 0.34 + (rand() - 0.5) * 0.06;
      const x1 = cx + side * len;
      const y1 = y0 - len * lift;
      const midX = cx + side * len * 0.52;
      const midY = y0 - len * lift * 0.26;

      const gradA = aCtx.createLinearGradient(cx, y0, x1, y1);
      gradA.addColorStop(0.0, v > 0.6 ? '#b82a06' : '#630e03');
      gradA.addColorStop(0.40, '#d13608');
      gradA.addColorStop(0.78, '#f78814');
      gradA.addColorStop(1.0, '#ffe378');

      const strokeW = 5.8 + (i % 2 === 0 ? 1.8 : 0.0);
      aCtx.strokeStyle = gradA;
      aCtx.lineWidth = strokeW;
      aCtx.lineCap = 'round';
      aCtx.beginPath();
      aCtx.moveTo(cx, y0);
      aCtx.quadraticCurveTo(midX, midY, x1, y1);
      aCtx.stroke();

      const gradAl = alCtx.createLinearGradient(cx, y0, x1, y1);
      gradAl.addColorStop(0.0, '#ffffff');
      gradAl.addColorStop(0.72, '#efefef');
      gradAl.addColorStop(1.0, '#888888');
      alCtx.strokeStyle = gradAl;
      alCtx.lineWidth = strokeW * 0.86;
      alCtx.lineCap = 'round';
      alCtx.beginPath();
      alCtx.moveTo(cx, y0);
      alCtx.quadraticCurveTo(midX, midY, x1, y1);
      alCtx.stroke();

      const shade = Math.round(120 + (i % 2 === 0 ? 90 : -26) + rand() * 24);
      bCtx.strokeStyle = `rgb(${shade},${shade},${shade})`;
      bCtx.lineWidth = 4.0;
      bCtx.beginPath();
      bCtx.moveTo(cx, y0);
      bCtx.quadraticCurveTo(midX, midY, x1, y1);
      bCtx.stroke();

      const gradE = eCtx.createLinearGradient(cx, y0, x1, y1);
      gradE.addColorStop(0.0, `rgba(135, 25, 4, ${0.32 + v * 0.30})`);
      gradE.addColorStop(0.50, `rgba(232, 84, 12, ${0.62 + v * 0.25})`);
      gradE.addColorStop(0.84, 'rgba(255, 174, 34, 0.92)');
      gradE.addColorStop(1.0, 'rgba(255, 236, 138, 1.0)');
      eCtx.strokeStyle = gradE;
      eCtx.lineWidth = strokeW;
      eCtx.lineCap = 'round';
      eCtx.beginPath();
      eCtx.moveTo(cx, y0);
      eCtx.quadraticCurveTo(midX, midY, x1, y1);
      eCtx.stroke();
    }
  }

  // Glowing tapered central quill spine
  for (let i = 0; i < 80; i++) {
    const v0 = i / 80;
    const v1 = (i + 1) / 80;
    const y0 = (1 - v0) * H;
    const y1 = (1 - v1) * H;
    const w = Math.max(2.2, (1 - v0 * 0.72) * 10.0);
    aCtx.strokeStyle = v0 > 0.5 ? '#f29820' : '#7a1905';
    aCtx.lineWidth = w;
    aCtx.beginPath();
    aCtx.moveTo(cx, y0);
    aCtx.lineTo(cx, y1);
    aCtx.stroke();

    alCtx.strokeStyle = '#ffffff';
    alCtx.lineWidth = w + 2.8;
    alCtx.beginPath();
    alCtx.moveTo(cx, y0);
    alCtx.lineTo(cx, y1);
    alCtx.stroke();
  }

  const map = configureTexture(albedoC, true, maxAnisotropy);
  const alphaMap = configureTexture(alphaC, false, maxAnisotropy);
  const bumpMap = configureTexture(bumpC, false, maxAnisotropy);
  const emissiveMap = configureTexture(emisC, true, maxAnisotropy);

  return {
    map,
    alphaMap,
    bumpMap,
    emissiveMap,
    dispose: () => {
      map.dispose();
      alphaMap.dispose();
      bumpMap.dispose();
      emissiveMap.dispose();
    },
  };
}

/**
 * Rich, high-contrast overlapping dark-crimson-to-molten-amber body plumage texture.
 */
function createBodyPlumageTextures(maxAnisotropy: number) {
  const S = 512;
  const rand = mulberry32(1337);
  const [albedoC, aCtx] = makeCanvas(S, S);
  const [bumpC, bCtx] = makeCanvas(S, S);
  const [emisC, eCtx] = makeCanvas(S, S);

  aCtx.fillStyle = '#240402';
  aCtx.fillRect(0, 0, S, S);
  bCtx.fillStyle = '#181818';
  bCtx.fillRect(0, 0, S, S);
  eCtx.fillStyle = '#080100';
  eCtx.fillRect(0, 0, S, S);

  const rows = 14;
  const cols = 10;
  const cellW = S / cols;
  const cellH = S / rows;

  for (let r = -1; r <= rows + 1; r++) {
    for (let c = -1; c <= cols + 1; c++) {
      const offsetX = (r % 2) * (cellW * 0.5);
      const px = c * cellW + offsetX;
      const py = r * cellH;
      const fw = cellW * 0.62;
      const fh = cellH * 1.5;

      const drawPlume = (
        ctx: CanvasRenderingContext2D,
        fill: CanvasGradient | string,
        stroke: string,
      ) => {
        ctx.beginPath();
        ctx.moveTo(px, py - fh * 0.45);
        ctx.bezierCurveTo(px + fw, py - fh * 0.1, px + fw * 0.85, py + fh * 0.45, px, py + fh * 0.72);
        ctx.bezierCurveTo(px - fw * 0.85, py + fh * 0.45, px - fw, py - fh * 0.1, px, py - fh * 0.45);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 2.0;
        ctx.stroke();
      };

      const hueShift = rand() * 0.25;
      const gA = aCtx.createLinearGradient(px, py - fh * 0.4, px, py + fh * 0.7);
      gA.addColorStop(0.0, '#290503');
      gA.addColorStop(0.50, hueShift > 0.12 ? '#8f1706' : '#6e0e04');
      gA.addColorStop(0.84, '#d9480c');
      gA.addColorStop(1.0, '#ffae2e');
      drawPlume(aCtx, gA, 'rgba(18, 2, 1, 0.72)');

      const gB = bCtx.createLinearGradient(px, py - fh * 0.4, px, py + fh * 0.7);
      gB.addColorStop(0.0, '#282828');
      gB.addColorStop(0.6, '#b8b8b8');
      gB.addColorStop(1.0, '#ffffff');
      drawPlume(bCtx, gB, '#0c0c0c');

      const gE = eCtx.createLinearGradient(px, py - fh * 0.4, px, py + fh * 0.7);
      gE.addColorStop(0.0, '#050100');
      gE.addColorStop(0.65, '#4d0c03');
      gE.addColorStop(0.90, '#cc4b0a');
      gE.addColorStop(1.0, '#ffc447');
      drawPlume(eCtx, gE, 'rgba(255, 160, 40, 0.22)');
    }
  }

  const map = configureTexture(albedoC, true, maxAnisotropy, true);
  map.repeat.set(3, 4);
  const bumpMap = configureTexture(bumpC, false, maxAnisotropy, true);
  bumpMap.repeat.set(3, 4);
  const emissiveMap = configureTexture(emisC, true, maxAnisotropy, true);
  emissiveMap.repeat.set(3, 4);

  return {
    map,
    bumpMap,
    emissiveMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
      emissiveMap.dispose();
    },
  };
}

/**
 * Burnished imperial gold-bronze dragon-phoenix leg scutes & armored scales
 * with crisp embossed highlight ridges so the talons gleam heroically.
 */
function createTalonScaleTexture(maxAnisotropy: number) {
  const S = 256;
  const [albedoC, aCtx] = makeCanvas(S, S);
  const [bumpC, bCtx] = makeCanvas(S, S);

  aCtx.fillStyle = '#3b1e08';
  aCtx.fillRect(0, 0, S, S);
  bCtx.fillStyle = '#202020';
  bCtx.fillRect(0, 0, S, S);

  const rows = 14;
  const cols = 6;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = (c + (r % 2) * 0.5) * (S / cols);
      const y = r * (S / rows);
      const rx = (S / cols) * 0.48;
      const ry = (S / rows) * 0.52;

      const grad = aCtx.createLinearGradient(x, y - ry, x, y + ry);
      grad.addColorStop(0.0, '#4f2408');
      grad.addColorStop(0.42, r % 2 === 0 ? '#c47c24' : '#a86418');
      grad.addColorStop(0.82, '#f0be58');
      grad.addColorStop(1.0, '#3d1905');

      aCtx.fillStyle = grad;
      aCtx.strokeStyle = '#1c0902';
      aCtx.lineWidth = 2.6;
      aCtx.beginPath();
      aCtx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
      aCtx.fill();
      aCtx.stroke();

      bCtx.fillStyle = '#e4e4e4';
      bCtx.strokeStyle = '#0c0c0c';
      bCtx.lineWidth = 2.8;
      bCtx.beginPath();
      bCtx.ellipse(x, y, rx * 0.94, ry * 0.94, 0, 0, Math.PI * 2);
      bCtx.fill();
      bCtx.stroke();
    }
  }

  const map = configureTexture(albedoC, true, maxAnisotropy, true);
  map.repeat.set(2, 3);
  const bumpMap = configureTexture(bumpC, false, maxAnisotropy, true);
  bumpMap.repeat.set(2, 3);

  return {
    map,
    bumpMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
    },
  };
}

function createGlowSpriteTexture(): THREE.CanvasTexture {
  const S = 256;
  const [canvas, ctx] = makeCanvas(S, S);
  const grad = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.18, 'rgba(255, 236, 175, 0.90)');
  grad.addColorStop(0.45, 'rgba(255, 130, 35, 0.38)');
  grad.addColorStop(0.76, 'rgba(195, 38, 10, 0.08)');
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createPhoenixTextureBundle(maxAnisotropy: number): PhoenixTextureBundle {
  const flightFeather = createFlightFeatherTextures(maxAnisotropy);
  const tailOcellus = createTailOcellusTextures(maxAnisotropy);
  const tailStreamer = createTailStreamerTextures(maxAnisotropy);
  const bodyPlumage = createBodyPlumageTextures(maxAnisotropy);
  const talonScale = createTalonScaleTexture(maxAnisotropy);
  const glowSprite = createGlowSpriteTexture();

  return {
    flightFeather,
    tailOcellus,
    tailStreamer,
    bodyPlumage,
    talonScale,
    glowSprite,
    disposeAll: () => {
      flightFeather.dispose();
      tailOcellus.dispose();
      tailStreamer.dispose();
      bodyPlumage.dispose();
      talonScale.dispose();
      glowSprite.dispose();
    },
  };
}
