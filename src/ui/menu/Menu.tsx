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

import React, { useState, useEffect, useRef, useLayoutEffect, useMemo, useCallback } from 'react';
import ReactDOM, { flushSync } from 'react-dom';
import { MenuSearchEmpty, MenuSearchField } from './MenuSearchField.tsx';
import { PLACEHOLDER_SEARCH } from '../../copy.ts';
import { useScrollAffordance, measureItemCapHeight } from '../../hooks/useScrollAffordance.ts';
import { canFocus, hasModifier, isComposing, isRTL, sourceOf, trackInput } from '../../sdk/core/kernel/index.ts';
import { createFocusReturn, openLayers } from '../../sdk/core/popups/index.ts';
import { composeRefs, setRef, useDestroyOnUnmount, useLayer, usePresence, useStableId } from '../../sdk/react/index.ts';
import { createMenuRoving } from './menuRoving.ts';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

import { AnimatePresence, motion, useIsPresent } from 'framer-motion';
import { MenuNavigationContext, MenuLayoutContext, MenuItemRoleContext } from './MenuContext.tsx';
import { MENU_FLOAT_BASE, MENU_ROWS, MenuSurface, useMenuMotion } from './menuMotion.tsx';

/**
 * The control a floating menu hands focus back to and names itself after: the focused element when it is the anchor or
 * sits in it (a funnel inside a header cell), else the anchor's own popup button, else the anchor. A placement-only
 * anchor (an object with a rect, `NavRailPopoutRow`) has none: its owner returns focus itself.
 */
function menuTriggerFor(anchorEl: unknown, menuEl: HTMLElement | null): HTMLElement | null {
  if (typeof HTMLElement === 'undefined' || !(anchorEl instanceof HTMLElement)) return null;
  const doc = anchorEl.ownerDocument;
  const active = doc.activeElement instanceof HTMLElement ? doc.activeElement : null;
  if (active && active !== doc.body && !menuEl?.contains(active)) {
    if (active === anchorEl || anchorEl.contains(active)) return active;
    // A focused ancestor (a card, a row, a region) is the trigger only when it is a control that opens things, so a
    // focused container is never wired as a menu button nor named after its whole text (review m2).
    if (active.contains(anchorEl) && active.matches('button, [role="button"], [aria-haspopup]')) return active;
  }
  const popupButton = anchorEl.matches('[aria-haspopup]') ? anchorEl : anchorEl.querySelector<HTMLElement>('[aria-haspopup]');
  if (canFocus(popupButton)) return popupButton;
  return canFocus(anchorEl) ? anchorEl : null;
}

/** Ids given to custom rows the search highlight names: unique for the page's life, never an index that moves. */
let rowIdSeq = 0;

/** Controls that keep ArrowUp and ArrowDown for themselves inside a menu (a field's caret, a slider's value). */
const KEEPS_ARROWS = 'input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="slider"], [role="spinbutton"]';

/**
 * The element that holds the rows. With a search field above them (`menu` there), it is the menu itself: the field is a
 * combobox outside the menu that controls it, since a menu owns only menu items and groups (review F-08, XF-03). It
 * stops being a menu while the surface animates out, as `MenuSurface` does.
 */
const MenuRows = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement> & { menu: boolean }>(
  ({ menu, ...rest }, ref) => {
    const isPresent = useIsPresent();
    const asMenu = menu && isPresent;
    return (
      <div
        ref={ref}
        {...rest}
        role={asMenu ? 'menu' : undefined}
        aria-orientation={asMenu ? 'vertical' : undefined}
        aria-label={asMenu ? rest['aria-label'] : undefined}
        aria-labelledby={asMenu ? rest['aria-labelledby'] : undefined}
      />
    );
  },
);
MenuRows.displayName = 'MenuRows';

/** The attribute on a menu's backdrop panels, holding the menu's id: the panels belong to its layer. */
const BACKDROP_ATTR = 'data-menu-backdrop';

/** Whether a node sits in an open layer nested under this menu's layer (its popout, or the popout's popout). */
function inSubmenuOf(menuEl: HTMLElement, target: Node): boolean {
  const layers = openLayers();
  const mine = layers.find((layer) => layer.el === menuEl);
  if (!mine) return false;
  return layers.some((layer) => {
    if (!layer.el.contains(target)) return false;
    for (let parent = layer.parent; parent; parent = parent.parent) if (parent === mine) return true;
    return false;
  });
}

// The rest props spread onto a motion.div, whose drag and animation-start
// handlers take motion's signatures, not the DOM ones.
interface MenuProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'onDrag' | 'onDragStart' | 'onDragEnd' | 'onAnimationStart'> {
  anchorEl?: HTMLElement | null;
  open?: boolean;
  onClose?: () => void;
  children?: React.ReactNode;
  anchorOrigin?: { vertical: 'top' | 'bottom'; horizontal: 'left' | 'right' | 'center' };
  transformOrigin?: { vertical: 'top' | 'bottom'; horizontal: 'left' | 'right' | 'center' };
  disableAutoFocus?: boolean;
  disableKeyboardNav?: boolean;
  zIndex?: number;
  searchable?: boolean;
  searchPlaceholder?: string;
  searchQuery?: string;
  onSearchQueryChange?: (query: string) => void;
  onSearch?: () => void;
  hideBackdrop?: boolean;
  /**
   * When true (for a dropdown that has an `anchorEl` and shows a backdrop), the
   * backdrop is rendered with a cut-out over the anchor element so the anchor
   * stays hoverable and clickable while the menu is open — e.g. an "Add" button
   * that should keep its hover state and toggle the menu closed on click.
   * Defaults to false (a single full-screen backdrop, the original behavior).
   */
  anchorInteractive?: boolean;
  /**
   * When true, the menu keeps the top edge it opened at while it stays open, so
   * a row the user just used stays under the pointer when a setting adds or
   * removes rows above the bottom (it moves up only to stay in the window).
   */
  holdTopWhileOpen?: boolean;
  searchItems?: React.ReactNode[];
  syncTruncation?: boolean;
  /**
   * When true, the menu container drops its `rounded-medium` corner radius (12px: every float's, the hover cards' too).
   * Use this together with the `fullWidth` prop on `MenuListItem` so the
   * row hover and selection backgrounds can extend cleanly edge-to-edge,
   * with no rounding on either the rows or the surrounding menu chrome.
   */
  fullWidth?: boolean;
  /**
   * Opt in to the shared scroll affordance: when the content overflows, the
   * inner scroll area gets a thin scrollbar plus a dynamic edge fade (bottom
   * fade = "more below", top fade once scrolled). Off by default so existing
   * consumers are unchanged. See `useScrollAffordance`.
   */
  scrollAffordance?: boolean;
  /**
   * Cap the scroll area to roughly this many list items, cutting the next row
   * at its fractional part (e.g. `8.5` → 8 full items + a half-cut 9th). Only
   * actual menu items count — section headers don't. Omit to leave the height
   * driven by the viewport. See `useScrollAffordance`.
   */
  maxVisibleItems?: number;
  /**
   * When true, the menu's width is forced to match the anchor element's width
   * instead of shrinking/growing to fit its content. Use this for dropdown
   * pickers (a field/button that opens a list of options standing in for it)
   * so the menu reads as "this field's options", not a generic popup —
   * e.g. a select field's menu. Regular menus (context menus,
   * navigation menus, etc.) should leave this off and keep the default
   * fit-content width. Defaults to `false`.
   */
  matchAnchorWidth?: boolean;
  /**
   * The trigger's horizontal text inset in px (where its label or value text
   * starts; 0 for a bare text trigger). The menu moves so its rows' edges (the
   * hover and selected fill) land on that text edge, rather than the menu's
   * surface on the trigger's edge. With `matchAnchorWidth` this applies on both
   * sides.
   */
  rowInset?: number;
  /**
   * A menu that opens on a rest (a hover menu): it is there in its final state, with no scale or fade in, and leaves
   * with a short fade. It shows from the
   * placement's second pass, a frame after it opens: the first pass can measure rows the runtime Tailwind has not styled
   * yet, and the second one places it again (on a first open near the window's bottom, from under its trigger to above
   * it), which a menu fading in from nothing hid. Menus a press opens keep the dropdown's motion. Off by default.
   */
  instant?: boolean;
  /**
   * Called once per opening, before paint, when the menu has its place on screen: a hover menu's owner takes the page's
   * one hover slot with it and glides it in from a card that showed just before (`useAccHoverMenu`).
   */
  onPlaced?: (el: HTMLDivElement) => void;
}

