// 原創 shader（v2 靛藍墨與金漆）。
// 粒子頂點 shader 算位置，寫進密度場：R=墨密度，G=金漆密度，B=深度加權。
// 合成 shader 再把密度場門檻化成液態墨與金屬金漆，並在螢幕空間用射線算出世界背景。

export const particleVert = /* glsl */ `
precision highp sampler2D;
uniform float uT, uP, uPx, uMaxPt, uSizeK, uGoldK;
uniform float uWrite, uGlyphS, uTipOn;
uniform vec2 uTip;
uniform vec3 uGlyphC, uImpact;
uniform vec3 uG[5];
uniform vec3 uGT[5];
uniform sampler2D uPath;
attribute vec4 aSeed;
attribute vec4 aSeed2;
attribute vec4 aTgt;
attribute float aGroup;
varying float vGold;
varying float vW;
varying float vDepth;
varying float vAng;
varying float vTilt;

const float PIMP = 0.225;

float h(float x){ return fract(sin(x*127.1+11.7)*43758.5453); }
vec3 flow(vec3 p, float t){
  return vec3(sin(p.y*0.9+t*0.7)+0.8*sin(p.z*0.55-t*0.5),
              sin(p.z*0.8+t*0.6)+0.8*sin(p.x*0.5+t*0.4),
              sin(p.x*0.85-t*0.5)+0.8*sin(p.y*0.6+t*0.8));
}
vec3 sph(vec4 s){
  float z = s.x*2.0-1.0; float a = s.y*6.2831853; float r = sqrt(max(0.0,1.0-z*z));
  return vec3(r*cos(a), z, r*sin(a));
}
vec3 P(float p){
  float f = clamp(p, 0.0, 1.0)*511.0;
  int i = int(floor(f));
  vec3 a = texelFetch(uPath, ivec2(i,0), 0).xyz;
  vec3 b = texelFetch(uPath, ivec2(min(i+1,511),0), 0).xyz;
  return mix(a, b, fract(f));
}
// 旋度雜訊：用「向量勢」的解析旋度，天生無散度，位移起來像不可壓縮的水流
vec3 curl1(vec3 p, float t){
  float A = p.y*1.1 + p.z*0.7 + t*0.31;
  float B = p.z*1.3 + p.x*0.6 + t*0.23 + 1.7;
  float C = p.x*1.2 + p.y*0.9 + t*0.27 + 3.1;
  float ca = cos(A), cb = cos(B), cc = cos(C);
  return vec3(0.9*cc - 1.3*cb, 0.7*ca - 1.2*cc, 0.6*cb - 1.1*ca);
}
vec3 curlN(vec3 p, float t){
  return curl1(p, t) + 0.5*curl1(p*2.1 + 5.0, t*1.3) + 0.25*curl1(p*4.3 + 11.0, t*1.7);
}
float gapF(float z, float y){ return 2.4 + 1.0*sin(z*0.55) + 0.8*sin(y*0.5 + z*0.3); }
vec3 dropC(float pp){
  vec3 Q0 = P(PIMP + 0.025);
  if (pp < PIMP) {
    float tt = clamp((pp-0.19)/(PIMP-0.19), 0.0, 1.0);
    return vec3(Q0.x, 12.0*(1.0 - tt*tt), Q0.z);
  }
  vec3 Q = P(pp + 0.025);
  float k = smoothstep(PIMP, PIMP+0.02, pp);
  return vec3(mix(Q0.x, Q.x+0.7, k), mix(0.0, Q.y-0.4, k), mix(Q0.z, Q.z, k));
}

void main(){
  vec3 pos = vec3(0.0);
  float size = 1.0, wgt = 1.0, gold = 0.0;
  float t = uT;
  float g = aGroup + 0.5;
  float tw = 0.5 + 0.5*sin(t*1.7 + aSeed2.x*60.0);

  if (g < 1.0) {
    // 0 硯池水面的墨紋（漂染花紋），再用旋度雜訊在水面上捲出細絲
    vec3 O = P(0.07);
    vec2 oc = O.xz + vec2(-5.0, -9.0);
    float arm = floor(aSeed.w*7.0);
    float r = 1.0 + pow(aSeed.x, 1.2)*38.0;
    float ang = arm*0.8976 + r*0.21 + t*0.03 + sin(r*1.3 + t*0.3)*0.1;
    float off = (aSeed.y-0.5)*(0.25 + r*0.03);
    pos = vec3(oc.x + cos(ang)*(r+off), 0.01, oc.y + sin(ang)*(r+off));
    vec3 cv = curlN(vec3(pos.x, 0.0, pos.z)*0.3, t*0.15);
    pos.xz += cv.xz*(0.6 + r*0.05);
    size = 0.34 + 0.25*aSeed2.x;
    wgt = 0.7*(1.0 - smoothstep(0.2, 0.26, uP));
  } else if (g < 2.0) {
    // 1 墨滴與擴散：墨滴落水後，粒子依「強度」被旋度流拉開，強的拉成細絲，弱的留在本體
    float trail = smoothstep(PIMP, PIMP+0.015, uP);
    float lam = aSeed.w*aSeed.w*0.05*trail;
    vec3 D = dropC(uP - lam);
    vec3 d = sph(aSeed);
    float r = sqrt(aSeed2.w)*0.9*(1.0 - 0.8*lam/0.05);
    vec3 base = d*r;
    if (uP < PIMP) { base.y *= 1.5; base.xz *= 0.85; }
    float dev = smoothstep(PIMP, PIMP+0.12, uP);
    float s = pow(aSeed.z, 2.2);
    vec3 pp = D + base;
    pos = pp + curlN(pp*0.45 + vec3(0.0,0.0,aSeed2.y), t*0.22)*(dev*s*6.5 + lam*45.0*s + 0.12);
    size = 0.38 + 0.2*(1.0-s);
    wgt = smoothstep(0.18, 0.2, uP) * (1.0 - smoothstep(0.345, 0.37, uP)) * mix(1.0, 0.55, s);
  } else if (g < 3.0) {
    // 2 漣漪
    float rr = (1.0 + smoothstep(PIMP, 0.31, uP)*34.0) * (0.35 + 0.65*fract(floor(aSeed2.x*4.0)*0.25 + 0.1));
    float a = aSeed.x*6.2831853;
    pos = vec3(uImpact.x + cos(a)*rr, 0.02, uImpact.z + sin(a)*rr);
    size = 0.5;
    wgt = smoothstep(PIMP, PIMP+0.01, uP) * (1.0 - smoothstep(0.24, 0.31, uP));
  } else if (g < 4.0) {
    // 3 水中長絲帶：沿路徑拉長，兩端收尖，越往尾端被旋度流捲得越厲害
    float k = floor(aSeed.w*6.0); float kh = h(k+1.3);
    float s = aSeed.x;
    float ps = mix(0.322, 0.52, s);
    vec3 Q = P(ps);
    float ang = k*1.047 + ps*55.0*(0.6+0.4*kh) + t*0.12*(kh-0.5);
    float rad = 3.6 + 3.0*kh + 1.5*sin(ps*40.0 + k*2.0);
    vec3 center = Q + vec3(cos(ang)*rad, sin(ang)*rad*0.75, 0.0);
    float twa = ang + 1.5708 + sin(ps*30.0 + k)*1.0;
    vec2 dir = vec2(cos(twa), sin(twa));
    float w = (aSeed.y-0.5)*2.0;
    float W = (0.28 + 0.35*h(k+9.0))*pow(max(sin(3.14159*s), 0.0), 0.7);
    pos = center + vec3(dir*w*W, (aSeed.z-0.5)*0.15);
    float tailK = smoothstep(0.25, 1.0, s);
    pos += curlN(pos*0.3, t*0.22)*(0.04 + 0.22*tailK + 3.0*tailK*pow(aSeed2.w, 4.0));
    size = 0.6 + 0.25*aSeed2.y;
    wgt = smoothstep(0.0, 0.12, W) * 0.5;
  } else if (g < 5.0) {
    // 4 裂縫兩側的墨牆（像垂掛的墨幕，邊緣被旋度流吹得飄動）
    float ps = mix(0.49, 0.69, aSeed.x);
    vec3 Q = P(ps);
    float side = aSeed2.x > 0.5 ? 1.0 : -1.0;
    float y = (aSeed.z-0.5)*17.0;
    float r = pow(aSeed2.y, 3.0)*6.0;
    float zz = Q.z + (aSeed.y-0.5)*0.8;
    float gp = gapF(zz, y);
    pos = vec3(Q.x + side*(gp + r), Q.y + y, zz);
    pos += curlN(pos*0.22, t*0.18)*(0.18 + 0.35*r);
    size = 1.05;
    wgt = smoothstep(0.49, 0.515, ps)*(1.0 - smoothstep(0.665, 0.69, ps)) * 1.5;
  } else if (g < 6.0) {
    // 5 墨雲星河：幾層薄紗狀的旋臂盤，用旋度雜訊折出皺褶與細絲
    vec3 N = P(0.75);
    float r = pow(aSeed.w, 0.7)*46.0;
    float a = aSeed.x*6.2831853 + r*0.1 + t*0.05/(1.0 + r*0.05);
    float sheet = floor(aSeed2.z*5.0) - 2.0;
    vec3 q = vec3(cos(a)*r, sheet*(1.6 + r*0.12) + (aSeed.y-0.5)*0.8, sin(a)*r);
    float ct = cos(0.6), st = sin(0.6);
    q = vec3(q.x*ct - q.y*st, q.x*st + q.y*ct, q.z);
    pos = N + q + curlN(q*0.13, t*0.16)*(3.0 + 0.1*r);
    size = 1.5 + 0.7*aSeed2.y;
    float m = curl1(q*0.1 + vec3(0.0, t*0.04, 0.0), t*0.2).x + 0.6*curl1(q*0.27, t*0.3).y;
    wgt = 0.8*smoothstep(-0.6, 0.8, m) * smoothstep(0.62, 0.7, uP) * (1.0 - smoothstep(0.84, 0.88, uP));
  } else if (g < 7.0) {
    // 6 寫字用的墨（目標點來自字形取樣）
    vec3 Cg = uGlyphC;
    vec3 tgt = Cg + vec3((aTgt.x-0.5)*uGlyphS, (0.5-aTgt.y)*uGlyphS, 0.0) + (aSeed.xyz-0.5)*vec3(0.14,0.14,0.3);
    float rev = aTgt.z;
    float q = clamp((uWrite*1.1 - rev)*12.0, 0.0, 1.0);
    float qs = q*q*(3.0-2.0*q);
    vec3 sc = Cg + sph(aSeed2)*vec3(14.0,9.0,8.0)*(0.4+0.6*aSeed2.w) + vec3(0.0,0.0,6.0);
    sc += flow(sc*0.3, t*0.6)*2.0;
    pos = mix(sc, tgt, qs) + flow(tgt*0.35, t*0.9)*(1.0-qs)*qs*3.0;
    size = 0.26 + 0.1*aTgt.w;
    wgt = 1.8 * step(0.5, aTgt.w) * (0.15 + 0.85*smoothstep(0.0, 0.2, q)) * smoothstep(0.8, 0.86, uP);
  } else if (g < 8.0) {
    // 7 轉場墨環
    int gi = int(floor(aSeed.w*4.999));
    vec3 G = uG[gi]; vec3 T = uGT[gi];
    vec3 N = normalize(cross(T, vec3(0.0,1.0,0.001)));
    vec3 B = cross(T, N);
    float a = aSeed.x*6.2831853 + t*0.15;
    float rad = 2.0 + 6.5*pow(aSeed.y, 1.4);
    float al = (aSeed.z-0.5)*7.0;
    pos = G + N*cos(a)*rad + B*sin(a)*rad*0.8 + T*al;
    pos += curlN(pos*0.3, t*0.3)*(0.8 + 1.4*aSeed2.y);
    size = (1.0 + aSeed2.x*0.7) * ((gi==2 || gi==3) ? 0.22 : 1.0);
    float pk = (float(gi)+1.0)/6.0;
    wgt = 1.0 - smoothstep(0.02, 0.07, abs(uP - pk));
    gold = (gi==2 || gi==3) ? 1.0 : 0.0;
    if (gold > 0.5) wgt *= 0.3; else wgt *= 0.75;
  } else if (g < 9.0) {
    // 8 硯池水面的金粉
    gold = 1.0;
    vec3 O = P(0.06);
    pos = vec3(O.x + (aSeed.x-0.5)*50.0, 0.03, O.z + (aSeed.y-0.5)*70.0 - 15.0);
    pos.x += sin(t*0.05 + aSeed.z*20.0)*0.8; pos.z += cos(t*0.04 + aSeed.w*20.0)*0.8;
    pos.y += 0.02*sin(t*0.6 + aSeed.z*40.0);
    size = 0.1 + 0.07*aSeed2.y;
    wgt = (1.0 - smoothstep(0.2, 0.26, uP)) * (0.5 + 0.5*tw);
  } else if (g < 10.0) {
    // 9 沿路徑懸浮的金粉
    gold = 1.0;
    float ps = mix(0.2, 0.85, aSeed.x);
    vec3 Q = P(ps);
    vec3 off = sph(aSeed2)*pow(aSeed.w, 0.7)*9.0;
    pos = Q + off + flow(Q*0.2 + off*0.15, t*0.3)*0.8;
    size = 0.1 + 0.09*aSeed2.x;
    wgt = (0.5 + 0.5*tw) * step(pos.y, -0.4);
  } else if (g < 11.0) {
    // 10 金漆填縫的細紋
    gold = 1.0;
    float k = floor(aSeed.w*16.0);
    float side = mod(k, 2.0) < 0.5 ? 1.0 : -1.0;
    float pc = mix(0.5, 0.675, h(k+7.0));
    vec3 Q = P(pc);
    float y0 = (h(k+1.0)-0.5)*16.0;
    float a = h(k+3.0)*6.2831853;
    float L = 6.0 + 9.0*h(k+5.0);
    float v = aSeed.x;
    float tri = abs(fract(v*9.0 + k)*2.0 - 1.0);
    vec2 dir = vec2(cos(a), sin(a));
    vec2 prp = vec2(-dir.y, dir.x);
    vec2 yz = dir*v*L + prp*(tri-0.5)*1.5;
    float y = y0 + yz.x;
    float zz = Q.z + yz.y*1.4;
    pos = vec3(Q.x + side*(gapF(zz, y) + 0.12), Q.y + y, zz);
    float grow = smoothstep(0.5, 0.62, uP);
    size = 0.15;
    wgt = step(v, grow*1.05) * (1.0 - smoothstep(0.66, 0.69, uP)) * smoothstep(0.49, 0.5, uP);
  } else if (g < 12.0) {
    // 11 星點般的金粉
    gold = 1.0;
    vec3 N = P(0.75);
    vec3 d = sph(aSeed);
    float R = 14.0 + pow(aSeed.w, 0.6)*90.0;
    float a = t*0.01;
    d = vec3(d.x*cos(a) - d.z*sin(a), d.y, d.x*sin(a) + d.z*cos(a));
    pos = N + d*R*vec3(1.0, 0.6, 1.0);
    size = 0.3 + 0.3*aSeed2.x;
    wgt = (0.45 + 0.55*tw) * smoothstep(0.62, 0.7, uP) * (1.0 - smoothstep(0.84, 0.88, uP));
  } else {
    // 12 寫字時的金光與筆尖
    gold = 1.0;
    vec3 Cg = uGlyphC;
    if (aSeed2.z > 0.72) {
      float a = aSeed.x*6.2831853 + t*3.0;
      vec2 tp = vec2((uTip.x-0.5)*uGlyphS, (0.5-uTip.y)*uGlyphS);
      pos = Cg + vec3(tp + vec2(cos(a), sin(a))*aSeed.y*0.5, (aSeed.z-0.5)*0.4);
      size = 0.2 + 0.2*aSeed.w;
      wgt = uTipOn;
    } else {
      vec3 tgt = Cg + vec3((aTgt.x-0.5)*uGlyphS, (0.5-aTgt.y)*uGlyphS, 0.25) + (aSeed.xyz-0.5)*vec3(0.12,0.12,0.2);
      float age = uWrite*1.1 - aTgt.z;
      float win = smoothstep(0.0, 0.02, age)*(1.0 - smoothstep(0.05, 0.16, age));
      float done = smoothstep(0.99, 1.1, uWrite*1.1);
      pos = tgt;
      size = 0.12 + 0.08*aSeed.w;
      wgt = step(0.5, aTgt.w) * (win + done*0.22*tw);
    }
    wgt *= smoothstep(0.8, 0.86, uP);
  }

  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  float ps = size * uSizeK * (gold > 0.5 ? uGoldK : 1.0) * uPx / max(0.001, -mv.z);
  float psc = min(ps, uMaxPt);
  gl_PointSize = wgt > 0.001 ? psc : 0.0;
  vGold = gold;
  vAng = aSeed.w*6.2831853 + t*0.4*(aSeed2.y-0.5);
  vTilt = 0.5 + 0.5*sin(t*(1.0 + aSeed.z*2.0) + aSeed2.y*40.0);
  float far = 1.0 - smoothstep(60.0, 115.0, -mv.z);
  float nearF = gold > 0.5 ? smoothstep(0.8, 3.5, -mv.z) : smoothstep(0.5, 2.6, -mv.z);
  vW = wgt * mix(1.0, 0.55, smoothstep(uMaxPt*0.6, uMaxPt*1.6, ps)) * far * nearF;
  vDepth = clamp(-mv.z/110.0, 0.0, 1.0);
}`;

