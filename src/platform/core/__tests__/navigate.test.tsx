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

// `useAdkNavigate` keeps the row a page is about: `fleet` and `target` stay while the agent does, so a fleet row's
// pages read the same fleet, and drop when another agent, or none, opens.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ROUTES } from '../../../routes.ts';
import { deployTargetOf, useApp, useAppNavigate } from '../state.ts';

const Page: React.FC = () => {
  const navigate = useAppNavigate();
  const location = useLocation();
  return (
    <>
      <output data-testid="where">{location.pathname + location.search}</output>
      <output data-testid="app">{useApp()}</output>
      <button onClick={() => navigate(`${ROUTES.DEV_TOOLS_ADK_EXT}/budget/usage`, { app: 'fleet-ns' })}>same</button>
      <button onClick={() => navigate(`${ROUTES.DEV_TOOLS_ADK_EXT}/budget/usage`)}>page</button>
      <button onClick={() => navigate(ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, { app: 'ivy' })}>other</button>
      <button onClick={() => navigate(ROUTES.DEV_TOOLS_ADK_HOME, { app: '' })}>home</button>
      <button onClick={() => navigate(ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, { app: 'bot', repo: '/code/wt' })}>second</button>
      <button onClick={() => navigate(ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, { app: 'bot', repo: '' })}>unambiguous</button>
    </>
  );
};

const at = (entry: string) =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="*" element={<Page />} />
      </Routes>
    </MemoryRouter>,
  );

afterEach(cleanup);

describe('useAdkNavigate', () => {
  it.each([
    ['same', '/agents/fleet-ns/ext/budget/usage?fleet=p%2Fz%2Fc%2Ffleet-ns&target=substrate'],
    ['page', '/agents/fleet-ns/ext/budget/usage?fleet=p%2Fz%2Fc%2Ffleet-ns&target=substrate'],
    ['other', '/agents/ivy'],
    ['home', '/'],
  ])('keeps fleet and target only while the agent stays (%s)', (button, search) => {
    at(`/agents/fleet-ns?fleet=p%2Fz%2Fc%2Ffleet-ns&target=substrate`);
    fireEvent.click(screen.getByRole('button', { name: button }));
    expect(screen.getByTestId('where').textContent).toBe(search);
  });

  it('carries repo while the agent stays, and a pick sets or drops it', () => {
    at(`/agents/bot?repo=%2Fcode%2Fmain`);
    fireEvent.click(screen.getByRole('button', { name: 'page' }));
    expect(screen.getByTestId('where').textContent).toBe('/agents/bot/ext/budget/usage?repo=%2Fcode%2Fmain');
    fireEvent.click(screen.getByRole('button', { name: 'second' }));
    expect(screen.getByTestId('where').textContent).toBe('/agents/bot?repo=%2Fcode%2Fwt');
    fireEvent.click(screen.getByRole('button', { name: 'unambiguous' }));
    expect(screen.getByTestId('where').textContent).toBe('/agents/bot');
    fireEvent.click(screen.getByRole('button', { name: 'other' }));
    expect(screen.getByTestId('where').textContent).toBe('/agents/ivy');
  });
});

describe('adkTargetOf', () => {
  const none = new URLSearchParams();
  it('builds an agent route for an agent, a stage across all agents for none', () => {
    expect(deployTargetOf(ROUTES.DEV_TOOLS_ADK_PLAYGROUND, none, { app: 'bot' })).toBe('/agents/bot/playground');
    expect(deployTargetOf(ROUTES.DEV_TOOLS_ADK_PLAYGROUND, none, {})).toBe('/playground');
    expect(deployTargetOf(ROUTES.DEV_TOOLS_ADK_HOME, none, { app: 'bot' })).toBe('/agents/bot');
    expect(deployTargetOf(ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, none, { app: 'bot' })).toBe('/agents/bot');
    expect(deployTargetOf(ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, none, {})).toBe('/');
    expect(deployTargetOf(`${ROUTES.DEV_TOOLS_ADK_EXT}/example-ext/insights`, none, { app: 'bot' })).toBe('/agents/bot/ext/example-ext/insights');
  });

  it('keeps the current agent and the stage, and clears the agent with an empty app', () => {
    expect(deployTargetOf(ROUTES.DEV_TOOLS_ADK_TRACES, none, {}, 'bot')).toBe('/agents/bot/traces');
    expect(deployTargetOf(ROUTES.DEV_TOOLS_ADK_TRACES, none, { app: 'ivy' }, 'bot')).toBe('/agents/ivy/traces');
    expect(deployTargetOf('/agents/bot/traces', none, { app: '' }, 'bot')).toBe('/traces');
    expect(deployTargetOf('/agents/bot/traces', none, {}, 'bot')).toBe('/agents/bot/traces');
  });

  it('encodes the agent, keeps no `app` in the query, and drops the agent on a page that is no agent\'s', () => {
    expect(deployTargetOf(ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, none, { app: 'a/b c', env: 'prod' })).toBe('/agents/a%2Fb%20c/deployments?env=prod');
    expect(deployTargetOf(ROUTES.DEV_TOOLS_ADK_FLEET, none, {}, 'bot')).toBe('/fleet');
    expect(deployTargetOf(`${ROUTES.DEV_TOOLS_ADK_ENTRY}/substrate/builder`, none, { app: 'bot', target: 'substrate' })).toBe('/entry/substrate/builder?target=substrate');
  });

  it('puts a Manager detail view in the path', () => {
    expect(deployTargetOf(ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL, none, { app: '', view: 'cost.spend', agent: 'bot' })).toBe('/fleet-detail/cost/spend?agent=bot');
  });
});
