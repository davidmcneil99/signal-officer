// Campaign on the map table: draws the rules engine's state (campaign.js) and turns keyed orders into engine calls.
//
// The player works on one of three sheets at a time, and only that sheet's morse is on show:
//   map    the battle map: a tag on every enemy stack, keyed to shell it with the barrage
//   roads  a road map unrolled over it: town codes, keyed to select a stack and send it; red ones are for bombers to strike
//   form   a clipboard requisition form: one line per arm, keyed to request reinforcements
// The battle carries on whichever sheet is up.
import * as THREE from 'three';
import { MAP_W, MAP_H, MAP_CZ } from './geo.js';
import {
  NODES, GATES, EDGES, SEA_EDGES, VILLAGES, TYPES, UNIT, LEVELS, REQ_CODE, canHalve, moveOptions, routeLine, captureProgress, enemyUV, createCampaign, step, canRequest, request, orderParts, canMove, orderMove, strikeOptions,
  barrageReady, barrageFire, barrageHit, barrageTargets, ownUnits, unitsAt, foesAt, gatesSecured, supplyRate, unitCap, blockaded,
} from './campaign.js';
import { assignLetters, keepCodes, followTarget, orderTargets, goingOn, stacksOn, arrange, matchups, spreadTags, seenBox, nameAt, nameBox, flagAt, flagBox, PIECE, BASE, PLATE, FEET, LEAN_BACK, BATTERY, plateOn, shadowOn, onPiece, kickBack } from './campaignBoard.js';
import { wearOfArm, felt, jolt, shots, muzzleOf, landing, smokeAt, aimGun, muzzleAt } from './campaignFight.js';
import { paintFlat, paintFlatShadow, paintFlag, paintPlate, paintBattery, paintRow, GUN_PLAN } from './flats.js';
import { reportFor, Dispatches, BRIEF, briefDone, selLine, attackLine, holdLeft, refusedMove, refusedRequest, ARM_NOTE, formFoot } from './campaignReports.js';

const NODE = Object.fromEntries(NODES.map((n) => [n.id, n]));
const MODES = ['map', 'roads', 'form'];

