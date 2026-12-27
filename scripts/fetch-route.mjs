// Rebuilds src/route/alignment.json from OpenStreetMap (ODbL, © OpenStreetMap contributors).
// Coordinates are metres east/north of the Kashmere Gate stop.
import { writeFileSync } from 'node:fs';

const RELATION = 447210; // Yellow Line, Samaypur Badli -> Millennium City Centre
const STOPS = [
  ['Kashmere Gate', 28.6674784, 77.2282467],
  ['Chandni Chowk', 28.6584207, 77.230366],
  ['Chawri Bazar', 28.6492513, 77.2265435],
  ['New Delhi', 28.6434826, 77.2227421],
  ['Rajiv Chowk', 28.6327591, 77.2196877],
  ['Patel Chowk', 28.6229537, 77.2140587],
  ['Central Secretariat', 28.6158726, 77.2123897],
];
const LEAD = 260, TAIL = 200; // metres of track kept beyond the end stations

const query = `[out:json][timeout:90];relation(${RELATION});out body;way(r)["railway"="subway"](28.605,77.195,28.675,77.24);out body geom;`;
const res = await fetch('https://overpass-api.de/api/interpreter', {
  method: 'POST',
  headers: { 'User-Agent': 'metro-sim-route/0.1', 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ data: query }),
});
if (!res.ok) throw new Error(`Overpass returned ${res.status}`);
const { elements } = await res.json();

const [, lat0, lon0] = STOPS[0];
const kx = 111320 * Math.cos((28.64 * Math.PI) / 180), ky = 110850;
const xy = (lat, lon) => [(lon - lon0) * kx, (lat - lat0) * ky];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

const segs = elements.filter((e) => e.type === 'way')
  .map((w) => w.geometry.map((p) => xy(p.lat, p.lon)))
  .map((g) => (g[0][1] > g.at(-1)[1] ? g : g.reverse()))
  .sort((a, b) => b[0][1] - a[0][1]);
const line = [...segs[0]];
for (const g of segs.slice(1)) {
  const gap = dist(line.at(-1), g[0]);
  if (gap > 5) throw new Error(`Track has a ${gap.toFixed(0)} m gap`);
  line.push(...g.slice(1));
}
const s = [0];
for (let i = 1; i < line.length; i++) s.push(s[i - 1] + dist(line[i - 1], line[i]));
const at = (c) => {
  let i = 0;
  while (i < s.length - 2 && s[i + 1] < c) i++;
  const t = (c - s[i]) / (s[i + 1] - s[i] || 1);
  return [0, 1].map((k) => line[i][k] + t * (line[i + 1][k] - line[i][k]));
};
const chainage = (p) => {
  let best = [Infinity, 0];
  for (let i = 0; i < line.length - 1; i++) {
    const [a, b] = [line[i], line[i + 1]], L = dist(a, b);
    if (!L) continue;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / L ** 2));
    const d = dist(p, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
    if (d < best[0]) best = [d, s[i] + t * L];
  }
  return best[1];
};
const stops = STOPS.map(([name, lat, lon]) => [name, chainage(xy(lat, lon))]);
const origin = stops[0][1];
const from = origin - LEAD, to = stops.at(-1)[1] + TAIL, STEP = 10;
const raw = [];
for (let c = from; c <= to + 1e-6; c += STEP) raw.push(at(c));
// OSM vertices are sparse, so soften the corners into drivable curves (Gaussian, ~35 m).
const W = 10, SIGMA = 3.5;
const pts = raw.map((_, i) => {
  let x = 0, y = 0, w = 0;
  for (let k = -W; k <= W; k++) {
    let j = i + k, p;
    if (j < 0) p = raw[0].map((v, d) => 2 * v - raw[-j][d]);
    else if (j >= raw.length) { const n = raw.length - 1; p = raw[n].map((v, d) => 2 * v - raw[2 * n - j][d]); }
    else p = raw[j];
    const g = Math.exp(-(k * k) / (2 * SIGMA * SIGMA));
    x += p[0] * g; y += p[1] * g; w += g;
  }
  return [+(x / w).toFixed(2), +(y / w).toFixed(2)];
});
writeFileSync(new URL('../src/route/alignment.json', import.meta.url), JSON.stringify({
  source: 'OpenStreetMap contributors, ODbL 1.0, relation ' + RELATION,
  startChainage: -LEAD, step: STEP,
  stations: stops.map(([name, c]) => ({ name, chainage: +(c - origin).toFixed(1) })),
  points: pts,
}));
console.log(stops.map(([n, c]) => `${n}: ${(c - origin).toFixed(0)}`).join('\n'), '\npoints', pts.length);
