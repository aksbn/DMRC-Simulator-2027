import * as THREE from 'three';
import { Sound } from './audio/sound';
import { Cab } from './cab/cab';
import { KEYS, NOTCH_MAX, NOTCH_MIN, notchDemand, type Action } from './controls';
import { STATIONS } from './route/yellowLine';
import { gradientAt } from './route/track';
import { Autopilot, LeadTrain, STEP, timetable } from './sim/autopilot';
import { CabSystems } from './sim/cab-systems';
import { Sim } from './sim/sim';
import { Hud } from './ui/hud';
import { LiveMap } from './ui/live-map';
import { Pipeline, tunnelEnvironment } from './view-effects';
import { VIEWS, ViewRig, type ViewId } from './views/cameras';
import { City, Sky } from './world/city';
import { HAZE } from './world/daylight';
import { opennessAt, stationAt } from './world/layout';
import { Crowd, setCrowdLight } from './world/passengers';
import { Signals } from './world/signals';
import { trackToWorld, trackYaw } from './world/sweep';
import { ambientScale } from './world/textures';
import { TrainModel } from './world/train';
import { World } from './world/world';

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
// Khronos Neutral keeps the artwork's own colours; exposure is set per frame below.
renderer.toneMapping = THREE.NeutralToneMapping;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#050607');
const TUNNEL_FOG = new THREE.Color('#0b0c0d'), fog = (scene.fog = new THREE.Fog(TUNNEL_FOG.clone(), 90, 500));
scene.environment = tunnelEnvironment(renderer);
const ambient = new THREE.AmbientLight('#eef3f8', 1), LAMPLIGHT = new THREE.Color('#eef3f8'), SUNLIGHT = new THREE.Color('#fff1dc');
scene.add(ambient);

const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 2600);
const pipeline = new Pipeline(renderer, scene, camera);
const ui = document.querySelector<HTMLElement>('#ui')!, map = new LiveMap(ui), hud = new Hud(ui), sound = new Sound(), views = new ViewRig(camera);

// Everything in `line` uses world coordinates; the group is shifted so the train's front stays near (0,0,0).
const line = new THREE.Group();
const world = new World(), signals = new Signals(), crowd = new Crowd(), city = new City(), sky = new Sky();
const ownTrain = new TrainModel({ interior: true }), leadTrain = new TrainModel({ interior: false });
leadTrain.setView('outside');
line.add(city.group, world.group, signals.group, crowd.group, ownTrain.group, leadTrain.group);

const cab = new Cab();
const rig = new THREE.Group();
rig.rotation.order = 'YXZ';
const BEAM = 340;
const headlight = new THREE.SpotLight('#fff3dc', BEAM, 200, 0.5, 1, 1.45);
headlight.position.set(0, 1.5, -0.4);
headlight.target.position.set(0, 0.2, -34);
const flasher = new THREE.PointLight('#ff9a1f', 0, 26, 1.4);
flasher.position.set(0, 3.3, -1.2);
rig.add(cab.group, headlight, headlight.target, flasher);
scene.add(sky.group, line, rig, camera);

let sim: Sim, pilot: Autopilot, lead: LeadTrain, sys: CabSystems;
let held: Action | null = null;
let notch = NOTCH_MIN, auto = false, running = false;
let trip = { from: 5, to: 11 }, day = 1, station = 0;

function setView(id: ViewId) {
  views.set(id);
  cab.group.visible = id === 'cab';
  ownTrain.setView(id === 'cab' || id === 'window' || id === 'saloon' ? id : 'outside');
  hud.showStrip = id !== 'cab';
}

function reset() {
  // The train in front is held for a while at one station, different each run.
  const middle = trip.to - trip.from - 2, holdAt = middle > 0 ? trip.from + 2 + Math.floor(Math.random() * middle) : -1;
  lead = new LeadTrain(trip.from, trip.to, 115, holdAt, 35 + Math.random() * 40);
  sim = new Sim({ allowed: timetable(), leader: lead, start: trip.from, end: trip.to });
  pilot = new Autopilot(sim);
  sys = new CabSystems(sim);
  cab.setRadio('Control centre. Radio check OK.');
  notch = NOTCH_MIN; auto = false; day = opennessAt(sim.train.s);
  sound.silence();
  setView('cab');
  world.update(sim.train.s, true);
  city.update(sim.train.s, 0, true);
}

