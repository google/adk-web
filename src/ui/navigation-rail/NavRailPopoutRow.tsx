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

import React, { createContext, useCallback, useContext, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useIsPresent } from 'framer-motion';
import { Menu } from '../menu/Menu.tsx';
import { MenuItem } from '../menu/MenuItem.tsx';

/** Between the parent menu's edge and the popout. */
const SUBMENU_GAP = 4;
/** The popout's first row sits on the opening row: the panel's 8px padding plus the row wrapper's 1px. */
const SUBMENU_FIRST_ROW_INSET = 9;
/** Room to cross from the row to the popout before it closes. */
const CLOSE_DELAY = 220;
const VIEWPORT_MARGIN = 8;
/** `Menu` places a top-anchored popup 6px above its anchor; the anchor gives it back. */
const MENU_PADDING = 6;
const FOCUSABLE = 'button:not([disabled]), [role="slider"]';

/**
 * The popout on screen at each level: opening one closes the one at its level, so a menu shows one popout per level (a
 * row inside a popout opens the next level). `panel` feeds the aim test below.
 */
const openAtLevel: ({ close: () => void; panel: () => HTMLElement | null } | undefined)[] = [];
/** Puts a popout on screen at its level, closing the one that was there. */
const claimLevel = (depth: number, entry: { close: () => void; panel: () => HTMLElement | null }) => {
  const onScreen = openAtLevel[depth];
  if (onScreen && onScreen.close !== entry.close) onScreen.close();
  openAtLevel[depth] = entry;
};

/**
 * What a popout tells the rows inside it: their level, the side it opened on (theirs open the same way, so a cascade
 * never doubles back over the menu), and a hold that keeps it open while one of their popouts has the pointer. The
 * menu's own rows sit at level 0 with no side and no hold.
 */
interface PopoutLevel {
  depth: number;
  side: { current: 'left' | 'right' } | null;
  hold: ((on: boolean) => void) | null;
}
const PopoutLevelContext = createContext<PopoutLevel>({ depth: 0, side: null, hold: null });

// ── Hover intent ─────────────────────
// Measured in the UI: from a group's row, a straight line to the bottom corner of its submenu crossed the
// next row, which opened at once and closed the submenu on the way: 20 of 40 diagonals failed. A row the pointer
// crosses while it heads into the open submenu now waits: it opens once the pointer turns away from the submenu or
// rests on it. Moving straight down the list still opens each row at once.

/** How long a crossed row waits before it checks whether the pointer rested on it. */
const INTENT_DELAY = 120;
/** A pointer that moved within this long is still on its way. */
const MOVING_WITHIN = 90;
/** Extra room above and below the submenu that still counts as aiming at it. */
const AIM_SLACK = 8;
/** Pointer positions, newest last: the aim test reads where the pointer came from. */
const trail: { x: number; y: number; t: number }[] = [];
let tracking = false;
const track = (e: MouseEvent) => {
  trail.push({ x: e.clientX, y: e.clientY, t: performance.now() });
  if (trail.length > 4) trail.shift();
};
const startTracking = () => {
  if (tracking || typeof window === 'undefined') return;
  tracking = true;
  window.addEventListener('mousemove', track, { capture: true, passive: true });
};

type Point = { x: number; y: number };
const side = (p: Point, a: Point, b: Point) => (p.x - b.x) * (a.y - b.y) - (a.x - b.x) * (p.y - b.y);
const inTriangle = (p: Point, a: Point, b: Point, c: Point) => {
  const d1 = side(p, a, b);
  const d2 = side(p, b, c);
  const d3 = side(p, c, a);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
};

/**
 * Is the pointer heading into `panel`? True while its last move (`at`, else the newest tracked point) lies in the
 * triangle from where it was a few moves ago to the panel's near edge, moving toward that edge. `movingWithin` also
 * asks that it moved lately, so a pointer at rest never counts as aiming.
 */
