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
 * Where each history entry was opened from, so the breadcrumb's Back can go there, as the browser's back button does,
 * and say where that is, even
 * when a page such as "Needs your attention" jumps across several levels of the navigation stack.
 *
 * The router keeps no record of the page an entry was pushed from, so this module does, per history entry
 * (`location.key`, which a reload keeps), in sessionStorage:
 *   - `from`: the page on screen when the entry was pushed, which is where a step back in the history lands. A replace
 *     carries it to the entry's new key (a `?spot=` cleanup, a redirect, a filter). A step forward onto the entry writes
 *     it again: the entry before may have changed its view in place since.
 *   - `stack` and `left`: the views this entry opened in place. A list opens its detail with a replace, so no history
 *     entry holds the list: a step back in the history would skip it and leave the page. There Back runs the page's own
 *     way back instead. `stack` holds the sub-view titles under the one on screen, outermost first (null is the page with
 *     no sub-view); `left` is the title the entry showed before its last in-place step.
 *   - `panel`: a left-panel row opened the entry (Back then follows the breadcrumb's
 *     hierarchy one level up rather than the panel). The row says so in its router state (`ACC_PANEL_OPEN_STATE`); every replace carries it, so
 *     the entry stays the panel's through a cleanup, a view opened in place and Back's own climb.
 *
 * `useAccCameFromRecorder` writes it from the shell (the tab strip, which every page mounts); the breadcrumb reads it.
 */
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { createStoredState } from '../storage/index.ts';
import { useShownPage } from './shownPage.ts';

/** A page as the breadcrumb trail reads it: the router's path and query, and the sub-view title the page handed over. */
interface CameFromPage {
  path: string;
  search: string;
  subview?: string | null;
}

export interface CameFromRecord {
  from?: CameFromPage;
  stack?: (string | null)[];
  left?: string | null;
  /** A left-panel row opened the entry: not a track, so Back goes up the trail from it. */
  panel?: true;
}

/** The router state a left-panel row opens its page with (`useAccNav().open`), so the recorder marks the entry `panel`. */
export const ACC_PANEL_OPEN_STATE = { accPanel: true } as const;

const openedFromPanel = (state: unknown): boolean => (state as { accPanel?: unknown } | null)?.accPanel === true;

/** The page a replace leaves: its last sub-view title seen on screen (undefined: never seen) and when it first showed. */
export interface CameFromLeaving {
  path: string;
  label: string | null | undefined;
  shownAt: number | null;
}

const KEY = 'acc.cameFrom';
const CAP = 80;
/** An entry the router didn't make (a cold load, a typed hash) has this key, shared by every such entry: no record. */
const NO_KEY = 'default';
/**
 * A change of URL sooner than this after its page showed is a cleanup the page made for itself (`?spot=` leaving, a
 * tab written), not a step a person took: nobody presses a row that fast.
 */
export const ACC_CAME_FROM_SETTLE_MS = 400;

const EMPTY_RECORDS: Record<string, CameFromRecord> = {};

const parseCameFrom = (raw: string): Record<string, CameFromRecord> => {
  const parsed: unknown = JSON.parse(raw);
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, CameFromRecord>) : EMPTY_RECORDS;
};

const cameFromStore = createStoredState<Record<string, CameFromRecord>>({
  key: KEY,
  defaultValue: EMPTY_RECORDS,
  storage: 'session',
  parse: parseCameFrom,
});

const put = (key: string, record: CameFromRecord) => {
  if (key === NO_KEY) return;
  // The newest entries stay; a key written again moves to the end.
  cameFromStore.set((current) =>
    Object.fromEntries([...Object.entries(current).filter(([k]) => k !== key), [key, record] as const].slice(-CAP)),
  );
};

/** The record of the history entry with this key, if the recorder wrote one. */
export const getAccCameFrom = (key: string): CameFromRecord | undefined => (key === NO_KEY ? undefined : cameFromStore.get()[key]);

export const useCameFrom = (key: string): CameFromRecord | undefined => {
  const all = cameFromStore.useValue();
  return key === NO_KEY ? undefined : all[key];
};

/** For tests: forget every record. */
export const resetAccCameFrom = () => {
  cameFromStore.reset();
};

