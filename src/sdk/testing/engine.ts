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

// The rule engine behind checkPattern. A pattern is a list of rules; each rule records pass, fail or skip with a
// message and the element it is about. Messages are developer-facing (test output), not user copy.

import { tabbables } from '../core/kernel/dom.ts';
import { describe, isShown } from './aria.ts';
import { press as pressKey, runDirect, settle as settleSteps, type StepRunner } from './input.ts';

export type RuleStatus = 'pass' | 'fail' | 'skip';

/** One rule's result: what a report lists and an agent bridge can read. */
export interface RuleResult {
  /** `<pattern>/<rule>`, like `menu/escape-closes`. */
  id: string;
  title: string;
  status: RuleStatus;
  pass: boolean;
  message: string;
  element: Element | null;
  /** `describe(element)`, for text output. */
  where: string;
}

export interface PatternReport {
  pattern: string;
  passed: boolean;
  results: RuleResult[];
  failures: RuleResult[];
}

export interface CheckPatternOptions {
  /** The element that opens a popup pattern, when the check can't find it from `aria-controls`. */
  trigger?: Element | null;
  /** Wraps each key press and wait, like `(step) => act(step)` in a React test. */
  run?: StepRunner;
  /** Rule ids to leave out, each with its reason in the test. */
  skip?: readonly string[];
  /** Whether rules may activate an item, which runs its action. Defaults to true. */
  activate?: boolean;
  /** Throw one error listing every failure instead of returning the report. Defaults to false. */
  throwOnFailure?: boolean;
}

/** What a rule works with. `shared` carries what earlier rules found (the menu, its trigger). */
export interface RuleContext {
  readonly root: Element;
  readonly doc: Document;
  readonly options: CheckPatternOptions;
  readonly shared: Record<string, unknown>;
  /** Presses a key on the focused element and waits. Focus falling to the page while the widget is open is recorded. */
  press(key: string): Promise<void>;
  settle(): Promise<void>;
  /** Follows a widget element that was re-created (a menu opened again), for the focus-loss check. */
  watch(el: Element | null): void;
  /** Runs a DOM step (a direct focus) through the caller's runner, then waits. */
  step(fn: () => void): Promise<void>;
  pass(message?: string, el?: Element | null): void;
  fail(message: string, el?: Element | null): void;
  skip(message: string): void;
}

export interface PatternRule {
  /** The part after `<pattern>/`, kebab case. */
  id: string;
  title: string;
  /** Rule ids (without the pattern prefix) that must pass first; otherwise this rule is skipped. */
  requires?: readonly string[];
  run(context: RuleContext): void | Promise<void>;
}

export interface PatternDefinition {
  /** The WAI-ARIA Authoring Practices pattern name, like `menu`. */
  name: string;
  /** Finds what the rules need and puts it in `shared`. Returns the element whose openness focus-loss checks watch. */
  locate(context: RuleContext): Element | null;
  rules: readonly PatternRule[];
}

export function formatReport(report: PatternReport): string {
  const lines = report.failures.map((result) => `- ${result.id}: ${result.where}: ${result.message}`);
  return report.passed
    ? `checkPattern("${report.pattern}") passed ${report.results.filter((r) => r.pass).length} rules.`
    : `checkPattern("${report.pattern}") found ${report.failures.length} problem(s):\n${lines.join('\n')}`;
}

/** Runs a pattern's rules in order against a rendered widget. */
export async function runPattern(root: Element, pattern: PatternDefinition, options: CheckPatternOptions = {}): Promise<PatternReport> {
  const doc = root.ownerDocument;
  const run = options.run ?? runDirect;
  const results: RuleResult[] = [];
  const shared: Record<string, unknown> = {};
  let watched: Element | null = null;
  let lost: Element | null = null;
  let current: RuleResult[] = [];
  // Set by `context.skip` during a rule; reset before each rule.
  let skipped: string | null | undefined;

  const record = (status: RuleStatus, message: string, el: Element | null | undefined) =>
    current.push({ id: '', title: '', status, pass: status !== 'fail', message, element: el ?? null, where: describe(el) });

  const context: RuleContext = {
    root,
    doc,
    options,
    shared,
    async press(key) {
      const before = doc.activeElement;
      const widget = watched;
      const wasOpen = !!widget && isShown(widget);
      await pressKey(doc, key, run);
      const after = doc.activeElement;
      const fell = !after || after === doc.body || after === doc.documentElement;
      if (!fell || lost || !widget) return;
      if (!/(^|\+)Tab$/.test(key)) {
        if (isShown(widget)) lost = before ?? root;
        return;
      }
      // Tab moves focus on; landing on the page body while something tabbable follows the widget means it was lost.
      const follows = tabbables(doc.body).some((el) => !widget.contains(el) && (widget.compareDocumentPosition(el) & 4) !== 0);
      if (wasOpen && follows) lost = before ?? root;
    },
    settle: () => settleSteps(run),
    watch(el) {
      watched = el;
    },
    async step(fn) {
      await run(async () => fn());
      await settleSteps(run);
    },
    pass: (message = '', el) => record('pass', message, el),
    fail: (message, el) => record('fail', message, el),
    skip(message) {
      skipped = message;
    },
  };

  watched = pattern.locate(context);
  const passedIds = new Set<string>();
  for (const rule of pattern.rules) {
    const id = `${pattern.name}/${rule.id}`;
    current = [];
    skipped = null;
    const missing = (rule.requires ?? []).filter((need) => !passedIds.has(need));
    if (options.skip?.includes(id)) {
      skipped = 'left out by the caller';
    } else if (missing.length) {
      skipped = `needs ${missing.map((need) => `${pattern.name}/${need}`).join(', ')} to pass first`;
    } else {
      try {
        await rule.run(context);
      } catch (error) {
        record('fail', `threw: ${error instanceof Error ? error.message : String(error)}`, null);
      }
    }
    const failures = current.filter((entry) => entry.status === 'fail');
    const status: RuleStatus = failures.length ? 'fail' : typeof skipped === 'string' ? 'skip' : 'pass';
    const first = failures[0] ?? current.find((entry) => entry.message) ?? null;
    const message = failures.length ? failures.map((entry) => entry.message).join(' ') : (skipped ?? first?.message ?? '');
    const element = first?.element ?? null;
    results.push({ id, title: rule.title, status, pass: status !== 'fail', message, element, where: describe(element) });
    if (status === 'pass') passedIds.add(rule.id);
  }
  const lostAt = lost as Element | null;
  results.push({
    id: `${pattern.name}/focus-kept`,
    title: 'Focus never falls to the page while the widget is open',
    status: lostAt ? 'fail' : 'pass',
    pass: !lostAt,
    message: lostAt ? `a key pressed on ${describe(lostAt)} dropped focus to the page body.` : '',
    element: lostAt,
    where: describe(lostAt),
  });

  const failures = results.filter((result) => result.status === 'fail');
  const report: PatternReport = { pattern: pattern.name, passed: failures.length === 0, results, failures };
  if (options.throwOnFailure && !report.passed) throw new Error(formatReport(report));
  return report;
}
