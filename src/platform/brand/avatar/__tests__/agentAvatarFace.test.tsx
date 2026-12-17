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

// Guards the agent face's meaning: orbit dot count per level earned, good-standing
// greeting and level-up refusal over issues/sleep/rollouts, face-only Needs you pulse, Updating at rest, and
// Warning half-shut lid clip without brows.
import React from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentAvatar } from '../../../../features/fleet/avatar/AgentAvatar.tsx';
import { AGENT_AVATAR_STAGES, AGENT_AVATAR_STATES, type AgentAvatarState } from '../../../fleet/agentAvatarModel.ts';
import { AGENT_FACE_STATUS, AGENT_FACE_STATUS_ORDER, ORBIT_DOTS, faceGreets } from '../../../fleet/agentFaceStatus.ts';

const svgOf = (c: HTMLElement) => c.querySelector('svg.acc-av') as SVGSVGElement;
const css = readFileSync(path.resolve(__dirname, '../../../../features/fleet/avatar/agentAvatar.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
  sel: m[1].trim().replace(/^@media[^{]*\{\s*/, ''),
  body: m[2],
}));
const ruleFor = (sel: string) => rules.find((r) => r.sel === sel);

const REFUSED: { state: AgentAvatarState; moving?: boolean; label: string }[] = [
  { state: 'error', label: 'error' },
  { state: 'needs', label: 'needs' },
  { state: 'warning', label: 'warning' },
  { state: 'stopped', label: 'stopped' },
  { state: 'ready', moving: true, label: 'moving (Updating)' },
];
const HONOURED: AgentAvatarState[] = ['ready', 'thinking', 'done'];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('the orbit: one dot per level earned', () => {
  it.each(AGENT_AVATAR_STAGES)('%s draws ORBIT_DOTS dots in the first slots, each in its own slot', (stage) => {
    const svg = svgOf(render(<AgentAvatar name="a" stage={stage} />).container);
    const n = ORBIT_DOTS[stage];
    expect(svg.dataset.orbitDots).toBe(String(n));
    const halves = [...svg.querySelectorAll('.acc-av-fx-orbit')];
    expect(halves).toHaveLength(2);
    for (const half of halves) {
      const slots = [...half.querySelectorAll('g')]
        .map((g) => g.getAttribute('class') ?? '')
        .filter((c) => /^acc-av-o\d$/.test(c));
      expect(slots).toEqual(Array.from({ length: n }, (_, k) => `acc-av-o${k}`));
    }
    expect(svg.querySelectorAll('.acc-av-fx-orbit circle')).toHaveLength(2 * n);
  });

  it('counts 1 to 4, Prototype to Flywheel', () => {
    expect(AGENT_AVATAR_STAGES.map((s) => ORBIT_DOTS[s])).toEqual([1, 2, 3, 4]);
  });

  it('keeps each slot phase aligned across stages', () => {
    const one = svgOf(render(<AgentAvatar name="a" stage="prototype" />).container);
    const four = svgOf(render(<AgentAvatar name="b" stage="flywheel" />).container);
    const delay = (svg: SVGSVGElement) => (svg.querySelector('.acc-av-o0 .acc-av-ox') as SVGGElement).style.animationDelay;
    expect(delay(one)).toBe(delay(four));
  });
});

describe('the greeting and the level-up moment: good standing only', () => {
  it('the contract agrees with the avatar: a status greets exactly when its expression may', () => {
    for (const status of AGENT_FACE_STATUS_ORDER) {
      const spec = AGENT_FACE_STATUS[status];
      expect(faceGreets(spec.face, spec.moving), status).toBe(spec.greets);
    }
  });

  it.each(REFUSED)('$label refuses a greeting and a moment: no smile, no orbit class', ({ state, moving }) => {
    const svg = svgOf(render(<AgentAvatar name="a" state={state} moving={moving} hands={false} greeting moment="levelup" momentKey={1} />).container);
    act(() => {
      vi.advanceTimersByTime(48);
    });
    expect(svg.classList.contains('g-greet')).toBe(false);
    expect(svg.dataset.greeting).toBeUndefined();
    expect([...svg.classList].filter((c) => c.startsWith('m-'))).toEqual([]);
  });

  it.each(HONOURED)('%s honours a greeting (g-greet) and plays a level-up moment', (state) => {
    const greet = svgOf(render(<AgentAvatar name="a" state={state} hands={false} greeting />).container);
    expect(greet.classList.contains('g-greet')).toBe(true);
    expect(greet.dataset.greeting).toBe('true');
    expect([...greet.classList].filter((c) => c.startsWith('m-'))).toEqual([]);
    const moment = svgOf(render(<AgentAvatar name="b" state={state} hands={false} moment="levelup" momentKey={1} />).container);
    act(() => {
      vi.advanceTimersByTime(48);
    });
    expect(moment.classList.contains('m-levelup')).toBe(true);
    expect(moment.classList.contains('g-greet')).toBe(false);
  });

  it('greets only while asked', () => {
    const { container, rerender } = render(<AgentAvatar name="a" state="ready" greeting />);
    expect(svgOf(container).classList.contains('g-greet')).toBe(true);
    rerender(<AgentAvatar name="a" state="ready" greeting={false} />);
    expect(svgOf(container).classList.contains('g-greet')).toBe(false);
  });

  it('the stylesheet swaps dots for smile, shows orbit and turns it while greeting without burst or hop', () => {
    expect(ruleFor('.acc-av.g-greet .acc-av-e-dots')?.body).toMatch(/opacity:\s*0/);
    expect(ruleFor('.acc-av.g-greet .acc-av-e-happy')?.body).toMatch(/opacity:\s*1/);
    expect(rules.some((r) => /\.g-greet/.test(r.sel) && /\.acc-av-fx-orbit/.test(r.sel) && /opacity:\s*1/.test(r.body))).toBe(true);
    expect(rules.some((r) => /:not\(\.g-greet\)/.test(r.sel) && /animation-play-state:\s*paused/.test(r.body))).toBe(true);
    expect(rules.filter((r) => /\.g-greet/.test(r.sel) && /acc-av-(fx-burst|hd-loop|shim)\b/.test(r.sel))).toEqual([]);
  });
});

describe('Needs you with no hands', () => {
  it('carries the pulse only as face-only Needs you', () => {
    for (const state of AGENT_AVATAR_STATES) {
      for (const hands of [true, false]) {
        const svg = svgOf(render(<AgentAvatar name="a" state={state} hands={hands} />).container);
        expect(!!svg.querySelector('.acc-av-pl'), `${state}, hands ${hands}`).toBe(state === 'needs' && !hands);
        cleanup();
      }
    }
    expect(svgOf(render(<AgentAvatar name="a" state="needs" moving hands={false} />).container).querySelector('.acc-av-pl')).toBeNull();
  });

  it('draws pulse behind the head in head ink with tall ovals', () => {
    const svg = svgOf(render(<AgentAvatar name="a" state="needs" hands={false} />).container);
    const pulse = svg.querySelector('.acc-av-pl')!;
    expect(['x', 'y', 'width', 'height', 'rx'].map((k) => pulse.getAttribute(k))).toEqual(['10', '15.5', '28', '17', '8.5']);
    expect(pulse.nextElementSibling?.getAttribute('class')).toBe('acc-av-head');
    expect(ruleFor('.acc-av .acc-av-pl')?.body).toMatch(/fill:\s*var\(--h\)/);
    expect(ruleFor('.acc-av.s-needs.face-only :is(.acc-av-el, .acc-av-er)')?.body).toMatch(/transform:\s*scale\(1\.1,\s*1\.8\)/);
  });
});

describe('Updating at rest', () => {
  it('shows orbit dots paused under .acc-av-rest and moving otherwise', () => {
    expect(ruleFor('.acc-av-rest .acc-av.s-moving :is(.acc-av-ox, .acc-av-oy, .acc-av-os)')?.body).toMatch(/animation-play-state:\s*paused/);
    expect(rules.some((r) => /\.s-moving/.test(r.sel) && /\.acc-av-fx-orbit/.test(r.sel) && /opacity:\s*1/.test(r.body))).toBe(true);
    expect(rules.some((r) => /\.acc-av-awake/.test(r.sel) && /\.s-moving/.test(r.sel) && /paused/.test(r.body))).toBe(false);
  });
});

describe('Warning: half-shut eyes, no brows (`[agent expressions r3c]`)', () => {
  it('draws no brow and clips dot eyes from above inside head loop', () => {
    for (const state of AGENT_AVATAR_STATES) {
      const svg = svgOf(render(<AgentAvatar name="a" state={state} hands={false} />).container);
      expect(svg.querySelector('[class*="brow"], [class*="worry"]'), state).toBeNull();
      cleanup();
    }
    expect(css).not.toMatch(/brow|worry/);
    const svg = svgOf(render(<AgentAvatar name="a" state="warning" hands={false} />).container);
    const wrap = svg.querySelector('.acc-av-hd-loop .acc-av-e-lid')!;
    expect(wrap).not.toBeNull();
    const id = wrap.getAttribute('clip-path')!.match(/^url\(#(.+)\)$/)![1];
    const edge = svg.querySelector(`clipPath[id="${id}"] rect.acc-av-lid-edge`)!;
    expect(Number(edge.getAttribute('y'))).toBeCloseTo(23.4, 6);
    const small = svgOf(render(<AgentAvatar name="a" state="warning" size={16} />).container);
    expect(small.querySelector('.acc-av-e-lid, .acc-av-lid-edge')).toBeNull();
  });
});
