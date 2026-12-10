/**
 * Sound, made on the fly with WebAudio: no recordings. Effects are short
 * synthesised voices (steel, bowstrings, shots, guns, blasts, coins, the
 * interface), placed left to right by where they happen on screen and
 * quieter off it; sounds from beyond the player's sight are not heard.
 * Under them run the wind, the sea (louder the more water is in view) and
 * now and then a bird; over them, music made up as it goes, in the scale and
 * instruments of the player's age.
 *
 * The audio context starts on the first click or key press (browsers allow
 * no sound before). Settings are kept in localStorage.
 */
import type { SimEvent, World } from '../sim/world';

export interface SoundSettings {
  muted: boolean;
  /** 0..1 */
  master: number;
  effects: number;
  music: number;
}

const KEY = 'ros-sound';
const DEFAULTS: SoundSettings = { muted: false, master: 0.7, effects: 0.8, music: 0.45 };

function loadSettings(): SoundSettings {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    if (raw) return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<SoundSettings>) };
  } catch {
    // ignore unreadable settings
  }
  return { ...DEFAULTS };
}

/** Where a sound is: how loud (0 = not heard) and where left to right (−1..1). */
export interface Place {
  vol: number;
  pan: number;
}

type Cue = 'click' | 'error' | 'notice' | 'complete' | 'age' | 'trained';

const midi = (n: number): number => 440 * Math.pow(2, (n - 69) / 12);

/** A small seeded random generator, for the music's choices. */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

interface Style {
  root: number;
  scale: number[];
  /** Chord roots as scale degrees, one a bar. */
  chords: number[];
  tempo: number;
  lead: 'pluck' | 'lyre' | 'flute' | 'harpsichord' | 'piano' | 'synth';
  pad: 'drone' | 'strings' | 'organ' | 'synthpad';
  drum: boolean;
}

/** One style per age: modes and instruments that grow with the times. */
const STYLES: readonly Style[] = [
  { root: 50, scale: [0, 3, 5, 7, 10], chords: [0, 0, 3, 2], tempo: 70, lead: 'pluck', pad: 'drone', drum: true },
  { root: 52, scale: [0, 2, 3, 5, 7, 9, 10], chords: [0, 3, 6, 0], tempo: 78, lead: 'lyre', pad: 'drone', drum: false },
  { root: 50, scale: [0, 2, 3, 5, 7, 9, 10], chords: [0, 6, 3, 4], tempo: 74, lead: 'flute', pad: 'organ', drum: true },
  { root: 57, scale: [0, 2, 3, 5, 7, 8, 10], chords: [0, 5, 2, 4], tempo: 92, lead: 'harpsichord', pad: 'strings', drum: false },
  { root: 55, scale: [0, 2, 4, 5, 7, 9, 11], chords: [0, 3, 4, 0], tempo: 86, lead: 'harpsichord', pad: 'strings', drum: false },
  { root: 48, scale: [0, 2, 3, 5, 7, 8, 11], chords: [0, 5, 3, 4], tempo: 80, lead: 'piano', pad: 'strings', drum: false },
  { root: 53, scale: [0, 2, 4, 5, 7, 9, 10], chords: [0, 6, 3, 0], tempo: 90, lead: 'piano', pad: 'synthpad', drum: true },
  { root: 52, scale: [0, 2, 4, 6, 7, 9, 11], chords: [0, 1, 5, 4], tempo: 100, lead: 'synth', pad: 'synthpad', drum: true },
];

export class Sound {
  settings: SoundSettings = loadSettings();
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private fx: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private waves: GainNode | null = null;
  private wind: GainNode | null = null;
  private recent = new Map<string, number[]>();
  private age = -1;
  private musicTimer: ReturnType<typeof setInterval> | null = null;
  private nextBar = 0;
  private bar = 0;
  private rand = rng(7);
  private nextBird = 0;

