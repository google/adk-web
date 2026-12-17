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

// Which inspector tabs are open in the Playground canvas, and which one shows.
// The canvas and the settings panel share the right side and never show
// together (AGENTS.md "Settings panel and canvas" rule 4): opening a tab
// takes the panel's spot and the collapse square puts the panel back. Graph,
// Trace and Event are always in the strip and never close (`ADK_PINNED_TABS`);
// Events opens beside them and
// closes as usual.
//
// The tabs belong to the session: another session opens
// on its own tabs (the panel when it has none), and coming back to a session
// reopens its tabs as they were left: the same tabs, the same one showing,
// expanded or collapsed, the same event, view, run and span inspected. Kept in
// sessionStorage, so a reload of the same session keeps them too.
//
// Trace and Event stay on one turn: picking an event moves the Trace tab to its
// run, and opening a run from the thread moves the Event tab to the event the
// turn ends on (`links`, from `canvasLinks`).
import { useCallback, useEffect, useRef, useState } from 'react';
import { isKnownTab, isPinnedTab, stripTabs, type PlaygroundCanvasTab, type EventView } from './canvas/canvasTabs.ts';
import type { CanvasLinks } from '../traces/thread.ts';

export interface CanvasState {
  /** Tabs open beside the pinned Graph, Trace and Event (Events), in the order they opened. */
  tabs: PlaygroundCanvasTab[];
  /** The tab showing; null = collapsed to the panel, tabs kept. */
  active: PlaygroundCanvasTab | null;
  /** The event the Event tab shows. */
  eventId: string | null;
  /** What the Event tab shows of it. */
  eventView: EventView;
  /** The run the Trace tab shows. */
  invocationId: string | null;
  /** The span open under the Trace tab's Spans view; null = the waterfall alone, its default. */
  spanId: string | null;
}

const EMPTY: CanvasState = { tabs: [], active: null, eventId: null, eventView: 'event', invocationId: null, spanId: null };
export const ADK_CANVAS_TABS_KEY = 'adk.canvasTabs';
/** Sessions kept in storage, most recent last. */
const MAX_KEPT = 40;
const NO_LINKS: CanvasLinks = { runOf: () => undefined, eventOf: () => undefined };

/**
 * The key a session's tabs are kept under: where it runs (local, a deployment's
 * Try it), its agent and its id. A new session not yet sent has id ''
 * (a draft); its first send `adopt`s the draft's tabs under the new id.
 */
export function canvasScope(
  source: { kind: string; deploymentId?: string },
  app: string,
  sessionId: string,
  repo?: string | null,
): string {
  const scopeId = source.kind === 'local' ? (repo?.trim() || '') : (source.deploymentId ?? '');
  return [source.kind, scopeId, app, sessionId].join('|');
}
const isDraft = (scope: string) => scope.endsWith('|');

/**
 * A stored entry in today's shape: older ones listed the pinned tabs and had no view or span. A tab this build
 * can't draw (a module tab a hub build drops) is left out, and the canvas collapses if it was showing.
 */
const normalize = (s: Partial<CanvasState> | undefined): CanvasState =>
  s
    ? {
        ...EMPTY,
        ...s,
        tabs: (s.tabs ?? []).filter((t) => !isPinnedTab(t) && isKnownTab(t)),
        active: s.active && isKnownTab(s.active) ? s.active : null,
      }
    : EMPTY;
const worthKeeping = (s: CanvasState) => s.active !== null || s.tabs.length > 0 || s.eventId !== null || s.invocationId !== null;

function load(): Record<string, CanvasState> {
  try {
    const raw = window.sessionStorage.getItem(ADK_CANVAS_TABS_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, CanvasState>) : {};
  } catch {
    return {};
  }
}

function save(store: Record<string, CanvasState>) {
  // Drafts and sessions with nothing open aren't worth a reload; the newest sessions win the room.
  const kept = Object.entries(store).filter(([scope, s]) => !isDraft(scope) && worthKeeping(normalize(s)));
  try {
    window.sessionStorage.setItem(ADK_CANVAS_TABS_KEY, JSON.stringify(Object.fromEntries(kept.slice(-MAX_KEPT))));
  } catch {
    // Storage full or blocked: the tabs still live for the visit.
  }
}

const withTab = (tabs: PlaygroundCanvasTab[], tab: PlaygroundCanvasTab) => (isPinnedTab(tab) || tabs.includes(tab) ? tabs : [...tabs, tab]);
/** Another run's span isn't in this one: a run change starts on the waterfall. */
const onRun = (s: CanvasState, invocationId: string | null | undefined) =>
  invocationId === undefined || invocationId === s.invocationId ? {} : { invocationId, spanId: null };

/**
 * `links` is a ref the page keeps current (`canvasLinks` over the session's turns): it's read when a tab
 * opens, so the callbacks stay stable while the session's events grow, and the page can call this hook before
 * its conversation exists.
 */
