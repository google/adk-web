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
 * Right-edge magnetic tick rail for Home views.
 * Displays one tick per section within the active Home view/tab in DOM order (`homeRailStopsOf`: any `[data-home-global-modules]`
 * sections when present, every section of the open view's `[data-home-group-stack]`, or every section within a pinned
 * extension's `[data-home-rail-section]` details view, morphing live across sub-tab switches), expands hovered ticks
 * magnetically using `createTickPhysics`, reveals a single inverse tooltip pill for the hovered/focused stop, and jumps
 * smoothly while marking the destination via `markHomeRailJump`.
 */
import React, { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { sourceOf } from '../../../sdk/core/kernel/inputSource.ts';
import { bindAccShortcuts } from '../../../contexts/accShortcuts.ts';
import { MotionConfigContext, motion, useIsPresent, useReducedMotion } from 'framer-motion';
import { ADK_VIEW_EXIT } from '../../../platform/core/motion.ts';
import { ACC_FLOAT_SURFACE_INVERSE } from '../../../ui/shared/elevation.ts';
import { ACC_FOCUS_RING } from '../../../ui/shared/hoverInk.ts';
import { ACC_EASE_GLIDE, ACC_FADE_S } from '../../../ui/shared/motion.ts';
import { ACC_HOME_RAIL } from '../../../copy.ts';
import {
  TICK_PAD_Y,
  TICK_PITCH,
  createTickPhysics,
  nearestTickAt,
  stripHalfHeight,
  tickHomeY,
} from './homeTickPhysics.ts';

const RAIL_INSET = 16;
const MIN_GUTTER = 40;
const COLUMN = 1200;
const CURRENT_LINE = 120;
const LAND_OFFSET = 24;
/** A section's title element (`homeGroupTitleId`: `<section id>-title`), the node whose text names its tick. */
const TITLE_NODE = '[id$="-title"]';
/** Optional host for pinned global modules rendered above view tabs (Home no longer has global modules). */
const GLOBAL_MODULES = '[data-home-global-modules]';
/** A standalone view section outside `[data-home-group-stack]` (a pinned extension's details view on Home). */
const VIEW_SECTION = '[data-home-rail-section]';
/** Keys that scroll the page, with the modifiers browsers give them (Shift+Space up, ⌘↑ and Ctrl+Home to the top). */
const SCROLL_KEYS = ['arrowup', 'arrowdown', 'pageup', 'pagedown', 'home', 'end', 'space', 'shift+space', 'meta+arrowup', 'meta+arrowdown', 'ctrl+home', 'ctrl+end'];

let jumpedTo: string | null = null;
const jumpListeners = new Set<() => void>();

export function markHomeRailJump(id: string | null) {
  jumpedTo = id;
  for (const listener of jumpListeners) listener();
}

export const homeRailJump = () => jumpedTo;

export interface HomeRailStop {
  id: string;
  label: string;
}

/**
 * The heading element naming a section stop: the section's own `aria-labelledby` target, or (when a wrapper hosts a
 * loading skeleton section, such as `BuilderKeyMetricsSection` -> `KeyMetricsSkeleton`) the first descendant
 * `section[aria-labelledby]`'s target.
 */
function headingOf(el: Element): HTMLElement | null {
  const labelId =
    el.getAttribute('aria-labelledby') ??
    el.querySelector('section[aria-labelledby]')?.getAttribute('aria-labelledby') ??
    '';
  if (!labelId) return null;
  return document.getElementById(labelId) ?? el.querySelector<HTMLElement>(`[id="${CSS.escape(labelId)}"]`);
}

function visibleTitleOf(el: Element): string {
  const heading = headingOf(el);
  return heading && !heading.classList.contains('sr-only') ? (heading.textContent ?? '').trim() : '';
}

function viewSectionLabelOf(el: Element): string {
  return (el.getAttribute('data-home-rail-section') ?? '').trim() || visibleTitleOf(el);
}

/**
 * Discovers the visible sections within a standalone view section (`[data-home-rail-section]`, such as a pinned
 * extension's details view on Home): top-level titled `section[aria-labelledby]` landmarks in DOM order, plus any
 * untitled top-level `[data-panel-summary]` block preceding titled sections (named by the open sub-tab or view). Falls
 * back to the section itself (named by the open sub-tab or `data-home-rail-section`) when no titled inner sections are
 * present (loading, empty, or an untitled single-block tab like Audit or My runs).
 */
function viewSectionStopsOf(section: HTMLElement): HomeRailStop[] {
  const activeTab = section.querySelector<HTMLElement>('[data-sdk-part="sub-tabs-tab"][aria-selected="true"]');
  const tabLabel = (activeTab?.textContent ?? '').trim();
  const fallbackLabel = tabLabel || viewSectionLabelOf(section);
  const isTopLevelInView = (el: HTMLElement): boolean => {
    const parent = el.parentElement?.closest('section[aria-labelledby]');
    return !parent || !section.contains(parent) || parent === section;
  };
  const hasTitledInner = [...section.querySelectorAll<HTMLElement>('section[aria-labelledby]')].some(
    (el) => isTopLevelInView(el) && visibleTitleOf(el) !== '',
  );
  const out: HomeRailStop[] = [];
  const seen = new Set<string>();
  const add = (id: string, label: string) => {
    if (!id || !label || seen.has(id)) return;
    seen.add(id);
    out.push({ id, label });
  };
  if (hasTitledInner) {
    for (const el of section.querySelectorAll<HTMLElement>('section[aria-labelledby], [data-panel-summary]')) {
      if (!isTopLevelInView(el)) continue;
      if (el.matches('[data-panel-summary]')) {
        const hasTitledChild = [...el.querySelectorAll<HTMLElement>('section[aria-labelledby]')].some(
          (child) => visibleTitleOf(child) !== '',
        );
        if (!hasTitledChild && el.id && fallbackLabel) add(el.id, fallbackLabel);
        continue;
      }
      const label = visibleTitleOf(el);
      const id = (el.id || el.getAttribute('aria-labelledby') || '').trim();
      if (id && label) add(id, label);
    }
  }
  if (out.length > 0) return out;
  if (section.id && fallbackLabel) return [{ id: section.id, label: fallbackLabel }];
  return [];
}

/**
 * The rail's stops in page order: explicit `fixed` ids first, then any `[data-home-global-modules]` sections when
 * present, then every section of the stack in its order, followed by the sections
 * within any standalone view section (`[data-home-rail-section]`, such as a pinned extension's details view). When
 * `planned` stops are given (every visible section of the view before progressive mount finishes), unmounted-yet
 * sections take their planned label so the rail mounts at its final count and centered height without jumping as
 * sections mount. A fixed or global section with no element or no visible title adds none.
 */
export function homeRailStopsOf(
  root: ParentNode,
  fixed: readonly string[],
  planned?: readonly HomeRailStop[],
): HomeRailStop[] {
  const out: HomeRailStop[] = [];
  const seen = new Set<string>();
  const push = (id: string, label: string) => {
    if (!id || !label || seen.has(id)) return;
    seen.add(id);
    out.push({ id, label });
  };
  for (const id of fixed) {
    const el = root.querySelector(`#${id}`);
    const label = el && !el.closest('[data-home-group-stack]') ? visibleTitleOf(el) : '';
    if (el && label) push(id, label);
  }
  const globalHost = root.querySelector(GLOBAL_MODULES);
  if (globalHost) {
    for (const child of globalHost.children) {
      const section = child.matches('section[aria-labelledby]')
        ? child
        : child.querySelector('section[aria-labelledby]');
      const id = (section?.id || child.id).trim();
      const label = section ? visibleTitleOf(section) : '';
      if (id && label) push(id, label);
    }
  }
  const viewSections = [...root.querySelectorAll<HTMLElement>(VIEW_SECTION)];
  const viewSectionById = new Map<string, HTMLElement>();
  for (const section of viewSections) {
    if (section.id) viewSectionById.set(section.id, section);
  }
  if (planned && planned.length > 0) {
    for (const stop of planned) {
      const group = root.querySelector<HTMLElement>(
        `[data-home-group-stack] > section[data-home-group][id="${stop.id}"]`,
      );
      if (group) {
        push(stop.id, visibleTitleOf(group));
        continue;
      }
      const section = viewSectionById.get(stop.id);
      if (section) {
        for (const inner of viewSectionStopsOf(section)) push(inner.id, inner.label);
        continue;
      }
      push(stop.id, stop.label);
    }
  }
  for (const group of root.querySelectorAll<HTMLElement>('[data-home-group-stack] > section[data-home-group]')) {
    push(group.id, visibleTitleOf(group));
  }
  for (const section of viewSections) {
    for (const inner of viewSectionStopsOf(section)) push(inner.id, inner.label);
  }
  return out;
}

export function currentStopOf(tops: readonly number[], line: number, atFoot: boolean): number {
  if (tops.length === 0) return -1;
  if (atFoot) return tops.length - 1;
  let at = 0;
  tops.forEach((t, i) => {
    if (t <= line) at = i;
  });
  return at;
}

const TICK_BUTTON = `-mr-2 flex h-3 w-9 cursor-pointer items-center justify-end rounded-small pr-2 ${ACC_FOCUS_RING}`;
const LABEL_PILL = `pointer-events-none absolute right-9 -translate-y-1/2 select-none whitespace-nowrap rounded-small px-2 py-1 body-small text-ui-tooltip-on-surface ${ACC_FLOAT_SURFACE_INVERSE}`;
/** Subtle opacity fade for the portaled rail across Home tab switches: enter 200ms, exit synced to `ADK_VIEW_EXIT`. */
const RAIL_ENTER_TRANSITION = { duration: ACC_FADE_S, ease: ACC_EASE_GLIDE };
const RAIL_INSTANT_TRANSITION = { duration: 0 };

function useLiveReducedMotion(): boolean {
  const motionConfig = useContext(MotionConfigContext);
  const framerReduced = !!useReducedMotion();
  const [mediaReduced, setMediaReduced] = useState(
    () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  );
  useEffect(() => {
    const mql = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mql) return undefined;
    const onChange = () => setMediaReduced(mql.matches);
    onChange();
    mql.addEventListener?.('change', onChange);
    return () => mql.removeEventListener?.('change', onChange);
  }, []);
  if (motionConfig.reducedMotion === 'always') return true;
  return framerReduced || mediaReduced;
}

const EMPTY_FIXED: readonly string[] = [];
/** Hold time (ms) before a hosted rail fades away when an outgoing view unmounts without an immediate replacement. */
const HOST_UNREGISTER_HOLD_MS = 240;

interface RailRegistration {
  token: symbol;
  fixed: readonly string[];
  planned?: readonly HomeRailStop[];
}

interface HomeTickRailStore {
  register: (reg: RailRegistration) => void;
  unregister: (token: symbol) => void;
  getSnapshot: () => RailRegistration | null;
  subscribe: (listener: () => void) => () => void;
  dispose: () => void;
}

function createHomeTickRailStore(): HomeTickRailStore {
  let current: RailRegistration | null = null;
  const active = new Map<symbol, RailRegistration>();
  let clearTimer: number | null = null;
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const listener of listeners) listener();
  };
  const cancelClear = () => {
    if (clearTimer !== null) {
      window.clearTimeout(clearTimer);
      clearTimer = null;
    }
  };
  return {
    register(next) {
      cancelClear();
      active.set(next.token, next);
      if (
        current &&
        current.token === next.token &&
        current.fixed === next.fixed &&
        current.planned === next.planned
      ) {
        return;
      }
      current = next;
      emit();
    },
    unregister(token) {
      active.delete(token);
      if (active.size > 0) {
        const last = [...active.values()][active.size - 1]!;
        if (current !== last) {
          current = last;
          emit();
        }
        return;
      }
      if (current?.token !== token) return;
      cancelClear();
      clearTimer = window.setTimeout(() => {
        clearTimer = null;
        if (active.size === 0 && current !== null) {
          current = null;
          emit();
        }
      }, HOST_UNREGISTER_HOLD_MS);
    },
    getSnapshot: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      cancelClear();
    },
  };
}

