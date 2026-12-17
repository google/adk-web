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

// Guards Home's interactive hero mascot (the face follows the hover, and a click pets it so the hands respond):
// 1. At rest its seven vector paths match `public/images/logos/adk.svg` path for path, with zero transforms and happy
//    arcs hidden.
// 2. On hover, the eyes lead toward the pointer and the stadium face follows in 2.5D parallax (shift + ≤4.2° tilt),
//    within the stadium's clear window and clear of the hands, then settles to exact identity on leave.
// 3. On click/press ("pet the little agent"), pressing squishes the crown with happy `^ ^` eyes, and releasing plays a
//    damped head nuzzle while the `[`, `<` and `>` hands flutter twice below, retargeting without a jump on repeat pats.
// 4. Reduced motion and touch hover schedule no continuous gaze transforms.
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { ADK_LOGO_SRC } from '../../core/glyphs.ts';
import { BrandMarkDrawn } from '../BrandMarkDrawn.tsx';
import { ACC_ADK_MASCOT_PATHS } from '../BrandMascot.tsx';
import {
  MASCOT_HEAD_PIVOT,
  MASCOT_PET_MS,
  createMascotState,
  gazeFromMarkPoint,
  hoverEnterMascot,
  hoverLeaveMascot,
  hoverMoveMascot,
  petMascot,
  poseOfMascot,
  pressMascot,
  stepMascotPhysics,
} from '../brandMascotMotion.ts';

const motionPref = vi.hoisted(() => ({ reduce: false }));
vi.mock('framer-motion', async (importOriginal) => ({
  ...(await importOriginal<typeof import('framer-motion')>()),
  useReducedMotion: () => motionPref.reduce,
}));

const rafCallbacks = new Map<number, FrameRequestCallback>();
let nextRafId = 1;
let rafNow = 100;

beforeEach(() => {
  rafCallbacks.clear();
  nextRafId = 1;
  rafNow = 100;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    const id = nextRafId++;
    rafCallbacks.set(id, cb);
    return id;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
    rafCallbacks.delete(id);
  });
});

afterEach(() => {
  cleanup();
  motionPref.reduce = false;
  vi.restoreAllMocks();
});

const flushFrames = (count: number, dtMs = 16) => {
  for (let i = 0; i < count; i++) {
    if (!rafCallbacks.size) break;
    rafNow += dtMs;
    const batch = [...rafCallbacks.entries()];
    rafCallbacks.clear();
    for (const [, cb] of batch) cb(rafNow);
  }
};

