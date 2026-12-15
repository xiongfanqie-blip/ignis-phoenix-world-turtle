// the film's only clock, read from beats.json
import * as THREE from 'three';

export async function makeClock() {
  const B = await (await fetch('/world-turtle/beats.json')).json();
  const K = B.track, hz = B.hz, t0 = B.t0;
  const names = Object.keys(K);
  const n = K.camx.length;

  function at(t) {
    const u = Math.min(Math.max((t - t0) * hz, 0), n - 1.001);
    const i = Math.floor(u), f = u - i;
    const s = {};
    for (const k of names) s[k] = K[k][i] + (K[k][i + 1] - K[k][i]) * f;
    s.camP = new THREE.Vector3(s.camx, s.camy, s.camz);
    s.camQ = new THREE.Quaternion(s.qx, s.qy, s.qz, s.qw).normalize();
    s.bh = new THREE.Vector3(s.bhx, s.bhy, s.bhz).normalize();
    return s;
  }
  return { B, at };
}
