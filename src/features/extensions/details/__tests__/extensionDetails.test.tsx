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

// Extension details, order, pins and notices: the details page's two states, its CLI modal, About, the Agents tab and its landing, and the shared order,
// pin and notice owners.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { keys } from '../../../../platform/core/state.ts';
import { PlatformQueryProvider, type HubClient } from '../../../../platform/query/index.ts';
import { setAgentsListForTests } from '../../../../platform/fleet/useHubAgents.ts';
import { resetAccModeForTests, setAccHostOverride } from '../../../../platform/shared/mode.ts';
import { setSessionReadOnly } from '../../../../platform/shared/readOnlyStore.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { isFixtureTransport } from '../../../../hub/index.ts';
import { ExtensionHostProvider, createExtensionHost, type ExtensionHost } from '../../../../platform/extensions/index.ts';
import type { ExtensionSpec } from '../../../../platform/extensions/spec.ts';
import {
  getExtensionLayout,
  orderExtensions,
  pinnedExtensions,
  resetExtensionLayoutForTests,
  setExtensionOrder,
  setExtensionPinned,
  toggleExtensionPin,
} from '../../../../platform/extensions/extensionLayout.ts';
import { canonicalExtensionId } from '../../../../platform/extensions/marketplace.ts';
import { noticeOf, noticeTotal } from '../../catalog/extensionNotices.ts';
import { extensionIdOfPath, useExtensionPageNameOf } from '../../../../platform/extensions/extensionPageName.ts';
import { breadcrumbTrail } from '../../../navigation/breadcrumbTrail.ts';
import { ExtensionDetailsPage } from '../ExtensionDetailsPage.tsx';
import { ExtensionAgentsList, type AgentsTable } from '../ExtensionAgentsTab.tsx';
import type { AgentRow, ExtensionBindingsDoc } from '../../../../hub/index.ts';
import { CrumbBack } from '../../../../ui/shared/testing/crumbBack.tsx';
import { useBreadcrumbSubviewOf } from '../../../../ui/shared/tabs/breadcrumbSubview.ts';
import {
  ACC_EXT_ADD,
  ACC_EXT_AGENTS_EMPTY_TITLE,
  ACC_EXT_AGENTS_NEW_EMPTY_TITLE,
  ACC_EXT_ENABLE_FIRST,
  ACC_EXT_ENABLE_MORE,
  ACC_EXT_REMOVE,
  ACC_EXT_SETTINGS,
  ACC_EXT_TAB_AGENTS,
  ACC_PAGE_ABOUT_ITEM,
  ACC_EXT_PINNED_TAB_OPEN,
  accExtNotFoundTitle,
  accExtPinTabLabel,
  accExtPinnedTabToast,
  accExtUnpinTabLabel,
} from '../../../../copy.ts';
import { toast } from '../../../../sdk/patterns/toast/toastStore.ts';

/** A test can give one extension a settings hook (no sample extension has one): the real toolbar items, that one flagged. */
const toolbar = vi.hoisted(() => ({ settingsFor: null as string | null, bindingsFor: null as string | null }));
vi.mock('../../toolbar/extToolbarModel.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../toolbar/extToolbarModel.ts')>();
  return {
    ...real,
    useToolbarExtensions: () => {
      const result = real.useToolbarExtensions();
      if (!toolbar.settingsFor && !toolbar.bindingsFor) return result;
      return {
        ...result,
        items: result.items.map((i) => ({
          ...i,
          ...(toolbar.settingsFor && (i.id === toolbar.settingsFor || i.aliases.includes(toolbar.settingsFor)) ? { hasSettingsHook: true } : {}),
          ...(toolbar.bindingsFor && (i.id === toolbar.bindingsFor || i.aliases.includes(toolbar.bindingsFor)) ? { hasBindingsHook: true } : {}),
        })),
      };
    },
  };
});

/** The agents table, as a list of names and its add action: the page takes the real one from its route. */
const Table: AgentsTable = ({ id, byAgent, addAction, onOpen }) => (
  <ul id={id}>
    {addAction && (
      <li>
        <button id={addAction.id} type="button" aria-label={addAction.label} onClick={addAction.onClick} />
      </li>
    )}
    {[...byAgent.keys()].map((a) => (
      <li key={a} data-agent-row={a}>
        <button type="button" onClick={() => onOpen(a)}>
          {a}
        </button>
      </li>
    ))}
  </ul>
);

const Where: React.FC = () => {
  const loc = useLocation();
  const sub = useBreadcrumbSubviewOf();
  return (
    <>
      <output data-testid="where">{`${loc.pathname}${loc.search}`}</output>
      <output data-testid="subview-label">{sub?.label ?? ''}</output>
      <CrumbBack />
    </>
  );
};

