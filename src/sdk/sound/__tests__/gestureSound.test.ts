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

// The gesture sound engine below the kit: the move from src/ui/shared/gestureSound.ts is silent to the ear (a golden
// log of every Web Audio call), and its presets, throttle, previews, volume and cleanup hold.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ACC_GESTURE_SOUND_CRISP_CARD,
  ACC_GESTURE_SOUND_OFF,
  ACC_GESTURE_SOUND_PAPER_FLICK,
  ACC_GESTURE_SOUND_PAPER_SHEET,
} from '../../../copy/sdkSound.ts';
import {
  GESTURE_NUDGE_GAP_S,
  GESTURE_SOUND_CHOICES,
  GESTURE_SOUND_DEFAULT,
  GESTURE_SOUND_PRESETS,
  GESTURE_SOUND_RECIPES,
  gestureSoundLabel,
  isGestureSoundChoice,
  playGestureSound,
  previewGestureSound,
  primeGestureSound,
  releaseGestureSound,
  setGestureAudioContextFactory,
  subscribeGestureSoundEvents,
  type GestureAudioContext,
  type GestureSoundEvent,
} from '../index.ts';
import { runGoldenScenario } from './goldenScenario.ts';
import { createRecordingAudioContext, type RecordingAudioContext } from './recordingAudioContext.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const golden = JSON.parse(fs.readFileSync(path.join(here, 'gestureSound.golden.json'), 'utf8')) as { lines: string[] };

const use = (fake: RecordingAudioContext) => setGestureAudioContextFactory(() => fake.ctx as unknown as GestureAudioContext);
const sources = (fake: RecordingAudioContext) => fake.log.filter((line) => line.startsWith('new src')).length;
const peaks = (lines: readonly string[]) =>
  lines.filter((line) => /^g\d+\.gain lin /.test(line)).map((line) => Number(line.split(' ')[2]));

afterEach(() => setGestureAudioContextFactory(null));

