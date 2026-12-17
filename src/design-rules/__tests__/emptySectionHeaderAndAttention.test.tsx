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

// Guards `[empty section no header]` (`rules/empty-states.md` rule 5) and `[empty attention hidden]`
// (`rules/needs-attention-stringent.md` rule 7):
// 1. A section showing an illustrated `EmptyState` lockup hides its visible section header, keeping an `sr-only`
//    heading for `aria-labelledby`, across every SDK and product section frame (`SectionHeader`, `HomeGroup`,
//    `Section`, `TableSectionFrame`). `EmptyLine` and `ErrorState` keep their headers. A section of a view follows the
//    same rule (Builder's Key metrics below).
// 2. When nothing needs attention, `CardStack` and `AttentionTable` render nothing, and Builder Home (the Builder tab of
//    `UnifiedHome`, which replaced `GenerativeHome`) shows Needs attention's calm empty line (#2351).
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import { SectionHeader } from '../../sdk/patterns/section-header/SectionHeader.tsx';
import { sectionHeaderEmptyTreatment } from '../../sdk/patterns/section-header/treatment.ts';
import { EmptyLine, EmptyState } from '../../sdk/patterns/empty-state/EmptyState.tsx';
import { ErrorState } from '../../sdk/patterns/error-state/ErrorState.tsx';
import { CardStack } from '../../sdk/patterns/card-stack/CardStack.tsx';
import { TableSectionFrame } from '../../sdk/patterns/table/Table.tsx';
import { checkTreatment } from '../../sdk/testing/treatment.ts';
import { Section } from '../../platform/shared/PageSection.tsx';
import { HomeGroup, type HomeGroupSpec } from '../../features/fleet/HomeGroups.tsx';
import { UnifiedHome } from '../../features/home/UnifiedHome.tsx';
import { PlatformQueryProvider } from '../../platform/query/index.ts';
import { createFakeHubClient } from '../../hub/testing/createFakeHubClient.ts';
import { clearAgentsListCache } from '../../hub/agentsList.ts';
import { ACC_HOME_ATTENTION_TITLE, ACC_KM_TITLE, ACC_PICK_AGENTS } from '../../copy.ts';

// Test fixtures, not product copy.
const T = {
  emptyTitle: 'No metrics yet',
  emptyBody: 'Connect a data source to populate metrics.',
  emptyAction: 'Set up data sources',
  audit: 'Audit log',
  runs: 'Runs',
  filtered: 'No agents match.',
  error: 'Could not load metrics.',
  placeholder: 'placeholder',
};

const EMPTY_LOCKUP = (
  <EmptyState
    id="guard-empty"
    scope="section"
    scene="traces"
    title={T.emptyTitle}
    body={T.emptyBody}
    action={{ label: T.emptyAction, onClick: () => {} }}
  />
);

afterEach(() => {
  cleanup();
  clearAgentsListCache();
  document.body.innerHTML = '';
});

