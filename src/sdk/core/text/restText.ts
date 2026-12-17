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
 * The words a figure's card shows at rest: the line under its figure, or the caption under its closing chart
 * (no provenance at rest, and no repeat of the figure or its unit). It takes typed parts only: the figure's change, one context
 * ("of 358 agents"), and the counts its chart stands for ("343 agents · top agent 16%"). It has no field for how the
 * figure was measured: the basis, the window and the coverage go to the hover card's builder (`provenanceHoverOf` in
 * `platform/metrics/readout/provenanceHover.ts`), which is the one reader of those facts.
 */
import { sdkWarn } from '../kernel/dev.ts';

export interface RestText {
  /** The figure's change against an earlier period, as its own words ("Up 0.5% vs prior 7 days"). */
  change?: string;
  /** One short context that adds to the figure: what it is out of, where, a state, or the card's second figure. */
  context?: string;
  /** The counts the card's chart stands for, in reading order. */
  counts?: readonly (string | null | undefined | false)[];
  /**
   * Optional primary figure displayed beside or above this rest line. When passed, `restTextOf` checks
   * that the subtext neither repeats the figure nor is redundant, and warns via `sdkWarn` on redundant copy.
   */
  figure?: string;
  /**
   * Optional card header/title displayed above `figure`. Enables title-aware redundancy checks (for example,
   * zero-count restatements like "No turns in the last 24 h" under "Turns (24 h)" = 0).
   */
  title?: string;
}

export interface FigureRepeatMatch {
  figure: string;
  subtext: string;
}

export interface HeaderUnitRepeatMatch {
  title: string;
  figure: string;
  unit: string;
}

export type RedundantSubtextKind = 'repeats-figure' | 'outcome-partition' | 'generic-scope' | 'zero-restatement';

export interface RedundantSubtextMatch {
  title: string;
  figure: string;
  subtext: string;
  reason: RedundantSubtextKind;
}

const SEPARATOR = ', ';
const UNMEASURED = new Set(['-', '\u2013', '\u2014']);
/**
 * A numeric figure with optional leading currency symbol and optional trailing compact/percent/unit token
 * (e.g. "2", "1,200", "$4.10", "$2.86k", "1.1M", "97.4%", "5.1 s", "420ms", "0.4 pts").
 */
const FIGURE_NUM = /^([$€£¥])?(\d[\d,]*(?:\.\d+)?)\s*(%|ms|s|pts|usd|[kmb])?$/i;
/** A numeric figure with a trailing counted word (e.g. "3 agents", "1,252 people"). */
const FIGURE_WITH_WORD = /^([$€£¥])?(\d[\d,]*(?:\.\d+)?)\s+([a-z]{2,})$/i;
/** A figure string (including compact suffixes like "1.2K") followed by a trailing counted noun word. */
const FIGURE_TRAILING_NOUN = /^([$€£¥]?\d[\d,]*(?:\.\d+)?[kmb]?)\s+([a-z]{2,})$/i;
const PLAIN_INTEGER = /^(\d[\d,]*)(?:\s+[a-z]{2,})?$/i;
const LEADING_WITH_UNIT = /^([$€£¥])?(\d[\d,]*(?:\.\d+)?)\s*(%|ms|s|pts|usd|[kmb])(?=$|[\s,;:·\u00b7)]|\.(?:\s|$))/i;
const LEADING_PLAIN = /^([$€£¥])?(\d[\d,]*(?:\.\d+)?)(?=$|[\s,;:·\u00b7)]|\.(?:\s|$))/;
const TITLE_SELECTORS = '[data-acc-status-title], [data-sdk-part="tile-group-title"], [data-sdk-part="scorecard-title"]';
const FIGURE_SELECTORS = '[data-acc-status-figure], .display-medium, .headline-large, .headline-medium, .headline-small';
const UNIT_SELECTORS = '[data-acc-status-unit], [data-sdk-part="scorecard-unit"]';
const SUBTEXT_SELECTORS = '[data-acc-status-detail], .body-small.text-ui-on-surface-variant, .body-medium.text-ui-on-surface-variant';
const SUBTEXT_EXCLUDED =
  '[data-acc-status-head], [data-sdk-part="tile-group-title"], [data-sdk-part="scorecard-title"], [data-acc-status-unit], [data-sdk-part="scorecard-unit"], [data-acc-status-trend], [data-acc-status-footer], [data-acc-status-footer-chart], [data-acc-status-foot], [data-acc-status-spark], [aria-hidden="true"]';

