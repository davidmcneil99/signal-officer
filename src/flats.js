// The campaign's pieces: painted tin flats. Each is a figure cut out of thin tin, painted by hand in three tones, with a
// bare lip of metal round the edge. One light, from the upper left, on both sides. Only the campaign uses these.
//
// A figure is drawn facing right on a square of 256, standing on y = 238, as a list of parts. A part is an outline (path
// commands M L C Q Z, absolute numbers only) in one paint; the painter does the rest: the tone along the lower right,
// the light along the upper left, the strokes of the brush and the coloured line round it.
import { rng, TYPE } from './textures.js';

const FLAT = 256;
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

// ---- paints: [base, light, dark]. The sides differ in value as well as hue: ours light, theirs dark, so they part in grey.
const LIVERY = {
  own: { body: ['#436893', '#88a9ca', '#233f5f'], ink: '#12264d' },
  foe: { body: ['#7c281f', '#ad5644', '#4a130e'], ink: '#33090a' },
};
const STEEL = ['#667077', '#a3adb0', '#3b444a'], GUN = ['#4c555b', '#8b969b', '#2a3136'], KHAKI = ['#8a7a56', '#b7a87e', '#5a4d33'], CLOTH = ['#a08f66', '#c6b78c', '#6d5f40'];
const WOOD = ['#7d5533', '#ad8052', '#4b301b'], SKIN = ['#c39372', '#e6bf9b', '#87583f'], BLACK = ['#322e2a', '#5f5850', '#191614'], LEATHER = ['#4a3526', '#7c5f45', '#271a11'];
const BUFF = ['#cfc3a3', '#eee6cd', '#978a69'], GLASS = ['#2c3f4b', '#86a7b4', '#17242c'], BRASS = ['#a98242', '#dcbb78', '#6b4e22'], FOAM = ['#c4cdc2', '#eef0e2', '#7f9893'], SEA = ['#4f7680', '#86a6a8', '#2e505b'];

// ---- outlines
const f1 = (n) => +n.toFixed(2);
const ell = (x, y, rx, ry = rx) => { const a = rx * 0.5523, b = ry * 0.5523; return `M${f1(x - rx)} ${f1(y)}C${f1(x - rx)} ${f1(y - b)} ${f1(x - a)} ${f1(y - ry)} ${f1(x)} ${f1(y - ry)}C${f1(x + a)} ${f1(y - ry)} ${f1(x + rx)} ${f1(y - b)} ${f1(x + rx)} ${f1(y)}C${f1(x + rx)} ${f1(y + b)} ${f1(x + a)} ${f1(y + ry)} ${f1(x)} ${f1(y + ry)}C${f1(x - a)} ${f1(y + ry)} ${f1(x - rx)} ${f1(y + b)} ${f1(x - rx)} ${f1(y)}Z`; };
const box = (x, y, w, h, r = 2) => `M${x + r} ${y}L${x + w - r} ${y}Q${x + w} ${y} ${x + w} ${y + r}L${x + w} ${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}L${x + r} ${y + h}Q${x} ${y + h} ${x} ${y + h - r}L${x} ${y + r}Q${x} ${y} ${x + r} ${y}Z`;
// a straight bar from one point to another, w0 wide at the start and w1 at the end
const bar = (x0, y0, x1, y1, w0, w1 = w0) => { const d = Math.hypot(x1 - x0, y1 - y0), nx = -(y1 - y0) / d / 2, ny = (x1 - x0) / d / 2; return `M${f1(x0 + nx * w0)} ${f1(y0 + ny * w0)}L${f1(x1 + nx * w1)} ${f1(y1 + ny * w1)}L${f1(x1 - nx * w1)} ${f1(y1 - ny * w1)}L${f1(x0 - nx * w0)} ${f1(y0 - ny * w0)}Z`; };
const extent = (d) => { const n = d.match(/-?[\d.]+/g).map(Number), b = [1e9, 1e9, -1e9, -1e9]; for (let i = 0; i < n.length; i += 2) { b[0] = Math.min(b[0], n[i]); b[1] = Math.min(b[1], n[i + 1]); b[2] = Math.max(b[2], n[i]); b[3] = Math.max(b[3], n[i + 1]); } return b; };

