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
 * Sample runs for the Traces list, until a trace source lists real ones. Every row is a real run:
 * one of the agent's ATIF fixtures (`fixtures/index.ts`), varied deterministically by its run id
 * (shifted to the row's time, its token counts, cost and pace scaled, and some runs cut short on a
 * failed tool call or a gate still waiting), then analyzed and summarized into a `trace-list/v1`
 * row (`data/traceList.ts`). The fixture trace source (`data/traceSource.ts`) serves these rows and
 * documents; the run page loads the same run id through it, so a row and the page it opens agree
 * on every number.
 *
 * Run ids are `<envId>:<k>:<fixtureFile>`; k = 0 is the newest run in that environment.
 */
import { agentEnvironments, type AgentEnvironmentBinding } from '../../../hub/fixtureEnvironments.ts';
import { analyze } from '../atif/analyze.ts';
import type { AtifModel, AtifRaw } from '../../../platform/traces/atifModel.ts';
import type { TraceIngestFormat } from '../../../platform/traces/contract.ts';
import { traceListItem, traceListRow, type TraceListItem } from '../data/traceList.ts';
import { fixturesFor, loadFixtureText, type TraceFixture } from '../fixtures/index.ts';
import { envTelemetry, type EnvTelemetry } from '../tracesModel.ts';
import { TRACES_LIST_REDACTED_MESSAGE } from '../../../copy.ts';

/** Turns a fixture's text into ATIF, by format (`TraceLens.ingest`, through the registry's `ingestFor`). */
export type TraceIngest = Readonly<Partial<Record<TraceIngestFormat, (raw: string) => AtifRaw>>>;

/** A sample run: its list row, with the analyzed trajectory the row was summarized from. */
export interface ListRun extends TraceListItem {
  model: AtifModel;
}

/** Runs per environment over the last 7 days (about a third of them in the last 24 hours). */
const RUNS_PER_TIER: Record<AgentEnvironmentBinding['tier'], number> = { prod: 28, staging: 14, dev: 8 };

/** The time every sample run is placed against: once per page load, so the list and the run page agree. */
const ANCHOR_MS = Date.now();

/** Other ways users word a fixture's first ask: same request, so the run still answers it. */
const ASK_WORDINGS: Readonly<Record<string, readonly string[]>> = !__ACC_DEMO__ ? {} : {
  'llm_run.atif.json': [
    'I see two $89.99 charges in September. Why?',
    'Was I double charged $89.99 last month?',
    'Why are there two $89.99 charges on my September statement?',
  ],
  'workflow_run.atif.json': [
    'Order A1007 came with a split sole, I want a refund.',
    'Please refund A1007, the boots arrived damaged.',
  ],
  'inventory_run.atif.json': [
    'Is the Summit GTX in size 10 in stock in Denver?',
    'Any size 10 Summit GTX boots left at the Denver store?',
  ],
};

/** Error results a failed run ends on; the same tool tends to fail the same way, so failures group. */
const ERRORS = ['Error: deadline exceeded after 30 s', 'Error: 503 Service Unavailable', 'Error: PERMISSION_DENIED'] as const;

const seedOf = (text: string) => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

const rng = (seed: number) => {
  let s = seed || 1;
  return () => {
    s = Math.imul(s ^ (s >>> 15), 2246822507) ^ Math.imul(s ^ (s >>> 13), 3266489909);
    s ^= s >>> 16;
    return (s >>> 0) / 4294967296;
  };
};

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

const sampleRunId = (envId: string, k: number, file: string) => `${envId}:${k}:${file}`;

export function parseSampleRunId(runId: string): { envId: string; k: number; file: string } | null {
  const m = /^([^:]+):(\d+):(.+)$/.exec(runId);
  return m ? { envId: m[1], k: Number(m[2]), file: m[3] } : null;
}

/** Minutes before the anchor that run k started: gaps widen with age, so the newest runs sit close together. */
function startOffsets(app: string, envId: string, count: number): number[] {
  const next = rng(seedOf(`${app}:${envId}:times`));
  const out: number[] = [];
  let at = 2 + next() * 10;
  for (let k = 0; k < count; k++) {
    out.push(at);
    at += (20 + next() * 140) * (1 + k / 6);
  }
  return out;
}

