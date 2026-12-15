// everything small that moves: birds, snow, leaves, blown sand, pollen, spray, the mountain's fire,
// the northern light over the snow, and what is torn from her shell on the way in
import * as THREE from 'three';
import { mat, rng, smooth } from './lib.js';
import { G, U, COMMON } from './common.js';
import { TERRAIN_GLSL } from './terrain.js';

const dome = (x, z) => { const r2 = (x / 3000) ** 2 + (z / 4200) ** 2; return r2 < 1 ? 950 * (1 - r2) * (1 + .35 * r2) : -2.7 * 950 * (Math.sqrt(r2) - 1); };

// ================================================================ particles, drawn as streaks over the shutter
const PVS = `
in vec3 position;      // x across -1..1, y along 0 or 1
in vec4 aSeed;
${COMMON}
${TERRAIN_GLSL}
uniform vec3 uCamVel, uFwd;
uniform vec2 uRes;
uniform float uK, uTrail;
out vec2 vL; out float vLen, vRad; out vec4 vCol; out vec2 vSeed;
void emit(vec3 P, vec3 vel, float r, vec4 col, float shutter){
  vec3 Q=P-(vel-uCamVel*uTrail)*shutter;
  vec4 a=viewMatrix*vec4(P,1.), b=viewMatrix*vec4(Q,1.);
  if(a.z>-2.5 || b.z>-2.5 || col.a<=.002){ gl_Position=vec4(2.,2.,2.,1.); return; }
  vec4 pa=projectionMatrix*a, pb=projectionMatrix*b;
  vec2 sa=pa.xy/pa.w*.5*uRes, sb=pb.xy/pb.w*.5*uRes;
  float rpx=r*projectionMatrix[1][1]*.5*uRes.y/(-a.z);
  float rr=clamp(rpx,.8,420.);
  col.a*=min(1.,rpx/rr);
  vec2 d=sb-sa; float L0=length(d); vec2 dir=L0>.5? d/L0 : vec2(1.,0.);
  float L=min(L0,260.);
  col.a*=(2.*rr+3.)/(2.*rr+3.+L*.55);
  float along=position.y>.5? L+rr : -rr;
  vec2 s=sa+dir*along+vec2(-dir.y,dir.x)*position.x*rr;
  float w=position.y>.5? pb.w : pa.w, z=position.y>.5? pb.z/pb.w : pa.z/pa.w;
  gl_Position=vec4(s/(.5*uRes)*w, z*w, w);
  vL=vec2(along, position.x*rr); vLen=L; vRad=rr; vCol=col; vSeed=aSeed.xy;
}
// a box of things that travels with the eye and never runs out
vec3 around(vec3 p, vec3 box, float lead, out float edge){
  vec3 c=uCam+uFwd*lead;
  vec3 rel=mod(p-c, box)-box*.5;
  vec3 k=abs(rel)/box;
  edge=smoothstep(.5,.36,max(k.x,max(k.y,k.z)));
  return c+rel;
}
float groundY(vec2 xz){ return domeY(xz)+max(reliefAt(xz),0.); }
`;

const PFS = `
uniform sampler2D uDepth, uN2;
uniform float uAdd, uSoft, uPuff, uT;
in vec2 vL; in float vLen, vRad; in vec4 vCol; in vec2 vSeed;
layout(location=0) out vec4 O;
void main(){
  float d=texelFetch(uDepth, ivec2(gl_FragCoord.xy), 0).r;
  float zs=d>0.? 2.*220000./(2.+d*(220000.-2.)) : 1e9;
  float soft=clamp((zs-1./gl_FragCoord.w)/uSoft, 0., 1.);
  if(soft<=0.) discard;
  float x=max(max(-vL.x, vL.x-vLen), 0.);
  float q=length(vec2(x, vL.y))/vRad;
  float m=smoothstep(1.,.12,q);
  vec3 c=vCol.rgb;
  if(uPuff>1.5){
    // a leaf: pointed at both ends, with a rib
    float u=(vL.x-vLen*.5)/(vLen*.5+vRad), v=vL.y/vRad;
    float edge=(1.-u*u)*.78-abs(v);
    m=smoothstep(0.,.14,edge);
    c*=.78+.34*step(0.,v)-.30*smoothstep(.10,0.,abs(v));
  } else if(uPuff>0.){
    vec2 uv=vec2(vL.x,vL.y)/vRad;
    float n=texture(uN2, uv*.16+vSeed*7.+vec2(0.,-uT*.018)).r*.68+texture(uN2, uv*.34+vSeed.yx*5.).g*.32;
    m=pow(max(0., 1.-q*q), 1.85)*(.46+.64*n);
    c*=.86+.24*n+.12*uv.y;
  }
  float a=vCol.a*m*soft;
  if(a<.002) discard;
  O=vec4(c*a, a*(1.-uAdd));
}`;