export const particleFrag = /* glsl */ `
precision highp float;
varying float vGold;
varying float vW;
varying float vDepth;
varying float vAng;
varying float vTilt;
uniform float uWeight;
void main(){
  vec2 c = gl_PointCoord*2.0-1.0;
  float r2 = dot(c,c);
  if (r2 > 1.0) discard;
  if (vGold > 0.5) {
    // 金箔碎片：旋轉的細長不規則小片，邊緣偏硬
    float ca = cos(vAng), sa = sin(vAng);
    vec2 q = vec2(ca*c.x + sa*c.y, -sa*c.x + ca*c.y);
    q.x += q.y*0.45;
    float shape = 1.0 - smoothstep(0.62, 0.8, max(abs(q.x), abs(q.y)*1.9));
    float w = shape * vW * uWeight * 4.2;
    gl_FragColor = vec4(0.0, w, 0.0, w*vTilt);
  } else {
    // 墨：柔和的高斯狀核，靠大量重疊累積成體積密度
    float w = exp(-r2*3.2) * vW * uWeight;
    gl_FragColor = vec4(w, 0.0, w*vDepth, 0.0);
  }
}`;

export const quadVert = /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export const compFrag = /* glsl */ `
precision highp float;
uniform sampler2D tField;
uniform vec2 uTexel;
uniform float uT, uAspect, uPaper, uGlow, uNeb, uWipe, uTanH, uRippleR, uRippleA;
uniform vec3 uCamPos, uCamR, uCamU, uCamF;
uniform vec2 uImpact;
varying vec2 vUv;

float hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){
  vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y);
}
float fbm(vec2 p){ float s=0.0,a=0.5; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=p*2.03+7.1; a*=0.5; } return s; }

const vec3 LD = vec3(-0.35,0.5,-0.8);

float surfH(vec2 p){
  float hh = 0.02*(vnoise(p*1.5 + uT*0.08) + 0.5*vnoise(p*3.7 - uT*0.1));
  float r = length(p - uImpact);
  hh += sin((r - uRippleR)*1.8)*exp(-abs(r - uRippleR)*0.35)*uRippleA*0.35;
  return hh;
}
// 水的底色偏亮：乳白到淡青靛，墨才會以「吸收光」的方式顯色
vec3 skyCol(vec3 rd){
  float hq = clamp(rd.y,0.0,1.0);
  vec3 c = mix(vec3(0.90,0.94,0.94), vec3(0.50,0.66,0.78), pow(hq,0.45));
  vec3 L = normalize(LD);
  float gg = max(dot(rd,L),0.0);
  c += vec3(1.0,0.93,0.78)*(pow(gg,1200.0)*0.7 + pow(gg,14.0)*0.1);
  return c;
}
vec3 above(vec3 ro, vec3 rd){
  if (rd.y >= -0.001) return skyCol(vec3(rd.x, abs(rd.y), rd.z));
  float tH = -ro.y/rd.y;
  vec2 hp = ro.xz + rd.xz*tH;
  float e = 0.06;
  float h0 = surfH(hp), hx = surfH(hp+vec2(e,0.0)), hz = surfH(hp+vec2(0.0,e));
  vec3 n = normalize(vec3(-(hx-h0)/e*2.0, 1.0, -(hz-h0)/e*2.0));
  vec3 rf = reflect(rd, n); rf.y = abs(rf.y);
  float fres = 0.04 + 0.96*pow(1.0 - max(dot(-rd,n),0.0), 5.0);
  vec3 waterC = vec3(0.50,0.70,0.76);
  vec3 col = mix(waterC, skyCol(rf), fres);
  float fog = 1.0 - exp(-tH*0.01);
  return mix(col, vec3(0.80,0.88,0.89), fog*0.6);
}
vec3 under(vec3 ro, vec3 rd){
  float dk = exp(ro.y*0.02);
  vec3 shallow = vec3(0.70,0.86,0.90), deepc = vec3(0.16,0.36,0.52);
  float up = clamp(rd.y, 0.0, 1.0);
  vec3 base = mix(deepc, shallow, clamp(dk*(0.55 + 0.45*(0.5+0.5*rd.y)), 0.0, 1.0));
  float ang = atan(rd.x, rd.z);
  float sh = pow(vnoise(vec2(ang*6.0 + uT*0.05, rd.y*3.0 + vnoise(vec2(ang*2.0, uT*0.1))*2.0)), 3.0);
  base += vec3(0.30,0.42,0.42)*(sh*0.6*smoothstep(0.1,0.8,up) + pow(up,4.0)*0.35)*dk;
  return base;
}
vec3 world(vec3 ro, vec3 rd){
  vec3 col;
  if (ro.y > 0.3) col = above(ro, rd);
  else if (ro.y < -0.3) col = under(ro, rd);
  else col = mix(under(ro, rd), above(ro, rd), smoothstep(-0.3, 0.3, ro.y));
  col += vec3(0.10,0.14,0.14)*uNeb;
  // 金漆場景：裂縫另一頭透出暖金色的光，墨牆才顯得深
  col = mix(col, col*vec3(1.1,1.0,0.8) + vec3(0.05,0.03,0.0), uGlow*0.5);
  col += vec3(1.0,0.84,0.50)*pow(max(dot(rd,uCamF),0.0), 5.0)*uGlow*0.5;
  return col;
}

void main(){
  vec2 uv = vUv;
  vec2 asp = vec2(uAspect, 1.0);
  vec2 ndc = (uv-0.5)*2.0;
  vec3 rd = normalize(uCamF + uCamR*ndc.x*uAspect*uTanH + uCamU*ndc.y*uTanH);

  vec4 f = texture2D(tField, uv);
  vec2 tx = uTexel*3.0;
  float dl = texture2D(tField, uv-vec2(tx.x,0.0)).r, dr = texture2D(tField, uv+vec2(tx.x,0.0)).r;
  float dd = texture2D(tField, uv-vec2(0.0,tx.y)).r, du = texture2D(tField, uv+vec2(0.0,tx.y)).r;
  vec2 g = vec2(dr-dl, du-dd);

  vec3 bg = world(uCamPos, rd);
  vec3 paper = vec3(0.925,0.905,0.865);
  float grain = fbm(uv*asp*220.0)*0.05 + fbm(uv*asp*18.0)*0.035;
  paper *= 1.0 - grain;
  vec3 col = mix(bg, paper, uPaper);

  // ---- 墨：半透明體積，Beer-Lambert 吸收，不做硬邊也不做高光 ----
  float dens = f.r;
  // 邊緣細絲：脊狀雜訊，沿密度梯度被扭動，只在稀薄處起作用，核心保持實心
  vec2 wp = uv*asp*7.0 + g*10.0 + vec2(uT*0.02, -uT*0.015);
  float fil = mix(1.0, 0.35 + 1.4*fbm(wp), 0.55);
  dens *= mix(fil, 1.0, smoothstep(0.3, 1.2, dens));
  float dep = clamp(f.b/max(f.r,0.001), 0.0, 1.0);
  dens *= 1.0 - 0.45*dep;
  const float KABS = 2.4;
  vec3 pigment = vec3(0.075,0.15,0.36);           // 單位厚度的透光率：紅綠被吸得多，留下靛藍
  vec3 T = pow(pigment, vec3(dens*KABS));
  // 淡的地方帶一點散射的青藍（像水中的墨煙），濃的地方近黑
  vec3 scat = vec3(0.10,0.22,0.46)*(1.0 - exp(-dens*1.2))*exp(-dens*1.6)*0.45;
  col = col*T + scat*mix(vec3(1.0), vec3(0.8), uPaper);

  // ---- 金漆：只有金箔碎片與裂縫亮線，沒有光暈 ----
  float dg = f.g;
  if (dg > 0.02) {
    float gcore = smoothstep(0.30, 0.42, dg);
    float tilt = clamp(f.a/max(dg,0.001), 0.0, 1.0);
    vec3 goldA = vec3(0.788,0.635,0.294), goldB = vec3(0.941,0.835,0.541);
    vec3 gc = mix(goldA*0.66, goldB, tilt);
    gc += vec3(1.0,0.96,0.82)*smoothstep(0.82,1.0,tilt)*0.55;
    col = mix(col, col*0.55, smoothstep(0.12,0.3,dg)*(1.0-gcore)*0.8);
    col = mix(col, gc, gcore);
  }

  // ---- 轉場：墨液全幕，邊緣羽化、帶絲 ----
  vec2 vq = (uv-0.5)*asp;
  float nz = fbm(vq*2.4 + vec2(uT*0.12, -uT*0.08));
  float nz2 = fbm(vq*7.0 + vec2(-uT*0.1, uT*0.07));
  float v = uWipe*2.1 - length(vq)*0.7 - nz*0.75 - nz2*0.18;
  float mask = smoothstep(0.0, 0.22, v);
  vec3 wcol = vec3(0.035,0.06,0.14);
  col = mix(col, col*pow(pigment, vec3(2.0)) + wcol*0.5, mask);

  col *= 1.0 - 0.18*smoothstep(0.35,1.1,length(vq));
  col += (hash(uv*vec2(uAspect,1.0)*900.0 + uT) - 0.5)*0.01;
  gl_FragColor = vec4(col, 1.0);
}`;
