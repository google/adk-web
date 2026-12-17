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

// Guards the gesture sounds: the crisp-card paper preset fires `trigger`, `nudge` and `rest` on card (`AccStatusGrid`)
// and section (`HomeGroupStack`) pointer drag-and-drop reorder.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { StatusGrid } from '../../../platform/shared/calm/StatusGrid.tsx';
import type { Status } from '../../../platform/shared/calm/StatusCard.tsx';
import { HomeGroupStack } from '../../../features/fleet/home/HomeGroupStack.tsx';
import type { HomeGroupSpec } from '../../../features/fleet/HomeGroups.tsx';
import {
  setAccGestureAudioContextFactory,
  subscribeAccGestureSoundEvents,
  type GestureSoundEvent,
} from '../gestureSound.ts';

interface RecordedBufferSource {
  buffer: AudioBuffer | null;
  rateSet: [number, number][];
  startArgs: [number, number?, number?] | null;
  stoppedAt: number | null;
  disconnected: boolean;
  onended: (() => void) | null;
}

interface RecordedFilter {
  type: BiquadFilterType;
  freqSet: [number, number][];
  freqExp: [number, number][];
  qSet: [number, number][];
  gainSet: [number, number][];
  disconnected: boolean;
}

interface RecordedGain {
  set: [number, number][];
  lin: [number, number][];
  exp: [number, number][];
  disconnected: boolean;
}

function makeFakeAudioContext(initialState: AudioContextState = 'suspended') {
  let state: AudioContextState = initialState;
  let oscillatorCount = 0;
  const bufferSources: RecordedBufferSource[] = [];
  const filters: RecordedFilter[] = [];
  const gains: RecordedGain[] = [];
  const buffers: Float32Array[] = [];
  const resume = vi.fn(async () => {
    state = 'running';
  });
  const close = vi.fn(async () => {
    state = 'closed';
  });

  const ctx = {
    get state() {
      return state;
    },
    sampleRate: 48000,
    currentTime: 1.0,
    destination: {} as AudioDestinationNode,
    resume,
    close,
    createBuffer: (_channels: number, length: number, sampleRate: number) => {
      const ch = new Float32Array(length);
      buffers.push(ch);
      return {
        length,
        sampleRate,
        duration: length / sampleRate,
        numberOfChannels: 1,
        getChannelData: () => ch,
        copyToChannel: (src: Float32Array) => {
          ch.set(src);
        },
        copyFromChannel: () => {},
      } as unknown as AudioBuffer;
    },
    createBufferSource: () => {
      const rec: RecordedBufferSource = {
        buffer: null,
        rateSet: [],
        startArgs: null,
        stoppedAt: null,
        disconnected: false,
        onended: null,
      };
      bufferSources.push(rec);
      return {
        get buffer() {
          return rec.buffer;
        },
        set buffer(b: AudioBuffer | null) {
          rec.buffer = b;
        },
        playbackRate: {
          setValueAtTime: (v: number, t: number) => rec.rateSet.push([v, t]),
        },
        connect: () => ({}),
        disconnect: () => {
          rec.disconnected = true;
        },
        start: (when = 0, offset?: number, duration?: number) => {
          rec.startArgs = [when, offset, duration];
        },
        stop: (when = 0) => {
          rec.stoppedAt = when;
        },
        get onended() {
          return rec.onended;
        },
        set onended(fn: (() => void) | null) {
          rec.onended = fn;
        },
      } as unknown as AudioBufferSourceNode;
    },
    createOscillator: () => {
      oscillatorCount += 1;
      throw new Error('Paper foley must not use synth OscillatorNode');
    },
    createBiquadFilter: () => {
      const rec: RecordedFilter = {
        type: 'lowpass',
        freqSet: [],
        freqExp: [],
        qSet: [],
        gainSet: [],
        disconnected: false,
      };
      filters.push(rec);
      return {
        get type() {
          return rec.type;
        },
        set type(t: BiquadFilterType) {
          rec.type = t;
        },
        frequency: {
          setValueAtTime: (v: number, t: number) => rec.freqSet.push([v, t]),
          exponentialRampToValueAtTime: (v: number, t: number) => rec.freqExp.push([v, t]),
        },
        Q: {
          setValueAtTime: (v: number, t: number) => rec.qSet.push([v, t]),
        },
        gain: {
          setValueAtTime: (v: number, t: number) => rec.gainSet.push([v, t]),
        },
        connect: () => ({}),
        disconnect: () => {
          rec.disconnected = true;
        },
      } as unknown as BiquadFilterNode;
    },
    createGain: () => {
      const rec: RecordedGain = { set: [], lin: [], exp: [], disconnected: false };
      gains.push(rec);
      return {
        gain: {
          setValueAtTime: (v: number, t: number) => rec.set.push([v, t]),
          linearRampToValueAtTime: (v: number, t: number) => rec.lin.push([v, t]),
          exponentialRampToValueAtTime: (v: number, t: number) => rec.exp.push([v, t]),
        },
        connect: () => ({}),
        disconnect: () => {
          rec.disconnected = true;
        },
      } as unknown as GainNode;
    },
  };

  return {
    ctx,
    getOscillatorCount: () => oscillatorCount,
    bufferSources,
    filters,
    gains,
    buffers,
    resume,
    close,
  };
}

