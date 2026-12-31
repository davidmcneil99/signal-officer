// Procedural canvases: everything you see printed, inked or grained is drawn here.
import { MAP_W, ASPECT, heightAt, fbm, smoothPath, ROUTES, RIVERS, TOWNS, HQ, FRIENDLY } from './geo.js';
import { MORSE } from './morse.js';
import { fillIn } from './compat.js';

fillIn(CanvasRenderingContext2D.prototype);

export const SERIF = 'Georgia, "Times New Roman", serif';
export const TYPE = '"Courier New", Courier, monospace';
export const INK = '#1d1812';
export const BRANCH_COLOR = { ground: '#586430', sea: '#274766', air: '#8a4a1c', own: '#1f4488', foe: '#a8261d' };

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const canvas = (w, h) => {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
};
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function grain(g, w, h, r, n, alpha) {
  for (let i = 0; i < n; i++) {
    const d = r() < 0.5;
    g.fillStyle = d ? `rgba(60,40,20,${alpha * r()})` : `rgba(255,250,235,${alpha * r()})`;
    g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
  }
}
function fibres(g, w, h, r, n, alpha) {
  g.lineWidth = 1;
  for (let i = 0; i < n; i++) {
    const x = r() * w, y = r() * h, a = r() * Math.PI, l = 6 + r() * 22;
    g.strokeStyle = `rgba(90,70,40,${alpha * r()})`;
    g.beginPath(); g.moveTo(x, y);
    g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + (r() - 0.5) * 6, y + Math.sin(a) * l * 0.5 + (r() - 0.5) * 6,
      x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
}
function spaced(g, text, x, y, spacing) {
  // letter-spaced text, centred on x
  const widths = [...text].map((ch) => g.measureText(ch).width + spacing);
  let cx = x - (widths.reduce((a, b) => a + b, 0) - spacing) / 2;
  const align = g.textAlign;
  g.textAlign = 'left';
  [...text].forEach((ch, i) => { g.fillText(ch, cx, y); cx += widths[i]; });
  g.textAlign = align;
}

// ---------------------------------------------------------------- operations map
// The campaign covers some of this map's lettering (names its pieces would stand on, units it has not got). So before any
// lettering is drawn a scrap of the map is kept for each of these, and what is drawn later goes on the scraps too: c.under,
// [{ x, y, c }] for paintCampaignNames(). The map itself is the same, to the pixel, as if none were kept.
function scraps(c, main) {
  const kept = [], STYLE = ['fillStyle', 'strokeStyle', 'lineWidth', 'font', 'textAlign', 'textBaseline', 'lineCap', 'lineJoin'];
  const both = new Proxy(main, {
    get(_, k) { const v = main[k]; return typeof v !== 'function' ? v : (...a) => { for (const s of kept) s.g[k](...a); return main[k](...a); }; },
    set(_, k, v) { main[k] = v; for (const s of kept) s.g[k] = v; return true; },
  });
  const keep = (x, y, w, h) => {
    x = Math.max(0, Math.round(x)); y = Math.max(0, Math.round(y));
    const q = canvas(Math.round(w), Math.round(h)), g = q.getContext('2d');
    g.drawImage(c, x, y, q.width, q.height, 0, 0, q.width, q.height); g.translate(-x, -y);
    for (const k of STYLE) g[k] = main[k];
    kept.push({ x, y, c: q, g });
  };
  return { kept, both, keep };
}
export function paintMap() {
  const W = 3000, H = 1710;
  const c = canvas(W, H), main = c.getContext('2d'), scrap = scraps(c, main); let g = main;
  const r = rng(1914);
  const GW = 750, GH = 428;
  const e = new Float32Array(GW * GH);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) e[j * GW + i] = heightAt(i / (GW - 1), j / (GH - 1));

  const small = canvas(GW, GH), sg = small.getContext('2d');
  const img = sg.createImageData(GW, GH), px = img.data;
  for (let j = 0; j < GH; j++) {
    for (let i = 0; i < GW; i++) {
      const k = j * GW + i, h = e[k];
      const u = i / (GW - 1), v = j / (GH - 1);
      let col;
      if (h <= 0) {
        const d = clamp(-h / 1.1, 0, 1);
        col = [lerp(172, 118, d), lerp(198, 160, d), lerp(196, 172, d)];
        const sh = sstep(0.1, 0, -h);
        col = col.map((x, q) => lerp(x, [196, 212, 200][q], sh * 0.35));
      } else {
        const t = clamp(h / 1.5, 0, 1);
        col = [lerp(228, 186, t), lerp(213, 148, t), lerp(170, 98, t)];
        const f = fbm(u * ASPECT * 5 + 40, v * 5 + 7, 3, 21);
        const ft = sstep(0.56, 0.66, f) * sstep(0.95, 0.5, h);
        col = col.map((x, q) => lerp(x, [170, 186, 122][q], ft * 0.7));
        const i0 = Math.max(0, i - 1), i1 = Math.min(GW - 1, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(GH - 1, j + 1);
        const dx = Math.max(0, e[j * GW + i1]) - Math.max(0, e[j * GW + i0]);
        const dy = Math.max(0, e[j1 * GW + i]) - Math.max(0, e[j0 * GW + i]);
        const s = 1 + clamp((-dx - dy) * 2.6, -0.17, 0.1);
        col = col.map((x) => x * s);
      }
      const m = 0.94 + 0.1 * fbm(i * 0.035, j * 0.035, 4, 50) + (r() - 0.5) * 0.02;
      px[k * 4] = col[0] * m; px[k * 4 + 1] = col[1] * m; px[k * 4 + 2] = col[2] * m; px[k * 4 + 3] = 255;
    }
  }
  sg.putImageData(img, 0, 0);
  g.imageSmoothingQuality = 'high';
  g.drawImage(small, 0, 0, W, H);

  // engraved sea hatching, densest inshore
  for (let y = 3; y < H; y += 7) {
    for (let x = 0; x < W; x += 24) {
      const hh = heightAt((x + 12) / W, y / H);
      if (hh >= -0.01) continue;
      const a = 0.05 + 0.2 * sstep(-0.5, -0.02, hh);
      g.strokeStyle = `rgba(40,86,110,${a})`; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x + (r() - 0.5) * 6, y + (r() - 0.5) * 1.2); g.lineTo(x + 24 + (r() - 0.5) * 6, y + (r() - 0.5) * 1.2); g.stroke();
    }
  }
  const sx = W / (GW - 1), sy = H / (GH - 1);
  const contour = (level) => {
    g.beginPath();
    for (let j = 0; j < GH - 1; j++) {
      for (let i = 0; i < GW - 1; i++) {
        const k = j * GW + i;
        const a = e[k] - level, b = e[k + 1] - level, cc = e[k + GW + 1] - level, d = e[k + GW] - level;
        const pa = a > 0, pb = b > 0, pc = cc > 0, pd = d > 0;
        if (pa === pb && pb === pc && pc === pd) continue;
        const p = [];
        if (pa !== pb) p.push((i + a / (a - b)) * sx, j * sy);
        if (pb !== pc) p.push((i + 1) * sx, (j + b / (b - cc)) * sy);
        if (pd !== pc) p.push((i + d / (d - cc)) * sx, (j + 1) * sy);
        if (pa !== pd) p.push(i * sx, (j + a / (a - d)) * sy);
        if (p.length >= 4) { g.moveTo(p[0], p[1]); g.lineTo(p[2], p[3]); }
        if (p.length === 8) { g.moveTo(p[4], p[5]); g.lineTo(p[6], p[7]); }
      }
    }
    g.stroke();
  };
  g.lineCap = 'round'; g.lineJoin = 'round';
  // relief contours
  for (let n = 1; n <= 16; n++) {
    const idx = n % 4 === 0;
    g.strokeStyle = `rgba(112,66,32,${idx ? 0.85 : 0.6})`;
    g.lineWidth = idx ? 2.8 : 1.5;
    contour(0.02 + n * 0.14);
  }
  // waterlines
  [[-0.035, 0.8, 2.0], [-0.085, 0.62, 1.7], [-0.15, 0.46, 1.5], [-0.24, 0.34, 1.4], [-0.36, 0.24, 1.3], [-0.5, 0.16, 1.2]].forEach(([l, a, w]) => {
    g.strokeStyle = `rgba(58,104,128,${a})`; g.lineWidth = w; contour(l);
  });
  g.strokeStyle = 'rgba(40,30,22,0.95)'; g.lineWidth = 4.4; contour(0.004);

  const P = ([u, v]) => [u * W, v * H];
  const strokePath = (pts) => {
    g.beginPath();
    pts.forEach((p, i) => { const [x, y] = P(p); i ? g.lineTo(x, y) : g.moveTo(x, y); });
    g.stroke();
  };

  // woods
  for (let y = 60; y < H - 60; y += 15) {
    for (let x = 60; x < W - 60; x += 15) {
      const u = x / W, v = y / H, h = heightAt(u, v);
      if (h <= 0.03 || h > 0.9) continue;
      const f = fbm(u * ASPECT * 5 + 40, v * 5 + 7, 3, 21);
      if (f < 0.6 + r() * 0.05) continue;
      const cx = x + (r() - 0.5) * 12, cy = y + (r() - 0.5) * 12, rad = 4.6 + r() * 2.6;
      // little deciduous tree symbol: lobed crown, trunk tick and ground shadow
      g.fillStyle = 'rgba(92,124,66,0.6)'; g.strokeStyle = 'rgba(38,62,34,0.85)'; g.lineWidth = 1.2;
      g.beginPath();
      for (let k = 0; k <= 6; k++) { const a2 = (k / 6) * Math.PI * 2, rr = rad * (0.82 + 0.3 * ((k * 7 + (x + y)) % 3) / 3); const px2 = cx + Math.cos(a2) * rr, py2 = cy - 1 + Math.sin(a2) * rr * 0.86; k ? g.lineTo(px2, py2) : g.moveTo(px2, py2); }
      g.closePath(); g.fill(); g.stroke();
      g.beginPath(); g.moveTo(cx, cy + rad * 0.8); g.lineTo(cx, cy + rad * 1.5); g.moveTo(cx - rad * 0.2, cy + rad * 1.5); g.lineTo(cx + rad * 1.3, cy + rad * 1.5); g.stroke();
    }
  }

  // rivers
  RIVERS.forEach((rv) => {
    const pts = smoothPath(rv, 22).map(([u, v], i) => [u + Math.sin(i * 0.9) * 0.0022, v + Math.cos(i * 0.7) * 0.0034]);
    for (let i = 0; i < pts.length - 1; i++) {
      if (heightAt(...pts[i]) < -0.02) break;
      g.strokeStyle = 'rgba(52,100,128,0.9)';
      g.lineWidth = 2.4 + (i / pts.length) * 5.5;
      strokePath([pts[i], pts[i + 1]]);
    }
  });

  // railway
  const rail = smoothPath([[1.03, 0.335], [0.90, 0.30], [0.80, 0.40], [0.745, 0.55], [0.66, 0.70], [0.60, 0.80], [0.555, 0.86]], 20);
  g.strokeStyle = 'rgba(30,24,20,0.85)'; g.lineWidth = 2.2; strokePath(rail);
  for (let i = 2; i < rail.length - 1; i += 2) {
    const [x0, y0] = P(rail[i]), [x1, y1] = P(rail[i + 1]);
    const a = Math.atan2(y1 - y0, x1 - x0) + Math.PI / 2;
    g.beginPath(); g.moveTo(x0 - Math.cos(a) * 5.5, y0 - Math.sin(a) * 5.5); g.lineTo(x0 + Math.cos(a) * 5.5, y0 + Math.sin(a) * 5.5); g.stroke();
  }

  // roads
  const roads = ROUTES.ground.map((rt) => smoothPath(rt, 18));
  g.strokeStyle = 'rgba(58,38,26,0.92)'; g.lineWidth = 10.5; roads.forEach(strokePath);
  g.strokeStyle = '#d07c54'; g.lineWidth = 6; roads.forEach(strokePath);
  // lanes
  g.strokeStyle = 'rgba(58,38,26,0.55)'; g.lineWidth = 1.6; g.setLineDash([9, 6]);
  [[[0.57, 0.30], [0.66, 0.33], [0.78, 0.36]], [[0.60, 0.48], [0.66, 0.50], [0.72, 0.52]], [[0.80, 0.71], [0.82, 0.60], [0.72, 0.52]],
    [[0.62, 0.12], [0.73, 0.10], [0.84, 0.14]], [[0.57, 0.30], [0.48, 0.28], [0.43, 0.22]]].forEach((l) => strokePath(smoothPath(l, 10)));
  g.setLineDash([]);

  // grid
  g.strokeStyle = 'rgba(50,36,24,0.46)'; g.lineWidth = 1.7;
  g.beginPath();
  for (let x = 150; x < W; x += 150) { g.moveTo(x, 0); g.lineTo(x, H); }
  for (let y = 150; y < H; y += 150) { g.moveTo(0, y); g.lineTo(W, y); }
  g.stroke();
  g.strokeStyle = 'rgba(70,52,36,0.12)'; g.lineWidth = 0.8;
  g.beginPath();
  for (let x = 75; x < W; x += 150) { g.moveTo(x, 0); g.lineTo(x, H); }
  for (let y = 75; y < H; y += 150) { g.moveTo(0, y); g.lineTo(W, y); }
  g.stroke();

  // towns
  {
    const wide = (t, size, style) => { main.font = `${style} ${size}px ${SERIF}`; return main.measureText(t).width; }, line = (x, y, w, size) => scrap.keep(x - 22, y - size * 0.75 - 6, w + 44, size * 1.5 + 12), [hx, hy] = P(HQ);
    for (const t of TOWNS) if (t.size) { const [x, y] = P(t.at), size = 33 + t.size * 7; line(x + 24 + t.size * 9, y - 26 - t.size * 4, wide(t.name, size, 'italic 600'), size); }
    line(hx - 260, hy + 92, 440, 56); line(hx - 180, hy + 138, 280, 30); line(0.172 * W, 0.385 * H, wide('Xander I.', 32, 'italic 600'), 32);
    for (const at of [FRIENDLY.air, FRIENDLY.sea]) { const [x, y] = P(at); scrap.keep(x - 95, y - 78, 190, 192); }
  }
  g = scrap.both;
  const label = (text, x, y, size, opts = {}) => {
    g.font = `${opts.style || 'italic'} ${opts.weight || 600} ${size}px ${SERIF}`;
    g.textAlign = opts.align || 'left'; g.textBaseline = 'middle';
    g.lineWidth = 10; g.strokeStyle = 'rgba(228,214,176,0.78)';
    const on = opts.cover ? main : g; // what the campaign letters for itself goes on the map only, not on the scraps
    on.strokeText(text, x, y);
    g.fillStyle = opts.color || '#2a2018';
    on.fillText(text, x, y);
  };
  TOWNS.forEach((t) => {
    const [x, y] = P(t.at);
    g.fillStyle = 'rgba(34,26,20,0.9)';
    for (let i = 0; i < t.size * 9 + 5; i++) {
      const a = r() * 7, d = Math.sqrt(r()) * (15 + t.size * 12);
      const w = 6 + r() * 8, hh = 6 + r() * 6;
      g.save(); g.translate(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.8); g.rotate(r() * 0.8);
      g.fillRect(-w / 2, -hh / 2, w, hh); g.restore();
    }
    label(t.name, x + 24 + t.size * 9, y - 26 - t.size * 4, 33 + t.size * 7, { cover: t.size > 0 });
  });

  // front lines
  const toothed = (pts, color, side, width = 4) => {
    g.strokeStyle = color; g.lineWidth = width * 1.3; strokePath(pts);
    g.lineWidth = width;
    for (let i = 1; i < pts.length - 1; i += 2) {
      const [x0, y0] = P(pts[i]), [x1, y1] = P(pts[i + 1]);
      const a = Math.atan2(y1 - y0, x1 - x0) + (Math.PI / 2) * side;
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + Math.cos(a) * 15, y0 + Math.sin(a) * 15); g.stroke();
    }
  };
  const front = smoothPath([[0.415, 0.245], [0.50, 0.225], [0.585, 0.215], [0.68, 0.235], [0.76, 0.29], [0.845, 0.40], [0.90, 0.52], [0.985, 0.585]], 16)
    .map(([u, v], i) => [u + (i % 2 ? 0.0035 : -0.0035), v + (i % 2 ? -0.004 : 0.004)]);
  toothed(front, 'rgba(176,38,30,0.78)', -1);
  const own = [];
  for (let a = -168; a <= 22; a += 4) {
    const rad = (a * Math.PI) / 180, rr = 0.2 + 0.012 * Math.sin(a * 0.21);
    const p = [HQ[0] + (Math.cos(rad) * rr) / ASPECT + (a % 8 ? 0.003 : -0.003), HQ[1] + Math.sin(rad) * rr];
    if (heightAt(...p) > 0.01 && p[1] < 0.985) own.push(p);
  }
  toothed(own, 'rgba(34,70,138,0.8)', -1);

  // HQ and own positions
  {
    const [x, y] = P(HQ);
    g.strokeStyle = 'rgba(34,70,138,0.9)'; g.lineWidth = 3.5;
    g.beginPath(); g.arc(x, y, 34, 0, 7); g.stroke();
    g.lineWidth = 1.6; g.beginPath(); g.arc(x, y, 42, 0, 7); g.stroke();
    g.fillStyle = 'rgba(34,26,20,0.9)';
    for (let i = 0; i < 30; i++) {
      const a = r() * 7, d = Math.sqrt(r()) * 28;
      g.fillRect(x + Math.cos(a) * d - 3, y + Math.sin(a) * d - 3, 4 + r() * 5, 4 + r() * 4);
    }
    label('PORT HALDEN', x - 40, y + 92, 56, { cover: true, weight: 700, style: 'normal', align: 'center' });
    label('H.Q. 4th ARMY', x - 40, y + 138, 30, { cover: true, color: '#22468a', weight: 700, align: 'center' });
  }
  const unitBox = ([u, v], kind, text) => {
    const [x, y] = P([u, v]);
    if (kind !== 'g') g = main; // the campaign has the battery, but neither of the others
    g.strokeStyle = 'rgba(34,70,138,0.85)'; g.lineWidth = 2;
    g.setLineDash([10, 8]); g.beginPath(); g.arc(x, y, 62, 0, 7); g.stroke(); g.setLineDash([]);
    g.font = `700 25px ${SERIF}`; g.textAlign = 'center'; g.fillStyle = '#22468a';
    g.fillText(text, x, y + 92); g = scrap.both;
  };
  unitBox(FRIENDLY.ground, 'g', '12 Fd. Bty.');
  unitBox(FRIENDLY.air, 'a', '3 A.A. Bty.');
  unitBox(FRIENDLY.sea, 's', 'H.M.S. Wren');

  // crayon arrows: enemy axes of advance
  const crayon = (pts, color, width) => {
    const sm = smoothPath(pts, 12);
    for (let pass = 0; pass < 5; pass++) {
      g.strokeStyle = color; g.lineWidth = width * (0.6 + r() * 0.5);
      g.beginPath();
      sm.forEach((p, i) => { const [x, y] = P(p); const jx = (r() - 0.5) * 3, jy = (r() - 0.5) * 3; i ? g.lineTo(x + jx, y + jy) : g.moveTo(x + jx, y + jy); });
      g.stroke();
    }
    const [x1, y1] = P(sm[sm.length - 1]), [x0, y0] = P(sm[sm.length - 4]);
    const a = Math.atan2(y1 - y0, x1 - x0);
    g.fillStyle = color;
    for (let pass = 0; pass < 3; pass++) {
      g.beginPath();
      g.moveTo(x1 + Math.cos(a) * 30, y1 + Math.sin(a) * 30);
      g.lineTo(x1 + Math.cos(a + 2.2) * 26 + (r() - 0.5) * 4, y1 + Math.sin(a + 2.2) * 26);
      g.lineTo(x1 + Math.cos(a - 2.2) * 26 + (r() - 0.5) * 4, y1 + Math.sin(a - 2.2) * 26);
      g.fill();
    }
  };
  const red = 'rgba(186,36,28,0.24)';
  crayon([[0.645, 0.03], [0.655, 0.10], [0.625, 0.17]], red, 13);
  crayon([[0.985, 0.165], [0.93, 0.19], [0.875, 0.215]], red, 13);
  crayon([[0.985, 0.745], [0.93, 0.72], [0.875, 0.725]], red, 13);
  crayon([[0.10, 0.035], [0.105, 0.11], [0.10, 0.185]], red, 13);
  crayon([[0.20, 0.05], [0.205, 0.12], [0.20, 0.19]], red, 13);

  // sea lettering
  g.save();
  g.translate(0.222 * W, 0.47 * H); g.rotate(-Math.PI / 2 + 0.1);
  g.font = `italic 600 76px ${SERIF}`; g.fillStyle = 'rgba(36,76,100,0.6)'; g.textBaseline = 'middle';
  spaced(g, 'GREY   CHANNEL', 0, 0, 34);
  g.restore();
  label('Xander I.', 0.172 * W, 0.385 * H, 32, { cover: true, color: '#2a2018' });
  label('Halden Roads', 0.27 * W, 0.90 * H, 34, { color: 'rgba(50,92,116,0.85)', align: 'center' });

  // compass rose
  {
    const cx = 0.085 * W, cy = 0.80 * H, R = 118;
    g.strokeStyle = 'rgba(46,36,26,0.75)'; g.lineWidth = 1.5;
    g.beginPath(); g.arc(cx, cy, R * 0.62, 0, 7); g.stroke();
    g.beginPath(); g.arc(cx, cy, R * 0.68, 0, 7); g.stroke();
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2, l = i % 4 ? 5 : 10;
      g.beginPath(); g.moveTo(cx + Math.cos(a) * R * 0.68, cy + Math.sin(a) * R * 0.68);
      g.lineTo(cx + Math.cos(a) * (R * 0.68 + l), cy + Math.sin(a) * (R * 0.68 + l)); g.stroke();
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 - Math.PI / 2, len = i % 2 ? R * 0.5 : (i === 0 ? R * 1.15 : R * 0.86), wd = 0.2;
      const tip = [cx + Math.cos(a) * len, cy + Math.sin(a) * len];
      const l = [cx + Math.cos(a - wd * 3) * R * 0.16, cy + Math.sin(a - wd * 3) * R * 0.16];
      const rr = [cx + Math.cos(a + wd * 3) * R * 0.16, cy + Math.sin(a + wd * 3) * R * 0.16];
      g.fillStyle = 'rgba(46,36,26,0.82)';
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(l[0], l[1]); g.lineTo(tip[0], tip[1]); g.fill();
      g.fillStyle = 'rgba(236,226,196,0.9)';
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(rr[0], rr[1]); g.lineTo(tip[0], tip[1]); g.fill(); g.stroke();
    }
    g.font = `700 44px ${SERIF}`; g.fillStyle = 'rgba(46,36,26,0.9)'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('N', cx, cy - R * 1.36);
  }

  // spot heights and soundings
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 0; i < 260; i++) {
    const u = 0.04 + r() * 0.92, v = 0.05 + r() * 0.9, hh = heightAt(u, v), x = u * W, y = v * H;
    if (hh < -0.12 && i % 2 === 0) {
      g.font = `italic 600 19px ${SERIF}`; g.fillStyle = 'rgba(34,74,100,0.72)';
      g.fillText(String(Math.max(2, Math.round(-hh * 38 + r() * 3))), x, y);
    } else if (hh > 0.75 && i % 3 === 0) {
      g.fillStyle = 'rgba(60,36,20,0.9)'; g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill();
      g.font = `600 18px ${SERIF}`; g.fillText('·' + Math.round(hh * 310 + r() * 20), x + 26, y - 2);
    }
  }

  // margin and neatline
  const M = 46;
  g.fillStyle = '#e7dcbb';
  g.fillRect(0, 0, W, M); g.fillRect(0, H - M, W, M); g.fillRect(0, 0, M, H); g.fillRect(W - M, 0, M, H);
  g.strokeStyle = 'rgba(38,30,22,0.92)'; g.lineWidth = 3.4; g.strokeRect(M, M, W - 2 * M, H - 2 * M);
  g.lineWidth = 1.2; g.strokeRect(M - 9, M - 9, W - 2 * M + 18, H - 2 * M + 18);
  g.font = `700 25px ${SERIF}`; g.fillStyle = 'rgba(38,30,22,0.9)'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 0; i < 20; i++) { g.fillText(String.fromCharCode(65 + i), i * 150 + 75, 20); g.fillText(String.fromCharCode(65 + i), i * 150 + 75, H - 19); }
  for (let j = 0; j < 11; j++) { g.fillText(String(j + 1), 19, j * 150 + 75); g.fillText(String(j + 1), W - 19, j * 150 + 75); }

  // title block
  {
    g.save(); g.translate(64, 62); g.scale(1.45, 1.45);
    const x = 0, y = 0, w = 440, h = 132;
    g.fillStyle = 'rgba(236,227,198,0.94)'; g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgba(38,30,22,0.9)'; g.lineWidth = 2.4; g.strokeRect(x, y, w, h);
    g.lineWidth = 1; g.strokeRect(x + 6, y + 6, w - 12, h - 12);
    g.fillStyle = '#261e16'; g.textAlign = 'center';
    g.font = `700 27px ${SERIF}`; spaced(g, 'OPERATIONS MAP', x + w / 2, y + 34, 5);
    g.font = `600 19px ${SERIF}`; spaced(g, 'SHEET 7  ·  PORT HALDEN SECTOR', x + w / 2, y + 67, 2);
    g.font = `italic 16px ${SERIF}`; g.fillText('Scale 1 : 250,000   —   Corrected to 14 Sept.', x + w / 2, y + 96);
    g.font = `italic 14px ${SERIF}`; g.fillText('G.S.G.S. No. 2364.  Not to be taken into the front line.', x + w / 2, y + 116);
    g.restore();
  }
  // scale bar
  {
    const x = W - 560, y = H - 86;
    g.fillStyle = 'rgba(236,227,198,0.9)'; g.fillRect(x - 24, y - 34, 470, 62);
    for (let i = 0; i < 6; i++) { g.fillStyle = i % 2 ? '#e9dfc0' : '#261e16'; g.fillRect(x + i * 68, y, 68, 9); }
    g.strokeStyle = '#261e16'; g.lineWidth = 1.4; g.strokeRect(x, y, 408, 9);
    g.font = `600 16px ${SERIF}`; g.fillStyle = '#261e16'; g.textAlign = 'center';
    ['0', '5', '10', '15', '20', '25', '30'].forEach((t, i) => g.fillText(t, x + i * 68, y - 14));
    g.textAlign = 'left'; g.font = `italic 15px ${SERIF}`; g.fillText('Miles', x + 420 - 44, y + 22);
  }
  // SECRET stamp
  {
    const s = canvas(420, 150), q = s.getContext('2d');
    q.strokeStyle = q.fillStyle = 'rgba(168,30,26,0.78)'; q.lineWidth = 7;
    q.strokeRect(12, 12, 396, 126);
    q.font = '900 86px "Arial Black", Impact, sans-serif'; q.textAlign = 'center'; q.textBaseline = 'middle';
    spaced(q, 'SECRET', 210, 80, 8);
    q.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 2600; i++) { q.fillStyle = `rgba(0,0,0,${r() * 0.8})`; q.fillRect(r() * 420, r() * 150, 1 + r() * 3, 1 + r() * 3); }
    g.save(); g.translate(W - 330, 148); g.rotate(0.09); g.globalAlpha = 0.78; g.drawImage(s, -210, -75); g.restore();
  }

  // age: creases, stains, ring, edges
  const crease = (x0, y0, x1, y1) => {
    const a = Math.atan2(y1 - y0, x1 - x0) + Math.PI / 2, ox = Math.cos(a), oy = Math.sin(a);
    g.lineWidth = 2; g.strokeStyle = 'rgba(70,50,30,0.2)';
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    g.lineWidth = 5; g.strokeStyle = 'rgba(255,248,228,0.2)';
    g.beginPath(); g.moveTo(x0 + ox * 3.5, y0 + oy * 3.5); g.lineTo(x1 + ox * 3.5, y1 + oy * 3.5); g.stroke();
    g.lineWidth = 9; g.strokeStyle = 'rgba(70,50,30,0.06)';
    g.beginPath(); g.moveTo(x0 - ox * 5, y0 - oy * 5); g.lineTo(x1 - ox * 5, y1 - oy * 5); g.stroke();
  };
  crease(W / 3, 0, W / 3 + 4, H); crease((2 * W) / 3, 0, (2 * W) / 3 - 3, H); crease(0, H / 2, W, H / 2 + 5);
  [[W / 3, H / 2], [(2 * W) / 3, H / 2]].forEach(([x, y]) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, 40);
    gr.addColorStop(0, 'rgba(250,244,226,0.22)'); gr.addColorStop(1, 'rgba(250,244,226,0)');
    g.fillStyle = gr; g.fillRect(x - 40, y - 40, 80, 80);
  });
  for (let i = 0; i < 9; i++) {
    const x = r() * W, y = r() * H, rad = 60 + r() * 190;
    const gr = g.createRadialGradient(x, y, rad * 0.2, x, y, rad);
    gr.addColorStop(0, `rgba(120,84,40,${0.035 + r() * 0.05})`); gr.addColorStop(0.85, `rgba(120,84,40,${0.03 + r() * 0.03})`); gr.addColorStop(1, 'rgba(120,84,40,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill();
  }
  g.save(); g.translate(0.905 * W, 0.845 * H);
  for (let pass = 0; pass < 3; pass++) {
    g.strokeStyle = `rgba(96,58,26,${0.1 + pass * 0.03})`; g.lineWidth = 7 - pass * 2;
    g.beginPath();
    for (let a = 0; a <= 6.4; a += 0.1) { const rr = 92 + Math.sin(a * 3 + pass) * 1.6 - pass * 1.5; const x = Math.cos(a) * rr, y = Math.sin(a) * rr * 0.97; a ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
  }
  g.restore();
  const edge = (x0, y0, x1, y1) => {
    const gr = g.createLinearGradient(x0, y0, x1, y1);
    gr.addColorStop(0, 'rgba(96,64,30,0.3)'); gr.addColorStop(1, 'rgba(96,64,30,0)');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
  };
  edge(0, 0, 110, 0); edge(W, 0, W - 110, 0); edge(0, 0, 0, 100); edge(0, H, 0, H - 100);
  g = main;
  grain(g, W, H, r, 26000, 0.09);
  fibres(g, W, H, r, 2600, 0.1);
  c.under = scrap.kept;
  return c;
}

// ---------------------------------------------------------------- desk surfaces
export function paintWood(seed = 7) {
  const W = 2048, H = 1024, c = canvas(W, H), g = c.getContext('2d'), r = rng(seed);
  g.fillStyle = '#4b2e1a'; g.fillRect(0, 0, W, H);
  const planks = 5, ph = H / planks;
  for (let p = 0; p < planks; p++) {
    const tone = (r() - 0.5) * 0.16;
    g.fillStyle = tone > 0 ? `rgba(255,190,120,${tone})` : `rgba(0,0,0,${-tone})`;
    g.fillRect(0, p * ph, W, ph);
    const kx = r() * W, ky = p * ph + ph * (0.25 + r() * 0.5), ks = 14 + r() * 26;
    for (let i = 0; i < 150; i++) {
      const y0 = p * ph + r() * ph, lw = 0.6 + r() * 2.4, dark = r() < 0.6;
      g.strokeStyle = dark ? `rgba(24,12,4,${0.05 + r() * 0.16})` : `rgba(214,150,88,${0.03 + r() * 0.1})`;
      g.lineWidth = lw;
      const f = 0.002 + r() * 0.004, ph0 = r() * 7, amp = 2 + r() * 7;
      g.beginPath();
      for (let x = 0; x <= W; x += 16) {
        let y = y0 + Math.sin(x * f + ph0) * amp;
        const dx = x - kx, dy = y - ky, d2 = dx * dx / 9 + dy * dy;
        y += (Math.sign(dy) || 1) * ks * ks * 1.6 / (d2 / ks + ks) * Math.exp(-d2 / (ks * ks * 30));
        y = clamp(y, p * ph + 1, (p + 1) * ph - 1);
        x ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke();
    }
    const kg = g.createRadialGradient(kx, ky, 1, kx, ky, ks * 1.2);
    kg.addColorStop(0, 'rgba(18,8,2,0.75)'); kg.addColorStop(0.6, 'rgba(40,20,8,0.4)'); kg.addColorStop(1, 'rgba(40,20,8,0)');
    g.fillStyle = kg; g.save(); g.translate(kx, ky); g.scale(2.2, 1); g.beginPath(); g.arc(0, 0, ks * 1.2, 0, 7); g.fill(); g.restore();
    g.fillStyle = 'rgba(8,4,2,0.75)'; g.fillRect(0, p * ph - 1.5, W, 3);
    g.fillStyle = 'rgba(255,200,140,0.07)'; g.fillRect(0, p * ph + 2, W, 2);
  }
  grain(g, W, H, r, 22000, 0.07);
  return c;
}

export function paintLeather() {
  const W = 2048, H = 1536, c = canvas(W, H), g = c.getContext('2d'), r = rng(31);
  g.fillStyle = '#1f3a2d'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 60; i++) {
    const x = r() * W, y = r() * H, rad = 120 + r() * 380;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    const d = r() < 0.5;
    gr.addColorStop(0, d ? 'rgba(6,16,10,0.16)' : 'rgba(96,140,104,0.08)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  for (let i = 0; i < 90000; i++) {
    const d = r() < 0.55;
    g.fillStyle = d ? `rgba(4,12,8,${r() * 0.22})` : `rgba(150,190,150,${r() * 0.07})`;
    const s = 1 + r() * 2.6;
    g.beginPath(); g.arc(r() * W, r() * H, s, 0, 7); g.fill();
  }
  for (let i = 0; i < 70; i++) {
    g.strokeStyle = `rgba(160,200,160,${0.03 + r() * 0.06})`; g.lineWidth = 0.7 + r();
    const x = r() * W, y = r() * H, a = r() * 7, l = 30 + r() * 160;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + r() * 20, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  // gilt tooling
  const gold = (a) => `rgba(206,170,92,${a})`;
  const m = 52;
  g.strokeStyle = gold(0.85); g.lineWidth = 5; g.strokeRect(m, m, W - 2 * m, H - 2 * m);
  g.lineWidth = 1.6; g.strokeRect(m + 13, m + 13, W - 2 * m - 26, H - 2 * m - 26);
  g.strokeRect(m + 44, m + 44, W - 2 * m - 88, H - 2 * m - 88);
  g.fillStyle = gold(0.8);
  const dia = (x, y) => { g.beginPath(); g.moveTo(x, y - 8); g.lineTo(x + 8, y); g.lineTo(x, y + 8); g.lineTo(x - 8, y); g.fill(); g.beginPath(); g.arc(x + 15, y, 2, 0, 7); g.arc(x - 15, y, 2, 0, 7); g.fill(); };
  for (let x = m + 60; x < W - m - 40; x += 42) { dia(x, m + 28.5); dia(x, H - m - 28.5); }
  for (let y = m + 60; y < H - m - 40; y += 42) { g.save(); g.translate(m + 28.5, y); g.rotate(Math.PI / 2); dia(0, 0); g.restore(); g.save(); g.translate(W - m - 28.5, y); g.rotate(Math.PI / 2); dia(0, 0); g.restore(); }
  g.globalCompositeOperation = 'destination-out';
  g.globalCompositeOperation = 'source-over';
  for (let i = 0; i < 5000; i++) { g.fillStyle = `rgba(31,58,45,${r() * 0.8})`; const e = (r() * 4) | 0; const t = r(); const px = e < 2 ? lerp(m, W - m, t) : (e === 2 ? m + r() * 50 : W - m - r() * 50); const py = e < 2 ? (e ? m + r() * 50 : H - m - r() * 50) : lerp(m, H - m, t); g.fillRect(px, py, 1 + r() * 3, 1 + r() * 3); }
  return c;
}

// ---------------------------------------------------------------- paper goods
function paper(g, w, h, r, base = '#eadfbf') {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 6; i++) {
    const x = r() * w, y = r() * h, rad = 40 + r() * 160;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, 'rgba(140,100,50,0.07)'); gr.addColorStop(1, 'rgba(140,100,50,0)');
    g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  grain(g, w, h, r, (w * h) / 220, 0.1);
  fibres(g, w, h, r, (w * h) / 2400, 0.1);
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, 'rgba(90,60,30,0.1)'); gr.addColorStop(0.08, 'rgba(90,60,30,0)'); gr.addColorStop(0.92, 'rgba(90,60,30,0)'); gr.addColorStop(1, 'rgba(90,60,30,0.14)');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
}

function drawCode(g, code, x, y, d, color) {
  // returns width. d = dot diameter.
  let cx = x;
  g.fillStyle = color;
  for (const s of code) {
    if (s === '.') { g.beginPath(); g.arc(cx + d / 2, y, d / 2, 0, 7); g.fill(); cx += d; }
    else { const w = d * 2.8; g.beginPath(); g.roundRect(cx, y - d / 2, w, d, d * 0.28); g.fill(); cx += w; }
    cx += d * 0.55;
  }
  return cx - d * 0.55 - x;
}
export function codeWidth(code, d) {
  let w = 0;
  for (const s of code) w += (s === '.' ? d : d * 2.8) + d * 0.55;
  return w - d * 0.55;
}

export function paintCodeCard() {
  const W = 520, H = 740, c = canvas(W, H), g = c.getContext('2d'), r = rng(88);
  paper(g, W, H, r, '#e9dcb6');
  g.strokeStyle = INK; g.lineWidth = 3; g.strokeRect(14, 14, W - 28, H - 28);
  g.lineWidth = 1; g.strokeRect(21, 21, W - 42, H - 42);
  g.fillStyle = INK; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `700 31px ${SERIF}`; spaced(g, 'MORSE CODE', W / 2, 58, 7);
  g.font = `italic 15px ${SERIF}`; g.fillText('Signal Service  ·  Army Form C. 398', W / 2, 88);
  g.beginPath(); g.moveTo(36, 106); g.lineTo(W - 36, 106); g.stroke();
  g.beginPath(); g.moveTo(W / 2, 118); g.lineTo(W / 2, H - 76); g.stroke();
  Object.keys(MORSE).forEach((L, i) => {
    const col = Math.floor(i / 13), row = i % 13;
    const x = 46 + col * 238, y = 140 + row * 42;
    g.font = `700 32px ${TYPE}`; g.textAlign = 'left'; g.fillStyle = INK;
    g.fillText(L, x, y + 1);
    drawCode(g, MORSE[L], x + 46, y, 14, INK);
  });
  g.beginPath(); g.moveTo(36, H - 68); g.lineTo(W - 36, H - 68); g.stroke();
  g.font = `italic 15px ${SERIF}`; g.textAlign = 'center';
  g.fillText('Short press, dot.  Long press, dash.', W / 2, H - 46);
  return c;
}

const ICONS = {
  ground(g, x, y) { g.fillRect(x - 15, y - 2, 30, 9); g.fillRect(x - 8, y - 9, 15, 8); g.fillRect(x + 5, y - 7, 15, 3); g.beginPath(); g.roundRect(x - 17, y + 6, 34, 6, 3); g.fill(); },
  sea(g, x, y) { g.beginPath(); g.moveTo(x - 18, y + 1); g.lineTo(x + 19, y + 1); g.lineTo(x + 12, y + 10); g.lineTo(x - 13, y + 10); g.fill(); g.fillRect(x - 7, y - 6, 12, 7); g.fillRect(x - 4, y - 13, 4, 8); g.fillRect(x + 2, y - 11, 3, 6); },
  // order tags (campaign): a flag selects a stack, an arrow sends it, a crate asks for reinforcements
  flag(g, x, y) { g.fillRect(x - 12, y - 16, 3, 30); g.beginPath(); g.moveTo(x - 9, y - 16); g.lineTo(x + 14, y - 9); g.lineTo(x - 9, y - 2); g.fill(); },
  arrow(g, x, y) { g.fillRect(x - 15, y - 3, 20, 7); g.beginPath(); g.moveTo(x + 3, y - 11); g.lineTo(x + 17, y + 0.5); g.lineTo(x + 3, y + 12); g.fill(); },
  crate(g, x, y) { g.fillRect(x - 13, y - 9, 26, 20); g.fillStyle = '#1f4488'; g.fillRect(x - 13, y - 1, 26, 3); g.fillRect(x - 1.5, y - 9, 3, 20); g.fillStyle = '#f2ead2'; },
  air(g, x, y) { g.beginPath(); g.ellipse(x, y, 4, 16, 0, 0, 7); g.fill(); g.beginPath(); g.ellipse(x, y - 3, 19, 4.5, 0, 0, 7); g.fill(); g.beginPath(); g.ellipse(x, y + 12, 8, 2.6, 0, 0, 7); g.fill(); },
};

// A manila tag carried by each enemy: morse on top, English revealed underneath.
// a chip: the small slips of the campaign, just the marks
const CHIP = { band: 16, pad: 12, tall: 70, mark: 19 };
export const chipSize = (letter) => ({ w: Math.ceil(CHIP.band + CHIP.pad * 2 + Math.max(44, codeWidth(MORSE[letter], CHIP.mark))), h: CHIP.tall });
export class TagPainter {
  constructor(word, branch, opts = {}) {
    this.word = word.toUpperCase();
    this.branch = branch;
    this.caption = opts.caption || ''; this.icon = opts.icon || branch;
    this.chip = !!opts.chip; // a chip is just the marks on a small slip: no icon, no caption, no letter box
    if (this.chip) this.caption = '';
    this.oy = this.caption ? 24 : 0; // room for a caption line above the marks
    this.codes = [...this.word].map((ch) => MORSE[ch]);
    this.D = 19; this.gap = 46; this.band = this.chip ? CHIP.band : 62; this.pad = this.chip ? CHIP.pad : 26;
    this.cells = this.codes.map((cd) => Math.max(44, codeWidth(cd, this.D)));
    this.W = Math.ceil(this.band + this.pad * 2 + this.cells.reduce((a, b) => a + b, 0) + this.gap * (this.cells.length - 1));
    if (this.caption) { const m = canvas(4, 4).getContext('2d'); m.font = `700 19px ${SERIF}`; this.W = Math.max(this.W, Math.ceil(this.band + 30 + m.measureText(this.caption).width + this.caption.length * 1.2)); }
    this.H = (this.chip ? CHIP.tall : 124) + this.oy;
    this.canvas = canvas(this.W, this.H);
    this.r = rng(this.word.charCodeAt(0) * 31 + this.word.length);
    this.base = canvas(this.W, this.H);
    this.#paintBase();
    this.draw({ done: 0, buffer: '', hot: false, locked: false, sent: false });
  }
  #shape(g, inset = 0) {
    const w = this.W, h = this.H, k = 22, i = inset;
    g.beginPath();
    g.moveTo(k + i, i + 2); g.lineTo(w - 8 - i, i + 2); g.quadraticCurveTo(w - 2 - i, i + 2, w - 2 - i, 8 + i);
    g.lineTo(w - 2 - i, h - 8 - i); g.quadraticCurveTo(w - 2 - i, h - 2 - i, w - 8 - i, h - 2 - i);
    g.lineTo(k + i, h - 2 - i); g.lineTo(2 + i, h - k - i); g.lineTo(2 + i, k + i); g.closePath();
  }
  #paintBase() {
    const g = this.base.getContext('2d'), w = this.W, h = this.H;
    g.save(); this.#shape(g); g.clip();
    paper(g, w, h, this.r, '#efe2bb');
    g.fillStyle = BRANCH_COLOR[this.branch]; g.fillRect(0, 0, this.band, h);
    g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(this.band - 3, 0, 3, h);
    if (!this.chip) { g.fillStyle = '#f2ead2'; ICONS[this.icon](g, this.band / 2 + 5, h / 2 + 18); }
    if (this.caption) { g.font = `700 19px ${SERIF}`; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = BRANCH_COLOR[this.branch]; spaced(g, this.caption, this.band + 14 + (g.measureText(this.caption).width + this.caption.length * 1.2) / 2, 19, 1.2); g.fillStyle = 'rgba(31,68,136,0.35)'; g.fillRect(this.band + 12, 31, w - this.band - 26, 1.5); }
    if (!this.chip) {
      g.beginPath(); g.arc(this.band / 2 + 3, 27, 10, 0, 7); g.fillStyle = '#c9a65a'; g.fill();
      g.beginPath(); g.arc(this.band / 2 + 3, 27, 5, 0, 7); g.fillStyle = '#17120c'; g.fill();
    }
    g.restore();
    this.#shape(g); g.strokeStyle = 'rgba(70,52,30,0.95)'; g.lineWidth = 2.5; g.stroke();
  }
  draw({ done = 0, buffer = '', hot = false, locked = false, sent = false, dim = false }) {
    const g = this.canvas.getContext('2d'), w = this.W, h = this.H;
    const RED = '#c4261b', BLUE = '#1f4488';
    g.clearRect(0, 0, w, h);
    g.drawImage(this.base, 0, 0);
    g.save(); g.translate(0, this.oy);
    let x = this.band + this.pad;
    this.codes.forEach((cd, i) => {
      const cw = this.cells[i], cx = x + (cw - codeWidth(cd, this.D)) / 2;
      if (i > 0) { g.fillStyle = 'rgba(60,46,30,0.38)'; g.fillRect(x - this.gap / 2 - 1, 14, 2, 94); }
      if (i < done) {
        // keyed: blue ink, with the letter stamped underneath
        drawCode(g, cd, cx, 34, this.D, BLUE);
        g.font = `700 54px ${TYPE}`; g.textAlign = 'center'; g.textBaseline = 'middle';
        if (!this.chip) { g.fillStyle = '#16110b'; g.fillText(this.word[i], x + cw / 2, 88); }
      } else {
        drawCode(g, cd, cx, 34, this.D, INK);
        const live = i === done && (hot || locked) && cd.startsWith(buffer);
        if (live && buffer) drawCode(g, buffer, cx, 34, this.D, RED);
        if (i === done && locked) {
          // caret under the next symbol to key
          let nx = cx; for (let k = 0; k < buffer.length; k++) nx += (cd[k] === '.' ? this.D : this.D * 2.8) + this.D * 0.55;
          const sw = cd[buffer.length] === '.' ? this.D : this.D * 2.8;
          g.fillStyle = RED; g.beginPath(); g.moveTo(nx + sw / 2, 50); g.lineTo(nx + sw / 2 - 8, 62); g.lineTo(nx + sw / 2 + 8, 62); g.fill();
        }
        g.strokeStyle = i === done && locked ? RED : 'rgba(60,46,30,0.5)'; g.lineWidth = i === done && locked ? 3 : 2;
        if (!this.chip) { g.setLineDash([5, 4]); g.strokeRect(x + cw / 2 - 19, 68, 38, 42); g.setLineDash([]); }
      }
      x += cw + this.gap;
    });
    g.restore();
    if (dim) { g.save(); this.#shape(g); g.clip(); g.fillStyle = 'rgba(226,214,180,0.62)'; g.fillRect(0, 0, w, h); g.restore(); }
    if (locked) { this.#shape(g, 3); g.strokeStyle = RED; g.lineWidth = 6; g.stroke(); }
    if (sent) {
      // the order has gone: the band turns red and reads SENT, leaving the word itself clear to read
      g.save(); this.#shape(g); g.clip();
      g.fillStyle = '#b3211a'; g.fillRect(0, 0, this.band, h);
      g.fillStyle = 'rgba(0,0,0,0.14)'; g.fillRect(this.band - 3, 0, 3, h);
      g.translate(this.band / 2 + 1, h / 2); g.rotate(-Math.PI / 2);
      g.font = '900 30px "Arial Black", Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = '#f6ecd2'; spaced(g, 'SENT', 0, 2, 4);
      g.restore();
      this.#shape(g, 3); g.strokeStyle = '#b3211a'; g.lineWidth = 5; g.stroke();
    }
  }
}

// The names of the campaign's towns, for either of its maps, where the pieces leave them to be read. at(n): the middle of a
// name, on the table. k: dots of the sheet to a table unit. isle: the line under
// the island's. A gateway has a striped frontier post at each end of its name.
function townNames(g, nodes, gates, at, k, W, H, cz, isle) {
  const post = (x, y) => {
    const w = 0.09 * k, h = 0.42 * k;
    g.fillStyle = 'rgba(30,20,12,0.35)'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + h * 0.7, y - h * 0.28); g.lineTo(x + h * 0.7 + w, y - h * 0.22); g.lineTo(x + w, y); g.fill();
    g.fillStyle = '#f1e6c8'; g.fillRect(x - w / 2, y - h, w, h); g.fillStyle = '#b3261c'; for (let i = 0; i < 3; i++) g.fillRect(x - w / 2, y - h + (i * h) / 3, w, h / 6);
    g.strokeStyle = '#2a1c12'; g.lineWidth = 0.018 * k; g.strokeRect(x - w / 2, y - h, w, h);
  };
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  const word = (t, x, y, color) => { g.lineWidth = 0.09 * k; g.strokeStyle = 'rgba(234,223,192,0.88)'; g.strokeText(t, x, y); g.fillStyle = color; g.fillText(t, x, y); };
  for (const n of nodes) {
    const [tx, tz] = at(n), x = tx * k + W / 2, y = (tz - cz) * k + H / 2, line = gates[n.id] ? ['gateway', '#a8261d'] : n.hq ? null : n.port ? [n.island ? isle : 'port', '#1f4488'] : null;
    g.font = `700 ${(n.hq ? 0.44 : 0.38) * k}px ${SERIF}`; word(n.name, x, y, '#231a12');
    const half = g.measureText(n.name).width / 2;
    if (gates[n.id]) { post(x - half - 0.13 * k, y + 0.17 * k); post(x + half + 0.13 * k, y + 0.17 * k); }
    if (line) { g.font = `italic 700 ${0.24 * k}px ${SERIF}`; word(line[0], x, y + 0.32 * k, line[1]); }
  }
}
// Laid over the battle map in the campaign: scraps of the bare map over the lettering it replaces, then its own.
export function paintCampaignNames(map, nodes, gates, at, cz) {
  const W = 2400, H = 1368, K = W / map.width, c = canvas(W, H), g = c.getContext('2d'), r = rng(77);
  for (const s of map.under) {
    const w = s.c.width, h = s.c.height, q = canvas(w, h), p = q.getContext('2d');
    p.drawImage(s.c, 0, 0); grain(p, w, h, r, Math.round((26000 * w * h) / (map.width * map.height)), 0.09);
    // its edges fade into the map
    p.globalCompositeOperation = 'destination-out';
    for (const [x0, y0, x1, y1] of [[0, 0, 12, 0], [w, 0, w - 12, 0], [0, 0, 0, 12], [0, h, 0, h - 12]]) { const f = p.createLinearGradient(x0, y0, x1, y1); f.addColorStop(0, 'rgba(0,0,0,1)'); f.addColorStop(1, 'rgba(0,0,0,0)'); p.fillStyle = f; p.fillRect(0, 0, w, h); }
    g.drawImage(q, s.x * K, s.y * K, w * K, h * K);
  }
  townNames(g, nodes, gates, at, W / MAP_W, W, H, cz, 'island');
  return c;
}