export function useCanvasTabs(scope: string, links?: { readonly current: CanvasLinks }) {
  const [store, setStore] = useState<Record<string, CanvasState>>(load);
  useEffect(() => save(store), [store]);
  const state = normalize(store[scope]);
  const fallback = useRef(NO_LINKS);
  const linksRef = links ?? fallback;

  /** Changes this session's tabs; the session moves to the end, so storage drops it last. */
  const change = useCallback(
    (update: (prev: CanvasState) => CanvasState) =>
      setStore((prev) => {
        const { [scope]: current, ...rest } = prev;
        return { ...rest, [scope]: update(normalize(current)) };
      }),
    [scope],
  );

  const open = useCallback((tab: PlaygroundCanvasTab) => change((s) => ({ ...s, tabs: withTab(s.tabs, tab), active: tab })), [change]);
  const collapse = useCallback(() => change((s) => ({ ...s, active: null })), [change]);
  /** Closes a tab beside the pinned ones; the tab after it shows, else the one before. Pinned tabs never close. */
  const close = useCallback(
    (tab: PlaygroundCanvasTab) =>
      change((s) => {
        if (isPinnedTab(tab)) return s;
        const strip = stripTabs(s.tabs);
        const i = strip.indexOf(tab);
        const rest = strip.filter((t) => t !== tab);
        return { ...s, tabs: s.tabs.filter((t) => t !== tab), active: s.active === tab ? (rest[i] ?? rest[i - 1] ?? null) : s.active };
      }),
    [change],
  );
  /**
   * Opens an event in the Event tab, on `view`: its default (the event itself) from a message, an icon or a marker;
   * Request or Response stays one click away in the tab. The Trace tab moves to the event's run.
   */
  const inspectEvent = useCallback(
    (eventId: string, view: EventView = 'event') =>
      change((s) => ({ ...s, ...onRun(s, linksRef.current.runOf(eventId)), eventId, eventView: view, active: 'event' })),
    [change, linksRef],
  );
  /** Steps to another event inside the Event tab: the view stays, so a run of responses reads one after another. */
  const stepEvent = useCallback(
    (eventId: string) => change((s) => ({ ...s, ...onRun(s, linksRef.current.runOf(eventId)), eventId })),
    [change, linksRef],
  );
  const setEventView = useCallback((eventView: EventView) => change((s) => ({ ...s, eventView })), [change]);
  /**
   * Opens a run in the Trace tab on its default view, the waterfall with no span open, or in the Graph tab, its path
   * lit (a reply's View graph); the Event tab moves to its turn's last event.
   */
  const viewRun = useCallback(
    (invocationId: string, tab: 'trace' | 'graph' = 'trace') =>
      change((s) => {
        const eventId = linksRef.current.eventOf(invocationId);
        return { ...s, invocationId, spanId: null, ...(eventId ? { eventId, eventView: 'event' as const } : {}), active: tab };
      }),
    [change, linksRef],
  );
  /** Picks another run inside the Trace tab; the Event tab follows to its turn. */
  const setInvocationId = useCallback(
    (invocationId: string | null) =>
      change((s) => {
        const eventId = invocationId ? linksRef.current.eventOf(invocationId) : undefined;
        return { ...s, ...onRun(s, invocationId), ...(eventId ? { eventId } : {}) };
      }),
    [change, linksRef],
  );

  const setSpanId = useCallback((spanId: string | null) => change((s) => ({ ...s, spanId })), [change]);
  /** Unpins an earlier inspected run/event when the user sends a new turn, so the open tab follows the latest run. */
  const followLatest = useCallback(
    () =>
      change((s) =>
        s.invocationId === null && s.eventId === null && s.spanId === null
          ? s
          : { ...s, invocationId: null, eventId: null, spanId: null },
      ),
    [change],
  );

  /** A draft's first send: its tabs carry over to the session it created (the draft keeps a copy until the URL follows). */
  const adopt = useCallback(
    (next: string, fromScope: string = scope) =>
      setStore((prev) => (prev[fromScope] && !prev[next] ? { ...prev, [next]: prev[fromScope] } : prev)),
    [scope],
  );
  /** Drops a deleted session's tabs. */
  const forget = useCallback(
    (target: string) =>
      setStore((prev) => {
        if (!(target in prev)) return prev;
        const rest = { ...prev };
        delete rest[target];
        return rest;
      }),
    [],
  );
  /** Whether another session opens on its canvas (its tabs were left showing), before it opens: a switch's fade plans with it. */
  const opensOnCanvas = useCallback((target: string) => normalize(store[target]).active !== null, [store]);
  /** A new session starts on the panel: no draft keeps the tabs of one started earlier. */
  const forgetDrafts = useCallback(
    () => setStore((prev) => (Object.keys(prev).some(isDraft) ? Object.fromEntries(Object.entries(prev).filter(([k]) => !isDraft(k))) : prev)),
    [],
  );

  return {
    ...state,
    /** The strip: Events when open, the pinned tabs (Event, Trace, Graph), then the tabs opened beside them. */
    tabs: stripTabs(state.tabs),
    open,
    collapse,
    close,
    inspectEvent,
    stepEvent,
    setEventView,
    viewRun,
    setInvocationId,
    setSpanId,
    followLatest,
    adopt,
    forget,
    forgetDrafts,
    opensOnCanvas,
  };
}
export type CanvasControls = ReturnType<typeof useCanvasTabs>;