const pointer = (type: string, init: PointerEventInit & { clientX?: number; clientY?: number; pointerId?: number } = {}) => {
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(ev, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 0, ...init });
  return ev;
};

const sampleStatuses: Status[] = [
  { id: 'k-tokens', title: 'Tokens, 7 days', value: '1.2M' },
  { id: 'k-spend', title: 'Spend, 7 days', value: '$420' },
  { id: 'k-active', title: 'Active deployments', value: '8' },
];

// The grid's owner applies the new order. A controlled owner that keeps its order
// refuses the drop, so a no-op `onReorder` hears no `rest`; this owner accepts it, as every product grid does.
const OwnedStatusGrid: React.FC = () => {
  const [ids, setIds] = React.useState(() => sampleStatuses.map((status) => status.id));
  const statuses = ids.map((id) => sampleStatuses.find((status) => status.id === id)!);
  return <StatusGrid statuses={statuses} onReorder={setIds} />;
};

const EmptyBody: React.FC = () => <div data-testid="group-body" />;
const sampleGroups: readonly HomeGroupSpec[] = [
  { id: 'fleet', label: 'Fleet map', Body: EmptyBody },
  { id: 'kpis', label: 'Key metrics', Body: EmptyBody },
];

vi.mock('../../../features/fleet/home/managerHomeContext.tsx', () => ({
  useManagerHomeData: () => ({}),
}));

const reset = () => {
  setAccGestureAudioContextFactory(null);
  document.documentElement.classList.remove('cursor-grabbing');
};

beforeEach(reset);
afterEach(() => {
  cleanup();
  reset();
});

