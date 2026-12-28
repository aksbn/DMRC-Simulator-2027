import { NOTCH_MAX, NOTCH_MIN, notchLabel, type Action } from '../controls';
import type { CabSystems } from '../sim/cab-systems';
import type { Sim } from '../sim/sim';
import { VIEWS, type ViewId } from '../views/cameras';

interface Spec { action: Action; label: string; key: string; tone?: 'danger' | 'go' | 'warn' }
const GROUPS: { name: string; items: Spec[] }[] = [
  { name: 'Doors', items: [{ action: 'doors-left', label: 'Left', key: 'Q', tone: 'go' }, { action: 'doors-right', label: 'Right', key: 'E', tone: 'go' }, { action: 'doors-close', label: 'Close', key: 'C', tone: 'warn' }] },
  { name: 'Drive', items: [{ action: 'parking', label: 'Parking', key: 'J', tone: 'danger' }, { action: 'mode', label: 'Mode', key: 'O' }, { action: 'ato', label: 'ATO start', key: 'G', tone: 'go' }] },
  { name: 'Signals', items: [{ action: 'horn', label: 'Horn', key: 'H' }, { action: 'dim', label: 'Flash', key: 'D' }, { action: 'lights', label: 'Headlight', key: 'L' }, { action: 'wiper', label: 'Wiper', key: 'I' }] },
  { name: 'Safety', items: [{ action: 'vigilance', label: 'Alert', key: 'B', tone: 'warn' }, { action: 'reset', label: 'Reset', key: 'R', tone: 'warn' }, { action: 'emergency', label: 'Emergency', key: 'Delete', tone: 'danger' }] },
];

/** The cab's main controls in a bar, for every view from which the desk cannot be seen. */
export class ControlBar {
  private readonly root = document.createElement('section');
  private readonly views = document.createElement('nav');
  private readonly buttons = new Map<Action, HTMLButtonElement>();
  private readonly speed: HTMLElement;
  private readonly limit: HTMLElement;
  private readonly lever: HTMLElement;
  private readonly knob: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly name: HTMLElement;

  constructor(parent: HTMLElement, act: (a: Action) => void, setNotch: (n: number) => void, release: () => void, setView: (v: ViewId) => void) {
    this.root.className = 'bar'; this.root.setAttribute('aria-label', 'Train controls'); this.root.hidden = true;
    const span = NOTCH_MAX - NOTCH_MIN, at = (n: number) => ((n - NOTCH_MIN) / span) * 100;
    this.root.innerHTML = `<div class="gauge"><b></b><span>km/h</span><small></small></div>
      <div class="lever"><output></output><div class="track" role="slider" tabindex="0" aria-label="Power and brake lever" aria-valuemin="${NOTCH_MIN}" aria-valuemax="${NOTCH_MAX}">
        ${Array.from({ length: span + 1 }, (_, i) => `<i style="left:${(i / span) * 100}%"${i + NOTCH_MIN === 0 ? ' class="zero"' : ''}></i>`).join('')}<u></u><s></s></div>
        <div class="ends"><span>Brake</span><span style="left:${at(0)}%">N</span><span>Power</span></div></div>`;
    const q = <T extends HTMLElement>(s: string) => this.root.querySelector<T>(s)!;
    this.speed = q('.gauge b'); this.limit = q('.gauge small'); this.lever = q('.track'); this.knob = q('.track s'); this.fill = q('.track u'); this.name = q('output');

    for (const { name, items } of GROUPS) {
      const g = document.createElement('div'); g.className = 'group'; g.setAttribute('role', 'group'); g.setAttribute('aria-label', name);
      for (const { action, label, key, tone } of items) {
        const b = document.createElement('button'); b.type = 'button'; b.dataset.tone = tone ?? ''; b.innerHTML = `<span>${label}</span><kbd>${key}</kbd>`;
        if (action === 'horn') { b.onpointerdown = () => act('horn'); b.onpointerup = b.onpointerleave = b.onpointercancel = release; } else b.onclick = () => act(action);
        // Leave the keyboard with the train: Space must put the lever in neutral, not a repeat of the last button.
        b.addEventListener('pointerup', () => b.blur());
        this.buttons.set(action, b); g.append(b);
      }
      this.root.append(g);
    }

    const toNotch = (e: PointerEvent) => { const r = this.lever.getBoundingClientRect(); return Math.round(NOTCH_MIN + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * span); };
    let held = false;
    this.lever.onpointerdown = (e) => { held = true; this.lever.setPointerCapture(e.pointerId); setNotch(toNotch(e)); };
    this.lever.onpointermove = (e) => { if (held) setNotch(toNotch(e)); };
    this.lever.onpointerup = this.lever.onpointercancel = () => { held = false; this.lever.blur(); };

    this.views.className = 'views'; this.views.setAttribute('aria-label', 'Camera view');
    for (const v of VIEWS) { const b = document.createElement('button'); b.type = 'button'; b.textContent = v.name; b.dataset.view = v.id; b.onclick = () => { setView(v.id); b.blur(); }; this.views.append(b); }
    parent.append(this.root, this.views);
  }

