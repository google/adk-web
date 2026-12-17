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

import type { ActivityRow } from '../../hub/activityFeed.ts';
import { canonicalExtensionId } from '../../platform/extensions/marketplace.ts';

export type RunningWorkKind = 'eval' | 'deploy' | 'other';

export interface AgentCliIntent {
  readonly lastAt: number;
  readonly running: boolean;
  readonly runningKind: RunningWorkKind | null;
  readonly commandPath: string | null;
  readonly repo: string | null;
}

interface ExtensionCliIntent {
  readonly lastAt: number;
  readonly running: boolean;
}

export interface ActiveCliContext {
  readonly agent: string | null;
  readonly extension: string | null;
  readonly domain: 'evals' | 'deployments' | 'extension' | null;
}

export interface CliIntentSummary {
  readonly agents: ReadonlyMap<string, AgentCliIntent>;
  readonly agentsByKey: ReadonlyMap<string, AgentCliIntent>;
  readonly extensions: ReadonlyMap<string, ExtensionCliIntent>;
  readonly latestContext: ActiveCliContext;
}

const HOUSEKEEPING_PATHS = new Set([
  'version',
  'help',
  'extension.list',
  'deployments.list',
  'sources.list',
]);

const EMPTY_CONTEXT: ActiveCliContext = {
  agent: null,
  extension: null,
  domain: null,
};

function isHousekeepingCommand(commandPath: string | null): boolean {
  if (!commandPath) return false;
  if (HOUSEKEEPING_PATHS.has(commandPath)) return true;
  return commandPath.startsWith('config.');
}

function isMeaningfulAgentCommand(commandPath: string | null): boolean {
  if (!commandPath) return false;
  return (
    commandPath.startsWith('eval') ||
    commandPath.startsWith('deploy') ||
    commandPath.startsWith('create') ||
    commandPath.startsWith('run') ||
    commandPath.startsWith('playground')
  );
}

function runningKindOf(commandPath: string | null): RunningWorkKind {
  if (commandPath?.startsWith('eval')) return 'eval';
  if (commandPath?.startsWith('deploy')) return 'deploy';
  return 'other';
}

function domainOfRow(row: ActivityRow): ActiveCliContext['domain'] {
  if (row.commandPath?.startsWith('eval')) return 'evals';
  if (row.commandPath?.startsWith('deploy')) return 'deployments';
  if (row.extension) return 'extension';
  return null;
}

function mergeAgentIntent(
  prev: AgentCliIntent | undefined,
  row: ActivityRow,
  ts: number,
  isRunning: boolean,
): AgentCliIntent {
  if (!prev) {
    return {
      lastAt: ts,
      running: isRunning,
      runningKind: isRunning ? runningKindOf(row.commandPath) : null,
      commandPath: row.commandPath,
      repo: row.repo,
    };
  }
  const nextRunning = prev.running || isRunning;
  const pickRunning = isRunning && (!prev.running || ts >= prev.lastAt);
  const pickLatest = ts > prev.lastAt;
  return {
    lastAt: Math.max(prev.lastAt, ts),
    running: nextRunning,
    runningKind: nextRunning
      ? pickRunning
        ? runningKindOf(row.commandPath)
        : prev.runningKind
      : null,
    commandPath: pickLatest || pickRunning ? row.commandPath : prev.commandPath,
    repo: pickLatest || pickRunning ? row.repo : prev.repo,
  };
}

/**
 * Extracts agent/extension recency and live running state from local CLI activity rows,
 * filtering out hub internal hooks, read-only list noise, and non-running UI-initiated rows.
 */
export function cliIntentOf(rows: readonly ActivityRow[]): CliIntentSummary {
  const agents = new Map<string, AgentCliIntent>();
  const agentsByKey = new Map<string, AgentCliIntent>();
  const extensions = new Map<string, ExtensionCliIntent>();

  let latestTs = -1;
  let latestContext: ActiveCliContext = EMPTY_CONTEXT;

  for (const row of rows) {
    if (row.commandPath?.startsWith('hub.')) continue;
    const isRunning = row.status === 'running';
    if (!isRunning && isHousekeepingCommand(row.commandPath)) continue;
    if (!isRunning && row.caller === 'acc') continue;

    const ts = row.startedAt + (row.durationMs ?? 0);

    if (row.agent && (isRunning || row.extension !== null || isMeaningfulAgentCommand(row.commandPath))) {
      agents.set(row.agent, mergeAgentIntent(agents.get(row.agent), row, ts, isRunning));
      if (row.repo) {
        const key = `${row.agent}\u0000${row.repo}`;
        agentsByKey.set(key, mergeAgentIntent(agentsByKey.get(key), row, ts, isRunning));
      }
    }

    if (row.extension) {
      const directId = canonicalExtensionId(row.extension);
      const hyphenated = row.extension.replace(/_/g, '-');
      const hyphenId = canonicalExtensionId(hyphenated);
      const extId =
        directId !== row.extension
          ? directId
          : hyphenId !== hyphenated
            ? hyphenId
            : directId;
      const prev = extensions.get(extId);
      extensions.set(extId, {
        lastAt: prev ? Math.max(prev.lastAt, ts) : ts,
        running: Boolean(prev?.running || isRunning),
      });
    }

    if (ts > latestTs) {
      latestTs = ts;
      latestContext = {
        agent: row.agent,
        extension: row.extension ? canonicalExtensionId(row.extension) : null,
        domain: domainOfRow(row),
      };
    }
  }

  return {
    agents,
    agentsByKey,
    extensions,
    latestContext,
  };
}
