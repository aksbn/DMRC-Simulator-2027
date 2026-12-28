import { describe, expect, it } from 'vitest';
import { beeps, bursts, BUZZER } from '../src/audio/door-buzzer';
import { DOOR_TRAVEL } from '../src/sim/doors';

describe('door buzzer', () => {
  it('sounds five times a second while the doors move', () => { for (const opening of [true, false]) { const b = bursts(opening); for (let i = 1; i < b.length; i++) expect(b[i] - b[i - 1]).toBeCloseTo(0.2, 6); expect(b[b.length - 1]).toBeGreaterThan(DOOR_TRAVEL - 0.1); } });
  it('starts at once on closing and goes on for about a second after the doors meet', () => { const b = bursts(false); expect(b[0]).toBe(0); expect(b[b.length - 1] + BUZZER.on - DOOR_TRAVEL).toBeGreaterThan(0.9); expect(b[b.length - 1] + BUZZER.on - DOOR_TRAVEL).toBeLessThan(1.4); });
  it('adds three beeps as the doors open', () => { expect(beeps()).toHaveLength(3); expect(beeps()[2]).toBeLessThan(DOOR_TRAVEL); });
});
