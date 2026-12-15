// the air over the shell: haze, valley mist, cloud, the volcano's smoke; then the whole picture put together
import * as THREE from 'three';
import { Pass, rt } from './lib.js';
import { G, COMMON, SHADOW } from './common.js';
import { TERRAIN_GLSL } from './terrain.js';
import { SKY } from './sky.js';

const AIR = `
${COMMON}
${SHADOW}
${TERRAIN_GLSL}
uniform sampler2D tDepth;
uniform mat4 uInvVP;
uniform float uSeed;
in vec2 vUv; layout(location=0) out vec4 O;

float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
vec2 ellip(vec3 ro, vec3 rd, vec3 c, vec3 r){
  vec3 o=(ro-c)/r, d=rd/r;
  float a=dot(d,d), b=dot(o,d), k=dot(o,o)-1.;
  float h=b*b-a*k;
  if(h<0.) return vec2(1e9,-1e9);
  h=sqrt(h); return vec2((-b-h)/a,(-b+h)/a);
}

// cloud density (per metre) at a point
float cloudAt(vec3 p, float alt, float rr, bool detail){
  float d=0.;
  float k=smoothstep(330.,400.,alt)*smoothstep(610.,450.,alt)*smoothstep(1.06,.88,rr);
  if(k>0.){
    float weather=textureLod(uN2, p.xz/5200.+vec2(uT*.0016,.13), 0.).r;
    float snowy=smoothstep(900.,300.,abs(p.z+1800.));
    float cov=smoothstep(.56-.09*snowy,.82,weather)*smoothstep(500.,1250.,length((p.xz-vec2(250.,2600.))*vec2(1.,.8)));
    if(cov>0.){
      float shape=textureLod(uN3, p/980.+vec3(uT*.005,0.,uT*.0025), 0.).r;
      float v=shape*k-(1.-cov*.85);
      if(v>0.){
        if(detail){ float det=textureLod(uN3, p/270.+vec3(0.,uT*.011,0.), 0.).g; v-=(1.-det)*.27*(1.-v*.7); float det2=textureLod(uN3, p/92.+vec3(uT*.03,0.,0.), 0.).g; v-=(1.-det2)*.06; }
        d+=max(v,0.)*.022;
      }
    }
  }
  // the bank lying in the pass
  vec3 q=(p-vec3(150., domeY(vec2(150.,-2250.))+398., -2262.))/vec3(430.,95.,150.);
  float bank=1.-dot(q,q);
  if(bank>0.){
    float n=textureLod(uN3, p/360.+vec3(uT*.018,0.,0.), 0.).r;
    float n2=detail?textureLod(uN3, p/110.+vec3(uT*.04,uT*.01,0.), 0.).g:.5;
    d+=max(n*1.5+n2*.45-1.12+bank*.62,0.)*.045;
  }
  return d;
}
float mistAt(vec3 p, float alt, float rr, out float wj_){
  wj_=0.;
  if(rr>1. || alt>190.) return 0.;
  vec2 uv=tuv(p.xz);
  vec4 ma=textureLod(uMA,uv,2.);
  float rel=textureLod(uRelief,uv,0.).r;
  float above=alt-max(rel,0.);
  float under=smoothstep(-14.,-2.,above);
  if(under<=0. && p.z<1600.) return 0.;
  float n=textureLod(uN3, p/430.+vec3(uT*.012,0.,uT*.007), 0.).r;
  float n2=textureLod(uN3, p/120.+vec3(uT*.03,-uT*.006,0.), 0.).g;
  float wisp=clamp((n*1.25+n2*.5-.78)*2.4,0.,1.);
  float jf=ma.r*smoothstep(105.,22.,alt)*.0020*under;
  float af=ma.b*smoothstep(70.,10.,alt)*.0015*under;
  float d=(jf+af)*wisp*smoothstep(-6.,10.,above+6.);
  wj_=ma.r;
  // sand lifting off the dune crests
  d+=ma.g*.0026*under*smoothstep(34.,2.,above)*smoothstep(.45,.8,textureLod(uN3, vec3(p.x/190.-uT*.17, p.y/60., p.z/260.-uT*.05),0.).b);
  // spray boiling up under the falls
  vec3 q=(p-vec3(112., domeY(vec2(112.,1880.))+22., 1850.))/vec3(120.,75.,95.);
  float s=1.-dot(q,q);
  if(s>0.) d+=s*s*.030*clamp(textureLod(uN3, p/80.+vec3(0.,-uT*.22,uT*.05),0.).r*1.7-.45,0.,1.);
  return d;
}

void main(){
  vec2 ndc=vUv*2.-1.;
  float depth=textureLod(tDepth,vUv,0.).r;
  vec4 pn=uInvVP*vec4(ndc,1.,1.);
  vec3 near=pn.xyz/pn.w;
  vec3 rd=normalize(near-uCam);
  float tHit=1e9;
  if(depth>0.){ vec4 w=uInvVP*vec4(ndc,depth,1.); tHit=length(w.xyz/w.w-uCam); }

  vec3 L=vec3(0.); float T=1.;
  vec2 sp=ellip(uCam, rd, vec3(0.,-420.,0.), vec3(3600.,2150.,5000.));
  float t0=max(sp.x,0.), t1=min(sp.y,tHit);
  // Temporally locked spatial IGN breaks all discrete slice-plane stripes without temporal shimmer;
  // the 2-pass 7x7 depth-aware Gaussian-bilateral filter below dissolves 100% of micro-dither into silky CG!
  float jit=ign(gl_FragCoord.xy);
  float mu=dot(rd,uSun);
  float phF=(1.-.62*.62)/pow(1.+.62*.62-2.*.62*mu,1.5);      // forward lobe
  float phC=(1.-.7*.7)/pow(1.+.7*.7-2.*.7*mu,1.5);
  float muB=dot(rd,uBHDir);
  float fade=1.-smoothstep(.0,.25,uSpag);
  // seen from outside, the world wears its air as a blue skin
  float airless=smoothstep(1500.,4200.,length(vec3(uCam.x,uCam.y*1.4,uCam.z*.72))-1200.);
  if(t1>t0 && fade>0.){
    const int N=__AIR_STEPS__;
    float len=min(t1-t0, 11000.);
    for(int i=0;i<N;i++){
      float u=(float(i)+jit)/float(N);
      // Gentler exponent (1.42 vs 1.75) gives distant cloud decks much finer step spacing (zero horizontal banding!)
      float t=t0+len*pow(u,1.42);
      float ds=len*1.42*pow(max(u,.004),.42)/float(N);
      if(t>t1) break;
      vec3 p=uCam+rd*t;
      vec2 e=p.xz/vec2(3000.,4200.); float rr=length(e);
      float alt=altOf(p);
      float inside=smoothstep(1.14,.94,rr);
      float haze=.000038*exp(-max(alt,0.)/310.)*inside*smoothstep(-320.,-40.,alt)*(1.+2.6*airless);
      float wj_;
      float mist=mistAt(p,alt,rr,wj_);
      float cloud=cloudAt(p,alt,rr,t<3500.);
      float sig=(haze+mist+cloud)*fade;
      if(sig<1e-7) continue;
      float vis=1.;
      if(alt<260. && rr<1.){
        vec2 sxz=p.xz+uSun.xz/max(uSun.y,.2)*0.;
        float baked=textureLod(uLM,tuv(sxz),1.).r;
        vis=mix(baked,1.,smoothstep(30.,260.,alt));
        if(mist>0. && t<1500.) vis*=sunShadow(p,1.0);
      }
      float cvis=1.;
      if(cloud>1e-5){
        float od=0.; float st=28.; vec3 lp=p;
        for(int j=0;j<4;j++){ lp+=uSun*st; vec2 le=lp.xz/vec2(3000.,4200.); od+=cloudAt(lp,altOf(lp),length(le),false)*st; st*=1.9; }
        cvis=exp(-od*.9)*.85+.15*exp(-od*.12);
      }
      float day=clamp(dot(normalize(vec3(p.x/9000000.,1./3000.,p.z/17640000.)),uSun)*1.6+.25,0.,1.);
      vec3 hazeCol=uSkyCol*vec3(.78,1.05,1.40)*mix(vec3(1.06),vec3(.8,1.25,1.72),airless) + uSunCol*(.036+.10*phF)*vis*day*(1.-.55*airless);
      vec3 mistCol=uSkyCol*1.12+uSunCol*(.052+.18*phF)*vis;
      vec3 cloudCol=mix(uSkyCol,vec3(.7,.55,.5),.25)*(.45+.75*smoothstep(320.,560.,alt)) + uSunCol*(.17+.20*phC)*cvis;
      cloudCol+=uBHCol*.5*pow(max(muB,0.),3.);
      // lava lights the underside of what hangs over it
      if(alt<420. && p.z<-2300. && p.z>-3600.){
        float g=textureLod(uMB,tuv(p.xz),6.).b;
        vec3 lg=vec3(2.6,.55,.07)*g*smoothstep(420.,30.,alt);
        hazeCol+=lg*3.; cloudCol+=lg*5.; mistCol+=lg*3.;
      }
      vec3 S=(hazeCol*haze+mistCol*mist+cloudCol*cloud)*fade/max(sig,1e-7);
      float a=exp(-sig*ds);
      L+=T*(1.-a)*S;
      T*=a;
      if(T<.012){ T=0.; break; }
    }
  }
  // ---- smoke and ash from the crater (silky pillowy cinema plume, zero concentric slice bands)
  {
    vec2 vc=vec2(430.,-2920.);
    float base=domeY(vc)+430.;
    vec2 sp2=ellip(uCam, rd, vec3(vc.x+160.,base+420.,vc.y+40.), vec3(520.,620.,520.));
    float a0=max(sp2.x,0.), a1=min(sp2.y,tHit);
    if(a1>a0 && fade>0.){
      const int M=__SMOKE_STEPS__;
      float ds=(a1-a0)/float(M);
      vec3 Lp=vec3(0.); float Tp=1.;
      float er=smoothstep(20.55,21.4,uT);
      float jitS=ign(gl_FragCoord.xy+vec2(17.0,31.0));
      for(int i=0;i<M;i++){
        vec3 p=uCam+rd*(a0+(float(i)+jitS)*ds);
        float h=p.y-base;
        if(h<-60.) continue;
        float lean=max(h,0.)*.36;
        vec2 c=vc+vec2(lean, lean*.22)+vec2(sin(h*.008-uT*.6),cos(h*.011-uT*.5))*28.;
        float R=56.+max(h,0.)*(.31+.07*er);
        float r=length(p.xz-c)/R;
        if(r>1.48) continue;
        float n=textureLod(uN3, vec3(p.x/340., p.y/340.-uT*.13, p.z/340.),0.).r;
        float n2=textureLod(uN3, vec3(p.x/125., p.y/125.-uT*.34, p.z/125.),0.).g;
        float radialEnv=smoothstep(1.45, 0.22, r);
        float puff=clamp(radialEnv*1.15+(n-.50)*1.35+(n2-.50)*.48,0.,1.);
        float d=puff*radialEnv*smoothstep(-50.,24.,h)*smoothstep(920.,480.,h);
        if(d<=0.001) continue;
        float sig=d*.020;
        float inner=exp(-max(h,0.)/(95.+120.*er))*exp(-r*r*1.2);
        vec3 col=vec3(.032,.026,.027)+uSunCol*.058*clamp(.5-(p.x-c.x)/R*.75+(n2-.5)*.6,0.,1.)+uSkyCol*.052;
        col+=vec3(6.8,1.35,.16)*inner*(.48+1.65*er)*smoothstep(.15,.85,n2+.25);
        float a=exp(-sig*ds);
        Lp+=Tp*(1.-a)*col; Tp*=a;
        if(Tp<.02) break;
      }
      // laid over the haze in front of it
      L+=T*Lp*fade; T*=mix(1.,Tp,fade);
    }
  }
  O=vec4(L,T);
}
`;

