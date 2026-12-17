// Copyright 2026 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

/**
 * The gesture sound engine: close-miked procedural paper foley for a drag, with no oscillator.
 * Three presets (`crisp-card`, the default, `paper-sheet`, `paper-flick`) each answer three moments: `trigger` when a
 * drag lifts, a whisper `nudge` when it pushes a neighbor into a new slot, and `rest` when it lands.
 *
 * The engine never reads a preference: every call names its preset, so the kit's stored choice (today
 * `src/ui/shared/gestureSound.ts`, later the platform preference store) stays above it. `createGestureFeedback`
 * (`gestureFeedback.ts`) turns it into the kernel's `Feedback.cue`.
 *
 * How a sound is made: four seeded noise buffers are built once per `AudioContext` (`snap`, an 18ms edge transient;
 * `cardstock`, `sheet` and `flick`, 180ms grain beds). A preset is a table of grains per moment; each grain plays a
 * slice of one buffer through highpass, a swept bandpass and an optional presence peak, under a short gain envelope.
 * A section sounds a little lower and longer than a card. Every value here is the shipped one (moved from the kit
 * with a golden test, `__tests__/gestureSound.golden.json`), so the move is silent to the ear.
 */
import { SDK_GESTURE_SOUND_LABELS } from '../../copy/sdkSound.ts';

export const GESTURE_SOUND_PRESETS = ['crisp-card', 'paper-sheet', 'paper-flick'] as const;
export type GestureSoundPreset = (typeof GESTURE_SOUND_PRESETS)[number];

/** The presets plus `off`: what a person picks. */
export const GESTURE_SOUND_CHOICES = ['crisp-card', 'paper-sheet', 'paper-flick', 'off'] as const;
export type GestureSoundChoice = (typeof GESTURE_SOUND_CHOICES)[number];

export const GESTURE_SOUND_DEFAULT: GestureSoundPreset = 'crisp-card';

export type GestureSoundPhase = 'trigger' | 'nudge' | 'rest';
export type GestureSoundTarget = 'card' | 'section';

/** One sound the engine scheduled, for tests and live probes. */
export interface GestureSoundEvent {
  phase: GestureSoundPhase;
  target: GestureSoundTarget;
  preset: GestureSoundPreset;
  /** Audio clock time the sound starts at. */
  time: number;
}

/** The slice of `AudioContext` the engine uses, so a test can hand it a recording fake. */
export type GestureAudioContext = Pick<
  AudioContext,
  | 'state'
  | 'sampleRate'
  | 'currentTime'
  | 'destination'
  | 'resume'
  | 'close'
  | 'createBuffer'
  | 'createBufferSource'
  | 'createOscillator'
  | 'createBiquadFilter'
  | 'createGain'
>;
export type GestureAudioContextFactory = () => GestureAudioContext | null;

/** Per-call settings. `volume` scales every grain's level (0 to 1, default 1); 0 plays nothing. */
export interface GestureSoundPlayOptions {
  volume?: number;
}

// ── Choices and labels ──────────────────────────────────────────────────────────────────────────────────────

export const isGestureSoundChoice = (raw: unknown): raw is GestureSoundChoice =>
  typeof raw === 'string' && (GESTURE_SOUND_CHOICES as readonly string[]).includes(raw);

/** The name of a choice, from `messages` (defaults in `src/copy/sdkSound.ts`). */
export function gestureSoundLabel(
  choice: GestureSoundChoice,
  messages: Record<GestureSoundChoice, string> = SDK_GESTURE_SOUND_LABELS,
): string {
  return messages[choice];
}

// ── Shared context ──────────────────────────────────────────────────────────────────────────────────────────

const browserContext: GestureAudioContextFactory = () => {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (typeof Ctor !== 'function') return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
};

/** A nudge closer than this to the last nudge or trigger is dropped, so a fast drag never chatters. */
export const GESTURE_NUDGE_GAP_S = 0.035;
/** How far ahead of the audio clock a sound starts: 1ms, or 5ms while the context wakes from `suspended`. */
const LEAD_S = 0.001;
const WAKING_LEAD_S = 0.005;
/** The preview's three beats: lift at once, nudge at +110ms, rest at +230ms. */
const PREVIEW_BEATS: readonly (readonly [GestureSoundPhase, number])[] = [
  ['trigger', 0],
  ['nudge', 0.11],
  ['rest', 0.23],
];

