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

// Guards the agent avatar: SVG skeleton, states, stages,
// eyes >= 18px, unique clip/gradient ids, live state swaps, greeting/moment semantics, and Hub activity mapping.
import React from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { AgentRow } from '../../../../hub/types.ts';
import type { FleetEvalFact } from '../../../fleet/fleetModel.ts';
import { AgentAvatar } from '../../../../features/fleet/avatar/AgentAvatar.tsx';
import {
  AGENT_AVATAR_STAGES,
  AGENT_AVATAR_STATES,
  AGENT_HEAD,
  agentActivityOf,
  agentHueOf,
} from '../../../fleet/agentAvatarModel.ts';
import { AGENT_FACE_STATUS, AGENT_FACE_STATUS_ORDER, ORBIT_DOTS } from '../../../fleet/agentFaceStatus.ts';

afterEach(cleanup);

const svgOf = (c: HTMLElement) => c.querySelector('svg.acc-av') as SVGSVGElement;

const hubRow = (over: Partial<AgentRow> & Record<string, unknown> = {}): AgentRow =>
  ({
    agent: 'billing_assistant',
    target: 'cloud_run',
    env: 'prod',
    where: 'acme / us-central1',
    state: 'deployed',
    state_kind: 'serving',
    you_can: ['view'],
    stage: 'Prod',
    ...over,
  }) as AgentRow;

const passingEval: FleetEvalFact = {
  source: 'hub',
  runs: 1,
  latest: {
    id: 'run-1',
    name: 'smoke',
    datasetId: 'ds-1',
    passRate: 1,
    passed: 10,
    total: 10,
    at: 1_700_000_000_000,
    baselineId: null,
    delta: 0,
    regressed: 0,
    improved: 0,
    revision: 'rev-1',
  },
  recent: [],
};