describe('gesture sound engine', () => {
  it('writes the same Web Audio calls as the kit engine before the move (zero audible change)', () => {
    const lines = runGoldenScenario({
      setFactory: (factory) => setGestureAudioContextFactory(factory as (() => GestureAudioContext) | null),
      prime: (preset) => primeGestureSound(preset),
      play: (preset, phase, target) => playGestureSound(preset, phase, target),
      preview: (preset) => previewGestureSound(preset),
    });
    expect(lines.length).toBe(golden.lines.length);
    const firstDiff = lines.findIndex((line, i) => line !== golden.lines[i]);
    expect(firstDiff === -1 ? null : { at: firstDiff, got: lines[firstDiff], want: golden.lines[firstDiff] }).toBeNull();
  });

  it('the golden check catches a one-value change to any recipe', () => {
    const grain = GESTURE_SOUND_RECIPES['paper-sheet'].rest[1] as { peak: number };
    const shipped = grain.peak;
    grain.peak = shipped + 0.001;
    try {
      const lines = runGoldenScenario({
        setFactory: (factory) => setGestureAudioContextFactory(factory as (() => GestureAudioContext) | null),
        prime: (preset) => primeGestureSound(preset),
        play: (preset, phase, target) => playGestureSound(preset, phase, target),
        preview: (preset) => previewGestureSound(preset),
      });
      expect(lines).not.toEqual(golden.lines);
    } finally {
      grain.peak = shipped;
    }
  });

  it('keeps the three presets and the crisp-card default', () => {
    expect(GESTURE_SOUND_PRESETS).toEqual(['crisp-card', 'paper-sheet', 'paper-flick']);
    expect(GESTURE_SOUND_CHOICES).toEqual(['crisp-card', 'paper-sheet', 'paper-flick', 'off']);
    expect(GESTURE_SOUND_DEFAULT).toBe('crisp-card');
    expect(isGestureSoundChoice('off')).toBe(true);
    expect(isGestureSoundChoice('loud')).toBe(false);
    expect(isGestureSoundChoice(3)).toBe(false);
  });

  it('names each choice from the copy lane file, and takes other names through messages', () => {
    expect(GESTURE_SOUND_CHOICES.map((choice) => gestureSoundLabel(choice))).toEqual([
      ACC_GESTURE_SOUND_CRISP_CARD,
      ACC_GESTURE_SOUND_PAPER_SHEET,
      ACC_GESTURE_SOUND_PAPER_FLICK,
      ACC_GESTURE_SOUND_OFF,
    ]);
    const messages = { 'crisp-card': 'A', 'paper-sheet': 'B', 'paper-flick': 'C', off: 'D' };
    expect(gestureSoundLabel('paper-flick', messages)).toBe('C');
  });

  it('uses only filtered noise: no oscillator, four buffers built once per context', () => {
    const fake = createRecordingAudioContext();
    use(fake);
    for (const preset of GESTURE_SOUND_PRESETS) {
      for (const phase of ['trigger', 'nudge', 'rest'] as const) {
        fake.ctx.currentTime += 0.1;
        expect(playGestureSound(preset, phase)).toBe(true);
      }
    }
    expect(fake.oscillators()).toBe(0);
    expect(fake.log.filter((line) => line.startsWith('buf'))).toHaveLength(4);
  });

  it('keeps each preset\'s grain count per moment, with the nudge quieter than the lift', () => {
    const counts: Record<string, number[]> = {};
    for (const preset of GESTURE_SOUND_PRESETS) {
      const fake = createRecordingAudioContext();
      use(fake);
      counts[preset] = [];
      for (const phase of ['trigger', 'nudge', 'rest'] as const) {
        const before = sources(fake);
        fake.ctx.currentTime += 0.1;
        playGestureSound(preset, phase);
        counts[preset].push(sources(fake) - before);
      }
      const recipe = GESTURE_SOUND_RECIPES[preset];
      expect(Math.max(...recipe.nudge.map((grain) => grain.peak))).toBeLessThanOrEqual(0.048);
      expect(Math.max(...recipe.nudge.map((grain) => grain.peak))).toBeLessThan(0.6 * Math.max(...recipe.trigger.map((grain) => grain.peak)));
    }
    expect(counts).toEqual({ 'crisp-card': [2, 2, 3], 'paper-sheet': [2, 1, 2], 'paper-flick': [3, 2, 3] });
  });

  it('drops a nudge within 35ms of the last nudge or lift, and a landing clears the clock', () => {
    const fake = createRecordingAudioContext();
    use(fake);
    expect(GESTURE_NUDGE_GAP_S).toBe(0.035);
    expect(playGestureSound('crisp-card', 'trigger')).toBe(true);
    fake.ctx.currentTime += 0.02;
    expect(playGestureSound('crisp-card', 'nudge')).toBe(false);
    fake.ctx.currentTime += 0.02;
    expect(playGestureSound('crisp-card', 'nudge')).toBe(true);
    fake.ctx.currentTime += 0.01;
    expect(playGestureSound('crisp-card', 'rest')).toBe(true);
    fake.ctx.currentTime += 0.001;
    expect(playGestureSound('crisp-card', 'nudge')).toBe(true);
  });

  it('makes a section lower and longer than a card', () => {
    const card = createRecordingAudioContext();
    use(card);
    playGestureSound('crisp-card', 'trigger', 'card');
    const section = createRecordingAudioContext();
    use(section);
    playGestureSound('crisp-card', 'trigger', 'section');
    const highpasses = (fake: RecordingAudioContext) =>
      fake.log.filter((line) => /^f\d+\.freq set /.test(line)).map((line) => Number(line.split(' ')[2]));
    const starts = (fake: RecordingAudioContext) =>
      fake.log.filter((line) => / start @/.test(line)).map((line) => Number(line.split(' for ')[1]));
    expect(highpasses(section)[0]).toBeCloseTo(highpasses(card)[0] * 0.88, 6);
    expect(starts(section)[1]).toBeGreaterThan(starts(card)[1]);
  });

  it('plays nothing for off, with no audio, or at volume 0, and makes no context for them', () => {
    let made = 0;
    const fake = createRecordingAudioContext();
    setGestureAudioContextFactory(() => {
      made += 1;
      return fake.ctx as unknown as GestureAudioContext;
    });
    expect(playGestureSound('off', 'trigger')).toBe(false);
    expect(playGestureSound('crisp-card', 'trigger', 'card', { volume: 0 })).toBe(false);
    expect(previewGestureSound('crisp-card', { volume: 0 })).toBe(false);
    primeGestureSound('off');
    expect(made).toBe(0);
    setGestureAudioContextFactory(() => null);
    expect(playGestureSound('crisp-card', 'trigger')).toBe(false);
    expect(previewGestureSound('paper-sheet')).toBe(false);
  });

  it('scales every level by volume and clamps it to 0..1', () => {
    const full = createRecordingAudioContext();
    use(full);
    playGestureSound('paper-sheet', 'rest');
    const half = createRecordingAudioContext();
    use(half);
    playGestureSound('paper-sheet', 'rest', 'card', { volume: 0.5 });
    expect(peaks(half.log)).toEqual(peaks(full.log).map((peak) => peak * 0.5));
    const loud = createRecordingAudioContext();
    use(loud);
    playGestureSound('paper-sheet', 'rest', 'card', { volume: 4 });
    expect(peaks(loud.log)).toEqual(peaks(full.log));
  });

  it('previews a preset as lift, nudge at +110ms and rest at +230ms, ignoring the nudge clock and reporting no event', () => {
    const fake = createRecordingAudioContext();
    use(fake);
    const events: GestureSoundEvent[] = [];
    const stop = subscribeGestureSoundEvents((event) => events.push(event));
    playGestureSound('paper-flick', 'trigger');
    expect(previewGestureSound('paper-flick')).toBe(true);
    const starts = fake.log.filter((line) => / start @/.test(line)).slice(3).map((line) => Number(line.split('@')[1].split(' ')[0]));
    expect(starts).toHaveLength(8);
    expect(Math.max(...starts) - Math.min(...starts)).toBeGreaterThanOrEqual(0.23);
    expect(events.map((event) => event.phase)).toEqual(['trigger']);
    stop();
  });

  it('wakes a suspended context, leads by 5ms while it wakes, and primes silently', () => {
    const fake = createRecordingAudioContext({ state: 'suspended', currentTime: 3 });
    use(fake);
    primeGestureSound('paper-sheet');
    expect(fake.resumes()).toBe(1);
    expect(sources(fake)).toBe(0);
    const events: GestureSoundEvent[] = [];
    const stop = subscribeGestureSoundEvents((event) => events.push(event));
    playGestureSound('paper-sheet', 'trigger');
    expect(events[0]).toEqual({ phase: 'trigger', target: 'card', preset: 'paper-sheet', time: 3.005 });
    stop();
  });

  it('swallows audio errors so a drag never breaks', () => {
    const fake = createRecordingAudioContext();
    const broken = { ...fake.ctx, state: 'running', createBufferSource: () => { throw new Error('device lost'); } };
    setGestureAudioContextFactory(() => broken as unknown as GestureAudioContext);
    expect(playGestureSound('crisp-card', 'trigger')).toBe(false);
    expect(previewGestureSound('crisp-card')).toBe(false);
    expect(() => primeGestureSound('crisp-card')).not.toThrow();
  });

  it('cleans up: every node disconnects when its grain ends, unsubscribe stops events, release closes the context', () => {
    const fake = createRecordingAudioContext();
    use(fake);
    const events: GestureSoundEvent[] = [];
    const stop = subscribeGestureSoundEvents((event) => events.push(event));
    playGestureSound('crisp-card', 'trigger');
    previewGestureSound('paper-sheet');
    expect(fake.live()).toBeGreaterThan(0);
    fake.endAll();
    expect(fake.live()).toBe(0);
    stop();
    fake.ctx.currentTime += 1;
    playGestureSound('crisp-card', 'rest');
    expect(events).toHaveLength(1);
    releaseGestureSound();
    expect(fake.closes()).toBe(1);
  });
});
