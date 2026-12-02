import * as THREE from 'three';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { particleVert, particleFrag, quadVert, compFrag } from './shaders.js';
import { buildGlyph } from './glyph.js';

gsap.registerPlugin(ScrollTrigger);

const qs = new URLSearchParams(location.search);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const isMobile = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 700;
const canvas = document.getElementById('gl');
const loader = document.getElementById('loader');
const lpct = document.getElementById('lpct');
const setPct = (n) => { lpct.textContent = String(Math.round(n)); };
const ss = THREE.MathUtils.smoothstep;

// 鎖住手機雙指縮放
['gesturestart', 'gesturechange', 'gestureend'].forEach((ev) => document.addEventListener(ev, (e) => e.preventDefault()));
document.addEventListener('touchmove', (e) => { if (e.touches && e.touches.length > 1) e.preventDefault(); }, { passive: false });

function fail() { document.getElementById('nogl').hidden = false; loader.remove(); }

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
} catch (e) { fail(); throw e; }
if (!renderer.capabilities.isWebGL2) { fail(); throw new Error('no webgl2'); }
setPct(10);

// ---- 品質 ----
const COUNT = isMobile ? 26000 : 80000;
let dprCap = isMobile ? 1.5 : 1.75;
let fieldScale = isMobile ? 0.5 : 0.6;
const gl = renderer.getContext();
const ptRange = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE);
const maxPt = Math.max(16, Math.min(ptRange[1], isMobile ? 160 : 260));

// ---- 相機路徑：xz 來自曲線，y 是明確函數；兩者做成一張查表貼圖給 shader 用 ----
const curve = new THREE.CatmullRomCurve3([
  [0, 14], [-1.2, 0], [0.5, -24], [0, -45], [0, -62], [3.5, -78], [-3.5, -92], [0, -104],
  [0, -130], [0, -150], [4, -165], [-2, -182], [0, -198], [0, -215], [0, -235],
].map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
const END = 0.95;
function camY(p) {
  let y = 0.6 + 0.05 * Math.sin(p * 30);
  y += -4.6 * ss(p, 0.225, 0.27) - 21.4 * ss(p, 0.27, 0.335);
  y += 2.2 * Math.sin(p * 55) * ss(p, 0.34, 0.37) * (1 - ss(p, 0.5, 0.52));
  y += 1.2 * Math.sin(p * 40) * ss(p, 0.67, 0.7) * (1 - ss(p, 0.82, 0.84));
  return y;
}
const PN = 512;
const pathData = new Float32Array(PN * 4);
const pathArr = [];
for (let i = 0; i < PN; i++) {
  const p = i / (PN - 1);
  const c = curve.getPointAt(Math.min(1, p * END));
  const v = new THREE.Vector3(c.x, camY(p), c.z);
  pathArr.push(v);
  pathData.set([v.x, v.y, v.z, 1], i * 4);
}
const pathTex = new THREE.DataTexture(pathData, PN, 1, THREE.RGBAFormat, THREE.FloatType);
pathTex.minFilter = pathTex.magFilter = THREE.NearestFilter;
pathTex.needsUpdate = true;
function pathAt(p, out = new THREE.Vector3()) {
  const f = THREE.MathUtils.clamp(p, 0, 1) * (PN - 1);
  const i = Math.floor(f), a = pathArr[i], b = pathArr[Math.min(PN - 1, i + 1)];
  return out.lerpVectors(a, b, f - i);
}
const G = [1, 2, 3, 4, 5].map((k) => pathAt(k / 6));
const GT = [1, 2, 3, 4, 5].map((k) => pathAt(k / 6 + 0.004).sub(pathAt(k / 6 - 0.004)).normalize());
const endPt = curve.getPointAt(1);
const glyphC = new THREE.Vector3(endPt.x, camY(1) + 2.3, endPt.z);
const impact = pathAt(0.225 + 0.025).clone(); impact.y = 0;

// ---- 字形取樣（墨）----
const glyph = buildGlyph();
setPct(25);

// ---- 粒子 ----
const geo = new THREE.BufferGeometry();
const seed = new Float32Array(COUNT * 4);
const seed2 = new Float32Array(COUNT * 4);
const tgt = new Float32Array(COUNT * 4);
const grp = new Float32Array(COUNT);
const fr = [0.08, 0.07, 0.03, 0.13, 0.14, 0.13, 0.10, 0.06, 0.04, 0.06, 0.05, 0.06, 0.05];
const bounds = []; { let a = 0; fr.forEach((f) => { a += f; bounds.push(a); }); }
for (let i = 0; i < COUNT; i++) {
  for (let k = 0; k < 4; k++) { seed[i * 4 + k] = Math.random(); seed2[i * 4 + k] = Math.random(); }
  const x = Math.random(); let g = 0; while (g < 12 && x > bounds[g]) g++;
  grp[i] = g;
  if (g === 6 || g === 12) {
    const t = glyph.targets[(Math.random() * glyph.targets.length) | 0];
    tgt.set([t[0], t[1], t[2], 1], i * 4);
  }
}
geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3));
geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
geo.setAttribute('aSeed2', new THREE.BufferAttribute(seed2, 4));
geo.setAttribute('aTgt', new THREE.BufferAttribute(tgt, 4));
geo.setAttribute('aGroup', new THREE.BufferAttribute(grp, 1));
setPct(40);