describe('gesture sound (the crisp-card preset)', () => {
  it('fires trigger -> subtle nudge per pushed neighbor -> rest on card drag (AccStatusGrid) and section drag (HomeGroupStack)', () => {
    const fake = makeFakeAudioContext('suspended');
    setAccGestureAudioContextFactory(() => fake.ctx);
    const events: GestureSoundEvent[] = [];
    const unsub = subscribeAccGestureSoundEvents((ev) => events.push(ev));

    // Stub synchronous animation frames so slot-swap measurement runs deterministically during drag moves.
    const rafQueue: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    const flushNextFrames = (time = 16) => {
      const batch = rafQueue.splice(0, rafQueue.length);
      batch.forEach((cb) => cb(time));
    };

    render(
      <ThemeProvider>
        <MemoryRouter>
          <OwnedStatusGrid />
          <HomeGroupStack groups={sampleGroups} mountedCount={2} />
        </MemoryRouter>
      </ThemeProvider>,
    );

    // Give the 3 card items horizontal slot geometry (0..100, 110..210, 220..320).
    const grid = document.querySelector<HTMLElement>('[data-acc-status-grid]')!;
    grid.getBoundingClientRect = () => new DOMRect(0, 0, 340, 100);
    [...document.querySelectorAll<HTMLElement>('[data-acc-status-item]')].forEach((li, idx) => {
      Object.defineProperty(li, 'offsetLeft', { configurable: true, get: () => idx * 110 });
      Object.defineProperty(li, 'offsetTop', { configurable: true, get: () => 0 });
      Object.defineProperty(li, 'offsetWidth', { configurable: true, get: () => 100 });
      Object.defineProperty(li, 'offsetHeight', { configurable: true, get: () => 90 });
      li.getBoundingClientRect = () => new DOMRect(idx * 110, 0, 100, 90);
    });

    const cardGrip = document.getElementById('k-tokens-move')!;
    act(() => {
      cardGrip.dispatchEvent(pointer('pointerdown', { clientX: 20, clientY: 20 }));
      // Cross drag slop inside slot 0 -> 'trigger:card'
      window.dispatchEvent(pointer('pointermove', { clientX: 30, clientY: 20 }));
      flushNextFrames(16);
    });
    expect(events.map((e) => `${e.preset}:${e.phase}:${e.target}`)).toEqual(['crisp-card:trigger:card']);

    // Push into slot 1 -> 'nudge:card', then into slot 2 -> second 'nudge:card', then drop -> 'rest:card'.
    fake.ctx.currentTime += 0.08;
    act(() => {
      window.dispatchEvent(pointer('pointermove', { clientX: 160, clientY: 20 }));
      flushNextFrames(96);
    });
    fake.ctx.currentTime += 0.08;
    act(() => {
      window.dispatchEvent(pointer('pointermove', { clientX: 270, clientY: 20 }));
      flushNextFrames(176);
    });
    fake.ctx.currentTime += 0.08;
    act(() => {
      window.dispatchEvent(pointer('pointerup', { clientX: 270, clientY: 20 }));
    });
    expect(events.map((e) => `${e.preset}:${e.phase}:${e.target}`)).toEqual([
      'crisp-card:trigger:card',
      'crisp-card:nudge:card',
      'crisp-card:nudge:card',
      'crisp-card:rest:card',
    ]);

    // Give the 2 section items vertical slot geometry (top 0..40, 60..100).
    events.length = 0;
    const stack = document.querySelector<HTMLElement>('[data-home-group-stack]')!;
    stack.getBoundingClientRect = () => new DOMRect(0, 0, 800, 200);
    [...document.querySelectorAll<HTMLElement>('[data-home-group]')].forEach((sec, idx) => {
      Object.defineProperty(sec, 'offsetTop', { configurable: true, get: () => idx * 60 });
      Object.defineProperty(sec, 'offsetHeight', { configurable: true, get: () => 40 });
      sec.getBoundingClientRect = () => new DOMRect(0, idx * 60, 800, 40);
      const row = sec.querySelector<HTMLElement>('[data-home-group-title-row]');
      if (row) row.getBoundingClientRect = () => new DOMRect(0, idx * 60, 800, 36);
    });

    const sectionGrip = document.getElementById('fleet-move')!;
    act(() => {
      sectionGrip.dispatchEvent(pointer('pointerdown', { clientX: 30, clientY: 18 }));
      window.dispatchEvent(pointer('pointermove', { clientX: 30, clientY: 28 }));
      flushNextFrames(250);
    });
    expect(events.map((e) => `${e.preset}:${e.phase}:${e.target}`)).toEqual(['crisp-card:trigger:section']);

    fake.ctx.currentTime += 0.08;
    act(() => {
      window.dispatchEvent(pointer('pointermove', { clientX: 30, clientY: 110 }));
      flushNextFrames(330);
    });
    fake.ctx.currentTime += 0.08;
    act(() => {
      window.dispatchEvent(pointer('pointerup', { clientX: 30, clientY: 110 }));
    });
    expect(events.map((e) => `${e.preset}:${e.phase}:${e.target}`)).toEqual([
      'crisp-card:trigger:section',
      'crisp-card:nudge:section',
      'crisp-card:rest:section',
    ]);

    rafSpy.mockRestore();
    unsub();
  });
});