describe('[empty section no header] an empty-state lockup hides its enclosing section header', () => {
  it('hides the visible header in SectionHeader, HomeGroup, Section, and TableSectionFrame while keeping sr-only landmarks', () => {
    const EmptyBody: React.FC = () => EMPTY_LOCKUP;
    const spec: HomeGroupSpec = { id: 'kpis', label: ACC_KM_TITLE, Body: EmptyBody };

    const { container } = render(
      <ThemeProvider>
        <SectionHeader id="sdk-sec" title={ACC_KM_TITLE}>
          {EMPTY_LOCKUP}
        </SectionHeader>
        <HomeGroup spec={spec} delay={0} digest={false} />
        <Section id="page-sec" title={T.audit}>
          {EMPTY_LOCKUP}
        </Section>
        <TableSectionFrame id="table-sec" title={T.runs} count={0}>
          {EMPTY_LOCKUP}
        </TableSectionFrame>
      </ThemeProvider>,
    );

    // SDK SectionHeader: empty variant, no visible row, sr-only heading, contract holds.
    const sdkSec = document.getElementById('sdk-sec')!;
    expect(sdkSec.getAttribute('data-sdk-variant')).toBe('empty');
    expect(sdkSec.querySelector('[data-sdk-part="section-header-row"]')).toBeNull();
    expect(document.getElementById('sdk-sec-title')?.className).toContain('sr-only');
    expect(checkTreatment(sdkSec, sectionHeaderEmptyTreatment).failures).toEqual([]);

    // HomeGroup: no visible title row, sr-only heading, no top section-gap padding above the empty state.
    const homeGroup = document.getElementById('acc-home-group-kpis')!;
    expect(homeGroup.hasAttribute('data-home-group-empty')).toBe(true);
    expect(homeGroup.querySelector('[data-home-group-title-row]')).toBeNull();
    expect(document.getElementById('acc-home-group-kpis-title')?.className).toContain('sr-only');

    // PageSection (`Section`): sr-only heading, no visible header bar.
    expect(document.getElementById('page-sec-title')?.className).toContain('sr-only');
    expect(container.querySelector('#page-sec-body > div.pt-\\[var\\(--acc-section-gap\\,16px\\)\\]')).toBeNull();

    // TableSectionFrame: no visible title row, sr-only heading.
    const tableSec = document.getElementById('table-sec')!;
    expect(tableSec.querySelector('[data-table-section-title-row]')).toBeNull();
    expect(document.getElementById('table-sec-title')?.className).toContain('sr-only');
  });

  it('keeps visible section headers for EmptyLine (filtered tables) and ErrorState lockups', () => {
    render(
      <ThemeProvider>
        <SectionHeader id="filtered-sec" title={ACC_PICK_AGENTS}>
          <EmptyLine id="filtered-line" text={T.filtered} />
        </SectionHeader>
        <SectionHeader id="error-sec" title={ACC_KM_TITLE}>
          <ErrorState id="error-lockup" scope="section" message={T.error} onRetry={() => {}} />
        </SectionHeader>
      </ThemeProvider>,
    );
    expect(document.querySelector('#filtered-sec [data-sdk-part="section-header-row"]')).not.toBeNull();
    expect(document.querySelector('#error-sec [data-sdk-part="section-header-row"]')).not.toBeNull();
  });
});

describe('[empty attention hidden] CardStack and SectionHeader omit empty attention shells, and Home sidelines Needs attention', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    clearAgentsListCache();
  });

  it('CardStack and SectionHeader(empty + hideWhenEmpty) draw nothing when empty', () => {
    const { container } = render(
      <>
        <CardStack id="empty-stack" label={ACC_HOME_ATTENTION_TITLE}>
          {[]}
        </CardStack>
        <SectionHeader id="empty-att-sec" title={ACC_HOME_ATTENTION_TITLE} empty hideWhenEmpty>
          <p>{T.placeholder}</p>
        </SectionHeader>
      </>,
    );
    expect(container.firstChild).toBeNull();
    expect(document.getElementById('acc-home-attention-empty')).toBeNull();
  });

  it('Home omits Needs attention (sidelined under _internal/attention/) even when signals exist', async () => {
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [
          {
            agent: 'billing_assistant',
            target: 'local',
            where: 'agents/billing_assistant',
            state: 'linked',
            state_kind: 'local',
            you_can: ['view'],
            stage: 'Dev',
          },
        ],
        notes: [],
      }),
      listSignals: async () => ({
        schema: 'signals/v1',
        signals: [
          {
            id: 'sig-1',
            agent: 'billing_assistant',
            category: 'deploy',
            kind: 'deploy.failed',
            severity: 'high',
            title: 'Deploy failed',
            reason: 'Deploy failed',
            links: { fix_route: '/agents/billing_assistant/deployments' },
            source: 'deploy',
            first_seen: '2026-11-30T10:00:00Z',
            last_seen: '2026-11-30T10:00:00Z',
            state: 'open',
            admitted_to_attention: true,
          },
        ],
        sources: [],
        notes: [],
      }),
    });
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/?view=agents']}>
            <Routes>
              <Route path="/" element={<UnifiedHome />} />
            </Routes>
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    await waitFor(() => expect(document.getElementById('adk-home-sections')).toBeTruthy());
    expect(document.getElementById('acc-home-attention')).toBeNull();
    expect(document.getElementById('acc-attention-table')).toBeNull();
    expect(screen.queryByRole('heading', { name: ACC_HOME_ATTENTION_TITLE })).toBeNull();
  });
});