const aimingAt = (panel: HTMLElement | null | undefined, at?: Point, movingWithin = Infinity) => {
  if (!panel || trail.length < 2) return false;
  const last = trail[trail.length - 1];
  if (performance.now() - last.t > movingWithin) return false;
  const cur = at ?? last;
  // The apex is where the pointer last was before `cur`: its direction of travel. An older point can sit anywhere (the
  // pointer may just have come back from the popout), and would aim the triangle wrong.
  const from = [...trail].reverse().find((p) => p.x !== cur.x || p.y !== cur.y);
  if (!from) return false;
  const r = panel.getBoundingClientRect();
  const toRight = r.left >= from.x;
  const edge = toRight ? r.left : r.right;
  if (toRight ? cur.x <= from.x : cur.x >= from.x) return false;
  return inTriangle(cur, from, { x: edge, y: r.top - AIM_SLACK }, { x: edge, y: r.bottom + AIM_SLACK });
};

/** A zero-size rect at a point (jsdom has no `DOMRect`). */
const pointRect = (left: number, top: number) =>
  ({ left, top, right: left, bottom: top, x: left, y: top, width: 0, height: 0, toJSON: () => ({}) }) as DOMRect;

/** The popout's full content height: `offsetHeight` reports the box, which a max-height may have cut. */
const naturalHeight = (panel: HTMLElement) => {
  const scroller = panel.querySelector<HTMLElement>('.overflow-y-auto');
  return panel.offsetHeight + (scroller ? Math.max(0, scroller.scrollHeight - scroller.clientHeight) : 0);
};

const focusables = (panel: HTMLElement) =>
  Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => {
    const style = getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  });

/**
 * The popout's Tab stops, in order (before them, Tab closed the popout and a
 * slider keeps every arrow, so the keyboard reached 1 of Fine-tune's 8 sliders). One stop per option, as a radio group
 * takes one Tab stop: a slider, a switch row and a command row are each a stop; a pick-one block's rows share one stop,
 * which lands on its checked row, else its first. Rows of a pick-one with no option block around them (Theme, Mode)
 * share one stop per group or menu. ArrowUp and ArrowDown still walk every row.
 */
const stopKey = (el: Element) =>
  el.closest('[data-prototype-option]') ??
  (el.getAttribute('role') === 'menuitemradio' ? el.parentElement?.closest('[role="group"], [role="menu"]') : null) ??
  el;
const tabStopsOf = (panel: HTMLElement) => {
  const stops: HTMLElement[][] = [];
  const keys: Element[] = [];
  for (const el of focusables(panel)) {
    const key = stopKey(el);
    const at = keys.indexOf(key);
    if (at >= 0) stops[at].push(el);
    else {
      keys.push(key);
      stops.push([el]);
    }
  }
  return stops.map((rows) => rows.find((r) => r.getAttribute('aria-checked') === 'true') ?? rows[0]);
};
/** The stop holding `el` (its pick-one block's rows all count as that stop). */
const stopIndexOf = (panel: HTMLElement, el: Element | null) => {
  if (!el) return -1;
  const k = stopKey(el);
  return tabStopsOf(panel).findIndex((s) => stopKey(s) === k);
};
/** Focus a stop and keep it in view inside a popout that scrolls. */
const focusStop = (el: HTMLElement | undefined) => {
  if (!el) return;
  el.focus({ preventScroll: true });
  el.scrollIntoView?.({ block: 'nearest' });
};

interface NavRailPopoutRowProps {
  /** The popout's DOM id; the row says it controls it. */
  id: string;
  label: string;
  /** The row's leading UI kit glyph. */
  symbol: string;
  /** The popout's accessible name; the label by default. */
  menuLabel?: string;
  /** The current pick, muted before the chevron (the hub gear's readout); none by default. */
  trailingText?: string;
  /** Extra attributes on the row's button (`data-*`). */
  rowProps?: Record<string, string | undefined>;
  children: React.ReactNode;
}

