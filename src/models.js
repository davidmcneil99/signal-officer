// Procedural models: telegraph key, miniatures and desk props.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const std = (o) => new THREE.MeshStandardMaterial(o);
export const MAT = {
  brass: std({ color: 0xb48a3c, metalness: 1, roughness: 0.3 }),
  brassDull: std({ color: 0x8f6f34, metalness: 1, roughness: 0.5 }),
  nickel: std({ color: 0xa9a59b, metalness: 1, roughness: 0.46, envMapIntensity: 0.55 }),
  steel: std({ color: 0x6d6f70, metalness: 0.9, roughness: 0.45 }),
  bakelite: std({ color: 0x0b0a09, metalness: 0, roughness: 0.28 }),
  walnut: std({ color: 0x3d2212, roughness: 0.5 }),
  mahogany: std({ color: 0x7a3418, roughness: 0.32 }),
  glass: std({ color: 0xcfe0e0, roughness: 0.04, metalness: 0.2, transparent: true, opacity: 0.28 }),
  rubber: std({ color: 0x141312, roughness: 0.9 }),
  enemyHull: std({ color: 0x3f4643, roughness: 0.62, metalness: 0.2 }),
  enemyDark: std({ color: 0x25292a, roughness: 0.8 }),
  enemyDeck: std({ color: 0x6a5642, roughness: 0.85 }),
  enemyMark: std({ color: 0xa3261c, roughness: 0.6 }),
  ownHull: std({ color: 0x8793a0, roughness: 0.6, metalness: 0.15 }),
  ownDeck: std({ color: 0xb69a6c, roughness: 0.85 }),
  ownGreen: std({ color: 0x5c6636, roughness: 0.7, metalness: 0.1 }),
  ownBlue: std({ color: 0x25477f, roughness: 0.55 }),
  pine: std({ color: 0xc9a66e, roughness: 0.7 }),
  cream: std({ color: 0xe6dcc0, roughness: 0.8 }),
  roof: std({ color: 0x8c3b2a, roughness: 0.8 }),
  white: std({ color: 0xece6d6, roughness: 0.5 }),
  burnt: std({ color: 0x15120f, roughness: 1 }),
};

function mesh(geo, mat, x = 0, y = 0, z = 0, parent) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  if (parent) parent.add(m);
  return m;
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const rbox = (w, h, d, r = 0.02) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
const cyl = (rt, rb, h, seg = 24) => new THREE.CylinderGeometry(rt, rb, h, seg);
const cylX = (rt, rb, h, seg = 16) => cyl(rt, rb, h, seg).rotateZ(-Math.PI / 2); // axis along +X, rt at +X
const cylZ = (rt, rb, h, seg = 16) => cyl(rt, rb, h, seg).rotateX(Math.PI / 2);

function knurled(r, h, mat, x, y, z, parent) {
  const g = new THREE.Group(); g.position.set(x, y, z);
  const m = mesh(cyl(r, r, h, 20), mat.clone(), 0, 0, 0, g);
  m.material.flatShading = true;
  mesh(cyl(r * 0.82, r * 0.82, h * 1.25, 20), mat, 0, 0, 0, g);
  if (parent) parent.add(g);
  return g;
}

