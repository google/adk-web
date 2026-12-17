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

// The mode nav rows' states:
// - A selected row keeps its label's type (`body-small`, no weight swap) and draws its glyph's selected form (`fill`,
//   `art`, or `stroke`).
// - Every enabled row is a hover host (`iconFxHostProps`) whose glyph is live (`LiveIcon`), playing its registry story
//   or holding still on `ICON_FX_DEFAULT` (`timeline` for Traces, `space_dashboard` for extension entries).
// - Dimmed items (`NavRailListItem dimmed`) keep hover motion off (`effect="none"`), while `AccModeNav` draws unusable stages off (disabled, with their reason).
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ModeNav } from '../../../app/ModeNav.tsx';
import { NavRailListItem } from '../NavRailListItem.tsx';
import {
  ACC_NAV_EXTENSIONS_ID,
  ACC_NAV_SETTINGS_ID,
  TopBarEnd,
} from '../../../app/TopBarEnd.tsx';
import { ACC_NAV_SEARCH_ID } from '../../../app/shell/TopBarSearch.tsx';
import { BreadcrumbBand } from '../../../app/shell/BreadcrumbBand.tsx';
import { UiStateProvider } from '../../../contexts/UiStateContext.tsx';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../routes.ts';
import { clearAgentsListCache, type AgentRow } from '../../../hub/index.ts';
import { fixtureSession } from '../../../hub/fixtureSeed.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { ACC_EXTENSIONS_GLYPH, ACC_PANEL_GLYPH } from '../../../platform/core/glyphs.ts';
import { resetArchetypeProbes, setAppHasLocalRepo } from '../../../archetypes/registry.ts';
import { resetAgentTabRulesForTests, setAgentEvalDataOverride } from '../../../platform/extensions/agentTabRules.ts';
import { modeNavFor, modeNavItems } from '../../../features/navigation/navModel.ts';
import { resetAccModeForTests, setAccMode } from '../../../platform/shared/mode.ts';
import { Icon, iconFillForm } from '../../../styles/Icons.tsx';
import { selectedArtFor } from '../../../styles/iconEffects/iconSelectedArt.ts';
import { ICON_FX_REGISTRY, resolveIconEffect } from '../../../styles/iconEffects/iconEffects.ts';
import { ICON_FX_ATTR, ICON_FX_GLYPH_ATTR, ICON_FX_HOST_ATTR } from '../../../styles/iconEffects/iconEffectPlayer.ts';
import { ADK_NAV_DEPLOYMENTS } from '../../../copy.ts';

import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const AGENT_ROWS: AgentRow[] = [
  { agent: 'demo_tools', target: 'cloud_run', env: 'dev', where: 'p / us-central1', state: 'serving', you_can: ['view', 'chat'], stage: 'Dev' },
  { agent: 'coder_agent', target: 'harbor', kind: 'agent', where: 'gs://lab/jobs', state: 'Eval results only', you_can: ['view'], stage: 'Build', extension: 'harbor', extension_label: 'Harbor' },
];

const renderNav = (
  entry: string,
  {
    expanded = true,
    ui = <ModeNav isNavExpanded={expanded} />,
    getSession,
  }: {
    expanded?: boolean;
    ui?: React.ReactNode;
    getSession?: () => ReturnType<typeof fixtureSession>;
  } = {},
) => {
  const client = createFakeHubClient({
    transport: 'http',
    listAgents: async () => ({ schema: 'agents-list/v1', rows: AGENT_ROWS, notes: [] }),
    ...(getSession ? { getSession } : {}),
  });
  testHubClient = client;
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={queryClient}>
      <ThemeProvider>
        <UiStateProvider>
          <MemoryRouter initialEntries={[entry]}>{ui}</MemoryRouter>
        </UiStateProvider>
      </ThemeProvider>
    </PlatformQueryProvider>,
  );
};

