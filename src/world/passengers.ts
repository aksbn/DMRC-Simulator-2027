import * as THREE from 'three';
import { STATIONS, TRAIN } from '../route/yellowLine';
import type { OtherTrain } from '../sim/opposite';
import type { Sim } from '../sim/sim';
import { PLATFORM, stationSpan, otherTrackAt } from './layout';
import atlas from './passengers.json';
import { trackToWorld } from './sweep';
import { texture } from './textures';

/** Door centres in coach space, measured from the centre towards the trailing end. */
export const DOOR_CENTRES = [-7.85, -2.65, 2.65, 7.85] as const;

const WAITING = 45;
const ALIGHTING = 6;
const BUILD_DISTANCE = 500;
const DRAW_DISTANCE = 400;
const platformSpans = STATIONS.map(stationSpan);
const WAIT_LANE = PLATFORM.edge + 1.08;
const DOOR_EDGE = TRAIN.width / 2 - 0.14;
const interpolate = THREE.MathUtils.lerp;
const clamp01 = (n: number) => THREE.MathUtils.clamp(n, 0, 1);

function seeded(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
}

interface Figure {
  cell: number;
  height: number;
  brightness: number;
}

function figure(random: () => number): Figure {
  return {
    cell: Math.floor(random() * atlas.cells.length),
    height: interpolate(1.52, 1.8, random()),
    brightness: interpolate(0.78, 1.04, random()),
  };
}

let cutoutMaterial: THREE.MeshBasicMaterial | undefined;
let shadowMaterial: THREE.MeshBasicMaterial | undefined;
let crowdLight = 1;

export function setCrowdLight(brightness: number): void {
  crowdLight = brightness;
  cutoutMaterial?.color.setScalar(brightness);
}

function cutouts() {
  if (cutoutMaterial) return cutoutMaterial;
  cutoutMaterial = new THREE.MeshBasicMaterial({
    map: texture('passengers', { repeat: false }),
    side: THREE.DoubleSide,
    alphaTest: 0.5,
    alphaHash: true,
  });
  cutoutMaterial.color.setScalar(crowdLight);
  cutoutMaterial.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n attribute vec4 atlasCell; attribute float figureOpacity; varying float vFigureOpacity;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n vMapUv = atlasCell.xy + vMapUv * atlasCell.zw; vFigureOpacity = figureOpacity;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n varying float vFigureOpacity;')
      .replace('#include <alphahash_fragment>', 'diffuseColor.a = vFigureOpacity;\n #include <alphahash_fragment>');
  };
  return cutoutMaterial;
}

function shadows() {
  if (shadowMaterial) return shadowMaterial;
  shadowMaterial = new THREE.MeshBasicMaterial({
    color: '#161311', transparent: true, depthWrite: false, toneMapped: false,
  });
  shadowMaterial.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n attribute float figureOpacity; varying float vFigureOpacity; varying vec2 vShadowUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n vShadowUv = uv; vFigureOpacity = figureOpacity;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n varying float vFigureOpacity; varying vec2 vShadowUv;')
      .replace('#include <alphamap_fragment>', 'diffuseColor.a *= 0.36 * vFigureOpacity * (1.0 - smoothstep(0.0, 1.0, length(vShadowUv * 2.0 - 1.0)));');
  };
  return shadowMaterial;
}

class Figures {
  private readonly cutouts: THREE.InstancedMesh;
  private readonly shadows: THREE.InstancedMesh;
  private readonly cells: THREE.InstancedBufferAttribute;
  private readonly opacity: THREE.InstancedBufferAttribute;
  private readonly transform = new THREE.Object3D();
  private readonly shade = new THREE.Color();

