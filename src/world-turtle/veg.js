// everything that grows or lies on the shell: instanced, three levels of detail, leaves cut from a painted sheet
import * as THREE from 'three';
import { mat, loadRaw, rng, NOISE } from './lib.js';
import { U, COMMON, SHADOW } from './common.js';
import { TERRAIN_GLSL } from './terrain.js';

// ---------------------------------------------------------------- the sheet of leaves
function paintAtlas() {
  const S = 512, c = document.createElement('canvas');
  c.width = S * 4; c.height = S * 2;
  const g = c.getContext('2d', { willReadFrequently: true });
  const R = rng(7);
  const grey = v => `rgb(${v | 0},${v | 0},${v | 0})`;
  const cell = (i, fn) => { g.save(); g.translate((i % 4) * S, Math.floor(i / 4) * S); g.beginPath(); g.rect(2, 2, S - 4, S - 4); g.clip(); fn(); g.restore(); };
  const leaf = (x, y, a, len, wid, v) => {
    g.save(); g.translate(x, y); g.rotate(a);
    g.fillStyle = grey(v);
    g.beginPath(); g.moveTo(0, 0);
    g.quadraticCurveTo(len * .42, -wid, len, 0); g.quadraticCurveTo(len * .42, wid, 0, 0); g.fill();
    g.fillStyle = grey(v * .78); g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(len * .42, wid, len, 0); g.lineTo(0, 0); g.fill();
    g.strokeStyle = grey(Math.min(255, v * 1.25)); g.lineWidth = Math.max(1, wid * .09); g.beginPath(); g.moveTo(0, 0); g.lineTo(len * .86, 0); g.stroke();
    g.restore();
  };
  const clump = (n, len, wid, rad, lo, hi) => {
    for (let i = 0; i < n; i++) {
      const a = R() * Math.PI * 2, r = Math.pow(R(), .62) * rad;
      const x = S / 2 + Math.cos(a) * r, y = S / 2 + Math.sin(a) * r * .94;
      const dir = a + (R() - .5) * 2.2;
      const l = len * (.65 + R() * .6);
      leaf(x - Math.cos(dir) * l * .5, y - Math.sin(dir) * l * .5, dir, l, wid * (.7 + R() * .6), lo + (hi - lo) * Math.pow(i / n, .8) * (.75 + R() * .25));
    }
  };
  cell(0, () => clump(210, 92, 25, 196, 95, 255));           // broad leaves
  cell(1, () => clump(520, 50, 17, 202, 100, 255));          // small leaves
  cell(2, () => {                                            // palm frond: rib along u
    g.strokeStyle = grey(170); g.lineWidth = 11; g.beginPath(); g.moveTo(0, S / 2); g.lineTo(S - 20, S / 2); g.stroke();
    for (let i = 0; i < 46; i++) {
      const x = 14 + i * 10.4, k = Math.sin(Math.min(1, (i + 4) / 50) * Math.PI);
      const l = 70 + 190 * k;
      for (const side of [-1, 1]) leaf(x, S / 2, side * (1.02 - i / 80) + (R() - .5) * .12, l * (.88 + R() * .24), 12, 150 + R() * 105);
    }
  });
  cell(3, () => {                                            // pine bough: from left edge outward
    g.strokeStyle = grey(70); g.lineWidth = 9; g.beginPath(); g.moveTo(0, S / 2); g.lineTo(S - 40, S / 2); g.stroke();
    for (let i = 0; i < 24; i++) {
      const x = 10 + i * 19.5, span = (1 - i / 28) * 225 + 18;
      for (const side of [-1, 1]) {
        const ex = x + 34 + R() * 22, ey = S / 2 + side * span * (.7 + R() * .3);
        g.strokeStyle = grey(80); g.lineWidth = 4; g.beginPath(); g.moveTo(x, S / 2); g.lineTo(ex, ey); g.stroke();
        for (let j = 0; j < 26; j++) {
          const u = j / 26, px = x + (ex - x) * u, py = S / 2 + (ey - S / 2) * u;
          for (const s2 of [-1, 1]) {
            g.strokeStyle = grey(125 + R() * 130); g.lineWidth = 4.2;
            const a = Math.atan2(ey - S / 2, ex - x) + s2 * (.6 + R() * .45);
            g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(a) * (24 + R() * 16), py + Math.sin(a) * (24 + R() * 16)); g.stroke();
          }
        }
      }
    }
  });
  cell(4, () => {                                            // fern
    g.strokeStyle = grey(150); g.lineWidth = 7; g.beginPath(); g.moveTo(0, S / 2); g.lineTo(S - 24, S / 2); g.stroke();
    for (let i = 0; i < 24; i++) {
      const x = 24 + i * 19.8, span = 215 * Math.sin(Math.min(1, (i + 3) / 28) * Math.PI);
      for (const side of [-1, 1]) {
        const a = side * 1.15;
        for (let j = 0; j < 9; j++) {
          const u = (j + .4) / 9;
          const px = x + Math.cos(a) * span * u, py = S / 2 + Math.sin(a) * span * u;
          for (const s2 of [-1, 1]) leaf(px, py, a + s2 * .8, 26 * (1 - u * .6) + 8, 8, 130 + R() * 120);
        }
      }
    }
  });
  cell(5, () => {                                            // blossom
    for (let i = 0; i < 230; i++) {
      const a = R() * Math.PI * 2, r = Math.pow(R(), .6) * 205;
      const x = S / 2 + Math.cos(a) * r, y = S / 2 + Math.sin(a) * r;
      const v = 150 + R() * 105, s = 15 + R() * 15, t0 = R() * 6;
      for (let p = 0; p < 5; p++) leaf(x, y, t0 + p * 1.2566, s, s * .55, v);
      g.fillStyle = grey(80); g.beginPath(); g.arc(x, y, s * .2, 0, 7); g.fill();
    }
  });
  cell(6, () => {                                            // dry brush
    for (let i = 0; i < 70; i++) {
      let x = S / 2 + (R() - .5) * 90, y = S - 14, a = -Math.PI / 2 + (R() - .5) * 2.1;
      for (let j = 0; j < 7; j++) {
        const nx = x + Math.cos(a) * 52, ny = y + Math.sin(a) * 52;
        g.strokeStyle = grey(110 + R() * 130); g.lineWidth = 8 - j; g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
        if (j > 2) for (let k = 0; k < 3; k++) leaf(nx, ny, R() * 6, 20, 7, 140 + R() * 110);
        x = nx; y = ny; a += (R() - .5) * .75;
      }
    }
  });
  cell(7, () => { g.fillStyle = '#fff'; g.fillRect(0, 0, S, S); });
  const d = g.getImageData(0, 0, c.width, c.height).data;
  const out = new Uint8Array(d.length);
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    const v = a > 40 ? d[i] : 170;            // bleed a mid tone into the clear so mips do not darken
    out[i] = out[i + 1] = out[i + 2] = v; out[i + 3] = a;
  }
  const tx = new THREE.DataTexture(out, c.width, c.height, THREE.RGBAFormat, THREE.UnsignedByteType);
  tx.minFilter = THREE.LinearMipmapLinearFilter; tx.magFilter = THREE.LinearFilter; tx.generateMipmaps = true; tx.anisotropy = 16; tx.needsUpdate = true;
  return tx;
}