function begin(from: number, to: number, withAutopilot: boolean) {
  if (from !== trip.from || to !== trip.to || sim.time > 0) { trip = { from, to }; reset(); }
  auto = withAutopilot; running = true; map.visible = true;
  if (auto) sys.prepare();
  sound.start(); sound.welcome(sim);
}
const restart = () => { reset(); begin(trip.from, trip.to, false); };
function menu() { running = false; map.visible = false; sound.silence(); hud.menu(begin, { ...trip }); }
function pause() {
  if (!running) return;
  running = false; sound.horn(false); sound.suspend();
  hud.pause(() => { running = true; sound.resume(); }, () => { sound.resume(); restart(); }, () => { sound.resume(); menu(); });
}

const leverFrom = (d: number) => Math.round(d > 0 ? d * NOTCH_MAX : -d * NOTCH_MIN);

function setNotch(n: number) {
  const next = Math.max(NOTCH_MIN, Math.min(NOTCH_MAX, n));
  if (next !== notch) sound.click();
  notch = next;
  if (auto) { auto = false; sys.touch(); }
  if (sys.takeOver()) hud.toast('ATO off', 'You have the train, in coded manual.', 3);
}

/** What the control centre says when called. */
function controlCentre() {
  const gap = lead.tail() - sim.train.s;
  if (sim.heldByTraffic) return `Train ahead, ${Math.max(0, Math.round(gap / 10) * 10)} m. Follow cab signals.`;
  if (sim.serving) return sim.dwell > 0 ? 'Continue boarding. Depart on signal.' : 'Line clear. Close doors and depart.';
  if (sim.lateness > 10) return `You are ${Math.round(sim.lateness)} s late. Keep to permitted speed.`;
  return `Line clear to ${STATIONS[sim.station].name}.`;
}

/** Reports a refused control on screen; otherwise clicks. */
function tried(why: string | null) { if (why) hud.toast('Not now', why, 3); else sound.click(); }

function act(a: Action) {
  if (!running) return;
  sys.touch();
  cab.press(a);
  switch (a) {
    case 'power': setNotch(notch + 1); break;
    case 'brake': setNotch(notch - 1); break;
    case 'neutral': setNotch(0); break;
    case 'emergency': sim.emergencyBrake(); setNotch(Math.min(notch, 0)); break;
    case 'reset': if (sim.train.emergency && !sim.resetEmergency()) hud.toast('Not yet', 'Stop the train with the lever out of power, then reset.'); break;
    case 'doors-left': sim.openDoors('left'); break;
    case 'doors-right': sim.openDoors('right'); break;
    case 'doors-close': if (sim.doors.closed) hud.toast('Doors are closed', '', 1.5); else if (sim.serving && sim.dwell > 0) hud.toast('Passengers still boarding', '', 2.5); else sim.closeDoors(); break;
    case 'lights': sys.headlight = ((sys.headlight + 1) % 3) as 0 | 1 | 2; sound.click(); break;
    case 'dim': sys.headlight = sys.headlight === 1 ? 2 : 1; sound.click(); break;
    case 'key': tried(sys.toggleKey()); break;
    case 'parking': { const why = sys.toggleParking(); tried(why); if (!why) sound.airRelease(); break; }
    case 'mode': { const why = sys.nextMode(); tried(why); if (!why) { if (sys.mode === 'ATO') notch = 0; hud.toast(MODE_NAMES[sys.mode][0], MODE_NAMES[sys.mode][1], 4); } break; }
    case 'ato': { const why = sys.startAto(); tried(why); if (!why) notch = 0; break; }
    case 'vigilance': sound.click(); break; // touching any control has already answered it
    case 'announce': sound.doorsAnnouncement(); break;
    case 'radio': cab.setRadio(controlCentre()); sound.radio(); break;
    case 'wiper': sys.wiper = !sys.wiper; sound.click(); break;
    case 'flasher': sys.flasher = !sys.flasher; sound.click(); break;
    case 'cab-light': sys.cabLight = !sys.cabLight; sound.click(); break;
    case 'console-light': sys.consoleLight = !sys.consoleLight; sound.click(); break;
    case 'horn': held = 'horn'; sound.horn(true); break;
    case 'reverser': if (!sim.setReverser(sim.train.reverser === 'F' ? 'N' : sim.train.reverser === 'N' ? 'R' : 'F')) hud.toast('Stop first', 'The reverser only moves at a stand.', 3); break;
    case 'autopilot': auto = !auto; if (auto) sys.prepare(); if (!auto) notch = leverFrom(sim.train.demand); break;
    case 'hints': hud.showHints = !hud.showHints; break;
    case 'view': views.cycle(); setView(views.current); break;
    case 'mute': sound.setMuted(!sound.muted); hud.toast(sound.muted ? 'Sound off' : 'Sound on', '', 1.5); break;
    case 'map': map.visible = !map.visible; break;
    case 'pause': pause(); break;
  }
}

addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || hud.blocked) return;
  const n = /^Digit([1-5])$/.exec(e.code);
  if (n) { setView(VIEWS[+n[1] - 1].id); return; }
  const a = KEYS[e.code];
  if (!a) return;
  e.preventDefault();
  if (e.repeat && a !== 'power' && a !== 'brake') return;
  act(a);
});
const releaseHorn = () => { held = null; sound.horn(false); };
addEventListener('keyup', (e) => { if (KEYS[e.code] === 'horn') releaseHorn(); });
addEventListener('blur', releaseHorn);
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

// Pointer: click controls, drag the lever, or drag anywhere else to look round.
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
let drag: 'look' | 'lever' | null = null, fromY = 0, fromNotch = 0;
const pick = (e: PointerEvent) => {
  if (!cab.group.visible) return undefined;
  ndc.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
  ray.setFromCamera(ndc, camera);
  return ray.intersectObjects(cab.pickables, false)[0]?.object;
};
canvas.addEventListener('pointerdown', (e) => {
  if (!running) return;
  canvas.setPointerCapture(e.pointerId);
  const hit = pick(e);
  if (hit?.userData.action) { act(hit.userData.action); return; }
  drag = hit?.userData.lever ? 'lever' : 'look';
  fromY = e.clientY; fromNotch = notch;
});
canvas.addEventListener('pointermove', (e) => {
  if (drag === 'look') views.look(e.movementX, e.movementY);
  else if (drag === 'lever') setNotch(fromNotch + Math.round((fromY - e.clientY) / 18));
  else {
    const over = running ? pick(e) : undefined;
    canvas.style.cursor = over && (over.userData.action || over.userData.lever) ? 'pointer' : '';
    hud.tip(over?.userData.label, e.clientX, e.clientY);
  }
});
for (const t of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(t, () => { drag = null; releaseHorn(); });
canvas.addEventListener('pointerleave', () => hud.tip(undefined, 0, 0));

function resize() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  pipeline.resize(innerWidth, innerHeight);
}
addEventListener('resize', resize);

const MODE_NAMES = {
  ATO: ['ATO', 'The train drives itself. Close the doors, then press ATO start (G).'],
  CM: ['Coded manual', 'You drive, with the cab signals protecting the train.'],
  RM: ['Restricted manual', 'You drive, up to 25 km/h.'],
} as const;

const REFUSED = {
  moving: 'Stop the train first.',
  'not-at-platform': 'Stop within 3 m of the marker first.',
  'wrong-side': 'The platform is on the other side.',
};

function advance(dt: number, silent = false) {
  if (auto) { pilot.step(dt); notch = leverFrom(sim.train.demand); sys.touch(); }
  else {
    const was = sys.vigilance;
    sys.step(dt, notchDemand(notch));
    if (!silent && sys.vigilance === 'alert' && was === 'ok') sound.vigilance();
  }
  sim.step(dt);
  lead.step(dt);
  for (const e of sim.drainEvents()) {
    if (!silent) sound.event(e, sim);
    if (e.type === 'arrived') hud.arrived(e.record, e.score);
    else if (e.type === 'door-refused') hud.toast('Doors stay closed', REFUSED[e.reason], 3.5);
    else if (e.type === 'intervention') hud.toast('Overspeed', 'Automatic braking until you are back under the limit.', 4);
    else if (e.type === 'finished') { const done = sim; setTimeout(() => { if (sim === done) { running = false; map.visible = false; hud.results(sim.results, restart, menu); } }, 9000); }
  }
}

