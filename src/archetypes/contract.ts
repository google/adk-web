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
 * The archetype contract: what ACC core and each
 * agent-type module (`archetypes/<id>/`) agree on. A module implements `ArchetypeModule` and is
 * listed once in `registry.ts`; core reaches modules only through the registry.
 *
 * - Ids and node kinds are open strings: a kind no module claims renders through `generic`.
 * - Facts come from a contract, not guessing: `AgentFacts` is shaped like `agents-cli info --json`.
 * - The trace slot types stay owned by `traces/contract.ts`; this file re-exports them.
 *
 * A module imports this file, the module kit and its own folder, never another module or the
 * registry (README.md, "The module kit"; enforced by `acc/archetype-boundaries`).
 */
import type { ComponentType, ReactNode } from 'react';
import type { HubClient } from '../hub/HubClient.ts';
import type { AdkAppGraph, AdkEvent, AdkPart, AdkRunRequest, AdkSession, AdkSpan, MetricSummary, MetricsResponse } from '../platform/core/adkTypes.ts';
import type { AtifModel, AtifRaw } from '../platform/traces/atifModel.ts';
import type { RunRef, TraceIngestFormat, TraceLens } from '../platform/traces/contract.ts';

export type {
  AtifSpanMeta,
  KpiSpec as TraceKpiSpec,
  RailSection,
  RunRef,
  StepRenderer,
  TraceIngestFormat,
  TraceLens,
  TraceOverlay,
} from '../platform/traces/contract.ts';

/* Facts */

/** One node of the agent's graph as agents-cli reports it. `kind` is an open set (`harness`, `live`, ...). */
export interface AgentNodeFacts {
  /** The node's name in the ADK graph (`coding_assistant`); the root node is named after the app. */
  name: string;
  kind: string;
  /** Optional per-node blocks overriding or specializing `AgentFacts.blocks` in multi-agent or hybrid graphs. */
  blocks?: AgentFactsBlocks;
}

/**
 * What agents-cli knows about an agent (`agents-cli info --json`, proposed): its nodes, root first,
 * plus namespaced blocks a kind's facts live in. Which archetypes an agent has is derived from its
 * node kinds (`archetypesOf`), never stored.
 */
export interface AgentFacts {
  app: string;
  framework: string;
  model: string;
  /** Root node first; hybrids list each node that has its own kind. */
  nodes: AgentNodeFacts[];
  /** Deploy targets (`local`, `cloud_run`, `agent_runtime`, `gke`, `substrate`, ...). */
  targets: string[];
  /** Repo files agents-cli found (`AGENTS.md`, `policy.yaml`, ...). */
  files: string[];
  /** Telemetry sinks (`cloud_trace`, `bigquery`, `otlp`, ...). */
  telemetry: string[];
  labels: Record<string, string>;
  /** Namespaced facts, keyed by the kind that owns them. */
  blocks: AgentFactsBlocks;
}

export interface AgentFactsBlocks {
  [kind: string]: unknown;
}

/** The distinct node kinds, root first: `['workflow', 'harness', 'llm-agent']` for a hybrid. */
export function archetypesOf(facts: Pick<AgentFacts, 'nodes'>): string[] {
  return [...new Set(facts.nodes.map((n) => n.kind))];
}

/* Slots */

/**
 * How a module claims a node: `false` or `0` is no claim, `true` claims at specificity 1, and a
 * number claims at that specificity. On a hybrid the most specific claim wins; registry order
 * breaks ties.
 */
export type ArchetypeClaim = boolean | number;

/** A node as the graph canvas draws it: the facts node plus the ADK graph's own node type. */
export interface ArchetypeGraphNode {
  name: string;
  /** Its facts kind, else the ADK graph's node type, else `agent`: an open set. */
  kind: string;
  /** The ADK graph's node type (`start`, `join`, `function`, `agent`), when the graph has one. */
  type?: string;
  /** The nodes with an edge into it, in a graph of nodes and edges. */
  predecessors?: readonly string[];
}

/**
 * How core draws a claimed node: its box and words. Core owns the anatomy (glyph, title, badge,
 * step numbers, one line under the title); a module picks the shape and fills it in.
 */
