import * as THREE from 'three';
import { STATIONS, TRAIN } from '../route/yellowLine';

/*
 * The moulded nose and the painted markings of a Delhi Metro Line 2 (Yellow Line) train, drawn from photographs.
 * MARKS turns the operator's emblem and the builder's name on or off: they are trademarks, so switch them off, or get
 * permission, before publishing this anywhere.
 */
export const MARKS = true;
export const YELLOW = '#f3bd12';

export type XY = readonly [number, number];
/** Where the straight body ends and the nose begins, metres from the middle of the coach. */
export const SIDE_END = 10.05;
const FRONT = 0.96, SOFT = 3.3, CENTRE: XY = [0, 1.95];

/** Roof line shared by body and nose, left to right. */
const roofPoints: XY[] = [
  [-1.55, 3.33], [-1.49, 3.52], [-1.36, 3.69], [-1.15, 3.79], [-0.78, 3.835],
  [0, 3.85], [0.78, 3.835], [1.15, 3.79], [1.36, 3.69], [1.49, 3.52], [1.55, 3.33],
];
export const ROOF: XY[] = new THREE.SplineCurve(roofPoints.map(([x, y]) => new THREE.Vector2(x, y))).getPoints(32).map((p): XY => [p.x, p.y]);
const ring: XY[] = (() => {
  const corners: XY[] = [...ROOF, [1.6, 2.09], [TRAIN.width / 2, 1.1], [1.585, 0.8], [1.52, 0.6], [1.36, 0.49], [1.1, 0.45], [0, 0.44], [-1.1, 0.45], [-1.36, 0.49], [-1.52, 0.6], [-1.585, 0.8], [-1.6, 1.1], [-1.6, 2.09]];
  const out: XY[] = [];
  corners.forEach((a, i) => { const b = corners[(i + 1) % corners.length], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.09)); for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); });
  return out;
})();

/** Distance from the centre to the outline in the direction of (x, y). */
function reach(dx: number, dy: number) {
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], ax = a[0] - CENTRE[0], ay = a[1] - CENTRE[1], ex = b[0] - a[0], ey = b[1] - a[1];
    const d = dx * ey - dy * ex; if (Math.abs(d) < 1e-9) continue;
    const t = (ax * ey - ay * ex) / d, u = (ax * dy - ay * dx) / d;
    if (t > 0 && u >= -1e-6 && u <= 1 + 1e-6) return t;
  }
  return 1.6;
}
const flatness = (s: number) => Math.pow(Math.max(0, 1 - Math.pow(Math.min(1, s), SOFT)), 1 / SOFT);
const depth = (y: number, flat: number) => -SIDE_END - (FRONT - 0.12 * Math.pow(Math.max(0, y - 1.75), 1.25)) * flat;

/** The nose surface: how far forward it is at a point of the front view. */
export function noseZ(x: number, y: number) {
  const dx = x - CENTRE[0], dy = y - CENTRE[1], l = Math.hypot(dx, dy);
  return depth(y, l < 1e-6 ? 1 : flatness(l / reach(dx / l, dy / l)));
}

const STEPS = 30;
/** Rings from the middle of the nose out to where it meets the body, with the distance travelled along the surface. */
function spoke(dx: number, dy: number, r: number) {
  const out: { x: number; y: number; z: number; along: number }[] = [];
  let along = 0;
  for (let i = 0; i <= STEPS; i++) {
    const s = Math.pow(Math.sin((i / STEPS) * Math.PI / 2), 2 / SOFT), x = CENTRE[0] + dx * r * s, y = CENTRE[1] + dy * r * s, z = depth(y, i === STEPS ? 0 : flatness(s)), was = out[i - 1];
    if (was) along += Math.hypot(x - was.x, y - was.y, z - was.z);
    out.push({ x, y, z, along });
  }
  return out;
}

