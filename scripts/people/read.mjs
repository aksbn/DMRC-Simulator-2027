// Reading the library's files: FBX bodies and movements, TGA pictures.
import fs from 'node:fs';

globalThis.window ??= globalThis; globalThis.self ??= globalThis;
const element = () => ({ style: {}, addEventListener() {}, removeEventListener() {}, setAttribute() {}, set src(_) {} });
globalThis.document ??= { createElementNS: element, createElement: element };
export const THREE = await import('three');
const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
export const fbx = (file) => { const b = fs.readFileSync(file); return new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), ''); };

export function tga(file) {
  const b = fs.readFileSync(file), type = b[2], w = b.readUInt16LE(12), h = b.readUInt16LE(14), n = b[16] >> 3, top = (b[17] & 32) > 0, data = Buffer.alloc(w * h * 4); let p = 18 + b[0];
  const put = (i, q) => { const x = i % w, y = (i / w) | 0, k = ((top ? y : h - 1 - y) * w + x) * 4; data[k] = b[q + 2]; data[k + 1] = b[q + 1]; data[k + 2] = b[q]; data[k + 3] = n === 4 ? b[q + 3] : 255; };
  if (type === 2) for (let i = 0; i < w * h; i++, p += n) put(i, p);
  else if (type === 10) for (let i = 0; i < w * h;) { const c = b[p++], m = (c & 127) + 1; if (c & 128) { for (let k = 0; k < m; k++) put(i++, p); p += n; } else for (let k = 0; k < m; k++, p += n) put(i++, p); }
  else throw new Error(`TGA type ${type}`);
  return { data, width: w, height: h };
}

/** Bones that are kept. Faces do not move and fingers bend only at two joints, so the rest follow their nearest kept parent. */
const S = ['L', 'R'], fingers = S.flatMap((s) => [0, 1, 2, 3, 4].flatMap((f) => [`Bip01_${s}_Finger${f}`, `Bip01_${s}_Finger${f}1`]));
export const BONES = ['Bip01', 'Bip01_Pelvis', 'Bip01_Spine', 'Bip01_Spine1', 'Bip01_Spine2', 'Bip01_Neck', 'Bip01_Head', ...S.flatMap((s) => ['Thigh', 'Calf', 'Foot', 'Toe0'].map((b) => `Bip01_${s}_${b}`)), ...S.flatMap((s) => ['Clavicle', 'UpperArm', 'Forearm', 'Hand'].map((b) => `Bip01_${s}_${b}`)), ...fingers];

/** One body as plain lists, in metres, feet at zero, facing +z with the left hand towards +x. */
export function body(file) {
  const root = fbx(file); root.updateMatrixWorld(true); let mesh; root.traverse((o) => { if (o.isSkinnedMesh) mesh = o; });
  const g = mesh.geometry, bones = mesh.skeleton.bones, at = Object.fromEntries(BONES.map((n, i) => [n, i]));
  const kept = bones.map((b) => { let o = b; while (o && !(o.name in at)) o = o.parent; return o ? at[o.name] : 0; });
  const rest = BONES.map((n) => { let o; root.traverse((x) => { if (x.name === n) o ??= x; }); return o; });
  const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, v = new THREE.Vector3(), m = new THREE.Matrix4().multiplyMatrices(mesh.matrixWorld, new THREE.Matrix4());
  const out = { position: [], normal: [], uv: [], bone: [], weight: [], part: [], names: [].concat(mesh.material).map((x) => x.name) };
  for (const { start, count, materialIndex } of g.groups) for (let i = start; i < start + count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(m); out.position.push(v.x / 100, v.y / 100, v.z / 100); v.fromBufferAttribute(nor, i).transformDirection(m); out.normal.push(v.x, v.y, v.z); out.uv.push(uv.getX(i), 1 - uv.getY(i));
    const w = {}; for (let k = 0; k < 4; k++) { const b = kept[si.getComponent(i, k)]; w[b] = (w[b] ?? 0) + sw.getComponent(i, k); } const four = Object.entries(w).filter(([, x]) => x > 0.004).sort((a, b) => b[1] - a[1]).slice(0, 4), sum = four.reduce((s, [, x]) => s + x, 0);
    for (let k = 0; k < 4; k++) { out.bone.push(four[k] ? +four[k][0] : 0); out.weight.push(four[k] ? four[k][1] / sum : 0); } out.part.push(materialIndex);
  }
  // Joints at rest, in metres: where each sits under its parent, and the turn that undoes the rest pose.
  const joints = rest.map((o, i) => { const parent = o.parent && o.parent.name in at ? at[o.parent.name] : -1, world = o.matrixWorld.clone(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); world.decompose(p, q, s); return { name: BONES[i], parent, local: o.position.clone().multiplyScalar(0.01), world: p.multiplyScalar(0.01), turn: q }; });
  const eyes = ['Bip01_LEye', 'Bip01_REye'].map((n) => { let o; root.traverse((x) => { if (x.name === n) o ??= x; }); return new THREE.Vector3().setFromMatrixPosition(o.matrixWorld).multiplyScalar(0.01); });
  return { ...out, joints, eyes };
}