export interface GraphNodeView {
  /** `card` (an agent, the default), `step` (a compact node in a flow), `marker` (a pill that starts the flow). */
  shape?: 'card' | 'step' | 'marker';
  /** Material Symbols name of the lead glyph; core's agent glyph when absent. */
  icon?: string;
  /** The title; the node's name when absent. */
  title?: string;
  /** The line under the title: a card's description when absent; a marker's tag. */
  subtitle?: string;
  /** Draw the title in the code face (a function's name). */
  code?: boolean;
}

/** Describes how core draws a claimed node; null for core's default card. */
type NodeRenderer = (node: ArchetypeGraphNode) => GraphNodeView | null;

/** What a node details section gets. */
export interface NodeDetailsProps {
  app: string;
  node: ArchetypeGraphNode;
  /** The node's badge (`build.badge`), null for none. */
  badge: string | null;
  /** Opens a Playground canvas tab by id (a module's own `build.canvasTabs`). */
  onOpenTab?: (tab: string) => void;
}

/**
 * A section of the graph's node details panel. Core draws an agent's own details first (on a
 * `card`); on a `step` or `marker`, the module's sections are the whole panel.
 */
export interface DetailSection {
  id: string;
  /** The nodes it applies to; all of the module's nodes when absent. */
  matches?(node: ArchetypeGraphNode): boolean;
  Component: ComponentType<NodeDetailsProps>;
}

/** The turn the Graph tab has lit, as a graph view reads it: the tools it called in order, and its events. */
export interface GraphViewRun {
  id?: string;
  /** A short name for the run (its trace id or prompt), for the view's "Showing run" line. */
  label?: string;
  toolCalls: readonly { name: string; status?: 'success' | 'error' }[];
  /** The turn's events, so a module can read its own records and state writes. */
  events?: readonly AdkEvent[];
}

/** What a module's whole-graph view gets. */
export interface GraphViewProps {
  app: string;
  /** Deployed environment id when inspecting a deployed runtime; omitted for local. */
  envId?: string;
  /** The lit turn, null when none is selected. */
  run: GraphViewRun | null;
  /** The host's run picker, when it has one in a toolbar (the Playground's Graph tab). */
  runControls?: ReactNode;
  /** Clears the lit run (the Inspector's Debug a run); absent when the host owns run selection elsewhere. */
  onClearRun?: () => void;
  /** False when the agent has no runs yet, so the view can invite a first one. */
  hasRuns?: boolean;
  /** Starts a first run (opens the Playground). */
  onStartRun?: () => void;
  /** Opens a panel tab by id (the Inspector's Capabilities tab). */
  onOpenTab?: (tab: string) => void;
  /**
   * The selected item, when the host draws details itself (the Inspector's right-hand panel) or syncs selection with
   * another surface (the Playground thread). Absent: the view keeps its own selection and shows its own details.
   */
  selection?: string | null;
  onSelect?: (id: string | null) => void;
  /**
   * True when the host renders Details itself (Inspector). Defaults to `onSelect !== undefined`; pass `false` to sync
   * selection while keeping the view's floating Details panel (Playground).
   */
  hostDetails?: boolean;
}

/** What a module's graph details get: the selected item (null for the agent itself) and the lit run. */
export interface GraphViewDetailsProps {
  app: string;
  envId?: string;
  selection: string | null;
  run: GraphViewRun | null;
  onSelect: (id: string | null) => void;
}

/**
 * A module's replacement for the Graph tab's stage and its node details (the harness's capability graph).
 * `useApplies` says whether it draws `app`; it may answer late (a probe), and core keeps its own graph until then.
 */
export interface GraphViewSpec {
  id: string;
  useApplies: (app: string, envId?: string) => boolean;
  Component: ComponentType<GraphViewProps>;
  Details: ComponentType<GraphViewDetailsProps>;
}

/**
 * A Playground canvas tab (Workspace, Capabilities, Composition): it opens from its row in the side panel.
 * @deprecated Use `InspectorView` (`inspector.views`) or `RunView` (`operate.runViews`); removed.
 */