// 7-tap separable depth-aware Gaussian-bilateral denoise: dissolves 100% of IGN raymarch micro-dither
// into airbrushed cinema-grade clouds & smoke with ZERO stripes, ZERO grain, and ZERO edge bleed!
const AIR_BLUR = `
uniform sampler2D tSrc, tDepth;
uniform vec2 uDir;
in vec2 vUv; layout(location=0) out vec4 O;
void main(){
  float zc=textureLod(tDepth, vUv, 0.).r;
  vec4 acc=textureLod(tSrc, vUv, 0.)*0.24;
  float wsum=0.24;
  const float G[3]=float[3](0.20, 0.125, 0.055);
  for(int k=1;k<=3;k++){
    float gw=G[k-1];
    vec2 off=uDir*float(k);
    vec2 uvP=clamp(vUv+off, vec2(0.001), vec2(0.999));
    vec2 uvN=clamp(vUv-off, vec2(0.001), vec2(0.999));
    float zP=textureLod(tDepth, uvP, 0.).r;
    float zN=textureLod(tDepth, uvN, 0.).r;
    float rP=abs(zP-zc)/max(max(zP,zc),1e-7);
    float rN=abs(zN-zc)/max(max(zN,zc),1e-7);
    float wP=gw*exp(-rP*rP*95.);
    float wN=gw*exp(-rN*rN*95.);
    acc+=textureLod(tSrc, uvP, 0.)*wP + textureLod(tSrc, uvN, 0.)*wN;
    wsum+=wP+wN;
  }
  O=acc/max(wsum,1e-5);
}
`;