// ------------------------------------------------------------------ telegraph key
export function buildKey() {
  const g = new THREE.Group();
  mesh(rbox(2.2, 0.18, 3.7, 0.05), MAT.walnut, 0, 0.09, 0, g);
  mesh(rbox(1.74, 0.1, 3.1, 0.04), MAT.mahogany, 0, 0.23, 0, g);
  mesh(rbox(0.7, 0.014, 1.5, 0.006), MAT.brassDull, 0, 0.285, 0.1, g);
  [[-0.72, -1.38], [0.72, -1.38], [-0.72, 1.38], [0.72, 1.38]].forEach(([x, z]) => {
    mesh(cyl(0.06, 0.06, 0.04, 14), MAT.brass, x, 0.29, z, g);
    mesh(box(0.09, 0.012, 0.014), MAT.bakelite, x, 0.312, z, g).rotation.y = x * z;
  });
  // felt feet hint + four plinth screws
  [[-0.98, -1.7], [0.98, -1.7], [-0.98, 1.7], [0.98, 1.7]].forEach(([x, z]) => mesh(cyl(0.045, 0.045, 0.03, 12), MAT.brassDull, x, 0.185, z, g));

  const PZ = -0.3, PY = 0.74;
  // trunnion frame
  [-1, 1].forEach((s) => {
    mesh(rbox(0.16, 0.5, 0.34, 0.03), MAT.nickel, s * 0.42, 0.52, PZ, g);
    mesh(cylX(0.05, 0.05, 0.3), MAT.brass, s * 0.55, PY, PZ, g);
    const k = knurled(0.115, 0.07, MAT.brass, s * 0.7, PY, PZ, g); k.rotation.z = Math.PI / 2;
    const k2 = knurled(0.085, 0.05, MAT.nickel, s * 0.62, PY, PZ, g); k2.rotation.z = Math.PI / 2;
  });
  mesh(rbox(1.0, 0.07, 0.36, 0.02), MAT.nickel, 0, 0.3, PZ, g);

  // lever (rotates about X through the trunnion)
  const lever = new THREE.Group(); lever.position.set(0, PY, PZ); g.add(lever);
  mesh(cylX(0.065, 0.065, 0.7), MAT.nickel, 0, 0, 0, lever);
  const arm = new THREE.Shape();
  // plan view of the arm, x = across, y = along (front positive)
  arm.moveTo(-0.11, -0.95); arm.lineTo(0.11, -0.95); arm.lineTo(0.13, -0.2); arm.lineTo(0.17, 0); arm.lineTo(0.13, 0.2);
  arm.lineTo(0.085, 1.52); arm.absarc(0, 1.52, 0.085, 0, Math.PI, false); arm.lineTo(-0.13, 0.2); arm.lineTo(-0.17, 0); arm.lineTo(-0.13, -0.2); arm.closePath();
  const armGeo = new THREE.ExtrudeGeometry(arm, { depth: 0.085, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2 });
  armGeo.rotateX(Math.PI / 2); // y(along) -> z, depth -> -y
  mesh(armGeo, MAT.nickel, 0, 0.045, 0, lever);
  // knob
  mesh(cyl(0.05, 0.05, 0.26, 12), MAT.brass, 0, 0.15, 1.52, lever);
  mesh(cyl(0.47, 0.47, 0.05, 40), MAT.bakelite, 0, 0.2, 1.52, lever);
  mesh(cyl(0.43, 0.47, 0.02, 40), MAT.bakelite, 0, 0.235, 1.52, lever);
  const knob = mesh(new THREE.LatheGeometry([[0, 0.24], [0.2, 0.235], [0.27, 0.2], [0.3, 0.13], [0.285, 0.05], [0.22, 0.0], [0.16, -0.02]].map(([x, y]) => new THREE.Vector2(x, y)).reverse(), 36), MAT.bakelite, 0, 0.26, 1.52, lever);
  knob.material = MAT.bakelite;
  // contact stud under the arm, adjusting screws through it
  mesh(cyl(0.05, 0.04, 0.16, 12), MAT.brass, 0, -0.1, 0.78, lever);
  knurled(0.1, 0.05, MAT.brass, 0, 0.08, 0.78, lever);
  mesh(cyl(0.04, 0.04, 0.44, 12), MAT.brass, 0, 0.08, -0.8, lever);
  knurled(0.13, 0.07, MAT.brass, 0, 0.3, -0.8, lever);
  knurled(0.1, 0.045, MAT.nickel, 0, 0.1, -0.8, lever);
  mesh(cyl(0.035, 0.035, 0.3, 12), MAT.brass, 0, 0.1, -0.42, lever);
  knurled(0.1, 0.06, MAT.brass, 0, 0.24, -0.42, lever);

  // fixed contact, back stop, spring
  mesh(cyl(0.1, 0.12, 0.2, 18), MAT.brass, 0, 0.37, PZ + 0.78, g);
  mesh(cyl(0.045, 0.045, 0.05, 12), MAT.nickel, 0, 0.49, PZ + 0.78, g);
  mesh(cyl(0.09, 0.11, 0.16, 18), MAT.brass, 0, 0.35, PZ - 0.8, g);
  const pts = [];
  for (let i = 0; i <= 90; i++) { const t = i / 90, a = t * Math.PI * 2 * 6; pts.push(new THREE.Vector3(Math.cos(a) * 0.06, t * 0.34, Math.sin(a) * 0.06)); }
  const spring = mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 120, 0.013, 6), MAT.steel, 0, 0.3, PZ - 0.42, g);

  // terminals and shorting bar
  const terminals = [];
  [-0.56, 0.56].forEach((x) => {
    mesh(cyl(0.085, 0.1, 0.1, 16), MAT.brass, x, 0.33, -1.22, g);
    mesh(cyl(0.035, 0.035, 0.36, 10), MAT.brass, x, 0.46, -1.22, g);
    knurled(0.115, 0.07, MAT.brass, x, 0.44, -1.22, g);
    knurled(0.1, 0.06, MAT.brass, x, 0.56, -1.22, g);
    terminals.push(new THREE.Vector3(x, 0.39, -1.22));
  });
  const bar = mesh(rbox(0.09, 0.03, 0.82, 0.012), MAT.brass, 0.56, 0.31, -0.2, g);
  bar.rotation.y = 0.2;
  mesh(cyl(0.05, 0.05, 0.05, 12), MAT.brass, 0.64, 0.33, 0.2, g);
  mesh(cyl(0.055, 0.045, 0.16, 14), MAT.bakelite, 0.47, 0.4, -0.58, g);
  return { group: g, lever, spring, terminals };
}

export function wire(points, color = 0x4a1c14, r = 0.035) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.5);
  const m = mesh(new THREE.TubeGeometry(curve, 80, r, 8), std({ color, roughness: 0.95 }));
  return m;
}

