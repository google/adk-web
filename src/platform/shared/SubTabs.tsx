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
 * A page's sub-tab strip: one row that scrolls sideways when it is wider than the column (a phone), keeping the open tab
 * in view. A tablist on the
 * SDK's roving focus (`useRovingFocus`): one Tab stop on the open tab; Left and Right (swapped in right-to-left text)
 * move and open, wrapping at the ends; Home and End open the first and last tab. A fleet's page and an extension's
 * entry and agent tab draw their tabs with it; each tab is `<id>-tab-<key>`, and the open one controls `<id>-tabpanel`,
 * which the page draws and labels with the open tab's id.
 *
 * One tab draws no strip, only its body. With no strip there is no tablist, no tab and no tab panel: the page
 * spreads `subTabPanelProps` on its body, which gives the tab panel's id, role and label only while the strip shows, so
 * the body never points at a tab that is not drawn. The strip comes back with a second tab.
 *
 * Optional slots (Home's view tabs, `features/views/ViewTabs.tsx`; off by default, so other callers draw as before):
 * - `look`: `fill` (the default, the open tab on a tonal fill) or `underline`: plain labels in on-surface ink with no fill, and under the open
 *   label a 2px bar in on-surface ink. The bar is a selected mark, never a hover or focus cue: hover and keyboard focus paint the neutral state layer on the tab's pill. No state changes the
 *   type, so a label keeps its width in every state. The keyboard ring follows the pill's corners.
 * - With slots the scroll row keeps room for the focus ring of the controls beside the tabs (`RING_ROOM`).
 * - `trailing(tab)`: a control beside each tab (its overflow menu), drawn as a sibling of the tab, outside the tablist,
 *   so the tablist holds tabs only (WAI-ARIA tabs). It rests hidden and shows while its tab is hovered or holds keyboard
 *   focus, while focus is inside it, and while the menu it opened is open (the section header reveal, 150ms;
 *   always shown on touch). It takes no room of its own: the strip is a grid whose tablist
 *   spans the tab columns (a real box, measurable and kept in the accessibility tree), and each control sits in its tab's
 *   column, 8px after the label's end, over the tab's end padding and the column gap. So the tabs rest at one even gap and a
 *   reveal moves no label. The hovered tab's state layer reaches under its control, so the two read as one target.
 * - `end`: a control after the last tab (the + that adds a view), outside the tablist too.
 * - `trailingAt="label"` (Home's view tabs): the control sits right after the tab's text, inside the tab's end padding, so label and control read as
 *   one unit, and the hovered tab's state layer ends 12px after it (as far as the label starts from the tab's start).
 *   The control brings its own look (`MoreMenu look="inline"`: no circle, the glyph's ink right after the text). It
 *   still takes no room: it overlays the tab's end padding and the start of the column gap.
 * - `trailingAtRest(tab)`: the tabs whose control shows at rest too (the open view tab), live and in the tab order.
 * - A tab's `detail`: a fact after its title, in muted ink with the same type ("Fleet overview  Production", a view's
 *   environment), read as "Fleet overview, Production". The open tab's underline runs under the title and the detail.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '../../lib/utils.ts';
import { ScrollRow } from '../../ui/shared/ScrollRow.tsx';
import { useMediaQuery } from '../../ui/shared/viewport.ts';
import { useRovingFocus } from '../../sdk/react/useRovingFocus.ts';
import { isFocusFromKeyboard, trackInput } from '../../sdk/core/kernel/inputSource.ts';

export interface SubTab {
  /** Unique among the tabs: the tab's element id ends with it. */
  key: string;
  title: string;
  /** Optional leading visual mark (such as a run monogram badge) placed before `title`. */
  leading?: React.ReactNode;
  /** A fact after the title, muted, same type (a view's environment); none by default. */
  detail?: string;
}

export const subTabId = (id: string, tab: Pick<SubTab, 'key'>) => `${id}-tab-${tab.key}`;

/** Whether the strip shows: from two tabs. */
const subTabsShown = (tabs: readonly unknown[]): boolean => tabs.length > 1;

/**
 * The props of the body under the strip: the tab panel the open tab controls, labeled by that tab, while the strip
 * shows; nothing with one tab (no strip, so no tab panel and no label that names a missing tab).
 */
export function subTabPanelProps(
  id: string,
  tabs: readonly unknown[],
  current: Pick<SubTab, 'key'> | undefined,
): { id?: string; role?: 'tabpanel'; 'aria-labelledby'?: string } {
  if (!subTabsShown(tabs)) return {};
  return { id: `${id}-tabpanel`, role: 'tabpanel', ...(current ? { 'aria-labelledby': subTabId(id, current) } : {}) };
}

export type SubTabsLook = 'fill' | 'underline';

/** Every tab: one height with the strip's icon buttons (36px), Body M, the keyboard ring inside the tab. */
const TAB_BASE = 'flex h-9 shrink-0 items-center px-3 body-medium focus:outline-none';
const TAB_RING = 'focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ui-on-surface';
/**
 * With the control right after the text (`trailingAt="label"`), the tab's keyboard ring follows its state layer, which
 * reaches past the control, so the ring never cuts through the control's glyph.
 */
const TAB_RING_ON_PILL =
  'focus-visible:before:outline focus-visible:before:outline-2 focus-visible:before:-outline-offset-2 focus-visible:before:outline-ui-on-surface';

/** The fill look (the default): the open tab on a tonal fill, hover and press on the tab itself. */
const FILL_TAB =
  'rounded-[12px] transition-colors duration-short3 ease-standard hover:bg-ui-state-hover active:bg-ui-state-pressed';

/**
 * The underline look: no fill on the tab. Its state layer is a pill behind the label (`before:`, under the text in the
 * tab's own stacking context), lit on hover, while the tab is hot (hovered, or keyboard-focused, with its control) and on
 * press.
 */
const UNDERLINE_TAB =
  'relative isolate rounded-medium transition-colors duration-short3 ease-standard before:absolute before:inset-y-0 before:start-0 before:-z-10 before:rounded-medium before:transition-colors before:duration-short3 before:ease-standard hover:before:bg-ui-state-hover data-[hot]:before:bg-ui-state-hover active:before:bg-ui-state-pressed';
/** The pill of a tab without a trailing control ends with the tab. */
const PILL_TO_TAB_END = 'before:end-0';
/** With a trailing control, the pill reaches under it: the control ends 32px past the tab (`TRAILING_AT_LABEL_END`). */
const PILL_UNDER_TRAILING = 'before:-end-8';
/** The open tab's mark: a 2px bar in ink under the label, as wide as the label (the tab's 12px padding in). */
const UNDERLINE_MARK = 'after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-ui-on-surface';

/**
 * The slotted strip's columns are 32px apart: a trailing control (36px) starts 8px after its label's end (inside the
 * tab's 12px end padding), so its hover circle never touches the label, and ends where the next tab begins, so no
 * control covers a neighbour. Labels rest 56px apart.
 */
const SLOTTED_ROW = 'grid items-center justify-start gap-x-8';
/** A trailing control in its tab's column, end-aligned, reaching 32px past the column: it starts 8px after the label. */
const TRAILING_AT_LABEL_END = 'relative z-[1] -me-8 flex shrink-0 items-center justify-self-end';
/**
 * `trailingAt="label"`: the control (20px wide, `MoreMenu look="inline"`) starts 2px before the text box's end (its
 * last glyph's side bearing), over the tab's 12px end padding, and ends 6px past the tab; its hit area reaches on into
 * the column gap. Measured: 6.5px from the label's ink to the glyph's ink.
 */
const TRAILING_AFTER_TEXT = 'relative z-[1] -me-1.5 flex shrink-0 items-center justify-self-end';
/** With the control after the text, the pill ends 12px after the glyph's ink: as far as the text starts in the tab. */
const PILL_UNDER_INLINE_TRAILING = 'before:-end-2.5';
/**
 * The section header reveal, driven by the pairing of tab and control: hidden at
 * rest, shown while the tab is hot (`data-shown`), while focus is inside the control, while its menu is open, and always
 * on touch (no hover); 150ms.
 */
const TRAILING_REVEAL =
  'opacity-0 transition-opacity duration-short3 ease-standard data-[shown]:opacity-100 has-[:focus-visible]:opacity-100 has-[[aria-expanded=true]]:opacity-100 [@media(hover:none)]:opacity-100 motion-reduce:transition-none';
/** How far a trailing control reaches past its tab's end (`TRAILING_AT_LABEL_END`, `-me-8`). */
const TRAILING_REACH_PX = 32;
/** How far a control after the text reaches past its tab's end, its hit area included (`TRAILING_AFTER_TEXT`). */
const INLINE_TRAILING_REACH_PX = 22;

/**
 * The strip's scroll row clips what overflows it, so it keeps 4px of room above and below the 36px controls (and takes
 * the same back with a negative margin, so the strip's place does not move): a 2px focus ring drawn 2px outside a
 * trailing control or the `end` control shows whole, never cut into two brackets (UI review finding 4).
 */
const RING_ROOM = '-my-1 py-1';

/** The row that scrolls the strip sideways (`ScrollRow`): the nearest ancestor that clips its overflow. */
const scrollRowOf = (el: HTMLElement): HTMLElement | null => {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowX;
    if (overflow === 'auto' || overflow === 'scroll') return node;
  }
  return null;
};

