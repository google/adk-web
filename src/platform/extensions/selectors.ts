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
 * Pure, DOM-free selectors for declarative extension contract fields
 * and extension-agnostic routing/eval helpers.
 */
import { CORE_TARGETS, type AgentActionSpec, type AgentRow, type EvalRunScoringMode } from '../../hub/index.ts';
import { ROUTES } from '../../routes.ts';

/** Core deployment targets that core UI checks directly (`agents-list/v1` `target`). */
export const CORE_AGENT_TARGETS: ReadonlySet<string> = CORE_TARGETS;

/** Core eval engines runnable locally from ACC without an external extension runner. */
export const CORE_LOCAL_EVAL_ENGINES: ReadonlySet<string> = new Set([
  'agents-cli',
  'adk',
]);

/** Control agent identifiers (no-op / reference oracle) when `is_control` is absent on legacy records. */
const CONTROL_AGENT_NAMES: ReadonlySet<string> = new Set(['nop', 'oracle']);

/** Resolved presentation mode for an extension action (`agent-actions/v1` `presentation`). */
export type ResolvedActionPresentation =
  | { kind: 'dialog' }
  | { kind: 'route'; route: string; paramMap: Readonly<Record<string, string>> };

/** Named ACC routes an extension action's `presentation.route` may target. */
const EXTENSION_NAMED_ROUTES: Readonly<Record<string, string>> = {
  'new-agent': ROUTES.DEV_TOOLS_ADK_NEW_AGENT,
};

/**
 * Resolves how ACC presents an extension action before running it:
 * defaults to `{ kind: 'dialog' }` when `presentation` is absent.
 */
export function resolveActionPresentation(
  action: Pick<AgentActionSpec, 'presentation'> | null | undefined,
): ResolvedActionPresentation {
  if (action?.presentation?.kind === 'route') {
    return {
      kind: 'route',
      route: action.presentation.route,
      paramMap: action.presentation.param_map ?? {},
    };
  }
  return { kind: 'dialog' };
}

/** Resolves a named extension presentation route (e.g. `'new-agent'`) to its ACC route path, or null if unknown. */
export function resolveExtensionRoute(route: string): string | null {
  return EXTENSION_NAMED_ROUTES[route] ?? null;
}

/**
 * Reads a declarative CLI command template from `row.cli_hints[key]` and interpolates
 * `{name}` placeholders from `vars`. Returns null when the hint is absent or empty.
 */
export function cliHintFor(
  row: Pick<AgentRow, 'cli_hints'> | null | undefined,
  key: string,
  vars?: Readonly<Record<string, string>>,
): string | null {
  const template = row?.cli_hints?.[key];
  if (typeof template !== 'string' || !template.trim()) return null;
  if (!vars) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? vars[name]! : match,
  );
}

/** True when `row.capabilities` declares `capability`. */
export function hasCapability(
  row: Pick<AgentRow, 'capabilities'> | null | undefined,
  capability: string,
): boolean {
  return Boolean(row?.capabilities?.includes(capability));
}

/** True when `targets` includes any non-core (extension-owned) deployment target. */
export function hasExtensionTarget(targets: readonly string[] | null | undefined): boolean {
  return Boolean(targets?.some((t) => !CORE_AGENT_TARGETS.has(t)));
}

/** Returns the first non-core (extension-owned) deployment target in `targets`, or null. */
export function firstExtensionTarget(targets: readonly string[] | null | undefined): string | null {
  return targets?.find((t) => !CORE_AGENT_TARGETS.has(t)) ?? null;
}

/** Minimal eval run record shape read by declarative eval selectors. */
export interface EvalRunLike {
  run_id?: string | null;
  engine?: string | null;
  scoring_mode?: EvalRunScoringMode | string | null;
  runnable_locally?: boolean | null;
  is_control?: boolean | null;
  job_id?: string | null;
  labels?: Readonly<Record<string, unknown>> | null;
}

/**
 * True when an eval run uses graded (continuous/fractional) scoring rather than binary pass/fail.
 * Reads declarative `scoring_mode` first; falls back to non-core engine detection for legacy records.
 */
export function isGradedEvalRun(run: EvalRunLike | null | undefined): boolean {
  if (!run) return false;
  if (run.scoring_mode === 'graded') return true;
  if (run.scoring_mode === 'binary') return false;
  return typeof run.engine === 'string' && run.engine.length > 0 && !CORE_LOCAL_EVAL_ENGINES.has(run.engine);
}

/**
 * True when an eval run is a deliberate control (not a candidate under evaluation).
 * Reads declarative `is_control` first; falls back to `labels.control === 'true'` or `*_agent` control labels.
 */
export function isControlEvalRun(run: EvalRunLike | null | undefined): boolean {
  if (!run) return false;
  if (typeof run.is_control === 'boolean') return run.is_control;
  const labels = run.labels;
  if (!labels || typeof labels !== 'object') return false;
  if (labels.control === 'true') return true;
  return Object.entries(labels).some(
    ([key, value]) => key.endsWith('_agent') && typeof value === 'string' && CONTROL_AGENT_NAMES.has(value),
  );
}

/**
 * True when an eval run's engine can be triggered locally from ACC.
 * Reads declarative `runnable_locally` first; falls back to core local engine check for legacy records.
 */
export function isLocallyRunnableEvalRun(run: EvalRunLike | null | undefined): boolean {
  if (!run) return true;
  if (typeof run.runnable_locally === 'boolean') return run.runnable_locally;
  if (typeof run.engine === 'string' && run.engine.length > 0 && !CORE_LOCAL_EVAL_ENGINES.has(run.engine)) {
    return false;
  }
  return true;
}

/**
 * Returns the parsed multi-candidate job identifier for an eval run, or null.
 * Reads declarative `job_id` first, then `labels.job`, then legacy `<engine>-<job>-<fingerprint>` run ids
 * for non-core engines without hardcoding any extension name.
 */
export function evalRunJobId(run: EvalRunLike | null | undefined): string | null {
  if (!run) return null;
  if (typeof run.job_id === 'string' && run.job_id.trim()) return run.job_id.trim();
  const labels = run.labels;
  if (labels && typeof labels.job === 'string' && labels.job.trim()) return labels.job.trim();
  const engine = typeof run.engine === 'string' ? run.engine.trim() : '';
  const runId = typeof run.run_id === 'string' ? run.run_id : '';
  if (!engine || CORE_LOCAL_EVAL_ENGINES.has(engine) || !runId) return null;
  const prefix = `${engine}-`;
  if (!runId.startsWith(prefix)) return null;
  const rest = runId.slice(prefix.length);
  const fingerprint = labels && typeof labels.fingerprint === 'string' ? labels.fingerprint : '';
  if (fingerprint) {
    const at = rest.indexOf(`-${fingerprint}`);
    if (at > 0) return rest.slice(0, at);
  }
  const match = /^(.+?)-[0-9a-f]{12}(?:-.+)?$/.exec(rest);
  return match?.[1] ?? null;
}