const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 400);
const uniforms = {
  uT: { value: 0 }, uP: { value: 0 }, uPx: { value: 800 }, uMaxPt: { value: maxPt },
  uSizeK: { value: isMobile ? 2.0 : 1.5 }, uGoldK: { value: isMobile ? 1.5 : 1.0 },
  uWrite: { value: 0 }, uGlyphS: { value: 10 }, uTipOn: { value: 0 }, uTip: { value: new THREE.Vector2(0.5, 0.5) },
  uGlyphC: { value: glyphC }, uImpact: { value: impact },
  uG: { value: G }, uGT: { value: GT }, uPath: { value: pathTex },
  uWeight: { value: isMobile ? 0.15 : 0.17 },
};
const pmat = new THREE.ShaderMaterial({
  vertexShader: particleVert, fragmentShader: particleFrag, uniforms,
  transparent: true, depthTest: false, depthWrite: false,
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
});
const points = new THREE.Points(geo, pmat);
points.frustumCulled = false;
const pscene = new THREE.Scene(); pscene.add(points);

const canHalf = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
const rt = new THREE.WebGLRenderTarget(4, 4, {
  type: canHalf ? THREE.HalfFloatType : THREE.UnsignedByteType, format: THREE.RGBAFormat,
  minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false,
});
if (!canHalf) uniforms.uWeight.value *= 0.5;

const quadGeo = new THREE.BufferGeometry();
quadGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
quadGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
const cmat = new THREE.ShaderMaterial({
  vertexShader: quadVert, fragmentShader: compFrag, depthTest: false, depthWrite: false,
  uniforms: {
    tField: { value: rt.texture }, uTexel: { value: new THREE.Vector2(1, 1) }, uT: uniforms.uT,
    uAspect: { value: 1 }, uPaper: { value: 0 }, uGlow: { value: 0 }, uNeb: { value: 0 }, uWipe: { value: 0 }, uTanH: { value: 0.55 },
    uRippleR: { value: 0 }, uRippleA: { value: 0 }, uImpact: { value: new THREE.Vector2(impact.x, impact.z) },
    uCamPos: { value: new THREE.Vector3() }, uCamR: { value: new THREE.Vector3(1, 0, 0) },
    uCamU: { value: new THREE.Vector3(0, 1, 0) }, uCamF: { value: new THREE.Vector3(0, 0, -1) },
  },
});
const quad = new THREE.Mesh(quadGeo, cmat); quad.frustumCulled = false;
const qscene = new THREE.Scene(); qscene.add(quad);
const qcam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
setPct(55);

let fh = 100;
function resize() {
  const w = innerWidth, h = innerHeight;
  const dpr = Math.min(devicePixelRatio || 1, dprCap);
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  const aspect = w / h;
  camera.aspect = aspect;
  const fw = Math.max(2, Math.round(w * dpr * fieldScale)); fh = Math.max(2, Math.round(h * dpr * fieldScale));
  rt.setSize(fw, fh);
  cmat.uniforms.uTexel.value.set(1 / fw, 1 / fh);
  cmat.uniforms.uAspect.value = aspect;
  uniforms.uGlyphS.value = 8.6 * THREE.MathUtils.clamp(aspect / 1.2, 0.55, 1);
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
ScrollTrigger.create({ trigger: '#scroller', start: 'top top', end: 'bottom bottom', onUpdate: (self) => { target.p = self.progress; } });
ScrollTrigger.refresh();
let P = 0;
document.getElementById('toTop')?.addEventListener('click', () => {
  if (lenis) lenis.scrollTo(0, { duration: 3.2 }); else window.scrollTo(0, 0);
});

// ---- 文字面板 ----
const panels = [...document.querySelectorAll('.panel')].map((el) => ({ el, a: +el.dataset.a, b: +el.dataset.b, c: +el.dataset.c, d: +el.dataset.d }));
const meter = document.getElementById('meter');
function updatePanels(p) {
  for (const o of panels) {
    const v = ss(p, o.a, o.b) * (1 - ss(p, o.c, o.d));
    o.el.style.opacity = v.toFixed(3);
    o.el.style.transform = `translateY(${((1 - v) * 18).toFixed(1)}px)`;
    o.el.style.visibility = v < 0.01 ? 'hidden' : 'visible';
    o.el.style.pointerEvents = v > 0.6 ? 'auto' : 'none';
  }
  meter.style.top = `${p * (meter.parentElement.clientHeight - 4)}px`;
}

const bump = (p, c, w) => 1 - ss(Math.abs(p - c) / w, 0.3, 1.0);
const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), la = new THREE.Vector3();
let px = 0, py = 0, tpx = 0, tpy = 0;
addEventListener('pointermove', (e) => { tpx = (e.clientX / innerWidth - 0.5) * 2; tpy = -(e.clientY / innerHeight - 0.5) * 2; }, { passive: true });