let testHubClient: HubClient = createFakeHubClient();

function makeSpec(
  id: string,
  displayName: string,
  opts: { installed?: boolean; scope?: 'user' | 'project'; tier?: ExtensionSpec['tier']; version?: string; description?: string; project?: string } = {},
): ExtensionSpec {
  const installed = opts.installed ?? true;
  const scope = opts.scope ?? 'user';
  return {
    id,
    name: id,
    displayName,
    version: opts.version ?? '1.0.0',
    tier: opts.tier ?? 'partner',
    manifest: { schema: 'agents-cli-extension/v1alpha1', name: id },
    packageSource: `pypi:${id}`,
    description: opts.description ?? `${displayName} description`,
    icon: 'extension',
    installed,
    enabled: installed,
    renderMode: 'a2ui',
    scope,
    extensionRoot: scope === 'project' ? `./extensions/${id}` : `~/.config/agents-cli/extensions/${id}`,
    tabKind: 'bundle',
    readCommands: [],
    writeCommands: [],
    commands: {},
    tabs: [],
    cliCommands: [],
    overrides: {},
    installs: installed
      ? [{ name: id, source: `pypi:${id}`, ref: opts.version ?? '1.0.0', sha: '0'.repeat(40), scope, ...(opts.project ? { project: opts.project } : {}) }]
      : [],
    manifestYaml: '',
  };
}

const defaultHost = () =>
  createExtensionHost({
    initialExtensions: [
      makeSpec('partner-ext', 'Partner Telemetry & Evals', { installed: false, version: '2.1.0', description: 'Send spans to Partner Telemetry.' }),
      makeSpec('example-channels', 'Example Channels', { installed: true, scope: 'project', project: 'billing_assistant', description: 'Publish an agent to chat.' }),
      makeSpec('example-runtime', 'Example Runtime', { installed: true, scope: 'user', description: 'Sandboxed runtime pool.' }),
      makeSpec('example-extra', 'Example Extra', { installed: true, scope: 'user', description: 'Additional quality extension.' }),
    ],
  });

function renderAt(path: string, host: ExtensionHost = defaultHost()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false, staleTime: Infinity } } });
  client.setQueryData(keys.apps, ['billing_assistant', 'incident_responder', 'support_agent']);
  setAgentsListForTests({ schema: 'agents-list/v1', rows: [] }, { client: testHubClient, queryClient: client });
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={client}>
      <ExtensionHostProvider host={host}>
        <ThemeProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/extensions/:extension" element={<ExtensionDetailsPage agentsTable={Table} />} />
              <Route path="*" element={null} />
            </Routes>
            <Where />
          </MemoryRouter>
        </ThemeProvider>
      </ExtensionHostProvider>
    </PlatformQueryProvider>,
  );
}

beforeEach(() => {
  resetAccModeForTests();
  resetExtensionLayoutForTests();
});

afterEach(() => {
  cleanup();
  toolbar.settingsFor = null;
  toolbar.bindingsFor = null;
  testHubClient = createFakeHubClient();
  resetAccModeForTests();
  resetExtensionLayoutForTests();
});

describe('order and pins (`extensionLayout.ts`)', () => {
  const items = ['harbor', 'partner-ext', 'ax-substrate', 'agent-channels'].map((id) => ({ id, name: id }));
  const idOf = (i: { id: string }) => i.id;
  const nameOf = (i: { name: string }) => i.name;

  it('puts the dragged order first and the rest A to Z, and draws pins in that order', () => {
    expect(orderExtensions(items, { order: [] }, idOf, nameOf).map(idOf)).toEqual(['agent-channels', 'ax-substrate', 'harbor', 'partner-ext']);
    setExtensionOrder(['harbor', 'partner-ext']);
    const ordered = orderExtensions(items, getExtensionLayout(), idOf, nameOf);
    expect(ordered.map(idOf)).toEqual(['harbor', 'partner-ext', 'agent-channels', 'ax-substrate']);
    const installed = items.map(idOf);
    expect(toggleExtensionPin('ax-substrate', installed)).toBe('pinned');
    expect(toggleExtensionPin('harbor', installed)).toBe('pinned');
    expect(toggleExtensionPin('partner-ext', installed)).toBe('pinned');
    expect(pinnedExtensions(ordered, getExtensionLayout(), idOf).map(idOf)).toEqual(['harbor', 'partner-ext', 'ax-substrate']);
    expect(toggleExtensionPin('agent-channels', installed)).toBe('pinned');
    expect(pinnedExtensions(ordered, getExtensionLayout(), idOf).map(idOf)).toEqual(['harbor', 'partner-ext', 'agent-channels', 'ax-substrate']);
    setExtensionPinned('harbor', false, ['harbor', 'partner-ext', 'agent-channels']);
    expect(getExtensionLayout().pinned).toEqual(['partner-ext', 'agent-channels']);
    setExtensionPinned('harbor', true, ['harbor', 'partner-ext', 'agent-channels']);
    expect(pinnedExtensions(orderExtensions(items, getExtensionLayout(), idOf, nameOf), getExtensionLayout(), idOf).map(idOf)).toEqual(['harbor', 'partner-ext', 'agent-channels']);
    expect(toggleExtensionPin('harbor', installed)).toBe('unpinned');
  });

  it('keys every name an extension goes by to one id', () => {
    expect(canonicalExtensionId('adk')).toBe('adk');
    expect(canonicalExtensionId('partner-ext')).toBe('partner-ext');
  });
});

