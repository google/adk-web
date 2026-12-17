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
 * An extension's page on an agent: `/agents/<app>/ext/<extension>/<page>`. It resolves the hook panel (the entry the
 * extension serves the agent from, else a binding extension's `agent-panels/v1` panel on the agent's core row).
 *
 * States: the agents list loads in place; an agent no extension serves is an empty state.
 */
import React, { useMemo } from 'react';
import { motion } from 'framer-motion';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ROUTES } from '../../../routes.ts';
import type { AgentActionSpec, AgentPanelEntry, AgentRow, PanelCell } from '../../../hub/index.ts';
import { cardClass } from '../../../ui/shared/motion.ts';
import { ACC_TEXT_ACTION } from '../../../ui/shared/hoverInk.ts';
import { SubTabs, subTabPanelProps } from '../../../platform/shared/SubTabs.tsx';
import {
  ACC_EMPTY_OPEN_OVERVIEW,
  ACC_EXTENSION_ENTRY_TAG,
  ACC_PANEL_LOADING,
} from '../../../copy.ts';
import {
  ACC_EXT_BINDINGS_PANELS_ERROR,
  ACC_EXT_BINDINGS_PANEL_NOT_FOUND_TITLE,
  ACC_EXT_BINDINGS_RETRY,
  accExtBindingsBackToAgent,
  accExtBindingsPagesAria,
  accExtBindingsPanelNotFoundBody,
} from '../../../copy/extBindings.ts';
import { deployTargetOf, useApp, useAppNavigate, useRowScope } from '../../../platform/core/state.ts';
import {
  agentPanelPageRoute,
  coreAgentRow,
  extensionLabelFor,
  extensionServes,
} from '../../../platform/extensions/extensionEntries.ts';
import { AgentEntry } from '../../extensions/entries/ExtensionEntryPage.tsx';
import {
  useDecoratedAgentPanels,
  useExtensionEntries,
  useExtensionStaticPanels,
} from '../../../platform/extensions/useExtensionEntries.ts';
import { useHubAgents } from '../../../platform/fleet/useHubAgents.ts';
import { AsyncSurface, type AsyncSource } from '../../../platform/asyncState/index.ts';
import { Freshness, PageFrame, SectionSkeleton, sectionDelay } from '../../../platform/shared/PageFrame.tsx';
import { SectionCard } from '../../../ui/shared/calm/SectionCard.tsx';
import { AgentPanelContent } from '../../../platform/extensions/AgentPanelContent.tsx';
import type { PanelBlockActionFor, PanelRowActionFor } from '../../../platform/extensions/AgentPanelBlocks.tsx';
import { ExtensionSlot, useExtensions } from '../../../platform/extensions/index.ts';
import { itemCrumbLabel, useAgentPanel, usePanelRowLinkOpener } from '../../../platform/extensions/agentPanelsSource.ts';
import {
  AgentActionOutcome,
  NAV_STALE_MS,
  useAgentActionRunner,
  type AgentActionRunner,
} from '../../../platform/fleet/AgentActions.tsx';
import { agentActionsHeader } from '../../../platform/fleet/agentActionsHeader.tsx';
import { dialogParams } from '../../../platform/fleet/agentActionsModel.ts';

const ID = 'adk-agent-panel';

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

interface CorePanelViewProps {
  readonly app: string;
  readonly panelId: string;
  readonly requestedExtension: string;
  readonly row: AgentRow;
}