const originClasses = {
  'top-left': 'origin-top-left',
  'top-center': 'origin-top',
  'top-right': 'origin-top-right',
  'bottom-left': 'origin-bottom-left',
  'bottom-center': 'origin-bottom',
  'bottom-right': 'origin-bottom-right',
};

/**
 * A Menu container component designed according to GE specs with portal and positioning.
 * It provides the standard background, shadow, and corner radius, and escapes overflow.
 * The floating variant opens and closes with `useMenuMotion` (animate-ui's dropdown: scale
 * from 95% at the trigger corner + fade) and stops being a menu while it animates out
 * (`MenuSurface`).
 */
export const Menu = React.forwardRef<HTMLDivElement, MenuProps>(
  ({
    anchorEl,
    open,
    onClose,
    children,
    className,
    anchorOrigin = { vertical: 'bottom', horizontal: 'left' },
    transformOrigin = { vertical: 'top', horizontal: 'left' },
    disableAutoFocus = false,
    disableKeyboardNav = false,
    searchable = false,
    searchPlaceholder = PLACEHOLDER_SEARCH,
    searchQuery: externalSearchQuery,
    onSearchQueryChange,
    onSearch,
    hideBackdrop = false,
    anchorInteractive = false,
    holdTopWhileOpen = false,
    searchItems = [],
    syncTruncation = false,
    fullWidth = false,
    scrollAffordance = false,
    maxVisibleItems,
    matchAnchorWidth = false,
    rowInset,
    instant = false,
    onPlaced,
    style,
    ...props
  }, ref) => {
    const menuRef = useRef<HTMLDivElement>(null);
    const [position, setPosition] = useState<{ top: number; left: number; maxHeight?: number; width?: number } | null>(null);
    // Viewport-relative rect of the anchor, tracked only when `anchorInteractive`
    // so the backdrop can be rendered with a cut-out that leaves the anchor live.
    const [anchorBox, setAnchorBox] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
    // The anchor's rect when last measured on the page (see the positioning effect).
    const lastAnchorRect = useRef<DOMRect | null>(null);
    // The top this opening was placed at when the person first used it (`holdTopWhileOpen`). Until that first use the
    // menu takes its placement on every pass: rows that render after the first pass (a page's published options) would
    // otherwise drop an upward menu's bottom over its trigger.
    const openedTop = useRef<number | null>(null);
    const usedWhileOpen = useRef(false);
    const [isClosing, setIsClosing] = useState(false);
    const [isVisible, setIsVisible] = useState(false);
    const [effectiveTransformOrigin, setEffectiveTransformOrigin] = useState(transformOrigin);
    const [menuStack, setMenuStack] = useState<{ menu: React.ReactNode; options?: { hideSearch?: boolean } }[]>([]);
    const [internalSearchQuery, setInternalSearchQuery] = useState('');
    const searchQuery = externalSearchQuery !== undefined ? externalSearchQuery : internalSearchQuery;
    const setSearchQuery = onSearchQueryChange !== undefined ? onSearchQueryChange : setInternalSearchQuery;
    const [truncatedItems, setTruncatedItems] = useState<Set<string>>(new Set());
    const [resetCounter, setResetCounter] = useState(0);
    const [highlightedIndex, setHighlightedIndex] = useState(-1);
    const prevWidthRef = React.useRef<number>(0);
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    // Optional edge-fade affordance (off unless `scrollAffordance`). Re-measures
    // when the visible content changes (search filter, sub-menu push). The
    // `maxVisibleItems` height cap is handled separately, synchronously, inside
    // the positioning effect below (via `measureItemCapHeight`) so the menu is
    // sized AND anchored correctly on the first paint.
    const { setScrollNode, maskStyle } = useScrollAffordance({
      enabled: scrollAffordance,
      deps: [scrollAffordance, menuStack.length, searchQuery, open, children],
    });

    React.useEffect(() => {
        if (!syncTruncation || !menuRef.current) return;

        const observer = new ResizeObserver(entries => {
            for (const entry of entries) {
                const width = entry.contentRect.width;
                if (width > prevWidthRef.current && prevWidthRef.current !== 0) {
                    setResetCounter(prev => prev + 1);
                    setTruncatedItems(new Set());
                }
                prevWidthRef.current = width;
            }
        });

        observer.observe(menuRef.current);
        return () => observer.disconnect();
    }, [syncTruncation]);

    const reportTruncation = React.useCallback((id: string, isTruncated: boolean) => {
        setTruncatedItems(prev => {
            const next = new Set(prev);
            if (isTruncated) {
                next.add(id);
            } else {
                next.delete(id);
            }
            return next;
        });
    }, []);

    const isAnyItemTruncated = truncatedItems.size > 0;

    // ── Behavior on the SDK ────────────────────────────────────────────────
    // Keys: one roving group over the rows the caller rendered (`menuRoving.ts`, `createRovingFocus` with typeahead).
    // Escape: the SDK layer stack (`useLayer`), so only the topmost layer closes (a submenu before its menu, an SDK
    // popover inside a menu before the menu). Focus return: `createFocusReturn`, at the start of the exit.
    const isFloating = anchorEl !== undefined;
    const surfaceId = useStableId(typeof props.id === 'string' ? props.id : undefined, 'menu');
    const manageTabStops = useRef(false);
    // While the search field shows it owns focus and names the highlighted row; no row is a second Tab stop (XF-03).
    const searchOwnsFocus = useRef(false);
    // Rows that arrive after an opening that had none to focus take the focus it could not give (review m3).
    const onRowsChange = useRef<() => void>(() => {});
    const [roving] = useState(() =>
      createMenuRoving({
        manageTabStops: () => manageTabStops.current,
        noStop: () => searchOwnsFocus.current,
        onRowsChange: () => onRowsChange.current(),
      }),
    );
    useDestroyOnUnmount(() => roving.destroy());
    const [focusReturn] = useState(() => createFocusReturn());
    const triggerRef = useRef<HTMLElement | null>(null);
    const presence = usePresence(isFloating && !!open, { exit: 'external' });
    const onCloseRef = useRef(onClose);
    const disableKeyboardNavRef = useRef(disableKeyboardNav);
    const forwardedRef = useRef(ref);
    // The forwarded ref's attachment: a React 19 callback ref that returned a cleanup gets the cleanup on detach, never a
    // call with null (review m8).
    const forwarded = useRef<{ attached: boolean; cleanup: (() => void) | undefined }>({ attached: false, cleanup: undefined });
    const detachForwarded = useCallback(() => {
      const entry = forwarded.current;
      if (!entry.attached) return;
      entry.attached = false;
      const cleanup = entry.cleanup;
      entry.cleanup = undefined;
      if (cleanup) cleanup();
      else setRef(forwardedRef.current, null);
    }, []);
    const attachForwarded = useCallback((node: HTMLDivElement) => {
      detachForwarded();
      forwarded.current = { attached: true, cleanup: setRef(forwardedRef.current, node) };
    }, [detachForwarded]);
    useLayoutEffect(() => {
      onCloseRef.current = onClose;
      disableKeyboardNavRef.current = disableKeyboardNav;
      if (forwardedRef.current !== ref) {
        detachForwarded();
        forwardedRef.current = ref;
        if (menuRef.current) attachForwarded(menuRef.current);
      }
    });
    // Whether this opening is closing by a key pressed in it (Escape, Enter or Space on a row) or by a click with no
    // pointer (a screen reader's activation): only then does focus go back to the trigger. A close by the pointer, a
    // timer, a scroll or a route change leaves focus alone, however recent the last key press elsewhere was (reviews M2,
    // XF-08).
    const closedByKey = useRef(false);
    const layerRef = useLayer({
      trigger: anchorEl instanceof HTMLElement ? anchorEl : null,
      active: presence.phase === 'open',
      // Under `disableKeyboardNav` the owner keeps its other keys, and the layer takes only the Escapes pressed inside
      // it: an Escape from elsewhere (focus in the parent menu while a hover popout is open) goes on to the layer
      // beneath (review B1). Escape closes through the layer stack for every menu, so an owner needs no Escape listener
      // of its own (`NavRailPopoutRow` closes back to its row in its `onClose`).
      closeOnEscape: disableKeyboardNav ? 'inside' : true,
      // The backdrop's panels are this menu's: a press on one closes this menu (its click handler) and no layer beneath
      // it (P3 request 7).
      contains: (node) => {
        const panel = node instanceof Element ? node.closest(`[${BACKDROP_ATTR}]`) : null;
        return !!panel && panel.getAttribute(BACKDROP_ATTR) === surfaceId;
      },
      // A press outside is the backdrop's (it swallows that click, as it always did); a menu without one leaves it to
      // its owner.
      onDismiss: (reason) => {
        if (reason !== 'escape-key') return;
        closedByKey.current = true;
        onCloseRef.current?.();
      },
    });

    const pushMenu = React.useCallback((menu: React.ReactNode, options?: { hideSearch?: boolean }) => {
        setMenuStack(prev => [...prev, { menu, options }]);
        setSearchQuery('');
    }, []);

    const popMenu = React.useCallback(() => {
        setMenuStack(prev => prev.slice(0, -1));
        setSearchQuery('');
    }, []);

    const currentMenu = menuStack[menuStack.length - 1];
    const searchShown = searchable && !currentMenu?.options?.hideSearch;
    // With its search field, a floating menu's role and name sit on the rows' element, below the field (`MenuRows`).
    const menuOnRows = searchShown && anchorEl !== undefined && (typeof props.role !== 'string' || props.role === 'menu');
    // The element that holds the rows: the search field controls it.
    const itemsId = `${surfaceId}-items`;
    const currentChildren = currentMenu ? currentMenu.menu : children;

    useEffect(() => {
      setHighlightedIndex(-1);
    }, [searchQuery, menuStack.length]);

    // Helper to enumerate currently-visible navigable menu items in visual order.
    // Used by the keyboard handler so navigation works regardless of how the
    // children are structured (e.g. inside function components like a pushed
    // sub-menu) — the rendered DOM always reflects what the user sees.
    const getMenuItems = React.useCallback((): HTMLElement[] => {
      const container = scrollContainerRef.current;
      if (!container) return [];
      const items = container.querySelectorAll<HTMLElement>('[data-ge-menu-item="true"]');
      return Array.from(items).filter(el => {
        if (el.hasAttribute('data-disabled')) return false;
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      });
    }, []);

    // Mirror highlightedIndex to a CSS class on the matching DOM item.
    // Using DOM-based highlighting (rather than React prop injection) ensures
    // navigation works for any rendered children — including pushed sub-menus
    // produced by function components, custom wrappers, or fragments.
    // The highlight is the on-surface 8% state layer, a row's own hover and the search lightbox's highlighted row
    // and never a tinted fill. Important, so it shows over a selected row's fill as a hover does.
    // The search field keeps focus while the arrows move this highlight, so it names the highlighted row to assistive
    // technology with `aria-activedescendant` (a row with no id gets one here).
    React.useEffect(() => {
      const items = getMenuItems();
      let highlightedId: string | null = null;
      items.forEach((el, idx) => {
        if (idx === highlightedIndex) {
          el.classList.add('ge-menu-highlighted', '!bg-ui-state-hover');
          el.scrollIntoView?.({ block: 'nearest' });
          // A kit MenuItem has its own stable id; a custom row gets a unique one, never its index, which moves when a
          // row is inserted above it and would name two rows with one id (review XF-03).
          if (!el.id) el.id = `${surfaceId}-row-${(rowIdSeq += 1)}`;
          highlightedId = el.id;
        } else {
          el.classList.remove('ge-menu-highlighted', '!bg-ui-state-hover');
        }
      });
      const searchInput = menuRef.current?.querySelector<HTMLElement>('[data-menu-search] input');
      if (searchInput) {
        if (highlightedId) searchInput.setAttribute('aria-activedescendant', highlightedId);
        else searchInput.removeAttribute('aria-activedescendant');
      }
      // No deps array — run on every render so we re-apply after children change
      // (filtering, sub-menu push/pop, expand/collapse).
    });

    useEffect(() => {
      if (open && position && scrollContainerRef.current) {
        const timer = setTimeout(() => {
          const container = scrollContainerRef.current;
          if (container) {
            const selectedElement = container.querySelector('[data-menu-selected="true"]') as HTMLElement;
            if (selectedElement) {
              const containerHeight = container.clientHeight;
              const elementTop = selectedElement.offsetTop;
              const elementHeight = selectedElement.offsetHeight;
              container.scrollTop = elementTop - (containerHeight / 2) + (elementHeight / 2);
            }
          }
        }, 150);
        return () => clearTimeout(timer);
      }
    }, [open, position]);

    const isDropdown = anchorEl !== undefined;
    // The surface's role: `menu`, unless the caller made it something else (a `role="dialog"` that floats a form in the
    // menu's surface). Only a `menu` gives its rows menu item roles and tells its trigger it opens a menu (review B2).
    const surfaceRole = typeof props.role === 'string' ? props.role : 'menu';

    const transformOriginClassNameKey = `${effectiveTransformOrigin.vertical}-${effectiveTransformOrigin.horizontal}` as keyof typeof originClasses;

    const menuMotion = useMenuMotion(instant);
    // An `instant` menu shows once its placement has had its second pass (see the prop).
    const [settled, setSettled] = useState(false);
    const shown = !!position && (!instant || settled);

    // Once per opening, the menu's place on screen goes to its owner (`onPlaced`), before paint.
    const placedThisOpening = useRef(false);
    const onPlacedRef = useRef(onPlaced);
    useLayoutEffect(() => {
      onPlacedRef.current = onPlaced;
    });
    useLayoutEffect(() => {
      if (!open) {
        placedThisOpening.current = false;
        return;
      }
      if (!shown || placedThisOpening.current || !menuRef.current) return;
      placedThisOpening.current = true;
      onPlacedRef.current?.(menuRef.current);
    }, [open, shown]);

    // A closing menu stays mounted, in place, until it has animated out
    // (`menuMotion`); only then does it unmount and reset (`resetAfterClose`).
    useEffect(() => {
      if (!isDropdown) return;
      if (open) {
        setIsVisible(true);
        setIsClosing(false);
      }
    }, [open]);

    // The trigger, captured as the menu opens: focus goes back to it as the exit starts when a key pressed in this
    // opening closed the menu (`closedByKey`: Escape, Enter or Space on a row; Tab returns it at once, in its key
    // handler). A pointer, virtual, timer or scroll close (a pick with the mouse, the backdrop, a hover menu the pointer
    // left) leaves focus where it was, as the kit always did, so the trigger's tooltip never pops under the pointer
    // (ACC's keyboard-only rule for focus return).
    const wasOpen = useRef(false);
    useLayoutEffect(() => {
      if (!isDropdown) return;
      const isOpen = !!open;
      if (isOpen && !wasOpen.current) {
        trackInput();
        closedByKey.current = false;
        const trigger = menuTriggerFor(anchorEl, menuRef.current);
        triggerRef.current = trigger;
        if (trigger) focusReturn.capture(trigger);
        else focusReturn.clear();
      } else if (!isOpen && wasOpen.current) {
        if (closedByKey.current) focusReturn.restore({ within: menuRef.current });
        else focusReturn.clear();
        closedByKey.current = false;
        triggerRef.current = null;
      }
      wasOpen.current = isOpen;
    }, [isDropdown, open, anchorEl, focusReturn]);

    // The trigger says what it opens while the menu is open, and the menu takes its name from it, for callers that
    // didn't wire them: `aria-haspopup`, `aria-expanded`, `aria-controls`, and `aria-labelledby` on the menu (the
    // trigger gets an id when it has none). Only attributes the caller left unset are written, and they are removed as
    // the menu closes.
    useLayoutEffect(() => {
      const trigger = triggerRef.current;
      const surface = menuRef.current;
      // The element that is the menu: the surface, or the rows' element below a search field.
      const menuEl = menuOnRows ? scrollContainerRef.current : surface;
      if (!isDropdown || !open || !trigger || !surface || !surface.id || !menuEl?.id) return;
      const added: string[] = [];
      const add = (name: string, value: string) => {
        if (trigger.hasAttribute(name)) return;
        trigger.setAttribute(name, value);
        added.push(name);
      };
      add('aria-haspopup', surfaceRole === 'menu' ? 'menu' : surfaceRole);
      add('aria-expanded', 'true');
      add('aria-controls', menuEl.id);
      let named = false;
      if (!menuEl.hasAttribute('aria-label') && !menuEl.hasAttribute('aria-labelledby')) {
        add('id', `${surface.id}-trigger`);
        menuEl.setAttribute('aria-labelledby', trigger.id);
        named = true;
      }
      return () => {
        for (const name of added) trigger.removeAttribute(name);
        if (named) menuEl.removeAttribute('aria-labelledby');
      };
    }, [isDropdown, open, isVisible, surfaceRole, menuOnRows]);

    const resetAfterClose = () => {
      setIsVisible(false);
      setSettled(false);
      setPosition(null);
      setAnchorBox(null);
      openedTop.current = null;
      usedWhileOpen.current = false;
      lastAnchorRect.current = null;
      setSearchQuery('');
      setMenuStack([]);
    };

    const anchorOriginKey = `${anchorOrigin.vertical}-${anchorOrigin.horizontal}`;
    const transformOriginKey = `${transformOrigin.vertical}-${transformOrigin.horizontal}`;

    // Keep a flipped origin while the menu animates out, so it shrinks toward its trigger.
    useEffect(() => {
      if (!open && !isVisible) {
        setEffectiveTransformOrigin(transformOrigin);
      }
    }, [open, isVisible, transformOriginKey]);

    useLayoutEffect(() => {
        if (open && anchorEl && isVisible) {
          const updatePosition = () => {
            if (!anchorEl || !menuRef.current) return;
            // An anchor that left the page while the menu is open (a setting in
            // the menu swapped the layout that drew its trigger) measures 0×0 at
            // the window's top-left; place from its last rect so the menu stays put.
            if (anchorEl.isConnected) lastAnchorRect.current = anchorEl.getBoundingClientRect();
            const anchorRect = lastAnchorRect.current ?? anchorEl.getBoundingClientRect();
            if (anchorInteractive) {
              setAnchorBox(prev => {
                if (prev
                  && prev.top === anchorRect.top
                  && prev.left === anchorRect.left
                  && prev.width === anchorRect.width
                  && prev.height === anchorRect.height) {
                  return prev;
                }
                return { top: anchorRect.top, left: anchorRect.left, width: anchorRect.width, height: anchorRect.height };
              });
            }
            const menuNode = menuRef.current;
            const viewport = { width: window.innerWidth, height: window.innerHeight };

            // When matching the anchor's width, use that width for every
            // downstream placement calculation (not the menu's own natural
            // content width) so positioning is correct on the very first
            // paint — before the forced `width` style has even been applied.
            // `rowInset`: shift the menu by the trigger's text inset less the menu's
            // own side padding, so the rows' edges land on the trigger's text.
            const rowShift = rowInset != null
              ? rowInset - (parseFloat(window.getComputedStyle(menuNode).paddingLeft) || 0)
              : 0;
            const menuWidth = matchAnchorWidth ? anchorRect.width - 2 * rowShift : menuNode.offsetWidth;
            // Placement reads the content's own height, not the box's: once a
            // cap applies, `offsetHeight` reports the cap, and every later pass
            // (children change on each parent render) placed the menu from it
            // and shrank it again — a bottom-anchored settings menu lost 14px a
            // pass and hid its last rows.
            const scroller = scrollContainerRef.current;
            const overflow = scroller ? Math.max(0, scroller.scrollHeight - scroller.clientHeight) : 0;
            const menuHeight = menuNode.offsetHeight + overflow;

            // Optional item-count cap (e.g. 8.5 rows). Measured synchronously so
            // the menu is sized AND anchored on the first paint (no flash/jump
            // for upward-opening menus). `capMaxHeight` is the OUTER height
            // (rows + chrome like padding/search) and `effectiveMenuHeight` is
            // what the placement math reserves.
            const itemCap = maxVisibleItems != null
              ? measureItemCapHeight(scrollContainerRef.current, maxVisibleItems)
              : null;
            let capMaxHeight: number | undefined;
            if (itemCap != null) {
              const innerH = scroller?.clientHeight ?? menuNode.offsetHeight;
              const chrome = Math.max(0, menuNode.offsetHeight - innerH);
              capMaxHeight = itemCap + chrome;
            }
            const effectiveMenuHeight = capMaxHeight != null ? Math.min(menuHeight, capMaxHeight) : menuHeight;

            const PADDING = 6;
            const VIEWPORT_MARGIN = 8;

            let top: number;
            let left: number;
            let maxHeight: number | undefined;
            let currentTransformOrigin = { ...transformOrigin };

            if (anchorOrigin.horizontal === 'left') {
              left = anchorRect.left + rowShift;
            } else if (anchorOrigin.horizontal === 'right') {
              left = anchorRect.right - rowShift;
            } else {
              left = anchorRect.left + anchorRect.width / 2;
            }
            if (currentTransformOrigin.horizontal === 'right') {
              left -= menuWidth;
            } else if (currentTransformOrigin.horizontal === 'center') {
              left -= menuWidth / 2;
            }

            // Compute the baseline anchor points according to original logic
            const baseTopPoint = anchorOrigin.vertical === 'bottom' ? anchorRect.bottom + PADDING : anchorRect.top - PADDING;
            const flippedTopPoint = anchorRect.top - PADDING;
            const flippedBottomPoint = anchorRect.bottom + PADDING;

            const spaceBelow = viewport.height - baseTopPoint - VIEWPORT_MARGIN;
            const spaceAbove = flippedTopPoint - VIEWPORT_MARGIN;

            let isGrowingDown = currentTransformOrigin.vertical === 'top';

            // Flip logic based on available space and menu dimensions
            if (isGrowingDown) {
               if (effectiveMenuHeight > spaceBelow && spaceAbove > spaceBelow) {
                   isGrowingDown = false;
                   currentTransformOrigin.vertical = 'bottom';
               }
            } else {
               const alternativeSpaceBelow = viewport.height - flippedBottomPoint - VIEWPORT_MARGIN;
               const customSpaceAbove = baseTopPoint - VIEWPORT_MARGIN;
               if (effectiveMenuHeight > customSpaceAbove && alternativeSpaceBelow > customSpaceAbove) {
                   isGrowingDown = true;
                   currentTransformOrigin.vertical = 'top';
               }
            }

            if (isGrowingDown) {
               // Determine top anchor
               if (currentTransformOrigin.vertical !== transformOrigin.vertical) {
                   // We flipped from up to down
                   top = flippedBottomPoint;
               } else {
                   top = baseTopPoint;
               }
               maxHeight = viewport.height - top - VIEWPORT_MARGIN;
               if (maxHeight < 0) maxHeight = VIEWPORT_MARGIN; // At least some height
            } else {
               // Growing up
               let bottomAnchor: number;
               if (currentTransformOrigin.vertical !== transformOrigin.vertical) {
                   // We flipped from down to up
                   bottomAnchor = flippedTopPoint;
               } else {
                   bottomAnchor = baseTopPoint;
               }
               // An anchor that reaches the window's bottom (a full-height rail)
               // seats the menu on the margin line, at its full height.
               bottomAnchor = Math.min(bottomAnchor, viewport.height - VIEWPORT_MARGIN);
               maxHeight = bottomAnchor - VIEWPORT_MARGIN;
               if (maxHeight < 0) maxHeight = VIEWPORT_MARGIN;
               top = bottomAnchor - Math.min(effectiveMenuHeight, maxHeight);
            }

            if (left + menuWidth > viewport.width - VIEWPORT_MARGIN) {
              left = viewport.width - menuWidth - VIEWPORT_MARGIN;
            }
            if (left < VIEWPORT_MARGIN) {
              left = VIEWPORT_MARGIN;
            }

            // Vertical clamp — mirror the horizontal clamp above. Without this, a
            // tall menu that "grows up" from an anchor near the bottom of a short
            // viewport can be assigned a NEGATIVE `top`, pushing its top items
            // (e.g. "Upload files or photos") above the visible area where they
            // can't be clicked — the menu looks open but its items are dead.
            // Clamp the top into the viewport and shrink maxHeight to match so the
            // menu stays fully on-screen and scrolls internally if needed.
            if (top < VIEWPORT_MARGIN) {
              top = VIEWPORT_MARGIN;
            }
            const maxBottom = viewport.height - VIEWPORT_MARGIN;
            if (maxHeight === undefined || top + maxHeight > maxBottom) {
              maxHeight = maxBottom - top;
            }
            if (maxHeight < 0) maxHeight = VIEWPORT_MARGIN;
            if (holdTopWhileOpen) {
              if (openedTop.current == null || !usedWhileOpen.current) {
                openedTop.current = top;
              } else {
                top = Math.max(VIEWPORT_MARGIN, Math.min(openedTop.current, maxBottom - effectiveMenuHeight));
                maxHeight = maxBottom - top;
              }
            }
            // Apply the item-count cap LAST so the inner scroll area shows
            // exactly N rows (the outer caps to rows + chrome; the flex-1 inner
            // fills it and scrolls). Never exceeds the viewport clamp above.
            if (capMaxHeight != null) maxHeight = Math.min(maxHeight, capMaxHeight);

            const width = matchAnchorWidth ? menuWidth : undefined;

            setPosition(prev => {
               if (prev && prev.top === top && prev.left === left && prev.maxHeight === maxHeight && prev.width === width) {
                   return prev;
               }
               return { top, left, maxHeight, width };
            });
            
            setEffectiveTransformOrigin(prev => {
                if (prev.vertical === currentTransformOrigin.vertical && prev.horizontal === currentTransformOrigin.horizontal) {
                    return prev;
                }
                return currentTransformOrigin;
            });
          };

           updatePosition();
          const id = requestAnimationFrame(() => {
            updatePosition();
            // Flushed now, so the menu shows in the frame this second pass placed it for.
            if (instant) flushSync(() => setSettled(true));
          });
          return () => cancelAnimationFrame(id);
        }
    }, [open, anchorEl, anchorOriginKey, transformOriginKey, isVisible, menuStack.length, children, anchorInteractive, holdTopWhileOpen, maxVisibleItems, rowInset, instant]);

    useEffect(() => {
      if (disableKeyboardNav) return;

      const handleKeyDown = (event: KeyboardEvent) => {
        // Every key path skips text an input method is still composing (Enter confirming a Japanese candidate must
        // not pick the highlighted row).
        if (isComposing(event)) return;
        if (event.key === 'Escape') {
          // A floating menu is an SDK layer: the stack gives Escape to the topmost layer only and marks it handled,
          // so a dialog under it (`overlays/Dialog`) stays open and a submenu closes before its menu. The inline
          // variant is no layer: it hears only an Escape pressed inside it that nobody handled (review XF-08).
          if (!isDropdown && !event.defaultPrevented && event.target instanceof Node && menuRef.current?.contains(event.target)) onClose?.();
          return;
        }

        // The search field is `MenuSearchField`'s input, never another field the caller put in the menu (review M3).
        const searchInput = menuRef.current?.querySelector<HTMLElement>('[data-menu-search] input');
        // Use event.target as the source of truth for whether the search input
        // initiated this keystroke. document.activeElement may have already
        // changed by the time a later handler reads it.
        const isSearchFocused = !!searchInput && event.target === searchInput;

        // For non-dropdown (inline) menus, only react when the keystroke
        // originated inside the menu to avoid hijacking page-level keys.
        if (!isDropdown && menuRef.current && !menuRef.current.contains(event.target as Node)) {
          return;
        }

        if (isSearchFocused && searchable) {
          const focusableItems = getMenuItems();
          const matchedCount = focusableItems.length;

          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            event.stopPropagation();

            if (matchedCount === 0) return;

            setHighlightedIndex(prev => {
              let next: number;
              if (event.key === 'ArrowDown') {
                next = (prev + 1) % matchedCount;
              } else {
                next = prev <= 0 ? matchedCount - 1 : prev - 1;
              }
              return next;
            });
            return;
          }

          if (event.key === 'Enter' || event.key === 'Tab' || event.key === 'ArrowRight') {
            // For ArrowRight, only treat as a selection key when the caret is
            // at the end of the query text — otherwise let the user move the
            // caret within the search input.
            if (event.key === 'ArrowRight' && searchInput) {
              const inputEl = searchInput as HTMLInputElement;
              const atEnd = inputEl.selectionStart === inputEl.value.length
                && inputEl.selectionEnd === inputEl.value.length;
              if (!atEnd) return;
            }

            let targetIndex = highlightedIndex;
            if (targetIndex === -1 && matchedCount > 0 && searchQuery) {
              targetIndex = 0; // Fallback to first item
            }
            // Tab picks only a row the person highlighted, and Shift+Tab picks nothing: leaving the field with words typed
            // never runs the first match (review XH-12; Enter keeps the first-match fallback).
            if (event.key === 'Tab') targetIndex = event.shiftKey ? -1 : highlightedIndex;

            // Tab leaves the menu from the field as from a row: it closes, and focus goes back to the trigger first so
            // the browser's Tab moves on from there, never to the page (a highlighted row is picked on the way out).
            const leaving = isDropdown && event.key === 'Tab' && !hasModifier(event);
            const target = targetIndex >= 0 && targetIndex < matchedCount ? focusableItems[targetIndex] : undefined;
            const opensSubMenu = !!target && (target.getAttribute('data-submenu-back') === 'true'
              || target.getAttribute('data-submenu-popout') === 'true'
              || target.getAttribute('data-has-subitems') === 'true');
            if (leaving && !opensSubMenu) {
              target?.click();
              focusReturn.restore({ within: menuRef.current });
              onClose?.();
              return;
            }
            if (targetIndex >= 0 && targetIndex < matchedCount) {
              event.preventDefault();
              event.stopPropagation();

              if (target) {
                // ArrowRight on a popout sub-menu item should hover-trigger it
                // (popout menus open on mouseenter, not click). For all other
                // cases (inline expand, back-style sub-menu, regular click),
                // dispatching a click matches the existing onClick behavior.
                if (event.key === 'ArrowRight' && target.getAttribute('data-submenu-popout') === 'true') {
                  target.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
                } else {
                  target.click();
                  // Only auto-close on Enter/Tab and only if the click did not
                  // open an inline expansion or sub-menu (which leaves the menu
                  // visually open). For ArrowRight we never close.
                  if (event.key !== 'ArrowRight' && !opensSubMenu) onClose?.();
                }
              }
            }
            return;
          }
        }

        const menuEl = menuRef.current;
        if (!menuEl) return;
        const target = event.target instanceof Node ? event.target : null;
        const isArrow = event.key === 'ArrowDown' || event.key === 'ArrowUp';
        // Tab in a submenu of this menu (a popout, portaled elsewhere) closes the whole chain: this menu hands focus
        // back to its trigger first, so the browser's Tab moves on from there (APG menu).
        if (isDropdown && event.key === 'Tab' && !hasModifier(event) && target && !menuEl.contains(target) && inSubmenuOf(menuEl, target)) {
          focusReturn.restore();
          onClose?.();
          return;
        }
        if (target && menuEl.contains(target)) {
          // Tab on a row leaves a floating menu: it closes, and focus goes back to the trigger first so the browser's Tab
          // moves on from there (APG menu button). The search field and the fields of a form in the menu keep Tab, so a
          // form's Tab order holds and nothing typed is lost (review M3).
          if (isDropdown && event.key === 'Tab' && !hasModifier(event) && !isSearchFocused && roving.rowOf(target)) {
            focusReturn.restore({ within: menuEl });
            onClose?.();
            return;
          }
          // Arrows, Home, End and typeahead on a row: the roving group (one Tab stop, wraps, skips disabled rows).
          const move = roving.keydown(event);
          if (move) {
            if (move.reason === 'list-navigation') event.stopPropagation();
            return;
          }
          // A control inside the menu that is not a row (a back link, a control beside the rows) steps to the row
          // after or before it; a field or a slider keeps its arrows.
          if (isArrow && !hasModifier(event) && target instanceof Element && !target.closest(KEEPS_ARROWS) && !roving.rowOf(target)) {
            const rows = roving.rows();
            if (!rows.length) return;
            event.preventDefault();
            event.stopPropagation();
            const after = rows.findIndex((row) => (target.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
            const next = event.key === 'ArrowDown'
              ? rows[after === -1 ? 0 : after]
              : rows[(after === -1 ? rows.length : after) - 1] ?? rows[rows.length - 1];
            next?.focus({ preventScroll: true });
            next?.scrollIntoView?.({ block: 'nearest' });
          }
          return;
        }
        // Tab from the trigger of an open menu that took no focus (every row disabled, a hover menu): the menu closes
        // and the browser's Tab moves on (APG menu button, review m5).
        if (isDropdown && open && event.key === 'Tab' && !hasModifier(event) && target && triggerRef.current?.contains(target) && openLayers().at(-1)?.el === menuEl) {
          onClose?.();
          return;
        }
        // Focus outside an open floating menu (a hover menu that took no focus, focus left on the trigger): ArrowDown
        // goes to the first row and ArrowUp to the last, as it always did, when this menu is the topmost layer.
        if (isDropdown && open && isArrow && !hasModifier(event) && !event.defaultPrevented && openLayers().at(-1)?.el === menuEl) {
          if (!roving.rows().length) return;
          event.preventDefault();
          event.stopPropagation();
          roving.focusEdge(event.key === 'ArrowDown' ? 'first' : 'last');
        }
      };
      if (open || !isDropdown) {
        // Use capture so we run before component-level handlers: a key the
        // menu takes (Enter on a row, an arrow, Escape) never reaches the search
        // field's own Enter (`MenuSearchField`'s `onSearch`).
        document.addEventListener('keydown', handleKeyDown, true);
      }
      return () => {
        document.removeEventListener('keydown', handleKeyDown, true);
      };
    }, [open, isDropdown, onClose, disableKeyboardNav, searchable, searchQuery, highlightedIndex, roving, focusReturn]);

    // Auto-focus once per opening (and per pushed sub-menu), not on every
    // reposition: a menu whose anchor moves while it is open (the ADK rail's
    // width slider moves the rail it hangs off) took focus back from the row
    // being used after every change.
    const autoFocused = useRef(false);
    useEffect(() => {
      autoFocused.current = false;
    }, [open, menuStack.length]);
    // Focuses where an opening starts: the search field, a form's first field, the selected or first row. Returns
    // whether anything took focus; an opening with nothing to focus yet tries again when rows arrive (review m3).
    const autoFocus = (): boolean => {
        const surface = menuRef.current;
        if (!surface) return false;
        if (searchable) {
            const searchInput = surface.querySelector<HTMLElement>('[data-menu-search] input');
            if (searchInput) {
                searchInput.focus();
                return true;
            }
        }
        // Prefer the CURRENTLY SELECTED row over the first one. In a
        // select-style menu the first row would otherwise take the focus
        // highlight while a different row carries the selected background,
        // making two rows look chosen at once. Focusing the current value also
        // means keyboard navigation starts from where the user actually is.
        // The roving group knows the rows (a plain `focus()`, so a selected row far down scrolls into view). A field
        // that comes before the first row (a form in the menu) takes focus first, and a menu without rows falls back to
        // its first control (review M3).
        roving.sync();
        const firstRow = roving.rows().find((el) => canFocus(el)) ?? null;
        const firstField = [...surface.querySelectorAll<HTMLElement>('input:not([disabled]), textarea:not([disabled]), select:not([disabled])')]
          .find((el) => canFocus(el) && !roving.rowOf(el));
        if (firstField && (!firstRow || (firstField.compareDocumentPosition(firstRow) & Node.DOCUMENT_POSITION_FOLLOWING))) {
          firstField.focus();
          return true;
        }
        if (roving.focusEdge('preferred', { scroll: true })) return true;
        const selectedItem = surface.querySelector<HTMLElement>(
          'button[data-selected="true"]:not([disabled])',
        );
        const firstItem = surface.querySelector<HTMLElement>('button:not([disabled]), input:not([disabled])');
        const item = selectedItem ?? firstItem;
        if (!item) return false;
        item.focus();
        return true;
    };
    const autoFocusRef = useRef(autoFocus);
    useLayoutEffect(() => {
      autoFocusRef.current = autoFocus;
    });
    useEffect(() => {
      if (open && position && menuRef.current && !disableAutoFocus && !autoFocused.current) {
        if (autoFocusRef.current()) autoFocused.current = true;
      }
    }, [open, position, disableAutoFocus, searchable, roving]);
    // Rows rendered after an opening that found nothing to focus: focus goes to them, unless the person has moved it
    // elsewhere meanwhile (focus is no longer on the trigger, the page, or in this menu).
    const autoFocusState = useRef({ open: false, disabled: false, placed: false });
    useLayoutEffect(() => {
      autoFocusState.current = { open: !!open, disabled: disableAutoFocus, placed: !!position };
    });
    useLayoutEffect(() => {
      onRowsChange.current = () => {
        const state = autoFocusState.current;
        if (!state.open || state.disabled || !state.placed || autoFocused.current) return;
        const surface = menuRef.current;
        const doc = surface?.ownerDocument;
        const active = doc?.activeElement ?? null;
        const unmoved = !active || active === doc?.body || active === triggerRef.current || !!surface?.contains(active);
        if (!unmoved) return;
        if (autoFocusRef.current()) autoFocused.current = true;
      };
    }, []);

    const filteredChildren = useMemo(() => {
        if (!searchable || !searchQuery) return currentChildren;

        const lowerQuery = searchQuery.toLowerCase();
        let hasMatch = false;

        // Pass 1: Filter nodes (recursive)
        const filterNodes = (nodes: React.ReactNode[], forceMatch: boolean = false): React.ReactNode[] => {
            const results: React.ReactNode[] = [];
            for (const node of nodes) {
                if (!React.isValidElement(node)) {
                    if (forceMatch) results.push(node);
                    continue;
                }
                
                const anyProps = node.props as any;
                const typeName = (node.type as any).displayName || (node.type as any).name || '';

                if (typeName === 'MenuDivider') {
                    continue;
                }

                if (typeName === 'MenuListItem' || typeName === 'MenuItem') {
                    const isItemForced = forceMatch;
                    
                    const searchLabel = anyProps.searchLabel || (typeof anyProps.headline === 'string' ? anyProps.headline : '');
                    const headlineMatches = searchLabel.toLowerCase().includes(lowerQuery);
                    const supportingMatches = typeof anyProps.supportingText === 'string' && anyProps.supportingText.toLowerCase().includes(lowerQuery);

                    let subItemsMatch = false;
                    let filteredSubItems: React.ReactNode = null;

                    if (anyProps.subItems) {
                        const forceSubMatch = isItemForced || headlineMatches || supportingMatches;
                        const processedSubItems = filterNodes(React.Children.toArray(anyProps.subItems), forceSubMatch);
                        
                        if (processedSubItems.length > 0) {
                            subItemsMatch = true;
                            filteredSubItems = processedSubItems;
                        }
                    }

                    const isMatch = isItemForced || headlineMatches || supportingMatches || subItemsMatch;

                    if (isMatch) {
                        hasMatch = true;
                        results.push(React.cloneElement(node as React.ReactElement, {
                            ...anyProps,
                            subItems: subItemsMatch ? filteredSubItems : anyProps.subItems,
                            expanded: subItemsMatch || isItemForced ? true : anyProps.expanded,
                            defaultExpanded: subItemsMatch || isItemForced ? true : anyProps.defaultExpanded
                        }));
                    }
                    continue;
                }

                if (anyProps.children) {
                    const processedChildren = filterNodes(React.Children.toArray(anyProps.children), forceMatch);
                    if (processedChildren.length > 0) {
                        results.push(React.cloneElement(node as React.ReactElement, {
                            ...anyProps,
                            children: processedChildren
                        }));
                    }
                } else if (forceMatch) {
                    results.push(node);
                }
            }
            return results;
        };

        const nodesToFilter = searchItems.length > 0 ? searchItems : React.Children.toArray(currentChildren);
        const filtered = filterNodes(nodesToFilter);

        if (!hasMatch) return <MenuSearchEmpty />;

        return filtered;
    }, [currentChildren, searchable, searchQuery, searchItems]);
    const searchEmpty = React.isValidElement(filteredChildren) && filteredChildren.type === MenuSearchEmpty;

    // Stable, so the surface binds its layer once per mount rather than on every render.
    const setCombinedRef = useCallback((node: HTMLDivElement | null) => {
        if (!node) {
            menuRef.current = null;
            detachForwarded();
            return;
        }
        menuRef.current = node;
        attachForwarded(node);
        return () => {
            if (menuRef.current === node) menuRef.current = null;
            detachForwarded();
        };
    }, [attachForwarded, detachForwarded]);
    const surfaceRef = useMemo(() => composeRefs<HTMLDivElement>(setCombinedRef, layerRef), [setCombinedRef, layerRef]);

    // The roving group follows the rows after every render (a filtered search, a pushed page); its own observer
    // catches rows that re-render alone. A floating menu's rows share one Tab stop; an inline menu keeps its Tab order.
    useLayoutEffect(() => {
      manageTabStops.current = isDropdown && !disableKeyboardNav;
      searchOwnsFocus.current = isDropdown && searchShown;
      roving.setContainer(disableKeyboardNav ? null : scrollContainerRef.current);
      roving.sync();
    });

    const renderContent = () => (
        <MenuItemRoleContext.Provider value={isDropdown && surfaceRole === 'menu'}>
        <MenuLayoutContext.Provider value={{ isAnyItemTruncated, reportTruncation, syncTruncation, resetCounter }}>
            <MenuNavigationContext.Provider value={{ pushMenu, popMenu }}>
                {searchShown && (
                    // The search lightbox's field: bare on the menu's surface, its text on the
                    // rows' text edge (the container's 8px `px-2` plus the field's own 8px).
                    <MenuSearchField
                        query={searchQuery}
                        onQueryChange={setSearchQuery}
                        onSearch={onSearch}
                        placeholder={searchPlaceholder}
                        controls={itemsId}
                    />
                )}
                <MenuRows
                    id={itemsId}
                    menu={menuOnRows}
                    aria-label={menuOnRows ? (props['aria-label'] as string | undefined) : undefined}
                    aria-labelledby={menuOnRows ? (props['aria-labelledby'] as string | undefined) : undefined}
                    ref={(node) => {
                        scrollContainerRef.current = node;
                        if (scrollAffordance) setScrollNode(node);
                    }}
                    className={cn(
                        MENU_ROWS,
                        scrollAffordance && 'scroll-thin'
                    )}
                    style={scrollAffordance ? maskStyle : undefined}
                >
                    {searchEmpty ? null : filteredChildren}
                </MenuRows>
                {/* "No results" is a status, not a menu item: it stands after the rows' element, outside the menu. */}
                {searchEmpty && filteredChildren}
            </MenuNavigationContext.Provider>
        </MenuLayoutContext.Provider>
        </MenuItemRoleContext.Provider>
    );

    if (!isDropdown) {
      // Embedded variant: Used within other content areas instead of being a floating menu.
      // The soft 0 0 20px `--sys-color-elevation-1` glow is the default menu
      // appearance (matching the dropdown variant) — a token, so it deepens in
      // dark mode. Pass `!shadow-none` to opt out for a flat, in-flow menu.
      return (
        <motion.div
          transition={{ duration: 0 }}
          ref={setCombinedRef}
          className={cn(
            'py-2 shadow-[0_0_20px_0_var(--sys-color-elevation-1)] overflow-hidden flex flex-col',
            fullWidth ? '' : 'px-2 rounded-medium',
            className
          )}
          style={{
            backgroundColor: 'var(--sys-color-surface-bright)',
            ...style
          }}
          {...props}
        >
          {renderContent()}
        </motion.div>
      );
    }

    if (!isVisible) return null;

    // The surface is portaled to the body, away from a `dir` on an app container: it takes its anchor's direction, so
    // its rows lay out and read their arrow keys (a popout's open and close keys) in the trigger's direction (review m1).
    const surfaceDir = anchorEl instanceof HTMLElement && isRTL(anchorEl) ? 'rtl' : undefined;

    return ReactDOM.createPortal(
      <>
        {/* The backdrop leaves as soon as the menu closes, so clicks reach the page during the exit. */}
        {open && !hideBackdrop && (() => {
          const backdropZ = (props.zIndex || 40000) - 1;
          const closeOnClick = (e: React.MouseEvent) => {
            e.stopPropagation();
            onClose?.();
          };
          // Interactive anchor: render the backdrop as four panels around the
          // anchor's rect (with a small pad), leaving a live "hole" over the
          // anchor so it keeps its hover state and can toggle the menu closed.
          // Everything else still dismisses the menu on click.
          if (anchorInteractive && anchorBox) {
            const PAD = 4;
            const holeTop = anchorBox.top - PAD;
            const holeLeft = anchorBox.left - PAD;
            const holeBottom = anchorBox.top + anchorBox.height + PAD;
            const holeRight = anchorBox.left + anchorBox.width + PAD;
            const panels: { side: 'top' | 'bottom' | 'left' | 'right'; style: React.CSSProperties }[] = [
              { side: 'top', style: { top: 0, left: 0, right: 0, height: Math.max(0, holeTop) } },
              { side: 'bottom', style: { top: holeBottom, left: 0, right: 0, bottom: 0 } },
              { side: 'left', style: { top: holeTop, left: 0, width: Math.max(0, holeLeft), height: holeBottom - holeTop } },
              { side: 'right', style: { top: holeTop, left: holeRight, right: 0, height: holeBottom - holeTop } },
            ];
            return panels.map((panel) => (
              <div
                key={panel.side}
                {...{ [BACKDROP_ATTR]: surfaceId }}
                className="fixed"
                style={{ ...panel.style, zIndex: backdropZ }}
                onClick={closeOnClick}
              />
            ));
          }
          return (
            <div
              {...{ [BACKDROP_ATTR]: surfaceId }}
              className="fixed inset-0"
              style={{ zIndex: backdropZ }}
              onClick={closeOnClick}
            />
          );
        })()}
        <AnimatePresence
          onExitComplete={() => {
            presence.done();
            resetAfterClose();
          }}
        >
        {open && (
        <MenuSurface
          key="menu"
          {...menuMotion}
          ref={surfaceRef}
          id={surfaceId}
          dir={surfaceDir}
          onClick={(e) => {
            e.stopPropagation();
            props.onClick?.(e);
          }}
          style={{
            top: position?.top ?? 0,
            left: position?.left ?? 0,
            width: position?.width ? `${position.width}px` : undefined,
            maxHeight: position?.maxHeight ? `${position.maxHeight}px` : undefined,
            visibility: shown ? 'visible' : 'hidden',
            zIndex: props.zIndex || 40000,
            pointerEvents: (open && !isClosing && shown) ? 'auto' : 'none',
            backgroundColor: 'var(--sys-color-surface-bright)',
            ...style
          }}
          className={cn(
            MENU_FLOAT_BASE,
            fullWidth ? '' : 'px-2 rounded-medium',
            'min-w-[112px]',
            // No CSS transitions: position changes land at once; opacity and scale are `menuMotion`'s.
            'transition-none duration-0',
            originClasses[transformOriginClassNameKey],
            className
          )}
          {...props}
          // The surface is the menu, unless the caller made it a dialog, or a search field stands above the rows (the
          // rows' element is then the menu and takes the name).
          role={menuOnRows ? undefined : surfaceRole}
          aria-orientation={menuOnRows || surfaceRole !== 'menu' ? undefined : 'vertical'}
          aria-label={menuOnRows ? undefined : props['aria-label']}
          aria-labelledby={menuOnRows ? undefined : props['aria-labelledby']}
          onPointerDownCapture={(e) => {
            usedWhileOpen.current = true;
            closedByKey.current = false;
            props.onPointerDownCapture?.(e);
          }}
          onClickCapture={(e) => {
            // A click with no pointer (a screen reader's activation, Voice Control, Switch Control) or from a key returns
            // focus as a key does; a pointer click leaves it where the pointer put it (review XF-08).
            const source = sourceOf(e);
            closedByKey.current = source === 'keyboard' || source === 'virtual';
            props.onClickCapture?.(e);
          }}
          onKeyDownCapture={(e) => {
            usedWhileOpen.current = true;
            // A key in this menu (or in a popout of it: React events bubble through the portal) since the last press in it:
            // a close that follows (Enter or Space on a row, ArrowLeft out of a popout) is the keyboard's.
            if (!isComposing(e.nativeEvent)) closedByKey.current = true;
            props.onKeyDownCapture?.(e);
          }}
        >
          {renderContent()}
        </MenuSurface>
        )}
        </AnimatePresence>
      </>,
      document.body
    );
  }
);

Menu.displayName = 'Menu';