const at = new THREE.Vector3(), eye = new THREE.Vector3();
const closed = { position: 0, side: 'right' as const };
function draw(dt: number) {
  const s = sim.train.s;
  world.update(s);
  trackToWorld(s, 0, 0, at);
  line.position.copy(at).negate();
  rig.rotation.set(Math.atan(gradientAt(s - 4)), trackYaw(s), 0);
  views.update(s, at, sim.train.v, dt);

  // Eyes adjust over a second or two between tunnel and daylight.
  day += (opennessAt(s) - day) * (dt ? 1 - Math.exp(-dt / 0.7) : 1);
  const lift = 1 + 1.5 * day;
  ambient.intensity = 0.95 * lift; ambient.color.lerpColors(LAMPLIGHT, SUNLIGHT, day); scene.environmentIntensity = 0.55 * lift; ambientScale.value = lift;
  const hall = stationAt(s) >= 0 && day < 0.5 ? 1 : 0;
  station += (hall - station) * (dt ? 1 - Math.exp(-dt / 0.8) : 1);
  renderer.toneMappingExposure = 0.86 - 0.12 * day + 0.36 * station;
  fog.color.lerpColors(TUNNEL_FOG, HAZE, day); fog.near = 90 + 310 * day; fog.far = 500 + 2100 * day;
  setCrowdLight(1 + 0.75 * day);
  pipeline.setDaylight(day);
  const beam = sys.key ? sys.headlight / 2 : 0, lights = beam > 0;
  headlight.intensity = BEAM * (beam === 0.5 ? 0.35 : beam);
  // The amber flasher warns people on or near the track.
  flasher.intensity = sys.flasher && sys.key && performance.now() % 700 < 350 ? 26 : 0;

  city.update(s, dt);
  sky.group.visible = city.group.visible;
  sky.group.position.copy(camera.position);
  sky.setChainage(s);

  ownTrain.update(s, sim.doors, lights);
  const front = lead.sim.train.s;
  leadTrain.group.visible = !Number.isFinite(lead.tail()) ? false : front - s < 900;
  if (leadTrain.group.visible) leadTrain.update(front, lead.sim.doors.closed ? closed : lead.sim.doors, true);
  signals.update(sim);
  eye.copy(camera.position).add(at);
  crowd.update(sim, eye, dt);
  if (cab.group.visible) cab.update(sim, notch, sys, day, held);
}

let last = performance.now(), owed = 0;
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  owed += dt; last = now;
  while (owed >= STEP) { owed -= STEP; if (running) advance(STEP); }
  draw(running ? dt : 0);
  hud.update(sim, notch, auto, sys, views.current !== 'cab' && views.current !== 'window');
  sound.update(sim, running, views.current === 'cab' || views.current === 'saloon' ? views.current : 'outside');
  map.update(sim, Number.isFinite(lead.tail()) ? lead.sim.train.s : null, now);
  pipeline.render(now);
}

reset();
resize();
menu();
renderer.setAnimationLoop(frame);

// Test hook for local development only.
if (import.meta.env.DEV) Object.assign(window, { __sim: {
  get sim() { return sim; }, get sys() { return sys; }, cab, act, setNotch, renderer, scene, camera, views, setView, sound, begin, stations: STATIONS,
  /** Runs the simulation forward without drawing. */
  skip(seconds: number) { for (let t = 0; t < seconds && !sim.finished; t += STEP) advance(STEP, true); world.update(sim.train.s, true); city.update(sim.train.s, 0, true); },
  /** Runs until `metres` short of a station's marker, on autopilot. */
  goto(station: number, metres: number) { auto = true; for (let i = 0; i < 2e5 && !(sim.station === station && sim.toMarker <= metres) && !sim.finished; i++) advance(STEP, true); world.update(sim.train.s, true); city.update(sim.train.s, 0, true); day = opennessAt(sim.train.s); return sim.toMarker; },
  /** Draws once now and returns the time in ms, including the GPU. */
  cost(n = 20) { const g = renderer.getContext(), px = new Uint8Array(4), t = performance.now(); for (let i = 0; i < n; i++) { draw(1 / 60); pipeline.render(performance.now()); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); } return (performance.now() - t) / n; },
} });