// Engine state is module-wide on purpose: one audio context and one nudge clock for the whole page, shared by every
// drag surface, as the kit engine had it.
let makeContext: GestureAudioContextFactory = browserContext;
let context: GestureAudioContext | null = null;
let turn = 0;
let lastNudge: number | null = null;
const banks = new WeakMap<object, PaperBank>();
const listeners = new Set<(event: GestureSoundEvent) => void>();

function contextNow(): GestureAudioContext | null {
  context ??= makeContext();
  return context;
}

/** Closes the shared context and clears the variation and nudge clock. The next sound makes a fresh context. */
export function releaseGestureSound(): void {
  if (context) {
    try {
      void context.close();
    } catch {
      /* already closed */
    }
    context = null;
  }
  turn = 0;
  lastNudge = null;
}

/** Test seam: swaps the `AudioContext` maker (null restores the browser's) and releases the current context. */
export function setGestureAudioContextFactory(factory: GestureAudioContextFactory | null): void {
  releaseGestureSound();
  makeContext = factory ?? browserContext;
}

/** Hears every sound `playGestureSound` schedules (previews excluded). Returns the unsubscribe. */
export function subscribeGestureSoundEvents(listener: (event: GestureSoundEvent) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// ── Paper buffers ───────────────────────────────────────────────────────────────────────────────────────────

type Grain = 'snap' | 'cardstock' | 'sheet' | 'flick';
type PaperBank = Record<Grain, AudioBuffer>;

/** mulberry32: a small seeded generator, so every buffer is the same on every page load. */
function seeded(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** White noise with first-order pre-emphasis (each draw minus `k` times the previous draw): brighter as `k` nears 1. */
function brightNoise(random: () => number, k: number): () => number {
  let previous = 0;
  return () => {
    const white = random() * 2 - 1;
    const out = white - k * previous;
    previous = white;
    return out;
  };
}

/** The 18ms edge snap: a three-sample buckle, then bright noise under a fast and a slower decay. */
function snapSamples(rate: number): Float32Array {
  const data = new Float32Array(Math.max(32, Math.round(rate * 0.018)));
  const noise = brightNoise(seeded(0x51a9c0de), 0.84);
  const buckle = [0, 0.95, -0.78, 0.36];
  for (let i = 0; i < data.length; i++) {
    const t = i / rate;
    const crisp = noise();
    const fast = Math.exp(-t / 0.00095);
    const body = Math.exp(-t / 0.0032);
    data[i] = (buckle[i] ?? 0) + crisp * (0.72 * fast + 0.28 * body);
  }
  return data;
}

/** Stiff cardstock: noise gated in 0.46ms cells (stick and slip), plus one sharp impulse pair per 0.52ms. */
function cardstockSamples(rate: number, length: number): Float32Array {
  const data = new Float32Array(length);
  const random = seeded(0xca4d570c);
  const noise = brightNoise(random, 0.68);
  const cell = Math.max(8, Math.round(rate * 0.00046));
  let gate = 0.5;
  for (let i = 0; i < length; i++) {
    if (i % cell === 0) gate = 0.2 + 0.8 * Math.pow(random(), 2.1);
    data[i] = noise() * gate * 0.62;
  }
  const spacing = Math.max(10, Math.round(rate * 0.00052));
  for (let base = 2; base + spacing < length - 2; base += spacing) {
    const at = base + Math.floor(random() * (spacing - 2));
    const sign = random() < 0.5 ? 1 : -1;
    const amp = sign * (0.45 + 0.55 * Math.pow(random(), 1.6)) * 0.75;
    data[at] += amp;
    data[at + 1] -= amp * 0.76;
  }
  return data;
}

/** Bond paper sliding on paper: noise shaped by a wandering tooth depth and a slow weave, with rare crinkles. */
function sheetSamples(rate: number, length: number): Float32Array {
  const data = new Float32Array(length);
  const random = seeded(0x5ee79a9e);
  const noise = brightNoise(random, 0.52);
  let tooth = 0.55;
  let angle = 0;
  for (let i = 0; i < length; i++) {
    const grain = noise();
    tooth = Math.max(0.18, Math.min(1, tooth + (random() - 0.5) * 0.085));
    angle += (2 * Math.PI * (185 + tooth * 90)) / rate;
    const weave = 0.68 + 0.32 * Math.sin(angle);
    const crinkle = random() > 0.985 ? (random() * 2 - 1) * 0.9 : 0;
    data[i] = grain * tooth * weave * 0.65 + crinkle;
  }
  return data;
}

/** Washi or an index tab: a quiet bright bed with a three-sample crinkle every 0.95ms. */
function flickSamples(rate: number, length: number): Float32Array {
  const data = new Float32Array(length);
  const random = seeded(0xf11c47ab);
  const noise = brightNoise(random, 0.82);
  for (let i = 0; i < length; i++) data[i] = noise() * 0.16;
  const step = Math.max(14, Math.round(rate * 0.00095));
  for (let base = 2; base + step < length - 3; base += step) {
    const at = base + Math.floor(random() * (step - 3));
    const sign = random() < 0.5 ? 1 : -1;
    const amp = sign * (0.52 + 0.48 * random());
    data[at] += amp * 0.92;
    data[at + 1] -= amp;
    data[at + 2] += amp * 0.44;
  }
  return data;
}

/** Removes DC, scales the peak to `ceiling`, and wraps the samples in a mono buffer. */
function toBuffer(ctx: GestureAudioContext, data: Float32Array, rate: number, ceiling: number): AudioBuffer {
  let mean = 0;
  for (let i = 0; i < data.length; i++) mean += data[i];
  mean /= data.length || 1;
  let peak = 0;
  for (let i = 0; i < data.length; i++) {
    data[i] -= mean;
    peak = Math.max(peak, Math.abs(data[i]));
  }
  if (peak > 0) {
    const scale = ceiling / peak;
    for (let i = 0; i < data.length; i++) data[i] *= scale;
  }
  const buffer = ctx.createBuffer(1, data.length, rate);
  if (typeof buffer.copyToChannel === 'function') buffer.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
  else buffer.getChannelData(0).set(data);
  return buffer;
}

function bankFor(ctx: GestureAudioContext): PaperBank {
  const cached = banks.get(ctx);
  if (cached) return cached;
  const rate = Math.max(16000, ctx.sampleRate || 48000);
  const length = Math.max(128, Math.round(rate * 0.18));
  const bank: PaperBank = {
    snap: toBuffer(ctx, snapSamples(rate), rate, 0.92),
    cardstock: toBuffer(ctx, cardstockSamples(rate, length), rate, 0.9),
    sheet: toBuffer(ctx, sheetSamples(rate, length), rate, 0.9),
    flick: toBuffer(ctx, flickSamples(rate, length), rate, 0.92),
  };
  banks.set(ctx, bank);
  return bank;
}

// ── Presets ─────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * One grain of a moment. Times are seconds, frequencies Hz. `at` is the delay after the moment starts; in `rest` it
 * stretches with the target (a section lands slower). `length` stretches too unless `stretch` is false (snaps never
 * stretch). `band` sweeps the bandpass from its first to its second value. `presence` is a peaking boost
 * [Hz, dB]; `swell` a second level [time, level]. Grains other than snaps start `skip` seconds into their buffer
 * past the varied offset (capped at 90ms).
 */
interface GrainRecipe {
  grain: Grain;
  at?: number;
  length: number;
  stretch?: boolean;
  rate: number;
  highpass: number;
  band: readonly [number, number];
  q: number;
  presence?: readonly [number, number];
  attack: number;
  peak: number;
  swell?: readonly [number, number];
  skip?: number;
}

type PresetRecipe = Record<GestureSoundPhase, readonly GrainRecipe[]>;

/** The shipped presets. Read them as: which buffer, when, how long, how fast, filtered where, how loud. */
export const GESTURE_SOUND_RECIPES: Readonly<Record<GestureSoundPreset, PresetRecipe>> = {
  // Stiff 300gsm Bristol: a corner snap and a brisk dry slide; lands flat in two points.
  'crisp-card': {
    trigger: [
      { grain: 'snap', length: 0.007, rate: 1.05, highpass: 1850, band: [4300, 5400], q: 1.25, attack: 0.0008, peak: 0.115 },
      { grain: 'cardstock', at: 0.001, length: 0.036, rate: 1.04, highpass: 1650, band: [2750, 6200], q: 1.2, presence: [5400, 3.5], attack: 0.0022, peak: 0.096 },
    ],
    nudge: [
      { grain: 'snap', length: 0.0045, rate: 1.08, highpass: 1900, band: [3650, 4300], q: 1.5, attack: 0.0008, peak: 0.034 },
      { grain: 'cardstock', at: 0.001, length: 0.021, rate: 1.01, highpass: 1750, band: [3100, 4450], q: 1.35, attack: 0.0025, peak: 0.042 },
    ],
    rest: [
      { grain: 'cardstock', length: 0.028, rate: 0.96, highpass: 1400, band: [5300, 2350], q: 1.15, attack: 0.0025, peak: 0.068 },
      { grain: 'snap', at: 0.009, length: 0.006, rate: 1.08, highpass: 1700, band: [4500, 3400], q: 1.35, attack: 0.0008, peak: 0.062 },
      { grain: 'snap', at: 0.017, length: 0.011, rate: 0.9, highpass: 1050, band: [2750, 1950], q: 1.05, presence: [3600, 3], attack: 0.001, peak: 0.108 },
    ],
  },
  // 90gsm cotton bond: a paper-on-paper swish and an airy settle.
  'paper-sheet': {
    trigger: [
      { grain: 'flick', length: 0.011, stretch: false, rate: 1.06, highpass: 2200, band: [4800, 6400], q: 1.5, attack: 0.0012, peak: 0.072 },
      { grain: 'sheet', length: 0.056, rate: 1.02, highpass: 1700, band: [2250, 6800], q: 1.0, presence: [5100, 4], attack: 0.0045, peak: 0.094 },
    ],
    nudge: [
      { grain: 'sheet', length: 0.029, rate: 1.0, highpass: 1800, band: [2900, 4550], q: 1.15, presence: [4200, 2.5], attack: 0.0035, peak: 0.042 },
    ],
    rest: [
      { grain: 'sheet', length: 0.064, rate: 0.95, highpass: 1450, band: [6100, 1950], q: 1.0, presence: [3900, 3.2], attack: 0.005, peak: 0.072, swell: [0.018, 0.088] },
      { grain: 'snap', at: 0.016, length: 0.009, rate: 0.98, highpass: 1550, band: [3250, 2400], q: 1.2, attack: 0.0012, peak: 0.052 },
    ],
  },
  // Washi or an index tab: a triple micro riffle and a tight dry edge tap.
  'paper-flick': {
    trigger: [
      { grain: 'snap', length: 0.0055, rate: 1.12, highpass: 2100, band: [3800, 4600], q: 1.65, attack: 0.0007, peak: 0.086 },
      { grain: 'snap', at: 0.0045, length: 0.0065, rate: 1.22, highpass: 2400, band: [5400, 6800], q: 1.7, attack: 0.0007, peak: 0.115 },
      { grain: 'flick', at: 0.009, length: 0.017, rate: 1.08, highpass: 2200, band: [4800, 7800], q: 1.4, attack: 0.0012, peak: 0.078 },
    ],
    nudge: [
      { grain: 'snap', length: 0.0042, rate: 1.16, highpass: 2250, band: [4700, 5500], q: 1.8, attack: 0.0006, peak: 0.046 },
      { grain: 'flick', at: 0.003, length: 0.012, rate: 1.04, highpass: 2100, band: [5400, 3800], q: 1.5, attack: 0.001, peak: 0.03 },
    ],
    rest: [
      { grain: 'flick', length: 0.01, rate: 1.02, highpass: 2100, band: [6800, 3900], q: 1.5, attack: 0.001, peak: 0.066 },
      { grain: 'snap', at: 0.008, length: 0.0075, rate: 1.04, highpass: 1650, band: [3450, 2650], q: 1.3, presence: [4800, 3], attack: 0.0008, peak: 0.112 },
      { grain: 'flick', at: 0.012, length: 0.016, rate: 0.94, highpass: 1600, band: [3200, 2200], q: 1.25, attack: 0.0015, peak: 0.054, skip: 0.02 },
    ],
  },
};

/** How a target colors every grain: a section is a little lower (filters x0.88) and longer (x1.12) than a card. */
const TARGET_SHAPE: Record<GestureSoundTarget, { tone: number; stretch: number }> = {
  card: { tone: 1, stretch: 1 },
  section: { tone: 0.88, stretch: 1.12 },
};

/** Small offsets that cycle per moment (about +/-2% pitch and a moving buffer offset), so no two touches match. */
const VARIATION = [0, 0.41, -0.33, 0.56, -0.47, 0.23, -0.18, 0.49] as const;

interface GrainCall {
  t0: number;
  offset: number;
  duration: number;
  rate: number;
  highpass: number;
  band: readonly [number, number];
  q: number;
  presence?: readonly [number, number];
  attack: number;
  peak: number;
  swell?: readonly [number, number];
}

/** Plays one grain: buffer slice -> highpass -> swept bandpass -> optional presence peak -> envelope -> out. */
function playGrain(ctx: GestureAudioContext, buffer: AudioBuffer, call: GrainCall): void {
  const source = ctx.createBufferSource();
  const highpass = ctx.createBiquadFilter();
  const bandpass = ctx.createBiquadFilter();
  const envelope = ctx.createGain();
  const chain: AudioNode[] = [source, highpass, bandpass, envelope];
  const { t0, duration } = call;

  source.buffer = buffer;
  source.playbackRate.setValueAtTime(call.rate, t0);
  highpass.type = 'highpass';
  highpass.frequency.setValueAtTime(call.highpass, t0);
  highpass.Q.setValueAtTime(0.7, t0);
  bandpass.type = 'bandpass';
  bandpass.frequency.setValueAtTime(call.band[0], t0);
  if (Math.abs(call.band[1] - call.band[0]) > 1) {
    bandpass.frequency.exponentialRampToValueAtTime(call.band[1], t0 + Math.max(0.004, duration * 0.9));
  }
  bandpass.Q.setValueAtTime(call.q, t0);
  source.connect(highpass);
  highpass.connect(bandpass);

  if (call.presence && call.presence[0] && call.presence[1]) {
    const peaking = ctx.createBiquadFilter();
    peaking.type = 'peaking';
    peaking.frequency.setValueAtTime(call.presence[0], t0);
    peaking.Q.setValueAtTime(1.15, t0);
    peaking.gain?.setValueAtTime(call.presence[1], t0);
    bandpass.connect(peaking);
    peaking.connect(envelope);
    chain.push(peaking);
  } else {
    bandpass.connect(envelope);
  }

  const end = t0 + duration;
  envelope.gain.setValueAtTime(0.0001, t0);
  envelope.gain.linearRampToValueAtTime(call.peak, t0 + call.attack);
  if (call.swell && call.swell[0] && call.swell[1]) envelope.gain.linearRampToValueAtTime(call.swell[1], t0 + call.swell[0]);
  envelope.gain.exponentialRampToValueAtTime(0.0001, end);
  envelope.gain.setValueAtTime(0, end + 0.002);
  envelope.connect(ctx.destination);

  // Every node lets go when the slice ends, so a long session leaves no graph behind.
  source.onended = () => {
    for (const node of chain) {
      try {
        node.disconnect();
      } catch {
        /* already disconnected */
      }
    }
  };
  source.start(t0, call.offset, duration + 0.004);
  source.stop(end + 0.004);
}

/** Schedules one moment of a preset at `t0` and advances the variation. */
function scheduleMoment(
  ctx: GestureAudioContext,
  preset: GestureSoundPreset,
  phase: GestureSoundPhase,
  target: GestureSoundTarget,
  t0: number,
  volume: number,
): void {
  const bank = bankFor(ctx);
  const v = VARIATION[turn % VARIATION.length];
  turn = (turn + 1) % VARIATION.length;
  const detune = 1 + v * 0.04;
  const offset = Math.max(0, Math.min(0.08, 0.035 + v * 0.06));
  const { tone, stretch } = TARGET_SHAPE[target];
  for (const grain of GESTURE_SOUND_RECIPES[preset][phase]) {
    const stretches = grain.stretch ?? grain.grain !== 'snap';
    const delay = grain.at === undefined ? 0 : grain.at * (phase === 'rest' ? stretch : 1);
    playGrain(ctx, bank[grain.grain], {
      t0: delay === 0 ? t0 : t0 + delay,
      offset: grain.grain === 'snap' ? 0 : grain.skip ? Math.min(0.09, offset + grain.skip) : offset,
      duration: stretches ? grain.length * stretch : grain.length,
      rate: grain.rate * detune,
      highpass: grain.highpass * tone,
      band: [grain.band[0] * tone, grain.band[1] * tone],
      q: grain.q,
      presence: grain.presence ? [grain.presence[0] * tone, grain.presence[1]] : undefined,
      attack: grain.attack,
      peak: grain.peak * volume,
      swell: grain.swell ? [grain.swell[0] * stretch, grain.swell[1] * volume] : undefined,
    });
  }
}

const levelOf = (options?: GestureSoundPlayOptions): number => Math.max(0, Math.min(1, options?.volume ?? 1));

/** Wakes a suspended context and returns the start time: the audio clock plus the lead. */
function startTime(ctx: GestureAudioContext): number {
  if (ctx.state === 'suspended') void ctx.resume();
  const lead = ctx.state === 'suspended' ? WAKING_LEAD_S : LEAD_S;
  return Math.max(0, ctx.currentTime) + lead;
}

// ── Public plays ────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Creates or wakes the shared context and builds the buffers, silently. Call it inside a user activation
 * (`pointerdown`) so the drag's first sound has no lag. Does nothing for `off`.
 */
export function primeGestureSound(choice: GestureSoundChoice): void {
  if (choice === 'off') return;
  const ctx = contextNow();
  if (!ctx) return;
  try {
    bankFor(ctx);
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    /* audio blocked: stay silent */
  }
}

/**
 * Plays one moment of a drag. Returns whether a sound was scheduled: false for `off`, no audio, volume 0, a nudge
 * within 35ms of the last nudge or trigger, or an audio error (errors never reach the drag).
 */
export function playGestureSound(
  choice: GestureSoundChoice,
  phase: GestureSoundPhase,
  target: GestureSoundTarget = 'card',
  options?: GestureSoundPlayOptions,
): boolean {
  if (choice === 'off') return false;
  const volume = levelOf(options);
  if (volume === 0) return false;
  const ctx = contextNow();
  if (!ctx) return false;
  try {
    const t0 = startTime(ctx);
    if (phase === 'nudge') {
      if (lastNudge !== null && t0 > lastNudge && t0 - lastNudge < GESTURE_NUDGE_GAP_S) return false;
      lastNudge = t0;
    } else {
      // A lift starts the nudge clock; a landing clears it.
      lastNudge = phase === 'trigger' ? t0 : null;
    }
    scheduleMoment(ctx, choice, phase, target, t0, volume);
    const event: GestureSoundEvent = { phase, target, preset: choice, time: t0 };
    listeners.forEach((listener) => listener(event));
    return true;
  } catch {
    return false;
  }
}

/**
 * Auditions a preset as a short story on the audio clock: lift, nudge at +110ms, rest at +230ms, on a card. For a
 * settings picker; it ignores the nudge clock and reports no events.
 */
export function previewGestureSound(preset: GestureSoundPreset, options?: GestureSoundPlayOptions): boolean {
  const volume = levelOf(options);
  if (volume === 0) return false;
  const ctx = contextNow();
  if (!ctx) return false;
  try {
    const t0 = startTime(ctx);
    for (const [phase, after] of PREVIEW_BEATS) scheduleMoment(ctx, preset, phase, 'card', after === 0 ? t0 : t0 + after, volume);
    return true;
  } catch {
    return false;
  }
}
