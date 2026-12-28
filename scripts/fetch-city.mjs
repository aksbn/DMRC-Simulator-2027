// Rebuilds src/route/city.json: the real buildings, side roads, greenery and water beside the open parts of the line.
// Source: OpenStreetMap (ODbL, © OpenStreetMap contributors). Coordinates are decimetres in world axes (x east, z south).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const line = JSON.parse(readFileSync(new URL('../src/route/alignment.json', import.meta.url)));
const lat0 = 28.7446, lon0 = 77.1383, kx = 111320 * Math.cos((28.6 * Math.PI) / 180), ky = 110850;
const START = line.startChainage, STEP = line.step, BLOCK = 120, REACH = 175;
const OPEN = [[START, 9335], [31820, START + (line.points.length - 1) * STEP]];
const pts = line.points.map(([x, y]) => [x, -y]);
const world = (p) => [(p.lon - lon0) * kx, -(p.lat - lat0) * ky];

const cache = process.argv[2]; // optional folder that keeps the raw answers between runs
async function ask(name, from, to) {
  const file = cache && `${cache}/${name}.json`;
  if (file && existsSync(file)) return JSON.parse(readFileSync(file));
  const along = [];
  for (let i = Math.max(0, Math.round((from - START) / STEP)); i < pts.length && START + i * STEP <= to; i += 12) along.push(`${(lat0 - pts[i][1] / ky).toFixed(5)},${(lon0 + pts[i][0] / kx).toFixed(5)}`);
  const L = along.join(','), near = `(around:${REACH},${L})`;
  const data = `[out:json][timeout:170];(way["building"]${near};relation["building"]${near};way["highway"]${near};way["natural"~"water|wood|scrub"]${near};way["landuse"]${near};way["leisure"]${near};way["waterway"]${near};node["natural"="tree"](around:120,${L}););out body geom;`;
  const res = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', headers: { 'User-Agent': 'metro-sim-route/0.1' }, body: new URLSearchParams({ data }) });
  if (!res.ok) throw new Error(`Overpass returned ${res.status}`);
  const { elements } = await res.json();
  if (file) { mkdirSync(cache, { recursive: true }); writeFileSync(file, JSON.stringify(elements)); }
  return elements;
}

