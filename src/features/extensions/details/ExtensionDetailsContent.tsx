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
 * The shared management content of an installed extension:
 * rendered by BOTH `/extensions/<id>` (`ExtensionDetailsPage`, inside `PageFrame`) AND a pinned extension's Home tab
 * (`/?view=ext-<id>`, via `ExtensionDetailsView` in `ViewCanvas`). There is no separate homepage summary module:
 * pinning an extension surfaces this exact details content directly as a Home view tab.
 *
 * - Fleet-entry extensions (such as Substrate): delegates to `ExtensionEntrySurface` with the `Agents` tab appended
 *   after the extension's own pages. When embedded without a page header (`renderFrame` omitted), Refresh and the fleet
 *   overflow menu sit at the end of its sub-tabs row (`actionsInTabs`).
 * - Own-pages and standard extensions (such as Agent Channels and Harbor): renders the extension's own pages (route
 *   19x) followed by the `Agents` tab via `SubTabs` (one tab draws no strip).
 * - Owns the binding dialog (`JobActionDialog`) so Publish / Enable actions work identically on both surfaces.
 */
import React, { useCallback, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useHref, useLocation, useSearchParams } from 'react-router-dom';
import { hubKeys, type PanelRowLink } from '../../../hub/index.ts';
import { extensionPageQuery, extensionPagesQuery, useExtensionPanel } from '../../../platform/extensions/agentPanelsSource.ts';
import { extensionBindingsQuery } from '../../../platform/extensions/extensionColumns.ts';
import { useHubClient } from '../../../platform/query/index.ts';
import { agentPanelPageRoute } from '../../../platform/extensions/extensionEntries.ts';
import { AgentPanelContent } from '../../../platform/extensions/AgentPanelContent.tsx';
import { useExtensionActionRunner } from '../../../platform/extensions/useExtensionActions.tsx';
import { AgentActionOutcome } from '../../../platform/fleet/AgentActions.tsx';
import { Button } from '../../../ui/foundation/Button.tsx';
import { ACC_SPOT_PARAM } from '../../../ui/shared/spot.ts';
import type { SpotStrip } from '../../../ui/shared/Spot.tsx';
import { ROUTES } from '../../../routes.ts';
import { deployTargetOf, useAppNavigate } from '../../../platform/core/state.ts';
import { Freshness, SectionSkeleton } from '../../../platform/shared/PageFrame.tsx';
import { SubTabs, subTabPanelProps } from '../../../platform/shared/SubTabs.tsx';
import { useHubAgents } from '../../../platform/fleet/useHubAgents.ts';
import { isExtensionAgentRow, isGroupRow } from '../../../platform/core/extensionRowsModel.ts';
import { useExtensionEntries, useExtensionHooks, useExtensionStaticPanels } from '../../../platform/extensions/useExtensionEntries.ts';
import { entryAliasesOf, type MarketEntry } from '../../../platform/extensions/marketplace.ts';
import { ExtensionTile } from '../ExtensionCards.tsx';
import { ExtensionEntrySurface, type EntryExtraTab, type EntryFrameParts } from '../entries/ExtensionEntryPage.tsx';
import { JobActionDialog } from '../jobs/JobActionDialog.tsx';
import { useToolbarExtensions } from '../toolbar/extToolbarModel.ts';
import { isActiveEntry, useExtensionCatalog } from '../catalog/useExtensionCatalog.ts';
import { ExtensionAgentsList, agentsModelOf, boundModelOf, type AgentsTable } from './ExtensionAgentsTab.tsx';
import { ExtensionOverview } from './ExtensionOverview.tsx';
import { ACC_EXT_TAB_AGENTS, ACC_EXT_TABS_LABEL, ACC_PAGE_ABOUT_ITEM, accPanelRowLinkAria } from '../../../copy.ts';

export const EXT_DETAILS_DEFAULT_ID = 'acc-ext-details';
export const EXT_DETAILS_AGENTS_TAB = 'agents';
export const EXT_DETAILS_ABOUT_TAB = 'about';