/** Measurement abbreviations/quantiles that carry unit information rather than repeating a counted object noun. */
const MEASUREMENT_UNITS = new Set([
  'ms',
  'us',
  'ns',
  'kb',
  'mb',
  'gb',
  'tb',
  'pb',
  'usd',
  'eur',
  'gbp',
  'jpy',
  'pts',
  'pt',
  'bps',
  'rps',
  'qps',
  'tpm',
  'rpm',
  'p50',
  'p90',
  'p95',
  'p99',
]);

/** Irregular English singular/plural pairs for UI noun matching. */
const IRREGULAR_SINGULARS: Readonly<Record<string, string>> = {
  people: 'person',
  children: 'child',
  indices: 'index',
  indexes: 'index',
  statuses: 'status',
  entries: 'entry',
  replies: 'reply',
  queries: 'query',
  retries: 'retry',
  policies: 'policy',
  proxies: 'proxy',
  categories: 'category',
  latencies: 'latency',
  memories: 'memory',
};

/** Outcome labels used in arithmetic ok/failed splits that sum back to a card's total count. */
const OUTCOME_WORDS = new Set([
  'ok',
  'succeeded',
  'success',
  'passed',
  'pass',
  'delivered',
  'reachable',
  'ready',
  'healthy',
  'failed',
  'fail',
  'error',
  'errors',
  'undelivered',
  'refused',
  'denied',
  'unreachable',
  'offline',
]);

const GENERIC_SCOPE_PATTERNS: readonly RegExp[] = [
  /^across\s+(?:every|all)\s+[a-z][a-z\s-]*\.?$/i,
  /^across\s+the\s+(?:entire\s+)?(?:fleet|board|workspace|platform)\.?$/i,
  /^(?:all|every)\s+channels?\.?$/i,
];

const ZERO_POSITIVE_INVERSE =
  /^(?:every|all)\s+[a-z][a-z\s-]*\s+(?:delivered|succeeded|passed|healthy|ready|reachable|ok|sent|completed)\.?$/i;
const ZERO_NONE_YET = /^none\s+yet\.?$/i;
const ZERO_NO_NOUN = /^no\s+([a-z]{2,})\s+(?:in\s+the\s+last\b|yet\b|today\b|found\b|recorded\b|logged\b)/i;
const PROVENANCE_HOVER_CONTEXT = /\b(?:of\s+\w+|prior|last\s+\d)/i;

const cleanSpaces = (raw: string) => raw.replace(/\u00a0/g, ' ').trim();
const normalizeDigits = (raw: string) => raw.replace(/,/g, '');

function normalizeNoun(raw: string): string {
  const w = raw.toLowerCase();
  if (w in IRREGULAR_SINGULARS) return IRREGULAR_SINGULARS[w];
  if (w.length > 3 && /[^aeiou]ies$/.test(w)) return `${w.slice(0, -3)}y`;
  if (w.length > 4 && /(?:ch|sh|x|z)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 2 && w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is')) {
    return w.slice(0, -1);
  }
  return w;
}

function titleWordStems(title: string): Set<string> {
  const words = title.toLowerCase().match(/[a-z]{2,}/g) ?? [];
  return new Set(words.map(normalizeNoun));
}