  get visible() { return !this.root.hidden; }

  setView(id: ViewId) {
    this.root.hidden = id === 'cab';
    for (const b of this.views.children as HTMLCollectionOf<HTMLButtonElement>) b.setAttribute('aria-pressed', String(b.dataset.view === id));
  }

  /** Hides everything while a menu is open. */
  set shown(v: boolean) { this.views.hidden = !v; this.root.classList.toggle('off', !v); }

  update(sim: Sim, notch: number, sys: CabSystems) {
    if (this.root.hidden) return;
    const set = (e: HTMLElement, t: string) => { if (e.textContent !== t) e.textContent = t; };
    set(this.speed, String(Math.round(sim.train.speedKmh))); set(this.limit, `Limit ${Math.round(sim.atp.view.permitted * 3.6)}`);
    this.speed.parentElement!.dataset.state = sim.atp.state;
    const span = NOTCH_MAX - NOTCH_MIN, x = ((notch - NOTCH_MIN) / span) * 100, zero = (-NOTCH_MIN / span) * 100;
    set(this.name, sim.train.emergency ? 'Emergency' : sys.mode === 'ATO' ? 'ATO' : notchLabel(notch));
    this.knob.style.left = `${x}%`; this.fill.style.left = `${Math.min(x, zero)}%`; this.fill.style.width = `${Math.abs(x - zero)}%`; this.fill.className = notch > 0 ? 'power' : 'brake';
    this.lever.setAttribute('aria-valuenow', String(notch)); this.lever.setAttribute('aria-valuetext', notchLabel(notch));

    const blink = performance.now() % 700 < 350, ready = sim.train.stopped && sim.doors.closed ? sim.platformSide : null;
    const on = (a: Action, lit: boolean) => { const b = this.buttons.get(a)!; const v = lit ? 'on' : ''; if (b.dataset.lit !== v) b.dataset.lit = v; };
    on('doors-left', ready === 'left'); on('doors-right', ready === 'right'); on('doors-close', sim.doors.state === 'open' && sim.dwell === 0 && !sim.finished && blink);
    on('parking', sys.parking); on('ato', sys.atoRunning || (sys.atoBlocked === null && blink)); on('lights', sys.headlight === 2); on('wiper', sys.wiper);
    on('vigilance', sys.vigilance === 'alert' && blink); on('reset', sim.train.emergency && blink); on('emergency', sim.train.emergency);
    set(this.buttons.get('mode')!.firstElementChild as HTMLElement, `Mode ${sys.mode}`);
    set(this.buttons.get('lights')!.firstElementChild as HTMLElement, `Light ${['off', 'dim', 'full'][sys.headlight]}`);
  }
}