describe('notices (`extensionNotices.ts`)', () => {
  it('counts agents with issues and approvals waiting, one for a bare flag, none for nothing', () => {
    expect(noticeOf({ badgeCount: 2, issueAgents: 1, attentionLevel: 'warn', attentionReason: '1 agent with issues' })).toMatchObject({ count: 3, level: 'warn' });
    expect(noticeOf({ badgeCount: 0, issueAgents: 0, attentionLevel: 'error', attentionReason: null })).toMatchObject({ count: 1, level: 'error' });
    expect(noticeOf({ badgeCount: 0, issueAgents: 0, attentionLevel: 'ok', attentionReason: null })).toBeNull();
    const notices = new Map([
      ['partner-ext', { count: 2, level: 'warn' as const, reason: 'a', issueAgents: 2, waiting: 0 }],
      ['example-runtime', { count: 1, level: 'error' as const, reason: 'b', issueAgents: 1, waiting: 0 }],
    ]);
    expect(noticeTotal(notices, ['partner-ext'])).toMatchObject({ count: 2, level: 'warn' });
    expect(noticeTotal(notices, ['partner-ext', 'example-runtime'])).toMatchObject({ count: 3, level: 'error' });
    expect(noticeTotal(notices, ['other'])).toBeNull();
  });
});

