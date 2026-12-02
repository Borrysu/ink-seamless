import * as THREE from 'three';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { particleVert, particleFrag, quadVert, compFrag } from './shaders.js';

gsap.registerPlugin(ScrollTrigger);

const qs = new URLSearchParams(location.search);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const isMobile = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 700;
const canvas = document.getElementById('gl');
const loader = document.getElementById('loader');
const lpct = document.getElementById('lpct');
const setPct = (n) => { lpct.textContent = String(Math.round(n)); };

// 鎖住手機雙指縮放（iOS 手勢事件）
['gesturestart', 'gesturechange', 'gestureend'].forEach((ev) => document.addEventListener(ev, (e) => e.preventDefault()));
document.addEventListener('touchmove', (e) => { if (e.touches && e.touches.length > 1) e.preventDefault(); }, { passive: false });

function fail() {
  document.getElementById('nogl').hidden = false;
  loader.remove();
}

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
} catch (e) { fail(); throw e; }
if (!renderer.capabilities.isWebGL2) { fail(); throw new Error('no webgl2'); }
setPct(10);

// ---- 品質設定 ----
const COUNT = isMobile ? 22000 : 72000;
let dprCap = isMobile ? 1.5 : 1.75;
let fieldScale = isMobile ? 0.5 : 0.6;
const gl = renderer.getContext();
const ptRange = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE);
const maxPt = Math.max(16, Math.min(ptRange[1], isMobile ? 160 : 260));

// ---- 相機路徑（一條連續曲線） ----
const curve = new THREE.CatmullRomCurve3([
  new THREE.Vector3(0, 1.6, 20),
  new THREE.Vector3(-2.5, 0.8, 5),
  new THREE.Vector3(1.5, -0.2, -20),
  new THREE.Vector3(3, 0.6, -45),
  new THREE.Vector3(-2, 1.0, -70),
  new THREE.Vector3(-3, -0.4, -95),
  new THREE.Vector3(2, 0.5, -120),
  new THREE.Vector3(0.3, 0.2, -145),
  new THREE.Vector3(0, 0, -165),
  new THREE.Vector3(0, 0, -185),
], false, 'centripetal');
const END = 0.94; // 鏡頭最遠走到曲線 94%，剩下的給 lookAt
const at = (p) => curve.getPointAt(THREE.MathUtils.clamp(p, 0, 1));
const tan = (p) => curve.getTangentAt(THREE.MathUtils.clamp(p, 0, 1));

const base0 = at(0.125 * END);
const C = [
  base0.clone().add(new THREE.Vector3(4.6, -1.2, -3)),
  at(0.375 * END),
  at(0.625 * END),
  at(1.0),
];
const G = [0.25, 0.5, 0.75].map((p) => at(p * END));
const GT = [0.25, 0.5, 0.75].map((p) => tan(p * END));

// ---- 粒子 ----
const geo = new THREE.BufferGeometry();
const seed = new Float32Array(COUNT * 4);
const seed2 = new Float32Array(COUNT * 4);
const grp = new Float32Array(COUNT);
const fr = [0.2, 0.22, 0.26, 0.2, 0.12];
const bounds = []; { let a = 0; fr.forEach((f) => { a += f; bounds.push(a); }); }
for (let i = 0; i < COUNT; i++) {
  for (let k = 0; k < 4; k++) { seed[i * 4 + k] = Math.random(); seed2[i * 4 + k] = Math.random(); }
  const x = Math.random(); let g = 0; while (g < 4 && x > bounds[g]) g++;
  grp[i] = g;
}
geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3));
geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
geo.setAttribute('aSeed2', new THREE.BufferAttribute(seed2, 4));
geo.setAttribute('aGroup', new THREE.BufferAttribute(grp, 1));
setPct(30);

