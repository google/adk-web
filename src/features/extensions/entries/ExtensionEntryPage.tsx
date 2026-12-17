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
 * An extension's Builder or Manager entry (03-hooks.md 3.1.2): `/entry/<extension>/<mode>[/<page>]`, a top-level
 * page named after the extension with an "Extension" tag. The nav draws the entry from the session's manifest entries;
 * this page reads the pages list of the extension's group row(s) when it opens. Its sub-tabs are the extension's pages
 * of that mode, in the hook's order (the `<page>` segment), drawn from the blocks it sends; its header holds the group's actions
 * marked for this entry (the primary one as the button). It opens on the fleet the URL names (`?fleet=&target=`, set
 * by the fleet strip), else the first whose hook lists a page of this mode for the person; when several do, a strip
 * above the pages picks one. On an agent (`/agents/<app>/ext/<extension>/<page>`, `AdkAgentPanelPage`) `AgentEntry` shows
 * only that agent's pages of the extension, from its own panels list (its `agent` pages), when the agents list says the
 * extension serves it (`extensionServes`): no fleet is read, the header links back to the agent's Overview (which owns
 * its lifecycle actions) and says "Filtered to <agent>" with Clear, and an action a page names beside a line
 * (`blockAction`) is a button there when the actions hook lists it for the person. For an agent it doesn't serve it says
 * so, with Clear.
 *
 * While the agents list or a pages list is still coming the page says it is loading; with no group row yet it says there
 * is nothing here. A person no fleet lists a page of this mode for (a member on the Manager entry) is told that admins
 * see these pages, and a page the hook refuses says why (`AgentPanelContent`).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { cn } from '../../../lib/utils.ts';
import type { AgentActionSpec, AgentPanelEntry, AgentRow, PanelCell } from '../../../hub/index.ts';
import { ACC_TEXT_ACTION } from '../../../ui/shared/hoverInk.ts';
import { MoreMenu, type MoreMenuItem } from '../../../ui/shared/MoreMenu.tsx';
import { cardClass } from '../../../ui/shared/motion.ts';
import { useCapabilities } from '../../../platform/shared/capabilitiesStore.ts';
import { AgentPanelContent } from '../../../platform/extensions/AgentPanelContent.tsx';
import { useExtensionActionRunner } from '../../../platform/extensions/useExtensionActions.tsx';
import type { PanelBlockActionFor, PanelRowActionFor } from '../../../platform/extensions/AgentPanelBlocks.tsx';
import {
  agentPanelsQuery,
  itemCrumbLabel,
  panelKeys,
  useAgentPanel,
  useAgentPanels,
  useExtensionPanel,
  useExtensionPanels,
  usePanelRowLinkOpener,
  type PanelPageLinkOpener,
} from '../../../platform/extensions/agentPanelsSource.ts';
import { useHubClient } from '../../../platform/query/index.ts';
import { ROUTES } from '../../../routes.ts';
import { useAppNavigate } from '../../../platform/core/state.ts';
import { useHubAgents } from '../../../platform/fleet/useHubAgents.ts';
import {
  AgentActionOutcome,
  ManagerOffText,
  NAV_STALE_MS,
  actionsQuery,
  isNewAgentAction,
  useAgentActionRunner,
  withActions,
  type AgentActionRunner,
} from '../../../platform/fleet/AgentActions.tsx';
import { AgentIdentitySection } from '../../../platform/fleet/AgentIdentitySection.tsx';
import { agentActionsHeader } from '../../../platform/fleet/agentActionsHeader.tsx';
import { dialogParams, hasActions } from '../../../platform/fleet/agentActionsModel.ts';
import { extensionLabelOf, fleetNameOf, isGroupRow } from '../../../platform/core/extensionRowsModel.ts';
import { fleetGroupKeyOf, fleetGroupPath } from '../../../platform/fleet/fleetGroupModel.ts';
import { ExtensionReadError, QueryReadError } from '../../../platform/extensions/ExtensionReadError.tsx';
import { AsyncSurface, type AsyncSource } from '../../../platform/asyncState/index.ts';
import { ExtensionSlot } from '../../../platform/extensions/index.ts';
import { openAccExtensions } from '../../../platform/extensions/drawerStore.ts';
import { Freshness, PageFrame, sectionDelay } from '../../../platform/shared/PageFrame.tsx';
import { SubTabs, subTabPanelProps } from '../../../platform/shared/SubTabs.tsx';
import { entryPages, extensionEntryRoute, extensionGroupRows, extensionServes, type TopEntryMode } from '../../../platform/extensions/extensionEntries.ts';
import { extensionTabRoute } from '../../../platform/extensions/routes.ts';
import { useExtensionEntries } from '../../../platform/extensions/useExtensionEntries.ts';
import { useNameExtensionPage } from '../../../platform/extensions/extensionPageName.ts';
import { forgetEntryPage, rememberEntryPage, rememberedEntryPage } from './entryFirstPage.ts';
import {
  ACC_BROWSE_EXTENSIONS_CTA,
  accExtensionEntryAdminsOnly,
  accExtensionEntryAgentsLink,
  ACC_EXTENSION_ENTRY_LOADING,
  ACC_EXTENSION_ENTRY_NONE_TITLE,
  ACC_EXTENSION_ENTRY_TAG,
  ADK_FLEET_ACTIONS_RETRY,
  ACC_ACTIONS_MANAGER_OFF_HINT,
  ADK_FLEET_ACTIONS_UNAVAILABLE,
  accExtensionEntryNoneBody,
  accExtensionEntryPagesFailed,
  accExtensionFleetsAria,
  accExtensionPagesAria,
  accExtensionNotServedBody,
  accExtensionNotServedTitle,
  accPanelAgentOverview,
  accPanelFilteredTo,
  ACC_EXTENSION_NOT_SERVED_CLEAR,
  ACC_PANEL_FILTER_CLEAR,
  ACC_PANEL_FILTER_CLEAR_ARIA,
} from '../../../copy.ts';

