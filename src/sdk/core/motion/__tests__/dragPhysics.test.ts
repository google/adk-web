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

// ACC's drag physics in core: the shipped numbers, gesture feedback at trigger, rest and cancel, reduced motion, frame
// rate independence and the frame driver's cleanup. The kit's `src/ui/shared/__tests__/dragPhysics.test.ts` proves the
// re-exported math kept its behavior.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GestureCue } from '../../kernel/feedback.ts';
import { ACC_DRAG_EDGE, ACC_DRAG_PHYSICS, ACC_DRAG_SNAPPY, createDragPhysics, dragLimitsFor, driveDragPhysics } from '../dragPhysics.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Drags at `speed` px/s for `ms`, one frame every `frameMs`; returns the last frame. */
function dragAt(speed: number, ms: number, frameMs: number, physics = createDragPhysics()) {
  physics.start(0, 0);
  let frame = physics.tick(0);
  for (let t = frameMs; t <= ms + 1e-9; t += frameMs) {
    physics.move((speed * t) / 1000, t);
    frame = physics.tick(t);
  }
  return { physics, frame };
}

describe('createDragPhysics (core)', () => {
  it("keeps ACC's numbers: 1.8° lean reaching 76% at 720px/s, τ 50ms, lift 1.025, 4ms substeps, 100ms frame cap, 3px and 2px edges", () => {
    expect(ACC_DRAG_PHYSICS).toEqual({ rotMax: 1.8, vScale: 720, tau: 50, lift: 1.025, stepMs: 4, maxFrameMs: 100 });
    expect(ACC_DRAG_SNAPPY).toEqual({ type: 'spring', visualDuration: 0.18, bounce: 0.08 });
    expect(ACC_DRAG_EDGE).toEqual({ lean: 3, lift: 2 });
    expect(dragLimitsFor(0)).toEqual({ rotMax: 1.8, lift: 1.025 });
    expect(dragLimitsFor(1152).rotMax).toBeCloseTo(0.298, 2);
    expect(dragAt(720, 600, 16).frame.rotate).toBeCloseTo(1.8 * Math.tanh(1), 1);
  });

  it('leans the same at 60, 120 and 240 Hz frames (golden replay of one drag)', () => {
    const leans = [1000 / 60, 1000 / 120, 1000 / 240].map((frameMs) => dragAt(500, 400, frameMs).frame.rotate);
    for (const lean of leans) expect(lean).toBeGreaterThan(0.8);
    expect(Math.max(...leans) - Math.min(...leans)).toBeLessThan(0.08);
  });

  it('a stalled frame steps at most 100ms, so a hitch never throws the lean', () => {
    const { physics } = dragAt(800, 200, 16);
    physics.release();
    const before = physics.frame().rotate;
    const after = physics.tick(5200).rotate;
    expect(Math.abs(after)).toBeLessThan(Math.abs(before));
    expect(physics.moving()).toBe(true);
  });

  it('cues trigger on start, rest on release and cancel on cancel, with the source; keyboard drags stay silent', () => {
    const cues: GestureCue[] = [];
    const physics = createDragPhysics({ feedback: { cue: (cue) => cues.push(cue), reducedMotion: () => false }, target: 'section' });
    physics.start(0, 0, 0, 'touch');
    physics.release('touch');
    physics.release('touch');
    physics.start(0, 0);
    physics.cancel();
    physics.start(0, 0, 0, 'keyboard');
    physics.release('keyboard');
    expect(cues).toEqual([
      { phase: 'trigger', target: 'section', source: 'touch' },
      { phase: 'rest', target: 'section', source: 'touch' },
      { phase: 'trigger', target: 'section', source: 'mouse' },
      { phase: 'cancel', target: 'section', source: 'mouse' },
    ]);
  });

  it('cancel springs back to rest like release', () => {
    const { physics } = dragAt(800, 200, 16);
    physics.cancel();
    let frame = physics.frame();
    for (let t = 216; t <= 800; t += 16) frame = physics.tick(t);
    expect(Math.abs(frame.rotate)).toBeLessThan(0.05);
    expect(frame.scale).toBeCloseTo(1, 3);
  });

  it('reduced motion: no lean and no lift while held, and the velocity still reads for a fling', () => {
    const physics = createDragPhysics({ feedback: { reducedMotion: () => true } });
    const { frame } = dragAt(20000, 300, 16, physics);
    expect(frame).toEqual({ rotate: 0, scale: 1 });
    expect(physics.velocity()).toBeGreaterThan(1000);
    physics.release();
    expect(physics.moving()).toBe(false);
  });
});

describe('driveDragPhysics', () => {
  it('ticks once a frame until the physics rests, and its stop cancels the pending frame', () => {
    let queued: ((now: number) => void) | null = null;
    let next = 1;
    const cancel = vi.fn();
    vi.stubGlobal('requestAnimationFrame', (fn: (now: number) => void) => {
      queued = fn;
      return next++;
    });
    vi.stubGlobal('cancelAnimationFrame', cancel);
    const physics = createDragPhysics();
    const write = vi.fn();
    physics.start(0, 0);
    const stop = driveDragPhysics(physics, write);
    let now = 0;
    const flush = () => {
      const fn = queued;
      queued = null;
      now += 16;
      fn?.(now);
    };
    flush();
    expect(write).toHaveBeenCalledTimes(1);
    expect(queued).not.toBeNull();
    stop();
    expect(cancel).toHaveBeenCalledTimes(1);

    // Released, it settles and stops asking for frames by itself.
    const rest = driveDragPhysics(physics, write);
    physics.release();
    for (let i = 0; i < 200 && queued; i++) flush();
    expect(queued).toBeNull();
    expect(physics.moving()).toBe(false);
    rest();
  });
});
