// Campaign on the map table: draws the rules engine's state (campaign.js) and turns keyed orders into engine calls.
//
// The player works on one of three sheets at a time, and only that sheet's morse is on show:
//   map    the battle map: enemy tags, keyed to fire the guns
//   roads  a road map unrolled over it: town codes, keyed to select a stack and send it
//   form   a clipboard requisition form: one line per arm, keyed to request reinforcements
// The battle carries on whichever sheet is up.
import * as THREE from 'three';
import { MAP_W, MAP_H, MAP_CZ } from './geo.js';
import {
  NODES, GATES, EDGES, SEA_EDGES, VILLAGES, UNIT, LEVELS, REQ_CODE, canHalve, halfOf, moveOptions, routeLine, captureProgress, createCampaign, step, request, orderMove, gunFire, applyHit, gunReady,
  inRange, reachable, unitsAt, enemyUV, groupUV, gatesSecured, supplyRate, unitCap, blockaded, fightsNow,
} from './campaign.js';

const NODE = Object.fromEntries(NODES.map((n) => [n.id, n]));
const TYPES = ['INF', 'TNK', 'AA', 'BOAT'];
const MODES = ['map', 'roads', 'form'];
// Fire orders are one letter of three marks: quick to key, and none is the start of another, so each registers at once.
// (Town codes are the four-mark letters and requests the two-mark ones, so the three sheets never share a code.)
const FIRE = ['S', 'U', 'R', 'W', 'D', 'K', 'G', 'O'], FIRE_MORE = ['B', 'C', 'F', 'L', 'P', 'V', 'X', 'Y', 'Z', 'Q', 'J', 'H'];
const BLUE = 0x23468c, RED = 0xa8261d;

