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

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useQuery } from '@tanstack/react-query';
import { Icon } from '../../../styles/Icons.tsx';
import { IconButton } from '../../../ui/actions/IconButton.tsx';
import { Button } from '../../../ui/foundation/Button.tsx';
import { StatusBadge } from '../../../ui/foundation/StatusBadge.tsx';
import { AsyncSurface, type AsyncSource } from '../../../platform/asyncState/index.ts';
import { Tooltip } from '../../../ui/tooltip/Tooltip.tsx';
import { TruncatedText } from '../../../sdk/patterns/truncated-text/TruncatedText.tsx';
import { useKeyboardFocus } from '../../../ui/shared/useKeyboardFocus.ts';
import { SettingsPanel } from '../../../ui/shared/SettingsPanel.tsx';
import { ACC_FLOAT_SURFACE } from '../../../ui/shared/elevation.ts';
import { useCompact } from '../../../ui/shared/viewport.ts';
import { sheetMotion } from '../../../ui/shared/canvasMotion.ts';
import { TabToolbar, TAB_TOOLBAR_TEXT_CLASS, ToolbarAction, useToolbarCompact } from '../../../ui/shared/canvas/TabToolbar.tsx';
import { cn } from '../../../ui/shared/conversation/threadParts.tsx';
import { CODE_FONT_FAMILY } from '../../../ui/code/codeFont.ts';
import { buildGraph, resolveGraphEnv } from '../../traces/adkSessions.ts';
import { useHubClient } from '../../../platform/query/index.ts';
import { retry, retryDelay, useAgentFacts } from '../../../platform/core/state.ts';
import { ADK_AGENT_GLYPH } from '../../../platform/core/glyphs.ts';
import { factsOrReported, graphView, resolveArchetypes } from '../../../archetypes/registry.ts';
import type { GraphViewRun } from '../../../archetypes/contract.ts';
import type { AdkEvent } from '../../../platform/core/adkTypes.ts';
import { GraphDetails, CallStatusMark } from './GraphDetails.tsx';
import { RunPicker, type RunPickerItem } from '../../../platform/shared/RunPicker.tsx';
import {
  AGENT_H,
  AGENT_W,
  TOOL_GAP_X,
  isToolNode,
  layoutGraph,
  stepsByNode,
  type GraphAgentNode,
  type GraphNode,
  type GraphPath,
} from './graphModel.ts';
import {
  ADK_GRAPH_AGENT,
  ADK_GRAPH_APP_INFO_TREE,
  ADK_GRAPH_CALL_FAILED,
  ADK_GRAPH_CALL_OK,
  ADK_GRAPH_FIT,
  ADK_GRAPH_LOADING,
  ADK_GRAPH_LOAD_FAILED,
  ADK_GRAPH_PLAY,
  ADK_GRAPH_TOOL,
  ADK_PAGE_RETRY,
  ADK_PANEL_CLOSE,
  TOOLTIP_ZOOM_IN,
  TOOLTIP_ZOOM_OUT,
  adkGraphNodeAria,
  adkGraphMoreSteps,
  adkGraphNote,
  ACC_SCALE_GRAPH_NO_RUNTIME,
  adkGraphSteps,
} from '../../../copy.ts';
import { ACC_CARD_BUTTON, ACC_CARD_LEAD, ACC_CARD_MUTED, ACC_CARD_SURFACE, ACC_CARD_TITLE, ACC_DOTTED_STAGE } from '../../../ui/shared/card.ts';
import { hubKeys, isFixtureTransport, staleFor } from '../../../hub/index.ts';

const ID = 'adk-graph';
/**
 * The stage's corner controls float 16px in from its edges on one frame: the zoom stack at the bottom-left, a host's
 * action at the bottom-right (the Inspector's Debug a run). The frame is the float surface,
 * full corners, 4px around 36px controls.
 */
export const ADK_GRAPH_CORNER_START = 'absolute bottom-4 left-4';
export const ADK_GRAPH_CORNER_END = 'absolute bottom-4 right-4 z-10';
export const ADK_GRAPH_FLOAT_FRAME = cn('flex rounded-full p-1', ACC_FLOAT_SURFACE);
const MIN_ZOOM = 0.4;
// Fit may go lower than the manual floor so a wide tree fits a phone stage.
const MIN_FIT_ZOOM = 0.3;
const MAX_ZOOM = 1.6;
const FIT_PADDING = 48;
const DETAILS_W = 360;
/** The path plays one stop at a time, this far apart: slow enough to follow, done in about two seconds. */
const PLAY_STEP_MS = 420;
const ACCENT = 'var(--sys-color-accent-fixed)';
const MUTED = 'var(--sys-color-on-surface-variant)';

/** One state per node: on the run's path, quiet (the run never reached it), or plain (no run to show). */
type NodeTone = 'path' | 'quiet' | 'plain';

/** The step number on a path node: a stepper marker ringed in the path's accent ink, the numeral in full ink. */
const StepMarker: React.FC<{ step: number }> = ({ step }) => (
  <span
    aria-hidden
    data-step={step}
    className="inline-flex size-5 shrink-0 items-center justify-center rounded-full border border-[color:var(--sys-color-accent-fixed)] text-[13px] leading-none tabular-nums text-ui-on-surface"
  >
    {step}
  </span>
);

