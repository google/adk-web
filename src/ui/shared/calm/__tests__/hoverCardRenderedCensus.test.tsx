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

// The rendered hover card census: every hover card form
// is mounted and opened, then each card on the page is found by what it renders (a hover card header,
// `data-hover-header`, inside the frame), never by an import list or a marker, and held to the one anatomy: header,
// optional subtitle, body text or bullets, no table, no text footer, actions in the foot. The static census
// (`hoverCardCensus.test.ts`) finds hand-built cards in the source; this one proves what the owners draw.
import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { AnimatePresence } from 'framer-motion';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentRow, FleetMetric } from '../../../../hub/index.ts';
import { ACC_HV2_COL_SPEND } from '../../../../copy.ts';
import { SDK_HOVER_TEST as T } from '../../../../copy/sdkHover.ts';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { Icon } from '../../../../styles/Icons.tsx';
import { fleetMetricHoverOf } from '../../../../platform/metrics/readout/MetricReadout.tsx';
import { agentGroupsOf, groupRowsByAgent } from '../../../../platform/fleet/allAgentsModel.ts';
import { StatusCard } from '../../../../platform/shared/calm/StatusCard.tsx';
import { FleetHoverProvider } from '../../../../features/fleet/tables/FleetHoverCard.tsx';
import { HubMetricCell } from '../../../../features/fleet/tables/fleetTableParts.tsx';
import { StatusCell } from '../../../../features/fleet/tables/StatusCell.tsx';
import { FilterHead } from '../../table/HeaderFilter.tsx';

const GALLERY_HOVER_DEMOS = import.meta.glob<{ HoverCardActionsDemo?: React.ComponentType; HoverCardFactsDemo?: React.ComponentType }>(
  '../../../../sdk/gallery/demos/{hoverCardActions,hoverCardFacts}.demo.tsx',
  { eager: true },
);
const HoverCardActionsDemo = Object.values(GALLERY_HOVER_DEMOS).find((m) => m.HoverCardActionsDemo)?.HoverCardActionsDemo;
const HoverCardFactsDemo = Object.values(GALLERY_HOVER_DEMOS).find((m) => m.HoverCardFactsDemo)?.HoverCardFactsDemo;
import { resetHoverForTests } from '../../../../sdk/core/popups/hover.ts';
import { hover, press } from '../../../../sdk/testing/input.ts';
import { resetHoverQuietForTests } from '../../../tooltip/hoverQuiet.ts';
import { ObjectCard } from '../../ObjectCard.tsx';
import { resetAccHoverForTests } from '../hover.ts';
import { ACC_HOVER_CARD, HoverCard, useHoverCard } from '../hoverCard.tsx';
import { expectHoverAnatomy } from './hoverAnatomy.ts';

const run = (step: () => Promise<void>) => act(step);
const FRAME = ACC_HOVER_CARD.split(/\s+/);

/** Every hover card on the page, found by what it renders: a hover card header inside the hover card frame. */
function renderedCards(): HTMLElement[] {
  const cards = new Set<HTMLElement>();
  for (const header of document.querySelectorAll<HTMLElement>('[data-hover-header]')) {
    let el: HTMLElement | null = header.parentElement;
    while (el && !FRAME.every((t) => el!.classList.contains(t))) el = el.parentElement;
    if (el) cards.add(el);
  }
  return [...cards];
}

const ERROR_RATE = {
  id: 'error_rate',
  label: 'Error rate',
  unit: 'ratio',
  kind: 'ratio',
  value: 0.008,
  previous_value: 0.005,
  basis: { kind: 'measured', source: 'cloud_monitoring', label: '5xx / requests · Cloud Monitoring' },
  coverage: { measured: 343, in_scope: 354 },
} as FleetMetric;

const KitHost: React.FC = () => {
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
  const card = useHoverCard();
  return (
    <>
      <span ref={setAnchor} data-trigger="kit" onPointerEnter={(e) => card.enter(e.currentTarget)} />
      <AnimatePresence>
        {card.open && anchor && <HoverCard title={T.spend} meta={T.model} bullets={['9.7K per day', '68K this week']} anchor={anchor} onPointerEnter={card.hold} onPointerLeave={card.leave} />}
      </AnimatePresence>
    </>
  );
};

