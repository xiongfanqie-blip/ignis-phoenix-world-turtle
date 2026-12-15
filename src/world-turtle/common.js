// what every material in the world shares: the light, the dome, the fall into the hole, shadows
import * as THREE from 'three';
import { NOISE } from './lib.js';

const v3 = (x = 0, y = 0, z = 0) => ({ value: new THREE.Vector3(x, y, z) });
const f1 = (x = 0) => ({ value: x });

export const G = {
  uT: f1(), uSpag: f1(), uGrip: f1(), uBlink: f1(), uBHR: f1(100), uLens: f1(1),
  uCam: v3(), uSun: v3(-.8, .4, -.3), uPBH: v3(0, 0, -40000), uCenter: v3(0, 350, -1100), uBHDir: v3(0, .3, -1), uBHN: v3(0, 1, 0), uBHX: v3(1, 0, 0),
  uSunCol: v3(7.2, 5.1, 3.25), uSkyCol: v3(.30, .45, .80), uGndCol: v3(.20, .15, .11), uBHCol: v3(.0, .0, .0),
  uN2: { value: null }, uN3: { value: null },
  uRelief: { value: null }, uMA: { value: null }, uMB: { value: null }, uLM: { value: null },
  uShadowA: { value: null }, uShadowB: { value: null }, uShadowMA: { value: new THREE.Matrix4() }, uShadowMB: { value: new THREE.Matrix4() },
  uSkyTex: { value: null },
};

export const pick = (...names) => { const o = {}; for (const n of names) { if (!G[n]) throw new Error('no uniform ' + n); o[n] = G[n]; } return o; };
/** every shared uniform, plus extras */
export const U = (extra = {}) => Object.assign({}, G, extra);

export const COMMON = `
uniform float uT, uSpag, uGrip, uBlink, uBHR, uLens;
uniform vec3 uCam, uSun, uPBH, uCenter, uBHDir, uBHN, uBHX, uSunCol, uSkyCol, uGndCol, uBHCol;
uniform sampler2D uN2;
uniform highp sampler3D uN3;
${NOISE}
const float DA=3000., DB=4200., DH=950.;
float domeY(vec2 p){ vec2 q=p/vec2(DA,DB); float r2=dot(q,q); float r=sqrt(r2); return r<1.? DH*(1.-r2)*(1.+.35*r2) : -2.7*DH*(r-1.); }
vec2 domeGrad(vec2 p){ vec2 q=p/vec2(DA,DB); float r2=dot(q,q); float r=sqrt(r2);
  if(r<1.) return DH*(-.65-1.4*r2)*2.*q/vec2(DA,DB);
  return -2.7*DH*q/(r*vec2(DA,DB)); }
float altOf(vec3 p){ return p.y-domeY(p.xz); }

// the fall: whatever is nearer the hole goes first, drawn out and wound round the line to it
vec3 spagify(vec3 w, out float prog){
  prog=0.;
  if(uSpag<=0.) return w;
  vec3 a=uPBH-uCenter; float L=length(a); a/=L;
  vec3 q=w-uCenter; float u=dot(q,a); vec3 perp=q-a*u;
  float n=textureLod(uN2, w.xz/7400.+vec2(w.y/11000.), 3.).g-.5;
  float n2=textureLod(uN2, w.zx/3600.+vec2(w.y/6800.), 3.).r-.5;
  float p=clamp(uSpag*2.15-(6200.-u)/9800.+(n*.34+n2*.07)*uSpag, 0., 1.);
  float pe=p*p*(1.7-.7*p);
  float u2=mix(u, L, pow(pe,1.15));
  vec3 e1=normalize(cross(a, vec3(0,1,0))), e2=cross(e1,a);
  vec2 pc=vec2(dot(perp,e1), dot(perp,e2));
  float ang=4.2*pe*pe+(n*1.5+n2*.35)*p;
  float c=cos(ang), s=sin(ang); pc=mat2(c,-s,s,c)*pc;
  pc*=pow(max(1.-pe,0.),1.35)*(1.+.30*n2*p*(1.-p)*4.);
  prog=p;
  return uCenter+a*u2+e1*pc.x+e2*pc.y;
}
// colour of something on its way in: heated, reddened, gone
vec3 fallTint(vec3 c, float p){
  if(p<=0.) return c;
  float heat=smoothstep(.12,.6,p)*(1.-smoothstep(.86,1.,p));
  c*=mix(vec3(1.),vec3(.86,.40,.17),smoothstep(.05,.62,p));
  c+=vec3(1.5,.34,.045)*heat*heat*(.30+min(dot(c,vec3(.45)),.45));
  return c*(1.-smoothstep(.80,1.,p));
}

vec3 hemi(vec3 n){ return mix(uGndCol, uSkyCol, n.y*.5+.5); }
vec3 holeLight(vec3 n){ return uBHCol*pow(max(dot(n,uBHDir)*.62+.38,0.),2.); }

// the sky as water and wet things see it
vec3 skySoft(vec3 d){
  float up=clamp(d.y,0.,1.);
  float s=max(dot(d,uSun),0.);
  vec3 hor=mix(vec3(.30,.42,.66), vec3(1.15,.66,.32), pow(max(dot(normalize(vec3(d.x,0.,d.z)),normalize(vec3(uSun.x,0.,uSun.z))),0.),2.));
  vec3 col=mix(hor, vec3(.030,.055,.16), pow(up,.42));
  col+=vec3(1.,.62,.3)*pow(s,24.)*1.2;
  float b=max(dot(d,uBHDir),0.);
  float ang=acos(clamp(b,-1.,1.));
  float rr=asin(clamp(2.6/uBHR,0.,.95));
  col+=vec3(2.2,1.1,.45)*exp(-pow((ang-rr*1.35)/(rr*.55+.004),2.))*1.4;
  col+=vec3(1.,.5,.2)*pow(b,180.)*.5;
  return col;
}
`;

