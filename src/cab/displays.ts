import * as THREE from 'three';
import { shortName, STATIONS } from '../route/yellowLine';
import type { Sim } from '../sim/sim';
import { notchLabel } from '../controls';
import type { CabSystems } from '../sim/cab-systems';

const W = 640, H = 420, DETAIL = 2.4, FONT = '"Helvetica Neue", Arial, sans-serif';
const MAX_DIAL = 100;
const dial = (kmh: number) => Math.PI * (0.8 + 1.4 * Math.min(1, kmh / MAX_DIAL));

export const clock = (s: number) => {
  const a = Math.abs(Math.round(s));
  return `${Math.floor(a / 60)}:${String(a % 60).padStart(2, '0')}`;
};

abstract class Screen {
  readonly texture: THREE.CanvasTexture;
  protected readonly g: CanvasRenderingContext2D;
  constructor() {
    const c = document.createElement('canvas');
    c.width = W * DETAIL; c.height = H * DETAIL;
    this.g = c.getContext('2d')!; this.g.scale(DETAIL, DETAIL);
    this.texture = new THREE.CanvasTexture(c);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 16;
  }
  protected text(t: string, x: number, y: number, size: number, color = '#e9eef2', align: CanvasTextAlign = 'left', weight = 500, room?: number) {
    this.g.fillStyle = color; this.g.textAlign = align; this.g.textBaseline = 'middle';
    this.g.font = `${weight} ${size}px ${FONT}`; this.g.fillText(t, x, y, room);
  }
  render(sim: Sim, notch: number, sys: CabSystems) {
    this.g.fillStyle = sys.key ? '#070a0d' : '#020303'; this.g.fillRect(0, 0, W, H);
    if (sys.key) this.draw(sim, notch, sys);
    this.texture.needsUpdate = true;
  }
  protected abstract draw(sim: Sim, notch: number, sys: CabSystems): void;
}

/** Speed, permitted speed, target and distance. */
export class SpeedScreen extends Screen {
  protected draw(sim: Sim, _notch: number, sys: CabSystems) {
    const { g } = this, cx = 385, cy = 215, r = 172;
    const speed = sim.train.speedKmh, permitted = sim.atp.view.permitted * 3.6, target = sim.atp.view.target;
    const state = sim.atp.state;
    const hot = state === 'intervention' ? '#ff4436' : state === 'warning' ? '#ffa51f' : '#e9eef2';

    g.lineWidth = 12;
    const arc = (a: number, b: number, color: string, rad = r) => { g.strokeStyle = color; g.beginPath(); g.arc(cx, cy, rad, dial(a), dial(b)); g.stroke(); };
    arc(0, MAX_DIAL, '#232b32');
    arc(0, permitted, '#8c979f');
    if (target && target.speed * 3.6 < permitted) arc(target.speed * 3.6, permitted, '#f2c300');
    if (speed > permitted) arc(permitted, speed, hot);
    g.strokeStyle = '#f2c300'; g.lineWidth = 5; g.beginPath();
    const pa = dial(permitted);
    g.moveTo(cx + Math.cos(pa) * (r - 26), cy + Math.sin(pa) * (r - 26)); g.lineTo(cx + Math.cos(pa) * (r + 8), cy + Math.sin(pa) * (r + 8)); g.stroke();
    for (let v = 0; v <= MAX_DIAL; v += 10) {
      const a = dial(v), long = v % 20 === 0;
      g.strokeStyle = '#c5ced5'; g.lineWidth = long ? 3 : 2; g.beginPath();
      g.moveTo(cx + Math.cos(a) * (r - 12), cy + Math.sin(a) * (r - 12)); g.lineTo(cx + Math.cos(a) * (r - (long ? 30 : 22)), cy + Math.sin(a) * (r - (long ? 30 : 22))); g.stroke();
      if (long) this.text(String(v), cx + Math.cos(a) * (r - 52), cy + Math.sin(a) * (r - 52), 27, '#dbe2e7', 'center');
    }
    const n = dial(speed);
    g.strokeStyle = hot; g.lineWidth = 8; g.lineCap = 'round'; g.beginPath();
    g.moveTo(cx + Math.cos(n) * 50, cy + Math.sin(n) * 50); g.lineTo(cx + Math.cos(n) * (r - 24), cy + Math.sin(n) * (r - 24)); g.stroke(); g.lineCap = 'butt';
    g.fillStyle = '#10161b'; g.beginPath(); g.arc(cx, cy, 54, 0, 7); g.fill();
    this.text(String(Math.round(speed)), cx, cy - 2, 58, hot, 'center', 700);
    this.text('km/h', cx, cy + 80, 25, '#b6c1c9', 'center');
    this.text(`Permitted ${Math.round(permitted)}`, cx, 394, 29, '#f2c300', 'center', 700);

    // Distance to the next target, on a square-root scale so the last metres read clearly.
    this.text('TARGET', 24, 34, 24, '#b6c1c9');
    this.text(target ? `${Math.round(target.speed * 3.6)}` : '–', 24, 74, 44, target ? '#f2c300' : '#5b666e', 'left', 700);
    g.fillStyle = '#1a2127'; g.fillRect(28, 112, 34, 240);
    if (target) {
      const h = 240 * Math.sqrt(Math.min(1, target.distance / 500));
      g.fillStyle = '#f2c300'; g.fillRect(28, 352 - h, 34, h);
      this.text(`${Math.round(target.distance)} m`, 24, 384, 28, '#e9eef2', 'left', 600);
    }
    for (const d of [0, 50, 100, 200, 500]) this.text(String(d), 74, 352 - 240 * Math.sqrt(d / 500), 21, '#b6c1c9');
    this.text(sys.mode, 612, 34, 28, sys.mode === 'RM' ? '#ffa51f' : '#6fd08c', 'right', 700);
    if (sys.mode === 'ATO') this.text(sys.atoRunning ? 'Driving' : sys.atoBlocked ? 'Waiting' : 'Press start', 612, 66, 22, '#b6c1c9', 'right');
    if (sys.vigilance === 'alert') { g.fillStyle = '#ffcf1f'; g.fillRect(cx - 118, 118, 236, 40); this.text('VIGILANCE', cx, 139, 28, '#17130a', 'center', 700); }
  }
}

