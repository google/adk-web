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

// Treatment contracts: the measurable visual facts of a styled pattern (the 4px seam between connected cards, the
// inner corner radius, the token class on a section title), checked against the rendered element. A pattern owns
// its contract in `patterns/<name>/treatment.ts`; this module only defines the shape and the checker.

import { SDK_PART_ATTR, SDK_PATTERN_ATTR, SDK_VARIANT_ATTR } from '../core/kernel/attrs.ts';
import { describe } from './aria.ts';

// The contract shape lives in core so patterns can type their contracts without importing the testing kit.
import type { AttrFact, ClassFact, CssFact, TreatmentContract, TreatmentExpectation, TreatmentFact } from '../core/kernel/treatment.ts';

export type { AttrFact, ClassFact, CssFact, TreatmentContract, TreatmentExpectation, TreatmentFact };

export interface TreatmentResult {
  /** `<pattern>/<part>/<property, class or attribute>`. */
  id: string;
  status: 'pass' | 'fail' | 'skip';
  pass: boolean;
  message: string;
  element: Element | null;
  where: string;
}

export interface TreatmentReport {
  pattern: string;
  /** No fact failed. Read `complete` too: a skipped fact proved nothing (a CSS fact under jsdom). */
  passed: boolean;
  results: TreatmentResult[];
  failures: TreatmentResult[];
  /** Facts that did not run, like CSS facts under jsdom. Run them in a browser (Layer C, `run-treatments.cjs`). */
  skipped: TreatmentResult[];
  /** Every fact ran: nothing was skipped. */
  complete: boolean;
  /** Hand-built copies of the pattern beside its roots (a container check only). Each one is in `failures` too. */
  copies: TreatmentResult[];
}

export interface CheckTreatmentOptions {
  /**
   * Counts a skipped fact as a failure, so a contract whose facts cannot run here fails instead of passing on
   * nothing. Use it in a browser runner; jsdom tests leave it off and read `skipped`.
   */
  strict?: boolean;
}

const matches = (value: string, expected: TreatmentExpectation) =>
  typeof expected === 'string' ? value === expected : expected instanceof RegExp ? expected.test(value) : expected(value);
const shown = (expected: TreatmentExpectation) =>
  typeof expected === 'string' ? `"${expected}"` : expected instanceof RegExp ? String(expected) : 'the expected value';
const isJsdom = () => typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);

/**
 * Checks a rendered pattern against its treatment contract, fact by fact, on every instance of every part. `root` is a
 * pattern root, or a container: then every pattern root inside that the contract applies to is checked (review
 * wave2-xfamily XG-12: not only the first), and when none applies the first root is checked so its missing parts show.
 * A required part with no element fails, facts or not; an `optional` part may be absent.
 */
export function checkTreatment(root: Element, contract: TreatmentContract, options: CheckTreatmentOptions = {}): TreatmentReport {
  const selector = `[${SDK_PATTERN_ATTR}="${contract.pattern}"]`;
  let roots: Element[];
  if (root.matches(selector)) roots = [root];
  else {
    const all = [...root.querySelectorAll(selector)];
    const applies = all.filter((candidate) => treatmentApplies(candidate, contract));
    roots = applies.length ? applies : all.slice(0, 1);
  }
  const results: TreatmentResult[] = [];
  const add = (id: string, status: TreatmentResult['status'], message: string, element: Element | null) =>
    results.push({ id, status, pass: status !== 'fail', message, element, where: describe(element) });
  for (const patternRoot of roots.length ? roots : [null]) checkRoot(patternRoot, contract, options, add);
  // A container may hold a hand-built copy beside the owner's roots; a root checked alone cannot.
  const copies = root.matches(selector) ? [] : findCopies(root, contract);
  results.push(...copies);
  const failures = results.filter((result) => result.status === 'fail');
  const skipped = results.filter((result) => result.status === 'skip');
  return { pattern: contract.pattern, passed: failures.length === 0, results, failures, skipped, complete: skipped.length === 0, copies };
}

/** Whether an SDK owner rendered the element: every hook and pattern part marks what it renders with a `data-sdk-*` attribute. */
const fromSdk = (el: Element) => [...el.attributes].some((attr) => attr.name.startsWith('data-sdk-'));

