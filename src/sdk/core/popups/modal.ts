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

// What being modal does to the page: Tab stays inside, the page behind goes inert, the page stops scrolling. Several
// modals can hold the page at once (a confirm over a dialog): only the topmost traps Tab, and each side effect is
// counted so the last release puts back exactly what the first hold changed.

import { canFocus, focusElement, tabbables } from '../kernel/dom.ts';
import { floatsOf, foreignModalAboveEl, ownsOpenLayer, insideLayerTree, inPersistentLayer, onPersistent, persistentLayers } from './layers.ts';
import { atTabEdge, entryStop, hasInnerParts, letFieldTakeTab, stopAfter } from './tabEdges.ts';

export interface ModalOptions {
  /** Keeps Tab and Shift+Tab inside, wrapping at the ends, and pulls focus back if it lands behind. Defaults to true. */
  trap?: boolean;
  /** Makes the page beside the modal inert (and hidden from assistive technology). Defaults to true. */
  inert?: boolean;
  /** Stops the page scrolling, keeping the scrollbar's room so nothing shifts. Defaults to true. */
  scrollLock?: boolean;
}

export interface Modal {
  /** Holds the page for `el` until the returned release runs. Safe to release twice. */
  hold(el: HTMLElement): () => void;
  /** Whether it holds the page now. */
  held(): boolean;
}

interface ModalRealm {
  /** Elements holding the page with a trap, oldest first: only the last one traps. */
  traps: HTMLElement[];
  /** How many holders made each element inert. */
  inert: WeakMap<Element, number>;
  /** Scroll lock holders per document, and the restore of the first lock. */
  locks: WeakMap<Document, { count: number; restore: () => void }>;
  /** Elements holding the page's scroll, oldest first: only the last one decides what may scroll. */
  scrollHolders?: HTMLElement[];
  /** Elements holding the page inert, oldest first: only the last one applies (`inertOutside`). */
  inertHolders?: InertHolder[];
  /** Hear a modal start or stop trapping focus (`onModalsChange`). */
  trapListeners?: Set<() => void>;
}

const realm = ((globalThis as Record<symbol, unknown>)[Symbol.for('acc.sdk.modal@1')] ??= {
  traps: [],
  inert: new WeakMap(),
  locks: new WeakMap(),
}) as ModalRealm;

// ── Scroll lock ─────────────────────────────────────────────────────────────────────────────────────────────────

const SCROLLS = /(auto|scroll|overlay)/;

/** Whether `node` is a scroll box that can still move by (dx, dy). */
function canScroll(node: Element, dx: number, dy: number): boolean {
  const style = node.ownerDocument.defaultView?.getComputedStyle(node);
  if (!style) return false;
  if (dy !== 0 && SCROLLS.test(style.overflowY) && node.scrollHeight > node.clientHeight) {
    if (dy > 0 ? node.scrollTop + node.clientHeight < node.scrollHeight - 1 : node.scrollTop > 0) return true;
  }
  if (dx !== 0 && SCROLLS.test(style.overflowX) && node.scrollWidth > node.clientWidth) {
    if (dx > 0 ? node.scrollLeft + node.clientWidth < node.scrollWidth - 1 : node.scrollLeft > 0) return true;
  }
  return false;
}

/** Whether a scroll box between `target` and `root` (or the body, for a layer the modal opened) takes the move. */
function scrollsWithin(target: Node, root: Element | null, dx: number, dy: number): boolean {
  const body = target.ownerDocument?.body;
  for (let node: Element | null = target instanceof Element ? target : target.parentElement; node && node !== body; node = node.parentElement) {
    if (canScroll(node, dx, dy)) return true;
    if (node === root) return false;
  }
  return false;
}

const scrollHolderList = () => (realm.scrollHolders ??= []);
const topScrollHolder = () => scrollHolderList().filter((el) => el.isConnected).at(-1) ?? null;

/**
 * While `el` holds the page, a wheel or a touch drag scrolls only a scroll box inside it (or inside a layer it opened,
 * or a persistent layer) that can still move that way. Everything else is stopped: an inner page scroller behind the
 * modal (ACC scrolls an `overflow-y-auto` box, not `<html>`; review F-06), and a scroll box in the modal at its end,
 * whose move would chain to the page. A kit Dialog above it keeps its own scrolling. Returns the release.
 */
