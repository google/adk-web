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

import React, { useState } from 'react';
import { Icon } from '../../styles/Icons.tsx';
import { Menu } from '../menu/Menu.tsx';
import { MenuItem } from '../menu/MenuItem.tsx';
import { withFocusRestore } from '../../sdk/core/kernel/inputSource.ts';
import { MenuDivider } from '../menu/MenuDivider.tsx';
import { HeaderIconButton } from './HeaderIconButton.tsx';
import { GearChoice, GearPopoutRow } from './gear/GearParts.tsx';
import { TOOLTIP_MORE } from '../../copy.ts';

/** A row that runs an action and closes the menu. */
interface MenuActionItem {
  type?: 'action';
  /** Unique id for the row (MenuItem keeps `id` internal, so it lands in the DOM as `data-acc-menu-item`). */
  id: string;
  label: string;
  /** Optional leading symbol ligature. */
  icon?: string;
  disabled?: boolean;
  /** A second line, such as why the row is off ("adk web keeps its runs"). */
  supportingText?: string;
  /**
   * A row whose content is still loading: the kit row's bones in place of its glyph and words (`MenuItem loading`), inert,
   * never words such as "Loading".
   */
  loading?: boolean;
  /** Gets the row's click, so a host can tell a keyboard pick (`detail` 0) from a pointer's. */
  onSelect: (event: React.MouseEvent<HTMLElement>) => void;
}

/**
 * One choice of a pick-one set (`role="menuitemradio"`): the checked one shows the UI kit menu's check at the row's
 * end. A pick runs `onSelect` and closes the menu, as an action does; the menu still opens on its first row.
 */
interface MenuRadioItem {
  type: 'radio';
  id: string;
  label: string;
  icon?: string;
  disabled?: boolean;
  checked: boolean;
  onSelect: (event: React.MouseEvent<HTMLElement>) => void;
}

/**
 * A row that flips on or off (`role="menuitemcheckbox"`, the check at its end). Clicking anywhere on
 * the row flips it; the menu stays open so the new state is visible.
 */
interface MenuToggleItem {
  type: 'toggle';
  id: string;
  label: string;
  icon?: string;
  disabled?: boolean;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}

interface MenuDividerItem {
  type: 'divider';
  id: string;
}

/**
 * A quiet label over a group of rows, drawn as the UI kit menu's group label (`MenuItem variant="header"`: Body S
 * muted on the rows' text edge). It does nothing and takes no focus.
 */
interface MenuHeaderItem {
  type: 'header';
  id: string;
  label: string;
}

/**
 * A row with a trailing chevron that pops its own menu out to the side on
 * hover (Export → its formats). Picking a child row closes both menus.
 *
 * With a `value` or pick-one children (`radio`), it is a choice row as the Settings menu's Theme row draws it
 * (`GearPopoutRow`): the current pick muted before the chevron, and the choices beside the menu with a check on the
 * picked one (a view tab's Environment).
 */
interface MenuSubmenuItem {
  type: 'submenu';
  id: string;
  label: string;
  icon?: string;
  disabled?: boolean;
  /** The current pick, muted before the chevron; none by default. */
  value?: string;
  items: (MenuActionItem | MenuRadioItem)[];
}

export type MoreMenuItem =
  | MenuActionItem
  | MenuRadioItem
  | MenuToggleItem
  | MenuSubmenuItem
  | MenuDividerItem
  | MenuHeaderItem;

interface AccMoreMenuProps {
  /** Id prefix; the trigger gets `${idPrefix}-more`, the menu `${idPrefix}-more-menu`. */
  idPrefix: string;
  items: readonly MoreMenuItem[];
  /** The trigger's glyph; `more_vert` by default. A menu of options for one section takes its own (`tune`). */
  icon?: string;
  /**
   * The trigger's accessible name when several Mores share a page, one per row ("More for Datadog"); its tooltip stays
   * "More". Unset, the name is "More".
   */
  label?: string;
  /** Kept for callers that pass it; a More's tooltip is always "More", and a menu with its own `icon` shows its `label`. */
  tooltip?: string;
  /**
   * Which edge of the trigger the menu lines up with as it opens under it: `end` (default, a header's More at the end of
   * its run) or `start` (a More that follows a label at the start of a row, such as a view tab's, so the menu opens into
   * the column, not out of it).
   */
  align?: 'start' | 'end';
  /**
   * The trigger's look. `action` (default): the 36px `HeaderIconButton`. `inline`: a More that follows a label as one
   * unit with it (a view tab's, `SubTabs trailingAt="label"`): no circle or fill of its own, since its host lights the
   * pair; the glyph's ink sits at the button's center, 20px wide, with its hit area reaching 36px from its start; muted
   * ink at rest, full ink on hover, keyboard focus and while open; the keyboard ring follows its 20px by 36px shape.
   * Both looks are `HeaderIconButton`'s (`look`).
   */
  look?: 'action' | 'inline';
  /** The element the menu opens under, when it is not the trigger (a view tab's menu opens under its tab). */
  anchor?: () => HTMLElement | null;
}

/**
 * The overflow (`more_vert`, as in the Gemini Enterprise header) trigger and its UI kit `Menu`: a page header's More,
 * or a row's (Needs attention's table). Every row carries its menu role (`menuitem`,
 * `menuitemradio`, `menuitemcheckbox`), since `MenuItem` draws a plain button.
 */