/** Shared runtime resolution for an installed extension's details view and its standalone settings/enable modals. */
export function useExtensionDetailsRuntime(entry: MarketEntry, installed: boolean) {
  const hub = useHubAgents({ includeUnlisted: false });
  const rows = useMemo(() => hub.data?.rows ?? [], [hub.data]);
  const { items: toolbarItems } = useToolbarExtensions();
  const aliases = useMemo(() => entryAliasesOf(entry), [entry]);
  const toolbarItem = toolbarItems.find((i) => aliases.some((a) => a === i.id || a === i.drawerId || i.aliases.includes(a)));
  const wire = toolbarItem?.id ?? entry.hub?.name ?? entry.id;
  const hubClient = useHubClient();
  const bindingsRead = useQuery({ ...extensionBindingsQuery(wire, hubClient), enabled: installed && Boolean(toolbarItem?.hasBindingsHook) });
  const model = useMemo(() => boundModelOf(agentsModelOf(entry, rows), bindingsRead.data, rows), [entry, rows, bindingsRead.data]);
  return { hub, rows, aliases, toolbarItem, wire, bindingsRead, model };
}

export interface ExtensionDetailsContentProps {
  entry: MarketEntry;
  table: AgentsTable;
  /** DOM id prefix (`acc-ext-details` on `/extensions/<id>`; scoped per extension when embedded on Home). */
  id?: string;
  /** Optional landing attention strip (`spot=extension:attention`). */
  strip?: SpotStrip;
  /** Optional forced active tab (e.g. `landing ? 'agents' : tab`). */
  tabOverride?: string | null;
  /** Include the About (`ExtensionOverview`) tab alongside management tabs (`/extensions/:id` passes true). */
  includeAbout?: boolean;
  /** Called when "Enable on more agents" is pressed; defaults to opening `/extensions/<id>?view=enable&tab=agents`. */
  onEnableMore?: () => void;
  /**
   * Standalone page frame wrapper (`/extensions/<id>`). When omitted (pinned Home tab), renders the extension's
   * management body directly without a `PageFrame` header.
   */
  renderFrame?: (head: { more?: EntryFrameParts['more']; actions?: React.ReactNode; primary?: React.ReactNode }, body: React.ReactNode) => React.ReactNode;
}

