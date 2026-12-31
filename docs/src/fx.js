// Smoke, fire, shells, splashes and the marks they leave on the map.
import * as THREE from 'three';
import { paintPuff, paintGlow, paintScorch } from './textures.js';

const tex = (c) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
const rnd = (a = 1, b) => (b === undefined ? (Math.random() - 0.5) * 2 * a : a + Math.random() * (b - a));
const C = (h) => new THREE.Color(h);

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.puffTex = [1, 2, 3].map((s) => tex(paintPuff(s)));
    this.glowTex = tex(paintGlow());
    this.parts = [];
    this.free = { n: [], a: [] };
    const make = (additive) => {
      const m = new THREE.SpriteMaterial({ map: additive ? this.glowTex : this.puffTex[0], transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
      const s = new THREE.Sprite(m); s.visible = false; s.renderOrder = additive ? 6 : 5; scene.add(s);
      return s;
    };
    for (let i = 0; i < 520; i++) this.free.n.push(make(false));
    for (let i = 0; i < 220; i++) this.free.a.push(make(true));
    this.lights = [];
    for (let i = 0; i < 3; i++) { const l = new THREE.PointLight(0xffb060, 0, 9, 1.6); l.position.set(0, -50, 0); scene.add(l); this.lights.push({ l, life: 0, max: 1, peak: 0 }); }
    this.projectiles = [];
    this.decals = [];
    this.decalTex = { ground: [11, 12, 13].map((s) => tex(paintScorch(s, 'ground'))), sea: [21, 22].map((s) => tex(paintScorch(s, 'sea'))) };
    this.decalGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.shellGeo = new THREE.SphereGeometry(0.075, 10, 8).scale(2.4, 1, 1);
    this.shellMat = new THREE.MeshStandardMaterial({ color: 0x2a2622, emissive: 0xff8a30, emissiveIntensity: 2.2, roughness: 0.5 });
    this.tracerMat = new THREE.MeshBasicMaterial({ color: 0xffe08a });
    this.torpMat = new THREE.MeshStandardMaterial({ color: 0x30343a, roughness: 0.4, metalness: 0.6 });
    this.ringGeo = new THREE.RingGeometry(0.95, 1, 64).rotateX(-Math.PI / 2);
    this.rings = [];
    this.shake = 0;
    this.time = 0;
  }

  spawn(o) {
    const pool = o.additive ? this.free.a : this.free.n;
    const s = pool.pop();
    if (!s) return;
    if (!o.additive) s.material.map = this.puffTex[(Math.random() * 3) | 0];
    s.visible = true;
    s.position.copy(o.pos);
    s.material.rotation = Math.random() * 6.28;
    this.parts.push({
      s, additive: !!o.additive, age: -(o.delay || 0), life: o.life,
      vel: o.vel ? o.vel.clone() : new THREE.Vector3(), gravity: o.gravity || 0, drag: o.drag ?? 1.2,
      s0: o.size0, s1: o.size1 ?? o.size0, c0: C(o.color0), c1: C(o.color1 ?? o.color0), alpha: o.alpha ?? 1, spin: rnd(0.6),
      fadeIn: o.fadeIn ?? 0.08, floor: o.floor ?? -1,
    });
    s.material.opacity = 0;
  }

  light(pos, color, peak, life) {
    const slot = this.lights.reduce((a, b) => (a.life < b.life ? a : b));
    slot.l.color.set(color); slot.l.position.copy(pos); slot.life = slot.max = life; slot.peak = peak;
  }

  muzzle(pos, dir, scale = 1) {
    const p = pos.clone();
    this.spawn({ pos: p, additive: true, life: 0.14, size0: 0.9 * scale, size1: 1.9 * scale, color0: 0xfff0c0, color1: 0xff8a30, alpha: 1 });
    this.spawn({ pos: p.clone().addScaledVector(dir, 0.3 * scale), additive: true, life: 0.1, size0: 0.6 * scale, size1: 1.2 * scale, color0: 0xffffff, color1: 0xffc060, alpha: 1 });
    for (let i = 0; i < 9; i++) {
      this.spawn({ pos: p, vel: dir.clone().multiplyScalar(rnd(0.8, 2.6) * scale).add(new THREE.Vector3(rnd(0.3), rnd(0.1, 0.6), rnd(0.3))), life: rnd(0.9, 1.7), size0: 0.2 * scale, size1: 1.0 * scale, color0: 0xe2dccc, color1: 0x8a857c, alpha: 0.55, drag: 2.6 });
    }
    this.light(p, 0xffc070, 9 * scale, 0.16);
  }

  ring(pos, r0, r1, life, color = 0xfff2d8, opacity = 0.7) {
    const m = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.position.set(pos.x, 0.03, pos.z); m.renderOrder = 4;
    this.scene.add(m);
    this.rings.push({ m, r0, r1, life, age: 0, opacity });
  }

  explosion(pos, scale = 1) {
    const p = pos.clone(); p.y = Math.max(p.y, 0.1);
    this.spawn({ pos: p, additive: true, life: 0.2, size0: 1.2 * scale, size1: 4.6 * scale, color0: 0xffffff, color1: 0xffa040, alpha: 1 });
    this.ring(p, 0.2 * scale, 2.6 * scale, 0.34, 0xffe2b0, 0.55);
    for (let i = 0; i < 12; i++) {
      this.spawn({ pos: p.clone().add(new THREE.Vector3(rnd(0.25), rnd(0, 0.2), rnd(0.25)).multiplyScalar(scale)), additive: true, delay: i * 0.012, vel: new THREE.Vector3(rnd(1.6), rnd(0.6, 2.6), rnd(1.6)).multiplyScalar(scale), life: rnd(0.4, 0.75), size0: 0.6 * scale, size1: 1.7 * scale, color0: 0xffd070, color1: 0xb82a08, alpha: 0.95, drag: 3 });
    }
    for (let i = 0; i < 20; i++) {
      this.spawn({ pos: p.clone().add(new THREE.Vector3(rnd(0.3), rnd(0, 0.3), rnd(0.3)).multiplyScalar(scale)), delay: 0.05 + i * 0.022, vel: new THREE.Vector3(rnd(1.1) + 0.25, rnd(0.7, 2.4), rnd(1.1)).multiplyScalar(scale), life: rnd(2.0, 3.8), size0: 0.35 * scale, size1: rnd(1.2, 2.5) * scale, color0: i % 3 ? 0x4a2c16 : 0x8a4a1c, color1: 0x77726c, alpha: rnd(0.5, 0.8), drag: 1.5, gravity: 0.1, fadeIn: 0.25 });
    }
    for (let i = 0; i < 16; i++) {
      this.spawn({ pos: p, vel: new THREE.Vector3(rnd(3.6), rnd(2, 5.5), rnd(3.6)).multiplyScalar(scale), life: rnd(0.6, 1.1), size0: 0.12, size1: 0.04, color0: 0xffd070, color1: 0x7a2a10, additive: true, gravity: -8, drag: 0.4, floor: 0.03 });
    }
    for (let i = 0; i < 8; i++) {
      this.spawn({ pos: p, vel: new THREE.Vector3(rnd(2.4), rnd(1.5, 3.6), rnd(2.4)).multiplyScalar(scale), life: rnd(0.9, 1.5), size0: 0.1, size1: 0.07, color0: 0x1a1612, color1: 0x1a1612, alpha: 0.95, gravity: -9, drag: 0.3, floor: 0.03 });
    }
    this.light(p.clone().setY(p.y + 0.6), 0xff9a40, 26 * scale, 0.5);
    this.shake = Math.max(this.shake, 0.11 * scale);
  }

  // The campaign's shell or bomb: as bright, but over sooner. What smoke there is is thin and pale and goes off up the map,
  // away from the player, so that the pieces it fell among can still be read.
  blast(pos, scale = 1) {
    const p = pos.clone(); p.y = Math.max(p.y, 0.1);
    this.spawn({ pos: p, additive: true, life: 0.16, size0: 1.0 * scale, size1: 3.2 * scale, color0: 0xffffff, color1: 0xffa040, alpha: 1 });
    this.ring(p, 0.2 * scale, 2.0 * scale, 0.3, 0xffe2b0, 0.5);
    for (let i = 0; i < 9; i++) this.spawn({ pos: p.clone().add(new THREE.Vector3(rnd(0.25), rnd(0, 0.2), rnd(0.25)).multiplyScalar(scale)), additive: true, delay: i * 0.01, vel: new THREE.Vector3(rnd(1.5), rnd(0.6, 2.2), rnd(1.2) - 0.4).multiplyScalar(scale), life: rnd(0.22, 0.42), size0: 0.5 * scale, size1: 1.2 * scale, color0: 0xffd070, color1: 0xb82a08, alpha: 0.9, drag: 3 });
    for (let i = 0; i < 6; i++) this.spawn({ pos: p.clone().add(new THREE.Vector3(rnd(0.3), 0.1, -0.2 * scale)), delay: 0.04 + i * 0.03, vel: new THREE.Vector3(rnd(0.5), rnd(0.5, 1.1), rnd(-2.2, -1.1)).multiplyScalar(scale), life: rnd(0.6, 1.05), size0: 0.3 * scale, size1: rnd(0.8, 1.3) * scale, color0: 0x7a6a56, color1: 0xb2aa9c, alpha: rnd(0.2, 0.32), drag: 1.3, fadeIn: 0.1 });
    for (let i = 0; i < 12; i++) this.spawn({ pos: p, vel: new THREE.Vector3(rnd(3.2), rnd(1.6, 4.4), rnd(3.2)).multiplyScalar(scale), life: rnd(0.4, 0.8), size0: 0.11, size1: 0.04, color0: 0xffd070, color1: 0x7a2a10, additive: true, gravity: -8, drag: 0.4, floor: 0.03 });
    this.light(p.clone().setY(p.y + 0.6), 0xff9a40, 18 * scale, 0.35);
    this.shake = Math.max(this.shake, 0.09 * scale);
  }

  splash(pos, scale = 1) {
    const p = pos.clone(); p.y = 0.05;
    this.ring(p, 0.2 * scale, 2.0 * scale, 0.9, 0xeaf6f4, 0.4);
    this.ring(p, 0.1 * scale, 1.3 * scale, 1.3, 0xeaf6f4, 0.35);
    for (let i = 0; i < 26; i++) {
      this.spawn({ pos: p.clone().add(new THREE.Vector3(rnd(0.2), 0, rnd(0.2))), delay: i * 0.012, vel: new THREE.Vector3(rnd(0.45), rnd(4, 9), rnd(0.45)).multiplyScalar(scale), life: rnd(0.9, 1.5), size0: 0.3 * scale, size1: 0.95 * scale, color0: 0xffffff, color1: 0xcfdcdc, alpha: 0.9, gravity: -6.5, drag: 0.8, floor: 0.03 });
    }
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * 6.28;
      this.spawn({ pos: p, vel: new THREE.Vector3(Math.cos(a) * 2.2, 0.08, Math.sin(a) * 2.2).multiplyScalar(scale), life: rnd(1.0, 1.7), size0: 0.3, size1: 1.1 * scale, color0: 0xf4f8f6, color1: 0xbfd0d0, alpha: 0.65, drag: 2.2 });
    }
    this.shake = Math.max(this.shake, 0.07 * scale);
  }

  flak(pos) {
    this.spawn({ pos, additive: true, life: 0.12, size0: 0.5, size1: 1.6, color0: 0xffffff, color1: 0xffa040 });
    for (let i = 0; i < 8; i++) this.spawn({ pos: pos.clone().add(new THREE.Vector3(rnd(0.15), rnd(0.15), rnd(0.15))), vel: new THREE.Vector3(rnd(0.7), rnd(0.5), rnd(0.7)), life: rnd(1.6, 2.8), size0: 0.4, size1: rnd(1.0, 1.5), color0: 0x15130f, color1: 0x4c4944, alpha: 0.85, drag: 2.5 });
    this.light(pos, 0xffc080, 7, 0.14);
  }

  smoke(pos, o = {}) {
    this.spawn({ pos, vel: new THREE.Vector3(rnd(0.12) + (o.wind || 0), rnd(0.25, 0.6), rnd(0.12)), life: rnd(o.life || 1.2, (o.life || 1.2) * 1.7), size0: o.size0 ?? 0.12, size1: o.size1 ?? 0.6, color0: o.color0 ?? 0x1c1916, color1: o.color1 ?? 0x6c6862, alpha: o.alpha ?? 0.55, drag: 0.8 });
  }
  ember(pos) {
    this.spawn({ pos, additive: true, vel: new THREE.Vector3(rnd(0.2), rnd(0.3, 0.9), rnd(0.2)), life: rnd(0.3, 0.6), size0: 0.3, size1: 0.12, color0: 0xffb040, color1: 0xb02a08, alpha: 0.8 });
  }

  decal(pos, kind, size = 1.5) {
    const set = this.decalTex[kind === 'sea' ? 'sea' : 'ground'];
    const mat = new THREE.MeshStandardMaterial({ map: set[(Math.random() * set.length) | 0], transparent: true, opacity: 0, depthWrite: false, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const m = new THREE.Mesh(this.decalGeo, mat);
    m.position.set(pos.x, 0.012 + this.decals.length * 0.0004, pos.z); m.rotation.y = Math.random() * 6.28; m.scale.setScalar(size);
    m.receiveShadow = true; m.renderOrder = 1;
    this.scene.add(m);
    this.decals.push({ m, age: 0 });
    if (this.decals.length > 46) { const old = this.decals.shift(); this.scene.remove(old.m); old.m.material.dispose(); }
  }
  clearDecals() { this.decals.forEach((d) => { this.scene.remove(d.m); d.m.material.dispose(); }); this.decals = []; }

  // kind: shell | torpedo | tracer
  projectile({ from, target, duration, arc = 1.5, kind = 'shell', onHit, delay = 0 }) {
    let m;
    if (kind === 'tracer') m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.04, 0.04), this.tracerMat);
    else if (kind === 'torpedo') m = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.26, 4, 8).rotateZ(Math.PI / 2), this.torpMat);
    else m = new THREE.Mesh(this.shellGeo, this.shellMat);
    m.visible = false; m.castShadow = kind !== 'tracer';
    this.scene.add(m);
    this.projectiles.push({ m, from: from.clone(), target, duration, arc, kind, onHit, t: -delay, last: from.clone(), acc: 0 });
  }

  update(dt) {
    this.time += dt;
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.age += dt;
      if (p.age < 0) { p.s.material.opacity = 0; continue; }
      const t = p.age / p.life;
      if (t >= 1) { p.s.visible = false; (p.additive ? this.free.a : this.free.n).push(p.s); this.parts.splice(i, 1); continue; }
      p.vel.y += p.gravity * dt;
      p.vel.multiplyScalar(Math.max(0, 1 - p.drag * dt));
      p.s.position.addScaledVector(p.vel, dt);
      if (p.floor >= 0 && p.s.position.y < p.floor) { p.s.position.y = p.floor; p.vel.set(0, 0, 0); }
      const e = 1 - Math.pow(1 - t, 2.2);
      const sz = p.s0 + (p.s1 - p.s0) * e;
      p.s.scale.set(sz, sz, 1);
      p.s.material.color.copy(p.c0).lerp(p.c1, t);
      const fin = Math.min(1, p.age / p.fadeIn), fout = t > 0.45 ? 1 - (t - 0.45) / 0.55 : 1;
      p.s.material.opacity = p.alpha * fin * fout;
      p.s.material.rotation += p.spin * dt;
    }
    for (const L of this.lights) {
      if (L.life > 0) { L.life -= dt; L.l.intensity = L.peak * Math.max(0, L.life / L.max) ** 2; } else L.l.intensity = 0;
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]; r.age += dt;
      const t = r.age / r.life;
      if (t >= 1) { this.scene.remove(r.m); r.m.material.dispose(); this.rings.splice(i, 1); continue; }
      const e = 1 - Math.pow(1 - t, 3), sc = r.r0 + (r.r1 - r.r0) * e;
      r.m.scale.set(sc, 1, sc); r.m.material.opacity = r.opacity * (1 - t) * (1 - t);
    }
    for (let i = this.decals.length - 1; i >= 0; i--) {
      const d = this.decals[i]; d.age += dt;
      d.m.material.opacity = Math.min(0.92, d.age * 1.6) * Math.min(1, Math.max(0, (60 - d.age) / 15));
      if (d.age > 60) { this.scene.remove(d.m); d.m.material.dispose(); this.decals.splice(i, 1); }
    }
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.t += dt;
      if (p.t < 0) continue;
      const k = Math.min(1, p.t / p.duration);
      const to = p.target();
      const pos = p.from.clone().lerp(to, k);
      if (p.kind === 'shell') pos.y += Math.sin(k * Math.PI) * p.arc;
      if (p.kind === 'torpedo') pos.y = 0.045;
      p.m.visible = true;
      p.m.position.copy(pos);
      const dir = pos.clone().sub(p.last);
      if (dir.lengthSq() > 1e-8) { dir.normalize(); p.m.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir); }
      p.acc += dt;
      if (p.kind === 'shell' && p.acc > 0.02) { p.acc = 0; this.spawn({ pos, life: 0.7, size0: 0.12, size1: 0.5, color0: 0xe0d8c8, color1: 0x8c877e, alpha: 0.5, drag: 2 }); this.spawn({ pos, additive: true, life: 0.08, size0: 0.5, size1: 0.3, color0: 0xffc060, color1: 0xff7020, alpha: 0.9 }); }
      if (p.kind === 'torpedo' && p.acc > 0.03) { p.acc = 0; this.spawn({ pos: pos.clone().setY(0.03), vel: new THREE.Vector3(rnd(0.1), 0, rnd(0.1)), life: 1.5, size0: 0.16, size1: 0.6, color0: 0xffffff, color1: 0xd6e2e0, alpha: 0.75, drag: 2 }); }
      p.last.copy(pos);
      if (k >= 1) { this.scene.remove(p.m); if (p.kind !== 'shell') p.m.geometry.dispose(); this.projectiles.splice(i, 1); p.onHit && p.onHit(to); }
    }
    this.shake *= Math.max(0, 1 - 7 * dt);
  }
}
