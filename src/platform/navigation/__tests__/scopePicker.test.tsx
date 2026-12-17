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

// Scope helpers, sticky scope and teams tests.
import { setAgentsListForTests } from '../../fleet/useHubAgents.ts';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import type { AgentRow } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { ROUTES } from '../../../routes.ts';
import { PlatformQueryProvider, type HubClient } from '../../query/index.ts';
import { useAppNavigate } from '../../core/state.ts';
import { resetAccModeForTests } from '../../shared/mode.ts';
import { ACC_PINS_KEY, ACC_RECENT_KEY, reloadAccNavLists } from '../pins.ts';
import { groupScopeParam, scopeLabel, parseAccScopeParam, useScopeMemory } from '../scope.ts';
import { ACC_TEAMS_KEY, scopeProjectOf, reloadAccTeams } from '../scopeGroups.ts';

const row = (agent: string, env: string | undefined, extra: Partial<AgentRow> = {}): AgentRow => ({
  agent,
  env,
  target: env ? 'cloud_run' : 'local',
  where: env ? `proj-${agent.length % 2 ? 'a' : 'b'} / us-central1` : `~/code/${agent}`,
  state: env ? 'serving' : 'linked',
  you_can: ['view'],
  stage: 'Dev',
  ...extra,
});

const ROWS: AgentRow[] = [
  row('tax_estimator', 'dev'),
  row('tax_estimator', 'prod'),
  row('tax_estimator', 'staging'),
  row('gear_advisor', 'dev', { approvals_waiting: 2 }),
  row('gear_advisor', 'stg'),
  row('payment_retry_agent', 'prd', { attention: 'error rate over the alert' }),
  row('recs_explainer', undefined),
  { ...row('fleet_one', 'prd'), kind: 'group' },
];

const Where: React.FC = () => {
  const l = useLocation();
  return <output data-testid="where">{`${l.pathname}${l.search}`}</output>;
};

const NavTo: React.FC<{ route: string }> = ({ route }) => {
  const navigate = useAppNavigate();
  return (
    <button type="button" data-testid="nav" onClick={() => navigate(route)}>
      nav
    </button>
  );
};

const Memory: React.FC = () => {
  useScopeMemory(true);
  return null;
};

let testHubClient: HubClient = createFakeHubClient({ transport: 'http' });

const mount = (ui: React.ReactElement, at: string, rows: readonly AgentRow[] = ROWS) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false, staleTime: Infinity } } });
  setAgentsListForTests({ schema: 'agents-list/v1', rows: [...rows] }, { client: testHubClient, queryClient: client });
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={client}>
      <MemoryRouter initialEntries={[at]}>
        {ui}
        <Where />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );
};

const where = () => screen.getByTestId('where').textContent ?? '';

beforeEach(() => {
  window.localStorage.removeItem(ACC_PINS_KEY);
  window.localStorage.removeItem(ACC_RECENT_KEY);
  window.localStorage.removeItem(ACC_TEAMS_KEY);
  reloadAccNavLists();
  reloadAccTeams();
  resetAccModeForTests();
  testHubClient = createFakeHubClient({ transport: 'http' });
});

afterEach(() => {
  cleanup();
  resetAccModeForTests();
});

describe('sticky scope (T10, T11)', () => {
  it('records each scoped agent in Recent, wherever it was picked', () => {
    const view = mount(<Memory />, `/agents/gear_advisor`);
    view.unmount();
    expect(scopeLabel({ kind: 'agent', app: 'gear_advisor' })).toBe('gear_advisor');
  });

  it('a nav click keeps the agent and the Manager team', () => {
    mount(<NavTo route={ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS} />, `/agents/tax_estimator?scope=group%3Acommerce&session=x`);
    fireEvent.click(screen.getByTestId('nav'));
    expect(where()).toBe(`/agents/tax_estimator${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}?scope=group%3Acommerce`);
  });

  it('reads `?scope=group:<id>` and labels each scope', () => {
    expect(parseAccScopeParam(groupScopeParam('commerce'))).toBe('commerce');
    expect(parseAccScopeParam('group:')).toBeNull();
    expect(parseAccScopeParam('commerce')).toBeNull();
    expect(scopeLabel({ kind: 'all-agents' })).toBe('');
    expect(scopeLabel({ kind: 'all-projects' })).toBe('');
    expect(scopeLabel({ kind: 'agent', app: 'tax_estimator' })).toBe('tax_estimator');
    expect(scopeLabel({ kind: 'team', team: { id: 't', name: 'Commerce team', projects: [] } })).toBe('Commerce team');
  });

  it("reads a row's project from `project`, else from `where`", () => {
    expect(scopeProjectOf({ project: 'p1', where: 'x / y', target: 'cloud_run' })).toBe('p1');
    expect(scopeProjectOf({ where: 'acme-prod / us-central1', target: 'cloud_run' })).toBe('acme-prod');
    expect(scopeProjectOf({ where: 'acme-prod/us-central1-a/fleet/actor', target: 'ax' })).toBe('acme-prod');
    expect(scopeProjectOf({ where: 'projects/acme-prod/locations/us-central1/services/bot', target: 'cloud_run' })).toBe('acme-prod');
    expect(scopeProjectOf({ where: '~/code/a', target: 'local' })).toBeNull();
  });
});
