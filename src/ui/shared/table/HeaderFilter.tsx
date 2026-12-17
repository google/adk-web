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
 * A column's filter in its header, the one owner for every table: a column of the
 * shared table passes `filter` (`TableColumn.filter`) and the header wraps its label in `FilterHead`; the fleet tables'
 * `FleetHeaderFilter` is a thin adapter over `HeaderFilter`, so every header filter has one menu width, one row, one
 * hover card and one keyboard path.
 *
 * The header is the sort button (or plain label), then a 16px funnel, one measured unit (`data-acc-head`), so the funnel's
 * slot is there from the first measure and a filter never moves a column. The funnel follows the sortable header's
 * treatment ("Hover" rule 7): no state layer, ink is the cue. At rest it is transparent (beside the sorted column's
 * arrow it rests in muted ink, `accHeadIcons.ts`); the pointer on the header cell (`group/th`) or keyboard focus shows it
 * in full ink, the label's and the sort arrow's, and the pointer on it adds its tooltip
 * ("Filter by Status"). A press opens a UI kit menu under the header with checkable rows (the label, its muted count
 * at the end, the check in a fixed slot, an optional lead before the label); picks apply at once and the menu stays
 * open; Clear shows once something is picked; Escape hands focus back to the funnel.
 *
 * Applied, the funnel takes its filled form in full ink with
 * the count of picks in a pill after it, and it pins its cell's icons: the sort arrow rests shown beside it, in muted
 * ink. Its name says the picks. A rest on it (or keyboard focus) opens the hover card under the header on the column's
 * text edge: "<label> filter", then the picked labels in Body S. A press on the funnel closes the card and opens the
 * menu.
 *
 * A form filter (a number or a date range) holds fields, so its float is no menu: it is the SDK popover
 * (`popoverPreset`, a non-modal dialog named "<label> filter") in the menu's look and place (`MENU_FLOAT_BASE`, the kit
 * Menu's placement rules under the header). Focus moves to its first field; Tab walks its fields and, past the last,
 * closes it and moves on from the funnel; Shift+Tab before the first goes back to the funnel; Escape, a press outside
 * or focus leaving close it, Escape with focus back on the funnel.
 */
import React, { useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useIsPresent } from 'framer-motion';
import { createPortal } from 'react-dom';
import { cn } from '../../../lib/utils.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { Menu } from '../../menu/Menu.tsx';
import { MenuDivider } from '../../menu/MenuDivider.tsx';
import { MenuItem } from '../../menu/MenuItem.tsx';
import { MENU_FLOAT_BASE, MENU_FLOAT_INSET, useMenuMotion } from '../../menu/menuMotion.tsx';
import { usePopup } from '../../../sdk/react/usePopup.ts';
import { popoverPreset } from '../../../sdk/core/popups/presets.ts';
import type { PopupPreset } from '../../../sdk/core/popups/createPopup.ts';
import { menuPlacement, position } from '../../../sdk/core/positioning/position.ts';
import { Tooltip } from '../../tooltip/Tooltip.tsx';
import { ACC_HOVER_CARD, HoverBody, HoverFloat, HoverHeader, hoverUnder, useHover } from '../calm/hoverCard.tsx';
import { ACC_O24_HOME_F_CLEAR, accO28hFilterBy, accO28hFilterName, accO28hFilterTitle } from '../../../copy.ts';
import { ACC_HEAD_ICON_INK, ACC_HEAD_ICON_REVEAL, headPin } from './headIcons.ts';

export interface FilterOption {
  id: string;
  label: string;
  /** The rows it keeps, muted at the row's end. Omitted: no count. */
  count?: number;
  /** Drawn before the label in the filter menu (a status mark); omitted in the hover card body. */
  lead?: React.ReactNode;
}

/**
 * A filter set with fields instead of options (a number or a date range): the funnel
 * opens a float that holds `body`, and `picks` say in words what it keeps ("0.8 to 1"), for the funnel's count, its name
 * and its hover card. Empty `picks`: not applied.
 */
export interface HeaderFilterForm {
  picks: readonly string[];
  body: React.ReactNode;
  onClear: () => void;
}

/** Options under one label (Runtime, then Region): a label row in the menu and in the hover card, rows under it. */
export interface FilterGroup {
  id: string;
  /** Omitted: the group's rows stand with no label row. */
  label?: string;
  options: readonly FilterOption[];
}