interface Variation {
  /** Epoch ms the run starts at. */
  startMs: number;
  /** Epoch ms of "now" for this list (a waiting gate has waited since its run started). */
  nowMs: number;
  /** Token and cost scale. */
  usage: number;
  /** Pace scale (time between steps). */
  pace: number;
  /** End the run on a failed tool call. */
  fail: boolean;
  /** Leave the run's gate waiting (only runs that have a gate). */
  wait: boolean;
  /** Strip message text (the environment does not capture content). */
  redact: boolean;
  /** Another wording of the first ask, or null to keep the fixture's. */
  wording: string | null;
  errorSeed: number;
}

/** The variation run k gets: deterministic in (app, env, k, file). */
function variationFor(app: string, env: Pick<AgentEnvironmentBinding, 'id'>, telemetry: Pick<EnvTelemetry, 'contentCaptured'>, k: number, file: string, minutesAgo: number, anchorMs = ANCHOR_MS): Variation {
  const next = rng(seedOf(sampleRunId(env.id, k, `${app}/${file}`)));
  const roll = next();
  const wordings = ASK_WORDINGS[file] ?? [];
  const pick = Math.floor(next() * (wordings.length + 1));
  return {
    startMs: anchorMs - Math.round(minutesAgo * 60_000),
    nowMs: anchorMs,
    usage: 0.6 + next() * 1.2,
    pace: 0.6 + next() * 1.4,
    // The newest run with a gate is the one still waiting; about one in seven of the rest wait too.
    wait: k === 0 || (roll > 0.55 && roll < 0.69),
    fail: k !== 0 && roll >= 0.78 && roll < 0.95,
    redact: !telemetry.contentCaptured,
    wording: pick < wordings.length ? wordings[pick] : null,
    errorSeed: Math.floor(next() * 1000),
  };
}

const scaleInt = (v: unknown, f: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * f) : v);
const scaleNum = (v: unknown, f: number) => (typeof v === 'number' && Number.isFinite(v) ? Number((v * f).toPrecision(6)) : v);

/** The step index of the last gate, if the run has one. */
function lastGateStep(steps: readonly unknown[]): number {
  for (let i = steps.length - 1; i >= 0; i--) {
    const s = steps[i];
    if (isObj(s) && isObj(s.extra) && isObj(s.extra.gate)) return i;
  }
  return -1;
}

/** Steps (after the first prompt) whose tool calls got a result, latest first, with the result to fail. */
function failureTargets(steps: Record<string, unknown>[]): { step: number; result: Record<string, unknown>; tool: string }[] {
  const out: { step: number; result: Record<string, unknown>; tool: string }[] = [];
  for (let i = steps.length - 1; i > 0; i--) {
    const s = steps[i];
    const calls = Array.isArray(s.tool_calls) ? s.tool_calls.filter(isObj) : [];
    const results = isObj(s.observation) && Array.isArray(s.observation.results) ? s.observation.results.filter(isObj) : [];
    if (!calls.length || !results.length) continue;
    const call = calls[calls.length - 1];
    const result = results.find((r) => r.source_call_id === call.tool_call_id) ?? results[results.length - 1];
    out.push({ step: i, result, tool: typeof call.function_name === 'string' ? call.function_name : 'tool' });
  }
  return out;
}