/**
 * Hand-built copies of a pattern in `scope` (review wave3-patterns P3-12): elements that match the contract's `copy`
 * selector (what makes an element this kind of thing, like `[role="separator"][tabindex]` for a resize edge) outside
 * every root of the pattern, and that no SDK owner rendered (no `data-sdk-*` attribute: a product edge on `useResize`
 * carries `data-sdk-resize`, a pattern part `data-sdk-part`). Each is a failure with the id `<pattern>/copy`. A
 * contract with no `copy` selector finds none. A treatment check proves an owner's look; this is how a container or
 * page check also proves that no hand-built copy stands beside the owner.
 */
export function findCopies(scope: ParentNode, contract: TreatmentContract): TreatmentResult[] {
  if (!contract.copy) return [];
  const rootSelector = `[${SDK_PATTERN_ATTR}="${contract.pattern}"]`;
  return [...scope.querySelectorAll(contract.copy)]
    .filter((el) => !el.closest(rootSelector) && !fromSdk(el))
    .map((element) => ({
      id: `${contract.pattern}/copy`,
      status: 'fail' as const,
      pass: false,
      message: `a hand-built ${contract.pattern}: it matches "${contract.copy}" outside a ${contract.pattern} root and no SDK owner rendered it. Render it through the pattern's owner.`,
      element,
      where: describe(element),
    }));
}

function checkRoot(
  patternRoot: Element | null,
  contract: TreatmentContract,
  options: CheckTreatmentOptions,
  add: (id: string, status: TreatmentResult['status'], message: string, element: Element | null) => void,
): void {
  for (const [part, facts] of Object.entries(contract.parts)) {
    const elements = !patternRoot
      ? []
      : part === 'root'
        ? [patternRoot]
        : [...patternRoot.querySelectorAll(`[${SDK_PART_ATTR}="${contract.pattern}-${part}"]`)];
    // A part with no facts still has to exist (review XG-12: `more: []` never checked that the part was there).
    if (!facts.length && !elements.length && !(part !== 'root' && patternRoot && contract.optional?.includes(part))) {
      add(`${contract.pattern}/${part}`, 'fail', `no element carries ${part === 'root' ? `${SDK_PATTERN_ATTR}="${contract.pattern}"` : `${SDK_PART_ATTR}="${contract.pattern}-${part}"`}.`, patternRoot);
      continue;
    }
    for (const fact of facts) {
      const name = fact.kind === 'css' ? fact.property : fact.kind === 'class' ? `class:${fact.includes}` : fact.name;
      const id = `${contract.pattern}/${part}/${name}`;
      if (!elements.length) {
        // An optional part may be absent; a required one may not.
        if (part !== 'root' && patternRoot && contract.optional?.includes(part)) continue;
        add(id, 'fail', `no element carries ${part === 'root' ? `${SDK_PATTERN_ATTR}="${contract.pattern}"` : `${SDK_PART_ATTR}="${contract.pattern}-${part}"`} (${fact.why}).`, patternRoot);
        continue;
      }
      if (fact.kind === 'css' && isJsdom() && !fact.jsdom) {
        add(id, options.strict ? 'fail' : 'skip', 'computed styles need a real browser', elements[0] ?? null);
        continue;
      }
      const wrong = elements.find((el) => {
        if (fact.kind === 'class') return !el.classList.contains(fact.includes);
        if (fact.kind === 'attr') return !matches(el.getAttribute(fact.name) ?? '', fact.expect);
        const style = el.ownerDocument.defaultView?.getComputedStyle(el, fact.pseudo ?? null);
        return !matches(style?.getPropertyValue(fact.property).trim() ?? '', fact.expect);
      });
      if (!wrong) {
        add(id, 'pass', '', elements[0] ?? null);
        continue;
      }
      const actual =
        fact.kind === 'class'
          ? `its classes are "${wrong.getAttribute('class') ?? ''}"`
          : fact.kind === 'attr'
            ? `it has "${wrong.getAttribute(fact.name) ?? ''}"`
            : `it computes "${wrong.ownerDocument.defaultView?.getComputedStyle(wrong, fact.pseudo ?? null).getPropertyValue(fact.property).trim() ?? ''}"`;
      const wanted = fact.kind === 'class' ? `the class "${fact.includes}"` : shown(fact.expect);
      add(id, 'fail', `expected ${wanted}, but ${actual} (${fact.why}).`, wrong);
    }
  }
}

/** What `auditTreatments` found for one contract across the page. */
export interface TreatmentAudit {
  pattern: string;
  /** The contract's name, like `tableTreatment`, when the caller gave one. */
  name: string;
  /** Pattern roots on the page with this pattern name. */
  roots: number;
  /** Roots the contract applies to (each one is checked in full). */
  checked: number;
  facts: number;
  failures: TreatmentResult[];
  skipped: TreatmentResult[];
  passed: boolean;
}

