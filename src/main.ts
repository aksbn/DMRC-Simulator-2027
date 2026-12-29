import * as THREE from 'three';
import { Sound } from './audio/sound';
import { Cab } from './cab/cab';
import { KEYS, NOTCH_MAX, NOTCH_MIN, notchDemand, type Action } from './controls';
import { STATIONS } from './route/yellowLine';
import { elevationAt, gradientAt } from './route/track';
import { Autopilot, LeadTrain, STEP, timetable } from './sim/autopilot';
import { CabSystems } from './sim/cab-systems';
import { OppositeTraffic } from './sim/opposite';
import { Sim } from './sim/sim';
import { Conditions, STARTS, type TimeOfDay, type WeatherChoice } from './sim/weather';
import { ControlBar } from './ui/control-bar';
import { Hud } from './ui/hud';
import { LiveMap, setStartOfDay } from './ui/live-map';
import { Pipeline, tunnelEnvironment } from './view-effects';
import { VIEWS, ViewRig, type ViewId } from './views/cameras';
import { City, Sky } from './world/city';
import { showRoofs } from './world/elevated-station';
import { climate, hazeSeen, outdoorLight, setClimate, sunShadow } from './world/daylight';
import { opennessAt, stationAt, TUNNEL } from './world/layout';
import { Driver } from './world/driver';
import { HeadlightDust } from './world/dust';
import { stirDust } from './world/sunbeams';
import { Passengers } from './world/passengers';
import { Oncoming } from './world/oncoming';
import { PlatformGates } from './world/platform-gates';
import { tracksShare } from './world/other-track';
import { Rain } from './world/rain';
import { Signals } from './world/signals';
import { Sparks } from './world/sparks';
import { trackToWorld, trackYaw } from './world/sweep';
import { ambientScale } from './world/textures';
import { setCabGlow, setTrainGlass, TrainModel, watchTrainsFrom } from './world/train';
import { World } from './world/world';

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
// Khronos Neutral keeps the artwork's own colours; exposure is set per frame below.
renderer.toneMapping = THREE.NeutralToneMapping;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#050607');
const TUNNEL_FOG = new THREE.Color('#0b0c0d'), fog = (scene.fog = new THREE.Fog(TUNNEL_FOG.clone(), 90, 500));
const flatEnvironment = tunnelEnvironment(renderer);
scene.environment = flatEnvironment;
const ambient = new THREE.AmbientLight('#eef3f8', 1), LAMPLIGHT = new THREE.Color('#eef3f8'), SUNLIGHT = new THREE.Color('#fff1dc');
scene.add(ambient);

const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 2600);
const pipeline = new Pipeline(renderer, scene, camera);
const ui = document.querySelector<HTMLElement>('#ui')!, map = new LiveMap(ui), hud = new Hud(ui), sound = new Sound(), views = new ViewRig(camera);

// Everything in `line` uses world coordinates; the group is shifted so the train's front stays near (0,0,0).
const line = new THREE.Group();
const world = new World(), signals = new Signals(), passengers = new Passengers(), city = new City(), sky = new Sky(), oncoming = new Oncoming(), rain = new Rain();
const ownTrain = new TrainModel({ interior: true, crewed: true }), driver = new Driver(), sparks = new Sparks(), gates = new PlatformGates(), leadTrain = new TrainModel({ interior: false });
leadTrain.setView('outside');
line.add(city.group, world.group, oncoming.group, signals.group, passengers.view.group, ownTrain.group, driver.group, sparks.group, gates.group, leadTrain.group);

const cab = new Cab();
const rig = new THREE.Group();
rig.rotation.order = 'YXZ';
const BEAM = 340;
const headlight = new THREE.SpotLight('#fff3dc', BEAM, 200, 0.5, 1, 1.45);
headlight.position.set(0, 1.5, -0.4);
headlight.target.position.set(0, 0.2, -34);
const flasher = new THREE.PointLight('#ff9a1f', 0, 26, 1.4);
flasher.position.set(0, 3.3, -1.2);
cab.group.traverse((o) => { o.userData.noShadow = true; }); // it has its own lighting
const dust = new HeadlightDust();
rig.add(cab.group, headlight, headlight.target, flasher, dust.group);
scene.add(sky.group, line, rig, camera, rain.mesh);

