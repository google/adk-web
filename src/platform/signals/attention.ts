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
 * Canonical typed `signals/v1` attention classifier and fix-route parser.
 *
 * Classifies and ranks attention signals strictly from structured wire fields (`kind`, `severity`, `evidence.metric`,
 * `evidence.value`, `state`, `admitted_to_attention`) with zero prose or English regex matching over `title`, `reason`,
 * or `AgentRow.attention`.
 */
import type { SignalRecord, SignalSeverity } from '../../hub/index.ts';

export type AttentionSignalClass =
  | 'deploy-failed'
  | 'deploy-missing'
  | 'error-rate'
  | 'latency'
  | 'eval-regression'
  | 'eval-below-gate'
  | 'eval-inconclusive'
  | 'other';

export type AttentionSignalGroup = 'deploy' | 'error' | 'eval' | 'latency' | 'other';

export interface ParsedSignalFixRoute {
  kind: 'agent' | 'fleet';
  agent: string;
  /** Raw page segment on an agent route (for example `'monitoring'`, `'eval-runs'`, `'deployments'`), or `null`. */
  segment: string | null;
  target?: string;
  fleet?: string;
  params: Record<string, string>;
}

const LATENCY_METRICS: ReadonlySet<string> = new Set(['latency_p95', 'turn_latency_p95']);
const ERROR_RATE_METRICS: ReadonlySet<string> = new Set(['error_rate', 'turn_error_rate']);

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** Parses `signal.links.fix_route` safely across agent pages (`/agents/<agent>/<page>?...`) and fleet groups (`/groups/<target>/<fleet>`). */
export function parseSignalFixRoute(signal: Pick<SignalRecord, 'agent' | 'links'>): ParsedSignalFixRoute {
  const raw = (signal.links.fix_route ?? '').replace(/^#/, '');
  const [path, query = ''] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  const params = Object.fromEntries(new URLSearchParams(query));
  if (parts[0] === 'groups' && parts[1] && parts[2]) {
    return {
      kind: 'fleet',
      agent: signal.agent,
      segment: null,
      target: safeDecode(parts[1]),
      fleet: safeDecode(parts[2]),
      params,
    };
  }
  const agent = parts[0] === 'agents' && parts[1] ? safeDecode(parts[1]) : signal.agent;
  const segment = parts[0] === 'agents' ? (parts[2] ?? null) : (parts[0] ?? null);
  return { kind: 'agent', agent, segment, params };
}

/** Classifies a `signals/v1` record strictly from `kind` and canonical `evidence.metric` (missing/unknown -> `'other'`). */
export function classifyAttentionSignal(signal: Pick<SignalRecord, 'kind' | 'evidence'>): AttentionSignalClass {
  if (signal.kind === 'deploy.failed') return 'deploy-failed';
  if (signal.kind === 'deploy.missing') return 'deploy-missing';
  if (signal.kind === 'eval.regression') return 'eval-regression';
  if (signal.kind === 'eval.below_gate') return 'eval-below-gate';
  if (signal.kind === 'eval.inconclusive') return 'eval-inconclusive';
  if (signal.kind === 'cloud-monitoring.alert') {
    const metric = signal.evidence?.metric;
    if (metric && LATENCY_METRICS.has(metric)) return 'latency';
    if (metric && ERROR_RATE_METRICS.has(metric)) return 'error-rate';
    return 'other';
  }
  return 'other';
}

export const isErrorRateSignal = (signal: Pick<SignalRecord, 'kind' | 'evidence'>): boolean =>
  classifyAttentionSignal(signal) === 'error-rate';

export const isLatencySignal = (signal: Pick<SignalRecord, 'kind' | 'evidence'>): boolean =>
  classifyAttentionSignal(signal) === 'latency';

export function attentionGroupOfSignal(signal: Pick<SignalRecord, 'kind' | 'evidence'>): AttentionSignalGroup {
  switch (classifyAttentionSignal(signal)) {
    case 'deploy-failed':
    case 'deploy-missing':
      return 'deploy';
    case 'error-rate':
      return 'error';
    case 'eval-regression':
    case 'eval-below-gate':
    case 'eval-inconclusive':
      return 'eval';
    case 'latency':
      return 'latency';
    default:
      return 'other';
  }
}

/** Number of agent-errored trials when the hub's eval producer reported an all-trial agent crash, else null. */
export function evalAllErroredTrialsOf(signal: Pick<SignalRecord, 'evidence'>): number | null {
  if (signal.evidence?.metric !== 'agent_errors') return null;
  const value = signal.evidence.value;
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

export const ATTENTION_GROUP_ORDER: readonly AttentionSignalGroup[] = ['deploy', 'error', 'eval', 'latency', 'other'];

export const SIGNAL_SEVERITY_RANK: Readonly<Record<SignalSeverity, number>> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
};

const GROUP_RANK: Readonly<Record<AttentionSignalGroup, number>> = {
  deploy: 0,
  error: 1,
  eval: 2,
  latency: 3,
  other: 4,
};

/**
 * Highest-priority open `admitted_to_attention` signal (excluding `approvals.*`), optionally narrowed to one agent.
 * Ranks by attention group (deploy -> error -> eval -> latency -> other), then severity, then recency.
 */
export function leadAttentionSignal(signals: readonly SignalRecord[], agent?: string): SignalRecord | null {
  let best: SignalRecord | null = null;
  for (const s of signals) {
    if (s.state !== 'open' || !s.admitted_to_attention || s.kind.startsWith('approvals.')) continue;
    if (agent !== undefined && s.agent !== agent) continue;
    if (!best) {
      best = s;
      continue;
    }
    const cmp =
      GROUP_RANK[attentionGroupOfSignal(s)] - GROUP_RANK[attentionGroupOfSignal(best)] ||
      SIGNAL_SEVERITY_RANK[s.severity] - SIGNAL_SEVERITY_RANK[best.severity] ||
      best.last_seen.localeCompare(s.last_seen) ||
      s.id.localeCompare(best.id);
    if (cmp < 0) best = s;
  }
  return best;
}