const HomeTickRailHostContext = createContext<HomeTickRailStore | null>(null);

const HostedHomeTickRail: React.FC<{ store: HomeTickRailStore }> = ({ store }) => {
  const reg = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  return (
    <HomeTickRailCore
      fixed={reg?.fixed ?? EMPTY_FIXED}
      planned={reg?.planned}
      active={reg !== null}
      observerKey={reg?.token ?? null}
    />
  );
};

/**
 * Persistent Home tick-rail host: mounts once in `UnifiedHome`
 * outside `<AnimatePresence mode="wait">` so the right-edge magnetic tick rail stays mounted without flickering across
 * Home view switches. Uses an external store so registrations update only the leaf `HostedHomeTickRail` without ever
 * re-rendering the enclosing view tree or `AnimatePresence`.
 */
export const HomeTickRailHost: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [store] = useState(createHomeTickRailStore);
  useEffect(() => () => store.dispose(), [store]);
  return (
    <HomeTickRailHostContext.Provider value={store}>
      {children}
      <HostedHomeTickRail store={store} />
    </HomeTickRailHostContext.Provider>
  );
};

const HomeTickRailProxy: React.FC<{
  host: HomeTickRailStore;
  fixed: readonly string[];
  planned?: readonly HomeRailStop[];
}> = ({ host, fixed, planned }) => {
  const isPresent = useIsPresent();
  const [token] = useState(() => Symbol('home-tick-rail'));
  const hasPlanned = planned === undefined || planned.length > 0;
  useLayoutEffect(() => {
    if (!isPresent) return;
    if (hasPlanned) host.register({ token, fixed, planned });
    else host.unregister(token);
  }, [host, token, fixed, planned, isPresent, hasPlanned]);
  useLayoutEffect(() => () => host.unregister(token), [host, token]);
  return null;
};