let sim: Sim, pilot: Autopilot, lead: LeadTrain, sys: CabSystems, traffic: OppositeTraffic;
let held: Action | null = null;
let notch = NOTCH_MIN, auto = false, running = false;
let trip: { from: number; to: number; time: TimeOfDay; weather: WeatherChoice } = { from: 5, to: 11, time: 'morning', weather: 'clear' }, day = 1, station = 0;
let conditions = new Conditions(), strokes = 0, wetTime = 0;

// The graphics choice is remembered between visits.
const setting = 'graphics', graphics = {
  get cinematic() { return pipeline.cinematic.on; },
  set cinematic(on: boolean) { pipeline.cinematic.on = on; try { localStorage.setItem(setting, on ? 'cinematic' : 'standard'); } catch { /* private window */ } },
};
try { pipeline.cinematic.on = localStorage.getItem(setting) !== 'standard'; } catch { pipeline.cinematic.on = true; }
hud.graphics = graphics;

const bar = new ControlBar(ui, (a) => act(a), (n) => { sys.touch(); setNotch(n); }, () => releaseHorn(), (v) => setView(v));

function setView(id: ViewId) {
  views.set(id);
  cab.group.visible = pipeline.crisp = id === 'cab';
  ownTrain.setView(id === 'cab' ? 'cab' : 'outside');
  bar.setView(id);
  // Outside cameras can look back along the whole train.
  const behind = id === 'cab' ? 240 : 470;
  world.watching = views.watching; city.behind = id === 'cab' ? 130 : 300;
  if (sim && world.behind !== behind) { world.behind = behind; world.update(sim.train.s, true); }
}

function reset() {
  // The train in front is held for a while at one station, different each run.
  const middle = trip.to - trip.from - 2, holdAt = middle > 0 ? trip.from + 2 + Math.floor(Math.random() * middle) : -1;
  lead = new LeadTrain(trip.from, trip.to, 115, holdAt, 35 + Math.random() * 40);
  sim = new Sim({ allowed: timetable(), leader: lead, start: trip.from, end: trip.to });
  pilot = new Autopilot(sim);
  sys = new CabSystems(sim);
  conditions = new Conditions(trip.time, trip.weather);
  setClimate(conditions);
  setStartOfDay(STARTS[trip.time]);
  traffic = new OppositeTraffic(undefined, conditions.peakUntil, tracksShare);
  traffic.update(0, sim.train.s); ownTrain.bound(trip.to); leadTrain.bound(trip.to);
  cab.setRadio('Control centre. Radio check OK.');
  notch = NOTCH_MIN; auto = false; day = opennessAt(sim.train.s);
  sound.silence();
  setView('cab');
  world.update(sim.train.s, true);
  city.update(sim.train.s, 0, true);
}