const panelRows = () => [...document.querySelectorAll<HTMLElement>('[data-nav-row]')];
const rowId = (r: HTMLElement) => r.getAttribute('data-nav-row') ?? r.id;
const row = (id: string) => panelRows().find((r) => rowId(r) === id)!;
const glyphOf = (r: HTMLElement) => r.querySelector<HTMLElement>('[class*="symbols"]')!;
const labelOf = (r: HTMLElement) => r.querySelector<HTMLElement>('.truncate.w-full')!;
const selectedIds = () => panelRows().filter((r) => r.className.split(' ').includes('bg-ui-surface-dim')).map(rowId);
const filledIds = () => panelRows().filter((r) => r.querySelector('[data-icon-filled]')).map(rowId);
const selectedFormOf = (glyph: string) => (selectedArtFor(glyph, 20) ? 'art' : iconFillForm(glyph));

const METRICS = /\b(?:body|label|title|headline|display)-(?:xsmall|small|medium|large)-emphasized\b|\bfont-(?:thin|light|normal|medium|semibold|bold|extrabold|black)\b/;

beforeEach(() => {
  window.localStorage.clear();
  clearAgentsListCache();
  resetAgentTabRulesForTests();
  resetArchetypeProbes();
  resetAccModeForTests();
  setAccMode('builder');
  setAgentEvalDataOverride('demo_tools', false);
  setAgentEvalDataOverride('coder_agent', true);
  for (const app of ['demo_tools', 'coder_agent']) {
    setAppHasLocalRepo(app, false);
  }
});

afterEach(() => {
  cleanup();
  testHubClient = undefined;
  resetAgentTabRulesForTests();
  resetAccModeForTests();
});

describe('a selected panel row keeps its label\'s type (`[nav icon motion]`)', () => {
  it.each([true, false])('the selected label has the unselected labels\' class and style (open %s)', async (expanded) => {
    renderNav(`/agents/demo_tools${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}`, { expanded });
    await act(async () => {});
    const selected = row('deployments');
    expect(selectedIds()).toEqual(['deployments']);
    for (const other of panelRows().filter((r) => r !== selected)) {
      expect(labelOf(selected).className, rowId(other)).toBe(labelOf(other).className);
      expect(labelOf(selected).getAttribute('style'), rowId(other)).toBe(labelOf(other).getAttribute('style'));
    }
    expect(labelOf(selected).className).not.toMatch(METRICS);
    expect(labelOf(selected).className.split(' ')).toContain('body-small');
    const unselected = new Set(row('datasets').className.split(' '));
    const extra = selected.className.split(' ').filter((c) => !unselected.has(c));
    expect(extra.filter((c) => METRICS.test(c))).toEqual([]);
  });
});

describe('a selected panel row draws its glyph filled (`[nav icon motion]`)', () => {
  it.each(['builder', 'manager'] as const)('%s: only the selected row\'s glyph takes its selected form, and the fill follows the selection', async (mode) => {
    setAccMode(mode);
    // Both modes draw the same agent panel; Manager enters from the Fleet map's link.
    const entry = mode === 'builder' ? `/agents/demo_tools` : `/agents/demo_tools`;
    renderNav(entry);
    await act(async () => {});
    expect(selectedIds()).toEqual(['home']);
    expect(filledIds()).toEqual(['home']);
    expect(glyphOf(row('home')).getAttribute('data-icon-filled')).toBe(selectedFormOf('home'));

    fireEvent.click(row('playground'));
    expect(selectedIds()).toEqual(['playground']);
    expect(filledIds()).toEqual(['playground']);
    const glyph = glyphOf(row('playground'));
    expect(glyph.getAttribute('data-icon-filled')).toBe(selectedFormOf(glyph.textContent!));
  });

  it('the swap is instant: nothing between the row and its glyph carries a transition', async () => {
    renderNav(`/agents/demo_tools${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}`);
    await act(async () => {});
    const r = row('deployments');
    for (let el: HTMLElement | null = glyphOf(r); el && el !== r; el = el.parentElement) {
      expect(el.className, el.outerHTML.slice(0, 80)).not.toMatch(/\btransition\b|\btransition-/);
      expect(el.style.transition).toBe('');
    }
  });
});

