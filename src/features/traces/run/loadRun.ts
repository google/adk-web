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
 * Loads one run for the run page. The default loader reads the sample fixtures
 * (`fixtures/index.ts`): `runId` is a fixture file, or the list's seeded `<env>:<k>:<file>`, whose
 * last segment names the file. A non-ATIF fixture goes through the resolved lenses' `ingest`
 * (`ingestFor`); with none installed the run can't open, and the page says so.
 */
import { analyze } from '../atif/analyze.ts';
import type { AtifModel, AtifRaw } from '../../../platform/traces/atifModel.ts';
import type { RunRef, TraceIngestFormat } from '../../../platform/traces/contract.ts';
import { fixturesFor, loadFixtureText } from '../fixtures/index.ts';
import { TRACES_RUN_NO_INGEST, TRACES_RUN_PARSE_ERROR } from '../../../copy.ts';
import { fillCopy } from './traceRunModel.ts';

export type TraceIngest = (raw: string) => AtifRaw;
/** Drivers by format, merged from the resolved lenses (`ingestFor`). */
export type TraceIngestMap = Readonly<Partial<Record<TraceIngestFormat, TraceIngest>>>;

export interface LoadedRun {
  ref: RunRef;
  model: AtifModel;
}

/** Null: no such run. Throws `TraceLoadError` when the run exists but can't be read. */
/** `env` is the environment the run was listed in (the page's `?env=`), when the link names one. */
/** `scope` is the URL's row scope (`?fleet=&target=`), which names an extension's fleet for a run whose agent has no row. */
/** `trajectory` opens a child of a 2.0 bundle (the page's `?trajectory=`); the root without it. */
export type TraceRunLoader = (app: string, runId: string, ingest: TraceIngestMap, env?: string, scope?: RowScope, trajectory?: string) => Promise<LoadedRun | null>;

import type { RowScope } from '../data/hubTraceSource.ts';

export class TraceLoadError extends Error {}

/** The extension that serves the run won't show it to this person; the message is its own words. */
export class TraceRefusedError extends TraceLoadError {}

/** `prod:3:llm_run.atif.json` → env `prod`, file `llm_run.atif.json`; a bare file has no env. */
export function parseRunId(runId: string): { env?: string; file: string } {
  const parts = runId.split(':');
  return parts.length >= 3 ? { env: parts[0], file: parts[parts.length - 1] } : { file: runId };
}

/** The plain fixture loader: no transform, so the numbers are the fixture's own. */
export const loadTraceRun: TraceRunLoader = async (app, runId, ingest) => {
  const { env, file } = parseRunId(runId);
  const fixture = fixturesFor(app).find((f) => f.file === file);
  if (!fixture) return null;
  const text = await loadFixtureText(fixture.file);
  if (text === null) return null;
  let input: unknown = text;
  if (fixture.format !== 'atif') {
    const driver = ingest[fixture.format];
    if (!driver) throw new TraceLoadError(fillCopy(TRACES_RUN_NO_INGEST, { format: fixture.format }));
    input = driver(text);
  }
  const result = analyze(input);
  if (result.ok === false) throw new TraceLoadError(fillCopy(TRACES_RUN_PARSE_ERROR, { error: result.error }));
  const model = result.model;
  return { ref: { app, runId, source: 'fixture', env, startedAt: model.summary.start ?? undefined }, model };
};