const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 400);
const uniforms = {
  uT: { value: 0 }, uP: { value: 0 }, uPx: { value: 800 }, uMaxPt: { value: maxPt }, uSizeK: { value: isMobile ? 2.1 : 1.5 },
  uStrokeScale: { value: 1 }, uDraw: { value: 0 }, uDev0: { value: 0 }, uDev1: { value: 0 }, uDev2: { value: 0 },
  uC: { value: C }, uG: { value: G }, uGT: { value: GT }, uWeight: { value: isMobile ? 0.15 : 0.17 },
};
const pmat = new THREE.ShaderMaterial({
  vertexShader: particleVert, fragmentShader: particleFrag, uniforms,
  transparent: true, depthTest: false, depthWrite: false,
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
});
const points = new THREE.Points(geo, pmat);
points.frustumCulled = false;
const pscene = new THREE.Scene();
pscene.add(points);

// 場密度的 render target（半解析度，半浮點）
const canHalf = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
const rt = new THREE.WebGLRenderTarget(4, 4, {
  type: canHalf ? THREE.HalfFloatType : THREE.UnsignedByteType,
  format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
  depthBuffer: false, generateMipmaps: false,
});
if (!canHalf) uniforms.uWeight.value *= 0.5; // 8 位元會飽和，降權重

const quadGeo = new THREE.BufferGeometry();
quadGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
quadGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
const cmat = new THREE.ShaderMaterial({
  vertexShader: quadVert, fragmentShader: compFrag, depthTest: false, depthWrite: false,
  uniforms: {
    tField: { value: rt.texture }, uTexel: { value: new THREE.Vector2(1, 1) },
    uT: uniforms.uT, uDark: { value: 0 }, uWipe: { value: 0 }, uAspect: { value: 1 },
  },
});
const quad = new THREE.Mesh(quadGeo, cmat);
quad.frustumCulled = false;
const qscene = new THREE.Scene(); qscene.add(quad);
const qcam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
setPct(55);

function resize() {
  const w = innerWidth, h = innerHeight;
  const dpr = Math.min(devicePixelRatio || 1, dprCap);
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  const aspect = w / h;
  camera.aspect = aspect;
  camera.fov = aspect < 1 ? 58 + 26 * (1 - aspect) : 58;
  camera.updateProjectionMatrix();
  const fw = Math.max(2, Math.round(w * dpr * fieldScale)), fh = Math.max(2, Math.round(h * dpr * fieldScale));
  rt.setSize(fw, fh);
  cmat.uniforms.uTexel.value.set(1 / fw, 1 / fh);
  cmat.uniforms.uAspect.value = aspect;
  uniforms.uPx.value = fh / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  C[0].copy(base0).add(new THREE.Vector3(4.6 * Math.min(1, aspect * 1.1), -1.2, -3));
  uniforms.uStrokeScale.value = THREE.MathUtils.clamp(aspect / 1.3, 0.3, 1.1);
  // 手機高度小，粒子點大小以 field 解析度折算
}
addEventListener('resize', resize);
resize();

// ---- 捲動：Lenis + ScrollTrigger ----
let lenis = null;
if (!reduce) {
  lenis = new Lenis({ lerp: 0.085, smoothWheel: true, syncTouch: false });
  lenis.on('scroll', ScrollTrigger.update);
}
const target = { p: 0 };
ScrollTrigger.create({
  trigger: '#scroller', start: 'top top', end: 'bottom bottom',
  onUpdate: (self) => { target.p = self.progress; },
});
ScrollTrigger.refresh();
let P = 0;

// ---- 文字面板 ----
const panels = [...document.querySelectorAll('.panel')].map((el) => ({
  el, a: +el.dataset.a, b: +el.dataset.b, c: +el.dataset.c, d: +el.dataset.d,
}));
const meter = document.getElementById('meter');
const ss = THREE.MathUtils.smoothstep;
function updatePanels(p) {
  for (const o of panels) {
    const v = ss(p, o.a, o.b) * (1 - ss(p, o.c, o.d));
    o.el.style.opacity = v.toFixed(3);
    o.el.style.transform = `translateY(${((1 - v) * 18).toFixed(1)}px)`;
    o.el.style.visibility = v < 0.01 ? 'hidden' : 'visible';
  }
  const mh = meter.parentElement.clientHeight;
  meter.style.top = `${p * (mh - 4)}px`;
}