function begin(from: number, to: number, withAutopilot: boolean, time = trip.time, weather = trip.weather) {
  if (from !== trip.from || to !== trip.to || time !== trip.time || weather !== trip.weather || sim.time > 0) { trip = { from, to, time, weather }; reset(); }
  auto = withAutopilot; running = true; map.visible = true; bar.shown = true;
  if (auto) sys.prepare();
  sound.start(); sound.welcome(sim);
}
const restart = () => { reset(); begin(trip.from, trip.to, false); };
function menu() { running = false; map.visible = false; bar.shown = false; sound.silence(); hud.menu(begin, { ...trip }); }
function pause() {
  if (!running) return;
  running = false; bar.shown = false; sound.horn(false); sound.suspend();
  hud.pause(() => { running = true; bar.shown = true; sound.resume(); }, () => { sound.resume(); restart(); }, () => { sound.resume(); menu(); });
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
    case 'dim': sys.headlight = sys.headlight === 1 ? 2 : 1; sound.click(); traffic.greet('flash', sim.time); break;
    case 'key': tried(sys.toggleKey()); break;
    case 'parking': { const why = sys.toggleParking(); tried(why); if (!why) sound.airRelease(); break; }
    case 'mode': { const why = sys.nextMode(); tried(why); if (!why) { if (sys.mode === 'ATO') notch = 0; hud.toast(MODE_NAMES[sys.mode][0], MODE_NAMES[sys.mode][1], 4); } break; }
    case 'ato': { const why = sys.startAto(); tried(why); if (!why) notch = 0; break; }
    case 'vigilance': sound.click(); break; // touching any control has already answered it
    case 'announce': sound.doorsAnnouncement(); break;
    case 'radio': cab.setRadio(controlCentre()); sound.radio(); break;
    case 'time': {
      const next = TIMES[(TIMES.findIndex((t) => t[0] === conditions.timeOfDay) + 1) % TIMES.length];
      conditions.setTime(next[0]); setStartOfDay(STARTS[next[0]] - sim.time); trip.time = next[0]; hud.toast(next[1], '', 2); break;
    }
    case 'weather': {
      const next = SKIES[(SKIES.findIndex((w) => w[0] === conditions.choice) + 1) % SKIES.length];
      conditions.setWeather(next[0]); trip.weather = next[0]; hud.toast(next[1], next[2], 4); break;
    }
    case 'graphics': graphics.cinematic = !graphics.cinematic; hud.toast(graphics.cinematic ? 'Cinematic graphics' : 'Standard graphics', '', 2); break;
    case 'wiper': sys.wiper = !sys.wiper; sound.click(); break;
    case 'flasher': sys.flasher = !sys.flasher; sound.click(); break;
    case 'cab-light': sys.cabLight = !sys.cabLight; sound.click(); break;
    case 'console-light': sys.consoleLight = !sys.consoleLight; sound.click(); break;
    case 'horn': held = 'horn'; sound.horn(true); traffic.greet('horn', sim.time); break;
    case 'reverser': if (!sim.setReverser(sim.train.reverser === 'F' ? 'N' : sim.train.reverser === 'N' ? 'R' : 'F')) hud.toast('Stop first', 'The reverser only moves at a stand.', 3); break;
    case 'autopilot': auto = !auto; if (auto) sys.prepare(); if (!auto) notch = leverFrom(sim.train.demand); break;
    case 'hints': hud.showHints = !hud.showHints; break;
    case 'view': views.cycle(); setView(views.current); break;
    case 'mute': sound.setMuted(!sound.muted); hud.toast(sound.muted ? 'Sound off' : 'Sound on', '', 1.5); break;
    case 'map': map.cycle(); break;
    case 'pause': pause(); break;
  }
}

addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || hud.blocked) return;
  const n = /^Digit([1-4])$/.exec(e.code);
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
canvas.addEventListener('wheel', (e) => { if (running) { e.preventDefault(); views.zoom(Math.max(-0.4, Math.min(0.4, e.deltaY * 0.0022))); } }, { passive: false });

