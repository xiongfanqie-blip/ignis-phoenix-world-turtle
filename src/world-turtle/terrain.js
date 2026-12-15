// the ground on the shell: one grid tile drawn many times, shaded per biome, with its rivers, sea and lava
import * as THREE from 'three';
import { mat, loadRaw } from './lib.js';
import { G, U, COMMON, SHADOW } from './common.js';

export async function loadTerrain() {
  const meta = await (await fetch('/world-turtle/assets/terrain.json')).json();
  const [r, a, b, l] = await Promise.all(['relief', 'ma', 'mb', 'light'].map(n => loadRaw(`/world-turtle/assets/terrain_${n}.bin`)));
  const { nx, nz } = meta;
  const relief = new Float32Array(r), ma = new Uint8Array(a), mb = new Uint8Array(b), lm = new Uint8Array(l);
  const tex = (data, format, type, mips) => {
    const t = new THREE.DataTexture(data, nx, nz, format, type);
    t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = mips; t.anisotropy = mips ? 8 : 1; t.unpackAlignment = 1; t.needsUpdate = true;
    return t;
  };
  G.uRelief.value = tex(relief, THREE.RedFormat, THREE.FloatType, false);
  G.uMA.value = tex(ma, THREE.RGBAFormat, THREE.UnsignedByteType, true);
  G.uMB.value = tex(mb, THREE.RGBAFormat, THREE.UnsignedByteType, true);
  G.uLM.value = tex(lm, THREE.RGBAFormat, THREE.UnsignedByteType, true);
  return { meta, relief, ma, mb, lm, nx, nz };
}

export const TERRAIN_GLSL = `
uniform sampler2D uRelief, uMA, uMB, uLM;
const vec2 TMIN=vec2(-3200.,-4400.); const vec2 TSIZE=vec2(801.,1101.); const float TCELL=8.;
vec2 tuv(vec2 xz){ return ((xz-TMIN)/TCELL+.5)/TSIZE; }
float reliefAt(vec2 xz){ return textureLod(uRelief, tuv(xz), 0.).r; }
`;

const VS = `
in vec3 position;          // x,z in 0..1 of the tile, y = 1 on the skirt
in vec3 aTile;             // tile origin x,z and size
${COMMON}
${TERRAIN_GLSL}
out vec3 vW; out vec3 vW0; out float vSpag;
void main(){
  vec2 xz=aTile.xy+position.xz*aTile.z;
  float rel=reliefAt(xz);
  float y=domeY(xz)+max(rel,0.);
  y-=position.y*(10.+aTile.z*.04);
  vec3 w=vec3(xz.x,y,xz.y);
  vW0=w;
  w=spagify(w,vSpag);
  vW=w;
  gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);
}`;

