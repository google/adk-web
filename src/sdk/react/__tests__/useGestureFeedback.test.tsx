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

// useGestureFeedback: one stable Feedback per component that follows the person's latest pick.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, renderHook } from '@testing-library/react';
import { reducedMotionOf } from '../../core/kernel/feedback.ts';
import { setGestureAudioContextFactory, subscribeGestureSoundEvents, type GestureAudioContext, type GestureSoundEvent } from '../../sound/index.ts';
import { createRecordingAudioContext, type RecordingAudioContext } from '../../sound/__tests__/recordingAudioContext.ts';
import { useGestureFeedback, type UseGestureFeedbackOptions } from '../useGestureFeedback.ts';

let fake: RecordingAudioContext;
let events: GestureSoundEvent[];
let stop: () => void;

beforeEach(() => {
  fake = createRecordingAudioContext({ state: 'suspended' });
  setGestureAudioContextFactory(() => fake.ctx as unknown as GestureAudioContext);
  events = [];
  stop = subscribeGestureSoundEvents((event) => events.push(event));
});
afterEach(() => {
  cleanup();
  stop();
  setGestureAudioContextFactory(null);
});

describe('useGestureFeedback', () => {
  it('keeps one feedback object across renders and plays the latest pick', () => {
    const { result, rerender } = renderHook((props: UseGestureFeedbackOptions) => useGestureFeedback(props), {
      initialProps: { preset: 'crisp-card' },
    });
    const first = result.current;
    first.cue({ phase: 'trigger', target: 'card', source: 'mouse' });
    rerender({ preset: 'paper-sheet' });
    expect(result.current).toBe(first);
    fake.ctx.currentTime += 0.1;
    first.cue({ phase: 'rest', target: 'section', source: 'touch' });
    rerender({ preset: 'off' });
    fake.ctx.currentTime += 0.1;
    first.cue({ phase: 'trigger', target: 'card', source: 'mouse' });
    expect(events.map((event) => `${event.preset}:${event.phase}:${event.target}`)).toEqual([
      'crisp-card:trigger:card',
      'paper-sheet:rest:section',
    ]);
  });

  it('follows reduced motion, phases and silent sources from the latest props', () => {
    const { result, rerender } = renderHook((props: UseGestureFeedbackOptions) => useGestureFeedback(props), {
      initialProps: { preset: 'crisp-card', reducedMotion: true },
    });
    expect(reducedMotionOf(result.current)).toBe(true);
    rerender({ preset: 'crisp-card', reducedMotion: false, phases: { cancel: null }, silentSources: ['touch', 'keyboard'] });
    expect(reducedMotionOf(result.current)).toBe(false);
    result.current.cue({ phase: 'cancel', target: 'card', source: 'mouse' });
    result.current.cue({ phase: 'trigger', target: 'card', source: 'touch' });
    result.current.cue({ phase: 'trigger', target: 'card', source: 'keyboard' });
    expect(events).toEqual([]);
    // silentSources replaces the default list, so a source left off it is heard.
    result.current.cue({ phase: 'trigger', target: 'card', source: 'agent' });
    expect(events).toHaveLength(1);
  });

  it('primes the audio on a pointer press inside the drag surface', () => {
    const Surface: React.FC = () => {
      const feedback = useGestureFeedback({ preset: 'paper-flick' });
      return <div data-testid="surface" {...feedback.primeProps()}><button type="button">grip</button></div>;
    };
    const view = render(<Surface />);
    expect(fake.resumes()).toBe(0);
    fireEvent.pointerDown(view.getByRole('button'));
    expect(fake.resumes()).toBe(1);
    expect(events).toEqual([]);
  });
});