const TIMES: [TimeOfDay, string][] = [['morning', 'Morning'], ['evening', 'Sunset'], ['night', 'Night']];
const SKIES: [WeatherChoice, string, string][] = [
  ['clear', 'Clear', 'Rails dry slowly after rain.'], ['smog', 'Winter smog', 'Far things fade early. Signals stay readable.'], ['fog', 'Fog', 'Signals and platforms appear late. Trust the cab display.'],
  ['rain', 'Monsoon rain', 'Wiper: I. Wet rails need earlier braking in the open.'], ['changing', 'Changing weather', 'It will change as you drive.'],
];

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
  const wire = sys.power(dt); if (wire && !silent) { sound.pantograph(wire); if (wire === 'folding') hud.toast('Pantographs down', 'The key is off, so the train has let go of the wire.', 4); else if (wire === 'rising') hud.toast('Pantographs rising', 'There is power once they touch the wire.', 4); }
  conditions.step(dt);
  sim.train.grip = conditions.grip(opennessAt(sim.train.s));
  sim.step(dt);
  lead.step(dt);
  for (const t of conditions.drainThunder()) if (!silent) sound.thunder(t.near, opennessAt(sim.train.s));
  traffic.update(sim.time, sim.train.s);
  for (const e of traffic.drain()) if (!silent) sound.otherHorn(e, sim.train.v);
  for (const e of sim.drainEvents()) {
    if (!silent) sound.event(e, sim);
    if (e.type === 'arrived') hud.arrived(e.record, e.score);
    else if (e.type === 'door-refused') hud.toast('Doors stay closed', REFUSED[e.reason], 3.5);
    else if (e.type === 'intervention') hud.toast('Overspeed', 'Automatic braking until you are back under the limit.', 4);
    else if (e.type === 'finished') { const done = sim; setTimeout(() => { if (sim === done) { running = false; map.visible = false; bar.shown = false; hud.results(sim.results, restart, menu); } }, 9000); }
  }
}