  constructor(group: THREE.Group, capacity: number) {
    this.cells = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.opacity = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage);
    const upright = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    upright.setAttribute('atlasCell', this.cells);
    upright.setAttribute('figureOpacity', this.opacity);
    const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    flat.setAttribute('figureOpacity', this.opacity);
    this.cutouts = new THREE.InstancedMesh(upright, cutouts(), capacity);
    this.shadows = new THREE.InstancedMesh(flat, shadows(), capacity);
    this.cutouts.frustumCulled = this.shadows.frustumCulled = false;
    this.cutouts.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.finish(0);
    group.add(this.cutouts, this.shadows);
  }

  place(i: number, person: Figure, x: number, y: number, z: number, yaw: number, opacity: number, lift = 0) {
    const cell = atlas.cells[person.cell];
    this.cells.setXYZW(i, cell.u, cell.v, cell.w, cell.h);
    this.opacity.setX(i, opacity);
    this.cutouts.setColorAt(i, this.shade.setScalar(person.brightness));
    this.transform.position.set(x, y + lift, z);
    this.transform.rotation.y = yaw;
    this.transform.scale.set(person.height * cell.aspect, person.height, 1);
    this.transform.updateMatrix();
    this.cutouts.setMatrixAt(i, this.transform.matrix);
    this.transform.position.y = y + 0.009;
    this.transform.scale.set(person.height * 0.39, 1, 0.46);
    this.transform.updateMatrix();
    this.shadows.setMatrixAt(i, this.transform.matrix);
  }

  finish(count: number) {
    this.cutouts.count = this.shadows.count = count;
    this.cutouts.instanceMatrix.needsUpdate = this.shadows.instanceMatrix.needsUpdate = true;
    if (this.cutouts.instanceColor) this.cutouts.instanceColor.needsUpdate = true;
    this.cells.needsUpdate = this.opacity.needsUpdate = true;
  }
}

interface WaitingFigure extends Figure {
  chainage: number;
  right: number;
  delay: number;
  pace: number;
  target: number;
  progress: number;
  boarded: boolean;
  refillAfter: number;
}

interface AlightingFigure extends Figure {
  door: number;
  start: number;
  exit: number;
  right: number;
  delay: number;
  progress: number;
}

class PlatformCrowd {
  readonly from: number;
  readonly to: number;
  readonly waiting: WaitingFigure[] = [];
  readonly alighting: AlightingFigure[] = [];
  elapsed = 0;
  departed = 0;
  started = false;
  /** Train being boarded on the far side, so the next one starts afresh. */
  service = -1;
  /** For the far platform: distance between the tracks, measured towards our platform. */
  private readonly across: number;
  private readonly sign: number;
  private readonly origin: number;
  private readonly path: Float32Array;

  /** `far` is the platform for the other track. It mirrors ours, so every position is worked out the same way. */
  constructor(index: number, private readonly far = false) {
    const station = STATIONS[index];
    const { from, to } = platformSpans[index];
    const island = station.platform === 'island';
    const width = island ? PLATFORM.islandWidth : PLATFORM.sideWidth;
    const column = PLATFORM.edge + width / 2;
    this.from = from;
    this.to = to;
    this.sign = station.doors === 'right' ? 1 : -1;
    this.across = otherTrackAt(station) * (island ? 1 : -1);

    // Keep a waiting lane clear of the stair footprint and of the column plinths.
    const random = seeded(913 + index * 9397 + (far ? 40503 : 0));
    while (this.waiting.length < WAITING) {
      const c = interpolate(from + 5, to - 5, (random() + random()) / 2);
      const r = WAIT_LANE + 0.15 + random() ** 1.8 * (island ? 2.9 : width * 0.65 - 1.2);
      const nearColumn = Math.abs(r - column) < 0.9 && Math.abs(c - from - 8 - Math.round((c - from - 8) / 12) * 12) < 1;
      const nearStairs = Math.abs(c - (from + to) / 2) < 10 && r > column - 2.1;
      const nearBench = Math.abs(r - column) < 0.94 && Math.abs(c - from - 14 - Math.round((c - from - 14) / 24) * 24) < 1.8;
      if (nearColumn || nearStairs || nearBench || this.waiting.some((p) => Math.hypot(p.chainage - c, p.right - r) < 0.92)) continue;
      this.waiting.push({
        ...figure(random), chainage: c, right: r,
        delay: 1.45 + random() * 3.1, pace: 1.08 + random() * 0.34,
        target: c, progress: 0, boarded: false, refillAfter: 16 + random() * 54,
      });
    }

    for (let i = 0; i < ALIGHTING; i++) {
      const door = (i * 5 + index * 3) % (TRAIN.coaches * DOOR_CENTRES.length);
      this.alighting.push({
        ...figure(random), door, start: 0, exit: (i % 2 ? 1 : -1) * (9 + random() * 13),
        right: WAIT_LANE + random() * 0.14, delay: 0.12 + i * 0.27, progress: -1,
      });
    }

    this.origin = from - 3;
    const samples = Math.ceil((to + 3 - this.origin) * 2) + 1;
    this.path = new Float32Array(samples * 5);
    const centre = new THREE.Vector3(), edge = new THREE.Vector3();
    for (let i = 0; i < samples; i++) {
      const c = this.origin + i / 2;
      trackToWorld(c, 0, PLATFORM.height, centre);
      trackToWorld(c, this.sign, PLATFORM.height, edge);
      const offset = i * 5;
      this.path[offset] = centre.x;
      this.path[offset + 1] = centre.y;
      this.path[offset + 2] = centre.z;
      this.path[offset + 3] = edge.x - centre.x;
      this.path[offset + 4] = edge.z - centre.z;
    }
  }

