import { shortName, STATIONS } from '../route/yellowLine';
import { headingAt, positionAt, structureAt, TRACK_END, TRACK_START } from '../route/track';
import type { Sim } from '../sim/sim';

const W = 264, H = 138, METRES_ACROSS = 2800;
let startOfDay = 9 * 3600;
/** Clock time, in seconds after midnight, at which the run began. */
export const setStartOfDay = (s: number) => { startOfDay = s; };

/** Route sampled every 40 m, with how each piece should be drawn. */
const route = (() => {
  const out: { c: number; x: number; z: number; open: boolean }[] = [];
  for (let c = TRACK_START; c <= TRACK_END; c += 40) { const { x, z } = positionAt(c); out.push({ c, x, z, open: structureAt(c) !== 'tunnel' }); }
  return out;
})();
const stops = STATIONS.map((s) => { const { x, z } = positionAt(s.chainage - 90); return { x, z, h: headingAt(s.chainage - 90) }; });

export const clockTime = (s: number) => {
  const t = Math.round(startOfDay + s), pad = (n: number) => String(n).padStart(2, '0');
  return `${Math.floor(t / 3600) % 24}:${pad(Math.floor(t / 60) % 60)}:${pad(t % 60)}`;
};
const minutes = (s: number) => { const t = Math.max(0, Math.round(s)); return t < 60 ? `${t} s` : `${Math.floor(t / 60)} min ${String(t % 60).padStart(2, '0')} s`; };

/** Seconds to the marker if driven normally from here. */
export function timeToStop(sim: Sim): number {
  const d = Math.max(0, sim.toMarker), v = Math.max(0, sim.train.v), brake = 0.55, pull = 0.6;
  if (d < 1) return 0;
  if (v * v / (2 * brake) >= d) return 2 * d / Math.max(v, 0.6);
  // Speed up to a cruise the distance allows, hold it, then brake.
  const top = Math.min(18.5, Math.sqrt((d + v * v / (2 * pull)) / (1 / (2 * pull) + 1 / (2 * brake)))), vc = Math.max(v, top);
  const up = (vc - v) / pull, travelled = (vc + v) / 2 * up, stopping = vc * vc / (2 * brake);
  return up + Math.max(0, d - travelled - stopping) / vc + vc / brake;
}

/** Panel at the top left: where the train is, what comes next, where to stop and when. */
export class LiveMap {
  readonly root = document.createElement('section');
  private readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private readonly parts: Record<'label' | 'name' | 'hindi' | 'distance' | 'time' | 'due' | 'stop' | 'progress', HTMLElement>;
  private readonly strip = document.createElement('canvas');
  private last = 0;
  private x = NaN;
  private z = NaN;

  constructor(parent: HTMLElement) {
    this.root.className = 'map small';
    this.root.setAttribute('aria-label', 'Live route map');
    this.root.innerHTML = `<header><span data-p="label"></span><b data-p="name"></b><i lang="hi" data-p="hindi"></i></header>
      <dl><div><dt>Distance</dt><dd data-p="distance"></dd></div><div><dt>Arrive in</dt><dd data-p="time"></dd></div><div><dt>Due</dt><dd data-p="due"></dd></div></dl>
      <p data-p="stop"></p><p class="small" data-p="progress"></p>`;
    this.parts = Object.fromEntries([...this.root.querySelectorAll<HTMLElement>('[data-p]')].map((e) => [e.dataset.p!, e])) as LiveMap['parts'];
    const ratio = Math.min(2, devicePixelRatio || 1);
    for (const [c, h] of [[this.canvas, H], [this.strip, 34]] as const) { c.width = W * ratio; c.height = h * ratio; c.style.aspectRatio = `${W} / ${h}`; c.getContext('2d')!.scale(ratio, ratio); }
    this.g = this.canvas.getContext('2d')!;
    this.root.querySelector('header')!.after(this.canvas);
    this.root.append(this.strip);
    parent.append(this.root);
  }

  /** Small, then full, then off. */
  cycle() {
    if (this.root.hidden) { this.root.hidden = false; this.root.classList.add('small'); }
    else if (this.root.classList.contains('small')) this.root.classList.remove('small');
    else this.root.hidden = true;
  }

  get visible() { return !this.root.hidden; }
  set visible(v: boolean) { this.root.hidden = !v; }

  update(sim: Sim, ahead: number | null, now: number, others: { front: number }[] = []) {
    if (this.root.hidden || now - this.last < 50) return;
    const first = !this.last || now - this.last > 1000;
    this.last = now;
    this.text(sim);
    this.draw(sim, ahead, now, first, others);
    this.drawStrip(sim);
  }

