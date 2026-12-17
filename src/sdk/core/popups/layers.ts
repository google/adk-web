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

// The one stack every SDK layer joins. Internal: behaviors use `bindLayer`, `bindPersistentLayer` and `createModal`,
// never this module.

import { isDragging } from '../drag/bindDrag.ts';
import { isInertOrHidden } from '../kernel/dom.ts';
import { isComposing } from '../kernel/events.ts';
import { quietHover } from './hover.ts';

export interface Layer {
  el: HTMLElement;
  parent: Layer | null;
  /** A modal layer swallows the press outside that closes it, so it never reaches the page, and shields the layers under it. Read on every event. */
  readonly modal: boolean;
  /** False once the layer starts closing: a closing layer hears no Escape or press and is not "open". */
  active(): boolean;
  /** Whether a node counts as inside: the element, its trigger, anything the owner adds. */
  contains(target: Node): boolean;
  /**
   * The node that decides the parent: the trigger, else the element. Read again when a closing layer reopens, so it
   * nests under the layer its trigger sits in now (review XF-09).
   */
  anchor?(): Node | null;
  /** Whether this layer takes an Escape whose target is `target`. Defaults to yes. */
  hearsEscape?(target: Node): boolean;
  onEscape(event: KeyboardEvent): void;
  onOutsidePress(event: Event): void;
  onFocusOutside?(event: FocusEvent): void;
  onWindowBlur?(event: FocusEvent): void;
}

interface Realm {
  stack: Layer[];
  stop: (() => void) | null;
  /** Elements that stay live over every layer (a toast region, a side panel): never inert, presses there never dismiss. */
  persistent?: Set<Element>;
  /** Modal side effects that must let a new persistent element go (`createModal` un-inerts it). */
  keepers?: Set<(el: Element) => () => void>;
  /** Whether each layer was open when the stack last looked, to see a closing layer reopen. */
  seen?: WeakMap<Layer, boolean>;
}

const realm = ((globalThis as Record<symbol, unknown>)[Symbol.for('acc.sdk.layers@1')] ??= {
  stack: [],
  stop: null,
}) as Realm;

const persistentSet = () => (realm.persistent ??= new Set());
const keeperSet = () => (realm.keepers ??= new Set());

const seenMap = () => (realm.seen ??= new WeakMap());

/** Whether `layer` sits under `ancestor` through its parents. */
const descends = (layer: Layer, ancestor: Layer): boolean => {
  for (let node = layer.parent; node; node = node.parent) if (node === ancestor) return true;
  return false;
};

let syncing = false;

/**
 * A layer that reopened during its exit (still mounted, so nothing bound it again) goes back to the top of the stack,
 * under the layer its trigger sits in now, with its open children after it (review XF-09). The stack looks before every
 * event it handles and before every push, so it sees each layer close and open.
 */
function sync(): void {
  if (syncing) return;
  syncing = true;
  try {
    const seen = seenMap();
    const reopened: Layer[] = [];
    for (const layer of realm.stack) {
      const open = layer.active();
      if (open && seen.get(layer) === false) reopened.push(layer);
      seen.set(layer, open);
    }
    for (const layer of reopened) raise(layer);
  } finally {
    syncing = false;
  }
}

function raise(layer: Layer): void {
  const at = realm.stack.indexOf(layer);
  if (at === -1) return;
  realm.stack.splice(at, 1);
  const anchor = layer.anchor?.() ?? null;
  const parent = anchor ? layerAt(anchor) : null;
  layer.parent = parent && parent !== layer && !descends(parent, layer) ? parent : null;
  realm.stack.push(layer);
  for (const child of realm.stack.filter((other) => other !== layer && descends(other, layer))) {
    realm.stack.splice(realm.stack.indexOf(child), 1);
    realm.stack.push(child);
  }
}

const activeLayers = () => {
  sync();
  return realm.stack.filter((layer) => layer.active());
};
const stillOpen = (layer: Layer) => layer.active() && realm.stack.includes(layer);

const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && typeof (value as Node).nodeType === 'number';

/** Whether a node is inside a layer or any open layer nested under it (a submenu portaled elsewhere). */
export function insideTree(layer: Layer, target: Node): boolean {
  // A keydown aimed at `window` (or any non-node target) is inside no layer; `contains(window)` throws in jsdom.
  if (!isNode(target)) return false;
  if (layer.contains(target)) return true;
  return activeLayers().some((other) => other.parent === layer && insideTree(other, target));
}

/** The topmost open layer whose tree holds a node, for nesting a new layer under the one its trigger sits in. */
export function layerAt(target: Node): Layer | null {
  return [...activeLayers()].reverse().find((layer) => insideTree(layer, target)) ?? null;
}