describe('AgentAvatar', () => {
  it('keeps the guide skeleton: the 28 x 17 stadium head at x10 y15.5 in a 48 box', () => {
    const { container } = render(<AgentAvatar name="billing_assistant" />);
    const svg = svgOf(container);
    expect(svg.getAttribute('viewBox')).toBe('0 0 48 48');
    const head = svg.querySelector('.acc-av-head')!;
    expect([head.getAttribute('x'), head.getAttribute('y'), head.getAttribute('width'), head.getAttribute('height'), head.getAttribute('rx')]).toEqual([
      '10',
      '15.5',
      '28',
      '17',
      '8.5',
    ]);
    const clip = svg.querySelector('clipPath rect')!;
    expect([clip.getAttribute('x'), clip.getAttribute('y'), clip.getAttribute('width'), clip.getAttribute('height'), clip.getAttribute('rx')]).toEqual([
      '10',
      '15.5',
      '28',
      '17',
      '8.5',
    ]);
    expect(AGENT_HEAD.ratio).toBeCloseTo(28 / 17);
    const order = [...svg.children].map((n) => n.getAttribute('class') ?? n.tagName);
    expect(order.indexOf('acc-av-hand-in acc-av-hl-in')).toBeLessThan(order.indexOf('acc-av-hd-move'));
    expect(order.indexOf('acc-av-card-in')).toBeLessThan(order.indexOf('acc-av-hd-move'));
    expect(svg.querySelectorAll('.acc-av-fx-orbit circle')).toHaveLength(2 * ORBIT_DOTS.evaluated);
  });

  it.each(AGENT_AVATAR_STATES)('puts state %s on the root, with the stage', (state) => {
    const { container } = render(<AgentAvatar name="docs_qa_bot" state={state} stage="production" />);
    const svg = svgOf(container);
    expect(svg.classList.contains(`s-${state}`)).toBe(true);
    expect(svg.classList.contains('st-production')).toBe(true);
    expect(svg.getAttribute('style')).toContain('--h: currentColor');
  });

  it.each(AGENT_AVATAR_STAGES)('carries stage %s in its class and name', (stage) => {
    const { getByRole } = render(<AgentAvatar name="gear_advisor" state="stopped" stage={stage} />);
    const svg = getByRole('img');
    expect(svg.classList.contains(`st-${stage}`)).toBe(true);
    expect(svg.getAttribute('aria-label')).toMatch(/^gear_advisor: Stopped, (Prototype|Evaluated|In production|Flywheel)$/);
  });

  it('names itself, or hides when decorative', () => {
    const { getByRole, container, rerender } = render(<AgentAvatar name="inventory_agent" state="error" stage="production" />);
    expect(getByRole('img').getAttribute('aria-label')).toBe('inventory_agent: Error, In production');
    rerender(<AgentAvatar name="inventory_agent" moving stage="evaluated" />);
    expect(getByRole('img').getAttribute('aria-label')).toBe('inventory_agent: Moving to the next stage, Evaluated');
    expect(svgOf(container).classList.contains('s-moving')).toBe(true);
    rerender(<AgentAvatar name="inventory_agent" decorative />);
    expect(svgOf(container).getAttribute('aria-hidden')).toBe('true');
    expect(svgOf(container).getAttribute('role')).toBeNull();
  });

  it('draws eyes only from 18px', () => {
    const { container: small } = render(<AgentAvatar name="a" size={17} />);
    expect(svgOf(small).querySelector('.acc-av-e-dots')).toBeNull();
    const { container: big } = render(<AgentAvatar name="a" size={18} />);
    expect(svgOf(big).querySelectorAll('.acc-av-e')).toHaveLength(4);
    expect(svgOf(big).querySelector('.acc-av-e-lid')).not.toBeNull();
  });

  it('drops hands and card in face-only mode', () => {
    const { container } = render(<AgentAvatar name="a" state="needs" hands={false} />);
    const svg = svgOf(container);
    expect(svg.classList.contains('face-only')).toBe(true);
    expect(svg.querySelector('.acc-av-hand, .acc-av-card')).toBeNull();
    expect(svg.querySelectorAll('.acc-av-e-dots circle')).toHaveLength(2);
    expect(svg.querySelector('.acc-av-q-mark')).toBeNull();
    const { container: withHands } = render(<AgentAvatar name="a" state="needs" size={36} />);
    expect(svgOf(withHands).querySelector('.acc-av-card-loop .acc-av-q-mark')).not.toBeNull();
  });

  it('gives every instance its own clip and gradient ids', () => {
    const { container } = render(
      <>
        <AgentAvatar name="a" />
        <AgentAvatar name="a" />
      </>,
    );
    const ids = [...container.querySelectorAll('clipPath, linearGradient')].map((n) => n.id);
    expect(ids).toHaveLength(10);
    expect(new Set(ids).size).toBe(10);
  });

  it('keeps one skeleton across a live state change', () => {
    const { container, rerender } = render(<AgentAvatar name="a" state="ready" />);
    const head = svgOf(container).querySelector('.acc-av-head');
    rerender(<AgentAvatar name="a" state="tool" />);
    expect(svgOf(container).querySelector('.acc-av-head')).toBe(head);
    expect(svgOf(container).classList.contains('s-tool')).toBe(true);
  });

  it('paints host ink without hue, and custom hues / errorInk / stoppedInk when given', () => {
    const plain = svgOf(render(<AgentAvatar name="billing_assistant" />).container);
    expect(plain.style.getPropertyValue('--h')).toBe('currentColor');
    const colored = svgOf(render(<AgentAvatar name="billing_assistant" hue={agentHueOf('billing_assistant')} />).container);
    expect(colored.style.getPropertyValue('--h')).toBe(agentHueOf('billing_assistant'));
    const err = svgOf(render(<AgentAvatar name="a" errorInk="var(--sys-color-warning)" state="error" decorative />).container);
    expect(err.style.getPropertyValue('--acc-av-err')).toBe('var(--sys-color-warning)');
    const stopped = svgOf(render(<AgentAvatar name="a" stoppedInk="var(--sys-color-on-surface)" state="stopped" decorative />).container);
    expect(stopped.style.getPropertyValue('--acc-av-off-fill')).toBe('var(--sys-color-on-surface)');
  });
});