  private text(sim: Sim) {
    const s = STATIONS[sim.station], p = this.parts;
    const set = (e: HTMLElement, t: string) => { if (e.textContent !== t) e.textContent = t; };
    const left = sim.toMarker, side = s.doors === 'left' ? 'left' : 'right';
    set(p.label, sim.finished ? 'Arrived' : sim.serving ? 'At station' : 'Next station');
    set(p.name, shortName(s)); set(p.hindi, s.hindi);
    if (sim.serving) {
      const next = STATIONS[sim.station + 1];
      set(p.distance, '0 m');
      set(p.time, sim.finished ? 'Now' : sim.dwell > 0 ? `Leave in ${Math.ceil(sim.dwell)} s` : 'Leave now');
      set(p.due, clockTime(sim.time));
      set(p.stop, sim.finished || !next ? 'End of this run' : `Then ${next.name}, ${((next.chainage - s.chainage) / 1000).toFixed(1)} km`);
    } else {
      set(p.distance, left > 1000 ? `${(left / 1000).toFixed(2)} km` : `${left > -50 && left < 30 ? left.toFixed(1) : Math.round(left)} m`);
      set(p.time, minutes(timeToStop(sim)));
      set(p.due, clockTime(sim.time + sim.allowedTime - sim.legTime + sim.held));
      const v = sim.train.v, room = left - v * v / 1.2 - 1.5 * v;
      const brake = left < 0.5 || v < 1 ? '' : sim.train.brake > 0.2 ? ' Braking.' : room > 25 ? ` Start braking in ${Math.round(room / 10) * 10} m.` : ' Brake now.';
      set(p.stop, `Stop at the 8 board, doors ${side}.${brake}`);
    }
    set(p.progress, `Station ${sim.station - sim.start + 1} of ${sim.end - sim.start + 1} to ${shortName(STATIONS[sim.end])}`);
  }

  private draw(sim: Sim, ahead: number | null, now: number, jump: boolean, others: { front: number }[]) {
    const { g } = this, scale = W / METRES_ACROSS;
    const here = positionAt(sim.train.s), h = headingAt(sim.train.s);
    // Look a little way ahead of the train, and glide rather than jump.
    const tx = here.x + Math.sin(h) * 520, tz = here.z + Math.cos(h) * 380, k = jump || Number.isNaN(this.x) || Math.hypot(tx - this.x, tz - this.z) > 3000 ? 1 : 0.12;
    this.x = Number.isNaN(this.x) ? tx : this.x + (tx - this.x) * k;
    this.z = Number.isNaN(this.z) ? tz : this.z + (tz - this.z) * k;
    const px = (x: number) => W / 2 + (x - this.x) * scale, py = (z: number) => H / 2 + (z - this.z) * scale; // north is up
    g.fillStyle = '#14191d'; g.fillRect(0, 0, W, H);

    // A faint kilometre grid shows the map moving where the line runs straight.
    g.strokeStyle = 'rgb(255 255 255 / 0.05)'; g.lineWidth = 1; g.beginPath();
    for (let x = Math.ceil((this.x - 1500) / 500) * 500; x < this.x + 1500; x += 500) { g.moveTo(px(x), 0); g.lineTo(px(x), H); }
    for (let z = Math.ceil((this.z - 1000) / 500) * 500; z < this.z + 1000; z += 500) { g.moveTo(0, py(z)); g.lineTo(W, py(z)); }
    g.stroke();

    const stroke = (test: (r: (typeof route)[number]) => boolean, colour: string, width: number, dash: number[]) => {
      g.strokeStyle = colour; g.lineWidth = width; g.setLineDash(dash); g.lineJoin = 'round'; g.beginPath();
      let pen = false;
      for (const r of route) {
        if (Math.abs(r.c - sim.train.s) > 4200) { pen = false; continue; }
        if (!test(r)) { pen = false; continue; }
        if (pen) g.lineTo(px(r.x), py(r.z)); else g.moveTo(px(r.x), py(r.z));
        pen = true;
      }
      g.stroke(); g.setLineDash([]);
    };
    stroke((r) => !r.open, 'rgb(242 195 0 / 0.62)', 5, [9, 4]);
    stroke((r) => r.open, '#f2c300', 6, []);

    g.textBaseline = 'middle'; g.font = '600 11.5px "Helvetica Neue", Arial, sans-serif';
    stops.forEach((p, i) => {
      const x = px(p.x), y = py(p.z);
      if (x < -60 || x > W + 60 || y < -20 || y > H + 20) return;
      const next = i === sim.station, inRun = i >= sim.start && i <= sim.end;
      g.fillStyle = next ? '#fff' : '#14191d'; g.strokeStyle = inRun ? '#fff' : '#7e878d'; g.lineWidth = 2.5;
      g.beginPath(); g.arc(x, y, next ? 6 : 4.5, 0, 7); g.fill(); g.stroke();
      if (next && !sim.finished) { const beat = (now / 1400) % 1; g.strokeStyle = `rgb(255 255 255 / ${(1 - beat) * 0.7})`; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, 6 + beat * 11, 0, 7); g.stroke(); }
      const name = shortName(STATIONS[i]), w = g.measureText(name).width, onLeft = x + 12 + w > W - 4;
      g.textAlign = onLeft ? 'right' : 'left';
      const lx = onLeft ? x - 12 : x + 12;
      g.strokeStyle = '#14191d'; g.lineWidth = 4; g.strokeText(name, lx, y); g.fillStyle = next ? '#fff' : '#a9b2b8'; g.fillText(name, lx, y);
    });