/** A window with no hover (touch): every trailing control stays shown and live. */
const NO_HOVER = '(hover: none)';

/**
 * Whether focus that just landed is keyboard focus: the browser's `:focus-visible`, or a key pressed in the last second
 * (the SDK's input tracker). A click focuses a tab too, and must not leave its control shown once the pointer goes.
 */
const focusVisible = (el: Element): boolean => {
  try {
    return el.matches(':focus-visible');
  } catch {
    return false;
  }
};
const isKeyboardFocus = (el: Element): boolean => focusVisible(el) || isFocusFromKeyboard();

export const SubTabs = <T extends SubTab>({
  id,
  label,
  tabs,
  current,
  onOpen,
  look = 'fill',
  trailing,
  trailingAt = 'gap',
  trailingAtRest,
  end,
}: {
  id: string;
  label: string;
  tabs: readonly T[];
  current: T | undefined;
  onOpen: (tab: T) => void;
  /** The open tab's mark: a tonal fill (default) or an underline in ink. */
  look?: SubTabsLook;
  /** A control beside each tab, outside the tablist (see the file comment). */
  trailing?: (tab: T) => React.ReactNode;
  /** Where a trailing control sits: past the tab in the column gap (default), or right after the tab's text. */
  trailingAt?: 'gap' | 'label';
  /** The tabs whose trailing control shows at rest too (unset: none, every control rests hidden). */
  trailingAtRest?: (tab: T) => boolean;
  /** A control after the last tab, outside the tablist. */
  end?: React.ReactNode;
}) => {
  const listRef = useRef<HTMLDivElement>(null);
  // The tab whose trailing control shows: the one under the pointer, and the one holding keyboard focus (on the tab, or
  // any focus inside its control). Two keys, so a pointer passing over another tab never hides a focused control.
  const [pointerKey, setPointerKey] = useState<string | null>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  // The tab whose control holds focus by any means (a press, a menu handing focus back): it stays live (never inert
  // under focus), but only keyboard focus (or its open menu) shows and lights it, so a pointer's pick leaves no lit
  // pill and no stray glyph behind once the pointer has gone (hover is a state).
  const [focusInKey, setFocusInKey] = useState<string | null>(null);
  // The input tracker listens from the strip's first paint, so the first Tab into it already counts as the keyboard's.
  const noHover = useMediaQuery(NO_HOVER);
  const hasTrailing = Boolean(trailing);
  useEffect(() => {
    if (hasTrailing) trackInput();
  }, [hasTrailing]);
  // Tabs with automatic activation: the open tab holds the stop, and an arrow opens the tab it lands on.
  const roving = useRovingFocus({
    orientation: 'horizontal',
    loop: true,
    remember: false,
    onMove: (move) => {
      const to = tabs.find((tab) => tab.key === move.key);
      if (!to) return;
      if (to.key !== current?.key) onOpen(to);
      // Focus moves without scrolling; the row that scrolls sideways brings the tab into view.
      listRef.current?.querySelector<HTMLElement>(`#${CSS.escape(subTabId(id, to))}`)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    },
  });
  // The open tab stays in view when the row is wider than its column (a phone): a tab opened from elsewhere (a search
  // suggestion, a pin's toast, a reload on `?view=`) scrolls the row sideways until it and its control show, never the
  // page. Without it the open tab of a long row sat past the column's end, unseen (seen at 390px).
  const currentKey = current?.key;
  const tabCount = tabs.length;
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || currentKey === undefined) return;
    const tab = list.querySelector<HTMLElement>(`#${CSS.escape(subTabId(id, { key: currentKey }))}`);
    const row = scrollRowOf(list);
    if (!tab || !row || row.scrollWidth <= row.clientWidth) return;
    const box = row.getBoundingClientRect();
    const at = tab.getBoundingClientRect();
    const end = at.right + (hasTrailing ? (trailingAt === 'label' ? INLINE_TRAILING_REACH_PX : TRAILING_REACH_PX) : 0);
    if (end > box.right) row.scrollLeft += end - box.right;
    else if (at.left < box.left) row.scrollLeft -= box.left - at.left;
  }, [id, currentKey, tabCount, hasTrailing, trailingAt]);
  // One tab (or none): no strip; the page draws the body alone.
  if (!subTabsShown(tabs)) return null;
  const slotted = Boolean(trailing || end);
  const isHot = (key: string) => key === pointerKey || key === focusKey;
  const restShown = (tab: T) => Boolean(trailingAtRest?.(tab));
  const inlineTrailing = trailingAt === 'label';
  const leave = (key: string) => setFocusKey((now) => (now === key ? null : now));
  // Tab from a tab to its own control: the blur lands before the control's focus. Dropping the key there would make the
  // control inert under the moving focus, and the browser would drop focus to the page, so the pair stays hot.
  const toOwnControl = (e: React.FocusEvent, key: string) =>
    e.relatedTarget instanceof Element &&
    e.relatedTarget.closest('[data-sdk-part="sub-tabs-trailing"]')?.getAttribute('data-sub-tab') === key;
  // The control's menu took focus: the control stays shown and live, so closing the menu can hand focus back to it.
  const menuOpenIn = (e: React.FocusEvent<HTMLElement>) => Boolean(e.currentTarget.querySelector('[aria-expanded="true"]'));
  const tabButton = (tab: T) => {
    const selected = tab.key === current?.key;
    const hot = Boolean(trailing) && isHot(tab.key);
    return (
      <button
        key={tab.key}
        {...roving.itemProps(tab.key, { preferred: selected })}
        id={subTabId(id, tab)}
        type="button"
        role="tab"
        aria-selected={selected}
        // The one panel shows the open tab's content, so only that tab controls it (and the panel names it).
        aria-controls={selected ? `${id}-tabpanel` : undefined}
        data-sdk-part="sub-tabs-tab"
        // With a detail, the name reads "Manager, Production" rather than the dot.
        aria-label={tab.detail ? `${tab.title}, ${tab.detail}` : undefined}
        data-look={look}
        data-hot={hot ? '' : undefined}
        onClick={() => onOpen(tab)}
        onPointerEnter={trailing ? () => setPointerKey(tab.key) : undefined}
        onFocus={trailing ? (e) => setFocusKey(isKeyboardFocus(e.currentTarget) ? tab.key : null) : undefined}
        onBlur={
          trailing
            ? (e) => {
                if (!toOwnControl(e, tab.key)) leave(tab.key);
              }
            : undefined
        }
        className={cn(
          TAB_BASE,
          look === 'underline' && trailing && inlineTrailing ? TAB_RING_ON_PILL : TAB_RING,
          look === 'underline'
            ? cn(
                UNDERLINE_TAB,
                trailing ? (inlineTrailing ? PILL_UNDER_INLINE_TRAILING : PILL_UNDER_TRAILING) : PILL_TO_TAB_END,
                selected && UNDERLINE_MARK,
              )
            : cn(FILL_TAB, selected && 'bg-ui-surface-dim'),
          // Every tab label uses primary ink (`text-ui-on-surface`); the open tab is marked by its fill or underline, never type.
          'text-ui-on-surface',
        )}
      >
        {tab.leading || tab.detail ? (
          <span data-sdk-part="sub-tabs-title" className={cn('inline-flex items-center', tab.detail ? 'gap-2' : 'gap-1.5')}>
            {tab.leading && <span className="inline-flex shrink-0 items-center gap-1.5">{tab.leading}<span>{tab.title}</span></span>}
            {!tab.leading && tab.title}
            {tab.detail && (
              <span data-sdk-part="sub-tabs-detail" className="text-ui-on-surface-variant">
                {tab.detail}
              </span>
            )}
          </span>
        ) : (
          tab.title
        )}
      </button>
    );
  };
  if (!slotted) {
    return (
      <ScrollRow>
        <div ref={listRef} role="tablist" aria-label={label} aria-orientation="horizontal" data-sdk-part="sub-tabs" className="flex items-center gap-1">
          {tabs.map(tabButton)}
        </div>
      </ScrollRow>
    );
  }
  // With slots the strip is a grid of one column per tab (and one for `end`). The tablist spans the tab columns as a
  // subgrid, so it keeps a real box and holds tabs only; each trailing control shares its tab's column (row 1).
  const columns = tabs.length + (end ? 1 : 0);
  return (
    <ScrollRow className={RING_ROOM}>
      <div
        data-sdk-part="sub-tabs-row"
        className={cn(SLOTTED_ROW, trailing && !end && 'pe-8')}
        style={{ gridTemplateColumns: `repeat(${columns}, max-content)` }}
        onPointerLeave={() => setPointerKey(null)}
      >
        <div
          ref={listRef}
          role="tablist"
          aria-label={label}
          aria-orientation="horizontal"
          data-sdk-part="sub-tabs"
          className="grid grid-cols-subgrid items-center"
          style={{ gridColumn: `1 / span ${tabs.length}`, gridRow: 1 }}
        >
          {tabs.map(tabButton)}
        </div>
        {trailing &&
          tabs.map((tab, index) => (
            <span
              key={tab.key}
              data-sdk-part="sub-tabs-trailing"
              data-sub-tab={tab.key}
              data-shown={isHot(tab.key) || restShown(tab) ? '' : undefined}
              data-at-rest={restShown(tab) ? '' : undefined}
              inert={!noHover && !isHot(tab.key) && !restShown(tab) && focusInKey !== tab.key}
              style={{ gridColumn: index + 1, gridRow: 1 }}
              onPointerEnter={() => setPointerKey(tab.key)}
              onFocus={(e) => {
                setFocusInKey(tab.key);
                setFocusKey((now) => (isKeyboardFocus(e.target) ? tab.key : now === tab.key ? null : now));
              }}
              onBlur={(e) => {
                // Its menu took focus: the pair stays lit and the control live, so closing the menu hands focus back.
                if (menuOpenIn(e)) {
                  setFocusKey(tab.key);
                  return;
                }
                leave(tab.key);
                setFocusInKey((now) => (now === tab.key ? null : now));
              }}
              className={cn(inlineTrailing ? TRAILING_AFTER_TEXT : TRAILING_AT_LABEL_END, TRAILING_REVEAL)}
            >
              {trailing(tab)}
            </span>
          ))}
        {end && (
          <span data-sdk-part="sub-tabs-end" style={{ gridColumn: columns, gridRow: 1 }} className="flex shrink-0 items-center">
            {end}
          </span>
        )}
      </div>
    </ScrollRow>
  );
};