  place(c: number, lateral: number, out: THREE.Vector3) {
    const r = this.far ? this.across - lateral : lateral;
    const sample = THREE.MathUtils.clamp((c - this.origin) * 2, 0, this.path.length / 5 - 1.001);
    const row = Math.floor(sample), t = sample - row;
    const i = row * 5, j = i + 5;
    const v = this.path;
    out.x = interpolate(v[i] + r * v[i + 3], v[j] + r * v[j + 3], t);
    out.y = interpolate(v[i + 1], v[j + 1], t);
    out.z = interpolate(v[i + 2] + r * v[i + 4], v[j + 2] + r * v[j + 4], t);
  }

  /** Ready for the next train. Anyone who boarded close to the viewer stays gone rather than popping back. */
  renew(service: number, eye: THREE.Vector3, point: THREE.Vector3) {
    const gone = this.waiting.filter((p) => p.boarded && (this.place(p.chainage, p.right, point), eye.distanceToSquared(point) < 52 ** 2));
    this.reset();
    for (const p of gone) p.boarded = true;
    this.service = service;
  }

  reset() {
    this.elapsed = this.departed = 0;
    this.started = false;
    for (const p of this.waiting) {
      p.progress = 0;
      p.boarded = false;
    }
    for (const p of this.alighting) p.progress = -1;
  }
}

/** `way` is 1 for our southbound trains and -1 for northbound ones. */
const doorChainage = (front: number, door: number, way: number) => front
  - way * ((Math.floor(door / DOOR_CENTRES.length) + 0.5) * TRAIN.coachLength + DOOR_CENTRES[door % DOOR_CENTRES.length]);

function nearestDoor(front: number, c: number, way: number) {
  let nearest = front, distance = Infinity;
  for (let door = 0; door < TRAIN.coaches * DOOR_CENTRES.length; door++) {
    const d = doorChainage(front, door, way);
    const gap = Math.abs(c - d);
    if (gap < distance) {
      distance = gap;
      nearest = d;
    }
  }
  return nearest;
}

export class Crowd {
  readonly group = new THREE.Group();
  /** Two per station: ours, then the one for the other track. */
  private readonly platforms: (PlatformCrowd | undefined)[] = new Array(2 * STATIONS.length);
  private readonly figures: Figures;
  private readonly point = new THREE.Vector3();
  private sim?: Sim;

  constructor() {
    // Only platforms whose drawing ranges overlap can share the batch in one frame.
    let mostVisible = 0, first = 0;
    platformSpans.forEach(({ from }, last) => {
      while (platformSpans[first].to + DRAW_DISTANCE < from - DRAW_DISTANCE) first++;
      mostVisible = Math.max(mostVisible, last - first + 1);
    });
    this.figures = new Figures(this.group, 2 * mostVisible * (WAITING + ALIGHTING));
  }