function extractFigureCountedUnit(value: string, unit?: string): { bareValue: string; unitWord: string; fromUnitProp: boolean } | null {
  const val = cleanSpaces(value);
  const u = unit ? cleanSpaces(unit) : '';
  if (u) {
    if (/^[a-z]{2,}$/i.test(u) && !MEASUREMENT_UNITS.has(u.toLowerCase())) {
      return { bareValue: val, unitWord: u, fromUnitProp: true };
    }
    return null;
  }
  const match = FIGURE_TRAILING_NOUN.exec(val);
  if (!match) return null;
  const [, bareValue, unitWord] = match;
  if (MEASUREMENT_UNITS.has(unitWord.toLowerCase())) return null;
  return { bareValue, unitWord, fromUnitProp: false };
}

function parsePlainInteger(figure: string): number | null {
  const m = PLAIN_INTEGER.exec(cleanSpaces(figure));
  if (!m) return null;
  const n = Number(normalizeDigits(m[1]));
  return Number.isFinite(n) ? n : null;
}

function matchLeadingFigure(figure: string, subtext: string): number {
  const fig = cleanSpaces(figure);
  const sub = cleanSpaces(subtext);
  if (!fig || !sub || UNMEASURED.has(fig)) return -1;
  if (sub.toLowerCase() === fig.toLowerCase()) return sub.length;
  const parsed = FIGURE_NUM.exec(fig);
  if (parsed) {
    const [, figCur = '', figDigits, figUnit = ''] = parsed;
    const unit = figUnit.toLowerCase();
    const lead = unit ? LEADING_WITH_UNIT.exec(sub) : LEADING_PLAIN.exec(sub);
    if (lead) {
      const [matched, subCur = '', subDigits, subUnit = ''] = lead;
      if (subCur === figCur && normalizeDigits(subDigits) === normalizeDigits(figDigits) && subUnit.toLowerCase() === unit) {
        return matched.length;
      }
    }
    if (!figCur && !unit && figDigits.includes('.')) {
      const figNum = Number(normalizeDigits(figDigits));
      const pctLead = LEADING_WITH_UNIT.exec(sub);
      if (
        pctLead &&
        !pctLead[1] &&
        pctLead[3]?.toLowerCase() === '%' &&
        Number.isFinite(figNum) &&
        figNum >= 0 &&
        figNum <= 1 &&
        Math.round(figNum * 100) === Math.round(Number(normalizeDigits(pctLead[2])))
      ) {
        return pctLead[0].length;
      }
    }
    return -1;
  }
  const withWord = FIGURE_WITH_WORD.exec(fig);
  if (withWord && !MEASUREMENT_UNITS.has(withWord[3].toLowerCase())) {
    const [, figCur = '', figDigits] = withWord;
    const lead = LEADING_PLAIN.exec(sub);
    if (!lead) return -1;
    const [matched, subCur = '', subDigits] = lead;
    if (subCur !== figCur) return -1;
    if (normalizeDigits(subDigits) !== normalizeDigits(figDigits)) return -1;
    return matched.length;
  }
  return -1;
}

function isOutcomePartition(figure: string, subtext: string): boolean {
  const total = parsePlainInteger(figure);
  if (total === null || total <= 0) return false;
  const parts = cleanSpaces(subtext)
    .split(/\s*[\u00b7·/,]\s*/)
    .filter(Boolean);
  if (parts.length < 2) return false;
  let sum = 0;
  for (const part of parts) {
    const m = /^(\d[\d,]*)\s+([a-z]+)$/i.exec(part);
    if (!m) return false;
    if (!OUTCOME_WORDS.has(m[2].toLowerCase())) return false;
    sum += Number(normalizeDigits(m[1]));
  }
  return sum === total;
}

function isGenericScopeFiller(subtext: string): boolean {
  const s = cleanSpaces(subtext);
  return GENERIC_SCOPE_PATTERNS.some((re) => re.test(s));
}