/** Each box's anatomy on the stage (`GraphNodeView.shape`); a tool's node is one line. */
const BOX_CLASS: Record<GraphAgentNode['view']['shape'], string> = {
  card: 'flex-col gap-3 rounded-[20px] p-5',
  step: 'flex-col justify-between rounded-[16px] p-3',
  marker: 'items-center justify-center rounded-full px-4 py-2',
};
const TOOL_BOX_CLASS = 'items-center gap-2 rounded-medium px-3';

/**
 * A node on the stage: an agent card, a flow's step or start marker, or a tool's one-line node, each in the
 * box its module picks, all tonal cards with no border at rest (accCard.ts).
 * On the path its edge takes the accent ink and the node its step numbers; off it the node goes quiet.
 * Selected (its Details open) the hairline turns full ink. Hover is the card's state layer.
 */
const NodeButton: React.FC<{
  node: GraphNode;
  tone: NodeTone;
  selected: boolean;
  label: string;
  onSelect: () => void;
  children: (focused: boolean) => React.ReactNode;
}> = ({ node, tone, selected, label, onSelect, children }) => {
  const { focused, focusProps } = useKeyboardFocus();
  return (
    <button
      id={`${ID}-node-${node.id.replace(/[:/]/g, '-')}`}
      type="button"
      data-node={node.kind}
      data-tone={tone}
      aria-pressed={selected}
      aria-label={label}
      onClick={onSelect}
      {...focusProps}
      style={{ left: node.x, top: node.y, width: node.w, height: node.h }}
      className={cn(
        'ui-state-layer absolute flex overflow-hidden border text-left max-sm:overflow-visible',
        ACC_CARD_SURFACE,
        'transition-[border-color,opacity] duration-medium1 ease-standard motion-reduce:transition-none',
        'focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface',
        isToolNode(node) ? TOOL_BOX_CLASS : BOX_CLASS[node.view.shape],
        // The stage scales down on a phone: a transparent inset keeps one-line nodes tappable.
        (isToolNode(node) || node.view.shape !== 'card') && 'max-sm:before:absolute max-sm:before:-inset-y-4 max-sm:before:inset-x-0 max-sm:before:content-[""]',
        // Selected and on the path are states drawn on the edge; at rest it is transparent ("Cards" rule 2).
        selected ? 'border-ui-on-surface' : tone === 'path' ? 'border-[color:var(--sys-color-accent-fixed)]' : 'border-transparent',
        tone === 'quiet' && !selected && 'opacity-50',
      )}
    >
      {children(focused)}
    </button>
  );
};

/**
 * The badge beside a node's title (`Harness`, `FunctionNode`): the kit's Label pill, Body S, centred in
 * the title's 20px line slot (`ACC_CARD_LEAD`), so the 24px pill sits on the title's centre and adds no height.
 */
const Badge: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className={ACC_CARD_LEAD}>
    <StatusBadge variant="label" label={children} />
  </span>
);

// A phone card shows the first few markers and a "+N" so they stay inside its border.
const PHONE_MARKERS = 2;

const StepMarkers: React.FC<{ steps: number[] }> = ({ steps }) => {
  const phone = useCompact();
  if (steps.length === 0) return null;
  const shown = phone ? steps.slice(0, PHONE_MARKERS) : steps;
  return (
    <span className="flex h-5 shrink-0 items-center gap-1">
      {shown.map((s) => (
        <StepMarker key={s} step={s} />
      ))}
      {shown.length < steps.length && (
        <span aria-hidden className="body-small tabular-nums text-ui-on-surface-variant">
          {adkGraphMoreSteps(steps.length - shown.length)}
        </span>
      )}
    </span>
  );
};

/** A card: glyph + title + optional badge + step numbers, then the description. */
const CardNodeBody: React.FC<{ node: GraphAgentNode; steps: number[]; focused?: boolean }> = ({ node, steps, focused }) => (
  <>
    <span className="flex min-w-0 shrink-0 items-start gap-2 max-sm:flex-wrap max-sm:gap-y-1">
      <span className={ACC_CARD_LEAD}>
        <Icon size={20} className="text-ui-on-surface">
          {node.view.icon ?? ADK_AGENT_GLYPH}
        </Icon>
      </span>
      {/* On a phone the badge and step markers wrap under the name rather than squeeze it. */}
      <TruncatedText
        text={node.view.title ?? node.agent.name}
        focusable={false}
        open={focused}
        className={cn('min-w-0 flex-1 max-sm:min-w-[45%]', ACC_CARD_TITLE)}
      />
      {node.archetypeBadge && <Badge>{node.archetypeBadge}</Badge>}
      <StepMarkers steps={steps} />
    </span>
    <span className={cn('line-clamp-2', steps.length > 0 && 'max-sm:line-clamp-1', ACC_CARD_MUTED)}>{node.view.subtitle ?? node.agent.description}</span>
  </>
);