const ID = 'adk-extension-entry';

const isMode = (mode: string | undefined): mode is TopEntryMode => mode === 'builder' || mode === 'manager';

/** A tab the host adds alongside the extension's own pages (the details page's Agents and About). */
export interface EntryExtraTab {
  key: string;
  title: string;
  /** Where the host tab sits relative to the extension's own pages (`'start'` leads and defaults active; `'end'` trails). */
  placement?: 'start' | 'end';
  /** The tab's body, given what the entry hands it (`EntryTabScope`). */
  render: (scope: EntryTabScope) => React.ReactNode;
  /**
   * The read the tab shows (the Agents tab's agents list), for the header's refresh: every tab keeps that icon.
   */
  freshness?: EntryFreshness;
}

/** A read's freshness and its refresh: the header's refresh button (`Freshness`) for the open tab. */
interface EntryFreshness {
  updatedAt: number;
  refreshing: boolean;
  onRefresh: () => void;
}

/** An action the entry hands a host tab, in the shape of a table's add action (`AllAgentsTable` `addAction`). */
interface EntryTabAction {
  id: string;
  label: string;
  onClick: () => void;
  labeled?: boolean;
  disabled?: boolean;
}

/**
 * What the entry hands the host's tab: `add` is the entry's New agent, which the Agents table carries as a labeled
 * primary button in its header's top-end corner.
 */
interface EntryTabScope {
  add?: EntryTabAction;
}