// ------------------------------------------------------------------ miniatures (forward = +X)
export function buildTank(own = false) {
  const g = new THREE.Group();
  const hull = own ? MAT.ownGreen : MAT.enemyHull, dark = MAT.enemyDark;
  [-1, 1].forEach((s) => {
    const t = mesh(rbox(0.82, 0.15, 0.12, 0.06), dark, 0, 0.085, s * 0.2, g);
    for (let i = 0; i < 5; i++) mesh(cylZ(0.05, 0.05, 0.125, 10), MAT.steel, -0.3 + i * 0.15, 0.065, s * 0.2, g);
    mesh(box(0.84, 0.02, 0.15), hull, 0, 0.165, s * 0.2, g);
    t.scale.y = 1;
  });
  mesh(rbox(0.7, 0.13, 0.3, 0.025), hull, 0, 0.17, 0, g);
  const gl = mesh(box(0.16, 0.1, 0.29), hull, 0.33, 0.165, 0, g); gl.rotation.z = -0.5;
  mesh(box(0.2, 0.03, 0.24), dark, -0.24, 0.24, 0, g);
  for (let i = 0; i < 3; i++) mesh(box(0.02, 0.012, 0.2), hull, -0.3 + i * 0.06, 0.26, 0, g);
  const turret = new THREE.Group(); turret.position.set(0.04, 0.235, 0); g.add(turret);
  const tb = mesh(cyl(0.14, 0.16, 0.1, 10), hull, 0, 0.05, 0, turret); tb.scale.z = 0.9;
  mesh(box(0.1, 0.07, 0.14), hull, 0.14, 0.05, 0, turret);
  mesh(cylX(0.02, 0.026, 0.46, 10), dark, 0.4, 0.055, 0, turret);
  mesh(cylX(0.032, 0.032, 0.06, 10), dark, 0.62, 0.055, 0, turret);
  mesh(cyl(0.05, 0.055, 0.035, 10), dark, -0.04, 0.115, 0.04, turret);
  mesh(box(0.2, 0.012, 0.05), own ? MAT.white : MAT.enemyMark, -0.02, 0.102, -0.06, turret);
  mesh(cylX(0.012, 0.012, 0.2, 6), dark, -0.36, 0.2, 0.1, g);
  g.userData.turret = turret;
  return g;
}

export function buildShip(own = false, big = false) {
  const g = new THREE.Group();
  const hullM = own ? MAT.ownHull : MAT.enemyHull, deckM = own ? MAT.ownDeck : MAT.enemyDeck, dark = MAT.enemyDark;
  const L = 0.82, B = 0.125;
  const s = new THREE.Shape();
  s.moveTo(-L, -B * 0.55); s.quadraticCurveTo(-L * 0.6, -B, 0, -B); s.quadraticCurveTo(L * 0.62, -B * 0.96, L, 0);
  s.quadraticCurveTo(L * 0.62, B * 0.96, 0, B); s.quadraticCurveTo(-L * 0.6, B, -L, B * 0.55); s.quadraticCurveTo(-L * 1.04, 0, -L, -B * 0.55);
  const hull = new THREE.ExtrudeGeometry(s, { depth: 0.1, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2, curveSegments: 20 });
  hull.rotateX(-Math.PI / 2);
  mesh(hull, hullM, 0, 0.012, 0, g);
  const deck = new THREE.ShapeGeometry(s, 20); deck.rotateX(-Math.PI / 2);
  const dk = mesh(deck, deckM, 0, 0.127, 0, g); dk.scale.set(0.95, 1, 0.86); dk.castShadow = false;
  // red boot-topping stripe for the enemy
  const st = mesh(hull, own ? MAT.ownBlue : MAT.enemyMark, 0, 0.004, 0, g); st.scale.set(1.012, 0.28, 1.05);
  mesh(rbox(0.4, 0.085, 0.15, 0.02), hullM, 0.04, 0.17, 0, g);
  mesh(rbox(0.13, 0.1, 0.14, 0.02), hullM, 0.2, 0.25, 0, g);
  mesh(box(0.15, 0.012, 0.19), dark, 0.2, 0.305, 0, g);
  [0.03, -0.11].forEach((x) => { const f = mesh(cyl(0.04, 0.047, 0.2, 14), hullM, x, 0.3, 0, g); f.rotation.z = 0.14; f.scale.z = 0.8; const cap = mesh(cyl(0.042, 0.042, 0.03, 14), dark, x - 0.014, 0.4, 0, g); cap.scale.z = 0.8; });
  mesh(cyl(0.008, 0.012, 0.36, 6), dark, 0.27, 0.42, 0, g);
  mesh(cylZ(0.006, 0.006, 0.16, 5), dark, 0.27, 0.5, 0, g);
  mesh(cyl(0.007, 0.01, 0.26, 6), dark, -0.26, 0.3, 0, g);
  const turrets = [];
  [[0.5, 0.127, 0], [0.37, 0.165, 0], [-0.48, 0.127, Math.PI], ...(big ? [[-0.35, 0.165, Math.PI]] : [])].forEach(([x, y, a]) => {
    const t = new THREE.Group(); t.position.set(x, y, 0); t.rotation.y = a; g.add(t);
    if (y > 0.13) mesh(cyl(0.05, 0.05, 0.04, 12), hullM, 0, -0.02, 0, t);
    mesh(rbox(0.1, 0.045, 0.09, 0.015), hullM, 0, 0.024, 0, t);
    [-0.02, 0.02].forEach((z) => mesh(cylX(0.008, 0.01, 0.14, 6), dark, 0.11, 0.03, z, t));
    turrets.push(t);
  });
  [[-0.14, 0.085], [-0.14, -0.085]].forEach(([x, z]) => mesh(rbox(0.16, 0.03, 0.04, 0.012), MAT.cream, x, 0.2, z, g));
  g.userData.turrets = turrets;
  if (big) g.scale.setScalar(1.25);
  return g;
}

