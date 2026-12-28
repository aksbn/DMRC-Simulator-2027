import { describe, expect, it } from 'vitest';
import { KEYS } from '../src/controls';

describe('keys', () => {
  it('put the lever in neutral with Space, and the emergency brake well away from it', () => { expect(KEYS.Space).toBe('neutral'); expect(KEYS.KeyX).toBe('neutral'); expect(KEYS.Backspace).toBe('emergency'); expect(Object.entries(KEYS).filter(([, a]) => a === 'emergency').map(([k]) => k)).toEqual(['Backspace', 'Delete']); });
  it('still reach every control', () => { for (const a of ['power', 'brake', 'reset', 'doors-left', 'doors-right', 'doors-close', 'horn', 'vigilance', 'parking', 'mode', 'ato', 'pause'] as const) expect(Object.values(KEYS)).toContain(a); });
});