/** The layer bound to an element, open or closing. */
export const layerOf = (el: Element | null | undefined): Layer | null => (el ? (realm.stack.find((layer) => layer.el === el) ?? null) : null);

/** Whether a node is inside the tree of the layer bound to `el` (its element, trigger, and nested layers). */
export function insideLayerTree(el: Element | null | undefined, target: Node | null | undefined): boolean {
  if (!el || !target) return false;
  const layer = layerOf(el);
  return layer ? insideTree(layer, target) : el.contains(target);
}

/**
 * The trigger of the layer that holds `node`, open or closing (a menu row's menu trigger), for focus return when the
 * row leaves with its layer. Null when no layer holds it or the layer has no trigger outside itself.
 */
export function layerTriggerOf(node: Node | null | undefined): HTMLElement | null {
  if (!isNode(node)) return null;
  for (const layer of [...realm.stack].reverse()) {
    if (!layer.el.contains(node)) continue;
    const anchor = layer.anchor?.() ?? null;
    if (anchor instanceof HTMLElement && anchor !== layer.el && !layer.el.contains(anchor)) return anchor;
  }
  return null;
}

/** The topmost open modal layer's element other than `besides`: where focus goes when nothing else is left. */
export function topModalLayer(besides: Element | null | undefined): HTMLElement | null {
  const layer = [...activeLayers()].reverse().find((one) => one.modal && one.el !== besides && one.el.isConnected);
  return layer?.el ?? null;
}

/** Layers that keep Tab to themselves (roving focus): a modal trap never steps into or out of them for Tab. */
const OWN_TAB = '[role="menu"], [role="menubar"], [role="listbox"], [role="tree"], [role="grid"]';

/** An open float a modal's control opened: its element (outside the modal) and the control it belongs to (inside). */
export interface ModalFloat {
  el: HTMLElement;
  anchor: HTMLElement;
}

/**
 * The open layers nested under the layer bound to `owner` whose element sits outside it (portaled) while
 * their anchor sits inside: a hover card, a rich tooltip or a popover opened from a dialog's control. A modal trap
 * steps Tab into and out of them at its edges (review wave4-xfamily XJ-02). Layers with their own roving Tab (a menu,
 * a listbox) are left out.
 */
export function floatsOf(owner: Element): ModalFloat[] {
  const ownerLayer = layerOf(owner);
  if (!ownerLayer) return [];
  const floats: ModalFloat[] = [];
  for (const layer of activeLayers()) {
    // `modal` here only means the layer swallows outside presses; a modal that traps focus pushes its own trap.
    if (layer === ownerLayer || !descends(layer, ownerLayer) || owner.contains(layer.el)) continue;
    if (layer.el.matches(OWN_TAB) || layer.el.querySelector(OWN_TAB)) continue;
    const anchor = layer.anchor?.() ?? null;
    if (anchor instanceof HTMLElement && anchor !== layer.el && owner.contains(anchor)) floats.push({ el: layer.el, anchor });
  }
  return floats;
}

/**
 * Whether `control` (inside `owner`) opened a layer that is open now, nested under the layer bound to `owner`: a
 * picker's list, a menu, a hover card. Such a layer's own key handler hears Tab before a modal trap acts at its edge.
 */
export function ownsOpenLayer(owner: Element, control: Element): boolean {
  const ownerLayer = layerOf(owner);
  if (!ownerLayer) return false;
  return activeLayers().some((layer) => {
    if (layer === ownerLayer || !descends(layer, ownerLayer)) return false;
    const anchor = layer.anchor?.() ?? null;
    return anchor instanceof Element && anchor !== layer.el && (anchor === control || anchor.contains(control));
  });
}

/** The open layers, oldest first. For the testing kit and devtools. */
export const openLayers = (): readonly Layer[] => activeLayers();

/** Whether a node is inside a persistent layer (`bindPersistentLayer`). */
export function inPersistentLayer(target: Node | null | undefined): boolean {
  if (!target) return false;
  for (const el of persistentSet()) if (el.isConnected && el.contains(target)) return true;
  return false;
}

/** The persistent elements still in the page, for modal side effects. */
export const persistentLayers = (): Element[] => [...persistentSet()].filter((el) => el.isConnected);

/** Registers a persistent element. Every modal side effect that holds the page lets it go. Returns the removal. */
export function addPersistent(el: Element): () => void {
  persistentSet().add(el);
  const releases = [...keeperSet()].map((keep) => keep(el));
  return () => {
    persistentSet().delete(el);
    releases.forEach((release) => release());
  };
}

/** Lets a modal side effect hear persistent elements added while it holds the page. Returns the removal. */
export function onPersistent(keep: (el: Element) => () => void): () => void {
  keeperSet().add(keep);
  return () => {
    keeperSet().delete(keep);
  };
}