function holdScroll(el: HTMLElement): () => void {
  const doc = el.ownerDocument;
  const holders = scrollHolderList();
  holders.push(el);
  const blocks = (target: EventTarget | null, dx: number, dy: number) => {
    if (topScrollHolder() !== el || !(target instanceof Node) || foreignModalAboveEl(el)) return false;
    if (!allowed(el, target)) return true;
    return !scrollsWithin(target, el.contains(target) ? el : null, dx, dy);
  };
  const onWheel = (event: WheelEvent) => {
    // Ctrl with the wheel is the browser's zoom (and a trackpad pinch): never the page's scroll.
    if (event.defaultPrevented || event.ctrlKey) return;
    if (blocks(event.target, event.deltaX, event.deltaY)) event.preventDefault();
  };
  let last: { x: number; y: number } | null = null;
  const pointOf = (event: TouchEvent) => {
    const touch = event.touches?.[0];
    return touch ? { x: touch.clientX, y: touch.clientY } : null;
  };
  const onTouchStart = (event: TouchEvent) => {
    last = pointOf(event);
  };
  const onTouchMove = (event: TouchEvent) => {
    if (event.defaultPrevented || (event.touches && event.touches.length > 1)) return;
    const point = pointOf(event);
    // A finger moving up scrolls the content down.
    const dx = point && last ? last.x - point.x : 0;
    const dy = point && last ? last.y - point.y : 0;
    last = point;
    if (blocks(event.target, dx, dy)) event.preventDefault();
  };
  const options = { capture: true, passive: false } as const;
  doc.addEventListener('wheel', onWheel, options);
  doc.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
  doc.addEventListener('touchmove', onTouchMove, options);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    doc.removeEventListener('wheel', onWheel, options);
    doc.removeEventListener('touchstart', onTouchStart, { capture: true });
    doc.removeEventListener('touchmove', onTouchMove, options);
    const index = holders.lastIndexOf(el);
    if (index !== -1) holders.splice(index, 1);
  };
}

/**
 * Stops the page scrolling; the first lock freezes `<html>` and the last release thaws it. Given the modal's element
 * (what `createModal` passes), it also stops every other scroll box: only a box inside the modal that can still move
 * takes a wheel or a touch drag. Returns the release.
 */
export function lockScroll(target: Document | HTMLElement = document): () => void {
  const doc = target instanceof Document || (target as Node).nodeType === 9 ? (target as Document) : (target as HTMLElement).ownerDocument;
  const releaseHold = target === doc ? null : holdScroll(target as HTMLElement);
  let entry = realm.locks.get(doc);
  if (!entry) {
    const root = doc.documentElement;
    const view = doc.defaultView;
    const scrollbar = view ? Math.max(0, view.innerWidth - root.clientWidth) : 0;
    const before = { overflow: root.style.overflow, paddingRight: root.style.paddingRight, gutter: root.style.getPropertyValue('scrollbar-gutter') };
    root.style.overflow = 'hidden';
    // A classic scrollbar takes room: keep it, so the page doesn't jump sideways when the lock lands.
    if (scrollbar > 0) {
      const padding = parseFloat(view?.getComputedStyle(root).paddingRight ?? '') || 0;
      root.style.paddingRight = `${padding + scrollbar}px`;
    }
    entry = {
      count: 0,
      restore: () => {
        root.style.overflow = before.overflow;
        root.style.paddingRight = before.paddingRight;
        if (before.gutter) root.style.setProperty('scrollbar-gutter', before.gutter);
      },
    };
    realm.locks.set(doc, entry);
  }
  entry.count++;
  let released = false;
  const held = entry;
  return () => {
    if (released) return;
    released = true;
    releaseHold?.();
    held.count--;
    if (held.count > 0) return;
    held.restore();
    realm.locks.delete(doc);
  };
}

// ── Inert ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** The SDK presence marks a closing surface `inert` for its exit only (`presenceAttrs`): that inert is not the caller's. */
const transientInert = (el: Element) => el.getAttribute('data-state') === 'closing';

const markInert = (el: Element) => {
  el.setAttribute('inert', '');
  el.setAttribute('data-sdk-inert', '');
};

/**
 * Watches the elements a modal holds inert: when their own `inert` goes while held (a closing drawer that reopens or
 * finishes its exit, a caller dropping theirs), the modal puts it back as its own (review XF-12).
 */