/** A flow's step: glyph + name in the code face + optional badge + step numbers, then one line on its role. */
const StepNodeBody: React.FC<{ node: GraphAgentNode; steps: number[]; focused?: boolean }> = ({ node, steps, focused }) => (
  <>
    <span className="flex min-w-0 shrink-0 items-center gap-2">
      <span className={ACC_CARD_LEAD}>
        <Icon size={18} className="text-ui-on-surface">
          {node.view.icon ?? ADK_AGENT_GLYPH}
        </Icon>
      </span>
      <span className="min-w-0 flex-1 text-[13px] font-semibold text-ui-on-surface" style={{ fontFamily: CODE_FONT_FAMILY }}>
        <TruncatedText text={node.view.title ?? node.name} focusable={false} open={focused} />
      </span>
      {node.archetypeBadge && <Badge>{node.archetypeBadge}</Badge>}
      <StepMarkers steps={steps} />
    </span>
    <span className="line-clamp-1 body-small text-ui-on-surface-variant">{node.view.subtitle}</span>
  </>
);

/** The pill that starts a flow: glyph, title and its tag. */
const MarkerNodeBody: React.FC<{ node: GraphAgentNode }> = ({ node }) => (
  <div className="flex w-full items-center justify-center gap-2">
    <Icon size={16} className="text-ui-on-surface">
      {node.view.icon ?? ADK_AGENT_GLYPH}
    </Icon>
    <span className="text-[13px] font-semibold text-ui-on-surface">{node.view.title ?? node.name}</span>
    {node.view.subtitle && (
      <StatusBadge variant="label" label={node.view.subtitle} />
    )}
  </div>
);

const ToolNodeBody: React.FC<{ name: string; steps: number[]; status?: 'success' | 'error'; focused?: boolean }> = ({ name, steps, status, focused }) => (
  <>
    <Icon size={16} className="shrink-0 text-ui-on-surface-variant">
      build
    </Icon>
    <span className="min-w-0 flex-1 text-[13px] leading-5 text-ui-on-surface" style={{ fontFamily: CODE_FONT_FAMILY }}>
      <TruncatedText text={name} focusable={false} open={focused} />
    </span>
    {status && <CallStatusMark status={status} />}
    {steps.map((s) => (
      <StepMarker key={s} step={s} />
    ))}
  </>
);

/** One run option in the graph toolbar picker (trace or ATIF turn). */
export interface GraphRunOption extends RunPickerItem {
  invocationId?: string;
  /** All backend invocation IDs grouped into this logical run (e.g. pause/approval continuations). */
  invocationIds?: readonly string[];
  prompt?: string;
}

/** Precomputed run path overlay to highlight on the graph, plus optional toolbar run switching. */
export interface AgentGraphOverlay {
  /** The active run's path to highlight on the graph; null draws all nodes plain. */
  path: GraphPath | null;
  /** Runs available in the toolbar picker; omit for a static path preview without a picker. */
  runs?: readonly GraphRunOption[];
  /** Index of the active run in `runs`. */
  activeRunIndex?: number;
  /** Called when the user selects another run from the toolbar picker. */
  onPickRun?: (run: GraphRunOption, index: number) => void;
  /** Scope key (e.g. sessionId) so switching sessions shows the path at rest instead of replaying. */
  sessionKey?: string | null;
  /** True once the overlay's source has settled, so only newly arriving runs animate. */
  ready?: boolean;
}

export interface AgentGraphProps {
  app: string;
  /** Deployed environment id for topology and facts; omit for local or auto-resolved env. */
  envId?: string;
  /** Local repo path when two local repos share the agent's name (`?repo=`). */
  repo?: string | null;
  /** Precomputed run path overlay to light up on the graph. */
  overlay?: AgentGraphOverlay | null;
  /** Called when a node on the stage is selected or cleared. */
  onSelectNode?: (node: GraphNode | null) => void;
  /** Always fit the stage: no zoom controls and no dragging (Agent details). Nodes still open Details. */
  fixedView?: boolean;
  /** Space kept around the fitted graph; 48px by default. */
  fitPadding?: number;
  /** Opens a canvas tab by id: a module's own tab (Workspace) from a node's Details. */
  onOpenTab?: (tab: string) => void;
  /** The session's events, so a module's graph view can read the lit turn's records (the Playground). */
  events?: readonly AdkEvent[];
  /**
   * A module graph view's lit run and selection when the host owns them (the Inspector: Debug a run lights a run, the
   * right panel shows the selection). Without them the view reads `overlay` and keeps its own selection.
   */
  viewRun?: GraphViewRun | null;
  onClearViewRun?: () => void;
  viewSelection?: string | null;
  onViewSelect?: (id: string | null) => void;
  /** True when the host renders Details itself (Inspector). Pass false when syncing selection while keeping floating Details (Playground). */
  viewHostDetails?: boolean;
  /** False when the agent has no runs yet; `onStartRun` opens a first one. */
  hasRuns?: boolean;
  onStartRun?: () => void;
}

type GraphTabProps = AgentGraphProps;

/**
 * The agent graph: the agent tree or ADK 2.x graph of nodes and edges on the dotted stage.
 * Directed curves connect nodes with arrowheads for graph transitions. Each node draws as the archetype
 * module it resolves to says (from the agent's facts, `archetypes/registry.ts`), with that module's badge,
 * and opens Details: the agent's own fields, then the module's sections.
 */
