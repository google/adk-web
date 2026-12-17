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

// The registry `observe`, `createHistory` and the agent bridge share: a ref per element that stays while the element
// lives, the component an element belongs to (read from its `data-sdk-part` marks), its name and row text, and every
// change the kernel's change bus reports, settled or step by step. It joins the bus only while someone listens.

import { listenChanges, type ChangeContext, type ChangeInit, type ChangeNotice } from '../kernel/change.ts';
import type { InputSource } from '../kernel/inputSource.ts';

/** A change a person or an agent made to a component, as `observe` reports it. */
export interface ObservedChange {
  /** The component's ref, like `c4`. `elementOf(ref)` finds its element. Stable while the component lives. */
  ref: string;
  /** The component, like `listbox`: its primitive's name, its root's `data-sdk-part`, or its role. */
  component: string;
  /** The instance id, when the owner has one. */
  id?: string;
  /** Its accessible name, from its root element. */
  label?: string;
  /** Other text on its row, like the agent name beside a row's menu. */
  row?: string;
  /** What changed, like `value` or `open`; for a dispatch, the action option (`onDelete`). */
  key: string;
  /** The new value. `"[redacted]"` for a password or one-time-code field, or one inside `data-agent-secret`. */
  value: unknown;
  /** The value before, redacted the same way. For a change a commit settles, the value before the interaction began. */
  previous: unknown;
  /** Why it changed, like `item-press`. A settled change has its commit's reason. */
  reason: string;
  /** Who changed it: `mouse`, `touch`, `pen`, `keyboard`, `virtual`, `programmatic` or `agent`. */
  source: InputSource;
  /** `change` for state, `dispatch` for an action option that isn't state (`onDelete`). */
  kind: 'change' | 'dispatch';
  /** Whether the value is redacted. */
  secret?: boolean;
}

/** What a registry listener hears besides the change: how to ask the owner for another value (changes only). */
export interface HeardExtras {
  rewrite?: (value: unknown, init: ChangeInit) => boolean;
  /** The owner's identity (its store, else its context), so a listener can tell owners apart. */
  owner: object;
}

export type RegistryListener = (change: ObservedChange, extras: HeardExtras) => void;

export const REDACTED = '[redacted]';

// ── Refs ─────────────────────────────────────────────────────────────────────────────────────────────────
let count = 0;
const elementRefs = new WeakMap<Element, string>();
const byRef = new Map<string, WeakRef<Element>>();

/** The ref of an element: `c<n>`, the same while the element lives. */
export function refOf(el: Element): string {
  let ref = elementRefs.get(el);
  if (!ref) {
    ref = `c${++count}`;
    elementRefs.set(el, ref);
    byRef.set(ref, new WeakRef(el));
    // Elements a page removed leave their refs behind; drop the dead ones now and then.
    if (byRef.size % 500 === 0) for (const [key, weak] of byRef) if (!weak.deref()) byRef.delete(key);
  }
  return ref;
}

/** The element a ref names, while it is alive. */
export function elementByRef(ref: string): Element | undefined {
  return byRef.get(ref)?.deref() ?? ownerRefs.get(ref)?.deref()?.element();
}

// ── Components on the page ───────────────────────────────────────────────────────────────────────────────
const PART = 'data-sdk-part';
const COMPOSITE =
  '[role="listbox"], [role="grid"], [role="treegrid"], [role="tree"], [role="tablist"], [role="radiogroup"], [role="toolbar"], [role="menu"], [role="menubar"], [role="table"], ul, ol';

/**
 * The root of the component an element belongs to: the nearest `data-sdk-part` whose name prefixes the element's part
 * (`listbox` for `listbox-option`), the part itself when it is a root, else the nearest composite widget around it.
 */
export function componentRootOf(el: Element): Element {
  const part = el.closest(`[${PART}]`);
  if (part) {
    const name = part.getAttribute(PART) ?? '';
    for (let node = part.parentElement?.closest(`[${PART}]`); node; node = node.parentElement?.closest(`[${PART}]`)) {
      const value = node.getAttribute(PART) ?? '';
      if (value && name.startsWith(`${value}-`)) return node;
    }
    return part;
  }
  return el.closest(COMPOSITE) ?? el;
}

