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

// The rendered census: what a page is built from, measured on the live DOM. It counts every element a person can
// operate (an interactive ARIA role or native interactive semantics), split into those that carry `data-sdk-part`
// (built on the SDK) and those that do not (hand-rolled), grouped by role. It lists pattern roots by name, runs
// `checkPattern` on each root that has a rule set and `checkTreatment` on each root that has a contract, and adds
// read-only checks (target size, misplaced roles). The result is plain JSON, so a harness can store it and
// `diffCensus` can measure migration and drift between two runs. Browser-safe: no Node imports, no test framework.

import { SDK_PART_ATTR, SDK_PATTERN_ATTR } from '../core/kernel/attrs.ts';
import { checkPattern, supportedPatterns } from './checkPattern.ts';
import { describe as describeElement } from './aria.ts';
import { runDirect, settle, type StepRunner } from './input.ts';
import { checkTreatment, type TreatmentContract, type TreatmentExpectation, type TreatmentFact } from './treatment.ts';

/** Bumped when the JSON shape changes, so a stored census is never compared with a different shape. */
export const CENSUS_VERSION = 1;

/** Composite and window roles: they hold other controls, so they count as interactive but are not targets. */
const CONTAINER_ROLES = new Set(['combobox', 'grid', 'listbox', 'menu', 'menubar', 'radiogroup', 'tablist', 'toolbar', 'tree', 'treegrid', 'dialog', 'alertdialog']);
/** Widget roles a person operates directly (ARIA 1.2 widget roles). `separator` counts only when focusable (a splitter). */
const LEAF_ROLES = new Set([
  'button',
  'checkbox',
  'gridcell',
  'link',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'radio',
  'scrollbar',
  'searchbox',
  'separator',
  'slider',
  'spinbutton',
  'switch',
  'tab',
  'textbox',
  'treeitem',
]);
const INTERACTIVE_ROLES = new Set([...CONTAINER_ROLES, ...LEAF_ROLES]);

/** The rule set `widgets` mode runs for a container role, used only when `checkPattern` supports it. */
const ROLE_RULE_SETS: Record<string, string> = {
  tablist: 'tabs',
  radiogroup: 'radio-group',
  listbox: 'listbox',
  tree: 'tree',
  grid: 'grid',
  treegrid: 'treegrid',
  toolbar: 'toolbar',
  menu: 'menu',
  menubar: 'menubar',
  combobox: 'combobox',
  dialog: 'dialog',
  alertdialog: 'alertdialog',
};

/** ARIA 1.2 required owned elements, for containers whose children must take one role. */
const OWNED_ROLES: Record<string, { allowed: readonly string[]; source: string }> = {
  menu: { allowed: ['menuitem', 'menuitemcheckbox', 'menuitemradio'], source: 'APG menu, ARIA 1.2 required owned elements' },
  menubar: { allowed: ['menuitem', 'menuitemcheckbox', 'menuitemradio'], source: 'APG menubar, ARIA 1.2 required owned elements' },
  listbox: { allowed: ['option'], source: 'APG listbox, ARIA 1.2 required owned elements' },
  tablist: { allowed: ['tab'], source: 'APG tabs, ARIA 1.2 required owned elements' },
  tree: { allowed: ['treeitem'], source: 'APG tree view, ARIA 1.2 required owned elements' },
  radiogroup: { allowed: ['radio'], source: 'APG radio group' },
};
/** The role an author meant inside a menu, by the role they used. */
const MENU_EQUIVALENT: Record<string, string> = { checkbox: 'menuitemcheckbox', switch: 'menuitemcheckbox', radio: 'menuitemradio', button: 'menuitem', link: 'menuitem' };
/** Leaf roles whose content must not hold another control (ARIA 1.2 "children presentational" and nested interactive). */
const NO_NESTED_CONTROLS = new Set(['button', 'link', 'checkbox', 'radio', 'switch', 'tab', 'option', 'treeitem', 'menuitem', 'menuitemcheckbox', 'menuitemradio']);

/** A pointer to one element, as JSON: a short description and a CSS path that finds it again. */
export interface CensusRef {
  /** `describe(element)`: `<button#save "Save">`. */
  where: string;
  /** A CSS path from the document (`main > div:nth-of-type(2) > button`); ` >>> ` crosses a shadow root, ` |> ` an iframe. */
  path: string;
  /** Its own `data-sdk-part`, when it has one. */
  part?: string;
  /** The `data-sdk-pattern` of the nearest pattern root around it, when there is one. */
  pattern?: string;
  disabled?: boolean;
}

/** One problem, machine-readable and as text: the rule, what was expected, what was found, and the source. */
export interface CensusProblem {
  /** `<rule set>/<rule>`, `<pattern>/<part>/<fact>`, or `census/<rule>`. */
  rule: string;
  message: string;
  where: string;
  path: string;
  expected?: string;
  actual?: string;
  /** The rule's source: an APG section, an ARIA or WCAG criterion, or a design rule tag. */
  source?: string;
}