/** What the passengers need to know this frame. */
const scenery = () => ({ sim, others: traffic.near, eye, clock: conditions.clock, inCab: views.current === 'cab', own: (i: number) => ownTrain.coach(i), other: (id: number, i: number) => oncoming.model(id)?.coach(i), strained: pipeline.strained, sees });
/** Whether something the size of a person can be in the picture. */
const sight = new THREE.Frustum(), sightline = new THREE.Matrix4(), body = new THREE.Sphere(new THREE.Vector3(), 1.6), sees = (x: number, y: number, z: number) => { body.center.set(x - at.x, y - at.y, z - at.z); return sight.intersectsSphere(body); };
const at = new THREE.Vector3(), eye = new THREE.Vector3(), gaze = new THREE.Vector3(), watched = new THREE.Vector3();
const closed = { position: 0, side: 'right' as const };
function draw(dt: number) {
  const s = sim.train.s;
  world.update(s);
  trackToWorld(s, 0, 0, at);
  line.position.copy(at).negate();
  rig.rotation.set(Math.atan(gradientAt(s - 4)), trackYaw(s), 0);
  views.update(s, at, sim.train.v, dt);
  showRoofs(views.current === 'cab' || camera.position.y < 4.2);

  // Eyes adjust over a second or two between tunnel and daylight.
  day += (opennessAt(s) - day) * (dt ? 1 - Math.exp(-dt / 0.7) : 1);
  setClimate(conditions);
  climate.sceneLift.value = at.y;
  // In the open, plain materials follow the daylight; at night only the stations are lit.
  const sun = day * outdoorLight, here = stationAt(s), unlit = day * (1 - outdoorLight) * (here >= 0 ? 0.2 : 0.5);
  const lift = (1 + 1.5 * sun) * (1 - unlit) + 1.2 * conditions.flash * day;
  // Where the sun is a real light, less of the daylight comes from all round.
  const fill = lift * (1 - 0.62 * sunShadow.value);
  ambient.intensity = 0.95 * fill; ambient.color.lerpColors(LAMPLIGHT, SUNLIGHT, sun); scene.environmentIntensity = 0.55 * lift; ambientScale.value = fill;
  const hall = here >= 0 && day < 0.5 ? 1 : 0;
  station += (hall - station) * (dt ? 1 - Math.exp(-dt / 0.8) : 1);
  renderer.toneMappingExposure = 0.86 - 0.12 * sun + 0.16 * day * (1 - outdoorLight) + 0.36 * station;
  const thick = conditions.fog * day, wetAir = conditions.rain * day;
  fog.color.lerpColors(TUNNEL_FOG, hazeSeen, day); const haze = conditions.smog * day; fog.near = (90 + 310 * day) * (1 - 0.985 * thick) * (1 - 0.6 * wetAir) * (1 - 0.8 * haze); fog.far = (500 + 2100 * day) * (1 - 0.88 * thick) * (1 - 0.55 * wetAir) * (1 - 0.55 * haze);
  pipeline.setDaylight(sun);
  const beam = sys.key ? sys.headlight / 2 : 0, lights = beam > 0;
  // Pale railings close by would glare on an open viaduct at full strength, and by day the sun drowns the beam.
  headlight.intensity = BEAM * (beam === 0.5 ? 0.35 : beam) * (1 - day * (0.74 * (1 - outdoorLight) + 0.9 * outdoorLight));
  // In the open the beam is for the track ahead, not the trees and houses beside it.
  headlight.distance = 200 - 125 * day;
  // Dust shows in the beam wherever the air is dark, more so in fog, smog and rain.
  dust.update(s, dt, beam * (1 - hall * 0.6) * (0.26 * (1 - day) + 0.012 * day * (1 - outdoorLight) ** 2 * (1 + 3 * thick + conditions.smog))); stirDust(sim.time);
  // The amber flasher warns people on or near the track.
  flasher.intensity = sys.flasher && sys.key && performance.now() % 700 < 350 ? 26 : 0;

  camera.getWorldDirection(gaze); city.update(s, dt, false, { x: camera.position.x + at.x, z: camera.position.z + at.z, dx: gaze.x, dz: gaze.z, clock: conditions.clock });
  // On the ramps the street would hide the train from outside cameras, so it is lifted away as in the tunnels.
  if (views.current !== 'cab' && elevationAt(s - views.watching) < -3.4) city.group.visible = false;
  sky.group.visible = city.group.visible;
  sky.group.position.copy(camera.position);
  sky.setChainage(s);

  // Sun shadows are drawn round whatever the camera is watching.
  if (views.current === 'cab') watched.set(0, 0, 0); else trackToWorld(s - views.watching, 0, 0, watched).sub(at);
  pipeline.cinematic.update(day, outdoorLight, at, camera.position, sky.group, flatEnvironment, views.current === 'cab', watched);

  // The wipers run whichever camera is in use; other trains use theirs in the rain.
  cab.runWipers(dt, sys.wiper && sys.key); ownTrain.wipe = cab.wiped;
  if (cab.wiperTurn !== strokes) { strokes = cab.wiperTurn; if (sys.wiper) sound.wiper(conditions.rain * day); }
  eye.copy(camera.position).add(at); watchTrainsFrom(eye); setTrainGlass(1 - Math.min(1, sun * 1.4)); wetTime += dt; leadTrain.wipe = conditions.rain * day > 0.08 ? 0.5 - 0.5 * Math.cos(wetTime * 2.6 + 1) : 0;
  ownTrain.reach = sys.pantograph * sys.pantograph * (3 - 2 * sys.pantograph); ownTrain.update(s, sim.doors, lights);
  showDriver(dt);
  const lit = sparks.update(dt, ownTrain.contacts, sys.pantograph === 1, sim.train.v, conditions.rain * day, sim.train.traction, 1 - day * outdoorLight);
  if (lit >= 0 && running) sound.spark(1 / (1 + face.copy(ownTrain.contacts[lit]).sub(at).distanceTo(camera.position) / 22));
  const front = lead.sim.train.s;
  leadTrain.group.visible = !Number.isFinite(lead.tail()) ? false : front - s < 900;
  if (leadTrain.group.visible) leadTrain.update(front, lead.sim.doors.closed ? closed : lead.sim.doors, true);
  signals.update(sim);
  eye.copy(camera.position).add(at);
  rain.update(dt, conditions.rain * day, s, camera.position, at, rig, outdoorLight, sys.key ? sys.headlight / 2 : 0);
  oncoming.update(traffic.near, s, eye, conditions, dt); gates.update(sim, traffic.near, s, dt);
  camera.updateMatrixWorld(); sight.setFromProjectionMatrix(sightline.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)); passengers.update(scenery(), dt);
  if (cab.group.visible) {
    lightCab(s, sun, here, dt);
    cab.update(sim, notch, sys, sun, held);
    pipeline.wantBehind = conditions.rain > 0.01 && day > 0.02;
    // Rain stops reaching the glass under a station roof or in the tunnel, and what is there slowly dries.
    const falling = conditions.rain * day * (here >= 0 && s < STATIONS[here].chainage + 4 ? 0.35 : 1);
    cab.rain(dt, falling, sim.train.v, pipeline.wantBehind ? pipeline.behind.texture : null, pipeline.size.x, pipeline.size.y);
  }
}