describe('every panel row\'s glyph is live (`[nav icon motion]`)', () => {
  it.each([
    ['builder', true],
    ['builder', false],
    ['manager', true],
    ['manager', false],
  ] as const)('%s (open %s): each row is a hover host, and its glyph plays the registry\'s effect or holds still', async (mode, expanded) => {
    setAccMode(mode);
    renderNav(
      mode === 'builder'
        ? `/agents/demo_tools${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}`
        : `/agents/demo_tools`,
      { expanded },
    );
    await act(async () => {});
    const rows = panelRows();
    expect(rows.length).toBeGreaterThanOrEqual(8);
    for (const r of rows) {
      expect(r.tagName, rowId(r)).toBe('BUTTON');
      expect(r.hasAttribute(ICON_FX_HOST_ATTR), rowId(r)).toBe(true);
      const live = r.querySelector<HTMLElement>(`[${ICON_FX_ATTR}]`)!;
      const name = glyphOf(r).textContent!;
      expect(live, rowId(r)).toBeTruthy();
      expect(live.contains(glyphOf(r))).toBe(true);
      expect(live.getAttribute(ICON_FX_GLYPH_ATTR)).toBe(name);
      expect(live.getAttribute(ICON_FX_ATTR), `${rowId(r)} (${name})`).toBe(
        resolveIconEffect(name, undefined, false, glyphOf(r).hasAttribute('data-icon-filled')).effect,
      );
      expect(glyphOf(r).className.split(' ')).toContain('text-[20px]');
    }
    if (mode === 'builder') {
      expect(row('traces').querySelector(`[${ICON_FX_ATTR}]`)!.getAttribute(ICON_FX_ATTR)).toBe('story');
    }
  });

  it.each(['builder', 'manager'] as const)('%s: every modeNavFor glyph has a registry story or deliberate still default', (mode) => {
    const stillByCall = new Set<string>();
    const nav = modeNavFor({
      mode,
      path: mode === 'builder' ? ROUTES.DEV_TOOLS_ADK_HOME : ROUTES.DEV_TOOLS_ADK_FLEET,
      app: 'demo_tools',
    });
    const glyphs = new Set([...modeNavItems(nav).map((s) => s.icon), ACC_EXTENSIONS_GLYPH, 'terminal', 'settings']);
    const missing = [...glyphs].filter(
      (g) => !stillByCall.has(g) && !Object.prototype.hasOwnProperty.call(ICON_FX_REGISTRY, g),
    );
    expect(missing).toEqual([]);
  });

  it('draws unavailable Builder stages off for coder_agent and keeps dimmed NavRailListItem hover motion inert (effect="none")', async () => {
    renderNav(`/agents/coder_agent`);
    await waitFor(() => expect(document.querySelector('[data-nav-row-off="deployments"]')).toBeTruthy());
    expect(document.querySelector('[data-nav-row-off="monitoring"]')).toBeTruthy();
    expect(document.querySelector('[data-nav-row-off="playground"]')).toBeTruthy();
    expect(document.querySelector('[data-nav-row-off="eval-runs"]')).toBeNull();
    expect(row('eval-runs')).toBeTruthy();

    cleanup();
    renderNav(ROUTES.DEV_TOOLS_ADK_HOME, {
      ui: (
        <NavRailListItem
          dimmed
          aria-disabled
          data-nav-row="dimmed"
          navCollapsed={false}
          headline={ADK_NAV_DEPLOYMENTS}
          leadingContent={<Icon className="text-[20px]">deployed_code</Icon>}
        />
      ),
    });
    const r = row('dimmed');
    const live = r.querySelector<HTMLElement>(`[${ICON_FX_ATTR}]`)!;
    expect(live).toBeTruthy();
    expect(live.getAttribute(ICON_FX_ATTR)).toBe('none');
    expect(r.querySelector('[data-icon-fx-layer="extras"]')).toBeNull();
    expect(glyphOf(r).hasAttribute('data-icon-filled')).toBe(false);
    expect(glyphOf(r).className.split(' ')).toContain('text-[20px]');
  });

  it('keeps acc.entries out of the agent left panel (B1: reachable via ⌘K + Extensions)', async () => {
    renderNav(`/agents/demo_tools`, {
      getSession: async () => ({
        ...(await fixtureSession()),
        extension_entries: [{ extension: 'custom_ext', label: 'Custom Ext', mode: 'builder', placement: { group: 'home', after: 'home' } }],
      }),
    });
    await act(async () => {});
    expect(row('home')).toBeTruthy();
    expect(row('entry:builder:custom_ext')).toBeUndefined();
    expect(ACC_PANEL_GLYPH).toBeTruthy();
  });

  it('accessible names stay the labels, a story\'s hidden extras included', async () => {
    renderNav(`/agents/demo_tools`);
    await act(async () => {});
    const echoRows = panelRows().filter((r) => r.querySelector('[data-icon-fx-layer="extras"]'));
    expect(echoRows.length).toBeGreaterThan(0);
    for (const r of echoRows) {
      expect(r.querySelector('[data-icon-fx-layer="extras"]')!.getAttribute('aria-hidden')).toBe('true');
      const label = r.querySelector('span.truncate')!.textContent!;
      expect(screen.getByRole('button', { name: label })).toBe(r);
    }
    expect(screen.getByRole('button', { name: ADK_NAV_DEPLOYMENTS })).toBe(row('deployments'));
  });

  it('top bar Back (arrow_back), Search (search), Extensions (widgets), and Settings (settings) icons host live glyphs', async () => {
    renderNav(ROUTES.DEV_TOOLS_ADK_EXTENSIONS, {
      ui: <BreadcrumbBand end={<TopBarEnd />} />,
    });
    await act(async () => {});
    const back = document.getElementById('acc-breadcrumb-back')!;
    expect(glyphOf(back).textContent).toBe('arrow_back');
    expect(glyphOf(back).style.fontSize).toBe('20px');
    expect(back.querySelector(`[${ICON_FX_ATTR}]`)!.getAttribute(ICON_FX_ATTR)).toBe('story');

    const search = document.getElementById(ACC_NAV_SEARCH_ID)!;
    expect(glyphOf(search).textContent).toBe('search');
    expect(search.querySelector(`[${ICON_FX_ATTR}]`)!.getAttribute(ICON_FX_ATTR)).toBe('story');

    const ext = document.getElementById(ACC_NAV_EXTENSIONS_ID)!;
    expect(glyphOf(ext).textContent).toBe('widgets');
    expect(glyphOf(ext).getAttribute('data-icon-filled')).toBe('fill');
    expect(ext.querySelector(`[${ICON_FX_ATTR}]`)!.getAttribute(ICON_FX_ATTR)).toBe('story');

    const settings = document.getElementById(ACC_NAV_SETTINGS_ID)!;
    expect(glyphOf(settings).textContent).toBe('settings');
    expect(glyphOf(settings).hasAttribute('data-icon-filled')).toBe(false);
    expect(settings.querySelector(`[${ICON_FX_ATTR}]`)!.getAttribute(ICON_FX_ATTR)).toBe('story');
  });
});

