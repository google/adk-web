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

// Guards `[hover body no icons]` (`rules/hover-body-no-icons.md`) and `[hover card no redundant cta]`
// (`rules/hover-card-actions.md` rule 4):
// 1. Hover card body text (`HoverBody` / `[data-hover-body]`) renders plain text or `HoverBullets`, never `<Icon>`,
//    symbol fonts, or inline SVGs (outside the named Stage card exception `[data-lifecycle-mini-card]`).
// 2. Do not add a redundant secondary CTA in a hover card's foot when the primary CTA opens a modal or destination
//    that already holds that action (for example, unregistered `StatusCard` shows `Register agent` alone because
//    `RegisterAgentDialog` already provides `CommandRow` for `hubAddCommand`).
import path from 'node:path';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import type { AgentRow } from '../../hub/types.ts';
import { REGISTER_BUTTON } from '../../copy.ts';
import { Icon } from '../../styles/Icons.tsx';
import { agentGroupsOf, groupRowsByAgent } from '../../platform/fleet/allAgentsModel.ts';
import { hubAddPreviewCommandOrNull } from '../../platform/fleet/hubAddModel.ts';
import { StatusCell } from '../../features/fleet/tables/StatusCell.tsx';
import { FleetHoverProvider, MetricCard } from '../../features/fleet/tables/FleetHoverCard.tsx';
import { FilterHead } from '../../ui/shared/table/HeaderFilter.tsx';
import { ACC_HOVER_CARD, HOVER_BODY_ICON_SELECTOR, HoverBody, HoverHeader } from '../../ui/shared/calm/hoverCard.tsx';
import { resetAccHoverForTests } from '../../ui/shared/calm/hover.ts';
import { expectHoverAnatomy } from '../../ui/shared/calm/__tests__/hoverAnatomy.ts';
import { resetHoverQuietForTests } from '../../ui/tooltip/hoverQuiet.ts';
import { setSdkStrict } from '../../sdk/core/kernel/dev.ts';
import { resetHoverForTests } from '../../sdk/core/popups/hover.ts';
import { HoverCard } from '../../sdk/patterns/hover-card/HoverCard.tsx';
import { hoverCardTreatment } from '../../sdk/patterns/hover-card/treatment.ts';
import { hover } from '../../sdk/testing/input.ts';
import { checkTreatment } from '../../sdk/testing/treatment.ts';
import { SRC, readSource, sourcePaths } from '../../../test/sourceIndex.ts';

const run = (step: () => Promise<void>) => act(step);

// Test fixtures, not product copy.
const T = {
  errorRate: 'Error rate',
  status: 'Status',
  deployFailed: 'Deploy failed',
  latency: 'p95 latency',
  trouble: 'Trouble',
} as const;

const UNLISTED_ROW: AgentRow = {
  agent: 'store-hours-faq',
  target: 'cloud_run',
  where: 'acme-prd / us-central1',
  url: 'projects/acme-prd/locations/us-central1/services/store-hours-faq',
  state: 'unlisted',
  state_kind: 'unlisted',
  you_can: ['view'],
  stage: 'Prod',
};

const MULTI_CAUSE_ROWS: AgentRow[] = [
  {
    agent: 'catalog_qa',
    env: 'prod',
    target: 'cloud_run',
    where: 'acme-prd / us-central1',
    state: 'failed',
    state_kind: 'failed',
    attention: 'Deploy to prod failed',
    you_can: ['view'],
    stage: 'Prod',
  },
  {
    agent: 'catalog_qa',
    env: 'staging',
    target: 'cloud_run',
    where: 'acme-stg / us-central1',
    state: 'serving',
    state_kind: 'serving',
    attention: 'High latency in staging',
    you_can: ['view'],
    stage: 'Staging',
  },
];

/** Static detector: finds `<Icon` or `<svg` nested inside `<HoverBody>...</HoverBody>` blocks. */
function hoverBodyIconViolations(source: string): string[] {
  const hits: string[] = [];
  for (const m of source.matchAll(/<HoverBody\b[^>]*>([\s\S]*?)<\/HoverBody>/g)) {
    const inner = m[1] ?? '';
    if (/<Icon\b|<svg\b/.test(inner)) hits.push(inner.trim().slice(0, 80));
  }
  return hits;
}

beforeEach(() => {
  resetHoverForTests();
  resetAccHoverForTests();
  resetHoverQuietForTests();
});

afterEach(() => {
  setSdkStrict(false);
  cleanup();
  document.body.innerHTML = '';
});