// ---------------------------------------------------------------- shapes
class Mesh_ {
  constructor() { this.p = []; this.n = []; this.u = []; this.m = []; this.i = []; }
  vert(p, n, u, v, id, sway, ao, cell) { this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.u.push(u, v); this.m.push(id, sway, ao, cell); return this.p.length / 3 - 1; }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  geometry() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('aM', new THREE.Float32BufferAttribute(this.m, 4));
    g.setIndex(this.i);
    return g;
  }
}
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

function tube(M, pts, radii, sides, id, ao0 = .55, ao1 = .9, sway = 0) {
  const rings = [];
  for (let k = 0; k < pts.length; k++) {
    const dir = V().subVectors(pts[Math.min(k + 1, pts.length - 1)], pts[Math.max(k - 1, 0)]).normalize();
    const side = V().crossVectors(dir, Math.abs(dir.y) > .95 ? V(1, 0, 0) : UP).normalize();
    const fw = V().crossVectors(side, dir).normalize();
    const ring = [];
    for (let s = 0; s <= sides; s++) {
      const a = s / sides * Math.PI * 2;
      const n = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(fw, Math.sin(a));
      const p = pts[k].clone().addScaledVector(n, radii[k]);
      ring.push(M.vert(p, n, s / sides, k / (pts.length - 1), id, sway * k / (pts.length - 1), ao0 + (ao1 - ao0) * k / (pts.length - 1), 7));
    }
    rings.push(ring);
  }
  for (let k = 0; k < rings.length - 1; k++) for (let s = 0; s < sides; s++) M.quad(rings[k][s], rings[k][s + 1], rings[k + 1][s + 1], rings[k + 1][s]);
}