/** Chainage of the nearest point of the line, and distance right of it. */
function place([x, z]) {
  let best = [Infinity, 0, 0];
  for (const [a, b] of OPEN) for (let i = Math.max(0, Math.floor((a - START) / STEP)); i < pts.length - 1 && START + i * STEP < b; i++) {
    const [ax, az] = pts[i], dx = pts[i + 1][0] - ax, dz = pts[i + 1][1] - az, L = Math.hypot(dx, dz);
    if (Math.abs(ax - x) + Math.abs(az - z) > 700) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (L * L))), ox = x - ax - t * dx, oz = z - az - t * dz, d = Math.hypot(ox, oz);
    if (d < best[0]) best = [d, START + (i + t) * STEP, (dx * oz - dz * ox) / L];
  }
  return best[0] < 600 ? { c: best[1], r: best[2] } : undefined;
}
const simplify = (p, tol) => {
  if (p.length < 3) return p;
  const [a, b] = [p[0], p.at(-1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-9;
  let far = 0, at = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const d = L < 1e-6 ? Math.hypot(p[i][0] - a[0], p[i][1] - a[1]) : Math.abs((b[0] - a[0]) * (p[i][1] - a[1]) - (b[1] - a[1]) * (p[i][0] - a[0])) / L;
    if (d > far) { far = d; at = i; }
  }
  return far > tol ? [...simplify(p.slice(0, at + 1), tol).slice(0, -1), ...simplify(p.slice(at), tol)] : [a, b];
};
const ring = (g, tol) => {
  let p = g.map(world); if (Math.hypot(p[0][0] - p.at(-1)[0], p[0][1] - p.at(-1)[1]) < 0.3) p.pop();
  if (p.length < 3) return;
  const half = p.length >> 1; // two halves, so that a closed shape has ends to measure from
  p = [...simplify(p.slice(0, half + 1), tol).slice(0, -1), ...simplify([...p.slice(half), p[0]], tol).slice(0, -1)];
  return p.length >= 3 && Math.abs(area(p)) > 1 ? (area(p) < 0 ? p.reverse() : p) : undefined;
};
const area = (p) => p.reduce((s, [x, z], i) => { const [u, w] = p[(i + 1) % p.length]; return s + (x * w - u * z) / 2; }, 0);
const flat = (p) => p.flatMap(([x, z]) => [Math.round(x * 10), Math.round(z * 10)]);
const middle = (p) => [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];

/** Cuts a shape to the slab of land beside one block of the line. */
function cut(p, from, to) {
  const at = (c) => { const i = Math.max(1, Math.min(pts.length - 2, Math.round((c - START) / STEP))); const h = Math.atan2(pts[i + 1][0] - pts[i - 1][0], pts[i + 1][1] - pts[i - 1][1]); return [pts[i], [Math.sin(h), Math.cos(h)]]; };
  const [a, u] = at(from), [b, v] = at(to), across = [u[1] + v[1], -(u[0] + v[0])], n = Math.hypot(...across), side = [across[0] / n, across[1] / n];
  for (const [o, d] of [[a, u], [b, [-v[0], -v[1]]], [[a[0] - side[0] * REACH, a[1] - side[1] * REACH], side], [[a[0] + side[0] * REACH, a[1] + side[1] * REACH], [-side[0], -side[1]]]]) {
    const inside = (q) => (q[0] - o[0]) * d[0] + (q[1] - o[1]) * d[1], out = [];
    p.forEach((q, i) => { const w = p[(i + 1) % p.length], s = inside(q), t = inside(w); if (s >= 0) out.push(q); if (s * t < 0) { const k = s / (s - t); out.push([q[0] + k * (w[0] - q[0]), q[1] + k * (w[1] - q[1])]); } });
    p = out; if (p.length < 3) return;
  }
  return Math.abs(area(p)) > 6 ? p : undefined;
}

// The road under the viaduct: its middle, right of our track, and half its width with footpaths. Matches src/world/city/ground.ts.
const MID = 2.05, HALF_ROAD = 13.4, HALF = 15.8, STATION_HALF = 23;
const inStation = (c) => line.stations.some((s) => c > s.chainage - 195 && c < s.chainage + 22);
const spot = (c, r) => { const i = Math.max(1, Math.min(pts.length - 2, Math.floor((c - START) / STEP))), dx = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1], L = Math.hypot(dx, dz), u = (c - START) / STEP - i; return [pts[i][0] + dx * u - (dz / L) * r, pts[i][1] + dz * u + (dx / L) * r]; };
/** Moves a building clear of the road if it reaches a little into it. Returns undefined if it stands in the way. */
function clear(p) {
  for (let turn = 0; turn < 3; turn++) {
    let worst = 0, side = 0, bad;
    p.forEach((q, i) => { const w = p[(i + 1) % p.length], n = Math.max(1, Math.ceil(Math.hypot(w[0] - q[0], w[1] - q[1]) / 6)); for (let k = 0; k < n; k++) {
      const at = place([q[0] + ((w[0] - q[0]) * k) / n, q[1] + ((w[1] - q[1]) * k) / n]); if (!at) continue;
      const need = (inStation(at.c) ? STATION_HALF : HALF) + 1.2 - Math.abs(at.r - MID); side += Math.sign(at.r - MID); if (need > worst) { worst = need; bad = at; } } });
    if (!worst) return p; if (worst > 9) return;
    const s = Math.sign(side) || 1, a = spot(bad.c, 0), b = spot(bad.c, s); p = p.map(([x, z]) => [x + (b[0] - a[0]) * (worst + 0.3), z + (b[1] - a[1]) * (worst + 0.3)]);
  }
}

