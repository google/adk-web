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

// The hover card's one anatomy and its forms: the contract fails a table and a text footer, the
// subtitle is a named part, facts are lines from one owner, the provenance builder is the one builder, and a card that
// holds per-item actions is the form (`HoverDialogFloat`), so no host writes the dialog role, the focus moves or a
// document listener.
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FleetMetric } from '../../../../hub/index.ts';
import { SDK_HOVER_ACTIONS_DEMO, SDK_HOVER_FACTS_DEMO } from '../../../../copy/sdkHover.ts';
import { fleetMetricHoverOf } from '../../../../platform/metrics/readout/MetricReadout.tsx';
import { provenanceHoverOf } from '../../../../platform/metrics/readout/provenanceHover.ts';
import { formatReadoutBasis, formatReadoutCoverage, formatReadoutPrior, formatReadoutWindow } from '../../../../platform/metrics/readout/formatReadout.ts';
import { expectHoverAnatomy } from '../../../../ui/shared/calm/__tests__/hoverAnatomy.ts';
import { resetAccHoverForTests } from '../../../../ui/shared/calm/hover.ts';
import { resetHoverQuietForTests } from '../../../../ui/tooltip/hoverQuiet.ts';
import { hoverCardPreset } from '../../../core/popups/presets.ts';
import { resetHoverForTests } from '../../../core/popups/hover.ts';
import { HoverCardActionsDemo } from '../../../gallery/demos/hoverCardActions.demo.tsx';
import { HoverCardFactsDemo } from '../../../gallery/demos/hoverCardFacts.demo.tsx';
import { hover, pointer, press } from '../../../testing/input.ts';
import { checkTreatment } from '../../../testing/treatment.ts';
import { SRC, readSource, sourcePaths } from '../../../../../test/sourceIndex.ts';
import { HoverBullets, factLinesOf } from '../HoverCard.tsx';
import { hoverCardTreatment } from '../treatment.ts';

const run = (step: () => Promise<void>) => act(step);
const q = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel);