const textOf = (el: Element): string => {
  const view = el.ownerDocument.defaultView;
  const walk = (node: Node): string => {
    let text = '';
    for (const child of node.childNodes) {
      if (child.nodeType === 3) text += child.textContent ?? '';
      else if (child instanceof Element && child.getAttribute('aria-hidden') !== 'true' && !child.hasAttribute('data-agent-hidden')) {
        const own = walk(child);
        // A block, or an item of a flex or grid box, stands apart: "Starter $12".
        const apart =
          !!own.trim() && !!view && (!/^(inline|contents)/.test(view.getComputedStyle(child).display) || /flex|grid/.test(view.getComputedStyle(node as Element).display));
        text += apart ? ` ${own} ` : own;
      }
    }
    return text;
  };
  return walk(el).replace(/\s+/g, ' ').trim();
};

/** An element's accessible name, the common cases: `aria-labelledby`, `aria-label`, a field's label, `alt`, then its text. */
export function nameOf(el: Element): string {
  const doc = el.ownerDocument;
  const ids = el.getAttribute('aria-labelledby');
  if (ids) {
    const text = ids
      .split(/\s+/)
      .map((id) => doc.getElementById(id))
      .filter((node): node is HTMLElement => !!node)
      .map(textOf)
      .join(' ')
      .trim();
    if (text) return text;
  }
  const label = el.getAttribute('aria-label')?.trim();
  if (label) return label;
  const labels = (el as HTMLInputElement).labels;
  if (labels?.length) {
    const text = [...labels].map(textOf).join(' ').trim();
    if (text) return text;
  }
  const alt = el.getAttribute('alt')?.trim();
  if (alt) return alt;
  if (el.matches('input, textarea, select')) return el.getAttribute('placeholder')?.trim() ?? '';
  return textOf(el).slice(0, 80);
}

// A table's header row holds column titles, not a record.
const isHeaderRow = (row: Element) =>
  !!row.closest('thead') ||
  (row.children.length > 0 && [...row.children].every((cell) => cell.localName === 'th' || cell.getAttribute('role') === 'columnheader'));

/** Text on the element's row that isn't its own, like the agent's name beside a row's menu. */
export function rowOf(el: Element): string | undefined {
  const row = el.closest('tr, [role="row"], li, [role="listitem"]');
  if (!row || row === el || isHeaderRow(row) || el.contains(row)) return undefined;
  const words: string[] = [];
  const walker = row.ownerDocument.createTreeWalker(row, 4);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent || el.contains(node) || parent.closest('[data-agent-hidden], [aria-hidden="true"]')) continue;
    const text = node.textContent?.trim();
    if (text) words.push(text);
  }
  return words.join(' ').slice(0, 80) || undefined;
}

const SECRET_FIELD = /\b(password|current-password|new-password|one-time-code|cc-[a-z-]+)\b/i;

/** Whether an element's value is private: inside `data-agent-secret`, or a password, one-time-code or card field. */
export function isSecretElement(el: Element): boolean {
  if (el.closest('[data-agent-secret]')) return true;
  const fields = el.matches('input') ? [el] : [...el.querySelectorAll('input')];
  return fields.some((field) => SECRET_FIELD.test(`${field.getAttribute('type') ?? ''} ${field.getAttribute('autocomplete') ?? ''}`));
}

/** Whether an element sits in a region agents stay out of (`data-agent-hidden`). */
export const isAgentHidden = (el: Element): boolean => !!el.closest('[data-agent-hidden]');

// ── Owners the change bus reports ────────────────────────────────────────────────────────────────────────
interface Owner {
  ref: string;
  context: WeakRef<object>;
  last?: WeakRef<Element>;
  /** Keys the owner commits: declared on its context, or learned from its first commit. */
  commits: Set<string>;
  /** Each held key's value before the first step not yet committed. */
  started: Map<string, unknown>;
  rewrites: Map<string, (value: unknown, init: ChangeInit) => boolean>;
  element(): Element | undefined;
}

const owners = new WeakMap<object, Owner>();
const ownerRefs = new Map<string, WeakRef<Owner>>();

type Shape = Partial<Pick<ChangeContext<unknown, object>, 'id' | 'name' | 'element' | 'commits'>>;