const watchers = new WeakMap<Document, MutationObserver>();
function watchInert(el: Element): void {
  const doc = el.ownerDocument;
  const View = doc.defaultView as (Window & { MutationObserver?: typeof MutationObserver }) | null;
  if (!View?.MutationObserver) return;
  let observer = watchers.get(doc);
  if (!observer) {
    observer = new View.MutationObserver((records) => {
      for (const record of records) {
        const target = record.target as Element;
        if (!target.hasAttribute('inert') && (realm.inert.get(target) ?? 0) > 0) markInert(target);
      }
    });
    watchers.set(doc, observer);
  }
  observer.observe(el, { attributes: true, attributeFilter: ['inert'] });
}

function setInert(el: Element): () => void {
  const count = realm.inert.get(el) ?? 0;
  if (count === 0) {
    // Caller-owned inert stays the caller's; the modal only keeps it there while it holds. A transient (closing) inert
    // becomes the modal's, so it outlasts the exit.
    if (!el.hasAttribute('inert') || transientInert(el)) markInert(el);
    watchInert(el);
  }
  realm.inert.set(el, count + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const left = (realm.inert.get(el) ?? 1) - 1;
    realm.inert.set(el, left);
    if (left > 0) return;
    realm.inert.delete(el);
    if (!el.hasAttribute('data-sdk-inert')) return;
    el.removeAttribute('data-sdk-inert');
    // A surface that is closing again keeps the inert its presence gave it.
    if (!transientInert(el)) el.removeAttribute('inert');
  };
}

interface InertHolder {
  el: HTMLElement;
  /** Undoes what this holder applied; null while it applies nothing (a modal under the top one). */
  release: (() => void) | null;
}

const inertHolders = () => (realm.inertHolders ??= []);

const FOREIGN_MODAL = '[aria-modal="true"], dialog[open]';

/** Whether a `<dialog>` is in the browser's top layer (`showModal()`); false in an engine without `:modal` (jsdom). */
const inTopLayerModal = (node: Element): boolean => {
  try {
    return node.localName === 'dialog' && node.matches(':modal');
  } catch {
    return false;
  }
};

/**
 * Applies inert beside `el`: on each level from `el` up to the body, the siblings that are page content. A sibling that
 * holds a persistent layer (a side panel or toast inside the app root) or a top-layer modal `<dialog>` is not kept whole
 * and not made inert: the walk goes down to that element and makes the siblings along its own branch inert, so only it
 * stays live (review wave3-xfamily XH-03). A persistent layer added or removed while this holds applies it again.
 */
function applyInert(el: HTMLElement): () => void {
  // A modal from outside the SDK shown above (a kit Dialog opened later, portaled after it) is not page content.
  const foreignAbove = (node: Element) =>
    [node, ...node.querySelectorAll(FOREIGN_MODAL)].some(
      (modal) => modal.matches(FOREIGN_MODAL) && !!(el.compareDocumentPosition(modal) & Node.DOCUMENT_POSITION_FOLLOWING) && foreignModalAboveEl(el),
    );
  /** Elements that stay live wherever they sit: persistent layers, and top-layer modal dialogs above this modal. */
  const shelters = (): Element[] => [
    ...persistentLayers(),
    ...[...el.ownerDocument.querySelectorAll('dialog[open]')].filter((d) => d !== el && !d.contains(el) && inTopLayerModal(d) && !inTopLayerModal(el)),
  ];
  const apply = (): (() => void) => {
    const releases: (() => void)[] = [];
    const live = shelters();
    const keep = (node: Element) =>
      node.matches('script, style, template, [data-sdk-announcer]') ||
      live.some((shelter) => shelter === node || shelter.contains(node)) ||
      // A layer this modal opened (a menu portaled after it) stays live, also when the modal applies again later.
      insideLayerTree(el, node) ||
      foreignAbove(node);
    // Makes the siblings inert on each level from `from` up to `top` (exclusive), descending into a sibling that holds a
    // shelter instead of marking it.
    const walk = (from: Element, top: Element) => {
      for (let node: Element | null = from; node && node !== top; node = node.parentElement) {
        const parent: Element | null = node.parentElement;
        if (!parent) break;
        for (const sibling of Array.from(parent.children)) {
          if (sibling === node || keep(sibling)) continue;
          const inner = live.find((shelter) => sibling.contains(shelter));
          if (inner) walk(inner, sibling);
          else releases.push(setInert(sibling));
        }
        if (parent === top) break;
      }
    };
    walk(el, el.ownerDocument.body);
    return () => releases.splice(0).forEach((release) => release());
  };
  let current = apply();
  // A persistent element registered (or gone) while this holds: apply again, the new set before the old lets go, so
  // nothing that stays inert flashes live.
  const again = () => {
    const previous = current;
    current = apply();
    previous();
  };
  const stopKeeping = onPersistent(() => {
    again();
    return again;
  });
  return () => {
    stopKeeping();
    current();
  };
}