export const ExtensionDetailsContent: React.FC<ExtensionDetailsContentProps> = ({
  entry,
  table,
  id = EXT_DETAILS_DEFAULT_ID,
  strip,
  tabOverride,
  includeAbout = false,
  onEnableMore,
  renderFrame,
}) => {
  const [search, setSearch] = useSearchParams();
  const location = useLocation();
  const navigate = useAppNavigate();
  const { access } = useExtensionCatalog();
  const fleetEntries = useExtensionEntries();
  const hubClient = useHubClient();
  const queryClient = useQueryClient();
  const { hub, rows, aliases, toolbarItem, wire, bindingsRead, model } = useExtensionDetailsRuntime(entry, true);
  const staticPanelsMap = useExtensionStaticPanels(true);
  const sessionHooks = useExtensionHooks(true);

  // Its fleet entry (preferring Builder's pages when registered): the management body's own tabs.
  const fleetEntry =
    fleetEntries.find((fe) => aliases.includes(fe.extension) && fe.mode === 'builder') ?? fleetEntries.find((fe) => aliases.includes(fe.extension));
  // The extension's own pages (route 19x), for an extension with no fleet entry: tabs before the Agents tab.
  const pagesRead = useQuery({ ...extensionPagesQuery(wire, hubClient), enabled: !fleetEntry });
  const [bindFor, setBindFor] = useState<{ agent?: string } | null>(null);
  const afterBind = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: hubKeys.extensionBindingsAll(wire) });
    void queryClient.invalidateQueries({ queryKey: hubKeys.extensionPages(wire) });
  }, [queryClient, wire]);

  const setTab = useCallback(
    (key: string) => {
      const q = new URLSearchParams(search);
      q.set('tab', key);
      q.delete(ACC_SPOT_PARAM);
      setSearch(q);
    },
    [search, setSearch],
  );

  const openAgent = useCallback(
    (agent: string) => {
      // A bound agent opens the page its binding names (e.g. a Channels page), else its Overview.
      const panel = model.bindings?.get(agent)?.panel;
      if (panel) {
        const { route, extra } = agentPanelPageRoute(agent, wire, panel);
        navigate(route, extra);
        return;
      }
      navigate(ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, { app: agent });
    },
    [model.bindings, navigate, wire],
  );

  // A page's row opens its agent; a row that names a panel (and an item) of the page's extension opens that panel page.
  // The details page has no row, so the link opens with no `fleet` or `target`. Without an extension, fall back to the agent.
  const openPageLink = useCallback(
    (link: PanelRowLink, extension: string) => {
      if (!link.panel || !extension) return openAgent(link.agent);
      const { route, extra } = agentPanelPageRoute(link.agent, extension, link.panel);
      navigate(route, { ...extra, item: link.item ?? '' });
    },
    [navigate, openAgent],
  );

  const defaultEnableMore = useCallback(() => {
    navigate(`${ROUTES.DEV_TOOLS_ADK_EXTENSIONS}/${encodeURIComponent(entry.id)}`, {
      app: '',
      view: 'enable',
      tab: EXT_DETAILS_AGENTS_TAB,
      [ACC_SPOT_PARAM]: '',
    });
  }, [entry.id, navigate]);

  const enableMoreHandler = access.canOpenInstall ? (onEnableMore ?? defaultEnableMore) : undefined;

  const bindingsPending = Boolean(toolbarItem?.hasBindingsHook) && bindingsRead.isPending;
  const agentsTab: EntryExtraTab = {
    key: EXT_DETAILS_AGENTS_TAB,
    title: ACC_EXT_TAB_AGENTS,
    placement: 'start',
    // Beside the extension's own pages, the header's refresh stays on this tab too and reads the agents list again.
    freshness: { updatedAt: hub.dataUpdatedAt, refreshing: hub.isFetching, onRefresh: () => void hub.refetch() },
    // `add`: the extension's own New agent, handed over by its entry (Substrate's), for the table's header.
    render: ({ add }) => (
      <ExtensionAgentsList
        id={`${id}-agents`}
        name={entry.name}
        table={table}
        rows={rows}
        pending={!hub.data || bindingsPending}
        model={model}
        strip={strip}
        add={add}
        onOpenAgent={openAgent}
        onEnableMore={enableMoreHandler}
        onBind={!access.readOnly ? (agent) => setBindFor({ agent }) : undefined}
        bindingsDoc={bindingsRead.data}
      />
    ),
  };

  const aboutTab: EntryExtraTab = {
    key: EXT_DETAILS_ABOUT_TAB,
    title: ACC_PAGE_ABOUT_ITEM,
    render: () => <ExtensionOverview id={`${id}-overview`} entry={entry} />,
  };

  const staticExtensionPanels = useMemo(
    () => (staticPanelsMap[wire] ?? []).filter((p) => p.placement.mode !== 'agent'),
    [staticPanelsMap, wire],
  );
  const resolvedPanels = pagesRead.data?.panels ?? staticExtensionPanels;
  const hooks = sessionHooks?.[wire] ?? [];
  const hasAgentHooks = hooks.some(
    (h) => h === 'bindings' || h === 'list' || h === 'tabs' || h === 'traces' || h === 'evals',
  );
  const hasOwnedAgents = rows.some(
    (r) => (isExtensionAgentRow(r) || isGroupRow(r)) && r.extension && aliases.includes(r.extension),
  );
  const hasAgentPanels = (staticPanelsMap[wire] ?? []).some((p) => p.placement.mode === 'agent');
  // Extensions with their own pages or entry that declare no agent-facing hooks, bindings, owned rows, or agent panels
  // (e.g. a local harness manager) do not serve agents, so omit the Agents tab.
  const servesAgents =
    Boolean(entry.builtin) ||
    Boolean(entry.binds) ||
    Boolean(toolbarItem?.hasBindingsHook) ||
    hasAgentHooks ||
    hasOwnedAgents ||
    hasAgentPanels ||
    (!fleetEntry && !(hooks.includes('panels') && resolvedPanels.length > 0));
  const rootHref = useHref('/');
  const baseHref = rootHref.endsWith('/') ? rootHref.slice(0, -1) : rootHref;
  const tabTitleById = new Map<string, string>([
    ...(servesAgents ? [[EXT_DETAILS_AGENTS_TAB, ACC_EXT_TAB_AGENTS] as [string, string]] : []),
    ...(includeAbout ? [[EXT_DETAILS_ABOUT_TAB, ACC_PAGE_ABOUT_ITEM] as [string, string]] : []),
    ...resolvedPanels.map((p): [string, string] => [p.id, p.title]),
  ]);
  const tabLinkFor = (currentTab: string) => (targetTab: string) => {
    if (targetTab === currentTab) return null;
    const title = tabTitleById.get(targetTab);
    if (!title) return null;
    return {
      href: `${baseHref}${deployTargetOf(location.pathname, search, { app: '', tab: targetTab })}`,
      label: accPanelRowLinkAria(title),
      onOpen: () => setTab(targetTab),
    };
  };
  const pageTabs: EntryExtraTab[] = resolvedPanels.map((p) => ({
    key: p.id,
    title: p.title,
    render: () => (
      <ExtensionPageTab
        id={`${id}-page-${p.id}`}
        extension={wire}
        panel={p.id}
        label={entry.name}
        onOpenLink={openPageLink}
        openTab={tabLinkFor(p.id)}
      />
    ),
  }));

  const openTab = tabOverride !== undefined ? tabOverride : search.get('tab');
  const wrapBody = (body: React.ReactNode) => (
    <div data-ext-details-content={entry.id} className="flex min-w-0 flex-col gap-6">
      {body}
    </div>
  );

  let content: React.ReactNode;
  if (fleetEntry) {
    const extraTabs = [...(servesAgents ? [agentsTab] : []), ...(includeAbout ? [aboutTab] : [])];
    const emptyCurrent = extraTabs.some((t) => t.key === openTab) ? openTab! : (extraTabs[0]?.key ?? '');
    content = (
      <ExtensionEntrySurface
        extension={fleetEntry.extension}
        mode={fleetEntry.mode}
        embed={{
          page: openTab,
          onPage: setTab,
          extraTabs,
          actionsInTabs: !renderFrame,
          frame: (parts) => (renderFrame ? renderFrame({ more: parts.more, actions: parts.actions }, wrapBody(parts.children)) : wrapBody(parts.children)),
          empty: () => <ManageTabs id={id} tabs={extraTabs} current={emptyCurrent} onOpen={setTab} />,
        }}
      />
    );
  } else {
    const tabs = [...pageTabs, ...(servesAgents ? [agentsTab] : []), ...(includeAbout ? [aboutTab] : [])];
    const declaresPanels = Boolean(sessionHooks?.[wire]?.includes('panels'));
    const waitingForPages =
      declaresPanels &&
      pagesRead.isFetching &&
      pageTabs.length === 0 &&
      Boolean(openTab) &&
      openTab !== EXT_DETAILS_AGENTS_TAB &&
      openTab !== EXT_DETAILS_ABOUT_TAB;
    const activeKey = openTab ?? tabs[0]?.key ?? '';
    const activePageTab = pageTabs.find((t) => t.key === activeKey);
    // Gate the header bind CTA on loaded agent rows, matching the Agents tab's pending check, so the dialog never opens with an unpopulated agent list.
    const bindPrimary =
      !access.readOnly && Boolean(hub.data) && model.kind === 'bound' && model.bind && activePageTab ? (
        <Button id={`${id}-bind-primary`} type="button" variant="accent" size="ui-small" onClick={() => setBindFor({})}>
          {model.bind.title}
        </Button>
      ) : undefined;
    const pageActions = activePageTab ? (
      <ExtensionPageFreshness id={`${id}-page-${activePageTab.key}`} extension={wire} panel={activePageTab.key} />
    ) : undefined;
    const body = wrapBody(
      waitingForPages ? (
        <SectionSkeleton id={`${id}-pages-skeleton`} rows={4} />
      ) : (
        <ManageTabs id={id} tabs={tabs} current={activeKey} onOpen={setTab} />
      ),
    );
    content = renderFrame ? renderFrame({ actions: pageActions, primary: bindPrimary }, body) : body;
  }

  return (
    <>
      {content}
      {!access.readOnly && model.kind === 'bound' && model.bind && bindFor !== null && (
        <JobActionDialog
          key={bindFor.agent ?? ''}
          id={`${id}-bind-dialog`}
          open
          onClose={() => setBindFor(null)}
          extension={wire}
          title={model.bind.title}
          pickLabel={model.bind.pick_label}
          media={<ExtensionTile entry={entry} />}
          agents={[...model.candidates, ...model.enabled]}
          agent={bindFor.agent}
          command={model.bind.command}
          remote={!access.canMutate}
          onFinished={afterBind}
        />
      )}
    </>
  );
};

