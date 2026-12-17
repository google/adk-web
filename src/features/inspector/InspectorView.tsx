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

import React, { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useInRouterContext } from 'react-router-dom';
import { QueryClientContext, useQuery } from '@tanstack/react-query';
import { ROUTES } from '../../routes.ts';
import { InspectorPick } from '../fleet/StageAll.tsx';
import { cn } from '../../lib/utils.ts';
import { hubKeys, isFixtureTransport, staleFor } from '../../hub/index.ts';
import { Icon } from '../../styles/Icons.tsx';
import { CODE_FONT_FAMILY } from '../../ui/code/codeFont.ts';
import { Menu } from '../../ui/menu/Menu.tsx';
import { MenuItem } from '../../ui/menu/MenuItem.tsx';
import { HeaderIconButton } from '../../ui/shared/HeaderIconButton.tsx';
import { ACC_CARD_STATE_LAYER } from '../../ui/shared/card.ts';
import { ACC_PAGE_TITLE } from '../../ui/shared/calm/calm.ts';
import { usePanelDisclosure, usePanelWidth } from '../../ui/shared/PanelResize.tsx';
import { SettingsPanel, SettingsPanelSlot } from '../../ui/shared/SettingsPanel.tsx';
import {
  ACC_PAGE_LEADING_INSET,
  ACC_PANEL_RESERVE_TRANSITION,
  ACC_TITLE_HEADER_CLASS,
  shellHeaderPadEnd,
  panelReserve,
} from '../../ui/shared/panelGeometry.ts';
import { usePanelFloat } from '../../ui/shared/railLayout.ts';
import { useCompact } from '../../ui/shared/viewport.ts';
import { envLabelOf } from '../../ui/shared/environment.ts';
import { VIZ_INK, VIZ_SERIES } from '../../ui/shared/dataviz/viz.ts';
import {
  PANEL_ROW_INSET,
  PANEL_ROW_PAD,
  PANEL_STACK,
  PANEL_STACK_BOX,
  PANEL_STACK_CLASS,
  PanelDivider,
  PanelSection,
} from '../../ui/shared/panel/PanelSection.tsx';
import { PanelEntryRow } from '../../ui/shared/panel/PanelEntryRow.tsx';
import { Panel, PanelRow, PanelRows } from '../../sdk/patterns/panel/Panel.tsx';
import { PanelFactRow } from '../../ui/shared/panel/PanelFactRow.tsx';
import { PanelNodeHeader } from '../../ui/shared/panel/PanelNodeHeader.tsx';
import { PanelTextBox } from '../../ui/shared/panel/PanelTextBox.tsx';
import { getSession } from '../../platform/core/runtimeScope.ts';
import { useHubClient } from '../../platform/query/index.ts';
import { ADK_AGENT_GLYPH, ADK_TRACES_GLYPH } from '../../platform/core/glyphs.ts';
import { buildGraph, listSessions } from '../traces/adkSessions.ts';
import { ACTIVITY_TAB_LABEL } from '../../copy/activity.ts';
import { ActivityTab } from '../activity/ActivityTab.tsx';
import { useActivityFeed } from '../../hub/activityStore.ts';
import { keys, retry, retryDelay, useAppNavigate, useParams, useAgentFacts, useAppDeployments, useApp } from '../../platform/core/state.ts';
import { hubAgent, overviewEvalsQuery } from '../../platform/fleet/agentOverviewQueries.ts';
import { useCapabilities } from '../../platform/shared/capabilitiesStore.ts';
import { useRuntimeCapabilities } from '../../platform/shared/useRuntimeCapabilities.ts';
import type { AdkAppGraph } from '../../platform/core/adkTypes.ts';
import type { AgentFacts } from '../../archetypes/contract.ts';
import {
  factsOrReported,
  graphView,
  inspectorNodeSectionsFor,
  inspectorViewsFor,
  resolveArchetypes,
} from '../../archetypes/registry.ts';
import {
  ADK_GRAPH_CORNER_END,
  ADK_GRAPH_FLOAT_FRAME,
  AgentGraph,
  graphViewRunFromEvents,
  isToolNode,
  layoutGraph,
  toolNodeId,
  visibleTools,
  type GraphLayout,
  type GraphNode,
} from './graph/index.ts';
import { useResolvedGraphEnv } from './graph/GraphTab.tsx';
import { PillSelect } from '../../platform/shared/PageFrame.tsx';
import {
  defaultInspectorNode,
  enrichInspectorNode,
  fixedCostForNode,
  graphViewRunFromOutline,
  inspectorNodeTopology,
  inspectorRunOptions,
  inspectorVersionOptions,
  parseToolDocstring,
  toolSchemaTokens,
} from './inspectorModel.ts';
import {
  ADK_GRAPH_INSTRUCTION,
  ADK_GRAPH_MODEL,
  ADK_GRAPH_TOOL,
  ADK_GRAPH_TOOLS,
  ADK_NAV_EVAL_RUNS,
  ADK_NAV_TRACES,
  ADK_PAGE_LOADING,
  TOOLTIP_HIDE_PANEL,
  TOOLTIP_SHOW_PANEL,
} from '../../copy.ts';
import {
  ADK_INSPECTOR_BACK_TO_AGENT,
  ADK_INSPECTOR_CANVAS_ARIA,
  ADK_INSPECTOR_COST_CAPABILITIES,
  ADK_INSPECTOR_COST_INSTRUCTION,
  ADK_INSPECTOR_COST_TOOLS,
  ADK_INSPECTOR_DEBUG_RUN,
  ADK_INSPECTOR_DEBUG_RUN_EMPTY,
  ADK_INSPECTOR_DEBUG_RUN_EMPTY_SUPPORTING,
  ADK_INSPECTOR_FIXED_COST_FIXTURE_NOTE,
  ADK_INSPECTOR_FIXED_COST_TITLE,
  ADK_INSPECTOR_INSTRUCTION_COLLAPSE,
  ADK_INSPECTOR_INSTRUCTION_EXPAND,
  ADK_INSPECTOR_LINK_EVAL,
  ADK_INSPECTOR_LINK_LATEST_RUN,
  ADK_INSPECTOR_PANEL_TABS_ARIA,
  ADK_INSPECTOR_PANEL_TITLE,
  ADK_INSPECTOR_ROUTING_INCOMING,
  ADK_INSPECTOR_ROUTING_OUTGOING,
  ADK_INSPECTOR_ROUTING_PARENT,
  ADK_INSPECTOR_ROUTING_SUBAGENTS,
  ADK_INSPECTOR_SECTION_ROUTING,
  ADK_INSPECTOR_SECTION_RUNS,
  ADK_INSPECTOR_SUBAGENT_FOOTPRINT,
  ADK_INSPECTOR_TITLE,
  ADK_INSPECTOR_TOOL_ARGS_TITLE,
  ADK_INSPECTOR_TOOL_FOOTPRINT_TITLE,
  ADK_INSPECTOR_TOOL_RETURNS_TITLE,
  ADK_INSPECTOR_VERSION_LABEL,
  ADK_INSPECTOR_WORKFLOW_STEP_BADGE,
  adkInspectorArgCount,
  adkInspectorTokens,
  adkInspectorToolPromptShare,
} from '../../copy/inspector.ts';

