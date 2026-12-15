/**
 * Node/TypeScript asset baker porting crossps/world-turtle-3js/tools/{gen_noise,terrain,timeline,turtle_mesh,scatter}.py
 * so the original unmodified crossps/world-turtle-3js/web/*.js WebGL2 engine runs 100% natively in browser.
 *
 * Outputs into /public/world-turtle/:
 *   - beats.json
 *   - assets/n2.bin (512x512 RGBA8)
 *   - assets/n3.bin (64x64x64 RGBA8)
 *   - assets/terrain.json & assets/terrain_{relief,ma,mb,light}.bin (801x1101, CELL=8)
 *   - assets/turtle.json & assets/turtle.bin (SDF sculpted head & neck mesh)
 *   - assets/scatter.json & assets/scatter.bin (14 biome vegetation & rock species)
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

const OUT_ROOT = path.resolve(process.cwd(), 'public/world-turtle');
const ASSETS_DIR = path.join(OUT_ROOT, 'assets');
fs.mkdirSync(ASSETS_DIR, { recursive: true });

// ============================================================================
// 0. SHARED WORLD DEFINITION (exact constants from tools/worlddef.py)
// ============================================================================
const A = 3000.0;
const B = 4200.0;
const HD = 950.0;
const XMIN = -3200.0;
const XMAX = 3200.0;
const ZMIN = -4400.0;
const ZMAX = 4400.0;
const CELL = 8.0; // Matches TSIZE=vec2(801.,1101.); TCELL=8. in src/world-turtle/terrain.js
const NX = Math.floor((XMAX - XMIN) / CELL) + 1; // 801
const NZ = Math.floor((ZMAX - ZMIN) / CELL) + 1; // 1101

const SUN_RAW = [-0.74, 0.4, -0.3];
const SUN_LEN = Math.hypot(SUN_RAW[0], SUN_RAW[1], SUN_RAW[2]);
const SUN: [number, number, number] = [
  SUN_RAW[0] / SUN_LEN,
  SUN_RAW[1] / SUN_LEN,
  SUN_RAW[2] / SUN_LEN,
];

const BH_RAW = [0.3, 0.3, -0.905];
const BH_LEN = Math.hypot(BH_RAW[0], BH_RAW[1], BH_RAW[2]);
const BH_DIR: [number, number, number] = [
  BH_RAW[0] / BH_LEN,
  BH_RAW[1] / BH_LEN,
  BH_RAW[2] / BH_LEN,
];

const Z_JD = 1750.0;
const Z_DA = 0.0;
const Z_AS = -1150.0;
const Z_SV = -2450.0;
const Z_VL = -3380.0;

const WATERFALL: [number, number] = [110.0, 1800.0];
const ARCH: [number, number] = [-60.0, 800.0];
const VOLCANO: [number, number] = [430.0, -2920.0];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smooth(a: number, b: number, x: number): number {
  const u = clamp((x - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
}

function dome(x: number, z: number): number {
  const r2 = (x / A) * (x / A) + (z / B) * (z / B);
  const r = Math.sqrt(r2);
  if (r < 1.0) return HD * (1 - r2) * (1 + 0.35 * r2);
  return -2.7 * HD * (r - 1.0);
}

function riverX(z: number): number {
  return (
    WATERFALL[0] +
    170 * Math.sin((z - WATERFALL[1]) / 430.0) +
    75 * Math.sin((z - WATERFALL[1]) / 190.0)
  );
}

function autumnRiverX(z: number): number {
  return -260 + 150 * Math.sin(z / 260.0 + 1.3) + 60 * Math.sin(z / 113.0);
}

// Deterministic fast PRNG (Mulberry32)
function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randn(rng: () => number): number {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

// ============================================================================
// 1. GRADIENT NOISE & FBM/RIDGED (exact tools/noise.py)
// ============================================================================
const PERM = new Int32Array(1024);
{
  const r = makeRng(7);
  const arr = new Int32Array(512);
  for (let i = 0; i < 512; i++) arr[i] = i;
  for (let i = 511; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  for (let i = 0; i < 512; i++) {
    PERM[i] = arr[i];
    PERM[i + 512] = arr[i];
  }
}

const COS16 = new Float64Array(16);
const SIN16 = new Float64Array(16);
for (let i = 0; i < 16; i++) {
  const a = i * 0.39269908169872414;
  COS16[i] = Math.cos(a);
  SIN16[i] = Math.sin(a);
}

function gn(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const X = xi & 511;
  const Y = yi & 511;
  const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
  const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
  const aa = PERM[PERM[X] + Y] & 15;
  const ab = PERM[PERM[X] + Y + 1] & 15;
  const ba = PERM[PERM[X + 1] + Y] & 15;
  const bb = PERM[PERM[X + 1] + Y + 1] & 15;
  const g00 = COS16[aa] * xf + SIN16[aa] * yf;
  const g10 = COS16[ba] * (xf - 1) + SIN16[ba] * yf;
  const g01 = COS16[ab] * xf + SIN16[ab] * (yf - 1);
  const g11 = COS16[bb] * (xf - 1) + SIN16[bb] * (yf - 1);
  const n0 = g00 * (1 - u) + g10 * u;
  const n1 = g01 * (1 - u) + g11 * u;
  return (n0 * (1 - v) + n1 * v) * 1.5;
}

function fbm(x: number, y: number, oct = 5, lac = 2.03, gain = 0.5): number {
  let a = 0.5;
  let s = 0.0;
  for (let o = 0; o < oct; o++) {
    s += a * gn(x, y);
    const nx = (0.8 * x - 0.6 * y) * lac + 17.3;
    const ny = (0.6 * x + 0.8 * y) * lac + 5.1;
    x = nx;
    y = ny;
    a *= gain;
  }
  return s;
}

function ridged(x: number, y: number, oct = 6, lac = 2.07, gain = 0.52): number {
  let a = 0.5;
  let s = 0.0;
  let w = 1.0;
  for (let o = 0; o < oct; o++) {
    let n = 1.0 - Math.abs(gn(x, y));
    n = n * n * w;
    w = clamp(n * 2.0, 0, 1);
    s += a * n;
    const nx = (0.8 * x - 0.6 * y) * lac + 3.7;
    const ny = (0.6 * x + 0.8 * y) * lac + 29.9;
    x = nx;
    y = ny;
    a *= gain;
  }
  return s;
}

// ============================================================================
// 2. MONOTONE PCHIP 1D INTERPOLATOR (exact Fritsch-Carlson cubic Hermite)
// ============================================================================
class Pchip1D {
  private readonly xs: number[];
  private readonly ys: number[];
  private readonly m: number[];

  constructor(xs: number[], ys: number[]) {
    this.xs = xs;
    this.ys = ys;
    const n = xs.length;
    const h = new Array<number>(n - 1);
    const d = new Array<number>(n - 1);
    for (let i = 0; i < n - 1; i++) {
      h[i] = xs[i + 1] - xs[i];
      d[i] = (ys[i + 1] - ys[i]) / h[i];
    }
    const m = new Array<number>(n).fill(0);
    m[0] = d[0];
    m[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) {
      if (d[i - 1] * d[i] > 0) {
        const w1 = 2 * h[i] + h[i - 1];
        const w2 = h[i] + 2 * h[i - 1];
        m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
      } else {
        m[i] = 0;
      }
    }
    this.m = m;
  }

  public at(x: number): number {
    const xs = this.xs;
    const ys = this.ys;
    const n = xs.length;
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] <= x) lo = mid;
      else hi = mid;
    }
    const h = xs[hi] - xs[lo];
    const t = (x - xs[lo]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    return h00 * ys[lo] + h10 * h * this.m[lo] + h01 * ys[hi] + h11 * h * this.m[hi];
  }
}

// ============================================================================
// 3. NOISE VOLUMES: assets/n3.bin (64^3 RGBA8) & assets/n2.bin (512^2 RGBA8)
// ============================================================================
function hash3(x: number, y: number, z: number, s: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647) + Math.imul(s, 1274126177)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function grad3(h: number, x: number, y: number, z: number): number {
  const g = h % 12;
  if (g === 0) return x + y;
  if (g === 1) return -x + y;
  if (g === 2) return x - y;
  if (g === 3) return -x - y;
  if (g === 4) return x + z;
  if (g === 5) return -x + z;
  if (g === 6) return x - z;
  if (g === 7) return -x - z;
  if (g === 8) return y + z;
  if (g === 9) return -y + z;
  if (g === 10) return y - z;
  return -y - z;
}

function modPos(a: number, m: number): number {
  return ((a % m) + m) % m;
}

function perlin3(x: number, y: number, z: number, p: number, s: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const xf = x - xi;
  const yf = y - yi;
  const zf = z - zi;
  const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
  const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
  const w = zf * zf * zf * (zf * (zf * 6 - 15) + 10);
  let acc = 0;
  for (let a = 0; a < 2; a++) {
    const wa = a ? u : 1 - u;
    const ix = modPos(xi + a, p);
    for (let b = 0; b < 2; b++) {
      const wb = wa * (b ? v : 1 - v);
      const iy = modPos(yi + b, p);
      for (let c = 0; c < 2; c++) {
        const iz = modPos(zi + c, p);
        acc += grad3(hash3(ix, iy, iz, s), xf - a, yf - b, zf - c) * wb * (c ? w : 1 - w);
      }
    }
  }
  return acc;
}

function worley3(x: number, y: number, z: number, p: number, s: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  let best = 9.0;
  for (let a = -1; a <= 1; a++) {
    const ix = modPos(xi + a, p);
    for (let b = -1; b <= 1; b++) {
      const iy = modPos(yi + b, p);
      for (let c = -1; c <= 1; c++) {
        const iz = modPos(zi + c, p);
        const h = hash3(ix, iy, iz, s);
        const px = xi + a + (h & 1023) / 1024.0;
        const py = yi + b + ((h >>> 10) & 1023) / 1024.0;
        const pz = zi + c + ((h >>> 20) & 1023) / 1024.0;
        const dx = px - x;
        const dy = py - y;
        const dz = pz - z;
        const d = dx * dx + dy * dy + dz * dz;
        if (d < best) best = d;
      }
    }
  }
  return Math.min(Math.sqrt(best), 1.0);
}

function stretchChannel(buf: Float32Array, stride: number, ch: number): void {
  const count = buf.length / stride;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = ch; i < buf.length; i += stride) {
    const v = buf[i];
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const span = Math.max(1e-6, hi - lo);
  // Trim 0.4% extremes gently using histogram
  const hist = new Uint32Array(256);
  for (let i = ch; i < buf.length; i += stride) {
    const bin = Math.min(255, Math.max(0, Math.floor(((buf[i] - lo) / span) * 255)));
    hist[bin]++;
  }
  const loCut = Math.floor(count * 0.004);
  const hiCut = Math.floor(count * 0.996);
  let acc = 0;
  let bLo = 0;
  let bHi = 255;
  for (let b = 0; b < 256; b++) {
    acc += hist[b];
    if (acc >= loCut) {
      bLo = b;
      break;
    }
  }
  acc = 0;
  for (let b = 0; b < 256; b++) {
    acc += hist[b];
    if (acc >= hiCut) {
      bHi = b;
      break;
    }
  }
  const vLo = lo + (bLo / 255) * span;
  const vHi = Math.max(vLo + 1e-5, lo + (bHi / 255) * span);
  for (let i = ch; i < buf.length; i += stride) {
    buf[i] = clamp((buf[i] - vLo) / (vHi - vLo), 0, 1);
  }
}

function bakeNoiseVolumes(): void {
  const t0 = Date.now();
  const N3 = 64;
  const vol = new Float32Array(N3 * N3 * N3 * 4);
  let ptr = 0;
  for (let k = 0; k < N3; k++) {
    const z = k / N3;
    for (let j = 0; j < N3; j++) {
      const y = j / N3;
      for (let i = 0; i < N3; i++) {
        const x = i / N3;
        let pf = 0;
        let a = 0.5;
        let f = 4;
        for (let o = 0; o < 4; o++) {
          pf += a * perlin3(x * f, y * f, z * f, f, 1 + o);
          a *= 0.55;
          f *= 2;
        }
        const w4 = 1 - worley3(x * 4, y * 4, z * 4, 4, 11);
        const w8 = 1 - worley3(x * 8, y * 8, z * 8, 8, 12);
        const w16 = 1 - worley3(x * 16, y * 16, z * 16, 16, 13);
        const w32 = 1 - worley3(x * 32, y * 32, z * 32, 32, 14);
        const wa = w4 * 0.625 + w8 * 0.25 + w16 * 0.125;
        const wb = w8 * 0.625 + w16 * 0.25 + w32 * 0.125;
        let pb = 0;
        a = 0.5;
        f = 8;
        for (let o = 0; o < 3; o++) {
          pb += a * perlin3(x * f, y * f, z * f, f, 31 + o);
          a *= 0.6;
          f *= 2;
        }
        const pn = clamp(pf * 1.1 + 0.5, 0, 1);
        vol[ptr++] = clamp(((pn - (1 - wa) * 0.55) / 0.62) * 0.8 + 0.05, 0, 1);
        vol[ptr++] = wb;
        vol[ptr++] = clamp(pb * 1.25 + 0.5, 0, 1);
        vol[ptr++] = wa;
      }
    }
  }
  for (let c = 0; c < 4; c++) stretchChannel(vol, 4, c);
  const u8n3 = new Uint8Array(vol.length);
  for (let i = 0; i < vol.length; i++) u8n3[i] = Math.min(255, Math.floor(vol[i] * 255 + 0.5));
  fs.writeFileSync(path.join(ASSETS_DIR, 'n3.bin'), u8n3);

  const N2 = 512;
  const pl = new Float32Array(N2 * N2 * 4);
  ptr = 0;
  for (let j = 0; j < N2; j++) {
    const y = j / N2;
    for (let i = 0; i < N2; i++) {
      const x = i / N2;
      let f1 = 0;
      let a = 0.5;
      let f = 8;
      for (let o = 0; o < 6; o++) {
        f1 += a * perlin3(x * f, y * f, 0.37, f, 41 + o);
        a *= 0.55;
        f *= 2;
      }
      let f2 = 0;
      a = 0.5;
      f = 16;
      for (let o = 0; o < 5; o++) {
        f2 += a * perlin3(x * f, y * f, 0.61, f, 57 + o);
        a *= 0.62;
        f *= 2;
      }
      let best = 9.0;
      const c = 16;
      const cx = x * c;
      const cy = y * c;
      const xi = Math.floor(cx);
      const yi = Math.floor(cy);
      for (let u = -1; u <= 1; u++) {
        const ix = modPos(xi + u, c);
        for (let v = -1; v <= 1; v++) {
          const iy = modPos(yi + v, c);
          const h = hash3(ix, iy, 3, 77);
          const px = xi + u + 0.15 + 0.7 * ((h & 1023) / 1024.0);
          const py = yi + v + 0.15 + 0.7 * (((h >>> 10) & 1023) / 1024.0);
          const rad = 0.55 + 0.45 * (((h >>> 20) & 1023) / 1024.0);
          const d = Math.hypot(px - cx, py - cy) / rad;
          if (d < best) best = d;
        }
      }
      let f3 = 0;
      a = 0.5;
      f = 64;
      for (let o = 0; o < 3; o++) {
        f3 += a * perlin3(x * f, y * f, 0.13, f, 91 + o);
        a *= 0.6;
        f *= 2;
      }
      pl[ptr++] = clamp(f1 * 1.15 + 0.5, 0, 1);
      pl[ptr++] = clamp(f2 * 1.05 + 0.5, 0, 1);
      pl[ptr++] = Math.sqrt(Math.max(1 - best * best, 0));
      pl[ptr++] = clamp(f3 * 1.2 + 0.5, 0, 1);
    }
  }
  stretchChannel(pl, 4, 0);
  stretchChannel(pl, 4, 1);
  stretchChannel(pl, 4, 3);
  const u8n2 = new Uint8Array(pl.length);
  for (let i = 0; i < pl.length; i++) u8n2[i] = Math.min(255, Math.floor(pl[i] * 255 + 0.5));
  fs.writeFileSync(path.join(ASSETS_DIR, 'n2.bin'), u8n2);
  console.log(`[bake] noise n3(${N3}^3) & n2(${N2}^2) in ${((Date.now() - t0) / 1000).toFixed(2)}s`);
}

// ============================================================================
// 4. TERRAIN: 6-BIOME HEIGHTFIELD, EROSION, RIVERS, LAVA, SHADOW & AO
// ============================================================================
interface TerrainBaked {
  relief: Float32Array;
  wj: Float32Array;
  wd: Float32Array;
  wa: Float32Array;
  ws: Float32Array;
  wv: Float32Array;
  wl: Float32Array;
  lava: Float32Array;
  water: Float32Array;
  shadow: Float32Array;
  ao: Float32Array;
  pathX: Pchip1D;
}

function boxBlur2D(src: Float32Array, nx: number, nz: number, radius: number): Float32Array {
  const tmp = new Float32Array(src.length);
  const dst = new Float32Array(src.length);
  const w = radius * 2 + 1;
  // Horizontal
  for (let iz = 0; iz < nz; iz++) {
    const row = iz * nx;
    for (let ix = 0; ix < nx; ix++) {
      let s = 0;
      for (let d = -radius; d <= radius; d++) {
        s += src[row + clamp(ix + d, 0, nx - 1)];
      }
      tmp[row + ix] = s / w;
    }
  }
  // Vertical
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      let s = 0;
      for (let d = -radius; d <= radius; d++) {
        s += tmp[clamp(iz + d, 0, nz - 1) * nx + ix];
      }
      dst[iz * nx + ix] = s / w;
    }
  }
  return dst;
}

function sampleGrid(arr: Float32Array, x: number, z: number): number {
  const fx = clamp((x - XMIN) / CELL, 0, NX - 1.0001);
  const fz = clamp((z - ZMIN) / CELL, 0, NZ - 1.0001);
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const ux = fx - ix;
  const uz = fz - iz;
  const i00 = iz * NX + ix;
  const h00 = arr[i00];
  const h10 = arr[i00 + 1];
  const h01 = arr[i00 + NX];
  const h11 = arr[i00 + NX + 1];
  return h00 * (1 - ux) * (1 - uz) + h10 * ux * (1 - uz) + h01 * (1 - ux) * uz + h11 * ux * uz;
}

function bakeTerrain(): TerrainBaked {
  const t0 = Date.now();
  const N = NX * NZ;
  const PATH_Z = [
    -4400, -3900, -3400, -2900, -2500, -2200, -1700, -1250, -900, -600, -300,
    100, 400, 800, 1200, 1500, 1800, 2150, 2500, 2900, 3300, 3900, 4400,
  ];
  const PATH_X_RAW: (number | null)[] = [
    0, 0, -50, 40, 90, 140, 60, -120, null, null, null,
    -170, -130, -60, 10, 80, 110, null, null, null, -40, -20, 0,
  ];
  const PATH_X = PATH_Z.map((pz, i) =>
    PATH_X_RAW[i] === null ? (pz > 0 ? riverX(pz) : autumnRiverX(pz)) : (PATH_X_RAW[i] as number),
  );
  const pathX = new Pchip1D(PATH_Z, PATH_X);

  const relief = new Float32Array(N);
  const wj = new Float32Array(N);
  const wd = new Float32Array(N);
  const wa = new Float32Array(N);
  const ws = new Float32Array(N);
  const wv = new Float32Array(N);
  const wl = new Float32Array(N);
  const lava = new Float32Array(N);
  const water = new Float32Array(N);
  const spillArr = new Float32Array(N);

  const STACKS = [
    [-165, -3570, 52, 118], [135, -3650, 40, 84], [-290, -3770, 82, 150],
    [215, -3835, 54, 112], [-118, -3925, 30, 52], [350, -3690, 88, 96],
    [-440, -3600, 96, 126], [150, -4025, 34, 66], [-215, -4065, 44, 78],
    [430, -3905, 68, 100], [-560, -3880, 78, 92], [620, -3760, 90, 110],
  ];
  const PEAKS = [
    [-640, -1900, 420, 520],
    [820, -1650, 360, 480],
    [-480, -2420, 230, 330],
  ];

  const craterR = 105.0;
  const above = (zz: number, border: number, w: number) => smooth(border - w, border + w, zz);

  for (let iz = 0; iz < NZ; iz++) {
    const z = ZMIN + iz * CELL;
    const pxPath = pathX.at(z);
    for (let ix = 0; ix < NX; ix++) {
      const x = XMIN + ix * CELL;
      const k = iz * NX + ix;
      const r = Math.hypot(x / A, z / B);
      const dPath = Math.abs(x - pxPath);

      const nearPath = 0.35 + 0.65 * smooth(60, 700, dPath);
      const warp =
        (620 * fbm(x / 1050 + 3.1, z / 1050, 4) +
          260 * fbm(x / 340, z / 340 + 9.4, 4) +
          70 * fbm(x / 90 + 2, z / 90, 3)) *
        nearPath;
      const zw = z + warp;

      const wall = Math.exp(-(((x - WATERFALL[0]) / 620.0) ** 2));
      const zj =
        zw * (1 - wall) +
        (z +
          22 * fbm(x / 90, z / 90, 3) +
          55 * fbm(x / 260 + 5, 0.3, 3) * smooth(60, 260, Math.abs(x - WATERFALL[0]))) *
          wall;

      let _wj = above(zj, Z_JD, 110 - 92 * wall);
      const aDA = above(zw, Z_DA, 130);
      const aAS = above(zw, Z_AS, 130);
      const aSV = above(zw, Z_SV, 130);
      const aVL = above(zw, Z_VL, 120);
      let _wd = aDA * (1 - _wj);
      let _wa = aAS * (1 - _wj) * (1 - aDA);
      let _ws = aSV * (1 - aAS) * (1 - _wj);
      let _wv = aVL * (1 - aSV) * (1 - _wj);
      let _wl = (1 - aVL) * (1 - _wj);
      const tot = Math.max(1e-6, _wj + _wd + _wa + _ws + _wv + _wl);
      _wj /= tot;
      _wd /= tot;
      _wa /= tot;
      _ws /= tot;
      _wv /= tot;
      _wl /= tot;

      // Per-biome relief
      let hj = 0;
      if (_wj > 0.001) {
        hj =
          55 +
          120 * fbm(x / 620, z / 620, 5) +
          130 * (ridged(x / 540 + 7, z / 540, 5) - 0.35) +
          14 * fbm(x / 90, z / 90, 3);
        hj = Math.max(hj, 6 + 6 * fbm(x / 70, z / 70, 3));
      }

      let hd = 0;
      if (_wd > 0.001) {
        const wx_ = x + 120 * fbm(x / 520, z / 520, 3);
        const wz_ = z + 120 * fbm(x / 520 + 4, z / 520 + 8, 3);
        const duneField = (wl_: number, ang: number, seed: number) => {
          const u =
            (wx_ * Math.cos(ang) + wz_ * Math.sin(ang)) / wl_ +
            1.3 * fbm(x / (wl_ * 1.7) + seed, z / (wl_ * 1.7), 3);
          const f = u - Math.floor(u);
          const crest = 0.74;
          return f < crest ? Math.pow(f / crest, 1.6) : Math.pow((1 - f) / (1 - crest), 1.15);
        };
        const amp = clamp(0.75 + 0.9 * fbm(x / 700 + 11, z / 700, 3), 0.25, 1.4);
        const dunes = 46 * duneField(270, 1.32, 0) * amp + 9 * duneField(78, 1.9, 3) * amp;
        hd = 185 + 28 * fbm(x / 900, z / 900, 3) + dunes;
        const mesaN = fbm(x / 430 + 31, z / 430 + 2, 4);
        const mesa = smooth(0.17, 0.23, mesaN + 0.03 * fbm(x / 60, z / 60, 3)) * smooth(150, 330, dPath);
        const mesaH = 120 + 90 * smooth(0.28, 0.34, mesaN) + 8 * fbm(x / 40, z / 40, 3);
        hd = hd * (1 - mesa) + (185 + mesaH) * mesa;
      }

      let ha = 0;
      if (_wa > 0.001) {
        ha = Math.max(
          9.0,
          62 + 95 * fbm(x / 480 + 1, z / 480 + 3, 5) + 70 * (ridged(x / 700, z / 700 + 11, 4) - 0.35),
        );
      }

      let hs = 0;
      if (_ws > 0.001) {
        const m = ridged(x / 760 + 2.2, z / 760 + 8.8, 5);
        const big = smooth(0.0, 0.55, 0.5 + fbm(x / 1300, z / 1300 + 5, 3));
        hs = 90 + 640 * Math.pow(Math.max(0, m - 0.18), 1.25) * (0.55 + 0.6 * big) + 26 * fbm(x / 130, z / 130, 3);
        for (const [px_, pz_, hh_, rr_] of PEAKS) {
          const d = Math.hypot(x - px_, z - pz_) / rr_;
          if (d < 1) {
            const cone = Math.pow(1 - d, 1.35) * hh_ * (0.75 + 0.5 * ridged(x / 190 + pz_, z / 190, 4));
            hs = Math.max(hs, 70 + cone);
          }
        }
      }

      const dv = Math.hypot(x - VOLCANO[0], z - VOLCANO[1]);
      let cone = 0;
      let hvAll = 0;
      if (_wv > 0.001 || dv < 700) {
        const ang = Math.atan2(z - VOLCANO[1], x - VOLCANO[0]);
        const gully = ridged(ang * 7.0 + 0.6 * fbm(x / 220, z / 220, 3), dv / 900.0, 3);
        cone =
          520 *
          Math.pow(clamp(1 - dv / 700.0, 0, 1), 1.55) *
          (1 - 0.16 * gully * smooth(80, 260, dv));
        if (dv < craterR) cone -= 95 * (1 - (dv / craterR) ** 2);
        cone += 14 * Math.exp(-(((dv - craterR) / 26.0) ** 2)) * (1 + fbm(ang * 9.0, dv / 50, 3));
        const hv = 55 + 30 * fbm(x / 260, z / 260, 4) + 20 * (ridged(x / 150 + 9, z / 150, 4) - 0.4);
        hvAll = hv + cone;
      }

      let hl = 0;
      if (_wl > 0.001) {
        hl = -7.5 + 11 * fbm(x / 230 + 3, z / 230, 4) + 2.2 * fbm(x / 40, z / 40, 3);
        const isl = fbm(x / 330 + 50, z / 330 + 9, 4);
        hl += smooth(0.13, 0.36, isl) * 55 * smooth(70, 210, dPath);
        if (z < -3300) {
          const wx = x + 22 * fbm(x / 60 + 7, z / 60, 3);
          const wz = z + 22 * fbm(x / 60, z / 60 + 31, 3);
          for (const [sx, sz, sr, sh_] of STACKS) {
            const d = Math.hypot(wx - sx, wz - sz);
            if (d < sr * 2.3) {
              hl = Math.max(hl, -1.0 + 4.2 * smooth(sr * 2.3, sr * 1.25, d));
              if (d < sr * 1.12) {
                const top =
                  sh_ *
                  (0.86 + 0.28 * fbm(x / 34 + sx, z / 34, 3)) *
                  Math.pow(smooth(sr * 1.12, sr * 0.66, d), 0.75);
                hl = Math.max(hl, 2.0 + top);
              }
            }
          }
        }
        const reef = Math.exp(-(((r - 0.915) / 0.012) ** 2));
        hl = Math.max(hl, reef * (-1.2 + 4.5 * fbm(x / 55, z / 55, 3)) + (1 - reef) * -60);
      }

      let rel = _wj * hj + _wd * hd + _wa * ha + _ws * hs + _wv * hvAll + _wl * hl;
      if (dv < 700) {
        rel = Math.max(rel, 55 + cone * smooth(700, 480, dv));
      }
      const claim = smooth(640, 430, dv);
      if (claim > 0) {
        _wv = Math.max(_wv, claim);
        const rest = Math.max(1e-6, _wj + _wd + _wa + _ws + _wl);
        const sc = clamp(1 - _wv, 0, 1) / rest;
        _wj *= sc;
        _wd *= sc;
        _wa *= sc;
        _ws *= sc;
        _wl *= sc;
      }

      relief[k] = rel;
      wj[k] = _wj;
      wd[k] = _wd;
      wa[k] = _wa;
      ws[k] = _ws;
      wv[k] = _wv;
      wl[k] = _wl;
    }
  }

  // Fast hydraulic droplet erosion (320,000 droplets scaled for 801x1101 grid -> authentic gullies & sediment!)
  const hh = new Float32Array(N);
  const dep = new Float32Array(N);
  for (let i = 0; i < N; i++) hh[i] = relief[i] / CELL;
  const erng = makeRng(3);
  const DROPS = 320000;
  for (let it = 0; it < DROPS; it++) {
    let px = erng() * (NX - 3) + 1;
    let pz = erng() * (NZ - 3) + 1;
    const idx0 = Math.floor(pz) * NX + Math.floor(px);
    const x0 = XMIN + px * CELL;
    const z0 = ZMIN + pz * CELL;
    const r0 = Math.hypot(x0 / A, z0 / B);
    const emask =
      clamp(wj[idx0] * 0.9 + ws[idx0] + wa[idx0] * 0.55 + wv[idx0] * 0.45 + wd[idx0] * 0.06, 0, 1) *
      smooth(1.02, 0.97, r0);
    if (erng() > emask) continue;

    let dx = 0;
    let dz = 0;
    let vel = 1.0;
    let wat = 1.0;
    let sed = 0.0;
    for (let life = 0; life < 48; life++) {
      const ix = Math.floor(px);
      const iz = Math.floor(pz);
      const fx = px - ix;
      const fz = pz - iz;
      const i00 = iz * NX + ix;
      const h00 = hh[i00];
      const h10 = hh[i00 + 1];
      const h01 = hh[i00 + NX];
      const h11 = hh[i00 + NX + 1];
      const gx = (h10 - h00) * (1 - fz) + (h11 - h01) * fz;
      const gz = (h01 - h00) * (1 - fx) + (h11 - h10) * fx;
      const hold = h00 * (1 - fx) * (1 - fz) + h10 * fx * (1 - fz) + h01 * (1 - fx) * fz + h11 * fx * fz;
      dx = dx * 0.07 - gx * 0.93;
      dz = dz * 0.07 - gz * 0.93;
      const ln = Math.hypot(dx, dz);
      if (ln < 1e-8) break;
      dx /= ln;
      dz /= ln;
      px += dx;
      pz += dz;
      if (px < 1 || px >= NX - 2 || pz < 1 || pz >= NZ - 2) break;
      const jx = Math.floor(px);
      const jz = Math.floor(pz);
      const gx_ = px - jx;
      const gz_ = pz - jz;
      const j00 = jz * NX + jx;
      const hnew =
        hh[j00] * (1 - gx_) * (1 - gz_) +
        hh[j00 + 1] * gx_ * (1 - gz_) +
        hh[j00 + NX] * (1 - gx_) * gz_ +
        hh[j00 + NX + 1] * gx_ * gz_;
      const dh = hnew - hold;
      const cap = Math.max(-dh, 0.05) * vel * wat * 3.2;
      if (sed > cap || dh > 0) {
        const amt = dh > 0 ? Math.min(dh, sed) : (sed - cap) * 0.22;
        sed -= amt;
        hh[i00] += amt * (1 - fx) * (1 - fz);
        hh[i00 + 1] += amt * fx * (1 - fz);
        hh[i00 + NX] += amt * (1 - fx) * fz;
        hh[i00 + NX + 1] += amt * fx * fz;
        dep[i00] += amt;
      } else {
        const amt = Math.min((cap - sed) * 0.32, -dh);
        hh[i00] -= amt * (1 - fx) * (1 - fz);
        hh[i00 + 1] -= amt * fx * (1 - fz);
        hh[i00 + NX] -= amt * (1 - fx) * fz;
        hh[i00 + NX + 1] -= amt * fx * fz;
        sed += amt;
      }
      vel = Math.min(6.0, Math.sqrt(Math.max(vel * vel - dh * 0.8, 0.01)));
      wat *= 0.982;
    }
  }
  for (let i = 0; i < N; i++) relief[i] = hh[i] * CELL;

  // Carve rivers, plunge pool, waterfall lip, oasis stream, autumn lake, flight corridor, arch flat, lava, and rim spill!
  const floorZ = [-4400, -3700, -3300, -2950, -2560, -2300, -2050, -1750, -1400, -1100, -200, 100, 500, 800, 1200, 1480];
  const floorH = [0, 5, 70, 110, 120, 335, 300, 205, 120, 70, 100, 190, 205, 200, 196, 196];
  const interpFloor = (z: number) => {
    if (z <= floorZ[0]) return floorH[0];
    if (z >= floorZ[floorZ.length - 1]) return floorH[floorH.length - 1];
    for (let i = 0; i < floorZ.length - 1; i++) {
      if (z <= floorZ[i + 1]) {
        const u = (z - floorZ[i]) / (floorZ[i + 1] - floorZ[i]);
        return floorH[i] * (1 - u) + floorH[i + 1] * u;
      }
    }
    return 196;
  };

  for (let iz = 0; iz < NZ; iz++) {
    const z = ZMIN + iz * CELL;
    const jRx = riverX(z);
    const aRx = autumnRiverX(z);
    const pxPath = pathX.at(z);
    const fl = interpFloor(z);
    const oasisX = WATERFALL[0] + 45 * Math.sin((z - WATERFALL[1]) / 120.0);

    for (let ix = 0; ix < NX; ix++) {
      const x = XMIN + ix * CELL;
      const idx = iz * NX + ix;
      let rel = relief[idx];
      let wm = 0;
      const dPath = Math.abs(x - pxPath);
      const r = Math.hypot(x / A, z / B);

      const carveRiver = (cx: number, zlo: number, zhi: number, half: number, bank: number, depth: number, fadez: number) => {
        if (z < zlo - fadez || z > zhi + fadez) return;
        const d = Math.abs(x - cx) + 9 * fbm(x / 45, z / 45 + 2, 2);
        const along = smooth(zlo - fadez, zlo + fadez, z) * smooth(zhi + 1, zhi - fadez * 0.25, z);
        const k1 = smooth(half + bank, half, d) * along;
        if (k1 > 0) {
          const shore = Math.min(rel, 2.0 + Math.max(0, d - half) * 0.55);
          rel = rel * (1 - k1) + shore * k1;
        }
        const k2 = smooth(half + 3, half - 14, d) * along;
        if (k2 > 0) {
          rel = rel * (1 - k2) + -depth * k2;
          wm = Math.max(wm, k2);
        }
      };

      carveRiver(jRx, 1850, 4300, 34, 120, 5, 60);
      // Plunge pool
      const pool = Math.hypot(x - WATERFALL[0], (z - (WATERFALL[1] + 105)) * 1.15) + 10 * fbm(x / 40, z / 40, 2);
      const kp = smooth(125, 95, pool);
      if (kp > 0) {
        rel = rel * (1 - kp) + Math.min(rel, -7.0) * kp;
        wm = Math.max(wm, kp);
      }

      // Cliff lip & foot at jungle waterfall
      const lip = smooth(240, 90, Math.abs(x - WATERFALL[0]));
      const cliffz = z - WATERFALL[1];
      const faceLo = smooth(26, 4, cliffz) * smooth(-420, -300, cliffz) * lip;
      if (faceLo > 0) {
        const top = Math.max(rel, 188 + 6 * fbm(x / 50, z / 50, 2));
        rel = rel * (1 - faceLo) + top * faceLo;
      }
      const foot = smooth(12, 40, cliffz) * smooth(300, 140, cliffz) * smooth(170, 90, Math.abs(x - WATERFALL[0]));
      if (foot > 0) {
        rel = rel * (1 - foot) + Math.min(rel, 10 - 15 * smooth(60, 35, Math.abs(x - WATERFALL[0]))) * foot;
      }

      // Oasis stream feeding waterfall
      const od = Math.abs(x - oasisX);
      const oalong = smooth(1380, 1480, z) * smooth(WATERFALL[1] + 3, WATERFALL[1] - 8, z);
      const ko = smooth(70, 20, od) * oalong;
      if (ko > 0) rel = rel * (1 - ko) + Math.min(rel, 182 + Math.max(0, od - 20) * 0.4) * ko;
      const oasis = smooth(24, 15, od) * oalong;
      if (oasis > 0) rel = rel * (1 - oasis) + 181 * oasis;

      // Autumn river & lake
      carveRiver(aRx, -1160, -150, 28, 140, 4, 90);
      const lake = Math.hypot((x + 520) * 0.8, z + 560) + 45 * fbm(x / 160, z / 160 + 3, 3);
      const kl = smooth(300, 210, lake);
      if (kl > 0) {
        rel = rel * (1 - kl) + Math.min(rel, -6.0) * kl;
        wm = Math.max(wm, kl);
      }

      // Flight corridor clearance
      const corr = smooth(-3500, -3200, z) * smooth(1650, 1450, z);
      if (corr > 0) {
        const cap = fl + Math.max(0, dPath - 70) * 0.85 + 6 * fbm(x / 60, z / 60, 2);
        rel = rel * (1 - corr) + Math.min(rel, cap) * corr;
      }
      // Snow pass saddle
      const ridge = smooth(260, 60, Math.abs(z + 2300)) * smooth(900, 200, dPath);
      if (ridge > 0) {
        rel = Math.max(rel, ridge * (296 + 40 * ridged(x / 120, z / 120, 3)) - (1 - ridge) * 100);
      }
      // Flat sand pad under the Sandstone Arch
      const dar = Math.hypot(x - ARCH[0], (z - ARCH[1]) * 1.6);
      const kar = smooth(260, 140, dar);
      if (kar > 0) rel = rel * (1 - kar) + (192 + 4 * fbm(x / 90, z / 90, 2)) * kar;

      // Lava crater & pools
      const dv = Math.hypot(x - VOLCANO[0], z - VOLCANO[1]);
      let lv = smooth(craterR * 0.74, craterR * 0.6, dv);
      const pools = smooth(0.3, 0.4, fbm(x / 150 + 77, z / 150 + 1, 3)) * wv[idx] * smooth(520, 700, dv) * smooth(60, 120, dPath);
      lv = Math.max(lv, pools);
      lava[idx] = lv;

      // Sea level & rim notches where lagoon spills over into space
      const sea = smooth(0.4, -0.6, rel);
      wm = Math.max(wm * smooth(1.0, -0.5, rel), sea, oasis);

      const theta = Math.atan2(z / B, x / A);
      let spill = smooth(0.0, 0.3, fbm(theta * 6.0 + 0.4 * fbm(x / 200, z / 200, 2), 0.37, 3)) * wl[idx];
      spill = Math.max(spill, smooth(130, 60, dPath) * smooth(-3000, -3600, z));
      spillArr[idx] = clamp(spill * smooth(0.9, 0.96, r), 0, 1);
      const rimH = spill > 0.5 ? -1.2 : 5 + 9 * fbm(x / 90, z / 90 + 4, 3);
      const kr = smooth(0.945, 0.985, r);
      if (kr > 0) {
        rel = rel * (1 - kr) + rimH * kr;
        if (kr > 0.5) wm = rel < 0 ? 1.0 : 0.0;
      }

      relief[idx] = rel;
      water[idx] = wm;
    }
  }

  // Trace 8 glowing lava rivers down the volcano slopes
  const craterIdx = Math.floor((VOLCANO[1] - ZMIN) / CELL) * NX + Math.floor((VOLCANO[0] - XMIN) / CELL);
  const craterFloor = relief[craterIdx];
  for (let iz = 0; iz < NZ; iz++) {
    const z = ZMIN + iz * CELL;
    if (Math.abs(z - VOLCANO[1]) > craterR) continue;
    for (let ix = 0; ix < NX; ix++) {
      const x = XMIN + ix * CELL;
      if (Math.hypot(x - VOLCANO[0], z - VOLCANO[1]) < craterR * 0.74) {
        relief[iz * NX + ix] = craterFloor + 6;
      }
    }
  }
  const lrng = makeRng(11);
  const starts = [2.2, 2.95, 4.1, 1.35, 0.35, 5.3, 4.9, 0.95];
  for (let si = 0; si < starts.length; si++) {
    const a0 = starts[si];
    let px = (VOLCANO[0] + Math.cos(a0) * (craterR + 6) - XMIN) / CELL;
    let pz = (VOLCANO[1] + Math.sin(a0) * (craterR + 6) - ZMIN) / CELL;
    let vx = Math.cos(a0);
    let vz = Math.sin(a0);
    for (let step = 0; step < 420; step++) {
      const ix = Math.floor(px);
      const iz = Math.floor(pz);
      if (ix < 2 || ix >= NX - 3 || iz < 2 || iz >= NZ - 3) break;
      const gx = relief[iz * NX + ix + 1] - relief[iz * NX + ix - 1];
      const gz = relief[(iz + 1) * NX + ix] - relief[(iz - 1) * NX + ix];
      const gl = Math.hypot(gx, gz) + 1e-6;
      const wob = 1.25 * fbm(px / 12 + si * 3.1, pz / 12, 2);
      vx = 0.74 * vx - 0.2 * (gx / gl) + 0.16 * Math.cos(a0 + 3.2 * wob) + randn(lrng) * 0.1;
      vz = 0.74 * vz - 0.2 * (gz / gl) + 0.16 * Math.sin(a0 + 3.2 * wob) + randn(lrng) * 0.1;
      const l = Math.hypot(vx, vz) + 1e-6;
      vx /= l;
      vz /= l;
      px += vx;
      pz += vz;
      const wx = px * CELL + XMIN;
      const wz = pz * CELL + ZMIN;
      if (wv[iz * NX + ix] < 0.35 && Math.hypot(wx - VOLCANO[0], wz - VOLCANO[1]) > 450) break;
      const w = Math.min(1.0 + step / 80, 2.4) * (si < 4 ? 1.15 : 0.8);
      const rad = Math.ceil(w * 2);
      for (let dz = -rad; dz <= rad; dz++) {
        const qz = iz + dz;
        if (qz < 0 || qz >= NZ) continue;
        for (let dx = -rad; dx <= rad; dx++) {
          const qx = ix + dx;
          if (qx < 0 || qx >= NX) continue;
          const v = clamp(1.35 - Math.hypot(dx, dz) / w, 0, 1);
          const idx = qz * NX + qx;
          if (v > lava[idx]) lava[idx] = v;
        }
      }
    }
  }
  for (let i = 0; i < N; i++) {
    const iz = Math.floor(i / NX);
    const ix = i - iz * NX;
    const dv = Math.hypot(XMIN + ix * CELL - VOLCANO[0], ZMIN + iz * CELL - VOLCANO[1]);
    relief[i] -= 3.5 * lava[i] * smooth(craterR, craterR * 1.2, dv);
  }

  // Baked Sun Shadow & Horizon Ambient Occlusion
  const H = new Float32Array(N);
  for (let iz = 0; iz < NZ; iz++) {
    const z = ZMIN + iz * CELL;
    for (let ix = 0; ix < NX; ix++) {
      const x = XMIN + ix * CELL;
      const idx = iz * NX + ix;
      H[idx] = dome(x, z) + relief[idx];
    }
  }

  const shadow = new Float32Array(N);
  const ao = new Float32Array(N);
  const hl = Math.hypot(SUN[0], SUN[2]);
  const sdx = SUN[0] / hl;
  const sdz = SUN[2] / hl;
  const sSlope = SUN[1] / hl;

  const aoDirs: [number, number][] = [];
  for (let d = 0; d < 8; d++) {
    const a = d * (Math.PI / 4) + 0.17;
    aoDirs.push([Math.cos(a), Math.sin(a)]);
  }

  for (let iz = 0; iz < NZ; iz++) {
    for (let ix = 0; ix < NX; ix++) {
      const idx = iz * NX + ix;
      const y0 = H[idx] + 3.0;
      let s = 1.0;
      let t = CELL * 1.5;
      for (let k = 0; k < 64; k++) {
        const px = ix + (sdx * t) / CELL;
        const pz = iz + (sdz * t) / CELL;
        if (px < 0 || px >= NX - 1 || pz < 0 || pz >= NZ - 1) break;
        const jx = Math.floor(px);
        const jz = Math.floor(pz);
        const hh_ = H[jz * NX + jx];
        const c = (y0 + sSlope * t - hh_) / (t * 0.045);
        if (c < s) {
          s = c;
          if (s <= 0) {
            s = 0;
            break;
          }
        }
        t += Math.max(CELL, t * 0.08);
        if (t > 2800) break;
      }
      shadow[idx] = s;

      // 8-direction fast horizon AO
      let acc = 0;
      for (let d = 0; d < 8; d++) {
        const [adx, adz] = aoDirs[d];
        let best = 0;
        let at = CELL;
        for (let k = 0; k < 7; k++) {
          const jx = Math.round(ix + (adx * at) / CELL);
          const jz = Math.round(iz + (adz * at) / CELL);
          if (jx < 0 || jx >= NX || jz < 0 || jz >= NZ) break;
          const sl = (H[jz * NX + jx] - y0) / at;
          if (sl > best) best = sl;
          at *= 1.65;
        }
        acc += best / Math.sqrt(1 + best * best);
      }
      ao[idx] = clamp(1 - acc / 8.0, 0, 1);
    }
  }

  const shadowSmooth = boxBlur2D(shadow, NX, NZ, 1);
  const depSmooth = boxBlur2D(dep, NX, NZ, 1);
  let depMax = 1e-6;
  for (let i = 0; i < N; i++) if (depSmooth[i] > depMax) depMax = depSmooth[i];

  // Write terrain binaries
  fs.writeFileSync(path.join(ASSETS_DIR, 'terrain_relief.bin'), Buffer.from(relief.buffer, relief.byteOffset, relief.byteLength));
  const ma = new Uint8Array(N * 4);
  const mb = new Uint8Array(N * 4);
  const lm = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) {
    const o = i * 4;
    ma[o] = Math.round(clamp(wj[i], 0, 1) * 255);
    ma[o + 1] = Math.round(clamp(wd[i], 0, 1) * 255);
    ma[o + 2] = Math.round(clamp(wa[i], 0, 1) * 255);
    ma[o + 3] = Math.round(clamp(ws[i], 0, 1) * 255);

    mb[o] = Math.round(clamp(wv[i], 0, 1) * 255);
    mb[o + 1] = Math.round(clamp(wl[i], 0, 1) * 255);
    mb[o + 2] = Math.round(clamp(lava[i], 0, 1) * 255);
    mb[o + 3] = Math.round(clamp(water[i], 0, 1) * 255);

    lm[o] = Math.round(clamp(shadowSmooth[i], 0, 1) * 255);
    lm[o + 1] = Math.round(clamp(ao[i], 0, 1) * 255);
    lm[o + 2] = Math.round(clamp((depSmooth[i] / depMax) * 2.5, 0, 1) * 255);
    lm[o + 3] = Math.round(clamp(spillArr[i], 0, 1) * 255);
  }
  fs.writeFileSync(path.join(ASSETS_DIR, 'terrain_ma.bin'), ma);
  fs.writeFileSync(path.join(ASSETS_DIR, 'terrain_mb.bin'), mb);
  fs.writeFileSync(path.join(ASSETS_DIR, 'terrain_light.bin'), lm);
  fs.writeFileSync(
    path.join(ASSETS_DIR, 'terrain.json'),
    JSON.stringify({ nx: NX, nz: NZ, xmin: XMIN, zmin: ZMIN, cell: CELL, a: A, b: B, hd: HD, sun: SUN }),
  );
  console.log(`[bake] terrain ${NX}x${NZ} in ${((Date.now() - t0) / 1000).toFixed(2)}s`);
  return { relief, wj, wd, wa, ws, wv, wl, lava, water, shadow: shadowSmooth, ao, pathX };
}

// ============================================================================
// 5. TIMELINE: exact 50-second beats.json (port of tools/timeline.py)
// ============================================================================
function gaussianSmooth1D(arr: number[], sigma: number): number[] {
  const rad = Math.max(1, Math.ceil(sigma * 3));
  const kern: number[] = [];
  let sum = 0;
  for (let i = -rad; i <= rad; i++) {
    const w = Math.exp(-(i * i) / (2 * sigma * sigma));
    kern.push(w);
    sum += w;
  }
  for (let i = 0; i < kern.length; i++) kern[i] /= sum;
  const n = arr.length;
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (let k = -rad; k <= rad; k++) {
      v += arr[clamp(i + k, 0, n - 1)] * kern[k + rad];
    }
    out[i] = v;
  }
  return out;
}

function mat3ToQuat(
  m00: number, m01: number, m02: number,
  m10: number, m11: number, m12: number,
  m20: number, m21: number, m22: number,
): [number, number, number, number] {
  const tr = m00 + m11 + m22;
  let x = 0, y = 0, z = 0, w = 1;
  if (tr > 0) {
    const S = Math.sqrt(tr + 1.0) * 2;
    w = 0.25 * S;
    x = (m21 - m12) / S;
    y = (m02 - m20) / S;
    z = (m10 - m01) / S;
  } else if (m00 > m11 && m00 > m22) {
    const S = Math.sqrt(1.0 + m00 - m11 - m22) * 2;
    w = (m21 - m12) / S;
    x = 0.25 * S;
    y = (m01 + m10) / S;
    z = (m02 + m20) / S;
  } else if (m11 > m22) {
    const S = Math.sqrt(1.0 + m11 - m00 - m22) * 2;
    w = (m02 - m20) / S;
    x = (m01 + m10) / S;
    y = 0.25 * S;
    z = (m12 + m21) / S;
  } else {
    const S = Math.sqrt(1.0 + m22 - m00 - m11) * 2;
    w = (m10 - m01) / S;
    x = (m02 + m20) / S;
    y = (m12 + m21) / S;
    z = 0.25 * S;
  }
  const l = Math.hypot(x, y, z, w) || 1;
  return [x / l, y / l, z / l, w / l];
}

function interpPiecewise(xs: number[], ys: number[], x: number): number {
  if (x <= xs[0]) return ys[0];
  if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
  for (let i = 0; i < xs.length - 1; i++) {
    if (x <= xs[i + 1]) {
      const u = (x - xs[i]) / (xs[i + 1] - xs[i]);
      return ys[i] * (1 - u) + ys[i + 1] * u;
    }
  }
  return ys[ys.length - 1];
}

function bakeTimeline(terr: TerrainBaked): { camPos: [number, number, number][]; times: number[] } {
  const t0 = Date.now();
  const DUR = 50.0;
  const T0 = -3.0;
  const HZ = 60; // Smooth 60Hz baked curve (~3181 samples -> compact ~450KB beats.json!)
  const count = Math.round((DUR - T0) * HZ) + 1;
  const times = Array.from({ length: count }, (_, i) => T0 + i / HZ);

  const Td = {
    DUR, falls: 6.2, arch: 9.35, autumn: 11.6, snow: 15.2, cloud: 18.75,
    volcano: 19.9, erupt: 20.7, lagoon: 23.4, rim: 26.45, eye: 30.1, blink: 30.35,
    reveal: 33.0, pull: 36.0, grip: 36.6, spag0: 40.4, spag1: 45.9, black: 46.25, dawn: 47.75,
  };

  const ground = (x: number, z: number) => dome(x, z) + Math.max(sampleGrid(terr.relief, x, z), 0);
  const gy = (x: number, z: number, agl: number) => ground(x, z) + agl;
  const dy = (x: number, z: number, rel: number) => dome(x, z) + rel;

  const flight: [number, number, 'agl' | 'rel', number][] = [
    [-3.0, 3800, 'agl', 455], [0.0, 3300, 'agl', 352], [1.6, 2985, 'agl', 125], [3.0, 2690, 'agl', 34], [4.4, 2330, 'agl', 26],
    [5.35, 2060, 'agl', 58], [6.2, 1885, 'rel', 168], [6.95, 1680, 'rel', 238], [8.2, 1250, 'agl', 30], [9.35, 800, 'rel', 238],
    [10.3, 480, 'agl', 45], [11.4, 110, 'agl', 62], [12.55, -300, 'agl', 22], [13.9, -735, 'agl', 26], [15.0, -1060, 'agl', 55],
    [16.3, -1420, 'agl', 66], [17.6, -1830, 'agl', 74], [18.9, -2235, 'agl', 50], [19.9, -2500, 'agl', 105], [21.2, -2865, 'rel', 360],
    [22.5, -3200, 'agl', 120], [23.8, -3600, 'agl', 24], [25.2, -3960, 'agl', 15], [26.3, -4205, 'agl', 24],
  ];

  const keys: [number, number, number, number][] = flight.map(([kt, kz, mode, v]) => {
    const kx = terr.pathX.at(kz);
    return [kt, kx, mode === 'agl' ? gy(kx, kz, v) : dy(kx, kz, v), kz];
  });

  const HEAD: [number, number, number] = [0.0, 2250.0, -5500.0];
  const EYE: [number, number, number] = [408.0, 2362.0, -5840.0];
  const CENTER: [number, number, number] = [0.0, 350.0, -1100.0];

  keys.push(
    [27.25, 170.0, -5.0, -4575.0], [28.2, 960.0, 335.0, -5130.0], [29.15, 1330.0, 1760.0, -5660.0], [30.15, 925.0, 2372.0, -5985.0],
    [31.15, 1170.0, 2455.0, -6370.0], [32.4, 3900.0, 3200.0, -6500.0], [33.8, 8900.0, 4700.0, -3200.0], [35.3, 9000.0, 6200.0, 5600.0],
    [37.0, 3500.0, 6300.0, 13600.0], [39.0, 2100.0, 5900.0, 13300.0], [41.0, 1400.0, 5300.0, 12300.0], [43.0, 800.0, 4400.0, 10400.0],
    [44.8, 300.0, 3300.0, 7400.0], [46.3, -100.0, 2200.0, 2600.0], [48.0, -300.0, 1500.0, -1500.0], [50.0, -450.0, 900.0, -5000.0],
  );

  const ktArr = keys.map((k) => k[0]);
  const pxInterp = new Pchip1D(ktArr, keys.map((k) => k[1]));
  const pyInterp = new Pchip1D(ktArr, keys.map((k) => k[2]));
  const pzInterp = new Pchip1D(ktArr, keys.map((k) => k[3]));

  let cx = times.map((t) => pxInterp.at(t));
  let cy = times.map((t) => pyInterp.at(t));
  let cz = times.map((t) => pzInterp.at(t));

  const cxA = gaussianSmooth1D(cx, 0.16 * HZ), cxB = gaussianSmooth1D(cx, 0.55 * HZ);
  const cyA = gaussianSmooth1D(cy, 0.16 * HZ), cyB = gaussianSmooth1D(cy, 0.55 * HZ);
  const czA = gaussianSmooth1D(cz, 0.16 * HZ), czB = gaussianSmooth1D(cz, 0.55 * HZ);

  cx = times.map((t, i) => {
    const w = clamp((t - 26) / 2, 0, 1) * (1 - clamp((t - 29) / 0.8, 0, 1)) * 0.5 + clamp((t - 31.2) / 1.5, 0, 1);
    return cxA[i] * (1 - w) + cxB[i] * w;
  });
  cy = times.map((t, i) => {
    const w = clamp((t - 26) / 2, 0, 1) * (1 - clamp((t - 29) / 0.8, 0, 1)) * 0.5 + clamp((t - 31.2) / 1.5, 0, 1);
    return cyA[i] * (1 - w) + cyB[i] * w;
  });
  cz = times.map((t, i) => {
    const w = clamp((t - 26) / 2, 0, 1) * (1 - clamp((t - 29) / 0.8, 0, 1)) * 0.5 + clamp((t - 31.2) / 1.5, 0, 1);
    return czA[i] * (1 - w) + czB[i] * w;
  });

  // Never clip terrain
  const liftRaw = times.map((t, i) => {
    if (t >= 26.6) return 0;
    const g = ground(cx[i], cz[i]);
    return Math.max(g + 14.0 - cy[i], 0);
  });
  const lift = gaussianSmooth1D(liftRaw, 0.22 * HZ);
  for (let i = 0; i < count; i++) cy[i] += lift[i];

  // Camera forward aim vectors
  const norm3 = (x: number, y: number, z: number): [number, number, number] => {
    const l = Math.hypot(x, y, z) || 1;
    return [x / l, y / l, z / l];
  };

  const fx = new Array<number>(count);
  const fy = new Array<number>(count);
  const fz = new Array<number>(count);
  const speed = new Array<number>(count);

  for (let i = 0; i < count; i++) {
    const i0 = Math.max(0, i - 1);
    const i1 = Math.min(count - 1, i + 1);
    const dt = Math.max(1e-4, times[i1] - times[i0]);
    const vx = (cx[i1] - cx[i0]) / dt;
    const vy = (cy[i1] - cy[i0]) / dt;
    const vz = (cz[i1] - cz[i0]) / dt;
    speed[i] = Math.hypot(vx, vy, vz);
    const j = Math.min(count - 1, i + Math.round(0.85 * HZ));
    const [dx, dy_, dz] = norm3(cx[j] - cx[i] + vx * 0.02, cy[j] - cy[i] + vy * 0.02, cz[j] - cz[i] + vz * 0.02);
    const [flx, fly, flz] = norm3(dx, dy_ * 0.55, dz);
    fx[i] = flx;
    fy[i] = fly;
    fz[i] = flz;
  }

  const aim = (target: [number, number, number] | ((i: number) => [number, number, number]), a: number, b: number, c: number, d: number, weight = 1.0) => {
    for (let i = 0; i < count; i++) {
      const t = times[i];
      const w = smooth(a, b, t) * (1 - smooth(c, d, t)) * weight;
      if (w <= 1e-5) continue;
      const tg = typeof target === 'function' ? target(i) : target;
      const [tx, ty, tz] = norm3(tg[0] - cx[i], tg[1] - cy[i], tg[2] - cz[i]);
      const [nx, ny, nz] = norm3(fx[i] * (1 - w) + tx * w, fy[i] * (1 - w) + ty * w, fz[i] * (1 - w) + tz * w);
      fx[i] = nx;
      fy[i] = ny;
      fz[i] = nz;
    }
  };

  aim([320, 1550, -5300], -3.0, -2.9, 0.4, 2.9, 0.86);
  aim([110, dy(110, 1800, 175), 1800], 3.4, 4.7, 5.7, 6.5, 0.75);
  aim([ARCH[0], dy(ARCH[0], ARCH[1], 232), ARCH[1] - 40], 7.7, 8.5, 9.0, 9.45, 0.9);
  aim([0, 2000, -5400], 10.2, 10.9, 11.2, 12.1, 0.4);
  aim([VOLCANO[0], dy(VOLCANO[0], VOLCANO[1], 400), VOLCANO[1]], 19.2, 20.2, 21.3, 22.6, 0.72);
  aim([40, 250, -4400], 22.6, 23.4, 24.9, 25.9, 0.35);
  aim([0, 1200, -5300], 26.7, 27.6, 28.3, 29.1, 0.85);
  aim([300, 2250, -5650], 28.2, 28.9, 29.0, 29.6, 0.92);
  aim(EYE, 29.0, 29.65, 31.25, 32.3, 1.0);
  aim([0, 880, -2700], 31.4, 32.9, 34.0, 35.2, 1.0);
  aim(CENTER, 33.9, 35.2, 38.0, 41.0, 1.0);

  // Black hole position in deep space
  const cam37: [number, number, number] = [3500, 6300, 13600];
  const f37 = norm3(CENTER[0] - cam37[0], CENTER[1] - cam37[1], CENTER[2] - cam37[2]);
  const r37 = norm3(-f37[2], 0, f37[0]);
  const u37: [number, number, number] = [
    r37[1] * f37[2] - r37[2] * f37[1],
    r37[2] * f37[0] - r37[0] * f37[2],
    r37[0] * f37[1] - r37[1] * f37[0],
  ];
  const d37 = norm3(f37[0] + r37[0] * 0.1 + u37[0] * 0.2, f37[1] + r37[1] * 0.1 + u37[1] * 0.2, f37[2] + r37[2] * 0.1 + u37[2] * 0.2);
  const PBH: [number, number, number] = [cam37[0] + d37[0] * 46000, cam37[1] + d37[1] * 46000, cam37[2] + d37[2] * 46000];

  aim(
    (i) => {
      const toC = norm3(CENTER[0] - cx[i], CENTER[1] - cy[i], CENTER[2] - cz[i]);
      const toB = norm3(PBH[0] - cx[i], PBH[1] - cy[i], PBH[2] - cz[i]);
      const dir = norm3(toC[0] * 0.55 + toB[0] * 0.45, toC[1] * 0.55 + toB[1] * 0.45, toC[2] * 0.55 + toB[2] * 0.45);
      return [cx[i] + dir[0] * 1000, cy[i] + dir[1] * 1000, cz[i] + dir[2] * 1000];
    },
    37.6, 39.8, 41.4, 43.4, 1.0,
  );
  aim(PBH, 41.6, 44.0, 60.0, 61.0, 1.0);

  const fxS = gaussianSmooth1D(fx, 0.17 * HZ);
  const fyS = gaussianSmooth1D(fy, 0.17 * HZ);
  const fzS = gaussianSmooth1D(fz, 0.17 * HZ);

  // Unwrapped yaw & banking roll
  const yaws = new Array<number>(count);
  for (let i = 0; i < count; i++) {
    const [nx, ny, nz] = norm3(fxS[i], fyS[i], fzS[i]);
    fxS[i] = nx;
    fyS[i] = ny;
    fzS[i] = nz;
    let y = Math.atan2(nx, -nz);
    if (i > 0) {
      while (y - yaws[i - 1] > Math.PI) y -= Math.PI * 2;
      while (y - yaws[i - 1] < -Math.PI) y += Math.PI * 2;
    }
    yaws[i] = y;
  }
  const yawRateRaw = yaws.map((_, i) => {
    const i0 = Math.max(0, i - 1);
    const i1 = Math.min(count - 1, i + 1);
    return (yaws[i1] - yaws[i0]) / Math.max(1e-4, times[i1] - times[i0]);
  });
  const yawRate = gaussianSmooth1D(yawRateRaw, 0.3 * HZ);

  const qx: number[] = [];
  const qy: number[] = [];
  const qz: number[] = [];
  const qw: number[] = [];
  let prevQ: [number, number, number, number] | null = null;

  for (let i = 0; i < count; i++) {
    const t = times[i];
    let roll = clamp(yawRate[i] * 0.55, -0.32, 0.32) * (1 - smooth(31.5, 33.0, t));
    roll += (t < 26 ? 0.04 * Math.sin(t * 0.7) * smooth(0.5, 2.0, t) : 0);
    roll += smooth(41.5, 46.4, t) ** 2 * 2.6 - 0.07 * smooth(36, 39, t) * (1 - smooth(41.5, 43, t));

    const f: [number, number, number] = [fxS[i], fyS[i], fzS[i]];
    const r = norm3(-f[2], 0, f[0]);
    const u: [number, number, number] = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    const c = Math.cos(roll);
    const s = Math.sin(roll);
    const r2: [number, number, number] = [r[0] * c + u[0] * s, r[1] * c + u[1] * s, r[2] * c + u[2] * s];
    const u2: [number, number, number] = [u[0] * c - r[0] * s, u[1] * c - r[1] * s, u[2] * c - r[2] * s];
    const q = mat3ToQuat(r2[0], u2[0], -f[0], r2[1], u2[1], -f[1], r2[2], u2[2], -f[2]);
    if (prevQ && q[0] * prevQ[0] + q[1] * prevQ[1] + q[2] * prevQ[2] + q[3] * prevQ[3] < 0) {
      q[0] = -q[0]; q[1] = -q[1]; q[2] = -q[2]; q[3] = -q[3];
    }
    prevQ = q;
    qx.push(+q[0].toFixed(6));
    qy.push(+q[1].toFixed(6));
    qz.push(+q[2].toFixed(6));
    qw.push(+q[3].toFixed(6));
  }

  const fovPchip = new Pchip1D(
    [-3, 0, 2.5, 5, 6.2, 7.2, 9.35, 11, 14, 18.5, 20.5, 23, 25.2, 26.6, 28, 29.4, 30.2, 31.3, 33, 36, 40.5, 43, 45, 46.3, 50],
    [60, 60, 66, 70, 72, 68, 74, 66, 70, 66, 60, 66, 72, 70, 62, 46, 40, 44, 54, 48, 50, 62, 82, 104, 104],
  );
  const bhrPchip = new Pchip1D(
    [-3, 0, 26, 31, 36, 38.5, 41, 43, 44.6, 45.6, 46.3, 50],
    [112, 108, 82, 76, 52, 40, 28, 17, 9.5, 5.0, 2.6, 2.6],
  );

  const rnd = (v: number, d = 3) => Number(v.toFixed(d));
  const fov = times.map((t) => rnd(fovPchip.at(t), 3));
  const bhr = times.map((t) => rnd(bhrPchip.at(t), 3));
  const bhx: number[] = [];
  const bhy: number[] = [];
  const bhz: number[] = [];
  const spag: number[] = [];
  const grip: number[] = [];
  const black: number[] = [];
  const shake: number[] = [];
  const blink: number[] = [];
  const agl: number[] = [];
  const biJ: number[] = [], biD: number[] = [], biA: number[] = [], biS: number[] = [], biV: number[] = [], biL: number[] = [];

  for (let i = 0; i < count; i++) {
    const t = times[i];
    const wf = smooth(30.8, 35.8, t);
    const toB = norm3(PBH[0] - cx[i], PBH[1] - cy[i], PBH[2] - cz[i]);
    const bd = norm3(BH_DIR[0] * (1 - wf) + toB[0] * wf, BH_DIR[1] * (1 - wf) + toB[1] * wf, BH_DIR[2] * (1 - wf) + toB[2] * wf);
    bhx.push(rnd(bd[0], 5));
    bhy.push(rnd(bd[1], 5));
    bhz.push(rnd(bd[2], 5));

    const sp = interpPiecewise([Td.spag0, 41.4, 43.0, 44.6, Td.spag1], [0, 0.07, 0.33, 0.7, 1.0], t);
    const gr = smooth(36.6, 41.5, t);
    const bl = smooth(45.75, Td.black, t) * (1 - smooth(Td.dawn, Td.dawn + 0.05, t));
    const sh =
      (t < 26.3 ? 0.1 * smooth(0, 1, t) : 0) +
      0.25 * Math.exp(-(((t - 6.4) / 0.5) ** 2)) +
      0.2 * Math.exp(-(((t - 9.35) / 0.2) ** 2)) +
      0.55 * Math.exp(-(((t - Td.erupt - 0.25) / 0.55) ** 2)) +
      0.12 * Math.exp(-(((t - 26.5) / 0.4) ** 2)) +
      (t < 46.3 ? 0.14 * gr + 1.1 * smooth(40.5, 45.8, t) : 0);
    const bk = interpPiecewise([Td.blink - 0.05, Td.blink + 0.28, Td.blink + 0.4, Td.blink + 0.85], [0, 1, 1, 0], t);

    spag.push(rnd(sp, 4));
    grip.push(rnd(gr, 4));
    black.push(rnd(bl, 4));
    shake.push(rnd(sh, 4));
    blink.push(rnd(bk, 4));
    agl.push(rnd(cy[i] - ground(cx[i], cz[i]), 1));

    const on = t < 27.0;
    biJ.push(on ? sampleGrid(terr.wj, cx[i], cz[i]) : 0);
    biD.push(on ? sampleGrid(terr.wd, cx[i], cz[i]) : 0);
    biA.push(on ? sampleGrid(terr.wa, cx[i], cz[i]) : 0);
    biS.push(on ? sampleGrid(terr.ws, cx[i], cz[i]) : 0);
    biV.push(on ? sampleGrid(terr.wv, cx[i], cz[i]) : 0);
    biL.push(on ? sampleGrid(terr.wl, cx[i], cz[i]) : 0);
  }

  const out = {
    dur: DUR, fps: 60, n: Math.round(DUR * 60), t0: T0, hz: HZ, T: Td,
    track: {
      camx: cx.map((v) => rnd(v, 2)), camy: cy.map((v) => rnd(v, 2)), camz: cz.map((v) => rnd(v, 2)),
      qx, qy, qz, qw, fov, speed: speed.map((v) => rnd(v, 1)), agl, spag, grip, black, shake, blink, bhr, bhx, bhy, bhz,
      wj: gaussianSmooth1D(biJ, 0.35 * HZ).map((v) => rnd(v, 3)),
      wd: gaussianSmooth1D(biD, 0.35 * HZ).map((v) => rnd(v, 3)),
      wa: gaussianSmooth1D(biA, 0.35 * HZ).map((v) => rnd(v, 3)),
      ws: gaussianSmooth1D(biS, 0.35 * HZ).map((v) => rnd(v, 3)),
      wv: gaussianSmooth1D(biV, 0.35 * HZ).map((v) => rnd(v, 3)),
      wl: gaussianSmooth1D(biL, 0.35 * HZ).map((v) => rnd(v, 3)),
    },
    head: HEAD, eye: EYE, center: CENTER, pbh: PBH, sun: SUN, bh0: BH_DIR,
  };
  fs.writeFileSync(path.join(OUT_ROOT, 'beats.json'), JSON.stringify(out));
  console.log(`[bake] beats.json (${count} samples) in ${((Date.now() - t0) / 1000).toFixed(2)}s`);
  return { camPos: times.map((_, i) => [cx[i], cy[i], cz[i]]), times };
}

// ============================================================================
// 6. SCULPTED TURTLE HEAD & NECK SDF MESH (exact tools/turtle_mesh.py via Surface Nets!)
// ============================================================================
function bakeTurtleHeadMesh(): void {
  const t0 = Date.now();
  const EYE: [number, number, number] = [408.0, 2362.0, -5840.0];
  const EYE_R = 122.0;

  const smin = (a: number, b: number, k: number) => {
    const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
    return b + (a - b) * h - k * h * (1 - h);
  };
  const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);

  const ellipsoid = (x: number, y: number, z: number, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number) => {
    const px = x - cx, py = y - cy, pz = z - cz;
    const k0 = Math.sqrt((px / rx) ** 2 + (py / ry) ** 2 + (pz / rz) ** 2);
    const k1 = Math.sqrt((px / (rx * rx)) ** 2 + (py / (ry * ry)) ** 2 + (pz / (rz * rz)) ** 2);
    return (k0 * (k0 - 1)) / Math.max(k1, 1e-9);
  };

  const capsule = (
    x: number, y: number, z: number,
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    ra: number, rb: number, sx = 1.0,
  ) => {
    const dx = (bx - ax) / sx, dy = by - ay, dz = bz - az;
    const px = (x - ax) / sx, py = y - ay, pz = z - az;
    const t = clamp((px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz), 0, 1);
    return Math.hypot(px - t * dx, py - t * dy, pz - t * dz) - (ra + (rb - ra) * t);
  };

  const NECK_P: [number, number, number][] = [
    [0, -560, -2800], [0, -760, -3500], [0, -880, -4350], [0, -360, -5000],
    [0, 700, -5160], [0, 1650, -5010], [0, 2200, -5120], [0, 2260, -5500],
  ];
  const NECK_R = [760, 700, 520, 495, 478, 455, 425, 400];

  // Sample Catmull-Rom neck spine
  const NP: [number, number, number][] = [];
  const Q: [number, number, number][] = [
    [2 * NECK_P[0][0] - NECK_P[1][0], 2 * NECK_P[0][1] - NECK_P[1][1], 2 * NECK_P[0][2] - NECK_P[1][2]],
    ...NECK_P,
    [2 * NECK_P[7][0] - NECK_P[6][0], 2 * NECK_P[7][1] - NECK_P[6][1], 2 * NECK_P[7][2] - NECK_P[6][2]],
  ];
  const sub = 6;
  for (let i = 1; i < Q.length - 2; i++) {
    const [p0, p1, p2, p3] = [Q[i - 1], Q[i], Q[i + 1], Q[i + 2]];
    for (let k = 0; k < sub; k++) {
      const u = k / sub;
      const evalC = (c: number) =>
        0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * u + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * u * u + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * u * u * u);
      NP.push([evalC(0), evalC(1), evalC(2)]);
    }
  }
  NP.push(NECK_P[NECK_P.length - 1]);
  const NR = NP.map((_, i) => {
    const u = (i / (NP.length - 1)) * (NECK_R.length - 1);
    const i0 = Math.floor(u);
    const i1 = Math.min(NECK_R.length - 1, i0 + 1);
    return NECK_R[i0] * (1 - (u - i0)) + NECK_R[i1] * (u - i0);
  });
  const NS: number[] = [0];
  for (let i = 1; i < NP.length; i++) {
    NS.push(NS[i - 1] + Math.hypot(NP[i][0] - NP[i - 1][0], NP[i][1] - NP[i - 1][1], NP[i][2] - NP[i - 1][2]));
  }
  const totalNS = NS[NS.length - 1];

  const mouthZ = [-6330, -6230, -6080, -5800, -5500, -5320, -5200];
  const mouthY = [1985, 2040, 2028, 2032, 2058, 2105, 2150];

  const sdf = (xIn: number, y: number, z: number): number => {
    const x = Math.abs(xIn);
    let best = 1e9;
    let sAt = 0;
    for (let i = 0; i < NP.length - 1; i++) {
      const a = NP[i], b = NP[i + 1];
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
      const px = x - a[0], py = y - a[1], pz = z - a[2];
      const t = clamp((px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz), 0, 1);
      const dist = Math.hypot(px - t * dx, py - t * dy, pz - t * dz) - (NR[i] + (NR[i + 1] - NR[i]) * t);
      if (dist < best) {
        best = dist;
        sAt = NS[i] + (NS[i + 1] - NS[i]) * t;
      }
    }
    const env = clamp((sAt - 600) / 500, 0, 1) * clamp((totalNS - 250 - sAt) / 500, 0, 1);
    const wob = sAt + 55 * Math.sin(x / 190) + 40 * Math.sin(y / 233 + z / 307);
    const fold = Math.abs(Math.sin(wob / 118));
    const nVal =
      best +
      (14 * (1 - Math.pow(fold, 0.35)) - 4) * env +
      9 * Math.sin(wob / 41 + x / 90) * env * clamp((sAt - totalNS * 0.45) / 600, 0, 1);

    if (z > -4300) return nVal;

    // Head SDF
    let d = ellipsoid(x, y, z, 0, 2300, -5380, 505, 430, 640);
    d = smin(d, capsule(x, y, z, 0, 2290, -5560, 0, 2190, -6080, 400, 190, 1.08), 150);
    d = smin(d, capsule(x, y, z, 0, 2200, -6060, 0, 2140, -6250, 192, 104), 60);
    d = smin(d, capsule(x, y, z, 0, 2150, -6235, 0, 1985, -6335, 100, 22), 40);
    d = smin(d, capsule(x, y, z, 0, 1990, -5200, 0, 1925, -6040, 345, 120, 1.18), 90);
    d = smin(d, ellipsoid(x, y, z, 262, 2095, -5340, 240, 265, 430), 160);
    d = smin(d, capsule(x, y, z, 372, 2518, -5550, 318, 2482, -6010, 82, 70), 120);
    d = smin(d, capsule(x, y, z, 368, 2200, -5640, 325, 2230, -6000, 66, 50), 90);
    d = smin(d, ellipsoid(x, y, z, 362, 2366, -5838, 122, 218, 244), 100);
    const ex = x - EYE[0], ey = y - EYE[1], ez = z - EYE[2];
    const ring = Math.hypot(Math.hypot(ey, ez * 0.88) - 158, ex - 34) - 34;
    d = smin(d, ring, 80);
    let sock = Math.hypot(ex, ey, ez) - (EYE_R + 8);
    sock = Math.min(sock, capsule(x, y, z, EYE[0], EYE[1], EYE[2], EYE[0] + 260, EYE[1], EYE[2] - 10, EYE_R + 4, EYE_R + 26));
    d = smax(d, -sock, 26);
    const nos = Math.hypot(x - 62, y - 2262, z + 6238) - 30;
    d = smax(d, -nos, 18);
    const my = interpPiecewise(mouthZ, mouthY, z);
    const inz = clamp((z + 5200) / -120, 0, 1);
    d += 30 * Math.exp(-(((y - my) / 15) ** 2)) * inz - 9 * Math.exp(-(((y - my - 34) / 22) ** 2)) * inz;
    return smin(nVal, d, 190);
  };

  // Surface Nets iso-surface extraction on half-volume x >= 0, then mirrored cleanly across X=0!
  const H = 26.0;
  const x0 = -H;
  const y0 = -1640.0;
  const z0 = -6440.0;
  const nx = Math.ceil((860 - x0) / H) + 1;
  const ny = Math.ceil((2860 - y0) / H) + 1;
  const nz = Math.ceil((-2740 - z0) / H) + 1;
  const vol = new Float32Array(nx * ny * nz);
  const vIdx = (ix: number, iy: number, iz: number) => (iz * ny + iy) * nx + ix;

  for (let iz = 0; iz < nz; iz++) {
    const z = z0 + iz * H;
    for (let iy = 0; iy < ny; iy++) {
      const y = y0 + iy * H;
      for (let ix = 0; ix < nx; ix++) {
        vol[vIdx(ix, iy, iz)] = sdf(x0 + ix * H, y, z);
      }
    }
  }

  const cellVert = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const cIdx = (ix: number, iy: number, iz: number) => (iz * (ny - 1) + iy) * (nx - 1) + ix;
  const halfVerts: [number, number, number][] = [];

  const EDGES: [number, number][] = [
    [0, 1], [2, 3], [4, 5], [6, 7],
    [0, 2], [1, 3], [4, 6], [5, 7],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  const CORNERS: [number, number, number][] = [
    [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0],
    [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1],
  ];

  const vals = new Float32Array(8);
  for (let iz = 0; iz < nz - 1; iz++) {
    for (let iy = 0; iy < ny - 1; iy++) {
      for (let ix = 0; ix < nx - 1; ix++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const [dx, dy, dz] = CORNERS[c];
          const v = vol[vIdx(ix + dx, iy + dy, iz + dz)];
          vals[c] = v;
          if (v < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;
        let sx = 0, sy = 0, sz = 0, cnt = 0;
        for (const [a, b] of EDGES) {
          if ((vals[a] < 0) !== (vals[b] < 0)) {
            const t = vals[a] / (vals[a] - vals[b]);
            sx += CORNERS[a][0] + t * (CORNERS[b][0] - CORNERS[a][0]);
            sy += CORNERS[a][1] + t * (CORNERS[b][1] - CORNERS[a][1]);
            sz += CORNERS[a][2] + t * (CORNERS[b][2] - CORNERS[a][2]);
            cnt++;
          }
        }
        const px = Math.max(0, x0 + (ix + sx / cnt) * H);
        const py = y0 + (iy + sy / cnt) * H;
        const pz = z0 + (iz + sz / cnt) * H;
        cellVert[cIdx(ix, iy, iz)] = halfVerts.length;
        halfVerts.push([px, py, pz]);
      }
    }
  }

  const halfFaces: [number, number, number][] = [];
  const emitQuad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (!flip) {
      halfFaces.push([a, b, c], [a, c, d]);
    } else {
      halfFaces.push([a, c, b], [a, d, c]);
    }
  };

  for (let iz = 1; iz < nz - 1; iz++) {
    for (let iy = 1; iy < ny - 1; iy++) {
      for (let ix = 1; ix < nx - 1; ix++) {
        const v0 = vol[vIdx(ix, iy, iz)];
        // Edge +X
        if (ix < nx - 1) {
          const vx = vol[vIdx(ix + 1, iy, iz)];
          if ((v0 < 0) !== (vx < 0)) {
            emitQuad(
              cellVert[cIdx(ix, iy - 1, iz - 1)],
              cellVert[cIdx(ix, iy, iz - 1)],
              cellVert[cIdx(ix, iy, iz)],
              cellVert[cIdx(ix, iy - 1, iz)],
              v0 >= 0,
            );
          }
        }
        // Edge +Y
        if (iy < ny - 1) {
          const vy = vol[vIdx(ix, iy + 1, iz)];
          if ((v0 < 0) !== (vy < 0)) {
            emitQuad(
              cellVert[cIdx(ix - 1, iy, iz - 1)],
              cellVert[cIdx(ix - 1, iy, iz)],
              cellVert[cIdx(ix, iy, iz)],
              cellVert[cIdx(ix, iy, iz - 1)],
              v0 >= 0,
            );
          }
        }
        // Edge +Z
        if (iz < nz - 1) {
          const vz = vol[vIdx(ix, iy, iz + 1)];
          if ((v0 < 0) !== (vz < 0)) {
            emitQuad(
              cellVert[cIdx(ix - 1, iy - 1, iz)],
              cellVert[cIdx(ix, iy - 1, iz)],
              cellVert[cIdx(ix, iy, iz)],
              cellVert[cIdx(ix - 1, iy, iz)],
              v0 >= 0,
            );
          }
        }
      }
    }
  }

  // Analytical SDF normals, 3-step AO, and head weight `hw`
  const E = 3.0;
  const nHalf = halfVerts.length;
  const halfNrm: [number, number, number][] = new Array(nHalf);
  const halfAO = new Float32Array(nHalf);
  const halfHW = new Float32Array(nHalf);

  for (let i = 0; i < nHalf; i++) {
    const [x, y, z] = halfVerts[i];
    const gx = sdf(x + E, y, z) - sdf(x - E, y, z);
    const gy = sdf(x, y + E, z) - sdf(x, y - E, z);
    const gz = sdf(x, y, z + E) - sdf(x, y, z - E);
    const gl = Math.hypot(gx, gy, gz) || 1;
    const nx_ = gx / gl, ny_ = gy / gl, nz_ = gz / gl;
    halfNrm[i] = [nx_, ny_, nz_];

    let ao = 1.0;
    for (const [h, w] of [[30, 0.3], [90, 0.34], [240, 0.34]] as const) {
      const d = sdf(x + nx_ * h, y + ny_ * h, z + nz_ * h);
      ao -= w * clamp(1 - d / h, 0, 1);
    }
    halfAO[i] = clamp(ao, 0, 1);
    halfHW[i] = clamp((1.12 - Math.hypot((y - 2260) / 760, (z + 5620) / 900)) / 0.4, 0, 1);
  }

  // Ensure outward triangle winding consistent with SDF normals
  let align = 0;
  for (const [a, b, c] of halfFaces) {
    const va = halfVerts[a], vb = halfVerts[b], vc = halfVerts[c];
    const e1x = vb[0] - va[0], e1y = vb[1] - va[1], e1z = vb[2] - va[2];
    const e2x = vc[0] - va[0], e2y = vc[1] - va[1], e2z = vc[2] - va[2];
    const fnx = e1y * e2z - e1z * e2y;
    const fny = e1z * e2x - e1x * e2z;
    const fnz = e1x * e2y - e1y * e2x;
    if (fnx * halfNrm[a][0] + fny * halfNrm[a][1] + fnz * halfNrm[a][2] > 0) align++;
  }
  if (align < halfFaces.length / 2) {
    for (const f of halfFaces) {
      const tmp = f[1];
      f[1] = f[2];
      f[2] = tmp;
    }
  }

  // Mirror across X=0
  const nv = nHalf * 2;
  const nf = halfFaces.length * 2;
  const vData = new Float32Array(nv * 8);
  for (let i = 0; i < nHalf; i++) {
    const o1 = i * 8;
    vData[o1] = halfVerts[i][0];
    vData[o1 + 1] = halfVerts[i][1];
    vData[o1 + 2] = halfVerts[i][2];
    vData[o1 + 3] = halfNrm[i][0];
    vData[o1 + 4] = halfNrm[i][1];
    vData[o1 + 5] = halfNrm[i][2];
    vData[o1 + 6] = halfAO[i];
    vData[o1 + 7] = halfHW[i];

    const o2 = (nHalf + i) * 8;
    vData[o2] = -halfVerts[i][0];
    vData[o2 + 1] = halfVerts[i][1];
    vData[o2 + 2] = halfVerts[i][2];
    vData[o2 + 3] = -halfNrm[i][0];
    vData[o2 + 4] = halfNrm[i][1];
    vData[o2 + 5] = halfNrm[i][2];
    vData[o2 + 6] = halfAO[i];
    vData[o2 + 7] = halfHW[i];
  }

  const iData = new Uint32Array(nf * 3);
  for (let i = 0; i < halfFaces.length; i++) {
    const [a, b, c] = halfFaces[i];
    iData[i * 3] = a;
    iData[i * 3 + 1] = b;
    iData[i * 3 + 2] = c;
    const j = (halfFaces.length + i) * 3;
    iData[j] = c + nHalf;
    iData[j + 1] = b + nHalf;
    iData[j + 2] = a + nHalf;
  }

  const outBuf = Buffer.concat([
    Buffer.from(vData.buffer, vData.byteOffset, vData.byteLength),
    Buffer.from(iData.buffer, iData.byteOffset, iData.byteLength),
  ]);
  fs.writeFileSync(path.join(ASSETS_DIR, 'turtle.bin'), outBuf);
  fs.writeFileSync(path.join(ASSETS_DIR, 'turtle.json'), JSON.stringify({ nv, nf, eye: EYE, eyeR: EYE_R }));
  console.log(`[bake] turtle.bin (nv=${nv}, nf=${nf}) in ${((Date.now() - t0) / 1000).toFixed(2)}s`);
}

// ============================================================================
// 7. BIOME VEGETATION & ROCK SCATTER (exact 14 species for web/veg.js!)
// ============================================================================
function bakeScatter(terr: TerrainBaked, camPos: [number, number, number][], times: number[]): void {
  const t0 = Date.now();
  const rng = makeRng(5);
  const flightPts = camPos.filter((_, i) => times[i] > -3 && times[i] < 27 && i % 4 === 0);

  const types: Record<string, number[]> = {};
  const pushRec = (name: string, x: number, y: number, z: number, sc: number, tint: number) => {
    if (!types[name]) types[name] = [];
    const sh = sampleGrid(terr.shadow, x, z);
    const ao = sampleGrid(terr.ao, x, z);
    types[name].push(x, y, z, sc, rng() * Math.PI * 2, tint, sh, ao);
  };

  const slopeAt = (x: number, z: number) => {
    const fx = clamp((x - XMIN) / CELL, 1, NX - 2);
    const fz = clamp((z - ZMIN) / CELL, 1, NZ - 2);
    const ix = Math.floor(fx), iz = Math.floor(fz);
    const gx = (terr.relief[iz * NX + ix + 1] - terr.relief[iz * NX + ix - 1]) / (2 * CELL);
    const gz = (terr.relief[(iz + 1) * NX + ix] - terr.relief[(iz - 1) * NX + ix]) / (2 * CELL);
    return Math.hypot(gx, gz);
  };

  const isClear = (x: number, y: number, z: number, height: number, half: number, sc: number) => {
    if (height <= 0) return true;
    for (let i = 0; i < flightPts.length; i++) {
      const [cx, cy, cz] = flightPts[i];
      if (Math.abs(x - cx) < 16 + half * 1.8 && Math.abs(z - cz) < 16 + half * 1.8) {
        if (Math.hypot(x - cx, z - cz) < 12 + half * sc && y + height * sc > cy - 10) return false;
      }
    }
    return true;
  };

  const scatterGrid = (
    spacing: number,
    zlo: number,
    zhi: number,
    xlo: number,
    xhi: number,
    fn: (x: number, z: number) => void,
  ) => {
    let row = 0;
    for (let z0 = zlo; z0 < zhi; z0 += spacing * 0.866, row++) {
      const shift = (row % 2) * spacing * 0.5;
      for (let x0 = xlo; x0 < xhi; x0 += spacing) {
        const x = x0 + shift + (rng() - 0.5) * 0.84 * spacing;
        const z = z0 + (rng() - 0.5) * 0.84 * spacing;
        if (Math.hypot(x / A, z / B) >= 0.972) continue;
        fn(x, z);
      }
    }
  };

  const tryPlant = (name: string, x: number, z: number, sc: number, tint: number, sink: number, h: number, half: number) => {
    const y = dome(x, z) + sampleGrid(terr.relief, x, z) - sink * sc;
    if (!isClear(x, y, z, h, half, sc)) return;
    pushRec(name, x, y, z, sc, clamp(tint, 0, 0.999));
  };

  // 1. Jungle canopy (dense emerald broad_a, broad_b, emergent, palm)
  scatterGrid(18.0, 1300, 4200, -3000, 3000, (x, z) => {
    const wj = sampleGrid(terr.wj, x, z);
    if (wj < 0.25) return;
    const rel = sampleGrid(terr.relief, x, z);
    const wat = sampleGrid(terr.water, x, z);
    const sl = slopeAt(x, z);
    if (rel <= 1.0 || wat >= 0.25 || sl >= 1.7) return;
    if (rng() > wj * wj * (0.96 - 0.45 * smooth(0.9, 1.5, sl))) return;
    const sc = Math.exp(randn(rng) * 0.18) * (1.05 + 0.35 * fbm(x / 260, z / 260, 2));
    const tint = 0.5 + fbm(x / 120 + 9, z / 120, 3) * 1.1 + randn(rng) * 0.12;
    const nearW = Math.abs(x - riverX(z)) < 130;
    const k = rng();
    if (nearW && k < 0.16) tryPlant('palm', x, z, sc, tint, 0.3, 17, 6);
    else if (k > 0.96) tryPlant('emergent', x, z, sc, tint, 1.0, 38, 10);
    else if (rng() < 0.55) tryPlant('broad_a', x, z, sc, tint, 0.8, 22, 7);
    else tryPlant('broad_b', x, z, sc, tint, 0.8, 19, 8);
  });

  // Flowering crowns & riverside ferns
  scatterGrid(56.0, 1700, 4200, -3000, 3000, (x, z) => {
    const wj = sampleGrid(terr.wj, x, z);
    if (wj < 0.4 || sampleGrid(terr.water, x, z) > 0.2 || sampleGrid(terr.relief, x, z) < 1) return;
    if (rng() < wj * 0.4) tryPlant('flower', x, z, 0.9 + rng() * 0.35, rng(), 0.4, 25, 7);
  });
  scatterGrid(12.0, 1750, 3500, -280, 540, (x, z) => {
    if (sampleGrid(terr.wj, x, z) < 0.4 || sampleGrid(terr.water, x, z) > 0.25) return;
    if (Math.abs(x - riverX(z)) < 140 && rng() < 0.45) {
      tryPlant('fern', x, z, 0.8 + rng() * 0.8, rng(), 0.2, 0, 0);
    }
  });

  // Lagoon palms & island jungle
  scatterGrid(18.0, -4200, -3200, -3000, 3000, (x, z) => {
    const wl = sampleGrid(terr.wl, x, z);
    if (wl < 0.3 || sampleGrid(terr.water, x, z) > 0.22) return;
    const rel = sampleGrid(terr.relief, x, z);
    if (rel > 1.6 && rel < 28 && rng() < wl * 0.65) {
      tryPlant('palm', x, z, 0.65 + rng() * 0.45, rng(), 0.3, 17, 6);
    } else if (rel >= 7 && rel < 175 && rng() < wl * 0.85) {
      tryPlant('broad_b', x, z, 0.4 + rng() * 0.35, 0.2 + rng() * 0.55, 0.8, 19, 8);
    }
  });

  // Autumn forest (maple crimson/gold + interspersed conifers)
  scatterGrid(18.0, -1400, 400, -3000, 3000, (x, z) => {
    const wa = sampleGrid(terr.wa, x, z);
    if (wa < 0.25 || sampleGrid(terr.water, x, z) > 0.22 || sampleGrid(terr.relief, x, z) < 1.2) return;
    const dens = smooth(-0.22, 0.12, fbm(x / 210 + 3, z / 210, 3));
    if (rng() > Math.pow(wa, 1.4) * (0.38 + 0.62 * dens)) return;
    const sc = Math.exp(randn(rng) * 0.2 - 0.08);
    const tint = 0.5 + fbm(x / 85 + 19, z / 85, 3) * 1.25 + randn(rng) * 0.13;
    if (fbm(x / 150 + 40, z / 150, 2) > 0.16) tryPlant('pine', x, z, sc * 0.9, tint * 0.35, 0.8, 21, 4);
    else tryPlant('autumn', x, z, sc, tint, 0.6, 17, 6);
  });

  // Snow pines up into the alpine slopes
  scatterGrid(17.5, -2700, -900, -3000, 3000, (x, z) => {
    const ws = sampleGrid(terr.ws, x, z);
    const alt = sampleGrid(terr.relief, x, z);
    if (ws < 0.25 || alt < 2 || alt > 340 || sampleGrid(terr.water, x, z) > 0.2) return;
    const dens = smooth(-0.05, 0.25, fbm(x / 190 + 13, z / 190, 3));
    if (rng() > ws * dens * smooth(330, 210, alt) * 0.92) return;
    tryPlant('snowpine', x, z, Math.exp(randn(rng) * 0.22 - 0.12), rng(), 0.8, 21, 4);
  });

  // Desert cactus, brush, and sandstone boulders
  scatterGrid(46.0, -100, 1750, -3000, 3000, (x, z) => {
    const wd = sampleGrid(terr.wd, x, z);
    if (wd < 0.35 || sampleGrid(terr.relief, x, z) < 5) return;
    if (rng() < wd * 0.36) tryPlant('cactus', x, z, 0.65 + rng() * 0.65, rng(), 0.3, 13, 3);
  });
  scatterGrid(22.0, -100, 1750, -3000, 3000, (x, z) => {
    const wd = sampleGrid(terr.wd, x, z);
    if (wd < 0.35 || sampleGrid(terr.relief, x, z) < 5) return;
    if (rng() < wd * 0.16) tryPlant('shrub', x, z, 0.6 + rng() * 1.0, rng(), 0.25, 0, 0);
  });
  scatterGrid(34.0, -200, 1750, -3000, 3000, (x, z) => {
    const wd = sampleGrid(terr.wd, x, z);
    if (wd < 0.35 || sampleGrid(terr.relief, x, z) < 5) return;
    const sl = slopeAt(x, z);
    if (rng() < wd * (0.04 + 0.28 * smooth(0.22, 0.7, sl))) {
      tryPlant('rock_sand', x, z, 1.2 + Math.pow(rng(), 2) * 4.0, rng(), 0.35, 1.4, 1.4);
    }
  });

  // General boulders & volcanic charred snags
  scatterGrid(30.0, -3500, 4200, -3000, 3000, (x, z) => {
    if (sampleGrid(terr.water, x, z) >= 0.5 || sampleGrid(terr.lava, x, z) >= 0.05) return;
    const wr =
      sampleGrid(terr.ws, x, z) * 0.09 +
      sampleGrid(terr.wv, x, z) * 0.18 +
      sampleGrid(terr.wa, x, z) * 0.06 +
      sampleGrid(terr.wj, x, z) * 0.02;
    if (rng() < wr) tryPlant('rock', x, z, 1.1 + Math.pow(rng(), 2) * 5.0, rng(), 0.35, 1.4, 1.4);
  });
  scatterGrid(34.0, -3500, -2350, -3000, 3000, (x, z) => {
    const wv = sampleGrid(terr.wv, x, z);
    if (wv < 0.35 || sampleGrid(terr.lava, x, z) > 0.08) return;
    if (rng() < wv * 0.25) tryPlant('snag', x, z, 0.65 + rng() * 0.65, rng(), 0.4, 15, 3);
  });

  let off = 0;
  const index: Record<string, { off: number; n: number }> = {};
  const chunks: Buffer[] = [];
  let total = 0;
  for (const [name, arr] of Object.entries(types)) {
    const n = arr.length / 8;
    index[name] = { off, n };
    off += n * 32;
    total += n;
    const f32 = new Float32Array(arr);
    chunks.push(Buffer.from(f32.buffer, f32.byteOffset, f32.byteLength));
  }
  fs.writeFileSync(path.join(ASSETS_DIR, 'scatter.bin'), Buffer.concat(chunks));
  fs.writeFileSync(path.join(ASSETS_DIR, 'scatter.json'), JSON.stringify(index));
  console.log(`[bake] scatter.bin (${total} instances across ${Object.keys(types).length} species) in ${((Date.now() - t0) / 1000).toFixed(2)}s`);
}

// Run full bake
const startAll = Date.now();
bakeNoiseVolumes();
const terr = bakeTerrain();
const { camPos, times } = bakeTimeline(terr);
bakeTurtleHeadMesh();
bakeScatter(terr, camPos, times);
console.log(`[bake] ALL WORLD TURTLE ASSETS COMPLETE in ${((Date.now() - startAll) / 1000).toFixed(2)}s -> ${OUT_ROOT}`);
