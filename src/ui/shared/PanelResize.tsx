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

import React, { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import {
  ACC_PANEL_AIR,
  ACC_PANEL_MAX_WIDTH,
  ACC_PANEL_MIN_CONTENT,
  ACC_SETTINGS_PANEL_MIN_WIDTH,
  ACC_SETTINGS_PANEL_WIDTH,
} from './panelGeometry.ts';
import { usePanelFloat } from './railLayout.ts';
import { ACC_PANEL_ARIA_RESIZE } from '../../copy.ts';
import { createLocalStorage } from '../../sdk/core/preferences/storage.ts';
import { useResize } from '../../sdk/react/useResize.ts';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

/**
 * One width for every page, so the panel keeps its size across pages and
 * reloads. The key is versioned, so a width saved before a change to the
 * default doesn't carry over: `-v2` dropped widths saved for the old 288px
 * card, `-v3` drops widths dragged before the panel was lined up with the model
 * Playground's fixed 400px card (a remembered drag made
 * the builders' panel look wider than the Playground's, which never reads this
 * key), `-v4` drops widths saved at the old 400px default.
 * Bump it again whenever `ACC_SETTINGS_PANEL_WIDTH` changes.
 */
const STORAGE_KEY = 'command-center.settings-panel-width-v4';
const KEY_STEP = 16;

const readStored = (storageKey: string, fallback: number): number => {
  if (typeof window === 'undefined') return fallback;
  // The SDK store never throws: blocked storage reads as no saved width.
  const n = Number(createLocalStorage(storageKey).get());
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

interface AccPanelWidthOptions {
  /** Width before the user drags (and after a reset). Default 340, the settings panel's. */
  defaultWidth?: number;
  /** localStorage key; a panel with its own default width keeps its own key. */
  storageKey?: string;
  /** Content's leading inset from the host's left edge. Default `ACC_PANEL_AIR` (24px, `pl-6`). */
  leadingInset?: number;
}

export interface PanelWidth {
  /** The card's width now: the preferred width clamped to [min, max]. */
  width: number;
  min: number;
  /** Tracks the host's width, so the conversation beside the card keeps `ACC_PANEL_MIN_CONTENT`. */
  max: number;
  /**
   * True when the host can fit both this panel at `min` (320px) and the page's content at
   * `ACC_PANEL_MIN_CONTENT` (360px), or before the host has been measured. `usePanelWidth` always
   * sets it; a hand-made object defaults to `true`.
   */
  fits?: boolean;
  /** Latest measured host width in px, or 0 before layout (`usePanelWidth` always sets it). */
  hostWidth?: number;
  /** True while a pointer drags the edge: hosts drop their padding tween so content follows 1:1. */
  resizing: boolean;
  setWidth: (width: number) => void;
  setResizing: (resizing: boolean) => void;
  /** The slot reports its host's width here. */
  setHostWidth: (width: number) => void;
  reset: () => void;
  /** Where a reset goes. `usePanelWidth` always sets it; a hand-made object falls back to the settings panel's 340. */
  defaultWidth?: number;
}

/**
 * The floating settings panel's width, owned by the page so the panel
 * (`AccSettingsPanelSlot resize={…}`) and what the page reserves beside it
 * (`accPanelReserve(panel.width)`) read the same number. 340px by default; drag the
 * panel's left edge between 320 and 560px, never so far that the conversation
 * gets narrower than 360px. Persisted in localStorage.
 */
export const usePanelWidth = ({
  defaultWidth = ACC_SETTINGS_PANEL_WIDTH,
  storageKey = STORAGE_KEY,
  leadingInset = ACC_PANEL_AIR,
}: AccPanelWidthOptions = {}): PanelWidth & { fits: boolean; hostWidth: number } => {
  const [preferred, setPreferred] = useState(() => readStored(storageKey, defaultWidth));
  const [hostWidth, setHostWidth] = useState(Infinity);
  const [resizing, setResizing] = useState(false);
  const floatX = usePanelFloat();

  const min = ACC_SETTINGS_PANEL_MIN_WIDTH;
  // Unmeasured (0 in jsdom or before layout) stays fitting so tests and initial frames don't spuriously hide.
  const measured = Number.isFinite(hostWidth) && hostWidth > 0;
  const room = measured
    ? hostWidth - floatX - ACC_PANEL_AIR - leadingInset - ACC_PANEL_MIN_CONTENT
    : ACC_PANEL_MAX_WIDTH;
  const fits = !measured || room >= min;
  const max = Math.max(min, Math.min(ACC_PANEL_MAX_WIDTH, room));
  const width = Math.round(Math.min(max, Math.max(min, preferred)));

  // Save when a gesture settles (every keyboard step, the end of a drag).
  useEffect(() => {
    if (resizing || typeof window === 'undefined') return;
    createLocalStorage(storageKey).set(String(Math.round(preferred)));
  }, [preferred, resizing, storageKey]);

  const setWidth = useCallback(
    (w: number) => setPreferred(Math.min(ACC_PANEL_MAX_WIDTH, Math.max(ACC_SETTINGS_PANEL_MIN_WIDTH, w))),
    [],
  );
  const reset = useCallback(() => setPreferred(defaultWidth), [defaultWidth]);

  return {
    width,
    min,
    max,
    fits,
    hostWidth: measured ? hostWidth : 0,
    resizing,
    setWidth,
    setResizing,
    setHostWidth,
    reset,
    defaultWidth,
  };
};

export interface PanelDisclosureOptions {
  /** Keep the panel open as an overlay sheet on initial narrow mount (for explicit deep links like `?tab=`). */
  initialOverlayOpen?: boolean;
  /** Incrementing signal from explicit user/URL open actions (e.g. clicking a graph node or re-clicking a selected item while narrow). */
  openSignal?: number;
  /** Current selected item identity (e.g. panel id/viewKey); changing to a non-null key while narrow opens the overlay sheet. */
  selectionKey?: string | null;
  /** Whether the host width has been measured (`panel.hostWidth > 0`). Once measured as fitting, clears `initialOverlayOpen`. */
  measured?: boolean;
}

export interface PanelDisclosure {
  /** Whether the panel should show right now (side-by-side when fitting, or overlay sheet when explicitly opened while narrow). */
  shown: boolean;
  /** Show the panel (beside content when fitting, or as a modal overlay sheet when narrow). */
  show: () => void;
  /** Close the panel and record the user's closed preference so widening does not reopen it. */
  hide: () => void;
  /** Toggle between shown and hidden. */
  toggle: () => void;
}

/**
 * Derives whether a floating right panel renders without mutating the caller's `open` preference on
 * narrow widths: when `!fits`, the panel hides automatically while `open` stays true (so widening
 * restores it). Explicit user opens (`show()`, `openSignal`, or `selectionKey` changing to a non-null
 * key) open it as an overlay sheet, and `hide()` updates caller state so a manual close stays closed
 * when the host widens.
 */
export const usePanelDisclosure = (
  fits: boolean,
  open: boolean,
  onOpenChange: (open: boolean) => void,
  { initialOverlayOpen = false, openSignal = 0, selectionKey = null, measured = false }: PanelDisclosureOptions = {},
): PanelDisclosure => {
  const [overlayOpen, setOverlayOpen] = useState(initialOverlayOpen);
  const [prevFits, setPrevFits] = useState(fits);
  const [prevSignal, setPrevSignal] = useState(openSignal);
  const [prevSelection, setPrevSelection] = useState(selectionKey);

  if (prevFits !== fits) {
    setPrevFits(fits);
    // Drop any narrow-width sheet override when returning to wide mode so a later narrow auto-hides cleanly.
    if (fits && overlayOpen) setOverlayOpen(false);
  } else if (measured && fits && overlayOpen) {
    // Wide mount with `initialOverlayOpen`: drop the narrow-sheet flag once layout proves the host fits.
    setOverlayOpen(false);
  }
  if (!open && overlayOpen) {
    setOverlayOpen(false);
  }
  if (prevSignal !== openSignal) {
    setPrevSignal(openSignal);
    if (!fits && !overlayOpen) setOverlayOpen(true);
  }
  if (prevSelection !== selectionKey) {
    setPrevSelection(selectionKey);
    if (selectionKey !== null && !fits && !overlayOpen) setOverlayOpen(true);
  }

  const shown = fits ? open : open && overlayOpen;

  const show = useCallback(() => {
    if (!fits) setOverlayOpen(true);
    onOpenChange(true);
  }, [fits, onOpenChange]);

  const hide = useCallback(() => {
    setOverlayOpen(false);
    onOpenChange(false);
  }, [onOpenChange]);

  const toggle = useCallback(() => {
    if (shown) hide();
    else show();
  }, [shown, hide, show]);

  return { shown, show, hide, toggle };
};

/**
 * The drag edge on the panel's left side: a 12px hit strip straddling the edge
 * with the col-resize cursor, and a 4×32 grip that shows on hover and while
 * dragging or focused. Dragging left widens the panel (it is anchored right).
 * Keyboard (ARIA window splitter): ←/→ 16px, Home/End to the limits;
 * double-click or Enter restores the default width.
 * The gesture, the keys and the separator's values come from the SDK's
 * `useResize`; the width and its saving stay with `usePanelWidth`.
 */
export const PanelResizeHandle: React.FC<{ id: string; panel: PanelWidth }> = ({ id, panel }) => {
  const { width, min, max, setWidth, setResizing, reset } = panel;
  const edge = useResize({
    id,
    label: ACC_PANEL_ARIA_RESIZE,
    edge: 'start',
    value: width,
    min,
    max,
    step: KEY_STEP,
    // Shift steps as far as a plain arrow, as before the move.
    largeStep: KEY_STEP,
    defaultSize: panel.defaultWidth ?? ACC_SETTINGS_PANEL_WIDTH,
    // Enter goes to the default every time, as before the move: a second Enter does not go back.
    enterRestores: false,
    // A reset sets the page's preferred width to the default itself, so it comes back when the host widens again.
    onValueChange: (next, details) => (details.reason === 'reset' ? reset() : setWidth(next)),
  });
  const dragging = edge.dragging;
  // The host drops its padding tween while the pointer drags (`resizing`), and saves when it stops.
  useLayoutEffect(() => {
    setResizing(dragging);
  }, [dragging, setResizing]);

  return (
    <div
      {...edge.separatorProps()}
      className="group absolute inset-y-0 -left-1.5 z-10 flex w-3 cursor-col-resize touch-none items-center justify-center outline-none"
    >
      <span
        aria-hidden
        className={cn(
          'h-8 w-1 rounded-full transition-[opacity,background-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]',
          dragging
            ? 'bg-ui-on-surface-variant opacity-100'
            : 'bg-ui-on-surface-low opacity-0 group-hover:opacity-100 group-focus-visible:bg-ui-on-surface-variant group-focus-visible:opacity-100',
        )}
      />
    </div>
  );
};