// a crown of leaf cards lit as one soft body
function crown(M, R, center, rad, count, size, cellId, opts = {}) {
  const whole = opts.whole ?? center, wr = opts.wholeR ?? rad;
  for (let k = 0; k < count; k++) {
    // points spread evenly over the shell, some sunk inside
    const y = 1 - (k + .5) / count * (opts.span ?? 1.72);
    const ring = Math.sqrt(Math.max(0, 1 - y * y)), a = k * 2.39996 + R() * .6;
    const depth = .62 + .42 * Math.pow(R(), .5);
    const dir = V(Math.cos(a) * ring, y, Math.sin(a) * ring);
    const p = V(dir.x * rad.x, dir.y * rad.y, dir.z * rad.z).multiplyScalar(depth).add(center);
    const face = dir.clone().add(V(R() - .5, R() - .1, R() - .5).multiplyScalar(1.5)).normalize();
    const right = V().crossVectors(face, Math.abs(face.y) > .9 ? V(1, 0, 0) : UP).normalize();
    const up = V().crossVectors(right, face).normalize();
    const spin = R() * Math.PI * 2, cs = Math.cos(spin), sn = Math.sin(spin);
    const rx = right.clone().multiplyScalar(cs).addScaledVector(up, sn);
    const ry = up.clone().multiplyScalar(cs).addScaledVector(right, -sn);
    const s = size * (.78 + R() * .44);
    const ids = [];
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const q = p.clone().addScaledVector(rx, (u - .5) * s).addScaledVector(ry, (v - .5) * s);
      const rel = q.clone().sub(center); rel.set(rel.x / rad.x, rel.y / rad.y, rel.z / rad.z);
      const tr = q.clone().sub(whole); tr.set(tr.x / wr.x, tr.y / wr.y, tr.z / wr.z);
      const nr = rel.clone().normalize().lerp(tr.clone().normalize(), .4).lerp(face, .18).add(V(0, .1, 0)).normalize();
      const ao = Math.min(1, Math.max(.10, .14 + .50 * Math.min(tr.length(), 1.2) + .30 * tr.y + (opts.whole ? .20 * rel.y : 0)));
      ids.push(M.vert(q, nr, u, v, opts.id ?? 1, .7 + .3 * tr.length(), ao, cellId));
    }
    M.quad(ids[0], ids[1], ids[2], ids[3]);
  }
}

// a bent strip: fronds and boughs
function frond(M, R, root, dir, len, width, droop, rise, segs, cellId, ao, id = 1) {
  const side = V().crossVectors(dir, UP).normalize();
  const rows = [];
  for (let k = 0; k <= segs; k++) {
    const u = k / segs;
    const c = root.clone().addScaledVector(dir, len * u * (1 - .12 * u)).add(V(0, rise * u - droop * u * u, 0));
    const tan = dir.clone().multiplyScalar(len).add(V(0, rise - 2 * droop * u, 0)).normalize();
    const n = V().crossVectors(side, tan).normalize(); if (n.y < 0) n.negate();
    const w = width * .5;
    const a = M.vert(c.clone().addScaledVector(side, -w).add(V(0, -w * .22, 0)), n.clone().addScaledVector(side, -.45).normalize(), u, 0, id, .4 + u, ao + (1 - ao) * u, cellId);
    const m = M.vert(c, n, u, .5, id, .4 + u, ao + (1 - ao) * u, cellId);
    const b = M.vert(c.clone().addScaledVector(side, w).add(V(0, -w * .22, 0)), n.clone().addScaledVector(side, .45).normalize(), u, 1, id, .4 + u, ao + (1 - ao) * u, cellId);
    rows.push([a, m, b]);
  }
  for (let k = 0; k < segs; k++) { M.quad(rows[k][0], rows[k + 1][0], rows[k + 1][1], rows[k][1]); M.quad(rows[k][1], rows[k + 1][1], rows[k + 1][2], rows[k][2]); }
}

// a lumpy solid ball (far trees, rocks)
function blob(M, R, center, rad, detail, rough, id, ao0, ao1) {
  const ico = new THREE.IcosahedronGeometry(1, detail);
  const pos = ico.attributes.position;
  const seen = new Map(), verts = [];
  for (let k = 0; k < pos.count; k++) {
    const d = V(pos.getX(k), pos.getY(k), pos.getZ(k)).normalize();
    const key = `${d.x.toFixed(4)},${d.y.toFixed(4)},${d.z.toFixed(4)}`;
    if (!seen.has(key)) seen.set(key, { d, r: 1 + (R() - .5) * 2 * rough });
    verts.push(seen.get(key));
  }
  for (let k = 0; k < verts.length; k += 3) {
    const tri = [verts[k], verts[k + 1], verts[k + 2]];
    const ps = tri.map(v => V(v.d.x * rad.x, v.d.y * rad.y, v.d.z * rad.z).multiplyScalar(v.r).add(center));
    const fn = V().subVectors(ps[1], ps[0]).cross(V().subVectors(ps[2], ps[0])).normalize();
    const ids = tri.map((v, j) => M.vert(ps[j], v.d.clone().lerp(fn, id === 3 ? .72 : .3).normalize(), 0, 0, id, 0, ao0 + (ao1 - ao0) * (v.d.y * .5 + .5), 7));
    M.i.push(ids[0], ids[1], ids[2]);
  }
  ico.dispose();
}

function cone(M, y0, y1, r, sides, id, ao0, ao1) {
  const tip = [], base = [];
  for (let s = 0; s < sides; s++) {
    const a = s / sides * 6.2832, a2 = (s + 1) / sides * 6.2832;
    const p0 = V(Math.cos(a) * r, y0, Math.sin(a) * r), p1 = V(Math.cos(a2) * r, y0, Math.sin(a2) * r), t = V(0, y1, 0);
    const sl = r / (y1 - y0);
    const n0 = V(Math.cos(a), sl, Math.sin(a)).normalize(), n1 = V(Math.cos(a2), sl, Math.sin(a2)).normalize();
    const i0 = M.vert(p0, n0, 0, 0, id, 0, ao0, 7), i1 = M.vert(p1, n1, 0, 0, id, 0, ao0, 7), i2 = M.vert(t, n0.clone().add(n1).normalize(), 0, 0, id, 0, ao1, 7);
    M.i.push(i0, i2, i1);
  }
}