export function buildPlane(bomber = false) {
  const g = new THREE.Group();
  const body = MAT.enemyHull, dark = MAT.enemyDark;
  const inner = new THREE.Group(); g.add(inner);
  const fus = mesh(cylX(0.058, 0.02, 0.8, 14), body, -0.02, 0, 0, inner); fus.scale.y = 1.05;
  mesh(cylX(0.03, 0.06, 0.09, 14), dark, 0.425, 0, 0, inner);
  const wing = (span, chord, x, y, mat, taper = 0.55) => {
    const s = new THREE.Shape();
    s.moveTo(chord * 0.5, 0); s.quadraticCurveTo(chord * 0.5, span * 0.6, chord * 0.5 * taper, span); s.quadraticCurveTo(0, span * 1.04, -chord * 0.5 * taper, span);
    s.quadraticCurveTo(-chord * 0.42, span * 0.5, -chord * 0.5, 0);
    s.quadraticCurveTo(-chord * 0.42, -span * 0.5, -chord * 0.5 * taper, -span); s.quadraticCurveTo(0, -span * 1.04, chord * 0.5 * taper, -span); s.quadraticCurveTo(chord * 0.5, -span * 0.6, chord * 0.5, 0);
    const geo = new THREE.ExtrudeGeometry(s, { depth: 0.016, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 1, curveSegments: 14 });
    geo.rotateX(-Math.PI / 2);
    return mesh(geo, mat, x, y, 0, inner);
  };
  wing(bomber ? 0.68 : 0.54, bomber ? 0.26 : 0.22, 0.1, -0.03, body);
  wing(0.2, 0.12, -0.36, 0.0, body, 0.6);
  const fin = mesh(box(0.14, 0.12, 0.014), MAT.enemyMark, -0.37, 0.07, 0, inner); fin.rotation.z = -0.25;
  const can = mesh(new THREE.SphereGeometry(0.05, 12, 8), std({ color: 0x1b2a30, roughness: 0.15, metalness: 0.3 }), 0.12, 0.05, 0, inner); can.scale.set(1.9, 0.7, 0.7);
  // wing bands
  [-1, 1].forEach((sd) => mesh(box(0.1, 0.006, 0.07), MAT.enemyMark, 0.1, -0.006, sd * (bomber ? 0.56 : 0.44), inner));
  const props = [];
  const prop = (x, y, z) => {
    const p = new THREE.Group(); p.position.set(x, y, z); inner.add(p);
    mesh(cylX(0.004, 0.026, 0.06, 10), MAT.enemyMark, 0.02, 0, 0, p);
    const disc = mesh(new THREE.CircleGeometry(0.15, 24).rotateY(Math.PI / 2), std({ color: 0x22201c, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false }), 0, 0, 0, p);
    disc.castShadow = false;
    const blade = mesh(box(0.008, 0.3, 0.03), dark, 0, 0, 0, p);
    props.push(blade);
    return p;
  };
  if (bomber) {
    [-1, 1].forEach((sd) => { mesh(cylX(0.045, 0.03, 0.26, 12), body, 0.16, -0.03, sd * 0.24, inner); prop(0.3, -0.03, sd * 0.24); });
    mesh(new THREE.SphereGeometry(0.058, 12, 8), std({ color: 0x1b2a30, roughness: 0.15 }), 0.39, 0, 0, inner);
  } else prop(0.47, 0, 0);
  g.userData.props = props; g.userData.inner = inner;
  g.scale.setScalar(bomber ? 1.25 : 1.1);
  return g;
}