// ---- the figures
const FIGURES = {
  INF(k, p) { // a rifleman on the march, bayonet fixed
    k.part(CLOTH, 'M84 80L112 77L113 118L88 121Z', { dir: 1.5 }); k.part(CLOTH, 'M78 72C80 66 108 62 112 67C114 72 113 78 109 80C102 83 84 85 80 82C77 79 77 75 78 72Z', { sh: 4 }); // pack, blanket roll
    k.line('#5a4d33', 2, 0.8, 91, 82, 93, 120); k.line('#5a4d33', 2, 0.8, 86, 70, 87, 82); k.line('#5a4d33', 2, 0.8, 101, 67, 102, 80);
    // the back leg
    k.part(p.dim, 'M104 134L136 136C134 156 128 174 119 188L98 181C102 166 102 150 104 134Z', { dir: 1.8 });
    k.part(KHAKI, 'M99 178L120 187C113 200 104 212 97 221L79 210C88 201 94 190 99 178Z', { dir: 2.2 }); for (const i of [0, 1, 2]) k.line('#4b4029', 1.6, 0.8, 95 - i * 6, 188 + i * 8, 113 - i * 6, 196 + i * 8);
    k.part(LEATHER, 'M80 208L98 219C101 226 108 231 110 237L92 239C82 233 72 226 71 218Z');
    // the front leg
    k.part(p.body, 'M120 136L153 134C161 150 170 166 170 183L147 187C141 170 128 156 120 136Z', { dir: 1.2, sh: 7 });
    k.part(KHAKI, 'M146 184L171 180C174 194 173 208 171 221L151 223C151 210 148 196 146 184Z', { dir: 1.5 }); for (const i of [0, 1, 2, 3]) k.line('#4b4029', 1.6, 0.8, 148 + i, 191 + i * 8, 172, 186 + i * 8);
    k.part(LEATHER, 'M150 220L172 218C177 224 187 226 193 231C195 234 194 238 192 239L149 239Z'); k.line('#15100c', 2.5, 0.9, 150, 238, 192, 238);
    // tunic, open below the belt where the front leg swings
    k.part(p.body, 'M112 70C122 64 142 63 151 70C158 82 157 100 155 114L163 143C150 149 143 148 136 145L132 138L126 147C118 148 108 147 101 143L109 114C103 100 104 80 112 70Z', { sh: 8, dir: 1.45, n: 26 });
    k.line(p.ink, 1.8, 0.7, 133, 70, 134, 112); for (const y of [80, 91, 102]) k.dot(BRASS[1], 137, y, 1.6); k.line(p.ink, 1.8, 0.55, 134, 122, 132, 138); p.coat(k);
    k.part(CLOTH, 'M106 111L156 109L157 118L105 120Z', { n: 0 }); k.part(BRASS, box(129, 109, 9, 10, 1.5), { n: 0, sh: 2, hi: 2 });
    k.part(CLOTH, box(112, 116, 13, 12, 2), { n: 0, sh: 3 }); k.part(CLOTH, box(142, 115, 12, 12, 2), { n: 0, sh: 3 }); k.line(CLOTH[0], 5, 1, 114, 72, 122, 111); k.line(CLOTH[1], 1.5, 0.8, 113, 74, 120, 110);
    // the far arm, holding the rifle out
    k.part(p.dim, 'M147 71C157 75 167 87 175 98C177 106 171 109 164 106L146 92Z'); k.part(p.dim, 'M162 104C169 108 176 104 176 97L170 82L159 85Z', { n: 4 });
    // head under a steel hat
    k.near(133, 68, 0.84);
    k.part(SKIN, 'M121 45L148 45C148 50 149 53 151 56C151 58 149 58 148 59C148 65 143 68 137 68L137 73L124 73L124 62C121 57 120 51 121 45Z', { sh: 5, dir: 1.6, n: 6 });
    k.line('#6d412e', 1.8, 0.9, 143, 53, 146, 53); k.line('#6d412e', 1.6, 0.8, 142, 62, 147, 61); k.part(SKIN, ell(127, 55, 3, 4), { n: 0, sh: 1.5, hi: 1, ink: 1 }); k.line('#2a1d14', 5, 0.42, 122, 49, 148, 49); k.line(CLOTH[2], 1.6, 0.9, 125, 50, 135, 67);
    p.helmet(k);
    k.near();
    // rifle and bayonet
    k.part(WOOD, 'M84 150L98 162L112 142L131 122L121 111L100 132Z', { sh: 4, dir: -0.8 }); k.part(WOOD, bar(124, 118, 178, 60, 10, 8), { sh: 3, hi: 2, dir: -0.8 }); k.part(GUN, bar(118, 124, 137, 104, 6), { n: 0, sh: 2 });
    k.part(GUN, bar(176, 62, 195, 42, 6, 5), { n: 0, sh: 2 }); k.part(['#aab3b4', '#eef0ea', '#6d777b'], 'M190 44L195 48L221 17L212 22Z', { n: 0, sh: 2, hi: 2 });
    k.part(SKIN, ell(165, 79, 6.5), { n: 0, sh: 2.5 });
    // the near arm: shoulder, sleeve, cuff, hand on the grip
    k.part(p.body, 'M113 71C103 75 95 90 95 104C95 110 98 114 104 116L122 124L127 112L111 104C112 97 118 90 122 82Z', { sh: 6, hi: 4, dir: 1.9, n: 14 }); k.part(p.dim, 'M119 110L128 113L123 126L114 122Z', { n: 0, sh: 2 }); k.part(SKIN, ell(130, 121, 7, 6.5), { n: 0, sh: 2.5 });
  },
  TNK(k, p) {
    k.part(BLACK, 'M17 184C19 171 30 164 44 163L214 160C234 160 247 171 247 184C247 194 240 204 229 217C219 231 209 238 196 238L60 238C46 238 37 231 29 217C21 204 15 194 17 184Z', { sh: 5, n: 0 }); // track
    for (let i = 0; i < 13; i++) k.line('#77706a', 3, 0.75, 56 + i * 11.4, 233.5, 62 + i * 11.4, 233.5);
    for (let i = 0; i < 5; i++) { k.line('#77706a', 3, 0.6, 21 + i * 5.4, 194 + i * 8, 24 + i * 5.4, 199 + i * 8); k.line('#6a635d', 3, 0.5, 243 - i * 6, 196 + i * 8, 240 - i * 6, 201 + i * 8); }
    k.part(p.dim, ell(44, 187, 15), { n: 6, sh: 5 }); k.part(GUN, ell(44, 187, 6), { n: 0, sh: 2 }); k.part(p.dim, ell(220, 185, 16), { n: 6, sh: 5 }); k.part(GUN, ell(220, 185, 6), { n: 0, sh: 2 }); // sprocket, idler
    for (let i = 0; i < 8; i++) { const a = i * 0.785; k.dot('#1c1815', 44 + Math.cos(a) * 11, 187 + Math.sin(a) * 11, 1.8); }
    for (const x of [72, 102, 132, 162, 192]) { k.part(BLACK, ell(x, 211, 16), { n: 0, sh: 3 }); k.part(p.body, ell(x, 211, 11.5), { n: 5, sh: 4, hi: 2.5, ink: 0 }); k.part(STEEL, ell(x, 211, 4), { n: 0, sh: 1.5, hi: 1.5, ink: 1.2 }); }
    p.tank(k);
  },
  AA(k, p) {
    k.part(p.dim, bar(100, 205, 22, 232, 12, 8), { dir: 2.8 }); k.part(p.dim, bar(156, 205, 236, 232, 12, 8), { dir: 0.3 }); k.part(GUN, box(8, 230, 30, 8, 2), { n: 0, sh: 3 }); k.part(GUN, box(220, 230, 30, 8, 2), { n: 0, sh: 3 }); // outriggers and their pads
    k.part(p.body, 'M96 206L113 156L149 156L166 206Z', { sh: 9, dir: 1.4, n: 18 }); k.line(p.ink, 1.8, 0.6, 120, 162, 108, 200); k.line(p.ink, 1.8, 0.6, 142, 162, 154, 200); // pedestal
    // the barrel: sleeve, tube, flash hider
    k.part(GUN, bar(112, 156, 178, 77, 17, 14), { sh: 5, hi: 3, dir: -0.88 }); k.part(STEEL, bar(172, 84, 218, 29, 9, 7.5), { sh: 3, hi: 2, n: 5, dir: -0.88 }); k.part(GUN, bar(211, 37, 228, 17, 8, 16), { sh: 4, hi: 3, n: 0 }); k.line('#14181a', 4, 0.9, 222, 12, 233, 21);
    k.part(p.dim, bar(130, 160, 178, 102, 9, 8), { sh: 3, hi: 2, dir: -0.88 }); for (const i of [0, 1, 2]) k.line('#1b2226', 2, 0.7, 150 + i * 8, 102 - i * 9.5, 161 + i * 8, 111 - i * 9.5);
    k.part(p.body, 'M76 168L104 134L118 138L140 157L117 189L98 188Z', { sh: 8, dir: -0.8, n: 20 }); k.part(BRASS, bar(92, 140, 108, 120, 13, 11), { n: 0, sh: 4 }); k.line(BRASS[2], 1.6, 0.9, 97, 131, 106, 139); // breech and clip of shells
    k.part(p.body, 'M138 88L158 80L199 145L180 173L161 166Z', { sh: 8, dir: 1, n: 22 }); k.line(p.ink, 2, 0.7, 151, 88, 186, 160); for (const [x, y] of [[146, 92], [155, 87], [189, 143], [180, 164], [167, 160], [153, 126]]) k.rivet(x, y); // shield
    k.part(LEATHER, 'M70 176L92 172L94 179L74 184Z', { n: 0, sh: 3 }); k.line(GUN[2], 4, 1, 84, 181, 96, 194); k.part(STEEL, ell(127, 176, 10), { n: 0, sh: 3 }); k.part(p.dim, ell(127, 176, 5.5), { n: 0, sh: 0, hi: 0, ink: 1.4 }); // seat, handwheel
    k.part(p.dim, box(58, 195, 144, 15, 4), { sh: 6, dir: 0 }); for (let x = 74; x < 200; x += 21) k.rivet(x, 202);
    for (const x of [82, 176]) k.wheel(x, 212, 26, p);
  },
  BMB(k, p) { // seen from above, nose up
    p.wings(k);
    for (const x of [76, 180]) { // engines, with the airscrews turning
      k.part(BUFF, box(x - 26, 55, 52, 5, 2.5), { n: 0, sh: 2, hi: 1, ink: 1.6 });
      k.part(p.body, `M${x - 13} 74C${x - 13} 62 ${x + 13} 62 ${x + 13} 74L${x + 11} 128C${x + 6} 138 ${x - 6} 138 ${x - 11} 128Z`, { sh: 7, hi: 4, dir: 1.57 }); k.part(GUN, `M${x - 13} 78C${x - 13} 62 ${x + 13} 62 ${x + 13} 78Z`, { n: 0, sh: 4, hi: 3 });
      k.part(STEEL, `M${x - 6} 65C${x - 5} 50 ${x + 5} 50 ${x + 6} 65Z`, { n: 0, sh: 3, hi: 2 }); k.line('#14181a', 3, 0.7, x - 12, 104, x - 12, 122);
    }
    p.tail(k);
    k.part(p.body, 'M128 10C139 10 147 26 148 46L148 122C147 164 140 200 135 232C132 238 124 238 121 232C116 200 109 164 108 122L108 46C109 26 117 10 128 10Z', { sh: 9, hi: 6, dir: 1.57, n: 34 });
    k.line(p.ink, 1.6, 0.6, 110, 90, 146, 90); k.line(p.ink, 1.6, 0.6, 111, 140, 145, 140); k.line(p.ink, 1.6, 0.6, 115, 180, 141, 180);
    k.part(GLASS, 'M128 14C136 14 141 26 141 38C138 42 118 42 115 38C115 26 120 14 128 14Z', { n: 0, sh: 5, hi: 4 }); k.line(p.body[1], 2, 0.9, 128, 15, 128, 41); k.line(p.body[1], 2, 0.9, 116, 29, 140, 29);
    k.part(GLASS, box(117, 60, 22, 26, 7), { n: 0, sh: 4, hi: 4 }); k.line(p.body[1], 2, 0.9, 118, 70, 138, 70); k.line(p.body[1], 2, 0.9, 128, 61, 128, 85);
    k.part(GLASS, ell(128, 154, 9), { n: 0, sh: 3, hi: 3 }); k.line('#14181a', 3, 1, 128, 156, 128, 172); p.fin(k);
  },
  BOAT(k, p) {
    // mast, yard, rigging and pennant
    k.line(LEATHER[2], 1.6, 0.9, 128, 32, 74, 134); k.line(LEATHER[2], 1.6, 0.9, 128, 32, 206, 140); k.part(WOOD, bar(128, 100, 128, 20, 6, 4), { n: 0, sh: 2, hi: 1.5 }); k.part(WOOD, bar(112, 48, 146, 48, 4), { n: 0, sh: 1.5, hi: 1 });
    k.part(p.body, 'M126 22L92 26L102 32L92 39L126 40Z', { n: 0, sh: 3 });
    p.funnels(k);
    k.part(BUFF, 'M84 150L88 116L158 116L162 150Z', { sh: 8, dir: 0, n: 16 }); k.part(BUFF, 'M100 116L103 88L147 88L152 116Z', { sh: 7, dir: 0, n: 10 }); k.part(p.dim, box(98, 82, 54, 8, 2), { n: 0, sh: 3 }); // bridge
    k.part(GLASS, 'M107 95L144 95L146 105L106 105Z', { n: 0, sh: 3, hi: 3, ink: 1.5 }); for (const x of [119, 132]) k.line(BUFF[1], 2, 1, x, 95, x, 105); for (const x of [102, 122, 142]) k.part(GLASS, ell(x, 133, 5), { n: 0, sh: 2, hi: 2, ink: 1.5 });
    // deck guns
    k.part(GUN, bar(208, 131, 249, 112, 8, 6), { n: 0, sh: 3, hi: 2 }); k.part(STEEL, 'M184 148L186 126C190 120 206 120 214 128L218 146Z', { sh: 6, n: 8 });
    k.part(GUN, bar(50, 137, 10, 124, 8, 6), { n: 0, sh: 3, hi: 2 }); k.part(STEEL, 'M34 156L38 134C44 127 60 128 66 136L68 156Z', { sh: 6, n: 8 });
    // the hull, high at the bow
    k.part(p.body, 'M10 158C50 164 120 163 172 156C204 151 232 143 252 134C250 164 240 192 226 218L38 218C24 202 14 180 10 158Z', { sh: 12, hi: 5, dir: -0.04, n: 40 });
    k.line(p.body[1], 2.4, 0.9, 16, 166, 60, 170, 120, 169, 172, 163, 206, 157, 246, 144); k.line(p.ink, 1.6, 0.5, 24, 188, 90, 191, 170, 187, 240, 174); for (const x of [56, 84, 112, 140, 168]) k.part(GLASS, ell(x, 180 - (x > 140 ? 2 : 0), 4.2), { n: 0, sh: 1.5, hi: 1.5, ink: 1.6 });
    k.line('#15100c', 3, 0.8, 226, 158, 226, 170); k.line('#15100c', 3, 0.8, 221, 167, 231, 167); // anchor
    // the sea it rides
    k.part(SEA, 'M16 222C24 208 34 206 44 214C54 204 68 204 78 213C90 203 104 204 114 213C126 203 140 204 150 213C162 203 176 204 186 212C198 200 214 198 224 206C232 198 242 200 248 208L242 239L24 239Z', { sh: 8, n: 20, dir: 0 });
    for (const [x, y, w] of [[22, 216, 20], [54, 212, 22], [90, 211, 22], [126, 211, 22], [162, 211, 22], [198, 206, 24]]) k.part(FOAM, `M${x} ${y + 3}C${x + w * 0.3} ${y - 6} ${x + w * 0.8} ${y - 6} ${x + w} ${y + 3}C${x + w * 0.7} ${y - 1} ${x + w * 0.4} ${y} ${x} ${y + 3}Z`, { n: 0, sh: 0, hi: 0, ink: 0 });
    for (const [x, y, w] of [[40, 228, 26], [92, 224, 30], [150, 229, 28], [200, 222, 26]]) k.line(FOAM[0], 2.5, 0.6, x, y, x + w / 2, y - 2, x + w, y);
  },
};
// The battery that fires the barrage, on a sheet half as wide again: a field howitzer on big spoked wheels, trail dug in,
// barrel long and low, a gunner and sandbags. Nothing about it should say A.A. gun.
const GUN_W = 384;
// its sheet, the pin the barrel turns on, and where the end of the barrel comes
export const GUN_PLAN = { w: GUN_W, h: FLAT, pin: [204, 134], muzzle: [342, 66] };
// It is painted in three layers, so that the barrel can move between the gunner and the shield: 'back', 'barrel', 'front'.
function howitzer(k, p, layer) {
  const on = (which, paint) => { if (!layer || layer === which) paint(); };
  const bag = (x, y, w = 36) => { k.part(CLOTH, `M${x} ${y + 9}C${x - 2} ${y + 1} ${x + 5} ${y} ${x + 10} ${y}L${x + w - 10} ${y}C${x + w - 4} ${y} ${x + w + 2} ${y + 2} ${x + w} ${y + 10}C${x + w + 1} ${y + 17} ${x + w - 5} ${y + 18} ${x + w - 10} ${y + 18}L${x + 9} ${y + 18}C${x + 2} ${y + 18} ${x - 1} ${y + 16} ${x} ${y + 9}Z`, { sh: 6, n: 6, dir: 0 }); k.line(CLOTH[2], 1.6, 0.8, x + w - 7, y + 4, x + w - 6, y + 14); };
  on('back', () => {
  // the trail, and the spade dug in at the end of it
  k.part(p.dim, bar(196, 190, 36, 229, 17, 11), { sh: 5, dir: -0.24, n: 14 }); k.part(GUN, 'M22 214L40 218L38 239L14 239Z', { sh: 4, n: 3 }); k.line(p.ink, 1.8, 0.6, 60, 222, 186, 191);
  // the gunner, bringing up a shell
  k.part(p.dim, 'M70 168L92 170L88 206L80 230L64 230L68 200Z', { dir: 1.6 }); k.part(p.body, 'M84 168L108 166C114 184 112 198 108 230L92 230C94 208 90 190 84 168Z', { dir: 1.5 });
  k.part(LEATHER, 'M62 228L82 228L88 239L62 239Z', { n: 0, sh: 3 }); k.part(LEATHER, 'M90 228L109 228C114 232 120 233 121 239L90 239Z', { n: 0, sh: 3 });
  k.part(p.body, 'M70 118C78 110 98 109 106 117C112 130 111 152 110 172C98 178 80 178 69 173C68 152 64 134 70 118Z', { sh: 8, dir: 1.5, n: 20 }); k.part(CLOTH, 'M69 158L111 156L111 164L69 166Z', { n: 0, sh: 3 });
  k.near(90, 112, 0.84); k.part(SKIN, 'M78 86L105 86C105 92 107 94 108 97L105 100C105 106 100 110 94 110L94 116L82 116L82 104C78 98 77 92 78 86Z', { sh: 5, n: 5 }); k.line('#2a1d14', 5, 0.42, 79, 91, 105, 91); k.part(STEEL, 'M70 88C71 74 80 68 91 68C103 68 112 74 113 88Z', { sh: 6, hi: 5 }); k.part(STEEL, 'M59 89C70 83 113 83 124 89C113 94 70 94 59 89Z', { sh: 2.5, hi: 1.5, n: 4 }); k.near();
  });
  on('barrel', () => {
  // barrel over its recoil gear
  k.part(GUN, bar(150, 170, 256, 122, 13, 12), { sh: 5, hi: 3, dir: -0.42, n: 6 }); k.part(p.dim, bar(150, 146, 238, 106, 12, 10), { sh: 4, hi: 3, dir: -0.42, n: 6 });
  k.part(STEEL, bar(244, 113, 340, 69, 14, 11), { sh: 5, hi: 3, dir: -0.42, n: 10 }); k.part(p.body, bar(146, 158, 256, 107.5, 24, 19), { sh: 8, hi: 4, dir: -0.42, n: 18 }); k.part(GUN, bar(332, 73, 354, 63, 17, 19), { sh: 5, hi: 3, n: 0 }); k.line('#14181a', 4.5, 0.9, 350, 56, 358, 73);
  k.part(GUN, 'M126 156L148 144L160 168L138 180Z', { sh: 6, n: 4 }); k.part(BRASS, bar(116, 170, 136, 161, 10, 11), { n: 0, sh: 4 }); // breech, and the shell going in
  });
  on('front', () => {
  k.part(p.body, 'M76 122C66 130 66 144 74 152L106 168L112 156L90 142C90 136 92 130 90 124Z', { sh: 5, hi: 3, n: 8 }); k.part(SKIN, ell(112, 164, 6.5), { n: 0, sh: 2 });
  // shield, carriage and the great wheel
  k.part(p.body, 'M190 96L216 84L240 128L238 196L206 202L200 150Z', { sh: 10, dir: 1.3, n: 24 }); k.line(p.ink, 2, 0.7, 211, 90, 230, 134, 227, 194); for (const [x, y] of [[196, 101], [214, 92], [233, 132], [232, 188], [210, 194], [205, 148]]) k.rivet(x, y);
  k.part(BUFF, ell(217, 128, 9), { n: 0, sh: 2, hi: 0, ink: 1.6 }); k.part(p.body, ell(217, 128, 4.5), { n: 0, sh: 0, hi: 0, ink: 0 });
  const wx = 200, wy = 192, q = 45, hoop = (a, b) => ell(wx, wy, a) + ell(wx, wy, b); // tyre and rim are rings: the ground shows between the spokes
  for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6 + 0.13; k.part(p.body, bar(wx + Math.cos(a) * 8, wy + Math.sin(a) * 8, wx + Math.cos(a) * 38, wy + Math.sin(a) * 38, 6, 4.5), { n: 0, sh: 2, hi: 1.5, ink: 1.8 }); }
  k.part(BLACK, hoop(q, q - 6), { sh: 3, hi: 2, n: 0, rule: 'evenodd' }); k.part(p.body, hoop(q - 5, q - 12), { sh: 3, hi: 2, n: 0, rule: 'evenodd', ink: 1.8 }); k.part(STEEL, ell(wx, wy, 11), { sh: 4, n: 3 }); k.part(BRASS, ell(wx, wy, 4.5), { n: 0, sh: 1.5, hi: 1.5, ink: 1.4 });
  // sandbags in front
  bag(247, 221); bag(284, 221); bag(321, 221); bag(264, 204); bag(302, 204);
  });
}