/**
 * An installed extension's details content by canonical id, for its pinned Home tab (`/?view=ext-<id>`).
 * Renders nothing once the extension is no longer installed.
 */
export const ExtensionDetailsView: React.FC<{ id: string; table: AgentsTable }> = ({ id, table }) => {
  const catalog = useExtensionCatalog();
  const entry = catalog.find(id);
  if (!entry || !isActiveEntry(entry)) return null;
  return <ExtensionDetailsContent key={entry.id} id={`acc-pinned-ext-${entry.id}`} entry={entry} table={table} />;
};

/**
 * An extension's management tabs when it has no fleet entry: the strip (one look on every extension) over the open
 * tab. One tab draws no strip, only its body: the strip owner's rule (`SubTabs`).
 */
const ManageTabs: React.FC<{ id: string; tabs: readonly EntryExtraTab[]; current: string; onOpen: (key: string) => void }> = ({
  id,
  tabs,
  current,
  onOpen,
}) => {
  const open = tabs.find((t) => t.key === current) ?? tabs[0];
  if (!open) return null;
  return (
    <>
      <SubTabs id={`${id}-tabs`} label={ACC_EXT_TABS_LABEL} tabs={tabs} current={open} onOpen={(t) => onOpen(t.key)} />
      <div {...subTabPanelProps(`${id}-tabs`, tabs, open)} className="flex min-w-0 flex-col gap-6">
        {open.render({})}
      </div>
    </>
  );
};

