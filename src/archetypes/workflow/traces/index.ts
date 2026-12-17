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

import { TRACES_GATE_CHANNELS, TRACES_WFLLM_PATH_SEPARATOR } from '../../../copy.ts';
import {
  TRACES_WORKFLOW_FAILED_NODE,
  TRACES_WORKFLOW_GATE,
  TRACES_WORKFLOW_GATE_APPROVED,
  TRACES_WORKFLOW_GATE_BY,
  TRACES_WORKFLOW_GATE_BY_VIA,
  TRACES_WORKFLOW_GATE_DENIED,
  TRACES_WORKFLOW_GATE_PART_AFTER,
  TRACES_WORKFLOW_GATE_PART_BY,
  TRACES_WORKFLOW_GATE_PART_SEPARATOR,
  TRACES_WORKFLOW_GATE_PART_VIA,
  TRACES_WORKFLOW_GATE_PART_WAITED,
  TRACES_WORKFLOW_GATE_REQUEST,
  TRACES_WORKFLOW_GATE_STATUS,
  TRACES_WORKFLOW_GATE_WAIT_MIN,
  TRACES_WORKFLOW_GATE_WAIT_UNDER_MIN,
  TRACES_WORKFLOW_GATE_WAITED,
  TRACES_WORKFLOW_GATE_WAITING,
  TRACES_WORKFLOW_NODE,
  TRACES_WORKFLOW_NODE_INPUT,
  TRACES_WORKFLOW_NODE_OUTPUT,
  TRACES_WORKFLOW_NODE_RUN,
  TRACES_WORKFLOW_NODE_TIMINGS,
  TRACES_WORKFLOW_PATH,
  TRACES_WORKFLOW_ROUTE,
  TRACES_WORKFLOW_ROUTE_FROM,
  TRACES_WORKFLOW_ROUTE_REASON,
  TRACES_WORKFLOW_ROUTE_TO,
  TRACES_WORKFLOW_OVERLAY_GATES,
  TRACES_WORKFLOW_STEP_GATE,
  TRACES_WORKFLOW_STEP_NODE_IO,
  TRACES_WORKFLOW_STEP_ROUTE,
} from '../copy.ts';
import { vizCategoricalFor } from '../../../ui/shared/dataviz/viz.ts';
import { oneLine } from '../../../features/traces/atif/analyze.ts';
import type { AtifModel, AtifStep } from '../../../platform/traces/atifModel.ts';
import {
  routeToText,
  stepExtra,
  type AtifGate,
  type AtifSpanMeta,
  type FactRow,
  type RailRow,
  type Segment,
  type StepRange,
  type TimelineMark,
  type TraceLens,
} from '../../../platform/traces/contract.ts';
import { fill, fmtDuration, ownedSteps, rangeMs, scopeRanges } from '../../../features/traces/lensKit.ts';

const matches = (span: AtifSpanMeta): boolean => span.archetype === 'workflow';

/** One run of a node: consecutive steps that carry the same `extra.node`. */
export interface NodeRun extends StepRange {
  node: string;
  /** 1 for the node's first run, 2 for its second (a loop or a retry). */
  run: number;
  /** The run ended on a failed step. */
  failed: boolean;
}

/**
 * The node runs in `ranges` (the whole run by default). Node names come from the workflow, so a
 * node that delegates to an agent or a harness is still one run here.
 */
export function nodeRuns(model: AtifModel, ranges?: readonly StepRange[]): NodeRun[] {
  const out: NodeRun[] = [];
  const seen = new Map<string, number>();
  for (const { start, end } of scopeRanges(model, ranges)) {
    let open: NodeRun | null = null;
    for (let i = start; i <= end; i++) {
      const node = stepExtra(model.steps[i]).node;
      if (open && node === open.node) {
        open.end = i;
        continue;
      }
      if (open) out.push(open);
      open = null;
      if (!node) continue;
      const run = (seen.get(node) ?? 0) + 1;
      seen.set(node, run);
      open = { node, run, start: i, end: i, failed: false };
    }
    if (open) out.push(open);
  }
  for (const r of out) r.failed = model.steps[r.end].error;
  return out;
}

/** The nodes in the order they ran, or null when no step names a node. */
function pathOf(runs: readonly NodeRun[]): string | null {
  return runs.length ? runs.map((r) => r.node).join(TRACES_WFLLM_PATH_SEPARATOR) : null;
}

