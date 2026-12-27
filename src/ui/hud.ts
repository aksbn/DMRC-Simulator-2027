import { notchLabel } from '../controls';
import { STATIONS } from '../route/yellowLine';
import type { CabSystems } from '../sim/cab-systems';
import type { Sim } from '../sim/sim';
import { grade, type StopRecord, type StopScore } from '../sim/scoring';
import { timetable } from '../sim/autopilot';
import { hint } from './hints';

const KEY_HELP: [title: string, keys: [string, string][]][] = [
  ['Driving', [['W / S', 'Lever towards power / brake'], ['X', 'Lever to neutral'], ['Space', 'Emergency brake'], ['R', 'Reset emergency brake'], ['J', 'Parking brake (when stopped)'], ['F', 'Reverser (when stopped)'], ['O', 'Driving mode: RM, CM, ATO'], ['G', 'ATO start'], ['B', 'Answer the vigilance alarm'], ['K', 'Master key']]],
  ['Doors and calls', [['E / Q', 'Open right / left doors'], ['C', 'Close doors'], ['Y', 'Door closing announcement'], ['U', 'Call the control centre'], ['H', 'Horn']]],
  ['Lights and view', [['L', 'Headlight: off, dim, bright'], ['Z', 'Flasher light'], [', / .', 'Cab light / console light'], ['I', 'Wiper'], ['V or 1–5', 'Change view'], ['N', 'Live map'], ['M', 'Sound'], ['T', 'Hints'], ['P', 'Autopilot'], ['Esc', 'Pause']]],
];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = '') => {
  const e = document.createElement(tag); e.className = cls; e.innerHTML = html; return e;
};

export class Hud {
  private readonly hintBox = el('div', 'hint');
  private readonly mode = el('div', 'mode', 'Autopilot');
  private readonly toastBox = el('div', 'toast');
  private readonly sheet = el('div', 'sheet');
  private readonly strip = el('div', 'strip');
  private readonly tipBox = el('div', 'tip');
  private toastUntil = 0;
  showHints = true;
  /** Speed and distance read-out for views without the desk. */
  showStrip = false;

  constructor(root: HTMLElement) {
    this.hintBox.setAttribute('role', 'status');
    this.toastBox.style.opacity = '0';
    root.append(this.hintBox, this.mode, this.toastBox, this.strip, this.tipBox, this.sheet);
    this.tipBox.hidden = true;
  }

  get blocked() { return !this.sheet.hidden; }

  private open(html: string, actions: Record<string, () => void>, title = false) {
    this.sheet.classList.toggle('title', title);
    this.sheet.innerHTML = `<div class="card">${html}</div>`;
    this.sheet.hidden = false;
    for (const b of this.sheet.querySelectorAll<HTMLButtonElement>('button[data-do]')) b.onclick = () => { this.sheet.hidden = true; b.blur(); actions[b.dataset.do!](); };
    this.sheet.querySelector<HTMLButtonElement>('button.primary')?.focus();
  }

  private help() { return KEY_HELP.map(([title, keys]) => `<h2>${title}</h2><ul class="keys">${keys.map(([k, t]) => `<li><kbd>${k}</kbd><span>${t}</span></li>`).join('')}</ul>`).join(''); }

  menu(begin: (from: number, to: number, autopilot: boolean) => void, trip = { from: 5, to: 11 }) {
    const presets: [string, number, number][] = [['Viaduct into tunnel', 5, 11], ['City centre', 11, 17], ['South Delhi to Gurugram', 24, 33], ['Whole line', 0, STATIONS.length - 1]];
    const run = timetable();
    this.open(`<h1>Delhi Metro Yellow Line</h1>
      <p>Drive an eight-coach train from the cab. Stop at each yellow 8 board, work the doors and keep to the permitted speed. Every labelled control in the cab works: point at one to see its name.</p>
      <div class="presets" role="group" aria-label="Suggested runs">${presets.map(([n], i) => `<button type="button" data-preset="${i}">${n}</button>`).join('')}</div>
      <div class="trip"><label>Start at<select data-trip="from"></select></label><label>Finish at<select data-trip="to"></select></label></div>
      <p class="trip-note"></p>
      <div class="row"><button class="primary" data-do="drive">Start driving</button><button data-do="watch">Watch the autopilot</button></div>
      <details><summary>Controls</summary>${this.help()}</details>
      <p class="note">Unofficial fan project, not connected with DMRC. Track geometry © OpenStreetMap contributors (ODbL). Artwork made with ChatGPT.</p>`,
    { drive: () => begin(trip.from, trip.to, false), watch: () => begin(trip.from, trip.to, true) }, true);
    const from = this.sheet.querySelector<HTMLSelectElement>('[data-trip=from]')!, to = this.sheet.querySelector<HTMLSelectElement>('[data-trip=to]')!, note = this.sheet.querySelector('.trip-note')!;
    const refresh = () => {
      const option = (i: number) => `<option value="${i}">${i + 1}. ${STATIONS[i].name}</option>`;
      from.innerHTML = STATIONS.slice(0, -1).map((_, i) => option(i)).join('');
      to.innerHTML = STATIONS.map((_, i) => i).filter((i) => i > trip.from).map(option).join('');
      from.value = String(trip.from); to.value = String(trip.to);
      const legs = trip.to - trip.from, seconds = run.slice(trip.from + 1, trip.to + 1).reduce((t, x) => t + x, 0) + (legs - 1) * 26;
      const levels = new Set(STATIONS.slice(trip.from, trip.to + 1).map((s) => s.elevated));
      const where = levels.size > 1 ? 'viaduct and tunnel' : levels.has(true) ? 'all on the viaduct' : 'all underground';
      note.textContent = `${legs} ${legs === 1 ? 'stop' : 'stops'}, ${((STATIONS[trip.to].chainage - STATIONS[trip.from].chainage) / 1000).toFixed(1)} km, about ${Math.max(1, Math.round(seconds / 60))} minutes, ${where}.`;
    };
    from.onchange = () => { trip.from = +from.value; if (trip.to <= trip.from) trip.to = trip.from + 1; refresh(); };
    to.onchange = () => { trip.to = +to.value; refresh(); };
    for (const b of this.sheet.querySelectorAll<HTMLButtonElement>('[data-preset]')) b.onclick = () => { [, trip.from, trip.to] = presets[+b.dataset.preset!]; refresh(); };
    refresh();
  }

