export type TimeOfDay = 'morning' | 'evening' | 'night';
export type Weather = 'clear' | 'smog' | 'fog' | 'rain';
export type WeatherChoice = Weather | 'changing';

/** Clock at the start of a run, seconds after midnight. */
export const STARTS: Record<TimeOfDay, number> = { morning: 9 * 3600, evening: 17 * 3600, night: 20.5 * 3600 };
/** Delhi in late December, approximately. */
const SUNRISE = 7.2 * 3600, SUNSET = 17.5 * 3600;
/** End of the evening peak, when trains thin out. ESTIMATE, as is the 10:00 end of the morning peak. */
const PEAK_ENDS = { morning: 10 * 3600, evening: 20 * 3600 };

/** Share of braking and pulling force lost on fully wet rail. ESTIMATE. */
export const WET_LOSS = 0.16;
/** Seconds for each effect to build up and to fade away. */
const RATE = { smog: [40, 60], fog: [35, 45], rain: [14, 22], wet: [30, 200] } as const;

const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Even a clear winter day in Delhi has some haze in it. */
const TARGET: Record<Weather, { smog: number; fog: number; rain: number }> = { clear: { smog: 0.14, fog: 0, rain: 0 }, smog: { smog: 1, fog: 0, rain: 0 }, fog: { smog: 0.3, fog: 1, rain: 0 }, rain: { smog: 0, fog: 0.12, rain: 1 } };

/** The clock and the sky for one run. Everything runs from 0 to 1 unless it says otherwise. */
export class Conditions {
  weather: Weather;
  /** Brown winter haze: far things fade and the sun turns orange, but signals stay readable. */
  smog = 0;
  fog = 0;
  rain = 0;
  /** How wet the ground and rails are; lags the rain. */
  wet = 0;
  /** Brightness of a lightning flash, fading quickly. */
  flash = 0;
  /** Seconds until thunder for each recent strike. */
  readonly thunder: { in: number; near: number }[] = [];
  private time = 0;
  private base: number;
  private nextChange: number;
  private nextStrike: number;

  constructor(public timeOfDay: TimeOfDay = 'morning', public choice: WeatherChoice = 'clear', private readonly random: () => number = Math.random) {
    this.base = STARTS[timeOfDay];
    this.weather = choice === 'changing' ? 'clear' : choice;
    this.nextChange = 70 + random() * 90;
    this.nextStrike = 8 + random() * 20;
    this.settle();
  }

  /** Jumps straight to the chosen weather, for the start of a run. */
  private settle() { const t = TARGET[this.weather]; this.smog = t.smog; this.fog = t.fog; this.rain = t.rain; this.wet = t.rain; }

  /** Seconds after midnight. */
  get clock() { return (this.base + this.time) % 86400; }
  /** Seconds into the run that peak service ends; negative once it is over. */
  get peakUntil() { return (this.timeOfDay === 'morning' ? PEAK_ENDS.morning : PEAK_ENDS.evening) - this.base; }
  /** Daylight: 1 in full day, 0 at night. */
  get daylight() { const c = this.clock; return smooth(SUNRISE - 1500, SUNRISE + 1500, c) * (1 - smooth(SUNSET - 1500, SUNSET + 1700, c)); }
  /** Warm light around sunset and sunrise. */
  get dusk() { const c = this.clock, near = Math.min(Math.abs(c - SUNSET), Math.abs(c - SUNRISE)); return 1 - smooth(500, 2700, near); }
  /** Direction towards the sun in world axes: x east, y up, z south. */
  get sun(): [x: number, y: number, z: number] {
    const noon = (SUNRISE + SUNSET) / 2, a = Math.max(-1, Math.min(1, (this.clock - noon) / ((SUNSET - SUNRISE) / 2))) * (Math.PI / 2);
    const x = -Math.sin(a), y = Math.max(0.05, 0.95 * Math.cos(a)), z = 0.4, l = Math.hypot(x, y, z);
    return [x / l, y / l, z / l];
  }
  /** Braking and pulling force left, given how open the line is here (0 in tunnel). */
  grip(open: number) { return 1 - WET_LOSS * this.wet * open; }

  setTime(t: TimeOfDay) { this.timeOfDay = t; this.base = STARTS[t]; this.time = 0; }
  /** `now` skips the build-up. */
  setWeather(w: WeatherChoice, now = false) {
    this.choice = w;
    if (w !== 'changing') this.weather = w; else this.nextChange = 20;
    if (now) this.settle();
  }

  step(dt: number) {
    this.time += dt;
    if (this.choice === 'changing' && (this.nextChange -= dt) <= 0) {
      // Rain usually clears to fog or sun; it never simply repeats.
      const options = (['clear', 'smog', 'fog', 'rain'] as Weather[]).filter((w) => w !== this.weather);
      this.weather = options[Math.floor(this.random() * options.length)];
      this.nextChange = 150 + this.random() * 180;
    }
    const target = TARGET[this.weather];
    const ease = (x: number, to: number, [up, down]: readonly [number, number]) => x + (to - x) * (1 - Math.exp((-3 * dt) / (to > x ? up : down)));
    this.smog = ease(this.smog, target.smog, RATE.smog); this.fog = ease(this.fog, target.fog, RATE.fog); this.rain = ease(this.rain, target.rain, RATE.rain);
    this.wet = ease(this.wet, this.rain > 0.25 ? 1 : 0, RATE.wet);

    this.flash *= Math.exp(-dt * 9);
    for (const t of this.thunder) t.in -= dt;
    if (this.rain > 0.7 && (this.nextStrike -= dt) <= 0) {
      const near = this.random();
      this.flash = 0.45 + 0.55 * near;
      this.thunder.push({ in: 0.6 + (1 - near) * 5, near });
      this.nextStrike = 12 + this.random() * 34;
    }
  }

  /** Strikes whose thunder arrives now. */
  drainThunder() { const now = this.thunder.filter((t) => t.in <= 0); for (const t of now) this.thunder.splice(this.thunder.indexOf(t), 1); return now; }
}
