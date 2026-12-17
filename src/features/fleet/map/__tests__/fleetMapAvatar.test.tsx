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

// Guards and face room: morphed `<AgentAvatar>`
// faces in cells wearing the five map statuses, the 48px head (`MAP_FACE_HEAD_PX`) sizing room/bridge/reach,
// reduced-motion face crossfade without room, `paintAt` routing, and Tab/Escape focus transfer between square and card.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { createFakeHubClient } from '../../../../hub/testing/index.ts';
import type { AgentRow } from '../../../../hub/types.ts';
import { remoteEvalFact } from '../../../../platform/fleet/fleetModel.ts';
import { AGENT_HEAD } from '../../../../platform/fleet/agentAvatarModel.ts';
import { FleetMap } from '../FleetMap.tsx';
import { MAP_FACE_HEAD_PX, fitMapSquares, mapFaceHeadOf } from '../../../../platform/fleet/fleetMapModel.ts';
import { faceAreaOf, lensOf, lensOffset, lensOffsetY } from '../fleetMapPhysics.ts';

import { PlatformQueryProvider, type HubClient } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const motionPrefs = vi.hoisted(() => ({ reduce: false }));
vi.mock('framer-motion', async (orig) => ({ ...(await orig<typeof import('framer-motion')>()), useReducedMotion: () => motionPrefs.reduce }));

type PaintAnswer = { id: string; on: 'paint' | 'near' } | null | undefined;
const paint = vi.hoisted(() => ({ answer: null as null | ((x: number, y: number) => PaintAnswer) }));
vi.mock('../useFleetMapPhysics.ts', async (orig) => {
  const real = await orig<typeof import('../useFleetMapPhysics.ts')>();
  return {
    ...real,
    useFleetMapPhysics: (input: Parameters<typeof real.useFleetMapPhysics>[0]) => {
      const handle = real.useFleetMapPhysics(input);
      const [own] = React.useState(() => ({
        paintAt: (x: number, y: number) => (paint.answer ? paint.answer(x, y) : handle.paintAt(x, y)),
      }));
      return own;
    },
  };
});

const row = (agent: string, over: Partial<AgentRow> = {}): AgentRow => ({
  agent,
  target: 'cloud_run',
  env: 'prod',
  where: 'proj / us-central1',
  state: 'serving',
  state_kind: 'serving',
  you_can: ['view', 'chat'],
  stage: 'Prod',
  ...over,
});

const ROWS: AgentRow[] = [
  row('healthy_agent'),
  row('failed_agent', { state: 'failed', state_kind: 'failed' }),
  row('shadow_agent', { state: 'unlisted', state_kind: 'unlisted', env: undefined }),
];

const EVALS = {
  healthy_agent: remoteEvalFact({ remoteEvalPassRate: 0.95, remoteEval: { dataset: 'smoke', cases: 10 } }),
};

const draw = async () => {
  const base = createFakeHubClient({ transport: 'http' });
  testHubClient = { ...base, listAgents: async () => ({ schema: 'agents-list/v1', rows: ROWS }) };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <ThemeProvider>
      <PlatformQueryProvider client={testHubClient} queryClient={qc}>
        <MemoryRouter initialEntries={['/fleet']}>
          <FleetMap evals={EVALS} />
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
  await waitFor(() => expect(document.querySelectorAll('#acc-home-fleet-body [data-agent-id]')).toHaveLength(ROWS.length));
};

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  testHubClient = undefined;
  motionPrefs.reduce = false;
  paint.answer = null;
});

const sqEl = (id: string) => document.querySelector<HTMLButtonElement>(`#acc-home-fleet-body [data-agent-id="${id}"]`)!;