// one builder per species; lod 0 near, 1 middle, 2 far
function build(name, lod) {
  const M = new Mesh_(), R = rng(name.length * 131 + name.charCodeAt(0) * 7 + lod * 3);
  const broad = (trunkH, c, rad, n, size, cellId, id) => {
    if (lod === 2) { blob(M, R, c, rad.clone().multiplyScalar(1.02), 0, .22, 2, .35, 1); return; }
    tube(M, [V(0, -1.5, 0), V(.3, trunkH * .45, .1), V(-.1, trunkH, .2)], [.75, .5, .3], lod ? 3 : 7, 0, .3, .5);
    if (lod === 0) {
      for (let k = 0; k < 5; k++) {
        const a = k * 1.35 + R(), h = trunkH * (.55 + .09 * k);
        const end = V(Math.cos(a) * rad.x * .62, c.y + (R() - .45) * rad.y * .6, Math.sin(a) * rad.z * .62);
        const mid = V(end.x * .45, (h + end.y) * .5, end.z * .45);
        tube(M, [V(0, h, 0), mid, end], [.28, .17, .07], 4, 0, .35, .6);
      }
    }
    if (lod === 1) blob(M, R, c, rad.clone().multiplyScalar(.5), 0, .2, 2, .16, .5);
    // the crown is several heaps of leaf, not one ball
    const K = lod ? 5 : 8, total = lod ? Math.round(n * .3) : Math.round(n * 1.15);
    for (let k = 0; k < K; k++) {
      const y = k === 0 ? 1 : 1 - (k / (K - 1)) * 1.45;
      const ring = Math.sqrt(Math.max(0, 1 - y * y)), a = k * 2.39996 + R() * .8;
      const out = k === 0 ? .52 : .66 + R() * .16;
      const cc = V(Math.cos(a) * ring * rad.x * out, y * rad.y * out * .9, Math.sin(a) * ring * rad.z * out).add(c);
      const f = .46 + R() * .14;
      crown(M, R, cc, V(rad.x * f, rad.y * f * 1.05, rad.z * f), Math.max(2, Math.round(total / K)), lod ? size * 1.45 : size * .76, cellId, { id, whole: c, wholeR: rad });
    }
  };
  if (name === 'broad_a') broad(13, V(0, 16, 0), V(6.8, 5.8, 6.8), 74, 4.1, 0, 1);
  else if (name === 'broad_b') broad(10, V(0, 12.6, 0), V(8.2, 4.4, 8.2), 76, 4.0, 1, 1);
  else if (name === 'emergent') broad(27, V(0, 30, 0), V(10.5, 6.4, 10.5), 120, 4.9, 0, 1);
  else if (name === 'autumn') broad(8, V(0, 11.2, 0), V(5.4, 6.0, 5.4), 70, 3.4, 1, 1);
  else if (name === 'flower') broad(14, V(0, 17.5, 0), V(7.2, 5.0, 7.2), 78, 3.9, 5, 5);
  else if (name === 'pine' || name === 'snowpine') {
    if (lod === 2) { cone(M, 2.4, 21.5, 3.9, 5, 2, .35, 1); }
    else {
      tube(M, [V(0, -1.5, 0), V(0, 10, 0), V(0, 20.5, 0)], [.5, .3, .04], lod ? 3 : 6, 0, .3, .6);
      const tiers = lod ? 6 : 13, per = lod ? 4 : 6;
      for (let t = 0; t < tiers; t++) {
        const u = t / (tiers - 1), y = 3.6 + u * 15.6, len = (4.6 * (1 - u) + 1.0) * (lod ? 1.05 : 1);
        for (let k = 0; k < per; k++) {
          const a = k / per * 6.2832 + t * 1.7 + R() * .4;
          frond(M, R, V(0, y + R() * .5, 0), V(Math.cos(a), 0, Math.sin(a)), len * (.85 + R() * .3), len * (lod ? 1.25 : .86), len * .55, len * .14, lod ? 1 : 2, 3, .28 + .3 * u);
        }
      }
      cone(M, 17.5, 22, 1.1, lod ? 4 : 6, 2, .6, 1);
    }
  } else if (name === 'palm') {
    const top = V(2.4, 14, .4);
    tube(M, [V(0, -1, 0), V(.4, 4, 0), V(1.2, 9, .2), top], [.48, .33, .27, .22], lod === 0 ? 7 : 3, 0, .6, .9, .6);
    const n = lod === 0 ? 14 : lod === 1 ? 8 : 6;
    for (let k = 0; k < n; k++) {
      const a = k * 2.39996 + R() * .3, up = R();
      frond(M, R, top.clone(), V(Math.cos(a), 0, Math.sin(a)), 6.6 + R() * 1.8, lod === 2 ? 3.2 : 2.7, 3.2 + 3.4 * (1 - up), 1.4 + 3.2 * up, lod === 0 ? 6 : lod === 1 ? 3 : 2, 2, .45);
    }
  } else if (name === 'fern') {
    for (let k = 0; k < (lod ? 5 : 9); k++) {
      const a = k * 2.39996 + R() * .3;
      frond(M, R, V(0, .25, 0), V(Math.cos(a), 0, Math.sin(a)), 2.6 + R(), 1.25, 1.5, 1.9 + R(), lod ? 2 : 4, 4, .35);
    }
  } else if (name === 'cactus') {
    const sd = lod === 0 ? 14 : lod === 1 ? 7 : 4;
    const col = (pts, r) => tube(M, pts, r, sd, 4, .55, 1);
    col([V(0, -1, 0), V(0, 4, 0), V(0, 8.6, 0), V(0, 9.35, 0), V(0, 9.6, 0)], [.66, .62, .56, .34, .04]);
    col([V(0, 3.4, 0), V(1.5, 3.8, 0), V(1.8, 5.2, 0), V(1.8, 7.0, 0), V(1.8, 7.45, 0)], [.34, .38, .38, .3, .03]);
    col([V(0, 4.6, 0), V(-1.3, 4.9, .2), V(-1.55, 6.0, .25), V(-1.55, 7.9, .25), V(-1.55, 8.3, .25)], [.3, .34, .34, .27, .03]);
  } else if (name === 'shrub') {
    const n = lod ? 4 : 9;
    for (let k = 0; k < n; k++) {
      const a = k * 2.39996, d = V(Math.cos(a), 0, Math.sin(a)), r = V().crossVectors(UP, d).normalize();
      const off = d.clone().multiplyScalar(R() * .5);
      const ids = [];
      for (const [u, v] of [[0, 1], [1, 1], [1, 0], [0, 0]]) {
        const p = off.clone().addScaledVector(r, (u - .5) * 2.4).add(V(0, (1 - v) * 1.9, 0)).addScaledVector(d, (1 - v) * .5);
        ids.push(M.vert(p, V(p.x, .8, p.z).normalize(), u, v, 1, (1 - v) * .4, .35 + .65 * (1 - v), 6));
      }
      M.quad(ids[0], ids[1], ids[2], ids[3]);
    }
  } else if (name === 'rock' || name === 'rock_sand') {
    blob(M, R, V(0, .35, 0), V(1.25, .85, 1.0), lod === 0 ? 3 : lod === 1 ? 1 : 0, lod === 0 ? .2 : .26, 3, .3, 1);
  } else if (name === 'snag') {
    const sd = lod === 0 ? 7 : 3;
    tube(M, [V(0, -1.5, 0), V(.25, 4, .1), V(-.2, 8.5, -.1), V(.15, 12.5, .1)], [.6, .42, .28, .04], sd, 6, .6, 1);
    if (lod < 2) for (let k = 0; k < 4; k++) {
      const a = k * 2.1 + R(), h = 4.5 + k * 1.8, l = 2.2 + R() * 1.6;
      tube(M, [V(0, h, 0), V(Math.cos(a) * l * .6, h + 1.1, Math.sin(a) * l * .6), V(Math.cos(a) * l, h + 2.5 + R(), Math.sin(a) * l)], [.18, .11, .02], 3, 6, .6, 1);
    }
  }
  return M.geometry();
}

