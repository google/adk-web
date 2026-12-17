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

// Shared, persisted width of the expanded nav rail when it is resizable.
// NavRailWrapper swaps between separately-keyed <NavRail> branches (global,
// project, dev tools, …), so the width can't live in NavRail's own state or it
// would reset on every mode change. A tiny external store keeps one value for
// all of them and survives reloads via localStorage.
import { useSyncExternalStore } from 'react';
import { createLocalStorage } from '../../sdk/core/preferences/storage.ts';

/** The rail's default expanded width (`w-[240px]` in NavRail). */
export const NAV_RAIL_DEFAULT_WIDTH = 240;
/** The rail's collapsed icon-only width (`w-[52px]` in NavRail). */
export const NAV_RAIL_COLLAPSED_WIDTH = 52;
/** Narrowest persisted expanded width: leaves 68px for labels beside the 20px icon. */
export const NAV_RAIL_MIN_WIDTH = 128;
export const NAV_RAIL_MAX_WIDTH = 480;
/** Halfway between collapsed (52) and min expanded (128): dragging past 90px snaps to collapsed / expanded. */
export const NAV_RAIL_COLLAPSE_THRESHOLD = (NAV_RAIL_MIN_WIDTH + NAV_RAIL_COLLAPSED_WIDTH) / 2;
/** Minimum content width reserved beside an expanded nav rail on narrow viewports. */
export const NAV_RAIL_MIN_CONTENT_ROOM = 420;

export const navRailMaxForViewport = (viewportWidth: number): number =>
  Math.max(NAV_RAIL_MIN_WIDTH, Math.min(NAV_RAIL_MAX_WIDTH, Math.round(viewportWidth - NAV_RAIL_MIN_CONTENT_ROOM)));

/** Versioned from `navRail.width` so widths saved under the old 288px default drop on load. */
export const NAV_RAIL_WIDTH_STORAGE_KEY = 'acc.navRail.width';

const clampNavRailWidth = (w: number): number =>
  Math.round(Math.min(NAV_RAIL_MAX_WIDTH, Math.max(NAV_RAIL_MIN_WIDTH, w)));

// The SDK storage family never throws: blocked or full storage keeps the width for this page load. The width is stored
// as a whole number of pixels in text, as before.
const stored = createLocalStorage(NAV_RAIL_WIDTH_STORAGE_KEY);

const readStored = (): number => {
  const raw = Number(stored.get());
  return raw ? clampNavRailWidth(raw) : NAV_RAIL_DEFAULT_WIDTH;
};

export interface NavRailWidthState {
  width: number;
  /** True while a pointer drag is in progress (the rail drops its width transition). */
  dragging: boolean;
  /** Live pointer-tracked width during a drag (follows below min toward 52), or null when idle. */
  previewWidth: number | null;
  /** Live collapsed preview during a drag once past the threshold, or null when idle. */
  previewCollapsed: boolean | null;
}

let state: NavRailWidthState = {
  width: typeof window === 'undefined' ? NAV_RAIL_DEFAULT_WIDTH : readStored(),
  dragging: false,
  previewWidth: null,
  previewCollapsed: null,
};
const listeners = new Set<() => void>();

const emit = (next: Partial<NavRailWidthState>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

// Another tab's width (or a cleared store) reaches this one, through the SDK's one shared `storage` listener.
if (typeof window !== 'undefined') {
  stored.subscribe(() => {
    const width = readStored();
    if (width !== state.width) emit({ width });
  });
}

export const getNavRailWidth = (): number => state.width;

export const setNavRailWidth = (w: number, { persist = true } = {}) => {
  const width = clampNavRailWidth(w);
  if (width !== state.width) emit({ width });
  if (!persist) return;
  stored.set(String(width));
};

/** Resets the rail width to `NAV_RAIL_DEFAULT_WIDTH` and clears any stored override. */
export const resetNavRailWidth = () => {
  stored.remove();
  if (
    state.width !== NAV_RAIL_DEFAULT_WIDTH ||
    state.dragging ||
    state.previewWidth !== null ||
    state.previewCollapsed !== null
  ) {
    emit({ width: NAV_RAIL_DEFAULT_WIDTH, dragging: false, previewWidth: null, previewCollapsed: null });
  }
};

/** Re-reads the stored width from `localStorage` (used when mounting a fresh session in tests). */
export const syncNavRailWidthFromStorage = () => {
  if (typeof window === 'undefined') return;
  const width = readStored();
  if (width !== state.width) emit({ width });
};

export const setNavRailDragging = (dragging: boolean) => {
  if (dragging !== state.dragging) emit({ dragging });
};

export const setNavRailPreview = (preview: { width: number; collapsed: boolean } | null) => {
  const previewWidth = preview ? preview.width : null;
  const previewCollapsed = preview ? preview.collapsed : null;
  if (previewWidth !== state.previewWidth || previewCollapsed !== state.previewCollapsed) {
    emit({ previewWidth, previewCollapsed });
  }
};

/** Resolves the visual expanded state and pixel width, factoring in any live drag preview and viewport cap. */
export const resolveNavRailDisplay = (
  isExpanded: boolean,
  rail: Pick<NavRailWidthState, 'width' | 'previewWidth' | 'previewCollapsed'>,
  maxWidth: number = NAV_RAIL_MAX_WIDTH,
): { expanded: boolean; width: number } => {
  const expanded = rail.previewCollapsed !== null ? !rail.previewCollapsed : isExpanded;
  const cap = Math.max(NAV_RAIL_MIN_WIDTH, Math.min(NAV_RAIL_MAX_WIDTH, maxWidth));
  const rawWidth = rail.previewWidth ?? (expanded ? Math.min(cap, rail.width) : NAV_RAIL_COLLAPSED_WIDTH);
  const width = expanded ? Math.min(cap, rawWidth) : rawWidth;
  return { expanded, width };
};

export const useNavRailWidth = (): NavRailWidthState =>
  useSyncExternalStore(subscribe, () => state, () => state);