// The paper tape beside the key. entries: '.', '-', {letter}, {err:true}
export function paintTape(c, entries, live) {
  const g = c.getContext('2d'), W = c.width, H = c.height;
  if (!c._base) { c._base = canvas(W, H); const b = c._base.getContext('2d'); paper(b, W, H, rng(5), '#efe6cc'); b.fillStyle = 'rgba(40,70,120,0.25)'; b.fillRect(0, 8, W, 2); b.fillRect(0, H - 10, W, 2); }
  g.drawImage(c._base, 0, 0);
  const d = 20;
  let x = W - 70;
  if (live) { // mark being inked right now
    const w = live === '.' ? d : d * 2.8;
    g.fillStyle = '#c4261b'; g.beginPath(); g.roundRect(x - w, 40 - d / 2, w, d, live === '.' ? d / 2 : d * 0.28); g.fill();
    x -= w + d * 0.55;
  }
  for (let i = entries.length - 1; i >= 0 && x > -80; i--) {
    const en = entries[i];
    if (en === '.' || en === '-') {
      const w = en === '.' ? d : d * 2.8;
      g.fillStyle = INK; g.beginPath(); g.roundRect(x - w, 40 - d / 2, w, d, en === '.' ? d / 2 : d * 0.28); g.fill();
      x -= w + d * 0.55;
    } else if (en.letter) {
      // letter sits under the group that follows to its left
      let gw = 0;
      for (let k = i - 1; k >= 0 && (entries[k] === '.' || entries[k] === '-'); k--) gw += (entries[k] === '.' ? d : d * 2.8) + d * 0.55;
      g.font = `700 40px ${TYPE}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#22468a';
      g.fillText(en.letter, x - gw / 2 + d * 0.3, 92);
      x -= d * 1.1;
    } else if (en.err) {
      g.strokeStyle = '#c4261b'; g.lineWidth = 5;
      g.beginPath(); g.moveTo(x - 22, 26); g.lineTo(x - 2, 54); g.moveTo(x - 2, 26); g.lineTo(x - 22, 54); g.stroke();
      x -= 44;
    } else if (en.end) {
      g.fillStyle = 'rgba(40,30,20,0.5)'; g.fillRect(x - 12, 18, 3, 80);
      x -= 34;
    }
  }
}

// Signals log pad
export function paintLog(c, lines, info) {
  const g = c.getContext('2d'), W = c.width, H = c.height;
  if (!c._base) {
    c._base = canvas(W, H); const b = c._base.getContext('2d'); paper(b, W, H, rng(77), '#ece2c6');
    b.fillStyle = INK; b.textAlign = 'center'; b.textBaseline = 'middle';
    b.font = `700 30px ${SERIF}`; spaced(b, 'SIGNALS LOG', W / 2, 46, 5);
    b.font = `italic 15px ${SERIF}`; b.fillText('Army Form C. 2121  ·  Messages out', W / 2, 76);
    b.strokeStyle = INK; b.lineWidth = 2; b.beginPath(); b.moveTo(26, 96); b.lineTo(W - 26, 96); b.stroke();
    b.font = `700 14px ${SERIF}`; b.textAlign = 'left';
    b.fillText('TIME', 34, 114); b.fillText('TO', 122, 114); b.fillText('ORDER', 212, 114); b.fillText('RESULT', 350, 114);
    b.lineWidth = 1; b.strokeStyle = 'rgba(40,70,120,0.4)';
    for (let i = 0; i < 9; i++) { b.beginPath(); b.moveTo(26, 128 + i * 42 + 34); b.lineTo(W - 26, 128 + i * 42 + 34); b.stroke(); }
    b.strokeStyle = 'rgba(168,30,26,0.5)'; b.beginPath(); b.moveTo(108, 100); b.lineTo(108, H - 70); b.stroke();
  }
  g.drawImage(c._base, 0, 0);
  g.textBaseline = 'middle'; g.textAlign = 'left';
  lines.slice(-9).forEach((ln, i) => {
    const y = 128 + i * 42 + 16;
    g.font = `700 24px ${TYPE}`; g.fillStyle = '#231c14';
    g.fillText(ln.time, 30, y); g.fillText(ln.to, 120, y); g.fillText(ln.word, 210, y);
    g.fillStyle = ln.ok ? '#22468a' : '#b3211a'; g.fillText(ln.result, 348, y);
  });
  g.font = `italic 600 20px ${SERIF}`; g.fillStyle = '#231c14'; g.textAlign = 'center';
  g.fillText(info, W / 2, H - 38);
}

export function paintWatchFace() {
  const S = 256, c = canvas(S, S), g = c.getContext('2d');
  const gr = g.createRadialGradient(S / 2, S / 2, 10, S / 2, S / 2, S / 2);
  gr.addColorStop(0, '#f3ecd6'); gr.addColorStop(1, '#ddd1ae');
  g.fillStyle = gr; g.beginPath(); g.arc(S / 2, S / 2, S / 2, 0, 7); g.fill();
  g.fillStyle = INK; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 26px ${SERIF}`;
  for (let i = 1; i <= 12; i++) { const a = (i / 12) * Math.PI * 2 - Math.PI / 2; g.fillText(String(i), S / 2 + Math.cos(a) * 92, S / 2 + Math.sin(a) * 92 + 1); }
  g.strokeStyle = INK;
  for (let i = 0; i < 60; i++) { const a = (i / 60) * Math.PI * 2; g.lineWidth = i % 5 ? 1 : 3; g.beginPath(); g.moveTo(S / 2 + Math.cos(a) * 114, S / 2 + Math.sin(a) * 114); g.lineTo(S / 2 + Math.cos(a) * 122, S / 2 + Math.sin(a) * 122); g.stroke(); }
  g.lineWidth = 1.5; g.beginPath(); g.arc(S / 2, S / 2 + 46, 22, 0, 7); g.stroke();
  return c;
}

// ---------------------------------------------------------------- campaign sheets and markers (the pieces are in flats.js)
// A small round strength marker: red for the enemy, blue for ours.
export function paintBadge(text, color = '#a8261d') {
  const S = 96, c = canvas(S, S), g = c.getContext('2d');
  g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.arc(S / 2 + 2, S / 2 + 3, 40, 0, 7); g.fill();
  g.fillStyle = color; g.beginPath(); g.arc(S / 2, S / 2, 40, 0, 7); g.fill();
  g.strokeStyle = '#f1e8cf'; g.lineWidth = 5; g.beginPath(); g.arc(S / 2, S / 2, 37, 0, 7); g.stroke();
  g.fillStyle = '#f6efd9'; g.font = `700 ${text.length > 1 ? 44 : 54}px ${TYPE}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, S / 2, S / 2 + 3);
  return c;
}

// The road map used for directing troops: towns as outlined plans, roads as broad white lines, little else.
// nodes: [{id, name, uv, hq}], edges: [[a, b, via?]], gates: {id: uv of the map-edge entry}
// Drawn over the road map while a stack is selected. Nothing is hidden: the roads the stack can use are inked
// solid blue, every other road is broken into a dotted line, and the places it cannot reach are a little fainter.
// from: uv of the selected town. to: uvs of the places it can go. lines: the roads and sea lanes it would use;
// others: every other road. Each is { pts: [uv...], sea }.
export function paintMoveMask(c, from, to, lines, others = []) {
  const g = c.getContext('2d'), W = c.width, H = c.height, k = W / 2000;
  g.globalCompositeOperation = 'source-over'; g.setLineDash([]);
  g.clearRect(0, 0, W, H);
  if (!from) return;
  const path = (pts) => { g.beginPath(); pts.forEach(([u, v], i) => (i ? g.lineTo(u * W, v * H) : g.moveTo(u * W, v * H))); };
  g.lineCap = 'butt'; g.lineJoin = 'round';
  // roads it cannot use: paper-coloured gaps turn the printed road into a dotted line
  g.strokeStyle = 'rgb(234,224,196)'; g.lineWidth = 34 * k; g.setLineDash([20 * k, 16 * k]);
  for (const l of others) if (!l.sea) { path(l.pts); g.stroke(); }
  g.setLineDash([]);
  // a light veil over what is out of reach: fainter, not gone
  g.fillStyle = 'rgba(232,221,190,0.36)'; g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'destination-out'; g.lineCap = 'round';
  g.strokeStyle = 'rgba(0,0,0,0.36)'; g.fillStyle = 'rgba(0,0,0,0.36)';
  // (only the veil is lifted here, so the dotted roads keep their gaps)
  for (const [u, v] of [from, ...to]) { g.beginPath(); g.ellipse(u * W, v * H + 22 * k, 205 * k, 118 * k, 0, 0, 7); g.fill(); }
  g.globalCompositeOperation = 'source-over';
  for (const l of lines) {
    g.strokeStyle = 'rgba(31,68,136,0.92)'; g.lineWidth = (l.sea ? 8 : 12) * k; g.setLineDash(l.sea ? [10 * k, 18 * k] : []);
    path(l.pts); g.stroke();
  }
  g.setLineDash([]);
}
// at(n): where the name of a town goes, on the table; cz: the middle of the table's map.
export function paintRoadMap(nodes, edges, gates, seaEdges = [], villages = [], at, cz) {
  const W = 2000, H = 1140, c = canvas(W, H), g = c.getContext('2d'), r = rng(1917);
  paper(g, W, H, r, '#eadfc0');
  const P = ([u, v]) => [u * W, v * H];
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
  // sea wash
  const GW = 250, GH = 143, small = canvas(GW, GH), sg = small.getContext('2d'), img = sg.createImageData(GW, GH);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) { const k = (j * GW + i) * 4, sea = heightAt(i / (GW - 1), j / (GH - 1)) < 0; img.data[k] = 150; img.data[k + 1] = 182; img.data[k + 2] = 192; img.data[k + 3] = sea ? 120 : 0; }
  sg.putImageData(img, 0, 0); g.imageSmoothingQuality = 'high'; g.drawImage(small, 0, 0, W, H);
  g.lineCap = 'round'; g.lineJoin = 'round';
  const line = (pts) => { g.beginPath(); pts.forEach((p, i) => { const [x, y] = P(p); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); };
  // sea routes: for a stack with a boat
  g.strokeStyle = 'rgba(31,68,136,0.75)'; g.lineWidth = 6; g.setLineDash([6, 16]);
  seaEdges.forEach(([a, b, via = []]) => line(smoothPath([byId[a].uv, ...via, byId[b].uv], 10))); g.setLineDash([]);
  const roads = edges.map(([a, b, via = []]) => smoothPath([byId[a].uv, ...via, byId[b].uv], 10));
  g.strokeStyle = '#3a2c1e'; g.lineWidth = 26; roads.forEach(line);
  g.strokeStyle = '#f6f0dc'; g.lineWidth = 17; roads.forEach(line);
  g.strokeStyle = 'rgba(168,38,29,0.55)'; g.lineWidth = 3; g.setLineDash([16, 14]); roads.forEach(line); g.setLineDash([]);
  // where the enemy comes in
  for (const [id, uv] of Object.entries(gates)) {
    g.strokeStyle = 'rgba(168,38,29,0.85)'; g.lineWidth = 7; g.setLineDash([22, 14]); line([uv, byId[id].uv]); g.setLineDash([]);
    const [x0, y0] = P(uv), [x1, y1] = P(byId[id].uv), a = Math.atan2(y1 - y0, x1 - x0), mx = x0 + (x1 - x0) * 0.55, my = y0 + (y1 - y0) * 0.55;
    g.fillStyle = 'rgba(168,38,29,0.9)'; g.beginPath(); g.moveTo(mx + Math.cos(a) * 30, my + Math.sin(a) * 30); g.lineTo(mx + Math.cos(a + 2.4) * 26, my + Math.sin(a + 2.4) * 26); g.lineTo(mx + Math.cos(a - 2.4) * 26, my + Math.sin(a - 2.4) * 26); g.fill();
  }
  // towns: an outline plan with a few streets
  for (const n of nodes) {
    const [x, y] = P(n.uv), R = n.hq || gates[n.id] ? 74 : 58, pts = [];
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, rr = R * (0.78 + r() * 0.4); pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.86]); }
    g.beginPath(); pts.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py))); g.closePath();
    g.fillStyle = n.hq ? 'rgba(120,150,200,0.5)' : 'rgba(196,160,120,0.6)'; g.fill();
    g.save(); g.clip(); g.strokeStyle = 'rgba(58,44,30,0.5)'; g.lineWidth = 3;
    for (let i = 0; i < 7; i++) { const a = r() * Math.PI, ox = (r() - 0.5) * R, oy = (r() - 0.5) * R; g.beginPath(); g.moveTo(x + ox - Math.cos(a) * R * 2, y + oy - Math.sin(a) * R * 2); g.lineTo(x + ox + Math.cos(a) * R * 2, y + oy + Math.sin(a) * R * 2); g.stroke(); }
    g.restore();
    g.strokeStyle = '#2a2018'; g.lineWidth = 5; g.beginPath(); pts.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py))); g.closePath(); g.stroke();
  }
  townNames(g, nodes, gates, at, W / MAP_W, W, H, cz, 'island · enemy ships sail from here');
  // villages: a dot and a name for bearings; they are not places to take
  for (const v of villages) {
    const [x, y] = P(v.uv);
    g.fillStyle = '#2a2018'; g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill();
    g.font = `italic 26px ${SERIF}`; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.lineWidth = 7; g.strokeStyle = 'rgba(234,223,192,0.9)'; g.strokeText(v.name, x + 18, y - 20); g.fillStyle = 'rgba(42,32,24,0.8)'; g.fillText(v.name, x + 18, y - 20);
  }
  // title and neatline
  g.strokeStyle = 'rgba(38,30,22,0.9)'; g.lineWidth = 5; g.strokeRect(26, 26, W - 52, H - 52);
  g.fillStyle = 'rgba(236,227,198,0.94)'; g.fillRect(52, 52, 520, 118); g.lineWidth = 3; g.strokeRect(52, 52, 520, 118);
  g.fillStyle = '#261e16'; g.textAlign = 'center'; g.font = `700 36px ${SERIF}`; spaced(g, 'ROAD MAP', 312, 92, 8);
  g.font = `italic 22px ${SERIF}`; g.fillText('Port Halden District  ·  for the movement of troops', 312, 136);
  for (const fx2 of [W / 3, (2 * W) / 3]) { g.strokeStyle = 'rgba(70,50,30,0.16)'; g.lineWidth = 3; g.beginPath(); g.moveTo(fx2, 0); g.lineTo(fx2 + 3, H); g.stroke(); }
  return c;
}

// The requisition form on the clipboard. rows: [{ type, name, code, note, beats, fears, cost, have, can }], foot: lines.
const FORM_TOP = 262, FORM_FOOT = 168;
export const formRow = (i, n) => FORM_TOP + ((i + 0.5) * (1180 - FORM_TOP - FORM_FOOT)) / n; // the middle of a row
// pic(type, side): the picture of an arm, as a canvas.
export function paintForm(c, { rows, supply, foot, warn, alarm, pic }) {
  const g = c.getContext('2d'), W = c.width, H = c.height, end = H - FORM_FOOT, tall = (end - FORM_TOP) / rows.length;
  const COL = [36, 516, 696, 804, 900, 996, W - 36]; // arm | beats | fears | cost | held | order
  if (!c._base) {
    c._base = canvas(W, H); const b = c._base.getContext('2d'); paper(b, W, H, rng(1098), '#ece2c6');
    b.fillStyle = INK; b.textAlign = 'center'; b.textBaseline = 'middle';
    b.font = `700 58px ${SERIF}`; spaced(b, 'INDENT FOR REINFORCEMENTS', W / 2, 158, 6);
    b.strokeStyle = INK; b.lineWidth = 3; b.strokeRect(COL[0], 204, W - 72, end - 204);
    b.lineWidth = 2; b.beginPath(); b.moveTo(COL[0], FORM_TOP); b.lineTo(W - 36, FORM_TOP); b.stroke();
    b.font = `700 37px ${SERIF}`; // (the narrow columns squeeze theirs a little)
    ['ARM', 'BEATS', 'FEARS', 'COST', 'HELD', 'ORDER'].forEach((t, i) => b.fillText(t, (COL[i] + COL[i + 1]) / 2, 235, COL[i + 1] - COL[i] - 10));
    for (const x of COL.slice(1, -1)) { b.beginPath(); b.moveTo(x, 204); b.lineTo(x, end); b.stroke(); }
    b.fillStyle = 'rgba(52,96,52,0.1)'; b.fillRect(COL[1], FORM_TOP, COL[2] - COL[1], end - FORM_TOP);
    b.fillStyle = 'rgba(168,30,26,0.1)'; b.fillRect(COL[2], FORM_TOP, COL[3] - COL[2], end - FORM_TOP);
    for (let i = 1; i < rows.length; i++) { const y = FORM_TOP + i * tall; b.beginPath(); b.moveTo(COL[0], y); b.lineTo(W - 36, y); b.stroke(); }
    rows.forEach((row, i) => {
      const y = formRow(i, rows.length), small = 104, put = (list, a, z) => list.forEach((t, k) => b.drawImage(pic(t, 'foe'), (a + z) / 2 + (k - (list.length - 1) / 2) * 88 - small / 2, y - small / 2, small, small));
      b.drawImage(pic(row.type, 'own'), 44, y - 71, 142, 142);
      put(row.beats, COL[1], COL[2]); put(row.fears, COL[2], COL[3]);
    });
  }
  g.drawImage(c._base, 0, 0);
  g.textBaseline = 'middle'; g.textAlign = 'left';
  g.font = `700 36px ${SERIF}`; g.fillStyle = INK; g.fillText('SUPPLY IN HAND', 60, 84); const after = 84 + g.measureText('SUPPLY IN HAND').width;
  g.font = `700 48px ${TYPE}`; g.fillStyle = '#1f4488'; g.fillText(supply, after, 86);
  rows.forEach((row, i) => {
    const y = formRow(i, rows.length);
    g.fillStyle = row.can ? INK : 'rgba(29,24,18,0.7)'; // (its tag is greyed: the words are still there to be learnt from)
    g.font = `700 46px ${SERIF}`; g.fillText(row.name.toUpperCase(), 190, y - 24);
    g.font = `italic 41px ${SERIF}`; g.fillText(row.note, 190, y + 30);
    g.font = `700 52px ${TYPE}`; g.textAlign = 'center';
    g.fillText(String(row.cost), (COL[3] + COL[4]) / 2, y); g.fillText(String(row.have), (COL[4] + COL[5]) / 2, y); g.fillText(row.code, 1346, y); g.textAlign = 'left';
  });
  // the lines at the foot, all in the one size that lets the longest fit
  const type = (size) => { g.font = `italic 700 ${size}px ${SERIF}`; }; type(42);
  g.textAlign = 'center'; g.fillStyle = INK; type(42 * Math.min(1, (W - 80) / Math.max(...foot.concat(warn).map((t) => g.measureText(t).width))));
  foot.concat(warn).forEach((t, i) => { if (t === warn && alarm) g.fillStyle = '#a8261d'; g.fillText(t, W / 2, end + 34 + i * 50); });
  g.textAlign = 'left';
}

export function paintBrassLabel(text) {
  // an engraved brass plate with a screw at each end
  const W = 384, H = 128, c = canvas(W, H), g = c.getContext('2d'), r = rng(text.length * 7 + 3);
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, '#d9b566'); gr.addColorStop(0.45, '#b98f3e'); gr.addColorStop(1, '#8f6b2a');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 700; i++) { g.strokeStyle = `rgba(${r() < 0.5 ? '255,236,170' : '70,46,10'},${0.05 + r() * 0.1})`; g.lineWidth = 1; const y = r() * H, x = r() * W; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 20 + r() * 80, y + (r() - 0.5) * 2); g.stroke(); }
  g.strokeStyle = 'rgba(50,32,8,0.75)'; g.lineWidth = 3; g.strokeRect(9, 9, W - 18, H - 18);
  g.font = `700 68px ${SERIF}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = 'rgba(255,240,190,0.5)'; spaced(g, text, W / 2 + 1.5, H / 2 + 5.5, 12);
  g.fillStyle = '#231505'; spaced(g, text, W / 2, H / 2 + 4, 12);
  for (const x of [30, W - 30]) { g.fillStyle = '#6e531f'; g.beginPath(); g.arc(x, H / 2, 9, 0, 7); g.fill(); g.strokeStyle = '#2a1c06'; g.lineWidth = 3; g.beginPath(); g.moveTo(x - 6, H / 2 - 4); g.lineTo(x + 6, H / 2 + 4); g.stroke(); }
  return c;
}

export function paintOrders() {
  const W = 560, H = 400, c = canvas(W, H), g = c.getContext('2d'), r = rng(404);
  paper(g, W, H, r, '#e3d6ad');
  g.fillStyle = 'rgba(40,70,120,0.85)'; g.textAlign = 'left'; g.textBaseline = 'middle';
  g.font = `700 24px ${SERIF}`; spaced(g, 'POST OFFICE TELEGRAPHS', W / 2, 38, 3);
  g.strokeStyle = 'rgba(40,70,120,0.7)'; g.lineWidth = 2; g.strokeRect(14, 14, W - 28, H - 28);
  g.beginPath(); g.moveTo(14, 62); g.lineTo(W - 14, 62); g.stroke();
  g.font = `italic 13px ${SERIF}`; g.fillText('Prefix  O.H.M.S.      Handed in at  G.H.Q.      Received  0538', 30, 80);
  const strip = (txt, y, rot) => {
    g.save(); g.translate(34, y); g.rotate(rot);
    g.fillStyle = '#f1e9d0'; g.fillRect(0, -17, 20 + txt.length * 15.2, 34);
    g.fillStyle = 'rgba(60,40,20,0.25)'; g.fillRect(0, 15, 20 + txt.length * 15.2, 2);
    g.font = `700 24px ${TYPE}`; g.fillStyle = '#1a1510'; g.textAlign = 'left'; g.fillText(txt, 10, 1);
    g.restore();
  };
  strip('TO SIGNAL OFFICER PORT HALDEN', 122, -0.006);
  strip('ENEMY EXPECTED AT FIRST LIGHT', 166, 0.008);
  strip('KEY ORDERS TO BTY WREN AND AA', 210, -0.004);
  strip('SHORT DOT  LONG DASH', 254, 0.006);
  strip('HOLD AT ALL COSTS  STOP', 298, -0.008);
  g.font = `italic 600 20px ${SERIF}`; g.fillStyle = 'rgba(30,24,18,0.8)'; g.fillText('G.O.C. Fourth Army', 330, 352);
  return c;
}

export function paintPaperBump() {
  // grey height map: creases, gentle buckling and fibre
  const W = 1024, H = 662, c = canvas(W, H), g = c.getContext('2d'), r = rng(61);
  g.fillStyle = '#808080'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 40; i++) {
    const x = r() * W, y = r() * H, rad = 80 + r() * 220, up = r() < 0.5;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, up ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'); gr.addColorStop(1, 'rgba(128,128,128,0)');
    g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  const crease = (x0, y0, x1, y1) => {
    for (const [w, a] of [[26, 0.1], [12, 0.18], [4, 0.5]]) { g.strokeStyle = `rgba(0,0,0,${a})`; g.lineWidth = w; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }
  };
  crease(W / 3, 0, W / 3 + 2, H); crease((2 * W) / 3, 0, (2 * W) / 3 - 1, H); crease(0, H / 2, W, H / 2 + 2);
  for (let i = 0; i < 9000; i++) { g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)'; g.fillRect(r() * W, r() * H, 1 + r() * 2, 1 + r() * 2); }
  return c;
}

export function paintLeatherBump() {
  const S = 512, c = canvas(S, S), g = c.getContext('2d'), r = rng(17);
  g.fillStyle = '#808080'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 9000; i++) {
    const x = r() * S, y = r() * S, rad = 2 + r() * 5;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, r() < 0.6 ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.35)'); gr.addColorStop(1, 'rgba(128,128,128,0)');
    g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  return c;
}

// ---------------------------------------------------------------- effects sprites
export function paintPuff(seed = 1) {
  const S = 128, c = canvas(S, S), g = c.getContext('2d'), r = rng(seed);
  for (let i = 0; i < 16; i++) {
    const a = r() * 7, d = r() * 26, rad = 20 + r() * 22;
    const x = S / 2 + Math.cos(a) * d, y = S / 2 + Math.sin(a) * d;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, 'rgba(255,255,255,0.34)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.14)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
  }
  return c;
}
export function paintGlow() {
  const S = 128, c = canvas(S, S), g = c.getContext('2d');
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,240,200,0.75)'); gr.addColorStop(0.6, 'rgba(255,170,80,0.22)'); gr.addColorStop(1, 'rgba(255,120,40,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  return c;
}
export function paintScorch(seed, kind) {
  const S = 256, c = canvas(S, S), g = c.getContext('2d'), r = rng(seed);
  if (kind === 'sea') {
    g.strokeStyle = 'rgba(40,80,110,0.55)';
    for (let i = 1; i <= 4; i++) {
      g.lineWidth = 3.4 - i * 0.6; g.beginPath();
      for (let a = 0; a <= 6.4; a += 0.15) { const rr = i * 24 + Math.sin(a * 5 + i) * 2.5; const x = S / 2 + Math.cos(a) * rr, y = S / 2 + Math.sin(a) * rr; a ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
    }
  } else {
    for (let i = 0; i < 26; i++) {
      const a = r() * 7, d = r() * 46, rad = 16 + r() * 34, x = S / 2 + Math.cos(a) * d, y = S / 2 + Math.sin(a) * d;
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, 'rgba(22,14,8,0.34)'); gr.addColorStop(1, 'rgba(22,14,8,0)');
      g.fillStyle = gr; g.fillRect(0, 0, S, S);
    }
    for (let i = 0; i < 40; i++) { const a = r() * 7, d = 30 + r() * 80; g.fillStyle = `rgba(22,14,8,${r() * 0.5})`; g.beginPath(); g.arc(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d, 1 + r() * 2.5, 0, 7); g.fill(); }
  }
  // red crayon cross
  for (let pass = 0; pass < 4; pass++) {
    g.strokeStyle = 'rgba(190,34,26,0.34)'; g.lineWidth = 9 + r() * 6; g.lineCap = 'round';
    const j = () => (r() - 0.5) * 8;
    g.beginPath(); g.moveTo(78 + j(), 78 + j()); g.lineTo(178 + j(), 178 + j()); g.moveTo(178 + j(), 78 + j()); g.lineTo(78 + j(), 178 + j()); g.stroke();
  }
  return c;
}
export function paintWake() {
  const W = 64, H = 256, c = canvas(W, H), g = c.getContext('2d'), r = rng(9);
  for (let i = 0; i < 260; i++) {
    const t = r(), y = t * H, spread = 4 + t * 26, x = W / 2 + (r() < 0.5 ? -1 : 1) * spread * (0.7 + r() * 0.3);
    g.fillStyle = `rgba(255,255,255,${(1 - t) * 0.5 * r()})`;
    g.beginPath(); g.arc(x, y, 1 + r() * 2.4, 0, 7); g.fill();
  }
  return c;
}
export function paintTagShadow() {
  const W = 256, H = 96, c = canvas(W, H), g = c.getContext('2d');
  g.filter = 'blur(7px)'; g.fillStyle = 'rgba(0,0,0,0.9)';
  g.beginPath(); g.roundRect(18, 16, W - 36, H - 34, 8); g.fill();
  return c;
}
export function paintShadowBlob() {
  const S = 128, c = canvas(S, S), g = c.getContext('2d');
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(0,0,0,0.6)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  return c;
}