const ADK_INSPECTOR_PAGE_ID = 'adk-inspector-page';
export const ADK_INSPECTOR_CANVAS_ID = 'adk-inspector-canvas';
export const ADK_INSPECTOR_PANEL_ID = 'adk-inspector-panel';
export const ADK_INSPECTOR_PANEL_TABS_ID = 'adk-inspector-panel-tabs';
export const ADK_INSPECTOR_PANEL_TABPANEL_ID = 'adk-inspector-panel-tabpanel';
const INSPECTOR_TRACES_KEY_PREFIX = ['adk', 'inspector-traces'] as const;
/** The Details panel's Back, shown while a tool is open (one level under its agent). */
const ADK_INSPECTOR_BACK_ID = 'adk-inspector-back-to-owner';

interface InspectorTabHost {
  id: string;
  label: string;
  icon?: string;
  content?: React.ReactNode;
}

export interface InspectorViewProps {
  /** Explicit agent name override (defaults to the path's agent). */
  app?: string;
  /** Graph canvas content override. */
  canvas?: React.ReactNode;
  /** Right panel tab hosts override. */
  tabs?: readonly InspectorTabHost[];
  /** Initial active tab id in the right panel. */
  defaultTabId?: string;
  /** Additional right panel body content below the active tab host. */
  panelChildren?: React.ReactNode;
}

/** A node another node routes to or from, as a panel row (no chips in a panel). */
interface RouteRowNode {
  id: string;
  name: string;
  archetypeBadge?: string;
}

/**
 * One routing group (Parent, Sub-agents, Incoming, Outgoing): its Body S muted label on the rows' glyph line, then one
 * 36px entry row per node, its badge and route as the row's value.
 */
const RouteRows: React.FC<{
  label: string;
  idPrefix: string;
  rows: readonly { node: RouteRowNode; route?: string; key: string }[];
  onSelectNode: (nodeId: string, viaKeyboard?: boolean) => void;
}> = ({ label, idPrefix, rows, onSelectNode }) => (
  <div className="flex flex-col">
    <span className="px-2 pb-1 body-small text-ui-on-surface-variant">{label}</span>
    <PanelRows>
      {rows.map(({ node: target, route, key }) => (
        <PanelRow
          key={key}
          id={`${idPrefix}-${target.name}`}
          icon={ADK_AGENT_GLYPH}
          title={target.name}
          status={[target.archetypeBadge, route].filter(Boolean).join(', ') || undefined}
          target={target.name}
          onOpen={(e) => onSelectNode(target.id, e.detail === 0)}
        />
      ))}
    </PanelRows>
  </div>
);