/** Resolves the graph's default runtime environment once per app when no explicit deployed env is chosen. */
export function useResolvedGraphEnv(
  app: string,
  explicitEnv?: string | null,
  options?: { alwaysProbe?: boolean },
): { envId: string | undefined; defaultEnv: string | null; envReady: boolean; isFixture: boolean } {
  const hub = useHubClient();
  const isFixture = isFixtureTransport(hub);
  const envQuery = useQuery({
    queryKey: ['adk', 'graph-env', app],
    queryFn: async () => (await resolveGraphEnv(hub, app)) ?? null,
    enabled: Boolean(app) && !isFixture && (options?.alwaysProbe || !explicitEnv),
    staleTime: staleFor('detail'),
  });
  const defaultEnv = envQuery.data ?? null;
  const envReady = Boolean(explicitEnv) || isFixture || !envQuery.isPending;
  const envId = explicitEnv || defaultEnv || undefined;
  return { envId, defaultEnv, envReady, isFixture };
}

const CoreAgentGraph: React.FC<AgentGraphProps> = ({
  app,
  envId: envIdProp,
  repo,
  overlay,
  onSelectNode,
  fixedView = false,
  fitPadding = FIT_PADDING,
  onOpenTab,
}) => {
  const reduceMotion = !!useReducedMotion();
  const compact = useToolbarCompact();
  const hub = useHubClient();
  const { envId, envReady } = useResolvedGraphEnv(app, envIdProp);
  const localRepo = envId ? undefined : (repo?.trim() || undefined);
  const graph = useQuery({
    queryKey: hubKeys.agentGraph(app, envId, localRepo),
    queryFn: () => buildGraph(hub, app, envId, localRepo),
    enabled: !!app && envReady,
    staleTime: staleFor('detail'),
    retry,
    retryDelay,
  });
  const facts = useAgentFacts(envReady ? app : '', envId);
  const archetypes = useMemo(
    () => resolveArchetypes(factsOrReported(app, facts.data, graph.data), graph.data, undefined, envId),
    [app, facts.data, graph.data, envId],
  );
  const placed = useMemo(() => (graph.data ? layoutGraph(graph.data.root_agent, archetypes) : null), [graph.data, archetypes]);
  const byId = useMemo(() => new Map(placed?.nodes.map((n) => [n.id, n]) ?? []), [placed]);

  const path = overlay?.path ?? null;
  const runs = overlay?.runs ?? [];
  const activeIndex = overlay?.activeRunIndex ?? Math.max(0, runs.length - 1);
  const steps = useMemo(() => stepsByNode(path), [path]);

  // Play: the path lights up one stop at a time. `revealed` = stops shown so far; null = all, at rest.
  const [revealed, setRevealed] = useState<number | null>(null);
  const stepCount = path?.steps.length ?? 0;
  useEffect(() => {
    if (revealed === null) return;
    const timer =
      revealed >= stepCount
        ? window.setTimeout(() => setRevealed(null), PLAY_STEP_MS)
        : window.setTimeout(() => setRevealed(revealed + 1), revealed === 0 ? 120 : PLAY_STEP_MS);
    return () => window.clearTimeout(timer);
  }, [revealed, stepCount]);

  const seenRuns = useRef<{ session: string | null; count: number } | null>(null);
  const sessionKey = overlay?.sessionKey ?? null;
  const overlayReady = overlay?.ready ?? false;
  const runKey = runs[activeIndex]?.id ?? path?.invocationId;
  useEffect(() => {
    if (!overlayReady) return;
    const before = seenRuns.current;
    seenRuns.current = { session: sessionKey, count: runs.length };
    const arrived = before && before.session === sessionKey && runs.length > before.count && activeIndex === runs.length - 1;
    setRevealed(arrived && !reduceMotion ? 0 : null);
  }, [runKey, sessionKey, overlayReady, runs.length, activeIndex, reduceMotion]);

  /** A node's step numbers shown now: all of them at rest, the ones reached so far while playing. */
  const shownSteps = (id: string) => (steps.get(id) ?? []).filter((s) => revealed === null || s <= revealed);
  const toneOf = (id: string): NodeTone => (!path ? 'plain' : shownSteps(id).length ? 'path' : 'quiet');
  const statusOf = (id: string) => {
    const last = path?.steps.filter((s, i) => s.nodeId === id && (revealed === null || i < revealed)).pop();
    return last?.kind === 'tool' ? last.status : undefined;
  };
  const visiblePathSteps = path ? path.steps.filter((_, i) => revealed === null || i < revealed) : [];
  const calledToolIds = new Set(visiblePathSteps.filter((s) => s.kind === 'tool').map((s) => s.nodeId));
  const agentStops = visiblePathSteps.filter((s) => s.kind === 'agent');
  const agentTransitions: Array<[string, string]> = [];
  for (let i = 1; i < agentStops.length; i++) {
    const prev = agentStops[i - 1].nodeId;
    const curr = agentStops[i].nodeId;
    if (prev !== curr && !agentTransitions.some(([a, b]) => a === prev && b === curr)) {
      agentTransitions.push([prev, curr]);
    }
  }
  const hasTransition = (a: string, b: string) => agentTransitions.some(([from, to]) => from === a && to === b);
  const dynamicTransfers = placed
    ? agentTransitions.filter(
        ([fromId, toId]) =>
          !placed.edges.some((e) =>
            !e.isTool && (placed.directed ? e.fromId === fromId && e.toId === toId : (e.fromId === fromId && e.toId === toId) || (e.fromId === toId && e.toId === fromId)),
          ),
      )
    : [];

  const stage = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [manual, setManual] = useState(false);
  const scopeKey = localRepo ? `${app}:${envId ?? ''}:${localRepo}` : `${app}:${envId ?? ''}`;
  const [selectedState, setSelectedState] = useState<{ scope: string; id: string | null }>({
    scope: scopeKey,
    id: null,
  });
  const selected = selectedState.scope === scopeKey ? selectedState.id : null;
  const setSelected = (id: string | null) => setSelectedState({ scope: scopeKey, id });
  const drag = useRef<{ x: number; y: number; panX: number; panY: number; moved: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);

  const [settled, setSettled] = useState(false);
  const [glide, setGlide] = useState(false);
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    let frame = 0;
    const measure = () => {
      const next = { w: el.clientWidth, h: el.clientHeight };
      setSize((s) => (s.w === next.w && s.h === next.h ? s : next));
      setGlide(false);
      cancelAnimationFrame(frame);
      if (next.w > 0 && next.h > 0) frame = requestAnimationFrame(() => setSettled(true));
    };
    measure();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    const timer = setTimeout(() => {
      measure();
      if (el.clientWidth > 0 && el.clientHeight > 0) setSettled(true);
    }, 250);
    return () => {
      ro?.disconnect();
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, []);

  const isSettled = settled || (size.w > 0 && size.h > 0);
  const shown = !!placed && isSettled;

  const phone = useCompact();
  const covered = selected ? DETAILS_W + 24 : 0;
  const graphW = placed?.width ?? AGENT_W;
  const graphH = placed?.height ?? AGENT_H;
  const pad = phone ? Math.min(fitPadding, 16) : fitPadding;
  const fitZoom =
    size.w > 0 && size.h > 0
      ? Math.max(phone ? MIN_FIT_ZOOM : MIN_ZOOM, Math.min(1, (size.w - covered - pad * 2) / graphW, (size.h - pad * 2) / graphH))
      : 1;
  const view = manual && !fixedView ? { zoom, pan } : { zoom: fitZoom, pan: { x: -covered / 2, y: 0 } };
  const takeOver = () => {
    setGlide(true);
    if (manual) return;
    setZoom(view.zoom);
    setPan(view.pan);
    setManual(true);
  };
  const zoomBy = (delta: number) => {
    takeOver();
    setZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round((view.zoom + delta) * 10) / 10)));
  };

  const selectedNode = selected ? byId.get(selected) : undefined;
  const selectNode = (nextId: string | null) => {
    setSelected(nextId);
    onSelectNode?.(nextId ? (byId.get(nextId) ?? null) : null);
  };
  const zoomButton = (id: string, icon: string, label: string, onClick: () => void, disabled = false) => (
    <Tooltip content={label}>
      <IconButton id={`${ID}-${id}`} type="button" size="ui-small" variant="on-surface" aria-label={label} className="text-ui-on-surface" disabled={disabled} onClick={onClick}>
        <Icon size={20}>{icon}</Icon>
      </IconButton>
    </Tooltip>
  );

  const toolbar = path && (
    <TabToolbar
      id={`${ID}-toolbar`}
      start={
        <>
          {runs.length > 0 && (
            <RunPicker
              idPrefix={ID}
              runs={runs}
              activeIndex={activeIndex}
              prompts={runs.map((r) => r.prompt ?? '')}
              onPick={(i) => overlay?.onPickRun?.(runs[i], i)}
            />
          )}
          <span className={TAB_TOOLBAR_TEXT_CLASS}>{adkGraphSteps(stepCount)}</span>
        </>
      }
      end={
        <ToolbarAction
          id={`${ID}-play`}
          icon="play_arrow"
          label={ADK_GRAPH_PLAY}
          compact={compact}
          disabled={stepCount === 0}
          onClick={() => setRevealed(reduceMotion ? null : 0)}
        />
      }
    />
  );

  const graphSource: AsyncSource<NonNullable<typeof placed>> = {
    data: placed ?? undefined,
    isPending: !envReady || graph.isPending,
    error: graph.isError
      ? graph.error instanceof Error
        ? graph.error
        : new Error(String(graph.error ?? ADK_GRAPH_LOAD_FAILED))
      : null,
    retry: () => void graph.refetch(),
    isEmpty: () => false,
  };
  const graphState = !envReady || graph.isPending
    ? 'loading'
    : graph.isError
      ? 'error'
      : placed
        ? 'ready'
        : 'empty';

  return (
    <>
      {toolbar}
      <div
        ref={stage}
        id={`${ID}-stage`}
        data-graph-state={graphState}
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('[data-node], [data-zoom], [data-details]')) return;
          if (fixedView) {
            drag.current = { x: e.clientX, y: e.clientY, panX: 0, panY: 0, moved: false };
            return;
          }
          drag.current = { x: e.clientX, y: e.clientY, panX: view.pan.x, panY: view.pan.y, moved: false };
          (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || fixedView) return;
          const dx = e.clientX - d.x;
          const dy = e.clientY - d.y;
          if (!d.moved && Math.hypot(dx, dy) < 4) return;
          if (!d.moved) {
            d.moved = true;
            setDragging(true);
            takeOver();
          }
          setPan({ x: d.panX + dx, y: d.panY + dy });
        }}
        onPointerUp={() => {
          const d = drag.current;
          drag.current = null;
          setDragging(false);
          if (d && !d.moved) selectNode(null);
        }}
        className={cn(
          'relative min-h-0 flex-1 touch-none select-none overflow-hidden',
          ACC_DOTTED_STAGE,
          fixedView ? undefined : dragging ? 'cursor-grabbing' : 'cursor-grab',
        )}
      >
        <AsyncSurface
          id={ID}
          source={graphSource}
          resetKey={scopeKey}
          nested
          loading={{
            id: `${ID}-loading`,
            shape: 'canvas',
            nested: true,
            label: ADK_GRAPH_LOADING,
            wrap: (node) => <div className="absolute inset-0 p-6">{node}</div>,
          }}
          error={(_err, retryFn) => (
            <div id={`${ID}-error`} className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center body-medium text-ui-on-surface-variant">
              <Icon size={24} className="text-ui-error">error</Icon>
              <span>{ADK_GRAPH_LOAD_FAILED}</span>
              <Button
                id={`${ID}-retry`}
                type="button"
                {...ACC_CARD_BUTTON}
                className={cn(ACC_CARD_BUTTON.className, 'shrink-0')}
                onClick={retryFn}
              >
                {ADK_PAGE_RETRY}
              </Button>
            </div>
          )}
          empty={{
            id: `${ID}-empty`,
            scene: 'agents',
            scope: 'section',
            nested: true,
            title: ADK_GRAPH_LOAD_FAILED,
            body: ACC_SCALE_GRAPH_NO_RUNTIME,
            action: { label: ADK_PAGE_RETRY, onClick: () => void graph.refetch() },
          }}
        >
          {(readyPlaced) => (
            <div
              id={`${ID}-graph`}
              className="absolute left-1/2 top-1/2"
              style={{
                width: graphW,
                height: graphH,
                transform: `translate(calc(-50% + ${view.pan.x}px), calc(-50% + ${view.pan.y}px)) scale(${view.zoom})`,
                transition: glide && !dragging && !reduceMotion ? 'transform 300ms cubic-bezier(0.2, 0, 0, 1)' : 'none',
              }}
            >
              <motion.div
                className="absolute inset-0"
                data-shown={shown || undefined}
                initial={reduceMotion ? false : { opacity: 0 }}
                animate={{ opacity: shown ? 1 : 0 }}
                transition={shown && !reduceMotion ? { duration: 0.2, ease: [0.4, 0, 0.2, 1] } : { duration: 0 }}
              >
                <svg aria-hidden width={graphW} height={graphH} className="absolute inset-0 overflow-visible">
                  <defs>
                    <marker
                      id={`${ID}-arrow`}
                      viewBox="0 0 10 10"
                      refX="8"
                      refY="5"
                      markerWidth="6"
                      markerHeight="6"
                      orient="auto-start-reverse"
                    >
                      <path d="M 0 1 L 10 5 L 0 9 z" fill={MUTED} />
                    </marker>
                    <marker
                      id={`${ID}-arrow-accent`}
                      viewBox="0 0 10 10"
                      refX="8"
                      refY="5"
                      markerWidth="6"
                      markerHeight="6"
                      orient="auto-start-reverse"
                    >
                      <path d="M 0 1 L 10 5 L 0 9 z" fill={ACCENT} />
                    </marker>
                  </defs>
                  {readyPlaced.edges.map((e) => {
                    const fromNode = byId.get(e.fromId);
                    const toNode = byId.get(e.toId);
                    if (!fromNode || !toNode) return null;
                    const x1 = e.from.x;
                    const y1 = e.from.y;
                    const x2 = e.to.x;
                    const y2 = e.to.y;
                    const d = e.isTool
                      ? `M ${x1} ${y1} C ${x1 + TOOL_GAP_X / 2} ${y1}, ${x2 - TOOL_GAP_X / 2} ${y2}, ${x2} ${y2}`
                      : `M ${x1} ${y1} C ${x1} ${(y1 + y2) / 2}, ${x2} ${(y1 + y2) / 2}, ${x2} ${y2}`;
                    const fromTone = toneOf(e.fromId);
                    const toTone = toneOf(e.toId);
                    const onPath = e.isTool
                      ? fromTone === 'path' && calledToolIds.has(e.toId)
                      : e.fromId === 'start:__START__'
                        ? agentStops[0]?.nodeId === e.toId
                        : e.directed
                          ? hasTransition(e.fromId, e.toId)
                          : hasTransition(e.fromId, e.toId) || hasTransition(e.toId, e.fromId);
                    const quiet = Boolean(path) && !onPath && (fromTone === 'quiet' || toTone === 'quiet');
                    return (
                      <g
                        key={e.id}
                        data-edge={e.toId}
                        data-on-path={onPath ? 'true' : undefined}
                        style={{ opacity: quiet && !onPath ? 0.5 : 1, transition: reduceMotion ? undefined : 'opacity 250ms cubic-bezier(0.4, 0, 0.2, 1)' }}
                      >
                        <path
                          d={d}
                          fill="none"
                          stroke={onPath ? ACCENT : MUTED}
                          strokeWidth={onPath ? 1.5 : 1}
                          strokeDasharray={onPath || e.directed ? undefined : '4 4'}
                          markerEnd={e.directed ? `url(#${ID}-arrow${onPath ? '-accent' : ''})` : undefined}
                          vectorEffect="non-scaling-stroke"
                        />
                        {!e.directed && (
                          <circle cx={x2} cy={y2} r={3} fill="var(--sys-color-surface-bright)" stroke={onPath ? ACCENT : MUTED} />
                        )}
                      </g>
                    );
                  })}
                  {dynamicTransfers.map(([fromId, toId]) => {
                    const fromNode = byId.get(fromId);
                    const toNode = byId.get(toId);
                    if (!fromNode || !toNode) return null;
                    const sameRow = Math.abs(fromNode.y - toNode.y) < AGENT_H / 2;
                    const x1 = fromNode.x + fromNode.w / 2;
                    const x2 = toNode.x + toNode.w / 2;
                    const y1 = sameRow ? fromNode.y + fromNode.h : fromNode.y < toNode.y ? fromNode.y + fromNode.h : fromNode.y;
                    const y2 = sameRow ? toNode.y + toNode.h : fromNode.y < toNode.y ? toNode.y : toNode.y + toNode.h;
                    const sag = Math.min(56, Math.max(32, Math.abs(x2 - x1) * 0.12));
                    const d = sameRow
                      ? `M ${x1} ${y1} C ${x1} ${y1 + sag}, ${x2} ${y2 + sag}, ${x2} ${y2}`
                      : `M ${x1} ${y1} C ${x1} ${(y1 + y2) / 2}, ${x2} ${(y1 + y2) / 2}, ${x2} ${y2}`;
                    const edgeKey = `${fromId}->${toId}`;
                    return (
                      <g key={edgeKey} data-edge={edgeKey} data-on-path="true">
                        <path
                          d={d}
                          fill="none"
                          stroke={ACCENT}
                          strokeWidth={1.5}
                          markerEnd={`url(#${ID}-arrow-accent)`}
                          vectorEffect="non-scaling-stroke"
                        />
                      </g>
                    );
                  })}
                </svg>
                {readyPlaced.nodes.map((n) => {
                  const nodeSteps = shownSteps(n.id);
                  const status = statusOf(n.id);
                  const outcome = status === 'error' ? `, ${ADK_GRAPH_CALL_FAILED}` : status === 'success' ? `, ${ADK_GRAPH_CALL_OK}` : '';
                  return (
                    <NodeButton
                      key={n.id}
                      node={n}
                      tone={toneOf(n.id)}
                      selected={selected === n.id}
                      label={adkGraphNodeAria(n.name, isToolNode(n) ? ADK_GRAPH_TOOL : (n.archetypeBadge ?? ADK_GRAPH_AGENT), nodeSteps) + outcome}
                      onSelect={() => selectNode(selected === n.id ? null : n.id)}
                    >
                      {(focused) =>
                        isToolNode(n) ? (
                          <ToolNodeBody name={n.name} steps={nodeSteps} status={status} focused={focused} />
                        ) : n.view.shape === 'marker' ? (
                          <MarkerNodeBody node={n} />
                        ) : n.view.shape === 'step' ? (
                          <StepNodeBody node={n} steps={nodeSteps} focused={focused} />
                        ) : (
                          <CardNodeBody node={n} steps={nodeSteps} focused={focused} />
                        )
                      }
                    </NodeButton>
                  );
                })}
              </motion.div>
            </div>
          )}
        </AsyncSurface>

        {graph.data && (graph.data.source === 'app-info' || Boolean(graph.data.note)) && (
          <div id={`${ID}-source`} className="absolute left-4 right-4 top-3 flex items-start justify-between gap-2 body-small text-ui-on-surface-variant pointer-events-none">
            <div className="flex flex-col gap-1">
              {graph.data.source === 'app-info' && <span>{ADK_GRAPH_APP_INFO_TREE}</span>}
              {graph.data.note && <span id={`${ID}-note`}>{graph.data.note === 'sample-agent' ? ACC_SCALE_GRAPH_NO_RUNTIME : adkGraphNote(graph.data.note)}</span>}
            </div>
            {graph.data.note && (graph.data.note === 'server-error' || graph.data.note === 'runtime-unreachable') && (
              <Button
                id={`${ID}-transient-retry`}
                type="button"
                {...ACC_CARD_BUTTON}
                className={cn(ACC_CARD_BUTTON.className, 'pointer-events-auto shrink-0')}
                onClick={() => graph.refetch()}
              >
                {ADK_PAGE_RETRY}
              </Button>
            )}
          </div>
        )}

        {!fixedView && (
          <div data-zoom className={ADK_GRAPH_CORNER_START}>
            <div className={cn(ADK_GRAPH_FLOAT_FRAME, 'flex-col gap-0.5')}>
              {zoomButton('fit', 'fit_screen', ADK_GRAPH_FIT, () => {
                setGlide(true);
                setManual(false);
              })}
              {zoomButton('zoom-in', 'add', TOOLTIP_ZOOM_IN, () => zoomBy(0.2), view.zoom >= MAX_ZOOM)}
              {zoomButton('zoom-out', 'remove', TOOLTIP_ZOOM_OUT, () => zoomBy(-0.2), view.zoom <= MIN_ZOOM)}
            </div>
          </div>
        )}

        <AnimatePresence>
          {selectedNode && (
            <motion.div
              key="details"
              data-details
              {...sheetMotion(!reduceMotion)}
              className="absolute right-3 top-3 z-10 flex flex-col"
              style={{ width: DETAILS_W, maxWidth: 'calc(100% - 24px)', maxHeight: 'calc(100% - 24px)' }}
            >
              <SettingsPanel id={`${ID}-details`} title={selectedNode.name} closeLabel={ADK_PANEL_CLOSE} onClose={() => selectNode(null)}>
                <GraphDetails app={app} node={selectedNode} path={path} onOpenTab={onOpenTab} onSelectNode={selectNode} />
              </SettingsPanel>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </>
  );
};

