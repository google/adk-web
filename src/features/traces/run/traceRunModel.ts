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
 * The core run page's pure model: what each slot draws for one run, after strict gating
 * (contract.ts). Core slots come first, then whatever the resolved lenses and platform
 * contributions declare. Nothing undeclared and nothing empty is returned, so a view that maps
 * these lists never draws an empty section, an "N/A" or a disabled control.
 */
import { fmtTokens } from '../atif/analyze.ts';
import type { AtifModel, AtifPricingMetadata } from '../../../platform/traces/atifModel.ts';
import { isIncomplete } from '../atif/outlineDoc.ts';
import {
  routeToText,
  runSpanMeta,
  stepExtra,
  type AtifGate,
  type FactRow,
  type RailRow,
  type Segment,
  type StepRange,
  type TimelineMark,
} from '../../../platform/traces/contract.ts';
import { lensForSpan, type ResolvedTraceLens, type TraceContributions } from '../registry.ts';
import { duration } from '../../../platform/core/format.ts';
import type { TileHover } from '../../../sdk/patterns/tile-group/TileGroup.tsx';
import { factsFor } from '../../../platform/core/agentFacts.ts';
import { vizAllocateCategorical, type CategoricalToken } from '../../../ui/shared/dataviz/viz.ts';
import {
  TRAJ_NOT_RECORDED,
  TRACES_GATE_APPROVED,
  TRACES_GATE_BY,
  TRACES_GATE_CHANNELS,
  TRACES_GATE_DENIED,
  TRACES_GATE_WAITING,
  TRACES_KPI_CACHED,
  TRACES_KPI_COST,
  TRACES_KPI_COST_ESTIMATED,
  TRACES_KPI_COST_ESTIMATED_FALLBACK,
  TRACES_KPI_COST_MIXED,
  TRACES_KPI_COST_MIXED_FALLBACK,
  TRACES_KPI_COST_REPORTED,
  TRACES_KPI_DURATION,
  TRACES_KPI_ERRORS,
  TRACES_KPI_ESTIMATED,
  TRACES_KPI_STEPS,
  TRACES_KPI_TOKENS,
  TRACES_KPI_TURNS,
  TRACES_KPI_TURNS_ONE,
  TRACES_RAIL_ERROR_ROW,
  TRACES_RAIL_ERRORS,
  TRACES_WAIT_HOURS,
  TRACES_WAIT_MINUTES,
  TRACES_WAIT_UNDER_MINUTE,
} from '../../../copy.ts';

/** Fills `{key}` placeholders in a copy template. */
export const fillCopy = (template: string, values: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (_, k: string) => (k in values ? String(values[k]) : ''));

/* Formatting */

export const fmtCost = (usd: number | null | undefined): string => {
  if (usd === null || usd === undefined || !Number.isFinite(usd)) return TRAJ_NOT_RECORDED;
  if (!usd) return '$0';
  return usd >= 0.01 ? `$${usd.toFixed(2)}` : `$${usd.toFixed(4)}`;
};

export { fmtTokens };

/** "30 Oct, 13:40": the run's start in the meta line. */
export const fmtWhen = (ms: number): string => {
  const d = new Date(ms);
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
};

export const fmtClock = (ms: number | null): string =>
  ms === null ? '' : new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** A gate's wait, rounded the way a person says it (as the lenses do): "under a minute", "4 min", "1 h 5 min". */
const fmtWait = (ms: number | undefined): string => {
  const sec = Math.max(0, Math.round((ms ?? 0) / 1000));
  if (sec < 60) return TRACES_WAIT_UNDER_MINUTE;
  const min = Math.round(sec / 60);
  return min < 60 ? fillCopy(TRACES_WAIT_MINUTES, { n: min }) : fillCopy(TRACES_WAIT_HOURS, { h: Math.floor(min / 60), m: min % 60 });
};

const channelName = (via: string | undefined) => (via ? (TRACES_GATE_CHANNELS[via.toLowerCase()] ?? via) : '');

/* KPIs */

export interface KpiCard {
  id: string;
  label: string;
  figure: string;
  support?: string;
  hover?: TileHover;
  /** The contributing module, for lens KPIs. */
  contributor?: string;
}

function costCardSupport(pricing: AtifPricingMetadata | undefined): string | undefined {
  if (!pricing) return undefined;
  const fb = Boolean(pricing.fallback);
  if (pricing.source === 'reported') return TRACES_KPI_COST_REPORTED;
  if (pricing.source === 'mixed') return fb ? TRACES_KPI_COST_MIXED_FALLBACK : TRACES_KPI_COST_MIXED;
  return fb ? TRACES_KPI_COST_ESTIMATED_FALLBACK : TRACES_KPI_COST_ESTIMATED;
}