export const SHADOW = `
uniform sampler2D uShadowA, uShadowB;
uniform mat4 uShadowMA, uShadowMB;
float shTap(sampler2D m, vec3 p, float bias, float rad){
  vec2 tx=1./vec2(textureSize(m,0));
  float s=0.;
  float r=rad*.78;
  vec2 k[8]=vec2[8](
    vec2(.22,.12), vec2(-.58,.24), vec2(.52,-.48), vec2(-.18,-.76),
    vec2(.78,.42), vec2(-.44,.82), vec2(-.82,-.28), vec2(.16,.84)
  );
  for(int i=0;i<8;i++){ float d=textureLod(m, p.xy+k[i]*tx*r, 0.).r; s+=step(d-bias, p.z); }
  return s/8.;
}
// reversed depth: a nearer occluder holds a larger value
float sunShadow(vec3 w, float bias){
  vec4 a=uShadowMA*vec4(w,1.); vec3 pa=vec3(a.xy*.5+.5, a.z);
  if(all(greaterThan(pa.xy,vec2(.002))) && all(lessThan(pa.xy,vec2(.998))) && pa.z>0. && pa.z<1.){
    float s=shTap(uShadowA, pa, bias*.0007, 2.2);
    float edge=smoothstep(.40,.498,max(abs(pa.x-.5),abs(pa.y-.5)));
    if(edge<=0.) return s;
    vec4 b=uShadowMB*vec4(w,1.); vec3 pb=vec3(b.xy*.5+.5,b.z);
    return mix(s, shTap(uShadowB,pb,bias*.0012,1.6), edge);
  }
  vec4 b=uShadowMB*vec4(w,1.); vec3 pb=vec3(b.xy*.5+.5,b.z);
  if(all(greaterThan(pb.xy,vec2(.002))) && all(lessThan(pb.xy,vec2(.998))) && pb.z>0. && pb.z<1.) return shTap(uShadowB,pb,bias*.0012,1.6);
  return 1.;
}
`;