beforeEach(() => {
  resetHoverForTests();
  resetAccHoverForTests();
  resetHoverQuietForTests();
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('the anatomy as contract facts', () => {
  it('a card with a subtitle and facts passes the contract; the subtitle is a named part of the header', async () => {
    render(<HoverCardFactsDemo />);
    await hover(q('[data-demo="facts-trigger"]')!, {}, run);
    const root = q('[data-sdk-pattern="hover-card"]')!;
    const report = checkTreatment(root, hoverCardTreatment);
    expect(report.failures.map((f) => `${f.id}: ${f.message}`)).toEqual([]);
    const subtitle = root.querySelector('[data-sdk-part="hover-card-subtitle"]')!;
    expect(subtitle.textContent).toBe(SDK_HOVER_FACTS_DEMO.subtitle);
    expect(subtitle.closest('[data-sdk-part="hover-card-title"]')).not.toBeNull();
    expect([...root.querySelectorAll('[data-hover-bullet]')].map((b) => b.textContent)).toEqual(
      SDK_HOVER_FACTS_DEMO.facts.map((f) => `${f.label}: ${f.value}`),
    );
    expect(report.results.some((r) => r.id.startsWith('hover-card/subtitle/'))).toBe(true);
    expectHoverAnatomy(root);
  });

  it('fails a label | value table in the body, and a line of text in the foot', async () => {
    render(<HoverCardFactsDemo />);
    await hover(q('[data-demo="facts-trigger"]')!, {}, run);
    const root = q('[data-sdk-pattern="hover-card"]')!;
    const body = root.querySelector('[data-sdk-part="hover-card-body"]')!;
    const ids = (r: ReturnType<typeof checkTreatment>) => r.failures.map((f) => f.message).join('\n');

    const rows = document.createElement('div');
    rows.className = 'grid grid-cols-[1fr_auto]';
    rows.textContent = 'Coverage 343';
    body.appendChild(rows);
    expect(ids(checkTreatment(root, hoverCardTreatment))).toContain('[hover card body]');
    expect(() => expectHoverAnatomy(root)).toThrow(/never a table/);
    rows.remove();

    const foot = document.createElement('div');
    foot.setAttribute('data-sdk-part', 'hover-card-foot');
    foot.setAttribute('data-hover-foot', '');
    foot.textContent = 'Streaming requests report status on stream open.';
    root.appendChild(foot);
    expect(ids(checkTreatment(root, hoverCardTreatment))).toContain('no line of text after the body');
    expect(() => expectHoverAnatomy(root)).toThrow(/no text footer/);
    foot.remove();

    const glyph = document.createElement('span');
    glyph.className = 'ui-symbols';
    glyph.textContent = 'warning';
    body.appendChild(glyph);
    expect(ids(checkTreatment(root, hoverCardTreatment))).toContain('[hover body no icons]');
    expect(() => expectHoverAnatomy(root)).toThrow(/hover body no icons/);
    glyph.remove();

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    body.appendChild(svg);
    expect(ids(checkTreatment(root, hoverCardTreatment))).toContain('[hover body no icons]');
    expect(() => expectHoverAnatomy(root)).toThrow(/hover body no icons/);
  });
});

describe('facts as lines, one owner', () => {
  it('states each named fact on one line that names itself', () => {
    const lines = factLinesOf([{ label: 'Dataset', value: 'smoke' }, { label: 'Runtime', value: 'Cloud Run' }], 'probe');
    expect(lines.map((l) => l.attr)).toEqual(['data-probe-fact', 'data-probe-fact']);
    render(<HoverBullets items={lines} />);
    expect([...document.querySelectorAll('[data-probe-fact]')].map((f) => f.textContent)).toEqual([
      'Dataset: smoke',
      'Runtime: Cloud Run',
    ]);
    expect(document.querySelectorAll('[data-probe-label]')).toHaveLength(2);
    expect(document.querySelectorAll('[data-probe-value]')).toHaveLength(2);
  });
});

describe('the provenance builder', () => {
  it('fleetMetricHoverOf is provenanceHoverOf with the basis always stated', () => {
    const metric: FleetMetric = {
      id: 'error_rate',
      label: 'Error rate',
      unit: 'ratio',
      kind: 'ratio',
      value: 0.004,
      previous_value: 0.005,
      basis: { kind: 'measured', source: 'cloud_monitoring' },
      coverage: { measured: 343, in_scope: 354 },
    } as FleetMetric;
    const built = provenanceHoverOf(
      {
        title: metric.label,
        window: formatReadoutWindow('7d'),
        basis: formatReadoutBasis(metric.basis).text,
        coverage: formatReadoutCoverage(metric.coverage),
        prior: formatReadoutPrior(0.005, metric.unit, '7d'),
      },
      'data-x',
    );
    expect(fleetMetricHoverOf(metric, '7d', 'data-x')).toEqual(built);
    const src = readSource(path.join(SRC, 'platform/metrics/readout/MetricReadout.tsx'));
    expect(src.match(/fleetMetricHoverOf[\s\S]*?\n}/)?.[0]).toContain('provenanceHoverOf(');
  });
});

describe('the form that holds per-item actions', () => {
  it('is a non-modal dialog named by its item; a key moves focus in, Tab past the end hands it back', async () => {
    render(<HoverCardActionsDemo />);
    const row = q<HTMLButtonElement>(`[data-demo="item-${SDK_HOVER_ACTIONS_DEMO[1].id}"]`)!;
    row.focus();
    await press(document, 'Enter', run);
    const card = await waitFor(() => {
      const el = q(`[data-demo-actions-card="${SDK_HOVER_ACTIONS_DEMO[1].id}"]`);
      expect(el).not.toBeNull();
      return el!;
    });
    expect(card.getAttribute('role')).toBe(hoverCardPreset.role);
    expect(card.getAttribute('aria-label')).toBe(SDK_HOVER_ACTIONS_DEMO[1].label);
    expectHoverAnatomy(card.firstElementChild as HTMLElement);
    const actions = [...card.querySelectorAll<HTMLElement>('[data-hover-action]')];
    await waitFor(() => expect(document.activeElement).toBe(actions[0]));
    actions[1].focus();
    await press(document, 'Tab', run);
    expect(q('[data-demo-actions-card]')).toBeNull();
    expect(document.activeElement).toBe(row);
  });

  it('Escape closes it with focus back on its item; a press outside closes it, a press on an item does not', async () => {
    render(
      <>
        <HoverCardActionsDemo />
        <button type="button" data-test="outside">
          x
        </button>
      </>,
    );
    const row = q<HTMLButtonElement>(`[data-demo="item-${SDK_HOVER_ACTIONS_DEMO[0].id}"]`)!;
    row.focus();
    await press(document, 'Enter', run);
    await waitFor(() => expect(q('[data-demo-actions-card]')).not.toBeNull());
    await waitFor(() => expect(q('[data-demo-actions-card]')!.contains(document.activeElement)).toBe(true));
    await press(document, 'Escape', run);
    expect(q('[data-demo-actions-card]')).toBeNull();
    expect(document.activeElement).toBe(row);

    await hover(row, {}, run);
    await waitFor(() => expect(q('[data-demo-actions-card]')).not.toBeNull());
    await pointer(row, {}, run);
    expect(q('[data-demo-actions-card]')).not.toBeNull();
    await pointer(q('[data-test="outside"]')!, {}, run);
    expect(q('[data-demo-actions-card]')).toBeNull();
  });
});

describe('guard: no host writes the hover card dialog by hand', () => {
  it('no float of a hover card takes the dialog role or an outside-press listener from its host', () => {
    const owner = 'ui/shared/calm/hoverCard.tsx';
    const offenders = sourcePaths(SRC)
      .filter((f) => /\.tsx$/.test(f) && !/__tests__|\.test\./.test(f))
      .map((f) => [path.relative(SRC, f).split(path.sep).join('/'), readSource(f)] as const)
      .filter(([file]) => file !== owner)
      // A role that makes the float a dialog (a map card's `role="group"` is another thing).
      .filter(([, code]) => /<HoverFloat\b[^>]*\brole=[^>]*dialog/.test(code))
      .map(([file]) => file);
    expect(offenders, 'a hover card that holds actions is HoverDialogFloat (src/sdk/docs/patterns-hover-card.md)').toEqual([]);
    // The two hosts that wrote it by hand before are on the form.
    for (const file of ['ui/shared/ObjectCard.tsx', 'features/fleet/tables/FleetHoverCard.tsx']) {
      const code = fs.readFileSync(path.join(SRC, file), 'utf8');
      expect(code, file).toMatch(/<HoverDialogFloat\b/);
      expect(code, file).not.toMatch(/role="dialog"|addEventListener\('pointerdown'/);
    }
  });
});
