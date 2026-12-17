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
 * An extension's Traces contribution, from its manifest (`acc.traces`, `schemas/extensions/agents-cli-extension.acc.schema.json`):
 * each declared slot becomes the matching `TracePlatformContribution` slot, answered by running the slot's command
 * (`commandRuns.ts`: the cloud mock's run route, else the same sample answer). Nothing here names an extension: what
 * an extension draws in Traces is the data its commands print, for any kind of agent.
 *
 * Per-run answers (`run_facts`) are kept per run, so the list's columns, filters and the run page's actions (which
 * Traces reads synchronously) read what `prepare` (the list) or `runFacts` (the run page) loaded.
 */
import type {
  ActionSpec,
  FactRow,
  ListColumn,
  ListFilter,
  Pattern,
  RunRef,
  TimelineMark,
  TracePlatformContribution,
  TraceSourceSpec,
} from '../../platform/traces/contract.ts';
import { loadFixtureText } from './fixtures/index.ts';
import { runExtensionCommand } from '../../platform/extensions/commandRuns.ts';
import { commandLine, type Traces } from '../../platform/extensions/manifest.ts';
import type { ExtensionSpec } from '../../platform/extensions/spec.ts';

/** A contribution with the extension that provides it. */
export type ExtensionTracePlatform = TracePlatformContribution & { readonly extensionId: string };

/** One run's answer from `run_facts` (facts and the values the list and header read) or `timeline_marks`. */
interface RunAnswer {
  facts?: FactRow[];
  cells?: Record<string, string>;
  filters?: string[];
  links?: Record<string, string>;
  marks?: TimelineMark[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** The runs input: what the command needs to know about each run. */
const runsInput = (runs: readonly RunRef[]): string =>
  JSON.stringify(
    runs.map((r) => ({ id: r.runId, ...(r.startedAt !== undefined ? { started_at: r.startedAt } : {}), ...(r.attrs ? { attrs: r.attrs } : {}) })),
  );

/** Each run's `run_facts` answer, by extension, app, run and start (the list varies a run's start per page load). */
const RUN_FACTS = new Map<string, RunAnswer>();
const runKey = (extension: string, run: RunRef) => `${extension}|${run.app}|${run.runId}|${run.startedAt ?? ''}`;

/** Runs a slot's command for `app`; the result's data, or undefined when it printed none. */
async function slotData(extension: string, app: string, slot: string, inputs: Record<string, string>): Promise<unknown> {
  const { command, args } = commandLine(slot);
  const events = await runExtensionCommand({ app, extension, command, args, inputs });
  return events.result?.ok ? events.result.data : undefined;
}

/** A per-run slot's answers for `runs` (all of one app), by run id. */
async function perRun(extension: string, app: string, slot: string, runs: readonly RunRef[]): Promise<Record<string, RunAnswer>> {
  const data = await slotData(extension, app, slot, { runs: runsInput(runs) });
  const byId = isRecord(data) && isRecord(data.runs) ? data.runs : {};
  return Object.fromEntries(runs.map((r) => [r.runId, (isRecord(byId[r.runId]) ? byId[r.runId] : {}) as RunAnswer]));
}

const byApp = (runs: readonly RunRef[]): Map<string, RunRef[]> => {
  const out = new Map<string, RunRef[]>();
  for (const r of runs) out.set(r.app, [...(out.get(r.app) ?? []), r]);
  return out;
};

/** Loads `run_facts` for the runs not loaded yet. */
async function loadRunFacts(extension: string, slot: string, runs: readonly RunRef[]): Promise<void> {
  const missing = runs.filter((r) => !RUN_FACTS.has(runKey(extension, r)));
  await Promise.all(
    [...byApp(missing)].map(async ([app, appRuns]) => {
      const answers = await perRun(extension, app, slot, appRuns);
      for (const r of appRuns) RUN_FACTS.set(runKey(extension, r), answers[r.runId] ?? {});
    }),
  );
}

const answerFor = (extension: string, run: RunRef): RunAnswer | undefined => RUN_FACTS.get(runKey(extension, run));

function traceSource(extension: string, source: NonNullable<Traces['source']>): TraceSourceSpec {
  return {
    id: source.command,
    label: source.title,
    async list(app, env) {
      const data = await slotData(extension, app, source.command, env ? { env } : {});
      const runs = isRecord(data) && Array.isArray(data.runs) ? data.runs.filter(isRecord) : [];
      return runs.map(
        (r): RunRef => ({
          app,
          runId: String(r.run_id),
          source: source.command,
          ...(typeof r.env === 'string' ? { env: r.env } : {}),
          ...(typeof r.started_at === 'number' ? { startedAt: r.started_at } : {}),
          ...(isRecord(r.attrs) ? { attrs: r.attrs as Record<string, string> } : {}),
          ...(typeof r.format === 'string' ? { format: r.format } : {}),
        }),
      );
    },
    // The prototype's platform runs are its sample runs: the document is the fixture the run id ends with.
    load: (run) => loadFixtureText(run.runId.slice(run.runId.lastIndexOf(':') + 1)),
  };
}

function build(ext: ExtensionSpec, t: Traces): ExtensionTracePlatform | null {
  const id = ext.name;
  const runFactsSlot = t.run_facts;
  const columns: ListColumn[] = (t.list_columns ?? []).map((c) => ({ id: c.id, label: c.title, cell: (run) => answerFor(id, run)?.cells?.[c.id] ?? null }));
  const filters: ListFilter[] = (t.list_filters ?? []).map((f) => ({
    id: f.id,
    label: f.title,
    test: (run) => answerFor(id, run)?.filters?.includes(f.id) ?? false,
  }));
  const actions: ActionSpec[] = (t.actions ?? []).map((a) => ({
    id: a.id,
    label: a.title,
    ...(a.icon ? { icon: a.icon } : {}),
    href: (run) => answerFor(id, run)?.links?.[a.id] ?? null,
  }));
  const out: ExtensionTracePlatform = {
    extensionId: id,
    ...(t.source ? { traceSource: traceSource(id, t.source) } : {}),
    ...(t.timeline_marks
      ? {
          timelineMarks: async (run: RunRef) => (await perRun(id, run.app, t.timeline_marks!, [run]))[run.runId]?.marks ?? [],
        }
      : {}),
    ...(runFactsSlot
      ? {
          runFacts: async (run: RunRef) => {
            await loadRunFacts(id, runFactsSlot, [run]);
            return answerFor(id, run)?.facts ?? [];
          },
          prepare: (runs: readonly RunRef[]) => loadRunFacts(id, runFactsSlot, runs),
        }
      : {}),
    ...(t.patterns
      ? {
          patternProvider: async (runs: RunRef[]): Promise<Pattern[]> => {
            const all = await Promise.all(
              [...byApp(runs)].map(async ([app, appRuns]) => {
                const data = await slotData(id, app, t.patterns!, { runs: runsInput(appRuns) });
                const list = isRecord(data) && Array.isArray(data.patterns) ? data.patterns.filter(isRecord) : [];
                return list.map(
                  (p): Pattern => ({
                    id: String(p.id),
                    label: String(p.label),
                    count: Number(p.count),
                    runIds: Array.isArray(p.run_ids) ? p.run_ids.map(String) : [],
                    ...(typeof p.detail === 'string' ? { detail: p.detail } : {}),
                  }),
                );
              }),
            );
            return all.flat();
          },
        }
      : {}),
    ...(columns.length ? { listColumns: columns } : {}),
    ...(filters.length ? { listFilters: filters } : {}),
    ...(actions.length ? { actions } : {}),
  };
  return Object.keys(out).length > 1 ? out : null;
}

const BUILT = new WeakMap<ExtensionSpec, ExtensionTracePlatform | null>();

/** What `ext` draws in Traces, from its manifest's `acc.traces`; null when it declares nothing. One object per spec. */
export function tracePlatformFor(ext: ExtensionSpec): ExtensionTracePlatform | null {
  if (!BUILT.has(ext)) {
    const t = ext.manifest.acc?.traces;
    BUILT.set(ext, t ? build(ext, t) : null);
  }
  return BUILT.get(ext) ?? null;
}
