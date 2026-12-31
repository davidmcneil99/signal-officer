// The campaign view on a table with nothing drawn: the real src/campaignView.js, rules engine, models and drawing library,
// with a stand-in for the browser (a page whose canvases ignore what is painted on them). For tests of what the view
// keeps from one frame, or one game, to the next. Needs Node 22.15 or later (registerHooks).
import { registerHooks } from 'node:module';

const lib = new URL('../lib/', import.meta.url).href;
registerHooks({ resolve: (name, ctx, next) => (name === 'three' ? { url: lib + 'three.module.js', shortCircuit: true } : name.startsWith('three/addons/') ? { url: lib + 'addons/' + name.slice(13), shortCircuit: true } : next(name, ctx)) });

const idle = () => {};
// a drawing context that takes every call and setting, and answers the few questions the painters ask
class CanvasRenderingContext2D { roundRect() {} }
const pen = (canvas) => new Proxy(new CanvasRenderingContext2D(), {
  get: (o, k) => (k === 'canvas' ? canvas : k === 'measureText' ? (s) => ({ width: String(s).length * 10 }) : k === 'createImageData' ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : /Gradient$/.test(String(k)) ? () => ({ addColorStop: idle }) : k in o ? o[k] : idle),
  set: (o, k, v) => { o[k] = v; return true; },
});
const element = () => { const on = new Set(), el = { style: {}, textContent: '', innerHTML: '', width: 300, height: 150, classList: { add: (c) => on.add(c), remove: (c) => on.delete(c), contains: (c) => on.has(c), toggle: (c, want = !on.has(c)) => (want ? on.add(c) : on.delete(c), want) } }; let g; el.getContext = () => (g = g || pen(el)); return el; };
const page = new Map(), byId = (id) => { if (!page.has(id)) page.set(id, element()); return page.get(id); };
Object.assign(globalThis, {
  CanvasRenderingContext2D, Path2D: class {}, innerWidth: 1440, innerHeight: 810, getComputedStyle: () => ({ visibility: 'visible' }),
  document: { createElement: element, createElementNS: element, getElementById: byId },
});
const kept = new Map(); // (Node has a localStorage of its own, which warns)
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) } });

const THREE = await import('three'), TX = await import('../src/textures.js'), MD = await import('../src/models.js');
const { MORSE } = await import('../src/morse.js'), { MAP_W, MAP_H, MAP_CZ } = await import('../src/geo.js'), { createCampaignView } = await import('../src/campaignView.js');

// Returns { view, game, scene, own, fired, byId, kept, frames(n, dt), begin(level, seed) }. fired: shells sent up, each [order, onHit].
// begin starts a campaign as main.js does: with the clock at nought.
export function table({ touch = false } = {}) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(35, 16 / 9, 0.1, 100), game = { mode: 'playing', kind: 'campaign', time: 0, kills: 0, hp: 5, log: [] }, fired = [], timers = [];
  camera.position.set(0, 17, 8); camera.lookAt(0, 0, 0.5); camera.updateMatrixWorld();
  const quiet = new Proxy({}, { get: () => idle }), own = Object.fromEntries(['ground', 'air', 'sea'].map((k) => [k, new THREE.Group()]));
  const map = Object.assign(element(), { under: [] }), later = globalThis.setTimeout;
  globalThis.setTimeout = idle; // (the view paints its pieces ahead by a timer, which would keep the tests from ending)
  const view = createCampaignView({
    scene, TX, MD, MORSE, camera, game, own, TOUCH: touch, center: 0, mapMat: new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(map) }),
    uv2w: ([u, v], y = 0) => new THREE.Vector3((u - 0.5) * MAP_W, y, (v - 0.5) * MAP_H + MAP_CZ), ctex: (c) => new THREE.CanvasTexture(c),
    fx: quiet, sound: quiet, diag: quiet, banner: idle, drawLog: idle, hqStruck: idle, dropTarget: idle, clock: () => '', endCampaign: idle,
    signaller: { buffer: '', lockedId: null, preview: () => ({ match: [], pick: null }) }, fire: (...a) => fired.push(a), after: (t, fn) => timers.push(fn),
  });
  globalThis.setTimeout = later;
  const frames = (n = 1, dt = 1 / 60) => { for (let i = 0; i < n; i++) { game.time += dt; view.update(dt); } };
  return { view, game, scene, own, fired, byId, kept, frames, begin: (level = 'regular', seed = 7) => { view.stop(); game.time = 0; view.start(level, seed); } };
}
