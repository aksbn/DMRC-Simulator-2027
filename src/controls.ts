import { TRAIN } from './route/yellowLine';

export const NOTCH_MIN = -TRAIN.brakeNotches, NOTCH_MAX = TRAIN.powerNotches;
export const notchLabel = (n: number) => (n > 0 ? `Power ${n}` : n < 0 ? `Brake ${-n}` : 'Neutral');
export const notchDemand = (n: number) => (n > 0 ? n / NOTCH_MAX : n / -NOTCH_MIN);

export type Action =
  | 'power' | 'brake' | 'neutral' | 'emergency' | 'reset' | 'doors-left' | 'doors-right' | 'doors-close'
  | 'horn' | 'lights' | 'reverser' | 'autopilot' | 'hints' | 'pause' | 'view' | 'mute' | 'map';

export const KEYS: Record<string, Action> = {
  KeyW: 'power', ArrowUp: 'power', KeyS: 'brake', ArrowDown: 'brake', KeyX: 'neutral',
  Space: 'emergency', KeyR: 'reset', KeyQ: 'doors-left', KeyE: 'doors-right', KeyC: 'doors-close',
  KeyH: 'horn', KeyL: 'lights', KeyF: 'reverser', KeyP: 'autopilot', KeyT: 'hints', Escape: 'pause',
  KeyV: 'view', KeyM: 'mute', KeyN: 'map',
};