function isZeroRestatement(title: string, figure: string, subtext: string): boolean {
  if (parsePlainInteger(figure) !== 0) return false;
  const s = cleanSpaces(subtext);
  if (ZERO_POSITIVE_INVERSE.test(s) || ZERO_NONE_YET.test(s)) return true;
  const noNoun = ZERO_NO_NOUN.exec(s);
  if (noNoun && titleWordStems(title).has(normalizeNoun(noNoun[1]))) return true;
  return false;
}

/**
 * Whether `figure` (its `value` or optional `unit`) repeats a counted noun already named in `title`,
 * e.g. `"People reached (24 h)"` + `"1,252 people"`, `"Published agents"` + `"3 agents"`,
 * `"Turns (24 h)"` + `"5,215 turns"`, `"Undelivered replies (24 h)"` + `"0 replies"`.
 * Returns the redundant unit word when matched, or `null` when clean.
 */
export function figureRepeatsHeaderUnit(title: string, value: string, unit?: string): string | null {
  if (!cleanSpaces(title)) return null;
  const extracted = extractFigureCountedUnit(value, unit);
  if (!extracted) return null;
  return titleWordStems(title).has(normalizeNoun(extracted.unitWord)) ? extracted.unitWord : null;
}

/**
 * Strips a redundant counted unit from `value` or `unit` when that noun is already named in `title`.
 * Leaves non-redundant units (`p50`, `s`, `%`, `users` under `"Active reach"`) intact.
 */
export function stripRedundantFigureUnit(title: string, value: string, unit?: string): { value: string; unit?: string } {
  const cleanTitle = cleanSpaces(title);
  if (!cleanTitle) return { value, ...(unit ? { unit } : {}) };
  const stems = titleWordStems(cleanTitle);
  const u = unit ? cleanSpaces(unit) : '';
  if (u) {
    if (/^[a-z]{2,}$/i.test(u) && !MEASUREMENT_UNITS.has(u.toLowerCase()) && stems.has(normalizeNoun(u))) {
      return { value };
    }
    return { value, unit };
  }
  const extracted = extractFigureCountedUnit(value);
  if (extracted && stems.has(normalizeNoun(extracted.unitWord))) {
    return { value: extracted.bareValue };
  }
  return { value };
}

/** Developer-facing SDK warning message for a figure unit that repeats its header. */
export function sdkHeaderUnitRepeatWarning(owner: string, title: string, figure: string, unit: string): string {
  return `${owner}: figure "${figure}" repeats unit "${unit}" already named in header "${title}"; omit the redundant unit from the figure ([figure unit no header repeat]).`;
}

/**
 * Whether `subtext` redundantly repeats `figure`.
 *
 * Returns `true` when `subtext` equals `figure` or opens with the same figure token (e.g. `"2"` + `"2 agents with issues"`,
 * `"3 agents"` + `"3 reachable now"`, `"$4.10"` + `"$4.10 of $20.00"`). Returns `false` for denominators (`"4"` + `"of 4 agents"`),
 * distinct contexts (`"2"` + `"in 2 projects"`), sub-counts that differ from the figure (`"5"` + `"2 in last 7 days"`),
 * ordinals/durations (`"2nd"`, `"2d ago"`), mismatched units (`"2"` vs `"2%"`), and unmeasured dashes (`"–"`).
 */
export function repeatsFigure(figure: string, subtext: string): boolean {
  return matchLeadingFigure(figure, subtext) >= 0;
}

/**
 * Classifies redundant subtext on a figure card:
 * - `'outcome-partition'`: ok/failed split whose counts sum back to the hero figure (`"5193 ok · 22 failed"` under `"5,215"`)
 * - `'repeats-figure'`: subtext opening with the hero figure (`"3 reachable now"` under `"3"`)
 * - `'generic-scope'`: tautological universal scope filler (`"Across every channel"`)
 * - `'zero-restatement'`: restating a `0` count in words (`"Every reply delivered"`, `"None yet"`, `"No turns in the last 24 h"`)
 *
 * Returns `null` when the subtext adds non-redundant context.
 */