const FS = `
${COMMON}
${SHADOW}
${TERRAIN_GLSL}
in vec3 vW; in vec3 vW0; in float vSpag;
layout(location=0) out vec4 O;

float nz2(vec2 p, int ch){ vec4 t=texture(uN2,p); return ch==0?t.r:ch==1?t.g:ch==2?t.b:t.a; }
// slope of a tiled noise channel at scale s metres, strength h metres
vec2 bump(vec2 xz, float s, float h){
  vec2 uv=xz/s; float e=1.5/512.;
  float c=textureLod(uN2,uv,0.).g, x=textureLod(uN2,uv+vec2(e,0),0.).g, z=textureLod(uN2,uv+vec2(0,e),0.).g;
  return vec2(x-c,z-c)*h/(e*s);
}
// Mipmapped anisotropic liquid ripple slope: silky distance-filtered waves with zero 1-pixel grain shimmer
vec2 waterBump(vec2 xz, float s, float h){
  vec2 uv=xz/s; float e=2.2/512.;
  float c=texture(uN2,uv).g, x=texture(uN2,uv+vec2(e,0)).g, z=texture(uN2,uv+vec2(0,e)).g;
  return vec2(x-c,z-c)*h/(e*s);
}
vec3 lavaRamp(float t){ return vec3(1.,.16,.012)*pow(t,2.2)*9.+vec3(1.,.55,.08)*pow(clamp(t-.55,0.,1.)*2.2,2.)*10.+vec3(.12,.006,0.)*t; }

void main(){
  vec2 xz=vW0.xz;
  vec2 q=xz/vec2(DA,DB);
  float rr=length(q);
  if(rr>1.0) discard;
  vec2 uv=tuv(xz);
  float rel=textureLod(uRelief,uv,0.).r;
  vec4 ma=texture(uMA,uv), mb=texture(uMB,uv), lm=texture(uLM,uv);
  float wj=ma.r, wd=ma.g, wa=ma.b, ws=ma.a, wv=mb.r, wl=mb.g, lava=mb.b, water=mb.a;
  float baked=lm.r, ao=lm.g, dep=lm.b;
  vec3 V=uCam-vW; float dist=length(V); V/=dist;
  float e=TCELL;
  vec2 g=vec2(reliefAt(xz+vec2(e,0))-reliefAt(xz-vec2(e,0)), reliefAt(xz+vec2(0,e))-reliefAt(xz-vec2(0,e)))/(2.*e);
  vec2 dg=domeGrad(xz);
  vec3 base=normalize(vec3(-g.x-dg.x,1.,-g.y-dg.y));
  vec3 up=normalize(vec3(-dg.x,1.,-dg.y));
  float flat_=clamp(dot(base,up),0.,1.);          // 1 on level ground, 0 on a wall

  float n1=texture(uN2,xz/820.).r, n2=texture(uN2,xz/190.+vec2(.31,.67)).g, n3=texture(uN2,xz/43.).r, n4=texture(uN2,xz/9.5).a;
  float cl=texture(uN2,xz/260.).b;

  bool isWater = water>.5 && lava<.3;
  vec3 col;
  float sh=baked;
  float treeSh = dist<5200. ? sunShadow(vW0+base*1.5, 1.4) : 1.;
  sh*=treeSh;

  if(!isWater){
    // Smooth sculpted macro-relief (zero high-frequency pixel bump grain!)
    float near=1.-smoothstep(500.,1600.,dist);
    vec2 db=vec2(0.);
    db+=bump(xz,150.,2.2)*(wj+wa+ws*1.1+wv*1.0+wl*.35);
    db+=bump(xz,44.,.48)*(wj+wa*.65+ws*.35+wv*1.1+wl*.35+wd*.18);
    // rock faces break into ledges
    float steep=1.-smoothstep(.55,.86,flat_);
    float ledge=0.;
    if(steep>0.){
      float yy=vW0.y*.085+n2*3.2+n3*.9;
      ledge=smoothstep(.0,.35,fract(yy))-smoothstep(.6,1.,fract(yy));
      db+=bump(vec2(xz.x+xz.y,vW0.y*1.7),55.,2.6)*steep;
    }
    // wind ripples on the dunes
    if(wd>.2 && near>0.){
      float ph=(xz.x*.34+xz.y*1.0)*1.35+n3*9.+n2*14.;
      float amp=wd*near*smoothstep(.62,.92,flat_)*(1.-smoothstep(120.,520.,dist));
      db+=vec2(.34,1.)*cos(ph)*(.13+.07*sin(ph*.37))*amp;
    }
    vec3 N=normalize(vec3(base.x-db.x*base.y, base.y, base.z-db.y*base.y));

    // jungle: moss, dark soil, wet black rock
    vec3 cj=mix(vec3(.012,.034,.006), vec3(.045,.095,.014), smoothstep(.35,.7,n3));
    cj=mix(cj, vec3(.07,.045,.022), smoothstep(.55,.75,n2)*.6);
    vec3 cjr=mix(vec3(.038,.040,.034), vec3(.12,.115,.095), ledge*n3);
    cjr=mix(cjr, vec3(.03,.07,.012), smoothstep(.46,.62,n2+n4*.2)*(1.-steep*.45));
    cj=mix(cj,cjr,steep);
    // desert: sand, and banded sandstone where it stands up
    vec3 sand=mix(vec3(.62,.315,.115), vec3(.78,.47,.20), smoothstep(.3,.72,n1));
    sand=mix(sand, vec3(.50,.22,.085), smoothstep(.55,.8,n2)*.5);
    sand*=.92+.16*n4;
    float band=texture(uN2,vec2(vW0.y*.0125+n3*.02, .37)).g;
    float band2=texture(uN2,vec2(vW0.y*.047, .81)).r;
    vec3 stone=mix(vec3(.28,.085,.040), vec3(.60,.30,.14), smoothstep(.3,.7,band));
    stone=mix(stone, vec3(.72,.52,.32), smoothstep(.62,.78,band2)*.7);
    stone*=.75+.5*ledge;
    vec3 cd=mix(sand, stone, 1.-smoothstep(.66,.88,flat_));
    // autumn: gold grass, rust leaf litter
    vec3 ca=mix(vec3(.17,.105,.018), vec3(.30,.20,.035), smoothstep(.35,.68,n3));
    ca=mix(ca, vec3(.22,.045,.008), smoothstep(.52,.72,n2));
    ca=mix(ca, vec3(.07,.09,.015), smoothstep(.55,.75,n1));
    ca*=.7+.6*n4;
    ca=mix(ca, mix(vec3(.085,.075,.065),vec3(.20,.175,.14),ledge), steep);
    // snow over dark rock
    float snowK=smoothstep(.60,.76,flat_+(n3-.5)*.34+(n4-.5)*.16+smoothstep(80.,420.,rel)*.14);
    vec3 rock=mix(vec3(.030,.031,.038), vec3(.13,.115,.11), ledge*smoothstep(.2,.8,n3));
    vec3 snow=mix(vec3(.62,.70,.82), vec3(.86,.88,.92), smoothstep(.3,.7,n2));
    vec3 cs=mix(rock, snow, snowK);
    // volcanic: black basalt and pale ash
    vec3 cv=mix(vec3(.010,.009,.009), vec3(.038,.030,.028), smoothstep(.35,.7,n3));
    cv=mix(cv, vec3(.085,.072,.068), smoothstep(.56,.74,n2)*smoothstep(.7,.95,flat_));
    cv=mix(cv, vec3(.060,.026,.014), smoothstep(.6,.75,n1)*.7);
    cv*=.7+.6*cl;
    // islands: pale sand, then green
    vec3 beach=vec3(.74,.58,.36)*(.85+.3*n4);
    vec3 grass=mix(vec3(.025,.085,.012), vec3(.11,.17,.025), n3);
    vec3 ci=mix(beach, grass, smoothstep(2.5,8.,rel+n3*4.));
    vec3 lime=mix(vec3(.11,.095,.070), vec3(.34,.28,.19), ledge*n3+n4*.25);
    lime=mix(lime, vec3(.022,.065,.012), smoothstep(.46,.66,n3+n4*.25-.1));
    ci=mix(ci, lime, steep);

    float tot=max(wj+wd+wa+ws+wv+wl,.001);
    vec3 alb=(cj*wj+cd*wd+ca*wa+cs*ws+cv*wv+ci*wl)/tot;
    // Silky sculpted canyon & mountain cliffs (smooth sedimentary strata, zero sandy/grainy splatter!)
    if(steep>0.){
      vec2 wc=vec2(xz.x*.83+xz.y*.55, vW0.y);
      float r1=texture(uN2,wc/130.+vec2(.2)).g, r2=texture(uN2,wc/44.+vec2(r1*.3,0.)).r;
      float bed=texture(uN2,vec2(.5+r1*.04, wc.y/140.)).r;
      float rock_=(.62+.46*r2*r1)*(.78+.38*bed);
      alb*=mix(1., rock_, steep*(1.-wd)*(1.-ws*.6));
      float vine=smoothstep(.58,.74,texture(uN2,wc/64.+vec2(.7,.1)).g);
      alb=mix(alb, mix(vec3(.016,.050,.010),vec3(.065,.13,.020),r2), vine*steep*clamp(wj+wl*.8,0.,1.));
      vec3 side=normalize(vec3(base.z,0.,-base.x)+1e-4);
      N=normalize(N+(side*(r2-.5)*.45+vec3(0.,1.,0.)*(bed-.5)*.28)*steep*(1.-wd));
    }
    // damp margins, smooth wet-shore transition (prevents jagged binary water edge), and silt
    alb*=1.-.45*smoothstep(3.5,.3,rel)*(1.-wd)*(1.-ws);
    alb*=1.-.32*smoothstep(.24,.50,water)*(1.-lava);
    alb=mix(alb, alb*1.18+vec3(.01), dep*.35*(1.-wv));
    // the lip of the shell shows stone
    float lip=smoothstep(.962,.99,rr);
    alb=mix(alb, mix(vec3(.07,.055,.04), vec3(.18,.14,.09), ledge*n3+n4*.3), lip);

    float ndl=clamp(dot(N,uSun),0.,1.);
    float wrap=clamp((dot(N,uSun)+.25)/1.25,0.,1.);
    float aoo=mix(1.,ao,.85)*(1.-.35*wj*(1.-steep));
    col=alb*(uSunCol*mix(ndl,wrap*wrap,ws*.35)*sh + hemi(N)*aoo*1.15 + holeLight(N)*aoo);
    // Smooth sunlit valley fill on shaded cliff faces (zero boxy vn3 rock grain!)
    if(steep>0.){
      float turned=1.-ndl*sh;
      float fd=clamp(dot(N,normalize(vec3(.45,.55,.70)))*1.4-.10,0.,1.);
      vec3 fillC=(uSkyCol*1.45+uSunCol*.08+vec3(.018,.038,.024))*(.22+.95*fd*fd);
      col+=(alb*1.35+.004)*fillC*steep*turned*(wj+wl*.5+wa*.4+ws*.30)/tot*(.55+.45*aoo);
    }
    // light bounced off sand and rock in shadow
    col+=alb*uSunCol*.08*aoo*(wd+wa*.4)*(1.-sh*.7);
    // Silky velvet snow: soft glacial-blue shadow subsurface + smooth grazing sunlight sheen (zero pixel sparkle!)
    if(ws>.3){
      float snk=snowK*ws;
      col+=vec3(.035,.075,.17)*snk*(1.-sh)*aoo;
      float snowRim=pow(1.-clamp(dot(N,V),0.,1.),3.2);
      col+=uSunCol*snowRim*.22*snk*sh;
    }
    // sand's grazing sheen
    if(wd>.3){ float rim_=pow(1.-clamp(dot(N,V),0.,1.),3.); col+=vec3(.6,.36,.18)*rim_*wd*sh*.5*smoothstep(.6,.9,flat_); }

    // lava
    float glow=textureLod(uMB,uv,4.).b;
    if(wv>.02||lava>.02){
      col+=vec3(1.,.20,.03)*glow*(2.4*(.5+.5*N.y))*(alb*6.+.03);
      // cracks in the cooled plain near the flows
      vec3 vc=voro(xz/17.+vec2(n3*1.4,n4*.8));
      float crack=smoothstep(.07,.0,vc.y)*smoothstep(.0,.20,glow)*wv*smoothstep(.45,.75,n2);
      col+=lavaRamp(.55+.25*sin(uT*1.7+vc.z*20.))*crack*.45;
      if(lava>.05){
        vec2 flow=-normalize(g+vec2(1e-4))*uT*3.2;
        vec2 p=xz+flow;
        float warp=texture(uN2,p/90.).r;
        vec3 v1=voro(p/12.+warp*2.4);
        float heat=texture(uN2,(p+flow*.6)/52.).g;
        float cr=smoothstep(.20,.0,v1.y);
        float temp=clamp(cr*(.55+heat*.75)+smoothstep(.52,.78,heat)*.75+(lava-.7)*.35-.02,0.,1.);
        temp=mix(temp, clamp(.3+heat*.55,0.,1.), smoothstep(700.,1900.,dist));
        vec3 crust=vec3(.014,.008,.006)*(uSkyCol*2.+uSunCol*ndl*.4);
        vec3 lc=crust+lavaRamp(temp);
        col=mix(col,lc,smoothstep(.12,.55,lava));
      }
    }
  } else {
    // ---- crystal-clear silky water (mipmapped ripples, translucent jade/turquoise depth, zero grain)
    float lagoon=wl;
    float oasis=step(40.,rel);
    float depth= oasis>0.? 2.5 : max(-rel,.05);
    float rough=mix(.46,.95,lagoon);
    vec2 w1=waterBump(xz+vec2(uT*2.8,uT*1.5),66.,.28), w2=waterBump(xz-vec2(uT*1.7,-uT*2.3),22.,.075), w3=waterBump(xz+vec2(-uT*.8,uT*1.2),10.5,.014);
    vec2 wg=(w1+w2*(1.-smoothstep(650.,2200.,dist))+w3*(1.-smoothstep(110.,420.,dist)))*rough;
    vec3 N=normalize(vec3(up.x-wg.x, up.y, up.z-wg.y));
    float nv=clamp(dot(N,V),.02,1.);
    float F=.022+.978*pow(1.-nv,5.);
    vec3 R=reflect(-V,N); if(dot(R,up)<.02) R=normalize(R+up*(.04-dot(R,up)));
    vec3 refl=skySoft(R)*1.08;
    // walk the mirrored ray until it meets a bank or the trees on it
    if(lagoon<.85){
      vec3 rp=vec3(vW0.x, vW0.y+.5, vW0.z); float stp=3.;
      float hit=0., hh=0., hz=0.;
      for(int i=0;i<10;i++){
        rp+=R*stp; stp*=1.42;
        vec2 ru=tuv(rp.xz);
        float rh=textureLod(uRelief,ru,0.).r;
        vec4 m=textureLod(uMA,ru,0.);
        float wat=textureLod(uMB,ru,1.).a;
        float canopy=(m.r*19.+m.b*13.+m.a*5.)*(1.-smoothstep(.05,.5,wat))*(.58+.78*texture(uN2,rp.xz/42.).b);
        float ra=rp.y-domeY(rp.xz);
        if(ra<max(rh,0.)+canopy){ hit=1.; hh=clamp((ra-rh)/max(canopy,1.),0.,1.); hz=canopy; break; }
      }
      if(hit>0.){
        vec3 leafC=mix(vec3(.012,.032,.006), vec3(.14,.052,.008), wa/(wa+wj+.001));
        leafC=mix(leafC, vec3(.18,.092,.042), wd);
        leafC=mix(leafC, vec3(.10,.11,.14), ws);
        float mot=texture(uN2,(rp.xz+vec2(rp.y*2.))/28.).g;
        vec3 bankCol=leafC*(.48+1.55*hh*sh)*(.48+1.15*mot)*(1.+1.15*sh);
        refl=mix(refl, bankCol, .90*(1.-lagoon));
      }
    }
    // crystal-clear underwater floor refraction (clamped depth prevents over-warping in deep ocean)
    float rDep=min(depth, 10.);
    vec2 floorXZ=xz - V.xz/max(V.y,.28)*rDep*.50 + wg*rDep*1.25;
    float fn=texture(uN2,floorXZ/48.).r, fn2=texture(uN2,floorXZ/13.).b;
    vec3 sandF=mix(vec3(.60,.51,.33), vec3(.75,.66,.46), fn);
    vec3 coral=mix(vec3(.22,.085,.07), vec3(.11,.17,.07), texture(uN2,floorXZ/26.).g);
    vec3 floorC=mix(sandF, coral, smoothstep(.50,.62,fn)*smoothstep(.45,.7,fn2)*lagoon);
    floorC=mix(vec3(.16,.13,.085), floorC, lagoon);
    // luminous sunlit caustic net
    vec2 cp=floorXZ/7.5; cp+=vec2(texture(uN2,cp/9.+uT*.021).r, texture(uN2,cp/9.-uT*.017).g)*2.4;
    float ca1=1.-abs(sin(cp.x*2.0+uT*.85)+sin(cp.y*1.75-uT*.65))*.5;
    float caus=pow(clamp(ca1,0.,1.),4.5)*(1.-smoothstep(240.,1050.,dist));
    floorC*=(uSunCol*max(uSun.y*.85,.24)*sh*(1.+caus*2.6*exp(-depth*.16))+uSkyCol*1.12);
    vec3 absorb=mix(vec3(.34,.145,.135), vec3(.28,.044,.040), lagoon);
    vec3 deep=mix(vec3(.014,.056,.054), vec3(.006,.145,.205), lagoon);
    deep=mix(deep, vec3(.008,.125,.135), oasis);
    vec3 trans=exp(-absorb*depth*1.05);
    vec3 body=floorC*trans + deep*(1.-trans)*(uSunCol*.62*sh+uSkyCol*2.45);
    col=mix(body, refl*mix(vec3(1.04),vec3(.72,.92,1.02),lagoon), F*mix(.92,.52,lagoon));
    // Silky dual-lobe cinema water specular (eliminates 1-pixel HDR sparkle sand/grain)
    vec3 H=normalize(V+uSun);
    float ndh=max(dot(N,H),0.);
    float gl=pow(ndh,240.)*10.5 + pow(ndh,42.)*1.25;
    col+=uSunCol*gl*sh*F;
    col+=holeLight(N)*F*.6;
    // soft lacy foam at the shore and on the reef
    float fo=texture(uN2,xz/16.+vec2(uT*.04,-uT*.025)).g*.62+texture(uN2,xz/6.8-vec2(uT*.07)).r*.38;
    float shore=smoothstep(1.7,.15,depth)*(1.-oasis);
    float surf=smoothstep(.75,1.,sin(depth*3.0-uT*1.9+fo*6.2)*.5+.5)*smoothstep(5.,1.,depth)*lagoon;
    float foam=clamp((shore*.85*mix(.42,1.,lagoon)+surf*.65)*smoothstep(.42,.78,fo),0.,1.)*.78;
    col=mix(col, vec3(.84,.91,.94)*(uSunCol*.35*sh+uSkyCol*.90), foam);
    // lava lies against the water at the north shore
    col+=vec3(1.,.2,.03)*textureLod(uMB,uv,5.).b*.6*F*8.;
  }
  col=fallTint(col,vSpag);
  O=vec4(col,1.);
}`;

