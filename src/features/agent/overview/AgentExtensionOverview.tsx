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
 * The Overview of an agent an extension serves (one of an extension fleet's agents), laid out as an ADK agent's:
 * the page header names the agent with the extension's label as a tag (`AdkAgentOverviewPage`), then
 *
 * 1. Key metrics: the agent's state and attention from its row (`agents-list/v1`), the first meter one of its
 *    first panels sends (a budget), and a card per metric the extensions measure for this row (`metrics/v1`: spend,
 *    tokens, runs), each in the card anatomy. ACC adds no checks of its own (#5).
 * 2. Recent activity: the newest events of the first timeline its panels send, with the button to that panel's page.
 * 3. Details: Status (harness, its fleet or results location, "shared by everyone in the fleet" on a `team` row, the
 *    row's own `details` lines as the extension sent them, and who can act on it: "only its owner" when the row's
 *    `you_can` lacks `chat` and it is no team agent, a neutral line otherwise) and Links, the extension's tabs
 *    that no panel covers and that aren't the agent's Playground, opening on the extension's own origin.
 *
 * Nothing names an extension: the cards read whatever the serving extension sends through the panels, tabs and actions
 * routes (19, 20, 13, 17), so any extension gets this page. The agent's panels and Traces are in its nav, and the
 * actions in the header's menu (`useAgentActionRunner`), but for the one the extension marks primary, the header's button. An agent known only from eval sources (`isFleetlessAgentRow`)
 * shows where its results are read instead of a fleet, and offers no actions.
 */
import { VizSkeletonPill } from '../../../ui/shared/dataviz/VizParts.tsx';
import { SkeletonLine } from '../../../ui/feedback/Skeleton.tsx';
import { createKeyCounter } from '../../../ui/shared/listKey.ts';
import React, { useMemo } from 'react';
import { motion } from 'framer-motion';
import { cn } from '../../../lib/utils.ts';
import { Icon } from '../../../styles/Icons.tsx';
import type { AgentRow, PanelTone } from '../../../hub/index.ts';
import { ACC_CARD, ACC_CARD_HEADER, ACC_CARD_LIST, ACC_CARD_MUTED, ACC_CARD_ROW, ACC_CARD_TEXT, ACC_CARD_TITLE } from '../../../ui/shared/card.ts';
import { ACC_TEXT_ACTION, ACC_TEXT_ACTION_SMALL } from '../../../ui/shared/hoverInk.ts';
import { ACC_CARD_STAGGER_S, cardClass } from '../../../ui/shared/motion.ts';
import { ConnectedColumns, useColumnOrder } from '../../../platform/shared/calm/ConnectedColumns.tsx';
import { useAppNavigate } from '../../../platform/core/state.ts';
import { playgroundLinkFor } from '../../../platform/extensions/playgroundLink.ts';
import { fill } from '../../../platform/shared/evalFormat.ts';
import { tabStartNote } from '../../../platform/fleet/fleetTabsSource.ts';
import { useAgentTabs } from '../../../platform/fleet/useHubAgents.ts';
import { ManagerOffText, type AgentActionRunner } from '../../../platform/fleet/AgentActions.tsx';
import { extensionLabelOf, fleetNameOf, isFleetlessAgentRow, isTeamRow, rowAttention } from '../../../platform/core/extensionRowsModel.ts';
import { formatMetricValue, metricTitle, rowMetrics } from '../../../platform/metrics/metricsModel.ts';
import { useHubMetrics, useHubMetricsPending, useHubMetricsUnread } from '../../../platform/metrics/useHubMetrics.ts';
import { ExtensionUnreadError } from '../../../platform/extensions/extensionUnread.ts';
import { QueryReadError } from '../../../platform/extensions/ExtensionReadError.tsx';
import { isUnreadRow } from '../../../hub/lastGoodRows.ts';
import { useHubHost } from '../../../platform/shared/capabilitiesStore.ts';
import { Section, PageStatusMark, sectionDelay } from '../../../platform/shared/PageFrame.tsx';
import { AgentBindingsOverview } from './AgentBindingsOverview.tsx';
import { PanelTimeline, meterNumber } from '../../../platform/extensions/AgentPanelBlocks.tsx';
import { type Status } from '../../../platform/shared/calm/StatusCard.tsx';
import { KeyMetricsSection, type KeyMetricsEntry } from '../../metrics/index.ts';
import { pageKeyMetricsStore, useKeyMetricList } from '../../../platform/shared/keyMetricsStore.ts';
import { ACC_KM_DIALOG_LEAD_AGENT } from '../../../copy/w3.ts';
import { ACC_TILES_METER_LEFT, ACC_TILES_METER_USED } from '../../../copy/sdkTiles.ts';
import { accPanelMeterLabel, accPanelMeterOf } from '../../../copy/agentPanels.ts';
import { agentPanelRoute, uncoveredTabs, useAgentPanels, useOverviewPanelFacts } from '../../../platform/extensions/agentPanelsSource.ts';
import {
  ACC_CONNECTED_COLUMNS_LABEL,
  ACC_OVERVIEW_ABOUT_HARNESS,
  ACC_OVERVIEW_EXT_ACTIONS,
  ACC_OVERVIEW_EXT_ATTENTION,
  ACC_OVERVIEW_EXT_ATTENTION_FLAG_SUB,
  ACC_OVERVIEW_EXT_ATTENTION_NONE,
  ACC_OVERVIEW_EXT_ATTENTION_NONE_SUB,
  ACC_OVERVIEW_EXT_DETAILS,
  ACC_OVERVIEW_EXT_FLEET,
  ACC_OVERVIEW_EXT_KIND,
  ACC_OVERVIEW_EXT_KIND_TEAM,
  ACC_OVERVIEW_EXT_LINKS,
  ACC_OVERVIEW_EXT_LINKS_LOADING,
  ACC_OVERVIEW_EXT_NO_HARNESS,
  ACC_OVERVIEW_EXT_OWNER_ONLY,
  ACC_OVERVIEW_EXT_PANELS_LOADING,
  ACC_OVERVIEW_EXT_RECENT_ACTIVITY,
  ACC_OVERVIEW_EXT_RESULTS,
  ACC_OVERVIEW_EXT_STATE,
  ACC_OVERVIEW_EXT_STATUS,
  ADK_FLEET_ACTIONS_REMOTE,
  ADK_FLEET_ACTIONS_REMOTE_HINT,
  ACC_ACTIONS_MANAGER_OFF_HINT,
  ADK_FLEET_ACTIONS_RETRY,
  ADK_FLEET_ACTIONS_UNAVAILABLE,
  ADK_FLEET_EXT_ATTENTION_FLAG,
  ADK_FLEET_VIEW_OPEN,
  accOverviewExtLinksFailed,
  accOverviewExtPanelsFailed,
  ACC_METRIC_UNREAD,
  accOverviewOpenPage,
  ACC_METRIC_OVERVIEW_SUB_LATEST,
  ACC_METRIC_OVERVIEW_SUB_WINDOW,
  ACC_METRIC_WINDOW_LONG_24H,
  ACC_METRIC_WINDOW_LONG_7D,
} from '../../../copy.ts';

const ID = 'adk-agent-overview-ext';
// The Overview shows the newest few events; the panel's own page has the rest.
const RECENT_EVENTS = 5;

/** A card in the Overview's anatomy: a title (with an optional status mark), then its body. */
const Card: React.FC<{ id: string; title: string; index: number; delay: number; className?: string; mark?: React.ReactNode; children: React.ReactNode }> = ({
  id,
  title,
  index,
  delay,
  className,
  mark,
  children,
}) => (
  <motion.section variants={cardClass} custom={delay + index * ACC_CARD_STAGGER_S} id={id} aria-labelledby={`${id}-title`} className={cn(ACC_CARD, className)}>
    <div className={cn(ACC_CARD_HEADER, 'justify-between')}>
      <h3 id={`${id}-title`} className={cn(ACC_CARD_TITLE, 'truncate')}>
        {title}
      </h3>
      {mark}
    </div>
    {children}
  </motion.section>
);

/** The page whose own list of key metrics this is (`acc.kpis.agent-ext.agent.<agent>`): an extension agent's Overview. */
const KEY_METRICS_PAGE = 'agent-ext';

/**
 * A meter as a Key metrics cell: the title, the figure with "of $25.00" as its small text, footer rows for the share used and the amount left
 * (no track bar), the extension's sentence as the rows' tooltip, and the panel's page as the foot's quiet text action.
 */
function meterStatus(meter: NonNullable<ReturnType<typeof useOverviewPanelFacts>['meter']>, open: () => void): Status {
  const { block, panel } = meter;
  const value = meterNumber(block.value, block.unit);
  const max = meterNumber(block.max, block.unit);
  const share = block.max > 0 ? Math.max(0, Math.min(1, block.value / block.max)) : 0;
  return {
    id: `${ID}-meter`,
    title: panel.title,
    value,
    detail: block.unit !== '%' || block.max !== 100 ? accPanelMeterOf(max) : undefined,
    footer: {
      label: accPanelMeterLabel(block.label, value, max),
      title: block.detail || undefined,
      kind: 'list',
      rows: [
        { label: ACC_TILES_METER_USED, value: `${Math.round(share * 100)}%` },
        { label: ACC_TILES_METER_LEFT, value: meterNumber(Math.max(0, block.max - block.value), block.unit) },
      ],
    },
    foot: (
      <button id={`${ID}-meter-open`} type="button" className={ACC_TEXT_ACTION_SMALL} onClick={open}>
        {accOverviewOpenPage(panel.title)}
      </button>
    ),
  };
}

/** The row's own answer to "does it need me": the extension's reason, a plain flag, or none. */
function attentionOf(row: AgentRow): { value: string; sub: string; flagged: boolean } {
  const attention = rowAttention(row);
  if (attention === null) return { value: ACC_OVERVIEW_EXT_ATTENTION_NONE, sub: ACC_OVERVIEW_EXT_ATTENTION_NONE_SUB, flagged: false };
  if (attention === true) return { value: ADK_FLEET_EXT_ATTENTION_FLAG, sub: ACC_OVERVIEW_EXT_ATTENTION_FLAG_SUB, flagged: true };
  return { value: ADK_FLEET_EXT_ATTENTION_FLAG, sub: attention, flagged: true };
}

/**
 * Whether the row marks the agent as someone else's: the extension lets the person view it but not chat with it
 * (`you_can`, agents-list/v1), as Substrate does for every agent its owner isn't.
 */
const isSomeoneElses = (row: AgentRow): boolean => !row.you_can.includes('chat') && !isTeamRow(row);

/** A detail's value color: its tone, neutral as the other values are. */
const DETAIL_TONE: Record<PanelTone, string> = {
  neutral: ACC_CARD_MUTED,
  positive: 'body-medium text-ui-positive',
  warning: 'body-medium text-ui-warning',
  error: 'body-medium text-ui-error',
};

/**
 * Why the person can't act on the agent, in words, or null when there's nothing to say: the header holds its actions
 * (the primary as its button, the rest in its menu), so the card doesn't point at them, and says nothing while they load.
 */
const ActionsLine: React.FC<{ row: AgentRow; runner: AgentActionRunner }> = ({ row, runner }) => {
  if (runner.status === 'off')
    return (
      <span id={`${ID}-actions-remote`} title={runner.offInManager ? ACC_ACTIONS_MANAGER_OFF_HINT : ADK_FLEET_ACTIONS_REMOTE_HINT} className={ACC_CARD_MUTED}>
        {runner.offInManager ? <ManagerOffText id={`${ID}-actions`} visit={runner.visitFromManager} focusSelector="#adk-agent-overview-more" /> : ADK_FLEET_ACTIONS_REMOTE}
      </span>
    );
  if (runner.status === 'error' || (runner.status === 'ready' && runner.actions.length === 0 && runner.notes.length > 0))
    return (
      <span id={`${ID}-actions-unavailable`} title={runner.error} className={cn(ACC_CARD_MUTED, 'flex flex-wrap items-center justify-end gap-x-1')}>
        {runner.status === 'error' ? ADK_FLEET_ACTIONS_UNAVAILABLE : runner.notes.join(' ')}
        <button id={`${ID}-actions-retry`} type="button" onClick={runner.retry} className={cn(ACC_TEXT_ACTION, '!h-7 mx-0 body-small')}>
          {ADK_FLEET_ACTIONS_RETRY}
        </button>
      </span>
    );
  // Only the row's own signal says the agent is someone else's.
  if (runner.status === 'ready' && runner.actions.length === 0 && isSomeoneElses(row))
    return (
      <span id={`${ID}-actions-who`} className={ACC_CARD_MUTED}>
        {ACC_OVERVIEW_EXT_OWNER_ONLY}
      </span>
    );
  return null;
};

/** The Actions row, only when `ActionsLine` has something to say. */
const showsActionsLine = (row: AgentRow, runner: AgentActionRunner): boolean =>
  runner.status === 'off' ||
  runner.status === 'error' ||
  (runner.status === 'ready' && runner.actions.length === 0 && (runner.notes.length > 0 || isSomeoneElses(row)));

const StatusCard: React.FC<{ row: AgentRow; runner: AgentActionRunner | null; delay: number; className?: string }> = ({ row, runner, delay, className }) => {
  // An agent outside any fleet names where its extension reads its eval runs instead.
  const where = isFleetlessAgentRow(row) ? [ACC_OVERVIEW_EXT_RESULTS, row.where] : [ACC_OVERVIEW_EXT_FLEET, fleetNameOf(row.where)];
  const rows: [string, React.ReactNode, string?, PanelTone?][] = [
    ...(row.harness ? [[ACC_OVERVIEW_ABOUT_HARNESS, row.harness] as [string, string]] : []),
    [where[0], where[1], row.where],
    ...(isTeamRow(row) ? [[ACC_OVERVIEW_EXT_KIND, ACC_OVERVIEW_EXT_KIND_TEAM] as [string, string]] : []),
    ...(row.details ?? []).map((d): [string, string, string?, PanelTone?] => [d.label, d.value, undefined, d.tone]),
  ];
  const keyOf = createKeyCounter();
  return (
    <Card id={`${ID}-status`} title={ACC_OVERVIEW_EXT_STATUS} index={0} delay={delay} className={className}>
      <dl className={ACC_CARD_LIST}>
        {rows.map(([label, value, title, tone]) => (
          <div key={keyOf(label)} className={ACC_CARD_ROW}>
            <dt className={cn(ACC_CARD_TEXT, 'shrink-0')}>{label}</dt>
            <dd
              className={cn(DETAIL_TONE[tone && Object.hasOwn(DETAIL_TONE, tone) ? tone : 'neutral'], 'ms-auto min-w-0 truncate text-right')}
              title={title ?? (typeof value === 'string' ? value : undefined)}
            >
              {value}
            </dd>
          </div>
        ))}
        {runner && showsActionsLine(row, runner) && (
          <div className={ACC_CARD_ROW}>
            <dt className={cn(ACC_CARD_TEXT, 'shrink-0')}>{ACC_OVERVIEW_EXT_ACTIONS}</dt>
            <dd className="ms-auto min-w-0 text-right">
              <ActionsLine row={row} runner={runner} />
            </dd>
          </div>
        )}
      </dl>
    </Card>
  );
};

/** The extension's tabs no panel covers, other than the agent's Playground, and whether the Links card shows. */
function useAgentLinks(row: AgentRow) {
  const tabs = useAgentTabs(row);
  const panels = useAgentPanels(row);
  // The agent's Playground row opens the tab that replaces it, so it isn't listed again; a tab that names an action
  // has no page to link.
  const playground = playgroundLinkFor(tabs.data ?? [], [row.extension ?? row.target]);
  // A failed panels read leaves the tabs as they are: each tab still links out.
  const links = uncoveredTabs(tabs.data ?? [], panels.data ?? []).filter((t) => t.url && !(playground && t.replaces === 'playground' && t.url === playground.url));
  return { tabs, panels, links, shown: !(tabs.isSuccess && !panels.isLoading && links.length === 0) };
}

/** The extension's tabs no panel covers, other than the agent's Playground: each opens on the extension's own origin. */
const LinksCard: React.FC<{ row: AgentRow; delay: number; className?: string }> = ({ row, delay, className }) => {
  const host = useHubHost();
  const { tabs, panels, links, shown } = useAgentLinks(row);
  if (!shown) return null;
  return (
    <Card id={`${ID}-links`} title={ACC_OVERVIEW_EXT_LINKS} index={1} delay={delay} className={className}>
      <ul id={`${ID}-links-list`} className={ACC_CARD_LIST}>
        {(tabs.isLoading || panels.isLoading) && (
          // The links it will list, in bones where their words will stand, never words: the status
          // names what loads for a screen reader.
          <>
            <li className={ACC_CARD_ROW}>
              <span id={`${ID}-links-loading`} role="status" className="sr-only">
                {ACC_OVERVIEW_EXT_LINKS_LOADING}
              </span>
              <SkeletonLine className="body-medium" width={148} />
            </li>
            <li aria-hidden className={ACC_CARD_ROW}>
              <SkeletonLine className="body-medium" width={120} delay={80} />
            </li>
          </>
        )}
        {tabs.isError && (
          <li id={`${ID}-links-error`} className={ACC_CARD_MUTED}>
            {accOverviewExtLinksFailed(tabs.error instanceof Error ? tabs.error.message : '')}
          </li>
        )}
        {!panels.isLoading &&
          links.map((entry) => {
            const startNote = tabStartNote(entry, row.agent, host);
            return (
              <li key={`${entry.extension ?? ''}/${entry.id}`} className={ACC_CARD_ROW}>
                {startNote ? (
                  <span id={`${ID}-link-${entry.id}`} className={ACC_CARD_MUTED}>
                    {startNote}
                  </span>
                ) : (
                  <a id={`${ID}-link-${entry.id}`} href={entry.url} target="_blank" rel="noopener noreferrer" className={ACC_TEXT_ACTION}>
                    {fill(ADK_FLEET_VIEW_OPEN, { title: entry.title })}
                    <Icon size={16} className="text-ui-on-surface-variant">
                      open_in_new
                    </Icon>
                  </a>
                )}
              </li>
            );
          })}
      </ul>
    </Card>
  );
};

/**
 * Status beside Links: two columns of the agent's details, connected: a 4px seam, small
 * inner corners, a grip to swap them (kept per person). Status alone keeps its half of the row.
 */
const DetailsColumns: React.FC<{ row: AgentRow; runner: AgentActionRunner | null }> = ({ row, runner }) => {
  const { shown } = useAgentLinks(row);
  const [order, setOrder] = useColumnOrder('agent-ext-details', shown ? ['status', 'links'] : ['status']);
  return (
    <ConnectedColumns
      id={`${ID}-details-columns`}
      label={ACC_CONNECTED_COLUMNS_LABEL}
      items={order.map((k) => ({ id: k, label: k === 'status' ? ACC_OVERVIEW_EXT_STATUS : ACC_OVERVIEW_EXT_LINKS }))}
      onReorder={setOrder}
      layout={{ columns: 1, at: { variant: 'sm', columns: 2 } }}
      columnsClassName="grid-cols-1 sm:grid-cols-2"
      frame="host"
      handlePlacement="corner"
      renderCard={(item, ctx) =>
        item.id === 'status' ? (
          <StatusCard row={row} runner={runner} delay={sectionDelay(3)} className={cn('flex-1', ctx.corners)} />
        ) : (
          <LinksCard row={row} delay={sectionDelay(3)} className={cn('flex-1', ctx.corners)} />
        )
      }
    />
  );
};

/**
 * The agent's Key metrics through the owner (`KeyMetricsSection`): the title with Edit, the grip on each cell, reorder by
 * drag or keys, and the person's pick and order kept for this agent on this page (`pageKeyMetricsStore`). Every cell
 * shows by default, in the page's order.
 */
const ExtensionKeyMetrics: React.FC<{ agent: string; statuses: readonly Status[]; delay: number }> = ({ agent, statuses, delay }) => {
  const catalog = useMemo<KeyMetricsEntry[]>(() => statuses.map((status) => ({ key: status.id.slice(ID.length + 1), status })), [statuses]);
  const keys = useMemo(() => catalog.map((entry) => entry.key), [catalog]);
  const store = useMemo(() => pageKeyMetricsStore(KEY_METRICS_PAGE, agent), [agent]);
  const { shown, change, reset } = useKeyMetricList(keys, { store, defaults: keys });
  return (
    <KeyMetricsSection
      id={`${ID}-metrics`}
      catalog={catalog}
      shown={shown}
      onChange={change}
      onReset={reset}
      defaults={keys}
      lead={ACC_KM_DIALOG_LEAD_AGENT}
      maxColumns={3}
      delay={delay}
    />
  );
};

export const AgentExtensionOverview: React.FC<{ row: AgentRow; runner: AgentActionRunner | null }> = ({ row, runner }) => {
  const navigate = useAppNavigate();
  const panels = useAgentPanels(row);
  const facts = useOverviewPanelFacts(row);
  const attention = attentionOf(row);
  const openPanel = (id: string) => {
    const { route, extra } = agentPanelRoute(row, id);
    navigate(route, extra);
  };
  const metricsDelay = sectionDelay(0);
  const metrics = useHubMetrics();
  const measured = rowMetrics(metrics, row);
  const metricsPending = useHubMetricsPending();
  // Its fleet's metrics hook failed: its numbers are unknown, not missing.
  const metricsUnread = useHubMetricsUnread().filter((u) => isUnreadRow(row, [u]));
  const label = extensionLabelOf(row);
  const meter = facts.meter;
  // The agent's key metrics, one Key metrics cell each, in the page's order: state, attention, the panels' meter,
  // then each metric the extensions measure, or one cell that says they are still loading or unread. They run through the
  // Key metrics owner (`KeyMetricsSection` over `StatusGrid`), so the cells keep its grip, reorder and Edit.
  const statuses: Status[] = [
    { id: `${ID}-state`, title: ACC_OVERVIEW_EXT_STATE, value: row.state, detail: row.harness ?? ACC_OVERVIEW_EXT_NO_HARNESS },
    {
      id: `${ID}-attention`,
      title: ACC_OVERVIEW_EXT_ATTENTION,
      value: attention.value,
      detail: attention.sub,
      detailTruncate: true,
      // The attention mark has its own slot at the title line's end; the grip keeps its corner.
      mark: attention.flagged ? <PageStatusMark id={`${ID}-attention-mark`} tone="warning" label="" /> : undefined,
      spot: 'overview:attention',
    },
    ...(meter ? [meterStatus(meter, () => openPanel(meter.panel.id))] : []),
    ...(metrics
      ? measured.map(({ metric, value }): Status => ({
          id: `${ID}-metric-${metric.id}`,
          title: metricTitle(metric, metrics.window),
          value: formatMetricValue(value, metric.unit),
          detail:
            metric.aggregate === 'latest'
              ? fill(ACC_METRIC_OVERVIEW_SUB_LATEST, { label })
              : fill(ACC_METRIC_OVERVIEW_SUB_WINDOW, { label, window: metrics.window === '24h' ? ACC_METRIC_WINDOW_LONG_24H : ACC_METRIC_WINDOW_LONG_7D }),
        }))
      : []),
    ...(metricsPending
      ? [
          {
            id: `${ID}-metrics-pending`,
            title: label,
            value: '',
            body: (
              <span role="status" className="inline-flex items-center">
                <VizSkeletonPill className="h-3 w-12" />
              </span>
            ),
          } satisfies Status,
        ]
      : []),
    ...(metricsUnread.length > 0 && measured.length === 0
      ? [{ id: `${ID}-metrics-unread`, title: label, value: ACC_METRIC_UNREAD, detail: metricsUnread[0].reason } satisfies Status]
      : []),
  ];
  return (
    <div id={ID} className="flex flex-col gap-6">
      <div className="flex min-w-0 flex-col">
        <ExtensionKeyMetrics agent={row.agent} statuses={statuses} delay={metricsDelay} />
        {panels.isError &&
          (panels.error instanceof ExtensionUnreadError ? (
            <div className="mt-3">
              <QueryReadError id={`${ID}-panels-error`} error={panels.error} fallback={accOverviewExtPanelsFailed} onRetry={() => void panels.refetch()} />
            </div>
          ) : (
            <p id={`${ID}-panels-error`} className={cn(ACC_CARD_MUTED, 'mt-3')}>
              {accOverviewExtPanelsFailed(panels.error instanceof Error ? panels.error.message : '')}
            </p>
          ))}
        {facts.loading && (
          // What the pages bring (a meter, Recent activity) is not known until they are read, so nothing is drawn and no
          // words show: the status names it for a screen reader.
          <p id={`${ID}-panels-loading`} role="status" className="sr-only">
            {ACC_OVERVIEW_EXT_PANELS_LOADING}
          </p>
        )}
      </div>
      <AgentBindingsOverview agent={row.agent} rows={[row]} ownerRow={row} delay={sectionDelay(1)} />
      {facts.timeline && (
        <Section
          id={`${ID}-activity`}
          title={ACC_OVERVIEW_EXT_RECENT_ACTIVITY}
          end={
            <button id={`${ID}-activity-open`} type="button" onClick={() => openPanel(facts.timeline!.panel.id)} className={ACC_TEXT_ACTION}>
              {accOverviewOpenPage(facts.timeline.panel.title)}
            </button>
          }
          delay={sectionDelay(2)}
        >
          <div className={ACC_CARD}>
            <PanelTimeline id={`${ID}-activity-events`} block={{ ...facts.timeline.block, title: undefined, items: facts.timeline.block.items.slice(0, RECENT_EVENTS) }} />
          </div>
        </Section>
      )}
      <Section id={`${ID}-details`} title={ACC_OVERVIEW_EXT_DETAILS} delay={sectionDelay(3)}>
        <DetailsColumns row={row} runner={runner} />
      </Section>
    </div>
  );
};