export function redundantSubtextReason(title: string, figure: string, subtext: string): RedundantSubtextKind | null {
  const s = cleanSpaces(subtext);
  if (!s) return null;
  if (isOutcomePartition(figure, s)) return 'outcome-partition';
  if (repeatsFigure(figure, s)) return 'repeats-figure';
  if (isGenericScopeFiller(s)) return 'generic-scope';
  if (isZeroRestatement(title, figure, s)) return 'zero-restatement';
  return null;
}

/**
 * Checks whether a hover-card bullet carries redundant figure-card copy that should be omitted outright rather than
 * moved into a hover tooltip. Permits provenance coverage bullets (`"343 of 354 agents measured"`).
 */
export function redundantHoverBulletReason(title: string, figure: string, bulletText: string): RedundantSubtextKind | null {
  const s = cleanSpaces(bulletText);
  if (!s) return null;
  if (isOutcomePartition(figure, s)) return 'outcome-partition';
  if (isGenericScopeFiller(s)) return 'generic-scope';
  if (isZeroRestatement(title, figure, s)) return 'zero-restatement';
  if (repeatsFigure(figure, s) && !PROVENANCE_HOVER_CONTEXT.test(s)) return 'repeats-figure';
  return null;
}

/**
 * Sanitizes an external extension scorecard's `detail` string at the boundary:
 * drops redundant subtext outright (never moves it to a hover tooltip) and leaves non-redundant context intact.
 */
export function sanitizeRedundantSubtext(title: string, figure: string, subtext: string): string | undefined {
  const s = cleanSpaces(subtext);
  if (!s) return undefined;
  return redundantSubtextReason(title, figure, s) === null ? subtext : undefined;
}

/**
 * Strips a redundant leading `figure` from `subtext` when an external string (such as a hub or extension status reason)
 * opens with the card's own hero figure. Leaves non-redundant strings unchanged.
 */
export function stripLeadingFigure(figure: string, subtext: string): string {
  const sub = cleanSpaces(subtext);
  const len = matchLeadingFigure(figure, sub);
  if (len < 0) return subtext;
  return sub.slice(len).replace(/^[\s,;:·\u00b7]+/, '');
}

/** Developer-facing SDK warning message for a subtext that repeats its hero figure. */
export function sdkFigureRepeatWarning(owner: string, figure: string, subtext: string): string {
  return `${owner}: subtext "${subtext}" repeats the hero figure "${figure}"; omit the repeated figure from the subtext ([figure subtext no repeat]).`;
}

/** Developer-facing SDK warning message for redundant figure subtext. */
export function sdkRedundantSubtextWarning(
  owner: string,
  figure: string,
  text: string,
  reason: RedundantSubtextKind,
  surface: 'subtext' | 'hover' = 'subtext',
): string {
  if (reason === 'repeats-figure' && surface === 'subtext') {
    return sdkFigureRepeatWarning(owner, figure, text);
  }
  const slot = surface === 'hover' ? 'hover bullet' : 'subtext';
  return `${owner}: ${slot} "${text}" on figure "${figure}" is redundant (${reason}); omit it at rest and do not move it into the hover tooltip ([figure subtext no redundant]).`;
}

function readTitleFrom(container: Element, figEl: Element): string {
  const explicit = container.querySelector(TITLE_SELECTORS);
  if (explicit) return cleanSpaces(explicit.textContent ?? '');
  for (const el of container.querySelectorAll('.body-small, h2, h3, h4')) {
    if (el === figEl || figEl.contains(el)) continue;
    if (el.compareDocumentPosition(figEl) & Node.DOCUMENT_POSITION_FOLLOWING) {
      const text = cleanSpaces(el.textContent ?? '');
      if (text) return text;
    }
  }
  return '';
}

