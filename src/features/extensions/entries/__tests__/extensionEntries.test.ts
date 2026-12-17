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

// An extension's entries (03-hooks.md 3.1.2): declared in its manifest and read from the session, one per mode, with an
// unknown group falling back to Extensions; its pages (the panels list) carry a mode, and an agent page its group.
import { describe, expect, it } from 'vitest';
import type { AgentPanelEntry, HubExtensionEntry, PanelPlacement } from '../../../../hub/index.ts';
import { EXTENSIONS_GROUP, entriesFromSession, entryPages, entryRows, extensionEntry, extensionServes, placeAfter, placementOf } from '../../../../platform/extensions/extensionEntries.ts';
import { FAKE_FLEET, servedEntries, servedRows } from '../../../../platform/core/__tests__/fixtures/fakeFleetExtension.ts';

const page = (id: string, placement: PanelPlacement | Record<string, unknown>): AgentPanelEntry =>
  ({ extension: 'fakefleet', id, title: id, placement }) as AgentPanelEntry;
const BUILDER = { mode: 'builder' } as const;
const MANAGER = { mode: 'manager' } as const;

describe('extensionEntry', () => {
  it("takes its pages of the mode in the hook's order, a Builder or Manager page placed by its manifest, not by the page", () => {
    const pages = [page('templates', BUILDER), page('runs', MANAGER), page('usage', { mode: 'builder', group: 'elsewhere' })];

    expect(extensionEntry(pages, 'builder', 'Fake Fleet')).toMatchObject({ extension: 'fakefleet', label: 'Fake Fleet', mode: 'builder', pages: [pages[0], pages[2]] });
    expect(extensionEntry(pages, 'manager', 'Fake Fleet')).toMatchObject({ pages: [pages[1]] });
  });

  it('is null when the hook lists no page of the mode for this person', () => {
    expect(extensionEntry([page('templates', BUILDER)], 'manager', 'Fake Fleet')).toBeNull();
    expect(extensionEntry([], 'agent', 'Fake Fleet')).toBeNull();
  });

  it("puts an agent tab in the group its page names, and in Extensions (dropping its after) for a group the agent doesn't have", () => {
    expect(extensionEntry([page('b', { mode: 'agent', group: 'operate', after: 'logs' })], 'agent', 'X')).toMatchObject({ group: 'operate', after: 'logs' });
    expect(extensionEntry([page('costs', { mode: 'agent', group: 'costs', after: 'logs' })], 'agent', 'X')).toMatchObject({ group: EXTENSIONS_GROUP });
    expect(extensionEntry([page('costs', { mode: 'agent', group: 'costs', after: 'logs' })], 'agent', 'X')).not.toHaveProperty('after');
  });

  it.each([
    [{ mode: 'owner', group: 'home' }],
    [{ mode: 'agent' }],
    [{ mode: 'agent', group: 'Home Area' }],
    [{ mode: 'agent', group: 'x'.repeat(41) }],
    [null],
    ['builder'],
  ])('leaves out a page whose placement it cannot read: %j', (placement) => {
    expect(placementOf(page('p', placement as Record<string, unknown>))).toBeNull();
    expect(entryPages([page('p', placement as Record<string, unknown>)], 'builder')).toEqual([]);
  });

  it('ignores an after it cannot read', () => {
    expect(placementOf(page('p', { mode: 'agent', group: 'operate', after: '<script>' }))).toEqual({ mode: 'agent', group: 'operate' });
  });

  it("reads a Builder or Manager page by its mode alone, and ignores the group and after an older hook still sends", () => {
    expect(placementOf(page('p', { mode: 'builder' }))).toEqual({ mode: 'builder' });
    expect(placementOf(page('p', { mode: 'manager', group: 'operate', after: 'cost' }))).toEqual({ mode: 'manager' });
    expect(placementOf(page('p', { mode: 'manager', group: 'Not A Group' }))).toEqual({ mode: 'manager' });
  });
});

