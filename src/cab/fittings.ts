import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { STATIONS } from '../route/yellowLine';
import { cabMaterial, crispCopy, standInFront } from './lighting';
import { box, F, screw, Static, tube, turned, type P3 } from './parts';

/** A printed label, card or sheet of paper. `w` and `h` are metres; the artwork is drawn in pixels. */
function printed(w: number, h: number, k: number, draw: (g: CanvasRenderingContext2D, W: number, H: number) => void, gloss = 0.5): THREE.Mesh {
  const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k); draw(c.getContext('2d')!, c.width, c.height);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 16;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), cabMaterial({ color: '#ffffff', roughness: gloss, dust: 0.1, scratch: 0.3, grime: 0.35 }, { map }));
  m.add(crispCopy(m)); return m;
}
const place = (o: THREE.Object3D, [x, y, z]: P3, rx = 0, ry = 0, rz = 0) => { o.position.set(x, y, z); o.rotation.set(rx, ry, rz, 'YXZ'); return o; };
const write = (g: CanvasRenderingContext2D, t: string, x: number, y: number, size: number, colour: string, align: CanvasTextAlign = 'left', weight = 600) => {
  g.fillStyle = colour; g.textAlign = align; g.textBaseline = 'middle'; g.font = `${weight} ${size}px "Helvetica Neue", "Kohinoor Devanagari", Arial, sans-serif`; g.fillText(t, x, y);
};