// ---- what differs between the sides: our lines, then theirs
const OURS = {
  coat() {}, fin() {},
  helmet(k) { k.part(STEEL, 'M112 46C113 33 122 27 134 27C146 27 155 33 156 46Z', { sh: 6, hi: 5, dir: 0.2 }); k.part(STEEL, 'M101 47C112 41 156 41 167 47C156 52 112 52 101 47Z', { sh: 2.5, hi: 1.5, n: 5, dir: 0 }); },
  tank(k, p) {
    k.part(p.body, 'M14 164L32 130L188 126L238 150L246 166L230 173L28 175Z', { sh: 9, dir: 0, n: 40 }); // hull and track guard
    k.line(p.body[1], 2.2, 0.9, 24, 158, 236, 154); k.line(p.ink, 1.8, 0.6, 22, 162, 240, 158); k.line(p.ink, 1.8, 0.6, 186, 128, 194, 153); k.line(p.ink, 1.8, 0.6, 72, 131, 70, 156); for (let x = 40; x < 184; x += 18) k.rivet(x, 136 - x * 0.02); for (let x = 36; x < 230; x += 24) k.rivet(x, 168);
    k.part(BUFF, ell(212, 144, 5), { n: 0, sh: 2, hi: 1.5, ink: 1.6 }); k.part(LEATHER, box(84, 140, 34, 9, 2), { n: 0, sh: 3 }); k.line(STEEL[1], 2.4, 0.9, 128, 146, 172, 145); // lamp, bedroll, tow rope
    k.part(GUN, bar(150, 107, 232, 99, 10, 8), { sh: 4, hi: 2.5, n: 5, dir: -0.1 }); k.part(GUN, bar(222, 100, 242, 98, 13, 13), { n: 0, sh: 4, hi: 3 }); k.part(p.dim, 'M146 94L168 97L168 116L146 120Z', { sh: 5, n: 5 }); // gun and mantlet
    k.part(p.dim, 'M76 84L79 68L111 67L115 84Z', { sh: 5, n: 6 }); k.part(p.body, 'M73 70L77 64L112 63L117 69Z', { n: 0, sh: 2 }); // cupola
    k.part(p.body, 'M52 128L58 92C60 86 64 83 70 83L132 81L154 94L157 121L149 128Z', { sh: 10, dir: 0.05, n: 34 }); k.line(p.ink, 1.8, 0.6, 134, 84, 138, 126); for (const [x, y] of [[64, 92], [82, 90], [118, 88], [60, 121], [80, 121], [126, 119]]) k.rivet(x, y);
  },
  wings(k, p) {
    k.part(p.body, 'M112 84L22 104C10 107 7 113 9 121C11 130 20 133 30 133L112 141L144 141L226 133C236 133 245 130 247 121C249 113 246 107 234 104L144 84Z', { sh: 9, hi: 5, dir: 0, n: 60 });
    for (const s of [-1, 1]) { k.line(p.ink, 1.8, 0.6, 128 + s * 26, 126, 128 + s * 104, 121); k.line(p.ink, 1.6, 0.4, 128 + s * 70, 98, 128 + s * 70, 130); }
  },
  tail(k, p) {
    k.part(p.body, 'M118 198L78 203C71 205 71 219 78 221L120 224L136 224L178 221C185 219 185 205 178 203L138 198Z', { sh: 6, hi: 3, dir: 0, n: 14 }); k.line(p.ink, 1.6, 0.5, 82, 214, 174, 214);
    for (const x of [73, 183]) k.part(p.dim, `M${x - 5} 196C${x - 4} 186 ${x + 4} 186 ${x + 5} 196L${x + 5} 226C${x + 4} 234 ${x - 4} 234 ${x - 5} 226Z`, { sh: 3, n: 4, dir: 1.57 });
  },
  funnels(k, p) {
    k.part(GUN, 'M156 150L160 76L187 76L190 150Z', { sh: 9, hi: 5, dir: 1.5 }); k.part(p.body, 'M159 88L188 88L189 106L158 106Z', { sh: 7, n: 4 }); k.part(BLACK, ell(173.5, 76, 14, 4), { n: 0, sh: 0, hi: 0 });
  },
  mark(k, p, x, y, r) { k.part(BUFF, ell(x, y, r), { n: 0, sh: 2, hi: 0, ink: 1.6 }); k.part(p.body, ell(x, y, r * 0.5), { n: 0, sh: 0, hi: 0, ink: 0 }); }, // a roundel
  marks: { TNK: [[98, 104, 12]], BMB: [[36, 118, 10], [220, 118, 10]], BOAT: [[212, 184, 10]], AA: [[170, 122, 8]] },
};
const THEIRS = {
  // a greatcoat to the knee and a deep helmet that covers the neck
  coat(k, p) {
    k.part(p.body, 'M107 113L157 111C162 132 168 156 172 180C152 189 116 189 92 179C100 158 105 136 107 113Z', { sh: 9, dir: 1.5, n: 26 });
    k.line(p.ink, 2, 0.8, 135, 116, 137, 150, 134, 186); k.line(p.ink, 1.6, 0.45, 152, 124, 160, 183); k.line(p.ink, 1.6, 0.45, 114, 124, 106, 182); for (const y of [128, 142]) k.dot(BRASS[1], 141, y, 1.6);
  },
  helmet(k) { k.part(GUN, 'M109 65C106 62 106 54 108 46C110 32 121 25 135 25C149 25 158 33 159 46L166 53L150 54C140 55 130 57 126 64C120 67 113 67 109 65Z', { sh: 7, hi: 5, dir: 0.2 }); k.line('#171c1f', 1.8, 0.7, 111, 50, 128, 47, 157, 47); k.dot('#171c1f', 129, 42, 2); },
  // slab sides, the turret set back, a long gun with a brake on it
  tank(k, p) {
    k.part(p.dim, 'M196 124L240 146L244 170L200 172Z', { sh: 6, n: 8, dir: 1.2 }); k.part(p.body, 'M12 170L16 122L204 122L212 170Z', { sh: 9, dir: 0, n: 40 });
    k.line(p.ink, 2, 0.7, 16, 146, 206, 146); for (const x of [58, 104, 150]) k.line(p.ink, 1.8, 0.6, x, 124, x, 168); for (let x = 26; x < 204; x += 15.5) { k.rivet(x, 130); k.rivet(x, 162); }
    k.part(GUN, bar(126, 103, 234, 101, 10, 7), { sh: 4, hi: 2.5, n: 5, dir: 0 }); k.part(GUN, box(222, 93, 22, 16, 3), { n: 0, sh: 4, hi: 3 }); k.line('#171c1f', 2.4, 0.9, 233, 94, 233, 108); k.part(p.dim, box(122, 90, 22, 26, 3), { sh: 5, n: 5 });
    k.part(p.dim, box(56, 66, 34, 18, 3), { sh: 5, n: 5 }); k.part(p.body, box(52, 62, 42, 7, 2), { n: 0, sh: 2 }); k.part(p.dim, box(18, 92, 22, 24, 3), { sh: 4, n: 4 }); // cupola, stowage bin
    k.part(p.body, 'M32 124L37 82L118 80L130 92L130 124Z', { sh: 10, dir: 0, n: 30 }); for (const [x, y] of [[44, 90], [80, 88], [114, 88], [40, 116], [122, 116]]) k.rivet(x, y);
  },
  // wings swept back
  wings(k, p) {
    k.part(p.body, 'M112 78L16 136C8 141 9 152 19 152L112 136L144 136L237 152C247 152 248 141 240 136L144 78Z', { sh: 9, hi: 5, dir: 0.3, n: 50 });
    for (const s of [-1, 1]) k.line(p.ink, 1.8, 0.6, 128 + s * 28, 126, 128 + s * 104, 141);
  },
  // one fin on the centre line
  tail(k, p) {
    k.part(p.body, 'M120 190L66 220C60 225 62 232 70 232L120 224L136 224L186 232C194 232 196 225 190 220L136 190Z', { sh: 6, hi: 3, dir: 0, n: 14 });
  },
  fin(k, p) { k.part(p.dim, 'M128 186C133 196 134 222 131 238L125 238C122 222 123 196 128 186Z', { n: 3, sh: 3, dir: 1.57 }); },
  // two raked funnels
  funnels(k, p) {
    for (const [x, y] of [[148, 84], [180, 92]]) { k.part(GUN, `M${x + 6} 150L${x - 2} ${y}L${x + 20} ${y}L${x + 30} 150Z`, { sh: 7, hi: 4, dir: 1.4 }); k.part(p.body, `M${x - 1} ${y + 8}L${x + 21} ${y + 8}L${x + 24} ${y + 22}L${x + 1} ${y + 22}Z`, { sh: 5, n: 3 }); k.part(BLACK, ell(x + 9, y, 11, 3.5), { n: 0, sh: 0, hi: 0 }); }
  },
  mark(k, p, x, y, r) { const q = r * 1.25; k.part(BUFF, `M${x} ${y - q}L${x + q} ${y}L${x} ${y + q}L${x - q} ${y}Z`, { n: 0, sh: 1.5, hi: 0, ink: 1.6 }); k.part(BLACK, box(x - q * 0.58, y - q * 0.17, q * 1.16, q * 0.34, 0), { n: 0, sh: 0, hi: 0, ink: 0 }); }, // a diamond with a bar
  marks: { TNK: [[80, 103, 13]], BMB: [[34, 142, 8.5], [222, 142, 8.5]], BOAT: [[212, 184, 11]], AA: [[170, 122, 9]] },
};