export function createCampaignView(x) {
  const { scene, TX, MD, fx, sound, uv2w, ctex, game, signaller, banner, TOUCH, diag, camera } = x;
  const $ = (id) => document.getElementById(id);
  const V3 = (a = 0, b = 0, c = 0) => new THREE.Vector3(a, b, c);
  const view = { c: null, sel: null, level: 'recruit', mode: 'map' };
  const root = new THREE.Group(); root.visible = false; scene.add(root);
  const pieces = new Map(), orders = new Map(), nodeViz = {};
  // field reports wait their turn: a phone has room for one, a PC lays them on the desk as cards
  const post = () => new Dispatches({ gap: TOUCH ? 2.6 : 1.2 });
  let falling = [], letters = new Map(), codes = new Map(), places = new Map(), lastSeen = new Map(), stackOf = new Map(), seenBoxes = new Map(), nextShot = new Map(), dispatches = post();
  const tagH = (TOUCH ? 1.45 : 1.0);
  let fightAcc = 0, adviceAcc = 0, formSig = '';

  // ---- shared bits
  // pieces are painted tin flats, leaned back on a small stand to face whoever sits at the table
  const SIZE = PIECE, FLY = 1.25;
  const flatGeo = new THREE.PlaneGeometry(SIZE, SIZE).translate(0, SIZE * 0.46, 0), flatMats = {}, flatPics = {};
  const flatPic = (type, side, wear = 0) => (flatPics[type + side + wear] = flatPics[type + side + wear] || paintFlat(type, side, wear));
  // one kind of paint for every flat and flag, so that they share a shader
  const paintedMat = (pic) => new THREE.MeshStandardMaterial({ map: ctex(pic, 8), transparent: true, alphaTest: 0.06, side: THREE.DoubleSide, color: 0xe6e0d4, roughness: 0.9, envMapIntensity: 0.3 });
  const flatMat = (type, side, wear) => (flatMats[type + side + wear] = flatMats[type + side + wear] || paintedMat(flatPic(type, side, wear)));
  // the same piece in the instant it is hit
  const hotMats = {}, hotMat = (type, side, wear) => { const id = type + side + wear; if (!hotMats[id]) { hotMats[id] = flatMat(type, side, wear).clone(); hotMats[id].color.multiplyScalar(2.3); hotMats[id].emissive.setHex(0x3a1c08); } return hotMats[id]; };
  // a thin oblong base of painted tin: green on land, sea grey under a boat, the edge in the side's colour
  const baseMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, envMapIntensity: 0.5 }), baseGeos = {};
  function baseGeo(side, sea = false, { w, d } = BASE) {
    const id = side + sea + w;
    if (baseGeos[id]) return baseGeos[id];
    const [edge, shine] = { own: [0x2c4a75, 0x4a6c9c], foe: [0x7e2b22, 0x9c4636] }[side], loop = [], pos = [], col = [];
    // ours has round ends, theirs cut corners
    if (side === 'own') for (let i = 0; i < 28; i++) { const a = ((i + 0.5) / 28) * Math.PI * 2, r = d / 2; loop.push([Math.sign(Math.cos(a)) * (w / 2 - r) + Math.cos(a) * r, Math.sin(a) * r]); }
    else { const u = w / 2, t = d / 2, q = 0.12; loop.push([u, q - t], [u, t - q], [u - q, t], [q - u, t], [-u, t - q], [-u, q - t], [q - u, -t], [u - q, -t]); }
    const ring = (inset, y) => loop.map(([x, z]) => [x * (1 - (inset * 2) / w), y, z * (1 - (inset * 2) / d)]);
    const band = (lo, hi, paint) => lo.forEach((p, i) => { const j = (i + 1) % lo.length, c = new THREE.Color(paint(p[2] + lo[j][2])); for (const q of [p, hi[i], lo[j], lo[j], hi[i], hi[j]]) { pos.push(...q); col.push(c.r, c.g, c.b); } });
    const foot = ring(0, 0), rim = ring(0, 0.075), bevel = ring(0.022, 0.09), field = bevel, mid = loop.map(() => [0, 0.09, 0]);
    band(ring(-0.018, 0), foot, () => 0x1a130c); // where it meets the table
    band(foot, rim, () => edge); band(rim, bevel, (z) => (z > 0.05 ? shine : edge)); band(field, mid, () => (side === 'foe' ? (sea ? 0x2f474f : 0x3a3f29) : sea ? 0x4a6871 : 0x535a39));
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
    return (baseGeos[id] = g);
  }
  // Its shadow is painted, not cast: the key light hangs too high to throw one that shows beside a leaning piece.
  const shadowMats = {}, shadowGeos = {};
  const softMat = (pic) => new THREE.MeshBasicMaterial({ map: ctex(paintFlatShadow(pic), 4), transparent: true, opacity: 0.68, depthWrite: false });
  const shadowMat = (type, side) => (shadowMats[type + side] = shadowMats[type + side] || softMat(flatPic(type, side)));
  const shadowGeo = (lift, wide = 1) => {
    if (shadowGeos[lift + '/' + wide]) return shadowGeos[lift + '/' + wide];
    const g = new THREE.BufferGeometry(), [bl, br, tr, tl] = shadowOn(lift, wide);
    g.setAttribute('position', new THREE.Float32BufferAttribute([bl, br, tr, tl].flatMap(([x, z]) => [x, 0, z]), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0.05, 1, 0.05, 1, 1, 0, 1], 2)); g.setIndex([0, 1, 2, 0, 2, 3]);
    return (shadowGeos[lift + '/' + wide] = g);
  };
  const WIRE = 0.22, wireGeo = new THREE.CylinderGeometry(0.016, 0.016, WIRE + 0.1, 6).translate(0, (WIRE + 0.1) / 2, 0), wireMat = new THREE.MeshStandardMaterial({ color: 0x6d6a60, roughness: 0.5 }); // holds a parked bomber up off its base
  const badgeCache = {};
  const badgeTex = (text, color) => (badgeCache[text + color] = badgeCache[text + color] || ctex(TX.paintBadge(text, color), 4));
  const badge = (size = 0.5) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, depthWrite: false, transparent: true, color: 0xe6e0d0 })); s.scale.set(size, size, 1); s.renderOrder = 17; s.visible = false; return s; };
  const setBadge = (s, text, color) => { if (s.userData.t === text + color) return; s.userData.t = text + color; s.material.map = badgeTex(text, color); s.material.needsUpdate = true; s.visible = true; };
  // the count, on a plate fixed to the front edge of the piece's own base
  const plates = {}, plateTex = (n, side) => (plates[n + side] = plates[n + side] || ctex(paintPlate(String(n), side), 4));
  const setPlate = (d, n) => { if (d.n === n) return; d.n = n; d.count.visible = n > 1; if (n > 1) { d.count.material.map = plateTex(n, d.side); d.count.material.needsUpdate = true; } };

  // ---- the road map: a second sheet that unrolls over the battle map
  const roadTex = ctex(TX.paintRoadMap(NODES, EDGES, GATES, SEA_EDGES, VILLAGES, nameAt, MAP_CZ), 8);
  const roadSheet = new THREE.Mesh(new THREE.PlaneGeometry(MAP_W, MAP_H).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.9, color: 0xd9d4c8 }));
  roadSheet.position.set(0, 0.022, MAP_CZ); roadSheet.receiveShadow = true; roadSheet.visible = false; root.add(roadSheet);
  // the battle map's own lettering for the campaign, laid over arcade's: same paper, same light
  const nameSheet = new THREE.Mesh(new THREE.PlaneGeometry(MAP_W, MAP_H).rotateX(-Math.PI / 2), x.mapMat.clone());
  Object.assign(nameSheet.material, { map: ctex(TX.paintCampaignNames(x.mapMat.map.image, NODES, GATES, nameAt, MAP_CZ), 16), transparent: true, depthWrite: false });
  nameSheet.position.set(0, 0.0115, MAP_CZ); nameSheet.receiveShadow = true; root.add(nameSheet);
  // while a stack is selected, a wash over the road map leaves only where it can go
  const maskCanvas = document.createElement('canvas'); maskCanvas.width = 1000; maskCanvas.height = 570;
  const maskTex = ctex(maskCanvas, 4);
  const maskSheet = new THREE.Mesh(new THREE.PlaneGeometry(MAP_W, MAP_H).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: maskTex, roughness: 0.9, color: 0xd9d4c8, transparent: true, depthWrite: false }));
  maskSheet.position.set(0, 0.027, MAP_CZ); maskSheet.visible = false; maskSheet.renderOrder = 2; root.add(maskSheet);
  let maskSig = '';
  const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, MAP_H + 0.1, 20).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xcfc5a4, roughness: 0.85 }));
  roll.castShadow = true; roll.visible = false; root.add(roll);
  let unroll = 0;

  // ---- the clipboard with the requisition form
  const FORM_W = 1410; // 150 to the unit
  const formCanvas = document.createElement('canvas'); formCanvas.width = FORM_W; formCanvas.height = 1180;
  const formTex = ctex(formCanvas, 8);
  const board = MD.buildClipboard(new THREE.MeshStandardMaterial({ map: formTex, roughness: 0.92, color: 0xd9d4c8 }), FORM_W / 150);
  // held up over the table, above the flags and counters, so nothing on the map shows through it
  const boardHome = V3(x.center, 2.0, MAP_CZ + 0.7), boardAway = V3(x.center - 2, 2.0, 21);
  board.position.copy(boardAway); board.rotation.y = 0.03; root.add(board);
  let slide = 0;

  // ---- the selector: three bell pushes, MAP / ROADS / FORM
  const sw = MD.buildModeSwitch(['MAP', 'ROADS', 'FORM'].map((t) => ctex(TX.paintBrassLabel(t), 8)));
  if (TOUCH) { sw.position.set(-11.45, 0, -2.75); sw.rotation.y = 0.04; sw.scale.setScalar(1.25); } else { sw.position.set(-6.2, 0, 8.25); sw.rotation.y = -0.05; sw.scale.setScalar(0.8); }
  root.add(sw);
  const swPress = [0, 0, 0];
  view.hitSwitch = (px, py) => {
    if (!view.c) return null;
    for (let i = 0; i < 3; i++) {
      const c0 = sw.localToWorld(V3(0, 0.4, (i - 1) * 1.22 + 0.08)).project(camera), e0 = sw.localToWorld(V3(0.72, 0.4, (i - 1) * 1.22 + 0.08)).project(camera);
      const cx = (c0.x * 0.5 + 0.5) * innerWidth, cy = (0.5 - c0.y * 0.5) * innerHeight, r = Math.max(30, Math.abs(e0.x - c0.x) * 0.5 * innerWidth);
      if (Math.hypot(px - cx, py - cy) <= r) return MODES[i];
    }
    return null;
  };
  view.setMode = (m) => {
    if (!view.c || !MODES.includes(m)) return;
    swPress[MODES.indexOf(m)] = 1; sound.letter();
    if (m === view.mode) return;
    diag.log('sheet', { to: m });
    view.mode = m; view.sel = null;
    x.dropTarget(); // nothing half-keyed carries over from one sheet to another
  };

  // ---- towns: a flag pin that shows who holds it
  const flagMats = Object.fromEntries(['own', 'foe'].map((s) => [s, paintedMat(paintFlag(s))]));
  // the middle row of the cloth is drawn in to cut a swallow tail in theirs
  const cutTail = (geo, side) => { const q = geo.attributes.position, uv = geo.attributes.uv, n = q.count / 3; for (let i = 0; i < n; i++) { const u = (i / (n - 1)) * (side === 'own' ? 1 : 0.7); q.setX(n + i, u * 0.5); uv.setX(n + i, u); } q.needsUpdate = uv.needsUpdate = true; };
  for (const n of NODES) {
    const g = new THREE.Group(); g.position.copy(uv2w(n.uv, 0.03)); root.add(g);
    const has = flagAt(n), [fx0, fz0, tall] = has || [0, 0, 1];
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, tall, 8), MD.MAT.brass); pole.position.set(fx0, tall / 2, fz0); pole.castShadow = true; g.add(pole);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), MD.MAT.brass); knob.position.set(fx0, tall, fz0); g.add(knob);
    const geo = new THREE.PlaneGeometry(0.5, 0.3, 8, 2); geo.translate(0.25, 0, 0);
    const flag = new THREE.Mesh(geo, flagMats.foe); flag.position.set(fx0, tall - 0.2, fz0); flag.rotation.x = -0.5; flag.castShadow = true; g.add(flag);
    if (!has) for (const m of [pole, knob, flag]) m.visible = false;
    if (GATES[n.id]) { const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.035, 8, 40).rotateX(Math.PI / 2), MD.MAT.brass); ring.position.y = 0.02; g.add(ring); }
    // a ring round the town while it is being taken: red for the garrison still standing, blue for what has been worn away
    const ringMat = (color) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide });
    const capBase = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.26, 56).rotateX(-Math.PI / 2), ringMat(0xc4261b));
    const capArc = new THREE.Mesh(new THREE.BufferGeometry(), ringMat(0x2f62d8));
    capBase.position.y = 0.05; capArc.position.y = 0.058; capBase.renderOrder = 4; capArc.renderOrder = 5; capBase.visible = capArc.visible = false; g.add(capBase, capArc);
    nodeViz[n.id] = { g, flag, owner: null, capBase, capArc, capQ: -1 };
  }
  const selRing = new THREE.Mesh(new THREE.RingGeometry(0.8, 0.92, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x3a6ad0, transparent: true, opacity: 0.9, depthWrite: false }));
  selRing.visible = false; selRing.renderOrder = 3; root.add(selRing);
  const loading = badge(0.7); root.add(loading); // seconds until the battery can fire again

  // ---- order tags: small slips of marks. A blue end is an order to our own; a red end is an enemy to be shelled or bombed.
  class OrderTag {
    constructor(id, word, foe = false, size = 0.92) {
      this.id = id; this.word = word; this.foe = foe; this.isOrder = true; this.state = 'alive'; this.done = 0; this.locked = false; this.dirty = true; this.dim = false; this.dist = 0.01;
      this.painter = new TX.TagPainter(word, foe ? 'foe' : 'own', { chip: true });
      this.tex = ctex(this.painter.canvas, 4);
      this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, depthTest: false, depthWrite: false, transparent: true, color: 0xd6cfbd }));
      this.tag.center.set(0.5, 0); this.tag.renderOrder = 30;
      const h = tagH * 1.05 * size * (this.painter.H / 124);
      this.h = h; this.w = h * (this.painter.W / this.painter.H); this.scale = 0;
      root.add(this.tag);
      // a thread from the tag to the town it speaks for, so a tag that has slid aside still points home
      this.string = new THREE.Line(new THREE.BufferGeometry().setFromPoints([V3(), V3()]), foe ? foeStringMat : stringMat); this.string.frustumCulled = false; this.string.renderOrder = 29; this.string.visible = false; root.add(this.string);
    }
    place(p) {
      this.tag.position.copy(p);
      this.string.visible = !!this.anchor && Math.hypot(p.x - this.home.x, p.z - this.home.z) > 0.55; // only a tag pushed out of its place needs one
      if (this.string.visible) { const q = this.string.geometry.attributes.position; q.setXYZ(0, Math.min(p.x + this.w / 2, Math.max(p.x - this.w / 2, this.anchor.x)), p.y + 0.02, Math.min(p.z, Math.max(p.z - this.h, this.anchor.z))); q.setXYZ(1, this.anchor.x, 0.3, this.anchor.z); q.needsUpdate = true; }
    }
    redraw(buffer, hot) { this.painter.draw({ done: this.done, buffer, hot, locked: this.locked, dim: this.dim }); this.tex.needsUpdate = true; this.dirty = false; }
    // it slides to a new place rather than jumping there
    goTo(p) { this.spot = p; if (!this.placed) { this.placed = true; this.place(p); } }
    tick(dt) { if (this.spot) this.place(this.tag.position.clone().lerp(this.spot, Math.min(1, dt * 12))); const k = this.locked ? 1.2 : this.lit === 'pick' ? 1.12 : 1; this.tag.material.color.setHex(this.lit === 'pick' || this.lit === 'match' ? 0xffffff : this.lit === 'off' ? 0x8a8475 : 0xd6cfbd); this.scale += (k - this.scale) * Math.min(1, dt * 10); this.tag.scale.set(this.w * this.scale, this.h * this.scale, 1); this.tag.renderOrder = this.locked ? 41 : 30; }
    dispose() { root.remove(this.tag); root.remove(this.string); this.string.geometry.dispose(); this.tex.dispose(); this.tag.material.dispose(); }
  }
  const stringMat = new THREE.LineBasicMaterial({ color: 0x1f4488, depthTest: false, transparent: true, opacity: 0.9 });
  const foeStringMat = new THREE.LineBasicMaterial({ color: 0x8a1e16, depthTest: false, transparent: true, opacity: 0.9 });
  const at = (uv, dy = 0.5, dz = -1.0, dx = 0) => { const p = uv2w(uv, dy); p.z += dz; p.x += dx; return p; };
  // where a tag sits: over the heads of whatever stands there
  const over = (key, uv) => { const q = places.get(key); return q ? V3(q.x, 0.5, q.top) : at(uv); };
  const overTown = (id) => { const o = places.get('o' + id), f = places.get('f' + id); return o && f ? V3((o.x + f.x) / 2, 0.5, Math.min(o.top, f.top)) : over(o ? 'o' + id : 'f' + id, NODE[id].uv); };
  const eye = camera.position, batteryAt = { x: BATTERY.x, z: BATTERY.z, half: BATTERY.w / 2, deep: BATTERY.deep };

  // which order tags belong on the sheet that is up
  function wanted() {
    const c = view.c, out = [];
    if (view.mode === 'map') {
      // a tag for every enemy stack the battery can reach. A garrison keeps its town's letter; stacks on the move are given one.
      const targets = barrageTargets(c), hq = uv2w(NODE.HQ.uv);
      letters = assignLetters(letters, targets, targets.filter((b) => b.node).map((b) => NODE[b.node].code), !!signaller.buffer);
      for (const b of targets) {
        const e = b.node ? null : c.enemies.find((q) => q.id === b.target), key = b.node ? 'f' + b.node : e.state === 'fight' ? 'f' + e.at : 'e' + b.target, pos = over(key, b.uv);
        out.push({ id: 'bar:' + b.target, word: b.node ? NODE[b.node].code : letters.get(b.target), foe: true, pos, key, anchor: V3(pos.x, 0, pos.z + 0.9), dim: !barrageReady(c), dist: uv2w(b.uv).distanceTo(hq) });
      }
    } else if (view.mode === 'form') {
      TYPES.forEach((t, i) => {
        const p = board.position.clone(); p.x += (1156 - FORM_W / 2) / 150; p.y += 0.2; p.z += (TX.formRow(i, TYPES.length) / 1180 - 0.5) * 7.87 + 0.12 + (TOUCH ? 0.38 : 0.26);
        out.push({ id: 'req:' + t, word: REQ_CODE[t], pos: p, size: 0.86, dim: !canRequest(c, t).ok, fixed: true });
      });
    } else if (!view.sel) {
      for (const n of NODES) if (unitsAt(c, n.id).length) out.push({ id: 'sel:' + n.id, word: n.code, pos: over('o' + n.id, n.uv), key: 'o' + n.id, anchor: uv2w(n.uv) });
    } else {
      const from = view.sel.node, parts = orderParts(c, from, view.sel.type);
      const targets = orderTargets(c, from, view.sel.type);
      codes = keepCodes(codes, strikeOptions(c, from).columns);
      for (const o of targets) {
        const column = typeof o.to === 'number', e = column && c.enemies.find((q) => q.id === o.to), key = !column ? (places.has('o' + o.to) ? 'o' : 'f') + o.to : e.state === 'fight' ? 'f' + e.at : 'e' + o.to, pos = !column ? overTown(o.to) : over(key, e.state === 'fight' ? NODE[e.at].uv : enemyUV(e));
        out.push({ id: 'dst:' + (column ? '#' : '') + o.to, word: column ? codes.get(o.to) : o.code, foe: o.strike, pos, key, anchor: V3(pos.x, 0, pos.z + 0.9), dim: o.closed });
      }
      // key the selected town again to choose which arm goes: all of them, one, or half
      const cycle = new Set(unitsAt(c, from).map((u) => u.type)).size > 1 || canHalve(c, from);
      if (cycle) out.push({ id: 'cyc:' + (view.sel.type || 'ALL'), word: NODE[from].code, pos: over('o' + from, NODE[from].uv), key: 'o' + from, anchor: uv2w(NODE[from].uv) });
      view.selNote = { what: view.sel.type === 'HALF' ? 'HALF' : view.sel.type ? UNIT[view.sel.type].name.toUpperCase() : 'ALL', n: goingOn(targets), bombs: targets.some((o) => o.strike), chase: parts.bombers.length > 0 && targets.some((o) => typeof o.to === 'number'), open: targets.some((o) => !o.closed), rearm: parts.bombers.length ? Math.ceil(Math.min(...parts.bombers.map((u) => u.rearm))) : 0, cycle };
    }
    return out;
  }
  const names = NODES.map(nameBox), flags = NODES.filter(flagAt);
  let shownFor = '', laidOut = {};
  const showing = () => view.mode + '|' + (view.sel ? view.sel.node + view.sel.type : '');
  function syncOrders() {
    shownFor = showing();
    const sig = (t) => t.id + '|' + t.word + '|' + !!t.foe; // a tag whose letter or colour changes is made afresh
    const want = wanted(), ids = new Set(want.map(sig));
    for (const [id, t] of orders) if (!ids.has(sig(t))) { t.dispose(); orders.delete(id); }
    for (const w of want) {
      let t = orders.get(w.id);
      if (!t) { t = new OrderTag(w.id, w.word, !!w.foe, w.size); orders.set(w.id, t); }
      t.home = w.pos; t.key = w.key; t.anchor = w.anchor || null; t.fixed = !!w.fixed; t.dist = w.dist ?? 0.01;
      if (!!w.dim !== t.dim) { t.dim = !!w.dim; t.dirty = true; }
    }
    // Places are found eight times a second, and whenever a tag comes or goes or has none yet (one made afresh in the same
    // place in the list, because its town changed hands): too dear on a phone for every frame. In
    // between each tag keeps the same distance from its stack.
    const free = [...orders.values()].filter((t) => !t.fixed), who = free.map((t) => t.id + t.word).join();
    if (who !== laidOut.who || free.some((t) => !t.was) || !(Math.abs(game.time - laidOut.at) < 0.125)) {
      laidOut = { who, at: game.time };
      const boxes = [...seenBoxes.values()], soft = names.concat(flags.map((n) => flagBox(n, eye)));
      const spots = spreadTags(free.map((t) => ({ x: t.home.x, z: t.home.z, w: t.w + 0.12, h: t.h * 1.06, own: seenBoxes.get(t.key), was: t.was })), { top: MAP_CZ - MAP_H / 2 + 0.3, half: MAP_W / 2 + 0.4, foot: MAP_CZ + MAP_H / 2, boxes, soft, cam: eye });
      free.forEach((t, i) => { t.was = [spots[i].x - t.home.x, spots[i].z - t.home.z]; });
    }
    for (const t of free) t.goTo(V3(t.home.x + t.was[0], t.home.y, t.home.z + t.was[1]));
    for (const t of orders.values()) if (t.fixed) t.place(t.home);
  }

  // ---- the pieces of both sides: in every stack one flat for each arm present, with the count on its stand
  function newPiece(type, side, wear = 0) {
    const m = new THREE.Group(), lift = type === 'BMB' ? WIRE : 0, stand = new THREE.Mesh(baseGeo(side, type === 'BOAT'), baseMat), lean = new THREE.Group(), flat = new THREE.Mesh(flatGeo, flatMat(type, side, wear)), shadow = new THREE.Mesh(shadowGeo(lift), shadowMat(type, side)), count = badge(1);
    stand.receiveShadow = true; stand.position.z = FEET; shadow.position.set(0, 0.004, FEET); shadow.renderOrder = 1; flat.renderOrder = 6; lean.add(flat); m.add(stand, shadow, lean, count);
    if (lift) { const wire = new THREE.Mesh(wireGeo, wireMat); lean.add(wire); m.userData.wire = wire; }
    lean.position.set(0, 0.08, FEET); count.renderOrder = 18; count.scale.set(PLATE.w * (TOUCH ? 1 : 0.86), PLATE.h * (TOUCH ? 1 : 0.86), 1);
    Object.assign(m.userData, { type, side, stand, lean, flat, shadow, lift, count, wear, air: 0, fired: -9, hitAt: -9, blow: 1, hot: false });
    root.add(m); return m;
  }
  // The fresh pieces are painted one at a time while the title sheet is up, so that the campaign does not stall as it
  // starts. Any not reached by then are painted when they are first wanted, and none during arcade or the drill.
  const toPaint = ['own', 'foe'].flatMap((side) => TYPES.map((type) => [type, side]));
  const paintAhead = () => { if (game.mode === 'title') { const [type, side] = toPaint.shift(); flatMat(type, side, 0); shadowMat(type, side); } if (toPaint.length) setTimeout(paintAhead, 150); };
  setTimeout(paintAhead, 600);

  // the battery at Port Halden: a sixth, wider flat in place of arcade's model gun. It turns about and lays its barrel on
  // the target, and jumps back as it fires.
  const gun = new THREE.Group(), gunLean = new THREE.Group(), gunFace = new THREE.Group(), barrel = new THREE.Group(), WIDE = BATTERY.w / PIECE, REST = { face: 1, pitch: 0 };
  let laid = REST, gunShade; gun.position.set(BATTERY.x, 0.03, BATTERY.z); root.add(gun);
  const [pinX, pinY] = muzzleAt({ ...GUN_PLAN, muzzle: GUN_PLAN.pin }, REST, SIZE);
  {
    const sheet = (layer, z, dx = 0, dy = 0) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(BATTERY.w, SIZE).translate(-dx, SIZE * 0.46 - dy, z), paintedMat(paintBattery(layer))); m.renderOrder = 6 + z; return m; };
    const shadow = new THREE.Mesh(shadowGeo(0, WIDE), softMat(paintBattery())), stand = new THREE.Mesh(baseGeo('own', false, { w: 1.62, d: 0.46 }), baseMat);
    gunShade = shadow.material.map;
    barrel.position.set(pinX, pinY, 0); barrel.add(sheet('barrel', 0.004, pinX, pinY)); gunFace.add(sheet('back', 0), barrel, sheet('front', 0.008));
    shadow.renderOrder = 1; stand.receiveShadow = true; shadow.position.set(0, 0.004, FEET); stand.position.z = FEET; gunLean.position.set(0, 0.08, FEET); gunLean.rotation.x = -LEAN_BACK; gunLean.add(gunFace); gun.add(stand, shadow, gunLean);
  }
  const onGun = ([right, up]) => { const [a, b, c] = onPiece(right, up); return gun.position.clone().add(V3(a, b, c)); };
  // laid by eye: along the line to the target as the player sees it
  const layOn = (spot) => { const a = onGun([pinX * laid.face, pinY]).project(camera), b = spot.clone().project(camera); laid = aimGun((b.x - a.x) * camera.aspect * 10, (a.y - b.y) * 10, GUN_PLAN, laid.face); };
  const muzzle = () => onGun(muzzleAt(GUN_PLAN, laid, SIZE));
  function moveGun(dt) {
    const k = Math.min(1, dt * 16), f = gunFace.scale.x + (laid.face - gunFace.scale.x) * k, [back, tip] = kickBack(x.own.ground.userData.recoil);
    gunFace.scale.x = Math.abs(f) < 0.1 ? 0.1 * laid.face : f; // (seen edge on for an instant as it turns)
    gunShade.repeat.x = laid.face; gunShade.offset.x = laid.face < 0 ? 1 : 0; // its shadow turns about with it
    barrel.rotation.z += (laid.pitch - barrel.rotation.z) * k;
    gunLean.position.x = back * laid.face; gunLean.rotation.z = tip * laid.face; barrel.position.set(pinX + back * 1.4 * Math.cos(0.45 + laid.pitch), pinY + back * 1.4 * Math.sin(0.45 + laid.pitch), 0);
  }

  // on the table a piece has its base and its painted shadow; in the air the key light throws a real one on the map
  const grounded = (d, on) => { d.stand.visible = d.shadow.visible = on; if (d.wire) d.wire.visible = on; d.flat.castShadow = !on; };
  const dropPiece = (m) => { root.remove(m); m.userData.count.material.dispose(); };
  const turn = (from, to, k) => { let d = to - from; d = Math.atan2(Math.sin(d), Math.cos(d)); return from + d * k; };
  function syncPieces(dt) {
    const c = view.c, stacks = stacksOn(c), k = Math.min(1, dt * 5), seen = new Map();
    places = arrange(stacks);
    // the ground every stack covers as the player sees it, and the battery: tags and fallen pieces keep off all of it
    seenBoxes = new Map([...places].filter(([, p]) => p.box).map(([key, p]) => [key, seenBox(p, eye)])).set('gun', seenBox(batteryAt, eye));
    for (const s of stacks) {
      const q = places.get(s.key), air = s.place === 'air';
      let head = 0;
      if (air) { const l = s.flight.line.pts, a = uv2w(l[0]), b = uv2w(l[l.length - 1]); head = Math.atan2(-(b.x - a.x), -(b.z - a.z)); }
      s.types.forEach(({ type, units }, i) => {
        const id = s.key + type, p = air ? uv2w(s.uv, FLY + Math.sin(game.time * 1.7 + s.flight.id) * 0.05) : V3(q.x + q.slots[i][0], 0.03, q.z + q.slots[i][1] + i * 0.012);
        let m = pieces.get(id);
        const fresh = !m;
        if (fresh) { // it starts from where these units last stood, so a stack that splits or marches off is seen to do it
          m = newPiece(type, s.side); pieces.set(id, m);
          const was = units.map((u) => lastSeen.get(u.id)).find(Boolean);
          if (was) m.position.copy(was); else m.position.copy(p).setY(p.y + (s.place === 'town' ? 1.2 : 0));
          m.userData.air = air && !was ? 1 : 0;
        }
        const d = m.userData;
        m.position.lerp(p, air ? Math.min(1, dt * 9) : k);
        for (const u of units) { seen.set(u.id, m.position); stackOf.set(u.id, s.key); }
        // on the ground a flat leans back on its stand; in the air a bomber lies level and points along its course
        d.air += ((air ? 1 : 0) - d.air) * Math.min(1, dt * 6);
        m.rotation.y = fresh && air ? head : turn(m.rotation.y, air ? head : 0, Math.min(1, dt * 6));
        grounded(d, d.air < 0.3);
        d.lean.rotation.x = -LEAN_BACK - (Math.PI / 2 - LEAN_BACK) * d.air;
        d.flat.position.y = d.lift * (1 - d.air) - SIZE * 0.46 * d.air;
        const wear = wearOfArm(units), out = s.side === 'own' ? 1 : -1, [back, tip] = jolt(game.time - d.fired), [shove, rock] = jolt(game.time - d.hitAt);
        d.lean.rotation.z = (wear > 1 ? 0.08 : 0) * out * (1 - d.air) + (s.place === 'sea' ? Math.sin(game.time * 1.9 + i) * 0.04 : 0) + (tip + rock * d.blow) * out;
        d.lean.position.x = -(back + shove * d.blow) * out;
        // what the boats carry is drawn smaller
        m.scale.setScalar(m.scale.x + ((s.place === 'sea' && type !== 'BOAT' ? 0.8 : 1) - m.scale.x) * k);
        const hot = game.time - d.hitAt < 0.05 + 0.05 * d.blow && game.time >= d.hitAt;
        if (wear !== d.wear || hot !== d.hot) { d.wear = wear; d.hot = hot; d.flat.material = (hot ? hotMat : flatMat)(type, s.side, wear); }
        setPlate(d, view.mode === 'form' ? 0 : units.length);
        { const [px, pz] = plateOn(m.rotation.y), far = air ? 1.7 : 1; d.count.position.set(px * far, 0.1, pz * far); }
        d.live = true;
      });
    }
    for (const [id, m] of pieces) { if (!m.userData.live) { dropPiece(m); pieces.delete(id); } m.userData.live = false; }
    lastSeen = new Map([...seen].map(([id, at]) => [id, at.clone()]));
    for (const id of stackOf.keys()) if (!seen.has(id)) stackOf.delete(id);
    shoot(stacks);
    falling = falling.filter((f) => (f.air ? crash : lie)(f, dt) || (dropPiece(f.m), f.mat && f.mat.dispose(), false));
  }
  // in a fight a piece on each side fires every half second or so, and one across from it feels it
  function shoot(stacks) {
    const on = shots(stacks), any = (list) => list[Math.floor(Math.random() * list.length)];
    for (const key of nextShot.keys()) if (!on.some((s) => s.key === key)) nextShot.delete(key);
    for (const s of on) {
      if (!nextShot.has(s.key)) nextShot.set(s.key, game.time + Math.random() * 0.5);
      if (game.time < nextShot.get(s.key)) continue;
      nextShot.set(s.key, game.time + 0.5 + Math.random() * 0.4);
      const arm = any(s.arms), m = pieces.get(s.key + arm), across = on.find((q) => q.key === s.at), n = across && pieces.get(across.key + any(across.arms));
      if (!m) continue;
      m.userData.fired = game.time;
      const [right, up] = muzzleOf(arm, s.side), [a, b, z] = onPiece(right, up), big = arm === 'INF' ? 0.6 : 1;
      fx.spawn({ pos: m.position.clone().add(V3(a, b, z)), additive: true, life: 0.18, size0: 1.15 * big, size1: 0.6 * big, color0: 0xffe9b8, color1: 0xffa850, alpha: 1, fadeIn: 0.01 });
      if (n) shake(n, 1, 0.06);
    }
  }
  const shake = (m, blow, wait = 0) => { if (game.time < m.userData.hitAt + 0.3 && m.userData.blow > blow) return; m.userData.hitAt = game.time + wait; m.userData.blow = blow; };
  // a bomber that is shot down comes down in smoke
  function crash(f, dt) {
    f.t += dt; f.m.position.y = Math.max(0.05, FLY - f.t * f.t * 1.6); f.m.rotation.y += dt * 5;
    if (Math.random() < 0.4) fx.smoke(f.m.position.clone(), { size0: 0.1, size1: 0.5, life: 0.8 });
    if (f.t > 0.86) { fx.blast(f.m.position.clone(), 0.6); return false; }
    return true;
  }
  // a lost piece is thrown clear of its stack and lies there on the map a while, under a red plate saying one is gone
  const HOP = 0.42, LIES = 2.5, FADE = 0.6;
  function lie(f, dt) {
    f.t += dt;
    const d = f.m.userData, k = Math.min(1, f.t / HOP), e = 1 - (1 - k) * (1 - k);
    f.m.position.lerpVectors(f.from, f.to, e).setY(0.05 + Math.sin(k * Math.PI) * 0.9);
    d.lean.rotation.x = -LEAN_BACK - (Math.PI / 2 - LEAN_BACK) * e; d.flat.position.y = -SIZE * 0.46 * e; f.m.rotation.y = f.turn * e;
    d.lean.position.set(0, 0.08 * (1 - e), FEET * (1 - e));
    f.mat.opacity = Math.min(1, Math.max(0, (HOP + LIES + FADE - f.t) / FADE));
    const s = d.count, up = Math.min(1, f.t / 1.4);
    s.visible = f.t < 1.4; s.material.opacity = Math.min(1, (1.4 - f.t) / 0.3); s.position.set(-Math.sin(f.m.rotation.y) * (0.35 + up * 0.3), 0.3, Math.cos(f.m.rotation.y) * (0.35 + up * 0.3)); // (on the near side of it, whichever way it turns)
    return f.t < HOP + LIES + FADE;
  }
  function topple(ev, p) {
    const m = newPiece(ev.unit, ev.side, 2), d = m.userData, air = p.y > 0.7, down = falling.filter((f) => !f.air);
    m.position.copy(p); grounded(d, false); d.hot = false;
    if (air) { d.lean.rotation.x = -Math.PI / 2; falling.push({ m, t: 0, air }); return; }
    const box = seenBoxes.get(stackOf.get(ev.id)), spot = landing(p, box, ev.side, [...seenBoxes.values()], down.map((f) => f.to));
    const mat = d.flat.material.clone(); d.flat.material = mat; d.flat.renderOrder = 3; d.flat.castShadow = false;
    d.count.material.map = plateTex('-1', 'lost'); d.count.scale.set(0.72, 0.46, 1); d.count.renderOrder = 31; d.count.material.needsUpdate = true;
    falling.push({ m, t: 0, air, mat, from: p.clone(), to: V3(spot.x, 0.05, spot.z), turn: (ev.side === 'own' ? 1 : -1) * (1.1 + (ev.id % 3) * 0.25) });
    if (down.length > 7) down[0].t = Math.max(down[0].t, HOP + LIES); // a heap of them: the first is cleared away
    fx.blast(p.clone(), 0.4); sound.boom(0.5);
  }

  // ---- the barrage: four shells from the battery at Port Halden. What they do is settled when the first one lands.
  function shell(target, word) {
    const c = view.c;
    // (the stack may have gone in the instant since its tag was keyed: then the round is not wasted)
    if (!followTarget(c, target) || !barrageFire(c).ok) { sound.error(); return; }
    let spot = null;
    const aimAt = () => {
      const now = view.c === c && followTarget(c, target), b = now && barrageTargets(c).find((q) => q.target === now), e = b && !b.node && c.enemies.find((q) => q.id === now);
      if (b) { const q = places.get(b.node ? 'f' + b.node : e.state === 'fight' ? 'f' + e.at : 'e' + now); spot = q ? V3(q.x, 0.1, q.z - 0.2) : uv2w(b.uv, 0.1); spot.sea = b.kind === 'boats' && e.state !== 'fight'; }
      return spot;
    };
    layOn(aimAt());
    x.fire({ branch: 'ground', word, muzzle, model: { get position() { return aimAt(); } } }, () => {
      if (view.c !== c) return 'LOST';
      const r = barrageHit(c, followTarget(c, target) ?? target); // a miss comes back as an event, and is reported from there
      burst(spot, 0.95);
      return r.ok ? 'HIT' : 'NO ONE THERE';
    });
    for (let i = 1; i < 4; i++) x.after(0.12 + i * 0.16, () => {
      if (view.c !== c) return;
      const off = V3(Math.cos(i * 2.1) * 0.7, 0, Math.sin(i * 2.1) * 0.5), m = (layOn(aimAt()), muzzle()), to = () => aimAt().clone().add(off), dist = to().distanceTo(m);
      fx.muzzle(m, to().sub(m).normalize().setY(0.4), 0.8); sound.gun(); x.own.ground.userData.recoil = 1;
      fx.projectile({ from: m, target: to, duration: Math.min(1.15, Math.max(0.55, dist / 8)), arc: 1.0 + dist * 0.16, kind: 'shell', onHit: (p) => { if (view.c === c) burst(p, 0.6, spot.sea); } });
    });
  }
  function burst(p, size, sea = p.sea) {
    if (sea) { fx.splash(p, size); sound.splash(); } else { fx.blast(p.clone(), size); fx.decal(p, 'ground', size * 1.6); }
    sound.boom(size);
  }
  // bombs across the place they were dropped on
  function bombs(uv, n) {
    const p = uv2w(uv, 0.1);
    for (let i = 0; i < 2 + n; i++) x.after(i * 0.14, () => burst(p.clone().add(V3((Math.random() - 0.5) * 1.6, 0, 0.1 + Math.random() * 0.7)), 0.7, false));
  }
  function onEvent(ev, batch) {
    const c = view.c;
    diag.log('camp', { type: ev.type, node: ev.node, kind: ev.kind, by: ev.by, unit: ev.unit, t: Math.round(c.t) });
    // what the field says about it: a cue card on the desk on a PC, the line in the margin on a phone
    const r = reportFor(ev, c, { taught: dispatches.known, batch, brief: !!brief });
    if (r) dispatches.push(r, game.time);
    // the stack that shells or bombs fall on is shaken, the arm they hurt the most
    const f = felt(ev);
    if (f) for (const type of TYPES) { const m = pieces.get(f.key + type); if (m) shake(m, type === f.arm ? 2 : 1); }
    if (brief && ev.type === 'move' && ev.side === 'own' && !ev.air) brief.sent = true;
    if (ev.type === 'spawn') { if (view.mode !== 'map') sound.alarm(); }
    else if (ev.type === 'enemy-destroyed') { game.kills++; x.drawLog(); }
    else if (ev.type === 'hq-hit') x.hqStruck();
    else if (ev.type === 'fight-start') { if (r && r.top) sound.alarm(); } // the port is under attack
    else if (ev.type === 'strike') {
      if (!ev.gone) bombs(ev.uv, ev.n);
      log(typeof ev.target === 'string' ? NODE[ev.target].code : 'AIR', 'STRIKE', ev.gone ? 'NONE' : 'BOMBED', !ev.gone);
    } else if (ev.type === 'raid-bomb') bombs(ev.uv, ev.n);
    else if (ev.type === 'aa-fire') {
      const from = uv2w(ev.uv, 0.6), to = uv2w(ev.at, FLY);
      if (Math.random() < 0.6) sound.aa();
      for (let i = 0; i < 3; i++) x.after(i * 0.12, () => { const p = to.clone().add(V3((Math.random() - 0.5) * 0.8, Math.random() * 0.3, (Math.random() - 0.5) * 0.8)); fx.projectile({ from, target: () => p, duration: 0.3, kind: 'tracer', onHit: (q) => { fx.flak(q); sound.flakPop(); } }); });
    } else if (ev.type === 'unit-lost') {
      const p = lastSeen.get(ev.id);
      if (p) topple(ev, p);
    } else if (ev.type === 'arrive') { sound.letter(); log('HQ', ev.unit, 'ARRIVED', true); }
    else if (ev.type === 'capture') { sound.bell(); log(NODE[ev.node].code, 'TOWN', 'TAKEN', true); fx.ring(uv2w(NODE[ev.node].uv, 0.05), 0.4, 2.6, 0.9, 0x9ab8ff, 0.7); }
    else if (ev.type === 'town-lost') { sound.alarm(); log(NODE[ev.node].code, 'TOWN', 'LOST', false); }
    else if (ev.type === 'hold-start') { sound.bell(); sound.alarm(); }
    else if (ev.type === 'hold-broken') sound.alarm();
    else if (ev.type === 'win' || ev.type === 'lose') { if (brief) { brief = null; showBrief(); } x.endCampaign(ev.type, c); } // (the briefing must not lie across the end card)
  }
  function log(to, word, result, ok) { game.log.push({ time: x.clock(), to, word, result, ok }); x.drawLog(); }
  function drawForm() {
    const c = view.c, own = ownUnits(c), ok = Object.fromEntries(TYPES.map((t) => [t, canRequest(c, t).ok]));
    const sig = [Math.floor(c.supply), c.pending.length, Math.round(supplyRate(c) * 60), unitCap(c), blockaded(c), ...TYPES.map((t) => own.filter((u) => u.type === t).length + '' + ok[t])].join('|');
    if (sig === formSig) return;
    formSig = sig;
    TX.paintForm(formCanvas, {
      pic: flatPic,
      rows: TYPES.map((t) => ({ type: t, name: UNIT[t].name, code: REQ_CODE[t], note: ARM_NOTE[t], ...matchups(t), cost: UNIT[t].cost, have: own.filter((u) => u.type === t).length + c.pending.filter((p) => p.type === t).length, can: ok[t] })),
      supply: `${Math.floor(c.supply)}  (+${Math.round(supplyRate(c) * 60)} a minute)`,
      ...formFoot(c, own.length + c.pending.length),
    });
    formTex.needsUpdate = true;
  }

  // ---- a guided first capture (BRIEF): shown on RECRUIT, and the first time the campaign is ever played
  let brief = null;
  const seenCamp = () => { try { return localStorage.getItem('so.camp') === '1'; } catch (e) { return false; } };
  function showBrief() {
    const el = $('coach');
    el.classList.toggle('show', !!brief); el.classList.toggle('strip', !!brief); el.classList.remove('drill');
    if (!brief) return;
    const st = BRIEF[brief.step];
    $('meter').style.display = 'none'; $('meter-l').style.display = 'none'; $('coach-tip').textContent = '';
    $('coach-n').textContent = `Briefing  ·  ${brief.step + 1} of ${BRIEF.length}`; $('coach-t').textContent = st.t; $('coach-x').textContent = st.x;
    $('coach-skip').style.display = ''; $('coach-skip').textContent = 'SKIP BRIEFING';
  }
  function endBrief() {
    if (!brief) return;
    brief = null; showBrief();
    try { localStorage.setItem('so.camp', '1'); } catch (e) { /* no storage */ }
    if (view.c && !view.c.started) view.c.cfg.grace = view.c.t + 6; // the enemy starts soon after
  }
  view.skipBrief = () => { if (!brief) return false; diag.log('brief-skipped', { step: brief.step }); endBrief(); return true; };
  function tickBrief(dt) {
    if (!brief) return;
    const c = view.c;
    // a timed step runs down only while it can be read
    if (BRIEF[brief.step].secs && getComputedStyle($('coach')).visibility !== 'hidden') brief.left -= dt;
    while (brief && briefDone(brief, c)) {
      if (brief.step === BRIEF.length - 1) { endBrief(); return; }
      brief.step++; brief.left = BRIEF[brief.step].secs || 0;
      sound.bell(); showBrief();
    }
  }

  // ---- public
  view.start = (level = 'recruit', seed = (Date.now() % 100000) + 1) => {
    view.stop();
    view.level = level; view.sel = null; view.mode = 'map'; unroll = 0; slide = 0; formSig = '';
    view.c = createCampaign({ seed, cfg: { pace: LEVELS[level].pace } });
    root.visible = true; x.own.ground.visible = x.own.air.visible = x.own.sea.visible = false; // one battery serves the campaign, and it is a flat
    diag.log('campaign-start', { level, seed });
    banner('THE HALDEN CAMPAIGN', 'TAKE AND HOLD THE FOUR GATEWAY TOWNS', 5);
    if (level === 'recruit' || !seenCamp()) { brief = { step: 0, left: 0, sent: false }; view.c.cfg.grace = 1e9; view.c.supply = Math.max(view.c.supply, 10); showBrief(); }
  };
  view.stop = () => {
    for (const t of orders.values()) t.dispose(); orders.clear();
    for (const m of pieces.values()) dropPiece(m); pieces.clear();
    for (const f of falling) { dropPiece(f.m); if (f.mat) f.mat.dispose(); } falling = [];
    letters = new Map(); codes = new Map(); places = new Map(); lastSeen = new Map(); stackOf = new Map(); seenBoxes = new Map(); nextShot = new Map(); dispatches = post(); laid = REST; laidOut = {};
    x.own.ground.visible = x.own.air.visible = x.own.sea.visible = true; view.c = null; view.sel = null; root.visible = false; selRing.visible = false; maskSig = ''; maskSheet.visible = false;
    if (brief) { brief = null; showBrief(); }
    $('hint').style.opacity = 0;
  };
  view.paintCard = (canvas, result) => paintRow(canvas, result, flatPic);
  view.active = () => !!view.c;
  // a word to the player at once, not from the field. On a phone it takes the place of the report that is up, which then
  // comes back after it; on a PC it is one more card.
  view.say = (t, s = '', secs = 2) => { if (TOUCH) dispatches.interrupt(game.time); banner(t, s, secs); };
  view.find = (id) => orders.get(id) || null;
  view.orderTags = () => [...orders.values()]; // for the on-screen overlap check (window.__game.tagRects)
  // (a sheet or selection changed since the last frame must not leave the old tags to be keyed)
  view.targets = () => { if (shownFor !== showing()) syncOrders(); return [...orders.values()].filter((t) => !t.dim).map((t) => ({ id: t.id, word: t.word, dist: t.dist })); };
  view.drop = () => { if (!view.sel) return false; view.sel = null; return true; };
  // a keyed order has been completed
  view.complete = (t) => {
    const c = view.c, kind = t.id.slice(0, 3), arg = t.id.slice(4);
    t.done = 0; t.locked = false; t.dirty = true;
    if (kind === 'bar') shell(arg.startsWith('T:') ? arg : Number(arg), t.word);
    else if (kind === 'sel') { view.sel = { node: arg, type: null }; sound.letter(); }
    else if (kind === 'cyc') {
      const arms = [...new Set(unitsAt(c, view.sel.node).map((u) => u.type))];
      // all, then each arm on its own, then half (if the stack can be split)
      const kinds = [null, ...(arms.length > 1 ? arms : []), ...(canHalve(c, view.sel.node) ? ['HALF'] : [])];
      view.sel.type = kinds[(kinds.indexOf(view.sel.type) + 1) % kinds.length]; sound.letter();
    }
    else if (kind === 'dst') {
      const to = arg.startsWith('#') ? Number(arg.slice(1)) : arg, foot = orderParts(c, view.sel.node, view.sel.type).ground[0], stay = foot && canMove(c, view.sel.node, to, foot.type).why, r = orderMove(c, view.sel.node, to, view.sel.type);
      diag.log('order-move', { from: view.sel.node, to, type: view.sel.type, ok: r.ok, n: r.n, strike: r.strike, why: r.why });
      if (r.ok) { sound.bell(); log(NODE[view.sel.node].code, (view.sel.type || 'ALL') + '>' + t.word, t.id.startsWith('dst:#') || (r.strike && r.flight === undefined) ? 'STRIKE' : 'MARCH', true); } else { sound.error(); view.say('ORDER REFUSED', refusedMove(r.why), 2); }
      // sent to a town of ours the ground units cannot go to: say that only the bombers went
      if (r.ok && !r.strike && stay && c.flights.some((f) => f.id === r.id)) view.say('ONLY THE BOMBERS WENT', refusedMove(stay), 2);
      view.sel = null;
    } else if (kind === 'req') {
      const r = request(c, arg);
      diag.log('order-request', { type: arg, ok: r.ok, why: r.why });
      if (r.ok) { sound.bell(); log('G.H.Q.', arg, 'ON ITS WAY', true); } else { sound.error(); view.say('REQUEST REFUSED', refusedRequest(r.why), 2); }
    }
  };
  view.update = (dt) => {
    const c = view.c;
    const batch = step(c, dt);
    game.hp = c.hqHp; // before the events: some of them redraw the strength marks
    for (const ev of batch) onEvent(ev, batch);
    if (!view.c) return;
    const word = dispatches.next(game.time);
    if (word) banner(word.t, word.s || '', word.secs || 4);
    tickBrief(dt);
    const onMap = view.mode === 'map';
    // sheets: the road map unrolls from the west edge; the clipboard slides in from the near edge of the desk
    unroll += ((view.mode === 'roads' ? 1 : 0) - unroll) * Math.min(1, dt * 7);
    roadSheet.visible = unroll > 0.004;
    const k = Math.max(0.004, unroll);
    roadSheet.scale.x = k; roadSheet.position.x = -MAP_W / 2 + (MAP_W * k) / 2; roadTex.repeat.x = k;
    maskSheet.visible = roadSheet.visible && !!maskSig; maskSheet.scale.x = k; maskSheet.position.x = roadSheet.position.x; maskTex.repeat.x = k;
    roll.visible = unroll > 0.01 && unroll < 0.985; roll.position.set(-MAP_W / 2 + MAP_W * k, 0.2, MAP_CZ); roll.scale.set(1.1 - unroll * 0.75, 1, 1.1 - unroll * 0.75);
    slide += ((view.mode === 'form' ? 1 : 0) - slide) * Math.min(1, dt * 7);
    board.position.lerpVectors(boardAway, boardHome, slide); board.visible = slide > 0.01;
    if (view.mode === 'form') drawForm();
    sw.userData.caps.forEach((cap, i) => {
      swPress[i] = Math.max(0, swPress[i] - dt * 5);
      cap.position.y = sw.userData.capRest - 0.07 * swPress[i] - (MODES[i] === view.mode ? 0.03 : 0);
      sw.userData.capMats[i].emissiveIntensity = MODES[i] === view.mode ? 0.75 + 0.15 * Math.sin(game.time * 4) : 0;
    });
    syncPieces(dt); moveGun(dt);
    // towns
    for (const n of NODES) {
      const v = nodeViz[n.id], N = c.nodes[n.id];
      if (v.owner !== N.owner) { v.owner = N.owner; const s = N.owner === 'own' ? 'own' : 'foe'; v.flag.material = flagMats[s]; cutTail(v.flag.geometry, s); }
      const cp = captureProgress(c, n.id);
      v.capBase.visible = v.capArc.visible = cp !== null;
      if (cp !== null) {
        const q = Math.round(cp * 56);
        if (q !== v.capQ) { v.capQ = q; v.capArc.geometry.dispose(); v.capArc.geometry = new THREE.RingGeometry(1.0, 1.26, Math.max(1, q), 1, Math.PI / 2, -(q / 56) * Math.PI * 2).rotateX(-Math.PI / 2); }
        const beat = cp >= 1 ? 1 + Math.sin(game.time * 8) * 0.07 : 1; // all blue and beating: broken, waiting for infantry
        v.capBase.scale.setScalar(beat); v.capArc.scale.setScalar(beat);
      }
      const fp = v.flag.geometry.attributes.position;
      for (let i = 0; i < fp.count; i++) { const fx2 = fp.getX(i); fp.setZ(i, Math.sin(fx2 * 9 - game.time * 5 + n.uv[0] * 20) * 0.05 * (fx2 / 0.5)); }
      fp.needsUpdate = true;
    }
    // seconds until the battery can fire again
    if (c.reload > 0 && onMap) { setBadge(loading, String(Math.ceil(c.reload)), '#3c3a36'); loading.position.set(BATTERY.x + 0.62, 0.15, BATTERY.z + 0.2); } else { loading.visible = false; loading.userData.t = null; }
    // order tags
    syncOrders();
    // with a stack selected on the road map: only the places it can go carry a code; the roads it can use are solid,
    // the others dotted. Nothing is hidden.
    const picking = view.mode === 'roads' && !!view.sel;
    const goes = picking ? [...orders.keys()].filter((id) => id.startsWith('dst:') && id[4] !== '#').map((id) => id.slice(4)) : [];
    const sig = picking ? view.sel.node + '|' + (view.sel.type || '') + '|' + goes.join(',') : '';
    if (sig !== maskSig) {
      maskSig = sig;
      const lines = picking ? moveOptions(c, view.sel.node).edges.filter((e) => view.sel.type !== 'BMB' && (view.sel.type === 'BOAT' ? e.sea : true) && (goes.includes(e.a) || goes.includes(e.b))).map((e) => ({ a: e.a, b: e.b, pts: routeLine(e.a, e.b, e.sea).pts, sea: e.sea })) : [];
      const used = (a, b2, sea) => lines.some((l) => l.sea === sea && ((l.a === a && l.b === b2) || (l.a === b2 && l.b === a)));
      const others = picking ? EDGES.filter(([a, b2]) => !used(a, b2, false)).map(([a, b2]) => ({ pts: routeLine(a, b2, false).pts, sea: false })) : [];
      TX.paintMoveMask(maskCanvas, picking ? NODE[view.sel.node].uv : null, goes.map((id) => NODE[id].uv), lines, others);
      maskTex.needsUpdate = true;
    }
    const buf = signaller.buffer, locked = signaller.lockedId, pv = signaller.preview();
    for (const t of orders.values()) {
      t.locked = locked === t.id;
      t.lit = !pv.match.length ? null : t.id === pv.pick ? 'pick' : pv.match.includes(t.id) ? 'match' : 'off';
      t.tick(dt);
      if (t.dirty || t._buf !== buf || t._lk !== t.locked) { t._buf = buf; t._lk = t.locked; t.redraw(locked === t.id ? buf : locked === null ? buf : '', locked === null && !!buf && !t.dim && x.MORSE[t.word[0]].startsWith(buf)); }
    }
    selRing.visible = !!view.sel && view.mode === 'roads';
    if (view.sel) { const p = uv2w(NODE[view.sel.node].uv, 0.05); selRing.position.copy(p); const q = 1 + Math.sin(game.time * 6) * 0.05; selRing.scale.set(q, 1, q); }
    // smoke where there is fighting
    fightAcc += dt;
    if (fightAcc > 0.22) {
      fightAcc = 0;
      for (const key of nextShot.keys()) { // (every stack that is firing)
        const box = seenBoxes.get(key); if (!box || Math.random() < 0.5) continue;
        const [x0, z0] = smokeAt(box), p = V3(x0, 0.2, z0);
        fx.smoke(p, { size1: 0.7, life: 0.9, alpha: 0.26, color0: 0x4a443c, color1: 0x8d877d });
        if (Math.random() < 0.35) { fx.ember(p); if (Math.random() < 0.5) sound.flakPop(); }
      }
    }
    // one line of advice or warning at the top of the screen
    adviceAcc += dt;
    if (adviceAcc > 0.4) {
      adviceAcc = 0;
      const or = (n) => (TOUCH ? '' : ` (OR ${n})`);
      let msg = '';
      const bare = Object.keys(GATES).find((g) => c.nodes[g].owner === 'own' && !unitsAt(c, g).some((u) => u.type === 'INF'));
      const broken = NODES.find((n) => c.nodes[n.id].owner === 'enemy' && !foesAt(c, n.id).length && unitsAt(c, n.id).length && !unitsAt(c, n.id).some((u) => u.type === 'INF'));
      if (brief) msg = '';
      // while a stack is selected, what it is taking stays on the line: a warning must not hide the choice being made
      else if (view.mode === 'roads' && view.sel && view.selNote) msg = selLine(view.selNote);
      else if (attackLine(c)) msg = attackLine(c);
      else if (broken) msg = `${broken.name}: GARRISON BROKEN · SEND INFANTRY TO TAKE IT`;
      else if (bare && !view.sel) msg = `${NODE[bare].name} ONLY COUNTS WITH INFANTRY IN IT`;
      else if (view.sel && view.selNote) msg = selLine(view.selNote);
      else if (view.sel) msg = `${NODE[view.sel.node].name} SELECTED · KEY A TOWN TO SEND IT`;
      else if (c.holdFor > 0) msg = `HOLD THE GATEWAYS · ${holdLeft(c)} SECONDS`;
      else if (!ownUnits(c).length && !c.pending.length) msg = view.mode === 'form' ? 'KEY A LINE ON THE FORM TO REQUEST THAT ARM' : `PRESS FORM${or(3)} TO REQUEST TROOPS`;
      else if (c.stats.captures === 0 && !c.groups.length && unitsAt(c, 'HQ').length) msg = view.mode === 'roads' ? 'KEY THE TOWN YOUR TROOPS ARE IN, THEN THE TOWN TO SEND THEM TO' : `PRESS ROADS${or(2)} TO MOVE YOUR TROOPS`;
      else if (blockaded(c) && c.started && ownUnits(c).length + c.pending.length >= unitCap(c)) msg = 'ARMY AT ITS LIMIT · THE ISLAND BLOCKADE IS HOLDING BACK 5 UNITS';
      else if (view.mode !== 'map' && barrageReady(c) && c.enemies.some((e) => e.kind !== 'raid')) msg = `BATTERY LOADED · PRESS MAP${or(1)} TO SHELL THE ENEMY`;
      const h = $('hint');
      if (h.textContent !== msg && msg) h.textContent = msg;
      h.style.opacity = msg ? 1 : 0;
    }
  };
  view.hudText = () => {
    const c = view.c, left = Math.max(0, c.cfg.limit - c.t);
    return { a: ['Supply', String(Math.floor(c.supply))], b: ['Gateways', `${gatesSecured(c)}/4`], c: ['Nightfall', `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`] };
  };
  return view;
}