/**
 * Only the topmost holder applies inert, the way only the topmost modal traps Tab: two modals in sibling subtrees (or
 * held out of page order) would otherwise mark each other inert and leave nothing on the page usable (review XG-03).
 * The new top applies before the old one lets go, so nothing behind flashes live.
 */
function recomputeInert(): void {
  const holders = inertHolders();
  const top = holders.filter((holder) => holder.el.isConnected).at(-1) ?? null;
  if (top && !top.release) top.release = applyInert(top.el);
  for (const holder of holders) {
    if (holder === top || !holder.release) continue;
    const release = holder.release;
    holder.release = null;
    release();
  }
}

/**
 * Makes everything beside `el` inert: on each level from `el` up to the body, the siblings that are page content.
 * Persistent layers (`bindPersistentLayer`), layers the modal opened, and elements added later (a menu the modal opens,
 * portaled after it) stay live. Holders form a stack: only the topmost applies, so the modal under it goes inert with
 * the page and comes back when the top one releases. Returns the release.
 */
export function inertOutside(el: HTMLElement): () => void {
  const holder: InertHolder = { el, release: null };
  inertHolders().push(holder);
  recomputeInert();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const holders = inertHolders();
    const index = holders.indexOf(holder);
    if (index !== -1) holders.splice(index, 1);
    const mine = holder.release;
    holder.release = null;
    recomputeInert();
    mine?.();
  };
}

// ── Focus trap ──────────────────────────────────────────────────────────────────────────────────────────────────

const topTrap = () => realm.traps.filter((el) => el.isConnected).at(-1) ?? null;

const trapListeners = () => (realm.trapListeners ??= new Set());
const emitTraps = () => [...trapListeners()].forEach((listener) => listener());

/** The modals that hold the page now (each trapping focus), oldest first. */
export const openModals = (): readonly HTMLElement[] => realm.traps.filter((el) => el.isConnected);

/**
 * Hears every modal that starts or stops holding the page: a persistent layer that must step aside for a modal opened
 * over it (the toast, `ToastHost`). Returns the removal.
 */
export function onModalsChange(listener: () => void): () => void {
  trapListeners().add(listener);
  return () => {
    trapListeners().delete(listener);
  };
}

/** Whether focus at `node` counts as inside the modal: in it, in a layer it opened, or in a persistent layer. */
const allowed = (el: HTMLElement, node: Node | null) => !!node && (insideLayerTree(el, node) || inPersistentLayer(node));

function firstStop(el: HTMLElement): HTMLElement {
  // A leading radio group is entered on its checked radio (review wave4-xfamily XJ-11).
  return entryStop(el, false) ?? el;
}

/**
 * Keeps Tab inside `el` while it is the topmost trap: Tab past the last stop goes to the first and Shift+Tab before
 * the first to the last. It acts only at those two edges, in the browser's own order: a radio group is one stop, and a
 * date or time field walks its inner parts before Tab leaves it (`tabEdges.ts`). A layer the modal opened (a menu
 * portaled after it) keeps its own Tab. Focus that lands behind the modal is pulled back. Returns the release.
 */