export const MoreMenu: React.FC<AccMoreMenuProps> = ({
  idPrefix,
  items,
  icon = 'more_vert',
  label,
  align = 'end',
  look = 'action',
  anchor,
}) => {
  // The menu places by physical side: `start` is the left, or the right in right-to-left text; `end` keeps the right.
  const rtl = typeof document !== 'undefined' && document.documentElement.dir === 'rtl';
  const edge = align === 'start' && !rtl ? 'left' : 'right';
  const [anchorEl, setAnchorEl] = useState<HTMLSpanElement | null>(null);
  const [open, setOpen] = useState(false);
  const triggerId = `${idPrefix}-more`;
  const menuId = `${idPrefix}-more-menu`;
  // Closing hands focus back to More (a pick, Escape, a press outside), so the keyboard goes on from it; a row that opens
  // a dialog (About) gives the dialog focus from there.
  const close = () => {
    setOpen(false);
    withFocusRestore(() => document.getElementById(triggerId)?.focus({ preventScroll: true }));
  };

  return (
    <>
      <span ref={setAnchorEl} className="inline-flex">
        {/* One owner for both looks (`HeaderIconButton look`): its tooltip, pressed state and touch reach (code review M2). */}
        <HeaderIconButton
          id={triggerId}
          icon={icon}
          look={look}
          label={label ?? TOOLTIP_MORE}
          tooltip={icon === 'more_vert' ? TOOLTIP_MORE : (label ?? TOOLTIP_MORE)}
          pressed={open}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          onClick={() => setOpen((v) => !v)}
        />
      </span>
      <Menu
        id={menuId}
        aria-labelledby={triggerId}
        anchorEl={(open && anchor?.()) || anchorEl}
        open={open}
        onClose={close}
        anchorInteractive
        anchorOrigin={{ vertical: 'bottom', horizontal: edge }}
        transformOrigin={{ vertical: 'top', horizontal: edge }}
        className="min-w-[240px]"
      >
        {items.map((item) => {
          if (item.type === 'divider') return <MenuDivider key={item.id} />;
          if (item.type === 'header') {
            return (
              <div key={item.id} role="presentation" data-acc-menu-item={item.id}>
                <MenuItem variant="header" id={`${menuId}-${item.id}`} headline={item.label} />
              </div>
            );
          }
          const leading = item.icon ? <Icon>{item.icon}</Icon> : undefined;
          if (item.type === 'submenu' && (item.value !== undefined || item.items.some((child) => child.type === 'radio'))) {
            return (
              <GearPopoutRow key={item.id} id={item.id} label={item.label} symbol={item.icon} value={item.value}>
                {item.items.map((child) =>
                  child.type === 'radio' ? (
                    // The Theme row's choice itself (`GearChoice`), so a change to that row reaches this list (code review
                    // L5). It carries the menu's hook and hands the host the pick's press (keyboard or pointer, `detail`),
                    // as every other row of this menu does; a disabled choice takes no pick.
                    <GearChoice
                      key={child.id}
                      id={child.id}
                      data-acc-menu-item={child.id}
                      label={child.label}
                      checked={child.checked}
                      disabled={child.disabled}
                      onPick={(e) => {
                        child.onSelect(e);
                        close();
                      }}
                    />
                  ) : (
                    <MenuItem
                      key={child.id}
                      id={child.id}
                      role="menuitem"
                      data-acc-menu-item={child.id}
                      headline={child.label}
                      leadingContent={child.icon ? <Icon>{child.icon}</Icon> : undefined}
                      disabled={child.disabled}
                      onClick={(e) => {
                        child.onSelect(e);
                        close();
                      }}
                    />
                  ),
                )}
              </GearPopoutRow>
            );
          }
          if (item.type === 'submenu') {
            return (
              <MenuItem
                key={item.id}
                id={item.id}
                role="menuitem"
                data-acc-menu-item={item.id}
                headline={item.label}
                leadingContent={leading}
                disabled={item.disabled}
                aria-haspopup="menu"
                subMenuType="popout"
                subMenuContent={item.items.map((child) => (
                  <MenuItem
                    key={child.id}
                    id={child.id}
                    role="menuitem"
                    data-acc-menu-item={child.id}
                    headline={child.label}
                    leadingContent={child.icon ? <Icon>{child.icon}</Icon> : undefined}
                    disabled={child.disabled}
                    onClick={(e) => {
                      child.onSelect(e);
                      close();
                    }}
                  />
                ))}
              />
            );
          }
          if (item.type === 'toggle') {
            return (
              <MenuItem
                key={item.id}
                id={item.id}
                data-acc-menu-item={item.id}
                headline={item.label}
                leadingContent={leading}
                disabled={item.disabled}
                role="menuitemcheckbox"
                aria-checked={item.checked}
                // A check at the row's end, not a nested Switch: a button in a button traps the arrow keys and warns in React.
                selectionType="single"
                selected={item.checked}
                hideSelectedBackground
                data-selected={undefined}
                onClick={() => item.onCheckedChange(!item.checked)}
              />
            );
          }
          if (item.type === 'radio') {
            return (
              <MenuItem
                key={item.id}
                id={item.id}
                data-acc-menu-item={item.id}
                headline={item.label}
                leadingContent={leading}
                disabled={item.disabled}
                role="menuitemradio"
                aria-checked={item.checked}
                selectionType="single"
                selected={item.checked}
                hideSelectedBackground
                // An overflow menu opens on its first row (the menu button pattern), so the checked choice doesn't mark
                // itself as the row the Menu focuses first; the props spread after MenuItem's own `data-selected`.
                data-selected={undefined}
                onClick={(e) => {
                  item.onSelect(e);
                  close();
                }}
              />
            );
          }
          return (
            <MenuItem
              key={item.id}
              id={item.id}
              role="menuitem"
              data-acc-menu-item={item.id}
              headline={item.label}
              supportingText={item.supportingText}
              leadingContent={leading}
              disabled={item.disabled}
              loading={item.loading}
              onClick={(e) => {
                item.onSelect(e);
                close();
              }}
            />
          );
        })}
      </Menu>
    </>
  );
};
