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

import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '../../../lib/utils.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { fillCopy } from '../conversation/threadParts.tsx';
import { ACC_CANVAS_TAB_CLOSE, ACC_CANVAS_TABS_ARIA } from '../../../copy.ts';
import { ACC_ROW_FOCUS } from '../hoverInk.ts';
import { Tooltip } from '../../tooltip/Tooltip.tsx';
import { useRovingFocus } from '../../../sdk/react/useRovingFocus.ts';

interface TabStripProps<T extends string> {
  tabs: T[];
  active: T;
  labelOf: (tab: T) => string;
  onSelect: (tab: T) => void;
  onClose: (tab: T) => void;
  /**
   * Whether a tab can close (default: every tab). A tab that can't (the ADK Playground's pinned Trace and
   * Event) draws no ✕, active or not, and ignores Delete and a middle click.
   */
  closable?: (tab: T) => boolean;
  /** Each tab's 16px glyph, DOM id, and the tab panel's id. */
  glyphOf: (tab: T) => string;
  idOf: (tab: T) => string;
  panelId: string;
  /** The tablist's accessible name (default: the canvas's "Open views"). */
  ariaLabel?: string;
}

/**
 * Labels this short are narrower than the 84px shrink floor already, so their tab hugs its content and
 * never shrinks; a min-width would only pad it out (the GaW tabs hug their labels).
 */
const SHORT_LABEL = 6;

/** Room kept clear of an edge fade when the active tab scrolls into view. */
const SCROLL_PAD = 24;
const FADE =
  'pointer-events-none absolute inset-y-0 z-10 w-6 transition-opacity duration-short4 ease-standard motion-reduce:transition-none';

/** The ✕'s box beside the label: 20px (24px on a phone), 4px after the label, 6px from the pill's end. */
const CLOSE_BOX = 'flex size-5 shrink-0 max-sm:size-6';
const CLOSE_MARGIN = 'ml-1 mr-1.5 max-sm:ml-0.5 max-sm:mr-1';

/**
 * The room the active closable tab keeps for its ✕. The ✕ is a button, and a tablist may hold only tabs (APG tabs: the
 * tabs rule set reports any other focusable element in it), so the button is drawn outside the tablist, over this slot.
 */
export const CloseSlot: React.FC = () => <span aria-hidden="true" data-tab-close-slot="" className={cn(CLOSE_BOX, CLOSE_MARGIN)} />;

/** The tab's glyph: 16px (UI kit icon size s), the label's ink. */
const TabGlyph: React.FC<{ glyph: string }> = ({ glyph }) => (
  <span aria-hidden className="flex h-4 w-4 shrink-0 items-center justify-center">
    <Icon size={16}>{glyph}</Icon>
  </span>
);

/**
 * The tab pill's box (one owner for every 32px tab: the canvas strip and the Inspector panel's views):
 * 32px, the medium tab corner, at most 170px, on-surface ink in every state. The selected tab is the surface-dim fill; hover is the 8% state layer on `::after`, over the
 * fill and under the content, so hovering the selected tab keeps its fill.
 */
const TAB_PILL_CLASS = cn(
  'group/tab relative isolate flex h-8 max-w-[170px] items-center rounded-medium text-ui-on-surface',
  "after:pointer-events-none after:absolute after:inset-0 after:-z-10 after:rounded-[inherit] after:content-['']",
  'after:transition-colors after:duration-short3 after:ease-standard hover:after:bg-ui-state-hover',
);
/** The selected tab's fill. */
const TAB_PILL_SELECTED = 'bg-ui-surface-dim';
/** The tab button inside the pill: 10px in on the left, the glyph 6px from the Body S label, the focus ring inside. */
const TAB_PILL_BUTTON = cn('flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-medium pl-2.5 text-left max-sm:pl-2', ACC_ROW_FOCUS);
/** The end padding of a tab with no ✕ (an inactive tab, a pinned tab, every Inspector tab). */
const TAB_PILL_END = 'pr-2 max-sm:pr-1.5';

export interface TabPillProps {
  id: string;
  label: string;
  /** A 16px glyph before the label; leave it out for a word-only tab. */
  glyph?: string;
  selected: boolean;
  /** The tabpanel this tab controls (APG tabs: every tab names it). */
  controls?: string;
  /** Props from `useTabRoving`: the roving `tabIndex`, its keys and its ref. */
  rovingProps: Record<string, unknown>;
  onSelect: () => void;
  /** `shrink`: an inactive tab with a long label shrinks to 84px in a crowded strip. `hug` (default) keeps its width. */
  fit?: 'hug' | 'shrink';
  /** The strip's tab key, as `data-tab`. */
  dataTab?: string;
  style?: React.CSSProperties;
  onAuxClick?: React.MouseEventHandler<HTMLDivElement>;
  /**
   * The trailing ✕ slot (the canvas's active closable tab only). Pass `CloseSlot`, an empty box of the ✕'s size: the
   * real ✕ button sits over it from outside the tablist, so the tablist holds tabs only (APG tabs, `checkPattern`).
   */
  close?: React.ReactNode;
  /** The pill's `data-sdk-part` (a pattern names its own, as `panel-tab`). */
  part?: string;
}

