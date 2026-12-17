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

/**
 * The one owner of "which extensions exist, which are installed, in what order, and what each needs". The drawer, the extension details page, the top bar's Extensions badge and Home's pinned
 * tabs read it, so a card, a page and a pin never disagree about an extension:
 *
 * - `entries`: every catalog, store and hub extension (`marketEntries`), built-in ADK left out. On a running hub (the
 *   sample fleet's or a real one) the hub's list alone says which are installed and on which agents; the store's
 *   bundled install records count only on the fixture hub (`MarketInputs.hubAuthoritative`).
 * - `installed`: the ones in use (`installed && enabled`), in the person's order (`extensionLayout.ts`).
 * - `others`: the rest, A to Z.
 * - `pinned`: the installed ones pinned as Home tabs, in the same order, as many as the person pinned: one tab each (`usePinnedViews`).
 * - `notices`: what needs the person, per extension (`extensionNotices.ts`).
 * - `access`: whether this view may change extensions, and how (`ExtensionAccess`).
 */
import { useMemo } from 'react';
import { hubTrustPolicyRules, isFixtureTransport } from '../../../hub/index.ts';
import { activeTrustAllowlist } from '../../../platform/extensions/trust.ts';
import { useHubCapabilitiesVersion, useParams } from '../../../platform/core/state.ts';
import { useHubClient } from '../../../platform/query/index.ts';
import { isGroupRow } from '../../../platform/core/extensionRowsModel.ts';
import { useCapabilities } from '../../../platform/shared/capabilitiesStore.ts';
import { useHubAgents } from '../../../platform/fleet/useHubAgents.ts';
import { useExtensionHostState } from '../../../platform/extensions/index.ts';
import { useHubExtensionRows } from '../../../platform/extensions/commandRuns.ts';
import { useDeclaredHooks } from '../../../platform/extensions/declaredHooks.ts';
import { useExtensionEntries } from '../../../platform/extensions/useExtensionEntries.ts';
import { findMarketEntry, marketEntries, type MarketEntry } from '../../../platform/extensions/marketplace.ts';
import {
  orderExtensions,
  pinnedExtensions,
  useExtensionLayout,
  type ExtensionLayout,
} from '../../../platform/extensions/extensionLayout.ts';
import { useExtensionNotices, type ExtensionNotice } from './extensionNotices.ts';

/** What this view may do to extensions (the drawer's long-standing rules, now shared with the details page). */
interface ExtensionAccess {
  /** A remote hub: extensions come with the deploy, never from here. */
  remote: boolean;
  /** Manager mode, a Manager lock or a read-only link: look, never change. */
  readOnly: boolean;
  /** Install, remove or re-scope may be asked for here at all (else only the command is shown). */
  canMutate: boolean;
  /** The `+` and the Add action may open their flow (they may still end in the CLI modal). */
  canOpenInstall: boolean;
  /** The store can apply a change itself (the sample fleet and the local fixture hub); otherwise the CLI does. */
  inUi: (entry: MarketEntry) => boolean;
}

export const isActiveEntry = (e: Pick<MarketEntry, 'installed' | 'enabled'>): boolean => e.installed && e.enabled;

function useExtensionAccess(): ExtensionAccess {
  const hub = useHubClient();
  const { hostMode } = useExtensionHostState();
  const { params } = useParams();
  const caps = useCapabilities({ params, hostOverride: hostMode === 'remote' ? 'remote' : null });
  return {
    remote: caps.isRemote,
    readOnly: caps.readOnlyLocked,
    canMutate: caps.canWriteCloud,
    canOpenInstall: caps.canWrite,
    inUi: (entry) => Boolean(caps.canWriteCloud && entry.spec && isFixtureTransport(hub)),
  };
}

export interface ExtensionCatalog {
  entries: readonly MarketEntry[];
  installed: readonly MarketEntry[];
  others: readonly MarketEntry[];
  pinned: readonly MarketEntry[];
  layout: ExtensionLayout;
  /** Every installed id: a pin change drops the pins of extensions that are gone (`setExtensionPinned`). */
  installedIds: readonly string[];
  /** Installed extension ids that declared a Home entry (`acc.entries`), pinned by default until unpinned. */
  defaultPinnedIds: ReadonlySet<string>;
  notices: ReadonlyMap<string, ExtensionNotice>;
  access: ExtensionAccess;
  find: (idOrAlias: string | null | undefined) => MarketEntry | null;
}