// ---- the painter: tools bound to one figure's canvas. X, Y: design units to pixels; flip: drawn facing left.
function tools(g, px, W, flip, p, seed) {
  const S = px / FLAT, K = 0.925, r = rng(seed), cw = g.canvas.width, ch = g.canvas.height;
  const layer = () => { const q = canvas(cw, ch).getContext('2d'); q.lineCap = q.lineJoin = 'round'; return q; };
  let near = null;
  const t = layer(), m = layer(), on = (q, dx = 0, dy = 0) => { q.setTransform((flip ? -1 : 1) * S * K, 0, 0, S * K, (flip ? cw : 0) + (flip ? -1 : 1) * S * (W * (1 - K) / 2) + dx * S, S * (FLAT * (1 - K) - 6) + dy * S); if (near) { const [x, y, z] = near; q.transform(z, 0, 0, z, x * (1 - z), y * (1 - z)); } };
  const wipe = (q, op = 'source-over') => { q.setTransform(1, 0, 0, 1, 0, 0); q.globalCompositeOperation = 'source-over'; q.globalAlpha = 1; q.clearRect(0, 0, cw, ch); q.globalCompositeOperation = op; };
  on(g); g.lineCap = g.lineJoin = 'round';
  // the strip of a shape left over when it is laid down again moved by dx, dy (always in screen directions)
  const rim = (path, col, dx, dy, a, rule) => {
    wipe(m); on(m); m.fillStyle = col; m.fill(path, rule); m.globalCompositeOperation = 'destination-out'; on(m, dx, dy); m.fill(path, rule);
    t.setTransform(1, 0, 0, 1, 0, 0); t.globalAlpha = a; t.drawImage(m.canvas, 0, 0); t.globalAlpha = 1;
  };
  const k = {
    near(...a) { near = a.length ? a : null; on(g); }, // near(x, y, z): what follows is drawn z times the size about x, y; near(): as drawn
    line(col, w, a, ...q) { g.globalAlpha = a; g.strokeStyle = col; g.lineWidth = w; g.beginPath(); for (let i = 0; i < q.length; i += 2) g.lineTo(q[i], q[i + 1]); g.stroke(); g.globalAlpha = 1; },
    dot(col, x, y, q) { g.fillStyle = col; g.beginPath(); g.arc(x, y, q, 0, 7); g.fill(); },
    rivet(x, y) { const s = flip ? -1 : 1; k.dot(p.ink, x + 0.7 * s, y + 0.8, 1.9); k.dot(p.body[1], x - 0.3 * s, y - 0.3, 1.2); },
    // sh, hi: how wide the shade and the light are. n, dir: how many strokes of the brush, and which way they run
    part([base, light, dark], d, { sh = 6, hi = 3, n = 10, dir = 0, ink = 2.5, rule = 'nonzero' } = {}) {
      const path = new Path2D(d), [x0, y0, x1, y1] = extent(d);
      wipe(t); on(t); t.fillStyle = base; t.fill(path, rule); t.globalCompositeOperation = 'source-atop';
      if (sh) { rim(path, dark, -sh * 1.5, -sh * 1.7, 0.5, rule); rim(path, dark, -sh * 0.6, -sh * 0.7, 0.85, rule); }
      if (hi) { rim(path, light, hi * 1.5, hi * 1.6, 0.42, rule); rim(path, light, hi * 0.5, hi * 0.6, 0.9, rule); }
      on(t);
      for (let i = 0; i < n; i++) {
        const x = x0 + r() * (x1 - x0), y = y0 + r() * (y1 - y0), a = dir + (r() - 0.5) * 0.35, l = 5 + r() * 9, c = Math.cos(a) * l, s = Math.sin(a) * l, b = (r() - 0.5) * 5;
        t.globalAlpha = 0.08 + r() * 0.12; t.strokeStyle = r() < 0.55 ? light : dark; t.lineWidth = 1.6 + r() * 2.2; t.beginPath(); t.moveTo(x - c, y - s); t.quadraticCurveTo(x - s * 0.02 * b, y + b, x + c, y + s); t.stroke();
      }
      t.globalAlpha = 1;
      if (ink) { g.strokeStyle = p.ink; g.lineWidth = ink * 2; g.stroke(path); }
      g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(t.canvas, 0, 0); g.restore();
    },
    wheel(x, y, q) { k.part(BLACK, ell(x, y, q), { n: 0, sh: 4, hi: 3 }); k.part(p.body, ell(x, y, q * 0.66), { n: 8, sh: 5, hi: 3, ink: 0 }); k.part(STEEL, ell(x, y, q * 0.26), { n: 0, sh: 2, hi: 2, ink: 1.6 }); for (let i = 0; i < 6; i++) k.rivet(x + Math.cos(i * 1.047) * q * 0.46, y + Math.sin(i * 1.047) * q * 0.46); },
  };
  return k;
}