/** The small things that make a working cab: labels, vents, rails, seams, cables and the driver's own belongings. */
export function fittings(s: Static, group: THREE.Group) {
  // Demister outlets along the foot of the windscreen.
  s.add(F.black, box(1.72, 0.006, 0.07, 0.002), [-0.04, 1.9705, 0.225]);
  for (let i = 0; i < 40; i++) s.add(F.rubber, box(0.031, 0.004, 0.05, 0.0015), [-0.879 + i * 0.043, 1.9732, 0.225]);
  for (const x of [-0.89, -0.45, 0, 0.41, 0.81]) s.add(F.steel, tube(0.0035, 0.0035, 0.002, 12), [x, 1.9742, 0.225]);
  // Seams where the desk mouldings meet, and a soft edge along the front.
  for (const x of [-0.74, 0.69]) s.add(F.rubber, box(0.0035, 0.002, 0.36), [x, 1.6312, 0.79]);
  for (const x of [-0.94, 0.86]) s.add(F.rubber, box(0.003, 0.36, 0.002), [x, 1.8, 0.4], -0.68);
  // Seams, screws and a cable cover on the walls.
  for (const side of [-1, 1]) {
    const x = side * 1.512;
    for (const y of [1.72, 2.1, 3.14]) s.add(F.rubber, box(0.003, 0.004, 1.9), [x, y, 1.98]);
    for (const [y, z] of [[1.78, 1.1], [1.78, 2.6], [2.05, 1.1], [2.05, 2.6], [3.2, 1.1], [3.2, 2.6], [3.45, 1.1], [3.45, 2.6]]) s.add(F.steel, turned([[0.008, 0], [0.006, 0.003], [0, 0.004]], 12).rotateY(-side * Math.PI / 2), [x, y, z]);
    // Sliding glass in the door window, with its catch.
    s.add(F.dark, box(0.012, 0.84, 0.022, 0.003), [side * 1.527, 2.62, 1.36]); s.add(F.black, box(0.024, 0.05, 0.03, 0.006), [side * 1.515, 2.56, 1.385]);
  }
  s.add(F.dark, box(0.035, 1.05, 0.05, 0.006), [-1.505, 2.63, 0.84]); s.add(F.dark, box(0.03, 0.028, 1.4, 0.006), [1.51, 3.24, 1.85]);
  // Grab rail on the left pillar, and one over the desk on the right.
  const rail = (x: number, y1: number, y2: number, z: number, out: number) => {
    s.add(F.steel, tube(0.0145, 0.0145, y2 - y1, 20), [x, (y1 + y2) / 2, z]);
    for (const y of [y1, y2]) { s.add(F.steel, new THREE.SphereGeometry(0.0145, 16, 12), [x, y, z]); s.add(F.steel, tube(0.0125, 0.0125, Math.abs(out), 16).rotateZ(Math.PI / 2), [x + out / 2, y, z]); s.add(F.steel, tube(0.026, 0.028, 0.006, 24).rotateZ(Math.PI / 2), [x + out, y, z]); }
  };
  rail(-1.44, 2.34, 2.98, 0.5, -0.085);
  // Rolled sun blind with its pull bar, kept clear of the glass.
  s.add(F.cloth, tube(0.026, 0.026, 2.5, 24).rotateZ(Math.PI / 2), [-0.08, 3.462, 0.2]); s.add(F.dark, box(2.5, 0.014, 0.008, 0.003), [-0.08, 3.437, 0.212]);
  for (const x of [-1.35, 1.19]) s.add(F.dark, box(0.012, 0.07, 0.07, 0.004), [x, 3.46, 0.2]);
  // Ceiling: air vent, speaker and camera dome.
  s.add(F.dark, box(0.62, 0.012, 0.22, 0.004), [-0.72, 3.522, 1.0]); for (let i = 0; i < 9; i++) s.add(F.black, box(0.58, 0.012, 0.006), [-0.72, 3.514, 0.92 + i * 0.02], 0.6);
  s.add(F.dark, tube(0.085, 0.09, 0.012, 36), [0.72, 3.52, 1.0]); for (let r = 0; r < 4; r++) for (let i = 0; i < r * 7 + 1; i++) { const a = (i / (r * 7 + 1)) * 7 * 0.8976; s.add(F.rubber, tube(0.0045, 0.0045, 0.002, 8), [0.72 + Math.cos(a) * r * 0.02, 3.513, 1.0 + Math.sin(a) * r * 0.02]); }
  s.add(F.white, tube(0.05, 0.055, 0.02, 32), [1.1, 3.51, 0.72]); s.add(F.black, new THREE.SphereGeometry(0.038, 24, 12, 0, 7, Math.PI / 2, Math.PI / 2), [1.1, 3.502, 0.72]);

  // Labels. Wording is generic; there is no operator's logo.
  const card = (w: number, h: number, bg: string, draw: (g: CanvasRenderingContext2D, W: number, H: number) => void) => printed(w, h, 3000, (g, W, H) => { g.fillStyle = bg; g.fillRect(0, 0, W, H); draw(g, W, H); }, 0.38);
  const speed = card(0.13, 0.052, '#f0c419', (g, W, H) => { g.strokeStyle = '#17181a'; g.lineWidth = 7; g.strokeRect(9, 9, W - 18, H - 18); write(g, 'अधिकतम गति', W / 2, H * 0.29, 27, '#17181a', 'center'); write(g, 'MAX 80 km/h', W / 2, H * 0.66, 46, '#17181a', 'center', 800); });
  group.add(place(speed, [-0.872, 1.832, 0.512], -0.681));
  const cabNumber = card(0.12, 0.05, '#e6e8e6', (g, W, H) => { g.strokeStyle = '#33383b'; g.lineWidth = 4; g.strokeRect(8, 8, W - 16, H - 16); write(g, 'CAB', 26, H / 2, 32, '#33383b'); write(g, 'YL-27 A', W - 24, H / 2, 50, '#17181a', 'right', 800); });
  group.add(place(cabNumber, [0.76, 1.826, 0.52], -0.681));
  const care = card(0.17, 0.085, '#ffffff', (g, W, H) => { g.fillStyle = '#c3211a'; g.fillRect(0, 0, W, H * 0.34); write(g, 'सावधान  CAUTION', W / 2, H * 0.18, 42, '#fff', 'center', 800); write(g, 'Stop the train before', W / 2, H * 0.53, 34, '#1b1d1f', 'center'); write(g, 'opening the cab door', W / 2, H * 0.77, 34, '#1b1d1f', 'center'); });
  group.add(place(care, [-1.5115, 1.97, 1.26], 0, Math.PI / 2));

  // Working timetable, clipped to its board on the left pillar.
  const sheet = printed(0.205, 0.285, 3400, (g, W, H) => {
    g.fillStyle = '#efece1'; g.fillRect(0, 0, W, H); write(g, 'WORKING TIMETABLE', 40, 52, 36, '#17181a', 'left', 800); write(g, 'Line 2, southbound. Train YL-27', 40, 96, 24, '#3a3d40');
    g.strokeStyle = '#55595c'; g.lineWidth = 2; const names = STATIONS.slice(0, 24), step = (H - 160) / names.length; let minutes = 7 * 60 + 4;
    names.forEach((st, i) => { const y = 140 + step * (i + 0.5); g.beginPath(); g.moveTo(36, y + step / 2); g.lineTo(W - 36, y + step / 2); g.stroke(); write(g, st.name, 42, y, 22, '#1b1d1f', 'left', 500); write(g, `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(Math.round(minutes) % 60).padStart(2, '0')}`, W - 42, y, 22, '#1b1d1f', 'right', 700); minutes += 2.1; });
    g.strokeStyle = 'rgba(28,60,150,0.75)'; g.lineWidth = 4; g.beginPath(); g.ellipse(W * 0.8, 140 + step * 5.5, 78, 17, -0.08, 0, 7); g.stroke();
  }, 0.85);
  const board = new THREE.Group(); board.position.set(-1.405, 2.62, 0.76); board.rotation.set(0, 1.05, 0.02, 'YXZ'); group.add(board);
  sheet.position.set(0, -0.012, 0.0045); board.add(sheet);

  // A pen left on the desk.
  const pen = new Static(), nib: P3 = [0, 0, 0];
  pen.add(F.black, tube(0.0042, 0.0042, 0.1, 14), nib); pen.add(F.steel, tube(0.0042, 0.0012, 0.016, 14).translate(0, -0.058, 0), nib); pen.add(F.dark, tube(0.0045, 0.0045, 0.034, 14).translate(0, 0.05, 0), nib);
  const penAt = new THREE.Group(); penAt.position.set(-0.62, 1.637, 0.86); penAt.rotation.set(Math.PI / 2, 0, 0.9); pen.attach(penAt); group.add(penAt);
  // Fixing plate and screws on the blank panel beside the screens.
  for (const x of [-0.55, 0.52]) for (const y of [0.0]) screw(s, x, 3.36 + y, 0.196, 0.006);

  // Belongings and safety gear: CC0 models from Poly Haven.
  const loader = new GLTFLoader(), prop = (id: string, put: (o: THREE.Object3D) => void) => loader.load(`${import.meta.env.BASE_URL}models/${id}/${id}.gltf`, ({ scene }) => {
    const parts: THREE.Mesh[] = []; scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) parts.push(o as THREE.Mesh); });
    parts.forEach((m) => {
      m.userData.noShadow = true; const from = m.material as THREE.MeshStandardMaterial;
      m.material = cabMaterial({ color: '#ffffff', roughness: from.roughness, metalness: from.metalness, dust: 0.15, scratch: 0, grime: 0.1 }, { map: from.map, normalMap: from.normalMap, roughnessMap: from.roughnessMap, metalnessMap: from.metalnessMap, transparent: from.transparent, side: from.side });
      if (!from.transparent) standInFront(m);
    });
    put(scene);
  });
  prop('clipboard', (o) => { o.rotation.x = Math.PI / 2; o.position.z = 0; board.add(o); });
  prop('plastic_thermos', (o) => { place(o, [-1.33, 1.632, 1.16], 0, 0.7); o.scale.setScalar(0.82); group.add(o); });
  prop('small_plastic_torch', (o) => { place(o, [1.3, 1.66, 1.18], 0, -0.5); group.add(o); });
  prop('korean_fire_extinguisher_01', (o) => { place(o, [-1.2, 1.127, 2.72], 0, 0.4); group.add(o); });
}