/**
 * A settings menu row that opens a submenu beside the menu (App builder's popout):
 * the glyph, the label and a chevron, as the gear's Theme row draws them.
 *
 * - The popout sits 4px from the menu's edge with its first row on this row, or flips to the menu's other side when
 *   the window has no room; it stays in the window.
 * - Hover opens it, and it closes 220ms after the pointer leaves both the row and the popout. A row the pointer crosses
 *   on its way into the open popout waits until the pointer turns away or rests (hover intent, above), and the popout
 *   stays while the pointer is still heading into it. A click, Enter, Space or ArrowRight opens it; from the keyboard
 *   focus moves to its first control, also when hover had already opened it.
 * - Inside it Tab and Shift+Tab move between its options (`tabStopsOf`), wrapping at the ends, and never leave it.
 *   ArrowUp, ArrowDown, Home and End move between its rows, except on a slider, which keeps its arrows for its value.
 *   ArrowLeft (off a slider) closes it and puts focus back on the row. These keys run on `window` in the capture
 *   phase, so the parent menu's document listeners (focus moves, Tab) never see them.
 * - Escape is the SDK layer stack's: the popout is a layer, the stack gives an Escape pressed in it to the popout alone
 *   (a nested popout first), and `Menu` calls `onClose`, which puts focus back on the row. An Escape from the parent
 *   menu (the popout opened by a rest) closes the parent.
 * - From the keyboard, focus moves to its first stop when the popout has its place on screen (`Menu`'s `onPlaced`), or
 *   at once when hover had already shown it.
 * - It closes with the parent menu (`useIsPresent`).
 * - A row inside a popout opens the next level: one popout per level, each on its parent's side,
 *   the parent held open while the pointer is in its child. ArrowRight goes a level in; ArrowLeft and Escape come back.
 */