// own pieces sit on a blue-rimmed wooden base, like a staff officer's counter
function counterBase(r = 0.5) {
  const g = new THREE.Group();
  mesh(cyl(r, r * 1.04, 0.07, 40), MAT.ownBlue, 0, 0.035, 0, g);
  mesh(cyl(r * 0.86, r * 0.86, 0.02, 40), MAT.pine, 0, 0.075, 0, g).castShadow = false;
  return g;
}
export function buildFieldGun() {
  const g = counterBase(0.52);
  const t = new THREE.Group(); t.position.y = 0.085; g.add(t);
  [-1, 1].forEach((s) => {
    mesh(cylZ(0.11, 0.11, 0.035, 18), MAT.enemyDark, 0, 0.11, s * 0.15, t);
    mesh(cylZ(0.035, 0.035, 0.05, 10), MAT.brassDull, 0, 0.11, s * 0.15, t);
    const leg = mesh(box(0.42, 0.03, 0.035), MAT.ownGreen, -0.2, 0.05, s * 0.08, t); leg.rotation.y = s * 0.2; leg.rotation.z = 0.2;
  });
  mesh(box(0.03, 0.2, 0.3), MAT.ownGreen, 0.06, 0.17, 0, t);
  const b = new THREE.Group(); b.position.set(0.02, 0.15, 0); b.rotation.z = 0.36; t.add(b);
  mesh(cylX(0.022, 0.03, 0.5, 10), MAT.ownGreen, 0.2, 0, 0, b);
  mesh(cylX(0.036, 0.036, 0.16, 10), MAT.ownGreen, 0, 0, 0, b);
  g.userData.turret = t; g.userData.muzzle = new THREE.Vector3(0.46, 0.17, 0); g.userData.barrel = b;
  return g;
}
export function buildAAGun() {
  const g = counterBase(0.46);
  const t = new THREE.Group(); t.position.y = 0.085; g.add(t);
  mesh(cyl(0.16, 0.2, 0.05, 16), MAT.ownGreen, 0, 0.025, 0, t);
  mesh(cyl(0.05, 0.07, 0.14, 12), MAT.ownGreen, 0, 0.11, 0, t);
  const b = new THREE.Group(); b.position.set(0, 0.2, 0); b.rotation.z = 0.95; t.add(b);
  [-0.035, 0.035].forEach((z) => mesh(cylX(0.012, 0.016, 0.42, 8), MAT.enemyDark, 0.2, 0, z, b));
  mesh(box(0.14, 0.07, 0.12), MAT.ownGreen, 0, 0, 0, b);
  mesh(box(0.02, 0.16, 0.2), MAT.ownGreen, 0.07, 0.03, 0, b);
  g.userData.turret = t; g.userData.muzzle = new THREE.Vector3(0.24, 0.34, 0); g.userData.barrel = b;
  return g;
}

export function buildHQ() {
  const g = new THREE.Group();
  const blocks = [[-0.16, 0.1, 0.24, 0.16, 0.2, 0.2], [0.12, -0.08, 0.2, 0.22, 0.16, 0.5], [0.0, 0.2, 0.3, 0.12, 0.16, -0.3], [-0.2, -0.16, 0.16, 0.12, 0.16, 1.0]];
  blocks.forEach(([x, z, w, h, d, ry]) => {
    const b = mesh(box(w, h, d), MAT.cream, x, h / 2, z, g); b.rotation.y = ry;
    const rf = mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.74, 0.09, 4).rotateY(Math.PI / 4), MAT.roof, x, h + 0.045, z, g); rf.rotation.y = ry; rf.scale.set(w / Math.max(w, d), 1, d / Math.max(w, d));
  });
  // flag pin
  mesh(cyl(0.012, 0.012, 1.15, 8), MAT.brass, 0.3, 0.575, 0.22, g);
  mesh(new THREE.SphereGeometry(0.04, 12, 10), MAT.brass, 0.3, 1.16, 0.22, g);
  const flagGeo = new THREE.PlaneGeometry(0.56, 0.3, 12, 2); flagGeo.translate(0.28, 0, 0);
  const flag = mesh(flagGeo, std({ color: 0x23468c, roughness: 0.8, side: THREE.DoubleSide }), 0.3, 0.98, 0.22, g);
  flag.rotation.x = -0.5;
  const bar = mesh(new THREE.PlaneGeometry(0.56, 0.07, 12, 1).translate(0.28, 0, 0.004), std({ color: 0xe9e2cc, roughness: 0.8, side: THREE.DoubleSide }), 0, 0, 0, flag);
  bar.castShadow = false;
  g.userData.flag = flag; g.userData.flagBar = bar;
  return g;
}

// ------------------------------------------------------------------ desk props
export function buildLamp() {
  const g = new THREE.Group();
  mesh(cyl(0.95, 1.05, 0.12, 48), MAT.brass, 0, 0.06, 0, g);
  mesh(cyl(0.6, 0.9, 0.1, 48), MAT.brass, 0, 0.17, 0, g);
  mesh(cyl(0.07, 0.09, 2.6, 16), MAT.brass, 0, 1.4, -0.3, g);
  const shade = new THREE.Group(); shade.position.set(0, 2.75, 0.35); g.add(shade);
  const glass = std({ color: 0x0f6a43, roughness: 0.16, metalness: 0.0, emissive: 0x0b4a2c, emissiveIntensity: 0.55, side: THREE.DoubleSide });
  const half = new THREE.CylinderGeometry(0.62, 0.62, 2.9, 32, 1, true, 0, Math.PI).rotateZ(Math.PI / 2);
  mesh(half, glass, 0, 0, 0, shade);
  [-1, 1].forEach((s) => {
    const cap = mesh(new THREE.CircleGeometry(0.62, 24, 0, Math.PI).rotateY(Math.PI / 2), glass, s * 1.45, 0, 0, shade);
    cap.rotation.x = 0;
    mesh(cylX(0.1, 0.1, 0.12), MAT.brass, s * 1.5, 0.05, 0, shade);
  });
  mesh(cylX(0.035, 0.035, 3.0, 8), MAT.brass, 0, 0.62, 0, shade);
  const bulb = mesh(cylX(0.12, 0.12, 2.2, 12), new THREE.MeshBasicMaterial({ color: 0xfff0c0 }), 0, 0.1, 0, shade);
  bulb.castShadow = false;
  return g;
}