/** One movement: turns of every kept joint and the place of the hips, `rate` times a second. */
/** Raises the right hand to a strap: `to` is the place for the wrist in metres on a standing body, across, up and forward. */
function reach(g, nodes, to) {
  const n = (x) => nodes[BONES.indexOf(`Bip01_R_${x}`)], [upper, fore, hand] = [n('UpperArm'), n('Forearm'), n('Hand')], v = () => new THREE.Vector3(), pos = (o) => v().setFromMatrixPosition(o.matrixWorld); g.updateMatrixWorld(true);
  const s = pos(upper), l1 = pos(fore).distanceTo(s), l2 = pos(hand).distanceTo(pos(fore)), goal = v().set(...to).multiplyScalar(100), d = goal.clone().sub(s), far = Math.min(d.length(), (l1 + l2) * 0.985); d.normalize();
  const along = (l1 * l1 - l2 * l2 + far * far) / (2 * far), off = Math.sqrt(Math.max(0, l1 * l1 - along * along)), side = v().set(-0.75, -0.55, 0.15); side.addScaledVector(d, -side.dot(d)).normalize(); const elbow = s.clone().addScaledVector(d, along).addScaledVector(side, off), end = s.clone().addScaledVector(d, far);
  const aim = (o, child, target) => { const from = pos(child).sub(pos(o)).normalize(), into = target.clone().sub(pos(o)).normalize(), turn = new THREE.Quaternion().setFromUnitVectors(from, into), world = new THREE.Quaternion().setFromRotationMatrix(o.matrixWorld), up = new THREE.Quaternion().setFromRotationMatrix(o.parent.matrixWorld); o.quaternion.copy(up.invert().multiply(turn.multiply(world))); g.updateMatrixWorld(true); };
  aim(upper, fore, elbow); aim(fore, hand, end); aim(hand, nodes[BONES.indexOf('Bip01_R_Finger2')], end.clone().add(v().set(2, 9, 4)));
  // Fingers close round the strap.
  for (const f of [1, 2, 3, 4]) for (const k of ['', '1']) { const o = nodes[BONES.indexOf(`Bip01_R_Finger${f}${k}`)]; o.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(v().set(0, 0, 1), k ? -1.2 : -0.9)); } g.updateMatrixWorld(true);
}

/** One movement, `strap` for the hand held up. */
export function movement(file, rate, longest = Infinity, strap) {
  const g = fbx(file), clip = g.animations[0], mixer = new THREE.AnimationMixer(g), nodes = BONES.map((n) => { let o; g.traverse((x) => { if (x.name === n) o ??= x; }); return o; }); mixer.clipAction(clip).play();
  const whole = clip.duration, n = Math.max(2, Math.round(Math.min(whole, longest) * rate)), turns = [], hips = [], at = (t) => { mixer.setTime(Math.min(t, whole - 1e-4)); return { q: nodes.map((o) => o.quaternion.toArray()), p: nodes[0].position.toArray().map((x) => x / 100) }; };
  for (let i = 0; i <= n; i++) { const f = at((i / n) * Math.min(whole, longest)); if (strap) reach(g, nodes, strap); turns.push(strap ? nodes.map((o) => o.quaternion.toArray()) : f.q); hips.push(f.p); }
  return { duration: Math.min(whole, longest), whole, turns, hips, frames: n };
}
