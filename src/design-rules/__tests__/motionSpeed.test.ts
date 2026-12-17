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

// Guards the motion speed alignment (`[motion speed]`: ease-out, under 300ms where possible, fast spinners).
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ACC_EASE_GLIDE,
  ACC_ENTRANCE_MS,
  ACC_FADE_S,
  ACC_RISE_S,
  ACC_SLOT,
  ACC_SPRING_MS,
  ACC_STAGGER_S,
  cardClass,
  contentItem,
  fadeItem,
  listStagger,
  slotDelay,
  springPositionAt,
  titleItem,
} from '../../ui/shared/motion.ts';
import { ADK_VIEW_EXIT } from '../../platform/core/motion.ts';
import { BAND_ENTER } from '../../platform/shared/WaveBand.tsx';
import { ADK_CONTENT_DELAY, sectionDelay } from '../../platform/shared/PageFrame.tsx';
import { SRC, UI_KIT_ROOTS, sourceFiles } from '../../../test/sourceIndex.ts';

const read = (rel: string) => fs.readFileSync(path.resolve(SRC, rel), 'utf8');

/** The code with block and line comments removed; string literals are kept. */
const stripComments = (code: string) =>
  code.replace(/("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (_m, str?: string) => str ?? '');

/**
 * Motion literals that bypass the owner (`[motion speed]`): framer's named ease-in or ease-out curves, a list step over
 * 30ms, and the old 250ms, 350ms and 600ms clocks beside the page's ease-out. Read `ACC_FADE_S`, `ACC_RISE_S`,
 * `ACC_STAGGER_S`, `fadeItem`, `listStagger`, `contentItem` or `cardClass` instead (`rules/motion.md`).
 */
const NAMED_EASE = /\bease:\s*['"](?:easeOut|easeIn|easeInOut)['"]/;
const SLOW_STEP = /\bstaggerChildren:\s*(0?\.\d+)/g;
const OLD_CLOCK = /\bduration:\s*0?\.(?:25|35|6)\b[^}\n]{0,80}ACC_EASE_GLIDE|ACC_EASE_GLIDE[^}\n]{0,80}\bduration:\s*0?\.(?:25|35|6)\b/;
const motionLiterals = (code: string): string[] => {
  const c = stripComments(code);
  const hits: string[] = [];
  if (NAMED_EASE.test(c)) hits.push('named ease');
  for (const m of c.matchAll(SLOW_STEP)) if (Number(m[1]) > ACC_STAGGER_S + 1e-9) hits.push(`staggerChildren ${m[1]}`);
  if (OLD_CLOCK.test(c)) hits.push('old clock beside ACC_EASE_GLIDE');
  return hits;
};

// Known sites outside this guard's fix, each with its reason. A file here may drop off once fixed (the test only fails
// on a file missing from this list); never add a product entrance here: move it onto the owner.
const MOTION_LITERAL_ALLOWED: Record<string, string> = {
  'src/features/action-tab/ActionTabPage.tsx': "an ambient waiting pulse that repeats forever (framer 'easeOut' on a 2.4s loop), not an entrance",
  'src/ui/shared/illustration/sceneParts.tsx': "an illustration's eye blink keyframes (framer 'easeInOut' over set times), not an entrance",
};

describe('every animation is fast', () => {
  it('settles the page entrance within 400ms on 30ms steps', () => {
    expect(ACC_ENTRANCE_MS).toBeLessThanOrEqual(400);
    expect(ACC_STAGGER_S).toBeLessThanOrEqual(0.03);
  });

  it('starts the agent page title on step 0 and its content 30ms after it (`[page stagger]`)', () => {
    const title = titleItem.visible as { transition: { opacity: { delay: number }; transform: { delay: number } } };
    expect(title.transition.opacity.delay).toBe(0);
    expect(title.transition.transform.delay).toBe(0);
    expect(ADK_CONTENT_DELAY).toBeCloseTo(0.03, 6);
  });

  it('steps the agent page sections 30, 60, 90, 120ms and caps them there, so the last settles by ACC_ENTRANCE_MS', () => {
    expect([0, 1, 2, 3].map(sectionDelay).map((s) => Math.round(s * 1000))).toEqual([30, 60, 90, 120]);
    for (const n of [4, 5, 9]) expect(Math.round(sectionDelay(n) * 1000)).toBe(120);
    const card = cardClass.visible as (delay: number) => { transition: { transform: { duration: number } } };
    const rise = card(0).transition.transform.duration;
    expect(Math.round((sectionDelay(9) + rise) * 1000)).toBe(ACC_ENTRANCE_MS);
  });

  it('fades a late block in place with no wait, naming the same keys as its start (`[page stagger]`)', () => {
    const { hidden, late, arrive } = cardClass as Record<
      string,
      { opacity: number; transform: string; transition?: { opacity: { delay: number; duration: number } } }
    >;
    expect(Object.keys(late).sort()).toEqual(Object.keys(hidden).sort());
    expect(late).toMatchObject({ opacity: 0, transform: 'translateY(0px)' });
    expect(arrive).toMatchObject({ opacity: 1, transform: 'translateY(0px)' });
    expect(arrive.transition!.opacity.delay).toBe(0);
    expect(arrive.transition!.opacity.duration).toBeLessThanOrEqual(0.2);
    const t = titleItem as Record<string, Record<string, unknown>>;
    expect(Object.keys(t.late).sort()).toEqual(Object.keys(t.hidden).sort());
  });

  it('keeps the compositor spring critically damped and settled by 320ms', () => {
    expect(ACC_SPRING_MS).toBeLessThanOrEqual(320);
    expect(springPositionAt(150)).toBeGreaterThanOrEqual(0.85);
    expect(springPositionAt(ACC_SPRING_MS)).toBeGreaterThanOrEqual(0.995);
    for (let ms = 0; ms <= ACC_SPRING_MS; ms += 10) expect(springPositionAt(ms)).toBeLessThanOrEqual(1);
  });

  it('fades a leaving view out in 120ms or less, on the ease-out', () => {
    expect(ADK_VIEW_EXIT.transition.duration).toBeLessThanOrEqual(0.12);
    expect(ADK_VIEW_EXIT.transition.ease).toBe(ACC_EASE_GLIDE);
  });

  it('exports the fade and rise clocks at 200ms and 260ms, and the content slot block on them', () => {
    expect(ACC_FADE_S).toBe(0.2);
    expect(ACC_RISE_S).toBe(0.26);
    const shown = contentItem.visible as { transition: { opacity: { duration: number; delay: number }; transform: { duration: number; delay: number } } };
    expect(shown.transition.opacity).toMatchObject({ duration: ACC_FADE_S, delay: slotDelay(ACC_SLOT.content) });
    expect(shown.transition.transform).toMatchObject({ duration: ACC_RISE_S, delay: slotDelay(ACC_SLOT.content) });
    expect(contentItem.hidden).toMatchObject({ opacity: 0, transform: 'translateY(8px)', filter: 'blur(2px)' });
  });

  // The wave band's fill takes the owner's fade on the content beat so fill and content arrive together.
  it('fades the wave band fill on the page fade, on the content beat', () => {
    const shown = BAND_ENTER.visible as { opacity: number; transition: { duration: number; delay: number; ease: unknown } };
    expect(shown.transition).toEqual({ duration: ACC_FADE_S, ease: ACC_EASE_GLIDE, delay: slotDelay(ACC_SLOT.content) });
    expect(BAND_ENTER.hidden).toEqual({ opacity: 0 });
  });

  it("steps a list's rows 30ms apart on the fade clock, with no delay of their own", () => {
    const step = listStagger.visible as { transition: { staggerChildren: number } };
    expect(step.transition.staggerChildren).toBe(ACC_STAGGER_S);
    const fade = fadeItem.visible as { transition: Record<string, unknown> };
    expect(fade.transition).toEqual({ duration: ACC_FADE_S, ease: ACC_EASE_GLIDE });
  });

  it('builds the starter prompts from the owner: no framer y, no named ease, no own clock', () => {
    const code = stripComments(read('ui/shared/StarterPrompts.tsx'));
    expect(code).toMatch(/import \{[^}]*\bfadeItem\b[^}]*\} from '\.\/motion\.ts'/);
    expect(code).toMatch(/\blistStagger\b/);
    expect(code).not.toMatch(/\by:\s*\d/);
    expect(code).not.toMatch(/\bduration:/);
    expect(motionLiterals(code)).toEqual([]);
  });

  it('finds the motion literal patterns it scans for', () => {
    expect(motionLiterals("transition: { duration: 0.2, ease: 'easeOut' }")).toEqual(['named ease']);
    expect(motionLiterals('transition: { staggerChildren: 0.07 }')).toEqual(['staggerChildren 0.07']);
    expect(motionLiterals('transition: { staggerChildren: 0.03 }')).toEqual([]);
    expect(motionLiterals('{ duration: 0.35, ease: ACC_EASE_GLIDE }')).toEqual(['old clock beside ACC_EASE_GLIDE']);
    expect(motionLiterals('{ duration: 0.2, ease: ACC_EASE_GLIDE }')).toEqual([]);
    expect(motionLiterals("// once was ease: 'easeOut'\nconst x = 1;")).toEqual([]);
  });

  it('keeps product motion on the owner: no named ease curve, slow list step or old clock outside the known sites', () => {
    const files = sourceFiles(UI_KIT_ROOTS).filter((f) => !f.path.includes('/sdk/gallery/'));
    expect(files.length).toBeGreaterThan(500);
    const found = files
      .filter((f) => f.path !== 'src/ui/shared/motion.ts' && motionLiterals(f.text).length > 0)
      .map((f) => `${f.path}: ${motionLiterals(f.text).join(', ')}`);
    const unknown = found.filter((line) => !(line.slice(0, line.indexOf(':')) in MOTION_LITERAL_ALLOWED));
    expect(unknown).toEqual([]);
    for (const reason of Object.values(MOTION_LITERAL_ALLOWED)) expect(reason.length).toBeGreaterThanOrEqual(20);
  });

  it('uses no ease-in curve in the shared motion language', () => {
    expect(read('ui/shared/motion.ts')).not.toContain('[0.3, 0, 0.8, 0.15]');
  });
});
