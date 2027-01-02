import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

import { MORSE, Keyer, Signaller } from './morse.js';
import { Drill, TIPS, tipFor, firstPick } from './drill.js';
import { Board, boardConfig, localBests, keepLocal, storedName, storeName, plausible } from './board.js';
import { boardView, bestsView, paintBoard } from './boardSheet.js';
import { CallSign } from './callsign.js';
import { Diag, flashDelta } from './diag.js';
import { createCampaignView } from './campaignView.js';
import { LEVELS, levelFrom, NODES, heldTowns, gatesSecured } from './campaign.js';
import { nightLine, fallLine, Slip } from './campaignReports.js';
const NODES_N = NODES.length;
import { MAP_W, MAP_H, MAP_CZ, ROUTES, HQ, FRIENDLY, smoothPath, heightAt } from './geo.js';
import * as TX from './textures.js';
import * as MD from './models.js';
import { FX } from './fx.js';
import { Sound } from './audio.js';

const $ = (id) => document.getElementById(id);
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const uv2w = ([u, v], y = 0) => V3((u - 0.5) * MAP_W, y, (v - 0.5) * MAP_H + MAP_CZ);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const DIT_MAX = 220;
// phone layout: the key sits beside the map instead of below it, so the map can fill a wide, short screen
const TOUCH = /[?&]touch=1/.test(location.search) || (window.matchMedia && matchMedia('(pointer: coarse)').matches) || /Android|iPhone|iPad/.test(navigator.userAgent);
document.documentElement.classList.toggle('touch', TOUCH);

// ------------------------------------------------------------------ renderer
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const DPR = Math.min(window.devicePixelRatio || 1, TOUCH ? 1.75 : 2);
renderer.setPixelRatio(DPR);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
const MAXA = renderer.capabilities.getMaxAnisotropy();

// ------------------------------------------------------------------ diagnostics
// A rolling log of what the game and the device are doing. In the Android app each line is also written to a
// file by the shell, and the LOG button copies that file into the phone's Downloads folder.
const SHELL = window.Shell || null;
const diag = new Diag({ now: () => performance.now(), sink: SHELL && SHELL.log ? (l) => SHELL.log(l) : null });
{
  const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
  diag.log('start', {
    when: new Date().toISOString(), ua: navigator.userAgent, touch: TOUCH, shell: !!SHELL,
    screen: [screen.width, screen.height], window: [innerWidth, innerHeight], dpr: window.devicePixelRatio, renderDpr: DPR,
    gpu: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown', webgl2: renderer.capabilities.isWebGL2, maxTexture: renderer.capabilities.maxTextureSize,
    three: THREE.REVISION, tapHighlight: getComputedStyle(canvas).webkitTapHighlightColor, maxTouchPoints: navigator.maxTouchPoints,
  });
}
window.addEventListener('error', (e) => diag.log('error', { msg: e.message, at: (e.filename || '').split('/').pop() + ':' + e.lineno }));
window.addEventListener('unhandledrejection', (e) => diag.log('rejection', { msg: String(e.reason && e.reason.message || e.reason) }));
canvas.addEventListener('webglcontextlost', () => diag.log('webgl-context-lost'));
// brightness at five fixed points of the picture, read straight from the frame: used to measure any flash on a press
const SAMPLE_AT = [[0.3, 0.45], [0.08, 0.5], [0.9, 0.5], [0.5, 0.08], [0.5, 0.93]];
const samplePx = new Uint8Array(4);
function sampleFrame() {
  const gl = renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  return SAMPLE_AT.map(([x, y]) => { gl.readPixels((x * w) | 0, ((1 - y) * h) | 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, samplePx); return Math.round(0.299 * samplePx[0] + 0.587 * samplePx[1] + 0.114 * samplePx[2]); });
}
const probe = { idle: null, idleAt: 0, win: null, presses: 0, frames: 0, worst: 0, since: performance.now() };

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070504);
{
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.32;
}
const camera = new THREE.PerspectiveCamera(34, 1, 1, 120);
const CAM_TARGET = TOUCH ? V3(1.5, 0, -0.75) : V3(0, 0, 1.6);
const CAM_DIR = V3(0, 1, 0.5).normalize();
let camBase = V3();

const ctex = (c, aniso = 8) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(aniso, MAXA); return t; };
const flat = (w, d, mat, x, y, z, ry = 0) => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), mat);
  m.position.set(x, y, z); m.rotation.y = ry; m.receiveShadow = true; scene.add(m); return m;
};
const paperMat = (map) => new THREE.MeshStandardMaterial({ map, roughness: 0.92, metalness: 0, color: 0xd9d4c8 });

// ------------------------------------------------------------------ lights
scene.add(new THREE.HemisphereLight(0xfff0dc, 0x20160e, 0.34));
const keyLight = new THREE.SpotLight(0xffe3bd, 2.5, 0, 0.9, 0.8, 0);
keyLight.position.set(-4, 19, -4.5);
keyLight.target.position.set(0.5, 0, 1.2);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(TOUCH ? 2048 : 4096, TOUCH ? 2048 : 4096);
keyLight.shadow.camera.near = 6; keyLight.shadow.camera.far = 34;
keyLight.shadow.bias = -0.0002; keyLight.shadow.normalBias = 0.012; keyLight.shadow.radius = 5;
scene.add(keyLight, keyLight.target);
const rim = new THREE.DirectionalLight(0x8eaad0, 0.22); rim.position.set(12, 8, 6); scene.add(rim);
const lampLight = new THREE.PointLight(0xffc27a, 60, 16, 1.7); lampLight.position.set(-12.2, 2.3, -5.4); scene.add(lampLight);
const sounderLight = new THREE.PointLight(0xff4a22, 0, 2.2, 1.8); scene.add(sounderLight);

// ------------------------------------------------------------------ desk
{
  const wood = ctex(TX.paintWood(), 8); wood.wrapS = wood.wrapT = THREE.RepeatWrapping; wood.repeat.set(1.6, 2.2);
  flat(70, 50, new THREE.MeshStandardMaterial({ map: wood, roughness: 0.48, metalness: 0 }), 0, -0.03, 1);
  const lea = ctex(TX.paintLeather(), 8);
  const lb = new THREE.CanvasTexture(TX.paintLeatherBump()); lb.wrapS = lb.wrapT = THREE.RepeatWrapping; lb.repeat.set(9, 6);
  flat(30.6, 19.6, new THREE.MeshStandardMaterial({ map: lea, roughness: 0.6, metalness: 0, bumpMap: lb, bumpScale: 0.9 }), 0, 0, 1.55);
}
const mapTex = ctex(TX.paintMap(), 16);
const blobTex = ctex(TX.paintShadowBlob());
{
  const sh = flat(MAP_W + 0.9, MAP_H + 0.9, new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, opacity: 0.5, depthWrite: false }), 0.1, 0.004, MAP_CZ + 0.12);
  sh.receiveShadow = false;
  // the blob is radial; use a boxy shadow built from a 9-slice-ish stack instead
  sh.visible = false;
  const edge = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.34, depthWrite: false });
  flat(MAP_W + 0.1, MAP_H + 0.1, edge, 0.07, 0.003, MAP_CZ + 0.08).receiveShadow = false;
  flat(MAP_W + 0.28, MAP_H + 0.28, edge.clone(), 0.1, 0.002, MAP_CZ + 0.12).material.opacity = 0.14;
}
const mapMat = paperMat(mapTex); mapMat.bumpMap = new THREE.CanvasTexture(TX.paintPaperBump()); mapMat.bumpScale = 2.2;
flat(MAP_W, MAP_H, mapMat, 0, 0.01, MAP_CZ);
[[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => {
  const p = MD.buildPin(); p.position.set(sx * (MAP_W / 2 - 0.22), 0.012, MAP_CZ + sz * (MAP_H / 2 - 0.22)); scene.add(p);
});

// ------------------------------------------------------------------ props
const key = MD.buildKey();
// keyRoot places the machine; rocker pivots it on its front edge so the whole thing bobs when keyed
const keyRoot = new THREE.Group(); if (TOUCH) { keyRoot.position.set(13.05, 0, 1.75); keyRoot.rotation.y = 0.1; } else { keyRoot.position.set(0.9, 0, 7.75); keyRoot.rotation.y = 0.3; }
keyRoot.scale.setScalar(1.3); scene.add(keyRoot);
const rocker = new THREE.Group(); rocker.position.z = 1.85; keyRoot.add(rocker);
key.group.position.z = -1.85; rocker.add(key.group);
const sounder = MD.buildSounder(); if (TOUCH) { sounder.position.set(13.05, 0, -3.3); sounder.rotation.y = 0.15; } else { sounder.position.set(4.6, 0, 7.0); sounder.rotation.y = -0.2; } scene.add(sounder);
keyRoot.updateMatrixWorld(true); sounder.updateMatrixWorld(true);
if (TOUCH) {
  const t0 = key.group.localToWorld(key.terminals[0].clone()), t1 = key.group.localToWorld(key.terminals[1].clone());
  const s0 = sounder.localToWorld(V3(-0.34, 0.24, 0.34)), s1 = sounder.localToWorld(V3(0.34, 0.24, 0.34));
  scene.add(MD.wire([[t0.x, t0.y, t0.z], [t0.x - 0.15, 0.1, t0.z - 0.5], [t0.x - 0.5, 0.045, -1.6], [s0.x - 0.3, 0.08, s0.z + 0.5], [s0.x, s0.y, s0.z]], 0x5a1d14));
  scene.add(MD.wire([[t1.x, t1.y, t1.z], [t1.x + 0.3, 0.1, t1.z - 0.5], [15.2, 0.045, -1.8], [17.5, 0.045, -2.6], [21, 0.045, -2.2]], 0x1d2a3a));
  scene.add(MD.wire([[s1.x, s1.y, s1.z], [s1.x + 0.4, 0.08, s1.z + 0.2], [16, 0.045, -3.4], [21, 0.045, -3.1]], 0x5a1d14));
} else {
  const t0 = key.group.localToWorld(key.terminals[0].clone()), t1 = key.group.localToWorld(key.terminals[1].clone());
  const s0 = sounder.localToWorld(V3(-0.34, 0.24, 0.34));
  scene.add(MD.wire([[t1.x, t1.y, t1.z], [t1.x + 0.3, 0.12, t1.z - 0.5], [3.0, 0.045, 5.75], [3.8, 0.06, 6.7], [s0.x, s0.y, s0.z]], 0x5a1d14));
  scene.add(MD.wire([[t0.x, t0.y, t0.z], [t0.x - 0.2, 0.1, t0.z - 0.45], [-0.6, 0.045, 5.4], [1.6, 0.045, 5.25], [5.2, 0.045, 5.35], [9.6, 0.045, 5.7], [17, 0.045, 5.3]], 0x1d2a3a));
  const s1 = sounder.localToWorld(V3(0.34, 0.24, 0.34));
  scene.add(MD.wire([[s1.x, s1.y, s1.z], [s1.x + 0.3, 0.08, s1.z + 0.3], [6.2, 0.045, 5.9], [9.6, 0.045, 5.95], [17, 0.045, 5.65]], 0x5a1d14));
}
const knobShadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, opacity: 0.3, depthWrite: false }));
knobShadow.position.set(0, 0.292, -0.3 + 1.52); knobShadow.renderOrder = 2; key.group.add(knobShadow);
sounderLight.position.copy(sounder.position).setY(1.1);
// the DROP button: a bell push on the desk, by the left thumb on a phone and beside the key on a PC
const dropBtn = MD.buildDropButton(ctex(TX.paintBrassLabel('DROP'), 8));
if (TOUCH) { dropBtn.position.set(-11.5, 0, 2.55); dropBtn.rotation.y = 0.06; dropBtn.scale.setScalar(1.05); } else { dropBtn.position.set(-3.4, 0, 8.75); dropBtn.rotation.y = -0.12; dropBtn.scale.setScalar(0.9); }
scene.add(dropBtn);
const dropAnim = { y: 0, v: 0, held: false, lit: 0 };
const tapeCanvas = document.createElement('canvas'); tapeCanvas.width = 1400; tapeCanvas.height = 120;
const tapeTex = ctex(tapeCanvas, 8);
{ const m = flat(7.6, 0.652, paperMat(tapeTex), -5.3, 0.016, 6.22, 0.03); m.castShadow = false; }
{
  // tape register: a small brass and walnut inker the tape runs out of
  const g = new THREE.Group(); g.position.set(-1.42, 0, 6.1); g.rotation.y = 0.03; scene.add(g);
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
  add(new THREE.BoxGeometry(0.86, 0.14, 0.96), MD.MAT.walnut, 0.1, 0.07, 0);
  add(new THREE.BoxGeometry(0.46, 0.3, 0.62), MD.MAT.bakelite, 0.2, 0.29, 0);
  add(new THREE.BoxGeometry(0.5, 0.03, 0.66), MD.MAT.brassDull, 0.2, 0.45, 0);
  add(new THREE.CylinderGeometry(0.17, 0.17, 0.1, 24).rotateX(Math.PI / 2), MD.MAT.brassDull, -0.18, 0.28, 0.36);
  add(new THREE.CylinderGeometry(0.1, 0.1, 0.6, 20).rotateX(Math.PI / 2), MD.MAT.steel, -0.26, 0.13, 0.0);
}
flat(3.25, 4.62, paperMat(ctex(TX.paintCodeCard(), 8)), -12.25, 0.014, 0.6, 0.045).visible = !TOUCH;
const logCanvas = document.createElement('canvas'); logCanvas.width = 512; logCanvas.height = 640;
const logTex = ctex(logCanvas, 8);
flat(3.3, 4.12, paperMat(logTex), 12.3, 0.014, -1.6, -0.05).visible = !TOUCH;
flat(3.3, 4.12, new THREE.MeshStandardMaterial({ color: 0xb9ae90, roughness: 0.95 }), 12.37, 0.008, -1.54, -0.09).visible = !TOUCH;
const pencil = MD.buildPencil(); pencil.position.set(7.6, 0, 7.0); pencil.rotation.y = 0.22; scene.add(pencil);
const dividers = MD.buildDividers(); dividers.position.set(12.0, 0, 6.6); dividers.rotation.y = 2.3; scene.add(dividers);
const lamp = MD.buildLamp(); lamp.position.set(-12.9, 0, -6.4); lamp.rotation.y = 0.45; scene.add(lamp);
const mug = MD.buildMug(); mug.position.set(12.6, 0, -5.9); mug.rotation.y = -0.7; scene.add(mug);
const watch = MD.buildWatch(ctex(TX.paintWatchFace())); watch.position.set(12.2, 0, 2.6); watch.rotation.y = 0.35; watch.scale.setScalar(0.92); scene.add(watch);
if (TOUCH) { watch.position.set(13.2, 0, -5.9); mug.visible = false; }
const ashtray = MD.buildAshtray(); ashtray.position.set(-12.4, 0, 5.6); scene.add(ashtray);
flat(4.2, 3.0, paperMat(ctex(TX.paintOrders(), 8)), -7.6, 0.013, 8.9, -0.07);
const magnifier = MD.buildMagnifier(); magnifier.position.set(6.6, 0, 9.1); magnifier.rotation.y = -0.5; scene.add(magnifier);
const spare = MD.buildSpareBlocks(); spare.position.set(-12.6, 0, -3.3); spare.rotation.y = 0.4; scene.add(spare); spare.visible = !TOUCH;