const WIDTH = { primary: 14, secondary: 12, trunk: 14, tertiary: 9, residential: 6, living_street: 4.6, unclassified: 6, service: 4.4, primary_link: 7, secondary_link: 7, trunk_link: 7, tertiary_link: 6 };
const blocks = {}, put = (c, k, v) => { const b = blocks[Math.floor(c / BLOCK)] ??= {}; (b[k] ??= []).push(v); };
const seen = new Set(), count = {};
for (const [k, [from, to]] of OPEN.entries()) for (const e of await ask(k ? 'south' : 'north', from, to)) {
  if (seen.has(e.type + e.id)) continue; seen.add(e.type + e.id);
  const t = e.tags ?? {}, tally = (n) => (count[n] = (count[n] ?? 0) + 1);
  if (e.type === 'node') { const p = place(world(e)); if (p) { put(p.c, 't', flat([world(e)])); tally('tree'); } continue; }
  if (t.building) {
    // Stations and the viaduct's own buildings are modelled separately.
    if (/station|train/.test(t.building) || t.railway || t.station || /metro/i.test(t.name ?? '')) continue;
    const g = e.geometry ?? e.members?.find((m) => m.role === 'outer')?.geometry; if (!g) continue;
    const p = clear(ring(g, 0.7) ?? []); if (!p?.length) { tally('in the way'); continue; }
    const at = place(middle(p)); if (!at || Math.abs(at.r) > REACH) continue;
    const kind = /commercial|retail|office|hotel|mall|supermarket/.test(t.building) || t.shop || t.office ? 1 : /apartments|residential|house|terrace/.test(t.building) ? 2 : /industrial|warehouse|garage|shed|roof|hangar/.test(t.building) ? 3 : /temple|mosque|church|school|college|hospital|public|university/.test(t.building) ? 4 : 0;
    put(at.c, 'b', [Math.round(+t['building:levels'] || 0), kind, ...flat(p)]); tally('building');
  } else if (WIDTH[t.highway] && e.geometry && t.tunnel !== 'yes' && t.bridge !== 'yes') {
    const lanes = +t.lanes || 0, width = Math.max(WIDTH[t.highway], Math.min(5, lanes) * 3.1), p = simplify(e.geometry.map(world), 0.5);
    // Short pieces, so that each belongs to one block and can be judged against the main road.
    let run = [], home;
    /** Joins a road that stops just short of the main one to its kerb, and notes the opening needed there. */
    const join = (end) => { const at = place(run.at(end)); if (!at || Math.abs(at.r - MID) > 31) return; const side = Math.sign(at.r - MID), m = [at.c, MID + side * (HALF_ROAD - 0.4)]; if (inStation(at.c) && width < 7) return;
      if (end) run.push(spot(...m)); else run.unshift(spot(...m)); put(at.c, 'j', [Math.round(at.c * 10), side, Math.round(width * 10)]); tally('junction'); };
    const flush = () => { if (run.length > 1) { const [a, b] = [place(run[0]), place(run.at(-1))]; if (a && b) { if (Math.abs(a.r - MID) < Math.abs(b.r - MID) - 4) join(0); else if (Math.abs(b.r - MID) < Math.abs(a.r - MID) - 4) join(-1); } }
      if (run.length > 1) { put(home * BLOCK + 1, 'r', [Math.round(width * 10), ...flat(run)]); tally('road'); } run = []; };
    for (let i = 0; i < p.length - 1; i++) {
      const L = Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]), n = Math.max(1, Math.ceil(L / 18));
      for (let j = 0; j < n; j++) {
        const mix = (k) => [p[i][0] + (p[i + 1][0] - p[i][0]) * k, p[i][1] + (p[i + 1][1] - p[i][1]) * k], a = mix(j / n), b = mix((j + 1) / n), A = place(a), B = place(b);
        const c = A && B && (A.c + B.c) / 2;
        // The road under the viaduct is modelled separately: drop whatever runs along or over it.
        const own = !A || !B || Math.max(Math.abs(A.r - 2), Math.abs(B.r - 2)) < 17 || Math.min(Math.abs(A.r), Math.abs(B.r)) > REACH || (Math.min(Math.abs(A.r - 2), Math.abs(B.r - 2)) < 30 && Math.abs(B.r - A.r) < 0.35 * (L / n) && width > 6.5);
        if (own) { flush(); continue; }
        if (run.length && home !== Math.floor(c / BLOCK)) flush();
        if (!run.length) { run.push(a); home = Math.floor(c / BLOCK); }
        run.push(b);
      }
    }
    flush();
  } else {
    const kind = /water/.test(t.natural ?? '') || /basin|reservoir/.test(t.landuse ?? '') ? 'w' : /wood/.test(t.natural ?? '') || t.landuse === 'forest' ? 'f' : /park|garden|pitch|golf/.test(t.leisure ?? '') || /grass|cemetery|recreation|nursery|orchard|farmland/.test(t.landuse ?? '') ? 'g' : /scrub/.test(t.natural ?? '') ? 's' : /residential/.test(t.landuse ?? '') ? 'h' : /commercial|retail|industrial/.test(t.landuse ?? '') ? 'm' : '';
    if (!kind || !e.geometry) continue;
    const p = ring(e.geometry, 1); if (!p) continue;
    const at = p.map(place).filter(Boolean).map((q) => q.c); if (!at.length) continue; tally(`land ${kind}`);
    for (let i = Math.floor((Math.min(...at) - 150) / BLOCK); i <= Math.floor((Math.max(...at) + 150) / BLOCK); i++) {
      if (!OPEN.some(([a, b]) => i * BLOCK < b && (i + 1) * BLOCK > a)) continue;
      const q = cut(p, i * BLOCK, (i + 1) * BLOCK); if (q) put(i * BLOCK + 1, kind, flat(q));
    }
  }
}