/** One tab pill: the presentational box around a `role="tab"` button (and the canvas's ✕ beside it). */
export const TabPill: React.FC<TabPillProps> = ({ id, label, glyph, selected, controls, rovingProps, onSelect, fit = 'hug', dataTab, style, onAuxClick, close, part = 'tab-pill' }) => (
  <div
    role="presentation"
    data-tab={dataTab}
    data-selected={selected || undefined}
    data-sdk-part={part}
    className={cn(TAB_PILL_CLASS, fit === 'shrink' ? 'min-w-[84px] shrink' : 'shrink-0', selected && TAB_PILL_SELECTED)}
    style={style}
    onAuxClick={onAuxClick}
  >
    <button
      {...rovingProps}
      id={id}
      type="button"
      role="tab"
      aria-selected={selected}
      aria-controls={controls}
      title={label}
      onClick={onSelect}
      className={cn(TAB_PILL_BUTTON, !close && TAB_PILL_END)}
    >
      {glyph && <TabGlyph glyph={glyph} />}
      <span className="min-w-0 truncate body-small">{label}</span>
    </button>
    {close}
  </div>
);

/**
 * The tabs behavior for a row of tab pills (APG tabs, from the SDK's roving focus): one Tab stop on the selected tab,
 * Left and Right arrows (swapped in right-to-left text) wrap, Home and End, and selection follows focus.
 */
export function useTabRoving<T extends string>(active: T, onSelect: (tab: T) => void) {
  const roving = useRovingFocus({
    orientation: 'horizontal',
    loop: true,
    remember: false,
    claims: (_state, item) => !!item.props?.preferred,
    onMove: (move) => onSelect(move.key as T),
  });
  return {
    props: (tab: T, user?: Record<string, unknown>) => roving.itemProps(tab, { preferred: tab === active }, user),
    focus: (tab: T) => roving.focus(tab),
  };
}

/**
 * The expanded view's tabs, on the header's top-bar line. Each tab is a `TabPill`:
 * 32px tall, the medium tab corner, 10px in on the left and 8px on the right: a 16px glyph, the
 * label in Body S (truncating, its full text as the title) and, on the active
 * tab only, a 16px ✕ (as the reference draws it: an inactive tab is just its
 * glyph and label, 8px in on the right, so no empty space trails it). The
 * active tab is a surface-dim fill; the others have no fill and the hover
 * layer; both in on-surface ink. Tabs are 6px apart; the active one keeps its label, the others shrink to ~84px (glyph and a few letters),
 * then the strip scrolls sideways with edge fades and keeps the active tab in
 * view. Keyboard (`useTabRoving`): one Tab stop, ←/→ (swapped in RTL), Home/End (activation follows focus),
 * Delete closes the focused tab; a middle click closes too. A tab `closable`
 * turns down has no ✕ and ignores both.
 */