// ------------------------------------------------------------------ own forces
const hq = MD.buildHQ(); hq.position.copy(uv2w(HQ, 0.012)); hq.scale.setScalar(1.5); scene.add(hq);
const HQ_POS = uv2w(HQ, 0.3);
const own = {
  ground: MD.buildFieldGun(), air: MD.buildAAGun(), sea: MD.buildShip(true),
};
own.ground.position.copy(uv2w(FRIENDLY.ground, 0.012)); own.ground.scale.setScalar(1.7);
own.air.position.copy(uv2w(FRIENDLY.air, 0.012)); own.air.scale.setScalar(1.7);
own.sea.position.copy(uv2w(FRIENDLY.sea, 0.012)); own.sea.rotation.y = 2.6; own.sea.scale.setScalar(1.6);
Object.values(own).forEach((o) => { scene.add(o); o.userData.yaw = o.userData.turret ? o.userData.turret.rotation.y : 0; });
own.ground.userData.turret.rotation.y = own.ground.userData.yaw = 1.2;
own.air.userData.turret.rotation.y = own.air.userData.yaw = 2.0;

// ------------------------------------------------------------------ fx, sound, post
const fx = new FX(scene);
const sound = new Sound();
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: TOUCH ? 2 : 4 }));
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.28, 0.7, 0.92);
composer.addPass(bloom);
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uHit: { value: 0 }, uDim: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime, uHit, uDim; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      vec2 q = vUv - 0.5;
      float v = smoothstep(0.86, 0.3, length(q * vec2(1.0, 1.12)));
      c.rgb *= mix(0.3, 1.0, v);
      c.rgb = mix(c.rgb, c.rgb * vec3(1.06, 0.99, 0.9), 0.6);
      c.rgb += (h(vUv * 911.0 + uTime) - 0.5) * 0.022;
      c.rgb = mix(c.rgb, vec3(0.5, 0.03, 0.01), uHit * smoothstep(0.2, 0.8, length(q)) * 0.7);
      c.rgb *= 1.0 - uDim * 0.35;
      gl_FragColor = c;
    }`,
});
composer.addPass(grade);
composer.addPass(new OutputPass());

function fit() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  composer.setPixelRatio(DPR);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  document.documentElement.style.setProperty('--s', Math.min(1.8, Math.max(TOUCH ? 0.72 : 0.55, Math.min(h / 760, w / 900))).toFixed(3));
  document.documentElement.style.setProperty('--sheet', Math.min(1.8, Math.max(0.5, Math.min(h / (TOUCH ? 455 : 610), w / 660))).toFixed(3));
  document.documentElement.style.setProperty('--pad', document.getElementById('pad').offsetWidth + 'px'); // the strip at the top keeps clear of these buttons
  const pts = TOUCH ? [V3(-12.7, 0, -6.85), V3(15.7, 0, -6.85), V3(-12.8, 0, 5.15), V3(15.8, 0, 5.15), V3(0, 1.9, -7.2), V3(13, 0.9, 4.9)] : [V3(-14.3, 0, -7.0), V3(14.3, 0, -7.0), V3(-14.4, 0, 10.2), V3(14.4, 0, 10.2), V3(0, 0.9, 10.75), V3(0, 1.7, -7.6)];
  const v = V3();
  const ok = (d) => {
    camera.position.copy(CAM_TARGET).addScaledVector(CAM_DIR, d); camera.lookAt(CAM_TARGET); camera.updateMatrixWorld();
    return pts.every((p) => { v.copy(p).project(camera); return Math.abs(v.x) <= 0.985 && Math.abs(v.y) <= 0.975; });
  };
  let lo = 6, hi = 140;
  for (let i = 0; i < 26; i++) { const d = (lo + hi) / 2; ok(d) ? (hi = d) : (lo = d); }
  ok(hi);
  camBase.copy(camera.position);
  if (typeof diag !== 'undefined') diag.log('fit', { window: [w, h] });
}
window.addEventListener('resize', fit);
fit();

// ------------------------------------------------------------------ game data
const WORDS = {
  ground: [['AIM', 'TNT', 'MEN', 'HIT', 'GUN', 'TEN'], ['FIRE', 'TANK', 'MINE', 'SHOT', 'RAM', 'HOLD'], ['SHELL', 'SALVO', 'FLANK', 'SMOKE', 'TRENCH']],
  sea: [['SEA', 'NET', 'SUB', 'TIN', 'SET', 'EEL'], ['SINK', 'TORP', 'HELM', 'DIVE', 'SHIP', 'MAST'], ['FLEET', 'DEPTH', 'STERN', 'ASDIC', 'CONVOY']],
  air: [['AIR', 'ACE', 'SKY', 'FLY', 'AA', 'UP'], ['FLAK', 'WING', 'RAID', 'BOMB', 'ZOOM', 'DUCK'], ['FLARE', 'SIREN', 'ALOFT', 'SCRAM', 'BANDIT']],
};
const TO = { ground: 'BTY', sea: 'WREN', air: 'A.A.' };
const mkPath = (uvPts, y = 0) => {
  const pts = smoothPath(uvPts, 14).map((p) => uv2w(p, y));
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
  return { pts, cum, len: cum[cum.length - 1] };
};
const pathAt = (path, s, out) => {
  s = Math.min(Math.max(s, 0), path.len);
  let i = 1;
  while (i < path.cum.length - 1 && path.cum[i] < s) i++;
  const t = (s - path.cum[i - 1]) / Math.max(1e-6, path.cum[i] - path.cum[i - 1]);
  return out.copy(path.pts[i - 1]).lerp(path.pts[i], t);
};
const PATHS = { ground: ROUTES.ground.map((r) => mkPath(r, 0.012)), sea: ROUTES.sea.map((r) => mkPath(r, 0.012)) };
ROUTES.ground.forEach((r, i) => smoothPath(r, 6).forEach(([u, v]) => { if (u > 0 && u < 1 && v > 0 && v < 1 && heightAt(u, v) <= 0) console.warn('ground route', i, 'is at sea at', u.toFixed(2), v.toFixed(2)); }));
ROUTES.sea.forEach((r, i) => smoothPath(r, 6).forEach(([u, v]) => { if (u > 0 && u < 1 && v > 0 && v < 1 && heightAt(u, v) >= 0) console.warn('sea lane', i, 'is on land at', u.toFixed(2), v.toFixed(2)); }));
const airPath = () => {
  const e = Math.random();
  const start = e < 0.5 ? [rand(0.12, 0.95), -0.07] : e < 0.8 ? [1.07, rand(0.05, 0.6)] : [-0.07, rand(0.08, 0.55)];
  const mid = [(start[0] + HQ[0]) / 2 + rand(-0.09, 0.09), (start[1] + HQ[1]) / 2 + rand(-0.07, 0.07)];
  return mkPath([start, mid, HQ], 0);
};

const trailGeo = new THREE.PlaneGeometry(0.2, 0.07).rotateX(-Math.PI / 2);
const trailMat = new THREE.MeshStandardMaterial({ color: 0x8a120c, roughness: 1, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
const ringMat = new THREE.MeshBasicMaterial({ color: 0xd22a1c, transparent: true, opacity: 0.85, depthWrite: false });
const ring = new THREE.Group();
for (let i = 0; i < 8; i++) { const seg = new THREE.Mesh(new THREE.RingGeometry(0.66, 0.72, 10, 1, (i / 8) * Math.PI * 2, 0.5).rotateX(-Math.PI / 2), ringMat); ring.add(seg); }
ring.visible = false; ring.renderOrder = 2; scene.add(ring);
const stringMat = new THREE.LineBasicMaterial({ color: 0x2c2014 });

const tagShadowMat = new THREE.SpriteMaterial({ map: ctex(TX.paintTagShadow()), depthTest: false, depthWrite: false, transparent: true, opacity: 0.5 });
let uid = 1;
class Enemy {
  constructor(branch, word, wave, ext = false) {
    this.id = uid++; this.branch = branch; this.word = word; this.state = 'alive';
    this.done = 0; this.locked = false; this.s = 0; this.age = 0; this.dead = 0;
    const sp = 0.86 * (1 + 0.06 * (wave - 1));
    if (branch === 'ground') { this.path = pick(PATHS.ground); this.speed = 0.25 * sp; this.model = MD.buildTank(); this.model.scale.setScalar(1.9); this.alt = 0; this.tagOff = V3(0, 0.85, -0.7); }
    else if (branch === 'sea') { this.path = pick(PATHS.sea); this.speed = 0.28 * sp; const big = Math.random() < 0.3; this.model = MD.buildShip(false, big); this.model.scale.multiplyScalar(1.5); this.alt = 0; this.tagOff = V3(0, 0.95, -0.75); }
    else { this.path = airPath(); this.speed = 0.4 * sp; const b = Math.random() < 0.35; this.model = MD.buildPlane(b); this.model.scale.multiplyScalar(1.6); this.alt = 1.15; this.tagOff = V3(0, 0.3, -0.75); if (b) this.speed *= 0.85; }
    this.pos = V3(); this.yaw = null; this.vel = V3(); this.side = branch === 'air' ? 0 : rand(-0.22, 0.22);
    // ext: the campaign drives this unit's position itself, rather than a fixed route to HQ
    if (ext) { this.ext = true; this.path = { pts: [V3(), V3(1, 0, 0)], cum: [0, 1], len: 1e9 }; this.speed = 0; this.side = 0; this.extPos = V3(); this.extDist = 9; }
    scene.add(this.model);
    this.painter = new TX.TagPainter(word, branch);
    this.tex = ctex(this.painter.canvas, 4);
    this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, depthTest: false, depthWrite: false, transparent: true, color: 0xd6cfbd }));
    this.tag.center.set(0.5, 0);
    this.shadow = new THREE.Sprite(tagShadowMat); this.shadow.center.set(0.5, 0); this.shadow.renderOrder = 18; scene.add(this.shadow);
    this.tagH = TOUCH ? 1.45 : 1.0; this.push = 0; this.pushTo = 0; this.tagScale = 1; this.tagAspect = this.painter.W / this.painter.H;
    scene.add(this.tag);
    this.string = new THREE.Line(new THREE.BufferGeometry().setFromPoints([V3(), V3()]), stringMat); this.string.frustumCulled = false; this.string.renderOrder = 19;
    this.string.material.depthTest = false;
    scene.add(this.string);
    this.trail = []; this.trailAt = 0; this.dirty = true; this.smokeAcc = 0;
    this.update(0);
  }
  get dist() { return this.ext ? this.extDist : this.path.len - this.s; }
  // how far it is from Port Halden as the crow flies: when two tags share a code, the one nearest HQ is taken
  get hqDist() { return this.ext ? this.extDist : Math.hypot(this.pos.x - HQ_POS.x, this.pos.z - HQ_POS.z); }
  retag(word) {
    this.word = word; this.done = 0; this.tex.dispose();
    this.painter = new TX.TagPainter(word, this.branch); this.tex = ctex(this.painter.canvas, 4);
    this.tag.material.map = this.tex; this.tag.material.needsUpdate = true; this.tagAspect = this.painter.W / this.painter.H; this.dirty = true; this.age = 0;
  }
  redraw(buffer, hot) {
    this.painter.draw({ done: this.done, buffer, hot, locked: this.locked, sent: this.state !== 'alive', dim: !!this.dim && this.state === 'alive' });
    this.tex.needsUpdate = true; this.dirty = false;
  }
  update(dt, t = 0) {
    this.age += dt;
    if (this.state === 'alive' || this.state === 'doomed') {
      const before = this.pos.clone();
      let want;
      if (this.ext) {
        this.pos.copy(this.extPos);
        const mv = this.pos.clone().sub(before);
        want = mv.lengthSq() > 1e-7 ? Math.atan2(-mv.z, mv.x) : (this.yaw ?? -Math.PI / 2);
        this.s += mv.length();
      } else {
        this.s += this.speed * dt;
        pathAt(this.path, this.s, this.pos);
        const ahead = pathAt(this.path, this.s + 0.25, V3());
        want = Math.atan2(-(ahead.z - this.pos.z), ahead.x - this.pos.x);
        // keep a little to one side of the route so units sharing a road don't sit on top of each other
        const fade = Math.min(1, this.dist / 1.5);
        this.pos.x += Math.sin(want) * this.side * fade; this.pos.z += Math.cos(want) * this.side * fade;
      }
      if (this.yaw === null) this.yaw = want;
      let d = want - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * Math.min(1, dt * 4);
      if (dt > 0) this.vel.copy(this.pos).sub(before).divideScalar(dt);
      this.model.position.set(this.pos.x, this.pos.y + this.alt, this.pos.z);
      this.model.rotation.set(0, this.yaw, 0);
      if (this.branch === 'air') {
        this.model.position.y += Math.sin(t * 1.7 + this.id) * 0.05;
        this.model.userData.inner.rotation.x = Math.sin(t * 1.1 + this.id * 2) * 0.12 - d * 1.5;
        this.model.userData.props.forEach((p) => (p.rotation.x += dt * 40));
      } else if (this.branch === 'sea') {
        this.model.rotation.x = Math.sin(t * 1.3 + this.id) * 0.035;
        this.model.position.y += Math.sin(t * 1.9 + this.id) * 0.006;
      } else {
        this.model.position.y += Math.abs(Math.sin(t * 9 + this.id)) * 0.006;
      }
      if (this.s - this.trailAt > 0.3 && this.pos.x > -MAP_W / 2 && this.pos.x < MAP_W / 2 && this.pos.z > MAP_CZ - MAP_H / 2 && this.pos.z < MAP_CZ + MAP_H / 2) {
        this.trailAt = this.s;
        const m = new THREE.Mesh(trailGeo, trailMat); m.position.set(this.pos.x, 0.0135, this.pos.z); m.rotation.y = this.yaw; m.renderOrder = 1; m.receiveShadow = true;
        scene.add(m); this.trail.push(m);
        if (this.trail.length > 14) scene.remove(this.trail.shift());
      }
    }
    // tag
    const k = this.locked ? 1.28 : this.lit === 'pick' ? 1.14 : this.state === 'alive' ? 1 : 0.85;
    // while a letter is being keyed: tags that still match light up, the rest fall back
    this.tag.material.color.setHex(this.lit === 'pick' || this.lit === 'match' ? 0xffffff : this.lit === 'off' ? 0x8a8475 : 0xd6cfbd);
    this.tagScale += (k - this.tagScale) * Math.min(1, dt * 10);
    const pop = Math.max(0, 1 - this.age * 3);
    const h = this.tagH * this.tagScale * (1 - pop * 0.6);
    this.tag.scale.set(h * this.tagAspect, h, 1);
    const base = this.model.position;
    this.push += (this.pushTo - this.push) * Math.min(1, dt * 7);
    const hw = (h * this.tagAspect) / 2;
    const tx = Math.min(MAP_W / 2 + 0.6 - hw, Math.max(-MAP_W / 2 - 0.6 + hw, base.x + this.tagOff.x));
    const tz = Math.max(MAP_CZ - MAP_H / 2 + 0.2, base.z + this.tagOff.z - this.push);
    this.tag.position.set(tx, base.y + this.tagOff.y, tz);
    this.tag.renderOrder = this.locked ? 40 : 20 + Math.round((this.pos.z + 10));
    this.shadow.visible = this.tag.visible;
    this.shadow.scale.set(h * this.tagAspect * 1.07 + 0.12, h * 1.32, 1);
    this.shadow.position.set(this.tag.position.x + 0.07, this.tag.position.y - 0.08, this.tag.position.z + 0.16);
    const pa = this.string.geometry.attributes.position;
    pa.setXYZ(0, base.x, base.y + (this.branch === 'air' ? 0.08 : 0.3), base.z); pa.setXYZ(1, this.tag.position.x, this.tag.position.y + 0.02, this.tag.position.z); pa.needsUpdate = true;
  }
  dispose() {
    scene.remove(this.model, this.tag, this.string, this.shadow);
    this.tex.dispose(); this.tag.material.dispose(); this.string.geometry.dispose();
    this.trail.forEach((m) => scene.remove(m));
  }
}

// ------------------------------------------------------------------ game
const game = {
  kind: 'arcade', level: 'recruit', mode: 'title', paused: false, time: 0, wave: 0, score: 0, streak: 0, best: 0, hp: 5,
  enemies: [], toSpawn: 0, spawnTimer: 0, waveGap: 0, timers: [], tape: [], log: [], kills: 0, sent: 0, errors: 0,
  hit: 0, swallow: false,
  signing: false, // the card for signing the report is up
  offered: false, // this game's end has been offered to the board
  boardOpen: false, // the board sheet is up, in the place of the title or end card
};
const keyer = new Keyer({ ditMax: DIT_MAX });
const signaller = new Signaller({ letterGap: 620 });
const REST = -0.3, DOWN = 0.045;
const keyAnim = { a: REST, w: 0, rock: 0, rockV: 0, hop: 0, hopV: 0 };
const after = (sec, fn) => game.timers.push({ t: sec, fn });

let camp = null; // the campaign view, made once everything it needs exists
function hud() {
  const inCamp = game.kind === 'campaign' && camp && camp.active();
  const t = inCamp ? camp.hudText() : { a: ['Wave', game.wave || '—'], b: ['Score', game.score], c: ['Streak', game.streak] };
  $('l-a').textContent = t.a[0]; $('wave').textContent = t.a[1];
  $('l-b').textContent = t.b[0]; $('score').textContent = t.b[1];
  $('l-c').textContent = t.c[0]; $('streak').textContent = t.c[1];
  const pips = $('pips'), max = inCamp ? camp.c.cfg.hqHp : 5;
  pips.classList.toggle('many', max > 6);
  if (pips.children.length !== max) { pips.innerHTML = ''; for (let i = 0; i < max; i++) { const d = document.createElement('div'); d.className = 'pip'; pips.appendChild(d); } }
  [...pips.children].forEach((d, i) => d.classList.toggle('lost', i >= game.hp));
}
// News from the field. Nothing is ever shown over the map: on a PC it is a cue card laid on the desk at the
// bottom right, on a phone one line in the margin above the map.
function banner(t, s = '', secs = 2.6) {
  if (game.kind === 'campaign' && game.mode === 'playing') { news(t, s, secs); return; }
  if (TOUCH) { note(s ? `${t} · ${s}` : t, Math.max(2.6, Math.min(secs, 6))); return; }
  card(t, s, Math.max(7, secs + 4));
}
function note(text, secs = 3) {
  $('note').textContent = text; $('note').classList.add('show'); document.body.classList.add('noting');
  clearTimeout(note._t); note._t = setTimeout(clearNote, secs * 1000);
}
// The campaign's news. On a phone it has a slip of its own in the margin below the map, so that it never covers the
// order line or the briefing above the map, which the player is working from.
function news(t, s = '', secs = 4) {
  if (!TOUCH) { card(t, s, Math.max(7, secs + 4)); return; }
  $('news-t').textContent = t; $('news-s').textContent = s; $('news').classList.add('show');
  slip.up(game.time, secs); // update() takes it down
  // the game's clock stands still while it is paused: a word said then (SOUND OFF, LOG SAVED) goes by the room's
  clearTimeout(news._t); if (game.paused) news._t = setTimeout(clearSlip, Math.max(2.6, secs) * 1000);
}
const slip = new Slip();
function clearSlip() { clearTimeout(news._t); slip.down(); $('news').classList.remove('show'); }
function clearNote() { clearTimeout(note._t); $('note').classList.remove('show'); document.body.classList.remove('noting'); }
function card(t, s = '', secs = 8) {
  // one event, one card: a bare warning raised in the same tick as a full report of it is dropped
  if (!s && card._tick === game.time && card._full) return;
  card._tick = game.time; card._full = !!s;
  const el = document.createElement('div'); el.className = 'cue new';
  const h = document.createElement('div'); h.className = 'h'; h.textContent = `FIELD · ${clock()} HRS`;
  const tt = document.createElement('div'); tt.className = 't'; tt.textContent = t;
  el.append(h, tt);
  if (s) { const b = document.createElement('div'); b.className = 'b'; b.textContent = s; el.append(b); }
  const box = $('cards'); box.append(el);
  while (box.children.length > 3) box.firstChild.remove();
  requestAnimationFrame(() => el.classList.remove('new'));
  setTimeout(() => { el.classList.add('old'); setTimeout(() => el.remove(), 700); }, secs * 1000);
}
function clearNews() { clearNote(); clearSlip(); $('cards').replaceChildren(); }
const clock = () => { const m = 5 * 60 + 40 + Math.floor(game.time / 4); return String(Math.floor(m / 60) % 24).padStart(2, '0') + String(m % 60).padStart(2, '0'); };
function drawLog() {
  const info = game.mode === 'title' ? 'Stand to.' : `Wave ${game.wave}   ·   ${game.kills} destroyed   ·   best streak ${game.best}`;
  TX.paintLog(logCanvas, game.log, info); logTex.needsUpdate = true;
}
function drawTape() {
  const held = keyer.held(performance.now());
  TX.paintTape(tapeCanvas, game.tape, keyer.isDown ? (held < DIT_MAX ? '.' : '-') : null);
  tapeTex.needsUpdate = true;
}
function dirtyTags() { game.enemies.forEach((e) => (e.dirty = true)); }

function chooseWord(branch) {
  const tiers = game.wave <= 1 ? [0] : game.wave <= 3 ? [0, 1, 1] : game.wave <= 5 ? [1, 1, 2] : [1, 2, 2];
  const live = game.enemies.filter((e) => e.state === 'alive');
  const used = new Set(live.map((e) => e.word)), firsts = new Set(live.map((e) => e.word[0]));
  let pool = WORDS[branch][pick(tiers)].filter((w) => !used.has(w));
  if (!pool.length) pool = WORDS[branch].flat().filter((w) => !used.has(w));
  // prefer a first letter whose code can't be confused with (is no prefix of) one already on the table
  const codes = [...firsts].map((c) => MORSE[c]);
  const clear = pool.filter((w) => codes.every((c) => !c.startsWith(MORSE[w[0]]) && !MORSE[w[0]].startsWith(c)));
  const fresh = pool.filter((w) => !firsts.has(w[0]));
  return pick(clear.length ? clear : fresh.length ? fresh : pool);
}
function spawn(branch, word) {
  branch = branch || pick(['ground', 'ground', 'sea', 'sea', 'air']);
  const e = new Enemy(branch, word || chooseWord(branch), Math.max(1, game.wave));
  game.enemies.push(e);
  return e;
}
function startWave(n) {
  diag.log('wave', { n, score: game.score, hp: game.hp });
  game.wave = n; game.toSpawn = 3 + n * 2; game.spawnTimer = 1.6; game.spawned = 0;
  const lines = ['ENEMY SIGHTED OFF THE COAST', 'ARMOUR MASSING AT ZELLEN', 'RAIDERS OVER THE CHANNEL', 'THEY ARE COMING IN STRENGTH', 'HOLD THE PORT'];
  banner(`WAVE ${n}`, lines[(n - 1) % lines.length]);
  $('hint').innerHTML = HINT_ARCADE; // the campaign writes its own lines here
  $('hint').style.opacity = n === 1 ? 1 : 0;
  hud(); drawLog();
}
// ---- signals drill: a first-run tutorial with still targets and a coach card
const drillSeen = () => { try { return localStorage.getItem('so.drill') === '1'; } catch (e) { return false; } };
const markDrillSeen = () => { try { localStorage.setItem('so.drill', '1'); } catch (e) { /* storage may be unavailable */ } };
// the start menu: two buttons on the title card; the one to try first is marked
const tryFirst = () => firstPick({ drilled: drillSeen(), campaigned: game.mode === 'over' && game.kind === 'campaign' });
function sheetForDrill() {
  const seen = tryFirst() === 'campaign';
  $('m-drill').classList.toggle('pick', !seen); $('m-camp').classList.toggle('pick', seen); $('m-game').classList.remove('pick');
  $('go-note').textContent = (seen ? '' : 'New to morse? Start with the drill.  ') + (TOUCH ? '' : 'SPACE starts the one marked in red.');
  document.querySelectorAll('#levels button').forEach((b) => b.classList.toggle('on', b.dataset.l === game.level));
}
// kind: 'drill' | 'arcade' | 'campaign'
function begin(kind) {
  if (game.signing) return;
  if (game.boardOpen) return;
  if (!(game.mode === 'title' || (game.mode === 'over' && game.canRestart))) return;
  sound.init(); game.canRestart = false;
  $('sheet-list').style.display = '';
  diag.log('begin', { kind, level: game.level });
  startGame(kind === 'drill', kind === 'campaign' ? 'campaign' : 'arcade');
}
function hqStruck() { // (the campaign's: the pieces at Port Halden must stay in sight)
  game.streak = 0; game.hit = 1;
  fx.blast(HQ_POS.clone().add(V3(rand(-0.3, 0.3), 0, rand(-0.3, 0.3))), 1.5); sound.boom(1.3); sound.alarm(); fx.shake = 0.3;
  fx.decal(HQ_POS.clone().add(V3(rand(-0.5, 0.5), 0, rand(-0.5, 0.5))), 'ground', 1.4);
  hud();
}
// result: 'win' or 'lose' for the end of a campaign; none for any other sheet
// port: Port Halden itself fell
function dressSheet(result, port = false) {
  $('sheet').classList.toggle('port', port);
  $('sheet').classList.toggle('won', result === 'win'); $('sheet').classList.toggle('fell', result === 'lose');
  if (result) camp.paintCard($('sheet-pieces'), result);
}
function endCampaign(result, c) {
  diag.log('campaign-end', { result, t: Math.round(c.t), level: game.level, stats: c.stats, towns: heldTowns(c), gates: gatesSecured(c) });
  game.mode = 'over'; hud(); $('hint').style.opacity = 0;
  if (result === 'lose') for (let i = 0; i < 6; i++) after(i * 0.28, () => { fx.explosion(HQ_POS.clone().add(V3(rand(-0.7, 0.7), 0, rand(-0.6, 0.6))), rand(1, 1.7)); sound.boom(1.2); });
  else if (result === 'win') { sound.bell(); after(0.5, () => sound.bell()); }
  const mins = `${Math.floor(c.t / 60)} min ${String(Math.round(c.t % 60)).padStart(2, '0')} sec`;
  after(result === 'lose' ? 2.4 : 1.6, () => {
    clearNews(); // the last report must not lie across the card
    const night = c.reason === 'nightfall', fall = fallLine(c);
    dressSheet(result, !!fall);
    $('sheet-stamp').textContent = night ? 'NIGHTFALL' : result === 'win' ? 'VICTORY' : 'MOST SECRET';
    $('sheet-title').textContent = result === 'win' ? (night ? 'GROUND HELD' : 'THE LINE HOLDS') : (night ? 'OFFENSIVE FAILED' : 'PORT HALDEN LOST');
    $('sheet-sub').innerHTML = `The Halden Campaign &nbsp;·&nbsp; ${LEVELS[game.level].name} &nbsp;·&nbsp; ${mins}`;
    $('sheet-wire').innerHTML = `${fall ? `${fall} stop<br>` : ''}Gateways held ${gatesSecured(c)} of 4 &nbsp; places held ${heldTowns(c)} of ${NODES_N} stop<br>${c.stats.captures} towns taken &nbsp; ${c.stats.lost} of our units lost stop<br>${c.stats.destroyed} enemy destroyed &nbsp; ${c.stats.shots} rounds fired stop${night ? `<br>${nightLine(result)} stop` : ''}`;
    $('sheet-list').style.display = 'none';
    sheetForDrill();
    $('sheet').classList.remove('off'); $('veil').classList.remove('off');
    game.canRestart = true;
  });
}
// nearest point of a path to a map position: used to stand drill targets where the lesson wants them
function sNear(path, uv) {
  const w = uv2w(uv); let best = 0, bd = 1e9;
  for (let i = 0; i < path.pts.length; i++) { const d = Math.hypot(path.pts[i].x - w.x, path.pts[i].z - w.z); if (d < bd) { bd = d; best = path.cum[i]; } }
  return { s: best, d: bd };
}
function coach(tip) {
  const d = game.drill, st = d && d.step;
  $('coach').classList.toggle('show', !!d); $('coach').classList.toggle('drill', !!d);
  if (!d) return;
  $('coach').classList.toggle('strip', TOUCH); // on a phone the drill card is a strip in the margin, not over the map
  $('meter').style.display = ''; $('meter-l').style.display = ''; $('coach-skip').textContent = 'SKIP THE DRILL';
  $('coach-n').textContent = st ? `Signals drill  ·  ${d.place}` : 'Signals drill';
  $('coach-t').textContent = st ? st.title : 'DRILL COMPLETE';
  $('coach-x').textContent = st ? st.text : 'Good keying. The enemy is on the move: hold the port.';
  $('coach-tip').textContent = tip || '';
  $('coach-skip').style.display = st ? '' : 'none';
}
function drillSpawn(tip) {
  const st = game.drill.step;
  diag.log('drill-step', { place: game.drill.place, word: st.word, kind: st.kind });
  const e = spawn(st.branch, st.word);
  if (st.branch === 'air') e.path = mkPath([[st.at[0] - 0.22, st.at[1] - 0.5], st.at, HQ], 0);
  else e.path = PATHS[st.branch].reduce((a, b) => (sNear(b, st.at).d < sNear(a, st.at).d ? b : a));
  e.speed = 0; e.side = 0; e.s = sNear(e.path, st.at).s; e.drill = true; e.trailAt = 1e9;
  coach(tip);
}
function startDrill() {
  game.wave = 0; game.toSpawn = 0; game.waveGap = 1; game.drill = new Drill();
  $('hint').style.opacity = 0; hud(); drawLog();
  drillSpawn();
}
function finishDrill(skipped) {
  if (!game.drill) return;
  diag.log('drill-end', { skipped: !!skipped });
  markDrillSeen(); sheetForDrill();
  game.enemies.filter((e) => e.drill && (e.state === 'alive')).forEach((e) => { e.state = 'gone'; e.dispose(); });
  game.enemies = game.enemies.filter((e) => e.state !== 'gone');
  signaller.cancel();
  game.drill.index = game.drill.steps.length; coach();
  const d = game.drill;
  after(skipped ? 0.2 : 2.6, () => {
    if (game.drill !== d) return;
    game.drill = null; coach();
    Object.assign(game, { score: 0, streak: 0, best: 0, kills: 0, sent: 0, errors: 0, log: [], waveGap: 0 });
    if (game.mode === 'playing') startWave(1);
  });
}
function startGame(withDrill, kind = 'arcade') {
  if (camp) camp.stop();
  closeSign(); closeBoard();
  dressSheet();
  game.kind = kind;
  game.enemies.forEach((e) => e.dispose()); game.enemies = [];
  fx.clearDecals();
  game.drill = null; coach();
  Object.assign(game, { mode: 'playing', paused: false, waveGap: 0, score: 0, streak: 0, best: 0, hp: 5, tape: [], log: [], kills: 0, sent: 0, errors: 0, timers: [], time: 0, offered: false });
  resultLine();
  signaller.cancel(); signaller.setTargets([]);
  $('sheet').classList.add('off'); $('veil').classList.add('off');
  if (kind === 'campaign') { game.wave = 0; game.toSpawn = 0; camp.start(game.level); game.hp = camp.c.hqHp; hud(); drawLog(); }
  else if (withDrill) startDrill(); else startWave(1);
  drawTape();
}
function gameOver() {
  diag.log('game-over', { wave: game.wave, score: game.score, kills: game.kills, errors: game.errors });
  game.mode = 'over'; game.offered = false;
  // (a shot still in the air has counted in the streak but not yet as a kill)
  const kept = game.kind === 'arcade' && !game.drill && game.score > 0;
  if (kept) { keepLocal({ score: game.score, wave: game.wave, kills: game.kills, streak: Math.min(game.best, game.kills) }); offerBest(); }
  for (let i = 0; i < 6; i++) after(i * 0.28, () => { fx.explosion(HQ_POS.clone().add(V3(rand(-0.7, 0.7), 0, rand(-0.6, 0.6))), rand(1, 1.7)); sound.boom(1.2); });
  // hold: how long its buttons wait (they appear where SEND and SKIP were, under a finger that may tap twice)
  const endCard = (hold = 0) => {
    dressSheet();
    $('sheet-stamp').textContent = 'MOST SECRET';
    $('sheet-title').textContent = 'PORT HALDEN LOST';
    $('sheet-sub').innerHTML = `Signals closed down at ${clock()} hrs`;
    $('sheet-wire').innerHTML = `Held through wave ${game.wave} stop<br>${game.kills} enemy units destroyed stop<br>Score ${game.score} &nbsp; best streak ${game.best} stop`;
    $('sheet-list').style.display = 'none';
    sheetForDrill(); resultLine();
    $('sheet').classList.remove('off'); $('veil').classList.remove('off');
    if (hold) after(hold, () => { game.canRestart = true; }); else game.canRestart = true;
  };
  after(2.4, () => {
    if (!kept || !board.on || storedName() || !canKeepName()) { endCard(); return; }
    $('veil').classList.remove('off'); signFrom = performance.now() + 500;
    openSign((name) => { if (name) offerBest(); endCard(0.5); });
  });
}

// ---- the leaderboard: a finished arcade game is kept on this device, signed for in morse, and offered to the board
const board = new Board(boardConfig(new URLSearchParams(location.search)));
board.onchange = resultLine;
let sign = null, signThen = null; // the call sign being keyed, and what to do once it is sent or skipped
for (const [ch, code] of Object.entries(MORSE)) {
  const cell = document.createElement('div'), letter = document.createElement('b'); cell.dataset.ch = ch; letter.textContent = ch;
  cell.append(letter, ...marks(code)); $('sign-chart').append(cell);
}
function marks(code) { return [...code].map((c) => { const m = document.createElement('span'); m.className = c === '.' ? 'dot' : 'dash'; return m; }); }
// what became of the score last offered; nothing until that is known
function resultText(b) {
  if (b.sent === 'sent') return b.rank && b.count ? `NEW BEST · PLACE ${b.rank} OF ${b.count}` : 'NEW BEST';
  if (b.sent === 'kept') return `YOUR BEST STANDS: ${b.best.toLocaleString('en-GB')}`;
  return b.sent === 'waiting' ? 'WAITING FOR A LINE' : '';
}
// the line on the arcade end card (a reply that comes after the player has gone on to something else is not shown)
function resultLine() {
  const on = game.offered && game.mode === 'over' && game.kind === 'arcade';
  $('sheet-result').classList.toggle('on', on);
  $('sheet-result').textContent = on ? resultText(board) : '';
}
// Offers the best game kept on this device under the stored call sign; the board itself refuses what is no better.
function offerBest() {
  const name = storedName(), best = localBests().find(plausible);
  if (!board.on || !name || !best) return Promise.resolve();
  game.offered = true;
  return board.post({ ...best, name });
}
// Can this device keep a call sign? Where it cannot, a player would be asked to sign after every game, for nothing.
function canKeepName() {
  if (storedName()) return true;
  storeName('A'); const kept = storedName() === 'A'; storeName('');
  return kept;
}
// then(name) is called on SEND, once the name is stored, and then(null) on SKIP. text: a name to start from
function openSign(then, text = '') {
  cancelPress();
  sign = new CallSign({ text }); signThen = then; game.signing = true; game.swallow = false;
  $('hint').style.opacity = 0;
  $('sign-input').value = sign.text;
  $('sign').classList.remove('off'); paintSign(); paintCode(sign.code);
}
function closeSign() {
  if (!sign) return;
  cancelPress();
  if ($('sign').contains(document.activeElement)) document.activeElement.blur(); // (puts a phone's keyboard away)
  sign = null; signThen = null; game.signing = false;
  $('sign').classList.add('off');
}
function endSign(name) { const then = signThen; closeSign(); if (then) then(name); }
function sendSign() {
  if (!sign) return;
  cancelPress();
  // a letter whose pause is still running is meant to be in the name; one that is no letter is shown, and nothing is sent
  if (tickSign(Infinity).some((ev) => ev.type === 'bad') || !sign.ok()) return;
  const name = sign.value();
  storeName(name); endSign(name);
}
function rubOut() {
  if (!sign) return;
  sign.rub(); $('sign-input').value = sign.text; paintSign(); paintCode(sign.code);
  if (sign.mode === 'type') $('sign-input').focus(); // or the next ENTER or space would press RUB OUT again
}
function swapSign() {
  if (!sign) return;
  cancelPress(); sign.setMode(sign.mode === 'key' ? 'type' : 'key');
  $('sign-input').value = sign.text; paintSign(); paintCode(sign.code);
  if (sign.mode === 'type') $('sign-input').focus(); else $('sign-swap').blur();
}
// would SEND do anything? (it finishes a half-keyed letter itself)
function canSend() { return sign.ok() || (sign.mode === 'key' && !!sign.code); }
function paintSign() {
  const typing = sign.mode === 'type';
  $('sign').classList.toggle('typing', typing); $('sign-swap').textContent = typing ? 'KEY INSTEAD' : 'TYPE INSTEAD';
  $('sign-name').textContent = sign.text; $('sign-send').disabled = !canSend();
  for (const cell of $('sign-chart').children) cell.classList.toggle('lit', cell.dataset.ch === sign.last);
}
function paintCode(code, bad = false) {
  clearTimeout(paintCode._t);
  $('sign-code').replaceChildren(...marks(code)); $('sign-strip').classList.toggle('bad', bad);
  $('sign-send').disabled = !canSend();
  if (bad) paintCode._t = setTimeout(() => { if (sign) paintCode(sign.code); }, 400);
}
// ends a letter whose pause has run out
function tickSign(t) {
  const evs = sign.tick(t);
  for (const ev of evs) signEvent(ev);
  return evs;
}
function signEvent(ev) {
  if (ev.type === 'letter') { sound.letter(); paintSign(); paintCode(''); }
  else { sound.error(); paintCode(ev.code || '', true); } // no such letter, or no room for another
}
function typeSign(ev) {
  if (!sign || sign.mode !== 'type') return;
  const box = $('sign-input'), at = box.selectionStart, clean = sign.typed(box.value);
  // (a phone keyboard in the middle of a word loses its place if the box is rewritten under it)
  if (!ev.isComposing && box.value !== clean) { box.value = clean; box.setSelectionRange(at, at); }
  paintSign();
}
// While signing, the keyboard is the card's alone. When typing, keys go to the text box and nothing here acts on them
// but ENTER and ESC.
function signKey(ev) {
  if (ev.isComposing) return;
  const typing = sign.mode === 'type', enter = ev.code === 'Enter' || ev.key === 'Enter';
  if (typing && (enter || ev.code === 'Space') && ev.target.tagName === 'BUTTON') return; // the button's own press
  if (enter) { ev.preventDefault(); if (!ev.repeat) sendSign(); }
  else if (ev.code === 'Escape') { ev.preventDefault(); if (!ev.repeat) rubOut(); }
  else if (typing) { if (!ev.ctrlKey && !ev.metaKey && !ev.altKey && ev.key && ev.key.length === 1) $('sign-input').focus(); }
  else if (ev.code === 'Space') { ev.preventDefault(); if (!ev.repeat) press(); }
}
let signFrom = 0; // after a game the player may still be tapping the key: taps on the card's buttons count from here, those on the key at once
$('sign').addEventListener('click', (ev) => { if (ev.detail && ev.timeStamp < signFrom) { ev.stopPropagation(); ev.preventDefault(); } }, true);
$('sign-send').addEventListener('click', sendSign);
$('sign-rub').addEventListener('click', rubOut);
$('sign-rub').addEventListener('mousedown', (ev) => ev.preventDefault()); // the text box keeps the focus, and a phone its keyboard
$('sign-swap').addEventListener('click', swapSign);
$('sign-skip').addEventListener('click', () => endSign(null));
$('sign-input').addEventListener('input', typeSign);
$('sign-input').addEventListener('compositionend', typeSign);

// ---- seeing the board: the shared scores or, with no board, the best games on this device. It takes the place of the
// title card or the arcade end card, and gives it back when it is closed; it is never shown during play.
let reading = null, readAgain = false; // the board being read, and whether to read it once more after that
let tapFrom = 0; // when one card takes another's place, taps count again from here: a double tap must not press both (by when the tap was made: a slow phone may come to it late)
document.addEventListener('click', (ev) => { if (ev.detail && ev.timeStamp < tapFrom) { ev.stopPropagation(); ev.preventDefault(); } }, true);
$('m-board').textContent = board.on ? 'LEADERBOARD' : 'YOUR BEST GAMES';
function canOpenBoard() { return !game.signing && !game.boardOpen && (game.mode === 'title' || (game.mode === 'over' && game.kind === 'arcade' && !!game.canRestart)); }
function openBoard() {
  if (!canOpenBoard()) return;
  if (board.on) readBoard();
  showBoard();
}
function showBoard() {
  cancelPress(); tapFrom = performance.now() + 500;
  game.boardOpen = true; $('m-board').blur();
  $('sheet').classList.add('off'); $('board').classList.remove('off');
  drawBoard();
}
function closeBoard() {
  if (!game.boardOpen) return;
  tapFrom = performance.now() + 500;
  game.boardOpen = false; $('board-close').blur();
  $('board').classList.add('off'); $('sheet').classList.remove('off');
}
function drawBoard() {
  if (!game.boardOpen) return;
  $('board-name').style.display = board.on && canKeepName() ? '' : 'none';
  const view = board.on ? boardView(board, { name: storedName(), touch: TOUCH }) : bestsView(localBests());
  paintBoard(document, { card: $('board'), title: $('board-title'), rows: $('board-rows'), own: $('board-own'), state: $('board-state') }, view);
}
// One reading at a time. again: read once more even if the board was read just now (the call sign has changed).
function readBoard(again = false) {
  if (reading) { readAgain = readAgain || again; return; }
  const done = () => { reading = null; if (readAgain) { readAgain = false; readBoard(true); } drawBoard(); };
  reading = Promise.resolve(board.refresh(storedName(), again)).then(done, done);
}
function changeName() {
  if (!game.boardOpen || !board.on || !canKeepName()) return;
  const was = storedName();
  game.boardOpen = false; $('board').classList.add('off'); $('board-name').blur();
  tapFrom = performance.now() + 500;
  openSign((name) => {
    if (name && name !== was) { offerBest(); readBoard(true); }
    showBoard();
  }, was);
}
// While the board is open the keyboard is its alone: ESC closes it, and a button that has the focus keeps its own keys.
function boardKey(ev) {
  if (ev.code === 'Escape') { ev.preventDefault(); closeBoard(); return; }
  if ((ev.code === 'Space' || ev.code === 'Enter') && !$('board').contains(ev.target)) ev.preventDefault();
}
$('m-board').addEventListener('click', openBoard);
$('board-name').addEventListener('click', changeName);
$('board-close').addEventListener('click', closeBoard);

function aim(unit, target) {
  const t = unit.userData.turret; if (!t) return;
  const local = unit.worldToLocal(target.clone());
  unit.userData.yaw = Math.atan2(-local.z, local.x);
}
function muzzleWorld(unit) {
  const t = unit.userData.turret;
  t.rotation.y = unit.userData.yaw; unit.updateMatrixWorld(true);
  return t.localToWorld(unit.userData.muzzle.clone());
}
// e.muzzle: where the shell leaves from, if not from the model gun (the campaign's battery is a painted flat)
function fire(e, onHit) {
  const tgt = () => e.model.position.clone().setY(e.model.position.y + 0.12);
  const entry = { time: clock(), to: TO[e.branch], word: e.word, result: '. . .', ok: true };
  game.log.push(entry); drawLog();
  // the campaign's barrage says for itself what it hit
  const hit = () => { entry.result = onHit ? onHit(e) : 'HIT'; drawLog(); if (!onHit) kill(e); };
  if (e.branch === 'ground') {
    aim(own.ground, tgt());
    after(0.12, () => {
      const m = e.muzzle ? e.muzzle() : muzzleWorld(own.ground), d = tgt().sub(m), dist = d.length();
      fx.muzzle(m, d.normalize().setY(0.4), 1.1); sound.gun();
      own.ground.userData.recoil = 1;
      fx.projectile({ from: m, target: tgt, duration: THREE.MathUtils.clamp(dist / 8, 0.55, 1.15), arc: 1.0 + dist * 0.16, kind: 'shell', onHit: hit });
    });
  } else if (e.branch === 'sea') {
    const from = own.sea.position.clone().setY(0.2);
    after(0.1, () => {
      const d = tgt().sub(from), dist = d.length();
      fx.muzzle(from.clone().add(d.clone().normalize().multiplyScalar(0.5)), d.clone().normalize().setY(0.3), 0.9); sound.gun(); sound.torpedo();
      fx.projectile({ from, target: tgt, duration: THREE.MathUtils.clamp(dist / 9, 0.5, 1.0), arc: 0.7 + dist * 0.1, kind: 'shell' });
      fx.projectile({ from: from.clone().setY(0.04), target: () => tgt().setY(0.04), duration: THREE.MathUtils.clamp(dist / 5.5, 0.7, 1.5), kind: 'torpedo', onHit: hit });
    });
  } else {
    aim(own.air, tgt());
    after(0.1, () => {
      sound.aa();
      for (let i = 0; i < 5; i++) {
        after(i * 0.09, () => {
          const m = muzzleWorld(own.air), d = tgt().sub(m);
          fx.muzzle(m, d.clone().normalize(), 0.5);
          const off = V3(rand(-0.35, 0.35), rand(-0.25, 0.25), rand(-0.35, 0.35));
          fx.projectile({ from: m, target: i === 4 ? tgt : () => tgt().add(off), duration: THREE.MathUtils.clamp(d.length() / 16, 0.3, 0.6), kind: 'tracer', onHit: i === 4 ? hit : (p) => { fx.flak(p); sound.flakPop(); } });
        });
      }
    });
  }
}
function kill(e) {
  if (e.state === 'dying' || e.state === 'gone') return;
  diag.log('kill', { word: e.word, branch: e.branch });
  e.state = 'dying'; e.dead = 0; game.kills++;
  const p = e.model.position.clone();
  e.tag.visible = false; e.string.visible = false;
  if (e.branch === 'ground') {
    fx.explosion(p, 1); sound.boom(0.9); fx.decal(p, 'ground', 2.1);
    e.model.traverse((o) => { if (o.isMesh) o.material = MD.MAT.burnt; });
    const t = e.model.userData.turret; e.turretVel = V3(rand(-0.8, 0.8), 3.2, rand(-0.8, 0.8)); e.turretSpin = V3(rand(-6, 6), rand(-3, 3), rand(-6, 6));
    scene.attach(t); e.turret = t;
  } else if (e.branch === 'sea') {
    fx.splash(p, 1.25); fx.explosion(p.clone().setY(0.2), 0.75); sound.splash(); sound.boom(0.7); fx.decal(p, 'sea', 2.0);
    e.rollDir = Math.random() < 0.5 ? -1 : 1;
  } else {
    fx.flak(p); fx.explosion(p, 0.7); sound.boom(0.6);
    e.fall = V3(e.vel.x * 1.6, 0, e.vel.z * 1.6);
  }
}
function hitHQ(e) {
  diag.log('hq-hit', { word: e.word, hp: game.hp - 1 });
  game.hp--; game.streak = 0; game.hit = 1;
  fx.explosion(HQ_POS.clone().add(V3(rand(-0.3, 0.3), 0, rand(-0.3, 0.3))), 1.5); sound.boom(1.3); sound.alarm();
  fx.shake = 0.3; fx.decal(HQ_POS.clone().add(V3(rand(-0.5, 0.5), 0, rand(-0.5, 0.5))), 'ground', 1.4);
  game.log.push({ time: clock(), to: 'H.Q.', word: e.word, result: 'HIT US', ok: false }); drawLog();
  e.state = 'gone'; e.dispose();
  if (signaller.lockedId === e.id) signaller.cancel();
  hud();
  if (game.hp <= 0) gameOver();
}

function handle(evs) {
  for (const ev of evs) {
    const e = ev.id !== undefined ? (game.enemies.find((x) => x.id === ev.id) || (camp && camp.find(ev.id))) : null;
    if (ev.type !== 'symbol') diag.log('ev', { type: ev.type, word: e ? e.word : undefined, letter: ev.letter, reason: ev.reason, keyed: ev.type === 'error' ? ev.buffer : undefined });
    if (ev.type === 'symbol') game.tape.push(ev.symbol);
    else if (ev.type === 'lock' && e) e.locked = true;
    else if (ev.type === 'letter' && e) { e.done = ev.index + 1; game.tape.push({ letter: ev.letter }); sound.letter(); game.score += 10; }
    else if (ev.type === 'complete' && e) {
      if (e.isOrder) { game.tape.push({ end: true }); game.sent++; camp.complete(e); continue; } // a campaign order, not a target
      e.locked = false; e.state = 'doomed'; game.tape.push({ end: true });
      game.streak++; game.best = Math.max(game.best, game.streak); game.sent++;
      game.score += Math.round(25 * e.word.length * (1 + Math.min(game.streak, 20) * 0.1));
      sound.bell(); fire(e);
      if (e.drill && game.drill) {
        const d = game.drill, st = d.step;
        coach(st && st.kind === 'drop' ? TIPS.dropKilled : undefined);
        after(1.9, () => {
          if (game.drill !== d) return;
          if (st && st.kind === 'drop') { drillSpawn(TIPS.dropKilled); return; } // the DROP lesson is only passed by dropping
          if (d.next()) drillSpawn(); else finishDrill(false);
        });
      }
    } else if (ev.type === 'error') {
      game.tape.push({ err: true }); sound.error(); game.streak = 0; game.errors++;
      if (game.drill && game.drill.step) {
        const t = game.enemies.find((x) => x.drill && x.state === 'alive');
        if (t) coach(ev.reason === 'timeout' ? 'Keep going: finish the letter without a long pause.' : TIPS[tipFor(MORSE[t.word[t.done]], ev.buffer)]);
      }
      sounder.userData.err = 1;
    } else if (ev.type === 'lost' && e) e.locked = false;
  }
  if (game.tape.length > 90) game.tape.splice(0, game.tape.length - 90);
  if (evs.length) { dirtyTags(); drawTape(); hud(); }
}
function refreshTargets() {
  if (game.kind === 'campaign' && camp.active()) return signaller.setTargets(camp.targets());
  return signaller.setTargets(game.enemies.filter((e) => e.state === 'alive').map((e) => ({ id: e.id, word: e.word, dist: e.hqDist })));
}

// ------------------------------------------------------------------ input
function press() {
  sound.init();
  if (game.paused) return; // the pause card's own buttons resume or leave
  if (game.boardOpen) return;
  if (sign && sign.mode === 'type') return;
  const now = performance.now();
  if (keyer.down(now)) {
    if (sign) { tickSign(now); sign.down(now); } // (a pause that ran out while the page was stalled ends its letter first)
    sound.keyDown(); drawTape();
    probe.presses++;
    probe.win = { n: probe.presses, until: performance.now() + 450, base: probe.idle, frames: [], lamp: 0, fx: 0, hit: 0 };
  }
}
function release() {
  const heldMs = Math.round(keyer.held(performance.now()));
  const sym = keyer.up(performance.now());
  if (sym === null) return;
  diag.log('key', { n: probe.presses, held: heldMs, sym, mode: game.mode, drill: game.drill ? game.drill.index : undefined });
  sound.keyUp();
  if (game.swallow) { game.swallow = false; drawTape(); return; }
  if (sign) { for (const ev of sign.mark(sym, performance.now())) signEvent(ev); if (sign.code) paintCode(sign.code); drawTape(); return; }
  if (game.mode !== 'playing' || game.paused) { drawTape(); return; }
  handle(refreshTargets());
  handle(signaller.symbol(sym, performance.now()));
  drawTape();
}
function cancelPress() {
  if (!keyer.isDown) return;
  keyer.isDown = false; sound.keyUp(); drawTape();
  if (sign) { sign.setMode(sign.mode); paintCode(''); } // its release will never come: the half-keyed letter is let go
}
function dropTarget() {
  if (game.signing) { rubOut(); return; }
  // letting go wipes the letters already keyed on that tag: it must be keyed again from the start
  if (game.kind === 'campaign' && camp) camp.drop();
  const had = game.enemies.find((e) => e.locked && e.state === 'alive');
  game.enemies.forEach((e) => { if (e.locked && e.state === 'alive') e.done = 0; e.locked = false; });
  signaller.cancel(); dirtyTags(); drawTape();
  const d = game.drill, st = d && d.step;
  if (st && st.kind === 'drop' && !d.busy) {
    if (!had || !had.drill) { coach(TIPS.dropFirst); return; }
    d.busy = true; coach(TIPS.dropDone);
    after(1.6, () => {
      if (game.drill !== d) return;
      d.busy = false;
      if (had.state === 'alive') { had.state = 'gone'; had.dispose(); game.enemies = game.enemies.filter((x) => x !== had); }
      if (d.next()) drillSpawn(); else finishDrill(false);
    });
  }
}
function toggleMute() { sound.init(); sound.setMuted(!sound.muted); (camp.active() ? camp.say : banner)(sound.muted ? 'SOUND OFF' : 'SOUND ON', '', 0.9); }
function togglePause(force) {
  if (game.mode !== 'playing') return;
  const want = force === undefined ? !game.paused : force;
  if (want === game.paused) return;
  game.paused = want; cancelPress(); diag.log('pause', { on: want });
  $('pause-s').textContent = TOUCH ? '' : 'P resumes';
  $('pause').classList.toggle('show', want);
}
const HINT_ARCADE = $('hint').innerHTML;
// Leave the game in progress and go back to the start menu.
const TITLE_SHEET = Object.fromEntries(['sheet-stamp', 'sheet-title', 'sheet-sub', 'sheet-wire'].map((id) => [id, $(id).innerHTML]));
function toMenu() {
  if (game.mode !== 'playing') return;
  diag.log('to-menu', { kind: game.kind, time: Math.round(game.time) });
  $('pause').classList.remove('show'); clearNews(); $('hint').style.opacity = 0;
  cancelPress();
  if (camp) camp.stop();
  game.enemies.forEach((e) => e.dispose()); game.enemies = [];
  fx.clearDecals();
  game.drill = null; coach();
  signaller.cancel(); signaller.setTargets([]);
  Object.assign(game, { mode: 'title', kind: 'arcade', paused: false, canRestart: false, offered: false, timers: [], tape: [], hp: 5, wave: 0, score: 0, streak: 0 });
  dressSheet();
  closeSign(); resultLine();
  for (const [id, html] of Object.entries(TITLE_SHEET)) $(id).innerHTML = html;
  $('sheet-list').style.display = '';
  sheetForDrill();
  $('sheet').classList.remove('off'); $('veil').classList.remove('off');
  hud(); drawTape();
}
$('p-resume').addEventListener('click', () => togglePause(false));
$('p-menu').addEventListener('click', toMenu);
$('coach-skip').addEventListener('click', () => { if (camp && camp.skipBrief()) return; finishDrill(true); });
$('m-drill').addEventListener('click', () => begin('drill'));
$('m-game').addEventListener('click', () => begin('arcade'));
$('m-camp').addEventListener('click', () => begin('campaign'));
try { game.level = levelFrom(localStorage.getItem('so.level')); } catch (e) { game.level = levelFrom(null); }
document.querySelectorAll('#levels button').forEach((b) => b.addEventListener('click', () => { game.level = b.dataset.l; try { localStorage.setItem('so.level', game.level); } catch (e) { /* no storage */ } sheetForDrill(); }));
sheetForDrill();
function saveLog() {
  diag.log('log-saved', { lines: diag.lines.length });
  if (SHELL && SHELL.exportLog) { const name = SHELL.exportLog(); banner(name ? 'LOG SAVED' : 'LOG NOT SAVED', name ? 'Downloads / ' + name : 'this phone would not allow it', 5); return; }
  const text = diag.text();
  const copied = () => banner('LOG COPIED', 'paste it into a message', 4);
  const download = () => { try { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); a.download = 'SignalOfficer-log.txt'; a.click(); banner('LOG SAVED', 'SignalOfficer-log.txt', 4); } catch (e) { banner('LOG NOT SAVED', '', 3); } };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(copied, download); else download();
}
$('b-log').addEventListener('click', saveLog);
// is this screen point on the DROP button? (a generous circle round it, for a thumb)
function onDropButton(x, y) {
  const c = dropBtn.localToWorld(V3(0, 0.3, 0)).project(camera), e = dropBtn.localToWorld(V3(1.0, 0.3, 0)).project(camera);
  const cx = (c.x * 0.5 + 0.5) * innerWidth, cy = (0.5 - c.y * 0.5) * innerHeight;
  const r = Math.max(36, Math.abs(e.x - c.x) * 0.5 * innerWidth * 1.45);
  return Math.hypot(x - cx, y - cy) <= r;
}
function pressDrop() {
  sound.init(); sound.letter();
  diag.log('drop', { locked: signaller.lockedId !== null });
  dropAnim.held = true; dropAnim.v -= 1.2;
  dropTarget();
}
$('b-pause').addEventListener('click', () => togglePause());
$('b-mute').addEventListener('click', toggleMute);
// hooks for the Android shell: pause when the app leaves the screen, and let the sound sleep and wake
window.__G = { pause: () => togglePause(true), audio: { sleep: () => sound.sleep(), wake: () => sound.wake() } };
window.addEventListener('keydown', (ev) => {
  if (game.signing) { signKey(ev); return; }
  if (game.boardOpen) { boardKey(ev); return; }
  const menu = game.mode === 'title' || (game.mode === 'over' && game.canRestart);
  if (menu && !ev.repeat && (ev.code === 'Space' || ev.code === 'Enter')) { ev.preventDefault(); begin(tryFirst()); game.swallow = true; keyer.down(performance.now()); return; }
  if (menu && ev.code === 'KeyD') { begin('drill'); return; }
  if (menu && ev.code === 'KeyA') { begin('arcade'); return; }
  if (menu && ev.code === 'KeyC') { begin('campaign'); return; }
  if (ev.code === 'Space' || ev.code === 'Enter') { ev.preventDefault(); if (!ev.repeat) press(); }
  else if (ev.code === 'Escape') dropTarget();
  else if (ev.code === 'KeyM') toggleMute();
  else if (ev.code === 'KeyP') togglePause();
  else if (ev.code === 'KeyL') saveLog();
  else if (game.kind === 'campaign' && game.mode === 'playing' && ['Digit1', 'Digit2', 'Digit3'].includes(ev.code)) camp.setMode(['map', 'roads', 'form'][+ev.code.slice(5) - 1]);
});
window.addEventListener('keyup', (ev) => { if (sign && sign.mode === 'type') return; if (game.boardOpen && $('board').contains(ev.target)) return; if (ev.code === 'Space' || ev.code === 'Enter') { ev.preventDefault(); release(); } });
canvas.addEventListener('pointerdown', (ev) => {
  ev.preventDefault(); if (game.signing && ev.timeStamp < tapFrom) return; canvas.setPointerCapture?.(ev.pointerId);
  if (((game.mode === 'playing' && !game.paused) || game.signing) && onDropButton(ev.clientX, ev.clientY)) { dropAnim.pointer = ev.pointerId; pressDrop(); return; }
  // the workspace selector (campaign): MAP / ROADS / FORM
  const sheet = game.mode === 'playing' && !game.paused && game.kind === 'campaign' ? camp.hitSwitch(ev.clientX, ev.clientY) : null;
  if (sheet) { camp.setMode(sheet); return; }
  press();
});
canvas.addEventListener('pointerup', (ev) => {
  ev.preventDefault();
  if (dropAnim.held && dropAnim.pointer === ev.pointerId) { dropAnim.held = false; return; }
  release();
});
canvas.addEventListener('pointercancel', () => { dropAnim.held = false; cancelPress(); });
canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
window.addEventListener('blur', cancelPress);
document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelPress(); togglePause(true); } });

// ------------------------------------------------------------------ update
const tmp = V3();
function update(dt) {
  const now = performance.now();
  game.time += dt;
  if (slip.due(game.time)) clearSlip();
  for (let i = game.timers.length - 1; i >= 0; i--) { const t = game.timers[i]; t.t -= dt; if (t.t <= 0) { game.timers.splice(i, 1); t.fn(); } }

  if (game.mode === 'playing') {
    if (game.kind === 'campaign') {
      camp.update(dt);
      update.hudAcc = (update.hudAcc || 0) + dt; if (update.hudAcc > 0.4) { update.hudAcc = 0; hud(); }
    } else {
    // waves
    const alive = game.enemies.filter((e) => e.state === 'alive' || e.state === 'doomed').length;
    if (game.toSpawn > 0) {
      game.spawnTimer -= dt;
      const cap = Math.min(7, 2 + game.wave);
      if ((game.spawnTimer <= 0 && alive < cap) || (alive === 0 && game.spawnTimer < 4)) {
        const order = ['ground', 'sea', 'air'];
        const first = game.wave === 1 && game.spawned < 3;
        spawn(first ? order[game.spawned] : null, first ? ['M', 'S', 'A'][game.spawned] : undefined);
        game.spawned++; game.toSpawn--;
        game.spawnTimer = Math.max(2.6, 8.6 - game.wave * 0.75) * rand(0.85, 1.15);
      }
    } else if (alive === 0 && !game.waveGap) {
      game.waveGap = 1;
      banner(`WAVE ${game.wave} REPULSED`, 'WELL DONE STOP STAND BY', 2.6);
      game.score += 100 * game.wave; hud();
      after(3.4, () => { game.waveGap = 0; if (game.mode === 'playing') startWave(game.wave + 1); });
    }
    }
    handle(refreshTargets());
    handle(signaller.tick(now));
  }
  if (sign) { tickSign(now); $('sign-bar').firstElementChild.style.width = sign.left(now) * 100 + '%'; }

  // enemies
  const buf = signaller.buffer, lockedId = signaller.lockedId, pv = signaller.preview();
  for (let i = game.enemies.length - 1; i >= 0; i--) {
    const e = game.enemies[i];
    e.lit = !pv.match.length ? null : e.id === pv.pick ? 'pick' : pv.match.includes(e.id) ? 'match' : 'off';
    e.update(dt, game.time);
    if (e.state === 'alive' || e.state === 'doomed') {
      if (e.s >= e.path.len && e.state === 'alive') { if (game.mode === 'playing') hitHQ(e); else { e.state = 'gone'; e.dispose(); } }
    } else if (e.state === 'dying') {
      e.dead += dt;
      const m = e.model;
      if (e.branch === 'ground') {
        e.smokeAcc += dt;
        if (e.smokeAcc > 0.09 && e.dead < 3.2) { e.smokeAcc = 0; fx.smoke(m.position.clone().setY(0.25), { size1: 0.75, life: 1.5 }); if (e.dead < 1.4 && Math.random() < 0.5) fx.ember(m.position.clone().setY(0.25)); }
        if (e.turret) { e.turretVel.y -= 9 * dt; e.turret.position.addScaledVector(e.turretVel, dt); e.turret.rotation.x += e.turretSpin.x * dt; e.turret.rotation.z += e.turretSpin.z * dt; if (e.turret.position.y < 0.08) { e.turret.position.y = 0.08; e.turretVel.set(0, 0, 0); e.turretSpin.set(0, 0, 0); } }
        if (e.dead > 3.4) { const k = Math.max(0.001, 1 - (e.dead - 3.4) / 0.8); m.scale.setScalar(1.9 * k); if (e.turret) e.turret.scale.setScalar(1.9 * k); }
        if (e.dead > 4.2) { e.state = 'gone'; if (e.turret) scene.remove(e.turret); e.dispose(); }
      } else if (e.branch === 'sea') {
        const k = Math.min(1, e.dead / 2.6);
        m.rotation.x = e.rollDir * k * 1.1; m.rotation.z = k * 0.35; m.position.y = 0.012 - k * k * 0.5;
        e.smokeAcc += dt;
        if (e.smokeAcc > 0.1 && k < 0.8) { e.smokeAcc = 0; fx.smoke(m.position.clone().setY(0.3), { size1: 0.7, life: 1.3 }); }
        if (e.dead > 2.8) { e.state = 'gone'; e.dispose(); }
      } else {
        m.position.addScaledVector(e.fall, dt); m.position.y -= dt * (0.6 + e.dead * 2.4);
        m.userData.inner.rotation.x += dt * 7; m.rotation.z = -Math.min(0.9, e.dead * 1.2);
        e.smokeAcc += dt;
        if (e.smokeAcc > 0.03) { e.smokeAcc = 0; fx.smoke(m.position.clone(), { size0: 0.1, size1: 0.5, life: 0.9 }); if (Math.random() < 0.6) fx.ember(m.position.clone()); }
        if (m.position.y <= 0.08) {
          const p = m.position.clone().setY(0.05);
          const onMap = Math.abs(p.x) < MAP_W / 2 && Math.abs(p.z - MAP_CZ) < MAP_H / 2;
          const wet = onMap && heightAt(p.x / MAP_W + 0.5, (p.z - MAP_CZ) / MAP_H + 0.5) < 0;
          if (wet) { fx.splash(p, 0.9); sound.splash(); } else { fx.explosion(p, 0.8); sound.boom(0.7); }
          if (onMap) fx.decal(p, wet ? 'sea' : 'ground', 1.3);
          e.state = 'gone'; e.dispose();
        }
      }
    }
    if (e.state === 'gone') { game.enemies.splice(i, 1); continue; }
    if (e.dirty) e.redraw(lockedId === e.id ? buf : (lockedId === null ? buf : ''), lockedId === null && !!buf && MORSE[e.word[0]].startsWith(buf));
  }
  // keep tags from covering each other: nearer (southern) tags stay put, others slide north
  {
    const live = game.enemies.filter((e) => e.tag.visible).sort((a, b) => (b.model.position.z + b.tagOff.z) - (a.model.position.z + a.tagOff.z));
    const placed = [];
    for (const e of live) {
      const w = e.tagH * e.tagScale * e.tagAspect, h = e.tagH * e.tagScale * 1.12, x = e.model.position.x, z0 = e.model.position.z + e.tagOff.z + e.model.position.y * 0.44;
      let z = z0;
      for (let it = 0; it < 6; it++) {
        let moved = false;
        for (const p of placed) if (Math.abs(x - p.x) < (w + p.w) / 2 + 0.15 && z > p.z - h && z < p.z + p.h) { z = p.z - h; moved = true; }
        if (!moved) break;
      }
      placed.push({ x, z, w, h });
      e.pushTo = z0 - z;
    }
  }
  {
    // DROP plunger: sinks while pressed, springs back, and glows while there is a target to let go of
    const tgt = dropAnim.held ? -0.13 : 0;
    for (let i = 0; i < 4; i++) { const h = dt / 4; dropAnim.v += (-(dropAnim.y - tgt) * 2200 - dropAnim.v * 26) * h; dropAnim.y += dropAnim.v * h; }
    dropAnim.y = Math.max(-0.14, Math.min(0.03, dropAnim.y));
    dropBtn.userData.cap.position.y = dropBtn.userData.capRest + dropAnim.y;
    dropAnim.lit += ((lockedId !== null ? 1 : 0) - dropAnim.lit) * Math.min(1, dt * 8);
    dropBtn.userData.capMat.emissiveIntensity = dropAnim.lit * (0.3 + 0.1 * Math.sin(game.time * 5));
  }
  const L = game.enemies.find((e) => e.id === lockedId);
  ring.visible = !!L;
  if (L) { ring.position.set(L.pos.x, 0.02, L.pos.z); ring.rotation.y += dt * 1.4; const s = 1 + Math.sin(game.time * 6) * 0.05; ring.scale.set(s, 1, s); }

  // own guns
  for (const u of [own.ground, own.air]) {
    const t = u.userData.turret; let d = u.userData.yaw - t.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
    t.rotation.y += d * Math.min(1, dt * 14);
    if (u.userData.recoil > 0) { u.userData.recoil = Math.max(0, u.userData.recoil - dt * 4); u.userData.barrel.position.x = 0.02 - Math.sin(u.userData.recoil * Math.PI) * 0.08; }
  }
  own.sea.rotation.x = Math.sin(game.time * 1.2) * 0.03;

  // telegraph key spring
  const target = keyer.isDown ? DOWN : REST;
  if (keyer.isDown !== keyAnim.was) { keyAnim.was = keyer.isDown; if (keyer.isDown) keyAnim.rockV += 1.3; else { keyAnim.hopV = 2.3; keyAnim.rockV -= 0.5; } }
  for (let i = 0; i < 6; i++) {
    const h = dt / 6;
    keyAnim.w += (-(keyAnim.a - target) * 3200 - keyAnim.w * 30) * h;
    keyAnim.a += keyAnim.w * h;
    if (keyAnim.a > DOWN) { keyAnim.a = DOWN; if (keyAnim.w > 0) keyAnim.w *= -0.3; }
    if (keyAnim.a < REST - 0.004) { keyAnim.a = REST - 0.004; if (keyAnim.w < 0) keyAnim.w *= -0.5; }
    keyAnim.rockV += (-(keyAnim.rock - (keyer.isDown ? 0.026 : 0)) * 1100 - keyAnim.rockV * 13) * h;
    keyAnim.rock += keyAnim.rockV * h;
    if (keyAnim.rock < 0) { keyAnim.rock = 0; if (keyAnim.rockV < 0) keyAnim.rockV *= -0.4; }
    keyAnim.hopV += (-keyAnim.hop * 1500 - keyAnim.hopV * 16 - 6) * h;
    keyAnim.hop += keyAnim.hopV * h;
    if (keyAnim.hop < 0) { keyAnim.hop = 0; if (keyAnim.hopV < 0) keyAnim.hopV *= -0.35; }
  }
  key.lever.rotation.x = keyAnim.a;
  key.spring.scale.y = 1 + (keyAnim.a - REST) * 1.0;
  rocker.rotation.x = keyAnim.rock;
  { const k = (keyAnim.a - REST) / (DOWN - REST); knobShadow.material.opacity = 0.25 + 0.6 * k; const sc = 1.9 - 0.85 * k; knobShadow.scale.set(sc, 1, sc); knobShadow.position.x = 0.22 * (1 - k); }
  keyRoot.position.y = keyAnim.hop;
  const lens = sounder.userData.lens;
  const glow = keyer.isDown ? 1 : 0;
  lens.emissiveIntensity += (glow * 3 - lens.emissiveIntensity) * Math.min(1, dt * 40);
  sounderLight.intensity = lens.emissiveIntensity * 0.5;
  if (keyer.isDown) { if (!key.wasDown) { key.wasDown = true; fx.spawn({ pos: key.group.localToWorld(V3(0, 0.52, 0.48)), additive: true, life: 0.09, size0: 0.12, size1: 0.3, color0: 0xcfe6ff, color1: 0x6090ff }); } const held = keyer.held(now); if ((held >= DIT_MAX) !== key.wasDah) { key.wasDah = held >= DIT_MAX; drawTape(); } }
  else { key.wasDown = false; key.wasDah = false; }

  // small life: flag, watch, cigarette, lamp flicker
  const flag = hq.userData.flag, fp = flag.geometry.attributes.position;
  for (let i = 0; i < fp.count; i++) { const x = fp.getX(i); fp.setZ(i, Math.sin(x * 9 - game.time * 5.5) * 0.05 * (x / 0.56) + Math.sin(x * 4 - game.time * 3) * 0.03 * (x / 0.56)); }
  fp.needsUpdate = true; flag.geometry.computeVertexNormals();
  const d = new Date();
  watch.userData.sec.rotation.y = -(d.getSeconds() / 60) * Math.PI * 2;
  watch.userData.min.rotation.y = -((d.getMinutes() + d.getSeconds() / 60) / 60) * Math.PI * 2;
  watch.userData.hour.rotation.y = -(((d.getHours() % 12) + d.getMinutes() / 60) / 12) * Math.PI * 2;
  if (d.getSeconds() !== update.lastSec) { update.lastSec = d.getSeconds(); if (game.mode === 'playing') sound.clockTick(); }
  update.cig = (update.cig || 0) + dt;
  if (update.cig > 0.16) { update.cig = 0; fx.spawn({ pos: ashtray.userData.ember.getWorldPosition(tmp).clone(), vel: V3(rand(-0.05, 0.05), rand(0.35, 0.55), rand(-0.05, 0.05)), life: rand(2.2, 3.4), size0: 0.05, size1: rand(0.35, 0.6), color0: 0xbfc4c8, color1: 0x9a9fa4, alpha: 0.13, drag: 0.25, fadeIn: 0.5 }); }
  if (game.hp < 5 && game.mode !== 'title') { update.hqs = (update.hqs || 0) + dt; if (update.hqs > 0.5 / (5 - game.hp)) { update.hqs = 0; fx.smoke(HQ_POS.clone().add(V3(rand(-0.3, 0.3), 0, rand(-0.3, 0.3))), { size1: 0.8, life: 1.8, alpha: 0.4 }); } }
  lampLight.intensity = 60 * (1 + Math.sin(game.time * 13) * 0.012 + Math.sin(game.time * 31) * 0.008);

  if (game.drill) {
    const held = keyer.held(now), dash = held >= DIT_MAX;
    $('meter-fill').style.width = Math.min(100, (held / (DIT_MAX * 2)) * 100) + '%';
    $('meter').classList.toggle('dash', dash);
    $('meter-dot').classList.toggle('on', keyer.isDown && !dash); $('meter-dash').classList.toggle('on', dash);
  }
  fx.update(dt);
  game.hit = Math.max(0, game.hit - dt * 1.4);
  grade.uniforms.uHit.value = game.hit;
  grade.uniforms.uTime.value = game.time % 10;
  $('flash').style.opacity = game.hit * 0.8;
  camera.position.copy(camBase).add(tmp.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(fx.shake));
  camera.lookAt(CAM_TARGET.x + Math.sin(game.time * 0.21) * 0.04, 0, CAM_TARGET.z + Math.cos(game.time * 0.17) * 0.03);
}

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!game.paused) update(dt);
  composer.render();
  // diagnostics: frame pacing every five seconds, and picture brightness for 450 ms after each press
  probe.frames++; probe.worst = Math.max(probe.worst, now - probe.prev || 0); probe.prev = now;
  if (now - probe.since > 5000) { diag.log('fps', { fps: +(probe.frames / ((now - probe.since) / 1000)).toFixed(1), worstMs: Math.round(probe.worst), enemies: game.enemies.length, parts: fx.parts.length }); probe.frames = 0; probe.worst = 0; probe.since = now; }
  if (probe.win) {
    const w = probe.win;
    w.frames.push(sampleFrame()); w.lamp = Math.max(w.lamp, sounderLight.intensity); w.hit = Math.max(w.hit, game.hit);
    w.fx = Math.max(w.fx, ...fx.lights.map((L) => L.l.intensity));
    if (now > w.until) { probe.win = null; diag.log('flash', { n: w.n, base: w.base, delta: w.base ? flashDelta(w.base, w.frames) : null, frames: w.frames.length, lamp: +w.lamp.toFixed(2), fxLight: +w.fx.toFixed(2), hit: +w.hit.toFixed(2) }); }
  } else if (!keyer.isDown && now - probe.idleAt > 400) { probe.idle = sampleFrame(); probe.idleAt = now; }
}
camp = createCampaignView({ mapMat, camera, center: CAM_TARGET.x, dropTarget, scene, TX, MD, MORSE, fx, sound, uv2w, ctex, game, signaller, banner, TOUCH, diag, fire, after, clock, drawLog, hqStruck, endCampaign, HQ_POS, own });
hud(); drawLog(); drawTape();
requestAnimationFrame(frame);

// ------------------------------------------------------------------ debug hooks (used for automated playtests)
window.__game = {
  game, signaller, keyer, fx, scene, camera, renderer, own, sound,
  start() { if (game.mode !== 'playing') { sound.init(); startGame(); } },
  board, get sign() { return sign; }, localBests, gameOver, openBoard, closeBoard,
  spawn, kill, hqPos: () => HQ_POS,
  // which on-screen messages overlap the map sheet right now (there should never be any)
  overMap() {
    const px = (u, v) => { const q = uv2w([u, v], 0.02).project(camera); return [(q.x * 0.5 + 0.5) * innerWidth, (0.5 - q.y * 0.5) * innerHeight]; };
    const quad = [px(0, 0), px(1, 0), px(1, 1), px(0, 1)];
    const inQuad = ([x, y]) => quad.every((a, i) => { const b = quad[(i + 1) % 4]; return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) >= 0; });
    const els = [...document.querySelectorAll('#banner, #hint, #note, #news, #coach, #cards .cue')].filter((el) => { const st = getComputedStyle(el); return st.visibility !== 'hidden' && st.display !== 'none' && (el.classList.contains('show') || el.classList.contains('cue') || (el.id === 'hint' && +el.style.opacity > 0)); });
    return els.filter((el) => {
      const r = el.getBoundingClientRect();
      const pts = []; for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) pts.push([r.left + (r.width * i) / 4, r.top + (r.height * j) / 4]);
      return pts.some(inQuad) || quad.some(([x, y]) => x > r.left && x < r.right && y > r.top && y < r.bottom);
    }).map((el) => (el.id || 'cue') + ': ' + el.textContent.trim().slice(0, 40));
  },
  tap(str) { for (const ch of str) { handle(refreshTargets()); handle(signaller.symbol(ch, performance.now())); } drawTape(); },
  tapWord(word) { this.tap([...word.toUpperCase()].map((c) => MORSE[c]).join('')); },
  hold(on) { on ? press() : release(); },
  step(sec, dt = 1 / 60) { for (let t = 0; t < sec; t += dt) update(dt); composer.render(); },
  // contact sheet: n consecutive frames of a screen region drawn into one overlay canvas
  sheet({ n = 12, dt = 1 / 30, x = 0, y = 0, w = 1, h = 1, cols = 4, scale = 1 } = {}) {
    const src = renderer.domElement, sw = src.width * w, sh = src.height * h;
    const cw = Math.round(sw * scale), ch = Math.round(sh * scale), rows = Math.ceil(n / cols);
    let c = document.getElementById('dbg-sheet');
    if (!c) { c = document.createElement('canvas'); c.id = 'dbg-sheet'; c.style.cssText = 'position:fixed;left:0;top:0;z-index:99;max-width:100vw;max-height:100vh;background:#000'; document.body.appendChild(c); }
    c.width = cw * cols; c.height = ch * rows;
    const g = c.getContext('2d');
    const was = game.paused; game.paused = true;
    for (let i = 0; i < n; i++) {
      for (let t = 0; t < dt - 1e-6; t += 1 / 120) update(1 / 120);
      composer.render();
      g.drawImage(src, src.width * x, src.height * y, sw, sh, (i % cols) * cw, Math.floor(i / cols) * ch, cw, ch);
      g.strokeStyle = '#0f0'; g.strokeRect((i % cols) * cw + 0.5, Math.floor(i / cols) * ch + 0.5, cw - 1, ch - 1);
    }
    game.paused = was;
    return `${c.width}x${c.height}`;
  },
  sheetOff() { document.getElementById('dbg-sheet')?.remove(); },
  // screen position (0..1) of a world point, for aiming contact sheets
  screen(p) { const v = new THREE.Vector3(p.x, p.y, p.z).project(camera); return [+(v.x * 0.5 + 0.5).toFixed(3), +(0.5 - v.y * 0.5).toFixed(3)]; },
  drill: () => game.drill, finishDrill, diag, saveLog, dropBtn, onDropButton, begin, get camp() { return camp; },
  // screen rectangles of every visible tag, and whether each overlaps the coach card (used to check the drill)
  tagRects() {
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    const px = (v) => { const q = v.clone().project(camera); return [(q.x * 0.5 + 0.5) * innerWidth, (0.5 - q.y * 0.5) * innerHeight]; };
    const c = $('coach').getBoundingClientRect(), shown = $('coach').classList.contains('show');
    return game.enemies.concat(camp && game.kind === 'campaign' ? camp.orderTags() : []).filter((e) => e.tag.visible).map((e) => {
      const p = e.tag.position, w = e.tag.scale.x, h = e.tag.scale.y;
      const [x0, y1] = px(p.clone().addScaledVector(right, -w / 2)), [x1] = px(p.clone().addScaledVector(right, w / 2)), [, y0] = px(p.clone().addScaledVector(up, h));
      const covered = shown && x0 < c.right && x1 > c.left && y0 < c.bottom && y1 > c.top;
      return { id: e.id, word: e.word, rect: [x0, y0, x1, y1].map(Math.round), covered };
    });
  },
  dropAt() { const c = dropBtn.localToWorld(V3(0, 0.3, 0)).project(camera); return [Math.round((c.x * 0.5 + 0.5) * innerWidth), Math.round((0.5 - c.y * 0.5) * innerHeight)]; },
  state() { return { mode: game.mode, wave: game.wave, score: game.score, hp: game.hp, streak: game.streak, locked: signaller.lockedId, buffer: signaller.buffer, enemies: game.enemies.map((e) => ({ id: e.id, b: e.branch, w: e.word, st: e.state, done: e.done, dist: +e.dist.toFixed(2) })) }; },
};
