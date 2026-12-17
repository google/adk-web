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

// Inspector tests:
// - Build > Inspect nav row (always before Playground; the `adk.playgroundLayout` option is retired)
// - Build > Inspector page (`/inspector`): `<AgentGraph>` with archetype badges, version picker,
//   selected node Details (model, routing & handoffs, structured tools, collapsible instruction), role-aware
//   fixed cost per call (instruction, tool schemas, capability declarations, sub-agent footprint, tool schema footprint),
//   archetype `inspector.views` and `inspector.nodeSections`, and links to
//   "Debug a run" (run page Graph view) and "Efficiency across eval runs" (Evaluate).
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { AppRoutes } from '../../../app/Routes.tsx';
import { ADK_NAV_MODULES } from '../../../platform/navigation/modules.ts';
import { registerArchetype } from '../../../archetypes/registry.ts';
import {
  ADK_INSPECTOR_ROUTE,
  withInspector,
} from '../../../platform/navigation/inspectorModule.ts';
import {
  ADK_INSPECTOR_CANVAS_ID,
  ADK_INSPECTOR_PANEL_ID,
  ADK_INSPECTOR_PANEL_TABPANEL_ID,
  ADK_INSPECTOR_PANEL_TABS_ID,
  InspectorView,
} from '../InspectorView.tsx';
import {
  fixedCostForNode,
  graphViewRunFromOutline,
  inspectorRunOptions,
  inspectorVersionOptions,
  parseToolDocstring,
  toolSchemaTokens,
} from '../inspectorModel.ts';
import { setActivityFeed } from '../../../hub/activityStore.ts';
import { HttpHubClient, HubError, isFixtureTransport, withHubOverrides, type HubClient, type RuntimeTarget } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { mockViewport, restoreViewport } from '../../../ui/shared/testing/viewport.ts';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ADK_GRAPH_CORNER_END, ADK_GRAPH_CORNER_START, ADK_GRAPH_FLOAT_FRAME } from '../graph/index.ts';

import { PlatformQueryProvider } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const Where: React.FC = () => {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.search}</output>;
};