const noSubscription = () => () => {};
const readHistoryIndex = (): number | null => {
  const index: unknown = (window.history.state as { idx?: unknown } | null)?.idx;
  return typeof index === 'number' ? index : null;
};
/**
 * The current entry's place in this tab's history as the router numbers it (0: the entry the app loaded on), or null
 * when the router didn't make the entry. Above 0 there is an entry of this app to step back to. Read on every render:
 * a navigation re-renders its reader, and the router has written the new state by then.
 */
export const useHistoryIndex = (): number | null => useSyncExternalStore(noSubscription, readHistoryIndex, () => null);

/**
 * The in-place views under the one on screen (`label`: its sub-view title, null for none). Empty: the entry opened
 * straight on this view, so a step back in the history is the way back; else the page's own way back is.
 */
export function cameFromStack(record: CameFromRecord | undefined, label: string | null): (string | null)[] {
  const stack = record?.stack ?? [];
  // No sub-view on screen: nothing is open over the page.
  if (label === null) return [];
  // No in-place step yet, or one that kept the view (a filter, a selected case, a tab inside it).
  if (!record || record.left === undefined || record.left === label) return stack;
  // Back on the view the last one was opened from.
  if (stack.length > 0 && stack[stack.length - 1] === label) return stack.slice(0, -1);
  // One view deeper.
  return [...stack, record.left];
}

/** The record an entry takes with it through a replace. */
export function cameFromAfterReplace(
  record: CameFromRecord | undefined,
  leaving: CameFromLeaving,
  here: { path: string },
  now: number,
): CameFromRecord {
  // Where the entry was opened from, and whether a panel row opened it, carry through every replace.
  const from: CameFromRecord = { ...(record?.from ? { from: record.from } : {}), ...(record?.panel ? { panel: true } : {}) };
  // A redirect to another page (Back's own climb among them) starts the entry over: only those two carry.
  if (leaving.path !== here.path) return from;
  // The page's own cleanup, or a view nobody saw yet: the record carries as it is.
  if (leaving.label === undefined || leaving.shownAt === null || now - leaving.shownAt < ACC_CAME_FROM_SETTLE_MS) return { ...record };
  return { ...from, stack: cameFromStack(record, leaving.label), left: leaving.label };
}

interface Seen extends CameFromLeaving {
  key: string;
  search: string;
  /** The entry's place in the history while it was the current one. */
  index: number | null;
}

/**
 * Records where each history entry was opened from. One call, in shell chrome that every page mounts; `subview` is
 * the sub-view title the page on screen handed the breadcrumb, or null.
 */
export function useCameFromRecorder(subview: string | null): void {
  const location = useLocation();
  const type = useNavigationType();
  const shown = useShownPage();
  // The leaving page keeps the screen while it fades: until then `subview` is still its title, not this entry's.
  const onScreen = !shown || (shown.pathname === location.pathname && shown.search === location.search);
  const last = useRef<Seen | null>(null);
  useEffect(() => {
    const prev = last.current;
    if (prev && prev.key === location.key) return;
    const here = { key: location.key, path: location.pathname, search: location.search, index: readHistoryIndex() };
    const left = prev && { path: prev.path, search: prev.search, subview: prev.label ?? null };
    if (left && type === 'PUSH') put(here.key, { from: left, ...(openedFromPanel(location.state) ? { panel: true } : {}) });
    if (prev && type === 'REPLACE') put(here.key, cameFromAfterReplace(getAccCameFrom(prev.key), prev, here, Date.now()));
    // One step forward: the entry before this one is the page just left, as it shows now.
    if (left && type === 'POP' && prev.index !== null && here.index === prev.index + 1) put(here.key, { ...getAccCameFrom(here.key), from: left });
    // A replace on the same page keeps the entry's place in the history: what it showed, and since when, carry.
    const same = !!prev && type === 'REPLACE' && prev.path === here.path;
    last.current = { ...here, label: same ? prev.label : undefined, shownAt: same ? prev.shownAt : null };
  }, [location, type]);
  useEffect(() => {
    const seen = last.current;
    if (!seen || seen.key !== location.key || !onScreen) return;
    seen.label = subview;
    seen.shownAt ??= Date.now();
  }, [location.key, onScreen, subview]);
}