const InspectorNodeDetailsPanel: React.FC<{
  app: string;
  node: GraphNode;
  layout?: GraphLayout | null;
  facts?: AgentFacts | null;
  graph?: AdkAppGraph | null;
  envId?: string;
  latestRunId?: string;
  /** `viaKeyboard` (a click with no pointer, `detail` 0) lets a drill move focus into the view it opens. */
  onSelectNode: (nodeId: string, viaKeyboard?: boolean) => void;
  onOpenView: (viewId: string, focusItemId?: string) => void;
  onOpenEval: () => void;
  onDebugRun: (runId: string) => void;
}> = ({
  app,
  node: rawNode,
  layout,
  facts,
  graph,
  envId,
  latestRunId,
  onSelectNode,
  onOpenView,
  onOpenEval,
  onDebugRun,
}) => {
  const hub = useHubClient();
  const isFixture = isFixtureTransport(hub);
  const node = useMemo(() => enrichInspectorNode(rawNode, facts), [rawNode, facts]);
  const cost = useMemo(() => fixedCostForNode(node, facts, isFixture), [node, facts, isFixture]);
  const topology = useMemo(() => inspectorNodeTopology(node, layout), [node, layout]);
  const activeGraphNode = !isToolNode(node) ? node.node : null;
  const nodeSections = useMemo(
    () => (activeGraphNode ? inspectorNodeSectionsFor(app, activeGraphNode, graph, envId) : []),
    [app, activeGraphNode, graph, envId],
  );

  const isTool = isToolNode(node);
  const isCardAgent = !isTool && node.view.shape === 'card';
  const badge = isTool ? ADK_GRAPH_TOOL : node.archetypeBadge;
  const parsedTool = useMemo(
    () => (isTool ? parseToolDocstring(node.tool.description) : null),
    [isTool, node],
  );
  const tools = useMemo(
    () => (!isTool && isCardAgent ? visibleTools(node.agent) : []),
    [isTool, isCardAgent, node],
  );
  const subAgentTokens = useMemo(
    () =>
      topology.subAgents.reduce(
        (sum, sub) => sum + (fixedCostForNode(enrichInspectorNode(sub, facts), facts, isFixture)?.total ?? 0),
        0,
      ),
    [topology.subAgents, facts, isFixture],
  );

  const hasRouting =
    topology.parent !== null ||
    topology.subAgents.length > 0 ||
    topology.incoming.length > 0 ||
    topology.outgoing.length > 0;

  const denom = Math.max(1, cost?.total ?? 0);
  const instPct = cost ? Math.round((cost.instruction / denom) * 100) : 0;
  const toolsPct = cost ? Math.round((cost.toolSchemas / denom) * 100) : 0;
  const capsPct = cost ? Math.max(0, 100 - instPct - toolsPct) : 0;

  const descriptionText = isTool
    ? (parsedTool?.summary || node.tool.description)
    : isCardAgent
      ? node.agent.description
      : undefined;

  const instructionText = !isTool && isCardAgent ? (node.agent.instruction ?? '') : '';

  return (
    <div id="adk-inspector-details-body" className={cn(PANEL_STACK_CLASS, PANEL_STACK, 'pt-2')}>
      <PanelNodeHeader
        id="adk-inspector-node-header"
        nameId="adk-inspector-node-name"
        title={node.name}
        badges={[
          ...(badge ? [{ id: 'adk-inspector-node-badge', label: badge }] : []),
          ...(topology.isWorkflowStep ? [{ id: 'adk-inspector-node-secondary-badge', label: ADK_INSPECTOR_WORKFLOW_STEP_BADGE, }] : []),
        ]}
        description={descriptionText}
        descriptionId="adk-inspector-node-description"
      >
        {!isTool && isCardAgent && node.agent.model && (
          <div
            id="adk-inspector-node-model"
            className="flex items-center justify-between gap-2 pt-1 body-small text-ui-on-surface-variant"
          >
            <span>{ADK_GRAPH_MODEL}</span>
            <span className="truncate text-ui-on-surface" style={{ fontFamily: CODE_FONT_FAMILY }}>
              {node.agent.model}
            </span>
          </div>
        )}
      </PanelNodeHeader>

      {hasRouting && (
        <>
          <PanelDivider />
          <PanelSection id="adk-inspector-routing" title={ADK_INSPECTOR_SECTION_ROUTING} stack="spaced">
            <div className="flex flex-col gap-3">
              {topology.parent && (
                <RouteRows
                  label={ADK_INSPECTOR_ROUTING_PARENT}
                  idPrefix="adk-inspector-route-parent"
                  rows={[{ node: topology.parent, key: topology.parent.id }]}
                  onSelectNode={onSelectNode}
                />
              )}
              {topology.subAgents.length > 0 && (
                <RouteRows
                  label={ADK_INSPECTOR_ROUTING_SUBAGENTS}
                  idPrefix="adk-inspector-route-subagent"
                  rows={topology.subAgents.map((sub) => ({ node: sub, key: sub.id }))}
                  onSelectNode={onSelectNode}
                />
              )}
              {topology.incoming.length > 0 && (
                <RouteRows
                  label={ADK_INSPECTOR_ROUTING_INCOMING}
                  idPrefix="adk-inspector-route-in"
                  rows={topology.incoming.map((inc) => ({ node: inc.node, route: inc.route, key: `${inc.node.id}-${inc.route ?? ''}` }))}
                  onSelectNode={onSelectNode}
                />
              )}
              {topology.outgoing.length > 0 && (
                <RouteRows
                  label={ADK_INSPECTOR_ROUTING_OUTGOING}
                  idPrefix="adk-inspector-route-out"
                  rows={topology.outgoing.map((out) => ({ node: out.node, route: out.route, key: `${out.node.id}-${out.route ?? ''}` }))}
                  onSelectNode={onSelectNode}
                />
              )}
            </div>
          </PanelSection>
        </>
      )}

      {/* The fixed cost is a section, never a card: its total on the title's line, as an entry row's value. */}
      {isTool && cost && (
        <>
          <PanelDivider />
          <div id="adk-inspector-fixed-cost">
            <PanelSection
              id="adk-inspector-fixed-cost-section"
              title={ADK_INSPECTOR_TOOL_FOOTPRINT_TITLE}
              meta={<span id="adk-inspector-fixed-cost-total">{adkInspectorTokens(cost.toolSchemas)}</span>}
            >
              <p className={cn(PANEL_ROW_INSET, PANEL_ROW_PAD, 'body-small text-ui-on-surface-variant')}>
                {adkInspectorToolPromptShare(node.owner)}
              </p>
            </PanelSection>
          </div>
        </>
      )}

      {isCardAgent && cost && (
        <>
          <PanelDivider />
          <div id="adk-inspector-fixed-cost">
            <PanelSection
              id="adk-inspector-fixed-cost-section"
              title={ADK_INSPECTOR_FIXED_COST_TITLE}
              meta={<span id="adk-inspector-fixed-cost-total">{adkInspectorTokens(cost.total)}</span>}
            >
              {/* On the content edges, 12px under the title's line and over the first row's text. */}
              <div className={cn(PANEL_ROW_INSET, 'pb-1 pt-2')}>
                <div
                  id="adk-inspector-fixed-cost-bar"
                  aria-hidden
                  className="flex h-2 w-full overflow-hidden rounded-full"
                  style={{ backgroundColor: VIZ_INK.track }}
                >
                  {cost.instruction > 0 && (
                    <div style={{ width: `${instPct}%`, backgroundColor: VIZ_SERIES[0] }} />
                  )}
                  {cost.toolSchemas > 0 && (
                    <div style={{ width: `${toolsPct}%`, backgroundColor: VIZ_SERIES[1] }} />
                  )}
                  {cost.capabilityDeclarations > 0 && (
                    <div style={{ width: `${capsPct}%`, backgroundColor: VIZ_SERIES[2] }} />
                  )}
                </div>
              </div>
              <div id="adk-inspector-fixed-cost-breakdown" className="flex flex-col">
                <PanelFactRow
                  id="adk-inspector-cost-instruction"
                  label={ADK_INSPECTOR_COST_INSTRUCTION}
                  value={adkInspectorTokens(cost.instruction)}
                />
                {(cost.toolsCount > 0 || cost.toolSchemas > 0) && (
                  <PanelFactRow
                    id="adk-inspector-cost-tools"
                    label={ADK_INSPECTOR_COST_TOOLS}
                    value={adkInspectorTokens(cost.toolSchemas)}
                  />
                )}
                {(cost.capabilitiesCount > 0 || cost.capabilityDeclarations > 0) && (
                  <PanelFactRow
                    id="adk-inspector-cost-capabilities"
                    label={ADK_INSPECTOR_COST_CAPABILITIES}
                    value={adkInspectorTokens(cost.capabilityDeclarations)}
                  />
                )}
                {topology.subAgents.length > 0 && (
                  <PanelFactRow
                    id="adk-inspector-subagent-footprint"
                    label={ADK_INSPECTOR_SUBAGENT_FOOTPRINT}
                    value={adkInspectorTokens(subAgentTokens)}
                  />
                )}
              </div>
              {isFixture && (
                <p
                  id="adk-inspector-fixed-cost-note"
                  className={cn(PANEL_ROW_INSET, PANEL_ROW_PAD, 'body-small text-ui-on-surface-variant')}
                >
                  {ADK_INSPECTOR_FIXED_COST_FIXTURE_NOTE}
                </p>
              )}
            </PanelSection>
          </div>
        </>
      )}

      {activeGraphNode && nodeSections.length > 0 && (
        <div id="adk-inspector-node-sections" className={PANEL_STACK_CLASS}>
          {nodeSections.map((section) => (
            <React.Fragment key={section.id}>
              <PanelDivider />
              {section.label ? (
                <div id={`adk-inspector-node-section-${section.id}`}>
                  <PanelSection
                    id={`adk-inspector-node-section-group-${section.id}`}
                    title={section.label}
                    stack="spaced"
                  >
                    <div className="px-2">
                      <section.Component
                        id={`adk-inspector-node-section-${section.id}-content`}
                        app={app}
                        node={activeGraphNode}
                        badge={section.badge}
                        onOpenView={onOpenView}
                      />
                    </div>
                  </PanelSection>
                </div>
              ) : (
                <section
                  id={`adk-inspector-node-section-${section.id}`}
                  className="flex flex-col gap-2"
                >
                  <section.Component
                    id={`adk-inspector-node-section-${section.id}-content`}
                    app={app}
                    node={activeGraphNode}
                    badge={section.badge}
                    onOpenView={onOpenView}
                  />
                </section>
              )}
            </React.Fragment>
          ))}
        </div>
      )}

      {isCardAgent && tools.length > 0 && (
        <>
          <PanelDivider />
          <PanelSection id="adk-inspector-tools-section" title={ADK_GRAPH_TOOLS}>
            <div className="flex flex-col">
              {tools.map((t) => {
                const parsed = parseToolDocstring(t.description);
                const tok = toolSchemaTokens(t, isFixture);
                const meta = [
                  parsed.args.length > 0 ? adkInspectorArgCount(parsed.args.length) : null,
                  tok !== null ? adkInspectorTokens(tok) : null,
                ]
                  .filter(Boolean)
                  .join(', ');
                const targetId = toolNodeId(node.name, t.name);
                // The Playground Session panel's entry row: 20px glyph in ink, Body M, value, chevron.
                return (
                  <PanelEntryRow
                    key={t.name}
                    id={`adk-inspector-tool-row-${t.name}`}
                    icon="build"
                    title={t.name}
                    status={meta}
                    target={t.name}
                    onOpen={(e) => onSelectNode(targetId, e.detail === 0)}
                  />
                );
              })}
            </div>
          </PanelSection>
        </>
      )}

      {isTool && parsedTool && parsedTool.args.length > 0 && (
        <>
          <PanelDivider />
          <PanelSection id="adk-inspector-tool-args" title={ADK_INSPECTOR_TOOL_ARGS_TITLE} stack="spaced">
            <div className="flex flex-col gap-2 px-2">
              {parsedTool.args.map((arg) => (
                <div
                  key={arg.name}
                  id={`adk-inspector-tool-arg-${arg.name}`}
                  className="flex flex-col gap-1 rounded-small bg-ui-surface-dim p-2.5"
                >
                  <span
                    className="body-small font-medium text-ui-on-surface"
                    style={{ fontFamily: CODE_FONT_FAMILY }}
                  >
                    {arg.name}
                  </span>
                  {arg.description && (
                    <span className="body-small text-ui-on-surface-variant">{arg.description}</span>
                  )}
                </div>
              ))}
            </div>
          </PanelSection>
        </>
      )}

      {isTool && parsedTool?.returns && (
        <>
          <PanelDivider />
          <PanelSection id="adk-inspector-tool-returns" title={ADK_INSPECTOR_TOOL_RETURNS_TITLE} stack="spaced">
            <div className="px-2">
              <div className="rounded-small bg-ui-surface-dim p-2.5 body-small text-ui-on-surface-variant">
                {parsedTool.returns}
              </div>
            </div>
          </PanelSection>
        </>
      )}

      {isCardAgent && instructionText && (
        <>
          <PanelDivider />
          <PanelSection id="adk-inspector-instruction-section" title={ADK_GRAPH_INSTRUCTION} stack="spaced">
            {/* A long instruction opens as the prompt bubble does: a chevron in the box's corner, no text button. */}
            <div className={PANEL_STACK_BOX}>
              <PanelTextBox
                id="adk-inspector-instruction"
                text={instructionText}
                moreLabel={ADK_INSPECTOR_INSTRUCTION_EXPAND}
                lessLabel={ADK_INSPECTOR_INSTRUCTION_COLLAPSE}
              />
            </div>
          </PanelSection>
        </>
      )}

      {/* An agent's runs, as entry rows. A tool, one level down, has none. */}
      {!isTool && (
        <>
          <PanelDivider />
          <div id="adk-inspector-links">
            <PanelSection id="adk-inspector-links-section" title={ADK_INSPECTOR_SECTION_RUNS}>
              <div className="flex flex-col">
                <PanelEntryRow
                  id="adk-inspector-link-eval"
                  icon="fact_check"
                  title={ADK_INSPECTOR_LINK_EVAL}
                  target={ADK_NAV_EVAL_RUNS}
                  onOpen={onOpenEval}
                />
                {latestRunId && (
                  <PanelEntryRow
                    id="adk-inspector-link-latest-run"
                    icon={ADK_TRACES_GLYPH}
                    title={ADK_INSPECTOR_LINK_LATEST_RUN}
                    target={ADK_NAV_TRACES}
                    onOpen={() => onDebugRun(latestRunId)}
                  />
                )}
              </div>
            </PanelSection>
          </div>
        </>
      )}
    </div>
  );
};