const quad = (() => {
  const pos = new Float32Array([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0]);
  return { pos, idx: [0, 1, 2, 2, 1, 3] };
})();

const CAMVEL = { value: new THREE.Vector3() }, FWD = { value: new THREE.Vector3() }, RES = { value: new THREE.Vector2() };

function particles(ctx, count, seed, body, { add = 0, soft = 3, puff = 0, order = 0, trail = 1 } = {}) {
  const r = rng(seed);
  const s = new Float32Array(count * 4);
  for (let i = 0; i < s.length; i++) s[i] = r();
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(quad.pos, 3));
  g.setIndex(quad.idx);
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(s, 4));
  g.instanceCount = count;
  const uK = { value: 0 };
  const m = mat(PVS + body, PFS, U({ uDepth: ctx.depthU, uCamVel: CAMVEL, uFwd: FWD, uRes: RES, uK, uAdd: { value: add }, uSoft: { value: soft }, uPuff: { value: puff }, uTrail: { value: trail } }), {
    transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const o = new THREE.Mesh(g, m);
  o.frustumCulled = false; o.renderOrder = order;
  return { o, uK, set(k) { uK.value = k; o.visible = k > .002; } };
}

const SNOW = `
void main(){
  vec3 box=vec3(150.,85.,170.);
  vec3 wind=vec3(14.,-6.5,5.);
  vec3 sw=vec3(sin(uT*1.6+aSeed.w*40.), sin(uT*1.1+aSeed.z*30.)*.35, cos(uT*1.3+aSeed.x*50.))*1.6;
  float e; vec3 P=around(aSeed.xyz*box+wind*uT*(.65+.55*aSeed.w)+sw, box, 72., e);
  float dist=length(P-uCam);
  vec3 c=uSkyCol*2.1+uSunCol*.18+vec3(.07);
  emit(P, wind, .028+.052*aSeed.w*aSeed.w, vec4(c, uK*e*smoothstep(10.,26.,dist)*.38), 1./160.);
}`;

const SAND = `
void main(){
  vec3 box=vec3(320.,42.,340.);
  vec3 wind=vec3(42.,0.,15.);
  vec3 p=aSeed.xyz*box+wind*uT*(.75+.5*aSeed.w);
  float e; vec3 P=around(p, box, 145., e);
  float gust=smoothstep(.52,.80, textureLod(uN2,(P.xz-wind.xz*uT)/260.,1.).r);
  float h=.5+pow(aSeed.y,3.)*16.;
  P.y=groundY(P.xz)+h+sin(uT*4.5+aSeed.w*60.)*.35;
  float mask=textureLod(uMA,tuv(P.xz),2.).g;
  vec3 c=vec3(.82,.54,.28)*(uSunCol*.24+uSkyCol*.85);
  emit(P, wind, .14+.52*aSeed.w*aSeed.w*aSeed.w, vec4(c, uK*mask*gust*e*.24*(1.-h/24.)*smoothstep(12.,30.,length(P-uCam))), 1./48.);
}`;

const LEAF = `
void main(){
  vec3 box=vec3(150.,64.,170.);
  vec3 drift=vec3(6.,-4.5,3.);
  vec3 sw=vec3(sin(uT*3.1+aSeed.w*40.), sin(uT*2.3+aSeed.z*30.)*.5, cos(uT*2.7+aSeed.x*50.))*2.4;
  float e; vec3 P=around(aSeed.xyz*box+drift*uT*(.6+.8*aSeed.w)+sw, box, 70., e);
  float mask=textureLod(uMA,tuv(P.xz),3.).b;
  float k=fract(aSeed.w*7.31);
  vec3 alb= k<.34? vec3(.72,.10,.012) : k<.68? vec3(.88,.34,.015) : vec3(.90,.62,.04);
  float flip=.35+.9*abs(sin(uT*(5.+4.*aSeed.x)+aSeed.z*20.));
  vec3 c=alb*(uSunCol*.36*flip+uSkyCol*1.3);
  vec3 tumble=vec3(cos(uT*4.+aSeed.x*30.), sin(uT*5.+aSeed.y*30.), 0.)*24.;
  emit(P, tumble, .26+.30*aSeed.w, vec4(c, uK*mask*e*smoothstep(3.,8.,length(P-uCam))), 1./95.);
}`;

const POLLEN = `
void main(){
  vec3 box=vec3(130.,60.,150.);
  vec3 sw=vec3(sin(uT*.9+aSeed.w*40.), sin(uT*.7+aSeed.z*30.), cos(uT*.8+aSeed.x*50.))*3.;
  float e; vec3 P=around(aSeed.xyz*box+sw, box, 66., e);
  float tw=pow(.5+.5*sin(uT*(2.+5.*aSeed.w)+aSeed.x*60.),3.);
  vec3 c=vec3(1.9,1.5,.65)*(.2+1.3*tw);
  emit(P, vec3(0.), .045+.07*aSeed.y, vec4(c, uK*e*.45*smoothstep(4.,12.,length(P-uCam))), 1./125.);
}`;

const EMBERS = `
void main(){
  vec3 box=vec3(190.,110.,200.);
  vec3 up=vec3(9.,21.,5.);
  vec3 sw=vec3(sin(uT*2.1+aSeed.w*40.), 0., cos(uT*1.7+aSeed.x*50.))*3.5;
  float e; vec3 P=around(aSeed.xyz*box+up*uT*(.6+.9*aSeed.w)+sw, box, 90., e);
  float fl=.4+.6*abs(sin(uT*(6.+9.*aSeed.y)+aSeed.z*30.));
  vec3 c=mix(vec3(3.5,.45,.04), vec3(9.,3.,.5), aSeed.w*aSeed.w)*fl;
  emit(P, up+sw, .06+.17*aSeed.w*aSeed.w, vec4(c, uK*e*.95*smoothstep(3.,9.,length(P-uCam))), 1./70.);
}`;

const DROPS = `
void main(){
  vec3 box=vec3(120.,90.,140.);
  vec3 v=vec3(0.,-34.,-6.);
  float e; vec3 P=around(aSeed.xyz*box+v*uT*(.7+.6*aSeed.w), box, 60., e);
  vec3 c=vec3(.55,.85,1.0)*(uSunCol*.30+uSkyCol*1.8);
  emit(P, v, .05+.16*aSeed.w*aSeed.w, vec4(c, uK*e*.65*smoothstep(3.,9.,length(P-uCam))), 1./80.);
}`;

// the foot of the jungle fall: smoke of water
const SPRAY = `
uniform vec3 uBase;
void main(){
  float life=2.6+aSeed.w*2.2;
  float age=fract(uT/life+aSeed.x);
  float a=age*life;
  float th=aSeed.y*TAU;
  vec3 v=vec3(cos(th)*(5.+13.*aSeed.z), 7.+22.*aSeed.w*aSeed.w, abs(sin(th))*(6.+12.*aSeed.z));
  vec3 P=uBase+vec3((aSeed.z-.5)*62., (aSeed.w-.5)*6., (aSeed.y-.5)*14.)+v*a*(1.-age*.42)+vec3(0.,-1.4*a*a,0.);
  float r=4.5+age*(16.+14.*aSeed.z);
  vec3 c=vec3(.88,.95,.99)*(uSunCol*.18+uSkyCol*1.48);
  emit(P, vec3(0.), r, vec4(c, uK*.17*smoothstep(0.,.09,age)*pow(1.-age,1.45)*smoothstep(8.,46.,length(P-uCam))), 0.);
}`;

// ---- the mountain: gouts of fire thrown up out of the crater
const FOUNTAIN = `
uniform vec3 uBase;
void main(){
  float life=2.6+3.4*aSeed.w;
  float ph=uT/life+aSeed.x;
  float age=fract(ph)*life;
  float born=uT-age;
  float boost=.42+.58*smoothstep(20.35,20.75,born)+.22*exp(-pow((born-21.0)*2.2,2.));
  float id=floor(ph);
  vec3 h=hash33(vec3(id, aSeed.y*91., aSeed.z*57.));
  float th=h.x*TAU, spread=h.y*h.y;
  vec3 v0=vec3(cos(th)*(7.+92.*spread), (80.+210.*h.z*h.z+40.*h.z)*(1.-.30*spread), sin(th)*(7.+92.*spread))*boost;
  float g=58.;
  vec3 P=uBase+vec3(cos(th)*h.y, 0., sin(th)*h.y)*26.+v0*age+vec3(0.,-.5*g*age*age,0.);
  vec3 vel=v0+vec3(0.,-g*age,0.);
  float temp=1.-age/life;
  vec3 c=mix(vec3(.9,.045,.006), vec3(8.,2.3,.30), pow(temp,2.4));
  float alive=step(uBase.y-12., P.y);
  emit(P, vel, .6+2.9*pow(fract(h.x*31.),3.)+.4*temp, vec4(c, uK*alive*smoothstep(0.,.12,age)*min(1.,temp*3.)), 1./34.);
}`;

const PLUME = `
uniform vec3 uBase;
void main(){
  float life=13.+6.*aSeed.w;
  float age=fract(uT/life+aSeed.x);
  float th=aSeed.y*TAU;
  vec3 P=uBase+vec3(cos(th), 0., sin(th))*(14.+age*120.*aSeed.z)
        +vec3(190.*age*age, 25.+age*(430.+150.*aSeed.z), -60.*age*age);
  float r=24.+age*(105.+50.*aSeed.w);
  vec3 under=vec3(2.6,.52,.07)*pow(1.-age,5.);
  vec3 c=vec3(.052,.040,.036)*(1.+aSeed.z*.8)+uSunCol*.012+under;
  emit(P, vec3(0.), r, vec4(c, uK*.55*smoothstep(0.,.05,age)*(1.-age)*smoothstep(40.,150.,length(P-uCam))), 0.);
}`;

// ---- torn from the shell: rock, forest, water, all of it going the one way
const DEBRIS = `
vec3 path(vec3 s0, vec3 a, vec3 e1, vec3 e2, float t){
  float run=45.*t+95.*pow(max(t,0.),2.45);
  float rad=(160.+620.*aSeed.z)*(1.-exp(-t*.55));
  float ang=aSeed.w*TAU+t*(1.1+.7*aSeed.x)+run*.00052;
  return s0+a*run+(e1*cos(ang)+e2*sin(ang))*rad+vec3(0.,(150.+520.*aSeed.y)*(1.-exp(-t*.9))*(1.-smoothstep(1.5,5.,t)),0.);
}
void main(){
  float th=aSeed.x*TAU, rr=pow(aSeed.y,.42)*.985;
  vec2 xz=vec2(cos(th)*DA, sin(th)*DB)*rr;
  // the end nearest the hole goes first
  float ts=36.1+pow(aSeed.w,.8)*8.4+(xz.y+DB)/(2.*DB)*1.3-.9;
  float t=uT-ts;
  if(t<0.){ gl_Position=vec4(2.,2.,2.,1.); return; }
  float sp; vec3 s0=spagify(vec3(xz.x, groundY(xz)+6., xz.y), sp);
  vec3 a=normalize(uPBH-s0);
  vec3 e1=normalize(cross(a,vec3(0.,1.,0.))), e2=cross(e1,a);
  vec3 P=path(s0,a,e1,e2,t), P0=path(s0,a,e1,e2,t-.05);
  vec3 vel=(P-P0)/.05;
  float k=fract(aSeed.z*13.7);
  vec3 alb= k<.45? vec3(.30,.17,.09) : k<.72? vec3(.10,.22,.05) : k<.86? vec3(.65,.72,.82) : vec3(.12,.40,.52);
  vec3 c=alb*(uSunCol*.34+uSkyCol*.9+uBHCol*.5);
  float heat=smoothstep(1.3,5.2,t);
  c=mix(c, vec3(3.6,1.25,.30)*(.5+aSeed.z), heat*.88);
  float size=9.+52.*pow(fract(aSeed.x*17.3),4.);
  float gone=1.-smoothstep(5.5,8.,t);
  emit(P, vel+uCamVel, size*(1.-.5*heat), vec4(c, uK*gone*smoothstep(0.,.25,t)*(1.-sp*.5)), .055+.07*heat);
}`;

// ================================================================ the northern light
const AVS = `
in vec3 position;                 // u along, v up
${COMMON}
uniform float uPhase, uZ, uY, uHt;
out vec3 vUVW;
void main(){
  float u=position.x, v=position.y;
  float x=mix(-2600.,2800.,u)+260.*sin(u*7.+uT*.19+uPhase);
  float z=uZ+430.*sin(u*5.3+uPhase*2.+uT*.13)+150.*sin(u*17.+uPhase*5.-uT*.21)+v*140.;
  float y=uY+v*uHt+120.*sin(u*3.1+uPhase);
  vUVW=vec3(u,v,uPhase);
  gl_Position=projectionMatrix*viewMatrix*vec4(x,y,z,1.);
}`;
const AFS = `
${COMMON}
uniform sampler2D uDepth;
uniform float uK;
in vec3 vUVW;
layout(location=0) out vec4 O;
void main(){
  // only against open sky: drawn over her head it turns her to glass
  if(texelFetch(uDepth, ivec2(gl_FragCoord.xy), 0).r>0.) discard;
  float u=vUVW.x, v=vUVW.y, ph=vUVW.z;
  // Silky cinema-grade translucent aurora curtains (zero harsh high-frequency pixel static!)
  float flow=sin(u*9.5+ph*1.7+uT*.24)*.5+.5;
  float silk1=sin(u*28.+flow*2.4+ph*3.1+uT*.42)*.5+.5;
  float silk2=sin(u*52.-flow*1.8+ph*5.3-uT*.58)*.5+.5;
  float softTex=texture(uN2, vec2(u*4.5+ph*.35+uT*.018, v*.35+.25)).r;
  float rays=(.36+.64*pow(silk1,1.65)*(.68+.32*silk2))*(.65+.55*softTex);
  float foot=.06+.14*(.5+.5*sin(u*11.+ph*2.1+uT*.28));
  float prof=smoothstep(foot-.045,foot+.055,v)*exp(-max(v-foot,0.)*2.9)*(1.-smoothstep(.76,1.,v));
  vec3 col=mix(vec3(.06,1.0,.52), vec3(.08,.68,.88), smoothstep(.14,.42,v));
  col=mix(col, vec3(.52,.16,.92), smoothstep(.38,.78,v));
  float band=smoothstep(.0,.18,u)*smoothstep(1.,.82,u)*(.45+.55*flow);
  float a=prof*(.22+.92*rays)*band*uK;
  O=vec4(col*a*.52, 0.);
}`;

function aurora(ctx) {
  const g = new THREE.PlaneGeometry(1, 1, 220, 24);
  g.translate(.5, .5, 0);
  const uK = { value: 0 };
  const group = new THREE.Group();
  [[0.3, -3900, 1760, 1000], [2.1, -5000, 2050, 1400], [4.4, -3100, 2150, 760]].forEach(([ph, z, y, h]) => {
    const m = mat(AVS, AFS, U({ uDepth: ctx.depthU, uK, uPhase: { value: ph }, uZ: { value: z }, uY: { value: y }, uHt: { value: h } }), {
      transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    });
    const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = -2; group.add(o);
  });
  return { o: group, set(k) { uK.value = k; group.visible = k > .002; } };
}

// ================================================================ birds
const BVS = `
in vec3 position; in float aPart;
in vec4 iPos, iFwd, iKind;       // place+size, heading+wingbeat phase, kind+amplitude+roll
${COMMON}
out vec3 vW; out float vPart, vKind, vSpan;
void main(){
  vec3 p=position;
  float ax=abs(p.x), side=sign(p.x);
  if(aPart>.5 && aPart<2.5){
    float t1=iKind.y*sin(iFwd.w), t2=iKind.y*.85*sin(iFwd.w-1.0);
    float in_=min(ax,.55), out_=max(ax-.55,0.);
    p.x=side*(in_*cos(t1)+out_*cos(t1+t2));
    p.y+=in_*sin(t1)+out_*sin(t1+t2);
  }
  p.y+=-.06*iKind.y*sin(iFwd.w)*(aPart<.5?1.:0.);
  vec3 f=normalize(iFwd.xyz), r=normalize(cross(vec3(0.,1.,0.), f)), u=cross(f,r);
  float c=cos(iKind.z), s=sin(iKind.z); vec3 r2=r*c+u*s, u2=u*c-r*s;
  vec3 w=iPos.xyz+(r2*p.x+u2*p.y+f*p.z)*iPos.w;
  vW=w; vPart=aPart; vKind=iKind.x; vSpan=ax;
  gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);
}`;
const BFS = `
${COMMON}
in vec3 vW; in float vPart, vKind, vSpan;
layout(location=0) out vec4 O;
void main(){
  vec3 N=normalize(cross(dFdx(vW),dFdy(vW)));
  vec3 V=normalize(uCam-vW);
  if(dot(N,V)<0.) N=-N;
  vec3 alb;
  if(vKind<.5){          // scarlet macaw
    alb=vec3(.70,.018,.008);
    if(vPart>.5&&vPart<2.5) alb= vSpan<.34? vec3(.72,.02,.01) : vSpan<.62? vec3(.92,.58,.02) : vec3(.015,.10,.55);
    if(vPart>2.5) alb=vec3(.62,.03,.02);
  } else if(vKind<1.5){  // goose
    alb=vec3(.11,.085,.062);
    if(vPart>1.5&&vPart<2.5) alb=vec3(.030,.026,.024);
    if(vPart<.5) alb=vec3(.16,.13,.10);
  } else {               // white sea bird
    alb=vec3(.80,.82,.84);
    if(vPart>1.5&&vPart<2.5 && vSpan>.88) alb=vec3(.03,.03,.035);
  }
  float ndl=max(dot(N,uSun),0.), through=pow(max(dot(-V,uSun),0.),3.);
  vec3 col=alb*(uSunCol*(ndl*.8+.10+.35*through)+hemi(N)*1.5+vec3(.04,.05,.07));
  O=vec4(col,1.);
}`;

function birdGeometry() {
  const P = [], part = [];
  const tri = (a, b, c, k) => { P.push(...a, ...b, ...c); part.push(k, k, k); };
  const nose = [0, .01, .56], tail = [0, 0, -.42], top = [0, .11, .06], bot = [0, -.09, .06], lf = [-.095, 0, .06], rt = [.095, 0, .06];
  for (const [a, b] of [[top, rt], [rt, bot], [bot, lf], [lf, top]]) { tri(nose, a, b, 0); tri(tail, b, a, 0); }
  tri([0, 0, -.36], [-.15, 0, -1.02], [.15, 0, -1.02], 3);
  for (const s of [-1, 1]) {
    const rF = [s * .07, 0, .24], rB = [s * .07, 0, -.16], mF = [s * .55, 0, .22], mB = [s * .55, 0, -.17], tF = [s * .95, 0, .08], tip = [s * 1.25, 0, -.14], tB = [s * .9, 0, -.2];
    tri(rF, mF, mB, 1); tri(rF, mB, rB, 1);
    tri(mF, tF, tB, 2); tri(mF, tB, mB, 2); tri(tF, tip, tB, 2);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  return g;
}

// Carefully choreographed ecological bird flocks across World Turtle biomes:
// every flock flanks the central Phoenix sky corridor so flocks complement the Phoenix
// with V-echelons, high canyon swifts, snow-peak cranes, and lagoon seabirds without colliding!
const FLOCKS = [
  // Beat 1 (Jungle Falls): Left emerald-canyon scarlet macaw ribbon flanking lower-left
  { from: -3, to: 5.4, meet: 3.1, slow: .84, lead: .20, kind: 0, n: 20, size: 2.5, right: -28, up: -5, spread: [12, 6, 36], rate: 3.6, amp: .74 },
  // Beat 1 (Jungle Falls): Right upper-canopy scarlet macaw chevron escorting higher-right
  { from: -2.5, to: 5.2, meet: 2.4, slow: .89, lead: .32, kind: 0, n: 13, size: 2.3, right: 31, up: 8, spread: [0, 0, 0], rate: 3.7, amp: .72, vee: true },
  // Beat 2 (Sandstone Arch): High thermal canyon swifts wheeling well ABOVE the arch while Phoenix banks through below
  { from: 6.2, to: 10.9, meet: 8.6, slow: .85, lead: .24, kind: 1, n: 14, size: 1.9, right: 32, up: 22, spread: [18, 7, 32], rate: 3.0, amp: .58 },
  // Beat 3 (Maple Autumn Valley): Classic right-flank autumn wild geese V-formation
  { from: 11.0, to: 15.6, meet: 13.7, slow: .86, lead: .20, kind: 1, n: 15, size: 2.3, right: 22, up: 12, spread: [0, 0, 0], rate: 2.6, amp: .62, vee: true },
  // Beat 3 (Maple Autumn Valley): Distant upper-left counter-chevron completing the autumn valley sky
  { from: 11.4, to: 15.4, meet: 13.3, slow: .88, lead: .30, kind: 1, n: 11, size: 2.0, right: -30, up: 17, spread: [0, 0, 0], rate: 2.5, amp: .60, vee: true },
  // Beat 4 (Snow Aurora Peaks): High-altitude white alpine cranes gliding serenely beneath the aurora
  { from: 15.3, to: 19.3, meet: 17.4, slow: .87, lead: .24, kind: 2, n: 11, size: 2.1, right: -25, up: 15, spread: [0, 0, 0], rate: 2.1, amp: .50, vee: true },
  // Beat 6 (Rim Falls Lagoon): Right turquoise-lagoon white seabirds wheeling into the starsea mist
  { from: 22.8, to: 27.2, meet: 24.9, slow: .84, lead: .22, kind: 2, n: 24, size: 1.5, right: 29, up: 9, spread: [22, 12, 46], rate: 2.4, amp: .55 },
  // Beat 6 (Rim Falls Lagoon): Left lower seabird wave flanking the rim waterfall
  { from: 23.0, to: 26.8, meet: 24.6, slow: .86, lead: .26, kind: 2, n: 14, size: 1.4, right: -27, up: 4, spread: [16, 8, 36], rate: 2.5, amp: .56 },
];

function birds(ctx) {
  const total = FLOCKS.reduce((a, f) => a + f.n, 0);
  const g = birdGeometry();
  const iPos = new THREE.InstancedBufferAttribute(new Float32Array(total * 4), 4), iFwd = new THREE.InstancedBufferAttribute(new Float32Array(total * 4), 4), iKind = new THREE.InstancedBufferAttribute(new Float32Array(total * 4), 4);
  g.setAttribute('iPos', iPos); g.setAttribute('iFwd', iFwd); g.setAttribute('iKind', iKind);
  const o = new THREE.Mesh(g, mat(BVS, BFS, U(), { side: THREE.DoubleSide }));
  o.frustumCulled = false;
  const r = rng(77);
  const seeds = Array.from({ length: total }, () => [r(), r(), r(), r(), r()]);
  const aPrev = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  const fPrev = new THREE.Vector3(), f = new THREE.Vector3(), rt = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  function update(t) {
    let n = 0, k = 0;
    for (const F of FLOCKS) {
      if (t < F.from || t > F.to) { k += F.n; continue; }
      const tau = F.meet + (t - F.meet) * F.slow + F.lead;
      aPrev.copy(ctx.clock.at(tau - .12).camP);
      a.copy(ctx.clock.at(tau).camP);
      b.copy(ctx.clock.at(tau + .12).camP);
      fPrev.subVectors(a, aPrev).normalize();
      f.subVectors(b, a).normalize();
      rt.crossVectors(f, UP).normalize();
      // Real flight-path curvature bank so every flock tilts gracefully into spline turns!
      const turnCross = fPrev.x * f.z - fPrev.z * f.x;
      const pathBank = Math.max(-.55, Math.min(.55, turnCross * 3.8));
      for (let i = 0; i < F.n; i++, k++) {
        const s = seeds[k];
        let x, y, z;
        if (F.vee) {
          const row = Math.ceil(i / 2), side = i % 2 ? 1 : -1;
          x = side * row * 4.8 + (s[0] - .5) * 1.1; y = -row * .22 + (s[1] - .5) * .9; z = -row * 4.5 + (s[2] - .5) * 1.2;
        } else {
          x = (s[0] - .5) * 2 * F.spread[0]; y = (s[1] - .5) * 2 * F.spread[1]; z = (s[2] - .5) * 2 * F.spread[2];
        }
        const weaveX = Math.sin(t * 1.2 + s[3] * 20) * 1.4;
        const weaveY = Math.sin(t * 1.9 + s[4] * 20) * .95;
        x += weaveX; y += weaveY;
        const px = a.x + rt.x * (F.right + x) + f.x * z;
        const pz = a.z + rt.z * (F.right + x) + f.z * z;
        // Keep background flocks smoothly clear of World Turtle terrain dome
        const minDomeY = dome(px, pz) + 26;
        const py = Math.max(minDomeY, a.y + F.up + y + f.y * z);
        const phase = t * F.rate * 2 * Math.PI * (.92 + .16 * s[3]) + (F.vee ? -i * .52 : s[4] * 6.28);
        // Natural intermittent gliding pockets (longer glides for snow cranes & high swifts)
        const glideThresh = F.kind === 2 && F.vee ? .20 : .52;
        const glide = F.vee && F.kind === 1 ? smooth(.72, .96, Math.sin(t * 1.1 + i * .25)) * .65 : smooth(glideThresh, .90, Math.sin(t * 1.55 + s[2] * 30));
        const birdRoll = pathBank + Math.cos(t * 1.2 + s[3] * 20) * .18;
        iPos.setXYZW(n, px, py, pz, F.size * (.86 + .28 * s[4]));
        iFwd.setXYZW(n, f.x + (s[0] - .5) * .06, f.y + Math.cos(t * 1.9 + s[4] * 20) * .045, f.z + (s[1] - .5) * .06, phase);
        iKind.setXYZW(n, F.kind, F.amp * (1 - .82 * glide), birdRoll, 0);
        n++;
      }
    }
    g.instanceCount = n;
    o.visible = n > 0;
    iPos.needsUpdate = iFwd.needsUpdate = iKind.needsUpdate = true;
  }
  return { o, update };
}

// ================================================================
export async function make(ctx) {
  const solid = new THREE.Group(), fx = new THREE.Group();
  RES.value.set(ctx.W, ctx.H);

  const flock = birds(ctx);
  solid.add(flock.o);

  const au = aurora(ctx);
  const lipY = dome(110, 1803) + 181.5;
  const spray = particles(ctx, 520, 3, SPRAY, { soft: 16, puff: 1, order: 1 });
  spray.o.material.uniforms.uBase = { value: new THREE.Vector3(110, lipY - 188, 1838) };
  const crater = new THREE.Vector3(430, dome(430, -2920) + 394, -2920);
  const plume = particles(ctx, 300, 11, PLUME, { soft: 40, puff: 1, order: 1 });
  plume.o.material.uniforms.uBase = { value: crater };
  const fount = particles(ctx, 5200, 12, FOUNTAIN, { add: 1, soft: 4, order: 2, trail: .35 });
  fount.o.material.uniforms.uBase = { value: crater };

  const P = {
    spray, plume, fount,
    snow: particles(ctx, 2600, 21, SNOW, { soft: 2.5, order: 3, trail: .12 }),
    sand: particles(ctx, 2400, 22, SAND, { soft: 8, order: 3, trail: .25 }),
    leaf: particles(ctx, 1100, 23, LEAF, { soft: 1, order: 3, trail: .04, puff: 2 }),
    pollen: particles(ctx, 650, 24, POLLEN, { add: 1, soft: 1.5, order: 3, trail: .03 }),
    ember: particles(ctx, 1600, 25, EMBERS, { add: 1, soft: 2.0, order: 3, trail: .09 }),
    drops: particles(ctx, 900, 26, DROPS, { add: .35, soft: 2.0, order: 3, trail: .18 }),
    debris: particles(ctx, 16000, 31, DEBRIS, { add: .35, soft: 30, order: 4 }),
  };
  fx.add(au.o);
  for (const p of Object.values(P)) fx.add(p.o);

  const a = new THREE.Vector3(), b = new THREE.Vector3();
  const win = (t, i0, i1, o0, o1) => smooth(i0, i1, t) * (1 - smooth(o0, o1, t));
  return {
    solid, fx,
    update(t, s, camera, shadowCam) {
      flock.update(t);
      if (shadowCam) return;
      RES.value.set(ctx.W, ctx.H);
      a.copy(ctx.clock.at(t - .008).camP); b.copy(ctx.clock.at(t + .008).camP);
      CAMVEL.value.subVectors(b, a).multiplyScalar(1 / .016);
      FWD.value.set(0, 0, -1).applyQuaternion(camera.quaternion);
      au.set(win(t, 14.4, 16.4, 19.2, 20.4));
      spray.set(win(t, -3, -2, 6.6, 7.2));
      plume.set(t > 12 && t < 30 ? 1 - smooth(27, 29.5, t) : 0);
      fount.set(t > 15 && t < 29 ? 1 : 0);
      P.snow.set((s.ws || 0) * win(t, 14.6, 15.6, 19.1, 19.7));
      P.sand.set((s.wd || 0) * win(t, 6.4, 7.4, 11.3, 12.2));
      P.leaf.set(win(t, 11.2, 12.2, 14.8, 15.6));
      P.pollen.set((s.wj || 0) * (t < 7 ? 1 : 0));
      P.ember.set((s.wv || 0) * win(t, 19.2, 20.2, 22.8, 23.8));
      P.drops.set(win(t, 25.6, 26.2, 27.0, 27.8));
      P.debris.set(t > 36 && t < 46.3 ? 1 : 0);
    },
  };
}