const runLabel = (r: NodeRun): string => (r.run > 1 ? fill(TRACES_WORKFLOW_NODE_RUN, { node: r.node, n: r.run }) : r.node);

/** The gates on steps this lens owns, in step order. */
function gates(model: AtifModel): { step: number; gate: AtifGate }[] {
  const owned = ownedSteps(model, matches);
  const out: { step: number; gate: AtifGate }[] = [];
  model.steps.forEach((s, i) => {
    const gate = stepExtra(s).gate;
    if (gate && owned[i]) out.push({ step: i, gate });
  });
  return out;
}

const decisionOf = (g: AtifGate): string =>
  g.status === 'approved' ? TRACES_WORKFLOW_GATE_APPROVED : g.status === 'denied' ? TRACES_WORKFLOW_GATE_DENIED : TRACES_WORKFLOW_GATE_WAITING;

/** What was gated: the tool and its command, the tool named once when the command starts with it. */
const requestOf = (g: AtifGate): string => (!g.command ? g.tool : g.command.startsWith(g.tool) ? g.command : `${g.tool} ${g.command}`);

/** Where the decision was made, as people name it. */
const viaOf = (g: AtifGate): string | undefined => (g.via ? (TRACES_GATE_CHANNELS[g.via.toLowerCase()] ?? g.via) : undefined);

/** A wait in whole minutes, rounded as the harness lens rounds it. */
function waitOf(g: AtifGate): string | null {
  const ms = g.waitedMs;
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return null;
  const n = Math.round(ms / 60_000);
  return n < 1 ? TRACES_WORKFLOW_GATE_WAIT_UNDER_MIN : fill(TRACES_WORKFLOW_GATE_WAIT_MIN, { n });
}

/** The gate in one line: `Approved by u-1 via Slack after 4 min`, `Waiting for approval · issue_refund A1007 · waited 4 min`. */
export function gateLine(g: AtifGate): string {
  const wait = waitOf(g);
  if (g.status === 'waiting') {
    return [decisionOf(g), requestOf(g), wait && fill(TRACES_WORKFLOW_GATE_PART_WAITED, { wait })]
      .filter(Boolean)
      .join(TRACES_WORKFLOW_GATE_PART_SEPARATOR);
  }
  const via = viaOf(g);
  return [
    decisionOf(g),
    g.by && fill(TRACES_WORKFLOW_GATE_PART_BY, { by: g.by }),
    via && fill(TRACES_WORKFLOW_GATE_PART_VIA, { via }),
    wait && fill(TRACES_WORKFLOW_GATE_PART_AFTER, { wait }),
  ]
    .filter(Boolean)
    .join(' ');
}

/** The node's call: the tool call named after the node, else its only call. */
function nodeCall(step: AtifStep, node: string) {
  return step.calls.find((c) => c.name === node) ?? (step.calls.length === 1 ? step.calls[0] : undefined);
}

/**
 * The workflow module's Traces lens: node runs colored by node, the path a run took, node timings,
 * the failed node, route decisions and human-in-the-loop gates as read-only facts. Contributed via
 * `workflowArchetype.operate.traces` and resolved per span in `adk/traces/registry.ts`.
 */