function renderRoutesAt(entry: string, { theme = false }: { theme?: boolean } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const routes = (
    <PlatformQueryProvider client={testHubClient} queryClient={queryClient}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/*" element={<AppRoutes />} />
          <Route path="*" element={null} />
        </Routes>
        <Where />
      </MemoryRouter>
    </PlatformQueryProvider>
  );
  // A test that moves keyboard focus onto a control with a tooltip needs the app's theme, as the tooltip reads it.
  return render(theme ? <ThemeProvider>{routes}</ThemeProvider> : routes);
}

afterEach(() => {
  cleanup();
});

describe('Build > Inspect nav row (#274)', () => {
  it('puts inspector before playground (`withInspector`), once', () => {
    const ids = withInspector(ADK_NAV_MODULES).filter((m) => m.group === 'build').map((m) => m.id);
    expect(ids).toEqual(['inspector', 'playground']);
    expect(withInspector(withInspector(ADK_NAV_MODULES)).filter((m) => m.id === 'inspector')).toHaveLength(1);
  });
});

describe('Inspector Activity tab (#899)', () => {
  const feed = (state: 'live' | 'none' | 'unsupported' | 'connecting') => {
    const snapshot = { state, rows: [], focus: null, frozen: new Map() };
    setActivityFeed({ subscribe: () => () => undefined, getSnapshot: () => snapshot, start: () => () => undefined });
  };
  afterEach(() => setActivityFeed(undefined));

  it('adds an Activity tab with a live feed, and none on a hub without one', async () => {
    feed('live');
    const first = renderRoutesAt(`/agents/gear_advisor${ADK_INSPECTOR_ROUTE}?repo=%2Fr%2Fa`);
    fireEvent.click(await screen.findByRole('tab', { name: 'Activity' }));
    expect(await screen.findByText('No commands yet.')).toBeTruthy();
    first.unmount();
    feed('none');
    renderRoutesAt(`/agents/gear_advisor${ADK_INSPECTOR_ROUTE}`);
    await screen.findByRole('heading', { level: 1, name: 'Inspect' });
    expect(screen.queryByRole('tab', { name: 'Activity' })).toBeNull();
  });

  it('keeps the tab through connecting and on an older hub, so it never appears and vanishes', async () => {
    for (const state of ['connecting', 'unsupported'] as const) {
      feed(state);
      const view = renderRoutesAt(`/agents/gear_advisor${ADK_INSPECTOR_ROUTE}`);
      expect(await screen.findByRole('tab', { name: 'Activity' })).toBeTruthy();
      view.unmount();
    }
  });
});

describe('Build > Inspector route and page shell (#274)', () => {
  it('renders AdkInspectorView at /inspector with header, AgentGraph canvas, and right panel tab hosts', async () => {
    renderRoutesAt(`/agents/gear_advisor${ADK_INSPECTOR_ROUTE}`);

    expect(screen.getByTestId('where').textContent).toBe(`/agents/gear_advisor${ADK_INSPECTOR_ROUTE}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Inspect' })).toBeTruthy();
    expect(document.getElementById('adk-inspector-subtitle')).toBeNull();

    const canvas = await screen.findByTestId(ADK_INSPECTOR_CANVAS_ID);
    expect(canvas.getAttribute('aria-label')).toBe('Agent graph canvas');
    expect(document.getElementById('adk-graph-stage')).toBeTruthy();

    const panel = document.getElementById(ADK_INSPECTOR_PANEL_ID);
    expect(panel).toBeTruthy();
    expect(screen.getByTestId(ADK_INSPECTOR_PANEL_TABS_ID).getAttribute('role')).toBe('tablist');
    expect(screen.getByTestId(ADK_INSPECTOR_PANEL_TABPANEL_ID).getAttribute('role')).toBe('tabpanel');
  });

  it('supports closing and reopening the right panel and switching right-panel tab hosts', () => {
    const nodeText = 'node-details';
    const workspaceText = 'workspace-files';
    render(
      <InspectorView
        tabs={[
          { id: 'node', label: 'Node', content: <div data-testid="tab-node">{nodeText}</div> },
          { id: 'workspace', label: 'Workspace', content: <div data-testid="tab-workspace">{workspaceText}</div> },
        ]}
      />,
    );

    expect(screen.getByTestId('tab-node').textContent).toBe(nodeText);
    fireEvent.click(screen.getByRole('tab', { name: 'Workspace' }));
    expect(screen.getByTestId('tab-workspace').textContent).toBe(workspaceText);

    const closeBtn = document.getElementById(`${ADK_INSPECTOR_PANEL_ID}-close`)!;
    fireEvent.click(closeBtn);
    const reopenBtn = document.getElementById('adk-inspector-panel-toggle');
    expect(reopenBtn).toBeTruthy();
    fireEvent.click(reopenBtn!);
    expect(document.getElementById(ADK_INSPECTOR_PANEL_ID)).toBeTruthy();
  });
});

describe('Build > Inspector at phone width (#307)', () => {
  afterEach(restoreViewport);

  it('opens on the graph with the panel closed; picking a node opens it over the graph', async () => {
    mockViewport(390);
    renderRoutesAt(`/agents/billing_assistant${ADK_INSPECTOR_ROUTE}`);
    await waitFor(() => expect(document.getElementById('adk-graph-node-agent-refund_specialist')).toBeTruthy());
    expect(document.getElementById(ADK_INSPECTOR_PANEL_ID)).toBeNull();
    expect(document.getElementById('adk-inspector-panel-toggle')).toBeTruthy();

    fireEvent.click(document.getElementById('adk-graph-node-agent-refund_specialist')!);
    expect(document.getElementById(ADK_INSPECTOR_PANEL_ID)).toBeTruthy();
    expect(document.getElementById('adk-inspector-node-name')?.textContent).toBe('refund_specialist');
    // The panel covers the graph instead of reserving room beside it.
    expect(screen.getByTestId(ADK_INSPECTOR_CANVAS_ID).parentElement!.style.paddingRight).toBe('');
  });

  // At 960px with the 240px left nav, a 720px host cannot hold both a 320px Details panel and a 360px
  // graph stage (720 - 28 left - 356 reserve = 336 < 360). Auto-hide to Show panel; reopening uses a modal scrim sheet
  // and Escape returns focus to Show panel.
  it('at 960px with a 720px host auto-hides Details so the graph stays >= 360px, and Show panel reopens as a modal scrim sheet', async () => {
    mockViewport(960);
    const clientWidthSpy = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(720);
    try {
      renderRoutesAt(`/agents/billing_assistant${ADK_INSPECTOR_ROUTE}`);
      await waitFor(() => expect(document.getElementById('adk-inspector-panel-toggle')).toBeTruthy());
      const toggle = document.getElementById('adk-inspector-panel-toggle')!;
      expect(document.getElementById(ADK_INSPECTOR_PANEL_ID)).toBeNull();
      expect(screen.getByTestId(ADK_INSPECTOR_CANVAS_ID).parentElement!.style.paddingRight).toBe('');

      toggle.focus();
      fireEvent.click(toggle);
      await waitFor(() => expect(document.getElementById(ADK_INSPECTOR_PANEL_ID)).toBeTruthy());
      const slot = document.querySelector<HTMLElement>('[data-acc-settings-panel-slot]')!;
      expect(slot).toHaveAttribute('role', 'dialog');
      expect(slot).toHaveAttribute('aria-modal', 'true');
      expect(slot).toHaveAttribute('data-acc-settings-panel-overlay');
      expect(document.querySelector('[data-acc-settings-panel-scrim]')).not.toBeNull();
      expect(screen.getByTestId(ADK_INSPECTOR_CANVAS_ID).parentElement!.style.paddingRight).toBe('');
      await waitFor(() => expect(slot.contains(document.activeElement)).toBe(true));

      fireEvent.keyDown(document, { key: 'Escape', bubbles: true, cancelable: true });
      await waitFor(() => expect(document.getElementById('adk-inspector-panel-toggle')).toBeTruthy());
      await waitFor(() => expect(document.activeElement).toBe(document.getElementById('adk-inspector-panel-toggle')));
    } finally {
      clientWidthSpy.mockRestore();
    }
  });

  // An explicit ?tab= deep link on a narrow host opens the panel as a modal scrim sheet instead of being swallowed.
  it('at 960px with a 720px host honors an explicit ?tab= deep link as a modal scrim sheet', async () => {
    mockViewport(960);
    const clientWidthSpy = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(720);
    try {
      renderRoutesAt(`/agents/billing_assistant${ADK_INSPECTOR_ROUTE}?tab=details`);
      await waitFor(() => expect(document.getElementById(ADK_INSPECTOR_PANEL_ID)).toBeTruthy());
      const slot = document.querySelector<HTMLElement>('[data-acc-settings-panel-slot]')!;
      expect(slot).toHaveAttribute('role', 'dialog');
      expect(slot).toHaveAttribute('aria-modal', 'true');
      expect(screen.getByTestId(ADK_INSPECTOR_CANVAS_ID).parentElement!.style.paddingRight).toBe('');
    } finally {
      clientWidthSpy.mockRestore();
    }
  });

  // A ?tab= deep link mounted wide clears its initialOverlayOpen flag once measured as fitting,
  // so later narrowing auto-hides the panel and renders the Show panel toggle instead of staying stuck.
  it('with a ?tab= deep link mounted wide, narrowing later auto-hides and shows the Show panel toggle (#2101)', async () => {
    const observers = new Set<() => void>();
    let hostWidth = 960;
    const origRO = globalThis.ResizeObserver;
    const clientWidthSpy = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => hostWidth);
    globalThis.ResizeObserver = class {
      private cb: () => void;
      constructor(cb: ResizeObserverCallback) {
        this.cb = () => cb([], this as unknown as ResizeObserver);
      }
      observe() {
        observers.add(this.cb);
      }
      unobserve() {}
      disconnect() {
        observers.delete(this.cb);
      }
    };
    try {
      mockViewport(1200);
      renderRoutesAt(`/agents/billing_assistant${ADK_INSPECTOR_ROUTE}?tab=details`);
      await waitFor(() => expect(document.getElementById(ADK_INSPECTOR_PANEL_ID)).toBeTruthy());
      expect(document.getElementById('adk-inspector-panel-toggle')).toBeNull();
      expect(screen.queryByRole('dialog')).toBeNull();

      hostWidth = 620;
      act(() => {
        for (const cb of observers) cb();
      });
      await waitFor(() => expect(document.getElementById('adk-inspector-panel-toggle')).toBeTruthy());
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.querySelector('[data-acc-settings-panel-scrim]')).toBeNull();
    } finally {
      globalThis.ResizeObserver = origRO;
      clientWidthSpy.mockRestore();
    }
  });
});

describe('Build > Inspector graph, node details, fixed cost per call, and links (#277)', () => {
  it('parses Python/ADK tool docstrings into summary, structured args, and returns', () => {
    const parsed = parseToolDocstring(
      'Decide whether a refund is allowed, and say which clause says so. Takes the order rather than a day count. Args: order_id: The order reference, like `A-40192`. reason: Why they want their money back: `not_received`, `damaged`, `changed_mind`, or anything else. Returns: Whether it is eligible, the window that applies, and the clause to quote.',
    );
    expect(parsed.shortSummary).toBe('Decide whether a refund is allowed, and say which clause says so.');
    expect(parsed.args).toEqual([
      { name: 'order_id', description: 'The order reference, like `A-40192`.' },
      {
        name: 'reason',
        description:
          'Why they want their money back: `not_received`, `damaged`, `changed_mind`, or anything else.',
      },
    ]);
    expect(parsed.returns).toBe(
      'Whether it is eligible, the window that applies, and the clause to quote.',
    );
  });

  it('renders LlmAgent fixture (billing_assistant) with graph badges, routing chips, role-aware fixed cost per call, and sub-agent selection', async () => {
    renderRoutesAt(`/agents/billing_assistant${ADK_INSPECTOR_ROUTE}`);

    await waitFor(() => {
      expect(document.getElementById('adk-graph-node-agent-billing_assistant')).toBeTruthy();
      expect(document.getElementById('adk-graph-node-agent-refund_specialist')).toBeTruthy();
    });

    const panel = document.getElementById(ADK_INSPECTOR_PANEL_ID)!;
    expect(document.getElementById('adk-inspector-node-name')?.textContent).toBe('billing_assistant');
    expect(document.getElementById('adk-inspector-node-badge')?.textContent).toBe('LlmAgent');
    // No summary line under the name: the badge and the rows below say it.
    expect(document.getElementById('adk-inspector-node-summary')).toBeNull();

    // Fixed cost per call is a section, never a card: its total on the title's line ("1,234 tok"; the title says
    // "per call"), then the rows: instruction > 0, tool schemas > 0, no 0-tok capability declarations row, sub-agent footprint
    const costSection = document.getElementById('adk-inspector-fixed-cost')!;
    expect(costSection).toBeTruthy();
    expect(costSection.querySelector('section[aria-labelledby="adk-inspector-fixed-cost-section-title"]')).toBeTruthy();
    expect(costSection.querySelector('[data-acc-card], .rounded-card')).toBeNull();
    expect(document.getElementById('adk-inspector-fixed-cost-total')?.textContent).toMatch(/^[\d,]+ tok$/);
    expect(document.getElementById('adk-inspector-cost-instruction')?.textContent).toContain('System prompt');
    expect(document.getElementById('adk-inspector-cost-tools')?.textContent).toContain('Tool schemas');
    expect(document.getElementById('adk-inspector-cost-capabilities')).toBeNull();
    expect(document.getElementById('adk-inspector-subagent-footprint')?.textContent).toContain('Sub-agent footprint');
    expect(document.getElementById('adk-inspector-fixed-cost-note')?.textContent).toContain('count_tokens fixture');

    // Node Details: model, tools, description, and the routing entry row to the sub-agent
    expect(within(panel).getByText('gemini-3.8-flash')).toBeTruthy();
    expect(within(panel).getByText('get_invoice_history')).toBeTruthy();
    expect(within(panel).getByText(/Answers billing questions/i)).toBeTruthy();
    expect(document.getElementById('adk-inspector-route-subagent-refund_specialist')?.getAttribute('aria-label')).toContain('Open refund_specialist');

    // Selecting the sub-agent's routing row updates the right panel and canvas selection
    fireEvent.click(document.getElementById('adk-inspector-route-subagent-refund_specialist')!);
    expect(document.getElementById('adk-inspector-node-name')?.textContent).toBe('refund_specialist');
    expect(document.getElementById('adk-inspector-route-parent-billing_assistant')).toBeTruthy();
    expect(document.getElementById('adk-graph-details')).toBeNull();
    expect(within(panel).getByText('issue_credit_memo')).toBeTruthy();
  });

  it('drills into a tool node from the Details tool row, shows parsed Args and Returns, and navigates back to the owning agent', async () => {
    renderRoutesAt(`/agents/billing_assistant${ADK_INSPECTOR_ROUTE}`);

    await waitFor(() => {
      expect(document.getElementById('adk-inspector-tool-row-get_invoice_history')).toBeTruthy();
    });

    fireEvent.click(document.getElementById('adk-inspector-tool-row-get_invoice_history')!, { detail: 1 });
    // The panel pushes one level deeper: read the view once the leaving one is gone.
    await waitFor(() => expect(document.querySelector('[data-acc-panel-views] > [inert]')).toBeNull());

    expect(document.getElementById('adk-inspector-node-name')?.textContent).toBe('get_invoice_history');
    expect(document.getElementById('adk-inspector-node-badge')?.textContent).toBe('Tool');
    expect(document.getElementById('adk-inspector-fixed-cost')?.textContent).toContain('Schema footprint');
    expect(document.getElementById('adk-inspector-fixed-cost')?.textContent).toContain(
      'Included in billing_assistant prompt',
    );
    // One level down the panel drops what the agent level says: no summary, owner row or Runs links.
    expect(document.getElementById('adk-inspector-node-summary')).toBeNull();
    expect(document.getElementById('adk-inspector-node-owner')).toBeNull();
    expect(document.getElementById('adk-inspector-links')).toBeNull();

    const backBtn = document.getElementById('adk-inspector-back-to-owner');
    expect(backBtn).toBeTruthy();
    fireEvent.click(backBtn!, { detail: 1 });
    await waitFor(() => expect(document.querySelector('[data-acc-panel-views] > [inert]')).toBeNull());

    expect(document.getElementById('adk-inspector-node-name')?.textContent).toBe('billing_assistant');
  });

  it('renders Workflow fixture (order_workflow) with workflow step badges, routing edges, and role-aware step details', async () => {
    renderRoutesAt(`/agents/order_workflow${ADK_INSPECTOR_ROUTE}`);

    await waitFor(() => {
      expect(document.getElementById('adk-graph-node-start-__START__')).toBeTruthy();
      expect(document.getElementById('adk-graph-node-agent-intake_classifier')).toBeTruthy();
      expect(document.getElementById('adk-graph-node-agent-order_lookup')).toBeTruthy();
      expect(document.getElementById('adk-graph-node-agent-join_verification')).toBeTruthy();
    });

    // Defaults to first card node (order_lookup), showing both LlmAgent and Workflow step badges plus incoming/outgoing routing
    expect(document.getElementById('adk-inspector-node-name')?.textContent).toBe('order_lookup');
    expect(document.getElementById('adk-inspector-node-badge')?.textContent).toBe('LlmAgent');
    expect(document.getElementById('adk-inspector-node-secondary-badge')?.textContent).toBe('Workflow step');
    expect(document.getElementById('adk-inspector-route-in-intake_classifier')).toBeTruthy();
    expect(document.getElementById('adk-inspector-route-out-join_verification')).toBeTruthy();
    expect(document.getElementById('adk-inspector-fixed-cost')).toBeTruthy();

    // Selecting a deterministic workflow step node (join_verification) shows JoinNode badge and barrier section, and omits the LLM cost card
    fireEvent.click(document.getElementById('adk-graph-node-agent-join_verification')!);
    expect(document.getElementById('adk-inspector-node-name')?.textContent).toBe('join_verification');
    expect(document.getElementById('adk-inspector-node-badge')?.textContent).toBe('JoinNode');
    expect(document.getElementById('adk-inspector-fixed-cost')).toBeNull();
    expect(document.getElementById('adk-inspector-node-section-join-barrier')).toBeTruthy();

    // Selecting a function step node (intake_classifier) shows FunctionNode badge and state handoff section
    fireEvent.click(document.getElementById('adk-graph-node-agent-intake_classifier')!);
    expect(document.getElementById('adk-inspector-node-name')?.textContent).toBe('intake_classifier');
    expect(document.getElementById('adk-inspector-node-badge')?.textContent).toBe('FunctionNode');
    expect(document.getElementById('adk-inspector-node-section-state-handoff')).toBeTruthy();
  });

  it('renders archetype inspector.views tabs and inspector.nodeSections sections and supports onOpenView', async () => {
    const unregister = registerArchetype({
      id: 'inspector-slot-probe',
      label: 'SlotProbe',
      claims: (node) => (node.name === 'llm_assistant' ? 10 : false),
      build: { badge: () => 'ProbeBadge' },
      inspector: {
        views: [
          {
            id: 'probe-capabilities',
            label: 'Capabilities',
            icon: 'extension',
            Component: ({ app, node }) => (
              <div data-testid="probe-view-content">
                {app}:{node?.name ?? 'none'}
              </div>
            ),
          },
        ],
        nodeSections: [
          {
            id: 'probe-node-section',
            label: 'Active capabilities',
            Component: ({ node, badge, onOpenView }) => (
              <div>
                <span data-testid="probe-node-section-body">
                  {node.name}:{badge}
                </span>
                <button
                  type="button"
                  data-testid="open-probe-view"
                  onClick={() => onOpenView?.('probe-capabilities')}
                />
              </div>
            ),
          },
        ],
      },
    });

    try {
      renderRoutesAt(`/agents/llm_assistant${ADK_INSPECTOR_ROUTE}`);

      await waitFor(() => {
        expect(screen.getByTestId('probe-node-section-body').textContent).toBe('llm_assistant:ProbeBadge');
      });

      expect(screen.getByRole('tab', { name: 'Details' })).toBeTruthy();
      expect(screen.getByRole('tab', { name: 'Capabilities' })).toBeTruthy();

      // Clicking the node section's button opens the inspector.views tab
      fireEvent.click(screen.getByTestId('open-probe-view'));
      expect(screen.getByTestId('probe-view-content').textContent).toBe('llm_assistant:llm_assistant');
    } finally {
      unregister();
    }
  });

  it('switches versions in the header picker and navigates via Debug a run and Efficiency across eval runs links', async () => {
    renderRoutesAt(`/agents/billing_assistant${ADK_INSPECTOR_ROUTE}`);

    await waitFor(() => {
      expect(document.getElementById('adk-inspector-node-name')?.textContent).toBe('billing_assistant');
    });

    // Version picker defaults to Local code and lists Deployed revision
    const versionBtn = document.getElementById('adk-inspector-version')!;
    expect(versionBtn.getAttribute('aria-label')).toContain('Version: Local code');
    fireEvent.click(versionBtn);
    const revOption = await screen.findByText('Deployed (2f4b6c8)');
    fireEvent.click(revOption);
    expect(versionBtn.getAttribute('aria-label')).toContain('Version: Deployed (2f4b6c8)');

    // "Efficiency across eval runs" link navigates to Evaluate
    fireEvent.click(document.getElementById('adk-inspector-link-eval')!);
    expect(screen.getByTestId('where').textContent).toMatch(
      /\/agents\/billing_assistant\/eval-runs$/,
    );
  });

  it('keeps a picked rev: option when starting from ?env=<env> in the URL', async () => {
    renderRoutesAt(`/agents/billing_assistant${ADK_INSPECTOR_ROUTE}?env=prod`);

    await waitFor(() => {
      expect(document.getElementById('adk-inspector-node-name')?.textContent).toBe('billing_assistant');
    });

    const versionBtn = document.getElementById('adk-inspector-version')!;
    fireEvent.click(versionBtn);
    const revOption = await screen.findByText('Deployed (2f4b6c8)');
    fireEvent.click(revOption);

    await waitFor(() => {
      expect(versionBtn.getAttribute('aria-label')).toContain('Version: Deployed (2f4b6c8)');
    });
    expect(screen.getByTestId('where').textContent).toBe(`/agents/billing_assistant${ADK_INSPECTOR_ROUTE}`);
  });

  it('opens the run page on the Graph view from the Debug a run picker and the latest-run link', async () => {
    renderRoutesAt(`/agents/billing_assistant${ADK_INSPECTOR_ROUTE}`);

    await waitFor(() => {
      expect(document.getElementById('adk-inspector-debug-run')).toBeTruthy();
      expect(document.getElementById('adk-inspector-link-latest-run')).toBeTruthy();
    });

    fireEvent.click(document.getElementById('adk-inspector-debug-run')!);
    const firstOption = document.querySelector<HTMLElement>('[data-run-option="llm_run.atif.json"]');
    expect(firstOption).toBeTruthy();
    fireEvent.click(firstOption!);

    expect(screen.getByTestId('where').textContent).toMatch(
      /\/agents\/billing_assistant\/traces\?trace=llm_run\.atif\.json$/,
    );

    cleanup();
    renderRoutesAt(`/agents/billing_assistant${ADK_INSPECTOR_ROUTE}`);
    await waitFor(() => {
      expect(document.getElementById('adk-inspector-link-latest-run')).toBeTruthy();
    });
    fireEvent.click(document.getElementById('adk-inspector-link-latest-run')!);
    expect(screen.getByTestId('where').textContent).toMatch(
      /\/agents\/billing_assistant\/traces\?trace=llm_run\.atif\.json$/,
    );
  });
});

describe('Build > Inspector Debug a run sits in the graph corner (`[graph corner]`, Phil 2026-11-16)', () => {
  it("draws Debug a run in the canvas's bottom-right corner on the zoom stack's frame, never in the header", async () => {
    renderRoutesAt(`/agents/billing_assistant${ADK_INSPECTOR_ROUTE}`);
    await waitFor(() => expect(document.getElementById('adk-inspector-debug-run')).toBeTruthy());

    const debug = document.getElementById('adk-inspector-debug-run')!;
    const corner = document.getElementById(`${ADK_INSPECTOR_CANVAS_ID}-end`)!;
    expect(document.getElementById('adk-inspector-header')!.contains(debug)).toBe(false);
    expect(screen.getByTestId(ADK_INSPECTOR_CANVAS_ID).contains(corner)).toBe(true);
    expect(corner.contains(debug)).toBe(true);
    // One corner grammar with the zoom stack: the same float frame, 16px in from the bottom and the other side.
    expect(corner.className).toBe(ADK_GRAPH_CORNER_END);
    expect(debug.parentElement!.className).toBe(ADK_GRAPH_FLOAT_FRAME);
    const zoom = document.querySelector<HTMLElement>('[data-zoom]')!;
    expect(zoom.className).toBe(ADK_GRAPH_CORNER_START);
    expect(zoom.firstElementChild!.className.startsWith(ADK_GRAPH_FLOAT_FRAME)).toBe(true);
    expect(ADK_GRAPH_CORNER_START).toMatch(/\bbottom-4\b.*\bleft-4\b/);
    expect(ADK_GRAPH_CORNER_END).toMatch(/\bbottom-4\b.*\bright-4\b/);

    // The version picker stays in the header; the menu still opens the run page.
    expect(document.getElementById('adk-inspector-header')!.contains(document.getElementById('adk-inspector-version'))).toBe(true);
    fireEvent.click(debug);
    expect(document.querySelector('[data-run-option="llm_run.atif.json"]')).toBeTruthy();
  });
});

describe('Build > Inspector Details pushes one level deeper (`[inspector drill push]`, Phil 2026-11-17)', () => {
  const TOOL_ROW = 'adk-inspector-tool-row-get_invoice_history';
  const BACK = 'adk-inspector-back-to-owner';
  const views = () => [...document.querySelectorAll<HTMLElement>(`#${ADK_INSPECTOR_PANEL_ID} [data-acc-panel-views] > *`)];
  // Both views hold the same ids mid-push; jsdom's `#id` resolves through the first in the document, so match the attribute.
  const nameIn = (view: Element) => view.querySelector('[id="adk-inspector-node-name"]')?.textContent;
  const arriving = () => views().find((v) => !v.hasAttribute('inert'))!;
  const leaving = () => views().find((v) => v.hasAttribute('inert'));
  const settled = () => waitFor(() => expect(leaving()).toBeUndefined());
  const openBillingAssistant = async (theme = false) => {
    renderRoutesAt(`/agents/billing_assistant${ADK_INSPECTOR_ROUTE}`, { theme });
    await waitFor(() => expect(document.getElementById(TOOL_ROW)).toBeTruthy());
  };

  it('a tool row pushes the header and body in from the right, as the Model playground panel does; Back from the left', async () => {
    await openBillingAssistant();
    expect(leaving()).toBeUndefined();

    fireEvent.click(document.getElementById(TOOL_ROW)!, { detail: 1 });
    expect(nameIn(arriving())).toBe('get_invoice_history');
    expect(arriving().style.opacity).toBe('0');
    expect(arriving().style.transform).toBe('translateX(40px)');
    // The agent view leaves, out of reach; the header row goes with it and the new one brings Back.
    expect(leaving()).toHaveAttribute('aria-hidden', 'true');
    const headerRows = [...document.querySelector(`#${ADK_INSPECTOR_PANEL_ID} header`)!.children];
    expect(headerRows).toHaveLength(2);
    expect(headerRows[0]).toHaveAttribute('inert');
    expect(headerRows[1].querySelector(`[id="${BACK}"]`)).toBeTruthy();
    await settled();

    fireEvent.click(document.getElementById(BACK)!, { detail: 1 });
    expect(nameIn(arriving())).toBe('billing_assistant');
    expect(arriving().style.transform).toBe('translateX(-40px)');
    await settled();
    expect(views()).toHaveLength(1);
  });

  it('a pick at the same level swaps in place, with no push', async () => {
    await openBillingAssistant();
    fireEvent.click(document.getElementById('adk-inspector-route-subagent-refund_specialist')!);
    expect(leaving()).toBeUndefined();
    expect(document.getElementById('adk-inspector-node-name')?.textContent).toBe('refund_specialist');
  });

  it('a tab switch never pushes, even away from an open tool', async () => {
    const unregister = registerArchetype({
      id: 'inspector-drill-probe',
      label: 'DrillProbe',
      claims: (node) => (node.name === 'billing_assistant' ? 10 : false),
      inspector: {
        views: [{ id: 'drill-probe', label: 'Probe', icon: 'extension', Component: () => <div data-testid="drill-probe" /> }],
      },
    });
    try {
      await openBillingAssistant();
      fireEvent.click(document.getElementById(TOOL_ROW)!, { detail: 1 });
      await settled();

      fireEvent.click(screen.getByRole('tab', { name: 'Probe' }));
      expect(leaving()).toBeUndefined();
      expect(screen.getByTestId('drill-probe')).toBeTruthy();
      expect(document.getElementById(BACK)).toBeNull();

      fireEvent.click(screen.getByRole('tab', { name: 'Details' }));
      expect(leaving()).toBeUndefined();
      expect(document.getElementById(BACK)).toBeTruthy();
    } finally {
      unregister();
    }
  });

  it('after a keyboard drill, focus lands on Back, and after a keyboard Back on the row it came from', async () => {
    await openBillingAssistant(true);
    // A pointer press leaves focus where it was.
    fireEvent.click(document.getElementById(TOOL_ROW)!, { detail: 1 });
    await settled();
    expect(document.activeElement?.id).not.toBe(BACK);
    fireEvent.click(document.getElementById(BACK)!, { detail: 1 });
    await settled();

    // A key press (a click with `detail` 0) moves focus into the view that arrived.
    fireEvent.click(document.getElementById(TOOL_ROW)!);
    await waitFor(() => expect(document.activeElement?.id).toBe(BACK));
    expect(document.activeElement!.closest('[inert]')).toBeNull();
    fireEvent.click(document.activeElement!);
    await waitFor(() => expect(document.activeElement?.id).toBe(TOOL_ROW));
    expect(document.activeElement!.closest('[inert]')).toBeNull();
  });
});

describe('Build > Inspector local traces and eval runs (#1920)', () => {
  afterEach(() => {
    testHubClient = undefined;
  });

  it('merges live sessions with hub traces without duplicates and extracts latest-turn tool calls from trace outlines', () => {
    testHubClient = createFakeHubClient({ transport: 'http' });
    const traces = [
      { id: 'sess-live', start: '2026-11-11T10:00:00Z', status: 'ok' as const, source: 'local' as const, title: 'Live turn' },
      { id: 'sess-disk', start: '2026-11-11T10:01:00Z', status: 'ok' as const, source: 'local' as const, title: 'Translate to pirate' },
    ];
    const options = inspectorRunOptions(
      'pirate-agent',
      null,
      [{ id: 'sess-live', appName: 'pirate-agent', userId: 'user', state: {}, events: [], lastUpdateTime: 0 }],
      traces,
      false,
    );
    expect(options.map((o) => o.value)).toEqual(['local:sess-live', 'sess-disk']);
    expect(options[0]?.supporting).toBe('Live turn');
    expect(options[1]?.supporting).toBe('Translate to pirate');

    const run = graphViewRunFromOutline(
      {
        schema: 'trace-outline/v1',
        schema_version: 'ATIF-v2.0',
        session_id: 'sess-disk',
        agent: { name: 'pirate-agent' },
        steps: [
          { step_id: 1, source: 'agent', preview: '', invocation_id: 'inv-1', tool_names: ['old_tool'], error: false },
          { step_id: 2, source: 'agent', preview: '', invocation_id: 'inv-2', tool_names: ['translate_to_pirate'], error: false },
          { step_id: 3, source: 'agent', preview: '', invocation_id: 'inv-2', tool_names: ['broken_tool'], error: true },
        ],
      },
      'Translate to pirate',
    );
    expect(run).toEqual({
      id: 'inv-2',
      label: 'Translate to pirate',
      toolCalls: [{ name: 'translate_to_pirate' }, { name: 'broken_tool', status: 'error' }],
    });
  });

  it('defaults deployed-only agents to the first deployed env and fires zero local runtime probes', async () => {
    const localTargets: Array<{ op: string; target: RuntimeTarget }> = [];
    const deployedTargets: Array<{ op: string; target: RuntimeTarget }> = [];
    const record = (op: string, target: RuntimeTarget) => {
      if (typeof target === 'string') localTargets.push({ op, target });
      else deployedTargets.push({ op, target });
    };
    const base = createFakeHubClient();
    testHubClient = createFakeHubClient({
        transport: 'http',
        listAgents: async () => ({
          schema: 'agents-list/v1',
          rows: [
            {
              agent: 'atif-e2e',
              env: 'dev',
              target: 'cloud_run',
              where: 'projects/p/locations/us-central1/services/atif-e2e',
              state: 'deployed',
              you_can: ['view', 'chat'],
              stage: 'Dev',
              project: 'p',
              region: 'us-central1',
              framework: 'google-adk',
              protocols: ['adk'],
              active_revision: 'atif-e2e-00001-4jh',
            },
          ],
        }),
        listApps: async (target) => {
          record('listApps', target);
          return ['app'];
        },
        getAppInfo: async (target) => {
          record('getAppInfo', target);
          return {
            name: 'app',
            rootAgentName: 'atif_e2e',
            agents: {
              atif_e2e: {
                name: 'atif_e2e',
                description: 'Deployed assistant',
                tools: [{ functionDeclarations: [{ name: 'get_weather', description: 'Gets weather.' }] }],
              },
            },
          };
        },
        runtime: (target) => ({
          ...base.runtime(target),
          request: (async (path: string) => {
            record(`runtime:${path}`, target);
            if (path === '/openapi.json') return { paths: {} };
            return {};
          }) as ReturnType<HubClient['runtime']>['request'],
        }),
        listTraces: async (agent) => ({
          schema: 'trace-list/v1',
          agent,
          env: 'dev',
          source: 'bigquery',
          content_captured: true,
          bigquery_provisioned: true,
          traces: [],
        }),
        listEvalRuns: async (agent) => ({
          schema: 'eval-runs-list/v1',
          agent,
          runs: [],
          notes: [],
        }),
      });

    renderRoutesAt(`/agents/atif-e2e${ADK_INSPECTOR_ROUTE}`);
    await waitFor(() => expect(document.getElementById('adk-graph-stage')).toBeTruthy());
    await waitFor(() => expect(document.getElementById('adk-graph-node-agent-atif_e2e')).toBeTruthy());
    // Version picker defaults to Development (wire key `dev`), never "Local code".
    const versionBtn = document.getElementById('adk-inspector-version')!;
    expect(versionBtn.textContent).toContain('Development');
    expect(versionBtn.textContent).not.toContain('Local code');
    // Zero local runtime calls were made (no local openapi.json, list-apps, or harness/describe).
    expect(localTargets).toEqual([]);
    expect(deployedTargets.some((t) => typeof t.target === 'object' && t.target.env === 'dev')).toBe(true);
  });

  it('handles deployed workflow app-info 400 (non-LLM root) without 4xx retries and renders an explicit note instead of a blank canvas', async () => {
    const getAppInfo = vi.fn(async () => {
      throw new HubError('Root agent is not an LlmAgent', 400, 'INVALID_ARGUMENT');
    });
    const base = createFakeHubClient();
    testHubClient = createFakeHubClient({
        transport: 'http',
        listAgents: async () => ({
          schema: 'agents-list/v1',
          rows: [
            {
              agent: 'demo-adk-workflow',
              env: 'dev',
              target: 'agent_runtime',
              where: 'projects/p/locations/us-central1/reasoningEngines/1',
              state: 'deployed',
              you_can: ['view', 'chat'],
              stage: 'Dev',
              project: 'p',
              region: 'us-central1',
              framework: 'google-adk',
              protocols: ['adk'],
            },
          ],
        }),
        listApps: async () => ['app'],
        getAppInfo,
        runtime: (target) => ({
          ...base.runtime(target),
          request: (async (path: string) => (path === '/openapi.json' ? { paths: {} } : {})) as ReturnType<HubClient['runtime']>['request'],
        }),
        listTraces: async (agent) => ({
          schema: 'trace-list/v1',
          agent,
          env: 'dev',
          source: 'cloud_trace',
          content_captured: false,
          bigquery_provisioned: false,
          traces: [],
        }),
        listEvalRuns: async (agent) => ({
          schema: 'eval-runs-list/v1',
          agent,
          runs: [],
          notes: [],
        }),
      });

    renderRoutesAt(`/agents/demo-adk-workflow${ADK_INSPECTOR_ROUTE}`);
    await waitFor(() => expect(document.getElementById('adk-graph-note')).toBeTruthy());
    expect(document.getElementById('adk-graph-note')?.textContent).toContain('workflow or custom agent');
    // Called once (shared React Query cache, zero 4xx retries).
    expect(getAppInfo).toHaveBeenCalledTimes(1);
  });

  it('shows the graph error state without retrying 3 times on an unmapped 400 INVALID_ARGUMENT failure', async () => {
    const getAppInfo = vi.fn(async () => {
      throw new HubError('Invalid app name', 400, 'INVALID_ARGUMENT');
    });
    const base = createFakeHubClient();
    testHubClient = createFakeHubClient({
        transport: 'http',
        listAgents: async () => ({
          schema: 'agents-list/v1',
          rows: [
            {
              agent: 'broken-4xx-agent',
              env: 'dev',
              target: 'agent_runtime',
              where: 'projects/p/locations/us-central1/reasoningEngines/2',
              state: 'deployed',
              you_can: ['view', 'chat'],
              stage: 'Dev',
              project: 'p',
              region: 'us-central1',
              framework: 'google-adk',
              protocols: ['adk'],
            },
          ],
        }),
        listApps: async () => ['app'],
        getAppInfo,
        runtime: (target) => ({
          ...base.runtime(target),
          request: (async (path: string) => (path === '/openapi.json' ? { paths: {} } : {})) as ReturnType<HubClient['runtime']>['request'],
        }),
        listTraces: async (agent) => ({
          schema: 'trace-list/v1',
          agent,
          env: 'dev',
          source: 'cloud_trace',
          content_captured: false,
          bigquery_provisioned: false,
          traces: [],
        }),
        listEvalRuns: async (agent) => ({
          schema: 'eval-runs-list/v1',
          agent,
          runs: [],
          notes: [],
        }),
      });

    renderRoutesAt(`/agents/broken-4xx-agent${ADK_INSPECTOR_ROUTE}`);
    await waitFor(() => expect(document.getElementById('adk-graph-error')).toBeTruthy());
    expect(document.getElementById('adk-graph-note')).toBeNull();
    expect(document.getElementById('adk-graph-retry')).toBeTruthy();
    expect(getAppInfo).toHaveBeenCalledTimes(1);
  });

  it('treats ?env=LOCAL case-insensitively as local instead of a deployed environment', async () => {
    const getAppInfo = vi.fn(async (_target: RuntimeTarget, _app: string) => ({
      name: 'case-agent',
      rootAgentName: 'case-agent',
      agents: {
        'case-agent': { name: 'case-agent', type: 'LlmAgent', model: 'gemini-2.5-flash-lite', tools: [], subAgents: [] },
      },
    }));
    const listTraces = vi.fn(async (agent: string, _query?: { env?: string }) => ({
      schema: 'trace-list/v1' as const,
      agent,
      env: 'local',
      source: 'local' as const,
      content_captured: true,
      bigquery_provisioned: false,
      traces: [],
    }));
    const base = createFakeHubClient();
    testHubClient = createFakeHubClient({
        transport: 'http',
        listAgents: async () => ({
          schema: 'agents-list/v1',
          rows: [
            {
              agent: 'case-agent',
              target: 'local',
              where: '/tmp/case-agent',
              state: 'linked',
              you_can: ['view', 'build'],
              stage: 'Build',
              framework: 'google-adk',
              protocols: ['adk'],
            },
          ],
        }),
        listApps: async () => ['case-agent'],
        getAppInfo,
        runtime: (target) => ({
          ...base.runtime(target),
          request: (async (path: string) => (path === '/openapi.json' ? { paths: {} } : [])) as ReturnType<HubClient['runtime']>['request'],
        }),
        listTraces,
        listEvalRuns: async (agent) => ({
          schema: 'eval-runs-list/v1',
          agent,
          runs: [],
          notes: [],
        }),
      });

    renderRoutesAt(`/agents/case-agent${ADK_INSPECTOR_ROUTE}?env=LOCAL`);
    await waitFor(() => expect(getAppInfo).toHaveBeenCalled());
    // Target passed to getAppInfo must not have env='LOCAL'.
    const firstTarget = getAppInfo.mock.calls[0]?.[0];
    expect(typeof firstTarget === 'string' || !firstTarget?.env).toBe(true);
    await waitFor(() => expect(listTraces).toHaveBeenCalled());
    expect(listTraces.mock.calls[0]?.[1]?.env).toBe('local');
  });

  it('formats deployed environment labels with envLabelOf in inspectorVersionOptions while keeping raw wire keys', () => {
    const opts = inspectorVersionOptions(
      'checkout_assistant',
      [
        {
          id: 'd-dev',
          target: 'cloud_run',
          region: 'us-central1',
          project: 'p',
          resourceName: 'svc-dev',
          displayName: 'svc-dev',
          labels: { env: 'dev' },
          state: 'ready',
          matchesApp: true,
        },
        {
          id: 'd-stg',
          target: 'cloud_run',
          region: 'us-central1',
          project: 'p',
          resourceName: 'svc-stg',
          displayName: 'svc-stg',
          labels: { env: 'staging', revision: 'rev-7' },
          state: 'ready',
          matchesApp: true,
        },
      ],
      { hasLocal: false, isFixture: false },
    );
    expect(opts.map((o) => [o.value, o.label])).toEqual([
      ['staging', 'Staging (rev-7)'],
      ['dev', 'Development'],
    ]);

    const fallback = inspectorVersionOptions('checkout_assistant', [], { hasLocal: false, defaultEnv: 'prod', isFixture: false });
    expect(fallback.map((o) => [o.value, o.label])).toEqual([['prod', 'Production']]);
  });

  it('opens truncation tooltips on keyboard focus for cut agent and tool node titles on the graph', async () => {
    const sw = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth');
    const cw = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get: () => 300 });
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 120 });
    try {
      const longAgent = 'a_very_long_sub_agent_name_for_truncation';
      const longTool = 'translate_message_into_pirate_slang_with_details';
      const base = createFakeHubClient();
      testHubClient = createFakeHubClient({
          transport: 'http',
          listAgents: async () => ({
            schema: 'agents-list/v1',
            rows: [
              {
                agent: 'pirate-trunc',
                target: 'local',
                where: '/tmp/pirate-trunc',
                state: 'linked',
                you_can: ['view', 'build'],
                stage: 'Build',
                framework: 'google-adk',
                protocols: ['adk'],
              },
            ],
          }),
          listApps: async () => ['pirate-trunc'],
          getAgentGraph: async () => ({
            schema_version: 'agent-graph/v1',
            app: 'pirate-trunc',
            root_name: longAgent,
            framework: 'adk',
            layout: 'tree',
            entry: longAgent,
            nodes: [
              {
                id: longAgent,
                kind: 'agent',
                model: 'gemini-2.5-flash-lite',
                tools: [{ name: longTool, description: 'Long tool' }],
              },
            ],
            edges: [],
            provenance: { source: 'introspection', completeness: 'full' },
          }),
          getAppInfo: async () => ({
            name: 'pirate-trunc',
            rootAgentName: longAgent,
            agents: {
              [longAgent]: {
                name: longAgent,
                type: 'LlmAgent',
                model: 'gemini-2.5-flash-lite',
                tools: [{ functionDeclarations: [{ name: longTool, description: 'Long tool' }] }],
                subAgents: [],
              },
            },
          }),
          runtime: (target) => ({
            ...base.runtime(target),
            request: (async (path: string) => (path === '/openapi.json' ? { paths: {} } : [])) as ReturnType<HubClient['runtime']>['request'],
          }),
          listTraces: async (agent) => ({
            schema: 'trace-list/v1',
            agent,
            env: 'local',
            source: 'local',
            content_captured: true,
            bigquery_provisioned: false,
            traces: [],
          }),
          listEvalRuns: async (agent) => ({ schema: 'eval-runs-list/v1', agent, runs: [], notes: [] }),
        });

      renderRoutesAt(`/agents/pirate-trunc${ADK_INSPECTOR_ROUTE}`);
      const agentBtn = await waitFor(() => {
        const el = document.getElementById(`adk-graph-node-agent-${longAgent}`);
        expect(el).not.toBeNull();
        return el!;
      });
      expect(agentBtn.querySelector('[data-sdk-pattern="truncated-text"]')).not.toBeNull();
      vi.spyOn(agentBtn, 'matches').mockImplementation((sel) => sel === ':focus-visible');
      fireEvent.pointerDown(agentBtn, { button: 2 });
      fireEvent.focus(agentBtn);
      expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(longAgent);
      fireEvent.blur(agentBtn);
      expect(document.querySelector('[role="tooltip"]')).toBeNull();

      const toolBtn = document.querySelector<HTMLButtonElement>('[data-node="tool"]')!;
      expect(toolBtn.querySelector('[data-sdk-pattern="truncated-text"]')).not.toBeNull();
      vi.spyOn(toolBtn, 'matches').mockImplementation((sel) => sel === ':focus-visible');
      fireEvent.focus(toolBtn);
      expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(longTool);
      fireEvent.blur(toolBtn);
      expect(document.querySelector('[role="tooltip"]')).toBeNull();
    } finally {
      if (sw) Object.defineProperty(HTMLElement.prototype, 'scrollWidth', sw);
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollWidth;
      if (cw) Object.defineProperty(HTMLElement.prototype, 'clientWidth', cw);
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth;
    }
  });

  it('omits invented token estimates and seeded revisions on a live HTTP hub and in hub builds (#1993)', async () => {
    const sampleTool = { name: 'lookup_order', description: 'Look up an order. Args: order_id: Order ref.' };
    try {
      for (const client of [new HttpHubClient('/api/v1'), createFakeHubClient({ transport: 'http' })]) {
        const isFixture = isFixtureTransport(client);
        expect(toolSchemaTokens(sampleTool, isFixture)).toBeNull();
        expect(inspectorVersionOptions('billing_assistant', [], { isFixture })).toEqual([{ value: 'local', label: 'Local code', icon: 'code' }]);
      }

      vi.stubGlobal('__ACC_DEMO__', false);
      testHubClient = undefined;
      expect(toolSchemaTokens(sampleTool, true)).toBeNull();
      vi.unstubAllGlobals();

      const base = createFakeHubClient();
      const liveClient = withHubOverrides(new HttpHubClient('/api/v1'), {
        listAgents: async () => ({
          schema: 'agents-list/v1',
          rows: [
            {
              agent: 'live_order_bot',
              target: 'local',
              where: '/tmp/live_order_bot',
              state: 'linked',
              you_can: ['view', 'build'],
              stage: 'Build',
              framework: 'google-adk',
              protocols: ['adk'],
            },
          ],
        }),
        listApps: async () => ['live_order_bot'],
        getAgentGraph: async () => ({
          schema_version: 'agent-graph/v1',
          app: 'live_order_bot',
          root_name: 'live_order_bot',
          framework: 'adk',
          layout: 'tree',
          entry: 'live_order_bot',
          nodes: [
            {
              id: 'live_order_bot',
              kind: 'agent',
              model: 'gemini-2.5-flash',
              instruction: 'Answer order questions clearly.',
              tools: [{ name: sampleTool.name, description: sampleTool.description }],
            },
          ],
          edges: [],
          provenance: { source: 'introspection', completeness: 'full' },
        }),
        getAppInfo: async () => ({
          name: 'live_order_bot',
          rootAgentName: 'live_order_bot',
          agents: {
            live_order_bot: {
              name: 'live_order_bot',
              type: 'LlmAgent',
              model: 'gemini-2.5-flash',
              instruction: 'Answer order questions clearly.',
              tools: [{ functionDeclarations: [sampleTool] }],
              subAgents: [],
            },
          },
        }),
        runtime: (target) => ({
          ...base.runtime(target),
          request: (async (path: string) => (path === '/openapi.json' ? { paths: {} } : [])) as ReturnType<HubClient['runtime']>['request'],
        }),
        listTraces: async (agent) => ({
          schema: 'trace-list/v1',
          agent,
          env: 'local',
          source: 'local',
          content_captured: true,
          bigquery_provisioned: false,
          traces: [],
        }),
        listEvalRuns: async (agent) => ({ schema: 'eval-runs-list/v1', agent, runs: [], notes: [] }),
      });
      testHubClient = liveClient;

      const syntheticToolNode = {
        kind: 'tool' as const,
        id: 'tool:live_order_bot:lookup_order',
        name: 'lookup_order',
        owner: 'live_order_bot',
        parentId: 'agent:live_order_bot',
        tool: sampleTool,
        depth: 1,
        x: 0,
        y: 0,
        w: 100,
        h: 40,
      };
      expect(fixedCostForNode(syntheticToolNode, undefined, isFixtureTransport(liveClient))).toBeNull();

      renderRoutesAt(`/agents/live_order_bot${ADK_INSPECTOR_ROUTE}`);
      await waitFor(() => {
        expect(document.getElementById('adk-inspector-tool-row-lookup_order')).toBeTruthy();
      });

      expect(document.getElementById('adk-inspector-fixed-cost')).toBeNull();
      const toolRowText = document.getElementById('adk-inspector-tool-row-lookup_order')!.textContent ?? '';
      expect(toolRowText).toContain('1 arg');
      expect(toolRowText).not.toMatch(/\btok\b/);

      fireEvent.click(document.getElementById('adk-inspector-tool-row-lookup_order')!, { detail: 1 });
      await waitFor(() => expect(document.querySelector('[data-acc-panel-views] > [inert]')).toBeNull());
      expect(document.getElementById('adk-inspector-node-name')?.textContent).toBe('lookup_order');
      expect(document.getElementById('adk-inspector-fixed-cost')).toBeNull();
      expect(document.getElementById('adk-inspector-tool-arg-order_id')).toBeTruthy();
    } finally {
      vi.unstubAllGlobals();
      testHubClient = undefined;
    }
  });

  it('skips local runtime listApps and listSessions when local_runtime_supported is false', async () => {
    const listApps = vi.fn(async () => ['ts-demo']);
    const listSessions = vi.fn(async () => []);
    const base = createFakeHubClient();
    testHubClient = createFakeHubClient({
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [
          {
            agent: 'ts-demo',
            target: 'local',
            where: '/tmp/ts-demo',
            state: 'linked',
            you_can: ['view', 'build'],
            stage: 'Build',
            language: 'typescript',
            local_runtime_supported: false,
          },
        ],
      }),
      getInfo: async () => ({
        ...base.getInfo(),
        runtimes: [
          {
            agent: 'ts-demo',
            repo: '/tmp/ts-demo',
            reachable: false,
            routes: [],
            harness: false,
            debug_trace: false,
            language: 'typescript',
            local_runtime_supported: false,
          },
        ],
      }),
      getAgentGraph: async () => ({
        schema_version: 'agent-graph/v1',
        app: 'ts-demo',
        root_name: 'ts-demo',
        framework: 'adk',
        layout: 'tree',
        entry: 'ts-demo',
        nodes: [{ id: 'ts-demo', kind: 'agent' }],
        edges: [],
        provenance: { source: 'runtime_api', completeness: 'full' },
      }),
      listApps,
      listRuntimeApps: listApps,
      listSessions,
      listTraces: async (agent) => ({
        schema: 'trace-list/v1',
        agent,
        env: 'local',
        source: 'local',
        content_captured: false,
        bigquery_provisioned: false,
        traces: [],
      }),
      listEvalRuns: async (agent) => ({ schema: 'eval-runs-list/v1', agent, runs: [], notes: [] }),
    });
    try {
      renderRoutesAt(`/agents/ts-demo${ADK_INSPECTOR_ROUTE}`);
      await waitFor(() => {
        expect(document.getElementById('adk-graph-node-agent-ts-demo')).toBeTruthy();
      });
      await new Promise((r) => setTimeout(r, 20));
      expect(listApps).not.toHaveBeenCalled();
      expect(listSessions).not.toHaveBeenCalled();
    } finally {
      testHubClient = undefined;
    }
  });
});