export interface HeaderFilterSpec {
  /** The filter's own id (a test or probe hook); the funnel's DOM id comes from the table. */
  id: string;
  /** The column's name, for "Filter by <label>" and "<label> filter". */
  label: string;
  options: readonly FilterOption[];
  /** Options in labeled groups, in place of `options` (a divider between groups). */
  groups?: readonly FilterGroup[];
  picked: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
  /** Fields in place of the option rows (`options`, `picked` and `onChange` are then unused). */
  form?: HeaderFilterForm;
}

/** A form filter's spec: no options, the fields in `form`. */
export const formFilter = (id: string, label: string, form: HeaderFilterForm): HeaderFilterSpec => ({
  id,
  label,
  options: [],
  picked: new Set(),
  onChange: () => {},
  form,
});

/** `ACC_HOVER_CARD`'s side padding: the card stands this far out, so its text starts on the column's text edge. */
const CARD_INSET = 16;

/**
 * A form filter's float: the SDK popover, placed by the funnel's owner under the whole header (label and funnel, as the
 * kit Menu was), so the preset places nothing itself; framer-motion ends its exit (the menu's motion). A press outside
 * only closes it, as the kit Menu's backdrop did: the column header under the pointer does not sort.
 */
const FORM_FLOAT_PRESET: PopupPreset = { ...popoverPreset, name: 'header-filter-form', placement: null, consumeOutsidePress: true };

/** The float's surface in the kit Menu's frame; while it animates out it is inert and takes no pointer, as a menu's is. */
const FormSurface = React.forwardRef<HTMLDivElement, React.ComponentProps<typeof motion.div>>(({ style, ...props }, ref) => {
  const isPresent = useIsPresent();
  return (
    <motion.div
      ref={ref}
      {...props}
      inert={isPresent ? undefined : true}
      style={isPresent ? style : { ...style, pointerEvents: 'none' }}
    />
  );
});
FormSurface.displayName = 'FormSurface';

/**
 * The funnel's button, right after the sort slot, holding its face (`AccFilterFunnel`). No state layer: ink is the cue.
 * Its box is the label's line, as the sort button's is; its target, and the focus ring on it, cover the glyph and the
 * count and reach 4px above and below the line (25px). The fleet tables' filter shares it.
 */
export const ACC_FILTER_FUNNEL_BOX = cn(
  "relative inline-flex h-[1lh] max-sm:-my-0.5 max-sm:h-[max(1lh,24px)] shrink-0 items-center before:absolute before:inset-x-0 before:-inset-y-1 before:rounded-small before:content-['']",
  'transition-[color,opacity] duration-short3 ease-standard motion-reduce:transition-none',
  'focus:outline-none focus-visible:before:outline focus-visible:before:outline-2 focus-visible:before:outline-ui-on-surface',
);

/**
 * The count of picks: the UI kit's Label pill (on-surface-low, Body S in on-surface, full radius), one label line tall so
 * the header row keeps its height, a circle for one digit. It overlaps the glyph's 24px box by 4px, so 4px of space sit
 * between the filled funnel's ink and the pill.
 */
const COUNT_PILL = '-ms-1 h-[1lh] min-w-[1lh] items-center justify-center rounded-full bg-ui-on-surface-low px-1 body-small tabular-nums text-ui-on-surface';

/**
 * The applied funnel's fill: the font's filled form at 40% under the outlined glyph. A solid
 * 16px funnel read as a heavy black wedge beside the header's 330-weight arrow; the two-tone keeps the outline's stroke
 * and shows "filled" without the weight.
 */
export const ACC_FILTER_FUNNEL_FILL_OPACITY = 'opacity-40';

/**
 * A funnel's face: the 16px `filter_alt` in its 24px box, two-toned once the filter
 * applies, then the count of picks in a pill. An idle funnel holds the pill's slot while its table measures
 * (`ACC_TABLE_MEASURING`), so the column's floor has room for it and a filter never widens a column.
 */
export const FilterFunnel: React.FC<{ count: number }> = ({ count }) => (
  <>
    <span className="relative flex w-6 shrink-0 items-center justify-center">
      {count > 0 && (
        <span data-funnel-fill className={cn('absolute inset-0 flex items-center justify-center', ACC_FILTER_FUNNEL_FILL_OPACITY)}>
          <Icon size={16} filled aria-hidden>
            filter_alt
          </Icon>
        </span>
      )}
      <Icon size={16} aria-hidden className="relative">
        filter_alt
      </Icon>
    </span>
    <span
      aria-hidden
      data-filter-count={count > 0 ? count : undefined}
      className={cn(COUNT_PILL, count > 0 ? 'inline-flex' : 'invisible hidden [.acc-table-measuring_&]:inline-flex')}
    >
      {count > 0 ? count : 0}
    </span>
  </>
);