/** The man in the cab, for the cameras outside. The light in there is the cab lamp, or what the desk and the street give. */
const face = new THREE.Vector3();
function showDriver(dt: number) {
  const { train, doors } = sim, coach = ownTrain.coach(0), away = face.copy(coach.position).sub(at).distanceTo(camera.position), dim = 1 - day * outdoorLight, glow = (sys.cabLight && sys.key ? 0.5 : 0.05) + 0.07 * dim;
  setCabGlow(glow);
  driver.update(coach, { notch, moving: !train.stopped, toStop: sim.toMarker, serving: sim.serving, doorsOpen: doors.state === 'open' || doors.state === 'opening', doorSide: doors.side, emergency: train.emergency, horn: held === 'horn', pull: train.a }, views.current !== 'cab' && away < 160, glow, dt);
}

// What the cab's windows let in: sky and ground outdoors, passing lamps in the tunnel, the hall lights in a station.
const above = new THREE.Color(), below = new THREE.Color(), beamIn = new THREE.Color(), lampColour = new THREE.Color('#eef4ff');
let roofed = 0;
function lightCab(s: number, sun: number, here: number, dt: number) {
  const { skyColour, groundColour, sunColour, streetGlow, roofGlow, dusk } = climate, cover = here >= 0 && day > 0.5 ? 1 : 0;
  roofed += (cover - roofed) * (dt ? 1 - Math.exp(-dt / 0.35) : 1);
  const open = day * (1 - 0.55 * roofed), clearSun = day * (1 - roofed) * (1 - conditions.rain) * (1 - conditions.fog);
  above.copy(skyColour.value).lerp(beamIn.setScalar((skyColour.value.r + skyColour.value.g + skyColour.value.b) / 3), 0.45).multiplyScalar(1.1 * open).lerp(beamIn.copy(sunColour.value).multiplyScalar(0.5), 0.12 * dusk.value * open);
  below.copy(groundColour.value).multiplyScalar(0.7 * open); below.r += sunColour.value.r * 0.09 * clearSun; below.g += sunColour.value.g * 0.09 * clearSun; below.b += sunColour.value.b * 0.09 * clearSun;
  below.add(beamIn.copy(streetGlow.value).multiplyScalar(0.35 * day)); above.add(beamIn.copy(roofGlow.value).multiplyScalar(0.22 * roofed)); below.add(beamIn.multiplyScalar(0.6));
  // Each tunnel lamp sweeps light across the desk as it goes by.
  const pass = Math.pow(0.5 + 0.5 * Math.cos(((s + 2) / TUNNEL.lampSpacing) * Math.PI * 2), 3), lamps = (1 - day) * (0.05 + 0.11 * pass + 0.42 * station);
  above.add(beamIn.copy(lampColour).multiplyScalar(lamps)); below.add(beamIn.multiplyScalar(0.55));
  if (sys.key) below.addScalar(0.012 * sys.headlight);
  beamIn.copy(sunColour.value).multiplyScalar(1.6 * clearSun * (sun > 0.02 ? 1 : 0));
  // Eyes open up in dull light, so overcast and night cabs stay readable.
  const adapt = 1 + day * (0.9 * (1 - clearSun) + 1.1 * (1 - outdoorLight)); above.multiplyScalar(adapt); below.multiplyScalar(adapt);
  cab.light(renderer, camera, above, below, climate.sunDirection.value, beamIn);
}