function tileGeometry(n) {
  const pos = [], idx = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) pos.push(i / n, 0, j / n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  // a skirt hides the seams between levels of detail
  const edge = (list, flip) => {
    const base = pos.length / 3;
    for (const [x, z] of list) pos.push(x, 1, z);
    for (let k = 0; k < list.length - 1; k++) {
      const top0 = Math.round(list[k][1] * n) * (n + 1) + Math.round(list[k][0] * n);
      const top1 = Math.round(list[k + 1][1] * n) * (n + 1) + Math.round(list[k + 1][0] * n);
      const s0 = base + k, s1 = base + k + 1;
      if (flip) idx.push(top0, s0, top1, top1, s0, s1); else idx.push(top0, top1, s0, top1, s1, s0);
    }
  };
  const seq = [...Array(n + 1).keys()].map(i => i / n);
  edge(seq.map(u => [u, 0]), false); edge(seq.map(u => [u, 1]), true);
  edge(seq.map(u => [0, u]), true); edge(seq.map(u => [1, u]), false);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

export async function make(ctx) {
  const T = ctx.terrain;
  const TILE = 200;
  const tiles = [];
  const dome = (x, z) => { const r2 = (x / 3000) ** 2 + (z / 4200) ** 2; const r = Math.sqrt(r2); return r < 1 ? 950 * (1 - r2) * (1 + .35 * r2) : -2.7 * 950 * (r - 1); };
  const cell = T.meta?.cell || 8;
  const rel = (x, z) => {
    const i = Math.round((x + 3200) / cell), j = Math.round((z + 4400) / cell);
    return (i < 0 || j < 0 || i >= T.nx || j >= T.nz) ? 0 : T.relief[j * T.nx + i];
  };
  for (let z = -4200; z < 4200; z += TILE) for (let x = -3000; x < 3000; x += TILE) {
    const cx = Math.max(x, Math.min(0, x + TILE)), cz = Math.max(z, Math.min(0, z + TILE));
    if ((cx / 3000) ** 2 + (cz / 4200) ** 2 > 1) continue;
    let lo = 1e9, hi = -1e9;
    for (let j = 0; j <= 10; j++) for (let i = 0; i <= 10; i++) {
      const px = x + i * TILE / 10, pz = z + j * TILE / 10, y = dome(px, pz) + Math.max(rel(px, pz), 0);
      lo = Math.min(lo, y); hi = Math.max(hi, y);
    }
    const box = new THREE.Box3(new THREE.Vector3(x - 16, lo - 120, z - 16), new THREE.Vector3(x + TILE + 16, hi + 180, z + TILE + 16));
    tiles.push({ x, z, box });
  }
  const material = mat(VS, FS, U(), { side: THREE.DoubleSide });
  const levels = [[50, 1100], [25, 2600], [12, 1e12]].map(([n, far]) => {
    const g = tileGeometry(n);
    const attr = new THREE.InstancedBufferAttribute(new Float32Array(tiles.length * 3), 3);
    attr.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aTile', attr);
    const mesh = new THREE.Mesh(g, material);
    mesh.frustumCulled = false;
    return { mesh, attr, far, count: 0 };
  });
  const group = new THREE.Group();
  levels.forEach(l => group.add(l.mesh));
  const frustum = new THREE.Frustum(), pm = new THREE.Matrix4(), p = new THREE.Vector3();

  return {
    solid: group,
    update(t, s, camera) {
      pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(pm, THREE.WebGLCoordinateSystem, true);
      for (const l of levels) l.count = 0;
      const falling = s.spag > 0;
      for (const tl of tiles) {
        if (!falling && !frustum.intersectsBox(tl.box)) continue;
        const d = tl.box.distanceToPoint(camera.position);
        const l = levels.find(q => d < q.far);
        l.attr.array.set([tl.x, tl.z, TILE], l.count * 3); l.count++;
      }
      for (const l of levels) {
        l.mesh.geometry.instanceCount = l.count; l.mesh.visible = l.count > 0;
        l.attr.clearUpdateRanges(); l.attr.addUpdateRange(0, Math.max(3, l.count * 3)); l.attr.needsUpdate = true;
      }
    },
  };
}
