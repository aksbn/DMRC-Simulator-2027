import type { Side } from '../route/yellowLine';

export type DoorState = 'closed' | 'opening' | 'open' | 'closing';
export type DoorRefusal = 'moving' | 'not-at-platform' | 'wrong-side';

export const DOOR_TRAVEL = 2.8; // s

export class Doors {
  state: DoorState = 'closed';
  side: Side = 'right';
  /** 0 closed, 1 fully open. */
  position = 0;

  get closed() { return this.state === 'closed'; }

  /** Returns why the doors may not open, or null once they start opening. */
  open(side: Side, ctx: { stopped: boolean; platform: Side | null }): DoorRefusal | null {
    if (!ctx.stopped) return 'moving';
    if (!ctx.platform) return 'not-at-platform';
    if (ctx.platform !== side) return 'wrong-side';
    if (this.state === 'closed' || this.state === 'closing') { this.side = side; this.state = 'opening'; }
    return null;
  }

  close() { if (this.state === 'open' || this.state === 'opening') this.state = 'closing'; }

  step(dt: number) {
    if (this.state === 'opening') {
      this.position = Math.min(1, this.position + dt / DOOR_TRAVEL);
      if (this.position === 1) this.state = 'open';
    } else if (this.state === 'closing') {
      this.position = Math.max(0, this.position - dt / DOOR_TRAVEL);
      if (this.position === 0) this.state = 'closed';
    }
  }
}
