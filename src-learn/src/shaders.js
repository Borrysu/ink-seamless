// 原創 shader：粒子寫進密度場，再門檻化成液態墨。
export const particleVert = /* glsl */ `
uniform float uT, uP, uPx, uMaxPt, uSizeK, uStrokeScale, uDraw;
uniform float uDev0, uDev1, uDev2;
uniform vec3 uC[4];
uniform vec3 uG[3];
uniform vec3 uGT[3];
attribute vec4 aSeed;
attribute vec4 aSeed2;
attribute float aGroup;
varying float vRed;
varying float vW;

float h(float x){ return fract(sin(x*127.1+11.7)*43758.5453); }
vec3 flow(vec3 p, float t){
  return vec3(sin(p.y*0.9+t*0.7)+0.8*sin(p.z*0.55-t*0.5),
              sin(p.z*0.8+t*0.6)+0.8*sin(p.x*0.5+t*0.4),
              sin(p.x*0.85-t*0.5)+0.8*sin(p.y*0.6+t*0.8));
}
vec3 sph(vec4 s){ // 均勻球面方向
  float z = s.x*2.0-1.0; float a = s.y*6.2831853; float r = sqrt(max(0.0,1.0-z*z));
  return vec3(r*cos(a), z, r*sin(a));
}

void main(){
  vec3 pos = vec3(0.0);
  float size = 1.0;
  float red = 0.0;
  float wgt = 1.0;
  float t = uT;

  if (aGroup < 0.5) {
    // ---- 場景一：墨滴入水 ----
    vec3 C = uC[0];
    float e = uDev0;
    float fall = 1.0 - smoothstep(0.0, 0.085, uP);
    vec3 d = sph(aSeed);
    float r = sqrt(aSeed.w) * 1.45;
    vec3 base = d * r;
    base.y *= mix(1.0, 1.7, fall);
    base.xz *= mix(1.0, 0.8, fall);
    pos = C + base + vec3(0.0, fall*9.0, 0.0);
    size = 1.0;
    if (aSeed2.y < 0.14) {
      // 水面漣漪
      float rr = (1.2 + e*17.0) * (0.45 + 0.55*fract(aSeed2.x*3.0));
      float a = aSeed.x*6.2831853;
      pos = C + vec3(cos(a)*rr, -0.9 + 0.25*sin(a*5.0+t), sin(a)*rr);
      size = 0.55; wgt = smoothstep(0.05,0.16,e);
    } else if (aSeed2.y > 0.52) {
      // 長出細手
      float id = floor(aSeed2.z*8.0);
      float ang = id*0.785 + h(id)*0.6;
      vec3 td = normalize(vec3(cos(ang), 0.5*sin(id*2.1)+0.15, sin(ang)));
      float s = aSeed2.w;
      float reach = 1.8 + 12.0*e;
      pos = C + td*s*reach + flow(C + td*s*4.0, t*0.8 + id)*0.7*s*e*1.4 + d*r*0.3*(1.0-0.6*s);
      size = mix(1.0, 0.55, s);
    } else {
      vec3 d2 = normalize(vec3(d.x, d.y*0.6+0.15, d.z));
      pos += d2 * (2.0 + 7.0*aSeed2.x) * e;
      pos += flow(pos*0.35, t*0.7) * 1.2 * e;
    }
    if (aSeed2.y >= 0.14) {
      vec3 dropPos = C + base + vec3(0.0, fall*9.0, 0.0);
      pos = mix(dropPos, pos, smoothstep(0.0, 0.1, e));
    }
    pos += 0.12*flow(pos*1.7, t); // 呼吸
  } else if (aGroup < 1.5) {
    // ---- 場景二：墨絲流動 ----
    vec3 C = uC[1];
    float k = floor(aSeed.w*22.0);
    float kh = h(k+3.1);
    float z = (aSeed.x - 0.5) * 66.0;
    float pinch = 0.5 + 0.5*cos(z*0.12 + kh*6.0);
    float R = (2.2 + kh*5.8) * (0.28 + 0.72*pinch);
    float ang = k*0.9 + z*(0.085+0.05*kh) + t*0.3*(kh-0.5)*2.0;
    pos = C + vec3(cos(ang)*R, sin(ang)*R*0.75, z);
    pos += (aSeed2.xyz-0.5)*0.55;
    pos += flow(pos*0.28, t*0.8)*0.55;
    size = 0.62 + 0.25*kh;
  } else if (aGroup < 2.5) {
    // ---- 場景三：墨雲翻湧 ----
    vec3 C = uC[2];
    vec3 d = sph(aSeed);
    float radius = pow(aSeed.w, 0.6) * 22.0;
    float sw = t*0.16/(0.35 + radius*0.12);
    float cs = cos(sw), sn = sin(sw);
    vec3 q = d*radius*vec3(1.0, 0.6, 1.0);
    q = vec3(q.x*cs - q.z*sn, q.y, q.x*sn + q.z*cs);
    q *= 1.0 + 0.22*sin(radius*0.5 - t*0.9 + aSeed2.x*6.0);
    pos = C + q + flow(q*0.18 + C*0.01, t*0.6)*(1.0 + 3.0*uDev2);
    size = 0.8 + 0.5*aSeed2.y;
    // 團塊遮罩：雲裡有濃有淡有空隙
    float m = flow(q*0.13 + vec3(0.0, t*0.05, 0.0), t*0.22).x + 0.6*flow(q*0.31, t*0.3).y;
    wgt = 0.75*smoothstep(0.35, 1.5, m);
  } else if (aGroup < 3.5) {
    // ---- 場景四：落成一筆 ----
    vec3 C = uC[3];
    float sc = uStrokeScale;
    float u = aSeed.x;
    float wd = 1.0*smoothstep(0.0,0.1,u)*(1.0-0.72*smoothstep(0.55,1.0,u))*sc;
    float cx = (u-0.5)*19.0*sc;
    float cy = ((u-0.5)*1.4 + 1.1*sin(u*3.0-0.5) - 0.2)*sc;
    float off = (aSeed.y-0.5)*2.0*wd;
    vec3 target = C + vec3(cx, cy + off*(0.9+0.1*sin(u*14.0)), (aSeed.z-0.5)*0.8);
    float bro = smoothstep(0.62, 1.0, u);
    float gone = step(h(aSeed.z*91.0+aSeed.y*13.0), bro*0.82);
    size = 0.56 + 0.3*(1.0-bro);
    wgt = 1.0 - gone;
    if (aSeed2.y > 0.935) {
      // 朱印
      vec3 dd = sph(aSeed)*sqrt(aSeed.w);
      target = C + vec3(8.2*sc, -2.6*sc, 0.0) + dd*vec3(0.75,0.75,0.3)*sc;
      u = 0.2; wgt = 1.0; size = 0.8; red = 1.0;
    }
    vec3 d = sph(aSeed2);
    vec3 scatter = C + d*vec3(9.0,4.5,6.0)*(0.5+0.5*aSeed2.w) + vec3(0.0,0.0,5.0);
    scatter += flow(scatter*0.3, t*0.6)*2.0;
    float q = clamp((uDraw*1.3 - u)*4.0, 0.0, 1.0);
    float qs = q*q*(3.0-2.0*q);
    pos = mix(scatter, target, qs);
    pos += flow(pos*0.35, t*0.9)*(1.0-qs)*qs*4.0;
    pos += qs*0.05*flow(pos*1.3, t);
    wgt *= 0.25 + 0.75*smoothstep(0.0, 0.15, uDraw*1.3 - u + 0.1);
    pos.z += (1.0-qs)*0.0;
  } else {
    // ---- 轉場：沿路徑的墨環 ----
    int gi = int(floor(aSeed.w*2.999));
    vec3 G = uG[0]; vec3 T = uGT[0];
    if (gi==1){ G = uG[1]; T = uGT[1]; }
    if (gi==2){ G = uG[2]; T = uGT[2]; }
    vec3 N = normalize(cross(T, vec3(0.0,1.0,0.001)));
    vec3 B = cross(T, N);
    float a = aSeed.x*6.2831853 + t*0.15;
    float rad = 2.0 + 6.5*pow(aSeed.y, 1.4);
    float al = (aSeed.z-0.5)*7.0;
    pos = G + N*cos(a)*rad + B*sin(a)*rad*0.8 + T*al;
    pos += flow(pos*0.4, t*0.9)*0.9;
    size = 1.3 + aSeed2.x;
    // 只在靠近該環時出現
    float pk = (float(gi)+1.0)*0.25;
    float near = 1.0 - smoothstep(0.045, 0.16, abs(uP - pk));
    wgt = near;
  }

  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  float ps = size * uSizeK * uPx / max(0.001, -mv.z);
  float psc = min(ps, uMaxPt);
  gl_PointSize = wgt > 0.001 ? psc : 0.0;
  vRed = red;
  // 近處粒子被夾住尺寸時，降低權重避免過曝
  vW = wgt * mix(1.0, 0.55, smoothstep(uMaxPt*0.6, uMaxPt*1.6, ps)) * (1.0 - smoothstep(50.0, 95.0, -mv.z));
}`;