function ownerFor(notice: ChangeNotice): Owner {
  const identity = notice.store ?? notice.owner;
  let owner = owners.get(identity);
  const context = notice.owner as Shape;
  if (!owner) {
    const contextRef = new WeakRef(notice.owner);
    const record: Owner = {
      ref: '',
      context: contextRef,
      commits: new Set(context.commits ?? []),
      started: new Map(),
      rewrites: new Map(),
      element() {
        const shape = contextRef.deref() as Shape | undefined;
        const root = typeof shape?.element === 'function' ? shape.element('root') : null;
        return root ?? record.last?.deref();
      },
    };
    owner = record;
    owners.set(identity, owner);
  } else if (notice.kind !== 'dispatch' && typeof context.element === 'function') {
    // A primitive passes the same context to both; keep the one that can point at its element.
    owner.context = new WeakRef(notice.owner);
  }
  const target = notice.event?.target;
  if (target instanceof Element) owner.last = new WeakRef(componentRootOf(target));
  if (!owner.ref || owner.ref.startsWith('o')) {
    const el = owner.element();
    if (el) {
      // An owner first heard with no element (a standalone hook changed by code) takes its element's ref once one is
      // known, so `elementOf` and an agent's snapshot name it the same way (review wave3-xfamily XH-14).
      if (owner.ref) ownerRefs.delete(owner.ref);
      owner.ref = refOf(el);
    } else if (!owner.ref) {
      owner.ref = `o${++count}`;
      ownerRefs.set(owner.ref, new WeakRef(owner));
      // Owners that went away leave their refs behind; drop the dead ones now and then (XH-14).
      if (ownerRefs.size % 100 === 0) for (const [key, weak] of ownerRefs) if (!weak.deref()) ownerRefs.delete(key);
    }
  }
  return owner;
}

function describeOwner(owner: Owner): Pick<ObservedChange, 'ref' | 'component' | 'id' | 'label' | 'row' | 'secret'> {
  const shape = owner.context.deref() as Shape | undefined;
  const el = owner.element();
  const component = shape?.name ?? el?.getAttribute(PART) ?? el?.getAttribute('role') ?? el?.localName ?? 'component';
  const described: Pick<ObservedChange, 'ref' | 'component' | 'id' | 'label' | 'row' | 'secret'> = { ref: owner.ref, component };
  if (shape?.id) described.id = shape.id;
  if (el) {
    const label = nameOf(el);
    if (label) described.label = label;
    const row = rowOf(el);
    if (row) described.row = row;
    if (isSecretElement(el)) described.secret = true;
  }
  return described;
}

// ── Listening ────────────────────────────────────────────────────────────────────────────────────────────
// Every listener, and whether it hears each step (`live`) rather than settled changes.
const listeners = new Map<RegistryListener, boolean>();
let stopBus: (() => void) | null = null;

const isPerson = (source: InputSource) => source !== 'programmatic' && source !== 'agent';

function send(owner: Owner, change: Omit<ObservedChange, 'ref' | 'component'>, extras: HeardExtras, live: boolean | undefined) {
  const described = describeOwner(owner);
  const secret = described.secret;
  const full: ObservedChange = {
    ...described,
    ...change,
    value: secret ? REDACTED : change.value,
    previous: secret ? REDACTED : change.previous,
  };
  for (const [listener, hearsSteps] of [...listeners]) {
    if (live === undefined || live === hearsSteps) listener(full, extras);
  }
}

function heard(notice: ChangeNotice) {
  const owner = ownerFor(notice);
  const extras: HeardExtras = { owner: notice.store ?? notice.owner };
  if (notice.kind === 'dispatch') {
    send(owner, { key: notice.key, value: notice.value, previous: undefined, reason: notice.reason, source: notice.source, kind: 'dispatch' }, extras, undefined);
    return;
  }
  if (notice.kind === 'commit') {
    owner.commits.add(notice.key);
    if (!owner.started.has(notice.key)) return;
    const previous = owner.started.get(notice.key);
    owner.started.delete(notice.key);
    extras.rewrite = owner.rewrites.get(notice.key);
    send(owner, { key: notice.key, value: notice.value, previous, reason: notice.reason, source: notice.source, kind: 'change' }, extras, false);
    return;
  }
  if (notice.rewrite) owner.rewrites.set(notice.key, notice.rewrite);
  extras.rewrite = notice.rewrite;
  const change = { key: notice.key, value: notice.value, previous: notice.previous, reason: notice.reason, source: notice.source, kind: 'change' as const };
  // A person's steps on a key the owner commits are held for the commit; a change no person made is reported now.
  const held = owner.commits.has(notice.key) && isPerson(notice.source);
  if (held) {
    if (!owner.started.has(notice.key)) owner.started.set(notice.key, notice.previous);
    send(owner, change, extras, true);
    return;
  }
  owner.started.delete(notice.key);
  send(owner, change, extras, undefined);
}

/** Hears every settled change, or every step when `live` is true, until the returned function runs. */
export function listen(listener: RegistryListener, live = false): () => void {
  listeners.set(listener, live);
  stopBus ??= listenChanges(heard);
  return () => {
    listeners.delete(listener);
    if (!listeners.size && stopBus) {
      stopBus();
      stopBus = null;
    }
  };
}
