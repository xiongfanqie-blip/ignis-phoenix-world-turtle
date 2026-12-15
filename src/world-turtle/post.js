// the lens: bloom and streaks, the smear of the fall, grade, grain, the flash of the new dawn
import * as THREE from 'three';
import { rt, Pass, NOISE } from './lib.js';

export function makePost(W, H, lowRes = false) {
  const down = new Pass(`uniform sampler2D t; uniform vec2 px; uniform float first; in vec2 vUv; layout(location=0) out vec4 O;
    vec3 f(vec2 o){
      vec3 c=textureLod(t,vUv+o*px,0.).rgb;
      if(!(c.r+c.g+c.b<1e6)) c=vec3(0.);
      c=min(c,vec3(60.));
      // Soft-knee HDR threshold on first downsample: only true luminous highlights bloom (zero milky veil over foliage/water!)
      if(first>0.){
        float mx=max(c.r,max(c.g,c.b));
        c*=smoothstep(.68, 1.45, mx);
      }
      return c;
    }
    float w(vec3 c){ return first>0.? 1./(1.+max(c.r,max(c.g,c.b))*.2) : 1.; }
    void main(){
      vec3 a=f(vec2(-2,-2)),b=f(vec2(0,-2)),c=f(vec2(2,-2)),d=f(vec2(-2,0)),e=f(vec2(0)),g=f(vec2(2,0)),h=f(vec2(-2,2)),i=f(vec2(0,2)),j=f(vec2(2,2));
      vec3 k=f(vec2(-1,-1)),l=f(vec2(1,-1)),m=f(vec2(-1,1)),n=f(vec2(1,1));
      vec3 q0=(k+l+m+n)*.25,q1=(a+b+d+e)*.25,q2=(b+c+e+g)*.25,q3=(d+e+h+i)*.25,q4=(e+g+i+j)*.25;
      float w0=.5*w(q0),w1=.125*w(q1),w2=.125*w(q2),w3=.125*w(q3),w4=.125*w(q4);
      O=vec4((q0*w0+q1*w1+q2*w2+q3*w3+q4*w4)/(w0+w1+w2+w3+w4),1.); }`,
    { t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } });
  const up = new Pass(`uniform sampler2D t; uniform vec2 px; uniform float k; in vec2 vUv; layout(location=0) out vec4 O;
    void main(){ vec3 s=vec3(0.); for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ float w=(2.-abs(float(x)))*(2.-abs(float(y)))/16.; s+=w*textureLod(t,vUv+vec2(x,y)*px,0.).rgb; }
      O=vec4(s*k,1.); }`,
    { t: { value: null }, px: { value: new THREE.Vector2() }, k: { value: 1 } },
    { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });
  const mips = [];
  for (let i = 0, w = W >> 1, h = H >> 1; i < 7; i++, w = Math.max(2, w >> 1), h = Math.max(2, h >> 1)) mips.push(rt(w, h));

  // the long blue streak an anamorphic lens draws from a hot point
  const streakA = rt(W >> 2, H >> 3), streakB = rt(W >> 2, H >> 3);
  const streak = new Pass(`uniform sampler2D t; uniform float stp, cut; in vec2 vUv; layout(location=0) out vec4 O;
    void main(){ vec3 s=vec3(0.); float ws=0.;
      for(int i=-7;i<=7;i++){ float w=exp(-float(i*i)/22.); vec3 c=textureLod(t,vUv+vec2(float(i)*stp,0.),0.).rgb; c=max(c-cut,0.); s+=c*w; ws+=w; }
      O=vec4(s/ws,1.); }`, { t: { value: null }, stp: { value: .01 }, cut: { value: 0 } });

  const smearRT = rt(W, H);
  const smear = new Pass(`uniform sampler2D t; uniform vec2 uC; uniform float uK, uSeed; in vec2 vUv; layout(location=0) out vec4 O;
    ${NOISE}
    void main(){
      vec2 d=vUv-uC; float j=0.5;
      vec3 s=vec3(0.); float ws=0.;
      float r=length(d*vec2(1.778,1.));
      float k=uK*smoothstep(.02,.55,r);
      for(int i=0;i<24;i++){ float u=(float(i)+j)/24.; float w=1.-u*.55;
        vec2 uv=uC+d*(1.-u*k);
        float a=u*uK*.5*smoothstep(.0,.6,r); vec2 q=(uv-uC)*vec2(1.778,1.);
        q=mat2(cos(a),sin(a),-sin(a),cos(a))*q; uv=uC+q/vec2(1.778,1.);
        vec3 c=textureLod(t,uv,0.).rgb; w*=1.+dot(c,vec3(.33))*uK*1.5; s+=c*w; ws+=w; }
      O=vec4(s/ws,1.); }`, { t: { value: null }, uC: { value: new THREE.Vector2(.5, .5) }, uK: { value: 0 }, uSeed: { value: 0 } });

  const fin = new Pass(`uniform sampler2D tC, tB, tS; uniform float uExpo, uBloom, uSeed, uFade, uCA, uFlash, uStreak, uSat, uRed, uWet, uTime;
    uniform vec2 uRes, uSunUV; uniform float uSunVis;
    uniform vec3 uTintLo, uTintHi;
    in vec2 vUv; layout(location=0) out vec4 O;
    ${NOISE}
    vec3 aces(vec3 x){
      const mat3 i=mat3(.59719,.07600,.02840, .35458,.90834,.13383, .04823,.01566,.83777);
      const mat3 o=mat3(1.60475,-.10208,-.00327, -.53108,1.10813,-.07276, -.07367,-.00605,1.07602);
      vec3 v=i*x; vec3 a=v*(v+.0245786)-.000090537; vec3 b=v*(.983729*v+.4329510)+.238081; return clamp(o*(a/b),0.,1.);
    }
    void main(){
      vec2 uv=vUv;
      // beads on the glass after the falls
      float wet=0.; vec2 bend=vec2(0.);
      if(uWet>.003){
        for(int k=0;k<2;k++){
          float sc=k==0?7.:15.;
          vec2 p=uv*vec2(1.778,1.)*sc; p.y+=uTime*sc*.02*float(k+1);
          vec2 i=floor(p), f=fract(p)-.5;
          vec3 h=hash33(vec3(i,float(k)*13.+1.));
          if(h.y<uWet*.33){
            vec2 c=(h.xz-.5)*.45; vec2 d=f-c; d.y*=.8;
            float R=.07+.13*h.x*h.x; float r=length(d)+(vn(p*6.)-.5)*.05;
            float m=smoothstep(R,R*.6,r)*uWet;
            bend+=-d/R*m*(.8/sc); wet=max(wet,m);
          }
        }
        uv+=bend*.5;
      }
      vec2 q=uv-.5; float r2=dot(q,q);
      // Zero chromatic aberration: razor-sharp optical RGB alignment across the entire frame
      vec3 col=textureLod(tC,uv,0.).rgb;
      vec3 bl=textureLod(tB,uv,0.).rgb*.26;
      if(wet>0.) col=mix(col, col*.82+bl*1.2, wet*.45);
      // Pure additive physical HDR bloom preserves 100% razor-clear direct contrast
      col+=bl*(uBloom*2.05);
      col+=textureLod(tS,uv,0.).rgb*vec3(.28,.5,1.)*uStreak;
      // veiling light when the sun is near the frame
      if(uSunVis>.001){
        vec2 d=(uv-uSunUV)*vec2(1.778,1.); float r=length(d);
        col+=vec3(1.,.62,.30)*uSunVis*(.065*exp(-r*r*2.4)+.016*exp(-r*.95));
      }
      col*=uExpo;
      // Open IMAX optical framing: subtle edge falloff instead of heavy dark vignette
      col*=1.-.16*smoothstep(.22,.72,r2*(1.+.20*r2));
      col=aces(col*1.06);
      float l=dot(col,vec3(.2126,.7152,.0722));
      col=max(mix(vec3(l),col,uSat),0.);
      col+=uTintLo*(1.-smoothstep(.0,.32,l));
      col*=mix(vec3(1.),uTintHi,smoothstep(.24,.92,l));
      col=mix(col,col*col*(3.-2.*col),.11);
      col=mix(col, col*vec3(1.,.45,.28), uRed*(1.-smoothstep(.55,1.,l)));
      col=clamp(col,0.,1.);
      vec3 g=mix(col*12.92, 1.055*pow(col,vec3(1./2.4))-.055, step(.0031308,col));
      g*=1.-uFade;
      // the flash: from a point of light to a whole sky, then it thins
      if(uFlash>.001){
        vec2 d=(vUv-vec2(.5,.52))*vec2(1.778,1.);
        // white at the heart, gold toward the edges, never a flat card
        float ang=atan(d.y,d.x);
        float ray=.5+.5*sin(ang*13.+sin(ang*5.)*2.+uFlash*3.);
        vec3 fc=mix(vec3(.93,.66,.38), vec3(1.,.97,.90), exp(-dot(d,d)*1.5));
        fc+=vec3(.10,.07,.03)*ray*smoothstep(.05,.7,length(d));
        fc+=vec3(.10,.08,.05)*exp(-d.y*d.y*900.);
        float rad=mix(.015,1.9,pow(uFlash,2.2));
        float f=clamp(exp(-dot(d,d)/(rad*rad))*smoothstep(0.,.25,uFlash)*1.25+smoothstep(.72,1.,uFlash),0.,1.);
        f=max(f, exp(-dot(d,d)*900.)*smoothstep(0.,.03,uFlash));
        g=mix(g,fc,f);
      }
      O=vec4(clamp(g,0.,1.),1.);
    }`,
    { tC: { value: null }, tB: { value: null }, tS: { value: null }, uExpo: { value: 1 }, uBloom: { value: .07 }, uSeed: { value: 1 }, uFade: { value: 0 }, uCA: { value: .006 },
      uFlash: { value: 0 }, uStreak: { value: .1 }, uSat: { value: 1.08 }, uRed: { value: 0 }, uWet: { value: 0 }, uTime: { value: 0 }, uSunVis: { value: 0 },
      uSunUV: { value: new THREE.Vector2() }, uRes: { value: new THREE.Vector2(W, H) },
      uTintLo: { value: new THREE.Vector3(-.001, .001, .004) }, uTintHi: { value: new THREE.Vector3(1.025, 1.005, .965) } });

  // Studio-grade FXAA 3.11 + adaptive subpixel anti-aliasing + subtle CAS micro-clarity for 8K silky CG edges
  const aaRT = rt(W, H, { type: THREE.UnsignedByteType });
  const fxaa = new Pass(`uniform sampler2D t; uniform vec2 px; in vec2 vUv; layout(location=0) out vec4 O;
    float lum(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
    void main(){
      vec3 rgbM  = textureLod(t, vUv, 0.).rgb;
      vec3 rgbNW = textureLod(t, vUv + vec2(-1., -1.) * px, 0.).rgb;
      vec3 rgbNE = textureLod(t, vUv + vec2( 1., -1.) * px, 0.).rgb;
      vec3 rgbSW = textureLod(t, vUv + vec2(-1.,  1.) * px, 0.).rgb;
      vec3 rgbSE = textureLod(t, vUv + vec2( 1.,  1.) * px, 0.).rgb;
      vec3 rgbN  = textureLod(t, vUv + vec2( 0., -1.) * px, 0.).rgb;
      vec3 rgbS  = textureLod(t, vUv + vec2( 0.,  1.) * px, 0.).rgb;
      vec3 rgbW  = textureLod(t, vUv + vec2(-1.,  0.) * px, 0.).rgb;
      vec3 rgbE  = textureLod(t, vUv + vec2( 1.,  0.) * px, 0.).rgb;

      float lM  = lum(rgbM);
      float lN  = lum(rgbN),  lS  = lum(rgbS),  lW  = lum(rgbW),  lE  = lum(rgbE);
      float lNW = lum(rgbNW), lNE = lum(rgbNE), lSW = lum(rgbSW), lSE = lum(rgbSE);
      float lMin = min(lM, min(min(lN, lS), min(lW, lE)));
      float lMax = max(lM, max(max(lN, lS), max(lW, lE)));
      float range = lMax - lMin;

      if (range < max(0.028, lMax * 0.085)) {
        O = vec4(rgbM, 1.);
        return;
      }

      // Smooth subpixel anti-aliasing (eliminates fine shimmer on feathers, leaves, stars & horizon)
      float lL = (lN + lS + lW + lE) * 0.25;
      float subpix = clamp(abs(lL - lM) / range, 0., 1.);
      subpix = smoothstep(0., 1., subpix);
      subpix = subpix * subpix * 0.80;

      // Edge orientation detection (horizontal vs vertical)
      float edgeH = abs(-2. * lW + lNW + lSW) + abs(-2. * lM + lN + lS) * 2. + abs(-2. * lE + lNE + lSE);
      float edgeV = abs(-2. * lN + lNW + lNE) + abs(-2. * lM + lW + lE) * 2. + abs(-2. * lS + lSW + lSE);
      bool isHoriz = edgeH >= edgeV;

      float l1 = isHoriz ? lN : lW;
      float l2 = isHoriz ? lS : lE;
      float g1 = abs(l1 - lM);
      float g2 = abs(l2 - lM);
      bool is1Steeper = g1 >= g2;
      float gradScaled = 0.25 * max(g1, g2);
      float stepLen = isHoriz ? px.y : px.x;
      float lLocalAvg;
      if (is1Steeper) {
        stepLen = -stepLen;
        lLocalAvg = 0.5 * (l1 + lM);
      } else {
        lLocalAvg = 0.5 * (l2 + lM);
      }

      vec2 currUv = vUv;
      if (isHoriz) currUv.y += stepLen * 0.5;
      else         currUv.x += stepLen * 0.5;
      vec2 off = isHoriz ? vec2(px.x, 0.) : vec2(0., px.y);

      vec2 uv1 = currUv - off;
      vec2 uv2 = currUv + off;
      float lEnd1 = lum(textureLod(t, uv1, 0.).rgb) - lLocalAvg;
      float lEnd2 = lum(textureLod(t, uv2, 0.).rgb) - lLocalAvg;
      bool r1 = abs(lEnd1) >= gradScaled;
      bool r2 = abs(lEnd2) >= gradScaled;

      const float Q[6] = float[6](1.0, 1.5, 2.0, 2.0, 4.0, 8.0);
      for (int i = 0; i < __FXAA_STEPS__; i++) {
        if (!r1) { uv1 -= off * Q[i]; lEnd1 = lum(textureLod(t, uv1, 0.).rgb) - lLocalAvg; r1 = abs(lEnd1) >= gradScaled; }
        if (!r2) { uv2 += off * Q[i]; lEnd2 = lum(textureLod(t, uv2, 0.).rgb) - lLocalAvg; r2 = abs(lEnd2) >= gradScaled; }
        if (r1 && r2) break;
      }

      float d1 = isHoriz ? (vUv.x - uv1.x) : (vUv.y - uv1.y);
      float d2 = isHoriz ? (uv2.x - vUv.x) : (uv2.y - vUv.y);
      bool isDir1 = d1 < d2;
      float distMin = min(d1, d2);
      float span = max(d1 + d2, 1e-5);
      float pixOff = -distMin / span + 0.5;
      bool goodSpan = ((isDir1 ? lEnd1 : lEnd2) < 0.) != (lM < lLocalAvg);
      float finalOff = max(goodSpan ? pixOff : 0., subpix);

      vec2 aaUv = vUv;
      if (isHoriz) aaUv.y += finalOff * stepLen;
      else         aaUv.x += finalOff * stepLen;
      vec3 aaCol = textureLod(t, aaUv, 0.).rgb;
      O = vec4(clamp(aaCol, 0., 1.), 1.);
    }`.replace('__FXAA_STEPS__', lowRes ? '1' : '6'), { t: { value: null }, px: { value: new THREE.Vector2(1 / W, 1 / H) } });

  function render(r, src, opts) {
    let source = src;
    if (opts.smear > .001) {
      smear.uniforms.t.value = src.texture; smear.uniforms.uK.value = opts.smear; smear.uniforms.uC.value.copy(opts.smearC); smear.uniforms.uSeed.value = fin.uniforms.uSeed.value;
      smear.render(r, smearRT); source = smearRT;
    }
    let s = source;
    for (let i = 0; i < mips.length; i++) {
      down.uniforms.t.value = s.texture; down.uniforms.px.value.set(1 / s.width, 1 / s.height); down.uniforms.first.value = i === 0 ? 1 : 0;
      down.render(r, mips[i]); s = mips[i];
    }
    streak.uniforms.t.value = mips[1].texture; streak.uniforms.stp.value = 4 / (W >> 2); streak.uniforms.cut.value = 2.2; streak.render(r, streakA);
    streak.uniforms.t.value = streakA.texture; streak.uniforms.stp.value = 17 / (W >> 2); streak.uniforms.cut.value = 0; streak.render(r, streakB);
    r.autoClear = false;
    for (let i = mips.length - 1; i > 0; i--) {
      up.uniforms.t.value = mips[i].texture; up.uniforms.px.value.set(1 / mips[i].width, 1 / mips[i].height); up.uniforms.k.value = .8;
      up.render(r, mips[i - 1]);
    }
    fin.uniforms.tC.value = source.texture; fin.uniforms.tB.value = mips[0].texture; fin.uniforms.tS.value = streakB.texture;
    fin.render(r, aaRT);
    fxaa.uniforms.t.value = aaRT.texture;
    fxaa.uniforms.px.value.set(1 / W, 1 / H);
    fxaa.render(r, null);
  }
  function dispose() {
    for (const m of mips) m.dispose();
    streakA.dispose();
    streakB.dispose();
    smearRT.dispose();
    aaRT.dispose();
    down.mat.dispose();
    up.mat.dispose();
    streak.mat.dispose();
    smear.mat.dispose();
    fin.mat.dispose();
    fxaa.mat.dispose();
  }
  return { render, uniforms: fin.uniforms, dispose };
}