const domSafe = (s: string) => s.replace(/[^a-z0-9-]/gi, '-');

/** A row's trailing end: the count muted, then the check in a fixed slot, so counts line up whether a row is picked or not. */
const Trailing: React.FC<{ count?: number; on: boolean }> = ({ count, on }) => (
  <span className="flex items-center gap-2">
    {count !== undefined && <span className="body-small tabular-nums text-ui-on-surface-variant">{count.toLocaleString('en-US')}</span>}
    <span className="flex size-5 items-center justify-center text-ui-on-surface">
      {on && (
        <Icon size={20} aria-hidden>
          check
        </Icon>
      )}
    </span>
  </span>
);

/** A pick in the hover card: plain label text only (marks stay in the filter menu). */
const Pick: React.FC<{ option: FilterOption }> = ({ option: o }) => <span data-filter-pick={o.id}>{o.label}</span>;

/**
 * The applied filter's hover card, in the hover card's parts: the
 * header's title, then the body: the picks, one per line, plain text only. Its width follows its words, up to 320px.
 * Picks from labeled groups stand under their group's label in muted ink, one block per group.
 */
const FilterCard: React.FC<{ title: string; groups: readonly PickGroup[] }> = ({ title, groups }) => {
  const blocks = groups.some((g) => g.label);
  return (
    <div className={cn(ACC_HOVER_CARD, 'max-w-[320px]')} data-hovercard="filter">
      <HoverHeader title={title} titleProps={{ 'data-hovercard-title': '' }} />
      <HoverBody blocks={blocks}>
        {blocks
          ? groups.map((g) => (
              <div key={g.id} data-filter-group={g.id} className="flex flex-col gap-1">
                {g.label && <span className="text-ui-on-surface-variant">{g.label}</span>}
                {g.picks.map((o) => (
                  <Pick key={o.id} option={o} />
                ))}
              </div>
            ))
          : groups.flatMap((g) => g.picks).map((o) => <Pick key={o.id} option={o} />)}
      </HoverBody>
    </div>
  );
};

interface PickGroup {
  id: string;
  label?: string;
  picks: FilterOption[];
}

/** A filter's option groups: its `groups`, else its `options` as one group with no label. */
const groupsOf = (filter: HeaderFilterSpec): readonly FilterGroup[] => filter.groups ?? [{ id: filter.id, options: filter.options }];

/**
 * What a filter keeps, by group, in the menu's order. A pick no row offers reads as its id, so the card and the name
 * never hide a pick that still filters.
 */
function accFilterPicks(filter: HeaderFilterSpec): PickGroup[] {
  const groups = groupsOf(filter);
  const known = new Set(groups.flatMap((g) => g.options.map((o) => o.id)));
  const picked: PickGroup[] = groups
    .map((g) => ({ id: g.id, label: g.label, picks: g.options.filter((o) => filter.picked.has(o.id)) }))
    .filter((g) => g.picks.length > 0);
  const rest = [...filter.picked].filter((id) => !known.has(id)).map((id) => ({ id, label: id }));
  return rest.length ? [...picked, { id: `${filter.id}-other`, picks: rest }] : picked;
}

/**
 * One option in the menu: a `menuitemcheckbox` whose check is drawn in the trailing slot after the muted count (so no
 * multi-pick box), with its lead before the label. Its DOM id is `<funnel id>-<option id>`, a probe's and a test's hook.
 */
const OptionRow: React.FC<{ id: string; option: FilterOption; on: boolean; onToggle: (id: string) => void }> = ({ id, option: o, on, onToggle }) => (
  <MenuItem
    id={id}
    role="menuitemcheckbox"
    aria-checked={on}
    headline={o.label}
    {...(o.lead
      ? {
          // The lead on the column's text edge and the label 8px on (`!`: `cn` joins classes without merging, and the
          // slot's own `w-5` comes later in the sheet).
          disableLeadingContentStyling: true,
          leadingIconContainerClassName: '!w-auto',
          contentGapClassName: 'gap-2',
          leadingContent: o.lead,
        }
      : {})}
    trailingContent={<Trailing count={o.count} on={on} />}
    onClick={() => onToggle(o.id)}
  />
);

/**
 * A column's filter: the funnel, the hover card of what it keeps, and its menu. Its header cell is `group/th`. Use
 * `FilterHead` in a table header; `HeaderFilter` is for an adapter that brings its own measured head (`FleetHeaderFilter`).
 */