export function buildMug() {
  const g = new THREE.Group();
  const en = std({ color: 0xe7e2d2, roughness: 0.35 });
  const wall = new THREE.LatheGeometry([[0.5, 0], [0.56, 0.04], [0.58, 1.0], [0.6, 1.08], [0.54, 1.08], [0.52, 0.12], [0, 0.1]].map(([x, y]) => new THREE.Vector2(x, y)), 40);
  const m = mesh(wall, en, 0, 0, 0, g); m.material.side = THREE.DoubleSide;
  const tea = mesh(new THREE.CircleGeometry(0.535, 40).rotateX(-Math.PI / 2), std({ color: 0x24140a, roughness: 0.08, metalness: 0.2 }), 0, 0.9, 0, g); tea.castShadow = false;
  const h = mesh(new THREE.TorusGeometry(0.3, 0.07, 10, 24, Math.PI * 1.1), en, 0.6, 0.56, 0, g); h.rotation.z = -Math.PI * 0.55;
  mesh(new THREE.TorusGeometry(0.585, 0.022, 8, 40).rotateX(Math.PI / 2), std({ color: 0x23406f, roughness: 0.4 }), 0, 1.08, 0, g);
  return g;
}

export function buildPencil(colorA = 0xa8261d, colorB = 0x244a8c) {
  const g = new THREE.Group();
  const hexa = (r, h) => cylX(r, r, h, 6);
  mesh(hexa(0.06, 1.1), std({ color: colorA, roughness: 0.4 }), 0.55, 0.06, 0, g);
  mesh(hexa(0.06, 1.1), std({ color: colorB, roughness: 0.4 }), -0.55, 0.06, 0, g);
  mesh(cylX(0.012, 0.06, 0.2, 6), MAT.pine, 1.2, 0.06, 0, g);
  mesh(cylX(0.002, 0.02, 0.07, 6), std({ color: colorA, roughness: 0.5 }), 1.3, 0.06, 0, g);
  mesh(cylX(0.06, 0.012, 0.2, 6), MAT.pine, -1.2, 0.06, 0, g);
  mesh(cylX(0.02, 0.002, 0.07, 6), std({ color: colorB, roughness: 0.5 }), -1.3, 0.06, 0, g);
  return g;
}

export function buildDividers() {
  const g = new THREE.Group();
  [-1, 1].forEach((s) => {
    const leg = new THREE.Group(); leg.rotation.y = s * 0.2; g.add(leg);
    mesh(box(1.5, 0.04, 0.07), MAT.brass, 0.78, 0.05, 0, leg);
    mesh(cylX(0.004, 0.028, 0.5, 8), MAT.steel, 1.76, 0.05, 0, leg);
  });
  mesh(cyl(0.11, 0.11, 0.1, 20), MAT.brass, 0, 0.06, 0, g);
  knurled(0.07, 0.12, MAT.brass, 0, 0.1, 0, g);
  mesh(cylX(0.03, 0.03, 0.3, 10), MAT.brass, -0.2, 0.06, 0, g);
  return g;
}

export function buildWatch(faceTex) {
  const g = new THREE.Group();
  mesh(cyl(0.62, 0.6, 0.12, 48), MAT.brass, 0, 0.06, 0, g);
  const face = mesh(new THREE.CircleGeometry(0.54, 48).rotateX(-Math.PI / 2), std({ map: faceTex, roughness: 0.4 }), 0, 0.125, 0, g); face.castShadow = false;
  mesh(new THREE.TorusGeometry(0.57, 0.035, 10, 48).rotateX(Math.PI / 2), MAT.brass, 0, 0.13, 0, g);
  const hand = (len, w) => { const h = new THREE.Group(); h.position.y = 0.135; mesh(box(w, 0.008, len), MAT.bakelite, 0, 0, -len / 2 + 0.04, h).castShadow = false; g.add(h); return h; };
  g.userData.hour = hand(0.28, 0.035); g.userData.min = hand(0.42, 0.025);
  const sec = new THREE.Group(); sec.position.set(0, 0.136, 0.195); mesh(box(0.008, 0.006, 0.09), MAT.enemyMark, 0, 0, -0.035, sec).castShadow = false; g.add(sec);
  g.userData.sec = sec;
  mesh(cyl(0.07, 0.07, 0.16, 14).rotateX(Math.PI / 2), MAT.brass, 0, 0.06, -0.68, g);
  mesh(new THREE.TorusGeometry(0.13, 0.025, 8, 24).rotateX(Math.PI / 2), MAT.brass, 0, 0.06, -0.86, g);
  // chain
  for (let i = 0; i < 16; i++) {
    const a = i * 0.33;
    const l = mesh(new THREE.TorusGeometry(0.05, 0.014, 6, 12), MAT.brass, 0.18 + i * 0.105 + Math.sin(a) * 0.05, 0.03, -0.98 - Math.sin(i * 0.45) * 0.28 - i * 0.03, g);
    l.rotation.x = Math.PI / 2 + (i % 2 ? 0.5 : -0.5); l.rotation.z = i;
  }
  return g;
}