const AdkInspectorShell: React.FC<{
  headerActions?: React.ReactNode;
  canvas?: React.ReactNode;
  /** A control in the canvas's bottom-right corner (Debug a run), mirroring the graph's zoom stack. */
  canvasEnd?: React.ReactNode;
  onCanvasClickCapture?: React.MouseEventHandler<HTMLElement>;
  canvasRef?: React.RefObject<HTMLElement | null>;
  tabs: readonly InspectorTabHost[];
  selectedTabId: string | undefined;
  onSelectTab: (tabId: string) => void;
  panelOpen: boolean;
  onPanelOpenChange: (open: boolean) => void;
  /** Keep the panel open as an overlay sheet on initial narrow mount (e.g. `?tab=` deep link). */
  panelInitialOverlay?: boolean;
  /** Incrementing signal from explicit user/URL open requests while narrow. */
  panelOpenSignal?: number;
  panelLeading?: React.ReactNode;
  panelChildren?: React.ReactNode;
  /** The panel's view and its depth: a new key pushes the header and body (`AccSettingsPanel` `viewKey`). */
  panelView?: { key: string; depth: number };
}> = ({
  headerActions,
  canvas,
  canvasEnd,
  onCanvasClickCapture,
  canvasRef,
  tabs,
  selectedTabId,
  onSelectTab,
  panelOpen,
  onPanelOpenChange,
  panelInitialOverlay = false,
  panelOpenSignal = 0,
  panelLeading,
  panelChildren,
  panelView,
}) => {
  const [toggleHover, setToggleHover] = useState(false);
  const panelWidth = usePanelWidth({ leadingInset: ACC_PAGE_LEADING_INSET });
  const floatX = usePanelFloat();
  // Auto-hide Details when the host cannot fit 320px beside 360px of graph without mutating `panelOpen`.
  const panelDisclosure = usePanelDisclosure(panelWidth.fits, panelOpen, onPanelOpenChange, {
    initialOverlayOpen: panelInitialOverlay,
    openSignal: panelOpenSignal,
    measured: panelWidth.hostWidth > 0,
  });
  const panelShown = panelDisclosure.shown;
  // At phone width or when the host is too narrow, the panel opens over the graph as a sheet instead of narrowing it.
  const compact = useCompact();
  const panelOverlay = compact || !panelWidth.fits;
  const reserve = panelShown && !panelOverlay ? panelReserve(panelWidth.width, floatX) : 0;
  // Beside the open panel the header still ends 20px short of the panel's edge, as it does short of the window's:
  // the inline padding replaces `pr-5`, so it adds the inset back.
  const headerPadEnd = panelShown && !panelOverlay ? shellHeaderPadEnd(reserve) : 0;

  const activeTab = tabs.find((t) => t.id === selectedTabId) ?? tabs[0];

  return (
    <div
      id={ADK_INSPECTOR_PAGE_ID}
      data-testid={ADK_INSPECTOR_PAGE_ID}
      className="relative flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden bg-ui-surface"
    >
      <header
        id="adk-inspector-header"
        style={{ paddingRight: headerPadEnd || undefined }}
        // `AdkPage`'s title row: the Headline L title starts 24px down, its actions center on the title's line.
        // Below lg the pickers drop to a second row so the title keeps its width.
        className={cn(
          'flex shrink-0 items-center justify-between gap-4 pl-7 pr-5 max-lg:flex-wrap max-lg:gap-y-2',
          ACC_TITLE_HEADER_CLASS,
          ACC_PANEL_RESERVE_TRANSITION,
        )}
      >
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5 max-lg:w-full">
          <h1 id="adk-inspector-title" className={cn('min-w-0 truncate', ACC_PAGE_TITLE)}>
            {ADK_INSPECTOR_TITLE}
          </h1>
        </div>
        <div id="adk-inspector-header-actions" className="acc-touch-coarse flex shrink-0 items-center gap-2 max-lg:ml-auto max-lg:max-w-full max-lg:shrink max-lg:flex-wrap max-sm:gap-1">
          {headerActions}
          {!panelShown && (
            <HeaderIconButton
              id="adk-inspector-panel-toggle"
              icon={toggleHover ? 'left_panel_open' : 'side_navigation'}
              label={panelShown ? TOOLTIP_HIDE_PANEL : TOOLTIP_SHOW_PANEL}
              aria-pressed={panelShown}
              onMouseEnter={() => setToggleHover(true)}
              onMouseLeave={() => setToggleHover(false)}
              onClick={panelDisclosure.show}
              mirrored
            />
          )}
        </div>
      </header>

      <div
        style={{ paddingRight: reserve ? `${reserve}px` : undefined }}
        className={cn(
          'flex min-h-0 min-w-0 flex-1 flex-col pb-3 pl-7 pr-3 pt-3',
          ACC_PANEL_RESERVE_TRANSITION,
        )}
      >
        <section
          ref={canvasRef}
          id={ADK_INSPECTOR_CANVAS_ID}
          data-testid={ADK_INSPECTOR_CANVAS_ID}
          aria-label={ADK_INSPECTOR_CANVAS_ARIA}
          onClickCapture={onCanvasClickCapture}
          className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-large-max bg-ui-surface-dim [&_[data-details]]:hidden [&_[data-node][aria-pressed=true]]:border-ui-on-surface"
        >
          {canvas}
          {canvasEnd && (
            <div id={`${ADK_INSPECTOR_CANVAS_ID}-end`} data-adk-canvas-end="" className={ADK_GRAPH_CORNER_END}>
              {canvasEnd}
            </div>
          )}
        </section>
      </div>

      <SettingsPanelSlot
        open={panelShown}
        resize={panelWidth}
        onClose={panelDisclosure.hide}
        ariaLabelledBy={`${ADK_INSPECTOR_PANEL_ID}-title`}
        returnFocusTo={() => document.getElementById('adk-inspector-panel-toggle')}
      >
        <SettingsPanel
          id={ADK_INSPECTOR_PANEL_ID}
          title={ADK_INSPECTOR_PANEL_TITLE}
          leading={panelLeading}
          onClose={panelDisclosure.hide}
          viewKey={panelView?.key}
          viewDepth={panelView?.depth}
        >
          {/* The views on the shared tab pill with the SDK's tabs keys: one Tab stop,
              arrows, Home and End. */}
          <Panel
            tabsId={ADK_INSPECTOR_PANEL_TABS_ID}
            bodyId={ADK_INSPECTOR_PANEL_TABPANEL_ID}
            tabId={(view) => `${ADK_INSPECTOR_PANEL_ID}-tab-${view}`}
            label={ADK_INSPECTOR_PANEL_TABS_ARIA}
            views={tabs}
            selected={activeTab?.id}
            onSelect={onSelectTab}
          >
            {activeTab?.content}
            {panelChildren}
          </Panel>
        </SettingsPanel>
      </SettingsPanelSlot>
    </div>
  );
};