/** A fixture's ATIF, varied: a new document, the input untouched. */
function varyRaw(raw: AtifRaw, runId: string, v: Variation): AtifRaw {
  const doc = structuredClone(raw) as AtifRaw;
  let steps = (Array.isArray(doc.steps) ? doc.steps : []).map((s) => (isObj(s) ? s : {}));
  let cut = false;

  const gateAt = lastGateStep(steps);
  if (gateAt >= 0) {
    const gate = (steps[gateAt].extra as Record<string, unknown>).gate as Record<string, unknown>;
    if (v.wait && !v.fail) {
      steps = steps.slice(0, gateAt + 1);
      cut = gateAt + 1 < (doc.steps as unknown[]).length;
      gate.status = 'waiting';
      delete gate.by;
      delete gate.via;
      gate.waitedMs = Math.max(60_000, v.nowMs - v.startMs);
    } else if (gate.status === 'waiting') {
      gate.status = 'approved';
      gate.by = `u-${(v.errorSeed * 7919).toString(16).slice(-6).padStart(6, '0')}`;
      gate.via = 'slack';
      gate.waitedMs = Math.round((2 + (v.errorSeed % 9)) * 60_000);
    } else if (typeof gate.waitedMs === 'number') {
      gate.waitedMs = Math.round(gate.waitedMs * v.pace);
    }
  }

  if (v.fail) {
    // Most failures hit the last tool call; some the one before it. A tool always fails the same way.
    const targets = failureTargets(steps);
    const target = targets[v.errorSeed % 10 < 6 || targets.length < 2 ? 0 : 1];
    if (target) {
      const error = ERRORS[seedOf(target.tool) % ERRORS.length];
      target.result.content = error;
      target.result.extra = { ...(isObj(target.result.extra) ? target.result.extra : {}), is_error: true };
      cut = cut || target.step + 1 < steps.length;
      steps = steps.slice(0, target.step + 1);
      const last = steps[steps.length - 1];
      // A run that ends on a failure ends there: no closing reply in the step that failed.
      if (typeof last.message === 'string' && last.message) last.message = '';
      if (isObj(last.extra) && isObj(last.extra.gate)) delete last.extra.gate;
    }
  }

  const t0 = steps.map((s) => Date.parse(typeof s.timestamp === 'string' ? s.timestamp : '')).find(Number.isFinite);
  let firstUser = true;
  for (const s of steps) {
    const ts = Date.parse(typeof s.timestamp === 'string' ? s.timestamp : '');
    if (t0 !== undefined && Number.isFinite(ts)) s.timestamp = new Date(v.startMs + (ts - t0) * v.pace).toISOString();
    // The step's own times (and its tool results') move with its timestamp, so the view's bars match the list.
    if (t0 !== undefined) {
      const shift = (extra: unknown) => {
        if (!isObj(extra)) return;
        for (const key of ['started_at', 'ended_at']) {
          const at = Date.parse(typeof extra[key] === 'string' ? (extra[key] as string) : '');
          if (Number.isFinite(at)) extra[key] = new Date(v.startMs + (at - t0) * v.pace).toISOString();
        }
        if (typeof extra.duration_ms === 'number') extra.duration_ms = Math.round(extra.duration_ms * v.pace);
      };
      shift(s.extra);
      const results = isObj(s.observation) && Array.isArray(s.observation.results) ? s.observation.results : [];
      for (const r of results) if (isObj(r)) shift(r.extra);
    }
    if (isObj(s.metrics)) {
      const m = s.metrics;
      m.prompt_tokens = scaleInt(m.prompt_tokens, v.usage);
      m.completion_tokens = scaleInt(m.completion_tokens, v.usage);
      m.cached_tokens = scaleInt(m.cached_tokens, v.usage);
      m.cost_usd = scaleNum(m.cost_usd, v.usage);
    }
    if (s.source === 'user' && firstUser) {
      firstUser = false;
      if (v.wording && typeof s.message === 'string') s.message = v.wording;
    }
    // Spans without content keep that a message was there, not what it said.
    if (v.redact) {
      if (typeof s.message === 'string' && s.message) s.message = TRACES_LIST_REDACTED_MESSAGE;
      if (typeof s.reasoning_content === 'string') s.reasoning_content = '';
    }
  }
  doc.steps = steps;
  const origId = typeof doc.session_id === 'string' && doc.session_id ? doc.session_id : 'ses';
  const suffix = seedOf(runId).toString(16).padStart(4, '0').slice(-4);
  doc.session_id = origId.length <= 16 ? `${origId.replace(/_[0-9a-f]{4}$/i, '')}_${suffix}` : `${origId.slice(0, -4)}${suffix}`;
  if (isObj(doc.final_metrics)) {
    if (cut) {
      delete doc.final_metrics;
    } else {
      const f = doc.final_metrics;
      for (const key of ['total_prompt_tokens', 'total_completion_tokens', 'total_cached_tokens']) f[key] = scaleInt(f[key], v.usage);
      f.total_cost_usd = scaleNum(f.total_cost_usd, v.usage);
    }
  }
  return doc;
}