describe('AdkFleetMap faces, room and keyboard transfer', () => {
  it('morphs hovered squares into AgentAvatar faces wearing the five statuses (`[map face status]`), never in the hover card', async () => {
    await draw();
    const faceOf = (id: string) => {
      act(() => {
        fireEvent.pointerOver(sqEl(id).querySelector('[data-fleet-mark]')!);
      });
      const wrap = sqEl(id).querySelector<HTMLElement>('[data-fleet-face]')!;
      return { status: wrap.getAttribute('data-map-face-status'), face: wrap.querySelector<SVGElement>('[data-agent-avatar]')! };
    };
    const healthy = faceOf('healthy_agent');
    expect(['going-well', 'needs-eval']).toContain(healthy.status);
    expect(healthy.face.getAttribute('data-agent-avatar')).toBe('ready');
    // Only going well greets: happy eyes and the orbiting dots.
    expect(healthy.face.hasAttribute('data-greeting')).toBe(healthy.status === 'going-well');
    expect(document.querySelectorAll('[data-fleet-hovercard] [data-agent-avatar]')).toHaveLength(0);

    const failed = faceOf('failed_agent');
    expect(failed.status).toBe('critical');
    expect(failed.face.getAttribute('data-agent-avatar')).toBe('error');

    const shadow = faceOf('shadow_agent');
    expect(shadow.status).toBe('shadow');
    expect(shadow.face.getAttribute('data-agent-avatar')).toBe('stopped');
  });

  it('draws the 48px face over a small fleet\'s 20px squares (`[map face size]`), past its Auto 30px', async () => {
    await draw();
    const sq = fitMapSquares(ROWS.length, 1144);
    expect(sq.size).toBe(20);
    expect(mapFaceHeadOf(sq.size)).toBe(30);
    expect(MAP_FACE_HEAD_PX).toBe(48);
    const faceWidth = () => parseFloat(sqEl('healthy_agent').querySelector<HTMLElement>('[data-fleet-face]')!.style.width);
    act(() => {
      fireEvent.pointerOver(sqEl('healthy_agent').querySelector('[data-fleet-mark]')!);
    });
    expect(faceWidth()).toBeCloseTo((48 * 48) / AGENT_HEAD.width, 1);
  });

  it('sizes the face, room, bridge and reach from the 48px head and omits room/reach under reduced motion', async () => {
    await draw();
    act(() => {
      fireEvent.pointerOver(sqEl('healthy_agent').querySelector('[data-fleet-mark]')!);
    });
    const head = 48;
    const box = (head * 48) / AGENT_HEAD.width;
    const halo = (2 * box) / 48;
    const headH = (head * AGENT_HEAD.height) / AGENT_HEAD.width;
    // Three agents: the fit's 20px squares, 5px apart.
    const sq = fitMapSquares(ROWS.length, 1144);
    const geom = { size: sq.size, gap: sq.gap, head, headH, clear: Math.max(sq.gap, halo), dpr: 1 };
    const lens = lensOf(geom);
    const area = faceAreaOf(lens, geom);
    const pitch = sq.size + sq.gap;

    const faceWrap = sqEl('healthy_agent').querySelector<HTMLElement>('[data-fleet-face]')!;
    expect(parseFloat(faceWrap.style.width)).toBeCloseTo(box, 1);
    const room = sqEl('healthy_agent').querySelector<HTMLElement>('[data-fleet-room]')!;
    expect(parseFloat(room.style.left)).toBeCloseTo(-(area.hw - pitch / 2), 1);
    const reach = document.querySelector<HTMLElement>('[data-fleet-reach]')!;
    expect(parseFloat(reach.style.left)).toBeCloseTo(-lensOffset(lens, 1, 0), 1);
    expect(parseFloat(reach.style.top)).toBeCloseTo(-lensOffsetY(lens, 0, 1), 1);

    motionPrefs.reduce = true;
    cleanup();
    await draw();
    act(() => {
      fireEvent.pointerOver(sqEl('healthy_agent').querySelector('[data-fleet-mark]')!);
    });
    expect(document.querySelector('[data-fleet-room]')).toBeNull();
    expect(document.querySelector('[data-fleet-reach]')).toBeNull();
    expect(sqEl('healthy_agent').querySelector('[data-fleet-bridge]')).not.toBeNull();
  });

  it('routes pointer events through physics.paintAt and moves keyboard Tab/Escape between square and card', async () => {
    await draw();
    act(() => {
      fireEvent.pointerOver(sqEl('healthy_agent').querySelector('[data-fleet-mark]')!);
    });
    paint.answer = () => ({ id: 'failed_agent', on: 'paint' });
    act(() => {
      fireEvent.pointerMove(sqEl('healthy_agent'), { clientX: 50, clientY: 50 });
    });
    expect(document.querySelector('[data-fleet-hovercard]')!.getAttribute('aria-label')).toBe('failed_agent');

    // Keyboard focus + Tab into card CTA + Escape back to square.
    paint.answer = null;
    const matches = Element.prototype.matches;
    const spy = vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, sel: string) {
      return sel === ':focus-visible' ? this === document.activeElement : matches.call(this, sel);
    });
    try {
      act(() => sqEl('failed_agent').focus());
      fireEvent.keyDown(sqEl('failed_agent'), { key: 'Tab' });
      const firstCta = document.querySelector<HTMLElement>('[data-fleet-hovercard] [data-fleet-cta]')!;
      expect(document.activeElement).toBe(firstCta);
      act(() => {
        fireEvent.keyDown(window, { key: 'Escape' });
      });
      expect(document.activeElement).toBe(sqEl('failed_agent'));
      expect(document.querySelector('[data-fleet-hovercard]')).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });
});