/** Core's five numbers (plan 2b), then the lenses' declared KPIs that have a value. */
export function kpiCards(model: AtifModel, lenses: readonly ResolvedTraceLens[]): KpiCard[] {
  const s = model.summary;
  const turns = model.turns.length;
  const tokens = s.measured ? s.tokens + s.estimatedTokens : s.estimatedTokens;
  const cost = s.cost + s.estimatedCost;
  const costSupport = s.hasCost ? costCardSupport(s.pricing) : undefined;
  const cards: KpiCard[] = [
    { id: 'steps', label: TRACES_KPI_STEPS, figure: s.steps.toLocaleString('en-US'), support: turns === 1 ? TRACES_KPI_TURNS_ONE : fillCopy(TRACES_KPI_TURNS, { count: turns }) },
    {
      id: 'tokens',
      label: TRACES_KPI_TOKENS,
      figure: !s.measured ? `~${fmtTokens(tokens)}` : fmtTokens(tokens),
      // Core shows the cache share on the card face; estimation provenance moves to HoverCard.
      support: s.cached > 0 && s.cachedShare !== null ? fillCopy(TRACES_KPI_CACHED, { pct: Math.round(s.cachedShare * 100) }) : undefined,
      ...(!s.measured ? { hover: { title: TRACES_KPI_TOKENS, bullets: [TRACES_KPI_ESTIMATED] } } : {}),
    },
    {
      id: 'cost',
      label: TRACES_KPI_COST,
      figure: fmtCost(s.hasCost ? cost : null),
      ...(costSupport ? { hover: { title: TRACES_KPI_COST, bullets: [costSupport] } } : {}),
    },
    { id: 'duration', label: TRACES_KPI_DURATION, figure: duration(s.duration) },
    { id: 'errors', label: TRACES_KPI_ERRORS, figure: String(model.errors.length) },
  ];
  // Dedupe only identical peak-context cards emitted by overlapping lenses; never drop distinct KPIs.
  const seenPeakContext = new Set<string>();
  for (const lens of lenses) {
    for (const k of lens.kpis ?? []) {
      const v = k.value(model);
      if (!v) continue;
      if (k.id === 'peak-context') {
        const key = `${v.figure}\0${v.support ?? ''}`;
        if (seenPeakContext.has(key)) continue;
        seenPeakContext.add(key);
      }
      cards.push({ id: `${lens.id}:${k.id}`, label: k.label, figure: v.figure, support: v.support, contributor: lens.moduleId });
    }
  }
  return cards;
}

/* Segments and marks */

export interface SegmentRow {
  lensId: string;
  /** The contributing module. */
  contributor: string;
  /** 0: the outer track. 1: the thin inner track, inside the root lens's band that delegated the steps. */
  depth: 0 | 1;
  /** `token` is the hue core allocated for the run (see `allocateHues`). */
  segments: Segment[];
  /** Legend entries in first-appearance order. */
  legend: { key: string; label: string; token: Segment['token'] }[];
}

/**
 * One hue per key across the whole run, so no hue means two things (`vizAllocateCategorical`): a
 * lens's palette vocabulary first (harness phases keep their hue in every run), then the other
 * keys, lens by lens with the root lens first, each keeping its segment token while that hue is
 * free. A key with no hue to ask for, or past eight hues, stays in ink. Keys are `<lensId>:<key>`.
 */
function allocateHues(rows: readonly { lensId: string; segments: readonly Segment[]; palette: Readonly<Record<string, CategoricalToken>> }[]): Map<string, CategoricalToken | null> {
  const groups = new Map<string, { keys: string[]; fixed: Readonly<Record<string, CategoricalToken>>; preferred: Record<string, CategoricalToken> }>();
  for (const row of rows) {
    const g = groups.get(row.lensId) ?? { keys: [], fixed: row.palette, preferred: {} };
    groups.set(row.lensId, g);
    for (const s of row.segments) {
      if (g.keys.includes(s.key)) continue;
      const fixed = Object.hasOwn(row.palette, s.key);
      if (!fixed && !s.token) continue;
      g.keys.push(s.key);
      if (!fixed && s.token) g.preferred[s.key] = s.token;
    }
  }
  const ids = [...groups.keys()];
  const out = new Map<string, CategoricalToken | null>();
  vizAllocateCategorical([...groups.values()]).forEach((hues, k) => {
    for (const [key, token] of Object.entries(hues)) out.set(`${ids[k]}:${key}`, token);
  });
  return out;
}