  pause(resume: () => void, restart: () => void, menu: () => void) {
    this.open(`<h1>Paused</h1><p>The train and the clock are stopped.</p>${this.help()}<div class="row"><button class="primary" data-do="resume">Resume</button><button data-do="restart">Restart run</button><button data-do="menu">Choose another run</button></div>`, { resume, restart, menu });
  }

  results(list: Sim['results'], restart: () => void, menu: () => void) {
    const avg = list.reduce((t, r) => t + r.score.total, 0) / list.length;
    const rows = list.map(({ record: r, score: s }) => `<tr><td>${r.station}</td><td>${Math.abs(r.error).toFixed(2)} m ${r.error < 0 ? 'short' : 'past'}</td><td>${s.stopping}</td><td>${s.punctuality}</td><td>${s.comfort}</td><td>${s.speed}</td><td><b>${s.total}</b></td></tr>`).join('');
    this.open(`<h1>Run complete: grade ${grade(avg)}</h1><p>You averaged ${avg.toFixed(0)} out of 100 per station.</p>
      <table><thead><tr><th>Station</th><th>Stop</th><th>Accuracy /40</th><th>Time /20</th><th>Comfort /20</th><th>Speed /20</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="row"><button class="primary" data-do="restart">Drive again</button><button data-do="menu">Choose another run</button></div>`, { restart, menu });
  }

  /** Names the control under the pointer. */
  tip(text: string | undefined, x: number, y: number) {
    this.tipBox.hidden = !text;
    if (!text) return;
    if (this.tipBox.textContent !== text) this.tipBox.textContent = text;
    const w = this.tipBox.offsetWidth;
    this.tipBox.style.transform = `translate(${Math.max(8, Math.min(innerWidth - w - 8, x - w / 2))}px, ${Math.max(8, y - 46)}px)`;
  }

  toast(title: string, body = '', seconds = 5) {
    this.toastBox.innerHTML = `<b>${title}</b>${body}`;
    this.toastBox.style.opacity = '1';
    this.toastUntil = performance.now() + seconds * 1000;
  }

  arrived(r: StopRecord, s: StopScore) {
    this.toast(`${s.total} / 100`, `Stopped ${Math.abs(r.error).toFixed(2)} m ${r.error < 0 ? 'short' : 'past'}${r.late > 0 ? `, ${Math.round(r.late)} s late` : ', on time'}`, 7);
  }

  update(sim: Sim, notch: number, auto: boolean, sys: CabSystems, quiet = false) {
    const text = this.showHints && !auto && !quiet ? hint(sim, notch, sys) : '';
    if (this.hintBox.textContent !== text) this.hintBox.textContent = text;
    this.mode.hidden = !auto;
    // The desk screens are out of sight in the other views, so repeat the essentials.
    this.strip.hidden = !this.showStrip;
    if (this.showStrip) {
      const over = sim.atp.state !== 'ok';
      const next = sim.serving ? `At ${STATIONS[sim.station].name}` : `${STATIONS[sim.station].name} ${Math.abs(sim.toMarker) < 30 ? sim.toMarker.toFixed(1) : Math.round(sim.toMarker)} m`;
      const html = `<b class="${over ? 'over' : ''}">${Math.round(sim.train.speedKmh)} km/h</b><span>Permitted ${Math.round(sim.atp.view.permitted * 3.6)}</span><span>${sim.train.emergency ? 'Emergency' : sys.mode === 'ATO' ? 'ATO' : notchLabel(notch)}</span><span>${next}</span>`;
      if (this.strip.innerHTML !== html) this.strip.innerHTML = html;
    }
    if (performance.now() > this.toastUntil) this.toastBox.style.opacity = '0';
  }
}