/** The lit turn as a module graph view reads it: the path's tool calls and that turn's events. */
function graphViewRunFromPath(
  path: GraphPath,
  events?: readonly AdkEvent[],
  label?: string,
  invocationIds?: readonly string[],
): GraphViewRun {
  const allowed = invocationIds && invocationIds.length > 0 ? new Set(invocationIds) : null;
  return {
    id: path.invocationId,
    label,
    toolCalls: path.steps.flatMap((s) => (s.kind === 'tool' ? [{ name: s.name, status: s.status }] : [])),
    events: events?.filter((e) =>
      allowed ? Boolean(e.invocationId && allowed.has(e.invocationId)) : !path.invocationId || e.invocationId === path.invocationId,
    ),
  };
}

/** One turn of a session as a module graph view reads it: its function calls and its events (the latest turn by default). */
export function graphViewRunFromEvents(events: readonly AdkEvent[], label?: string, invocationId?: string): GraphViewRun {
  const turn = invocationId ?? [...events].reverse().find((e) => e.invocationId)?.invocationId;
  const mine = events.filter((e) => !turn || e.invocationId === turn);
  return {
    id: turn,
    label,
    toolCalls: mine.flatMap((e) => (e.content?.parts ?? []).flatMap((p) => (p.functionCall ? [{ name: p.functionCall.name }] : []))),
    events: mine,
  };
}