/**
 * One of the extension's own pages (route 20x), drawn by the panel owner (`AgentPanelContent`) as an agent's panel is:
 * the same blocks, the same empty and error states. A table row's link opens that agent, or the panel it names.
 */
const ExtensionPageTab: React.FC<{
  id: string;
  extension: string;
  panel: string;
  label: string;
  onOpenLink: (link: PanelRowLink, extension: string) => void;
  openTab?: (tab: string) => { href: string; label: string; onOpen: () => void } | null;
}> = ({ id, extension, panel, label, onOpenLink, openTab }) => {
  const { read, refresh } = useExtensionPanel(extension, panel, true);
  const extActions = useExtensionActionRunner(extension, label, `${id}-actions`, { onAfterAction: refresh });
  return (
    <>
      {extActions.outcome && <AgentActionOutcome id={`${id}-actions-outcome`} outcome={extActions.outcome} />}
      <AgentPanelContent
        id={id}
        read={read}
        label={label}
        agent={label}
        blockAction={extActions.blockAction}
        openLink={onOpenLink}
        openTab={openTab}
        onRefresh={refresh}
      />
      {extActions.dialog}
    </>
  );
};

const ExtensionPageFreshness: React.FC<{ id: string; extension: string; panel: string }> = ({ id, extension, panel }) => {
  const hubClient = useHubClient();
  const read = useQuery(extensionPageQuery(extension, panel, hubClient));
  if (!read.data?.panel) return null;
  return (
    <Freshness
      id={id}
      updatedAt={read.dataUpdatedAt}
      refreshing={read.isFetching}
      onRefresh={() => void read.refetch()}
    />
  );
};