// The paint is laid out flat: each point sits as far from the middle as it is along the surface.
const SHEET = { half: 2.42, low: -0.4, high: 4.8, k: 480 };
const toU = (x: number) => (SHEET.half - x) / (2 * SHEET.half), toV = (y: number) => (y - SHEET.low) / (SHEET.high - SHEET.low);
function unrolled(x: number, y: number): XY {
  const dx = x - CENTRE[0], dy = y - CENTRE[1], l = Math.hypot(dx, dy); if (l < 1e-6) return CENTRE;
  const ux = dx / l, uy = dy / l, s = spoke(ux, uy, reach(ux, uy));
  let i = 1; while (i < s.length - 1 && Math.hypot(s[i].x - CENTRE[0], s[i].y - CENTRE[1]) < l) i++;
  const a = s[i - 1], b = s[i], ra = Math.hypot(a.x - CENTRE[0], a.y - CENTRE[1]), rb = Math.hypot(b.x - CENTRE[0], b.y - CENTRE[1]), along = a.along + (b.along - a.along) * Math.min(1, (l - ra) / Math.max(rb - ra, 1e-6));
  return [CENTRE[0] + ux * along, CENTRE[1] + uy * along];
}

export function noseShell(): THREE.BufferGeometry {
  const position: number[] = [], uv: number[] = [], index: number[] = [], n = ring.length;
  for (const [x, y] of ring) {
    const dx = x - CENTRE[0], dy = y - CENTRE[1], r = Math.hypot(dx, dy);
    for (const p of spoke(dx / r, dy / r, r)) { position.push(p.x, p.y, p.z); uv.push(toU(CENTRE[0] + (dx / r) * p.along), toV(CENTRE[1] + (dy / r) * p.along)); }
  }
  const row = STEPS + 1;
  for (let i = 0; i < n; i++) for (let k = 0; k < STEPS; k++) { const a = i * row + k, b = ((i + 1) % n) * row + k; if (k > 0) index.push(a, a + 1, b); index.push(b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index); g.computeVertexNormals();
  // The rings share one point in the middle.
  const normal = g.getAttribute('normal'); for (let i = 0; i < n; i++) normal.setXYZ(i * row, 0, 0, -1);
  return g;
}

/** The operator's round emblem, to the proportions of the supplied artwork: a ring, two level bars and the slanting stroke joining them. */
export function emblem(g: CanvasRenderingContext2D, x: number, y: number, r: number, red = '#c1272d') {
  // The artwork is a 960 unit square with its centre at 480.
  g.save(); g.translate(x, y); g.scale(r / 480, r / 480); g.translate(-480, -480); g.fillStyle = red;
  g.beginPath(); g.arc(480, 480, 480, 0, Math.PI * 2); g.arc(480, 480, 394, 0, Math.PI * 2, true); g.fill();
  g.beginPath(); g.arc(480, 480, 440, 0, Math.PI * 2); g.clip();
  if (MARKS) {
    g.fillRect(0, 294.5, 960, 76.5); g.fillRect(0, 572.5, 960, 76.5);
    g.beginPath(); g.moveTo(524, 370); g.lineTo(636, 370); g.quadraticCurveTo(626, 371, 620, 377); g.lineTo(409, 574); g.lineTo(306, 574); g.closePath(); g.fill();
  } else g.fillRect(0, 420, 960, 120);
  g.restore();
}
const FACE = '"Arial Rounded MT Bold", "Helvetica Neue", Arial, sans-serif';

/** Outline of one half of the windscreen: across from the middle, and up from the rails. */
export const WINDSCREEN: XY[] = [[0.525, 3.41], [1.195, 3.34], [1.075, 2.06], [0.525, 2.06]];
/** Paint and gloss for the whole nose. Points are given as seen from the front: x to the viewer's right. */
export function nosePaint() {
  const { half, low, high, k } = SHEET, W = Math.round(2 * half * k), H = Math.round((high - low) * k);
  const make = (scale: number) => { const c = document.createElement('canvas'); c.width = W * scale; c.height = H * scale; const g = c.getContext('2d')!; g.scale(scale, scale); return { c, g }; };
  const colour = make(1), gloss = make(0.5), g = colour.g, q = gloss.g;
  const at = (x: number, y: number): XY => { const [ux, uy] = unrolled(-x, y); return [(half + -ux) * k, (high - uy) * k]; };
  /** A shape whose straight sides follow the curved surface. */
  const path = (ctx: CanvasRenderingContext2D, points: XY[], r = 0) => {
    const fine: XY[] = [], n = points.length;
    points.forEach((p, i) => {
      const a = points[(i + n - 1) % n], b = points[(i + 1) % n], cut = (o: XY): XY => { const l = Math.hypot(o[0] - p[0], o[1] - p[1]), t = Math.min(0.5, r / l); return [p[0] + (o[0] - p[0]) * t, p[1] + (o[1] - p[1]) * t]; };
      const u = cut(a), v = cut(b); for (let j = 0; j <= 6; j++) { const t = j / 6, s = 1 - t; fine.push([s * s * u[0] + 2 * s * t * p[0] + t * t * v[0], s * s * u[1] + 2 * s * t * p[1] + t * t * v[1]]); }
    });
    ctx.beginPath();
    fine.forEach((p, i) => { const o = fine[(i + 1) % fine.length], m = Math.max(1, Math.ceil(Math.hypot(o[0] - p[0], o[1] - p[1]) / 0.08)); for (let j = 0; j < m; j++) { const s = at(p[0] + ((o[0] - p[0]) * j) / m, p[1] + ((o[1] - p[1]) * j) / m); if (i + j === 0) ctx.moveTo(...s); else ctx.lineTo(...s); } });
    ctx.closePath();
  };
  const fill = (points: XY[], paint: string | CanvasGradient, rough: number, r = 0) => { path(g, points, r); g.fillStyle = paint; g.fill(); path(q, points, r); const v = Math.round(rough * 255); q.fillStyle = `rgb(0 ${v} 0)`; q.fill(); };
  const line = (points: XY[], width: number, paint: string) => { g.beginPath(); points.forEach((p, i) => { const o = points[Math.min(points.length - 1, i + 1)], m = Math.max(1, Math.ceil(Math.hypot(o[0] - p[0], o[1] - p[1]) / 0.08)); for (let j = 0; j < m; j++) { const s = at(p[0] + ((o[0] - p[0]) * j) / m, p[1] + ((o[1] - p[1]) * j) / m); if (i + j === 0) g.moveTo(...s); else g.lineTo(...s); } }); g.lineTo(...at(...points[points.length - 1])); g.lineWidth = width * k; g.strokeStyle = paint; g.stroke(); };
  const word = (t: string, x: number, y: number, size: number, paint: string, font = FACE, weight = 800) => { g.fillStyle = paint; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `${weight} ${size * k}px ${font}`; g.fillText(t, ...at(x, y)); };
  const flip = (points: XY[], m: number): XY[] => points.map(([x, y]) => [x * m, y]);

  // Pale moulding, a little dirtier towards the track.
  g.fillStyle = '#ccd1d4'; g.fillRect(0, 0, W, H); q.fillStyle = 'rgb(0 92 0)'; q.fillRect(0, 0, W, H);
  const dirt = g.createLinearGradient(0, at(0, 1.5)[1], 0, at(0, 0.5)[1]); dirt.addColorStop(0, 'rgb(92 84 72 / 0)'); dirt.addColorStop(1, 'rgb(92 84 72 / 0.38)'); g.fillStyle = dirt; g.fillRect(0, 0, W, H);
  // Emergency door in the middle.
  fill([[-0.49, 3.43], [0.49, 3.43], [0.5, 1.2], [-0.5, 1.2]], '#d6dadc', 0.33, 0.05);
  line([[-0.5, 1.2], [-0.49, 3.43], [0.49, 3.43], [0.5, 1.2], [-0.5, 1.2]], 0.012, '#4b5155');
  for (const s of [-1, 1]) {
    line([[s * 0.5, 1.2], [s * 1.55, 1.2]], 0.01, '#5d6468'); line([[s * 0.5, 1.2], [s * 0.5, 0.45]], 0.01, '#5d6468');
    // Windscreen, with the lamp cluster below it.
    fill(flip([[0.495, 3.45], [1.24, 3.37], [1.075, 1.665], [0.495, 1.665]], s), '#07090a', 0.12, 0.07);
    fill(flip([[0.525, 3.41], [1.195, 3.34], [1.075, 2.06], [0.525, 2.06]], s), '#141b1f', 0.05, 0.06);
    // The glass itself is an opening; the train puts a pane behind it.
    path(g, flip(WINDSCREEN.map(([x, y]): XY => [x + (x > 1 ? -0.005 : 0.005), y + (y > 3 ? -0.005 : 0.005)]), s), 0.06); g.globalCompositeOperation = 'destination-out'; g.fill(); g.globalCompositeOperation = 'source-over';
    fill(flip([[0.505, 1.985], [1.098, 1.985], [1.07, 1.675], [0.505, 1.675]], s), '#d63a1e', 0.28, 0.035);
    for (const x of LAMPS) {
      const c = at(s * x, LAMP_Y), dot = (r: number, paint: string) => { g.beginPath(); g.arc(c[0], c[1], r * k, 0, 7); g.fillStyle = paint; g.fill(); };
      dot(0.092, '#3a1510'); dot(0.084, '#767d80'); dot(0.07, '#5d6467'); dot(0.03, '#7f878a'); q.beginPath(); q.arc(c[0], c[1], 0.09 * k, 0, 7); q.fillStyle = 'rgb(0 26 0)'; q.fill();
    }
    word('8', s * 1.405, 2.5, 0.62, YELLOW);
    // Skirt joint and lifting points.
    line([[s * 0.62, 0.66], [s * 1.5, 0.66]], 0.007, 'rgb(60 66 70 / 0.6)');
  }
  // Dark panels for the two destination displays; the words are laid over them.
  for (const x of [-0.86, 0.86]) fill([[x - 0.285, 3.335], [x + 0.285, 3.335], [x + 0.275, 3.155], [x - 0.275, 3.155]], '#0c0f10', 0.1, 0.01);
  // Marker lamp above the door.
  fill([[-0.135, 3.7], [0.135, 3.7], [0.135, 3.52], [-0.135, 3.52]], '#14181a', 0.2, 0.03); fill([[-0.098, 3.665], [0.098, 3.665], [0.098, 3.555], [-0.098, 3.555]], '#ff8d1e', 0.2, 0.012);
  emblem(g, ...at(0, 2.42), 0.285 * k);
  if (MARKS) word('BOMBARDIER', 0, 1.6, 0.088, '#15181a', '"Helvetica Neue", Arial, sans-serif', 800);
  // Train number at the foot of the door, the same as on the driver's desk.
  word('YL 27', 0, 1.125, 0.07, '#2a2f32', '"Helvetica Neue", Arial, sans-serif', 700);
  // Opening for the coupler.
  path(g, [[-0.5, 1.06], [0.5, 1.06], [0.5, 0.2], [-0.5, 0.2]], 0.05); g.globalCompositeOperation = 'destination-out'; g.fill(); g.globalCompositeOperation = 'source-over';

  const map = new THREE.CanvasTexture(colour.c), roughnessMap = new THREE.CanvasTexture(gloss.c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = roughnessMap.anisotropy = 16;
  return { map, roughnessMap };
}
/** Two lamps a side. Going forward the outer one is lit; at the tail the inner one shows red. */
export const LAMPS = [0.67, 0.915], LAMP_Y = 1.83;

/** Side markings: the emblem between chevrons, and the coach-count figure on the windows. */
export const DECALS = { emblem: { u: [0, 1], v: [0.55, 1], w: 1.42, h: 0.64 }, eight: { u: [0, 0.4], v: [0, 0.5], w: 0.44, h: 0.55 } } as const;
export function decalSheet() {
  const c = document.createElement('canvas'); c.width = c.height = 1024; const g = c.getContext('2d')!;
  g.fillStyle = 'rgb(243 189 18 / 0.004)'; g.fillRect(0, 0, 1024, 1024);
  const m = 1024 / DECALS.emblem.w, y = 0.225 * 1024;
  emblem(g, 512, y, 0.25 * m);
  g.strokeStyle = YELLOW; g.lineWidth = 0.045 * m; g.lineJoin = 'miter';
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const x = 512 + s * (0.36 + i * 0.095) * m, h = 0.092 * m; g.beginPath(); g.moveTo(x, y - h); g.lineTo(x + s * 0.062 * m, y); g.lineTo(x, y + h); g.stroke(); }
  g.fillStyle = YELLOW; g.font = `800 470px ${FACE}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('8', 205, 780);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 16; return map;
}

let womens: THREE.Texture | undefined;
/** The pink sign of the coach reserved for women, in Hindi and English. */
export function womensSign() {
  if (womens) return womens; const c = document.createElement('canvas'); c.width = 1024; c.height = 768; const g = c.getContext('2d')!; g.fillStyle = '#d3257a'; g.fillRect(0, 0, 1024, 768); g.strokeStyle = '#ffffff'; g.lineWidth = 14; g.strokeRect(26, 26, 972, 716); g.fillStyle = '#ffffff';
  // A plain figure in a dress.
  g.beginPath(); g.arc(200, 214, 62, 0, 7); g.fill(); g.beginPath(); g.moveTo(152, 294); g.lineTo(248, 294); g.lineTo(312, 530); g.lineTo(88, 530); g.closePath(); g.fill(); for (const x of [150, 214]) g.fillRect(x, 526, 36, 122);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 128px "Kohinoor Devanagari", "Noto Sans Devanagari", Arial, sans-serif'; g.fillText('केवल', 660, 200); g.fillText('महिलाएं', 660, 348); g.font = '800 104px "Helvetica Neue", Arial, sans-serif'; g.fillText('WOMEN', 660, 500); g.fillText('ONLY', 660, 618);
  womens = new THREE.CanvasTexture(c); womens.colorSpace = THREE.SRGBColorSpace; womens.anisotropy = 16; return womens;
}

/** Outlines of the destination displays, Hindi on the viewer's left and English on the right. Across as seen from the front. */
export const DISPLAYS = [-0.86, 0.86].map((x) => ({ x, y: 3.245, w: 0.535, h: 0.158 }));
const boards = new Map<number, THREE.Material>();
/** Splits a name over two rows of about the same length. */
const rows = (t: string) => { const w = t.split(' '); if (t.length < 13 || w.length < 2) return [t]; let best = 1, gap = Infinity; for (let i = 1; i < w.length; i++) { const d = Math.abs(w.slice(0, i).join(' ').length - w.slice(i).join(' ').length); if (d < gap) { gap = d; best = i; } } return [w.slice(0, best).join(' '), w.slice(best).join(' ')]; };
/** Amber lamps spelling a station's name: Hindi in the left half of the picture, English in the right. */
export function destinationBoard(station: number) {
  let m = boards.get(station); if (m) return m; const s = STATIONS[station], W = 1024, H = 302, c = document.createElement('canvas'); c.width = W * 2; c.height = H; const g = c.getContext('2d')!; g.fillStyle = '#0a0c0d'; g.fillRect(0, 0, W * 2, H); g.fillStyle = '#ffab2e'; g.textAlign = 'center'; g.textBaseline = 'middle';
  [[s.hindi, '"Kohinoor Devanagari", "Noto Sans Devanagari", Arial, sans-serif'], [s.name.toUpperCase(), '"Helvetica Neue", Arial, sans-serif']].forEach(([text, font], k) => { const list = rows(text), size = list.length > 1 ? 128 : 190; list.forEach((t, i) => { g.font = `700 ${size}px ${font}`; g.fillText(t, W * (k + 0.5), H * (list.length > 1 ? 0.27 + 0.48 * i : 0.52), W * 0.94); }); });
  // The grid between the lamps.
  g.fillStyle = 'rgba(10,12,13,.5)'; for (let x = 0; x < W * 2; x += 10) g.fillRect(x, 0, 2.5, H); for (let y = 0; y < H; y += 10) g.fillRect(0, y, W * 2, 2.5);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 16; m = new THREE.MeshBasicMaterial({ map, color: new THREE.Color(1.25, 1.2, 1.1), toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }); boards.set(station, m); return m;
}