export interface CanvasTab {
  id: string;
  label: string;
  /** Material Symbols name. */
  icon: string;
  /** The panel row's status line until the session says more. */
  summary?: string;
  /** Live status line hook for the panel row when computed from module state. */
  useSummary?: (app: string, sessionId?: string | null, userId?: string | null, eventCount?: number, envId?: string) => string | undefined;
  /** Which agents of this archetype show this tab's entry row; all when absent. */
  matches?: (app: string, envId?: string) => boolean;
  Component: ComponentType<{ app: string; sessionId?: string | null; userId?: string | null; events?: AdkEvent[]; envId?: string }>;
}

/**
 * What a panel section gets.
 * @deprecated Use `OverviewSectionProps` (`overview.sections`) or `InspectorNodeSectionProps` (`inspector.nodeSections`); removed.
 */
export interface PanelSectionProps {
  app: string;
  /** The section's DOM id: the body's own ids start with it. */
  id: string;
  /** The agent's nodes that resolved to this module (every node, under the debug menu's override). */
  nodes: readonly AgentNodeFacts[];
  /** The active Playground session, when one exists. */
  session?: AdkSession | null;
  /** The active Playground user id, when known. */
  userId?: string;
  /** The active session state, when known. */
  state?: Record<string, unknown>;
  /** Deployed environment id when talking to a deployed runtime; omitted for local. */
  envId?: string;
  /** False while a deployed target's reachability probe is pending or failed so modules don't probe unreachable envs. */
  probeEnabled?: boolean;
}

/** Hover card details shown when the pointer rests on or keyboard focus lands on a panel section header. */
interface PanelSectionHeaderHover {
  title: string;
  subtitle?: string;
  body: string;
  marker?: `data-${string}`;
}

/** Optional header metadata and hover explanation returned by a panel section's `useHeader` hook. */
export interface PanelSectionHeaderInfo {
  /** Short muted status or count at the end of the section header line. */
  meta?: ReactNode;
  /** Hover card opened from the section header. */
  hover?: PanelSectionHeaderHover;
  /** Whether the section header folds a body. Defaults to true. */
  collapsible?: boolean;
  /** When false, omits the body component so an empty section renders as its header row alone. Defaults to true. */
  hasBody?: boolean;
}

export type PanelSectionHeaderProps = Pick<PanelSectionProps, 'app' | 'envId' | 'probeEnabled'>;

/**
 * A section of the Playground's side panel; core draws its title, the module its body.
 * @deprecated Use `OverviewSection` (`overview.sections`) or `InspectorNodeSection` (`inspector.nodeSections`); removed.
 */
export interface PanelSection {
  id: string;
  label: string;
  /** Optional hook supplying section header metadata and hover explanation. */
  useHeader?: (props: PanelSectionHeaderProps) => PanelSectionHeaderInfo | undefined;
  Component: ComponentType<PanelSectionProps>;
}

/** Props passed to an `inspector.views` tab component on the Inspector page. */
export interface InspectorViewProps {
  app: string;
  /** The view's DOM id prefix (`adk-inspector-view-<id>`). */
  id?: string;
  /** The graph node selected on the Inspector canvas, when one is selected. */
  node?: ArchetypeGraphNode | null;
  /** The agent's nodes that resolved to this module. */
  nodes?: readonly AgentNodeFacts[];
  /** Optional item id to focus when deep-linked from a node section (e.g. a capability id). */
  focusItemId?: string | null;
}

/** A read-only tab in the Inspector page's right panel (Capabilities, Composition, ...). */
export interface InspectorView {
  id: string;
  label: string;
  /** Material Symbols name. */
  icon?: string;
  /** Static summary line for entry rows or headers. */
  summary?: string;
  /** Live summary hook when computed from module state. */
  useSummary?: (app: string) => string | undefined;
  /** Which agents of this archetype show this view; all when absent. */
  matches?: (app: string) => boolean;
  Component: ComponentType<InspectorViewProps>;
}