// ---------------------------------------------------------------- looks
const KIND = { broad_a: 0, broad_b: 0, emergent: 0, autumn: 1, flower: 2, pine: 3, snowpine: 4, palm: 5, fern: 6, cactus: 7, shrub: 8, rock: 9, rock_sand: 10, snag: 11 };

const VS = `
in vec3 position, normal; in vec2 uv; in vec4 aM, aI0, aI1;
uniform float uKind;
${COMMON}
${TERRAIN_GLSL}
out vec3 vW, vN, vL; out vec2 vUv; out vec4 vM, vI, vBio; out float vSpag;
void main(){
  float cs=cos(aI1.x), sn=sin(aI1.x);
  mat3 rot=mat3(cs,0.,-sn, 0.,1.,0., sn,0.,cs);
  vec3 p=rot*position*aI0.w;
  // a squeeze of its own, so no two stand alike
  float j=fract(aI1.x*7.13);
  p.y*=.84+.34*j;
  vec3 n=rot*normal;
  float ph=aI0.x*.031+aI0.z*.047;
  float sw=aM.y*min(aI0.w,1.4);
  float gust=.6+.4*sin(uT*.9+aI0.x*.006+aI0.z*.009);
  p.x+=sin(uT*1.5+ph+p.y*.09)*sw*.28*gust; p.z+=cos(uT*1.15+ph*1.3)*sw*.18*gust;
  if(aM.x==1. || aM.x==5.) p+=n*sin(uT*6.+ph*7.+position.x*3.1+position.z*5.3)*.045*sw;
  vec3 w=aI0.xyz+p;
  vL=position+vec3(j*19.,0.,fract(aI1.x*3.7)*23.);
  vec2 tu=tuv(aI0.xz);
  vec4 ma=textureLod(uMA,tu,2.), mb=textureLod(uMB,tu,2.);
  vBio=vec4(ma.g, ma.a, mb.r, ma.r);
  vM=aM; vI=vec4(aI1.yzw, aI0.w); vUv=uv; vN=n;
  w=spagify(w,vSpag);
  vW=w;
  gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);
}`;

