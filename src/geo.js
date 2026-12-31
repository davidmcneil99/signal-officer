// Geography of the operations map. Pure maths, shared by the map painter and the game.
// u,v are 0..1 across the sheet (v = 0 is north).

export const MAP_W = 20;
export const MAP_H = 11.4;
export const MAP_CZ = -0.9;
export const ASPECT = MAP_W / MAP_H;

export function hash2(x, y, seed = 0) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

export function vnoise(x, y, seed = 0) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const sx = xf * xf * (3 - 2 * xf), sy = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

export function fbm(x, y, oct = 4, seed = 0) {
  let s = 0, a = 0.5, n = 0;
  for (let i = 0; i < oct; i++) {
    s += vnoise(x, y, seed + i * 17) * a;
    n += a;
    x *= 2.03; y *= 2.03; a *= 0.5;
  }
  return s / n;
}

const bump = (u, v, cu, cv, r) => {
  const dx = (u - cu) * ASPECT, dy = v - cv;
  return Math.exp(-(dx * dx + dy * dy) / (r * r));
};
const sstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// < 0 is sea (depth), > 0 is land (elevation).
export function heightAt(u, v) {
  const x = u * ASPECT, y = v;
  const coast = 0.375 + 0.055 * Math.sin(v * 4.2 - 2.0) + 0.012 * Math.sin(v * 13 + 1);
  let h = (u - coast) * 3.2;
  h += (fbm(x * 3.3, y * 3.3, 5, 3) - 0.5) * 0.5;
  h += (fbm(x * 9.5 + 3, y * 9.5 + 8, 3, 29) - 0.5) * 0.3;
  h += bump(u, v, 0.33, 0.52, 0.035) * 0.45 - bump(u, v, 0.40, 0.30, 0.03) * 0.5 - bump(u, v, 0.425, 0.64, 0.03) * 0.5;
  h += bump(u, v, 0.52, 0.85, 0.085) * 0.55; // headland for the HQ
  h -= bump(u, v, 0.425, 0.915, 0.05) * 0.75; // harbour
  h += bump(u, v, 0.135, 0.42, 0.05) * 1.45; // island
  h += bump(u, v, 0.30, 0.10, 0.03) * 0.5; // cape
  if (h <= 0) return h;
  const hills = Math.pow(fbm(x * 2.4 + 9.1, y * 2.4 + 3.7, 4, 11), 1.6) * 2.2;
  return 0.12 * h + hills * sstep(0.0, 0.5, h) + 0.02;
}

// Catmull-Rom through the given points.
export function smoothPath(pts, per = 14) {
  const out = [];
  const P = (i) => pts[Math.min(pts.length - 1, Math.max(0, i))];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    for (let j = 0; j < per; j++) {
      const t = j / per, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t +
        (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)));
    }
  }
  out.push(pts[pts.length - 1].slice());
  return out;
}

export const HQ = [0.535, 0.845];
export const FRIENDLY = {
  ground: [0.672, 0.905],
  air: [0.628, 0.752],
  sea: [0.368, 0.905],
};

export const ROUTES = {
  ground: [
    [[0.60, -0.05], [0.62, 0.12], [0.57, 0.30], [0.60, 0.48], [0.565, 0.66], [0.545, 0.79]],
    [[1.05, 0.21], [0.90, 0.26], [0.78, 0.36], [0.72, 0.52], [0.63, 0.68], [0.565, 0.795]],
    [[1.05, 0.70], [0.92, 0.66], [0.80, 0.71], [0.68, 0.79], [0.59, 0.825]],
    [[0.86, -0.05], [0.84, 0.14], [0.78, 0.36], [0.72, 0.52], [0.63, 0.68], [0.565, 0.795]],
  ],
  sea: [
    [[0.055, -0.05], [0.065, 0.20], [0.045, 0.45], [0.10, 0.66], [0.24, 0.82], [0.40, 0.90]],
    [[0.235, -0.05], [0.24, 0.18], [0.235, 0.40], [0.27, 0.62], [0.33, 0.78], [0.41, 0.885]],
    [[-0.05, 0.74], [0.08, 0.83], [0.22, 0.93], [0.395, 0.915]],
  ],
};

export const RIVERS = [
  [[1.02, 0.515], [0.90, 0.47], [0.79, 0.455], [0.69, 0.41], [0.585, 0.415], [0.50, 0.39], [0.41, 0.385]],
  [[1.02, 0.965], [0.88, 0.93], [0.76, 0.95], [0.66, 0.985], [0.56, 0.975], [0.47, 0.985]],
];

export const TOWNS = [
  // size 0: a village printed for bearings, not a place to take in the campaign
  { name: 'Juniper Bay', at: [0.37, 0.215], size: 0 },
  { name: 'QUARRY HEAD', at: [0.385, 0.575], size: 1 },
  { name: 'ZELLEN', at: [0.62, 0.12], size: 2 },
  { name: 'Faubrey', at: [0.57, 0.30], size: 0 },
  { name: 'PERLENBURG', at: [0.90, 0.26], size: 3 },
  { name: 'Valmont', at: [0.78, 0.36], size: 0 },
  { name: 'BELMOOR', at: [0.60, 0.48], size: 1 },
  { name: 'CROSS HOLLOW', at: [0.72, 0.52], size: 1 },
  { name: 'LYSE', at: [0.80, 0.71], size: 1 },
  { name: 'YARMSBY', at: [0.84, 0.14], size: 1 },
];