/**
 * A modal from outside the SDK (the kit's Dialog) shown above the top layer: in the page after the layer's element, not
 * holding it, and not part of any SDK layer. While one shows, the stack leaves Escape and presses to it, wherever focus
 * or the pointer is (focus on the page body included).
 */
function foreignModalAbove(top: Layer): boolean {
  return foreignModalAboveEl(top.el);
}

/** Whether a modal `<dialog>` is in the browser's top layer (`showModal()`), above everything whatever its DOM place. */
const inTopLayerModal = (el: Element): boolean => {
  try {
    return el.localName === 'dialog' && el.matches(':modal');
  } catch {
    return false; // An engine without `:modal` (jsdom).
  }
};

/**
 * Whether a modal from outside the SDK shows above `el` (the element of an SDK layer or modal trap): a kit Dialog
 * later in the page, or a `<dialog>` opened with `showModal()` anywhere (review XF-07). The modal trap uses it too, so
 * a kit Dialog opened from inside an SDK modal keeps its focus and Tab (review XF-01).
 */
export function foreignModalAboveEl(el: Element): boolean {
  const doc = el.ownerDocument;
  for (const modal of doc.querySelectorAll('[aria-modal="true"], dialog[open]')) {
    if (modal === el || modal.contains(el) || isInertOrHidden(modal)) continue;
    if (activeLayers().some((layer) => insideTree(layer, modal))) continue;
    if (inTopLayerModal(modal) && !inTopLayerModal(el)) return true;
    if (el.compareDocumentPosition(modal) & Node.DOCUMENT_POSITION_FOLLOWING) return true;
  }
  return false;
}

/** The layer an Escape goes to: from the top down, the first that hears it; a modal layer ends the search. */
function escapeTarget(target: Node): Layer | null {
  for (const layer of [...activeLayers()].reverse()) {
    if (!layer.hearsEscape || layer.hearsEscape(target)) return layer;
    if (layer.modal) return null;
  }
  return null;
}

/**
 * Whether an open layer takes an Escape with focus on `target`, by the rules `listen` applies, so a page shortcut bound
 * to Escape leaves the key to the layer, whichever listened first.
 */
export function takesEscape(target: Node): boolean {
  if (isDragging()) return false;
  if (inPersistentLayer(target)) {
    const own = [...activeLayers()].reverse().find((layer) => insideTree(layer, target));
    return !!own && (!own.hearsEscape || own.hearsEscape(target));
  }
  const top = activeLayers().at(-1);
  if (!top || foreignModalAbove(top)) return false;
  if (target instanceof Element && target.closest('[data-sdk-own-escape]')) return false;
  return !!escapeTarget(target);
}