const CUT = `
uniform sampler2D uAtlas;
in vec3 vW, vN, vL; in vec2 vUv; in vec4 vM, vI, vBio; in float vSpag;
float leafLum(){
  float cell=vM.w;
  vec2 auv=(vec2(mod(cell,4.), floor(cell*.25+.01))+clamp(vUv,.006,.994))/vec2(4.,2.);
  vec4 t=texture(uAtlas,auv);
  vec2 dx=dFdx(vUv*512.), dy=dFdy(vUv*512.);
  float mip=max(.5*log2(max(dot(dx,dx),dot(dy,dy))+1e-6),0.);
  if(t.a*(1.+mip*.28)<.46) discard;
  return t.r;
}
`;

const FS = `
${COMMON}
${SHADOW}
${CUT}
uniform float uKind;
layout(location=0) out vec4 O;

vec3 ramp4(float t, vec3 a, vec3 b, vec3 c, vec3 d){
  t=clamp(t,0.,1.)*3.;
  return t<1.?mix(a,b,t):t<2.?mix(b,c,t-1.):mix(c,d,t-2.);
}
void main(){
  int id=int(vM.x+.5), kind=int(uKind+.5);
  float tint=vI.x;
  vec3 Vv=uCam-vW; float dist=length(Vv); Vv/=dist;
  vec3 N=normalize(vN);
  float lum=1.;
  bool card = id==1 || id==5;
  if(card) lum=leafLum();
  vec3 alb; float foliage=0., trans=0., gloss=.02;
  vec3 emit=vec3(0.);

  if(kind==0||kind==5||kind==6){
    alb=ramp4(tint, vec3(.010,.046,.012), vec3(.022,.078,.010), vec3(.062,.125,.012), vec3(.145,.175,.018));
    if(kind==5) alb=mix(vec3(.032,.095,.012), vec3(.13,.17,.022), tint);
    if(kind==6) alb=mix(vec3(.024,.090,.010), vec3(.085,.16,.020), tint);
    foliage=1.; trans=1.; gloss=.05;
  } else if(kind==1){
    alb=ramp4(tint, vec3(.085,.105,.012), vec3(.50,.31,.020), vec3(.46,.115,.006), vec3(.24,.014,.006));
    foliage=1.; trans=1.1;
  } else if(kind==2){
    alb= tint<.4? vec3(.62,.07,.26) : tint<.7? vec3(.68,.19,.012) : vec3(.34,.11,.55);
    foliage=1.; trans=.7;
  } else if(kind==3||kind==4){
    alb=mix(vec3(.006,.030,.018), vec3(.026,.062,.022), tint);
    foliage=1.; trans=.25;
  } else if(kind==7){
    float rib=.5+.5*cos(vUv.x*6.2832*14.);
    alb=mix(vec3(.028,.075,.032), vec3(.10,.17,.065), rib)*(.8+.4*tint);
    alb+=vec3(.18,.15,.07)*smoothstep(.93,1.,rib)*step(.5,fract(vUv.y*70.));
    trans=0.;
  } else if(kind==8){
    alb=mix(vec3(.15,.11,.045), vec3(.075,.095,.030), tint);
    foliage=1.; trans=.6;
  }
  if(card){
    alb*=.48+lum*.86;
    // Soft organic canopy depth without noisy per-pixel normal jitter
    if(dist<750.){
      float softShade=.86+.28*vn3(vL*.42+2.);
      alb*=mix(1., softShade, 1.-smoothstep(400.,750.,dist));
    }
  }

  if(id==0){ // bark
    float st=vn(vec2(vUv.x*22., vUv.y*5.+vL.x));
    alb= kind==5 ? vec3(.16,.115,.07)*(.82+.28*step(.5,fract(vUv.y*24.))) : vec3(.078,.054,.034)*(.76+.48*st);
    foliage=0.; trans=0.; gloss=.01;
  } else if(id==6){ // charred
    float st=vn(vec2(vUv.x*20., vUv.y*14.+vL.x));
    alb=vec3(.012,.010,.008)*(.65+.7*st);
    float crack=smoothstep(.76,.94,vn(vec2(vUv.x*18.+vL.z, vUv.y*42.)))*smoothstep(.45,.0,vUv.y-.1*sin(vL.x));
    emit=vec3(4.2,.75,.06)*crack*(.55+.45*sin(uT*3.+vL.x*9.));
    foliage=0.; trans=0.;
  } else if(id==2){ // far crown: silky soft organic canopy volume
    float softCanopy=vn3(vL*.35+3.);
    N=normalize(N+vec3(0.,.22,0.));
    alb*=.78+.44*softCanopy;
  } else if(id==3){ // sculpted smooth stone & desert boulders
    float f=vn3(vL*1.4), f3_=vn3(vL*.65);
    N=normalize(N+vec3((f-.5)*.16, (f3_-.5)*.12, (f-.5)*.16));
    vec3 grey=mix(vec3(.085,.080,.070), vec3(.18,.16,.13), f);
    vec3 red=mix(vec3(.34,.12,.052), vec3(.58,.31,.14), smoothstep(.28,.72,vn3(vec3(0.,vL.y*4.5,0.)+f*.5)));
    vec3 black=vec3(.020,.017,.015)*(.82+.36*f);
    alb=mix(grey, red, vBio.x);
    alb=mix(alb, black, vBio.z);
    alb=mix(alb, vec3(.026,.064,.012), smoothstep(.45,.75,N.y*.5+f3_*.5)*vBio.w);
    alb=mix(alb, vec3(.78,.84,.92), smoothstep(.48,.74,N.y+(f-.5)*.25)*vBio.y);
    if(kind==10) alb=mix(red, vec3(.72,.42,.18), smoothstep(.68,.95,N.y)*.55);
  }
  // snow lies on the upper side of the high pines
  if(kind==4 && (card||id==2)){
    float s=smoothstep(.12,.62,N.y+(lum-.62)*1.35+(vM.z-.6)*.35);
    alb=mix(alb, vec3(.70,.77,.88), s*.88);
    trans*=1.-s;
  }

  float sh=vI.y;
  if(dist<4200.) sh*=sunShadow(vW+N*(card?.9:.45)+uSun*(card?.8:.2), card?1.6:.8);
  float ao=vM.z*mix(1.,vI.z,.75);
  float ndl=dot(N,uSun);
  float wrap=clamp((ndl+.42*foliage)/(1.+.42*foliage),0.,1.);
  vec3 col=alb*(uSunCol*wrap*sh*mix(1.,.45+.62*ao,foliage) + hemi(N)*ao*mix(1.2,1.85,foliage) + holeLight(N)*ao);
  col+=alb*uSunCol*.045*ao*foliage;
  if(foliage>.5){
    float back=pow(max(dot(-Vv,uSun),0.),3.);
    col+=alb*vec3(1.35,1.5,.55)*uSunCol*back*sh*trans*.95*ao;
    col+=alb*uSunCol*clamp(-ndl,0.,1.)*.12*trans*sh;
  }
  vec3 H=normalize(Vv+uSun);
  col+=uSunCol*pow(max(dot(N,H),0.),36.)*gloss*sh*ao*(1.-foliage*.35);
  // light from the fire below
  if(vBio.z>.2) col+=alb*vec3(1.,.28,.05)*vBio.z*.55*clamp(.6-N.y*.6,0.,1.);
  col+=emit;
  col=fallTint(col,vSpag);
  O=vec4(col,1.);
}`;