beforeEach(() => {
  resetHoverForTests();
  resetAccHoverForTests();
  resetHoverQuietForTests();
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

/** Opens one host's card, then checks every card the page shows. Returns how many it found. */
async function openAndCheck(open: () => Promise<void> | void): Promise<number> {
  await open();
  const cards = renderedCards();
  for (const card of cards) expectHoverAnatomy(card);
  return cards.length;
}

describe('the rendered hover card census', () => {
  it('finds each form’s card by what it renders, and every one keeps the anatomy', async () => {
    const found: Record<string, number> = {};

    if (HoverCardFactsDemo) {
      render(<HoverCardFactsDemo />);
      found.patternFacts = await openAndCheck(() => hover(document.querySelector('[data-demo="facts-trigger"]')!, {}, run));
      cleanup();
    }

    if (HoverCardActionsDemo) {
      render(<HoverCardActionsDemo />);
      found.actionsForm = await openAndCheck(async () => {
        (document.querySelector('[data-demo^="item-"]') as HTMLElement).focus();
        await press(document, 'Enter', run);
      });
      cleanup();
    }

    render(<KitHost />);
    found.kitCard = await openAndCheck(() => void fireEvent.pointerEnter(document.querySelector('[data-trigger="kit"]')!));
    cleanup();

    render(<StatusCard frame="cell" status={{ id: 'err', title: 'Error rate', value: '0.8%', hover: fleetMetricHoverOf(ERROR_RATE, '7d') }} />);
    found.statusCard = await openAndCheck(() => void fireEvent.pointerEnter(document.querySelector('#err [data-acc-status-hover-trigger="figure"]')!, { pointerType: 'mouse' }));
    cleanup();

    render(
      <FleetHoverProvider>
        <HubMetricCell hoverKey="cost-a" metric="cost" text="$3.38" title={ACC_HV2_COL_SPEND} medianText="$2.10" modelName="gemini-2.5-flash" deltaRatio={0.12} />
      </FleetHoverProvider>,
    );
    found.fleetTables = await openAndCheck(() => void fireEvent.pointerEnter(document.querySelector('[data-fleet-hover="cost-a"]')!));
    cleanup();

    const objectCard = () =>
      render(
        <ObjectCard
          id="oc"
          title={T.deploy}
          summary={{ meta: T.ownerTeam, lines: [T.ownerBody] }}
          status={{ tone: 'warning', label: T.failed }}
          items={[{ id: 'a', label: T.owner, state: { done: false, label: T.failed }, hover: { meta: T.ownerTeam, lines: [T.ownerBody], actions: [{ label: T.retry, onClick: () => undefined }] } }]}
          cta={{ label: T.retry, onClick: () => undefined }}
        />,
      );
    objectCard();
    found.objectItem = await openAndCheck(() => void fireEvent.pointerEnter(document.getElementById('oc-item-a')!, { pointerType: 'mouse' }));
    cleanup();
    objectCard();
    found.objectSummary = await openAndCheck(() => void fireEvent.pointerEnter(document.querySelector('[data-object-card-summary-trigger]')!, { pointerType: 'mouse' }));
    cleanup();

    const [unregistered] = agentGroupsOf(
      groupRowsByAgent([
        {
          agent: 'stray-bot',
          target: 'cloud_run',
          where: 'acme-dev / us-central1',
          url: 'projects/acme-dev/locations/us-central1/services/stray-bot',
          state: 'unlisted',
          state_kind: 'unlisted',
          you_can: ['view'],
          stage: 'Prod',
        } as AgentRow,
      ]),
    );
    render(
      <ThemeProvider>
        <MemoryRouter initialEntries={['/home']}>
          <FleetHoverProvider>
            <StatusCell group={unregistered} />
          </FleetHoverProvider>
        </MemoryRouter>
      </ThemeProvider>,
    );
    found.statusCell = await openAndCheck(() => void fireEvent.pointerEnter(document.querySelector('[data-fleet-hover="status-stray-bot"]')!));
    cleanup();

    const troubleLabel = 'Trouble';
    render(
      <ThemeProvider>
        <FilterHead
          id="census-filter"
          filter={{
            id: 'trouble',
            label: troubleLabel,
            options: [{ id: 'timeout', label: 'Tool timeout', lead: <Icon size={16}>warning</Icon> }],
            picked: new Set(['timeout']),
            onChange: () => undefined,
          }}
        >
          <span>{troubleLabel}</span>
        </FilterHead>
      </ThemeProvider>,
    );
    found.filterCard = await openAndCheck(() => void fireEvent.pointerEnter(document.getElementById('census-filter')!, { pointerType: 'mouse' }));

    // Each form drew one card that the census found by its rendering alone.
    expect(found).toEqual({
      ...(HoverCardFactsDemo ? { patternFacts: 1 } : {}),
      ...(HoverCardActionsDemo ? { actionsForm: 1 } : {}),
      kitCard: 1,
      statusCard: 1,
      fleetTables: 1,
      objectItem: 1,
      objectSummary: 1,
      statusCell: 1,
      filterCard: 1,
    });
  });
});