/** Props passed to an `inspector.nodeSections` section when a graph node is selected in Inspector. */
export interface InspectorNodeSectionProps {
  app: string;
  node: ArchetypeGraphNode;
  /** The section's DOM id prefix. */
  id?: string;
  /** The node's badge (`build.badge`), null for none. */
  badge?: string | null;
  /** Opens an `inspector.views` tab by id, optionally focusing a specific item. */
  onOpenView?: (viewId: string, focusItemId?: string) => void;
}

/** A read-only section in the Inspector page's node details panel for a selected node. */
export interface InspectorNodeSection {
  id: string;
  label?: string;
  /** Which nodes of the module this section applies to; all of the module's nodes when absent. */
  matches?(node: ArchetypeGraphNode): boolean;
  Component: ComponentType<InspectorNodeSectionProps>;
}

/** Props passed to an `operate.runViews` section on the Traces run page. */
export interface RunViewProps {
  /** The section's DOM id prefix (`adk-trace-run-<id>`). */
  id: string;
  app: string;
  run?: RunRef;
  model?: AtifModel;
}

/** A read-only section or view a module adds to the Traces run page (Workspace files, artifacts, ...). */
export interface RunView {
  id: string;
  label: string;
  /** Material Symbols name. */
  icon?: string;
  /** Which runs of this archetype show this section; all when absent. */
  matches?: (app: string, model?: AtifModel, run?: RunRef) => boolean;
  Component: ComponentType<RunViewProps>;
}

/** Props passed to an `overview.sections` section on the Agent Overview page. */
export interface OverviewSectionProps {
  app: string;
  /** The section's DOM id (`adk-agent-overview-<id>`). */
  id: string;
  /** The agent's nodes that resolved to this module. */
  nodes: readonly AgentNodeFacts[];
}

/** A section a module adds to the Agent Overview page (Harness summary, ...); core draws its title, the module its body. */
export interface OverviewSection {
  id: string;
  label: string;
  /** Which agents of this archetype show this section; all when absent. */
  matches?: (app: string) => boolean;
  Component: ComponentType<OverviewSectionProps>;
}

/* Playground thread */

/** A tool call as the Playground thread holds it. */
export interface ThreadToolCall {
  name: string;
  args: Record<string, unknown>;
  response?: unknown;
  running: boolean;
  callId?: string;
}

/** Code the model ran (ADK built-in code execution). */
interface ThreadCodeRun {
  code: string;
  /** The language ADK names (`PYTHON`). */
  language?: string;
  output?: string;
  /** ADK's outcome (`OUTCOME_OK`, ...); unset until the result arrives. */
  outcome?: string;
  settled: boolean;
}

/** The marker line core draws over an action: glyph, sentence, what it acted on, and how it went. */
interface ThreadActionMarker {
  /** Material Symbols name. */
  glyph: string;
  text: string;
  subject?: string;
  /** The subject is code (a command, a path). */
  code?: boolean;
  /** `running`, `failed` and `timed_out` change the marker's glyph and ink; any other status reads as done. */
  status: string;
}

interface ThreadActionRenderProps {
  /** The DOM id the rendering's own ids start with. */
  id: string;
  /** The Event tab's copy: no actions, and a card reads as a record. */
  readOnly?: boolean;
  /** Answers the call with the parts of a new message (an approval's decision); unset when it can't be answered. */
  onRespond?: (parts: AdkPart[]) => void;
}

/** How a module draws one action: core draws the marker row, the module what's under it (or the whole card). */
export interface ThreadAction {
  marker: ThreadActionMarker;
  /** A card the user acts on (an approval), drawn whole instead of a marker over details. */
  card?: boolean;
  render(props: ThreadActionRenderProps): ReactNode;
}

/**
 * Actions a module draws in the Playground thread and Event tab. Tool calls are recognized by name, in any agent's
 * thread, so a tool behaves the same wherever it runs; the first registered module that knows the tool draws it.
 */