export function trapFocus(el: HTMLElement): () => void {
  const doc = el.ownerDocument;
  realm.traps.push(el);
  emitTraps();
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Tab' || event.defaultPrevented || topTrap() !== el) return;
    // A kit Dialog opened above this modal keeps its own Tab (review XF-01).
    if (foreignModalAboveEl(el)) return;
    const active = doc.activeElement;
    const backward = event.shiftKey;
    // Where Tab enters again past the edge: the first stop (the last for Shift+Tab), a radio group on its checked radio.
    const wrap = () => focusElement(entryStop(el, backward) ?? el);
    if (active && !el.contains(active) && allowed(el, active)) {
      // In a float a control of the modal opened (a hover card portaled out of it): at the float's edge, Tab goes on in
      // the modal after that control (wrapping), Shift+Tab back to it (review wave4-xfamily XJ-02). Elsewhere, and in
      // any other layer the modal opened or a persistent layer: its own Tab rules.
      const float = floatsOf(el).find((one) => one.el.contains(active));
      if (!float) return;
      const atEdge = active === float.el ? backward || !tabbables(float.el).length : atTabEdge(float.el, active, backward);
      if (!atEdge) return;
      const leave = () => {
        if (backward && canFocus(float.anchor)) focusElement(float.anchor);
        else if (backward) wrap();
        else {
          const next = stopAfter(el, float.anchor);
          if (next) focusElement(next);
          else wrap();
        }
      };
      if (active !== float.el && hasInnerParts(active)) {
        letFieldTakeTab(active as HTMLElement, backward, leave);
        return;
      }
      event.preventDefault();
      leave();
      return;
    }
    const outside = !active || !el.contains(active);
    if (outside || (backward && active === el) || (!tabbables(el).length && active === el)) {
      event.preventDefault();
      wrap();
      return;
    }
    if (!atTabEdge(el, active, backward)) {
      // WebKit's default Tab moves only between text fields: from the last one it skips the buttons after it and leaves
      // focus on the page body. A task later, focus that fell out comes back to the entry stop.
      setTimeout(() => {
        const now = doc.activeElement;
        if (topTrap() === el && el.isConnected && !foreignModalAboveEl(el) && (!now || now === doc.body || !allowed(el, now))) wrap();
      });
      return;
    }
    // The last control opened a float with stops (a hover card): Tab enters it before wrapping (review XJ-02).
    if (!backward) {
      const float = floatsOf(el).find((one) => one.anchor === active || one.anchor.contains(active));
      const into = float ? entryStop(float.el, false) : null;
      if (into) {
        event.preventDefault();
        focusElement(into);
        return;
      }
    }
    // The control opened a layer that keeps its own keys (a picker's list: Tab picks the option the person moved to): that
    // layer's handler hears the key first, and the trap wraps after it, in the bubble phase, only if nothing took it.
    if (ownsOpenLayer(el, active)) {
      const late = (after: KeyboardEvent) => {
        doc.removeEventListener('keydown', late);
        if (after !== event || event.defaultPrevented) return;
        const now = doc.activeElement;
        if (now && el.contains(now) && now !== active && !atTabEdge(el, now, backward)) return;
        event.preventDefault();
        wrap();
      };
      doc.addEventListener('keydown', late);
      setTimeout(() => doc.removeEventListener('keydown', late));
      return;
    }
    // A field with inner parts keeps the key until the browser leaves its last (first) part.
    if (hasInnerParts(active)) {
      letFieldTakeTab(active as HTMLElement, backward, wrap);
      return;
    }
    event.preventDefault();
    wrap();
  };
  const onFocusIn = (event: FocusEvent) => {
    if (topTrap() !== el) return;
    const target = event.target as Node | null;
    if (!target || target === doc.body || allowed(el, target)) return;
    if (foreignModalAboveEl(el)) return;
    const back = firstStop(el);
    if (canFocus(back) || back === el) focusElement(back);
  };
  doc.addEventListener('keydown', onKeyDown, true);
  doc.addEventListener('focusin', onFocusIn, true);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    doc.removeEventListener('keydown', onKeyDown, true);
    doc.removeEventListener('focusin', onFocusIn, true);
    const index = realm.traps.lastIndexOf(el);
    if (index !== -1) realm.traps.splice(index, 1);
    emitTraps();
  };
}

/**
 * The focus trap and the page effects of a modal dialog or sheet, as one helper. Hold it while the modal is open and
 * release it as its exit starts (presence `closing`), so the page is usable again and focus can return to the trigger.
 *
 * ```ts
 * const modal = createModal();
 * const release = modal.hold(dialogEl); // Tab wraps inside, the page is inert, scrolling stops
 * release();
 * ```
 */
export function createModal(options: ModalOptions = {}): Modal {
  // Every hold counts on its own: a second hold before the first's release leaves both in place (review XF-12).
  let holds = 0;
  return {
    hold(el) {
      const own: (() => void)[] = [];
      if (options.trap ?? true) own.push(trapFocus(el));
      if (options.inert ?? true) own.push(inertOutside(el));
      if (options.scrollLock ?? true) own.push(lockScroll(el));
      holds++;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        holds--;
        own.splice(0).reverse().forEach((release) => release());
      };
    },
    held: () => holds > 0,
  };
}

/** For tests: whether any modal traps focus now. */
export const modalTrapCount = (): number => realm.traps.length;