const CoreAgentPanelView: React.FC<CorePanelViewProps> = ({
  app,
  panelId,
  requestedExtension,
  row,
}) => {
  const [params] = useSearchParams();
  // One item of the panel (one insight): the address keeps the panel's route and adds `?item=`.
  const item = params.get('item') ?? '';
  const navigate = useAppNavigate();
  const entries = useExtensionEntries();
  const extensions = useExtensions();
  const staticPanels = useExtensionStaticPanels(Boolean(requestedExtension));
  const staticMatch = useMemo(() => {
    if (!requestedExtension) return null;
    const declared = staticPanels[requestedExtension] ?? [];
    return declared.find((p) => p.placement.mode === 'agent' && p.id === panelId) ?? null;
  }, [staticPanels, requestedExtension, panelId]);
  // Skip the blocking /agents/{app}/panels list read when static session metadata already knows this panel.
  const panelsQuery = useDecoratedAgentPanels(row, !staticMatch);
  const openLink = usePanelRowLinkOpener(row);

  const allPanels = useMemo(() => {
    if (!staticMatch) return panelsQuery.panels;
    const declared = (staticPanels[requestedExtension] ?? []).filter((p) => p.placement.mode === 'agent');
    return declared.length > 0 ? declared : panelsQuery.panels;
  }, [staticMatch, staticPanels, requestedExtension, panelsQuery.panels]);

  const current = useMemo(() => {
    if (staticMatch) return staticMatch;
    const all = allPanels;
    if (requestedExtension) {
      const scoped = all.find((p) => p.extension === requestedExtension && p.id === panelId);
      if (scoped) return scoped;
    }
    return all.find((p) => p.id === panelId) ?? null;
  }, [staticMatch, allPanels, panelId, requestedExtension]);

  const activeExtension = current?.extension ?? requestedExtension;
  const extensionLabel = activeExtension
    ? extensionLabelFor(activeExtension, { entries, specs: extensions })
    : app;

  const subTabs = useMemo(() => {
    const extPanels = activeExtension
      ? allPanels.filter((p) => p.extension === activeExtension)
      : allPanels;
    return extPanels.map((p) => ({ ...p, key: p.id }));
  }, [allPanels, activeExtension]);

  const activeTab = useMemo(
    () => (current ? subTabs.find((t) => t.key === current.id) : undefined),
    [subTabs, current],
  );

  const panel = useAgentPanel(current ? row : null, current?.id ?? '', item);
  const runner = useAgentActionRunner(current ? row : null, `${ID}-actions`, {
    staleTime: NAV_STALE_MS,
    extension: activeExtension || undefined,
    onAfterAction: panel.refresh,
  });
  const header =
    runner.status === 'ready' && runner.actions.length > 0
      ? agentActionsHeader(runner, ID)
      : { primary: undefined, more: [] };
  const blockAction: PanelBlockActionFor = (ref) => {
    const action = runner.actions.find((a) => a.id === ref.id);
    return action ? { label: action.title, run: () => runner.choose(action), disabled: runner.running !== null } : null;
  };
  const {
    isLoading: panelsLoading,
    isFetching: panelsFetching,
    isError: panelsIsError,
    error: panelsError,
    refetch: refetchPanels,
  } = panelsQuery;

  // On an item page the body's own title names the item; the panel's entry title holds the place while it loads.
  // The trail reads `Home / <agent> / <panel title> / <item title>`: the panel crumb and Back open the panel without
  // its `item`. The item's key names the crumb until the body's title is known.
  const itemTitle = item ? panel.read.data?.panel?.title : undefined;
  const pageTitle = itemTitle ?? current?.title ?? extensionLabel;
  const itemPage = item && current ? current : null;
  const openPanel = () => {
    if (!itemPage) return;
    const to = agentPanelPageRoute(app, itemPage.extension, itemPage.id);
    navigate(to.route, to.extra);
  };

  const panelSource = useMemo<AsyncSource<AgentPanelEntry | null, Error>>(
    () => ({
      data: !staticMatch && panelsLoading ? undefined : current,
      isPending: !staticMatch && panelsLoading,
      isFetching: !staticMatch && panelsFetching,
      error: !staticMatch && panelsIsError ? ((panelsError as Error | null) ?? new Error(ACC_EXT_BINDINGS_PANELS_ERROR)) : null,
      retry: () => void refetchPanels(),
      isEmpty: (p) => p === null,
    }),
    [staticMatch, panelsLoading, panelsFetching, panelsIsError, panelsError, refetchPanels, current],
  );

  return (
    <>
      <PageFrame
        id={ID}
        title={pageTitle}
        wrapTitle={item ? 'unclamped' : undefined}
        tag={item ? undefined : current ? extensionLabel : ACC_EXTENSION_ENTRY_TAG}
        back={itemPage ? { onClick: openPanel } : undefined}
        subviewLabel={itemPage ? itemCrumbLabel(itemPage.title, itemTitle, item) : undefined}
        subviewParents={itemPage ? [{ label: itemPage.title, onBack: openPanel }] : undefined}
        primary={header.primary}
        more={header.more.length > 0 ? header.more : undefined}
        actions={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Link to={deployTargetOf(ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, params, {}, app)} className={ACC_TEXT_ACTION}>
              {accExtBindingsBackToAgent(app)}
            </Link>
            {current && panel.read.data?.panel && (
              <Freshness
                id={ID}
                updatedAt={panel.read.dataUpdatedAt}
                refreshing={panel.read.isFetching}
                onRefresh={panel.refresh}
              />
            )}
          </span>
        }
      >
        {runner.outcome && <AgentActionOutcome id={`${ID}-actions-outcome`} outcome={runner.outcome} />}
        <AsyncSurface
          id={ID}
          source={panelSource}
          resetKey={`${app}:${requestedExtension}:${panelId}:${item}`}
          loading={{
            id: `${ID}-loading`,
            shape: 'cards',
            label: ACC_PANEL_LOADING,
            skeleton: <SectionSkeleton id={`${ID}-skeleton`} rows={4} />,
          }}
          error={(_err, retryFn) => (
            <SectionCard id={`${ID}-error-card`}>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-ui-on-surface-variant">
                <span>{ACC_EXT_BINDINGS_PANELS_ERROR}</span>
                <button type="button" onClick={() => retryFn?.()} className={ACC_TEXT_ACTION}>
                  {ACC_EXT_BINDINGS_RETRY}
                </button>
              </div>
            </SectionCard>
          )}
          empty={{
            id: `${ID}-not-found`,
            scene: 'agents',
            scope: 'page',
            title: ACC_EXT_BINDINGS_PANEL_NOT_FOUND_TITLE,
            body: accExtBindingsPanelNotFoundBody(app, panelId),
            action: {
              label: ACC_EMPTY_OPEN_OVERVIEW,
              onClick: () => navigate(ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, { app }),
            },
          }}
          emptyWrap={(node) => (
            <motion.div variants={cardClass} custom={sectionDelay(0)}>
              {node}
            </motion.div>
          )}
        >
          {(readyCurrent) => {
            if (!readyCurrent) return null;
            return (
              <>
                <SubTabs
                  id={ID}
                  label={accExtBindingsPagesAria(extensionLabel)}
                  tabs={subTabs}
                  current={activeTab}
                  onOpen={(tab) => {
                    const to = agentPanelPageRoute(app, tab.extension, tab.id);
                    navigate(to.route, to.extra);
                  }}
                />
                {/* The open tab's panel while the strip shows (one tab: no strip, the body alone). */}
                <div {...subTabPanelProps(ID, subTabs, activeTab)}>
                  <ExtensionSlot
                    id={`${ID}-slot`}
                    extension={activeExtension || row.target}
                    resetKey={`${app}:${readyCurrent.id}:${item}`}
                    onRetry={panel.refresh}
                    nested
                  >
                    <AgentPanelContent
                      id={`${ID}-content`}
                      read={panel.read}
                      label={extensionLabel}
                      agent={app}
                      rowAction={rowActionOn(runner)}
                      openLink={openLink}
                      blockAction={blockAction}
                    />
                  </ExtensionSlot>
                </div>
              </>
            );
          }}
        </AsyncSurface>
      </PageFrame>
      {runner.dialog}
    </>
  );
};

export const AgentPanelPage: React.FC = () => {
  const { extension = '', page = '' } = useParams();
  const app = useApp();
  const scope = useRowScope();
  const agents = useHubAgents({ unlistedIfMissing: app });
  const rows = agents.data?.rows ?? [];
  const serving = extensionServes(rows, extension, app, scope);
  const coreRow = serving ? null : coreAgentRow(rows.filter((r) => r.agent === app), scope);
  if (serving) return <AgentEntry extension={extension} app={app} />;
  if (coreRow) return <CoreAgentPanelView app={app} panelId={page} requestedExtension={extension} row={coreRow} />;
  // No row names the agent: the entry's own states (loading, unread, "doesn't serve").
  return <AgentEntry extension={extension} app={app} />;
};

export default AgentPanelPage;