export interface ThreadActions {
  /** The action for a tool call this module knows; null leaves it to core's tool marker. */
  tool(call: ThreadToolCall): ThreadAction | null;
  /** Code the model ran. */
  code?(run: ThreadCodeRun): ThreadAction;
  /** Every action one event carries, for the Event tab, each keyed stably within the event. */
  inEvent?(events: AdkEvent[], event: AdkEvent, running: boolean): { key: string; action: ThreadAction }[];
  /** A response that leaves its call waiting on the user (a confirmation), not failed. */
  waitsOnUser?(response: unknown): boolean;
}

/** A session a module serves itself, with no backend: a sample that shows every rendering it draws. */
export interface SampleSession {
  id: string;
  /** Its title in the session lists. */
  title: string;
  /** Whether `app`'s session list includes it. */
  listedFor(app: string): boolean;
  /** Opens when `app`'s Playground starts with no session. */
  opensFor?(app: string): boolean;
  /** One of its events. */
  ownsEvent(eventId: string | undefined): boolean;
  session(app: string, userId: string): AdkSession;
  /** The session as lists show it, without events. */
  summary(app: string, userId: string): AdkSession;
  run(body: AdkRunRequest, onEvent: (event: AdkEvent) => void, signal?: AbortSignal): Promise<void>;
  /** The model call behind one of its events (the Event tab's Request and Response). */
  eventTrace(app: string, eventId: string): Record<string, unknown>;
  /** Deleted from the list: its state resets. */
  remove(): void;
  /** Drawn above a thread that shows it, so it never passes for a real run. */
  Banner?: ComponentType;
}

/** An alternate local runtime server a module routes Playground session, graph and trace calls to. */
export interface PlaygroundBackend {
  ownsApp(app: string): boolean;
  listSessions(client: HubClient, app: string, userId: string): Promise<AdkSession[]>;
  getSession(client: HubClient, app: string, userId: string, sessionId: string): Promise<AdkSession>;
  createSession(client: HubClient, app: string, userId: string): Promise<AdkSession>;
  deleteSession(client: HubClient, app: string, userId: string, sessionId: string): Promise<void>;
  buildGraph(client: HubClient, app: string): Promise<AdkAppGraph>;
  listArtifacts(client: HubClient, app: string, userId: string, sessionId: string): Promise<string[]>;
  getSessionTrace(client: HubClient, app: string, sessionId: string): Promise<AdkSpan[]>;
  getEventTrace(client: HubClient, app: string, eventId: string): Promise<Record<string, unknown>>;
  runSse(client: HubClient, body: AdkRunRequest, handlers: { onEvent: (event: AdkEvent) => void; signal?: AbortSignal }): Promise<void>;
}

/** A structured runtime record an event carries alongside its parts (`Paused`, `Compacted`, `ChildSpawned`, ...). */
export interface PlaygroundEventRecord {
  type: string;
  callId?: string;
  resolved?: 'approve' | 'deny';
  prefixMovedBy?: string[];
  compactor?: string;
  beforeTokens?: number;
  afterTokens?: number;
  savedRatio?: number;
  role?: string;
  task?: string;
  childSessionId?: string;
  summary?: string;
  status?: string;
  tokens?: number;
  durationMs?: number;
  tool?: string;
  kind?: string;
  args?: Record<string, unknown>;
  payload?: unknown;
  at?: string;
  model?: string;
  promptTokens?: number;
  cachedTokens?: number;
  outputTokens?: number;
  cacheHitRatio?: number;
  prefixHash?: string;
  [key: string]: unknown;
}

/** Reference to a parent session extracted from a spawned subagent session's state. */
export interface ParentSessionRef {
  sessionId: string;
  key?: string;
}