describe('placeAfter', () => {
  const core = [{ id: 'home' }, { id: 'fleet' }];

  it('puts an entry right after the core entry it names, in order, and the rest after every core entry', () => {
    const placed = placeAfter(core, [
      { id: 'a', after: 'home' },
      { id: 'b' },
      { id: 'c', after: 'home' },
      { id: 'd', after: 'gone' },
    ]);
    expect(placed.map((i) => i.id)).toEqual(['home', 'a', 'c', 'fleet', 'b', 'd']);
  });
});

describe('entriesFromSession', () => {
  const entry = (over: Partial<HubExtensionEntry> | Record<string, unknown>) => ({ ...servedEntries(FAKE_FLEET)[0], ...over });

  it('turns the session\'s entries into the nav\'s, with the group each mode has and Extensions for one it lacks', () => {
    expect(entriesFromSession(servedEntries(FAKE_FLEET))).toEqual([
      { extension: 'fakefleet', label: 'Fake Fleet', mode: 'builder', group: 'home', after: 'home' },
      { extension: 'fakefleet', label: 'Fake Fleet', mode: 'manager', group: 'home' },
    ]);
    // Manager has no Build; a later ACC's group is one this one doesn't know.
    expect(entriesFromSession([entry({ mode: 'manager', placement: { group: 'build', after: 'cost' } })])).toEqual([
      { extension: 'fakefleet', label: 'Fake Fleet', mode: 'manager', group: EXTENSIONS_GROUP },
    ]);
  });

  it('is empty for a hub that sends no entries, or something that is not a list', () => {
    expect(entriesFromSession(undefined)).toEqual([]);
    expect(entriesFromSession('builder')).toEqual([]);
  });

  it.each([
    [{ mode: 'agent' }],
    [{ mode: 'owner' }],
    [{ extension: '' }],
    [{ label: 5 }],
    [{ placement: null }],
    [{ placement: { group: 'Home Area' } }],
    [{ placement: {} }],
  ])('leaves out an entry it cannot read: %j', (over) => {
    expect(entriesFromSession([entry(over)])).toEqual([]);
  });

  it('keeps an after it can read, and ignores one it cannot', () => {
    expect(entriesFromSession([entry({ placement: { group: 'home', after: '<script>' } })])[0]).not.toHaveProperty('after');
  });

  it('keeps the first entry of an extension and mode', () => {
    expect(entriesFromSession([entry({}), entry({ label: 'Again' })])).toHaveLength(1);
  });
});

describe('entryRows', () => {
  it("lists each extension's group rows, by fleet", () => {
    expect(entryRows(servedRows(FAKE_FLEET))).toEqual([expect.objectContaining({ agent: 'fleet-ns', extension: 'fakefleet' })]);
  });
});

describe('extensionServes', () => {
  const rows = servedRows(FAKE_FLEET);
  const other = { ...rows[1], fleet: 'p/z/c/other', where: 'p/z/c/other', target: 'fake-fleet-2' };

  it("finds the agent's row the extension serves, by the row's extension field", () => {
    expect(extensionServes(rows, 'fakefleet', 'ivy')).toBe(rows[1]);
    expect(extensionServes(rows, 'fakefleet', 'nobody')).toBeUndefined();
    expect(extensionServes(rows, 'harbor', 'ivy')).toBeUndefined();
  });

  it("is not a fleet's own row, and not an agent ACC runs itself", () => {
    expect(extensionServes(rows, 'fakefleet', 'fleet-ns')).toBeUndefined();
    const own = { agent: 'billing', target: 'local' as const, where: 'agents/billing', state: 'linked', you_can: ['build' as const], stage: 'Build' as const };
    expect(extensionServes([own], 'fakefleet', 'billing')).toBeUndefined();
  });

  it('prefers the fleet and target the URL names, else the first row', () => {
    expect(extensionServes([rows[1], other], 'fakefleet', 'ivy', { fleet: 'p/z/c/other', target: 'fake-fleet-2' })).toBe(other);
    expect(extensionServes([rows[1], other], 'fakefleet', 'ivy', { fleet: 'gone', target: null })).toBe(rows[1]);
  });
});