const AdkInspectorConnected: React.FC<InspectorViewProps> = ({
  app: appProp,
  canvas: canvasProp,
  tabs: tabsProp,
  defaultTabId,
  panelChildren,
}) => {
  const { app: urlApp, userId, params, update } = useParams();
  const app = appProp ?? urlApp;
  const navigate = useAppNavigate();
  const urlNodeParam = params.get('node');
  const urlTabParam = params.get('tab');
  const urlEnvParam = params.get('env')?.trim() || null;

  // A phone opens on the graph; picking a node or landing with ?tab= opens the panel.
  const compact = useCompact();
  const [panelOpen, setPanelOpen] = useState(!compact || Boolean(urlTabParam));
  const [panelOpenSeq, setPanelOpenSeq] = useState(0);
  const requestPanelOpen = () => {
    setPanelOpen(true);
    setPanelOpenSeq((n) => n + 1);
  };
  const [versionState, setVersionState] = useState<{ app: string; value: string | null }>({
    app,
    value: urlEnvParam,
  });
  const [prevUrlEnv, setPrevUrlEnv] = useState(urlEnvParam);
  // Ignore the URL change we initiated ourselves (e.g., clearing `?env=` when picking a `rev:` option).
  const [pendingUrlEnv, setPendingUrlEnv] = useState<string | null | undefined>(undefined);
  if (urlEnvParam !== prevUrlEnv) {
    setPrevUrlEnv(urlEnvParam);
    if (pendingUrlEnv !== undefined && urlEnvParam === pendingUrlEnv) {
      setPendingUrlEnv(undefined);
    } else {
      setPendingUrlEnv(undefined);
      setVersionState({ app, value: urlEnvParam });
    }
  }
  const [debugAnchor, setDebugAnchor] = useState<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLElement | null>(null);

  const hub = useHubClient();
  const deploymentsQuery = useAppDeployments(app);
  const deployments = deploymentsQuery.mine;
  const urlDeployedEnv =
    urlEnvParam && urlEnvParam.toLowerCase() !== 'local' && !urlEnvParam.startsWith('rev:') ? urlEnvParam : null;
  const { defaultEnv, envReady, isFixture } = useResolvedGraphEnv(app, urlDeployedEnv, { alwaysProbe: true });
  const hasLocal = isFixture || !defaultEnv;
  const versionOptions = useMemo(() => {
    const base = inspectorVersionOptions(app, deployments, { hasLocal, defaultEnv: defaultEnv ?? undefined, isFixture });
    // Keep an explicit ?env=<env> selectable while deployments load so Inspect never flashes Local code or probes local.
    if (urlDeployedEnv && deploymentsQuery.isPending && !base.some((o) => o.value.toLowerCase() === urlDeployedEnv.toLowerCase())) {
      return [...base, { value: urlDeployedEnv, label: envLabelOf(urlDeployedEnv), icon: 'cloud_done' }];
    }
    return base;
  }, [app, deployments, hasLocal, defaultEnv, isFixture, urlDeployedEnv, deploymentsQuery.isPending]);
  const chosenVersion = versionState.app === app ? versionState.value : urlEnvParam;
  const defaultVersion = defaultEnv ?? (hasLocal ? 'local' : (versionOptions[0]?.value ?? 'local'));
  const effectiveVersion = useMemo(() => {
    if (chosenVersion) {
      const hit = versionOptions.find((o) => o.value === chosenVersion || o.value.toLowerCase() === chosenVersion.toLowerCase());
      if (hit) return hit.value;
    }
    if (versionOptions.some((o) => o.value === defaultVersion)) return defaultVersion;
    return versionOptions[0]?.value ?? defaultVersion;
  }, [versionOptions, chosenVersion, defaultVersion]);
  const envScope = `${app}|${effectiveVersion}`;
  const [pickedState, setPickedState] = useState<{ scope: string; nodeId: string | null }>({
    scope: envScope,
    nodeId: null,
  });
  const [focusItemState, setFocusItemState] = useState<{ scope: string; itemId: string | null }>({
    scope: envScope,
    itemId: null,
  });
  const pickedNodeId = pickedState.scope === envScope ? pickedState.nodeId : null;
  const focusItemId = focusItemState.scope === envScope ? focusItemState.itemId : null;
  const setVersion = (value: string) => {
    setVersionState({ app, value });
    const nextEnv = value.toLowerCase() !== 'local' && !value.startsWith('rev:') ? value : null;
    if (nextEnv !== urlEnvParam) {
      setPendingUrlEnv(nextEnv);
      update({ env: nextEnv });
    }
  };
  const setPickedNodeId = (nodeId: string | null) => setPickedState({ scope: envScope, nodeId });
  const setFocusItemId = (itemId: string | null) => setFocusItemState({ scope: envScope, itemId });
  const [selectedTabId, setSelectedTabId] = useState<string | undefined>(
    urlTabParam ?? defaultTabId ?? tabsProp?.[0]?.id ?? 'details',
  );
  const [prevUrlTab, setPrevUrlTab] = useState(urlTabParam);
  if (urlTabParam !== prevUrlTab) {
    setPrevUrlTab(urlTabParam);
    if (urlTabParam) {
      setSelectedTabId(urlTabParam);
      setPanelOpen(true);
      setPanelOpenSeq((n) => n + 1);
    }
  }
  const caps = useCapabilities();
  const isDeployedEnv = effectiveVersion.toLowerCase() !== 'local' && !effectiveVersion.startsWith('rev:');
  const envId = isDeployedEnv ? effectiveVersion : (defaultEnv ?? undefined);
  const localRepo = envId ? undefined : (params.get('repo')?.trim() || undefined);

  const graph = useQuery({
    queryKey: hubKeys.agentGraph(app, envId, localRepo),
    queryFn: () => buildGraph(hub, app, envId, localRepo),
    enabled: !!app && envReady,
    staleTime: staleFor('detail'),
    retry,
    retryDelay,
  });
  const { localRuntimeSupported, infoPending } = useRuntimeCapabilities(app, envId, localRepo);
  const localSessionsAllowed = !isDeployedEnv && !envId && envReady && !caps.isRemote && localRuntimeSupported;
  const sessionsQuery = useQuery({
    queryKey: keys.sessions(app, userId),
    queryFn: ({ signal }) => listSessions(hub, app, userId, undefined, undefined, signal),
    enabled: !!app && localSessionsAllowed && !infoPending && !isFixture,
    staleTime: staleFor('catalog'),
  });
  const traceEnv = isDeployedEnv ? effectiveVersion : (envId ?? 'local');
  const tracesAllowed =
    !!app && !isFixture && (isDeployedEnv || envReady) && (traceEnv.toLowerCase() !== 'local' || !caps.isRemote);
  const tracesQuery = useQuery({
    queryKey: [...INSPECTOR_TRACES_KEY_PREFIX, app, traceEnv],
    queryFn: ({ signal }) => hub.listTraces(hubAgent(app), { env: traceEnv, limit: 20 }, signal),
    enabled: tracesAllowed,
    staleTime: staleFor('catalog'),
    retry: false,
  });
  const evalsQuery = useQuery({
    ...overviewEvalsQuery(hubAgent(app), hub),
    enabled: !!app && !isFixture,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const traceRuns = useMemo(() => tracesQuery.data?.traces ?? [], [tracesQuery.data]);
  const traceIds = useMemo(() => new Set(traceRuns.map((t) => t.id)), [traceRuns]);
  const runOptions = useMemo(
    () => inspectorRunOptions(app, graph.data, localSessionsAllowed ? sessionsQuery.data : undefined, traceRuns, isFixture),
    [app, graph.data, localSessionsAllowed, sessionsQuery.data, traceRuns, isFixture],
  );
  const hasEvalRuns = Array.isArray(evalsQuery.data?.runs) && evalsQuery.data.runs.length > 0;
  const runsLoading = (localSessionsAllowed && (infoPending || sessionsQuery.isPending)) || (tracesAllowed && tracesQuery.isPending);
  const runsChecked =
    (!localSessionsAllowed || (!infoPending && sessionsQuery.isFetched)) &&
    (!tracesAllowed || tracesQuery.isFetched) &&
    (isFixture || evalsQuery.isFetched);
  const hasRuns = runOptions.length > 0 || hasEvalRuns ? true : runsChecked ? false : undefined;
  // A module graph view (the harness capability graph) owns its selection and a lit run here: Debug a run lights a
  // session's or trace's latest turn on the graph in place, and the right-hand Details shows the view's selection.
  const view = graphView();
  const viewApplies = view?.useApplies(envReady ? app : '', envId) ?? false;
  const [viewSelState, setViewSelState] = useState<{ scope: string; id: string | null }>({ scope: envScope, id: null });
  const viewSelection = viewSelState.scope === envScope ? viewSelState.id : null;
  const [litState, setLitState] = useState<{ scope: string; kind: 'session' | 'trace'; id: string | null; env?: string }>({
    scope: envScope,
    kind: 'session',
    id: null,
  });
  const litSessionId = viewApplies && litState.scope === envScope && litState.kind === 'session' ? litState.id : null;
  const litTraceId = viewApplies && litState.scope === envScope && litState.kind === 'trace' ? litState.id : null;
  const litSession = useQuery({
    queryKey: ['adk', 'inspector-lit-session', app, userId, litSessionId ?? ''],
    queryFn: ({ signal }) => getSession(hub, app, userId, litSessionId!, undefined, undefined, signal),
    enabled: !!litSessionId,
    staleTime: staleFor('detail'),
  });
  const litTrace = useQuery({
    queryKey: ['adk', 'inspector-lit-trace', app, litState.env ?? traceEnv, litTraceId ?? ''],
    queryFn: ({ signal }) =>
      hub.getTraceOutline(hubAgent(app), litTraceId!, { env: litState.env ?? traceEnv }, signal),
    enabled: !!litTraceId,
    staleTime: staleFor('detail'),
    retry: false,
  });
  const viewRun = useMemo(() => {
    if (litSessionId && litSession.data) return graphViewRunFromEvents(litSession.data.events, litSessionId);
    if (litTraceId && litTrace.data) {
      return graphViewRunFromOutline(litTrace.data, traceRuns.find((t) => t.id === litTraceId)?.title ?? undefined);
    }
    return null;
  }, [litSessionId, litSession.data, litTraceId, litTrace.data, traceRuns]);
  const facts = useAgentFacts(envReady ? app : '', envId);
  const archetypes = useMemo(
    () => resolveArchetypes(factsOrReported(app, facts.data, graph.data), graph.data, undefined, envId),
    [app, facts.data, graph.data, envId],
  );
  const placed = useMemo(
    () => (graph.data ? layoutGraph(graph.data.root_agent, archetypes) : null),
    [graph.data, archetypes],
  );
  const activeNode = useMemo(() => {
    const nodes = placed?.nodes ?? [];
    if (pickedNodeId) {
      const found = nodes.find((n) => n.id === pickedNodeId || n.name === pickedNodeId);
      if (found) return found;
    }
    if (urlNodeParam) {
      const fromUrl = nodes.find((n) => n.id === urlNodeParam || n.name === urlNodeParam);
      if (fromUrl) return fromUrl;
    }
    return defaultInspectorNode(nodes, graph.data?.root_agent.name);
  }, [placed?.nodes, pickedNodeId, urlNodeParam, graph.data?.root_agent.name]);

  const activeGraphNode = activeNode && !isToolNode(activeNode) ? activeNode.node : null;
  const activeDomNodeId = activeNode ? `adk-graph-node-${activeNode.id.replace(/[:/]/g, '-')}` : null;

  useLayoutEffect(() => {
    const root = canvasRef.current;
    if (!root) return;
    const syncPressed = () => {
      for (const el of root.querySelectorAll<HTMLElement>('[data-node]')) {
        const expected = el.id === activeDomNodeId ? 'true' : 'false';
        if (el.getAttribute('aria-pressed') !== expected) {
          el.setAttribute('aria-pressed', expected);
        }
      }
    };
    syncPressed();
    const observer = new MutationObserver(syncPressed);
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['aria-pressed'],
    });
    return () => observer.disconnect();
  }, [activeDomNodeId, placed]);

  // The Details tab is a two-level stack: an agent, then one of its tools (a `›` row, a tool node), with Back to the
  // agent. Only a level change made on that tab pushes the panel, as the Model playground's Settings → Model selection
  // does (`AccSettingsPanel` `viewKey`). A pick at the same level, a tab switch, a pick while another tab shows,
  // another agent or version, and the graph loading all swap in place.
  const onDetails = selectedTabId === undefined || selectedTabId === 'details';
  // A module graph view (the harness) has the same two levels: the agent, then one of its capabilities.
  const nodeLevel = viewApplies ? (viewSelection ? 1 : 0) : activeNode ? (isToolNode(activeNode) ? 1 : 0) : null;
  const drillScope = `${app}|${effectiveVersion}`;
  const [drill, setDrill] = useState({ step: 0, nodeLevel, onDetails, scope: drillScope });
  if (drill.nodeLevel !== nodeLevel || drill.onDetails !== onDetails || drill.scope !== drillScope) {
    const pushes =
      onDetails && drill.onDetails && drill.scope === drillScope && drill.nodeLevel !== null && nodeLevel !== null;
    setDrill({ step: drill.step + (pushes ? 1 : 0), nodeLevel, onDetails, scope: drillScope });
  }

  // After a keyboard drill, focus lands in the view that arrived: Back going in, the tool's row coming out (the nav's
  // level push does the same). A pointer click leaves focus alone.
  const focusAfterPush = useRef<string | null>(null);
  const pushedStep = useRef(drill.step);
  useEffect(() => {
    const id = focusAfterPush.current;
    focusAfterPush.current = null;
    const pushed = drill.step !== pushedStep.current;
    pushedStep.current = drill.step;
    if (!id || !pushed) return;
    const panel = document.getElementById(ADK_INSPECTOR_PANEL_ID);
    // The leaving view keeps its copy of every id until its push ends; it is inert.
    const arrived = [...(panel?.querySelectorAll<HTMLElement>(`[id="${id}"]`) ?? [])].find((el) => !el.closest('[inert]'));
    arrived?.focus();
  }, [drill]);

  const handleSelectNode = (nodeId: string, viaKeyboard = false) => {
    const next = placed?.nodes.find((n) => n.id === nodeId || n.name === nodeId);
    const crosses = !!activeNode && !!next && isToolNode(activeNode) !== isToolNode(next);
    focusAfterPush.current =
      viaKeyboard && crosses && activeNode && next
        ? isToolNode(next)
          ? ADK_INSPECTOR_BACK_ID
          : `adk-inspector-tool-row-${activeNode.name}`
        : null;
    setPickedNodeId(nodeId);
    setSelectedTabId('details');
    requestPanelOpen();
  };

  const handleOpenView = (viewId: string, itemId?: string) => {
    setSelectedTabId(viewId);
    setFocusItemId(itemId ?? null);
    requestPanelOpen();
  };

  const handleCanvasClickCapture: React.MouseEventHandler<HTMLElement> = (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-node]');
    if (!btn || !placed) return;
    const hit = placed.nodes.find((n) => `adk-graph-node-${n.id.replace(/[:/]/g, '-')}` === btn.id);
    if (!hit) return;
    e.stopPropagation();
    setPickedNodeId(hit.id);
    requestPanelOpen();
  };

  const moduleViews = useMemo(() => (envReady ? inspectorViewsFor(app, graph.data, envId) : []), [envReady, app, graph.data, envId]);
  // The team instance has no feed, so no tab.
  const hasFeed = useActivityFeed().state !== 'none';

  const resolvedTabs = useMemo<readonly InspectorTabHost[]>(() => {
    if (tabsProp && tabsProp.length > 0) return tabsProp;
    const detailsTab: InspectorTabHost = {
      id: 'details',
      label: ADK_INSPECTOR_PANEL_TITLE,
      content: viewApplies && view ? (
        <view.Details
          app={app}
          envId={envId}
          selection={viewSelection}
          run={viewRun}
          onSelect={(id) => {
            setViewSelState({ scope: envScope, id });
            requestPanelOpen();
          }}
        />
      ) : activeNode ? (
        <InspectorNodeDetailsPanel
          app={app}
          envId={envId}
          node={activeNode}
          layout={placed}
          facts={facts.data}
          graph={graph.data}
          latestRunId={runOptions[0]?.value}
          onSelectNode={handleSelectNode}
          onOpenView={handleOpenView}
          onOpenEval={() => navigate(ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, { app })}
          onDebugRun={(runId) =>
            navigate(ROUTES.DEV_TOOLS_ADK_TRACES, {
              app,
              trace: runId,
              ...(traceIds.has(runId) && traceEnv ? { env: traceEnv } : {}),
            })
          }
        />
      ) : null,
    };
    const viewTabs: InspectorTabHost[] = moduleViews.map((view) => ({
      id: view.id,
      label: view.label,
      icon: view.icon,
      content: (
        <div id={`adk-inspector-view-${view.id}`} className="flex min-h-0 flex-1 flex-col pt-2">
          <view.Component
            id={`adk-inspector-view-${view.id}`}
            app={app}
            node={activeGraphNode}
            nodes={view.nodes}
            focusItemId={focusItemId}
          />
        </div>
      ),
    }));
    const activityTab: InspectorTabHost[] = hasFeed
      ? [{ id: 'activity', label: ACTIVITY_TAB_LABEL, icon: 'history', content: <ActivityTab /> }]
      : [];
    return [detailsTab, ...viewTabs, ...activityTab];
  }, [
    hasFeed,
    tabsProp,
    viewApplies,
    view,
    viewSelection,
    viewRun,
    activeNode,
    app,
    envId,
    envScope,
    placed,
    facts.data,
    graph.data,
    runOptions,
    moduleViews,
    activeGraphNode,
    focusItemId,
    navigate,
    traceEnv,
    traceIds,
  ]);

  const headerActions = (
    <PillSelect
      id="adk-inspector-version"
      label={ADK_INSPECTOR_VERSION_LABEL}
      compact
      value={effectiveVersion}
      onChange={setVersion}
      options={versionOptions}
    />
  );

  // Debug a run sits in the graph's bottom-right corner on the zoom stack's frame and 16px inset, its menu opening
  // upward, instead of in the header.
  const debugRun = (
    <div className={ADK_GRAPH_FLOAT_FRAME}>
      <button
        id="adk-inspector-debug-run"
        type="button"
        aria-haspopup="menu"
        aria-expanded={debugAnchor !== null}
        onClick={(e) => setDebugAnchor(e.currentTarget)}
        className={cn(
          'flex h-9 shrink-0 items-center gap-1.5 rounded-full pl-3 pr-2 body-medium text-ui-on-surface',
          ACC_CARD_STATE_LAYER,
          'focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface',
        )}
      >
        <span aria-hidden className="flex h-[1lh] shrink-0 items-center body-medium text-ui-on-surface-variant">
          <Icon size={16}>bug_report</Icon>
        </span>
        <span>{ADK_INSPECTOR_DEBUG_RUN}</span>
        <span aria-hidden className="flex h-[1lh] shrink-0 items-center body-medium text-ui-on-surface-variant">
          <Icon size={20}>arrow_drop_down</Icon>
        </span>
      </button>
      <Menu
        anchorEl={debugAnchor}
        open={debugAnchor !== null}
        onClose={() => setDebugAnchor(null)}
        anchorOrigin={{ vertical: 'top', horizontal: 'right' }}
        transformOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      >
        {runOptions.length > 0 ? (
          runOptions.map((run) => (
            <MenuItem
              key={run.value}
              id={`adk-inspector-debug-run-option-${run.value}`}
              data-run-option={run.value}
              headline={run.label}
              supportingText={run.supporting}
              leadingSymbol={run.icon}
              onClick={() => {
                setDebugAnchor(null);
                if (viewApplies && run.value.startsWith('local:')) {
                  setLitState({ scope: envScope, kind: 'session', id: run.value.slice('local:'.length) });
                } else if (viewApplies && traceIds.has(run.value)) {
                  setLitState({ scope: envScope, kind: 'trace', id: run.value, env: traceEnv });
                } else {
                  navigate(ROUTES.DEV_TOOLS_ADK_TRACES, {
                    app,
                    trace: run.value,
                    ...(traceIds.has(run.value) && traceEnv ? { env: traceEnv } : {}),
                  });
                }
              }}
            />
          ))
        ) : (!!app && graph.isPending) || runsLoading ? (
          <MenuItem id="adk-inspector-debug-run-loading" headline={ADK_PAGE_LOADING} loading />
        ) : (
          <MenuItem
            id="adk-inspector-debug-run-empty"
            headline={ADK_INSPECTOR_DEBUG_RUN_EMPTY}
            supportingText={ADK_INSPECTOR_DEBUG_RUN_EMPTY_SUPPORTING}
            leadingSymbol="play_arrow"
            onClick={() => {
              setDebugAnchor(null);
              navigate(ROUTES.DEV_TOOLS_ADK_PLAYGROUND, { app });
            }}
          />
        )}
      </Menu>
    </div>
  );

  const canvasContent =
    canvasProp !== undefined ? (
      canvasProp
    ) : (
      <AgentGraph
        app={app}
        envId={envId}
        repo={localRepo}
        onOpenTab={(tabId) => {
          setSelectedTabId(tabId);
          requestPanelOpen();
        }}
        viewRun={viewRun}
        onClearViewRun={() => setLitState({ scope: envScope, kind: 'session', id: null })}
        viewSelection={viewSelection}
        onViewSelect={(id) => {
          setViewSelState({ scope: envScope, id });
          setSelectedTabId('details');
          requestPanelOpen();
        }}
        hasRuns={hasRuns}
        onStartRun={() => navigate(ROUTES.DEV_TOOLS_ADK_PLAYGROUND, { app })}
      />
    );

  const effectiveTabId =
    selectedTabId && resolvedTabs.some((t) => t.id === selectedTabId) ? selectedTabId : resolvedTabs[0]?.id;
  const onDetailsTab = effectiveTabId === undefined || effectiveTabId === 'details';
  const panelLeading =
    viewApplies && viewSelection && onDetailsTab ? (
      <HeaderIconButton
        id={ADK_INSPECTOR_BACK_ID}
        icon="arrow_back"
        label={ADK_INSPECTOR_BACK_TO_AGENT}
        onClick={() => setViewSelState({ scope: envScope, id: null })}
      />
    ) : !viewApplies && activeNode && isToolNode(activeNode) && onDetailsTab ? (
      <HeaderIconButton
        id={ADK_INSPECTOR_BACK_ID}
        icon="arrow_back"
        label={ADK_INSPECTOR_BACK_TO_AGENT}
        onClick={(e) => handleSelectNode(activeNode.parentId, e.detail === 0)}
      />
    ) : undefined;

  return (
    <AdkInspectorShell
      headerActions={headerActions}
      canvas={canvasContent}
      canvasEnd={debugRun}
      onCanvasClickCapture={handleCanvasClickCapture}
      canvasRef={canvasRef}
      tabs={resolvedTabs}
      selectedTabId={effectiveTabId}
      onSelectTab={setSelectedTabId}
      panelOpen={panelOpen}
      onPanelOpenChange={setPanelOpen}
      panelInitialOverlay={Boolean(urlTabParam)}
      panelOpenSignal={panelOpenSeq}
      panelLeading={panelLeading}
      panelChildren={panelChildren}
      panelView={{ key: `inspector-view-${drill.step}`, depth: onDetails && nodeLevel === 1 ? 1 : 0 }}
    />
  );
};