export const workflowLens: TraceLens = {
  id: 'workflow',
  matches,
  palette: {},

  segments(model, scope) {
    const hues = vizCategoricalFor(nodeRuns(model).map((r) => r.node));
    return nodeRuns(model, scope).map((r): Segment => {
      // A node that ends on an open gate (its own, or a delegated harness's) is waiting on a person.
      const waiting = stepExtra(model.steps[r.end]).gate?.status === 'waiting';
      const status = r.failed ? 'failed' : waiting ? 'waiting' : undefined;
      return { start: r.start, end: r.end, key: r.node, label: r.node, token: hues[r.node] ?? null, ...(status ? { status } : {}) };
    });
  },

  railSections: [
    {
      id: 'node-timings',
      title: TRACES_WORKFLOW_NODE_TIMINGS,
      rows: (model) =>
        nodeRuns(model).map((r): RailRow => {
          // A node run with no measured span (same timestamp as the step before) shows no time.
          const ms = rangeMs(model, r.start, r.end);
          return { label: runLabel(r), ...(ms ? { value: fmtDuration(ms) } : {}), step: r.start, ...(r.failed ? { tone: 'bad' as const } : {}) };
        }),
    },
    {
      id: 'failed-node',
      title: TRACES_WORKFLOW_FAILED_NODE,
      rows: (model) =>
        nodeRuns(model)
          .filter((r) => r.failed)
          .map((r): RailRow => {
            const step = model.steps[r.end];
            const failedCall = step.calls.find((c) => c.error);
            const value = oneLine(failedCall?.result ?? step.message, 80);
            return { label: runLabel(r), ...(value ? { value } : {}), step: r.end, tone: 'bad' };
          }),
    },
  ],

  trajectory: { nodes: true, skipRail: ['workflow:failed-node', 'workflow:node-timings'] },

  stepRenderers: [
    {
      id: 'node-io',
      label: TRACES_WORKFLOW_STEP_NODE_IO,
      kinds: ['agent', 'tool', 'thinking', 'system'],
      matches: (step, model) => Boolean(stepExtra(step).node) && ownedSteps(model, matches)[step.i],
      blocks: (step) => {
        const node = stepExtra(step).node ?? '';
        const call = nodeCall(step, node);
        const rows: FactRow[] = [{ label: TRACES_WORKFLOW_NODE, value: node }];
        const input = call ? oneLine(call.argsText, 120) : '';
        const output = oneLine(call?.result ?? step.message, 120);
        if (input) rows.push({ label: TRACES_WORKFLOW_NODE_INPUT, value: input });
        if (output) rows.push({ label: TRACES_WORKFLOW_NODE_OUTPUT, value: output });
        return [{ kind: 'facts', title: TRACES_WORKFLOW_NODE, rows }];
      },
    },
    {
      id: 'route',
      label: TRACES_WORKFLOW_STEP_ROUTE,
      kinds: ['agent', 'tool', 'thinking', 'system'],
      matches: (step) => Boolean(stepExtra(step).route),
      blocks: (step) => {
        const route = stepExtra(step).route;
        if (!route) return [];
        const rows: FactRow[] = [
          { label: TRACES_WORKFLOW_ROUTE_FROM, value: route.from },
          { label: TRACES_WORKFLOW_ROUTE_TO, value: routeToText(route.to) },
        ];
        if (route.reason) rows.push({ label: TRACES_WORKFLOW_ROUTE_REASON, value: route.reason });
        return [{ kind: 'facts', title: TRACES_WORKFLOW_ROUTE, rows }];
      },
    },
    {
      id: 'gate',
      label: TRACES_WORKFLOW_STEP_GATE,
      kinds: ['agent', 'tool', 'thinking', 'system'],
      matches: (step, model) => Boolean(stepExtra(step).gate) && ownedSteps(model, matches)[step.i],
      blocks: (step) => {
        const gate = stepExtra(step).gate;
        if (!gate) return [];
        const rows: FactRow[] = [
          { label: TRACES_WORKFLOW_GATE_STATUS, value: decisionOf(gate) },
          { label: TRACES_WORKFLOW_GATE_REQUEST, value: requestOf(gate) },
        ];
        const via = viaOf(gate);
        if (gate.by) rows.push({ label: TRACES_WORKFLOW_GATE_BY, value: via ? fill(TRACES_WORKFLOW_GATE_BY_VIA, { by: gate.by, via }) : gate.by });
        const wait = waitOf(gate);
        if (wait) rows.push({ label: TRACES_WORKFLOW_GATE_WAITED, value: wait });
        return [{ kind: 'facts', title: TRACES_WORKFLOW_GATE, rows }];
      },
    },
  ],

  overlays: [
    {
      id: 'approval-gates',
      label: TRACES_WORKFLOW_OVERLAY_GATES,
      marks: (model, scope) =>
        gates(model)
          .filter(({ step }) => !scope || scope.some((r) => step >= r.start && step <= r.end))
          .map(({ step, gate }): TimelineMark => ({ id: `gate-${step}`, label: gateLine(gate), step, kind: 'approval-gate' })),
      gate: (model) => gates(model).at(-1)?.gate ?? null,
    },
  ],

  listColumns: [
    {
      id: 'path',
      label: TRACES_WORKFLOW_PATH,
      cell: (_run, model) => (model ? pathOf(nodeRuns(model)) : null),
    },
  ],
};
