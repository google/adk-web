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
 * Running an extension's declared commands: a tab's data command, the commands its actions run, a link tab's URL
 * command, and the Traces slots (`acc.traces`, `traceSlots.ts`). ACC runs `agents-cli <command> [argv]
 * --agent=<app> --<input>=... --json --events jsonl`. In `__ACC_DEMO__` + `__ACC_OPTIONAL_MODULES__` builds,
 * sample responses come from optional internal fixtures via `optionalCatalog.ts`.
 *
 * The output is one event per line: `{type: progress, message}`, `{type: a2ui, message}` (an A2UI v0.9 message) or
 * the final `{type: result, ok, data?}`. A line that isn't JSON, or an event of another type, is reported, never
 * thrown.
 */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { HubError, isFixtureTransport, staleFor, type ExtensionSummary } from '../../hub/index.ts';
import { useHubClient } from '../query/index.ts';
import { OPTIONAL_COMMAND_FILES, OPTIONAL_TRACE_EVAL, OPTIONAL_TRACE_FILES } from '../optionalAssets.ts';

/** The sample outputs by `<extension>/<command>`. */
const SAMPLE_OUTPUTS: ReadonlyMap<string, string> = new Map(
  Object.entries(OPTIONAL_COMMAND_FILES).map(([path, text]) => [path.split('/').slice(-2).join('/').replace(/\.jsonl$/, ''), text]),
);

/** The Traces slots' sample tables, by file name (`sample-runs`, ...). */
const TRACE_TABLES =
  __ACC_DEMO__ && OPTIONAL_TRACE_EVAL
    ? OPTIONAL_TRACE_EVAL.parseTraceTables(
        Object.fromEntries(
          Object.entries(OPTIONAL_TRACE_FILES).map(([path, text]) => [path.slice(path.lastIndexOf('/') + 1).replace(/\.jsonl$/, ''), text]),
        ),
      )
    : null;

export interface CommandResult {
  ok: boolean;
  data?: unknown;
}

export interface CommandEvents {
  /** The A2UI messages, in order. */
  messages: unknown[];
  progress: string[];
  result?: CommandResult;
  /** Lines that weren't a known event. */
  issues: string[];
  /** True when the hub rejected the command because the agent is a sample fleet fixture (`sample_agent`). */
  sampleAgent?: boolean;
}

/** True when `err` is a `HubError` with `code === 'sample_agent'`. */
export const isSampleAgentError = (err: unknown): boolean =>
  typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'sample_agent';

/** A command's event lines with `{{name}}` filled, each value JSON-escaped (an unknown name becomes empty). */
export function fillCommandTemplate(text: string, values: Readonly<Record<string, string>>): string {
  return text.replace(/\{\{(\w+)\}\}/g, (_, name: string) => (Object.hasOwn(values, name) ? JSON.stringify(String(values[name])).slice(1, -1) : ''));
}

export function parseCommandEvents(text: string): CommandEvents {
  const out: CommandEvents = { messages: [], progress: [], issues: [] };
  text.split('\n').forEach((line, i) => {
    if (!line.trim()) return;
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      out.issues.push(`line ${i + 1} isn't JSON`);
      return;
    }
    const e = (event && typeof event === 'object' ? event : {}) as { type?: unknown; message?: unknown; ok?: unknown; data?: unknown };
    if (e.type === 'a2ui' && e.message && typeof e.message === 'object') out.messages.push(e.message);
    else if (e.type === 'progress' && typeof e.message === 'string') out.progress.push(e.message);
    else if (e.type === 'result') out.result = { ok: e.ok === true, ...(e.data !== undefined ? { data: e.data } : {}) };
    else out.issues.push(`line ${i + 1} is no known event`);
  });
  return out;
}

export interface CommandRun {
  app: string;
  extension: string;
  command: string;
  /** Subcommand argv after the command (`channels run-facts`). */
  args?: readonly string[];
  /** The command's inputs besides `agent` (`env`, `cluster`, `dataset`...). */
  inputs?: Readonly<Record<string, string>>;
}

const valuesOf = (run: CommandRun): Record<string, string> => ({ env: 'prod', ...run.inputs, agent: run.app });

/** The sample output for a run (the mock's own fixture), or null when the prototype has none. */
export function sampleCommandEvents(run: CommandRun): CommandEvents | null {
  if (!__ACC_DEMO__) return null;
  const traced =
    OPTIONAL_TRACE_EVAL && TRACE_TABLES
      ? OPTIONAL_TRACE_EVAL.traceCommandEvents(TRACE_TABLES, run.app, run.extension, run.command, [...(run.args ?? [])], { ...run.inputs })
      : null;
  if (traced !== null) return parseCommandEvents(traced);
  const text = SAMPLE_OUTPUTS.get(`${run.extension}/${run.command}`);
  return text === undefined ? null : parseCommandEvents(fillCommandTemplate(text, valuesOf(run)));
}

/** Returns the bundled sample output for `run`, or rejects with 501 when no sample fixture exists (the hub does not run commands yet). */
export async function runExtensionCommand(run: CommandRun): Promise<CommandEvents> {
  const sample = sampleCommandEvents(run);
  if (sample) return sample;
  throw new HubError('Extension command execution via hub is not available yet.', 501, 'not_implemented');
}

/**
 * Shared `extension-list/v1` query for `AdkExtensionsHubView` and `ExtensionDiscovery`: merges user-scope and
 * repo-scoped hub rows and surfaces `sample_agent` errors cleanly without crashing. `authoritative`: the list came from a
 * running hub (the sample fleet's client or a real one, not the fixture hub, whose store applies changes itself), so it
 * alone says what is installed (`MarketInputs.hubAuthoritative`).
 */
export function useHubExtensionRows() {
  const hub = useHubClient();
  const query = useQuery({
    queryKey: ['adk', 'hub-extensions'] as const,
    queryFn: ({ signal }) => hub.listExtensions(signal),
    enabled: !isFixtureTransport(hub) ? true : undefined,
    staleTime: staleFor('catalog'),
    refetchOnWindowFocus: false,
    retry: false,
  });
  const hubDoc = query.data ?? null;
  const sampleAgentError = isSampleAgentError(query.error);
  const hubRows = useMemo<(ExtensionSummary & { agent?: string })[]>(
    () => [
      ...(hubDoc?.extensions ?? []),
      ...(hubDoc?.repos ?? []).flatMap((r) =>
        (r.extensions ?? []).map((e) => ({ ...e, scope: 'project' as const, agent: r.agent })),
      ),
    ],
    [hubDoc],
  );
  const authoritative = hubDoc !== null && !isFixtureTransport(hub);
  return {
    hubDoc,
    hubRows,
    authoritative,
    sampleAgentError,
    pending: query.isPending,
    loading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