export function buildMagnifier() {
  const g = new THREE.Group();
  mesh(new THREE.TorusGeometry(0.72, 0.07, 12, 48).rotateX(Math.PI / 2), MAT.brass, 0, 0.1, 0, g);
  const gl = mesh(new THREE.CircleGeometry(0.7, 40).rotateX(-Math.PI / 2), MAT.glass, 0, 0.1, 0, g); gl.castShadow = false;
  mesh(cylX(0.06, 0.07, 0.3, 12), MAT.brass, 0.92, 0.1, 0, g);
  mesh(cylX(0.1, 0.085, 1.3, 16), MAT.walnut, 1.7, 0.1, 0, g);
  mesh(cylX(0.11, 0.11, 0.08, 16), MAT.brass, 2.36, 0.1, 0, g);
  return g;
}

export function buildSpareBlocks() {
  // spare plotting counters waiting to be placed
  const g = new THREE.Group();
  const red = std({ color: 0x9b2a1e, roughness: 0.6 }), blue = MAT.ownBlue;
  [[0, 0, 0, red], [0.5, 0, 0.12, red], [0.2, 0.2, 0.05, red], [-0.55, 0, 0.4, blue], [-0.1, 0, 0.62, blue], [1.0, 0, 0.5, red]].forEach(([x, y, z, m], i) => {
    const b = mesh(rbox(0.42, 0.2, 0.3, 0.03), m, x, 0.1 + y, z, g); b.rotation.y = i * 0.7;
  });
  return g;
}

// An electric bell push of the period, used as the DROP button: walnut block, brass bezel, bakelite plunger.
export function buildDropButton(labelTex) {
  const g = new THREE.Group();
  mesh(rbox(2.0, 0.2, 2.75, 0.06), MAT.walnut, 0, 0.1, 0, g);
  mesh(rbox(1.78, 0.05, 2.5, 0.02), MAT.mahogany, 0, 0.215, 0, g);
  [[-0.82, -1.2], [0.82, -1.2], [-0.82, 1.2], [0.82, 1.2]].forEach(([x, z]) => mesh(cyl(0.05, 0.05, 0.04, 12), MAT.brass, x, 0.25, z, g));
  // bezel
  mesh(cyl(0.74, 0.84, 0.12, 48), MAT.brass, 0, 0.3, -0.38, g);
  mesh(new THREE.TorusGeometry(0.7, 0.06, 12, 48).rotateX(Math.PI / 2), MAT.brass, 0, 0.37, -0.38, g);
  mesh(cyl(0.6, 0.6, 0.06, 40), MAT.bakelite, 0, 0.345, -0.38, g).castShadow = false;
  // plunger
  const capMat = std({ color: 0x6e1712, roughness: 0.3, metalness: 0, emissive: 0xff2a10, emissiveIntensity: 0 });
  const cap = new THREE.Group(); cap.position.set(0, 0.36, -0.38); g.add(cap);
  mesh(cyl(0.5, 0.52, 0.2, 40), capMat, 0, 0.1, 0, cap);
  const dome = mesh(new THREE.SphereGeometry(0.5, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), capMat, 0, 0.2, 0, cap); dome.scale.y = 0.3;
  // engraved plate
  mesh(rbox(1.5, 0.035, 0.5, 0.012), MAT.brassDull, 0, 0.255, 0.86, g);
  const plate = mesh(new THREE.PlaneGeometry(1.44, 0.46).rotateX(-Math.PI / 2), std({ map: labelTex, metalness: 0.75, roughness: 0.38 }), 0, 0.2745, 0.86, g);
  plate.castShadow = false;
  // terminals at the back, as on a bell push
  [-0.5, 0.5].forEach((x) => { mesh(cyl(0.03, 0.03, 0.2, 8), MAT.brass, x, 0.33, -1.14, g); knurled(0.08, 0.05, MAT.brass, x, 0.36, -1.14, g); });
  g.userData.cap = cap; g.userData.capMat = capMat; g.userData.capRest = 0.36;
  return g;
}