export function TabStrip<T extends string>({
  tabs,
  active,
  labelOf,
  onSelect,
  onClose,
  closable = () => true,
  glyphOf,
  idOf,
  panelId,
  ariaLabel = ACC_CANVAS_TABS_ARIA,
}: TabStripProps<T>) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: false, end: false });
  const [closeAt, setCloseAt] = useState<{ left: number; top: number } | null>(null);
  const roving = useTabRoving(active, onSelect);
  const activeClosable = tabs.includes(active) && closable(active);

  // The ✕ sits over its slot in the active pill, from outside the tablist (`CloseSlot`): measured against the strip's
  // content box, so it scrolls with the tabs.
  const place = useCallback(() => {
    const content = scrollRef.current?.firstElementChild as HTMLElement | null | undefined;
    const slot = content?.querySelector<HTMLElement>('[data-tab-close-slot]');
    if (!content || !slot) {
      setCloseAt((prev) => (prev === null ? prev : null));
      return;
    }
    const box = content.getBoundingClientRect();
    const at = slot.getBoundingClientRect();
    // Unrounded, so the ✕ lands on the slot's sub-pixel edge exactly where it drew inside the pill.
    const left = at.left - box.left;
    const top = at.top - box.top;
    setCloseAt((prev) => (prev && prev.left === left && prev.top === top ? prev : { left, top }));
  }, []);

  const measure = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const start = el.scrollLeft > 1;
    const end = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setEdges((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
  }, []);

  // Keep the active tab in view, clear of the edge fades.
  const reveal = useCallback(() => {
    const el = scrollRef.current;
    const node = el?.querySelector<HTMLElement>('[data-tab][data-selected]');
    if (!el || !node) return;
    const left = node.offsetLeft;
    const right = left + node.offsetWidth;
    if (left - SCROLL_PAD < el.scrollLeft) el.scrollLeft = Math.max(0, left - SCROLL_PAD);
    else if (right + SCROLL_PAD > el.scrollLeft + el.clientWidth) el.scrollLeft = right + SCROLL_PAD - el.clientWidth;
    measure();
    place();
  }, [measure, place]);

  // A resize (the canvas dragged narrower, full screen, controls folding) can hide the active tab: reveal it again.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(reveal);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [reveal]);

  // A new active tab, or tabs opening and closing, reveal the active one; a new label moves its ✕.
  useLayoutEffect(() => reveal(), [reveal, active, tabs.length]);
  useLayoutEffect(() => place(), [place, active, activeClosable, labelOf]);

  // Delete closes a closable tab and hands focus to its neighbor; the arrows, Home and End are the roving focus's.
  const onKeyDown = (e: React.KeyboardEvent, tab: T) => {
    if (e.key !== 'Delete' || !closable(tab)) return;
    e.preventDefault();
    const i = tabs.indexOf(tab);
    const neighbor = tabs[i + 1] ?? tabs[i - 1];
    onClose(tab);
    if (neighbor) requestAnimationFrame(() => roving.focus(neighbor));
  };

  return (
    <div className="relative flex h-full min-w-0 flex-1">
      <div
        ref={scrollRef}
        onScroll={measure}
        onWheel={(e) => {
          // A mouse wheel scrolls the strip sideways.
          const el = scrollRef.current;
          if (el && Math.abs(e.deltaY) > Math.abs(e.deltaX)) el.scrollLeft += e.deltaY;
        }}
        className="h-full min-w-0 flex-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <div className="relative h-full w-full">
          <div
            role="tablist"
            aria-label={ariaLabel}
            aria-orientation="horizontal"
            className="relative flex h-full w-full items-center gap-1.5"
          >
            {tabs.map((tab) => {
              const selected = tab === active;
              const canClose = closable(tab);
              const label = labelOf(tab);
              return (
                <TabPill
                  key={tab}
                  id={idOf(tab)}
                  label={label}
                  glyph={glyphOf(tab)}
                  selected={selected}
                  controls={selected ? panelId : undefined}
                  dataTab={tab}
                  // The active tab keeps its whole label (up to 170px); the others shrink, then scroll.
                  fit={selected || label.length <= SHORT_LABEL ? 'hug' : 'shrink'}
                  // In a strip narrower than its label, the active tab truncates to the room between the edge fades,
                  // so it always shows whole (glyph, label and ✕).
                  style={selected ? { maxWidth: `min(170px, calc(100% - ${SCROLL_PAD * 2}px))` } : undefined}
                  onAuxClick={(e) => {
                    if (e.button === 1 && canClose) onClose(tab);
                  }}
                  onSelect={() => onSelect(tab)}
                  rovingProps={roving.props(tab, { onKeyDown: (e: React.KeyboardEvent) => onKeyDown(e, tab) })}
                  close={selected && canClose ? <CloseSlot /> : undefined}
                />
              );
            })}
          </div>
          {activeClosable && (
            // Icon-only, so it names itself in the kit tooltip.
            <Tooltip content={fillCopy(ACC_CANVAS_TAB_CLOSE, { tab: labelOf(active) })} disabled={!closeAt}>
              <button
                id={`${idOf(active)}-close`}
                type="button"
                aria-label={fillCopy(ACC_CANVAS_TAB_CLOSE, { tab: labelOf(active) })}
                onClick={() => onClose(active)}
                style={closeAt ? { left: closeAt.left, top: closeAt.top } : { visibility: 'hidden' }}
                className={cn(
                  'absolute items-center justify-center rounded-full text-ui-on-surface',
                  CLOSE_BOX,
                  'transition-colors duration-short3 ease-standard motion-reduce:transition-none',
                  'hover:bg-ui-state-hover active:bg-ui-state-pressed',
                  'focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-ui-on-surface',
                )}
              >
                <Icon size={16}>close</Icon>
              </button>
            </Tooltip>
          )}
        </div>
      </div>
      <div
        aria-hidden
        className={cn(FADE, 'left-0', !edges.start && 'opacity-0')}
        style={{ backgroundImage: 'linear-gradient(to right, var(--sys-color-surface-bright), transparent)' }}
      />
      <div
        aria-hidden
        className={cn(FADE, 'right-0', !edges.end && 'opacity-0')}
        style={{ backgroundImage: 'linear-gradient(to left, var(--sys-color-surface-bright), transparent)' }}
      />
    </div>
  );
}
