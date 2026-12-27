import { curvatureAt } from '../route/track';
import type { Sim, SimEvent } from '../sim/sim';
import { opennessAt, stationAt, VIADUCT } from '../world/layout';

export type Listener = 'cab' | 'saloon' | 'outside';

/*
 * Train sound is synthesised to match levels measured from real Delhi Metro cab footage: running noise is mostly
 * below 400 Hz, falling about 9 dB by 1 kHz, 20 dB by 2 kHz and over 30 dB above 3 kHz; the cab is about 20 dB
 * quieter at a stand; steady tones sit near 150 Hz (auxiliary supply), 480 Hz (traction inverter) and 675 Hz (idle).
 */
const TONE = { hum: 150, carrier: 480, idle: 675 };
const CAB_VOLUME = 1.05;

interface Voice { gain: GainNode; filter: BiquadFilterNode }

export class Sound {
  private ctx?: AudioContext;
  private master!: GainNode;
  /** Everything except speech, so the train dips slightly under announcements. */
  private bed!: GainNode;
  private outside!: GainNode;
  private shell!: BiquadFilterNode;
  private echo!: GainNode;
  private speaker!: GainNode;
  private noise!: AudioBuffer;
  private rumble!: Voice;
  private body!: Voice;
  private air!: Voice;
  private squeal!: Voice;
  private crowd!: Voice;
  private street!: Voice;
  private fan!: Voice;
  private drive!: { carrier: OscillatorNode; low: OscillatorNode; high: OscillatorNode; gear: OscillatorNode; gain: GainNode; gearGain: GainNode };
  private hum!: GainNode;
  private idle!: GainNode;
  private hornGain!: GainNode;
  private readonly clips = new Map<string, Promise<AudioBuffer | null>>();
  private queue: { name: string; gap: number }[] = [];
  private speaking?: AudioBufferSourceNode;
  private speechId = 0;
  private lastWarn = 0;
  private lastPier = 0;
  private nextStreetHorn = 0;
  private wasBraking = true;
  muted = false;

  get context() { return this.ctx; }
  get output() { return this.master; }

  /** Browsers only allow sound after a click or key press. */
  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const c = (this.ctx = new AudioContext());
    this.master = c.createGain(); this.master.gain.value = this.muted ? 0 : CAB_VOLUME;
    const limit = c.createDynamicsCompressor(); limit.threshold.value = -10; limit.ratio.value = 6;
    this.master.connect(limit).connect(c.destination);
    this.bed = c.createGain(); this.bed.connect(this.master);

    this.noise = c.createBuffer(1, c.sampleRate * 4, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // Sound made outside passes through the cab shell, which takes the top off, and gains an echo in tunnels.
    this.outside = c.createGain();
    this.shell = c.createBiquadFilter(); this.shell.type = 'lowpass'; this.shell.frequency.value = 1500; this.shell.Q.value = 0.3;
    this.outside.connect(this.shell).connect(this.bed);
    this.echo = c.createGain(); this.echo.gain.value = 0.3;
    this.shell.connect(this.reverb(1.7, 3)).connect(this.echo).connect(this.bed);

    // Ceiling loudspeaker: narrow band, a little boxy, with the saloon's short echo.
    this.speaker = c.createGain(); this.speaker.gain.value = 0.95;
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 330;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 4300;
    const box = c.createBiquadFilter(); box.type = 'peaking'; box.frequency.value = 1500; box.gain.value = 5; box.Q.value = 0.9;
    const wet = c.createGain(); wet.gain.value = 0.16;
    this.speaker.connect(hp).connect(lp).connect(box); box.connect(this.master);
    box.connect(this.reverb(0.5, 4)).connect(wet).connect(this.master);

    const loop = (type: BiquadFilterType, freq: number, q: number, to: AudioNode): Voice => {
      const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true;
      const filter = c.createBiquadFilter(); filter.type = type; filter.frequency.value = freq; filter.Q.value = q;
      const gain = c.createGain(); gain.gain.value = 0;
      s.connect(filter).connect(gain).connect(to); s.start(0, Math.random() * 3);
      return { gain, filter };
    };
    this.rumble = loop('lowpass', 110, 0.9, this.outside);
    this.body = loop('lowpass', 300, 0.5, this.outside);
    this.air = loop('bandpass', 950, 0.7, this.bed);
    this.squeal = loop('bandpass', 2850, 40, this.outside);
    this.crowd = loop('bandpass', 460, 0.8, this.outside);
    this.street = loop('lowpass', 420, 0.4, this.outside);
    this.fan = loop('bandpass', 520, 0.35, this.bed);

    const osc = (type: OscillatorType, f: number, to: AudioNode, level = 1) => {
      const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = f; g.gain.value = level; o.connect(g).connect(to); o.start(); return o;
    };
    const quiet = (to: AudioNode) => { const g = c.createGain(); g.gain.value = 0; g.connect(to); return g; };
    this.hum = quiet(this.bed); osc('sine', TONE.hum, this.hum); osc('sine', TONE.hum * 2, this.hum, 0.35);
    this.idle = quiet(this.bed); osc('sine', TONE.idle, this.idle); osc('sine', TONE.idle * 1.006, this.idle, 0.5);

    // Inverter: a carrier with two sidebands that spread as the motors speed up, plus the gears' whine.
    const drive = quiet(this.outside), gearGain = quiet(this.outside);
    this.drive = {
      gain: drive, gearGain,
      carrier: osc('triangle', TONE.carrier, drive, 0.8), low: osc('triangle', TONE.carrier, drive, 0.55), high: osc('triangle', TONE.carrier, drive, 0.55),
      gear: osc('triangle', 60, gearGain),
    };

    this.hornGain = quiet(this.outside);
    const hf = c.createBiquadFilter(); hf.type = 'lowpass'; hf.frequency.value = 2100; hf.connect(this.hornGain);
    for (const f of [311, 370, 466]) osc('sawtooth', f, hf, 0.6);
  }