export const HeaderFilter: React.FC<{
  /** `<table id>-filter-<column key>`. */
  id: string;
  filter: HeaderFilterSpec;
  /** The header's label and funnel: the card and the menu hang under it, on the column's text edge. */
  anchor: HTMLElement | null;
}> = ({ id, filter, anchor }) => {
  const hover = useHover<true>();
  const [open, setOpen] = useState(false);
  // The focus a press leaves, or the Menu hands back as it closes from a key, opens no card: the pointer's rest already
  // does, and a card popping as a menu closes reads as a second menu.
  const pressed = useRef(false);
  const form = filter.form;
  const pickGroups: PickGroup[] = form ? [{ id: filter.id, picks: form.picks.map((label) => ({ id: label, label })) }] : accFilterPicks(filter);
  const picks = pickGroups.flatMap((g) => g.picks);
  const active = picks.length > 0;
  const menuId = `${id}-menu`;
  // A form's float is the SDK popover: it moves focus to the first field, keeps Tab in step with the funnel and closes
  // on Escape, a press outside or focus leaving (`FORM_FLOAT_PRESET`). The funnel's state stays here (`open`).
  const [floatEl, setFloatEl] = useState<HTMLDivElement | null>(null);
  const formFloat = usePopup(FORM_FLOAT_PRESET, {
    open: !!form && open,
    exit: 'external',
    onOpenChange: (next) => {
      // A close from inside (Escape, Tab past the last field) hands focus back to the funnel; that focus opens no card.
      if (!next && floatEl?.contains(document.activeElement)) pressed.current = true;
      setOpen(next);
    },
  });
  // Placed as the kit Menu placed it: under the whole header, on the label's edge, flipping above when the window has
  // no room below (`menuPlacement`), from the first frame it shows.
  useLayoutEffect(() => {
    if (!floatEl || !anchor) return;
    return position(() => anchor, floatEl, () => menuPlacement());
  }, [floatEl, anchor]);
  const floatMotion = useMenuMotion();
  const title = accO28hFilterTitle(filter.label);
  const showCard = (el: HTMLElement) => {
    if (active && !open) hover.enter(true, el);
  };
  const close = () => {
    // A key close hands focus back to the funnel (the kit Menu's focus return, the popover's for a form); the focus
    // handed back opens no card.
    const menu = document.getElementById(menuId);
    if (menu?.contains(document.activeElement)) pressed.current = true;
    setOpen(false);
  };
  // A form filter's funnel is its popover's trigger: the part adds `aria-haspopup="dialog"`, `aria-expanded`,
  // `aria-controls`, Tab into the float, and the press that opens and closes it; the funnel's own handlers run first.
  const trigger = form ? formFloat.props('trigger', undefined, { id }) : undefined;
  type Handler<E> = ((event: E) => void) | undefined;
  const toggle = (optionId: string) => {
    const next = new Set(filter.picked);
    if (next.has(optionId)) next.delete(optionId);
    else next.add(optionId);
    filter.onChange(next);
  };
  return (
    <>
      <Tooltip content={accO28hFilterBy(filter.label)} placement="top" disabled={active || open}>
        <span className="inline-flex">
          <button
            {...(trigger ?? { id, 'aria-haspopup': 'menu' as const, 'aria-expanded': open, 'aria-controls': open ? menuId : undefined })}
            type="button"
            aria-label={accO28hFilterName(filter.label, picks.map((o) => o.label))}
            data-header-filter={filter.id}
            data-filtered={active ? '' : undefined}
            {...headPin(active || open)}
            className={cn(
              ACC_FILTER_FUNNEL_BOX,
              // Applied or open, the funnel pins its cell's icons in full ink (`accHeadIcons.ts`); idle, it shows with the
              // cell's hover or focus, or rests muted beside the sorted column's arrow. Phones and touch screens show it always.
              active || open
                ? 'opacity-100 text-ui-on-surface'
                : cn(ACC_HEAD_ICON_REVEAL, ACC_HEAD_ICON_INK, 'focus-visible:opacity-100 focus-visible:text-ui-on-surface max-sm:opacity-100 [@media(hover:none)]:opacity-100'),
            )}
            onPointerEnter={(e) => {
              if (e.pointerType !== 'touch') showCard(e.currentTarget);
            }}
            onPointerLeave={(e) => {
              if (e.pointerType !== 'touch') hover.leave();
            }}
            onPointerDown={(e) => {
              pressed.current = true;
              (trigger?.onPointerDown as Handler<React.PointerEvent>)?.(e);
            }}
            onFocus={(e) => {
              if (!pressed.current) showCard(e.currentTarget);
              (trigger?.onFocus as Handler<React.FocusEvent>)?.(e);
            }}
            onBlur={(e) => {
              pressed.current = false;
              hover.leave();
              (trigger?.onBlur as Handler<React.FocusEvent>)?.(e);
            }}
            onClick={(e) => {
              // A header press sorts; the funnel's press only filters.
              e.stopPropagation();
              hover.close();
              // A form's float opens and closes through its popover (the trigger part's press).
              if (trigger) (trigger.onClick as Handler<React.MouseEvent>)?.(e);
              else setOpen((v) => !v);
            }}
          >
            <FilterFunnel count={picks.length} />
          </button>
        </span>
      </Tooltip>
      <AnimatePresence>
        {hover.shown && anchor && (
          <HoverFloat
            key="filter-card"
            aria-hidden
            anchor={anchor}
            place={(own, a) => hoverUnder(own, a, 'start', CARD_INSET)}
            onPointerEnter={hover.hold}
            onPointerLeave={hover.leave}
          >
            <FilterCard title={title} groups={pickGroups} />
          </HoverFloat>
        )}
      </AnimatePresence>
      {form ? (
        // The fields float in the SDK popover, in the menu's look: arrows step a number field (no menu keys here).
        createPortal(
          <AnimatePresence onExitComplete={() => formFloat.api.presence.done()}>
            {formFloat.open && (
              <FormSurface
                key="form"
                {...floatMotion}
                {...formFloat.props('content', undefined, { id: menuId, 'aria-label': title, ref: (el: HTMLElement | null) => setFloatEl(el as HTMLDivElement | null) })}
                className={cn(MENU_FLOAT_BASE, MENU_FLOAT_INSET, 'min-w-[112px] transition-none duration-0 origin-top-left min-w-[240px]')}
                style={{ zIndex: 40000, backgroundColor: 'var(--sys-color-surface-bright)' }}
              >
                <div className="flex-1 overflow-y-auto min-h-0 flex flex-col">
                  <div data-header-filter-form="" className="flex flex-col gap-3 px-2 py-2">
                    {form.body}
                  </div>
                  {active && (
                    <>
                      <MenuDivider />
                      <MenuItem
                        id={`${id}-clear`}
                        headline={ACC_O24_HOME_F_CLEAR}
                        onClick={() => {
                          form.onClear();
                          close();
                        }}
                      />
                    </>
                  )}
                </div>
              </FormSurface>
            )}
          </AnimatePresence>,
          document.body,
        )
      ) : (
        <Menu
          id={menuId}
          aria-labelledby={id}
          anchorEl={anchor}
          open={open}
          onClose={close}
          anchorInteractive
          // The rows' fills reach 8px past the column's text edge, so each label starts on it, under the header's label.
          rowInset={-8}
          scrollAffordance
          className="min-w-[240px]"
        >
          {groupsOf(filter).map((g, gi) => {
            const rows = g.options.map((o) => <OptionRow key={o.id} id={`${id}-${domSafe(o.id)}`} option={o} on={filter.picked.has(o.id)} onToggle={toggle} />);
            const headerId = `${id}-group-${domSafe(g.id)}`;
            return (
              <React.Fragment key={g.id}>
                {gi > 0 && <MenuDivider />}
                {g.label ? (
                  // A labeled group names itself after its label row (`aria-labelledby`), so the label is said once.
                  <div role="group" aria-labelledby={headerId}>
                    <MenuItem variant="header" id={headerId} headline={g.label} />
                    {rows}
                  </div>
                ) : (
                  rows
                )}
              </React.Fragment>
            );
          })}
          {active && (
            <>
              <MenuDivider />
              <MenuItem
                id={`${id}-clear`}
                headline={ACC_O24_HOME_F_CLEAR}
                onClick={() => {
                  filter.onChange(new Set());
                  close();
                }}
              />
            </>
          )}
        </Menu>
      )}
    </>
  );
};

/**
 * A filterable column's header: its sort button (or plain label), then its filter, measured as one unit
 * (`data-acc-head`), so the column fits the funnel's slot from the first measure and never moves when a filter applies.
 */
export const FilterHead: React.FC<{ id: string; filter: HeaderFilterSpec; children: React.ReactNode }> = ({ id, filter, children }) => {
  const [group, setGroup] = useState<HTMLSpanElement | null>(null);
  return (
    <span ref={setGroup} data-acc-head="" className="inline-flex items-center">
      {children}
      <HeaderFilter id={id} filter={filter} anchor={group} />
    </span>
  );
};