describe('[hover body no icons] UI SDK hover cards forbid icons in body text', () => {
  it('enforces the rule in HoverBody (strict SDK error), hoverCardTreatment, and expectHoverAnatomy', async () => {
    // Clean HoverCard passes treatment, anatomy, and strict SDK mode.
    setSdkStrict(true);
    const { unmount } = render(
      <HoverCard
        title={T.errorRate}
        bullets={['Measured · Cloud Monitoring', '343 of 354 agents measured']}
        trigger={(props) => (
          <button type="button" {...props} data-test="clean-trigger">
            0.4%
          </button>
        )}
      />,
    );
    await hover(document.querySelector('[data-test="clean-trigger"]')!, {}, run);
    const clean = document.querySelector<HTMLElement>('[data-sdk-pattern="hover-card"]')!;
    expect(checkTreatment(clean, hoverCardTreatment).failures).toEqual([]);
    expectHoverAnatomy(clean);
    unmount();

    // Placing an Icon inside HoverBody throws under setSdkStrict(true).
    expect(() =>
      render(
        <div className={ACC_HOVER_CARD}>
          <HoverHeader title={T.status} />
          <HoverBody>
            <Icon size={16}>warning</Icon>
            <span>{T.deployFailed}</span>
          </HoverBody>
        </div>,
      ),
    ).toThrow(/\[hover body no icons\]/);
    cleanup();

    // Non-strict mode: treatment contract and expectHoverAnatomy both fail when an icon sits in body text.
    setSdkStrict(false);
    render(
      <HoverCard
        title={T.status}
        trigger={(props) => (
          <button type="button" {...props} data-test="bad-trigger">
            {T.status}
          </button>
        )}
      >
        <span>
          <Icon size={16}>warning</Icon>
          {T.deployFailed}
        </span>
      </HoverCard>,
    );
    await hover(document.querySelector('[data-test="bad-trigger"]')!, {}, run);
    const bad = document.querySelector<HTMLElement>('[data-sdk-pattern="hover-card"]')!;
    expect(checkTreatment(bad, hoverCardTreatment).failures.map((f) => f.message).join('\n')).toContain('[hover body no icons]');
    expect(() => expectHoverAnatomy(bad)).toThrow(/hover body no icons/);
  });

  it('renders StatusCard (single and multi-cause), MetricCard, and FilterCard with zero icons in body text', () => {
    const [unregistered] = agentGroupsOf(groupRowsByAgent([UNLISTED_ROW]));
    const [multi] = agentGroupsOf(groupRowsByAgent(MULTI_CAUSE_ROWS));

    // Single-cause unregistered StatusCard: plain line, zero icons in body.
    const r1 = render(
      <ThemeProvider>
        <MemoryRouter initialEntries={['/home']}>
          <FleetHoverProvider>
            <StatusCell group={unregistered} />
          </FleetHoverProvider>
        </MemoryRouter>
      </ThemeProvider>,
    );
    fireEvent.pointerEnter(document.querySelector('[data-fleet-hover="status-store-hours-faq"]')!);
    const singleCard = document.querySelector<HTMLElement>('[data-fleet-hovercard="status-store-hours-faq"]')!;
    expectHoverAnatomy(singleCard.firstElementChild as HTMLElement);
    expect(singleCard.querySelector('[data-hover-body]')?.querySelector(HOVER_BODY_ICON_SELECTOR)).toBeNull();
    expect(singleCard.querySelector('[data-hover-line]')?.textContent).toContain('Running on Cloud Run');
    r1.unmount();

    // Multi-cause StatusCard: bullets with 4px dots, zero icons in body.
    const r2 = render(
      <ThemeProvider>
        <MemoryRouter initialEntries={['/home']}>
          <FleetHoverProvider>
            <StatusCell group={multi} />
          </FleetHoverProvider>
        </MemoryRouter>
      </ThemeProvider>,
    );
    fireEvent.pointerEnter(document.querySelector('[data-fleet-hover="status-catalog_qa"]')!);
    const multiCard = document.querySelector<HTMLElement>('[data-fleet-hovercard="status-catalog_qa"]')!;
    expectHoverAnatomy(multiCard.firstElementChild as HTMLElement);
    expect(multiCard.querySelector('[data-hover-body]')?.querySelector(HOVER_BODY_ICON_SELECTOR)).toBeNull();
    expect([...multiCard.querySelectorAll('[data-hover-bullet]')].map((b) => b.textContent)).toEqual([
      'Deploy to prod failed',
      'High latency in staging',
    ]);
    r2.unmount();

    // MetricCard: plain-text trend line ("Up 4.2% vs prior 7 days"), zero icons in body.
    const r3 = render(
      <FleetHoverProvider>
        <MetricCard
          metric="latency"
          title={T.latency}
          period="Last 7 days"
          change={{ direction: 'up', tone: 'bad', amount: '4.2%', basis: 'vs prior 7 days' }}
          facts={['Fleet median: 1.6 s']}
        />
      </FleetHoverProvider>,
    );
    const metricCard = r3.container.querySelector<HTMLElement>('[data-hovercard="metric-latency"]')!;
    expectHoverAnatomy(metricCard);
    expect(metricCard.querySelector('[data-hover-body]')?.querySelector(HOVER_BODY_ICON_SELECTOR)).toBeNull();
    expect(metricCard.querySelector('[data-hovercard-change="up"]')?.textContent).toBe('Up 4.2% vs prior 7 days');
    r3.unmount();

    // FilterCard: omits FilterOption.lead icons from the hover card body while keeping menu leads intact.
    render(
      <ThemeProvider>
        <FilterHead
          id="guard-filter"
          filter={{
            id: 'trouble',
            label: T.trouble,
            options: [{ id: 'err', label: 'Tool timeout', lead: <Icon size={16}>error</Icon> }],
            picked: new Set(['err']),
            onChange: () => undefined,
          }}
        >
          <span>{T.trouble}</span>
        </FilterHead>
      </ThemeProvider>,
    );
    fireEvent.pointerEnter(document.getElementById('guard-filter')!, { pointerType: 'mouse' });
    const filterCard = document.querySelector<HTMLElement>('[data-hovercard="filter"]')!;
    expectHoverAnatomy(filterCard);
    expect(filterCard.querySelector('[data-hover-body]')?.querySelector(HOVER_BODY_ICON_SELECTOR)).toBeNull();
    expect(filterCard.querySelector('[data-filter-pick="err"]')?.textContent).toBe('Tool timeout');
  });

  it('static scan: no HoverBody call site renders <Icon> or <svg> directly inside HoverBody', () => {
    // Canary self-check proves the detector catches a violation.
    expect(hoverBodyIconViolations('<HoverBody><Icon size={16}>warning</Icon><span>Text</span></HoverBody>')).toHaveLength(1);
    expect(hoverBodyIconViolations('<HoverBody><HoverBullets items={["Text"]} /></HoverBody>')).toEqual([]);

    const offenders: string[] = [];
    for (const file of sourcePaths(SRC)) {
      if (!file.endsWith('.tsx') || /__tests__|\.test\./.test(file)) continue;
      const rel = path.relative(SRC, file).split(path.sep).join('/');
      if (rel === 'features/agent/overview/lifecycle/LifecycleMini.tsx') continue;
      const hits = hoverBodyIconViolations(readSource(file));
      if (hits.length) offenders.push(`${rel}: ${hits[0]}`);
    }
    expect(offenders, 'remove icons/SVGs from HoverBody ([hover body no icons])').toEqual([]);
  });
});