/**
 * The segment strip. The root lens (the run's own span) draws the outer track over the whole run;
 * every other lens draws over its span scope, on the inner track where a root band covers it (a
 * workflow node that delegated to a harness holds the harness episodes) and on the outer track
 * where none does. Lenses that declare no segments, or return none, draw nothing.
 */
export function segmentRows(
  model: AtifModel,
  lenses: readonly ResolvedTraceLens[],
  scopes: ReadonlyMap<string, StepRange[]>,
  rootKind?: string,
): SegmentRow[] {
  const valid = (segs: Segment[]) => segs.filter((s) => s.end >= s.start && s.start < model.steps.length);
  // The run's own span's lens (`rootLens` in registry.ts, with the root kind already resolved).
  const root = lensForSpan(lenses, runSpanMeta(model, rootKind));
  const rootSegments = root?.segments ? valid(root.segments(model)) : [];
  const raw: { lens: ResolvedTraceLens; depth: 0 | 1; segments: Segment[] }[] = [];
  if (root && rootSegments.length) raw.push({ lens: root, depth: 0, segments: rootSegments });
  for (const lens of lenses) {
    if (lens === root || !lens.segments) continue;
    const scope = scopes.get(lens.id);
    if (!scope?.length) continue;
    const segments = valid(lens.segments(model, scope));
    const covered = (s: Segment) => rootSegments.some((r) => r.start <= s.start && r.end >= s.end);
    const inner = segments.filter(covered);
    const outer = segments.filter((s) => !covered(s));
    if (outer.length) raw.push({ lens, depth: 0, segments: outer });
    if (inner.length) raw.push({ lens, depth: 1, segments: inner });
  }
  const hues = allocateHues(raw.map((r) => ({ lensId: r.lens.id, segments: r.segments, palette: r.lens.palette })));
  return raw.map(({ lens, depth, segments }) => {
    const resolved = segments.map((s) => ({ ...s, token: hues.get(`${lens.id}:${s.key}`) ?? null }));
    const legend: SegmentRow['legend'] = [];
    for (const s of resolved) if (!legend.some((l) => l.key === s.key)) legend.push({ key: s.key, label: lens.segmentLabel?.(s.key) ?? s.key, token: s.token });
    return { lensId: lens.id, contributor: lens.moduleId, depth, segments: resolved, legend };
  });
}

/** A timeline mark placed on a step: at `step`, else the step nearest `at`. */
export interface PlacedMark extends TimelineMark {
  i: number;
  /** The step `until` reaches, for marks that cover a span of time. */
  untilI?: number;
}

function stepNear(model: AtifModel, at: number): number {
  let best = 0;
  let gap = Infinity;
  model.steps.forEach((s, i) => {
    if (s.ts === null) return;
    const d = Math.abs(s.ts - at);
    if (d < gap) {
      gap = d;
      best = i;
    }
  });
  return best;
}

export function placeMarks(model: AtifModel, marks: readonly TimelineMark[]): PlacedMark[] {
  const n = model.steps.length;
  const out: PlacedMark[] = [];
  for (const m of marks) {
    const i = typeof m.step === 'number' ? m.step : typeof m.at === 'number' ? stepNear(model, m.at) : -1;
    if (i < 0 || i >= n) continue;
    out.push({ ...m, i, untilI: typeof m.until === 'number' ? stepNear(model, m.until) : undefined });
  }
  return out;
}

/** The declared lens overlays' marks, each over its lens's span scope. */
function lensMarks(model: AtifModel, lenses: readonly ResolvedTraceLens[], scopes: ReadonlyMap<string, StepRange[]>): TimelineMark[] {
  return lenses.flatMap((lens) => (lens.overlays ?? []).flatMap((o) => o.marks?.(model, scopes.get(lens.id)) ?? []));
}

/** The run's gate, from the first declared overlay that reports one. */
function runGate(model: AtifModel, lenses: readonly ResolvedTraceLens[]): AtifGate | null {
  for (const lens of lenses) for (const o of lens.overlays ?? []) {
    const g = o.gate?.(model);
    if (g) return g;
  }
  return null;
}

export function gateLine(g: AtifGate): string {
  const wait = fmtWait(g.waitedMs);
  if (g.status === 'waiting') {
    // The tool is named once when the command starts with it (`git push …` on `bash` keeps both).
    const what = !g.command ? g.tool : g.command.startsWith(g.tool) ? g.command : `${g.tool} ${g.command}`;
    return fillCopy(TRACES_GATE_WAITING, { what, wait });
  }
  const by = g.by ? fillCopy(TRACES_GATE_BY, { by: g.by }) : '';
  return fillCopy(g.status === 'approved' ? TRACES_GATE_APPROVED : TRACES_GATE_DENIED, { by, via: channelName(g.via), wait });
}