export interface PlaygroundRecordsSlot {
  parseRecords(event: AdkEvent): PlaygroundEventRecord[];
  /** Subscribes to client-side record updates (e.g. a resolved approval pause) so turns recompute. */
  useRevision?: () => unknown;
  /**
   * When an event is a structured runtime record superseding a plain user event (or the optimistic local user event),
   * returns `{ replaces?: string }` naming the stored user event id it replaces; null otherwise.
   */
  replacesUserEvent?: (event: AdkEvent) => { replaces?: string } | null;
  /**
   * True for synthetic user-authored events injected by a non-human origin (e.g. a background subagent wake-up)
   * that must not draw a prompt bubble or name the session.
   */
  isSyntheticUserEvent?: (event: AdkEvent) => boolean;
  /**
   * True for a textless user-authored continuation event (e.g. an approval `Answer`) whose invocation
   * should stitch into the preceding user turn rather than opening a separate thread turn.
   */
  isContinuationEvent?: (event: AdkEvent) => boolean;
  /**
   * Call IDs referenced by a continuation event (e.g. `Answer.call_id`) so causal turn stitching can
   * attach the continuation directly to the invocation that emitted the paused call.
   */
  continuationCallIds?: (event: AdkEvent) => readonly string[];
  /** Extracts a parent session reference when a session state represents a spawned child session; null otherwise. */
  parentSessionFromState?: (state: Readonly<Record<string, unknown>> | undefined) => ParentSessionRef | null;
  canResolvePause?: (app: string, envId?: string) => boolean;
  markPauseResolved?: (callId: string, decision: 'approve' | 'deny') => void;
  clearPauseResolved?: (callId: string) => void;
  resolvePause?: (
    client: HubClient,
    app: string,
    sessionId: string,
    callId: string,
    decision: 'approve' | 'deny',
    userId: string,
    envId?: string,
    options?: {
      onEvent?: (event: AdkEvent) => void;
      signal?: AbortSignal;
      streaming?: boolean;
    },
  ) => Promise<void>;
  eventSummary?: (event: AdkEvent) => string | undefined;
  eventGlyph?: (event: AdkEvent) => string | undefined;
  isCard?: (record: PlaygroundEventRecord) => boolean;
  /** True for runtime-internal state keys hidden from Playground State, Event state deltas, and thread summaries. */
  isInternalStateKey?: (key: string) => boolean;
  RecordView: ComponentType<{
    id: string;
    eventId: string;
    record: PlaygroundEventRecord;
    onInspect: (id: string) => void;
    /** Resolves an approval/input pause. Rejects with a user-facing message; the view must catch and show it. */
    onResolvePause?: (callId: string, decision: 'approve' | 'deny') => void | Promise<void>;
  }>;
}

/** Props passed to a module's custom Playground turn view (the harness's quiet progressive-disclosure turn). */
export interface PlaygroundTurnViewProps {
  app: string;
  envId?: string;
  invocationId: string;
  turnKey: string;
  /** The turn's events in chronological order (settled + active partial). */
  events: readonly AdkEvent[];
  /** All session events, for cross-invocation lookups (e.g. confirmation answers). */
  sessionEvents: readonly AdkEvent[];
  /** True while this turn is actively streaming/running. */
  running: boolean;
  /** Root agent name: replies from another agent say who answered. */
  rootAgent?: string;
  /** Turn duration from trace (ms), when available. */
  runMs?: number;
  selectedEventId: string | null;
  onInspect: (eventId: string) => void;
  onOpenMessage: (eventId: string, view: 'event' | 'request' | 'response') => void;
  onRespond?: (parts: AdkPart[]) => void;
  /** Resolves an approval/input pause. Rejects with a user-facing message; the view must catch and show it. */
  onResolvePause?: (callId: string, decision: 'approve' | 'deny') => void | Promise<void>;
  /** Shared action bar (Copy, View graph, View trace, Inspect) built by core Thread. */
  actionBar?: ReactNode;
  /** Capability currently highlighted across Graph and Thread. */
  highlightedCapability?: string | null;
  /** Invoked when the user clicks a capability owner chip (id) or clears the highlight (null). */
  onSelectCapability?: (capabilityId: string | null) => void;
  /** Active session's state map, when available (e.g. `harness.child.*` subagent state). */
  sessionState?: Readonly<Record<string, unknown>>;
  /** Jumps directly to another session of the same app (e.g. a spawned subagent session). */
  onOpenSession?: (sessionId: string) => void;
}