function toListRun(app: string, env: AgentEnvironmentBinding, telemetry: EnvTelemetry, runId: string, model: AtifModel, startedAt: number, redacted: boolean): ListRun {
  const row = traceListRow(runId, model, { source: telemetry.source, startedAt, redacted });
  return { ...traceListItem(app, row, env.id), model };
}

async function fixtureRaw(fixture: TraceFixture, ingest: TraceIngest): Promise<AtifRaw | null> {
  const text = await loadFixtureText(fixture.file);
  if (text === null) return null;
  if (fixture.format === 'atif') {
    try {
      const parsed: unknown = JSON.parse(text);
      return isObj(parsed) && Array.isArray(parsed.steps) ? (parsed as AtifRaw) : null;
    } catch {
      return null;
    }
  }
  const convert = ingest[fixture.format];
  if (!convert) return null;
  try {
    return convert(text);
  } catch {
    return null;
  }
}

function buildRun(app: string, env: AgentEnvironmentBinding, telemetry: EnvTelemetry, k: number, minutesAgo: number, fixture: TraceFixture, raw: AtifRaw, anchorMs: number): ListRun | null {
  const runId = sampleRunId(env.id, k, fixture.file);
  const v = variationFor(app, env, telemetry, k, fixture.file, minutesAgo, anchorMs);
  const result = analyze(varyRaw(raw, runId, v));
  if (!result.ok) return null;
  return toListRun(app, env, telemetry, runId, result.model, result.model.summary.start ?? v.startMs, v.redact);
}

/**
 * One environment's sample runs over the last 7 days, newest first. None for an environment that
 * is not deployed or that you cannot read, or for an agent with no fixtures (or none it can read).
 */
export async function listSampleRuns(app: string, env: AgentEnvironmentBinding, telemetry: EnvTelemetry, ingest: TraceIngest, anchorMs = ANCHOR_MS): Promise<ListRun[]> {
  if (env.state === 'not-deployed' || telemetry.denied) return [];
  const fixtures = fixturesFor(app);
  const raws = await Promise.all(fixtures.map((f) => fixtureRaw(f, ingest)));
  const usable = fixtures.map((f, i) => ({ fixture: f, raw: raws[i] })).filter((x): x is { fixture: TraceFixture; raw: AtifRaw } => x.raw !== null);
  if (!usable.length) return [];
  const offsets = startOffsets(app, env.id, RUNS_PER_TIER[env.tier]);
  return offsets
    .map((minutesAgo, k) => {
      const { fixture, raw } = usable[k % usable.length];
      return buildRun(app, env, telemetry, k, minutesAgo, fixture, raw, anchorMs);
    })
    .filter((r): r is ListRun => r !== null);
}

/** The run a list row opens (`?trace=<runId>`), varied exactly as the list varied it. */
export async function loadSampleRun(app: string, runId: string, ingest: TraceIngest, anchorMs = ANCHOR_MS): Promise<ListRun | null> {
  const id = parseSampleRunId(runId);
  if (!id) return null;
  const env = agentEnvironments({ app, deployments: [], deployedRevision: null }).find((e) => e.id === id.envId);
  const fixture = fixturesFor(app).find((f) => f.file === id.file);
  if (!env || !fixture) return null;
  const telemetry = envTelemetry(env, false, app);
  const offsets = startOffsets(app, env.id, Math.max(RUNS_PER_TIER[env.tier], id.k + 1));
  const raw = await fixtureRaw(fixture, ingest);
  if (!raw) return null;
  return buildRun(app, env, telemetry, id.k, offsets[id.k], fixture, raw, anchorMs);
}