function listen(win: Window): () => void {
  let swallowClick = false;
  // A touch press decides on its click; `open` holds the layers open at its pointerdown, so a layer the same tap opened
  // (a pointerdown handler, a focus) is never dismissed by that tap's click (review XF-07).
  let touch: { x: number; y: number; target: Node; open: Set<Layer> } | null = null;
  // An Escape from content outside every layer, held until that content had its turn (`onKeyDownBubble`).
  let deferred: KeyboardEvent | null = null;

  const plan = (target: Node, only?: Set<Layer>) => {
    const dismissed: Layer[] = [];
    let consume = false;
    if (inPersistentLayer(target)) return { dismissed, consume };
    sync();
    for (const layer of [...realm.stack].reverse()) {
      if (!layer.active()) continue;
      if (only && !only.has(layer)) continue;
      if (insideTree(layer, target)) break;
      dismissed.push(layer);
      if (layer.modal) {
        consume = true;
        break;
      }
    }
    return { dismissed, consume };
  };

  const dismissAll = (dismissed: Layer[], event: Event) => {
    // A dismissal may close or unbind a layer later in the list (a child that closes its parent): skip those.
    for (const layer of dismissed) if (stillOpen(layer)) layer.onOutsidePress(event);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    deferred = null;
    if (event.key !== 'Escape' || event.defaultPrevented || isComposing(event)) return;
    // A running drag owns Escape: it puts the item back, and the dialog around it stays open.
    if (isDragging()) return;
    // Focus in a persistent element (the toast over a modal, a side panel): only a layer whose tree holds the focus
    // hears this Escape (the side panel itself, a menu opened from it); the modal under it never does. One Escape closes
    // one layer.
    if (isNode(event.target) && inPersistentLayer(event.target)) {
      const focus = event.target;
      const own = [...activeLayers()].reverse().find((layer) => insideTree(layer, focus));
      if (own && (!own.hearsEscape || own.hearsEscape(focus))) own.onEscape(event);
      return;
    }
    const top = activeLayers().at(-1);
    if (!top || foreignModalAbove(top)) return;
    // Content that uses Escape itself (a search field that clears) opts out with `data-sdk-own-escape`.
    if (event.target instanceof Element && event.target.closest('[data-sdk-own-escape]')) return;
    const target = (event.target as Node | null) ?? win.document.body;
    const inLayer = activeLayers().some((layer) => insideTree(layer, target));
    const onPage = target === win.document.body || target === win.document.documentElement || (target as unknown) === win;
    // Focus in content outside every layer, under a non-modal layer: that content hears the key first (a field that
    // clears, a grid cell editor). The layer takes it in the bubble phase unless the content handled it.
    if (!inLayer && !onPage && !top.modal) {
      deferred = event;
      return;
    }
    escapeTarget(target)?.onEscape(event);
  };

  const onKeyDownBubble = (event: KeyboardEvent) => {
    if (event !== deferred) return;
    deferred = null;
    if (event.defaultPrevented) return;
    const top = activeLayers().at(-1);
    if (!top || foreignModalAbove(top)) return;
    escapeTarget((event.target as Node | null) ?? win.document.body)?.onEscape(event);
  };

  const onPointerDown = (event: PointerEvent) => {
    swallowClick = false;
    const target = (event.composedPath?.()[0] ?? event.target) as Node;
    const top = activeLayers().at(-1);
    if (top && foreignModalAbove(top)) {
      touch = null;
      return;
    }
    if (event.pointerType === 'touch') {
      // A touch may become a scroll: decide on its click instead.
      touch = { x: event.clientX, y: event.clientY, target, open: new Set(activeLayers()) };
      return;
    }
    touch = null;
    const { dismissed, consume } = plan(target);
    if (consume) {
      event.preventDefault();
      swallowClick = true;
    }
    dismissAll(dismissed, event);
  };

  const onClick = (event: MouseEvent) => {
    if (swallowClick && event.detail) {
      swallowClick = false;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    swallowClick = false;
    if (!touch) return;
    const press = touch;
    touch = null;
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) return;
    const top = activeLayers().at(-1);
    if (top && foreignModalAbove(top)) return;
    const { dismissed, consume } = plan(press.target, press.open);
    if (consume) {
      event.preventDefault();
      event.stopPropagation();
    }
    dismissAll(dismissed, event);
  };

  const onFocusIn = (event: FocusEvent) => {
    const target = event.target as Node | null;
    if (!target || target === win.document.body || inPersistentLayer(target)) return;
    // Focus moving into a kit Dialog above the stack is not focus leaving the layers under it (review XF-07).
    const top = activeLayers().at(-1);
    if (top && foreignModalAbove(top)) return;
    for (const layer of [...activeLayers()].reverse()) {
      if (insideTree(layer, target)) break;
      if (stillOpen(layer)) layer.onFocusOutside?.(event);
    }
  };

  const onBlur = (event: FocusEvent) => {
    if (event.target !== win) return;
    for (const layer of [...activeLayers()].reverse()) if (stillOpen(layer)) layer.onWindowBlur?.(event);
  };

  win.addEventListener('keydown', onKeyDown, true);
  win.addEventListener('keydown', onKeyDownBubble);
  win.addEventListener('pointerdown', onPointerDown, true);
  win.addEventListener('click', onClick, true);
  win.addEventListener('focusin', onFocusIn, true);
  win.addEventListener('blur', onBlur);
  return () => {
    win.removeEventListener('keydown', onKeyDown, true);
    win.removeEventListener('keydown', onKeyDownBubble);
    win.removeEventListener('pointerdown', onPointerDown, true);
    win.removeEventListener('focusin', onFocusIn, true);
    win.removeEventListener('blur', onBlur);
    if (!swallowClick) {
      win.removeEventListener('click', onClick, true);
      return;
    }
    // The press that closed the last layer still owes its click: swallow it, then stop.
    const off = () => {
      win.removeEventListener('click', onClick, true);
      win.removeEventListener('pointerdown', off, true);
    };
    win.addEventListener('pointerdown', off, true);
    win.addEventListener('click', () => setTimeout(off), { capture: true, once: true });
  };
}

/** Quiets hover when a modal popup closes so an uncovered trigger beneath the resting pointer does not flash a tooltip. */
export function onModalLayerClose(): void {
  quietHover();
}

/** Pushes a layer. The window listens while any layer is in the stack. Returns the removal. */
export function pushLayer(layer: Layer): () => void {
  sync();
  realm.stack.push(layer);
  const win = layer.el.ownerDocument.defaultView;
  if (!realm.stop && win) realm.stop = listen(win);
  let popped = false;
  return () => {
    if (popped) return;
    popped = true;
    if (layer.modal) quietHover();
    const index = realm.stack.indexOf(layer);
    if (index !== -1) realm.stack.splice(index, 1);
    if (realm.stack.length === 0 && realm.stop) {
      realm.stop();
      realm.stop = null;
    }
  };
}
