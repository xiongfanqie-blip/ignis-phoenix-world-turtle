// what is behind everything: nebula, stars, and a black hole traced ray by ray
import * as THREE from 'three';
import { Pass, rt } from './lib.js';
import { G, COMMON } from './common.js';

/** the nebula is painted once into a lat-long map */
export function paintNebula(renderer, lowRes = false) {
  const target = rt(lowRes ? 1024 : 4096, lowRes ? 512 : 2048);
  target.texture.wrapS = THREE.RepeatWrapping;
  const p = new Pass(`
    ${COMMON}
    in vec2 vUv; layout(location=0) out vec4 O;
    float f3(vec3 p){ float s=0.,a=.5; for(int i=0;i<5;i++){ s+=a*textureLod(uN3,p,0.).b; p=p*2.03+vec3(.17,.43,.71); a*=.55; } return s; }
    float w3(vec3 p){ float s=0.,a=.55; for(int i=0;i<4;i++){ s+=a*textureLod(uN3,p,0.).a; p=p*2.11+vec3(.31,.13,.57); a*=.52; } return s; }
    void main(){
      float lon=(vUv.x-.5)*TAU, lat=(vUv.y-.5)*PI;
      vec3 d=vec3(cos(lat)*sin(lon), sin(lat), -cos(lat)*cos(lon));
      vec3 q=d*.23+vec3(f3(d*.28), f3(d*.28+.37), f3(d*.28+.71))*.22;
      float n=f3(q*1.4), m=f3(q*3.1+.23), w=w3(q*2.2);
      // a galaxy's band, tilted across the way ahead
      vec3 pole=normalize(vec3(-.46,.80,.30));
      float band=exp(-pow(dot(d,pole)*3.1+(n-.5)*1.1,2.));
      vec3 col=vec3(.0016,.0022,.0052);
      col+=vec3(.045,.036,.050)*band*pow(clamp(m*1.5,0.,1.),2.4);
      col+=vec3(.12,.075,.045)*band*band*pow(clamp(n*1.55-.18,0.,1.),3.);
      float dust=smoothstep(.42,.64,f3(q*4.6+.5))*band;
      col*=1.-.72*dust;
      // emission clouds
      float c1=smoothstep(.50,.80,f3(q*1.1+.61)+w*.18-.08);
      float c2=smoothstep(.52,.82,f3(q*.9+1.93)+w*.16-.08);
      float c3=smoothstep(.56,.86,f3(q*1.6+3.11)+w*.12-.06);
      col+=vec3(.012,.085,.110)*c1*c1*(.4+1.3*m);
      col+=vec3(.105,.018,.082)*c2*c2*(.3+1.4*f3(q*5.));
      col+=vec3(.17,.075,.018)*c3*c3*pow(w,2.)*1.4;
      // knots
      float kn=pow(clamp(w3(q*6.5)*1.35-.35,0.,1.),4.)*(c1+c2+band*.5);
      col+=vec3(.35,.28,.30)*kn*.35;
      col=mix(vec3(.0014,.0020,.0046), col, .62);
      O=vec4(col,1.);
    }`, Object.assign({}, G));
  p.render(renderer, target);
  G.uSkyTex.value = target.texture;
}