export const particleFrag = /* glsl */ `
precision highp float;
varying float vRed;
varying float vW;
uniform float uWeight;
void main(){
  vec2 c = gl_PointCoord*2.0-1.0;
  float r2 = dot(c,c);
  if (r2 > 1.0) discard;
  float w = 1.0 - r2; w *= w;
  w *= uWeight * vW;
  gl_FragColor = vec4(w, w*vRed, 0.0, 1.0);
}`;

export const quadVert = /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export const compFrag = /* glsl */ `
precision highp float;
uniform sampler2D tField;
uniform vec2 uTexel;
uniform float uT, uDark, uWipe, uAspect;
varying vec2 vUv;

float hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){
  vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y);
}
float fbm(vec2 p){ float s=0.0,a=0.5; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=p*2.03+7.1; a*=0.5; } return s; }

const float TH = 0.5;

void main(){
  vec2 uv = vUv;
  vec2 asp = vec2(uAspect, 1.0);
  // 細微的液面扭動
  vec2 wob = (vec2(vnoise(uv*6.0+uT*0.15), vnoise(uv*6.0-uT*0.12+9.0))-0.5)*0.0025;
  vec2 suv = uv + wob;
  vec4 f = texture2D(tField, suv);
  float d = f.r;
  float dl = texture2D(tField, suv-vec2(uTexel.x*3.0,0.0)).r;
  float dr = texture2D(tField, suv+vec2(uTexel.x*3.0,0.0)).r;
  float dd = texture2D(tField, suv-vec2(0.0,uTexel.y*3.0)).r;
  float du = texture2D(tField, suv+vec2(0.0,uTexel.y*3.0)).r;
  vec2 g = vec2(dr-dl, du-dd);

  float core = smoothstep(TH-0.045, TH+0.045, d);
  float wash = smoothstep(0.05, TH, d);
  vec3 n = normalize(vec3(-g*1.3/(d+0.35), 0.6));
  vec3 L = normalize(vec3(-0.45,0.65,0.6));
  vec3 H = normalize(L+vec3(0.0,0.0,1.0));
  float spec = pow(max(dot(n,H),0.0), 36.0);
  float fres = pow(1.0-clamp(n.z,0.0,1.0), 1.5);
  float edge = core*(1.0-smoothstep(TH+0.02, TH+0.55, d));

  // 宣紙底
  vec3 paper = vec3(0.925,0.905,0.865);
  vec3 night = vec3(0.19,0.19,0.205);
  vec3 bg = mix(paper, night, uDark);
  float grain = fbm(uv*asp*220.0)*0.05 + fbm(uv*asp*18.0)*0.035;
  bg *= 1.0 - grain*(1.0-0.5*uDark);
  vec2 vq = (uv-0.5)*asp;
  bg *= 1.0 - 0.13*smoothstep(0.35,1.1,length(vq));

  vec3 col = bg;
  // 薄墨暈
  col = mix(col, col*vec3(0.55,0.55,0.57), wash*0.42*(1.0-core));
  // 濃墨
  vec3 ink = vec3(0.018,0.017,0.02);
  ink += vec3(0.20,0.19,0.18)*edge*(0.55+0.9*uDark);       // 邊緣變薄透出底色
  ink += vec3(0.22,0.23,0.26)*fres*core*(0.15+0.7*uDark);
  ink += vec3(0.75)*spec*core*(0.7+0.5*uDark);              // 濕潤高光
  col = mix(col, ink, core);
  // 朱紅
  float rr = f.g/max(d,0.001);
  float redm = core*smoothstep(0.45,0.75,rr);
  vec3 vermil = vec3(0.74,0.15,0.09)*(0.8+0.25*fres) + vec3(0.5)*spec*0.5;
  col = mix(col, vermil, redm);

  // 轉場：墨液全幕
  float nz = fbm(vq*2.4 + vec2(uT*0.12, -uT*0.08));
  float v = uWipe*2.1 - length(vq)*0.7 - nz*0.75;
  float mask = smoothstep(0.0, 0.05, v);
  float wedge = mask*(1.0-smoothstep(0.05,0.3,v));
  vec3 wink = vec3(0.016,0.015,0.018) + vec3(0.2)*wedge*0.5 + vec3(0.7)*pow(max(dot(normalize(vec3(-vec2(dFdx(v),dFdy(v))*30.0,1.0)),H),0.0),40.0)*wedge;
  col = mix(col, wink, mask);

  gl_FragColor = vec4(col, 1.0);
}`;
