import { curvatureAt } from '../route/track';
import { STATIONS } from '../route/yellowLine';
import type { OtherEvent, OtherTrain } from '../sim/opposite';
import type { Sim, SimEvent } from '../sim/sim';
import { opennessAt, stationAt, VIADUCT } from '../world/layout';
import { afterLeaving, arriving, destination, standClear, stationName, type Line, type Spoken } from './announcements';
import { BEEP, beeps, bursts, BUZZER } from './door-buzzer';
import { motorTones, RIPPLE, rippled, STANDING } from './motor';

export type Listener = 'cab' | 'saloon' | 'outside';

/*
 * Train sound is synthesised to match levels measured from real Delhi Metro cab footage: running noise is mostly
 * below 400 Hz, falling about 9 dB by 1 kHz, 20 dB by 2 kHz and over 30 dB above 3 kHz; the cab is about 20 dB
 * quieter at a stand. Motor notes, standing hum, air, squeal and whistle follow measurements of Yellow Line trains.
 */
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
  private drive!: { main: OscillatorNode; twin: OscillatorNode; side: OscillatorNode; gear: OscillatorNode; gain: GainNode; gearGain: GainNode };
  /** Rough noise riding on the motor's notes, so they buzz like iron rather than ring like a flute. */
  private grit!: Voice[];
  /** Wheel squeal reaches the cab through floor and glass, so it skips the shell filter. */
  private steel!: GainNode;
  private roar!: Voice[];
  private pass!: Voice;
  private passTone!: { osc: OscillatorNode; gain: GainNode };
  private far!: StereoPannerNode;
  private downpour!: Voice;
  private patter!: Voice;
  private hum!: GainNode;
  private hornGain!: GainNode;
  private readonly clips = new Map<string, Promise<AudioBuffer | null>>();
  private talk: Promise<void> = Promise.resolve();
  private turn = Math.floor(Math.random() * 13);
  private speaking?: AudioBufferSourceNode;
  /** The door buzzer now sounding, if any. */
  private buzz?: { gain: GainNode; stop: () => void };
  private speechId = 0;
  private lastWarn = 0;
  private lastPier = 0;
  private nextStreetHorn = 0;
  private wasBraking = true;
  private wasMoving = false;
  private nextSqueal = 0;
  private nextSpit = 0;
  private nextOtherAir = 0;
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
    this.speaker = c.createGain(); this.speaker.gain.value = 0.7;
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
    // Rain: a broad rush outside and a brighter patter on the cab roof.
    this.downpour = loop('bandpass', 1500, 0.3, this.outside);
    this.patter = loop('bandpass', 2600, 0.55, this.bed);
    // The other track is on the right.
    this.far = c.createStereoPanner(); this.far.pan.value = 0.45; this.far.connect(this.outside);
    this.pass = loop('bandpass', 380, 0.5, this.far);

    const osc = (type: OscillatorType, f: number, to: AudioNode, level = 1) => {
      const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = f; g.gain.value = level; o.connect(g).connect(to); o.start(); return o;
    };
    const quiet = (to: AudioNode) => { const g = c.createGain(); g.gain.value = 0; g.connect(to); return g; };
    this.hum = quiet(this.bed); for (const [f, level] of STANDING) osc('sine', f, this.hum, level);
    this.steel = c.createGain(); this.steel.gain.value = 0.4; this.steel.connect(this.bed);
    this.roar = [30, 26, 24].map((q) => loop('bandpass', 350, q, this.bed));

    this.passTone = { gain: quiet(this.far), osc: null! };
    this.passTone.osc = osc('triangle', 300, this.passTone.gain);
    // Traction inverter: three notes and the gears. See motor.ts.
    const drive = quiet(this.outside), gearGain = quiet(this.outside);
    this.drive = {
      gain: drive, gearGain,
      main: osc('triangle', 1128, drive, 0.8), twin: osc('triangle', 1035, drive, 0.42), side: osc('triangle', 400, drive, 0.6),
      gear: osc('triangle', 60, gearGain),
    };
    this.grit = [9, 11, 8].map((q) => loop('bandpass', 1000, q, this.outside));
    // Small random wander in pitch: slow noise, a few hundredths of a semitone.
    const wander = c.createBufferSource(), slow = c.createBiquadFilter(), depth = c.createGain(); wander.buffer = this.noise; wander.loop = true; slow.type = 'lowpass'; slow.frequency.value = 11; depth.gain.value = 1100;
    wander.connect(slow).connect(depth); wander.start(); for (const o of [this.drive.main, this.drive.twin, this.drive.side, this.drive.gear]) depth.connect(o.detune);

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

  /** Air let out of the brakes: a sudden rush from 1 kHz up, held, then closing down as the pressure falls. */
  private vent(at: number, len: number, vol: number, out: AudioNode = this.outside) {
    const c = this.ctx!, s = c.createBufferSource(), hp = c.createBiquadFilter(), lp = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime + at, hold = t + len * 0.62, end = t + len;
    s.buffer = this.noise; s.loop = true; hp.type = 'highpass'; hp.frequency.value = 1150; lp.type = 'lowpass'; lp.Q.value = 1.4;
    lp.frequency.setValueAtTime(10500, t); lp.frequency.setValueAtTime(10500, hold); lp.frequency.exponentialRampToValueAtTime(3600, end);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.025); g.gain.linearRampToValueAtTime(vol * 0.8, hold); g.gain.exponentialRampToValueAtTime(0.0001, end + 0.25);
    s.connect(hp).connect(lp).connect(g).connect(out); s.start(t, Math.random() * 3); s.stop(end + 0.3);
  }

  /** Wheel flanges singing on the rail: a few high notes together, never quite the same twice. */
  private screech(vol: number, len: number) {
    const c = this.ctx!, t = c.currentTime, f = 3500 + Math.random() * 1250;
    for (const [k, level] of [[1, 1], [1.235, 0.5], [1.74, 0.4]]) {
      const o = c.createOscillator(), g = c.createGain(), wobble = c.createOscillator(), depth = c.createGain(), at = t + Math.random() * 0.12, l = len * (0.7 + Math.random() * 0.3);
      o.frequency.setValueAtTime(f * k * 0.985, at); o.frequency.linearRampToValueAtTime(f * k * (0.995 + Math.random() * 0.02), at + l);
      wobble.frequency.value = 5 + Math.random() * 7; depth.gain.value = 14 * k; wobble.connect(depth).connect(o.frequency);
      g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(vol * level, at + l * 0.3); g.gain.linearRampToValueAtTime(vol * level * 0.7, at + l * 0.7); g.gain.linearRampToValueAtTime(0, at + l);
      o.connect(g).connect(this.steel); o.start(at); wobble.start(at); o.stop(at + l + 0.05); wobble.stop(at + l + 0.05);
    }
    this.hiss(0, len, f, vol * 1.6, 14, this.steel);
  }

  /** Platform guard's whistle: three notes at once, one long and one short. */
  private whistle(at: number) { for (const [t, len] of [[0, 1.9], [2.6, 0.9]]) for (const [f, v] of [[2859, 0.6], [3199, 1], [3557, 0.5]]) { this.tone(f, at + t, len, 0.02 * v, 'sine', this.steel); this.tone(f * 1.002, at + t, len * 0.9, 0.012 * v, 'sine', this.steel); } }

  /** The warning over the doors, heard the whole time they move. Starting it again cuts off the last. */
  private buzzer(opening: boolean) {
    this.hush(); const c = this.ctx!, t = c.currentTime + 0.02, out = c.createGain(), parts: OscillatorNode[] = [], last = opening ? Math.max(...bursts(true), beeps()[BEEP.count - 1] + BEEP.on) : Math.max(...bursts(false)); out.gain.value = 1;
    // Mostly through the open saloon, a little through the walls and round the station.
    const near = c.createGain(), round = c.createGain(); near.gain.value = 0.75; round.gain.value = 0.45; out.connect(near).connect(this.bed); out.connect(round).connect(this.outside);
    const gate = (starts: number[], on: number, level: number) => { const g = c.createGain(); g.gain.value = 0; for (const s of starts) { g.gain.setValueAtTime(0, t + s); g.gain.linearRampToValueAtTime(level, t + s + 0.006); g.gain.setValueAtTime(level, t + s + on - 0.008); g.gain.linearRampToValueAtTime(0, t + s + on); } g.connect(out); return g; };
    const note = (f: number, level: number, to: GainNode) => { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = f; g.gain.value = level; o.connect(g).connect(to); o.start(t); o.stop(t + last + 1); parts.push(o); };
    const horn = gate(bursts(opening), BUZZER.on, 0.13); note(BUZZER.hz, 1, horn); for (const [k, level] of BUZZER.overtones) note(BUZZER.hz * k, level, horn);
    if (opening) { const g = gate(beeps(), BEEP.on, 0.02); for (const [f, level] of BEEP.notes) note(f, level, g); }
    this.buzz = { gain: out, stop: () => { for (const o of parts) o.stop(); } };
  }
  private hush() { if (!this.buzz) return; this.to(this.buzz.gain.gain, 0, 0.01); const { stop } = this.buzz; setTimeout(stop, 80); this.buzz = undefined; }

  /** Compressed air as the parking brake goes on or off. */
  airRelease() { if (this.ctx) { this.vent(0, 0.9, 0.34); this.tone(120, 0, 0.08, 0.14, 'triangle'); } }
  /** The pantographs being let up by air, or folding; then the strips meeting the wire. */
  pantograph(what: 'rising' | 'folding' | 'up' | 'down') { if (!this.ctx) return; if (what === 'rising' || what === 'folding') { this.vent(0, 2.6, 0.2); this.tone(92, 0, 0.12, 0.12, 'triangle'); } else { this.hiss(0, 0.09, what === 'up' ? 900 : 320, 0.5, 1.2); this.tone(what === 'up' ? 210 : 95, 0, 0.12, 0.16, 'triangle'); } }
  /** A spark at the wire: a few dry snaps. */
  spark(near: number) { if (this.ctx) for (let i = 0, at = 0; i < 2 + Math.random() * 4; i++, at += 0.012 + Math.random() * 0.05) this.hiss(at, 0.016 + Math.random() * 0.02, 3600 + Math.random() * 3200, 0.5 * near, 0.9); }
  /** Squelch and tones around a call to the control centre. */
  radio() { if (this.ctx) { this.tone(1250, 0, 0.09, 0.1, 'square', this.speaker); this.hiss(0.1, 0.35, 1600, 0.35, 0.7, this.speaker); this.tone(980, 0.5, 0.07, 0.1, 'square', this.speaker); this.tone(1470, 0.6, 0.1, 0.1, 'square', this.speaker); } }
  /** Repeated buzz that asks the driver to respond. */
  vigilance() { if (this.ctx) for (let i = 0; i < 10; i++) this.tone(620, i * 0.6, 0.3, 0.12, 'square'); }
  doorsAnnouncement() { if (this.ctx) this.say([{ delay: 0, lines: standClear() }]); }

  click() { if (this.ctx) { this.hiss(0, 0.035, 2300, 0.3, 0.8, this.bed); this.tone(170, 0, 0.04, 0.1, 'triangle'); } }

  /** Two-note chime before each announcement. */
  private chime() { this.tone(988, 0, 0.75, 0.2, 'sine', this.speaker); this.tone(784, 0.42, 1.1, 0.2, 'sine', this.speaker); }

  /** Steady rain. `amount` is already zero in tunnels. */
  weather(amount: number, speed: number, inside: boolean) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, gust = 0.86 + 0.14 * Math.sin(t * 0.7) * Math.sin(t * 0.23 + 1);
    this.to(this.downpour.gain.gain, amount * gust * (inside ? 0.34 : 0.3), 0.3);
    this.to(this.patter.gain.gain, inside ? amount * gust * (0.05 + 0.05 * Math.min(1, speed / 20)) : 0, 0.3);
  }

  /** `near` is 1 for a strike close by; `open` is 0 in the tunnel, where only a murmur gets through. */
  thunder(near: number, open: number) {
    if (!this.ctx || open < 0.05) return;
    const v = open * (0.35 + 0.65 * near);
    if (near > 0.6) { this.hiss(0, 0.35, 900, 1.1 * v, 0.4); this.hiss(0.06, 0.6, 420, 1.5 * v, 0.5); }
    for (let i = 0, at = 0.1; i < 7; i++) { const len = 0.8 + Math.random() * 1.5; this.hiss(at, len, 60 + Math.random() * 70, (2.6 - i * 0.28) * v, 0.8); at += 0.25 + Math.random() * 0.5; }
  }

  /** One stroke of the wiper; it squeaks on dry glass. */
  wiper(water: number) {
    if (!this.ctx) return;
    this.hiss(0, 0.42, 520, 0.2, 0.7, this.bed); this.hiss(0.36, 0.06, 150, 0.35, 1.2, this.bed);
    if (water < 0.15) this.tone(1180 + Math.random() * 160, 0.08, 0.22, 0.018, 'triangle');
  }

  /** Horn of a train on the other track: fainter with distance, higher while it approaches. */
  otherHorn(e: OtherEvent, ownSpeed: number) {
    if (!this.ctx) return;
    const c = this.ctx, closing = e.speed + ownSpeed, near = 1 / (1 + Math.max(0, e.gap) / 85), shift = 343 / (343 - closing);
    const filter = c.createBiquadFilter(), out = c.createGain(); filter.type = 'lowpass'; filter.frequency.value = 700 + 1700 * near; filter.connect(out).connect(this.far);
    // Each train's horn is tuned slightly differently.
    const tune = shift * (0.94 + ((e.id * 37) % 13) / 100); let t = c.currentTime + Math.max(0, e.gap) / 343;
    out.gain.setValueAtTime(0, c.currentTime);
    for (const len of e.blasts) { out.gain.setTargetAtTime(0.42 * near, t, 0.02); out.gain.setTargetAtTime(0, t + len, 0.05); t += len + 0.16; }
    for (const f of [311, 370, 466]) { const o = c.createOscillator(), g = c.createGain(); o.type = 'sawtooth'; o.frequency.value = f * tune; g.gain.value = 0.5; o.connect(g).connect(filter); o.start(); o.stop(t + 0.5); }
  }

  /** Rush and whine of the nearest train on the other track. `shared` is false when a wall is between. */
  otherTrain(o: OtherTrain | undefined, ownSpeed: number, running: boolean, shared: boolean, outside: boolean) {
    if (!this.ctx) return;
    // Distance to the nearest part of it: zero while its coaches are alongside.
    const away = !o ? 1e4 : o.gap > 0 ? o.gap : Math.max(0, -o.gap - 176), closing = (o?.speed ?? 0) + ownSpeed;
    const near = running && o ? Math.exp(-away / 42) * (shared ? 1 : 0.1) : 0, rush = Math.min(1, closing / 36);
    const beat = 0.8 + 0.2 * Math.sin((this.ctx.currentTime * closing * Math.PI * 2) / 22); // coaches going by
    this.to(this.pass.gain.gain, near * (0.12 + 1.5 * rush * rush) * beat * (outside ? 1.2 : 1), 0.06);
    this.to(this.pass.filter.frequency, 240 + 420 * rush, 0.1);
    this.to(this.passTone.osc.frequency, (150 + (o?.speed ?? 0) * 26) * (o && o.gap > -88 ? 1.05 : 0.95), 0.09);
    this.to(this.passTone.gain.gain, near * (o && o.speed > 0.3 ? 0.026 : 0.006), 0.08);
    // A train standing alongside lets its brakes off, or bleeds air, every so often.
    const c = this.ctx;
    if (running && shared && o && o.speed < 0.3 && away < 60) {
      if (this.nextOtherAir && c.currentTime > this.nextOtherAir) { this.vent(0, 1 + Math.random() * 0.5, (outside ? 0.42 : 0.3) * Math.exp(-away / 60), this.far); this.nextOtherAir = 0; }
      if (!this.nextOtherAir) this.nextOtherAir = c.currentTime + 5 + Math.random() * 11;
    } else this.nextOtherAir = 0;
  }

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

  /** Speaks a set of announcements in order, each after its delay. Anything being said is dropped unless `wait` is set. */
  private say(spoken: Spoken[], wait = false) {
    if (!wait) { this.speechId++; try { this.speaking?.stop(); } catch { /* already finished */ } }
    const id = this.speechId;
    for (const { lines } of spoken) for (const l of lines) void this.clip(l.name);
    this.talk = (wait ? this.talk : Promise.resolve()).then(async () => { for (const s of spoken) await this.speak(id, s.lines, s.delay); });
  }

  private async speak(id: number, lines: Line[], delay: number) {
    const c = this.ctx!;
    const pause = (s: number) => new Promise<void>((done) => {
      // Timed on the audio clock, so a pause holds the announcement too.
      const o = c.createConstantSource(); o.onended = () => done(); o.start(); o.stop(c.currentTime + Math.max(0.01, s));
    });
    if (id !== this.speechId) return;
    await pause(delay);
    if (id !== this.speechId) return;
    this.to(this.bed.gain, 0.6, 0.25);
    for (const { name, gap, chime } of lines) {
      if (chime) this.chime();
      const [buffer] = await Promise.all([this.clip(name), pause(gap)]);
      if (id !== this.speechId) return;
      if (!buffer) continue;
      const s = (this.speaking = c.createBufferSource());
      s.buffer = buffer; s.connect(this.speaker); s.start();
      await new Promise<void>((done) => { s.onended = () => done(); });
      if (id !== this.speechId) return;
    }
    this.to(this.bed.gain, 1, 0.6);
  }

  silence() { this.speechId++; if (this.ctx) this.hush(); try { this.speaking?.stop(); } catch { /* already finished */ } if (this.ctx) this.to(this.bed.gain, 1, 0.1); }

  event(e: SimEvent, sim: Sim) {
    if (!this.ctx) return;
    switch (e.type) {
      case 'doors-opening':
        this.hiss(0, 0.22, 130, 1.3, 1.1); this.hiss(0.05, 0.5, 1700, 0.3); this.buzzer(true); this.hiss(0.2, 2.6, 330, 0.32); this.hiss(2.75, 0.14, 210, 0.9, 1.2); this.say([{ delay: 5, lines: stationName(e.station) }], true); break;
      case 'doors-closing':
        this.buzzer(false); this.hiss(0.1, 2.6, 330, 0.32); this.hiss(2.72, 0.16, 190, 1.2, 1.2); this.hiss(2.9, 0.4, 2100, 0.2); if (Math.random() < 0.45) this.whistle(1.2); break;
      case 'clear-to-depart': this.say([{ delay: 0, lines: standClear() }]); break;
      case 'door-refused': this.tone(220, 0, 0.18, 0.16, 'square'); this.tone(185, 0.2, 0.26, 0.16, 'square'); break;
      case 'intervention': this.vent(0, 1.3, 0.5); break;
      case 'emergency': this.vent(0, 2.6, 0.9); this.screech(0.05, 1.8); this.hiss(0, 0.2, 160, 1.4, 1); break;
      case 'departed': this.say(afterLeaving(e.next, STATIONS[e.next].chainage - STATIONS[e.station].chainage, this.turn++)); break;
      case 'approaching': this.say([{ delay: 0, lines: arriving(e.station, e.station === sim.end) }]); break;
    }
  }

  /** Destination announcement at the start of a run. */
  welcome(sim: Sim) { if (this.ctx) this.say([{ delay: 0.8, lines: destination(sim.end) }]); }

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
    const { main, twin, side, gear } = motorTones(v), glide = v < 5 ? 0.09 : 0.035;
    this.to(this.drive.main.frequency, main, glide); this.to(this.drive.twin.frequency, twin, glide); this.to(this.drive.side.frequency, side, glide);
    // Loudest pulling away and in the last few metres of braking; at speed the rails cover it.
    const sung = v < 0.05 ? (power > 0.05 ? 0.1 : 0) : v < 5.2 ? 0.17 : v < 8.2 ? 0.15 : v < 15 ? 0.1 : 0.06;
    const song = on * Math.max(0.12 * Math.min(1, v), effort) * sung * (muffled ? 1 : 1.5);
    this.to(this.drive.gain.gain, song * 0.42, 0.1);
    [main, side, gear * 2].forEach((f, i) => { this.to(this.grit[i].filter.frequency, Math.max(60, f), glide); this.to(this.grit[i].gain.gain, song * [2.3, 2, 1.5][i], 0.1); });
    this.to(this.drive.gear.frequency, 30 + gear, 0.05);
    this.to(this.drive.gearGain.gain, on * Math.min(1, v / 9) * (0.012 + 0.02 * effort), 0.15);

    // Standing sounds: supply hum and ventilation.
    this.to(this.hum.gain, on * (v < 0.4 ? 1 : 0.35) * (muffled ? 0.018 : 0.032), 0.3);
    this.to(this.fan.gain.gain, on * (muffled ? 0.02 : 0.006), 0.4);

    // Rippled rail rings through the floor at speed.
    const ring = on * rippled(t.s) * Math.max(0, Math.min(1, (v - 12) / 5)) * (muffled ? 1 : 0.7);
    this.roar.forEach((r, i) => { this.to(r.filter.frequency, RIPPLE * v * (i + 1), 0.08); this.to(r.gain.gain, ring * [0.85, 0.3, 0.24][i], 0.35); });

    const bend = Math.abs(curvatureAt(t.s - 10));
    this.to(this.squeal.gain.gain, on * Math.min(0.2, Math.max(0, bend - 0.0021) * v * 4) * (0.55 + 0.45 * Math.sin(c.currentTime * 2.7)), 0.2);
    this.to(this.steel.gain, muffled ? 0.42 : 1, 0.05);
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
    const now = c.currentTime, braking = t.brake > 0.25;
    // Brakes coming off before starting; then the last of the air as the train settles at a stop.
    if (this.wasBraking && !braking) this.vent(0, v < 1 ? 1.25 : 0.55, v < 1 ? 0.4 : 0.16);
    this.wasBraking = braking;
    if (this.wasMoving && v === 0) { this.hiss(0, 0.13, 120, 0.7, 1.1); this.vent(0.7, 0.7, 0.24); this.nextSpit = now + 7 + Math.random() * 9; }
    this.wasMoving = v > 0;
    if (v === 0 && this.nextSpit && now > this.nextSpit) { this.vent(0, 0.28 + Math.random() * 0.3, 0.12); this.nextSpit = now + 9 + Math.random() * 14; }

    // Squeal comes and goes: likely on tight curves, now and then under braking or hard starts.
    if (now > this.nextSqueal) {
      this.nextSqueal = now + 0.45;
      const curve = v > 3 ? Math.min(0.6, Math.max(0, bend - 0.0017) * v * 14) : 0;
      const chance = curve + (t.brake > 0.35 && v > 0.8 && v < 7 ? 0.09 : 0) + (t.traction > 0.55 && v > 1 && v < 7 ? 0.03 : 0);
      if (Math.random() < chance) { const len = 0.35 + Math.random() * 1.2; this.screech((0.012 + Math.random() * 0.026) * (curve > 0.2 ? 1.25 : 0.8), len); this.nextSqueal = now + len + 0.3 + Math.random() * 1.8; }
    }
  }
}
