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
 * Global state and persisted width of the right-hand Extensions drawer.
 *
 * One store drives the top bar's Extensions button (`src/app/AccTopBarEnd.tsx`, pressed and `aria-expanded` while open),
 * the shell's host (`AccExtensionsHost.tsx`), ⌘K (`useAskGo.ts`), `ExtensionDiscovery.tsx`, and `/extensions` deep links
 * (`AdkRoutes.tsx`).
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { LUM_SHEET_DEFAULT_WIDTH } from '../../ui/overlays/Sheet.tsx';
import type { MarketEntry } from './marketplace.ts';
import { readStored, writeStored } from '../storage/webStorage.ts';

export const ACC_EXTENSIONS_DRAWER_ID = 'acc-extensions-drawer';
export const EXTENSIONS_DRAWER_MIN_WIDTH = LUM_SHEET_DEFAULT_WIDTH;
export const EXTENSIONS_DRAWER_DEFAULT_WIDTH = LUM_SHEET_DEFAULT_WIDTH;
export const EXTENSIONS_DRAWER_MAX_WIDTH = 960;
const WIDTH_STORAGE_KEY = 'acc.extensions.drawerWidth';
/** Prior default that an unconditional mount effect saved for every visitor; treat as unset. */
const LEGACY_DEFAULT_WIDTH = 520;
const VIEWPORT_MARGIN = 96;

export interface ExtensionsDrawerState {
  open: boolean;
  /** Selected extension id inside the drawer (`null` shows the catalog list). */
  ext: string | null;
  /** Explicit agent id passed by the opener; `null` uses the current route's agent when on an agent page. */
  agent: string | null;
  /** Optional host callback when an install completes (e.g. `ExtensionDiscovery`). */
  onInstalled: ((entry: MarketEntry) => void) | null;
  /** True when opened directly onto a single extension for a host with `onInstalled`. */
  singleHost: boolean;
  /** Monotonic counter so each fresh open resets transient search/scroll state. */
  openCount: number;
}

const INITIAL: ExtensionsDrawerState = {
  open: false,
  ext: null,
  agent: null,
  onInstalled: null,
  singleHost: false,
  openCount: 0,
};

let state: ExtensionsDrawerState = INITIAL;
let hostMounts = 0;
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((l) => l());

export interface OpenAccExtensionsOptions {
  /** Extension id to open directly on its details view; omit or `null` for the catalog list. */
  ext?: string | null;
  /** Agent in context; omit or `null` to infer from the current page when at the agent level. */
  agent?: string | null;
  /** Optional callback fired when an install or save commits. */
  onInstalled?: ((entry: MarketEntry) => void) | null;
}

export const openAccExtensions = (options?: OpenAccExtensionsOptions) => {
  const ext = options?.ext ?? null;
  const onInstalled = options?.onInstalled ?? null;
  state = {
    open: true,
    ext,
    agent: options?.agent ?? null,
    onInstalled,
    singleHost: Boolean(ext && onInstalled),
    openCount: state.open ? state.openCount : state.openCount + 1,
  };
  emit();
};

/** Closes the drawer, keeping `ext` and `agent` intact so the outgoing view slides out without flashing. */
export const closeAccExtensions = () => {
  if (!state.open) return;
  state = { ...state, open: false, onInstalled: null };
  emit();
};

export const getAccExtensionsDrawerState = (): ExtensionsDrawerState => state;

export const resetAccExtensionsDrawerStore = () => {
  state = INITIAL;
  emit();
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useExtensionsDrawerState = (): ExtensionsDrawerState =>
  useSyncExternalStore(subscribe, () => state, () => INITIAL);

export const useExtensionsOpen = (): boolean =>
  useSyncExternalStore(subscribe, () => state.open, () => false);

export const noteExtensionsHostMounted = () => {
  hostMounts += 1;
  emit();
  return () => {
    hostMounts = Math.max(0, hostMounts - 1);
    emit();
  };
};

export const isExtensionsHostMounted = (): boolean => hostMounts > 0;

export const useExtensionsHostMounted = (): boolean =>
  useSyncExternalStore(subscribe, () => hostMounts > 0, () => false);

const readStoredWidth = (): number => {
  if (typeof window === 'undefined') return EXTENSIONS_DRAWER_DEFAULT_WIDTH;
  const n = Number(readStored(WIDTH_STORAGE_KEY));
  if (!Number.isFinite(n) || n < EXTENSIONS_DRAWER_MIN_WIDTH || n === LEGACY_DEFAULT_WIDTH) {
    return EXTENSIONS_DRAWER_DEFAULT_WIDTH;
  }
  return n;
};

const readViewportCap = (): number => {
  if (typeof window === 'undefined' || !window.innerWidth) return EXTENSIONS_DRAWER_MAX_WIDTH;
  return Math.max(EXTENSIONS_DRAWER_MIN_WIDTH, Math.min(EXTENSIONS_DRAWER_MAX_WIDTH, window.innerWidth - VIEWPORT_MARGIN));
};

export function useExtensionsDrawerWidth() {
  const [preferred, setPreferred] = useState(readStoredWidth);
  const [max, setMax] = useState(readViewportCap);
  const preferredRef = useRef(preferred);
  const draggingRef = useRef(false);
  const dirtyRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setMax(readViewportCap());
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const persist = useCallback((value: number) => {
    if (typeof window === 'undefined') return;
    // Blocked or full storage: the width holds for this visit (`webStorage.ts` never throws).
    writeStored(WIDTH_STORAGE_KEY, String(Math.round(value)));
  }, []);

  const min = EXTENSIONS_DRAWER_MIN_WIDTH;
  const width = Math.round(Math.min(max, Math.max(min, preferred)));

  const onChange = useCallback(
    (next: number) => {
      const clamped = Math.min(EXTENSIONS_DRAWER_MAX_WIDTH, Math.max(EXTENSIONS_DRAWER_MIN_WIDTH, next));
      preferredRef.current = clamped;
      dirtyRef.current = true;
      setPreferred(clamped);
      if (!draggingRef.current) persist(clamped);
    },
    [persist],
  );

  const onDragChange = useCallback(
    (dragging: boolean) => {
      const wasDragging = draggingRef.current;
      draggingRef.current = dragging;
      if (wasDragging && !dragging && dirtyRef.current) persist(preferredRef.current);
    },
    [persist],
  );

  const onReset = useCallback(() => {
    preferredRef.current = EXTENSIONS_DRAWER_DEFAULT_WIDTH;
    dirtyRef.current = true;
    setPreferred(EXTENSIONS_DRAWER_DEFAULT_WIDTH);
    persist(EXTENSIONS_DRAWER_DEFAULT_WIDTH);
  }, [persist]);

  return {
    width,
    min,
    max,
    defaultWidth: EXTENSIONS_DRAWER_DEFAULT_WIDTH,
    onChange,
    onDragChange,
    onReset,
  };
}
