import * as THREE from 'three';
import { headingAt, positionAt, structureAt, TRACK_END, TRACK_START } from '../../route/track';
import { VIADUCT } from '../layout';

/** The land beside the line is built in blocks this long. Matches scripts/fetch-city.mjs. */
export const BLOCK = 120;
export const FRAME_STEP = 4;
/** The road under the viaduct, metres right of our track. */
export const MEDIAN = VIADUCT.otherTrack / 2;
export const MEDIAN_HALF = 2.8, LANE = 3.35, ROAD_HALF = MEDIAN_HALF + 3 * LANE + 0.55;
export const WALK = 2.35;
export const ROAD_Y = 0.025, PAINT_Y = 0.036, KERB_Y = 0.19;
export const TROUGH_LEFT = -4.5, TROUGH_RIGHT = 10.9;
export const QUAY = ROAD_HALF + WALK;

export type Span = { from: number; to: number };
export type Block = Span & { index: number; road?: Span; ramps: Span[] };
export type Frame = { x: number; z: number; sin: number; cos: number };
const clamp = THREE.MathUtils.clamp;
export const mod = THREE.MathUtils.euclideanModulo;
export const intersects = (a: Span, from: number, to: number) => a.from < to && a.to > from;
export const emptyFrame = (): Frame => ({ x: 0, z: 0, sin: 0, cos: 1 });

export function hash(n: number): number {
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function random(seed: number) {
  return () => hash(seed++);
}

function sampleAlignment() {
  const frames = new Float64Array(4 * (Math.ceil((TRACK_END - TRACK_START) / FRAME_STEP) + 2));
  for (let i = 0; i < frames.length; i += 4) {
    const c = TRACK_START + i / 4 * FRAME_STEP;
    const p = positionAt(c), h = headingAt(c);
    frames[i] = p.x;
    frames[i + 1] = p.z;
    frames[i + 2] = Math.sin(h);
    frames[i + 3] = Math.cos(h);
  }
  return frames;
}

function findSpans() {
  const spans: Record<ReturnType<typeof structureAt>, Span[]> = { viaduct: [], ramp: [], tunnel: [] };
  let from = TRACK_START, previous = structureAt(from);
  for (let c = from + FRAME_STEP; c <= TRACK_END + FRAME_STEP; c += FRAME_STEP) {
    const next = structureAt(Math.min(c, TRACK_END));
    if (next === previous) continue;
    let lo = c - FRAME_STEP, hi = Math.min(c, TRACK_END);
    for (let i = 0; i < 16; i++) {
      const m = (lo + hi) / 2;
      if (structureAt(m) === previous) lo = m;
      else hi = m;
    }
    spans[previous].push({ from, to: hi });
    from = hi;
    previous = next;
  }
  spans[previous].push({ from, to: TRACK_END });
  return spans;
}

function makeRoute() {
  const frames = sampleAlignment();
  const spans = findSpans();
  const open = [...spans.viaduct, ...spans.ramp].sort((a, b) => a.from - b.from);
  const blocks: Block[] = [];
  for (let index = Math.floor(TRACK_START / BLOCK); index * BLOCK < TRACK_END; index++) {
    const from = Math.max(TRACK_START, index * BLOCK), to = Math.min(TRACK_END, (index + 1) * BLOCK);
    if (!open.some((s) => intersects(s, from, to))) continue;
    blocks.push({
      index, from, to,
      road: spans.viaduct.find((s) => intersects(s, from, to)),
      ramps: spans.ramp.filter((s) => intersects(s, from, to)),
    });
  }
  return { frames, spans, open, blocks };
}
/** Where the line is in the open, and the blocks of land beside it. */
export const route = makeRoute();

/** Interpolate the road centre and a unit right vector without allocating in the traffic update. */
export function frameAt(c: number, out: Frame) {
  const frames = route.frames;
  const u = clamp((c - TRACK_START) / FRAME_STEP, 0, frames.length / 4 - 2);
  const index = Math.floor(u), i = index * 4, t = u - index;
  const sin = frames[i + 2] + t * (frames[i + 6] - frames[i + 2]);
  const cos = frames[i + 3] + t * (frames[i + 7] - frames[i + 3]);
  const inv = 1 / Math.hypot(sin, cos);
  out.x = frames[i] + t * (frames[i + 4] - frames[i]);
  out.z = frames[i + 1] + t * (frames[i + 5] - frames[i + 1]);
  out.sin = sin * inv;
  out.cos = cos * inv;
}

export function lightAttribute(g: THREE.BufferGeometry, value = 1) {
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(value), 3));
  return g;
}