export const NavRailPopoutRow: React.FC<NavRailPopoutRowProps> = ({ id, label, symbol, menuLabel, trailingText, rowProps, children }) => {
  const [openState, setOpen] = useState(false);
  // It closes with the parent menu: a popout never outlives the menu row that opened it.
  const present = useIsPresent();
  const open = openState && present;
  const rowWrapRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  // `child`: the pointer is in a popout that a row inside this one opened.
  const hovering = useRef({ row: false, panel: false, child: false });
  const level = useContext(PopoutLevelContext);
  const depth = level.depth;
  const sideRef = useRef<'left' | 'right'>('right');
  // The placement below runs on `Menu`'s passes, after render: it reads the level through a ref.
  const levelRef = useRef(level);
  useLayoutEffect(() => {
    levelRef.current = level;
  });
  // This popout asked its parent popout to stay open (the pointer is in it); released when it closes.
  const holdingParent = useRef(false);
  // A keyboard open whose popout has no place on screen yet: focus moves in when `Menu` places it (`onPlaced`).
  const focusOnOpen = useRef(false);
  // The popout's top once a control in it is used: a setting that adds a row (as Section frame → Flow added Section
  // spacing) grew the popout at the window's foot and moved it up 61px, out from under the pointer. Held, it scrolls instead.
  const [heldTop, setHeldTop] = useState<number | null>(null);
  const intentTimer = useRef<number | undefined>(undefined);
  const close = useCallback(() => setOpen(false), []);

  const row = () => rowWrapRef.current?.querySelector<HTMLElement>('button') ?? null;

  // Read by `Menu` on every placement pass, so the popout follows its row and its own size.
  const anchor = useMemo(
    () =>
      ({
        isConnected: true,
        getBoundingClientRect: () => {
          const rowEl = rowWrapRef.current?.querySelector('button');
          if (!rowEl) return pointRect(0, 0);
          const rowRect = rowEl.getBoundingClientRect();
          const parent = rowEl.closest('[role="menu"]')?.getBoundingClientRect() ?? rowRect;
          const width = panelRef.current?.offsetWidth ?? 0;
          // The content's own height, not the box's (`[lifecycle options r4 · MENU]`): a cut box placed the
          // popout from its cut height, so Fine-tune (622px) kept a 532px box and scrolled at 1512×910 with room to
          // spare, and at 2560×1371 `Menu` flipped it above its row (top 123, the row at 1020).
          const height = panelRef.current ? naturalHeight(panelRef.current) : 0;
          // A nested popout keeps its parent's side; the menu's own rows try the right first.
          const prefer = levelRef.current.side?.current ?? 'right';
          let left = prefer === 'left' ? parent.left - SUBMENU_GAP - width : parent.right + SUBMENU_GAP;
          if (prefer === 'right' && left + width > window.innerWidth - VIEWPORT_MARGIN) {
            left = Math.max(VIEWPORT_MARGIN, parent.left - SUBMENU_GAP - width);
          } else if (prefer === 'left' && left < VIEWPORT_MARGIN) {
            left = Math.min(window.innerWidth - VIEWPORT_MARGIN - width, parent.right + SUBMENU_GAP);
          }
          sideRef.current = left < parent.left ? 'left' : 'right';
          const top = Math.max(
            VIEWPORT_MARGIN,
            Math.min(rowRect.top - SUBMENU_FIRST_ROW_INSET, window.innerHeight - VIEWPORT_MARGIN - height),
          );
          return pointRect(left, top + MENU_PADDING);
        },
      }) as unknown as HTMLElement,
    [],
  );

  const cancelClose = () => window.clearTimeout(closeTimer.current);
  const cancelIntent = () => {
    window.clearTimeout(intentTimer.current);
    intentTimer.current = undefined;
  };
  const openPopout = (focus: boolean) => {
    cancelClose();
    cancelIntent();
    startTracking();
    claimLevel(depth, { close, panel: () => panelRef.current });
    // A fresh opening places itself again.
    if (!open) setHeldTop(null);
    setOpen(true);
    if (!focus) return;
    // From the keyboard, focus goes to the first stop: now when the popout already shows (hover opened it), else when
    // `Menu` has placed it.
    const panel = panelRef.current;
    if (open && panel && getComputedStyle(panel).visibility === 'visible') {
      focusOnOpen.current = false;
      focusFirstStop();
    } else {
      focusOnOpen.current = true;
    }
  };
  /** Another row's popout is on screen and the pointer at `at` is heading into it. */
  const crossingToOther = (at?: Point, movingWithin?: number) => {
    const onScreen = openAtLevel[depth];
    return !!onScreen && onScreen.close !== close && aimingAt(onScreen.panel(), at, movingWithin);
  };
  /** The pointer is on this row on its way into another row's popout: open once it turns away or rests here. */
  const openWhenIntended = () => {
    cancelIntent();
    intentTimer.current = window.setTimeout(() => {
      intentTimer.current = undefined;
      if (!hovering.current.row) return;
      if (crossingToOther(undefined, MOVING_WITHIN)) openWhenIntended();
      else openPopout(false);
    }, INTENT_DELAY);
  };
  const scheduleClose = () => {
    cancelClose();
    closeTimer.current = window.setTimeout(() => {
      const { row: onRow, panel: onPanel, child: onChild } = hovering.current;
      if (onRow || onPanel || onChild || panelRef.current?.contains(document.activeElement)) return;
      // Still on its way in: wait for it.
      if (aimingAt(panelRef.current, undefined, MOVING_WITHIN)) scheduleClose();
      else setOpen(false);
    }, CLOSE_DELAY);
  };
  const closeToRow = () => {
    cancelClose();
    setOpen(false);
    row()?.focus();
  };
  /** The first stop, as Tab would reach it: the first option (a switch above a pick-one wins), on its checked row. */
  const focusFirstStop = () => {
    const panel = panelRef.current;
    if (panel) tabStopsOf(panel)[0]?.focus({ preventScroll: true });
  };

  const holdTop = () => {
    if (heldTop == null && panelRef.current) setHeldTop(panelRef.current.getBoundingClientRect().top);
  };

  /** Tell the parent popout the pointer is in this one (or left it), so the parent stays open meanwhile. */
  const holdParent = (on: boolean) => {
    if (holdingParent.current === on) return;
    holdingParent.current = on;
    level.hold?.(on);
  };

  // The rows inside this popout open the next level, on this popout's side, and hold it open while theirs has the
  // pointer. `actions` carries this render's timers' handlers to that hold.
  const actions = useRef({ cancelClose, scheduleClose });
  useLayoutEffect(() => {
    actions.current = { cancelClose, scheduleClose };
  });
  const childLevel = useMemo<PopoutLevel>(
    () => ({
      depth: depth + 1,
      side: sideRef,
      hold: (on) => {
        hovering.current.child = on;
        if (on) actions.current.cancelClose();
        else actions.current.scheduleClose();
      },
    }),
    [depth],
  );

  const releaseParent = useEffectEvent(() => holdParent(false));
  const releaseLevelHold = useEffectEvent(() => level.hold?.(false));

  // Closed, it no longer holds its parent open.
  useEffect(() => {
    if (!open) releaseParent();
  }, [open]);

  useEffect(
    () => () => {
      window.clearTimeout(closeTimer.current);
      window.clearTimeout(intentTimer.current);
      if (openAtLevel[depth]?.close === close) openAtLevel[depth] = undefined;
      if (holdingParent.current) {
        holdingParent.current = false;
        releaseLevelHold();
      }
    },
    [close, depth],
  );

  const onCloseToRow = useEffectEvent(() => closeToRow());

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const panel = panelRef.current;
      const target = e.target as HTMLElement | null;
      if (!panel || !target || !panel.contains(target)) return;
      const onSlider = target.getAttribute('role') === 'slider';
      // Escape is the layer stack's (`Menu` calls `onClose`); ArrowLeft off a slider goes back to the row.
      if (e.key === 'ArrowLeft' && !onSlider) {
        e.preventDefault();
        e.stopPropagation();
        onCloseToRow();
        return;
      }
      if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        e.stopPropagation();
        const stops = tabStopsOf(panel);
        if (!stops.length) return;
        const at = stopIndexOf(panel, document.activeElement);
        const next = e.shiftKey ? (at <= 0 ? stops.length - 1 : at - 1) : (at + 1) % stops.length;
        focusStop(stops[next]);
        return;
      }
      if (onSlider || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      const items = focusables(panel);
      if (!items.length) return;
      const at = items.findIndex((el) => el === document.activeElement || el.contains(document.activeElement));
      const next =
        e.key === 'Home' ? 0
        : e.key === 'End' ? items.length - 1
        : e.key === 'ArrowDown' ? (at + 1) % items.length
        : at <= 0 ? items.length - 1 : at - 1;
      focusStop(items[next]);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open]);

  return (
    <div ref={rowWrapRef}>
      <MenuItem
        headline={label}
        leadingSymbol={symbol}
        trailingText={trailingText}
        trailingIcon="chevron_right"
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        forcedState={open ? 'hover' : undefined}
        className="!w-full cursor-pointer"
        {...rowProps}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          // A keyboard press (no pointer detail) takes focus into the popout.
          if (!open || e.detail === 0) openPopout(e.detail === 0);
        }}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowRight') return;
          e.preventDefault();
          e.stopPropagation();
          openPopout(true);
        }}
        onMouseEnter={(e) => {
          hovering.current.row = true;
          startTracking();
          if (crossingToOther({ x: e.clientX, y: e.clientY })) openWhenIntended();
          else openPopout(false);
        }}
        onMouseMove={(e) => {
          // Waiting while the pointer crosses: it turned away from the other popout, so this row opens now.
          if (intentTimer.current !== undefined && !crossingToOther({ x: e.clientX, y: e.clientY })) openPopout(false);
        }}
        onMouseLeave={() => {
          hovering.current.row = false;
          cancelIntent();
          scheduleClose();
        }}
        onBlur={(e) => {
          // Focus moved to another row of the parent menu: this popout goes.
          const to = e.relatedTarget as Node | null;
          if (open && to && !panelRef.current?.contains(to) && !hovering.current.row && !hovering.current.panel) {
            setOpen(false);
          }
        }}
      />
      <Menu
        ref={panelRef}
        id={id}
        aria-label={menuLabel ?? label}
        anchorEl={open ? anchor : null}
        open={open}
        // Escape in the popout (the SDK layer stack hands it to this layer): back to the row.
        onClose={closeToRow}
        onPlaced={() => {
          if (!focusOnOpen.current) return;
          focusOnOpen.current = false;
          focusFirstStop();
        }}
        hideBackdrop
        disableKeyboardNav
        disableAutoFocus
        anchorOrigin={{ vertical: 'top', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        className="!p-2 select-none !w-[280px]"
        // Held after first use: these win over the placement `Menu` computes (it spreads `style` last).
        style={heldTop == null ? undefined : { top: heldTop, maxHeight: window.innerHeight - VIEWPORT_MARGIN - heldTop }}
        onPointerDownCapture={holdTop}
        onKeyDownCapture={holdTop}
        onMouseEnter={() => {
          hovering.current.panel = true;
          cancelClose();
          holdParent(true);
        }}
        onMouseLeave={() => {
          hovering.current.panel = false;
          scheduleClose();
          holdParent(false);
        }}
      >
        <PopoutLevelContext.Provider value={childLevel}>{children}</PopoutLevelContext.Provider>
      </Menu>
    </div>
  );
};