/*
 * The map is patchy, so the gaps along streets are filled with made-up buildings (key `i`, not `b`): a few rows deep,
 * clear of everything mapped, and only where the map shows streets, homes or shops.
 */
const all = Object.values(blocks), near = (list, p, d) => list.some((q) => Math.abs(q[0] - p[0]) < d && Math.abs(q[1] - p[1]) < d);
const pairs = (f, skip) => { const o = []; for (let i = skip; i < f.length; i += 2) o.push([f[i] / 10, f[i + 1] / 10]); return o; };
const inside = (p, q) => { let hit = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > q[1] !== p[j][1] > q[1] && q[0] < ((p[j][0] - p[i][0]) * (q[1] - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) hit = !hit; return hit; };
const toEdge = (a, b, q) => { const dx = b[0] - a[0], dz = b[1] - a[1], u = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(q[0] - a[0] - u * dx, q[1] - a[1] - u * dz); };
let seed = 11; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
for (const [a, b] of OPEN) for (let k = Math.ceil(a / BLOCK); (k + 1) * BLOCK < b; k++) {
  const around = [k - 1, k, k + 1].map((i) => blocks[i] ?? {}), of = (key, skip) => around.flatMap((o) => (o[key] ?? []).map((f) => pairs(f, skip)));
  const solid = of('b', 2), roads = around.flatMap((o) => (o.r ?? []).map((f) => ({ w: f[0] / 10, p: pairs(f, 1) }))), bare = [...of('g', 0), ...of('f', 0), ...of('w', 0), ...of('s', 0)], lived = [...of('h', 0), ...of('m', 0)];
  const made = around.flatMap((o) => (o.i ?? []).map((f) => pairs(f, 2)));
  const south = k * BLOCK > 30000, towers = k * BLOCK > 42000, quiet = south && !towers;
  for (const side of [-1, 1]) for (let row = 0; row < 5; row++) for (let c = k * BLOCK + 4 + rnd() * 6; c < (k + 1) * BLOCK - 6;) {
    const d = (towers ? 22 : quiet ? 12 : 9) + rnd() * (towers ? 14 : 8), w = (towers ? 20 : 11) + rnd() * 6, gap = quiet || towers ? 5 + rnd() * 16 : rnd() < 0.7 ? 0.35 : 3 + rnd() * 6;
    const r = side * (HALF + 3.4 + (inStation(c) ? 9 : 0) + row * (towers ? 38 : 21) + w / 2 + rnd() * 1.5) + MID, here = c + d / 2; c += d + gap;
    if (rnd() < (quiet ? 0.5 + row * 0.12 : 0.06 + row * 0.07)) continue;
    const p = clear([spot(here - d / 2, r - w / 2), spot(here + d / 2, r - w / 2), spot(here + d / 2, r + w / 2), spot(here - d / 2, r + w / 2)]); if (!p) continue;
    const mid = middle(p), R = Math.hypot(w, d) / 2, probes = [...p, ...p.map((q, i) => { const u = p[(i + 1) % 4]; return [(q[0] + u[0]) / 2, (q[1] + u[1]) / 2]; }), mid];
    if (!roads.some((o) => o.p.some((q, i) => i && toEdge(o.p[i - 1], q, mid) < 48)) && !lived.some((q) => inside(q, mid)) && !(row === 0 && rnd() < 0.35)) continue;
    if (bare.some((q) => probes.some((m) => inside(q, m)))) continue;
    if (roads.some((o) => o.p.some((q, i) => i && probes.some((m) => toEdge(o.p[i - 1], q, m) < o.w / 2 + 1)))) continue;
    if ([...solid, ...made].some((q) => near(q, mid, 90) && (probes.some((m) => inside(q, m)) || q.some((m) => inside(p, m)) || q.some((m, i) => probes.some((n) => toEdge(m, q[(i + 1) % q.length], n) < 0.25))))) continue;
    if (area(p) < 0) p.reverse();
    made.push(p); put(k * BLOCK + 1, 'i', [0, towers ? 1 : row ? 2 : 1, ...flat(p)]); count.invented = (count.invented ?? 0) + 1;
  }
}
const out = JSON.stringify({ source: 'OpenStreetMap contributors, ODbL 1.0', block: BLOCK, blocks });
writeFileSync(new URL('../src/route/city.json', import.meta.url), out);
console.log(count, `${(out.length / 1024).toFixed(0)} KB`);