function readFigurePartsFrom(container: Element): { figEl: Element; value: string; unit?: string; fullFigure: string } | null {
  const figEl = container.querySelector(FIGURE_SELECTORS);
  if (!figEl) return null;
  const unitEl = container.querySelector(UNIT_SELECTORS);
  const unit = unitEl ? cleanSpaces(unitEl.textContent ?? '') : '';
  let value: string;
  if (unitEl && figEl.contains(unitEl)) {
    const clone = figEl.cloneNode(true) as Element;
    for (const u of clone.querySelectorAll(UNIT_SELECTORS)) u.remove();
    value = cleanSpaces(clone.textContent ?? '');
  } else {
    value = cleanSpaces(figEl.textContent ?? '');
  }
  if (!value || UNMEASURED.has(value)) return null;
  const fullFigure = unit ? `${value} ${unit}` : value;
  return { figEl, value, ...(unit ? { unit } : {}), fullFigure };
}

/**
 * Inspects a rendered metric card or stat tile container and returns a match when its hero figure or unit repeats a
 * counted noun already named in its header, or `null` when clean.
 */
export function elementRepeatsHeaderUnit(container: Element): HeaderUnitRepeatMatch | null {
  const parts = readFigurePartsFrom(container);
  if (!parts) return null;
  const title = readTitleFrom(container, parts.figEl);
  if (!title) return null;
  const hit = figureRepeatsHeaderUnit(title, parts.value, parts.unit);
  return hit ? { title, figure: parts.fullFigure, unit: hit } : null;
}

/**
 * Inspects a rendered metric card or stat tile container and returns the first subtext that redundantly repeats its
 * hero figure, or `null` when clean.
 */
export function elementRepeatsFigure(container: Element): FigureRepeatMatch | null {
  const parts = readFigurePartsFrom(container);
  if (!parts) return null;

  const candidates = [...container.querySelectorAll(SUBTEXT_SELECTORS)];
  for (const el of candidates) {
    if (el === parts.figEl || parts.figEl.contains(el)) continue;
    if (el.closest(SUBTEXT_EXCLUDED)) continue;
    if (el.querySelector('[data-acc-status-trend], [data-acc-status-detail]')) continue;
    // Skip eyebrow titles that appear before the hero figure in document order (unless explicitly marked as detail).
    if (!el.hasAttribute('data-acc-status-detail') && !(parts.figEl.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)) {
      continue;
    }
    const subtext = cleanSpaces(el.textContent ?? '');
    if (subtext && repeatsFigure(parts.fullFigure, subtext)) return { figure: parts.fullFigure, subtext };
  }
  return null;
}

/**
 * Inspects a rendered metric card or stat tile container and returns the first redundant subtext,
 * or `null` when clean.
 */
export function elementHasRedundantSubtext(container: Element): RedundantSubtextMatch | null {
  const parts = readFigurePartsFrom(container);
  if (!parts) return null;
  const title = readTitleFrom(container, parts.figEl);

  const candidates = [...container.querySelectorAll(SUBTEXT_SELECTORS)];
  for (const el of candidates) {
    if (el === parts.figEl || parts.figEl.contains(el)) continue;
    if (el.closest(SUBTEXT_EXCLUDED)) continue;
    if (el.querySelector('[data-acc-status-trend], [data-acc-status-detail]')) continue;
    if (!el.hasAttribute('data-acc-status-detail') && !(parts.figEl.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)) {
      continue;
    }
    const subtext = cleanSpaces(el.textContent ?? '');
    if (!subtext) continue;
    const reason = redundantSubtextReason(title, parts.fullFigure, subtext);
    if (reason) return { title, figure: parts.fullFigure, subtext, reason };
  }
  return null;
}

/**
 * Inspects a rendered metric card, stat tile, or connection node for a redundant positive/healthy green dot.
 * Status dots mark warnings or errors, never healthy/working defaults.
 * A labeled `PageStatusMark` whose words are the tile's own value (such as "All healthy") is excluded;
 * bare green dots (`ToneDot`, unlabeled `PageStatusMark`, `.bg-ui-positive` inside a status mark or header) fail.
 */