let last = performance.now(), owed = 0;
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  owed += dt; last = now;
  while (owed >= STEP) { owed -= STEP; if (running) advance(STEP); }
  draw(running ? dt : 0);
  hud.weather = { rain: conditions.rain * day, wet: conditions.wet * day };
  hud.update(sim, notch, auto, sys);
  bar.update(sim, notch, sys);
  sound.update(sim, running, views.current === 'cab' ? 'cab' : 'outside');
  sound.weather(running ? conditions.rain * opennessAt(sim.train.s) : 0, sim.train.v, views.current === 'cab');
  sound.otherTrain(traffic.near[0], sim.train.v, running, tracksShare(sim.train.s), views.current !== 'cab');
  map.update(sim, Number.isFinite(lead.tail()) ? lead.sim.train.s : null, now, traffic.near);
  pipeline.render(now);
}

/** Draws one frame of each kind of place behind the menu, so that no shader has to be built while driving. */
function warmUp() {
  const start = sim.train.s;
  for (const [i, back, view] of [[5, 300, 'cab'], [5, 300, 'outside'], [5, 40, 'back'], [6, -900, 'cab'], [6, -900, 'outside'], [9, 100, 'cab'], [9, 100, 'front'], [14, 400, 'cab'], [14, 400, 'outside']] as const) {
    setView(view); sim.train.s = STATIONS[i].chainage - back; day = opennessAt(sim.train.s);
    world.update(sim.train.s, true); city.update(sim.train.s, 0, true); draw(0); pipeline.render(performance.now());
  }
  sim.train.s = start; reset();
}

reset();
resize();
menu();
warmUp();
renderer.setAnimationLoop(frame);

// Test hook for local development only.
if (import.meta.env.DEV) Object.assign(window, { __sim: {
  get sim() { return sim; }, pipeline, get sys() { return sys; }, get traffic() { return traffic; }, oncoming, cab, act, setNotch, renderer, scene, camera, views, setView, sound, begin, passengers, driver, gates, sparks, ownTrain, city, stations: STATIONS,
  get conditions() { return conditions; },
  /** Runs the simulation forward without drawing. */
  skip(seconds: number) { let owed = 0; for (let t = 0; t < seconds && !sim.finished; t += STEP) { advance(STEP, true); if ((owed += STEP) >= 0.1) { owed -= 0.1; passengers.step(scenery()); } } world.update(sim.train.s, true); city.update(sim.train.s, 0, true); },
  /** Plays exact game time frame by frame, however slow the page. The last frame stays on screen. */
  film(seconds: number, rate = 20) { const n = Math.round(seconds * rate); let owed = 0; for (let i = 0; i < n; i++) { owed += 1 / rate; while (owed >= STEP) { owed -= STEP; if (!sim.finished) advance(STEP, true); } draw(1 / rate); if (i === n - 1) pipeline.render(performance.now()); } },
  /** Runs until `metres` short of a station's marker, on autopilot. */
  goto(station: number, metres: number) { auto = true; for (let i = 0; i < 2e5 && !(sim.station === station && sim.toMarker <= metres) && !sim.finished; i++) advance(STEP, true); world.update(sim.train.s, true); city.update(sim.train.s, 0, true); day = opennessAt(sim.train.s); return sim.toMarker; },
  /** Draws once now and returns the time in ms, including the GPU. */
  cost(n = 20) { const g = renderer.getContext(), px = new Uint8Array(4), t = performance.now(); for (let i = 0; i < n; i++) { draw(1 / 60); pipeline.render(performance.now()); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); } return (performance.now() - t) / n; },
} });