/** What the entry hands its host instead of drawing its own page: the header's parts and the body. */
export interface EntryFrameParts {
  more?: readonly MoreMenuItem[];
  primary?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * An entry drawn inside another page (the extension details page, which keeps Substrate's
 * existing tabs, layouts and designs): the host draws the page frame, owns the open tab (`page`, `onPage`) and adds its tabs.
 */
export interface EntryEmbed {
  page: string | null;
  onPage: (id: string) => void;
  extraTabs: readonly EntryExtraTab[];
  frame: (parts: EntryFrameParts) => React.ReactNode;
  /** Drawn when the extension lists no page of this mode for the person: the host's own tabs alone. */
  empty: () => React.ReactNode;
  /** When embedded without a page header (a pinned Home tab), put Refresh and the overflow More menu at the end of the sub-tabs row. */
  actionsInTabs?: boolean;
}

/** The extension's fleet pages inside a host page: the entry without its page frame or "Extension" tag. */
export const ExtensionEntrySurface: React.FC<{ extension: string; mode: TopEntryMode; embed: EntryEmbed }> = ({ extension, mode, embed }) => (
  <FleetEntry extension={extension} mode={mode} embed={embed} />
);

export const ExtensionEntryPage: React.FC = () => {
  const { extension = '', mode } = useParams();
  return <FleetEntry extension={extension} mode={mode} />;
};

/** The entry with no agent in scope: the extension's fleet pages. */
const FleetEntry: React.FC<{ extension: string; mode: string | undefined; embed?: EntryEmbed }> = ({ extension, mode, embed }) => {
  const hubClient = useHubClient();
  const [params] = useSearchParams();
  const pageParam = useParams().page ?? null;
  const hub = useHubAgents({ includeUnlisted: false });
  const entries = useExtensionEntries();
  const entryLabel = entries.find((e) => e.extension === extension)?.label;
  const rows = useMemo(() => extensionGroupRows(hub.data?.rows ?? [], extension), [hub.data, extension]);
  // Extensions with no fleet group row expose their pages directly on routes 19x/20x.
  const allowOwn = rows.length === 0 && isMode(mode);
  const ownPanels = useExtensionPanels(extension, allowOwn);
  const ownPages = allowOwn && isMode(mode) ? entryPages(ownPanels.data?.panels ?? [], mode) : [];
  const ownReady = allowOwn && ownPages.length > 0;
  const ownError = allowOwn && ownPanels.isError ? ownPanels.error : null;
  // Every fleet's pages list, shared with the nav: the fleets that list a page of this mode are the entry's.
  const lists = useQueries({
    queries: rows.map((r) => ({ ...agentPanelsQuery(r, hubClient), retry: false })),
  });
  const listing = isMode(mode) ? rows.filter((_, i) => entryPages(lists[i]?.data ?? [], mode).length > 0) : [];
  const settled = lists.every((l) => !l.isPending);
  const asked = rows.find((r) => fleetGroupKeyOf(r).fleet === params.get('fleet') && r.target === params.get('target'));
  const isExtraPage = Boolean(
    embed &&
      (embed.page
        ? embed.extraTabs.some((t) => t.key === embed.page)
        : embed.extraTabs.some((t) => t.placement === 'start')),
  );
  useEntryFirstBody({
    rows,
    lists,
    asked,
    listing,
    mode: isMode(mode) && !isExtraPage ? mode : null,
    page: embed ? embed.page : pageParam,
  });
  // With no fleet listing pages, a failed read shows its error with Try again rather than an empty page.
  const row = asked ?? listing[0] ?? (settled ? rows.find((_, i) => lists[i]?.isError) : undefined) ?? null;
  const title = row ? extensionLabelOf(row) : rows[0] ? extensionLabelOf(rows[0]) : (entryLabel ?? extension);
  useNameExtensionPage(embed ? '' : extension, title);
  // The agents read could not read this extension: its fleets are unknown, not missing.
  const unread = hub.unread.filter((u) => u.source === extension);
  const readyMode = row && isMode(mode) ? mode : null;
  const actionCandidate = isMode(mode) ? (asked ?? listing[0] ?? (rows.length === 1 ? rows[0] : null)) : null;
  usePrefetchEntryActions(actionCandidate, isMode(mode) && !readyMode);
  const fleetPending =
    !readyMode &&
    !ownReady &&
    (hub.isLoading || hub.extensionsPending || (isMode(mode) && !settled) || (allowOwn && ownPanels.isPending));
  const adminsOnly = !readyMode && !ownReady && !fleetPending && unread.length === 0 && !hub.extensionsError && mode === 'manager' && rows.length > 0;
  type FleetEntryData =
    | { kind: 'entry'; row: AgentRow; fleets: AgentRow[]; mode: TopEntryMode }
    | { kind: 'own'; mode: TopEntryMode; pages: readonly AgentPanelEntry[]; label: string }
    | { kind: 'admins-only' }
    | null;
  const fleetSource: AsyncSource<FleetEntryData, unknown> = {
    data: readyMode
      ? { kind: 'entry', row: row!, fleets: listing.includes(row!) ? listing : [row!, ...listing], mode: readyMode }
      : ownReady && isMode(mode)
        ? { kind: 'own', mode, pages: ownPages, label: title }
        : adminsOnly
          ? { kind: 'admins-only' }
          : fleetPending || ((hub.extensionsError || ownError) && unread.length === 0)
            ? undefined
            : null,
    isPending: fleetPending,
    streaming: !readyMode && !ownReady && hub.extensionsPending,
    error: !readyMode && !ownReady && unread.length === 0 ? (hub.extensionsError ?? ownError) : null,
    unread: !readyMode && !ownReady ? unread : undefined,
    retry: () => {
      void hub.refetch();
      if (allowOwn) void ownPanels.refetch();
    },
    // A member on a Manager entry the extension shows only to admins sees the empty-state lockup, never a bare line.
    isEmpty: (d) => d === null || d.kind === 'admins-only',
  };
  const wrapFleetPage = (node: React.ReactNode, heading = title) =>
    embed ? (
      embed.frame({ children: node })
    ) : (
      <PageFrame id={ID} title={heading} tag={ACC_EXTENSION_ENTRY_TAG}>
        {node}
      </PageFrame>
    );

  return (
    <AsyncSurface
      id={ID}
      source={fleetSource}
      resetKey={`${extension}:${mode ?? ''}:${params.get('fleet') ?? ''}:${params.get('target') ?? ''}`}
      loading={{
        id: `${ID}-loading`,
        label: ACC_EXTENSION_ENTRY_LOADING,
        wrap: (node) => wrapFleetPage(node),
      }}
      unread={(unreadRows, retryFn) =>
        wrapFleetPage(
          <motion.div variants={cardClass} custom={sectionDelay(0)}>
            <ExtensionReadError id={`${ID}-unread`} unread={unreadRows} onRetry={retryFn ?? (() => void hub.refetch())} />
          </motion.div>,
          unreadRows[0]?.label ?? title,
        )
      }
      error={(err, retryFn) =>
        wrapFleetPage(
          <QueryReadError id={`${ID}-hub-error`} error={err} fallback={accExtensionEntryPagesFailed} onRetry={retryFn ?? (() => void hub.refetch())} />,
        )
      }
      empty={{
        id: `${ID}-none`,
        scene: 'extensions',
        scope: 'page',
        title: ACC_EXTENSION_ENTRY_NONE_TITLE,
        body: adminsOnly ? accExtensionEntryAdminsOnly(title) : accExtensionEntryNoneBody(title),
        action: { label: ACC_BROWSE_EXTENSIONS_CTA, onClick: () => openAccExtensions() },
      }}
      emptyWrap={(node) =>
        embed
          ? embed.frame({ actions: loneTabRefresh(embed), children: embed.empty() })
          : wrapFleetPage(
              <motion.div variants={cardClass} custom={sectionDelay(0)}>
                {node}
              </motion.div>,
            )
      }
    >
      {(ready) =>
        ready?.kind === 'entry' ? (
          <EntryView key={`${ready.row.target}:${ready.row.fleet}:${ready.mode}`} row={ready.row} fleets={ready.fleets} mode={ready.mode} embed={embed} />
        ) : ready?.kind === 'own' ? (
          <OwnEntryView key={`${extension}:${ready.mode}`} extension={extension} mode={ready.mode} pages={ready.pages} label={ready.label} embed={embed} />
        ) : null
      }
    </AsyncSurface>
  );
};

/** Extension-scoped entry view (routes 19x/20x) for extensions that publish pages without fleet group rows. */
const OwnEntryView: React.FC<{
  extension: string;
  mode: TopEntryMode;
  pages: readonly AgentPanelEntry[];
  label: string;
  embed?: EntryEmbed;
}> = ({ extension, mode, pages, label, embed }) => {
  const pageParam = useParams().page;
  const navigate = useAppNavigate();
  const pageTabs = pages.map((p) => ({ key: p.id, title: p.title, kind: 'page' as const, page: p }));
  const extraTabs = (embed?.extraTabs ?? []).map((t) => ({ key: t.key, title: t.title, kind: 'extra' as const, extra: t }));
  const tabs = [...pageTabs, ...extraTabs];
  const requested = embed ? embed.page : pageParam;
  const activeTab = tabs.find((t) => t.key === requested) ?? tabs[0];
  const currentPage = activeTab?.kind === 'page' ? activeTab.page : undefined;
  const currentExtra = activeTab?.kind === 'extra' ? activeTab.extra : undefined;
  const { read, refresh } = useExtensionPanel(extension, currentPage?.id ?? '', !!currentPage);
  const extActions = useExtensionActionRunner(extension, label, `${ID}-ext-actions`, {
    enabled: !!currentPage,
    onAfterAction: refresh,
  });
  const openPage = (page: string) =>
    embed ? embed.onPage(page) : navigate(`${extensionEntryRoute(extension, mode)}/${encodeURIComponent(page)}`);

  const freshness = currentExtra?.freshness ? (
    <Freshness
      id={ID}
      updatedAt={currentExtra.freshness.updatedAt}
      refreshing={currentExtra.freshness.refreshing}
      onRefresh={currentExtra.freshness.onRefresh}
    />
  ) : currentPage && read.data?.panel ? (
    <Freshness id={ID} updatedAt={read.dataUpdatedAt} refreshing={read.isFetching} onRefresh={refresh} />
  ) : undefined;

  const content = activeTab ? (
    <>
      {extActions.outcome && <AgentActionOutcome id={`${ID}-ext-actions-outcome`} outcome={extActions.outcome} />}
      <SubTabs
        id={ID}
        label={accExtensionPagesAria(label)}
        tabs={tabs}
        current={activeTab}
        onOpen={(t) => openPage(t.key)}
        end={embed?.actionsInTabs ? freshness : undefined}
      />
      <div {...subTabPanelProps(ID, tabs, activeTab)} className="flex min-w-0 flex-col gap-6">
        {currentExtra ? (
          currentExtra.render({})
        ) : currentPage ? (
          <ExtensionSlot id={`${ID}-panel-slot`} extension={extension} resetKey={`${extension}:${currentPage.id}`} onRetry={refresh} nested>
            <AgentPanelContent
              id={`${ID}-panel`}
              read={read}
              label={label}
              agent={extension}
              blockAction={extActions.blockAction}
              onRefresh={refresh}
            />
          </ExtensionSlot>
        ) : null}
      </div>
      {extActions.dialog}
    </>
  ) : null;

  if (embed) {
    return <>{embed.frame({ actions: freshness, children: content })}</>;
  }

  return (
    <PageFrame id={ID} title={label} tag={ACC_EXTENSION_ENTRY_TAG} actions={freshness}>
      {content}
    </PageFrame>
  );
};

/**
 * The header's refresh for the host's own tab when it shows alone (the extension lists no page of this mode for the
 * person): the tab keeps the icon it has beside the extension's pages.
 */
const loneTabRefresh = (embed: EntryEmbed): React.ReactNode => {
  const active = embed.extraTabs.find((t) => t.key === embed.page) ?? embed.extraTabs[0];
  const read = active?.freshness;
  return read ? <Freshness id={ID} updatedAt={read.updatedAt} refreshing={read.refreshing} onRefresh={read.onRefresh} /> : undefined;
};

/** Clearing the agent opens the extension's fleet entry, on the fleet the URL names: an agent's page ids are no page of the fleet. */
function useClearAgentScope(extension: string): () => void {
  const navigate = useAppNavigate();
  const [params] = useSearchParams();
  const fleet = params.get('fleet') ?? '';
  const target = params.get('target') ?? '';
  return () => navigate(extensionEntryRoute(extension, 'builder'), { app: '', fleet, target });
}

/** The entry on an agent: its pages when the extension serves it, else a line saying it doesn't. */
export const AgentEntry: React.FC<{ extension: string; app: string }> = ({ extension, app }) => {
  const [params] = useSearchParams();
  const hub = useHubAgents({ includeUnlisted: false });
  const entries = useExtensionEntries();
  const clear = useClearAgentScope(extension);
  const row = useMemo(
    () => extensionServes(hub.data?.rows ?? [], extension, app, { fleet: params.get('fleet'), target: params.get('target') }),
    [hub.data, extension, app, params],
  );
  const title = entries.find((e) => e.extension === extension)?.label ?? hub.data?.rows.find((r) => r.extension === extension)?.extension_label ?? extension;
  // The agents read could not read this extension: its agents are unknown, not missing.
  const unread = hub.unread.filter((u) => u.source === extension);
  const agentPending = !row && (hub.isLoading || hub.extensionsPending);
  const agentError = !row && unread.length === 0 ? (hub.extensionsError ?? hub.error) : null;
  const agentSource: AsyncSource<AgentRow | null, unknown> = {
    data: row ?? (agentPending || agentError ? undefined : null),
    isPending: agentPending,
    streaming: !row && hub.extensionsPending,
    error: agentError,
    unread: !row ? unread : undefined,
    retry: () => void hub.refetch(),
    isEmpty: (r) => r === null,
  };
  const wrapAgentPage = (node: React.ReactNode, heading = title) => (
    <PageFrame id={ID} title={heading} tag={ACC_EXTENSION_ENTRY_TAG}>
      {node}
    </PageFrame>
  );

  return (
    <AsyncSurface
      id={ID}
      source={agentSource}
      resetKey={`${extension}:${app}:${params.get('fleet') ?? ''}:${params.get('target') ?? ''}`}
      loading={{
        id: `${ID}-loading`,
        label: ACC_EXTENSION_ENTRY_LOADING,
        wrap: (node) => wrapAgentPage(node),
      }}
      unread={(unreadRows, retryFn) =>
        wrapAgentPage(
          <motion.div variants={cardClass} custom={sectionDelay(0)}>
            <ExtensionReadError id={`${ID}-unread`} unread={unreadRows} onRetry={retryFn ?? (() => void hub.refetch())} />
          </motion.div>,
          unreadRows[0]?.label ?? title,
        )
      }
      error={(err, retryFn) =>
        wrapAgentPage(
          <QueryReadError id={`${ID}-hub-error`} error={err} fallback={accExtensionEntryPagesFailed} onRetry={retryFn ?? (() => void hub.refetch())} />,
        )
      }
      empty={{
        id: `${ID}-not-served`,
        scene: 'extensions',
        scope: 'page',
        title: accExtensionNotServedTitle(title, app),
        body: accExtensionNotServedBody(title),
        action: { label: ACC_EXTENSION_NOT_SERVED_CLEAR, onClick: clear },
      }}
      emptyWrap={(node) =>
        wrapAgentPage(
          <motion.div variants={cardClass} custom={sectionDelay(0)}>
            {node}
          </motion.div>,
        )
      }
    >
      {(readyRow) =>
        readyRow ? (
          <EntryView key={`${readyRow.target}:${readyRow.fleet}:${readyRow.agent}`} row={readyRow} fleets={[readyRow]} mode="builder" scoped />
        ) : null
      }
    </AsyncSurface>
  );
};

/**
 * Reads the first page's body in the same breath as the pages list, so the page isn't drawn a round trip after it. The
 * fleet is the one the URL names, else the one the cache lists, else the only one; the page is the URL's `?page=`, else
 * the first the list gave last time (the cache, else this browser, `entryFirstPage.ts`). The list still decides what
 * exists: once it is in and lacks the page, the early read is cancelled and dropped, and the page reads the list's first.
 */
function useEntryFirstBody({
  rows,
  lists,
  asked,
  listing,
  mode,
  page,
}: {
  rows: readonly AgentRow[];
  lists: readonly { data?: AgentPanelEntry[]; isPending: boolean }[];
  asked: AgentRow | undefined;
  listing: readonly AgentRow[];
  mode: TopEntryMode | null;
  page: string | null;
}): void {
  const client = useQueryClient();
  const row = mode ? (asked ?? listing[0] ?? (rows.length === 1 ? rows[0] : null)) : null;
  const list = row ? lists[rows.indexOf(row)] : undefined;
  const listed = list && !list.isPending ? entryPages(list.data ?? [], mode!) : null;
  // What the list gave, kept for the next cold start.
  const first = listed?.[0]?.id;
  useEffect(() => {
    if (row && mode && first) rememberEntryPage(row, mode, first);
  }, [row, mode, first]);
  // Decided once per fleet and mode, before the list arrives: what the list gives next must not change the guess it judges.
  const at = row && mode ? `${row.target}\u0000${row.fleet ?? ''}\u0000${mode}\u0000${page ?? ''}` : '';
  const [guessed, setGuessed] = useState<{ at: string; id: string | undefined }>({ at: '', id: undefined });
  if (at && guessed.at !== at) {
    const cached = entryPages(client.getQueryData(panelKeys.list(row!)) ?? [], mode!)[0]?.id;
    setGuessed({ at, id: page ?? cached ?? rememberedEntryPage(row!, mode!) });
  }
  const guess = at && guessed.at === at ? guessed.id : undefined;
  // Watched only until the list is in: the page then watches the page it draws, which is the guess or another.
  useAgentPanel(row, row && guess && !listed ? guess : '');
  const lacking = !!row && !!guess && !!listed && !listed.some((p) => p.id === guess);
  useEffect(() => {
    if (!lacking || !mode) return;
    let cancelled = false;
    const key = panelKeys.body(row, guess);
    void client.cancelQueries({ queryKey: key, exact: true }).then(() => {
      if (!cancelled) client.removeQueries({ queryKey: key, exact: true });
    });
    if (rememberedEntryPage(row, mode) === guess) forgetEntryPage(row, mode);
    return () => {
      cancelled = true;
    };
  }, [client, lacking, row, guess, mode]);
}

/** Pre-fetches the fleet row's `/actions` list alongside `/panels` so `EntryView` does not wait sequentially. */
function usePrefetchEntryActions(row: AgentRow | null, enabled: boolean): void {
  const hub = useHubClient();
  const caps = useCapabilities();
  const fleet = row && hasActions(row) ? row.fleet : '';
  const reachable = caps.canRunExtensionAction(row?.extension, 'manager');
  const actionsOff = !row || !reachable || (caps.sessionReadOnly && !isGroupRow(row));
  useQuery({
    ...actionsQuery(row?.agent ?? '', row?.target ?? '', fleet, row?.approvals_waiting, hub, fleet),
    staleTime: NAV_STALE_MS,
    enabled: enabled && !!row && !!fleet && !actionsOff,
  });
}

/**
 * The entry once the hub listed one of the extension's group rows, or, `scoped`, the agent row it serves: mounted per
 * fleet and mode (or agent), so nothing carries over. A scoped entry lists the agent's own pages, has no header actions
 * (the Overview owns the lifecycle ones) and links back to the Overview.
 */
const EntryView: React.FC<{
  row: AgentRow;
  fleets: readonly AgentRow[];
  mode: TopEntryMode;
  scoped?: boolean;
  embed?: EntryEmbed;
}> = ({ row, fleets: fleetRows, mode, scoped = false, embed }) => {
  const params = useParams();
  const pageParam = embed ? (embed.page ?? undefined) : params.page;
  const entryExtension = embed ? (row.extension ?? row.target) : (params.extension ?? '');
  const location = useLocation();
  const navigate = useAppNavigate();
  const identityNotice = (location.state as { identityNotice?: string } | null)?.identityNotice ?? null;
  const label = extensionLabelOf(row);
  const panels = useAgentPanels(row);
  const pages = entryPages(panels.data ?? [], scoped ? 'agent' : mode).map((p) => ({
    ...p,
    key: p.id,
  }));
  const defaultExtra = !pageParam ? embed?.extraTabs.find((t) => t.placement === 'start') : undefined;
  const extraCurrent = embed?.extraTabs.find((t) => t.key === pageParam) ?? defaultExtra;
  const current = extraCurrent ? undefined : (pages.find((p) => p.id === pageParam) ?? pages[0]);
  // A scoped page of one item (one insight) keeps the panel's route and adds `?item=`; an entry of the fleet has none.
  const [entryParams] = useSearchParams();
  const item = scoped && !embed ? (entryParams.get('item') ?? '') : '';
  const { read, refresh } = useAgentPanel(row, current?.id ?? '', item);
  const openLink = usePanelRowLinkOpener(row);
  // The nav's entries and the fleet's page share the row's list.
  const runner = useAgentActionRunner(row, `${ID}-actions`, { staleTime: NAV_STALE_MS });
  const { sessionReadOnly } = useCapabilities();
  // In read-only mode the runner holds only the marked actions. Another entry opened in read-only shows none, so
  // no placeholder waits for a button.
  const shown = scoped ? runner : withActions(runner, (a) => a.entry === mode);
  const header = agentActionsHeader(sessionReadOnly && mode !== 'manager' && shown.status === 'loading' ? { ...shown, status: 'off' } : shown, ID);
  const readOnlyLine = runner.offInManager && (runner.status === 'off' || (runner.status === 'ready' && shown.actions.length === 0));
  const more = header.more;
  const fleets = fleetRows.map((r) => ({
    key: `${r.target}:${fleetGroupKeyOf(r).fleet}`,
    title: fleetNameOf(fleetGroupKeyOf(r).fleet),
    row: r,
  }));
  const fleet = fleets.find((f) => f.row === row);
  const fleetQuery = (r: AgentRow) => ({ fleet: fleetGroupKeyOf(r).fleet, target: r.target });
  const openPage = (page: string) =>
    embed
      ? embed.onPage(page)
      : navigate(
          scoped ? extensionTabRoute(entryExtension, page) : `${extensionEntryRoute(entryExtension, mode)}/${encodeURIComponent(page)}`,
          scoped ? {} : fleetQuery(row),
        );
  const clearScope = useClearAgentScope(row.extension ?? entryExtension);
  // A line's own action (Approve beside the approvals that wait): a button when the hook lists it for the person.
  const blockAction: PanelBlockActionFor = (ref) => {
    const action = shown.actions.find((a) => a.id === ref.id);
    return action ? { label: action.title, run: () => shown.choose(action), disabled: shown.running !== null } : null;
  };
  // The `/new-agent` address hands over here with the New agent modal to open. It opens once the
  // fleet's actions are in, once per hand-off: the router clears the state in a transition, which the open's own update
  // would otherwise keep interrupting. Spent, Back and a reload land on the entry alone.
  const handOff = (location.state as { newAgent?: { template?: string } } | null)?.newAgent;
  const newAgentAction = shown.actions.find(isNewAgentAction);
  const spend = useNavigate();
  const handedOff = useRef<string | null>(null);
  useEffect(() => {
    if (!handOff || !newAgentAction || handedOff.current === location.key) return;
    handedOff.current = location.key;
    shown.ask(newAgentAction, handOff.template ? { template: handOff.template } : undefined);
    spend({ pathname: location.pathname, search: location.search }, { replace: true, state: null });
  }, [handOff, newAgentAction, shown, spend, location.key, location.pathname, location.search]);
  // Inside the extension's page, the entry's New agent is the Agents table's add action, a labeled primary button in
  // its header's top-end corner. Any other primary still ends the tab row, once the list
  // is in.
  const tableAdd = embed && shown.status === 'ready' && shown.primary && isNewAgentAction(shown.primary) ? shown.primary : null;
  const tabScope: EntryTabScope = tableAdd
    ? { add: { id: `${ID}-primary`, label: tableAdd.title, onClick: () => shown.choose(tableAdd), labeled: true, disabled: shown.running !== null } }
    : {};
  // Every tab keeps the header's refresh: the open page's
  // read, from its first read on, or the read the host's tab shows (the Agents tab's agents list).
  const tabRead: EntryFreshness | undefined = extraCurrent
    ? extraCurrent.freshness
    : current
      ? { updatedAt: read.dataUpdatedAt, refreshing: read.isFetching, onRefresh: refresh }
      : undefined;
  const freshness = tabRead ? <Freshness id={ID} updatedAt={tabRead.updatedAt} refreshing={tabRead.refreshing} onRefresh={tabRead.onRefresh} /> : undefined;
  const primaryEnd = embed && !tableAdd && shown.status !== 'loading' ? header.primary : undefined;
  const moreEnd =
    embed?.actionsInTabs && shown.status !== 'loading' && more.length > 0 ? (
      <div className="-me-4 flex">
        <MoreMenu idPrefix={ID} items={more} />
      </div>
    ) : undefined;
  const tabsEnd =
    embed?.actionsInTabs && (freshness || primaryEnd || moreEnd) ? (
      <>
        {freshness}
        {primaryEnd}
        {moreEnd}
      </>
    ) : (
      primaryEnd
    );
  const body = (
    <EntryBody
      row={row}
      label={label}
      panels={panels}
      pages={pages}
      current={current}
      item={item}
      read={read}
      onRefresh={refresh}
      runner={runner}
      openLink={openLink}
      blockAction={blockAction}
      onPage={openPage}
      identityNotice={identityNotice}
      extraTabs={embed?.extraTabs}
      extraCurrent={extraCurrent}
      extraScope={tabScope}
      tabsEnd={tabsEnd}
    />
  );

  if (embed) {
    return (
      <>
        {embed.frame({
          more,
          actions: freshness,
          children: (
            <>
              {readOnlyLine && (
                <p id={`${ID}-actions-off`} title={ACC_ACTIONS_MANAGER_OFF_HINT} className="body-small text-ui-on-surface-variant">
                  <ManagerOffText id={`${ID}-actions`} visit={runner.visitFromManager} focusSelector={`#${ID}-primary, #${ID}-more`} />
                </p>
              )}
              {runner.outcome && <AgentActionOutcome id={`${ID}-actions-outcome`} outcome={runner.outcome} />}
              {body}
            </>
          ),
        })}
        {runner.dialog}
      </>
    );
  }

  // On an item page the body's own title names the item; the panel's entry title holds the place while it loads.
  // The trail reads `Home / <agent> / <panel title> / <item title>`: the panel crumb and Back open the panel without
  // its `item`. The item's key names the crumb until the body's title is known.
  const itemTitle = item ? read.data?.panel?.title : undefined;
  const pageTitle = item ? (itemTitle ?? current?.title ?? label) : label;
  const itemPage = item && current ? current : null;
  const openPanel = () => {
    if (itemPage) openPage(itemPage.id);
  };

  return (
    <PageFrame
      id={ID}
      title={pageTitle}
      wrapTitle={item ? 'unclamped' : undefined}
      tag={item ? undefined : ACC_EXTENSION_ENTRY_TAG}
      back={itemPage ? { onClick: openPanel } : undefined}
      subviewLabel={itemPage ? itemCrumbLabel(itemPage.title, itemTitle, item) : undefined}
      subviewParents={itemPage ? [{ label: itemPage.title, onBack: openPanel }] : undefined}
      more={scoped ? undefined : more}
      primary={scoped ? undefined : header.primary}
      actions={
        scoped || (current && read.data?.panel) ? (
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {scoped && (
              <>
                <button
                  id={`${ID}-overview`}
                  type="button"
                  onClick={() => navigate(ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, { app: row.agent })}
                  className={cn(ACC_TEXT_ACTION, '!h-7 mx-0 body-small')}
                >
                  {accPanelAgentOverview(row.agent)}
                </button>
                <span id={`${ID}-filter`} className="flex items-center gap-1 body-small text-ui-on-surface-variant">
                  {accPanelFilteredTo(row.agent)}
                  <button id={`${ID}-filter-clear`} type="button" aria-label={ACC_PANEL_FILTER_CLEAR_ARIA} onClick={clearScope} className={cn(ACC_TEXT_ACTION, '!h-7 mx-0 body-small')}>
                    {ACC_PANEL_FILTER_CLEAR}
                  </button>
                </span>
              </>
            )}
            {current && read.data?.panel && <Freshness id={ID} updatedAt={read.dataUpdatedAt} refreshing={read.isFetching} onRefresh={refresh} />}
          </span>
        ) : undefined
      }
    >
      {readOnlyLine && !scoped && (
        <p id={`${ID}-actions-off`} title={ACC_ACTIONS_MANAGER_OFF_HINT} className="body-small text-ui-on-surface-variant">
          <ManagerOffText id={`${ID}-actions`} visit={runner.visitFromManager} focusSelector={`#${ID}-primary, #${ID}-more`} />
        </p>
      )}
      {runner.status === 'error' && (
        <p id={`${ID}-actions-error`} role="alert" title={runner.error} className="body-small text-ui-on-surface-variant">
          {ADK_FLEET_ACTIONS_UNAVAILABLE}{' '}
          <button id={`${ID}-actions-retry`} type="button" onClick={runner.retry} className={cn(ACC_TEXT_ACTION, '!h-7 mx-0 body-small')}>
            {ADK_FLEET_ACTIONS_RETRY}
          </button>
        </p>
      )}
      {runner.outcome && <AgentActionOutcome id={`${ID}-actions-outcome`} outcome={runner.outcome} />}
      {fleets.length > 1 ? (
        <>
          <SubTabs
            id={FLEETS}
            label={accExtensionFleetsAria(label)}
            tabs={fleets}
            current={fleet}
            onOpen={(f) => navigate(extensionEntryRoute(entryExtension, mode), fleetQuery(f.row))}
          />
          {/* Everything under the fleet strip is that fleet's: its tab panel. */}
          <div {...subTabPanelProps(FLEETS, fleets, fleet)} className="flex min-w-0 flex-col gap-6">
            {body}
          </div>
        </>
      ) : (
        body
      )}
      {mode === 'manager' && (
        <p className="body-small">
          <button
            id={`${ID}-agents-link`}
            type="button"
            onClick={() => navigate(fleetGroupPath(fleetGroupKeyOf(row)))}
            className={cn(ACC_TEXT_ACTION, '!h-7 mx-0 body-small')}
          >
            {accExtensionEntryAgentsLink(fleetNameOf(fleetGroupKeyOf(row).fleet))}
          </button>
        </p>
      )}
      {runner.dialog}
    </PageFrame>
  );
};

const FLEETS = `${ID}-fleets`;

/** A host tab's scope when the entry hands it nothing. */
const NO_SCOPE: EntryTabScope = {};

/** The open fleet's pages: a strip of its pages of this mode over the open one, or why there are none. */
const EntryBody: React.FC<{
  row: AgentRow;
  label: string;
  panels: ReturnType<typeof useAgentPanels>;
  pages: (AgentPanelEntry & { key: string })[];
  current: (AgentPanelEntry & { key: string }) | undefined;
  /** The item the open page shows (one insight), or '' for the panel itself. */
  item: string;
  read: ReturnType<typeof useAgentPanel>['read'];
  onRefresh: () => void;
  runner: AgentActionRunner;
  openLink: PanelPageLinkOpener | undefined;
  blockAction: PanelBlockActionFor;
  onPage: (id: string) => void;
  identityNotice?: string | null;
  extraTabs?: readonly EntryExtraTab[];
  extraCurrent?: EntryExtraTab;
  /** What the entry hands the open host tab (its New agent, for the Agents table's header). */
  extraScope?: EntryTabScope;
  /** Inside a host page, the entry's own labeled actions end its tab row: they act on its pages. */
  tabsEnd?: React.ReactNode;
}> = ({ row, label, panels, pages, current, item, read, onRefresh, runner, openLink, blockAction, onPage, identityNotice, extraTabs = [], extraCurrent, extraScope = NO_SCOPE, tabsEnd }) => {
  const startTabs = extraTabs.filter((t) => t.placement === 'start').map((t) => ({ key: t.key, id: t.key, title: t.title }));
  const endTabs = extraTabs.filter((t) => t.placement !== 'start').map((t) => ({ key: t.key, id: t.key, title: t.title }));
  const tabs = [...startTabs, ...pages, ...endTabs];
  const bodySource: AsyncSource<(AgentPanelEntry & { key: string }) | { key: string; id: string; title: string } | null, unknown> = {
    data: panels.isError || panels.isPending ? undefined : (current ?? (extraCurrent ? tabs.find((t) => t.key === extraCurrent.key) : undefined) ?? null),
    isPending: panels.isPending,
    error: panels.isError ? (panels.error ?? accExtensionEntryPagesFailed) : null,
    retry: () => void panels.refetch(),
    isEmpty: (p) => p === null,
  };

  return (
    <AsyncSurface
      id={ID}
      source={bodySource}
      resetKey={`${row.target}:${row.fleet ?? ''}:${row.agent}:${item}`}
      loading={{ id: `${ID}-loading`, label: ACC_EXTENSION_ENTRY_LOADING }}
      error={(err, retryFn) => (
        <QueryReadError id={`${ID}-error`} error={err} fallback={accExtensionEntryPagesFailed} onRetry={retryFn ?? (() => void panels.refetch())} />
      )}
      empty={{
        id: `${ID}-none`,
        scene: 'extensions',
        scope: 'page',
        title: ACC_EXTENSION_ENTRY_NONE_TITLE,
        body: accExtensionEntryNoneBody(label),
        action: { label: ACC_BROWSE_EXTENSIONS_CTA, onClick: () => openAccExtensions() },
      }}
      emptyWrap={(node) => (
        <motion.div variants={cardClass} custom={sectionDelay(0)}>
          {node}
        </motion.div>
      )}
    >
      {(readyCurrent) =>
        readyCurrent ? (
          <>
            {tabsEnd ? (
              <div data-ext-tabs-row="" className="flex min-w-0 items-center justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <SubTabs id={ID} label={accExtensionPagesAria(label)} tabs={tabs} current={readyCurrent} onOpen={(p) => onPage(p.id)} />
                </div>
                <div className="flex shrink-0 items-center gap-2">{tabsEnd}</div>
              </div>
            ) : (
              <SubTabs id={ID} label={accExtensionPagesAria(label)} tabs={tabs} current={readyCurrent} onOpen={(p) => onPage(p.id)} />
            )}
            <div {...subTabPanelProps(ID, tabs, readyCurrent)} className="flex min-w-0 flex-col gap-6">
              {extraCurrent ? (
                extraCurrent.render(extraScope)
              ) : readyCurrent.id === 'identity' && read.data?.panel?.identity ? (
                <AgentIdentitySection
                  key={row.agent}
                  row={row}
                  panel={read.data.panel as typeof read.data.panel & { identity: NonNullable<typeof read.data.panel.identity> }}
                  onRefresh={onRefresh}
                  initialNotice={identityNotice}
                />
              ) : (
                <ExtensionSlot
                  id={`${ID}-panel-slot`}
                  extension={row.extension ?? row.target}
                  resetKey={`${row.agent}:${readyCurrent.id}:${item}`}
                  onRetry={onRefresh}
                  nested
                >
                  <AgentPanelContent id={`${ID}-panel`} read={read} label={label} agent={row.agent} rowAction={rowActionOn(runner)} openLink={openLink} blockAction={blockAction} onRefresh={onRefresh} />
                </ExtensionSlot>
              )}
            </div>
          </>
        ) : null
      }
    </AsyncSurface>
  );
};

/**
 * A table row's action on this entry: one of the row's actions the hub lists for the person, with the param among
 * those its dialog asks for, opening the dialog on the row's key (or first cell); none when it isn't one of its choices.
 * New agent's opens the New agent modal over this page with the row's template.
 */
function rowActionOn(runner: AgentActionRunner): PanelRowActionFor {
  return (ref, key: PanelCell) => {
    const action: AgentActionSpec | undefined = runner.actions.find((a) => a.id === ref.id);
    const param = action && dialogParams(action).find((p) => p.name === ref.param);
    const value = String(key);
    if (!action || !param || (Array.isArray(param.choices) && !param.choices.includes(value))) return null;
    return {
      label: action.title,
      run: () => runner.ask(action, { [param.name]: value }),
      disabled: runner.running !== null,
    };
  };
}