const FS_DEPTH = `
${CUT}
layout(location=0) out vec4 O;
void main(){
  int id=int(vM.x+.5);
  if(id==1||id==5) leafLum();
  O=vec4(1.);
}`;

// distances for the changes of detail, and the farthest a thing is drawn at all
const RANGE = {
  broad_a: [210, 760, 1e9], broad_b: [210, 760, 1e9], emergent: [260, 900, 1e9], autumn: [200, 700, 1e9], flower: [220, 800, 1e9],
  pine: [200, 720, 1e9], snowpine: [200, 720, 1e9], palm: [260, 900, 5000], fern: [120, 320, 320], cactus: [260, 900, 4000],
  shrub: [140, 650, 650], rock: [180, 700, 2600], rock_sand: [180, 700, 3200], snag: [200, 700, 2600],
};
const CASTS = { fern: false, shrub: false };

export async function make(ctx) {
  const index = await (await fetch('/world-turtle/assets/scatter.json')).json();
  const raw = new Float32Array(await loadRaw('/world-turtle/assets/scatter.bin'));
  const atlas = paintAtlas();
  const group = new THREE.Group();
  const CELL = 200;
  const species = [];

  for (const [name, { off, n }] of Object.entries(index)) {
    if (!n) continue;
    const src = raw.subarray(off / 4, off / 4 + n * 8);
    // sort into square cells
    const cells = new Map();
    for (let i = 0; i < n; i++) {
      const key = Math.floor(src[i * 8] / CELL) + ',' + Math.floor(src[i * 8 + 2] / CELL);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(i);
    }
    const data = new Float32Array(n * 8);
    const list = [];
    let w = 0;
    for (const ids of cells.values()) {
      const box = new THREE.Box3(), p = new THREE.Vector3();
      const start = w;
      for (const i of ids) { data.set(src.subarray(i * 8, i * 8 + 8), w * 8); w++; box.expandByPoint(p.set(src[i * 8], src[i * 8 + 1], src[i * 8 + 2])); }
      box.min.x -= 24; box.min.z -= 24; box.min.y -= 16; box.max.x += 24; box.max.z += 24; box.max.y += 64;
      list.push({ start, n: ids.length, box });
    }
    const kind = KIND[name];
    const material = mat(VS, FS, U({ uAtlas: { value: atlas }, uKind: { value: kind } }), { side: THREE.DoubleSide });
    const depth = mat(VS, FS_DEPTH, U({ uAtlas: { value: atlas }, uKind: { value: kind } }), { side: THREE.DoubleSide });
    const range = RANGE[name];
    const makeLevel = (geo, material_, shadow) => {
      const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(n * 8), 8);
      buf.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aI0', new THREE.InterleavedBufferAttribute(buf, 4, 0));
      geo.setAttribute('aI1', new THREE.InterleavedBufferAttribute(buf, 4, 4));
      geo.instanceCount = 0;
      const mesh = new THREE.Mesh(geo, material_);
      mesh.frustumCulled = false; mesh.visible = false;
      if (shadow) mesh.userData.shadow = depth;
      group.add(mesh);
      return { mesh, buf, count: 0 };
    };
    const geos = [build(name, 0), build(name, 1), range[2] > range[1] ? build(name, 2) : null];
    const levels = geos.map(g => g ? makeLevel(g, material, false) : null);
    const casts = CASTS[name] !== false;
    const shadow = casts ? [makeLevel(build(name, 0), depth, true), makeLevel(build(name, 1), depth, true)] : [];
    species.push({ name, data, list, range, levels, shadow });
  }

  const frustum = new THREE.Frustum(), pm = new THREE.Matrix4(), sph = new THREE.Vector3();
  const put = (lv, data, start, count) => { lv.buf.array.set(data.subarray(start * 8, (start + count) * 8), lv.count * 8); lv.count += count; };
  const flush = lv => {
    lv.mesh.geometry.instanceCount = lv.count; lv.mesh.visible = lv.count > 0;
    lv.buf.clearUpdateRanges(); lv.buf.addUpdateRange(0, Math.max(8, lv.count * 8)); lv.buf.needsUpdate = true;
  };
  let lastKey = '';

  function fillMain(t, s, camera) {
    pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(pm, THREE.WebGLCoordinateSystem, true);
    const cp = camera.position, falling = s.spag > 0;
    for (const sp of species) {
      const { data, range } = sp;
      const [L0, L1, L2] = sp.levels;
      L0.count = 0; L1.count = 0; if (L2) L2.count = 0;
      const far2 = range[2];
      for (const c of sp.list) {
        if (!falling && !frustum.intersectsBox(c.box)) continue;
        const dmin = c.box.distanceToPoint(cp);
        if (dmin > far2) continue;
        if (dmin > range[1]) { if (L2) put(L2, data, c.start, c.n); continue; }
        const bx = c.box;
        const dx = Math.max(Math.abs(cp.x - bx.min.x), Math.abs(cp.x - bx.max.x));
        const dy = Math.max(Math.abs(cp.y - bx.min.y), Math.abs(cp.y - bx.max.y));
        const dz = Math.max(Math.abs(cp.z - bx.min.z), Math.abs(cp.z - bx.max.z));
        if (dmin > range[0] && Math.hypot(dx, dy, dz) < range[1]) { put(L1, data, c.start, c.n); continue; }
        for (let i = c.start; i < c.start + c.n; i++) {
          const d = Math.hypot(data[i * 8] - cp.x, data[i * 8 + 1] + 10 - cp.y, data[i * 8 + 2] - cp.z);
          const lv = d < range[0] ? L0 : d < range[1] ? L1 : d < far2 ? L2 : null;
          if (lv) put(lv, data, i, 1);
        }
      }
      flush(L0); flush(L1); if (L2) flush(L2);
    }
  }

  function fillShadow(camera, shadowCam) {
    pm.multiplyMatrices(shadowCam.projectionMatrix, shadowCam.matrixWorldInverse);
    frustum.setFromProjectionMatrix(pm, THREE.WebGLCoordinateSystem, true);
    const near = shadowCam.right < 500, cp = camera.position;
    for (const sp of species) {
      if (!sp.shadow.length) continue;
      const [S0, S1] = sp.shadow;
      S0.count = 0; S1.count = 0;
      for (const c of sp.list) {
        if (!frustum.intersectsBox(c.box)) continue;
        if (near && c.box.distanceToPoint(cp) < 170) {
          for (let i = c.start; i < c.start + c.n; i++) {
            const d = Math.hypot(sp.data[i * 8] - cp.x, sp.data[i * 8 + 2] - cp.z);
            put(d < 170 ? S0 : S1, sp.data, i, 1);
          }
        } else put(S1, sp.data, c.start, c.n);
      }
      flush(S0); flush(S1);
    }
  }

  return {
    solid: group,
    update(t, s, camera, shadowCam) {
      if (shadowCam) {
        fillShadow(camera, shadowCam);
        lastKey = '';
        return;
      }
      for (const sp of species) for (const lv of sp.shadow) lv.mesh.visible = false;
      // include camera pose so pausing or switching presets / orbit never leaves trees culled
      const cp = camera.position, cq = camera.quaternion;
      const key = `${Math.round(t * 60)}|${Math.round(cp.x)},${Math.round(cp.y)},${Math.round(cp.z)}|${Math.round(cq.x * 100)},${Math.round(cq.y * 100)},${Math.round(cq.z * 100)},${Math.round(cq.w * 100)}`;
      if (key !== lastKey) { fillMain(t, s, camera); lastKey = key; }
    },
  };
}