function applyProgress(p) {
  uniforms.uP.value = p;
  // 相機位置與朝向
  pathAt(p, camera.position);
  const c = curve.getPointAt(Math.min(1, p * END + 0.05));
  la.set(c.x, camY(Math.min(1, p + 0.045)), c.z);
  la.y += 5 * ss(p, 0.15, 0.19) * (1 - ss(p, 0.225, 0.25)); // 抬頭看墨滴落下
  la.y -= 1.1 * (1 - ss(p, 0.04, 0.12)) * (1 - ss(p, 0.15, 0.17)); // 一開始貼近池面往下看
  camera.position.x += px * 0.5; camera.position.y += py * 0.35;
  camera.up.set(0, 1, 0);
  camera.lookAt(la);
  camera.rotateZ((reduce ? 0 : 1) * (Math.sin(p * 13) * 0.05 + 0.1 * bump(p, 0.75, 0.07)));
  camera.fov = 58 + 18 * bump(p, 0.75, 0.08) + (camera.aspect < 1 ? 26 * (1 - camera.aspect) : 0);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  const th = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  uniforms.uPx.value = fh / (2 * th);

  const cu = cmat.uniforms;
  cu.uTanH.value = th;
  cu.uCamPos.value.copy(camera.position);
  const m = camera.matrixWorld.elements;
  cu.uCamR.value.set(m[0], m[1], m[2]); cu.uCamU.value.set(m[4], m[5], m[6]); cu.uCamF.value.set(-m[8], -m[9], -m[10]);
  cu.uRippleR.value = ss(p, 0.225, 0.31) * 40;
  cu.uRippleA.value = ss(p, 0.225, 0.235) * (1 - ss(p, 0.25, 0.33));
  cu.uGlow.value = 1.0 * bump(p, 0.585, 0.09) * 1.0;
  cu.uNeb.value = 0.6 * bump(p, 0.75, 0.085);
  cu.uPaper.value = ss(p, 0.826, 0.842);
  const w = Math.max(...[1, 2, 3, 4, 5].map((k) => bump(p, k / 6, 0.03)));
  cu.uWipe.value = reduce ? w * 0.8 : w;

  // 寫字
  const W = ss(p, 0.865, 0.955);
  uniforms.uWrite.value = W;
  const R = THREE.MathUtils.clamp(W * 1.1, 0, 1);
  const tip = glyph.tipAt(R);
  uniforms.uTip.value.set(tip[0], tip[1]);
  uniforms.uTipOn.value = (R > 0.005 && R < 0.999) ? 1 : 0;

  const paper = cu.uPaper.value > 0.5;
  document.body.classList.toggle('paper', paper);
  updatePanels(p);
}

// ---- 渲染迴圈與自動降級 ----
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

  if (!qs.has('fixed') && frames++ > 40) {
    acc += dt;
    if (frames % 90 === 0) {
      const avg = acc / 50; acc = 0; frames = 41;
      if (avg > 0.034 && level < 3) {
        level++;
        // 群組是隨機交錯分配的，所以直接縮短 draw range 就是整體等比例減粒子
        drawN = Math.floor(drawN * 0.72);
        geo.setDrawRange(0, drawN);
        if (level >= 2) { fieldScale = Math.max(0.35, fieldScale - 0.1); dprCap = Math.max(1, dprCap - 0.25); resize(); }
      }
    }
  }
}

window.__ink = { camera, uniforms, cmat, curve, glyph, pathAt };
async function boot() {
  setPct(75);
  await new Promise((r) => requestAnimationFrame(r));
  applyProgress(0);
  frame(performance.now());
  setPct(100);
  await new Promise((r) => setTimeout(r, reduce ? 200 : 1300));
  gsap.to(loader, { opacity: 0, duration: reduce ? 0.01 : 0.8, onComplete: () => loader.remove() });
  gsap.ticker.add(() => frame());
  gsap.ticker.lagSmoothing(0);
  window.__inkReady = true;
}
boot();
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); });