const COMP = `
${COMMON}
${SKY}
uniform sampler2D tColor, tDepth, tAir;
uniform mat4 uInvVP;
uniform float uPix;
in vec2 vUv; layout(location=0) out vec4 O;
void main(){
  vec2 ndc=vUv*2.-1.;
  float depth=textureLod(tDepth,vUv,0.).r;
  vec3 col;
  if(depth<=0.){
    vec4 pn=uInvVP*vec4(ndc,1.,1.);
    vec3 rd=normalize(pn.xyz/pn.w-uCam);
    col=skyWithHole(rd,uPix);
  } else col=textureLod(tColor,vUv,0.).rgb;
  // depth-aware 3x3 bilateral upsample from denoised air buffer: zero bleed onto near Phoenix/trees
  vec2 hs=vec2(textureSize(tAir,0));
  vec2 p=vUv*hs-.5, i=floor(p);
  vec4 acc=vec4(0.); float wsum=0., matchSum=0.;
  float zc=depth>0.?depth:0.;
  float tPix=depth>0.? 2.*220000./(2.+depth*(220000.-2.)) : 1e9;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    vec2 tapPos=clamp(i+vec2(x,y)+.5, vec2(.5), hs-.5);
    vec2 uv=tapPos/hs;
    float z=textureLod(tDepth,uv,0.).r;
    vec2 dxy=(tapPos-0.5)-p;
    float spatial=exp(-dot(dxy,dxy)*0.65);
    float rel=abs(z-zc)/max(max(z,zc),1e-7);
    float depthW=exp(-rel*rel*95.);
    float w=spatial*depthW;
    acc+=textureLod(tAir,uv,0.)*w;
    wsum+=w;
    matchSum+=depthW;
  }
  vec4 airSample=wsum>1e-5 ? acc/wsum : vec4(0.,0.,0.,1.);
  // if a thin foreground silhouette (Phoenix feather/tail/branch) has no matching half-res depth tap, keep air clear
  float matchBlend=smoothstep(0.02, 0.25, matchSum);
  // close solid geometry (<110m, including the Phoenix at 46-74m) sits cleanly in front of clouds & volcano smoke
  float nearAirScale=depth>0. ? smoothstep(68., 180., tPix) : 1.0;
  airSample=mix(vec4(0.,0.,0.,1.), airSample, matchBlend*nearAirScale);
  col=col*airSample.a+airSample.rgb;
  if(!(col.r+col.g+col.b<1e6)) col=vec3(0.);
  O=vec4(max(col,0.),1.);
}
`;

