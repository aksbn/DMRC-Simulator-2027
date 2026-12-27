import type { Sim } from '../sim/sim';
import { grade, type StopRecord, type StopScore } from '../sim/scoring';
import { hint } from './hints';

const KEY_HELP: [string, string][] = [
  ['W / S', 'Lever towards power / brake'], ['X', 'Lever to neutral'], ['E / Q', 'Open right / left doors'], ['C', 'Close doors'],
  ['Space', 'Emergency brake'], ['R', 'Reset emergency brake'], ['F', 'Reverser (when stopped)'], ['H', 'Horn'],
  ['L', 'Headlight'], ['T', 'Hints on or off'], ['P', 'Autopilot on or off'], ['Esc', 'Pause'],
];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = '') => {
  const e = document.createElement(tag); e.className = cls; e.innerHTML = html; return e;
};

export class Hud {
  private readonly hintBox = el('div', 'hint');
  private readonly mode = el('div', 'mode', 'Autopilot');
  private readonly toastBox = el('div', 'toast');
  private readonly sheet = el('div', 'sheet');
  private toastUntil = 0;
  showHints = true;

  constructor(root: HTMLElement) {
    this.hintBox.setAttribute('role', 'status');
    this.toastBox.style.opacity = '0';
    root.append(this.hintBox, this.mode, this.toastBox, this.sheet);
  }

  get blocked() { return !this.sheet.hidden; }

  private open(html: string, actions: Record<string, () => void>) {
    this.sheet.innerHTML = `<div class="card">${html}</div>`;
    this.sheet.hidden = false;
    for (const b of this.sheet.querySelectorAll<HTMLButtonElement>('button[data-do]')) b.onclick = () => { this.sheet.hidden = true; b.blur(); actions[b.dataset.do!](); };
    this.sheet.querySelector<HTMLButtonElement>('button.primary')?.focus();
  }

  private help() { return `<ul class="keys">${KEY_HELP.map(([k, t]) => `<li><kbd>${k}</kbd><span>${t}</span></li>`).join('')}</ul>`; }

  menu(drive: () => void, watch: () => void) {
    this.open(`<h1>Yellow Line, Kashmere Gate to Central Secretariat</h1>
      <p>Drive an eight-coach metro through seven underground stations. Stop at each marker, work the doors and keep to the permitted speed. Drag the view to look around; the lever and desk buttons work with the mouse too.</p>
      ${this.help()}<div class="row"><button class="primary" data-do="drive">Start driving</button><button data-do="watch">Watch the autopilot</button></div>
      <p class="note">Unofficial fan project, not connected with DMRC. Track geometry © OpenStreetMap contributors (ODbL).</p>`, { drive, watch });
  }

  pause(resume: () => void, restart: () => void) {
    this.open(`<h1>Paused</h1><p>The train and the clock are stopped.</p>${this.help()}<div class="row"><button class="primary" data-do="resume">Resume</button><button data-do="restart">Restart run</button></div>`, { resume, restart });
  }

  results(list: Sim['results'], restart: () => void) {
    const avg = list.reduce((t, r) => t + r.score.total, 0) / list.length;
    const rows = list.map(({ record: r, score: s }) => `<tr><td>${r.station}</td><td>${Math.abs(r.error).toFixed(2)} m ${r.error < 0 ? 'short' : 'past'}</td><td>${s.stopping}</td><td>${s.punctuality}</td><td>${s.comfort}</td><td>${s.speed}</td><td><b>${s.total}</b></td></tr>`).join('');
    this.open(`<h1>Run complete: grade ${grade(avg)}</h1><p>You averaged ${avg.toFixed(0)} out of 100 per station.</p>
      <table><thead><tr><th>Station</th><th>Stop</th><th>Accuracy /40</th><th>Time /20</th><th>Comfort /20</th><th>Speed /20</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="row"><button class="primary" data-do="restart">Drive again</button></div>`, { restart });
  }

  toast(title: string, body = '', seconds = 5) {
    this.toastBox.innerHTML = `<b>${title}</b>${body}`;
    this.toastBox.style.opacity = '1';
    this.toastUntil = performance.now() + seconds * 1000;
  }

  arrived(r: StopRecord, s: StopScore) {
    this.toast(`${s.total} / 100`, `Stopped ${Math.abs(r.error).toFixed(2)} m ${r.error < 0 ? 'short' : 'past'}${r.late > 0 ? `, ${Math.round(r.late)} s late` : ', on time'}`, 7);
  }

  update(sim: Sim, notch: number, auto: boolean) {
    const text = this.showHints && !auto ? hint(sim, notch) : '';
    if (this.hintBox.textContent !== text) this.hintBox.textContent = text;
    this.mode.hidden = !auto;
    if (performance.now() > this.toastUntil) this.toastBox.style.opacity = '0';
  }
}
