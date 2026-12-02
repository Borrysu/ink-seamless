// 「墨」字的取樣與筆畫順序（原創）。
// 1. 用系統字型把字畫到小畫布，取有墨的像素當粒子目標。
// 2. 我自己寫了一組簡化的筆畫骨架（座標 0 到 100），
//    每個像素找最近的筆畫，依「第幾筆、筆內位置」決定出現的先後，這樣就像一筆一筆寫出來。
// 3. 如果裝置沒有這個字（畫出來跟缺字框一樣），就直接用骨架加粗畫。
const STROKES = [
  [[30, 6], [30, 46]],
  [[30, 6], [72, 6], [72, 46]],
  [[30, 20], [72, 20]],
  [[30, 33], [72, 33]],
  [[51, 6], [51, 56]],
  [[24, 46], [78, 46]],
  [[18, 58], [12, 72]],
  [[38, 60], [36, 74]],
  [[58, 60], [62, 74]],
  [[80, 58], [88, 72]],
  [[36, 76], [66, 76]],
  [[51, 76], [51, 94]],
  [[22, 94], [80, 94]],
];

function segInfo() {
  let total = 0;
  const strokes = STROKES.map((pts) => {
    const segs = []; let len = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
      const l = Math.hypot(x1 - x0, y1 - y0);
      segs.push({ x0, y0, x1, y1, l, start: len }); len += l;
    }
    const s = { pts, segs, len, start: total }; total += len; return s;
  });
  return { strokes, total };
}

export function buildGlyph() {
  const { strokes, total } = segInfo();
  // 骨架範圍，用來把字形座標正規化到同一個框
  let minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;
  STROKES.forEach((s) => s.forEach(([x, y]) => { minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); }));
  const norm = (x, y) => [(x - minx) / (maxx - minx), (y - miny) / (maxy - miny)];

  const N = 200;
  const cv = document.createElement('canvas'); cv.width = cv.height = N;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  const draw = (ch) => {
    cx.clearRect(0, 0, N, N);
    cx.fillStyle = '#000'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
    cx.font = '900 170px "Noto Serif TC","Source Han Serif TC","Songti TC","PMingLiU","Noto Serif CJK TC",serif';
    cx.fillText(ch, N / 2, N / 2 + 6);
    return cx.getImageData(0, 0, N, N);
  };
  const sum = (im) => { let s = 0; for (let i = 3; i < im.data.length; i += 4) s += im.data[i]; return s; };
  const im = draw('墨');
  const tofu = draw('\u{10FFFD}');
  let useFont = sum(im) > 20000 && Math.abs(sum(im) - sum(tofu)) > 5000;
  let data = im;
  if (!useFont) {
    cx.clearRect(0, 0, N, N); cx.strokeStyle = '#000'; cx.lineCap = 'round'; cx.lineJoin = 'round'; cx.lineWidth = 14;
    STROKES.forEach((pts) => { cx.beginPath(); pts.forEach(([x, y], i) => { const X = 20 + x * 1.6, Y = 20 + y * 1.6; i ? cx.lineTo(X, Y) : cx.moveTo(X, Y); }); cx.stroke(); });
    data = cx.getImageData(0, 0, N, N);
  }
  // 取樣像素與字的邊界
  const px = [];
  let bx0 = N, by0 = N, bx1 = 0, by1 = 0;
  for (let y = 0; y < N; y += 1) for (let x = 0; x < N; x += 1) {
    if (data.data[(y * N + x) * 4 + 3] > 110) { px.push([x, y]); bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y); }
  }
  const side = Math.max(bx1 - bx0, by1 - by0) || 1;
  const targets = px.map(([x, y]) => {
    const nx = (x - bx0) / (bx1 - bx0 || 1), ny = (y - by0) / (by1 - by0 || 1);
    // 對應到骨架座標，找最近的筆畫
    const X = minx + nx * (maxx - minx), Y = miny + ny * (maxy - miny);
    let best = 1e9, rev = 0;
    for (const s of strokes) for (const g of s.segs) {
      const dx = g.x1 - g.x0, dy = g.y1 - g.y0;
      let u = ((X - g.x0) * dx + (Y - g.y0) * dy) / (g.l * g.l); u = Math.max(0, Math.min(1, u));
      const d = Math.hypot(X - (g.x0 + dx * u), Y - (g.y0 + dy * u));
      if (d < best) { best = d; rev = (s.start + g.start + u * g.l) / total; }
    }
    // 保持字形比例：以較長邊為準置中
    const ox = ((bx1 - bx0) / side), oy = ((by1 - by0) / side);
    return [0.5 + (nx - 0.5) * ox, 0.5 + (ny - 0.5) * oy, rev];
  });
  // 筆尖位置：沿骨架依弧長找
  function tipAt(r) {
    const L = Math.max(0, Math.min(1, r)) * total;
    for (const s of strokes) if (L <= s.start + s.len + 1e-6) {
      const l = L - s.start;
      for (const g of s.segs) if (l <= g.start + g.l + 1e-6) {
        const u = (l - g.start) / g.l;
        const [nx, ny] = norm(g.x0 + (g.x1 - g.x0) * u, g.y0 + (g.y1 - g.y0) * u);
        const ox = ((bx1 - bx0) / side), oy = ((by1 - by0) / side);
        return [0.5 + (nx - 0.5) * ox, 0.5 + (ny - 0.5) * oy];
      }
    }
    return [0.5, 0.5];
  }
  return { targets, tipAt, useFont };
}
