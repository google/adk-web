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
 * Manager home section chart colors: the data steps through the blue family
 * (`VIZ_SERIES`), each lighter step takes the thin rule (`VIZ_SERIES_RULE`) and the full step none, a
 * percentage overlay is full ink, and no
 * status ink colors a whole chart by its topic.
 */
import React from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { VIZ_INK, VIZ_SERIES, VIZ_SERIES_RULE } from '../../../../../ui/shared/dataviz/viz.ts';
import { ManagerHomeProvider, type ManagerHomeData } from '../../managerHomeContext.tsx';
import { InventoryDeploymentsChart } from '../InventoryDeploymentsChart.tsx';
import { IssuesSeverityChart } from '../IssuesSeverityChart.tsx';

const STATUS_INK: string[] = [VIZ_INK.bad, VIZ_INK.warning, VIZ_INK.good];

let widthDescriptor: PropertyDescriptor | undefined;
beforeAll(() => {
  widthDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 1104 });
});
afterAll(() => {
  if (widthDescriptor) Object.defineProperty(HTMLElement.prototype, 'clientWidth', widthDescriptor);
  else delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
});
afterEach(cleanup);

function all(selector: string): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(selector));
}

const RING = `${VIZ_SERIES_RULE.width}px solid ${VIZ_SERIES_RULE.stroke}`;

function expectRuled(el: Element) {
  expect((el as SVGElement).style.stroke).toBe(VIZ_SERIES_RULE.stroke);
  expect(el.getAttribute('stroke-width')).toBe(String(VIZ_SERIES_RULE.width));
  expect(el.hasAttribute('data-viz-rule')).toBe(true);
}

function expectBare(el: Element) {
  expect((el as SVGElement).style.stroke).toBe('');
  expect(el.hasAttribute('stroke-width')).toBe(false);
  expect(el.hasAttribute('data-viz-rule')).toBe(false);
}

function expectNoStatusInk(svg: Element | null) {
  expect(svg).toBeTruthy();
  for (const el of Array.from(svg!.querySelectorAll<SVGElement>('*'))) {
    expect(STATUS_INK).not.toContain(el.style.fill);
    expect(STATUS_INK).not.toContain(el.style.stroke);
  }
}

describe('IssuesSeverityChart colors', () => {
  const buckets = [
    { label: 'Nov 10', critical: 2, warning: 3, security: 1, total: 6 },
    { label: 'Nov 11', critical: 1, warning: 2, security: 2, total: 5 },
    { label: 'Nov 12', critical: 3, warning: 1, security: 0, total: 4 },
    { label: 'Nov 13', critical: 2, warning: 2, security: 2, total: 6 },
  ];

  it('steps the three causes through the blue family and rules the lighter two', () => {
    render(<IssuesSeverityChart buckets={buckets} alertThreshold={5} criticalNow={2} warningNow={2} securityNow={2} />);

    const crit = all('[data-issues-series="critical"]');
    const warn = all('[data-issues-series="warning"]');
    const sec = all('[data-issues-series="security"]');
    expect(crit).toHaveLength(4);
    expect(warn).toHaveLength(4);
    expect(sec).toHaveLength(3);
    for (const el of crit) expect(el.style.fill).toBe(VIZ_SERIES[0]);
    for (const el of warn) expect(el.style.fill).toBe(VIZ_SERIES[1]);
    for (const el of sec) expect(el.style.fill).toBe(VIZ_SERIES[2]);
    for (const el of crit) expectBare(el);
    for (const el of [...warn, ...sec]) expectRuled(el);

    const swatches = all('[data-issues-swatch]');
    expect(swatches.map((s) => s.dataset.issuesSwatch)).toEqual(['critical', 'warning', 'security']);
    expect(swatches.map((s) => s.style.background)).toEqual([...VIZ_SERIES]);
    expect(swatches.map((s) => s.style.border)).toEqual(['', RING, RING]);

    const svg = document.getElementById('acc-g3-issues-chart');
    expectNoStatusInk(svg);
    expect(svg!.querySelector('[data-issues-threshold] line')).toBeTruthy();
  });
});

describe('InventoryDeploymentsChart colors', () => {
  const group = (agent: string, stage: string) => ({
    agent,
    stage,
    rows: [{ agent, target: 'cloud_run', env: stage === 'Prod' ? 'prod' : stage === 'Staging' ? 'staging' : 'dev', state: 'serving', state_kind: 'serving' }],
  });
  const data = {
    agentGroups: [
      group('alpha_bot', 'Prod'),
      group('beta_bot', 'Prod'),
      group('gamma_bot', 'Staging'),
      group('delta_bot', 'Dev'),
      group('epsilon_bot', 'Prod'),
      group('zeta_bot', 'Staging'),
    ],
    evalModel: {
      rows: [
        { agent: 'alpha_bot', status: 'passing' },
        { agent: 'gamma_bot', status: 'passing' },
      ],
      totalAgents: 6,
      coveredAgents: 2,
      hasAnyEval: true,
    },
  } as unknown as ManagerHomeData;

  it('paints Passing evals (30d) and Not covered in blue steps and the eval overlay in ink', () => {
    render(
      <ManagerHomeProvider value={data}>
        <InventoryDeploymentsChart />
      </ManagerHomeProvider>,
    );

    const covered = all('[data-inv-series="covered"]');
    const uncovered = all('[data-inv-series="uncovered"]');
    expect(covered.length).toBeGreaterThan(0);
    expect(uncovered.length).toBeGreaterThan(0);
    for (const el of covered) expect(el.style.fill).toBe(VIZ_SERIES[0]);
    for (const el of uncovered) expect(el.style.fill).toBe(VIZ_SERIES[1]);
    for (const el of covered) expectBare(el);
    for (const el of uncovered) expectRuled(el);

    const overlay = document.querySelector('[data-inv-eval-overlay]');
    expect(overlay).toBeTruthy();
    expect(overlay!.querySelector<SVGPathElement>('path')!.style.stroke).toBe(VIZ_INK.data);
    for (const dot of Array.from(overlay!.querySelectorAll<SVGCircleElement>('circle'))) {
      expect(dot.style.fill).toBe(VIZ_INK.data);
    }
    expect(overlay!.querySelector<SVGTextElement>('text')!.style.fill).toBe(VIZ_INK.data);

    const swatches = all('[data-inv-swatch]');
    expect(swatches.map((s) => s.dataset.invSwatch)).toEqual(['covered', 'uncovered', 'eval']);
    expect(swatches.map((s) => s.style.background)).toEqual([VIZ_SERIES[0], VIZ_SERIES[1], VIZ_INK.data]);
    expect(swatches.map((s) => s.style.border)).toEqual(['', RING, '']);

    const svg = document.getElementById('acc-g1-deployed-chart');
    expectNoStatusInk(svg);
    // The old grey bars are gone (VIZ_SERIES[0] is the accent itself, so only the grey inks are checked here).
    for (const el of Array.from(svg!.querySelectorAll<SVGElement>('rect, path'))) {
      expect([VIZ_INK.secondary, VIZ_INK.context]).not.toContain(el.style.fill);
    }
  });
});
