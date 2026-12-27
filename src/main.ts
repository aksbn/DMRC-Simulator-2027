import * as THREE from 'three';
import { Cab, EYE } from './cab/cab';
import { KEYS, NOTCH_MAX, NOTCH_MIN, notchDemand, type Action } from './controls';
import { gradientAt } from './route/track';
import { Autopilot, LeadTrain, STEP, timetable } from './sim/autopilot';
import { Sim } from './sim/sim';
import { Hud } from './ui/hud';
import { trackToWorld, trackYaw } from './world/sweep';
import { World } from './world/world';

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#050607');
scene.fog = new THREE.Fog('#0a0b0c', 80, 480);
const ambient = new THREE.AmbientLight('#eef3f8', 1.9);
scene.add(ambient);

const camera = new THREE.PerspectiveCamera(62, 1, 0.05, 700);
const world = new World(), cab = new Cab(), hud = new Hud(document.querySelector('#ui')!);
const rig = new THREE.Group(); // the front of the train; the world moves around it
rig.rotation.order = 'YXZ';
rig.add(cab.group, camera);
scene.add(world.group, rig);
camera.position.copy(EYE);
camera.rotation.order = 'YXZ';

const headlight = new THREE.SpotLight('#fff3dc', 900, 190, 0.42, 0.75, 1.55);
headlight.position.set(0, 1.5, -0.4);
headlight.target.position.set(0, 0.6, -40);
rig.add(headlight, headlight.target);

let sim: Sim, pilot: Autopilot, lead: LeadTrain;
let notch = NOTCH_MIN, auto = false, lights = true, running = false;
let yaw = 0, pitch = -0.2;

function reset() {
  // The train in front is held for a while at one station, different each run.
  lead = new LeadTrain(115, 2 + Math.floor(Math.random() * 4), 35 + Math.random() * 40);
  sim = new Sim({ allowed: timetable(), leader: lead });
  pilot = new Autopilot(sim);
  notch = NOTCH_MIN; auto = false; yaw = 0; pitch = -0.2;
  world.update(sim.train.s, true);
}

function start(withAutopilot: boolean) { auto = withAutopilot; running = true; }
function restart() { reset(); start(false); }

function setNotch(n: number) {
  notch = Math.max(NOTCH_MIN, Math.min(NOTCH_MAX, n));
  auto = false;
}

function act(a: Action) {
  if (!running) return;
  switch (a) {
    case 'power': setNotch(notch + 1); break;
    case 'brake': setNotch(notch - 1); break;
    case 'neutral': setNotch(0); break;
    case 'emergency': sim.emergencyBrake(); setNotch(Math.min(notch, 0)); break;
    case 'reset': if (sim.train.emergency && !sim.resetEmergency()) hud.toast('Not yet', 'Stop the train with the lever out of power, then reset.'); break;
    case 'doors-left': sim.openDoors('left'); break;
    case 'doors-right': sim.openDoors('right'); break;
    case 'doors-close': if (sim.dwell > 0) hud.toast('Passengers still boarding', '', 2.5); else sim.closeDoors(); break;
    case 'lights': lights = !lights; break;
    case 'horn': break; // sound arrives with the audio step
    case 'reverser': if (!sim.setReverser(sim.train.reverser === 'F' ? 'N' : sim.train.reverser === 'N' ? 'R' : 'F')) hud.toast('Stop first', 'The reverser only moves at a stand.', 3); break;
    case 'autopilot': auto = !auto; if (!auto) notch = Math.round(sim.train.demand > 0 ? sim.train.demand * NOTCH_MAX : -sim.train.demand * NOTCH_MIN); break;
    case 'hints': hud.showHints = !hud.showHints; break;
    case 'pause': running = false; hud.pause(() => { running = true; }, restart); break;
  }
}

addEventListener('keydown', (e) => {
  const a = KEYS[e.code];
  if (!a || e.metaKey || e.ctrlKey || e.altKey || hud.blocked) return;
  e.preventDefault();
  if (e.repeat && a !== 'power' && a !== 'brake') return;
  act(a);
});

// Pointer: click controls, drag the lever, or drag anywhere else to look round.
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
let drag: 'look' | 'lever' | null = null, fromY = 0, fromNotch = 0;
const pick = (e: PointerEvent) => {
  ndc.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
  ray.setFromCamera(ndc, camera);
  return ray.intersectObjects(cab.pickables, false)[0]?.object;
};
canvas.addEventListener('pointerdown', (e) => {
  if (!running) return;
  const hit = pick(e);
  if (hit?.userData.action) { act(hit.userData.action); return; }
  drag = hit?.userData.lever ? 'lever' : 'look';
  fromY = e.clientY; fromNotch = notch;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (drag === 'look') {
    yaw = Math.max(-1.9, Math.min(1.9, yaw + e.movementX * 0.003));
    pitch = Math.max(-0.9, Math.min(0.5, pitch + e.movementY * 0.003));
  } else if (drag === 'lever') setNotch(fromNotch + Math.round((fromY - e.clientY) / 18));
  else canvas.style.cursor = running && pick(e) ? 'pointer' : '';
});
for (const t of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(t, () => { drag = null; });

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  // Keep both the desk and the windscreen in view on narrow windows.
  camera.fov = camera.aspect < 1.5 ? 72 : 62;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

const REFUSED = {
  moving: 'Stop the train first.',
  'not-at-platform': 'Stop within 3 m of the marker first.',
  'wrong-side': 'The platform is on the other side.',
};

function advance(dt: number) {
  if (auto) {
    pilot.step(dt);
    const d = sim.train.demand;
    notch = Math.round(d > 0 ? d * NOTCH_MAX : -d * NOTCH_MIN);
  } else sim.setDemand(notchDemand(notch));
  sim.step(dt);
  lead.step(dt);
  for (const e of sim.drainEvents()) {
    if (e.type === 'arrived') hud.arrived(e.record, e.score);
    else if (e.type === 'door-refused') hud.toast('Doors stay closed', REFUSED[e.reason], 3.5);
    else if (e.type === 'intervention') hud.toast('Overspeed', 'Automatic braking until you are back under the limit.', 4);
    else if (e.type === 'finished') { running = false; setTimeout(() => hud.results(sim.results, restart), 3500); }
  }
}

const at = new THREE.Vector3();
function place() {
  trackToWorld(sim.train.s, 0, 0, at);
  world.group.position.copy(at).negate();
  rig.rotation.y = trackYaw(sim.train.s);
  rig.rotation.x = Math.atan(gradientAt(sim.train.s - 4));
  camera.rotation.set(pitch, yaw, 0);
  headlight.intensity = lights ? 900 : 0;
}

let last = performance.now(), owed = 0;
function frame(now: number) {
  owed += Math.min(0.1, (now - last) / 1000);
  last = now;
  while (owed >= STEP) { owed -= STEP; if (running) advance(STEP); }
  world.update(sim.train.s);
  place();
  cab.update(sim, notch, lights);
  hud.update(sim, notch, auto);
  renderer.render(scene, camera);
}

reset();
resize();
hud.menu(() => start(false), () => start(true));
renderer.setAnimationLoop(frame);

// Test hook for local development only.
if (import.meta.env.DEV) Object.assign(window, { __sim: {
  get sim() { return sim; }, renderer, camera, look: (y: number, p: number) => { yaw = y; pitch = p; },
  /** Runs the simulation forward without drawing. */
  skip(seconds: number) { for (let t = 0; t < seconds && !sim.finished; t += STEP) advance(STEP); world.update(sim.train.s, true); },
} });
