# Module C: train and passengers
Create `src/world/train.ts` and `src/world/passengers.ts` only.
```ts
// train.ts
export interface CoachPose { position: THREE.Vector3; quaternion: THREE.Quaternion }  // world space, centre of coach at rail level, facing -z along travel
export function coachPose(front: number, index: number, out: CoachPose): CoachPose; // coach 0 leads; both ends of the coach follow the curve and gradient
export class TrainModel {
  readonly group: THREE.Group;                       // world coordinates
  constructor(options?: { interior?: boolean });     // the train in front has no interior
  update(front: number, doors: { position: number; side: 'left' | 'right' }, lights: boolean): void;
  /** 'cab' hides coach 0's body and everything the driver's eye would clip; 'window' shows the full exterior; 'saloon' shows interiors; 'outside' shows all. */
  setView(view: 'cab' | 'window' | 'saloon' | 'outside'): void;
}
// passengers.ts
export class Crowd {
  readonly group: THREE.Group;                       // world coordinates
  update(sim: Sim, eye: THREE.Vector3, dt: number): void; // eye is the camera in world coordinates
}
export function fillSaloon(group: THREE.Group, seed: number): THREE.Object3D;     // standing passengers inside one coach
```
- Coach: 22 m pitch from TRAIN, body 3.2 m wide, floor 1.1 m, roof about 3.85 m above rail. Steel body with slightly rounded roof and tumblehome, yellow band under
  the windows, dark glazed windows, underframe boxes, bogies with wheels on a 1.676 m gauge, gangway bellows between coaches, roof units, and a pantograph
  on coaches 2 and 7 reaching 4.28 m. Match `platform-train.png`, `chase.png`, `train/side.png` and `train/front.png` if present. Prefer modelled
  geometry with brushed-steel; you may use `train-side` or `train-front` pictures as a guide only.
- Four sliding door pairs per side per coach, all moving with `doors.position` on the open side (instanced). Lit interior visible through windows and doors.
- Cab end on coach 0 (white headlights when lit) and coach 7 (red tail lights), with a raked dark windscreen and yellow band.
- Interior (coaches visible in the saloon view) matching `saloon.png`: longitudinal steel benches, yellow poles, straps, linear lights, train-floor, open gangways, a line diagram above the doors.
- Crowd: camera-facing (yaw only) cut-outs from the `passengers` sheet, with cell data in `src/world/passengers.json`:
  `{ cells: { u, v, w, h, aspect }[] }` where u, v is the lower-left corner. The JSON may not exist yet: if so, create it with 11 plausible cells; it will be overwritten.
  Real heights 1.52 to 1.8 m, alphaTest around 0.5, soft contact shadows, slight brightness variation, one InstancedMesh with per-instance UV offsets.
  About 45 people per platform, seeded by station, waiting behind the yellow line, denser near the middle, clear of columns (every 12 m on the platform centre line) and the stair block.
  Only stations within 400 m are populated. When the train's doors are open, roughly half walk to the nearest open door and fade as they board while a few
  alight and walk off; after departure the platform refills slowly out of view.