  private reverb(seconds: number, decay: number) {
    const c = this.ctx!, ir = c.createBuffer(2, c.sampleRate * seconds, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const b = ir.getChannelData(ch); for (let i = 0; i < b.length; i++) b[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / b.length, decay); }
    const v = c.createConvolver(); v.buffer = ir; return v;
  }

  private to(p: AudioParam, v: number, t = 0.08) { p.setTargetAtTime(v, this.ctx!.currentTime, t); }

  setMuted(m: boolean) { this.muted = m; if (this.ctx) this.to(this.master.gain, m ? 0 : CAB_VOLUME); }
  suspend() { void this.ctx?.suspend(); }
  resume() { void this.ctx?.resume(); }
  horn(on: boolean) { if (this.ctx) this.to(this.hornGain.gain, on ? 0.34 : 0, on ? 0.025 : 0.07); }

  // One-shots ----------------------------------------------------------------

  private tone(f: number, at: number, len: number, vol: number, type: OscillatorType = 'sine', out: AudioNode = this.bed) {
    const c = this.ctx!, o = c.createOscillator(), g = c.createGain(), t = c.currentTime + at;
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(out); o.start(t); o.stop(t + len + 0.05);
  }

  private hiss(at: number, len: number, freq: number, vol: number, q = 0.6, out: AudioNode = this.outside) {
    const c = this.ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime + at;
    s.buffer = this.noise; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    s.connect(f).connect(g).connect(out); s.start(t, Math.random() * 2); s.stop(t + len);
  }

  /** Compressed air as the parking brake goes on or off. */
  airRelease() { if (this.ctx) { this.hiss(0, 0.8, 1700, 0.4); this.tone(120, 0, 0.08, 0.14, 'triangle'); } }
  /** Squelch and tones around a call to the control centre. */
  radio() { if (this.ctx) { this.tone(1250, 0, 0.09, 0.1, 'square', this.speaker); this.hiss(0.1, 0.35, 1600, 0.35, 0.7, this.speaker); this.tone(980, 0.5, 0.07, 0.1, 'square', this.speaker); this.tone(1470, 0.6, 0.1, 0.1, 'square', this.speaker); } }
  /** Repeated buzz that asks the driver to respond. */
  vigilance() { if (this.ctx) for (let i = 0; i < 10; i++) this.tone(620, i * 0.6, 0.3, 0.12, 'square'); }
  doorsAnnouncement() { if (this.ctx) void this.announce(['doors-hi', 'doors-en']); }

  click() { if (this.ctx) { this.hiss(0, 0.035, 2300, 0.3, 0.8, this.bed); this.tone(170, 0, 0.04, 0.1, 'triangle'); } }

  /** Two-note chime before each announcement. */
  private chime() { this.tone(988, 0, 0.75, 0.2, 'sine', this.speaker); this.tone(784, 0.42, 1.1, 0.2, 'sine', this.speaker); }

  // Announcements --------------------------------------------------------------