describe('source guard: NavRailListItem never pairs a selection flag with a type weight (`[nav icon motion]`)', () => {
  const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../NavRailListItem.tsx');
  const source = fs.readFileSync(file, 'utf8');
  const STATE = '(?:showSelection|isItemSelected|selected|isSelected|active|isActive|current|isCurrent)';

  it('no line, or line pair, switches a type class on selection', () => {
    const sameLine = new RegExp(`\\b${STATE}\\b\\s*(?:\\?|&&)[^,;]*?(?:${METRICS.source})`);
    const endsWithState = new RegExp(`\\b${STATE}\\s*$`);
    const lines = source.split('\n');
    const offenders = lines.flatMap((line, i) => {
      const split = i > 0 && endsWithState.test(lines[i - 1]) && /^\s*(?:\?|&&)/.test(line) && METRICS.test(line);
      return sameLine.test(line) || split ? [`${i + 1}: ${line.trim()}`] : [];
    });
    expect(offenders).toEqual([]);
  });

  it('the row\'s colour classes, which branch on the selection, carry no type class', () => {
    const block = source.match(/const colorClasses = [\s\S]*?;\n/)![0];
    expect(block).toMatch(/showSelection/);
    expect(block).not.toMatch(METRICS);
  });

  it('the dead `filled-icon` class path is gone: a selected glyph is `<LiveIcon filled>`', () => {
    expect(source).not.toMatch(/filled-icon/);
    expect(source).toMatch(/<LiveIcon[\s\S]*?filled=\{showSelection/);
  });
});