export interface TreatmentPageReport {
  contracts: TreatmentAudit[];
  /** Pattern roots that hold no part any contract of their pattern names: a variant no contract covers, or a root that lost its parts. */
  uncovered: { pattern: string; where: string; element: Element }[];
  /** Hand-built copies of a pattern beside its owner (`findCopies`), whether or not a root of it is on the page. */
  copies: TreatmentResult[];
  passed: boolean;
}

const nonRootParts = (contract: TreatmentContract) => Object.keys(contract.parts).filter((part) => part !== 'root');

/**
 * Whether a contract speaks for a pattern root: its `variant` matches the root's `data-sdk-variant` (both absent
 * counts), and the root holds at least one of the contract's own parts (a pattern whose looks differ by parts, like
 * the empty state's full and one-line looks, has a contract per look), or the contract names no part but the root. A root it applies to is then checked in full, so a root that lost a required part fails.
 */
export function treatmentApplies(root: Element, contract: TreatmentContract): boolean {
  if ((root.getAttribute(SDK_VARIANT_ATTR) ?? undefined) !== contract.variant) return false;
  const parts = nonRootParts(contract);
  if (!parts.length) return true;
  return parts.some((part) => root.querySelector(`[${SDK_PART_ATTR}="${contract.pattern}-${part}"]`) !== null);
}

/**
 * Checks every pattern root in `scope` against the contracts of its pattern (`checkTreatment` per root the contract
 * applies to) and lists roots no contract covers. For a page-wide run in a browser (`run-treatments.cjs`), where CSS
 * facts compute. A pattern with no contract in `contracts` is not checked. A contract with no root on the page fails.
 */
export function auditTreatments(
  scope: ParentNode,
  contracts: readonly (TreatmentContract | { name: string; contract: TreatmentContract })[],
  options: CheckTreatmentOptions & { requireRoots?: boolean } = {},
): TreatmentPageReport {
  const named = contracts.map((entry) => ('contract' in entry ? entry : { name: '', contract: entry }));
  const audits: TreatmentAudit[] = [];
  const covered = new Set<Element>();
  for (const { name, contract } of named) {
    const roots = [...scope.querySelectorAll(`[${SDK_PATTERN_ATTR}="${contract.pattern}"]`)];
    const applies = roots.filter((root) => treatmentApplies(root, contract));
    applies.forEach((root) => covered.add(root));
    const reports = applies.map((root) => checkTreatment(root, contract, options));
    const failures = reports.flatMap((report) => report.failures);
    const audit: TreatmentAudit = {
      pattern: contract.pattern,
      name,
      roots: roots.length,
      checked: applies.length,
      facts: reports.reduce((sum, report) => sum + report.results.length, 0),
      failures,
      skipped: reports.flatMap((report) => report.skipped),
      passed: failures.length === 0 && (applies.length > 0 || !options.requireRoots),
    };
    if (!applies.length && options.requireRoots) {
      audit.failures = [
        { id: `${contract.pattern}/root`, status: 'fail', pass: false, message: `no rendered root this contract applies to (${roots.length} root(s) of the pattern)`, element: null, where: '' },
      ];
    }
    audits.push(audit);
  }
  const patterns = new Set(named.map(({ contract }) => contract.pattern));
  const uncovered = [...scope.querySelectorAll(`[${SDK_PATTERN_ATTR}]`)]
    .filter((root) => patterns.has(root.getAttribute(SDK_PATTERN_ATTR) ?? '') && !covered.has(root))
    .map((element) => ({ pattern: element.getAttribute(SDK_PATTERN_ATTR) ?? '', where: describe(element), element }));
  // Copies, once per element: two contracts of one pattern (its variants) find the same copy.
  const copies: TreatmentResult[] = [];
  const seen = new Set<Element>();
  named.forEach(({ contract }, index) => {
    const own = findCopies(scope, contract).filter((copy) => copy.element && !seen.has(copy.element));
    own.forEach((copy) => seen.add(copy.element as Element));
    if (!own.length) return;
    copies.push(...own);
    const audit = audits[index]!;
    audit.failures = [...audit.failures, ...own];
    audit.passed = false;
  });
  return { contracts: audits, uncovered, copies, passed: audits.every((audit) => audit.passed) && uncovered.length === 0 && copies.length === 0 };
}