/** Props passed to a module's optional Playground thread header (e.g. active capability highlight or parent breadcrumb bar). */
export interface PlaygroundThreadHeaderProps {
  app: string;
  envId?: string;
  highlightedCapability: string | null;
  onClearCapability?: () => void;
  /** Active session's state map (e.g. `harness.parent` when viewing a spawned subagent session). */
  sessionState?: Readonly<Record<string, unknown>>;
  /** Top-level session titles by id, so a child session breadcrumb can name its parent. */
  sessionTitles?: ReadonlyMap<string, string>;
  /** Jumps directly to another session of the same app (e.g. back to the parent session). */
  onOpenSession?: (sessionId: string) => void;
}

/**
 * A module's optional renderer for an agent turn's body (between the user prompt bubble and the next turn).
 * `useApplies` decides per app; returning false leaves core `Thread` untouched.
 */
export interface PlaygroundTurnViewSpec {
  id: string;
  useApplies: (app: string | undefined, envId?: string, probeEnabled?: boolean, events?: readonly AdkEvent[]) => boolean;
  Component: ComponentType<PlaygroundTurnViewProps>;
  /** Optional quiet header rendered above the scrollable thread when the turn view applies. */
  Header?: ComponentType<PlaygroundThreadHeaderProps>;
}

interface MonitoringSection {
  id: string;
  matches?: (app: string) => boolean;
  Component: ComponentType<{ id: string; app: string }>;
}

/** A field the Deploy dialog shows for agents with this archetype (what the deploy also ships). */
interface DeployField {
  /** Also its DOM id, under the dialog's (`adk-deploy-<id>`). */
  id: string;
  label: string;
  summary?: string;
}

/** Monitoring scorecards a module adds (token economics), from the deployment's metrics. */
export interface MonitoringKpi {
  id: string;
  label: string;
  summaries(app: string, metrics: MetricsResponse, isFixture: boolean): MetricSummary[];
}

/** A quick filter Logs offers beside its search (the policy audit): a query it toggles. */
export interface LogFilter {
  /** Also its DOM id, under the page's (`adk-logs-<id>-filter`). */
  id: string;
  label: string;
  /** Material Symbols name. */
  icon: string;
  query(app: string): string;
}

/** A page a module adds to an agent's nav (Policy, Capabilities, Instances). */
export interface PageSpec {
  id: string;
  group: 'build' | 'evaluate' | 'ship' | 'operate';
  label: string;
  description: string;
  /** Material Symbols name. */
  icon: string;
  /** The route below the agent's base path (`policy`). */
  path: string;
  /** Runs or inspects the local agent folder, so cloud-only agents gate it off. */
  localOnly?: boolean;
  /** Which agents of this archetype show this page in the nav; all when absent. */
  matches?: (app: string) => boolean;
  /** `matches` reads the runtime probe, so the page's guard waits for the probe's answer. */
  probe?: boolean;
  Component: ComponentType;
}

/** Turns a driver's raw capture (the file's text) into ATIF. */
type IngestAdapter = (raw: string) => AtifRaw;

/** A sample run a module ships in its `fixtures/`, until a real trace source lists runs. */
export interface TraceFixture {
  /** File name, unique across modules and core's `traces/fixtures/`. */
  file: string;
  /** `atif`, or the `ingest` format that turns it into ATIF. */
  format: TraceIngestFormat;
}

/** A module's sample runs, by fleet agent, and how to read one's text. */
export interface TraceFixtureSet {
  runs: Readonly<Record<string, readonly TraceFixture[]>>;
  /** The file's text; null when the module has no file of that name. */
  load(file: string): Promise<string | null>;
}

/** A built-in module's row on the Extensions page. */
interface ModuleCatalogEntry {
  title: string;
  version: string;
  /** The sample agent whose Playground "Open" shows; else the first agent whose root it is. */
  sampleApp?: string;
}

/** Optional runtime probe lifecycle for modules that detect capabilities dynamically per `(app, env)`. */
export interface ArchetypeProbe {
  /** Starts the runtime probe for `(app, env)` (idempotent per page). */
  detect(client: HubClient, app: string, env?: string): Promise<unknown>;
  /** Subscribes a listener invoked when any probe answer or state changes; returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
  /** Monotonic revision counter bumped whenever a probe answer lands. */
  getRevision(): number;
  /** True once the probe has answered for `(app, env)`. */
  isAnswered(app: string, env?: string): boolean;
  /** Tells the probe whether `app` has a local repo; deployed-only agents skip local probing. */
  setLocalAvailable?(app: string, available: boolean): void;
  /** Test seam: clears cached probe answers and local availability flags. */
  reset?(): void;
}