  /** Start the audio (call from a user gesture). */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = typeof window !== 'undefined' ? (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) : undefined;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.fx = ctx.createGain();
    this.fx.connect(this.master);
    this.musicBus = ctx.createGain();
    this.musicBus.connect(this.master);
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    const r = rng(99);
    for (let i = 0; i < len; i++) d[i] = r() * 2 - 1;
    this.startAmbience();
    this.apply();
    this.musicTimer = setInterval(() => this.scheduleMusic(), 120);
  }

  dispose(): void {
    if (this.musicTimer) clearInterval(this.musicTimer);
    this.musicTimer = null;
    void this.ctx?.close();
    this.ctx = null;
  }

  /** Change settings (and keep them). */
  set(patch: Partial<SoundSettings>): void {
    this.settings = { ...this.settings, ...patch };
    try {
      localStorage.setItem(KEY, JSON.stringify(this.settings));
    } catch {
      // storage may be unavailable
    }
    this.apply();
  }

  private apply(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.fx || !this.musicBus) return;
    const t = ctx.currentTime;
    const s = this.settings;
    this.master.gain.setTargetAtTime(s.muted ? 0 : s.master, t, 0.05);
    this.fx.gain.setTargetAtTime(s.effects, t, 0.05);
    this.musicBus.gain.setTargetAtTime(s.music * 0.5, t, 0.3);
  }

  // ── building blocks ─────────────────────────────────────────────────────

  /** A voice's output: a gain with an optional stereo position, into the effects bus. */
  private out(vol: number, pan: number, bus: AudioNode | null = this.fx): GainNode | null {
    const ctx = this.ctx;
    if (!ctx || !bus) return null;
    const g = ctx.createGain();
    g.gain.value = vol;
    if (pan !== 0 && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p).connect(bus);
    } else g.connect(bus);
    return g;
  }

  /** A burst of filtered noise with a fast attack and an exponential fall. */
  private hiss(dest: AudioNode, t: number, dur: number, type: BiquadFilterType, f0: number, f1: number, q: number, peak: number, attack = 0.004): void {
    const ctx = this.ctx;
    if (!ctx || !this.noise) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + this.rand() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(dest);
    src.start(t, this.rand() * 1.5);
    src.stop(t + dur + 0.05);
  }

  /** A pitched voice: an oscillator gliding f0 → f1, shaped by attack and decay. */
  private tone(dest: AudioNode, t: number, dur: number, type: OscillatorType, f0: number, f1: number, peak: number, attack = 0.005, cutoff = 0): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    if (cutoff > 0) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = cutoff;
      o.connect(f).connect(g).connect(dest);
    } else o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** Too many of one sound at once is noise: allow a few within a short window. */
  private allow(key: string, max: number, windowMs = 250): boolean {
    const now = performance.now();
    const list = (this.recent.get(key) ?? []).filter((t) => now - t < windowMs);
    if (list.length >= max) {
      this.recent.set(key, list);
      return false;
    }
    list.push(now);
    this.recent.set(key, list);
    return true;
  }

  // ── effects ─────────────────────────────────────────────────────────────

  private play(name: string, place: Place): void {
    const ctx = this.ctx;
    if (!ctx || this.settings.muted || place.vol <= 0.01) return;
    const t = ctx.currentTime + 0.01 + this.rand() * 0.02;
    const o = this.out(place.vol, place.pan);
    if (!o) return;
    switch (name) {
      case 'steel':
        // blade on blade: two bright rings over a scrape
        this.hiss(o, t, 0.09, 'bandpass', 4200, 2600, 6, 0.5);
        this.tone(o, t, 0.25, 'triangle', 2100 + this.rand() * 600, 2000, 0.12);
        this.tone(o, t + 0.01, 0.18, 'sine', 3300 + this.rand() * 500, 3200, 0.07);
        break;
      case 'thud':
        this.hiss(o, t, 0.12, 'lowpass', 900, 200, 1, 0.5);
        this.tone(o, t, 0.12, 'sine', 140, 70, 0.3);
        break;
      case 'bow':
        this.hiss(o, t, 0.16, 'bandpass', 900, 2800, 2, 0.22, 0.03);
        this.tone(o, t, 0.06, 'triangle', 220, 180, 0.08);
        break;
      case 'sling':
        this.hiss(o, t, 0.22, 'bandpass', 600, 1500, 1.5, 0.2, 0.05);
        break;
      case 'stone':
        this.tone(o, t, 0.3, 'sine', 95, 40, 0.5);
        this.hiss(o, t, 0.25, 'lowpass', 700, 120, 1, 0.4);
        break;
      case 'musket':
        this.hiss(o, t, 0.25, 'lowpass', 3000, 300, 0.8, 0.8, 0.002);
        this.tone(o, t, 0.12, 'sine', 160, 60, 0.4, 0.002);
        break;
      case 'rifle':
        this.hiss(o, t, 0.1, 'highpass', 1800, 900, 0.7, 0.6, 0.001);
        this.hiss(o, t, 0.18, 'lowpass', 1600, 200, 0.7, 0.4, 0.002);
        break;
      case 'mg':
        for (let k = 0; k < 4; k++) this.hiss(o, t + k * 0.075, 0.07, 'highpass', 1600, 800, 0.7, 0.45, 0.001);
        break;
      case 'flak':
        // two quick, sharp cracks
        for (const d of [0, 0.12]) {
          this.tone(o, t + d, 0.25, 'sine', 140, 60, 0.6, 0.002);
          this.hiss(o, t + d, 0.3, 'lowpass', 2200, 300, 0.7, 0.6, 0.001);
        }
        break;
      case 'launch':
        // a thump, then a rising rush
        this.tone(o, t, 0.3, 'sine', 90, 50, 0.4, 0.005);
        this.hiss(o, t, 1.1, 'bandpass', 400, 2600, 1.2, 0.5, 0.08);
        break;
      case 'cannon':
        this.tone(o, t, 0.9, 'sine', 80, 28, 0.9, 0.004);
        this.hiss(o, t, 0.9, 'lowpass', 1400, 90, 0.7, 0.9, 0.003);
        break;
      case 'blast':
        this.tone(o, t, 1.2, 'sine', 60, 22, 1.0, 0.004);
        this.hiss(o, t, 1.4, 'lowpass', 2400, 70, 0.7, 1.0, 0.003);
        this.hiss(o, t + 0.05, 1.0, 'bandpass', 600, 200, 0.8, 0.3, 0.05);
        break;
      case 'nuke':
        this.tone(o, t, 6, 'sine', 45, 18, 1.0, 0.02);
        this.hiss(o, t, 7, 'lowpass', 1800, 40, 0.6, 1.0, 0.05);
        this.hiss(o, t + 0.8, 5, 'lowpass', 400, 60, 0.5, 0.6, 0.6);
        break;
      case 'jet':
        this.hiss(o, t, 0.9, 'bandpass', 1200, 500, 1.2, 0.25, 0.25);
        break;
      case 'splash':
        this.hiss(o, t, 0.9, 'bandpass', 1400, 300, 0.8, 0.6, 0.01);
        this.hiss(o, t + 0.25, 1.4, 'lowpass', 600, 100, 0.6, 0.35, 0.2);
        this.tone(o, t + 0.1, 0.8, 'sawtooth', 90, 60, 0.05, 0.1, 300);
        break;
      case 'crumble':
        for (let k = 0; k < 5; k++) this.hiss(o, t + k * 0.12 + this.rand() * 0.05, 0.4, 'lowpass', 900, 120, 0.8, 0.5);
        this.tone(o, t, 0.8, 'sine', 70, 35, 0.5);
        break;
      case 'coin':
        this.tone(o, t, 0.18, 'triangle', 1568, 1568, 0.18, 0.002);
        this.tone(o, t + 0.07, 0.3, 'triangle', 2093, 2093, 0.16, 0.002);
        break;
    }
  }

  /** Effects for one tick's sim events. `place` says where a tile point is heard; null = not heard. */
  events(world: World, events: readonly SimEvent[], place: (x: number, y: number) => Place | null): void {
    if (!this.ctx || this.settings.muted) return;
    for (const ev of events) {
      if (ev.kind === 'attack') {
        const a = world.entities.get(ev.from);
        if (!a) continue;
        const x = a.type === 'unit' ? a.x : a.tx + a.size / 2;
        const y = a.type === 'unit' ? a.y : a.ty + a.size / 2;
        const at = place(x, y);
        if (!at) continue;
        const age = world.players[a.owner]?.age ?? 0;
        const name = attackSound(a.type === 'unit' ? a.kind : a.kind === 'samSite' ? 'samSite' : 'building', ev.ranged, age);
        if (this.allow(name, name === 'steel' ? 4 : 3)) this.play(name, at);
      } else if (ev.kind === 'death') {
        if (ev.aboard || !ev.unit) continue;
        const at = place(ev.x, ev.y);
        if (!at) continue;
        const naval = ev.unit === 'warship' || ev.unit === 'battleship' || ev.unit === 'submarine' || ev.unit === 'transport' || ev.unit === 'merchant' || ev.unit === 'fishingBoat';
        if (naval && this.allow('splash', 2, 600)) this.play('splash', at);
        else if ((ev.unit === 'fighter' || ev.unit === 'bomber' || ev.unit === 'helicopter') && this.allow('blast', 2)) this.play('blast', at);
      } else if (ev.kind === 'nuke') {
        this.play('nuke', place(ev.x, ev.y) ?? { vol: 0.6, pan: 0 });
      } else if (ev.kind === 'trade') {
        const at = place(ev.x, ev.y);
        if (at && this.allow('coin', 2, 400)) this.play('coin', { vol: at.vol * 0.7, pan: at.pan });
      } else if (ev.kind === 'notice' && /destroyed|reduced/.test(ev.text)) {
        if (this.allow('crumble', 1, 800)) this.play('crumble', { vol: 0.5, pan: 0 });
      }
    }
  }

  // ── interface ───────────────────────────────────────────────────────────

  cue(name: Cue): void {
    const ctx = this.ctx;
    if (!ctx || this.settings.muted || !this.allow(`cue-${name}`, 1, name === 'click' ? 60 : 300)) return;
    const t = ctx.currentTime + 0.005;
    const o = this.out(0.5, 0);
    if (!o) return;
    switch (name) {
      case 'click':
        this.tone(o, t, 0.05, 'triangle', 1300, 1100, 0.12, 0.002);
        break;
      case 'error':
        this.tone(o, t, 0.12, 'square', 190, 170, 0.07, 0.004, 900);
        this.tone(o, t + 0.13, 0.16, 'square', 160, 140, 0.07, 0.004, 900);
        break;
      case 'notice':
        this.tone(o, t, 0.6, 'triangle', 880, 880, 0.12, 0.004);
        this.tone(o, t, 0.8, 'sine', 1320, 1320, 0.06, 0.004);
        break;
      case 'trained':
        this.tone(o, t, 0.25, 'triangle', 660, 660, 0.1, 0.004);
        this.tone(o, t + 0.09, 0.35, 'triangle', 990, 990, 0.1, 0.004);
        break;
      case 'complete':
        [523, 659, 784].forEach((f, i) => this.tone(o, t + i * 0.11, 0.9, 'triangle', f, f, 0.14, 0.004));
        this.tone(o, t + 0.33, 1.4, 'sine', 1047, 1047, 0.08, 0.01);
        break;
      case 'age': {
        // a fanfare: brass-like swells rising to a held chord
        const brass = (f: number, at: number, dur: number) => {
          this.tone(o, at, dur, 'sawtooth', f, f, 0.12, 0.06, 1800);
          this.tone(o, at, dur, 'sawtooth', f * 1.003, f * 1.003, 0.08, 0.06, 1400);
        };
        brass(392, t, 0.22);
        brass(392, t + 0.25, 0.18);
        brass(523, t + 0.45, 0.35);
        brass(659, t + 0.82, 0.35);
        [523, 659, 784, 1047].forEach((f) => brass(f, t + 1.2, 1.8));
        this.hiss(o, t + 1.2, 1.5, 'highpass', 6000, 4000, 0.5, 0.05, 0.02);
        break;
      }
    }
  }

  // ── ambience ────────────────────────────────────────────────────────────

  private startAmbience(): void {
    const ctx = this.ctx;
    if (!ctx || !this.noise || !this.master) return;
    const bed = ctx.createGain();
    bed.gain.value = 0.5;
    bed.connect(this.master);
    // wind: low noise whose colour and strength drift on a slow wave
    const w = ctx.createBufferSource();
    w.buffer = this.noise;
    w.loop = true;
    w.playbackRate.value = 0.5;
    const wf = ctx.createBiquadFilter();
    wf.type = 'lowpass';
    wf.frequency.value = 380;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.06;
    const lfoAmt = ctx.createGain();
    lfoAmt.gain.value = 160;
    lfo.connect(lfoAmt).connect(wf.frequency);
    this.wind = ctx.createGain();
    this.wind.gain.value = 0.05;
    w.connect(wf).connect(this.wind).connect(bed);
    // the sea: a band of noise swelling and falling like surf
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.playbackRate.value = 0.7;
    const sf = ctx.createBiquadFilter();
    sf.type = 'bandpass';
    sf.frequency.value = 520;
    sf.Q.value = 0.6;
    const swell = ctx.createGain();
    swell.gain.value = 0.5;
    const surf = ctx.createOscillator();
    surf.frequency.value = 0.11;
    const surfAmt = ctx.createGain();
    surfAmt.gain.value = 0.45;
    surf.connect(surfAmt).connect(swell.gain);
    this.waves = ctx.createGain();
    this.waves.gain.value = 0;
    s.connect(sf).connect(swell).connect(this.waves).connect(bed);
    w.start();
    s.start(0, 0.7);
    lfo.start();
    surf.start();
  }

  /** How much of the view is water (0..1) and how close in the camera is (zoom). */
  ambience(water: number, zoom: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.waves || !this.wind) return;
    const t = ctx.currentTime;
    const near = Math.max(0.3, Math.min(1.2, zoom));
    this.waves.gain.setTargetAtTime(0.16 * Math.min(1, water * 1.6) * near, t, 1.2);
    this.wind.gain.setTargetAtTime(0.035 + 0.04 / near, t, 2);
    // a bird now and then over land, when close in
    if (t > this.nextBird) {
      this.nextBird = t + 3 + this.rand() * 7;
      if (water < 0.7 && zoom > 0.7 && !this.settings.muted) this.bird((this.rand() - 0.5) * 1.4);
    }
  }

  private bird(pan: number): void {
    const ctx = this.ctx;
    const o = this.out(0.25, pan, this.master);
    if (!ctx || !o) return;
    const t = ctx.currentTime;
    const base = 2600 + this.rand() * 1800;
    const n = 2 + Math.floor(this.rand() * 4);
    for (let i = 0; i < n; i++) this.tone(o, t + i * 0.11, 0.08, 'sine', base * (1 + this.rand() * 0.2), base * 0.8, 0.08, 0.01);
  }

  // ── music ───────────────────────────────────────────────────────────────

  /** The player's age: the music changes style at the next bar. */
  setAge(age: number): void {
    if (age === this.age) return;
    this.age = age;
    this.rand = rng(1000 + age * 17);
  }

  private scheduleMusic(): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus || this.age < 0 || this.settings.music <= 0 || this.settings.muted) return;
    const style = STYLES[Math.max(0, Math.min(STYLES.length - 1, this.age))] as Style;
    const beat = 60 / style.tempo;
    const barLen = beat * 4;
    if (this.nextBar < ctx.currentTime) this.nextBar = ctx.currentTime + 0.1;
    while (this.nextBar < ctx.currentTime + 0.4) {
      // phrases of 16 bars, then 4 bars of rest so it never wears
      const inPhrase = this.bar % 20;
      if (inPhrase < 16) this.playBar(style, this.nextBar, beat, inPhrase);
      this.nextBar += barLen;
      this.bar++;
    }
  }

  private playBar(style: Style, t: number, beat: number, n: number): void {
    const bus = this.musicBus;
    if (!bus) return;
    const deg = style.chords[n % style.chords.length] ?? 0;
    const sc = style.scale;
    const note = (d: number, oct = 0): number => {
      const len = sc.length;
      const i = ((d % len) + len) % len;
      return style.root + (sc[i] ?? 0) + 12 * (oct + Math.floor(d / len));
    };
    const chord = [note(deg, -1), note(deg + 2, -1), note(deg + 4, -1)];
    // the pad holds the chord for the bar
    const pad = (m: number) => {
      const f = midi(m);
      switch (style.pad) {
        case 'drone':
          this.tone(bus, t, beat * 4.2, 'sawtooth', f / 2, f / 2, 0.05, beat, 500);
          break;
        case 'organ':
          this.tone(bus, t, beat * 4.1, 'triangle', f, f, 0.06, 0.08);
          this.tone(bus, t, beat * 4.1, 'sine', f * 2, f * 2, 0.03, 0.08);
          break;
        case 'strings':
          this.tone(bus, t, beat * 4.3, 'sawtooth', f, f * 1.002, 0.035, beat * 0.8, 1200);
          break;
        case 'synthpad':
          this.tone(bus, t, beat * 4.3, 'sawtooth', f, f, 0.03, beat, 900);
          this.tone(bus, t, beat * 4.3, 'square', f * 0.5, f * 0.5, 0.02, beat, 600);
          break;
      }
    };
    if (style.pad === 'drone') pad(chord[0] as number);
    else chord.forEach(pad);
    // the lead: a little melody over the chord, stepwise with leaps now and then
    let d = deg + 7;
    for (let b = 0; b < 8; b++) {
      if (this.rand() < (style.lead === 'synth' ? 0.15 : 0.4)) continue;
      const r = this.rand();
      d += r < 0.35 ? 1 : r < 0.7 ? -1 : r < 0.85 ? 2 : -2;
      if (b % 4 === 0) d = deg + 7 + (this.rand() < 0.5 ? 0 : 2);
      this.lead(style, midi(note(d)), t + b * beat * 0.5, beat * (style.lead === 'flute' ? 0.9 : 0.6));
    }
    if (style.drum) {
      for (let b = 0; b < 4; b++) {
        if (b === 0 || (b === 2 && this.rand() < 0.7)) this.drum(t + b * beat, b === 0 ? 1 : 0.6, style.lead === 'synth');
      }
    }
  }

  private lead(style: Style, f: number, t: number, dur: number): void {
    const bus = this.musicBus;
    if (!bus) return;
    switch (style.lead) {
      case 'pluck':
        this.tone(bus, t, dur * 1.2, 'triangle', f, f, 0.09, 0.004);
        break;
      case 'lyre':
        this.tone(bus, t, dur * 1.6, 'triangle', f, f, 0.08, 0.003);
        this.tone(bus, t, dur * 0.8, 'sine', f * 2, f * 2, 0.03, 0.003);
        break;
      case 'flute':
        this.tone(bus, t, dur, 'sine', f, f * 1.004, 0.07, 0.06);
        break;
      case 'harpsichord':
        this.tone(bus, t, dur, 'sawtooth', f, f, 0.04, 0.002, 3200);
        this.tone(bus, t, dur * 0.7, 'square', f * 2, f * 2, 0.015, 0.002, 2400);
        break;
      case 'piano':
        this.tone(bus, t, dur * 2.2, 'triangle', f, f, 0.08, 0.003);
        this.tone(bus, t, dur * 1.2, 'sine', f * 2, f * 2, 0.025, 0.003);
        break;
      case 'synth':
        this.tone(bus, t, dur * 0.8, 'square', f, f, 0.035, 0.005, 1800);
        break;
    }
  }

  private drum(t: number, v: number, electronic: boolean): void {
    const bus = this.musicBus;
    if (!bus) return;
    if (electronic) {
      this.tone(bus, t, 0.3, 'sine', 120, 45, 0.18 * v, 0.002);
      this.hiss(bus, t, 0.05, 'highpass', 7000, 5000, 0.7, 0.03 * v, 0.001);
    } else {
      this.tone(bus, t, 0.35, 'sine', 95, 60, 0.16 * v, 0.004);
      this.hiss(bus, t, 0.12, 'lowpass', 900, 300, 0.8, 0.08 * v, 0.003);
    }
  }
}

/** Which sound an attack makes, by the attacker, whether it shoots, and its age. */
export function attackSound(kind: string, ranged: boolean, age: number): string {
  // air defence: flak guns crack, missiles go up with a rush
  if (kind === 'samSite') return 'launch';
  if (kind === 'antiAir') return age >= 7 ? 'launch' : 'flak';
  if (kind === 'building') return age >= 3 ? 'cannon' : 'bow';
  if (kind === 'siege') return age >= 3 ? 'cannon' : 'stone';
  if (kind === 'battleship' || kind === 'warship') return age >= 3 ? 'cannon' : 'bow';
  if (kind === 'submarine') return 'blast';
  if (kind === 'bomber') return 'blast';
  if (kind === 'fighter' || kind === 'helicopter') return 'mg';
  if (kind === 'cavalry' && age >= 5) return 'cannon';
  if (ranged) {
    if (age >= 5) return 'mg';
    if (age >= 4) return 'rifle';
    if (age >= 3) return 'musket';
    return kind === 'light' ? 'sling' : 'bow';
  }
  if (age >= 4 && (kind === 'light' || kind === 'heavy')) return 'rifle';
  return kind === 'citizen' ? 'thud' : 'steel';
}