/**
 * Build > Inspector page:
 * - Header with the title and the version picker (local code or deployed revision)
 * - Canvas area rendering `<AgentGraph>` with archetype badges, the "Debug a run" picker in its bottom-right corner
 * - Resizable right panel with Details (node summary, routing & handoffs, role-aware fixed cost per call,
 *   archetype `inspector.nodeSections`, structured tool rows / tool schema breakdown, collapsible instruction,
 *   and links to Evaluate and the run page's Graph view) plus archetype `inspector.views` tabs
 */
export const InspectorView: React.FC<InspectorViewProps> = (props) => {
  const inRouter = useInRouterContext();
  const queryClient = useContext(QueryClientContext);
  const [panelOpen, setPanelOpen] = useState(true);
  const [selectedTabId, setSelectedTabId] = useState<string | undefined>(
    props.defaultTabId ?? props.tabs?.[0]?.id,
  );

  if (!inRouter || !queryClient) {
    return (
      <AdkInspectorShell
        canvas={props.canvas}
        tabs={props.tabs ?? []}
        selectedTabId={selectedTabId}
        onSelectTab={setSelectedTabId}
        panelOpen={panelOpen}
        onPanelOpenChange={setPanelOpen}
        panelChildren={props.panelChildren}
      />
    );
  }

  return <AdkInspectorScoped {...props} />;
};

/**
 * The Inspector shows one agent, so with no agent in the URL, it asks for one (the
 * picker on the page and the get-started commands).
 */
const AdkInspectorScoped: React.FC<InspectorViewProps> = (props) => {
  if (!useApp()) return <InspectorPick />;
  return <AdkInspectorConnected {...props} />;
};

export default InspectorView;
