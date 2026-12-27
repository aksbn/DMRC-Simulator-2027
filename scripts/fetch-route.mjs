// Rebuilds src/route/alignment.json from OpenStreetMap (ODbL, © OpenStreetMap contributors).
// Coordinates are metres east/north of the first station, Samaypur Badli.
import { writeFileSync } from 'node:fs';

const RELATION = 447210; // Yellow Line, Samaypur Badli -> Millennium City Centre
// Our name, then the name to look for in OpenStreetMap where it differs.
const STOPS = [
  ['Samaypur Badli'], ['Rohini Sector 18, 19'], ['Haiderpur Badli Mor'], ['Jahangirpuri', 'Jahangirpuri|Jahangir Puri'], ['Adarsh Nagar'],
  ['Azadpur', 'Azadpur \\(Yellow|^Azadpur$'], ['Model Town'], ['Guru Tegh Bahadur Nagar', 'GTB Nagar|Guru Teg'], ['Vishwavidyalaya', 'Vishwa ?Vidyalaya'],
  ['Vidhan Sabha'], ['Civil Lines'], ['Kashmere Gate'], ['Chandni Chowk'], ['Chawri Bazar', 'Chawri'], ['New Delhi', '^New Delhi$'], ['Rajiv Chowk'],
  ['Patel Chowk'], ['Central Secretariat'], ['Udyog Bhawan', 'Udyog Bha|Seva Teerth'], ['Lok Kalyan Marg', 'Lok Kalyan|Race Course'], ['Jor Bagh', 'Jor ?Bagh'],
  ['Dilli Haat - INA', 'INA'], ['AIIMS', 'A\\.?I\\.?I\\.?M'], ['Green Park'], ['Hauz Khas'], ['Malviya Nagar'], ['Saket'], ['Qutab Minar', 'Qut[au]b Minar'],
  ['Chhatarpur', 'Chh?att?arpur'], ['Sultanpur'], ['Ghitorni'], ['Arjan Garh', 'Arjan ?Garh'], ['Guru Dronacharya'], ['Sikanderpur', 'Sikand[ea]rpur'],
  ['MG Road', 'M\\.? ?G\\.? Road'], ['IFFCO Chowk'], ['Millennium City Centre Gurugram', 'Millennium City|HUDA City'],
];
const LEAD = 260, TAIL = 200, STEP = 10; // metres kept beyond the end stations; sample spacing

const ask = async (data) => {
  const res = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST',
    headers: { 'User-Agent': 'metro-sim-route/0.1', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ data: `[out:json][timeout:120];${data}` }),
  });
  if (!res.ok) throw new Error(`Overpass returned ${res.status}`);
  return (await res.json()).elements;
};
const track = await ask(`relation(${RELATION});out body;way(r)["railway"];out body geom;`);
const nodes = await ask('(node["railway"~"stop|station"](28.44,77.05,28.76,77.25);node["public_transport"~"stop_position|station"]["subway"="yes"](28.44,77.05,28.76,77.25););out;');

const lat0 = 28.7446, lon0 = 77.1383;
const kx = 111320 * Math.cos((28.6 * Math.PI) / 180), ky = 110850;
const xy = (lat, lon) => [(lon - lon0) * kx, (lat - lat0) * ky];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

const ways = new Map(track.filter((e) => e.type === 'way').map((w) => [w.id, w.geometry.map((p) => xy(p.lat, p.lon))]));
let line = [];
for (const m of track.find((e) => e.type === 'relation').members) {
  let g = m.type === 'way' && ways.get(m.ref);
  if (!g) continue;
  if (!line.length) { line = g[0][1] > g.at(-1)[1] ? [...g] : [...g].reverse(); continue; }
  const end = line.at(-1);
  if (dist(end, g.at(-1)) < dist(end, g[0])) g = [...g].reverse();
  if (dist(end, g[0]) > 30) throw new Error(`Way ${m.ref} leaves a ${dist(end, g[0]).toFixed(0)} m gap`);
  line.push(...g.slice(dist(end, g[0]) < 1 ? 1 : 0));
}
const s = [0];
for (let i = 1; i < line.length; i++) s.push(s[i - 1] + dist(line[i - 1], line[i]));
const at = (c) => {
  let lo = 0, hi = s.length - 2;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (s[m] <= c) lo = m; else hi = m - 1; }
  const t = (c - s[lo]) / (s[lo + 1] - s[lo] || 1); // runs on straight past either end
  return [0, 1].map((k) => line[lo][k] + t * (line[lo + 1][k] - line[lo][k]));
};
const nearest = (p) => {
  let best = [Infinity, 0];
  for (let i = 0; i < line.length - 1; i++) {
    const [a, b] = [line[i], line[i + 1]], L = dist(a, b);
    if (!L) continue;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / L ** 2));
    const d = dist(p, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
    if (d < best[0]) best = [d, s[i] + t * L];
  }
  return best;
};
const stops = STOPS.map(([name, pattern]) => {
  const re = new RegExp(pattern ?? name, 'i');
  const near = nodes.filter((n) => re.test(n.tags?.name ?? '')).map((n) => nearest(xy(n.lat, n.lon))).filter(([d]) => d < 90).sort((a, b) => a[0] - b[0]);
  if (!near.length) throw new Error(`No stop found for ${name}`);
  return [name, near[0][1]];
});
for (let i = 1; i < stops.length; i++) if (stops[i][1] - stops[i - 1][1] < 500) throw new Error(`${stops[i][0]} is out of order or too close`);

const origin = stops[0][1], from = origin - LEAD, to = stops.at(-1)[1] + TAIL;
const raw = [];
for (let c = from; c <= to + 1e-6; c += STEP) raw.push(at(c));
// OSM vertices are sparse, so soften the corners into drivable curves (Gaussian, about 35 m).
const W = 10, SIGMA = 3.5;
const pts = raw.map((_, i) => {
  let x = 0, y = 0, w = 0;
  for (let k = -W; k <= W; k++) {
    const j = i + k, n = raw.length - 1;
    const p = j < 0 ? raw[0].map((v, d) => 2 * v - raw[-j][d]) : j > n ? raw[n].map((v, d) => 2 * v - raw[2 * n - j][d]) : raw[j];
    const g = Math.exp(-(k * k) / (2 * SIGMA * SIGMA));
    x += p[0] * g; y += p[1] * g; w += g;
  }
  return [+(x / w).toFixed(2), +(y / w).toFixed(2)];
});
writeFileSync(new URL('../src/route/alignment.json', import.meta.url), JSON.stringify({
  source: `OpenStreetMap contributors, ODbL 1.0, relation ${RELATION}`,
  startChainage: -LEAD, step: STEP,
  stations: stops.map(([name, c]) => ({ name, chainage: +(c - origin).toFixed(1) })),
  points: pts,
}));
console.log(stops.map(([n, c], i) => `${String(i + 1).padStart(2)} ${n.padEnd(32)} ${(c - origin).toFixed(0).padStart(6)}  ${i ? (c - stops[i - 1][1]).toFixed(0) : ''}`).join('\n'), '\npoints', pts.length);