/**
 * One agent type: what it claims, and what it adds to Build, Evaluate, Ship and Operate.
 */
export interface ArchetypeModule {
  /** Open set: `llm-agent`, `workflow`, `harness`, `generic`, a future `live`. */
  id: string;
  /** From the module's own `copy.ts`. */
  label: string;
  /** Material Symbols name, where surfaces list modules (the Playground's debug override, the Extensions page). */
  icon?: string;
  /** How the Extensions page lists it among the built-ins: its name (module copy), version, and the agent "Open" shows. */
  catalog?: ModuleCatalogEntry;
  /** Optional runtime capability probe lifecycle (`registry.ts` coordinates all registered probes). */
  probe?: ArchetypeProbe;
  /** Claims a node from agents-cli facts (no guessing). Hybrids resolve per node. */
  claims(node: AgentNodeFacts, env?: string): ArchetypeClaim;
  build?: {
    /** How core draws a node this module resolves to (`registry.ts` → `forNode`). */
    nodeRenderer?: NodeRenderer;
    /** The badge on a claimed node (`Harness`, `Start`); null for none. */
    badge?: (node: ArchetypeGraphNode) => string | null;
    nodeDetails?: DetailSection[];
    /** Replaces the Graph tab's stage for apps it applies to (the harness's capability views). */
    graphView?: GraphViewSpec;
    /** @deprecated Use `inspector.views` or `operate.runViews`; removed. */
    canvasTabs?: CanvasTab[];
    /** @deprecated Use `overview.sections` or `inspector.nodeSections`; removed. */
    panelSections?: PanelSection[];
    /** Pages in the Build group of the agent's nav, routed under the ADK's base path. */
    pages?: PageSpec[];
  };
  /** Read-only Inspector contributions: right-panel view tabs and per-node detail sections. */
  inspector?: {
    views?: InspectorView[];
    nodeSections?: InspectorNodeSection[];
  };
  /** The Playground thread and runtime hooks: actions, structured event records, sample sessions, and session backend. */
  playground?: {
    actions?: ThreadActions;
    samples?: SampleSession[];
    backend?: PlaygroundBackend;
    records?: PlaygroundRecordsSlot;
    turnView?: PlaygroundTurnViewSpec;
    headerBadge?: (app: string) => string | undefined;
    starterPrompts?: (app: string) => string[] | undefined;
    canCompactSession?: (app: string, envId?: string) => boolean;
    compactSession?: (client: HubClient, app: string, sessionId: string, userId: string, envId?: string) => Promise<unknown>;
    /**
     * A control in the chat box's trailing row, before the microphone (the harness's Permissions button). It renders
     * nothing for an app it has nothing to say about, so it decides for itself when to show.
     */
    composerAccessory?: ComponentType<{ app: string; envId?: string; probeEnabled?: boolean }>;
  };
  ship?: { deployFields?: DeployField[] };
  operate?: {
    /** Today's Traces contract, unchanged: Traces draws what the lens implements. */
    traces?: TraceLens;
    /** Sample runs for the Traces list. */
    traceFixtures?: TraceFixtureSet;
    /** Read-only sections or views on the Traces run page. */
    runViews?: RunView[];
    kpis?: MonitoringKpi[];
    monitoringSections?: MonitoringSection[];
    logFilters?: LogFilter[];
    /** Pages in the agent's nav, routed under the ADK's base path. */
    pages?: PageSpec[];
  };
  /** Agent Overview contributions: sections rendered on the agent's Overview page. */
  overview?: {
    sections?: OverviewSection[];
  };
  /** Driver captures to ATIF, by format. */
  ingest?: Readonly<Partial<Record<TraceIngestFormat, IngestAdapter>>>;
}