  private clip(name: string) {
    let p = this.clips.get(name);
    if (!p) {
      p = fetch(`${import.meta.env.BASE_URL}audio/${name}.m4a`)
        .then((r) => { if (!r.ok) throw new Error(`${r.status}`); return r.arrayBuffer(); })
        .then((b) => this.ctx!.decodeAudioData(b))
        .catch((e) => { console.warn(`Announcement ${name} is unavailable: ${e}`); return null; });
      this.clips.set(name, p);
    }
    return p;
  }

  private async announce(names: string[], delay = 0) {
    this.queue = names.map((name, i) => ({ name, gap: i ? 0.45 : 1.35 }));
    for (const n of names) void this.clip(n);
    try { this.speaking?.stop(); } catch { /* already finished */ }
    const id = ++this.speechId, c = this.ctx!;
    const wait = (s: number) => new Promise<void>((done) => {
      // Timed on the audio clock, so a pause holds the announcement too.
      const o = c.createConstantSource(); o.onended = () => done(); o.start(); o.stop(c.currentTime + Math.max(0.01, s));
    });
    await wait(delay);
    if (id !== this.speechId) return;
    this.chime();
    this.to(this.bed.gain, 0.6, 0.25);
    for (const { name, gap } of this.queue) {
      const [buffer] = await Promise.all([this.clip(name), wait(gap)]);
      if (id !== this.speechId) return;
      if (!buffer) continue;
      const s = (this.speaking = c.createBufferSource());
      s.buffer = buffer; s.connect(this.speaker); s.start();
      await new Promise<void>((done) => { s.onended = () => done(); });
      if (id !== this.speechId) return;
    }
    this.to(this.bed.gain, 1, 0.6);
  }

  silence() { this.speechId++; try { this.speaking?.stop(); } catch { /* already finished */ } if (this.ctx) this.to(this.bed.gain, 1, 0.1); }

  event(e: SimEvent, sim: Sim) {
    if (!this.ctx) return;
    const id = (i: number) => String(i + 1).padStart(2, '0');
    switch (e.type) {
      case 'doors-opening':
        [0, 0.32].forEach((t) => this.tone(1175, t, 0.28, 0.14)); this.hiss(0.35, 0.6, 1700, 0.5); this.hiss(0.5, 2.3, 330, 0.32); this.hiss(2.75, 0.14, 210, 0.9, 1.2); break;
      case 'doors-closing':
        for (let i = 0; i < 6; i++) this.tone(1480, i * 0.24, 0.13, 0.13, 'triangle');
        this.hiss(0.5, 2.2, 330, 0.32); this.hiss(2.72, 0.16, 190, 1.2, 1.2); this.hiss(2.9, 0.4, 2100, 0.2); break;
      case 'clear-to-depart': void this.announce(['doors-hi', 'doors-en']); break;
      case 'door-refused': this.tone(220, 0, 0.18, 0.16, 'square'); this.tone(185, 0.2, 0.26, 0.16, 'square'); break;
      case 'intervention': this.hiss(0, 1.3, 1500, 0.6); break;
      case 'emergency': this.hiss(0, 2.6, 1900, 1.1); this.hiss(0, 0.2, 160, 1.4, 1); break;
      case 'departed': void this.announce([`${id(e.next)}-next-hi`, `${id(e.next)}-next-en`], 7); break;
      case 'approaching': void this.announce([`${id(e.station)}-here-hi`, `${id(e.station)}-here-en`, ...(e.station === sim.end ? ['last-hi', 'last-en'] : [])]); break;
    }
  }

  /** Destination announcement at the start of a run. */
  welcome(sim: Sim) { const n = String(sim.end + 1).padStart(2, '0'); if (this.ctx) void this.announce([`${n}-for-hi`, `${n}-for-en`], 0.8); }

  // Continuous sound -------------------------------------------------------------

