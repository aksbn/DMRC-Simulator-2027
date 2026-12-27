# Module E: camera views
Create only `src/views/cameras.ts`.
```ts
export type ViewId = 'cab' | 'window' | 'saloon' | 'platform' | 'chase';
export const VIEWS: { id: ViewId; name: string }[]; // Cab, Side window, Saloon, Platform, Chase
export class ViewRig {
  current: ViewId;
  constructor(camera: THREE.PerspectiveCamera);     // the camera is a direct child of the scene
  set(id: ViewId): void;                            // resets look direction
  cycle(): void;
  look(dx: number, dy: number): void;               // pointer movement in pixels
  /** Places the camera. `front` is the chainage of the train's front; `origin` is the world position drawn at (0,0,0), so scene position = world - origin. */
  update(front: number, origin: THREE.Vector3, speed: number, dt: number): void;
}
```
Use `coachPose` from `src/world/train.ts` if it exists by then, else `trackToWorld` and `trackYaw`.
- cab: exactly EYE from `src/cab/cab.ts` in the frame of the train front (position `trackToWorld(front,0,0)`, yaw `trackYaw(front)`, pitch from `gradientAt(front - 4)`, order YXZ), base look 0.2 rad down,
  yaw limit 1.9, pitch -0.9 to 0.5, plus a tiny speed-related sway (under 4 mm, under 0.0015 rad) that is zero when stopped.
- window: the driver leaning out of the side window on the platform side of the next station, looking back along the train; must not hit tunnel walls (stay within 1.95 m of track centre, 2.2 to 2.9 m high).
- saloon: standing eye height 1.65 m above the floor (floor 1.1 m) in coach 3, looking forward along the aisle.
- platform: standing on the platform of the station being approached or served, 1.65 m above it, about 25 m before the stop marker and 3 m from the edge, following the train's front smoothly; clamp to the next station when far away.
- chase: inside the bore behind and above the last coach, matching `chase.png`; must stay inside a circle of radius 2.5 m centred 1.95 m above rail and follow the curve.
Drag-to-look works in every view with sensible limits. Field of view is 62 (72 when the aspect ratio is below 1.5) for cab and may differ a little elsewhere. Switching is an instant cut.
Add `tests/cameras.test.ts` checking clearances for window and chase along the whole line, and that every view gives finite positions.