export const SKY = `
uniform sampler2D uSkyTex;
vec3 nebula(vec3 d){
  vec2 uv=vec2(atan(d.x,-d.z)/TAU+.5, asin(clamp(d.y,-1.,1.))/PI+.5);
  return textureLod(uSkyTex,uv,0.).rgb;
}
// points on the faces of a cube; px is the angle one pixel covers
vec3 starLayer(vec3 d, float n, float px, float dens, float power, float seed){
  vec3 a=abs(d); vec2 uv; float face;
  if(a.x>=a.y&&a.x>=a.z){ uv=d.yz/a.x; face=d.x>0.?0.:1.; }
  else if(a.y>=a.z){ uv=d.xz/a.y; face=d.y>0.?2.:3.; }
  else { uv=d.xy/a.z; face=d.z>0.?4.:5.; }
  vec2 g=uv*n; vec2 i=floor(g);
  vec3 h=hash33(vec3(i,face*17.+seed));
  if(h.x>dens) return vec3(0.);
  vec2 c=i+.18+.64*hash22(i+face*31.7+seed*7.1);
  float ang=length(g-c)/n/(1.+dot(uv,uv)*.5);
  float r=max(px*.88, .00034);
  float I=power*pow(h.y,9.)+power*.035*h.z;
  float k=exp(-ang*ang/(r*r))*min(1.,(.00044*.00044)/(r*r)*2.0);
  vec3 tint=mix(vec3(1.,.74,.50), vec3(.62,.76,1.), smoothstep(.15,.85,h.z));
  tint=mix(tint,vec3(1.),.35);
  return tint*I*k;
}
vec3 spaceSky(vec3 d, float px, float calm){
  vec3 c=mix(nebula(d), vec3(.0022,.0030,.0066), calm);
  c+=starLayer(d, 190., px, .17, 3.4, 1.);
  c+=starLayer(d, 430., px, .15, .9, 2.);
  c+=starLayer(d, 70., px, .08, 14., 3.);
  return c;
}

// ------------------------------------------------ the hole (units: its own radius)
vec3 diskLight(vec3 q, vec3 ray, out float alpha){
  float r=length(q);
  vec3 N=uBHN, X=uBHX, Y=cross(N,X);
  float ph=atan(dot(q,Y), dot(q,X));
  float om=5.2*pow(r,-1.5);
  float a=ph/TAU - uT*om*.055;
  // silky mipmapped wound plasma streaks (zero harsh dot aliasing!)
  float s1=texture(uN2, vec2(a*2.5+r*.10, r*.18)).r;
  float s2=texture(uN2, vec2(a*5.5-r*.06, r*.44+.31)).g;
  float s3=texture(uN2, vec2(a*2.0+r*.24, r*.92+.73)).a;
  float streak=clamp(s1*1.38+s2*.88+s3*.30-0.96, 0., 1.55);
  float inner=smoothstep(2.35,3.1,r), outer=1.-smoothstep(7.5,13.5,r);
  float temp=pow(3./r, 1.9);
  vec3 hot=vec3(1.0,.88,.70), warm=vec3(1.0,.47,.12), cool=vec3(.55,.11,.025);
  vec3 c=mix(cool, warm, smoothstep(.10,.42,temp));
  c=mix(c, hot, smoothstep(.45,1.0,temp));
  vec3 tang=normalize(cross(N,q));
  float beta=clamp(sqrt(.5/max(r-1.,.6)),0.,.72);
  float mu=dot(tang, -ray);
  float D=sqrt(1.-beta*beta)/(1.-beta*mu);
  float shift=D*sqrt(max(1.-1./r,.05));
  c*=mix(vec3(1.), vec3(.82,.95,1.35), clamp((shift-1.)*1.6,0.,1.));
  c*=mix(vec3(1.), vec3(1.,.72,.55), clamp((1.-shift)*1.8,0.,1.));
  float I=pow(shift,3.)*(temp*3.6+.12);
  float dens=inner*outer*(.18+streak*1.15);
  alpha=clamp(dens*1.25,0.,.96);
  return c*I*dens*2.3;
}

// colour seen along rd, hole and all
vec3 skyWithHole(vec3 rd, float px){
  float r0=uBHR;
  float ct=dot(rd,uBHDir);
  vec3 side=rd-uBHDir*ct; float st=length(side); side/=max(st,1e-5);
  float b=r0*st;
  float calm=.85*smoothstep(.46,.12,acos(clamp(ct,-1.,1.)))*smoothstep(20.,60.,r0)+.35*smoothstep(1.,.2,acos(clamp(ct,-1.,1.)));
  calm=clamp(calm,0.,.9);
  float edge=34.;
  vec3 glow=vec3(1.,.50,.18)*pow(max(ct,0.),mix(900.,24.,clamp(16./r0,0.,1.)))*.10;
  if(ct<0. || b>edge || (r0>edge && ct<.2)){
    float defl= ct>0. ? 2./max(b,1.) : 2./max(r0,1.)*max(1.+ct,0.)*.5;
    float th=acos(clamp(ct,-1.,1.));
    float th2=max(th-defl*smoothstep(-.2,.6,ct), 0.);
    vec3 d2=uBHDir*cos(th2)+side*sin(th2);
    return spaceSky(d2,px,calm)+glow;
  }
  vec3 p=-uBHDir*r0, v=rd;
  if(r0>edge){ float tc=-dot(p,v); float d2=dot(p,p)-tc*tc; p+=v*max(tc-sqrt(max(edge*edge-d2,0.)),0.); }
  vec3 hv=cross(p,v); float h2=dot(hv,hv);
  vec3 col=vec3(0.); float trans=1.; bool caught=false;
  float jit=0.85;
  float pr2=dot(p,p); vec3 acc=-1.5*h2*p/(pr2*pr2*sqrt(pr2));
  for(int i=0;i<230;i++){
    float r2=dot(p,p), r=sqrt(r2);
    if(r<1.02){ caught=true; break; }
    if(r>edge+.01 && dot(p,v)>0.) break;
    float h=clamp((r-.85)*.16, .035, 2.6)*(i==0?jit:1.);
    v+=acc*h*.5;
    vec3 np=p+v*h;
    float nr2=dot(np,np); acc=-1.5*h2*np/(nr2*nr2*sqrt(nr2));
    v+=acc*h*.5;
    float s0=dot(p,uBHN), s1=dot(np,uBHN);
    if(s0*s1<0.){
      float f=s0/(s0-s1); vec3 q=mix(p,np,f); float qr=length(q);
      if(qr>2.35 && qr<13.5){
        float al; vec3 e=diskLight(q, normalize(v), al);
        col+=trans*e; trans*=1.-al;
        if(trans<.02){ caught=true; break; }
      }
    }
    p=np;
  }
  if(!caught){
    vec3 d=normalize(v);
    float bb=max(b,1.), x=min(bb/edge,1.);
    float rest_=(2.-sqrt(max(1.-x*x,0.))*(2.+x*x))/bb*(r0>edge?1.:.5);
    float da=dot(d,uBHDir), ds=dot(d,side); vec3 off=d-uBHDir*da-side*ds;
    float phi=atan(ds,da)-rest_, m=length(vec2(da,ds));
    d=uBHDir*cos(phi)*m+side*sin(phi)*m+off;
    col+=trans*spaceSky(d,px,calm);
  }
  return col+glow;
}
`;