// The workspace selector: three small bell pushes in one block, each over its own engraved plate.
export function buildModeSwitch(labelTexs) {
  const g = new THREE.Group();
  mesh(rbox(1.9, 0.2, 3.9, 0.06), MAT.walnut, 0, 0.1, 0, g);
  mesh(rbox(1.7, 0.05, 3.7, 0.02), MAT.mahogany, 0, 0.215, 0, g);
  const caps = [], capMats = [];
  labelTexs.forEach((tex, i) => {
    const z = (i - 1) * 1.22;
    mesh(cyl(0.44, 0.5, 0.1, 36), MAT.brass, 0, 0.29, z - 0.2, g);
    mesh(new THREE.TorusGeometry(0.41, 0.045, 10, 36).rotateX(Math.PI / 2), MAT.brass, 0, 0.345, z - 0.2, g);
    const capMat = std({ color: 0x1a1816, roughness: 0.3, emissive: 0xffb24a, emissiveIntensity: 0 });
    const cap = new THREE.Group(); cap.position.set(0, 0.34, z - 0.2); g.add(cap);
    mesh(cyl(0.3, 0.31, 0.16, 32), capMat, 0, 0.08, 0, cap);
    const dome = mesh(new THREE.SphereGeometry(0.3, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), capMat, 0, 0.16, 0, cap); dome.scale.y = 0.3;
    mesh(rbox(1.36, 0.03, 0.34, 0.01), MAT.brassDull, 0, 0.255, z + 0.4, g);
    const plate = mesh(new THREE.PlaneGeometry(1.3, 0.3).rotateX(-Math.PI / 2), std({ map: tex, metalness: 0.75, roughness: 0.38 }), 0, 0.2725, z + 0.4, g); plate.castShadow = false;
    caps.push(cap); capMats.push(capMat);
  });
  g.userData.caps = caps; g.userData.capMats = capMats; g.userData.capRest = 0.34;
  return g;
}

// A clipboard: board, brass clip and the sheet clipped to it.
export function buildClipboard(paperMat, w = 6.0, d = 7.87) {
  const g = new THREE.Group();
  mesh(rbox(w + 0.5, 0.1, d + 0.7, 0.04), std({ color: 0x5a3a1e, roughness: 0.6 }), 0, 0.05, 0, g);
  const sheet = mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), paperMat, 0, 0.105, 0.12, g); sheet.castShadow = false;
  mesh(rbox(2.2, 0.16, 0.62, 0.05), MAT.brass, 0, 0.17, -d / 2 - 0.02, g);
  mesh(rbox(1.5, 0.1, 0.3, 0.04), MAT.nickel, 0, 0.27, -d / 2 - 0.1, g);
  mesh(cylX(0.09, 0.09, 2.3, 12), MAT.brassDull, 0, 0.2, -d / 2 + 0.26, g);
  return g;
}

export function buildPin(color = 0xb48a3c) {
  const g = new THREE.Group();
  const m = mesh(new THREE.SphereGeometry(0.11, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), std({ color, metalness: 1, roughness: 0.25 }), 0, 0.012, 0, g);
  m.scale.y = 0.45;
  return g;
}

export function buildSounder() {
  // small brass signal lamp: glows while the key is down
  const g = new THREE.Group();
  mesh(rbox(1.0, 0.14, 1.0, 0.04), MAT.walnut, 0, 0.07, 0, g);
  mesh(cyl(0.3, 0.34, 0.12, 28), MAT.brass, 0, 0.2, 0, g);
  mesh(cyl(0.23, 0.26, 0.18, 28), MAT.brass, 0, 0.33, 0, g);
  const lensMat = std({ color: 0x5a0d08, roughness: 0.12, emissive: 0xff3a14, emissiveIntensity: 0 });
  const lens = mesh(new THREE.SphereGeometry(0.2, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), lensMat, 0, 0.4, 0, g);
  lens.scale.y = 0.7; lens.castShadow = false;
  mesh(new THREE.TorusGeometry(0.21, 0.03, 8, 28).rotateX(Math.PI / 2), MAT.brass, 0, 0.42, 0, g);
  [[-0.34, 0.34], [0.34, 0.34]].forEach(([x, z]) => { mesh(cyl(0.03, 0.03, 0.2, 8), MAT.brass, x, 0.22, z, g); knurled(0.075, 0.05, MAT.brass, x, 0.26, z, g); });
  g.userData.lens = lensMat;
  return g;
}

export function buildAshtray() {
  const g = new THREE.Group();
  const gl = std({ color: 0x9fb4b0, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.55, side: THREE.DoubleSide });
  const tray = new THREE.LatheGeometry([[0, 0.05], [0.5, 0.05], [0.62, 0.2], [0.7, 0.2], [0.62, 0], [0, 0]].map(([x, y]) => new THREE.Vector2(x, y)), 36);
  mesh(tray, gl, 0, 0, 0, g);
  const ash = mesh(new THREE.CircleGeometry(0.46, 24).rotateX(-Math.PI / 2), std({ color: 0x5c5850, roughness: 1 }), 0, 0.06, 0, g); ash.castShadow = false;
  const cig = new THREE.Group(); cig.position.set(0.3, 0.2, 0.1); cig.rotation.y = 0.5; cig.rotation.z = 0.12; g.add(cig);
  mesh(cylX(0.035, 0.035, 0.62, 10), MAT.white, 0, 0, 0, cig);
  mesh(cylX(0.036, 0.036, 0.16, 10), std({ color: 0xb98a4c, roughness: 0.7 }), 0.39, 0, 0, cig);
  const ember = mesh(cylX(0.034, 0.034, 0.05, 10), std({ color: 0x2a1a12, emissive: 0xff5a1c, emissiveIntensity: 1.6 }), -0.33, 0, 0, cig);
  g.userData.ember = ember;
  return g;
}