describe('the details page before install ([extension details], 2.1)', () => {
  it('draws the card lockup with no tag, the overview and the facts, Add extension, and nothing about agents', () => {
    renderAt('/extensions/partner-ext');
    const h1 = screen.getByRole('heading', { level: 1 });
    expect(h1.textContent).toBe('Partner Telemetry & Evals');
    expect(document.querySelector('[data-ext-tile="page"]')).toBeTruthy();
    expect(document.querySelector('[data-sdk-part="page-header-byline"]')?.textContent).toContain('Unverified');
    expect(document.querySelector('[id$="-tag"]')).toBeNull();
    expect(document.querySelectorAll('[data-page-header-divider]')).toHaveLength(1);
    expect(document.getElementById('acc-ext-details-overview-description')?.textContent).toContain('Send spans to Partner Telemetry.');
    expect(document.querySelector('[data-ext-fact="Version"]')?.textContent).toBe('v2.1.0');
    expect(screen.getByRole('button', { name: ACC_EXT_ADD })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: ACC_EXT_TAB_AGENTS })).toBeNull();
    expect(document.querySelector('[data-ext-agents]')).toBeNull();
  });

  it('opens the CLI modal with the command when only the terminal can add it, and Done dismisses it', () => {
    testHubClient = createFakeHubClient({ transport: 'http' });
    renderAt('/extensions/partner-ext');
    fireEvent.click(screen.getByRole('button', { name: ACC_EXT_ADD }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/agents-cli extension add/)).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: /Copy command/ })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('adding and removing in the UI, where the hub can make the change (2.1, 2.2)', () => {
  it('adds the extension on the page (it turns to the installed state), and removes it with the Undo toast', async () => {
    expect(isFixtureTransport(testHubClient)).toBe(true);
    const host = defaultHost();
    renderAt('/extensions/partner-ext', host);
    fireEvent.click(screen.getByRole('button', { name: ACC_EXT_ADD }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(host.getState().extensions.find((e) => e.id === 'partner-ext')?.installed).toBe(true);
    fireEvent.click(await screen.findByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: ACC_EXT_REMOVE }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(host.getState().extensions.find((e) => e.id === 'partner-ext')?.installed).toBe(false);
    expect(await screen.findByRole('button', { name: ACC_EXT_ADD })).toBeTruthy();
  });
});

describe('the trail names the page as its title does', () => {
  const NameProbe: React.FC<{ id: string }> = ({ id }) => <output data-testid="crumb-name">{useExtensionPageNameOf(id) ?? ''}</output>;

  it('hands the page\'s own name to the breadcrumb while it shows, and the leaf reads it (`Home / Extensions / <name>`)', () => {
    const { unmount } = render(
      <>
        <NameProbe id="partner-ext" />
      </>,
    );
    expect(screen.getByTestId('crumb-name').textContent).toBe('');
    unmount();
    renderAt('/extensions/partner-ext');
    render(<NameProbe id="partner-ext" />);
    expect(screen.getByTestId('crumb-name').textContent).toBe('Partner Telemetry & Evals');
    expect(extensionIdOfPath('/extensions/partner-ext')).toBe('partner-ext');
    expect(extensionIdOfPath('/extensions')).toBeNull();
    const leaf = breadcrumbTrail({ mode: 'builder', path: '/extensions/example-runtime', search: '', extensionLabel: 'Example Runtime' }).at(-1);
    expect(leaf?.label).toBe('Example Runtime');
  });
});

describe('the details page once installed ([extension details], 2.2 and 2.3)', () => {
  it('keeps the header with the pin alone, puts Remove extension in More, and renders Agents and About tabs', () => {
    renderAt('/extensions/example-channels');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Example Channels');
    expect(screen.queryByRole('button', { name: ACC_EXT_REMOVE })).toBeNull();
    expect(screen.queryByRole('button', { name: ACC_EXT_SETTINGS })).toBeNull();
    expect(screen.queryByRole('button', { name: ACC_EXT_ADD })).toBeNull();
    expect(document.querySelector('[data-sdk-part="page-header-row"]')?.querySelectorAll('button').length).toBe(2);
    expect(document.querySelector('[data-ext-hero]')).toBeNull();
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([ACC_EXT_TAB_AGENTS, ACC_PAGE_ABOUT_ITEM]);
    expect(screen.getByRole('tabpanel')).toBeTruthy();
    expect(document.querySelector('[data-ext-agents]')).toBeTruthy();
    expect(document.querySelectorAll('[data-page-header-divider]')).toHaveLength(1);
    fireEvent.click(document.getElementById('acc-ext-details-more')!);
    const rows = within(screen.getByRole('menu')).getAllByRole('menuitem');
    expect(rows.map((r) => r.textContent?.replace(/^(info|delete)/, ''))).toEqual([ACC_EXT_REMOVE]);
    fireEvent.click(screen.getByRole('tab', { name: ACC_PAGE_ABOUT_ITEM }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('where').textContent).toBe('/extensions/example-channels?tab=about');
    expect(document.getElementById('acc-ext-details-overview-description')?.textContent).toContain('Publish an agent to chat.');
    expect(document.querySelector('[data-ext-fact="Developer"]')).toBeTruthy();
    expect(screen.queryByRole('button', { name: ACC_EXT_ADD })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: ACC_EXT_TAB_AGENTS }));
    expect(screen.getByTestId('where').textContent).toBe('/extensions/example-channels?tab=agents');
    expect(document.querySelector('[data-ext-agents]')).toBeTruthy();
  });

  it('redirects legacy ?view=about to ?tab=about inline while keeping More items unchanged', () => {
    renderAt('/extensions/example-channels?tab=agents&view=about');
    expect(screen.getByTestId('where').textContent).toBe('/extensions/example-channels?tab=about');
    expect(document.getElementById('acc-ext-details-overview')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: ACC_EXT_TAB_AGENTS }));
    expect(screen.getByTestId('where').textContent).toBe('/extensions/example-channels?tab=agents');
    expect(document.querySelector('[data-ext-agents]')).toBeTruthy();
  });

  it('puts Settings before Remove extension in More for an extension with settings', () => {
    toolbar.settingsFor = 'example-channels';
    renderAt('/extensions/example-channels');
    expect(screen.queryByRole('button', { name: ACC_EXT_SETTINGS })).toBeNull();
    fireEvent.click(document.getElementById('acc-ext-details-more')!);
    const rows = within(screen.getByRole('menu')).getAllByRole('menuitem');
    expect(rows.map((r) => r.textContent?.replace(/^(info|settings|delete)/, ''))).toEqual([ACC_EXT_SETTINGS, ACC_EXT_REMOVE]);
    fireEvent.click(screen.getByRole('menuitem', { name: ACC_EXT_SETTINGS }));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('pins as a tab with no limit: the toast names the tab and opens it, a fourth pin lands, and the pin unpins', () => {
    const shown = vi.spyOn(toast, 'show');
    const host = defaultHost();
    act(() => host.installExtension('partner-ext'));
    renderAt('/extensions/example-channels', host);
    fireEvent.click(screen.getByRole('button', { name: accExtPinTabLabel('Example Channels') }));
    expect(getExtensionLayout().pinned).toEqual(['example-channels']);
    const [message, options] = shown.mock.calls[0] as [string, { action: { label: string; onClick: () => void } }];
    expect(message).toBe(accExtPinnedTabToast('Example Channels'));
    expect(options.action.label).toBe(ACC_EXT_PINNED_TAB_OPEN);
    act(() => options.action.onClick());
    expect(screen.getByTestId('where').textContent).toBe('/?view=ext-example-channels');
    shown.mockRestore();
    cleanup();
    act(() => {
      toggleExtensionPin('example-extra', ['example-channels', 'example-extra', 'example-runtime', 'partner-ext']);
      toggleExtensionPin('example-runtime', ['example-channels', 'example-extra', 'example-runtime', 'partner-ext']);
    });
    renderAt('/extensions/partner-ext', host);
    const pin = screen.getByRole('button', { name: accExtPinTabLabel('Partner Telemetry & Evals') });
    expect(pin.getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(pin);
    expect(getExtensionLayout().pinned).toEqual(['example-channels', 'example-extra', 'example-runtime', 'partner-ext']);
    const unpin = screen.getByRole('button', { name: accExtUnpinTabLabel('Partner Telemetry & Evals') });
    expect(unpin.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(unpin);
    expect(getExtensionLayout().pinned).not.toContain('partner-ext');
  });

  it('on no agent yet, the empty state holds the one way to enable it; with agents, the icon-only add ends the header run', () => {
    const calls: string[] = [];
    const model = { kind: 'some' as const, enabled: ['alpha'], candidates: ['beta'] };
    const props = { id: 'x', name: 'Partner Telemetry & Evals', table: Table, pending: false, model, onOpenAgent: () => undefined, onEnableMore: () => calls.push('enable') };
    const { unmount } = render(
      <MemoryRouter>
        <ExtensionAgentsList {...props} rows={[]} />
      </MemoryRouter>,
    );
    expect(screen.getByText(ACC_EXT_AGENTS_EMPTY_TITLE)).toBeTruthy();
    expect(document.getElementById('x-enable-more')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: ACC_EXT_ENABLE_FIRST }));
    expect(calls).toEqual(['enable']);
    unmount();
    const row = { agent: 'alpha', target: 'agent_engine', where: 'acme / us-central1', state: 'serving', env: 'prod', ref: 'abcdef1', you_can: [], stage: 'Prod' } as unknown as AgentRow;
    render(
      <MemoryRouter>
        <ExtensionAgentsList {...props} rows={[row]} />
      </MemoryRouter>,
    );
    expect(screen.queryByText(ACC_EXT_AGENTS_EMPTY_TITLE)).toBeNull();
    expect(document.querySelector('[data-agent-row="alpha"]')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: ACC_EXT_ENABLE_MORE }));
    expect(calls).toEqual(['enable', 'enable']);
  });

  it("puts the extension's own New agent in the header of the agents table, or in the empty state alone", () => {
    const calls: string[] = [];
    const model = { kind: 'owned' as const, enabled: ['alpha'], candidates: [] };
    const add = { id: 'x-new-agent', label: 'New agent', onClick: () => calls.push('new') };
    const props = { id: 'x', name: 'Substrate', table: Table, pending: false, model, add, onOpenAgent: () => undefined };
    const { unmount } = render(
      <MemoryRouter>
        <ExtensionAgentsList {...props} rows={[]} />
      </MemoryRouter>,
    );
    expect(screen.getByText(ACC_EXT_AGENTS_NEW_EMPTY_TITLE)).toBeTruthy();
    expect(document.getElementById('x-new-agent')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'New agent' }));
    expect(calls).toEqual(['new']);
    unmount();
    const row = { agent: 'alpha', target: 'agent_engine', where: 'acme / us-central1', state: 'serving', env: 'prod', ref: 'abcdef1', you_can: [], stage: 'Prod' } as unknown as AgentRow;
    render(
      <MemoryRouter>
        <ExtensionAgentsList {...props} rows={[row]} />
      </MemoryRouter>,
    );
    expect(screen.queryByText(ACC_EXT_AGENTS_NEW_EMPTY_TITLE)).toBeNull();
    expect(document.querySelector('[data-agent-row="alpha"]')).toBeTruthy();
    fireEvent.click(document.getElementById('x-new-agent')!);
    expect(calls).toEqual(['new', 'new']);
  });

  it('lands on the Agents tab from a badge (`spot=extension:attention`)', () => {
    renderAt('/extensions/example-runtime?tab=my-usage&spot=extension:attention');
    expect(document.querySelector('[data-ext-agents]')).toBeTruthy();
  });

  it('looks up by id and says so for an unknown extension', () => {
    renderAt('/extensions/example-channels');
    expect(screen.getByTestId('where').textContent).toBe('/extensions/example-channels');
    cleanup();
    renderAt('/extensions/nope');
    expect(screen.getByText(accExtNotFoundTitle('nope'))).toBeTruthy();
  });
});