const paints = (side) => { const { body, ink } = LIVERY[side]; return { body, ink, dim: [body[2], body[0], ink] }; }; // dim: the same paint in shadow, for what is behind
// paint the bare figure, then the light that falls across the whole of it
function paintFigure(type, side, px) {
  const c = canvas(px, px), g = c.getContext('2d'), t = side === 'own' ? OURS : THEIRS, p = paints(side);
  const k = tools(g, px, FLAT, side === 'foe', p, type.charCodeAt(0) * 31 + type.length);
  for (const part of ['coat', 'helmet', 'tank', 'wings', 'tail', 'fin', 'funnels']) p[part] = () => t[part](k, p);
  FIGURES[type](k, p); for (const at of t.marks[type] || []) t.mark(k, p, ...at);
  lightUp(g, px, FLAT, type === 'INF' ? [106, 107] : [83, 91]);
  return c;
}
function lightUp(g, px, W, [gx, gy]) {
  g.setTransform(px / FLAT, 0, 0, px / FLAT, 0, 0); g.globalCompositeOperation = 'source-atop';
  const sh = g.createLinearGradient(50, 0, 150, FLAT); sh.addColorStop(0, 'rgba(255,244,214,0.16)'); sh.addColorStop(0.45, 'rgba(255,244,214,0)'); sh.addColorStop(1, 'rgba(24,12,6,0.26)'); g.fillStyle = sh; g.fillRect(0, 0, W, FLAT);
  // one glint of enamel, corner to corner (on the rifleman it is kept off his face)
  const gl = g.createLinearGradient(gx, gy, gx + 26, gy + 18); gl.addColorStop(0, 'rgba(255,248,225,0)'); gl.addColorStop(0.5, 'rgba(255,248,225,0.28)'); gl.addColorStop(1, 'rgba(255,248,225,0)'); g.fillStyle = gl; g.fillRect(0, 0, W, FLAT);
}
// Paint gone and bare tin showing, scorched, and at the worst shot through.
function age(g, type, wear, W) {
  const r = rng(type.length * 17 + type.charCodeAt(0) + wear);
  g.globalCompositeOperation = 'source-atop';
  if (wear > 1) { g.fillStyle = 'rgba(24,18,14,0.18)'; g.fillRect(0, 0, W, FLAT); }
  for (let i = 0; i < wear * 2; i++) { const x = 60 + r() * 136, y = 80 + r() * 120, d = 26 + r() * 20, b = g.createRadialGradient(x, y, 2, x, y, d); b.addColorStop(0, 'rgba(12,9,7,0.85)'); b.addColorStop(0.4, 'rgba(18,13,10,0.5)'); b.addColorStop(1, 'rgba(18,13,10,0)'); g.fillStyle = b; g.fillRect(x - d, y - d, d * 2, d * 2); }
  for (let i = 0; i < 6 + wear * 6; i++) {
    const x = 36 + r() * 184, y = 46 + r() * 176, q = 3 + r() * 5, a = []; for (let j = 0; j < 7; j++) { const w = (j / 7) * 6.283, d = q * (0.5 + r() * 0.8); a.push([x + Math.cos(w) * d * 1.4, y + Math.sin(w) * d]); }
    for (const [col, o] of [['#3a332b', 1], ['#b4b3a8', 0]]) { g.fillStyle = col; g.beginPath(); a.forEach(([u, v]) => g.lineTo(u + o, v + o)); g.closePath(); g.fill(); }
  }
  g.globalCompositeOperation = 'source-over';
}
// Cut it out: a dark line to hold the edge on pale paper, then a thin lip of bare tin, bright where it faces the light.
function cutOut(fig, px, wear, holes) {
  const w = fig.width, h = fig.height, S = px / FLAT, out = canvas(w, h), o = out.getContext('2d');
  const swell = (col, d, dx = 0, dy = 0) => { const c = canvas(w, h), q = c.getContext('2d'); q.drawImage(fig, 0, 0); q.globalCompositeOperation = 'source-in'; q.fillStyle = col; q.fillRect(0, 0, w, h); for (let a = 0; a < 24; a++) o.drawImage(c, (dx + Math.cos(a * Math.PI / 12) * d) * S, (dy + Math.sin(a * Math.PI / 12) * d) * S); };
  swell('#2a2119', 5.4); swell('#5a5142', 3, 1.2, 1.2); swell(wear > 1 ? '#c4b898' : '#e9dfc4', 2.7, -1.2, -1.2); swell(wear > 1 ? '#857d6b' : '#aaa28d', 2.3);
  o.drawImage(fig, 0, 0);
  if (holes) { o.globalCompositeOperation = 'destination-out'; for (const [x, y, q] of holes) { o.beginPath(); o.arc(x * S, y * S, q * S, 0, 7); o.fill(); } }
  return out;
}
const bare = {}; // the painted figures before cutting, kept because a worn piece starts from the same one
// wear: 0 fresh, 1 chipped, 2 holed and scorched. Enemy pieces face left.
export function paintFlat(type, side, wear = 0, px = FLAT) {
  const id = type + side + px, clean = (bare[id] = bare[id] || paintFigure(type, side, px));
  if (!wear) return cutOut(clean, px, 0);
  const c = canvas(px, px), g = c.getContext('2d'); g.drawImage(clean, 0, 0); g.setTransform(px / FLAT, 0, 0, px / FLAT, 0, 0); age(g, type, wear, FLAT);
  const r = rng(type.charCodeAt(0) * 3);
  return cutOut(c, px, wear, wear > 1 && [0, 1, 2].map(() => [88 + r() * 80, 100 + r() * 80, 4 + r() * 3]));
}
// layer: one of the three, or all of them together
export function paintBattery(layer = '', px = FLAT) {
  const c = canvas((px * GUN_W) / FLAT, px), g = c.getContext('2d'), p = paints('own');
  howitzer(tools(g, px, GUN_W, false, p, 12), p, layer);
  lightUp(g, px, GUN_W, [170, 120]);
  return cutOut(c, px, 0);
}
// The shadow a piece throws on the table: its outline, soft, and fainter the further it falls from the feet. flat: the
// finished piece. Laid out by shadowOn() in campaignBoard.js.
export function paintFlatShadow(flat) {
  const H = 128, W = Math.round((H * flat.width) / flat.height), c = canvas(W, H), g = c.getContext('2d');
  // the outline itself is drawn off the sheet: only its blurred shadow falls on it
  g.shadowColor = '#1a110a'; g.shadowBlur = 4; g.shadowOffsetX = W * 2; g.drawImage(flat, -W * 2, 0, W, H);
  g.shadowColor = 'transparent'; g.globalCompositeOperation = 'destination-in';
  const f = g.createLinearGradient(0, H, 0, 0); f.addColorStop(0, 'rgba(0,0,0,1)'); f.addColorStop(1, 'rgba(0,0,0,0.75)'); g.fillStyle = f; g.fillRect(0, 0, W, H);
  return c;
}
// A town's flag. Ours is square-ended with a pale bar; theirs is darker, with their diamond (and the view cuts its tail).
export function paintFlag(side) {
  const W = 128, H = 78, c = canvas(W, H), g = c.getContext('2d'), own = side === 'own';
  g.fillStyle = own ? '#41689c' : '#74201a'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#e4d9ba';
  if (own) { g.fillRect(0, 30, W, 18); g.fillStyle = '#223f63'; g.fillRect(0, 0, 44, H); } else { g.beginPath(); g.moveTo(46, 10); g.lineTo(76, 39); g.lineTo(46, 68); g.lineTo(16, 39); g.fill(); g.fillStyle = '#2a1513'; g.fillRect(28, 33, 36, 12); }
  for (let i = 0; i < 4; i++) { const x = 18 + i * 32, f = g.createLinearGradient(x - 14, 0, x + 14, 0); f.addColorStop(0, 'rgba(20,10,5,0)'); f.addColorStop(0.5, 'rgba(20,10,5,0.2)'); f.addColorStop(1, 'rgba(20,10,5,0)'); g.fillStyle = f; g.fillRect(x - 14, 0, 28, H); }
  return c;
}
// The count on a base: a small enamel plate. Ours is cream with round corners, theirs dark with pointed ends. side 'lost':
// the red one that says a piece has gone.
export function paintPlate(text, side) {
  const W = 140, H = 90, c = canvas(W, H), g = c.getContext('2d'), own = side !== 'foe', lost = side === 'lost';
  const plate = (q) => { g.beginPath(); if (own) g.roundRect(q, q, W - 2 * q, H - 2 * q, 22 - q); else { const t = 26 - q * 0.4; g.moveTo(q, H / 2); g.lineTo(q + t, q); g.lineTo(W - q - t, q); g.lineTo(W - q, H / 2); g.lineTo(W - q - t, H - q); g.lineTo(q + t, H - q); g.closePath(); } };
  plate(2); g.fillStyle = lost ? '#f6efd9' : own ? '#1c3354' : '#efe4c4'; g.fill();
  plate(9); g.fillStyle = lost ? '#b3211a' : own ? '#efe4c4' : '#4a130e'; g.fill();
  g.fillStyle = own && !lost ? '#1d1812' : '#f6efd9'; g.font = `700 ${text.length > 1 ? 66 : 80}px ${TYPE}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, W / 2, H / 2 + 5);
  g.lineWidth = 3; g.strokeStyle = g.fillStyle; g.strokeText(text, W / 2, H / 2 + 5); // a stouter figure than the typewriter's, to be read at arm's length
  return c;
}
// The row of pieces on the card that ends a campaign. Won: ours drawn up between two of their flags. Lost: ours shot up and
// knocked over, and one of theirs standing under his flag. pic(type, side, wear): the picture of a piece.
export function paintRow(c, result, pic) {
  const g = c.getContext('2d'), W = c.width, H = c.height, won = result === 'win', floor = H - 6;
  g.clearRect(0, 0, W, H);
  const put = (img, x, size, turn = 0) => { // x: the middle of its feet; turn: how far it has gone over, in radians
    g.save(); g.translate(x, floor); g.fillStyle = 'rgba(40,26,14,0.28)'; g.beginPath(); g.ellipse(turn ? Math.sign(turn) * size * 0.42 : size * 0.1, -2, size * 0.48, 6, 0, 0, 7); g.fill();
    if (turn) g.translate(0, -size * 0.2); g.rotate(turn); g.drawImage(img, -size / 2, -size * 0.95, size, size); g.restore();
  };
  const flag = (side, x) => { g.fillStyle = '#6b4a20'; g.fillRect(x - 2, 4, 5, floor - 4); g.drawImage(paintFlag(side), x + 3, 6, 74, 45); };
  if (won) { flag('own', 80); flag('own', W - 150); ['INF', 'TNK', 'BMB', 'AA', 'BOAT'].forEach((t, i) => put(pic(t, 'own', 0), W / 2 + (i - 2) * 142, 116)); }
  else { flag('foe', W - 190); put(pic('INF', 'foe', 0), W - 250, 116); [['TNK', 190, 0.5], ['INF', 370, -1.45], ['AA', 560, 1.2]].forEach(([t, x, turn]) => put(pic(t, 'own', 2), x, 112, turn)); }
}
