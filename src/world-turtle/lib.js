// shared helpers: asset loading, render targets, full-screen passes, raw materials, noise
import * as THREE from 'three';

export async function loadRaw(url) { return (await fetch(url)).arrayBuffer(); }

export function rt(w, h, o = {}) {
  const t = new THREE.WebGLRenderTarget(w, h, {
    type: o.type ?? THREE.HalfFloatType, format: THREE.RGBAFormat, count: o.count ?? 1,
    minFilter: o.min ?? THREE.LinearFilter, magFilter: o.mag ?? THREE.LinearFilter,
    depthBuffer: !!o.depth, stencilBuffer: false, samples: o.samples ?? 0,
  });
  for (const tx of t.textures) {
    tx.generateMipmaps = false;
    tx.wrapS = tx.wrapT = THREE.ClampToEdgeWrapping;
    tx.minFilter = o.min ?? THREE.LinearFilter;
    tx.magFilter = o.mag ?? THREE.LinearFilter;
  }
  if (o.depthTex) {
    t.depthTexture = new THREE.DepthTexture(w, h, THREE.FloatType);
    t.depthTexture.minFilter = t.depthTexture.magFilter = THREE.NearestFilter;
  }
  return t;
}

export const PRE = `precision highp float; precision highp int; precision highp sampler3D; precision highp sampler2D;
#define PI 3.14159265359
#define TAU 6.28318530718
`;

const tri = new THREE.BufferGeometry();
tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
const triCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

export class Pass {
  constructor(frag, uniforms = {}, opts = {}) {
    this.uniforms = uniforms;
    this.mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms,
      vertexShader: `in vec3 position; out vec2 vUv; void main(){ vUv=position.xy*0.5+0.5; gl_Position=vec4(position.xy,0.,1.); }`,
      fragmentShader: PRE + frag, depthTest: false, depthWrite: false, ...opts,
    });
    this.scene = new THREE.Scene();
    const m = new THREE.Mesh(tri, this.mat); m.frustumCulled = false; this.scene.add(m);
  }
  render(r, target) { r.setRenderTarget(target); r.render(this.scene, triCam); }
}

/** shader material in GLSL3 with three's matrices */
export function mat(vert, frag, uniforms, opts = {}) {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms,
    vertexShader: PRE + `uniform mat4 modelMatrix, modelViewMatrix, viewMatrix, projectionMatrix; uniform mat3 normalMatrix; uniform vec3 cameraPosition;\n` + vert,
    fragmentShader: PRE + `uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition;\n` + frag,
    ...opts,
  });
}

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const smooth = (a, b, x) => { const u = clamp((x - a) / (b - a)); return u * u * (3 - 2 * u); };
export const lerp = (a, b, k) => a + (b - a) * k;
export function rng(seed) { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

export const NOISE = `
float hash11(float p){ p=fract(p*.1031); p*=p+33.33; p*=p+p; return fract(p); }
float hash12(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float hash13(vec3 p3){ p3=fract(p3*.1031); p3+=dot(p3,p3.zyx+31.32); return fract((p3.x+p3.y)*p3.z); }
vec2 hash22(vec2 p){ vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); p3+=dot(p3,p3.yzx+33.33); return fract((p3.xx+p3.yz)*p3.zy); }
vec3 hash33(vec3 p3){ p3=fract(p3*vec3(.1031,.1030,.0973)); p3+=dot(p3,p3.yxz+33.33); return fract((p3.xxy+p3.yxx)*p3.zyx); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash12(i),hash12(i+vec2(1,0)),f.x),mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),f.x),f.y); }
float vn3(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(hash13(i),hash13(i+vec3(1,0,0)),f.x),mix(hash13(i+vec3(0,1,0)),hash13(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash13(i+vec3(0,0,1)),hash13(i+vec3(1,0,1)),f.x),mix(hash13(i+vec3(0,1,1)),hash13(i+vec3(1,1,1)),f.x),f.y),f.z); }
// cells: returns (distance to nearest, distance to the border, random id)
vec3 voro(vec2 p){ vec2 n=floor(p), f=fract(p), mg, mr; float md=8.;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j), o=hash22(n+g)*.8+.1, r=g+o-f; float d=dot(r,r); if(d<md){md=d;mr=r;mg=g;} }
  float me=8.;
  for(int j=-2;j<=2;j++) for(int i=-2;i<=2;i++){ vec2 g=mg+vec2(i,j), o=hash22(n+g)*.8+.1, r=g+o-f; if(dot(mr-r,mr-r)>.00001) me=min(me,dot(.5*(mr+r),normalize(r-mr))); }
  return vec3(sqrt(md), me, hash12(n+mg+17.3)); }
`;