export function createCampaignView(x) {
  const { scene, TX, MD, fx, sound, uv2w, ctex, Enemy, game, signaller, banner, TOUCH, diag, camera } = x;
  const $ = (id) => document.getElementById(id);
  const V3 = (a = 0, b = 0, c = 0) => new THREE.Vector3(a, b, c);
  const view = { c: null, sel: null, level: 'regular', mode: 'map' };
  const root = new THREE.Group(); root.visible = false; scene.add(root);
  const viz = new Map(), counters = new Map(), orders = new Map(), nodeViz = {};
  const tagH = (TOUCH ? 1.45 : 1.0);
  let fightAcc = 0, adviceAcc = 0, alertMsg = '', alertUntil = 0, formSig = '';

  // ---- shared bits
  const counterTex = Object.fromEntries(TYPES.map((t) => [t, ctex(TX.paintCounter(t), 4)]));
  const sideMat = new THREE.MeshStandardMaterial({ color: 0x1c3a70, roughness: 0.55 });
  const counterMats = Object.fromEntries(TYPES.map((t) => [t, [sideMat, sideMat, new THREE.MeshStandardMaterial({ map: counterTex[t], roughness: 0.5 }), sideMat, sideMat, sideMat]]));
  const counterGeo = new THREE.BoxGeometry(0.82, 0.16, 0.55);
  const badgeCache = {};
  const badgeTex = (text, color) => (badgeCache[text + color] = badgeCache[text + color] || ctex(TX.paintBadge(text, color), 4));
  const badge = (size = 0.5) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, depthWrite: false, transparent: true, color: 0xe6e0d0 })); s.scale.set(size, size, 1); s.renderOrder = 17; s.visible = false; return s; };
  const setBadge = (s, text, color) => { if (s.userData.t === text + color) return; s.userData.t = text + color; s.material.map = badgeTex(text, color); s.material.needsUpdate = true; s.visible = true; };

  // ---- the road map: a second sheet that unrolls over the battle map
  const roadTex = ctex(TX.paintRoadMap(NODES, EDGES, GATES, SEA_EDGES, VILLAGES), 8);
  const roadSheet = new THREE.Mesh(new THREE.PlaneGeometry(MAP_W, MAP_H).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.9, color: 0xd9d4c8 }));
  roadSheet.position.set(0, 0.022, MAP_CZ); roadSheet.receiveShadow = true; roadSheet.visible = false; root.add(roadSheet);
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
  const formCanvas = document.createElement('canvas'); formCanvas.width = 900; formCanvas.height = 1180;
  const formTex = ctex(formCanvas, 8);
  const board = MD.buildClipboard(new THREE.MeshStandardMaterial({ map: formTex, roughness: 0.92, color: 0xd9d4c8 }));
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

  // ---- towns: a flag pin whose colour shows who holds it, and a strength marker for an enemy garrison
  for (const n of NODES) {
    const g = new THREE.Group(); g.position.copy(uv2w(n.uv, 0.03)); root.add(g);
    const tall = GATES[n.id] || n.hq ? 1.25 : 0.95;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, tall, 8), MD.MAT.brass); pole.position.set(-0.42, tall / 2, -0.12); pole.castShadow = true; g.add(pole);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), MD.MAT.brass); knob.position.set(-0.42, tall, -0.12); g.add(knob);
    const mat = new THREE.MeshStandardMaterial({ color: RED, roughness: 0.8, side: THREE.DoubleSide });
    const geo = new THREE.PlaneGeometry(0.5, 0.3, 8, 1); geo.translate(0.25, 0, 0);
    const flag = new THREE.Mesh(geo, mat); flag.position.set(-0.42, tall - 0.2, -0.12); flag.rotation.x = -0.5; flag.castShadow = true; g.add(flag);
    if (GATES[n.id]) { const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.035, 8, 40).rotateX(Math.PI / 2), MD.MAT.brass); ring.position.y = 0.02; g.add(ring); }
    const b = badge(0.62); b.position.set(-0.42, tall + 0.42, -0.12); g.add(b);
    // a ring round the town while it is being taken: red for the garrison still standing, blue for what has been worn away
    const ringMat = (color) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide });
    const capBase = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.26, 56).rotateX(-Math.PI / 2), ringMat(0xc4261b));
    const capArc = new THREE.Mesh(new THREE.BufferGeometry(), ringMat(0x2f62d8));
    capBase.position.y = 0.05; capArc.position.y = 0.058; capBase.renderOrder = 4; capArc.renderOrder = 5; capBase.visible = capArc.visible = false; g.add(capBase, capArc);
    nodeViz[n.id] = { g, flag, mat, badge: b, owner: null, capBase, capArc, capQ: -1 };
  }
  const selRing = new THREE.Mesh(new THREE.RingGeometry(0.8, 0.92, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x3a6ad0, transparent: true, opacity: 0.9, depthWrite: false }));
  selRing.visible = false; selRing.renderOrder = 3; root.add(selRing);
  const gunBadge = {};
  for (const b of ['ground', 'air', 'sea']) { const s = badge(0.6); root.add(s); gunBadge[b] = s; }

  // ---- order tags: blue-banded tags keyed exactly like enemy tags
  class OrderTag {
    constructor(id, word, caption, icon, chip = false) {
      this.id = id; this.word = word; this.isOrder = true; this.state = 'alive'; this.done = 0; this.locked = false; this.dirty = true; this.dim = false; this.dist = 0.01;
      this.painter = new TX.TagPainter(word, 'own', { caption, icon, chip });
      this.tex = ctex(this.painter.canvas, 4);
      this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, depthTest: false, depthWrite: false, transparent: true, color: 0xd6cfbd }));
      this.tag.center.set(0.5, 0); this.tag.renderOrder = 30;
      const h = tagH * (chip ? 1.05 : 0.9) * (this.painter.H / 124);
      this.h = h; this.w = h * (this.painter.W / this.painter.H); this.scale = 0;
      root.add(this.tag);
      // a thread from the tag to the town it speaks for, so a tag that has slid aside still points home
      this.string = new THREE.Line(new THREE.BufferGeometry().setFromPoints([V3(), V3()]), stringMat); this.string.frustumCulled = false; this.string.renderOrder = 29; this.string.visible = false; root.add(this.string);
    }
    place(p) {
      this.tag.position.copy(p);
      this.string.visible = !this.fixed && !!this.home;
      if (this.string.visible) { const q = this.string.geometry.attributes.position; q.setXYZ(0, p.x, p.y + 0.02, p.z); q.setXYZ(1, this.home.x, 0.12, this.home.z + 1.0); q.needsUpdate = true; }
    }
    redraw(buffer, hot) { this.painter.draw({ done: this.done, buffer, hot, locked: this.locked, dim: this.dim }); this.tex.needsUpdate = true; this.dirty = false; }
    tick(dt) { const k = this.locked ? 1.2 : this.lit === 'pick' ? 1.12 : 1; this.tag.material.color.setHex(this.lit === 'pick' || this.lit === 'match' ? 0xffffff : this.lit === 'off' ? 0x8a8475 : 0xd6cfbd); this.scale += (k - this.scale) * Math.min(1, dt * 10); this.tag.scale.set(this.w * this.scale, this.h * this.scale, 1); this.tag.renderOrder = this.locked ? 41 : 30; }
    dispose() { root.remove(this.tag); root.remove(this.string); this.string.geometry.dispose(); this.tex.dispose(); this.tag.material.dispose(); }
  }
  const stringMat = new THREE.LineBasicMaterial({ color: 0x1f4488, depthTest: false, transparent: true, opacity: 0.9 });
  const at = (uv, dy = 0.5, dz = -1.0, dx = 0) => { const p = uv2w(uv, dy); p.z += dz; p.x += dx; return p; };
  // attack strength as it will count: infantry are poor at storming a garrison
  const atkOf = (us) => us.reduce((a, u) => a + UNIT[u.type].atk * UNIT[u.type].assault, 0);

  // which order tags belong on the sheet that is up
  function wanted() {
    const c = view.c, out = [];
    if (view.mode === 'form') {
      TYPES.forEach((t, i) => {
        const inbound = c.groups.filter((g) => g.dest === 'HQ').reduce((a, g) => a + g.ids.length, 0);
        const full = unitsAt(c, 'HQ').length + c.pending.length + inbound >= c.cfg.stackMax;
        const p = board.position.clone(); p.x += 1.42; p.y += 0.2; p.z += ((310 + (i + 0.5) * 197.5) / 1180 - 0.5) * 7.87 + 0.12 + (TOUCH ? 0.7 : 0.45);
        out.push({ id: 'req:' + t, word: REQ_CODE[t], caption: 'KEY TO REQUEST', icon: 'crate', pos: p, dim: c.supply < UNIT[t].cost || full || c.units.length + c.pending.length >= unitCap(c), fixed: true });
      });
    } else if (view.mode === 'roads') {
      if (!view.sel) {
        for (const n of NODES) if (unitsAt(c, n.id).length) out.push({ id: 'sel:' + n.id, word: n.code, caption: '', chip: true, icon: 'flag', pos: at(n.uv, 0.5, -0.25, 0.75) });
      } else {
        const all = unitsAt(c, view.sel.node), HALF = view.sel.type === 'HALF';
        // the units this order would move: everything, one arm, or half of each arm (rounded up)
        const here = HALF ? all.filter((u) => u.type === 'BOAT').concat(halfOf(all.filter((u) => u.type !== 'BOAT'))) : all.filter((u) => !view.sel.type || u.type === view.sel.type);
        const byLand = view.sel.type === 'BOAT' || all.every((u) => u.type === 'BOAT') ? [] : reachable(c, view.sel.node); // boats do not march
        const bySea = all.some((u) => u.type === 'BOAT') ? reachable(c, view.sel.node, true).filter((id) => !byLand.includes(id)) : [];
        for (const id of [...byLand, ...bySea]) {
          const enemy = c.nodes[id].owner === 'enemy', sea = bySea.includes(id);
          const there = unitsAt(c, id).length + c.groups.filter((g) => g.dest === id).reduce((a, g) => a + g.ids.length, 0);
          // the odds are on the tag: our attack strength against the garrison
          const going = sea ? here.filter((u) => u.type !== 'BOAT').slice(0, all.filter((u) => u.type === 'BOAT').length * UNIT.BOAT.carries) : here.filter((u) => u.type !== 'BOAT');
          // on the road map every tag is a small chip of marks sitting on its town; what the order means is on the line at the top
          out.push({ id: 'dst:' + id, word: NODE[id].code, caption: '', chip: true, icon: 'arrow', pos: at(NODE[id].uv, 0.5, -0.25, 0.75), dim: there >= c.cfg.stackMax });
        }
        // key the selected town again to choose which arm goes: all of them, or one
        const kinds = [...new Set(all.map((u) => u.type))];
        if (kinds.length > 1 || canHalve(c, view.sel.node)) out.push({ id: 'cyc:' + (view.sel.type || 'ALL'), word: NODE[view.sel.node].code, caption: '', chip: true, icon: 'flag', pos: at(NODE[view.sel.node].uv, 0.5, -0.25, 0.75) });
        view.selNote = { what: HALF ? 'HALF' : view.sel.type ? UNIT[view.sel.type].name.toUpperCase() : 'ALL', atk: Math.round(atkOf(here.filter((u) => u.type !== 'BOAT'))), cycle: kinds.length > 1 || canHalve(c, view.sel.node) };
      }
    }
    return out;
  }
  function syncOrders() {
    const want = wanted(), ids = new Set(want.map((w) => w.id + '|' + w.caption));
    for (const [id, t] of orders) if (!ids.has(id + '|' + t.caption)) { t.dispose(); orders.delete(id); }
    for (const w of want) {
      let t = orders.get(w.id);
      if (!t) { t = new OrderTag(w.id, w.word, w.caption, w.icon, !!w.chip); t.caption = w.caption; orders.set(w.id, t); }
      t.home = w.pos; t.fixed = !!w.fixed;
      if (!!w.dim !== t.dim) { t.dim = !!w.dim; t.dirty = true; }
    }
    // keep tags off one another: the southern ones stay put, the others slide north
    const placed = [];
    for (const t of [...orders.values()].sort((a, b) => b.home.z - a.home.z)) {
      let z = t.home.z;
      if (!t.fixed) for (let it = 0; it < 8; it++) {
        let moved = false;
        for (const q of placed) if (Math.abs(t.home.x - q.x) < (t.w + q.w) / 2 + 0.15 && z > q.z - t.h * 1.12 && z < q.z + q.h * 1.12) { z = q.z - t.h * 1.12; moved = true; }
        if (!moved) break;
      }
      placed.push({ x: t.home.x, z, w: t.w, h: t.h });
      const hw = t.w / 2, px = Math.min(MAP_W / 2 + 0.4 - hw, Math.max(-MAP_W / 2 - 0.4 + hw, t.home.x));
      t.place(V3(t.fixed ? t.home.x : px, t.home.y, Math.max(MAP_CZ - MAP_H / 2 + 0.3, z)));
    }
  }

  // ---- our units: one counter each, sliding to wherever the engine says it is
  function unitSlot(u, c) {
    if (u.node) {
      const mates = unitsAt(c, u.node).sort((a, b) => UNIT[a.type].front - UNIT[b.type].front || a.id - b.id), i = mates.indexOf(u);
      const p = uv2w(NODE[u.node].uv, 0.11); p.x += ((i % 3) - 1) * 0.9 + 0.2; p.z += 0.78 + Math.floor(i / 3) * 0.62;
      return p;
    }
    const g = c.groups.find((q) => q.id === u.group);
    if (!g) return null;
    const i = g.ids.indexOf(u.id), p = uv2w(groupUV(g), 0.11); p.x += ((i % 3) - 1) * 0.5; p.z += Math.floor(i / 3) * 0.36;
    return p;
  }
  function syncUnits(dt) {
    const c = view.c, live = new Set(c.units.map((u) => u.id));
    for (const [id, m] of counters) if (!live.has(id)) { root.remove(m); counters.delete(id); }
    for (const u of c.units) {
      let m = counters.get(u.id);
      const p = unitSlot(u, c);
      if (!p) continue;
      if (!m) { m = new THREE.Mesh(counterGeo, counterMats[u.type]); m.castShadow = m.receiveShadow = true; m.position.copy(p).setY(1.2); m.rotation.y = (u.id % 7 - 3) * 0.03; root.add(m); counters.set(u.id, m); }
      m.position.lerp(p, Math.min(1, dt * 5));
      m.scale.y = 0.55 + 0.45 * (u.hp / UNIT[u.type].hp); // a worn-down unit sits lower
    }
  }

  // ---- the enemy
  function pickWord() {
    const live = game.enemies.filter((e) => e.state !== 'dying').map((e) => x.MORSE[e.word[0]]);
    // a letter no live enemy has, and whose marks are not the start of (or started by) another's
    const clear = (w) => live.every((c0) => !c0.startsWith(x.MORSE[w]) && !x.MORSE[w].startsWith(c0));
    const list = FIRE.filter(clear).length ? FIRE.filter(clear) : FIRE_MORE.filter(clear).length ? FIRE_MORE.filter(clear) : FIRE;
    return list[Math.floor(Math.random() * list.length)];
  }
  function addEnemy(se) {
    const e = new Enemy(se.branch, pickWord(), 1, true);
    e.cid = se.id; e.sim = se;
    const p = uv2w(enemyUV(se), 0.03); e.extPos.copy(p); e.pos.copy(p);
    if (se.kind === 'column') { e.badge = badge(0.5); e.model.add(e.badge); e.badge.position.set(-0.05, 0.75, 0); e.badge.scale.setScalar(0.5 / e.model.scale.x); }
    game.enemies.push(e); viz.set(se.id, e);
  }
  function dropViz(id) { const e = viz.get(id); if (!e) return null; viz.delete(id); return e; }
  function removeQuietly(e) { e.state = 'gone'; e.dispose(); game.enemies = game.enemies.filter((q) => q !== e); }
  // a warning from the field: a cue card on the desk on a PC, the margin line on a phone
  const alert = (msg, secs = 4) => { if (TOUCH) { alertMsg = msg; alertUntil = game.time + secs; } else banner(msg, '', secs); };

  function onEvent(ev) {
    const c = view.c;
    diag.log('camp', { type: ev.type, node: ev.node, kind: ev.kind, by: ev.by, unit: ev.unit, t: Math.round(c.t) });
    if (ev.type === 'spawn') {
      addEnemy(c.enemies.find((q) => q.id === ev.id));
      // a warning on every sheet, since the enemy's tags only show on the battle map
      if (ev.relief) { banner('COUNTER-ATTACK', `ENEMY COLUMN MAKING FOR ${NODE[ev.gate].name}`, 2.6); alert(`COUNTER-ATTACK ON ${NODE[ev.gate].name}`, 5); }
      else if (ev.kind === 'column') alert(`ENEMY COLUMN ENTERING AT ${NODE[ev.gate].name}`);
      else if (ev.kind === 'raid') alert(ev.node === 'HQ' ? `BOMBERS MAKING FOR PORT HALDEN · PRESS MAP AND SHOOT THEM DOWN` : `AIR RAID MAKING FOR ${NODE[ev.node].name}`);
      else alert(`ENEMY SHIP MAKING FOR ${NODE[ev.node].name}`);
      if (view.mode !== 'map') sound.alarm();
    } else if (ev.type === 'enemy-destroyed') { const e = dropViz(ev.id); if (e) x.kill(e); }
    else if (ev.type === 'hq-hit') { const e = dropViz(ev.id); if (e) removeQuietly(e); x.hqStruck(); alert(ev.by === 'ship' ? 'PORT HALDEN SHELLED · SHIPS SAIL FROM XANDER ISLE · TAKE IT BY BOAT' : ev.by === 'raid' ? 'PORT HALDEN BOMBED · ONLY THE HQ GUN ON THE MAP SHEET CAN STOP BOMBERS' : 'PORT HALDEN IS HIT', 5); }
    else if (ev.type === 'raid-bomb') {
      const e = dropViz(ev.id); if (e) removeQuietly(e);
      const p = uv2w(NODE[ev.node].uv, 0.1);
      for (let i = 0; i < 3; i++) x.after(i * 0.16, () => { fx.explosion(p.clone().add(V3((Math.random() - 0.5) * 1.2, 0, 0.5 + Math.random() * 0.8)), 0.8); sound.boom(0.7); });
    } else if (ev.type === 'ship-raid') {
      const e = dropViz(ev.id); if (e) removeQuietly(e);
      const p = uv2w(NODE[ev.node].uv, 0.1); fx.explosion(p.clone().add(V3(0.3, 0, 0.6)), 0.9); sound.boom(0.8);
    } else if (ev.type === 'unit-lost') {
      const m = counters.get(ev.id);
      if (m) { fx.explosion(m.position.clone(), 0.55); sound.boom(0.5); }
    } else if (ev.type === 'arrive') { sound.letter(); log('HQ', ev.unit, 'ARRIVED', true); }
    else if (ev.type === 'capture') { banner(`${NODE[ev.node].name} TAKEN`, ev.gate ? 'POST THREE INFANTRY IN IT · EXPECT A COUNTER-ATTACK' : 'TOWN SECURED', 3); sound.bell(); log(NODE[ev.node].code, 'TOWN', 'TAKEN', true); fx.ring(uv2w(NODE[ev.node].uv, 0.05), 0.4, 2.6, 0.9, 0x9ab8ff, 0.7); }
    else if (ev.type === 'lost-node') { banner(`${NODE[ev.node].name} LOST`, GATES[ev.node] ? 'THE GATEWAY IS OPEN AGAIN' : 'THE ENEMY HOLDS IT', 3); sound.alarm(); log(NODE[ev.node].code, 'TOWN', 'LOST', false); }
    else if (ev.type === 'hold-start') { banner('ALL FOUR GATEWAYS HELD', `THE ENEMY IS COMING FOR ALL OF THEM · HOLD ${Math.round(c.cfg.winHold)} SECONDS`, 5); sound.bell(); sound.alarm(); }
    else if (ev.type === 'hold-broken') { banner('THE LINE IS BROKEN', 'RETAKE THE GATEWAY', 3); sound.alarm(); }
    else if (ev.type === 'win' || ev.type === 'lose') x.endCampaign(ev.type, c);
  }
  function log(to, word, result, ok) { game.log.push({ time: x.clock(), to, word, result, ok }); x.drawLog(); }
  function drawForm() {
    const c = view.c, sig = Math.floor(c.supply) + '|' + c.units.length + '|' + c.pending.length + '|' + Math.round(supplyRate(c) * 60) + '|' + unitCap(c);
    if (sig === formSig) return;
    formSig = sig;
    const note = { INF: 'takes and holds towns', TNK: 'breaks garrisons; costly to keep', AA: 'guards a stack in the field from raids', BOAT: 'carries 3 by sea; guards a port' };
    TX.paintForm(formCanvas, TYPES.map((t) => ({ name: UNIT[t].name, note: note[t], cost: UNIT[t].cost, have: c.units.filter((u) => u.type === t).length + c.pending.filter((p) => p.type === t).length, can: c.supply >= UNIT[t].cost })), `${Math.floor(c.supply)}  (+${Math.round(supplyRate(c) * 60)} a minute)`, `Army ${c.units.length + c.pending.length} of ${unitCap(c)} units allowed.  Each town taken allows 3 more.` + (blockaded(c) ? '  BLOCKADED from Xander Isle: supply and army cut.' : ''));
    formTex.needsUpdate = true;
  }

  // ---- a guided first capture: shown on RECRUIT, and the first time the campaign is ever played
  const BRIEF = [
    { t: 'REQUEST TROOPS', x: 'Press FORM. Key the tanks line twice, then the infantry line once.', done: (c) => c.stats.requested >= 3 },
    { t: 'SEND THEM', x: 'Press ROADS. Key the tag on Port Halden to pick up your troops, then the tag on a town joined to it.', done: (c) => c.groups.length > 0 || c.stats.captures > 0 },
    { t: 'TAKE THE TOWN', x: 'Tanks break the garrison; infantry alone cannot. Only infantry can take the town and hold it.', done: (c) => c.stats.captures > 0 },
    { t: 'HOLD THE LINE', x: 'The enemy is moving. Press MAP and key an enemy letter to fire. Stop the bombers and ships making for Port Halden.', secs: 22, done: (c, b) => c.stats.shots > 0 || game.time > b.until },
    { t: 'WIN THE MAP', x: 'Take all four gateways and post three infantry in each. Take Xander Isle by boat to stop the ships.', secs: 16, done: (c, b) => game.time > b.until },
  ];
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
  function tickBrief() {
    if (!brief) return;
    const c = view.c;
    while (brief && BRIEF[brief.step].done(c, brief)) {
      if (brief.step === BRIEF.length - 1) { endBrief(); return; }
      brief.step++; if (BRIEF[brief.step].secs) brief.until = game.time + BRIEF[brief.step].secs;
      sound.bell(); showBrief();
    }
  }

  // ---- public
  view.start = (level = 'regular', seed = (Date.now() % 100000) + 1) => {
    view.stop();
    view.level = level; view.sel = null; view.mode = 'map'; unroll = 0; slide = 0; formSig = '';
    view.c = createCampaign({ seed, cfg: { pace: LEVELS[level].pace } });
    root.visible = true;
    diag.log('campaign-start', { level, seed });
    banner('THE HALDEN CAMPAIGN', 'TAKE AND HOLD THE FOUR GATEWAY TOWNS', 5);
    if (level === 'recruit' || !seenCamp()) { brief = { step: 0, until: 0 }; view.c.cfg.grace = 1e9; view.c.supply = Math.max(view.c.supply, 10); showBrief(); }
  };
  view.stop = () => {
    for (const t of orders.values()) t.dispose(); orders.clear();
    for (const m of counters.values()) root.remove(m); counters.clear();
    viz.clear(); view.c = null; view.sel = null; root.visible = false; selRing.visible = false; maskSig = ''; maskSheet.visible = false;
    if (brief) { brief = null; showBrief(); }
    $('hint').style.opacity = 0;
  };
  view.active = () => !!view.c;
  view.find = (id) => orders.get(id) || null;
  const canShoot = (c, e) => e.state === 'alive' && e.sim && gunReady(c, e.branch) && inRange(c, e.sim);
  view.orderTags = () => [...orders.values()]; // for the on-screen overlap check (window.__game.tagRects)
  view.targets = () => {
    const c = view.c, out = [];
    for (const t of orders.values()) if (!t.dim) out.push({ id: t.id, word: t.word, dist: t.dist });
    if (view.mode === 'map') for (const e of game.enemies) if (canShoot(c, e)) out.push({ id: e.id, word: e.word, dist: e.dist });
    return out;
  };
  view.drop = () => { if (!view.sel) return false; view.sel = null; return true; };
  // a keyed order has been completed
  view.complete = (t) => {
    const c = view.c, [kind, arg] = t.id.split(':');
    t.done = 0; t.locked = false; t.dirty = true;
    if (kind === 'sel') { view.sel = { node: arg, type: null }; sound.letter(); }
    else if (kind === 'cyc') {
      const arms = [...new Set(unitsAt(c, view.sel.node).map((u) => u.type))];
      // all, then each arm on its own, then half (if the stack can be split)
      const kinds = [null, ...(arms.length > 1 ? arms : []), ...(canHalve(c, view.sel.node) ? ['HALF'] : [])];
      view.sel.type = kinds[(kinds.indexOf(view.sel.type) + 1) % kinds.length]; sound.letter();
    }
    else if (kind === 'dst') {
      const r = orderMove(c, view.sel.node, arg, view.sel.type);
      diag.log('order-move', { from: view.sel.node, to: arg, type: view.sel.type, ok: r.ok, n: r.n, why: r.why });
      if (r.ok) { sound.bell(); log(NODE[view.sel.node].code, (view.sel.type || 'ALL') + '>' + NODE[arg].code, 'MARCH', true); } else { sound.error(); banner('ORDER REFUSED', r.why === 'full' ? 'THAT TOWN IS FULL' : r.why === 'no-units' ? 'NO UNITS THERE NOW' : 'NO ROAD OPEN', 2); }
      view.sel = null;
    } else if (kind === 'req') {
      const r = request(c, arg);
      diag.log('order-request', { type: arg, ok: r.ok, why: r.why });
      if (r.ok) { sound.bell(); log('G.H.Q.', arg, 'ON ITS WAY', true); } else { sound.error(); banner('REQUEST REFUSED', r.why === 'supply' ? 'NOT ENOUGH SUPPLY' : r.why === 'limit' ? 'ARMY AT ITS LIMIT · TAKE TOWNS OR THE ISLAND' : 'HQ IS FULL · SEND TROOPS OUT', 2); }
    }
  };
  // an enemy's word has been keyed: the matching gun fires (if it is loaded)
  view.fireAt = (e) => {
    const c = view.c;
    if (!inRange(c, e.sim) || !gunFire(c, e.branch).ok) { e.state = 'alive'; e.done = 0; e.dirty = true; sound.error(); return; }
    x.fire(e, (hitE) => {
      const r = applyHit(c, hitE.cid);
      if (!r.ok || r.destroyed) { dropViz(hitE.cid); x.kill(hitE); return; }
      // a column weakened but not broken: it needs a fresh order to hit again
      fx.explosion(hitE.model.position.clone(), 0.7); sound.boom(0.6);
      hitE.state = 'alive'; hitE.retag(pickWord());
    });
  };
  view.update = (dt) => {
    const c = view.c;
    for (const ev of step(c, dt)) onEvent(ev);
    if (!view.c) return;
    game.hp = c.hqHp;
    tickBrief();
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
    // enemies follow the engine; their tags only show on the battle map
    for (const [id, e] of viz) {
      const se = e.sim;
      if (!c.enemies.includes(se)) { if (e.state === 'alive') { viz.delete(id); removeQuietly(e); } continue; }
      const p = uv2w(enemyUV(se), 0.03); e.extPos.copy(p); e.extDist = p.distanceTo(x.HQ_POS);
      const dim = !gunReady(c, e.branch) || !inRange(c, se); if (dim !== !!e.dim) { e.dim = dim; e.dirty = true; }
      if (e.badge) { if (view.mode === 'form') { e.badge.visible = false; e.badge.userData.t = null; } else setBadge(e.badge, String(Math.max(1, Math.ceil(se.str))), '#a8261d'); }
    }
    for (const e of game.enemies) if (e.sim && e.state !== 'dying') { e.tag.visible = onMap; e.string.visible = onMap; }
    syncUnits(dt);
    // towns
    for (const n of NODES) {
      const v = nodeViz[n.id], N = c.nodes[n.id];
      if (v.owner !== N.owner) { v.owner = N.owner; v.mat.color.set(N.owner === 'own' ? BLUE : RED); }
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
      if (N.owner === 'enemy' && view.mode !== 'form') setBadge(v.badge, String(Math.max(1, Math.ceil(N.garrison))), '#a8261d'); else { v.badge.visible = false; v.badge.userData.t = null; }
    }
    // guns: seconds left to reload
    for (const b of ['ground', 'air', 'sea']) {
      const s = gunBadge[b], left = c.reload[b];
      if (left > 0 && onMap) { setBadge(s, String(Math.ceil(left)), '#3c3a36'); const p = x.own[b].position; s.position.set(p.x, p.y + 1.1, p.z - 0.3); } else { s.visible = false; s.userData.t = null; }
    }
    // order tags
    syncOrders();
    // with a stack selected on the road map: only the places it can go carry a code; the roads it can use are solid,
    // the others dotted. Nothing is hidden.
    const picking = view.mode === 'roads' && !!view.sel;
    const goes = picking ? [...orders.keys()].filter((id) => id.startsWith('dst:')).map((id) => id.slice(4)) : [];
    const sig = picking ? view.sel.node + '|' + (view.sel.type === 'BOAT' ? 'B' : '') + '|' + goes.join(',') : '';
    if (sig !== maskSig) {
      maskSig = sig;
      const lines = picking ? moveOptions(c, view.sel.node).edges.filter((e) => (view.sel.type === 'BOAT' ? e.sea : true) && (goes.includes(e.a) || goes.includes(e.b))).map((e) => ({ a: e.a, b: e.b, pts: routeLine(e.a, e.b, e.sea).pts, sea: e.sea })) : [];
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
      for (const uv of fightsNow(c)) {
        const p = uv2w(uv, 0.2); p.x += (Math.random() - 0.5) * 1.1; p.z += (Math.random() - 0.3) * 1.1;
        fx.smoke(p, { size1: 0.7, life: 1.2, alpha: 0.45 });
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
      const thin = Object.keys(GATES).find((g) => c.nodes[g].owner === 'own' && unitsAt(c, g).filter((u) => u.type === 'INF').length === 1 && !c.groups.some((gr) => gr.dest === g));
      const broken = NODES.find((n) => c.nodes[n.id].owner === 'enemy' && c.nodes[n.id].garrison <= 0.01 && unitsAt(c, n.id).length && !unitsAt(c, n.id).some((u) => u.type === 'INF'));
      if (brief) msg = '';
      // while a stack is selected, what it is taking stays on the line: a warning must not hide the choice being made
      else if (view.mode === 'roads' && view.sel && view.selNote) msg = `TAKING ${view.selNote.what} · STRENGTH ${view.selNote.atk} · KEY A TOWN TO SEND` + (view.selNote.cycle ? ' · SAME TOWN AGAIN TO CHANGE' : '');
      else if (game.time < alertUntil) msg = alertMsg;
      else if (broken) msg = `${broken.name}: GARRISON BROKEN · SEND INFANTRY TO TAKE IT`;
      else if (bare && !view.sel) msg = `${NODE[bare].name} ONLY COUNTS WITH INFANTRY IN IT`;
      else if (thin && !view.sel) msg = `${NODE[thin].name}: ONE INFANTRY WILL NOT HOLD · POST THREE`;
      else if (view.sel && view.selNote) msg = `TAKING ${view.selNote.what} · STRENGTH ${view.selNote.atk} · KEY A TOWN TO SEND` + (view.selNote.cycle ? ' · SAME TOWN AGAIN TO CHANGE' : '');
      else if (view.sel) msg = `${NODE[view.sel.node].name} SELECTED · KEY A TOWN TO SEND IT`;
      else if (c.holdFor > 0) msg = `HOLD THE GATEWAYS · ${Math.max(0, Math.ceil(c.cfg.winHold - c.holdFor))} SECONDS`;
      else if (!c.units.length && !c.pending.length) msg = view.mode === 'form' ? 'KEY A LINE ON THE FORM TO REQUEST THAT ARM' : `PRESS FORM${or(3)} TO REQUEST TROOPS`;
      else if (c.stats.captures === 0 && !c.groups.length && unitsAt(c, 'HQ').length) msg = view.mode === 'roads' ? 'KEY THE TOWN YOUR TROOPS ARE IN, THEN THE TOWN TO SEND THEM TO' : `PRESS ROADS${or(2)} TO MOVE YOUR TROOPS`;
      else if (blockaded(c) && c.started && c.units.length + c.pending.length >= unitCap(c)) msg = 'ARMY AT ITS LIMIT · THE ISLAND BLOCKADE IS HOLDING BACK 5 UNITS';
      else if (view.mode !== 'map' && game.enemies.some((e) => canShoot(c, e))) msg = `ENEMY IN RANGE · PRESS MAP${or(1)} TO FIRE`;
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