    if (ahead !== null && ahead > sim.train.s) { const a = positionAt(ahead); g.fillStyle = '#7fc4ff'; g.beginPath(); g.arc(px(a.x), py(a.z), 4.5, 0, 7); g.fill(); }

    // Trains on the other track, drawn just to its side of the line.
    for (const o of others) {
      const p = positionAt(o.front + 88), k = headingAt(o.front + 88), x = px(p.x - Math.cos(k) * 60), y = py(p.z + Math.sin(k) * 60);
      g.save(); g.translate(x, y); g.rotate(Math.PI - k); g.fillStyle = '#7fe0a8'; g.beginPath(); g.moveTo(0, 7); g.lineTo(4.5, -5); g.lineTo(-4.5, -5); g.closePath(); g.fill(); g.restore();
    }

    const x = px(here.x), y = py(here.z);
    g.save(); g.translate(x, y); g.rotate(-h);
    g.fillStyle = '#ff5a36'; g.strokeStyle = '#fff'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, 10); g.lineTo(7, -7); g.lineTo(0, -3.5); g.lineTo(-7, -7); g.closePath(); g.stroke(); g.fill();
    g.restore();
    g.fillStyle = '#a9b2b8'; g.textAlign = 'left'; g.fillText('N', 9, 24); g.beginPath(); g.moveTo(13, 6); g.lineTo(17, 15); g.lineTo(9, 15); g.fill();
    g.fillRect(8, H - 9, 500 * scale, 2); g.fillText('500 m', 8, H - 18);
  }

  /** The whole line in one strip, drawn to distance. */
  private drawStrip(sim: Sim) {
    const g = this.strip.getContext('2d')!, total = STATIONS[STATIONS.length - 1].chainage;
    const x = (c: number) => 8 + (W - 16) * Math.max(0, Math.min(1, c / total)), y = 12;
    g.clearRect(0, 0, W, 34);
    g.lineCap = 'round'; g.lineWidth = 3;
    const seg = (a: number, b: number, colour: string) => { g.strokeStyle = colour; g.beginPath(); g.moveTo(x(a), y); g.lineTo(x(b), y); g.stroke(); };
    seg(0, total, '#3a4248');
    seg(STATIONS[sim.start].chainage, STATIONS[sim.end].chainage, 'rgb(242 195 0 / 0.45)');
    seg(STATIONS[sim.start].chainage, sim.train.s, '#f2c300');
    STATIONS.forEach((s, i) => { g.fillStyle = i === sim.station ? '#fff' : i < sim.station && i >= sim.start ? '#f2c300' : '#7e878d'; g.beginPath(); g.arc(x(s.chainage), y, i === sim.station ? 4 : 2, 0, 7); g.fill(); });
    g.fillStyle = '#ff5a36'; g.beginPath(); g.moveTo(x(sim.train.s), y + 5); g.lineTo(x(sim.train.s) - 4, y + 12); g.lineTo(x(sim.train.s) + 4, y + 12); g.fill();
    g.fillStyle = '#a9b2b8'; g.font = '500 10.5px "Helvetica Neue", Arial, sans-serif'; g.textBaseline = 'alphabetic';
    g.textAlign = 'left'; g.fillText('Samaypur Badli', 4, 33); g.textAlign = 'right'; g.fillText('Millennium City Centre', W - 4, 33);
  }
}