/** The elements of one role. `sdk` carry `data-sdk-part`; `other` do not. */
export interface CensusRole {
  total: number;
  sdk: number;
  other: number;
  /** How many get the role from native semantics (`<button>`, `<input type="checkbox">`), not from `role`. */
  native: number;
  disabled: number;
  /** The `other` elements, up to `limit`, so a report can point at each hand-rolled control. */
  samples: CensusRef[];
  /** `other` elements left out of `samples` by `limit`. */
  omitted: number;
}

export interface CensusPattern {
  count: number;
  roots: CensusRef[];
  /** The rule set `checkPattern` ran on its roots, or `null` when it has none. */
  ruleSet: string | null;
  /** Whether a treatment contract was given for it. */
  contract: boolean;
}

export interface CensusCheck {
  /** The `data-sdk-pattern` name, or the role for a `widgets` root. */
  name: string;
  ruleSet: string;
  /** `pattern` for a `data-sdk-pattern` root, `role` for a container found by its role in `widgets` mode. */
  source: 'pattern' | 'role';
  /** Whether the root carries `data-sdk-part` or `data-sdk-pattern` (built on the SDK). */
  sdk: boolean;
  root: CensusRef;
  passed: boolean;
  counts: { pass: number; fail: number; skip: number };
  failures: CensusProblem[];
}

export interface CensusTreatment {
  pattern: string;
  root: CensusRef;
  passed: boolean;
  counts: { pass: number; fail: number; skip: number };
  failures: CensusProblem[];
}

export interface CensusTargets {
  /** The minimum size checked, in CSS px (WCAG 2.2 SC 2.5.8 asks 24). */
  size: number;
  /** `false` where there is no layout (jsdom): every target measures 0 by 0, so nothing is judged. */
  measured: boolean;
  checked: number;
  small: number;
  /** Small targets that pass by an exception: an inline link in text, or enough space around them. */
  exempt: number;
  samples: CensusRef[];
  omitted: number;
}

export interface CensusTotals {
  /** Shown interactive elements. */
  interactive: number;
  sdk: number;
  other: number;
  /** `sdk / interactive`, rounded to 3 places; 0 when the page has no interactive element. */
  coverage: number;
  disabled: number;
  /** Interactive elements left out because nobody meets them: hidden, `aria-hidden`, inert, or in an exit. */
  hidden: number;
  /** Shown elements carrying `data-sdk-part`, interactive or not. */
  parts: number;
  /** Shown pattern roots (`data-sdk-pattern`). */
  patterns: number;
  /** Shown elements Tab reaches that have no interactive role (a `div tabindex="0"`, a scroll region). */
  focusableWithoutRole: number;
}

/** The census of one page or subtree. Plain JSON: no element references. */
export interface Census {
  version: typeof CENSUS_VERSION;
  url: string;
  title: string;
  totals: CensusTotals;
  /** By role, keys sorted. */
  roles: Record<string, CensusRole>;
  /** Shown elements per `data-sdk-part` value, keys sorted. */
  parts: Record<string, number>;
  /** Pattern roots per `data-sdk-pattern` name, keys sorted. */
  patterns: Record<string, CensusPattern>;
  focusableWithoutRole: { samples: CensusRef[]; omitted: number };
  targets: CensusTargets;
  /** Misplaced roles: a checkbox in a menu, a control inside an option. */
  conflicts: CensusProblem[];
  checks: CensusCheck[];
  treatments: CensusTreatment[];
}

export type CensusContracts = readonly TreatmentContract[] | Readonly<Record<string, TreatmentContract>>;

export interface CensusOptions {
  /**
   * Which roots get `checkPattern`. `patterns` (default): every `data-sdk-pattern` root that has a rule set.
   * `widgets`: those, plus every shown container with an explicit role that has one (a `role="tablist"`, SDK or
   * hand-rolled). `false`: none. Checks press keys, so they can change what the page shows; run them on a fresh load.
   */
  checks?: 'patterns' | 'widgets' | false;
  /** The rule set for a pattern name, when it differs from the name; `false` turns checks off for that pattern. */
  ruleSets?: Readonly<Record<string, string | false>>;
  /** Treatment contracts, a list or a record by any key; matched to roots by `contract.pattern`. See `contractsFrom`. */
  contracts?: CensusContracts;
  /** Wraps each key press and wait, like `(step) => act(step)` in a React test. */
  run?: StepRunner;
  /** Whether checks may activate an item (run its action). Defaults to false, unlike `checkPattern`. */
  activate?: boolean;
  /** Rule ids to leave out of every check. */
  skip?: readonly string[];
  /** Samples kept per list (hand-rolled per role, small targets, roots); the rest is counted in `omitted`. Default 25. */
  limit?: number;
  /** Count elements nobody meets (hidden, inert, in an exit) as well. Defaults to false. */
  includeHidden?: boolean;
  /** Walk into same-origin iframes. Defaults to true. Open shadow roots are always walked. */
  frames?: boolean;
  /** The minimum target size in CSS px, or `false` to skip the check. Defaults to 24 (WCAG 2.2 SC 2.5.8). */
  targetSize?: number | false;
}

interface Entry {
  el: Element;
  role: string;
  native: boolean;
  hidden: boolean;
  path: string;
  pattern: string | undefined;
}