/** The run's kind for the meta line: the first lens that names it. */
export function runLabel(model: AtifModel, lenses: readonly ResolvedTraceLens[], rootKind: string | undefined): string | null {
  const span = runSpanMeta(model, rootKind);
  for (const lens of lenses) {
    const label = lens.runLabel?.(span, model);
    if (label) return label;
  }
  return null;
}

/* Run panel sections (no step open) */

export interface RailSectionView {
  id: string;
  title: string;
  rows: (RailRow & { href?: string })[];
  /** The contributing module or extension; core's sections have none. */
  contributor?: string;
}

/** Core's Errors (when the run has any), then the lenses' declared sections that have rows. */
export function railSections(model: AtifModel, lenses: readonly ResolvedTraceLens[]): RailSectionView[] {
  const out: RailSectionView[] = [];
  if (model.errors.length) {
    out.push({
      id: 'errors',
      title: TRACES_RAIL_ERRORS,
      rows: model.errors.map((i) => {
        const s = model.steps[i];
        return { label: fillCopy(TRACES_RAIL_ERROR_ROW, { step: s.id }), value: s.calls.filter((c) => c.error).map((c) => c.name).join(', ') || undefined, step: i, tone: 'bad' as const };
      }),
    });
  }
  for (const lens of lenses) for (const sec of lens.railSections ?? []) {
    const rows = sec.rows(model);
    if (rows.length) out.push({ id: `${lens.id}:${sec.id}`, title: sec.title, rows, contributor: lens.moduleId });
  }
  return out;
}

/** A platform's run facts as a panel section (titled by its extension); no rows: none. */
export function factSection(extensionId: string, title: string, rows: readonly FactRow[]): RailSectionView | null {
  if (!rows.length) return null;
  return { id: `${extensionId}:facts`, title, contributor: extensionId, rows: rows.map((r) => ({ label: r.label, value: r.value, href: r.href })) };
}

/** Everything the run page draws from contributions, for one run. */
export interface TraceSlots {
  /** Steps are still to be read and a lens that reads tool content is hiding its figures until they are. */
  partial: boolean;
  kpis: KpiCard[];
  segments: SegmentRow[];
  marks: TimelineMark[];
  gate: AtifGate | null;
  rail: RailSectionView[];
  runLabel: string | null;
}

export function traceSlots(model: AtifModel, contributions: TraceContributions, scopes: ReadonlyMap<string, StepRange[]>, rootKind: string | undefined): TraceSlots {
  const all = contributions.lenses;
  // A run opened from its outline has no tool arguments or results yet: a lens that reads them waits for every step.
  const partial = isIncomplete(model) && all.some((l) => l.needsContent);
  const lenses = partial ? all.filter((l) => !l.needsContent) : all;
  return {
    partial,
    kpis: kpiCards(model, lenses),
    segments: segmentRows(model, lenses, scopes, rootKind),
    marks: lensMarks(model, lenses, scopes),
    gate: runGate(model, lenses),
    rail: railSections(model, lenses),
    runLabel: runLabel(model, all, rootKind),
  };
}

/* Graph view model */

export function resolveNodeName(rawNode: string, archetype: string | undefined, app: string): string {
  const facts = factsFor(app);
  if (!facts?.nodes.length || facts.nodes.some((n) => n.name === rawNode)) return rawNode;
  if (archetype) {
    const matches = facts.nodes.filter((n) => n.kind === archetype);
    if (matches.length === 1) return matches[0].name;
  }
  return rawNode;
}

export function transferTargetOf(args: unknown): string {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return '';
  const v = (args as Record<string, unknown>).agent_name;
  return typeof v === 'string' ? v : '';
}

/** The active agent or workflow node at each step of `model`. */
export function stepActors(model: AtifModel, app: string): string[] {
  const root = app || model.summary.agentName || 'agent';
  let current = root;
  const out: string[] = [];
  for (let i = 0; i < model.steps.length; i++) {
    const s = model.steps[i];
    const extra = stepExtra(s);
    let owner = current;
    if (extra.node) owner = resolveNodeName(extra.node, extra.span?.archetype, app);
    else if (extra.transfer?.from) owner = extra.transfer.from;
    else if (extra.span?.agent) owner = extra.span.agent;
    else if (s.source === 'agent' && extra.author) owner = extra.author;
    out.push(owner);
    const callTransfer = s.calls.map((c) => (c.name === 'transfer_to_agent' ? transferTargetOf(c.args) : '')).find(Boolean) ?? '';
    const next = extra.transfer?.to || callTransfer || (extra.route?.to ? resolveNodeName(routeToText(extra.route.to), undefined, app) : '') || owner;
    if (next) current = next;
  }
  return out;
}