describe('[hover card no redundant cta] unregistered StatusCard omits Copy CLI command', () => {
  it('renders Register agent as the sole action and opens RegisterAgentDialog with the copyable CLI command', async () => {
    const [unregistered] = agentGroupsOf(groupRowsByAgent([UNLISTED_ROW]));
    render(
      <ThemeProvider>
        <MemoryRouter initialEntries={['/home']}>
          <FleetHoverProvider>
            <StatusCell group={unregistered} />
          </FleetHoverProvider>
        </MemoryRouter>
      </ThemeProvider>,
    );

    fireEvent.pointerEnter(document.querySelector('[data-fleet-hover="status-store-hours-faq"]')!);
    const card = document.querySelector<HTMLElement>('[data-fleet-hovercard="status-store-hours-faq"]')!;
    const actions = [...card.querySelectorAll<HTMLElement>('[data-hover-action]')];
    expect(actions).toHaveLength(1);
    expect(actions[0].textContent).toContain(REGISTER_BUTTON);
    expect(card.textContent).not.toContain('Copy CLI command');

    fireEvent.click(actions[0]);
    await waitFor(() => expect(document.getElementById('acc-fleet-register-dialog')).toBeTruthy());
    expect(document.getElementById('acc-fleet-register-hub-add')?.textContent).toContain(hubAddPreviewCommandOrNull(UNLISTED_ROW)!);
  });
});