describe('read-only Manager mode hides mutating extension CTAs and blocks jobs', () => {
  const deployedRows: AgentRow[] = [
    { agent: 'billing_assistant', target: 'cloud_run', where: 'acme / us-central1', state: 'serving', env: 'prod', url: 'https://billing.run.app', ref: 'a1', you_can: ['view', 'deploy'], stage: 'Prod' } as unknown as AgentRow,
    { agent: 'support_agent', target: 'cloud_run', where: 'acme / us-central1', state: 'serving', env: 'prod', url: 'https://support.run.app', ref: 'b1', you_can: ['view', 'deploy'], stage: 'Prod' } as unknown as AgentRow,
  ];
  const bindingsDoc: ExtensionBindingsDoc = {
    schema: 'extension-bindings/v1',
    extension: 'example-channels',
    column: { title: 'Channels' },
    applies_to: 'binds',
    bind: { title: 'Publish an agent', bound: 'Published agents', ready: 'Ready to publish', command: 'agents-cli publish' },
    bindings: [{ agent: 'billing_assistant', summary: 'Slack', status: 'ok' }],
    notes: [],
  };

  function renderWithRows(
    path: string,
    rows: AgentRow[] | null,
    opts?: { bindings?: ExtensionBindingsDoc; host?: ExtensionHost; panels?: boolean },
  ) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    if (rows) client.setQueryData(keys.apps, rows.map((r) => r.agent));
    const hub = opts?.bindings
      ? createFakeHubClient({
          transport: 'http',
          ...(rows === null ? { listAgents: () => new Promise(() => {}) } : {}),
          listExtensions: async () => ({
            schema: 'extension-list/v1',
            extensions: [
              {
                name: 'example-channels',
                description: 'Publish agents to Slack and Google Chat',
                scope: 'user',
                requires: null,
                commands: [{ name: 'hub.bindings', kind: 'add', description: 'Bindings' }],
              },
            ],
            conflicts: [],
            incompatible: [],
            repos: [],
            notes: [],
          }),
          ...(opts.panels
            ? {
                listExtensionPanels: async () => ({
                  schema: 'extension-panels/v1',
                  extension: 'example-channels',
                  panels: [{ extension: 'example-channels', id: 'overview', title: 'Overview', placement: { mode: 'builder' as const } }],
                  panel: null,
                  notes: [],
                }),
                getExtensionPanel: async () => ({
                  schema: 'extension-panels/v1',
                  extension: 'example-channels',
                  panels: [{ extension: 'example-channels', id: 'overview', title: 'Overview', placement: { mode: 'builder' as const } }],
                  panel: { extension: 'example-channels', id: 'overview', title: 'Overview', blocks: [] },
                  notes: [],
                }),
              }
            : {}),
          listExtensionBindings: async () => opts.bindings!,
        })
      : testHubClient;
    if (rows) setAgentsListForTests({ schema: 'agents-list/v1', rows }, { client: hub, queryClient: client });
    return render(
      <PlatformQueryProvider client={hub} queryClient={client}>
        <ExtensionHostProvider host={opts?.host ?? defaultHost()}>
          <ThemeProvider>
            <MemoryRouter initialEntries={[path]}>
              <Routes>
                <Route path="/extensions/:extension" element={<ExtensionDetailsPage agentsTable={Table} />} />
                <Route path="*" element={null} />
              </Routes>
              <Where />
            </MemoryRouter>
          </ThemeProvider>
        </ExtensionHostProvider>
      </PlatformQueryProvider>,
    );
  }

  it('hides Add extension before install in Read-only mode and on a remote host', () => {
    setSessionReadOnly(true);
    renderAt('/extensions/partner-ext');
    expect(screen.queryByRole('button', { name: ACC_EXT_ADD })).toBeNull();
    cleanup();
    resetAccModeForTests();
    setAccHostOverride('remote');
    renderAt('/extensions/partner-ext');
    expect(screen.queryByRole('button', { name: ACC_EXT_ADD })).toBeNull();
  });

  it('hides Remove extension and Enable on more agents in Read-only mode, and ignores ?view=enable', () => {
    setSessionReadOnly(true);
    const host = defaultHost();
    act(() => host.installExtension('partner-ext', 'billing_assistant'));
    renderWithRows('/extensions/partner-ext?view=enable', deployedRows, { host });
    // Ignores ?view=enable in Read-only mode (shows Agents tab instead of the enable picker).
    expect(document.getElementById('acc-ext-details-enable-table')).toBeNull();
    expect(document.getElementById('acc-ext-details-agents')).toBeTruthy();
    expect(screen.queryByRole('button', { name: ACC_EXT_ENABLE_MORE })).toBeNull();
    expect(document.getElementById('acc-ext-details-more')).toBeNull();
  });

  it('allows opening About tab in Read-only mode and hides Remove extension', () => {
    setSessionReadOnly(true);
    const host = defaultHost();
    act(() => host.installExtension('partner-ext', 'billing_assistant'));
    renderWithRows('/extensions/partner-ext?view=about', deployedRows, { host });
    expect(screen.getByTestId('where').textContent).toBe('/extensions/partner-ext?tab=about');
    expect(document.getElementById('acc-ext-details-overview')).toBeTruthy();
    expect(document.getElementById('acc-ext-details-more')).toBeNull();
  });

  it('hides Publish an agent and Ready to publish in local Read-only mode so jobs cannot start', async () => {
    setSessionReadOnly(true);
    toolbar.bindingsFor = 'example-channels';
    renderWithRows('/extensions/example-channels', deployedRows, { bindings: bindingsDoc });
    await waitFor(() => expect(document.querySelector('[data-ext-bound]')).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Publish an agent' })).toBeNull();
    expect(document.getElementById('acc-ext-details-agents-ready')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens JobActionDialog in remote CLI-note mode on a remote host in Builder mode', async () => {
    setAccHostOverride('remote');
    toolbar.bindingsFor = 'example-channels';
    renderWithRows('/extensions/example-channels', deployedRows, { bindings: bindingsDoc });
    await waitFor(() => expect(document.querySelector('[data-ext-bound]')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Publish an agent' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/agents-cli publish/)).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Start' })).toBeNull();
  });

  it('hides the Agents tab when an extension publishes its own pages and serves no agents', async () => {
    const host = createExtensionHost({
      initialExtensions: [
        makeSpec('harness-mgr', 'Harness Manager', { installed: true, scope: 'user', description: 'Local harness workers.' }),
      ],
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    const hub = createFakeHubClient({
      transport: 'http',
      listExtensions: async () => ({
        schema: 'extension-list/v1',
        extensions: [
          {
            name: 'harness-mgr',
            description: 'Local harness workers.',
            scope: 'user',
            requires: null,
            commands: [{ name: 'hub.harness-mgr.panels', kind: 'add', description: 'Panels' }],
          },
        ],
        conflicts: [],
        incompatible: [],
        repos: [],
        notes: [],
      }),
      getSession: async () => ({
        schema: 'hub-session/v1',
        host: 'local',
        signed_in: true,
        credential_source: 'adc_user',
        catalog_projects: [],
        capabilities: { cloud_writes: false },
        extension_entries: [
          {
            extension: 'harness-mgr',
            label: 'Harness Manager',
            mode: 'manager',
            placement: { group: 'home' },
          },
        ],
        extension_hooks: { 'harness-mgr': ['panels', 'status', 'actions'] },
        notes: [],
      }),
      listExtensionPanels: async () => ({
        schema: 'extension-panels/v1',
        extension: 'harness-mgr',
        panels: [
          { extension: 'harness-mgr', id: 'live', title: 'Live workers', placement: { mode: 'manager' }, overview: true },
          { extension: 'harness-mgr', id: 'usage', title: 'Usage', placement: { mode: 'manager' } },
        ],
        panel: null,
        notes: [],
      }),
      getExtensionPanel: async (_ext, panelId) => ({
        schema: 'extension-panels/v1',
        extension: 'harness-mgr',
        panels: [],
        panel: { extension: 'harness-mgr', id: panelId, title: 'Live workers', blocks: [] },
        notes: [],
      }),
    });
    setAgentsListForTests({ schema: 'agents-list/v1', rows: [] }, { client: hub, queryClient: client });

    render(
      <PlatformQueryProvider client={hub} queryClient={client}>
        <ExtensionHostProvider host={host}>
          <ThemeProvider>
            <MemoryRouter initialEntries={['/extensions/harness-mgr']}>
              <Routes>
                <Route path="/extensions/:extension" element={<ExtensionDetailsPage agentsTable={Table} />} />
                <Route path="*" element={null} />
              </Routes>
              <Where />
            </MemoryRouter>
          </ThemeProvider>
        </ExtensionHostProvider>
      </PlatformQueryProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'Live workers' })).toBeTruthy();
      expect(screen.getByRole('tab', { name: 'Usage' })).toBeTruthy();
      expect(screen.getByRole('tab', { name: ACC_PAGE_ABOUT_ITEM })).toBeTruthy();
    });
    expect(screen.queryByRole('tab', { name: ACC_EXT_TAB_AGENTS })).toBeNull();
  });

  it('lists a deployed Agent Runtime row without a url in the binding Agents table and bind dialog', async () => {
    toolbar.bindingsFor = 'example-channels';
    const runtimeRow: AgentRow = {
      agent: 'travel_desk_agent',
      target: 'agent_runtime',
      where: 'acme / us-central1',
      state: 'deployed',
      state_kind: 'serving',
      env: 'prod',
      registered: true,
      you_can: ['view', 'chat'],
    } as AgentRow;
    renderWithRows('/extensions/example-channels', [runtimeRow], {
      bindings: { ...bindingsDoc, bindings: [] },
    });
    await waitFor(() => expect(document.querySelector('[data-ext-bound]')).toBeTruthy());
    expect(document.querySelector('[data-ext-binding-trigger="travel_desk_agent"]')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Publish an agent' }));
    const dialog = screen.getByRole('dialog');
    const agentSelect = within(dialog).getByRole('combobox');
    fireEvent.click(agentSelect);
    expect(await screen.findByRole('option', { name: 'travel_desk_agent' })).toBeTruthy();
  });

  it('hides the header bind CTA while the hub agents list has not loaded and shows it once rows arrive', async () => {
    toolbar.bindingsFor = 'example-channels';
    const { unmount } = renderWithRows('/extensions/example-channels', null, {
      bindings: { ...bindingsDoc, bindings: [] },
      panels: true,
    });
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Overview' })).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Publish an agent' })).toBeNull();
    unmount();

    renderWithRows('/extensions/example-channels', deployedRows, {
      bindings: { ...bindingsDoc, bindings: [] },
      panels: true,
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publish an agent' })).toBeTruthy());
  });

  it('opens a panel (and item) from an extension page table row link, and opens the agent when the link has no panel', async () => {
    const hub = createFakeHubClient({
      transport: 'http',
      listExtensions: async () => ({
        schema: 'extension-list/v1',
        extensions: [
          {
            name: 'example-channels',
            description: 'Publish agents to Slack and Google Chat',
            scope: 'user',
            requires: null,
            commands: [{ name: 'hub.panels', kind: 'add', description: 'Panels' }],
          },
        ],
        conflicts: [],
        incompatible: [],
        repos: [],
        notes: [],
      }),
      listExtensionPanels: async () => ({
        schema: 'extension-panels/v1',
        extension: 'example-channels',
        panels: [{ extension: 'example-channels', id: 'overview-channels', title: 'Overview', placement: { mode: 'builder' } }],
        panel: null,
        notes: [],
      }),
      getExtensionPanel: async () => ({
        schema: 'extension-panels/v1',
        extension: 'example-channels',
        panels: [],
        panel: {
          extension: 'example-channels',
          id: 'overview-channels',
          title: 'Overview',
          blocks: [
            {
              type: 'table',
              title: 'Recent items',
              columns: ['Item'],
              rows: [['Slow replies'], ['Support bot']],
              row_links: [
                { agent: 'ivy', panel: 'insights', item: 'ins-1' },
                { agent: 'ivy', page: 'overview' },
              ],
            },
          ],
        },
        notes: [],
      }),
    });
    const renderPage = () => {
      const host = defaultHost();
      act(() => host.installExtension('example-channels'));
      const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
      setAgentsListForTests({ schema: 'agents-list/v1', rows: deployedRows }, { client: hub, queryClient: client });
      return render(
        <PlatformQueryProvider client={hub} queryClient={client}>
          <ExtensionHostProvider host={host}>
            <ThemeProvider>
              <MemoryRouter initialEntries={['/extensions/example-channels?tab=overview-channels']}>
                <Routes>
                  <Route path="/extensions/:extension" element={<ExtensionDetailsPage agentsTable={Table} />} />
                  <Route path="*" element={null} />
                </Routes>
                <Where />
              </MemoryRouter>
            </ThemeProvider>
          </ExtensionHostProvider>
        </PlatformQueryProvider>,
      );
    };

    renderPage();
    fireEvent.click(await screen.findByText('Slow replies'));
    expect(screen.getByTestId('where').textContent).toBe('/agents/ivy/ext/example-channels/insights?item=ins-1');

    cleanup();
    renderPage();
    fireEvent.click(await screen.findByText('Support bot'));
    expect(screen.getByTestId('where').textContent).toBe('/agents/ivy');
  });
});