describe('Home hero mascot vector parity and physics', () => {
  it('renders the exact seven vector paths and brand colours of public/images/logos/adk.svg at rest', () => {
    const svgText = fs.readFileSync(path.resolve(__dirname, '../../../../public', ADK_LOGO_SRC), 'utf8');
    const assetPaths = [...svgText.matchAll(/<path[^>]*\sd="([^"]+)"[^>]*fill="(#[0-9A-Fa-f]{6})"/g)].map((m) => ({
      d: m[1],
      fill: m[2].toUpperCase(),
    }));
    expect(assetPaths).toHaveLength(7);

    const { container } = render(<BrandMarkDrawn size={112} draws={false} data-mark="" />);
    const mascot = container.querySelector('svg[data-acc-brand-mascot]')!;
    expect(mascot.getAttribute('viewBox')).toBe('0 0 32 32');
    expect(mascot.getAttribute('aria-hidden')).toBe('true');
    expect(mascot.hasAttribute('data-mascot-state')).toBe(false);

    // Every path of adk.svg is present with the exact `d` and `fill`, and headBlue sits above headGreen.
    const renderedByKey = Object.fromEntries(
      [...mascot.querySelectorAll('path[data-mascot-rest-path]')].map((p) => [
        p.getAttribute('data-mascot-rest-path'),
        { d: p.getAttribute('d'), fill: p.getAttribute('fill')?.toUpperCase() },
      ]),
    );
    expect(renderedByKey).toEqual(ACC_ADK_MASCOT_PATHS);
    const assetSet = new Set(assetPaths.map((p) => `${p.fill}:${p.d}`));
    for (const part of Object.values(ACC_ADK_MASCOT_PATHS)) {
      expect(assetSet.has(`${part.fill}:${part.d}`)).toBe(true);
    }

    // Happy `^ ^` arcs are invisible at rest, and every moving group carries an empty transform.
    expect((mascot.querySelector('[data-mascot-eyes-happy]') as HTMLElement).style.opacity).toBe('0');
    for (const sel of ['[data-mascot-head]', '[data-mascot-eyes]', '[data-mascot-blink]', '[data-mascot-hand="left"]', '[data-mascot-hand="right"]', '[data-mascot-hand="bracket"]']) {
      expect((mascot.querySelector(sel) as HTMLElement).style.transform, sel).toBe('');
    }
  });

  it('corresponds both eyes and face to the hover direction in layered 2.5D parallax, then settles cleanly on leave', () => {
    const center = gazeFromMarkPoint(MASCOT_HEAD_PIVOT.x, MASCOT_HEAD_PIVOT.y);
    expect(center).toEqual({ nx: 0, ny: 0 });

    const s = createMascotState();
    // Hover upper-right of the face.
    hoverEnterMascot(s, 28, 4);
    const early = stepMascotPhysics(s, 32);
    // Eyes lead faster than the heavier head in the first frames, and both move toward the pointer.
    expect(early.eyes.x).toBeGreaterThan(early.head.x);
    expect(early.head.x).toBeGreaterThan(0);
    expect(early.head.y).toBeLessThan(0);
    expect(early.head.rotate).toBeGreaterThan(0);

    // Hold hover for 400ms: both face and eyes settle inside safe bounds (eyes clear of inner stadium walls; tilt <= 4.2 deg).
    let held = early;
    for (let i = 0; i < 25; i++) held = stepMascotPhysics(s, 16);
    expect(held.eyes.x).toBeGreaterThan(0.8);
    expect(held.eyes.x).toBeLessThanOrEqual(1.42);
    expect(Math.abs(held.eyes.y)).toBeLessThanOrEqual(1.02);
    expect(held.head.x).toBeGreaterThan(0.65);
    expect(held.head.x).toBeLessThanOrEqual(1.14);
    expect(held.head.rotate).toBeGreaterThan(2.4);
    expect(held.head.rotate).toBeLessThanOrEqual(4.25);

    // Move to lower-left: face tilts left and eyes look down-left, while keeping clear neck space above the hands.
    hoverMoveMascot(s, 4, 24);
    for (let i = 0; i < 25; i++) held = stepMascotPhysics(s, 16);
    expect(held.head.x).toBeLessThan(-0.65);
    expect(held.head.rotate).toBeLessThan(-2.4);
    expect(held.eyes.x).toBeLessThan(-0.8);
    expect(held.eyes.y).toBeGreaterThan(0.5);
    // Chin (17.25 + head.y) never crosses into the hands' top (18.625 + bracket.y).
    expect(18.625 + held.hands.bracket.y - (17.25 + held.head.y)).toBeGreaterThan(1.0);

    // Pointer leaves: springs settle to exact identity and stop.
    hoverLeaveMascot(s);
    for (let i = 0; i < 60; i++) {
      held = stepMascotPhysics(s, 16);
      if (held.settled) break;
    }
    expect(held.settled).toBe(true);
    expect(held.head).toEqual({ x: 0, y: 0, rotate: 0, scaleX: 1, scaleY: 1 });
    expect(held.eyes).toEqual({ x: 0, y: 0, rotate: 0, scaleX: 1, scaleY: 1 });
  });

  it('responds to click like petting the agent: press squish, happy ^ ^ eyes, head nuzzle, and a two-beat hand flutter with smooth repeat-click retargeting', () => {
    const s = createMascotState();
    pressMascot(s, 20, 8);
    const pressedPose = stepMascotPhysics(s, 32);
    expect(pressedPose.happyEyes).toBe(true);
    expect(pressedPose.head.scaleX).toBeGreaterThan(1.01);
    expect(pressedPose.head.scaleY).toBeLessThan(0.98);
    expect(pressedPose.head.y).toBeGreaterThan(0);

    petMascot(s, 20, 8);
    let minHeadY = 0;
    let maxHeadRot = 0;
    let maxLeftClap = 0;
    let minRightClap = 0;
    let maxBracketLift = 0;
    const leftClapSamples: number[] = [];

    for (let ms = 0; ms < MASCOT_PET_MS + 240; ms += 16) {
      const p = stepMascotPhysics(s, 16);
      minHeadY = Math.min(minHeadY, p.head.y);
      maxHeadRot = Math.max(maxHeadRot, Math.abs(p.head.rotate));
      maxLeftClap = Math.max(maxLeftClap, p.hands.left.x);
      minRightClap = Math.min(minRightClap, p.hands.right.x);
      maxBracketLift = Math.min(maxBracketLift, p.hands.bracket.y);
      leftClapSamples.push(p.hands.left.x);
      // `<` and `>` never collide across the 4.21-unit central gap.
      expect(p.hands.left.x - p.hands.right.x).toBeLessThan(3.6);
    }

    expect(minHeadY).toBeLessThan(-0.4);
    expect(maxHeadRot).toBeGreaterThan(2.5);
    expect(maxHeadRot).toBeLessThan(8.0);
    expect(maxLeftClap).toBeGreaterThan(1.0);
    expect(minRightClap).toBeLessThan(-1.0);
    expect(maxBracketLift).toBeLessThan(-0.4);

    // Two distinct inward clap peaks on `<` (~80ms and ~240ms).
    const localPeaks = leftClapSamples.filter((v, i, a) => i > 0 && i < a.length - 1 && v > 0.45 && v > a[i - 1] && v >= a[i + 1]);
    expect(localPeaks.length).toBeGreaterThanOrEqual(2);
    expect(poseOfMascot(s).settled).toBe(true);

    // Repeat petting mid-flight keeps every channel continuous (no snap) and stays bounded across rapid clicks.
    const r = createMascotState();
    petMascot(r, 16, 10);
    for (let i = 0; i < 12; i++) stepMascotPhysics(r, 16);
    const beforeRetarget = poseOfMascot(r);
    petMascot(r, 16, 10);
    const afterRetarget = poseOfMascot(r);
    expect(Math.abs(afterRetarget.head.y - beforeRetarget.head.y)).toBeLessThan(1e-6);
    expect(Math.abs(afterRetarget.head.rotate - beforeRetarget.head.rotate)).toBeLessThan(1e-6);
    expect(Math.abs(afterRetarget.hands.left.x - beforeRetarget.hands.left.x)).toBeLessThan(1e-6);
    expect(Math.abs(afterRetarget.hands.right.x - beforeRetarget.hands.right.x)).toBeLessThan(1e-6);

    for (let click = 0; click < 8; click++) {
      petMascot(r, 16, 10);
      for (let f = 0; f < 4; f++) {
        const p = stepMascotPhysics(r, 16);
        expect(Math.abs(p.head.rotate)).toBeLessThan(11);
        expect(Math.abs(p.hands.left.x)).toBeLessThan(2.4);
      }
    }
  });

  it('wires DOM hover and click to the SVG parts, cancels an in-flight entrance clip on click, and stays silent under reduced motion', () => {
    const cancel = vi.fn();
    const spanProto = HTMLSpanElement.prototype as unknown as { animate?: unknown };
    spanProto.animate = vi.fn(() => ({ cancel }));

    const { container, unmount } = render(<BrandMarkDrawn size={112} draws data-mark="" />);
    const layer = container.querySelector<HTMLElement>('[data-mark]')!;
    vi.spyOn(layer, 'getBoundingClientRect').mockReturnValue({
      x: 100, y: 50, left: 100, top: 50, right: 212, bottom: 162, width: 112, height: 112, toJSON: () => ({}),
    });
    const svg = layer.querySelector('svg[data-acc-brand-mascot]')!;
    const head = layer.querySelector<HTMLElement>('[data-mascot-head]')!;
    const eyes = layer.querySelector<HTMLElement>('[data-mascot-eyes]')!;
    const handLeft = layer.querySelector<HTMLElement>('[data-mascot-hand="left"]')!;
    const happy = layer.querySelector<HTMLElement>('[data-mascot-eyes-happy]')!;

    // Clicking during the 800ms entrance draw cancels the clip immediately and pets the agent.
    fireEvent.pointerDown(layer, { button: 0, clientX: 190, clientY: 80, pointerType: 'mouse' });
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(svg.getAttribute('data-mascot-state')).toBe('pet');
    expect(happy.style.opacity).toBe('1');

    fireEvent.pointerUp(layer, { button: 0, clientX: 190, clientY: 80, pointerType: 'mouse' });
    flushFrames(5, 16);
    expect(handLeft.style.transform).toContain('translate(');
    expect(head.style.transform).toContain('rotate(');

    // Let the pet finish, then hover with mouse: face and eyes track, then clear on leave.
    flushFrames(60, 16);
    fireEvent.pointerEnter(layer, { clientX: 200, clientY: 70, pointerType: 'mouse' });
    flushFrames(8, 16);
    expect(svg.getAttribute('data-mascot-state')).toBe('hover');
    expect(head.style.transform).not.toBe('');
    expect(eyes.style.transform).not.toBe('');

    fireEvent.pointerLeave(layer, { pointerType: 'mouse' });
    flushFrames(60, 16);
    expect(svg.hasAttribute('data-mascot-state')).toBe(false);
    expect(head.style.transform).toBe('');
    expect(eyes.style.transform).toBe('');
    expect(rafCallbacks.size).toBe(0);
    unmount();
    delete spanProto.animate;

    // Reduced motion schedules zero frames on hover or click.
    motionPref.reduce = true;
    const reduced = render(<BrandMarkDrawn size={112} draws={false} data-mark="" />);
    const reducedLayer = reduced.container.querySelector<HTMLElement>('[data-mark]')!;
    fireEvent.pointerEnter(reducedLayer, { clientX: 180, clientY: 70, pointerType: 'mouse' });
    fireEvent.click(reducedLayer);
    expect(rafCallbacks.size).toBe(0);
    expect(reducedLayer.querySelector<HTMLElement>('[data-mascot-head]')!.style.transform).toBe('');
  });
});