// ---------------------------------------------------------------------------------------------------------------
// Roles

const FOCUSABLE_TAGS = new Set(['a', 'area', 'button', 'input', 'select', 'textarea', 'summary', 'iframe']);
const FORM_CONTROLS = new Set(['button', 'input', 'select', 'textarea', 'fieldset', 'optgroup', 'option']);

const isEditingHost = (el: Element) => {
  const value = el.getAttribute('contenteditable');
  if (value === null || value.toLowerCase() === 'false') return false;
  const parent = el.parentElement?.closest('[contenteditable]');
  return !parent || parent.getAttribute('contenteditable')?.toLowerCase() === 'false';
};

/** The role an element has from its own markup, without `role` (HTML-AAM), limited to interactive semantics. */
export function nativeRoleOf(el: Element): string {
  switch (el.localName) {
    case 'button':
      return 'button';
    case 'a':
    case 'area':
      return el.hasAttribute('href') ? 'link' : '';
    case 'textarea':
      return 'textbox';
    case 'select': {
      const size = Number(el.getAttribute('size') ?? '0');
      return el.hasAttribute('multiple') || size > 1 ? 'listbox' : 'combobox';
    }
    case 'summary':
      return el.parentElement?.localName === 'details' && el.parentElement.querySelector(':scope > summary') === el ? 'button' : '';
    case 'dialog':
      return 'dialog';
    case 'input': {
      const type = (el.getAttribute('type') ?? 'text').toLowerCase();
      if (type === 'hidden') return '';
      if (['button', 'submit', 'reset', 'image'].includes(type)) return 'button';
      if (type === 'checkbox') return el.hasAttribute('switch') ? 'switch' : 'checkbox';
      if (type === 'radio') return 'radio';
      if (type === 'range') return 'slider';
      if (type === 'number') return 'spinbutton';
      if (type === 'search') return el.hasAttribute('list') ? 'combobox' : 'searchbox';
      if (['color', 'date', 'datetime-local', 'file', 'month', 'time', 'week'].includes(type)) return 'button';
      return el.hasAttribute('list') ? 'combobox' : 'textbox';
    }
    default:
      return isEditingHost(el) ? 'textbox' : '';
  }
}

const takesFocus = (el: Element) =>
  (FOCUSABLE_TAGS.has(el.localName) && (el.localName !== 'a' || el.hasAttribute('href'))) || isEditingHost(el) || (el.hasAttribute('tabindex') && Number(el.getAttribute('tabindex')) >= 0);

/**
 * The interactive role a person meets, and whether it comes from native semantics. The first `role` token wins;
 * `none` and `presentation` are ignored on an element that takes focus (ARIA 1.2 presentational conflict resolution).
 * A `separator` is interactive only when it takes focus (a splitter). Returns `''` for anything else.
 */
export function interactiveRoleOf(el: Element): { role: string; native: boolean } {
  const tokens = el.getAttribute('role')?.trim().toLowerCase().split(/\s+/).filter(Boolean) ?? [];
  const explicit = tokens[0];
  const presentational = explicit === 'none' || explicit === 'presentation';
  if (explicit && !(presentational && takesFocus(el))) {
    if (presentational) return { role: '', native: false };
    const role = INTERACTIVE_ROLES.has(explicit) ? explicit : '';
    if (role === 'separator' && !takesFocus(el)) return { role: '', native: false };
    return { role, native: false };
  }
  const native = nativeRoleOf(el);
  return { role: native, native: !!native };
}

/** `aria-disabled="true"`, or a form control the browser disables (its own `disabled` or a disabled fieldset). */
const isDisabled = (el: Element) => el.getAttribute('aria-disabled') === 'true' || (FORM_CONTROLS.has(el.localName) && el.matches(':disabled'));

// ---------------------------------------------------------------------------------------------------------------
// Walking the rendered tree

const SAFE_ID = /^[A-Za-z][A-Za-z0-9_-]*$/;

function stepOf(el: Element): string {
  if (el.id && SAFE_ID.test(el.id)) return `${el.localName}#${el.id}`;
  const parent = el.parentElement ?? (el.parentNode as ShadowRoot | null);
  if (!parent) return el.localName;
  const same = [...parent.children].filter((child) => child.localName === el.localName);
  return same.length > 1 ? `${el.localName}:nth-of-type(${same.indexOf(el) + 1})` : el.localName;
}

/** A CSS path inside one tree (document or shadow root), stopping at an element with a safe id. */
function localPath(el: Element): string {
  const steps: string[] = [];
  for (let node: Element | null = el; node; node = node.parentElement) {
    steps.unshift(stepOf(node));
    if (node.id && SAFE_ID.test(node.id)) break;
    if (node.localName === 'body' || node.localName === 'html') break;
  }
  return steps.join(' > ');
}

