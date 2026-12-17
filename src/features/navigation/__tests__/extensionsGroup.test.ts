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


// The agent panel's Extensions group: only extension
// panels registered by installed extensions appear in one group after Operate, extension by extension in the drawer's
// order, each extension's rows in their own order, with the extension's glyph and no source tag. No placeholder Insights
// row is synthesized when no extension provides one.
import { describe, expect, it } from 'vitest';
import { ROUTES } from '../../../routes.ts';
import { modeNavFor, type ModeNavContext } from '../navModel.ts';
import { agentPanelNavModules } from '../../../platform/extensions/extensionEntries.ts';
import type { AgentPanelEntry } from '../../../hub/index.ts';
import { ACC_NAV_EXTENSIONS_FOOT } from '../../../copy.ts';
import { HAS_OPTIONAL_MODULES } from '../../../hub/testing/index.ts';

const AGENT = 'promo-triage';
const tab = { mode: 'agent' as const, group: 'operate' };
const SUBSTRATE_PANELS: AgentPanelEntry[] = [
  { extension: 'substrate', id: 'budget', title: 'Budget', placement: tab },
  { extension: 'substrate', id: 'activity', title: 'Activity', placement: tab },
  { extension: 'substrate', id: 'tasks', title: 'Runs', placement: tab },
];
const PARTNER_PANEL: AgentPanelEntry = { extension: 'partner-ext', id: 'insights', title: 'Insights', placement: { mode: 'agent', group: 'evaluate' } };

const nav = (panels: AgentPanelEntry[], ctx: Partial<ModeNavContext> = {}) =>
  modeNavFor({
    mode: 'builder',
    app: AGENT,
    path: `/agents/${AGENT}`,
    panelModules: agentPanelNavModules({ agent: AGENT, panels }),
    ...ctx,
  });
const group = (n: ReturnType<typeof nav>) => n.groups.find((g) => g.id === 'extensions')!;
const rowIds = (n: ReturnType<typeof nav>) => group(n).items.map((i) => i.id);

describe("The agent panel's Extensions group", () => {
  it('sits after Operate, labeled Extensions, and holds every extension row whatever group its placement names', () => {
    const n = nav([...SUBSTRATE_PANELS, PARTNER_PANEL], { extensionOrder: ['partner-ext', 'ax-substrate'] });
    expect(n.groups.map((g) => g.id)).toEqual(['home', 'build', 'evaluate', 'ship', 'operate', 'extensions']);
    expect(group(n).label).toBe(ACC_NAV_EXTENSIONS_FOOT);
    expect(n.groups.find((g) => g.id === 'operate')!.items.map((i) => i.id)).toEqual(['traces', 'monitoring']);
    expect(n.groups.find((g) => g.id === 'evaluate')!.items.map((i) => i.id)).toEqual(['eval-runs', 'datasets']);
  });

  it.skipIf(!HAS_OPTIONAL_MODULES)("follows the drawer's order, extension by extension, each extension's rows in their own order (R1.10a, R4.4)", () => {
    const panels = [...SUBSTRATE_PANELS, PARTNER_PANEL];
    expect(rowIds(nav(panels, { extensionOrder: ['partner-ext', 'ax-substrate'] }))).toEqual([
      'panel:insights',
      'panel:budget',
      'panel:activity',
      'panel:tasks',
    ]);
    expect(rowIds(nav(panels, { extensionOrder: ['ax-substrate', 'partner-ext'] }))).toEqual([
      'panel:budget',
      'panel:activity',
      'panel:tasks',
      'panel:insights',
    ]);
  });

  it.skipIf(!HAS_OPTIONAL_MODULES)("draws each row with its extension's glyph and no source tag (R4.2, R4.3)", () => {
    const harborPanel: AgentPanelEntry = { extension: 'harbor', id: 'experiments', title: 'Experiments', placement: { mode: 'agent', group: 'evaluate' } };
    const items = group(nav([...SUBSTRATE_PANELS, harborPanel], { extensionOrder: ['harbor', 'ax-substrate'] })).items;
    expect(items.find((i) => i.id === 'panel:budget')?.icon).toBe('memory');
    expect(items.find((i) => i.id === 'panel:experiments')?.icon).toBe('anchor');
    expect(items.some((i) => 'source' in i)).toBe(false);
  });
});

describe("A panel names its own row icon", () => {
  const panel = (id: string, icon?: string): AgentPanelEntry => ({ extension: 'partner-ext', id, title: id, placement: { mode: 'agent', group: 'evaluate' }, ...(icon ? { icon } : {}) });
  const iconOf = (panels: AgentPanelEntry[], id: string) => group(nav(panels)).items.find((i) => i.id === `panel:${id}`)?.icon;

  it("draws the panel's icon when the icon font has the glyph", () => {
    expect(iconOf([panel('insights', 'insights')], 'insights')).toBe('insights');
    expect(iconOf([panel('graph', 'account_tree')], 'graph')).toBe('account_tree');
  });

  it("draws the extension's icon when the panel names none or a glyph the font lacks", () => {
    const fallback = iconOf([panel('plain')], 'plain');
    expect(fallback).toBe('space_dashboard');
    expect(iconOf([panel('odd', 'no_such_glyph_in_subset')], 'odd')).toBe(fallback);
  });
});

describe('No placeholder Insights row is synthesized when absent (#2166)', () => {
  it('shows an installed extension Insights panel once at the extension position', () => {
    const items = group(nav([...SUBSTRATE_PANELS, PARTNER_PANEL], { extensionOrder: ['ax-substrate', 'partner-ext'] })).items;
    expect(items.filter((i) => i.id === 'panel:insights')).toHaveLength(1);
    expect(items.find((i) => i.id === 'panel:insights')?.route).toBe(`${ROUTES.DEV_TOOLS_ADK_EXT}/partner-ext/insights`);
  });

  it('never adds a fallback Insights row alongside other extensions or when no extension registers panels', () => {
    const withSubstrate = nav(SUBSTRATE_PANELS, { extensionOrder: ['ax-substrate', 'harbor'] });
    expect(rowIds(withSubstrate)).toEqual(['panel:budget', 'panel:activity', 'panel:tasks']);
    expect(rowIds(withSubstrate)).not.toContain('insights');

    const empty = nav([], { extensionOrder: [] });
    expect(empty.groups.find((g) => g.id === 'extensions')).toBeUndefined();
    expect(empty.groups.map((g) => g.id)).toEqual(['home', 'build', 'evaluate', 'ship', 'operate']);
  });
});
