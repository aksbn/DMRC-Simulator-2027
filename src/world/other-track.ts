import { STATIONS } from '../route/yellowLine';
import { structureAt, TRACK_START } from '../route/track';
import { otherTrackAt, stationSpan } from './layout';
import { openTrackOffsetAt } from './viaduct';

/** Distance between the tracks where they run in separate bores. */
export const BORE_OFFSET = 6.4;
/** Length over which the second track moves between a station's spacing and the bores'. */
const EASE = 130;
/** Length of the shared hall at each end of an underground station. */
const HALL = 150;
/**
 * Between these stations both tracks share one box tunnel the whole way; elsewhere they split into two bores
 * beyond each station hall. ASSUMED: no source was found for how each stretch was dug.
 */
const BOX_FROM = 7, BOX_TO = 11;

const spans = STATIONS.map(stationSpan);
/** Stretches of tunnel where the two tracks share a space, in order. */
export const BOXES: { from: number; to: number }[] = [];
STATIONS.forEach((s, i) => {
  if (s.elevated) return;
  const { from, to } = spans[i], next = STATIONS[i + 1], previous = STATIONS[i - 1];
  if (previous?.elevated) BOXES.push({ from: from - HALL, to: from });
  if (next.elevated) { BOXES.push({ from: to, to: to + HALL }); return; }
  const end = spans[i + 1].from;
  if (i >= BOX_FROM && i < BOX_TO) BOXES.push({ from: to, to: end });
  else BOXES.push({ from: to, to: to + HALL }, { from: end - HALL, to: end });
});

export const boxAt = (c: number) => BOXES.find((b) => c >= b.from && c < b.to);

const smooth = (t: number) => { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x); };

/** Centre of the northbound track, metres right of ours, anywhere on the line. */
export function otherOffset(c: number): number {
  let lo = 0, hi = spans.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (spans[m].to <= c) lo = m + 1; else hi = m; }
  if (c >= spans[lo].from && c < spans[lo].to) return otherTrackAt(STATIONS[lo]);
  if (c < TRACK_START || structureAt(c) !== 'tunnel') return openTrackOffsetAt(c);
  let offset = BORE_OFFSET;
  for (const i of [lo - 1, lo, lo + 1]) {
    const s = STATIONS[i];
    if (!s || s.elevated) continue;
    const away = Math.max(spans[i].from - c, c - spans[i].to, 0);
    if (away < EASE) offset = otherTrackAt(s) + (BORE_OFFSET - otherTrackAt(s)) * smooth(away / EASE);
  }
  return offset;
}

/** Whether someone on one track can see the other here: in the open, in a station or in a shared tunnel. */
export function tracksShare(c: number): boolean {
  if (structureAt(c) !== 'tunnel' || boxAt(c)) return true;
  return spans.some((s) => c >= s.from && c <= s.to);
}