function hiddenHere(el: Element, view: Window | null): boolean {
  if (el.hasAttribute('hidden') || el.hasAttribute('inert') || (el as HTMLElement).inert === true) return true;
  if (el.getAttribute('aria-hidden') === 'true') return true;
  if (el.getAttribute('data-state') === 'closing') return true;
  const style = view?.getComputedStyle?.(el);
  return !!style && (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse');
}

interface Walk {
  entries: Entry[];
  parts: Map<string, Element[]>;
  patterns: Map<string, Element[]>;
  focusable: Entry[];
  hiddenInteractive: number;
  frames: boolean;
  includeHidden: boolean;
}

function walk(node: ParentNode, prefix: string, hiddenAbove: boolean, pattern: string | undefined, state: Walk) {
  const host = node instanceof Element ? node : null;
  for (const el of [...node.children]) {
    // A shadow host renders only its slotted light children.
    if (host?.shadowRoot && !(el as HTMLElement).assignedSlot) continue;
    visit(el, prefix, hiddenAbove, pattern, state);
  }
}

function visit(el: Element, prefix: string, hiddenAbove: boolean, patternAbove: string | undefined, state: Walk) {
  const view = el.ownerDocument.defaultView;
  const hidden = hiddenAbove || hiddenHere(el, view);
  const ownPattern = el.getAttribute(SDK_PATTERN_ATTR) ?? undefined;
  const pattern = ownPattern ?? patternAbove;
  const shown = !hidden || state.includeHidden;
  const path = () => prefix + localPath(el);

  if (shown) {
    const part = el.getAttribute(SDK_PART_ATTR);
    if (part) state.parts.set(part, [...(state.parts.get(part) ?? []), el]);
    if (ownPattern) state.patterns.set(ownPattern, [...(state.patterns.get(ownPattern) ?? []), el]);
  }
  const { role, native } = interactiveRoleOf(el);
  if (role) {
    if (shown) state.entries.push({ el, role, native, hidden, path: path(), pattern: patternAbove });
    else state.hiddenInteractive += 1;
  } else if (shown && takesFocus(el) && !(el.localName === 'iframe')) {
    state.focusable.push({ el, role: el.getAttribute('role') ?? '', native: false, hidden, path: path(), pattern: patternAbove });
  }

  if (el.shadowRoot) walk(el.shadowRoot, `${prefix}${localPath(el)} >>> `, hidden, pattern, state);
  if (state.frames && el.localName === 'iframe') {
    const doc = frameDocument(el as HTMLIFrameElement);
    if (doc?.body) visit(doc.body, `${prefix}${localPath(el)} |> `, hidden, pattern, state);
  }
  walk(el, prefix, hidden, pattern, state);
}

/** A same-origin iframe's document; a cross-origin one throws or gives null, and is left out. */
function frameDocument(frame: HTMLIFrameElement): Document | null {
  try {
    return frame.contentDocument;
  } catch {
    return null;
  }
}

const refOf = (entry: { el: Element; path: string; pattern?: string }): CensusRef => {
  const ref: CensusRef = { where: describeElement(entry.el), path: entry.path };
  const part = entry.el.getAttribute(SDK_PART_ATTR);
  if (part) ref.part = part;
  if (entry.pattern) ref.pattern = entry.pattern;
  if (isDisabled(entry.el)) ref.disabled = true;
  return ref;
};

function pathOf(el: Element): string {
  // Elements found again after the walk (roots, check results) get their path the same way, crossing shadow roots.
  const segments: string[] = [];
  let node: Element | null = el;
  while (node) {
    segments.unshift(localPath(node));
    const root = node.getRootNode();
    node = root instanceof ShadowRoot ? root.host : (root as Document).defaultView?.frameElement ?? null;
    if (node) segments[0] = (root instanceof ShadowRoot ? ' >>> ' : ' |> ') + segments[0];
  }
  return segments.reduce((path, segment) => path + segment, '').replace(/^ (>>>|\|>) /, '');
}

const sorted = <T>(record: Map<string, T>): Record<string, T> =>
  Object.fromEntries([...record.entries()].sort(([a], [b]) => a.localeCompare(b)));

// ---------------------------------------------------------------------------------------------------------------
// Read-only checks

function targetsOf(entries: Entry[], size: number | false, limit: number): CensusTargets {
  const empty: CensusTargets = { size: size || 0, measured: false, checked: 0, small: 0, exempt: 0, samples: [], omitted: 0 };
  if (size === false) return empty;
  const leaves = entries.filter((entry) => !entry.hidden && LEAF_ROLES.has(entry.role) && !isDisabled(entry.el));
  // A native control's target includes its labels (a visually hidden checkbox inside a 32px label row passes).
  const boxOf = (el: Element): DOMRect => {
    const own = el.getBoundingClientRect();
    const labels = [...((el as HTMLInputElement).labels ?? [])].map((label) => label.getBoundingClientRect());
    return labels.reduce((best, rect) => (rect.width * rect.height > best.width * best.height ? rect : best), own);
  };
  const boxes = leaves.map((entry) => ({ entry, rect: boxOf(entry.el) }));
  const measured = boxes.some(({ rect }) => rect.width > 0 || rect.height > 0);
  if (!measured) return { ...empty, size };
  const placed = boxes.filter(({ rect }) => rect.width > 0 && rect.height > 0);
  const small = placed.filter(({ rect }) => rect.width < size || rect.height < size);
  const center = (rect: DOMRect) => ({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
  const radius = size / 2;
  // WCAG 2.5.8 spacing exception: a 24px circle centered on the small target meets no other target and no other
  // small target's circle.
  const spaced = (rect: DOMRect, self: Element) => {
    const c = center(rect);
    return placed.every(({ entry, rect: other }) => {
      if (entry.el === self || entry.el.contains(self) || self.contains(entry.el)) return true;
      const nx = Math.max(other.left, Math.min(c.x, other.right));
      const ny = Math.max(other.top, Math.min(c.y, other.bottom));
      if (Math.hypot(c.x - nx, c.y - ny) < radius) return false;
      const isSmall = other.width < size || other.height < size;
      if (!isSmall) return true;
      const oc = center(other);
      return Math.hypot(c.x - oc.x, c.y - oc.y) >= size;
    });
  };
  // Inline exception: a link inside a run of text.
  const inline = (el: Element) => {
    if (el.localName !== 'a') return false;
    const display = el.ownerDocument.defaultView?.getComputedStyle(el).display ?? '';
    if (display !== 'inline') return false;
    const text = (el.parentElement?.textContent ?? '').replace(el.textContent ?? '', '').trim();
    return text.length > 0;
  };
  const failing = small.filter(({ entry, rect }) => !inline(entry.el) && !spaced(rect, entry.el));
  return {
    size,
    measured: true,
    checked: placed.length,
    small: failing.length,
    exempt: small.length - failing.length,
    samples: failing.slice(0, limit).map(({ entry, rect }) => ({ ...refOf(entry), where: `${describeElement(entry.el)} ${Math.round(rect.width)}x${Math.round(rect.height)}` })),
    omitted: Math.max(0, failing.length - limit),
  };
}

function conflictsOf(entries: Entry[]): CensusProblem[] {
  const problems: CensusProblem[] = [];
  const byElement = new Map(entries.map((entry) => [entry.el, entry] as const));
  for (const entry of entries) {
    if (entry.hidden || CONTAINER_ROLES.has(entry.role)) continue;
    // The nearest interactive ancestor in the same tree decides both checks.
    let above: Entry | undefined;
    for (let node = entry.el.parentElement; node && !above; node = node.parentElement) above = byElement.get(node);
    if (!above) continue;
    const owned = OWNED_ROLES[above.role];
    if (owned && !owned.allowed.includes(entry.role)) {
      const meant = above.role === 'menu' || above.role === 'menubar' ? MENU_EQUIVALENT[entry.role] : undefined;
      problems.push({
        rule: 'census/owned-role',
        message: `a ${entry.role} sits directly in a ${above.role}, which owns only ${owned.allowed.join(', ')}${meant ? `: use role="${meant}"` : ''} (${owned.source}).`,
        where: describeElement(entry.el),
        path: entry.path,
        expected: meant ?? owned.allowed.join(' | '),
        actual: entry.role,
        source: owned.source,
      });
    } else if (NO_NESTED_CONTROLS.has(above.role)) {
      problems.push({
        rule: 'census/nested-interactive',
        message: `a ${entry.role} sits inside a ${above.role}, whose content is presentational, so a screen reader never reaches it (ARIA 1.2 children presentational).`,
        where: describeElement(entry.el),
        path: entry.path,
        expected: `no control inside a ${above.role}`,
        actual: entry.role,
        source: 'ARIA 1.2 children presentational',
      });
    }
  }
  return problems;
}

// ---------------------------------------------------------------------------------------------------------------
// Contracts and rule sets

const isContract = (value: unknown): value is TreatmentContract =>
  !!value && typeof value === 'object' && typeof (value as TreatmentContract).pattern === 'string' && !!(value as TreatmentContract).parts && typeof (value as TreatmentContract).parts === 'object';

/**
 * Collects treatment contracts from module records, such as `import.meta.glob('/src/sdk/patterns/*\/treatment.ts',
 * { eager: true })` in a test or a gallery page: every exported value shaped like a contract counts.
 */
export function contractsFrom(modules: Readonly<Record<string, unknown>>): TreatmentContract[] {
  const out: TreatmentContract[] = [];
  for (const module of Object.values(modules)) {
    if (isContract(module)) out.push(module);
    else if (module && typeof module === 'object') for (const value of Object.values(module)) if (isContract(value)) out.push(value);
  }
  return out;
}

const contractMap = (contracts: CensusContracts | undefined) => {
  const list = !contracts ? [] : Array.isArray(contracts) ? (contracts as readonly TreatmentContract[]) : Object.values(contracts as Record<string, TreatmentContract>);
  return new Map(list.map((contract) => [contract.pattern, contract] as const));
};

function ruleSetFor(name: string, root: Element, options: CensusOptions, supported: Set<string>): string | null {
  const override = options.ruleSets?.[name];
  if (override === false) return null;
  if (typeof override === 'string') return supported.has(override) ? override : null;
  if (supported.has(name)) return name;
  const role = interactiveRoleOf(root);
  const byRole = role.native ? undefined : ROLE_RULE_SETS[role.role];
  return byRole && supported.has(byRole) ? byRole : null;
}

const SOURCE_AT_END = /\(([^()]+)\)\.?\s*$/;

const expectationText = (expected: TreatmentExpectation) =>
  typeof expected === 'string' ? expected : expected instanceof RegExp ? String(expected) : 'a value the contract accepts';

function factActual(el: Element | null, fact: TreatmentFact): string {
  if (!el) return '';
  if (fact.kind === 'class') return el.getAttribute('class') ?? '';
  if (fact.kind === 'attr') return el.getAttribute(fact.name) ?? '';
  return el.ownerDocument.defaultView?.getComputedStyle(el, fact.pseudo ?? null).getPropertyValue(fact.property).trim() ?? '';
}

function treatmentOf(root: Element, contract: TreatmentContract): CensusTreatment {
  const report = checkTreatment(root, contract);
  const facts = new Map<string, TreatmentFact>();
  for (const [part, list] of Object.entries(contract.parts)) {
    for (const fact of list) {
      const name = fact.kind === 'css' ? fact.property : fact.kind === 'class' ? `class:${fact.includes}` : fact.name;
      facts.set(`${contract.pattern}/${part}/${name}`, fact);
    }
  }
  const failures = report.failures.map((result): CensusProblem => {
    const fact = facts.get(result.id);
    const problem: CensusProblem = { rule: result.id, message: result.message, where: result.where, path: result.element ? pathOf(result.element) : '' };
    if (fact) {
      problem.expected = fact.kind === 'class' ? fact.includes : expectationText(fact.expect);
      problem.actual = factActual(result.element, fact);
      problem.source = fact.why;
    }
    return problem;
  });
  return {
    pattern: contract.pattern,
    root: { where: describeElement(root), path: pathOf(root), pattern: contract.pattern },
    passed: report.passed,
    counts: countStatuses(report.results),
    failures,
  };
}

const countStatuses = (results: readonly { status: 'pass' | 'fail' | 'skip' }[]) => ({
  pass: results.filter((r) => r.status === 'pass').length,
  fail: results.filter((r) => r.status === 'fail').length,
  skip: results.filter((r) => r.status === 'skip').length,
});

async function checkOf(name: string, ruleSet: string, source: CensusCheck['source'], root: Element, options: CensusOptions): Promise<CensusCheck> {
  const ref: CensusRef = { where: describeElement(root), path: pathOf(root) };
  const own = root.getAttribute(SDK_PATTERN_ATTR);
  if (own) ref.pattern = own;
  const part = root.getAttribute(SDK_PART_ATTR);
  if (part) ref.part = part;
  const sdk = !!own || !!part;
  try {
    const report = await checkPattern(root, ruleSet, { run: options.run, activate: options.activate ?? false, skip: options.skip });
    const failures = report.failures.map(
      (result): CensusProblem => ({
        rule: result.id,
        message: result.message,
        where: result.where,
        path: result.element ? pathOf(result.element) : '',
        source: SOURCE_AT_END.exec(result.message)?.[1],
      }),
    );
    return { name, ruleSet, source, sdk, root: ref, passed: report.passed, counts: countStatuses(report.results), failures };
  } catch (error) {
    const message = `checkPattern threw: ${error instanceof Error ? error.message : String(error)}`;
    return { name, ruleSet, source, sdk, root: ref, passed: false, counts: { pass: 0, fail: 1, skip: 0 }, failures: [{ rule: 'census/check-threw', message, where: ref.where, path: ref.path }] };
  }
}

/** Container roots `widgets` mode checks: explicit role, shown, a supported rule set, not a listbox a combobox owns. */
function widgetRoots(entries: Entry[], supported: Set<string>) {
  const ownedByCombobox = new Set<string>();
  for (const entry of entries) {
    if (entry.role !== 'combobox') continue;
    for (const attr of ['aria-controls', 'aria-owns']) for (const id of entry.el.getAttribute(attr)?.split(/\s+/) ?? []) if (id) ownedByCombobox.add(id);
  }
  return entries.filter((entry) => {
    if (entry.hidden || entry.native) return false;
    const ruleSet = ROLE_RULE_SETS[entry.role];
    if (!ruleSet || !supported.has(ruleSet)) return false;
    return !(entry.role === 'listbox' && entry.el.id && ownedByCombobox.has(entry.el.id));
  });
}

// ---------------------------------------------------------------------------------------------------------------
// The census

function inventory(root: Document | Element, options: CensusOptions) {
  const scope = root instanceof Element ? root : (root.documentElement ?? null);
  const state: Walk = { entries: [], parts: new Map(), patterns: new Map(), focusable: [], hiddenInteractive: 0, frames: options.frames ?? true, includeHidden: options.includeHidden ?? false };
  if (scope) {
    // Hidden ancestors of a scoped element count: a subtree inside a closed panel is hidden.
    let hiddenAbove = false;
    let patternAbove: string | undefined;
    for (let node = scope.parentElement; node; node = node.parentElement) {
      hiddenAbove ||= hiddenHere(node, node.ownerDocument.defaultView);
      patternAbove ??= node.getAttribute(SDK_PATTERN_ATTR) ?? undefined;
    }
    visit(scope, '', hiddenAbove, patternAbove, state);
  }
  return state;
}

/**
 * Counts what a page is built from without pressing anything: roles (SDK versus hand-rolled), parts, pattern roots,
 * focusable elements with no role, target sizes and misplaced roles. Synchronous and read-only; `census` adds the
 * pattern and treatment checks.
 */
export function censusCounts(root: Document | Element, options: CensusOptions = {}): Census {
  return countsOf(root, options, inventory(root, options));
}

function countsOf(root: Document | Element, options: CensusOptions, state: Walk): Census {
  const limit = options.limit ?? 25;
  const doc = root instanceof Document ? root : root.ownerDocument;
  const supported = new Set(supportedPatterns());
  const contracts = contractMap(options.contracts);

  const roles = new Map<string, CensusRole>();
  for (const entry of state.entries) {
    const bucket = roles.get(entry.role) ?? { total: 0, sdk: 0, other: 0, native: 0, disabled: 0, samples: [], omitted: 0 };
    bucket.total += 1;
    if (entry.native) bucket.native += 1;
    if (isDisabled(entry.el)) bucket.disabled += 1;
    if (entry.el.hasAttribute(SDK_PART_ATTR)) bucket.sdk += 1;
    else {
      bucket.other += 1;
      if (bucket.samples.length < limit) bucket.samples.push(refOf(entry));
      else bucket.omitted += 1;
    }
    roles.set(entry.role, bucket);
  }
  const patterns = new Map<string, CensusPattern>();
  for (const [name, roots] of state.patterns) {
    patterns.set(name, {
      count: roots.length,
      roots: roots.slice(0, limit).map((el) => ({ where: describeElement(el), path: pathOf(el), pattern: name })),
      ruleSet: roots[0] ? ruleSetFor(name, roots[0], options, supported) : null,
      contract: contracts.has(name),
    });
  }
  const sdk = state.entries.filter((entry) => entry.el.hasAttribute(SDK_PART_ATTR)).length;
  const interactive = state.entries.length;
  const totals: CensusTotals = {
    interactive,
    sdk,
    other: interactive - sdk,
    coverage: interactive ? Math.round((sdk / interactive) * 1000) / 1000 : 0,
    disabled: state.entries.filter((entry) => isDisabled(entry.el)).length,
    hidden: state.hiddenInteractive + state.entries.filter((entry) => entry.hidden).length,
    parts: [...state.parts.values()].reduce((sum, list) => sum + list.length, 0),
    patterns: [...state.patterns.values()].reduce((sum, list) => sum + list.length, 0),
    focusableWithoutRole: state.focusable.length,
  };
  return {
    version: CENSUS_VERSION,
    url: doc.defaultView?.location?.href ?? '',
    title: doc.title,
    totals,
    roles: sorted(roles),
    parts: sorted(new Map([...state.parts].map(([name, list]) => [name, list.length] as const))),
    patterns: sorted(patterns),
    focusableWithoutRole: { samples: state.focusable.slice(0, limit).map(refOf), omitted: Math.max(0, state.focusable.length - limit) },
    targets: targetsOf(state.entries, options.targetSize ?? 24, limit),
    conflicts: conflictsOf(state.entries),
    checks: [],
    treatments: [],
  };
}

/**
 * The rendered census of a document or subtree, as JSON. Counts every interactive element by role, SDK-built
 * (`data-sdk-part`) versus hand-rolled; lists pattern roots by name; runs `checkTreatment` on every pattern root
 * that has a contract (read-only, first), then `checkPattern` on every root that has a rule set (it presses keys).
 * Focus returns to where it was. Runs in a browser page (`await import('/src/sdk/testing/census.ts')`) and in jsdom.
 */
export async function census(root: Document | Element, options: CensusOptions = {}): Promise<Census> {
  const state = inventory(root, options);
  const result = countsOf(root, options, state);
  const doc = root instanceof Document ? root : root.ownerDocument;
  const supported = new Set(supportedPatterns());
  const contracts = contractMap(options.contracts);
  const roots = [...state.patterns.entries()].flatMap(([name, list]) => list.map((el) => ({ name, el })));

  for (const { name, el } of roots) {
    const contract = contracts.get(name);
    if (contract) result.treatments.push(treatmentOf(el, contract));
  }
  if (options.checks === false) return result;

  const before = doc.activeElement as HTMLElement | null;
  const run = options.run ?? runDirect;
  const checked = new Set<Element>();
  for (const { name, el } of roots) {
    const ruleSet = ruleSetFor(name, el, options, supported);
    if (!ruleSet) continue;
    checked.add(el);
    result.checks.push(await checkOf(name, ruleSet, 'pattern', el, options));
  }
  if (options.checks === 'widgets') {
    for (const entry of widgetRoots(state.entries, supported)) {
      if (checked.has(entry.el) || !entry.el.isConnected) continue;
      const ruleSet = ROLE_RULE_SETS[entry.role];
      if (!ruleSet) continue;
      result.checks.push(await checkOf(entry.role, ruleSet, 'role', entry.el, options));
    }
  }
  if (before?.isConnected && doc.activeElement !== before) {
    await run(async () => before.focus({ preventScroll: true }));
    await settle(run);
  }
  return result;
}

// ---------------------------------------------------------------------------------------------------------------
// Drift

export interface CensusDelta {
  before: number;
  after: number;
  delta: number;
}

export interface CensusDiff {
  coverage: CensusDelta;
  interactive: CensusDelta;
  sdk: CensusDelta;
  other: CensusDelta;
  /** Roles whose SDK or hand-rolled count changed. */
  roles: Record<string, { sdk: CensusDelta; other: CensusDelta }>;
  patterns: { added: string[]; removed: string[] };
  /** Failure keys (`<rule> @ <path>`) new in `after`, and those gone from it. */
  failures: { added: string[]; fixed: string[] };
  /** Hand-rolled controls in `after` whose path was not hand-rolled in `before` (sampled lists only). */
  newHandRolled: CensusRef[];
  /** True when coverage fell, hand-rolled controls grew, or a check or treatment failure appeared. */
  regressed: boolean;
}

const delta = (before: number, after: number): CensusDelta => ({ before, after, delta: Math.round((after - before) * 1000) / 1000 });

const failureKeys = (c: Census) =>
  new Set([
    ...c.checks.flatMap((check) => check.failures.map((f) => `${f.rule} @ ${f.path || check.root.path}`)),
    ...c.treatments.flatMap((t) => t.failures.map((f) => `${f.rule} @ ${f.path || t.root.path}`)),
    ...c.conflicts.map((f) => `${f.rule} @ ${f.path}`),
  ]);

/** Compares two censuses of the same page: migration (coverage up, hand-rolled down) and drift (new failures). */
export function diffCensus(before: Census, after: Census): CensusDiff {
  if (before.version !== after.version) throw new Error(`[acc-sdk] diffCensus compares census version ${before.version} with ${after.version}; take both with one SDK.`);
  const roles: CensusDiff['roles'] = {};
  for (const role of [...new Set([...Object.keys(before.roles), ...Object.keys(after.roles)])].sort()) {
    const a = before.roles[role];
    const b = after.roles[role];
    const sdk = delta(a?.sdk ?? 0, b?.sdk ?? 0);
    const other = delta(a?.other ?? 0, b?.other ?? 0);
    if (sdk.delta || other.delta) roles[role] = { sdk, other };
  }
  const beforeFailures = failureKeys(before);
  const afterFailures = failureKeys(after);
  const added = [...afterFailures].filter((key) => !beforeFailures.has(key)).sort();
  const fixed = [...beforeFailures].filter((key) => !afterFailures.has(key)).sort();
  const beforePaths = new Set(Object.values(before.roles).flatMap((role) => role.samples.map((s) => s.path)));
  const newHandRolled = Object.values(after.roles).flatMap((role) => role.samples.filter((s) => !beforePaths.has(s.path)));
  const coverage = delta(before.totals.coverage, after.totals.coverage);
  const other = delta(before.totals.other, after.totals.other);
  return {
    coverage,
    interactive: delta(before.totals.interactive, after.totals.interactive),
    sdk: delta(before.totals.sdk, after.totals.sdk),
    other,
    roles,
    patterns: {
      added: Object.keys(after.patterns).filter((name) => !before.patterns[name]),
      removed: Object.keys(before.patterns).filter((name) => !after.patterns[name]),
    },
    failures: { added, fixed },
    newHandRolled,
    regressed: coverage.delta < 0 || other.delta > 0 || added.length > 0,
  };
}

/** A short text report for a test message or a terminal: totals, roles with hand-rolled controls, failures. */
export function formatCensus(c: Census): string {
  const t = c.totals;
  const lines = [
    `census ${c.url || '(no url)'}: ${t.interactive} interactive, ${t.sdk} on the SDK, ${t.other} hand-rolled (coverage ${(t.coverage * 100).toFixed(1)}%), ${t.parts} parts, ${t.patterns} pattern roots.`,
  ];
  const handRolled = Object.entries(c.roles)
    .filter(([, role]) => role.other > 0)
    .sort(([, a], [, b]) => b.other - a.other)
    .map(([name, role]) => `${name} ${role.other}/${role.total}`);
  if (handRolled.length) lines.push(`hand-rolled by role: ${handRolled.join(', ')}.`);
  if (t.focusableWithoutRole) lines.push(`${t.focusableWithoutRole} focusable element(s) with no interactive role.`);
  if (c.targets.measured && c.targets.small) lines.push(`${c.targets.small} target(s) under ${c.targets.size}px.`);
  for (const problem of c.conflicts) lines.push(`- ${problem.rule}: ${problem.where}: ${problem.message}`);
  for (const check of c.checks) {
    lines.push(`checkPattern("${check.ruleSet}") on ${check.root.where}: ${check.passed ? 'passed' : `${check.failures.length} failure(s)`}.`);
    for (const f of check.failures) lines.push(`- ${f.rule}: ${f.where}: ${f.message}`);
  }
  for (const treatment of c.treatments) {
    lines.push(`checkTreatment("${treatment.pattern}") on ${treatment.root.where}: ${treatment.passed ? 'passed' : `${treatment.failures.length} failure(s)`}.`);
    for (const f of treatment.failures) lines.push(`- ${f.rule}: ${f.message}`);
  }
  return lines.join('\n');
}