  update(sim: Sim, eye: THREE.Vector3, dt: number, others: readonly OtherTrain[] = []): void {
    if (sim !== this.sim) {
      for (const platform of this.platforms) platform?.reset();
      this.sim = sim;
    }

    const player = sim.train.s;
    let count = 0;
    for (let slot = 0; slot < this.platforms.length; slot++) {
      const i = slot >> 1, far = slot % 2 === 1, way = far ? -1 : 1;
      const { from, to } = platformSpans[i], station = STATIONS[i];
      let platform = this.platforms[slot];
      if (!platform) {
        if (player < from - BUILD_DISTANCE || player > to + BUILD_DISTANCE) continue;
        platform = this.platforms[slot] = new PlatformCrowd(i, far);
      }
      const near = player >= from - DRAW_DISTANCE && player <= to + DRAW_DISTANCE;
      const other = far ? others.find((o) => o.station === i) : undefined;
      if (other && other.id !== platform.service) platform.renew(other.id, eye, this.point);
      const front = far ? other?.front ?? 0 : player;
      const serving = far ? !!other : sim.serving && sim.station === i && sim.doors.side === station.doors;
      const leaf = far ? other?.doors.position ?? 0 : sim.doors.position;
      const open = serving && leaf > 0.14;
      const passable = open && leaf > 0.64;
      const departed = far ? !other : sim.station > i;
      if (departed && platform.started) platform.departed += dt;

      if (open && !platform.started) {
        platform.started = true;
        for (const p of platform.waiting) p.target = nearestDoor(front, p.chainage, way);
      }
      if (open) platform.elapsed += dt;
      if (!near) {
        if (platform.departed > 72) platform.reset();
        continue;
      }

      for (let j = 0; j < platform.waiting.length; j++) {
        const p = platform.waiting[j];
        const boards = j % 2 === 0 && p.target > platform.from + 1 && p.target < platform.to - 1;
        const along = Math.abs(p.target - p.chainage), toLane = p.right - WAIT_LANE;
        const walk = toLane + along + WAIT_LANE - DOOR_EDGE;
        const gate = (toLane + along + WAIT_LANE - (PLATFORM.edge + 0.38)) / walk;
        if (boards && !p.boarded) {
          if (open && platform.elapsed > p.delay && (passable || p.progress < gate)) {
            p.progress = Math.min(p.progress + dt * p.pace / walk, passable ? 1 : gate);
            p.boarded = p.progress === 1;
          } else if (!open) {
            p.progress = Math.max(0, p.progress - dt * p.pace / walk);
          }
        }

        const travelled = p.progress * walk;
        const c = interpolate(p.chainage, p.target, along > 0 ? clamp01((travelled - toLane) / along) : 1);
        const r = p.right - Math.min(toLane, travelled) - Math.max(0, travelled - toLane - along);
        if (p.boarded) {
          platform.place(p.chainage, p.right, this.point);
          if (platform.departed < p.refillAfter || eye.distanceToSquared(this.point) < 52 ** 2) continue;
          p.boarded = false;
          p.progress = 0;
          this.draw(count++, p, eye, 1);
          continue;
        }

        platform.place(c, r, this.point);
        const fade = clamp01((r - DOOR_EDGE) / 0.42);
        const gait = p.progress > 0 ? 0.019 * Math.sin(travelled * 13) ** 2 : 0;
        this.draw(count++, p, eye, fade, gait);
      }

      if (!platform.started) continue;
      for (const p of platform.alighting) {
        if (p.progress < 0) {
          if (!passable || platform.elapsed < p.delay) continue;
          p.start = doorChainage(front, p.door, way);
          p.progress = 0;
        }
        const door = p.start;
        const exit = THREE.MathUtils.clamp(door + p.exit, platform.from + 2, platform.to - 2);
        const duration = 2.2 + Math.abs(exit - door) / 1.38;
        if (p.progress >= duration) continue;
        p.progress += dt;
        const crossing = clamp01(p.progress / 2.2);
        const walk = clamp01((p.progress - 2.2) / (duration - 2.2));
        platform.place(interpolate(door, exit, walk), interpolate(DOOR_EDGE, p.right, crossing), this.point);
        this.draw(count++, p, eye, Math.min(clamp01(p.progress / 0.46), clamp01((duration - p.progress) / 1.2)),
          0.02 * Math.sin(p.progress * 10) ** 2);
      }
    }
    this.figures.finish(count);
  }

  private draw(index: number, p: Figure, eye: THREE.Vector3, alpha: number, lift = 0) {
    const { x, y, z } = this.point;
    this.figures.place(index, p, x, y, z, Math.atan2(eye.x - x, eye.z - z), alpha, lift);
  }
}

export function fillSaloon(group: THREE.Group, seed: number): THREE.Object3D {
  const people = new THREE.Group();
  const random = seeded(seed);
  const count = 3 + Math.floor(random() * 3);
  const figures = new Figures(people, count);
  for (let i = 0; i < count; i++) {
    const side = i % 2 ? -1 : 1;
    const door = DOOR_CENTRES[i % DOOR_CENTRES.length];
    const z = door + (door < 0 ? 1 : -1) * interpolate(0.72, 1.12, random());
    const x = side * (0.66 + random() * 0.15);
    figures.place(i, figure(random), x, 1.1, z, -side * (0.22 + random() * 0.45), 1);
  }
  figures.finish(count);
  group.add(people);
  return people;
}
