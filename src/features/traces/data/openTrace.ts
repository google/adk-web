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
 * Opening a run: the outline first (route 8b), so the tree, facts, band and charts draw from light rows, then
 * a step's content on demand (route 8c). The result is an ATIF document `analyze()` reads like any other: a light one
 * (`atif/outlineDoc.ts`) or, where the source has no outline or the run is small, the whole document from route 8.
 */
import type { HubClient } from '../../../platform/query/index.ts';
import type { AtifDocument } from '../../../platform/traces/atifModel.ts';
import { lightDocument, type TraceStepsDoc } from '../atif/outlineDoc.ts';
import { resolveTraceContributions } from '../registry.ts';
import { defaultTraceSourceContext, seenTraceRow, traceSourceFor, type StepsReadOpts, type TraceSourceAdapter } from './traceSource.ts';

/**
 * A run listed with fewer steps than this, or with no count, opens whole. Measured on 2,001 steps: the outline is 0.5 KB a step against
 * 1 KB for a result-light document, so a small run gains nothing and pays a second read when its first step opens.
 */
const OUTLINE_MIN_STEPS = 500;
/** The hub reads `env=local` from disk and never keeps the answer, so each range would be a new run of the CLI. */
export const LOCAL_ENV = 'local';

/**
 * The outline as a light document, or null when the run should open whole: the list did not give its step count (a deep
 * link, Cloud Trace), it is under `OUTLINE_MIN_STEPS`, it is a local run (the row's environment counts when the call names
 * none), a bundle or one of its children (their totals and links come from every trajectory), the source holds no content
 * (Cloud Trace), the agent resolves a lens that needs tool content (`needsContent`), or the hub has no outline route.
 */
export async function openOutline(source: TraceSourceAdapter, agent: string, id: string, opts: StepsReadOpts = {}): Promise<AtifDocument | null> {
  const seen = seenTraceRow(agent, id);
  const env = opts.env ?? seen?.env ?? undefined;
  const steps = seen?.row.total_steps;
  // A lens that reads tool arguments and results (a coding agent's tests, files and phases) needs every step: read the whole run.
  if (resolveTraceContributions(agent, []).lenses.some((l) => l.needsContent)) return null;
  if (!source.getOutline || opts.trajectory || env === LOCAL_ENV || seen?.row.source === 'cloud_trace' || steps === undefined || steps < OUTLINE_MIN_STEPS) return null;
  const outline = await source.getOutline(agent, id, { ...opts, env });
  return outline ? lightDocument(outline) : null;
}

/** What a page needs to fill a light document and to hand over the whole one. */
export interface StepLoader {
  steps(first: number, last: number, signal?: AbortSignal): Promise<TraceStepsDoc>;
  /** Route 8: the whole document, for a download or an eval case. */
  whole(): Promise<AtifDocument | null>;
}

/** The loader for one run, on the same source the page opened it with. */
export function stepLoader(client: HubClient, app: string, id: string, opts: StepsReadOpts = {}): StepLoader {
  const source = traceSourceFor(client, defaultTraceSourceContext(app, {}));
  const { signal: _signal, ...read } = opts;
  return {
    steps: (first, last, signal) => {
      if (!source.getSteps) return Promise.reject(new Error('This source has no steps route'));
      return source.getSteps(app, id, first, last, { ...read, signal });
    },
    whole: () => source.getTrace(app, id, read),
  };
}