export function elementHasPositiveStatusDot(container: Element): boolean {
  const hosts = [...container.querySelectorAll('[data-acc-status-mark], [data-acc-status-head], [data-connection-node]')];
  if (container.matches('[data-acc-status-mark], [data-acc-status-head], [data-connection-node]')) hosts.push(container);
  for (const host of hosts) {
    if (host.querySelector('[data-tone="positive"], .bg-ui-positive')) return true;
  }
  for (const el of container.querySelectorAll('[data-tone="positive"]')) {
    if (cleanSpaces(el.textContent ?? '') === '') return true;
  }
  for (const dot of container.querySelectorAll('.bg-ui-positive')) {
    if (dot.closest('[data-acc-status-trend], [data-acc-status-footer], [data-acc-status-footer-chart]')) continue;
    const owner = dot.closest('[data-tone]');
    if (owner && cleanSpaces(owner.textContent ?? '') !== '') continue;
    if (cleanSpaces(dot.textContent ?? '') === '') return true;
  }
  return false;
}

/**
 * Inspects a rendered Key metrics or KPI scorecard cell for consistent Key metrics text styling:
 * Body S muted title (`body-small`), Display M tabular hero figure
 * (`display-medium` + `tabular-nums`, never `headline-small` / `ACC_CARD_FIGURE`), and Body S muted inline
 * subtext (`body-small`, never `body-medium` / `ACC_CARD_MUTED`). Returns a diagnostic fault or `null`.
 */
export function elementKeyMetricTypographyFault(container: Element): string | null {
  const figEl = container.querySelector(FIGURE_SELECTORS);
  if (!figEl) return null;
  if (!figEl.classList.contains('display-medium')) {
    return `hero figure must use Display M (display-medium, ACC_STATUS_FIGURE_XL), got "${figEl.className}"`;
  }
  if (!figEl.classList.contains('tabular-nums')) {
    return `hero figure must use tabular-nums, got "${figEl.className}"`;
  }
  const titleEl = container.querySelector(TITLE_SELECTORS);
  if (titleEl && !titleEl.classList.contains('body-small')) {
    return `metric title must use Body S (body-small, ACC_STATUS_TITLE), got "${titleEl.className}"`;
  }
  for (const detailEl of container.querySelectorAll('[data-acc-status-detail]')) {
    if (!detailEl.classList.contains('body-small')) {
      return `metric subtext must use Body S (body-small, ACC_STATUS_SUB), got "${detailEl.className}"`;
    }
  }
  for (const el of container.querySelectorAll('.body-medium.text-ui-on-surface-variant')) {
    if (el === figEl || figEl.contains(el)) continue;
    if (el.closest(SUBTEXT_EXCLUDED)) continue;
    if (figEl.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) {
      return `metric subtext must use Body S (body-small, ACC_STATUS_SUB), not Body M ("${el.className}")`;
    }
  }
  return null;
}

/** Formats the dev warning emitted when a card or connection node draws a redundant positive/green status dot. */
export function sdkPositiveStatusDotWarning(owner: string): string {
  return `[no redundant status dot] ${owner}: omit positive/green status dots on metric cards, scorecards, and connected pipeline nodes; reserve status dots for warnings and errors.`;
}

/** Formats the dev warning emitted when a Key metrics or scorecard cell drifts from Key metrics text styling. */
export function sdkKeyMetricTypographyWarning(owner: string, fault: string): string {
  return `[key metric typography] ${owner}: ${fault}.`;
}

/** The rest line of a card, its parts joined in one order (change, context, counts); an empty part draws nothing. */
export function restTextOf({ change, context, counts = [], figure, title = '' }: RestText): string {
  const text = [change, context, ...counts].filter((t): t is string => typeof t === 'string' && t.trim() !== '').join(SEPARATOR);
  if (figure && text) {
    const reason = redundantSubtextReason(title, figure, text);
    if (reason) {
      sdkWarn(sdkRedundantSubtextWarning('restTextOf', figure, text, reason));
    }
  }
  return text;
}