  /** Follows the train; call once per frame. */
  update(sim: Sim, running: boolean, listener: Listener) {
    const c = this.ctx;
    if (!c) return;
    const t = sim.train, v = Math.abs(t.v), on = running ? 1 : 0, pace = Math.min(1.15, v / 20);
    const open = opennessAt(t.s), station = stationAt(t.s) >= 0, muffled = listener !== 'outside';

    // Wheel and structure noise: louder and echoing in the tunnel, drier in the open.
    const level = on * Math.pow(pace, 1.35) * (1 - 0.42 * open) * (station ? 0.8 : 1);
    this.to(this.rumble.gain.gain, level * 1.35, 0.15);
    this.to(this.rumble.filter.frequency, 80 + 55 * pace);
    this.to(this.body.gain.gain, level * 0.62, 0.15);
    this.to(this.body.filter.frequency, 190 + 170 * pace);
    this.to(this.air.gain.gain, on * pace * pace * (0.014 + 0.01 * open) * (muffled ? 1 : 2.2), 0.2);
    this.to(this.shell.frequency, muffled ? 1500 : 6500, 0.05);
    this.to(this.echo.gain, 0.42 * (1 - open), 0.3);

    // Traction and regenerative braking share the same inverter song.
    const power = t.traction / 0.8, regen = v > 1.2 ? Math.min(1, t.brake) * 0.75 : 0, effort = Math.max(power, regen);
    const motor = 4.3 * v; // Hz of the motor field
    // Held carrier when pulling away, then whole multiples of motor speed, which is what makes the pitch step.
    const carrier = v < 5.5 ? TONE.carrier : v < 9.5 ? motor * 15 : v < 15 ? motor * 9 : motor * 5;
    const spread = v < 5.5 ? motor * 2 + 14 : motor * 2;
    const glide = v < 5.5 ? 0.12 : 0.05;
    this.to(this.drive.carrier.frequency, carrier, glide);
    this.to(this.drive.low.frequency, Math.max(60, carrier - spread), glide);
    this.to(this.drive.high.frequency, carrier + spread, glide);
    this.to(this.drive.gain.gain, on * effort * (v < 0.05 ? 0.09 : v < 5.5 ? 0.17 : 0.1) * (muffled ? 1 : 1.3), 0.1);
    this.to(this.drive.gear.frequency, 40 + v * 27, 0.05);
    this.to(this.drive.gearGain.gain, on * Math.min(1, v / 9) * (0.022 + 0.05 * effort), 0.15);

    // Standing sounds: auxiliary hum, idle whine and ventilation.
    this.to(this.hum.gain, on * (muffled ? 0.02 : 0.012), 0.3);
    this.to(this.idle.gain, on * (v < 0.4 ? 0.011 : 0.003), 0.4);
    this.to(this.fan.gain.gain, on * (muffled ? 0.02 : 0.006), 0.4);

    const bend = Math.abs(curvatureAt(t.s - 10));
    this.to(this.squeal.gain.gain, on * Math.min(0.5, Math.max(0, bend - 0.0021) * v * 9) * (0.55 + 0.45 * Math.sin(c.currentTime * 2.7)), 0.2);
    this.to(this.crowd.gain.gain, on * (station ? 0.09 + sim.doors.position * 0.16 : 0), 0.6);
    this.to(this.street.gain.gain, on * open * 0.16 * (1 - 0.5 * pace), 0.6);

    if (!running) return;
    // Each pier carries an expansion joint: a double thump as the leading bogie crosses.
    const pier = Math.floor(t.s / VIADUCT.pierSpacing);
    if (pier !== this.lastPier) {
      if (open === 1 && v > 1.5 && Math.abs(pier - this.lastPier) === 1) {
        const axle = 2.4 / v, k = 0.35 + 0.65 * pace;
        for (const at of [0, axle, 14 / v, 14 / v + axle]) if (at < 4) this.hiss(at, 0.11, 95, 1.5 * k, 1.1);
      }
      this.lastPier = pier;
    }
    if (open > 0.8 && c.currentTime > this.nextStreetHorn) {
      if (this.nextStreetHorn) {
        const f = 390 + Math.random() * 160, n = 1 + Math.floor(Math.random() * 3);
        for (let i = 0; i < n; i++) { this.tone(f, i * 0.26, 0.17, 0.05, 'sawtooth', this.outside); this.tone(f * 1.26, i * 0.26, 0.17, 0.035, 'sawtooth', this.outside); }
      }
      this.nextStreetHorn = c.currentTime + 4 + Math.random() * 11;
    }
    if (sim.atp.state !== 'ok' && c.currentTime - this.lastWarn > (sim.atp.state === 'warning' ? 0.6 : 0.3)) {
      this.lastWarn = c.currentTime;
      this.tone(sim.atp.state === 'warning' ? 1400 : 1750, 0, 0.14, 0.13, 'square');
    }
    const braking = t.brake > 0.25;
    if (this.wasBraking && !braking) this.hiss(0, 0.9, 1900, 0.42);
    this.wasBraking = braking;
  }
}