const EMPTY_RUNS: NonNullable<AgentGraphOverlay['runs']> = [];

/**
 * The agent graph, or a module's whole-graph view (`build.graphView`, the harness capability graph) when it applies
 * to the app. A fixed view (Agent details) always draws core's graph.
 */
export const AgentGraph: React.FC<AgentGraphProps> = (props) => {
  const { app, envId, overlay, fixedView, events, viewRun, onClearViewRun, viewSelection, onViewSelect, viewHostDetails, hasRuns, onStartRun, onOpenTab } = props;
  const { envId: resolvedEnvId, envReady } = useResolvedGraphEnv(app, envId);
  const view = graphView();
  const applies = view?.useApplies(envReady ? app : '', resolvedEnvId) ?? false;
  const path = overlay?.path ?? null;
  const runs = overlay?.runs ?? EMPTY_RUNS;
  const activeIndex = overlay?.activeRunIndex ?? Math.max(0, runs.length - 1);
  const overlayRun = useMemo<GraphViewRun | null>(
    () => (path ? graphViewRunFromPath(path, events, runs[activeIndex]?.prompt, runs[activeIndex]?.invocationIds) : null),
    [path, events, runs, activeIndex],
  );
  if (!view || !applies || fixedView) return <CoreAgentGraph {...props} envId={resolvedEnvId} />;
  const runControls =
    runs.length > 0 ? (
      <RunPicker
        idPrefix={`${ID}-view`}
        runs={runs}
        activeIndex={activeIndex}
        prompts={runs.map((r) => r.prompt ?? '')}
        onPick={(i) => overlay?.onPickRun?.(runs[i], i)}
      />
    ) : undefined;
  return (
    <view.Component
      app={app}
      envId={resolvedEnvId}
      run={viewRun !== undefined ? viewRun : overlayRun}
      runControls={runControls}
      onClearRun={onClearViewRun}
      hasRuns={hasRuns}
      onStartRun={onStartRun}
      onOpenTab={onOpenTab}
      selection={viewSelection}
      onSelect={onViewSelect}
      hostDetails={viewHostDetails}
    />
  );
};

export const GraphTab: React.FC<GraphTabProps> = (props) => <AgentGraph {...props} />;
