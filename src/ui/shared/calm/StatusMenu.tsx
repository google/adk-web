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
 * A status card's hover menu (Fleet overview's Security incidents card: a hover menu listing
 * the incidents, each linking to its agent in the table). The card is no button; what stands behind its figure is a
 * list of rows in the UI kit menu (`menu/Menu`, rows `MenuItem` with a second line, Body S), 6px under the title and
 * figure line, so the rows' text starts on the figure's edge, anchored next to
 * the hovered element. The figure is the menu's button for the keyboard, touch and
 * assistive tech.
 *
 * It opens as the Agent Overview's next-best-actions menu does (`useAccHoverMenu`, the page's hover rules in
 * `accHover.ts`): the pointer's arrival anywhere on the title and figure line opens it at once (what the person points at;
 * the figure alone can be one digit wide), with no entrance (`Menu instant`), gliding in from a neighbouring card's hover
 * card; it stays while the pointer is on that line or the menu and fades 100ms after it leaves both. A press on the figure
 * holds it open (touch reaches it this way) until a press outside, Escape, Tab or a pick; a scroll or a resize takes it down
 * at once. Enter, Space or the arrow keys open it with focus on the first row. A pick closes it and runs the row's action.
 * The card keeps the default cursor and no state layer: the rows are the targets, not the card.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Menu } from '../../menu/Menu.tsx';
import { MenuItem } from '../../menu/MenuItem.tsx';
import { cn } from '../../../lib/utils.ts';
import { useHoverMenu } from './hoverCard.tsx';
import { ACC_FOCUS_RING } from '../hoverInk.ts';

/** At most this many rows show before the menu scrolls (the Enterprise fleet's 12 incidents), the half row saying more. */
const MAX_ROWS = 7.5;

/** One row: what it is, a muted second line, and what a pick does. */
export interface StatusMenuItem {
  id: string;
  title: string;
  detail: string;
  /** The row's accessible name when it says more than its words (where a pick goes). */
  label?: string;
  onSelect: () => void;
}

/** A list behind a status card's figure, in a hover menu that takes the hover card's place. */
export interface StatusMenu {
  /** The menu's accessible name: the card's title. */
  label: string;
  /** The figure's accessible name as the menu's button: "Security incidents: 5. Show each incident". */
  trigger: string;
  items: readonly StatusMenuItem[];
}

/** The figure as a menu button, and its menu, hung under `card`. */
export const StatusMenuFigure: React.FC<{
  id: string;
  value: string;
  menu: StatusMenu;
  /** What the pointer rests on to open it, and what it hangs under unless `anchor` says: a Key metrics title and figure line. */
  card: HTMLElement | null;
  /** Where the menu hangs, when not under `card`: a zero-size anchor 16px left of a Key metrics figure. */
  anchor?: HTMLElement | null;
  /** The anchor edge the menu lines up with: its left (default) or, near the window's right edge, its right. */
  align?: 'left' | 'right';
  className: string;
}> = ({ id, value, menu, card, anchor, align = 'left', className }) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const hoverMenu = useHoverMenu(card);
  const { open, byKey, enter, leave } = hoverMenu;

  // The pointer on the card opens it, and the card holds it while the pointer crosses to the menu. A move straight between
  // the card and the menu keeps it open whichever way it goes: React's enter on the portalled menu fires before the card's
  // own pointerleave, so each side checks where the pointer went.
  useEffect(() => {
    if (!card) return;
    const onEnter = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') enter(card);
    };
    const onLeave = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || (e.relatedTarget instanceof Node && menuRef.current?.contains(e.relatedTarget))) return;
      leave();
    };
    card.addEventListener('pointerenter', onEnter);
    card.addEventListener('pointerleave', onLeave);
    return () => {
      card.removeEventListener('pointerenter', onEnter);
      card.removeEventListener('pointerleave', onLeave);
    };
  }, [card, enter, leave]);

  const pick = (item: StatusMenuItem) => {
    hoverMenu.close();
    item.onSelect();
  };
  const menuId = `${id}-menu`;
  return (
    <>
      <button
        ref={setTrigger}
        type="button"
        aria-label={menu.trigger}
        aria-haspopup="menu"
        aria-expanded={!!open}
        aria-controls={open ? menuId : undefined}
        data-acc-status-figure=""
        className={cn(
          className,
          `self-start cursor-default rounded-extra-small text-left ${ACC_FOCUS_RING}`,
        )}
        // A press closes a held menu and holds one the pointer opened; a key (a click with no detail) opens it, focus inside.
        onClick={(e) => hoverMenu.press(e.detail === 0)}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          e.preventDefault();
          hoverMenu.press(true);
        }}
      >
        {value}
      </button>
      <Menu
        ref={menuRef}
        id={menuId}
        aria-label={menu.label}
        data-acc-status-menu=""
        anchorEl={anchor ?? card}
        open={!!open}
        onClose={() => hoverMenu.close(menuRef.current?.contains(document.activeElement) ? trigger : null)}
        instant
        onPlaced={hoverMenu.onPlaced}
        hideBackdrop
        disableAutoFocus={!byKey}
        scrollAffordance
        maxVisibleItems={MAX_ROWS}
        anchorOrigin={{ vertical: 'bottom', horizontal: align }}
        transformOrigin={{ vertical: 'top', horizontal: align }}
        className="w-max min-w-[240px] max-w-[320px] select-none"
        onPointerEnter={hoverMenu.hold}
        onPointerLeave={(e) => {
          if (e.pointerType === 'touch' || (e.relatedTarget instanceof Node && card?.contains(e.relatedTarget))) return;
          leave();
        }}
        onKeyDown={(e) => {
          // Tab leaves the menu from its button, as a menu button does: focus goes on from the figure.
          if (e.key === 'Tab') hoverMenu.close(trigger);
        }}
      >
        {menu.items.map((item) => (
          <MenuItem
            key={item.id}
            id={item.id}
            // `MenuItem` keeps `id` for its own bookkeeping; the row's button carries it as a data attribute.
            data-acc-status-menu-item={item.id}
            role="menuitem"
            headline={item.title}
            supportingText={item.detail}
            supportingTextMaxLines="none"
            aria-label={item.label}
            onClick={() => pick(item)}
          />
        ))}
      </Menu>
    </>
  );
};