/**
 * The catalog for the view. `scopedAgent` is the agent a drawer opened from (it decides an uninstalled extension's
 * suggested scope); the details page and the top bar pass none.
 */
export function useExtensionCatalog(scopedAgent?: string): ExtensionCatalog {
  const hub = useHubClient();
  const { apps } = useParams();
  const { extensions } = useExtensionHostState();
  const { hubRows, authoritative } = useHubExtensionRows();
  useHubCapabilitiesVersion();
  const trustRules = hubTrustPolicyRules(hub);
  const trustAllowlist = useMemo(() => activeTrustAllowlist(trustRules), [trustRules]);
  const hubAgents = useHubAgents({ includeUnlisted: false });
  const fleetEntries = useExtensionEntries();
  const { hooks: declaredHooks } = useDeclaredHooks();
  const agentRows = hubAgents.data?.rows;
  const layout = useExtensionLayout();
  const notices = useExtensionNotices();
  const access = useExtensionAccess();

  const labels = useMemo(() => {
    const map: Record<string, string> = {};
    for (const fe of fleetEntries) if (fe.extension && fe.label && !map[fe.extension]) map[fe.extension] = fe.label;
    for (const row of agentRows ?? []) {
      if (row.extension && row.extension_label && !map[row.extension]) map[row.extension] = row.extension_label;
    }
    return map;
  }, [agentRows, fleetEntries]);

  const fleetExtensions = useMemo(() => {
    const rows = agentRows ?? [];
    if (fleetEntries.length === 0 && !rows.some(isGroupRow)) return undefined;
    const ids = new Set<string>();
    for (const fe of fleetEntries) ids.add(fe.extension);
    for (const row of rows) if (isGroupRow(row) && row.extension) ids.add(row.extension);
    return ids;
  }, [fleetEntries, agentRows]);

  const boundExtensions = useMemo(() => {
    const ids = new Set<string>();
    for (const [extId, hooks] of Object.entries(declaredHooks ?? {})) if (hooks.includes('bindings')) ids.add(extId);
    for (const row of hubRows) {
      if (row.commands.some((c) => c.name === 'hub.bindings' || c.name === `hub.${row.name}.bindings`)) ids.add(row.name);
    }
    return ids.size > 0 ? ids : undefined;
  }, [declaredHooks, hubRows]);

  const entries = useMemo(
    () =>
      marketEntries({
        specs: extensions,
        hub: hubRows,
        apps,
        adkAgents: apps,
        scopedAgent,
        labels,
        fleetExtensions,
        boundExtensions,
        hubAuthoritative: authoritative,
        trustAllowlist,
      }).filter((e) => !e.builtin),
    [extensions, hubRows, authoritative, apps, scopedAgent, labels, fleetExtensions, boundExtensions, trustAllowlist],
  );

  return useMemo(() => {
    const idOf = (e: MarketEntry) => e.id;
    const nameOf = (e: MarketEntry) => e.name;
    const installed = orderExtensions(entries.filter(isActiveEntry), layout, idOf, nameOf);
    const others = entries.filter((e) => !isActiveEntry(e)).sort((a, b) => a.name.localeCompare(b.name));
    const homeEntryExts = new Set(fleetEntries.filter((fe) => fe.group === 'home').map((fe) => fe.extension));
    const defaultPinnedIds = new Set(
      installed
        .filter((e) => homeEntryExts.has(e.id) || Boolean(e.aliases?.some((a) => homeEntryExts.has(a))))
        .map(idOf),
    );
    return {
      entries,
      installed,
      others,
      pinned: pinnedExtensions(installed, layout, idOf, defaultPinnedIds),
      layout,
      installedIds: installed.map(idOf),
      defaultPinnedIds,
      notices,
      access,
      find: (idOrAlias) => findMarketEntry(entries, idOrAlias),
    };
  }, [entries, fleetEntries, layout, notices, access]);
}