// 單一捲動進度 → 各場景參數
const bump = (p, c, w) => 1 - ss(Math.abs(p - c) / w, 0.3, 1.0);
function applyProgress(p) {
  uniforms.uP.value = p;
  const cp = at(p * END), la = at(Math.min(1, p * END + 0.045));
  const k = reduce ? 0 : 1;
  camera.position.copy(cp);
  camera.position.x += px * 0.5; camera.position.y += py * 0.35;
  camera.up.set(0, 1, 0);
  camera.lookAt(la);
  camera.rotateZ(Math.sin(p * 11) * 0.07 * k);
  uniforms.uDev0.value = ss(p, 0.035, 0.2);
  uniforms.uDev1.value = ss(p, 0.25, 0.4);
  uniforms.uDev2.value = ss(p, 0.5, 0.65);
  uniforms.uDraw.value = ss(p, 0.775, 0.955);
  const w = Math.max(bump(p, 0.25, 0.05), bump(p, 0.5, 0.05), bump(p, 0.75, 0.05));
  cmat.uniforms.uWipe.value = reduce ? w * 0.8 : w;
  const dark = ss(p, 0.44, 0.54) * (1 - ss(p, 0.7, 0.78));
  cmat.uniforms.uDark.value = dark;
  document.body.classList.toggle('dark', dark > 0.5);
  updatePanels(p);
}

// 指標視差
let px = 0, py = 0, tpx = 0, tpy = 0;
addEventListener('pointermove', (e) => { tpx = (e.clientX / innerWidth - 0.5) * 2; tpy = -(e.clientY / innerHeight - 0.5) * 2; }, { passive: true });

// ---- 渲染迴圈 + 自動降級 ----
let last = performance.now(), frames = 0, acc = 0, level = 0, visible = true, drawN = COUNT;
document.addEventListener('visibilitychange', () => { visible = !document.hidden; last = performance.now(); });
function frame(nowMs) {
  const now = nowMs ?? performance.now();
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (!visible) return;
  if (lenis) lenis.raf(now);
  const kk = 1 - Math.exp(-dt * (reduce ? 30 : 5.5));
  P += (target.p - P) * kk;
  if (Math.abs(target.p - P) < 1e-5) P = target.p;
  if (window.__forceP !== undefined) P = window.__forceP;
  px += (tpx - px) * 0.04; py += (tpy - py) * 0.04;
  uniforms.uT.value += dt * (reduce ? 0.15 : 1);
  applyProgress(P);

  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(pscene, camera);
  renderer.setRenderTarget(null);
  renderer.render(qscene, qcam);

  // 效能監控：連續偏慢就降粒子與解析度
  if (!qs.has('fixed') && frames++ > 40) {
    acc += dt;
    if (frames % 90 === 0) {
      const avg = acc / 50; acc = 0; frames = 41;
      if (avg > 0.034 && level < 3) {
        level++;
        drawN = Math.floor(drawN * 0.72);
        geo.setDrawRange(0, drawN);
        if (level >= 2) { fieldScale = Math.max(0.35, fieldScale - 0.1); dprCap = Math.max(1, dprCap - 0.25); resize(); }
      }
    }
  }
}

// 先畫一格逼 shader 編譯，再收掉載入畫面
async function boot() {
  setPct(75);
  await new Promise((r) => requestAnimationFrame(r));
  applyProgress(0);
  frame(performance.now());
  setPct(100);
  const minWait = new Promise((r) => setTimeout(r, reduce ? 200 : 1300));
  await minWait;
  gsap.to(loader, { opacity: 0, duration: reduce ? 0.01 : 0.8, onComplete: () => loader.remove() });
  gsap.ticker.add(() => frame());
  gsap.ticker.lagSmoothing(0);
  window.__inkReady = true;
}
window.__ink = { camera, uniforms, C, curve };
boot();
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); });