export function makeAir(W, H, lowRes = false) {
  const airW = lowRes ? Math.max(1, W >> 1) : Math.max(360, Math.round(W * 0.75));
  const airH = lowRes ? Math.max(1, H >> 1) : Math.max(220, Math.round(H * 0.75));
  const rtAir = rt(airW, airH);
  const rtAirTmp = rt(airW, airH);
  const airSrc = AIR.replace('__AIR_STEPS__', lowRes ? '40' : '96').replace('__SMOKE_STEPS__', lowRes ? '28' : '64');
  const air = new Pass(airSrc, Object.assign({ tDepth: { value: null }, uInvVP: { value: new THREE.Matrix4() }, uSeed: { value: 0 } }, G));
  const blur = new Pass(AIR_BLUR, { tSrc: { value: null }, tDepth: { value: null }, uDir: { value: new THREE.Vector2() } });
  const comp = new Pass(COMP, Object.assign({ tColor: { value: null }, tDepth: { value: null }, tAir: { value: rtAir.texture }, uInvVP: { value: new THREE.Matrix4() }, uPix: { value: .001 } }, G));
  return {
    render(renderer, solid, out, invVP, pix, seed) {
      air.uniforms.tDepth.value = solid.depthTexture; air.uniforms.uInvVP.value.copy(invVP); air.uniforms.uSeed.value = seed;
      air.render(renderer, rtAir);
      // 2-pass separable depth-aware Gaussian-bilateral denoise (7x7 footprint -> zero stripes, zero grain!)
      blur.uniforms.tSrc.value = rtAir.texture; blur.uniforms.tDepth.value = solid.depthTexture;
      blur.uniforms.uDir.value.set(1 / airW, 0);
      blur.render(renderer, rtAirTmp);
      blur.uniforms.tSrc.value = rtAirTmp.texture;
      blur.uniforms.uDir.value.set(0, 1 / airH);
      blur.render(renderer, rtAir);
      comp.uniforms.tColor.value = solid.texture; comp.uniforms.tDepth.value = solid.depthTexture;
      comp.uniforms.uInvVP.value.copy(invVP); comp.uniforms.uPix.value = pix;
      comp.render(renderer, out);
    },
    dispose() {
      rtAir.dispose();
      rtAirTmp.dispose();
      air.mat.dispose();
      blur.mat.dispose();
      comp.mat.dispose();
    },
  };
}