/** Next stop, doors, effort and running time. */
export class TrainScreen extends Screen {
  protected draw(sim: Sim, notch: number, sys: CabSystems) {
    const { g } = this, s = STATIONS[sim.station];
    this.text(sim.serving ? 'AT STATION' : 'NEXT STATION', 28, 32, 24, '#b6c1c9');
    this.text(shortName(s), 28, 78, 46, '#fff', 'left', 700, 425);
    this.text(s.hindi, 28, 126, 34, '#f2c300', 'left', 500, 425);
    if (!sim.serving) {
      const d = sim.toMarker;
      this.text(Math.abs(d) < 30 ? `${d.toFixed(1)} m` : `${Math.round(d)} m`, 612, 78, 40, Math.abs(d) <= 3 ? '#6fd08c' : '#fff', 'right', 700);
      this.text(`Doors ${s.doors}`, 612, 126, 28, '#b6c1c9', 'right');
    } else if (sim.dwell > 0 && !sim.finished) this.text(`${Math.ceil(sim.dwell)} s`, 612, 78, 40, '#fff', 'right', 700);

    // Eight coaches; the front of the train is on the right.
    const open = sim.doors.position, colour = sim.doors.closed ? '#6fd08c' : '#ffa51f';
    for (let i = 0; i < 8; i++) {
      const x = 28 + i * 73;
      g.fillStyle = '#1c242b'; g.fillRect(x, 160, 67, 46);
      g.fillStyle = colour;
      const y = sim.doors.side === 'left' ? 160 : 200;
      for (let k = 0; k < 4; k++) g.fillRect(x + 6 + k * 15, y, 9, 6);
    }
    this.text(sim.doors.closed ? 'Doors closed' : open === 1 ? `Doors open, ${sim.doors.side}` : `Doors ${sim.doors.state}`, 28, 236, 27, colour, 'left', 600);

    this.text('Lever', 28, 280, 24, '#b6c1c9');
    this.text(sim.train.emergency ? 'EMERGENCY' : sys.mode === 'ATO' ? 'ATO' : notchLabel(notch), 28, 322, sim.train.emergency ? 31 : 40, sim.train.emergency ? '#ff4436' : notch > 0 ? '#6fd08c' : notch < 0 ? '#58a9ff' : '#fff', 'left', 700);
    const bar = (y: number, label: string, v: number, c: string) => {
      this.text(label, 262, y, 25, '#b6c1c9');
      g.fillStyle = '#1c242b'; g.fillRect(350, y - 9, 262, 18);
      g.fillStyle = c; g.fillRect(350, y - 9, 262 * Math.min(1, v), 18);
    };
    bar(290, 'Power', sim.train.traction / 0.8, '#6fd08c');
    bar(324, 'Brake', sim.train.brake / 1.3, '#58a9ff');

    g.fillStyle = '#1c242b'; g.fillRect(28, 356, 584, 2);
    this.text(`Reverser ${sim.train.reverser}`, 28, 389, 27);
    if (sys.parking) { g.fillStyle = '#c92a20'; g.fillRect(178, 369, 190, 39); this.text('Parking brake', 273, 390, 25, '#fff', 'center', 700); }
    const late = sim.lateness;
    if (!sim.serving && Number.isFinite(late)) this.text(late > 0 ? `${clock(late)} late` : `${clock(late)} in hand`, 612, 389, 27, late > 0 ? '#ffa51f' : '#6fd08c', 'right', 600);
  }
}
