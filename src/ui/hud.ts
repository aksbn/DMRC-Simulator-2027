import { STATIONS } from '../route/yellowLine';
import type { CabSystems } from '../sim/cab-systems';
import type { Sim } from '../sim/sim';
import type { TimeOfDay, WeatherChoice } from '../sim/weather';
import { grade, type StopRecord, type StopScore } from '../sim/scoring';
import { timetable } from '../sim/autopilot';
import { hint } from './hints';

const KEY_HELP: [title: string, keys: [string, string][]][] = [
  ['Driving', [['W / S', 'Lever towards power / brake'], ['Space', 'Lever to neutral (also X)'], ['Delete', 'Emergency brake (Backspace)'], ['R', 'Reset emergency brake'], ['J', 'Parking brake (when stopped)'], ['F', 'Reverser (when stopped)'], ['O', 'Driving mode: RM, CM, ATO'], ['G', 'ATO start'], ['B', 'Answer the vigilance alarm'], ['K', 'Master key']]],
  ['Doors and calls', [['E / Q', 'Open right / left doors'], ['C', 'Close doors'], ['Y', 'Door closing announcement'], ['U', 'Call the control centre'], ['H', 'Horn']]],
  ['Lights and view', [['L', 'Headlight: off, dim, bright'], ['D', 'Dip or flash the headlight'], ['Z', 'Flasher light'], [', / .', 'Cab light / console light'], ['I', 'Wiper'], ['[', 'Morning, sunset or night'], [']', 'Clear, fog, rain or changing'], ['\\', 'Graphics: Standard or Cinematic'], ['V or 1–4', 'Cabin, outside, front or back camera'], ['Scroll', 'Zoom, or lean in to read the desk'], ['N', 'Live map: small, full, off'], ['M', 'Sound'], ['T', 'Hints'], ['P', 'Autopilot'], ['Esc', 'Pause']]],
];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = '') => {
  const e = document.createElement(tag); e.className = cls; e.innerHTML = html; return e;
};

export class Hud {
  private readonly hintBox = el('div', 'hint');
  private readonly mode = el('div', 'mode', 'Autopilot');
  private readonly toastBox = el('div', 'toast');
  private readonly sheet = el('div', 'sheet');
  private readonly tipBox = el('div', 'tip');
  private toastUntil = 0;
  showHints = true;
  /** Reads and changes the graphics setting, for the menu. */
  graphics: { cinematic: boolean } = { cinematic: true };
  /** Rain falling on this train and wetness of its rails, for hints. */
  weather = { rain: 0, wet: 0 };

  constructor(root: HTMLElement) {
    this.hintBox.setAttribute('role', 'status');
    this.toastBox.style.opacity = '0';
    root.append(this.hintBox, this.mode, this.toastBox, this.tipBox, this.sheet);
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

  menu(begin: (from: number, to: number, autopilot: boolean, time: TimeOfDay, weather: WeatherChoice) => void, trip: { from: number; to: number; time: TimeOfDay; weather: WeatherChoice }) {
    const presets: [string, number, number][] = [['Viaduct into tunnel', 5, 11], ['City centre', 11, 17], ['South Delhi to Gurugram', 24, 33], ['Whole line', 0, STATIONS.length - 1]];
    const run = timetable();
    this.open(`<h1>Delhi Metro Yellow Line</h1>
      <p>Drive an eight-coach train from the cab. Stop at each yellow 8 board, work the doors and keep to the permitted speed. Every labelled control in the cab works: point at one to see its name.</p>
      <div class="presets" role="group" aria-label="Suggested runs">${presets.map(([n], i) => `<button type="button" data-preset="${i}">${n}</button>`).join('')}</div>
      <div class="trip"><label>Start at<select data-trip="from"></select></label><label>Finish at<select data-trip="to"></select></label>
        <label>Time<select data-trip="time"><option value="morning">Morning, 9:00 am</option><option value="evening">Sunset, 5:00 pm</option><option value="night">Night, 8:30 pm</option></select></label>
        <label>Weather<select data-trip="weather"><option value="clear">Clear</option><option value="smog">Winter smog</option><option value="fog">Fog</option><option value="rain">Monsoon rain</option><option value="changing">Changes as you drive</option></select></label>
        <label>Graphics<select data-trip="graphics"><option value="cinematic">Cinematic</option><option value="standard">Standard (faster)</option></select></label></div>
      <p class="trip-note"></p>
      <div class="row"><button class="primary" data-do="drive">Start driving</button><button data-do="watch">Watch the autopilot</button></div>
      <details><summary>Controls</summary>${this.help()}</details>
      <p class="note">Unofficial fan project, not connected with DMRC. Track and city layout © OpenStreetMap contributors (ODbL). Artwork made with ChatGPT. Materials and props: ambientCG and Poly Haven (CC0). People and movements: Microsoft Rocketbox (MIT), restyled.</p>`,
    { drive: () => begin(trip.from, trip.to, false, trip.time, trip.weather), watch: () => begin(trip.from, trip.to, true, trip.time, trip.weather) }, true);
    const from = this.sheet.querySelector<HTMLSelectElement>('[data-trip=from]')!, to = this.sheet.querySelector<HTMLSelectElement>('[data-trip=to]')!, note = this.sheet.querySelector('.trip-note')!;
    const time = this.sheet.querySelector<HTMLSelectElement>('[data-trip=time]')!, weather = this.sheet.querySelector<HTMLSelectElement>('[data-trip=weather]')!;
    const graphics = this.sheet.querySelector<HTMLSelectElement>('[data-trip=graphics]')!;
    graphics.value = this.graphics.cinematic ? 'cinematic' : 'standard'; graphics.onchange = () => { this.graphics.cinematic = graphics.value === 'cinematic'; };
    time.value = trip.time; weather.value = trip.weather;
    time.onchange = () => { trip.time = time.value as TimeOfDay; }; weather.onchange = () => { trip.weather = weather.value as WeatherChoice; };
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

  update(sim: Sim, notch: number, auto: boolean, sys: CabSystems) {
    const text = this.showHints && !auto ? hint(sim, notch, sys, this.weather) : '';
    if (this.hintBox.textContent !== text) this.hintBox.textContent = text;
    this.mode.hidden = !auto;
    if (performance.now() > this.toastUntil) this.toastBox.style.opacity = '0';
  }
}