export const HomeTickRail: React.FC<{
  fixed: readonly string[];
  /** Visible stack sections in view order, so the rail enters at its final stop count while sections mount progressively. */
  planned?: readonly HomeRailStop[];
}> = ({ fixed, planned }) => {
  const host = useContext(HomeTickRailHostContext);
  if (host) return <HomeTickRailProxy host={host} fixed={fixed} planned={planned} />;
  return <HomeTickRailCore fixed={fixed} planned={planned} active observerKey={null} />;
};

const HomeTickRailCore: React.FC<{
  fixed: readonly string[];
  planned?: readonly HomeRailStop[];
  active: boolean;
  observerKey: symbol | null;
}> = ({ fixed, planned, active: railActive, observerKey }) => {
  const reduce = useLiveReducedMotion();
  const isPresent = useIsPresent();
  const labelId = useId();
  const probe = useRef<HTMLSpanElement | null>(null);
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const [frame, setFrame] = useState<HTMLElement | null>(null);
  const [right, setRight] = useState(RAIL_INSET);
  const [roomy, setRoomy] = useState(false);
  const [stops, setStops] = useState<HomeRailStop[]>([]);
  const [hasViewStop, setHasViewStop] = useState(false);
  const [current, setCurrent] = useState(-1);
  const [hovered, setHovered] = useState(-1);
  const [focused, setFocused] = useState(-1);
  const [labelDismissed, setLabelDismissed] = useState(false);

  const carrierRef = useRef<HTMLDivElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const ghostLayerRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const barRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const ghostBarRefs = useRef<Map<number, HTMLSpanElement>>(new Map());
  const labelRef = useRef<HTMLDivElement | null>(null);
  const pointerYRef = useRef<number | null>(null);
  const pointerPressRef = useRef(false);
  const physicsRef = useRef<ReturnType<typeof createTickPhysics> | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number | null>(null);
  const settledMountRef = useRef(false);
  const plannedRef = useRef(planned);
  const railActiveRef = useRef(railActive);
  const isPresentRef = useRef(isPresent);
  const readRef = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    plannedRef.current = planned;
    railActiveRef.current = railActive;
    isPresentRef.current = isPresent;
    if (isPresent && railActive) readRef.current?.();
  }, [planned, railActive, isPresent]);

  const stateRef = useRef({ count: 0, current: -1, active: -1, reduce: false });
  const active =
    hovered >= 0 && hovered < stops.length ? hovered : focused >= 0 && focused < stops.length ? focused : -1;
  const shownStop = isPresent && !labelDismissed && active >= 0 ? (stops[active] ?? null) : null;

  useLayoutEffect(() => {
    const s = probe.current?.closest<HTMLElement>('[data-acc-zoom-scroller]') ?? null;
    setScroller(s);
    setFrame(s?.parentElement ?? null);
  }, []);

  useLayoutEffect(() => {
    if (!scroller || !frame) return undefined;
    const place = () => {
      setRight(frame.clientWidth - scroller.clientWidth + RAIL_INSET);
      setRoomy((frame.clientWidth - COLUMN) / 2 >= MIN_GUTTER);
    };
    place();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null;
    ro?.observe(frame);
    ro?.observe(scroller);
    return () => ro?.disconnect();
  }, [scroller, frame]);

  const stopsKey = useRef('');
  useLayoutEffect(() => {
    if (!scroller) return undefined;
    let req: number | null = null;
    const read = () => {
      req = null;
      // Freeze the outgoing rail while its tab fades out so ticks never shift or twitch mid-exit.
      if (!isPresentRef.current || !railActiveRef.current) return;
      const next = homeRailStopsOf(scroller, fixed, plannedRef.current);
      const viewSectionIds = new Set<string>();
      for (const section of scroller.querySelectorAll<HTMLElement>(VIEW_SECTION)) {
        if (section.id) viewSectionIds.add(section.id);
      }
      const nextHasView = next.some((s) => {
        if (s.id.startsWith('acc-home-group-') || viewSectionIds.has(s.id)) return true;
        const el = document.getElementById(s.id);
        return Boolean(el && (el.closest('[data-home-group-stack]') || el.closest(VIEW_SECTION)));
      });
      const key = `${nextHasView ? '1' : '0'}|${next.map((s) => `${s.id}:${s.label}`).join('|')}`;
      if (key !== stopsKey.current) {
        stopsKey.current = key;
        setStops(next);
        setHasViewStop(nextHasView);
        if (stateRef.current.active >= next.length) pointerYRef.current = null;
        setFocused((prev) => (prev >= next.length ? -1 : prev));
        setHovered((prev) => (prev >= next.length ? -1 : prev));
      }
      const jumped = jumpedTo ? next.findIndex((s) => s.id === jumpedTo) : -1;
      if (jumped >= 0) return setCurrent(jumped);
      if (jumpedTo) jumpedTo = null;
      const canScroll = scroller.scrollHeight > scroller.clientHeight + 2;
      if (!canScroll && scroller.clientHeight > 0) return setCurrent(next.length > 0 ? 0 : -1);
      const top = scroller.getBoundingClientRect().top;
      const els = next.map((s) => document.getElementById(s.id));
      const allMounted = els.every((el) => el !== null);
      const tops = els.map((el) => (el?.getBoundingClientRect().top ?? Infinity) - top);
      const atFoot =
        allMounted && canScroll && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
      setCurrent(currentStopOf(tops, CURRENT_LINE, atFoot));
    };
    const soon = () => {
      if (req === null) req = requestAnimationFrame(read);
    };
    readRef.current = read;
    const byHand = () => {
      if (jumpedTo === null) return;
      jumpedTo = null;
      soon();
    };
    const onPress = (e: PointerEvent) => {
      if (e.target === scroller) byHand();
    };
    read();
    jumpListeners.add(soon);
    window.addEventListener('wheel', byHand, { passive: true });
    window.addEventListener('touchmove', byHand, { passive: true });
    // A scroll key pressed outside a text field and outside the ticks means the person scrolls by hand. Heard first
    // (capture) and never marked handled, so the page still scrolls.
    const unbindKeys = bindAccShortcuts(
      window,
      [{ keys: SCROLL_KEYS, repeat: true, preventDefault: false, skipInside: '[data-home-rail-ticks]', run: byHand }],
      { capture: true, ignorePrevented: true },
    );
    scroller.addEventListener('pointerdown', onPress);
    scroller.addEventListener('acc:scroll-top', byHand);
    scroller.addEventListener('scroll', soon, { passive: true });
    const stack = scroller.querySelector<HTMLElement>('[data-home-group-stack]');
    const viewSection = scroller.querySelector<HTMLElement>(VIEW_SECTION);
    const globalModules = scroller.querySelector<HTMLElement>(GLOBAL_MODULES);
    const resizeTarget = stack ?? viewSection ?? scroller;
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(soon) : null;
    ro?.observe(resizeTarget);
    if (globalModules && globalModules !== resizeTarget) ro?.observe(globalModules);
    // Watch only the stack (or standalone view section) and Home's global modules host: every stop is
    // a section inside one of them, so nothing else on the page (a preview, the add slot, or live extension table rows)
    // wakes the rail. A rename in a section's Edit dialog changes only its title's text node, so
    // each section's title wakes it on a text change too, and nothing else's text does: a live figure or a relative
    // time in a section never wakes it. The titles are watched again whenever a watched host's
    // children change, and when a title element is put in anew inside a section, so a later text-only rename of the new
    // node wakes it too; a read is one per frame at most and changes the ticks only when a
    // label did.
    const watchTitles = () => {
      if (stack) {
        for (const group of stack.querySelectorAll(':scope > section[data-home-group]')) {
          const title = headingOf(group);
          if (title) mo?.observe(title, { childList: true, subtree: true, characterData: true });
        }
      }
      if (viewSection) {
        for (const inner of viewSection.querySelectorAll('section[aria-labelledby]')) {
          const title = headingOf(inner);
          if (title) mo?.observe(title, { childList: true, subtree: true, characterData: true });
        }
      }
      if (globalModules) {
        for (const child of globalModules.children) {
          const title = headingOf(child);
          if (title) mo?.observe(title, { childList: true, subtree: true, characterData: true });
        }
      }
    };
    const addsTitle = (r: MutationRecord) =>
      [...r.addedNodes].some((node) => node instanceof Element && (node.matches(TITLE_NODE) || node.querySelector(TITLE_NODE) !== null));
    const mo =
      typeof MutationObserver === 'function'
        ? new MutationObserver((records) => {
            if (
              records.some(
                (r) =>
                  r.type === 'childList' &&
                  ((stack && r.target === stack) || (viewSection && r.target === viewSection) || r.target === globalModules || addsTitle(r)),
              )
            ) {
              watchTitles();
            }
            soon();
          })
        : null;
    if (stack) mo?.observe(stack, { childList: true, subtree: true });
    else if (viewSection) {
      mo?.observe(viewSection, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-home-rail-section', 'aria-selected', 'aria-labelledby'],
      });
    } else mo?.observe(scroller, { childList: true, subtree: true });
    if (globalModules && globalModules !== stack && (stack || viewSection)) {
      mo?.observe(globalModules, { childList: true, subtree: true });
    }
    watchTitles();
    return () => {
      readRef.current = null;
      jumpListeners.delete(soon);
      jumpedTo = null;
      window.removeEventListener('wheel', byHand);
      window.removeEventListener('touchmove', byHand);
      unbindKeys();
      scroller.removeEventListener('pointerdown', onPress);
      scroller.removeEventListener('acc:scroll-top', byHand);
      scroller.removeEventListener('scroll', soon);
      ro?.disconnect();
      mo?.disconnect();
      if (req !== null) cancelAnimationFrame(req);
    };
  }, [scroller, fixed, observerKey]);

  const clearGhosts = useCallback(() => {
    if (ghostLayerRef.current) ghostLayerRef.current.replaceChildren();
    ghostBarRefs.current.clear();
  }, []);

  const paintNow = useCallback((dtMs: number, snap: boolean) => {
    if (!physicsRef.current) physicsRef.current = createTickPhysics();
    const { count, current: cur, active: act, reduce: red } = stateRef.current;
    const result = physicsRef.current.step(dtMs, count, cur, act, pointerYRef.current, snap || red);
    if (carrierRef.current) {
      const y = -stripHalfHeight(count) + result.shiftY;
      carrierRef.current.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0)`;
    }
    for (let i = 0; i < count; i++) {
      const bar = barRefs.current[i];
      const f = result.ticks[i];
      if (!bar || !f) continue;
      bar.style.width = `${f.width.toFixed(2)}px`;
      bar.style.height = `${f.height.toFixed(2)}px`;
      bar.style.opacity = f.opacity.toFixed(3);
      bar.style.transform = f.y !== 0 ? `translate3d(0, ${f.y.toFixed(2)}px, 0)` : '';
    }
    const ghostLayer = ghostLayerRef.current;
    if (ghostLayer) {
      const alive = new Set<number>();
      for (const g of result.ghosts) {
        alive.add(g.index);
        let bar = ghostBarRefs.current.get(g.index);
        if (!bar) {
          const slot = document.createElement('span');
          slot.setAttribute('data-home-rail-ghost', String(g.index));
          slot.style.position = 'absolute';
          slot.style.right = '0px';
          slot.style.top = `${TICK_PAD_Y + g.index * TICK_PITCH}px`;
          slot.style.height = `${TICK_PITCH}px`;
          slot.className = 'flex items-center justify-end';
          bar = document.createElement('span');
          bar.className = 'block h-0.5 w-4 shrink-0 rounded-full bg-ui-on-surface';
          slot.appendChild(bar);
          ghostLayer.appendChild(slot);
          ghostBarRefs.current.set(g.index, bar);
        }
        bar.style.width = `${g.width.toFixed(2)}px`;
        bar.style.height = `${g.height.toFixed(2)}px`;
        bar.style.opacity = g.opacity.toFixed(3);
        bar.style.transform = g.y !== 0 ? `translate3d(0, ${g.y.toFixed(2)}px, 0)` : '';
      }
      for (const [idx, bar] of ghostBarRefs.current) {
        if (!alive.has(idx)) {
          bar.parentElement?.remove();
          ghostBarRefs.current.delete(idx);
        }
      }
    }
    if (labelRef.current && act >= 0) {
      labelRef.current.style.top = `${result.labelY.toFixed(2)}px`;
    }
    return result.moving;
  }, []);

  const stopLoop = useCallback(() => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    lastTimeRef.current = null;
  }, []);

  const kickLoop = useCallback(() => {
    if (stateRef.current.reduce) {
      stopLoop();
      paintNow(0, true);
      return;
    }
    if (rafRef.current !== null) return;
    const tick = (now: number) => {
      const prev = lastTimeRef.current ?? now - 16.67;
      lastTimeRef.current = now;
      const stillMoving = paintNow(now - prev, false);
      if (stillMoving) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
        lastTimeRef.current = null;
      }
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [paintNow, stopLoop]);

  // Every view shows its rail, one with a single section too (a pinned extension's tab), so the rail looks and sits the
  // same on every tab.
  const shown = roomy && railActive && hasViewStop && stops.length > 0;
  const [wasShown, setWasShown] = useState(shown);
  if (wasShown !== shown) {
    setWasShown(shown);
    if (!shown) {
      setHovered(-1);
      setFocused(-1);
    }
  }

  useLayoutEffect(() => {
    stateRef.current = { count: stops.length, current, active, reduce };
    if (!shown || stops.length === 0) {
      stopLoop();
      pointerYRef.current = null;
      settledMountRef.current = false;
      physicsRef.current = null;
      clearGhosts();
      return;
    }
    if (!settledMountRef.current && current >= 0) {
      settledMountRef.current = true;
      paintNow(0, true);
      return;
    }
    // Paint frame 0 synchronously before browser paint so count morphs compensate strip vertical centering with 0px snap
    // and entering/exiting ticks start at their exact initial opacity/width without a 1-frame flash.
    const moving = paintNow(0, reduce);
    if (moving && !reduce) kickLoop();
    else stopLoop();
  }, [shown, stops.length, current, active, reduce, shownStop, paintNow, kickLoop, stopLoop, clearGhosts]);

  useLayoutEffect(() => () => stopLoop(), [stopLoop]);

  const handlePointer = (e: React.PointerEvent<HTMLDivElement>) => {
    if (sourceOf(e) === 'touch') return;
    const rect = stripRef.current?.getBoundingClientRect();
    const hasLayout = !!rect && rect.height > 0;
    const targetTick = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-home-rail-tick]');
    const domIdx = targetTick ? Number(targetTick.dataset.homeRailTick) : -1;
    const y = hasLayout ? e.clientY - rect.top : domIdx >= 0 ? tickHomeY(domIdx) : 0;
    const idx = hasLayout ? nearestTickAt(y, stops.length) : domIdx;
    pointerYRef.current = y;
    if (labelDismissed) setLabelDismissed(false);
    if (idx !== hovered) setHovered(idx);
    else kickLoop();
  };

  const handlePointerLeave = (e: React.PointerEvent<HTMLDivElement>) => {
    if (sourceOf(e) === 'touch') return;
    pointerYRef.current = null;
    setHovered(-1);
  };

  const focusTick = (idx: number) => {
    if (!stops.length) return;
    const wrapped = ((idx % stops.length) + stops.length) % stops.length;
    pointerPressRef.current = false;
    setLabelDismissed(false);
    setFocused(wrapped);
    btnRefs.current[wrapped]?.focus();
  };

  const go = useCallback(
    (stop: HomeRailStop) => {
      const el = document.getElementById(stop.id);
      if (!el || !scroller) return;
      const top =
        el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - LAND_OFFSET;
      markHomeRailJump(stop.id);
      scroller.scrollTo?.({ top, behavior: reduce ? 'auto' : 'smooth' });
      const target = el.hasAttribute('data-home-rail-section')
        ? el
        : el.matches('h1,h2,h3,h4,h5,h6')
          ? el
          : (headingOf(el) ?? el);
      if (target) {
        if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
        target.focus({ preventScroll: true });
      }
      setFocused(-1);
    },
    [scroller, reduce],
  );

  const tabStop = focused >= 0 && focused < stops.length ? focused : Math.max(0, Math.min(stops.length - 1, current));

  const rail = shown && frame && (
    <motion.nav
      aria-label={ACC_HOME_RAIL}
      aria-hidden={!isPresent || undefined}
      data-home-rail=""
      initial={reduce ? false : { opacity: 0 }}
      animate={{ opacity: isPresent ? 1 : 0 }}
      transition={reduce ? RAIL_INSTANT_TRANSITION : isPresent ? RAIL_ENTER_TRANSITION : ADK_VIEW_EXIT.transition}
      className="pointer-events-none absolute top-1/2 z-20"
      style={{ right }}
    >
      <div ref={carrierRef} className="relative flex items-center">
        {shownStop && (
          <div
            ref={labelRef}
            id={labelId}
            role="tooltip"
            data-home-rail-label=""
            className={LABEL_PILL}
            style={{ top: tickHomeY(active) }}
          >
            {shownStop.label}
          </div>
        )}
        <div
          ref={stripRef}
          data-home-rail-ticks=""
          className={isPresent ? 'pointer-events-auto relative flex flex-col items-end' : 'pointer-events-none relative flex flex-col items-end'}
          style={{ paddingBlock: TICK_PAD_Y }}
          onPointerEnter={handlePointer}
          onPointerMove={handlePointer}
          onPointerLeave={handlePointerLeave}
          onClick={(e) => {
            if (!(e.target as HTMLElement).closest('[data-home-rail-tick]') && hovered >= 0 && stops[hovered]) {
              go(stops[hovered]);
            }
          }}
          onKeyDown={(e) => {
            const from = focused >= 0 ? focused : tabStop;
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              focusTick(from + 1);
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              focusTick(from - 1);
            } else if (e.key === 'Home') {
              e.preventDefault();
              focusTick(0);
            } else if (e.key === 'End') {
              e.preventDefault();
              focusTick(stops.length - 1);
            } else if (e.key === 'Escape' && shownStop) {
              e.preventDefault();
              setLabelDismissed(true);
            }
          }}
        >
          {stops.map((s, i) => (
            <button
              key={i}
              ref={(el) => {
                btnRefs.current[i] = el;
              }}
              type="button"
              tabIndex={i === tabStop ? 0 : -1}
              aria-label={s.label}
              aria-current={i === current ? 'true' : undefined}
              aria-describedby={shownStop && active === i ? labelId : undefined}
              data-home-rail-tick={i}
              data-current={i === current || undefined}
              data-active={i === active || undefined}
              className={TICK_BUTTON}
              onPointerDown={() => {
                pointerPressRef.current = true;
              }}
              onFocus={() => {
                const fromPointer = pointerPressRef.current;
                pointerPressRef.current = false;
                if (!fromPointer) {
                  setLabelDismissed(false);
                  setFocused(i);
                }
              }}
              onBlur={() => {
                pointerPressRef.current = false;
                setFocused((prev) => (prev === i ? -1 : prev));
              }}
              onClick={() => go(s)}
            >
              <span
                ref={(el) => {
                  barRefs.current[i] = el;
                }}
                aria-hidden
                data-home-rail-bar=""
                className="block h-0.5 w-4 shrink-0 rounded-full bg-ui-on-surface opacity-20"
              />
            </button>
          ))}
          <div ref={ghostLayerRef} aria-hidden="true" data-home-rail-ghosts="" className="pointer-events-none absolute inset-x-0 top-0" />
        </div>
      </div>
    </motion.nav>
  );

  return (
    <>
      <span ref={probe} hidden />
      {rail && createPortal(rail, frame!)}
    </>
  );
};