describe('AgentAvatar warning and halo', () => {
  const css = readFileSync(path.resolve(__dirname, '../../../../features/fleet/avatar/agentAvatar.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

  it('draws warning as half-shut clipped eyes and halo 2 units larger behind head', () => {
    const svg = svgOf(render(<AgentAvatar name="a" state="warning" halo="var(--sys-color-surface)" />).container);
    expect(svg.classList.contains('s-warning')).toBe(true);
    expect(svg.querySelector('.acc-av-hd-loop .acc-av-e-lid[clip-path] .acc-av-e-look .acc-av-e-dots')).not.toBeNull();
    const halo = svg.querySelector('.acc-av-hd-shape rect.acc-av-halo')!;
    expect(['x', 'y', 'width', 'height', 'rx'].map((k) => halo.getAttribute(k))).toEqual(['8', '13.5', '32', '21', '10.5']);
    expect(css).not.toMatch(/acc-av-issue|has-issue/);
  });
});

describe('agentActivityOf (real Hub state)', () => {
  const NOW = Date.UTC(2026, 10, 12, 12, 0, 0);

  it('maps Hub rows through the deterministic status ladder and expressions', () => {
    const failed = agentActivityOf({ agent: 'a', rows: [hubRow({ state: 'failed', state_kind: 'failed' })] }, NOW);
    expect(failed).toMatchObject({ status: 'error', state: 'error', greets: false });

    const alerting = agentActivityOf({ agent: 'a', rows: [hubRow()], alertFiring: true }, NOW);
    expect(alerting).toMatchObject({ status: 'error', state: 'error', greets: false });

    const highErr = agentActivityOf({ agent: 'a', rows: [hubRow()], errorRate: 0.06 }, NOW);
    expect(highErr).toMatchObject({ status: 'error', state: 'error', greets: false });

    const regressed = agentActivityOf(
      {
        agent: 'a',
        rows: [hubRow()],
        evals: { ...passingEval, verdict: 'regressed', latest: { ...passingEval.latest!, passRate: 0.6, passed: 6, delta: -20, regressed: 2 } },
      },
      NOW,
    );
    expect(regressed).toMatchObject({ status: 'needs', state: 'needs', greets: false });

    const warnErr = agentActivityOf({ agent: 'a', rows: [hubRow()], errorRate: 0.025 }, NOW);
    expect(warnErr).toMatchObject({ status: 'warning', state: 'warning', greets: false });

    const warnAttn = agentActivityOf({ agent: 'a', rows: [hubRow({ attention: 'High latency' })] }, NOW);
    expect(warnAttn).toMatchObject({ status: 'warning', state: 'warning', activity: 'High latency', greets: false });

    const updating = agentActivityOf({ agent: 'a', rows: [hubRow({ state: 'updating', state_kind: 'updating', env: 'staging', stage: 'Staging' })] }, NOW);
    expect(updating).toMatchObject({ status: 'updating', state: 'ready', moving: true, greets: false });

    const stopped = agentActivityOf({ agent: 'a', rows: [hubRow({ state: 'stopped', state_kind: 'inactive' })] }, NOW);
    expect(stopped).toMatchObject({ status: 'stopped', state: 'stopped', greets: false });

    const building = agentActivityOf(
      {
        agent: 'a',
        rows: [hubRow({ target: 'local', env: undefined, state: 'ready', state_kind: 'local', stage: 'Build', updated_at: NOW - 30 * 60_000 })],
      },
      NOW,
    );
    expect(building).toMatchObject({ status: 'building', state: 'thinking', greets: true });

    const undeployed = agentActivityOf(
      {
        agent: 'a',
        rows: [hubRow({ target: 'local', env: undefined, state: 'ready', state_kind: 'local', stage: 'Build', updated_at: NOW - 48 * 3600_000 })],
      },
      NOW,
    );
    expect(undeployed).toMatchObject({ status: 'undeployed', state: 'stopped', greets: false });

    const prodNoEval = agentActivityOf({ agent: 'a', rows: [hubRow()] }, NOW);
    expect(prodNoEval).toMatchObject({ status: 'ready', state: 'ready', greets: false });

    const prodDone = agentActivityOf({ agent: 'a', rows: [hubRow()], evals: passingEval }, NOW);
    expect(prodDone).toMatchObject({ status: 'done', state: 'done', stage: 'flywheel', greets: true });

    const testingDev = agentActivityOf({ agent: 'a', rows: [hubRow({ env: 'dev', stage: 'Dev' })], evals: passingEval }, NOW);
    expect(testingDev).toMatchObject({ status: 'ready', state: 'ready', stage: 'evaluated', greets: true });
  });

  it('agrees with AGENT_FACE_STATUS specs for every status', () => {
    expect(AGENT_FACE_STATUS_ORDER.every((s) => !!AGENT_FACE_STATUS[s])).toBe(true);
  });
});
