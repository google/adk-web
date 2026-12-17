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
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Icon } from '../../styles/Icons.tsx';
import { IconButton } from '../actions/IconButton.tsx';
import { ACC_ACTION_BUTTON_SIZE, ACC_ACTION_GLYPH, ACC_ACTION_INK } from './HeaderIconButton.tsx';
import { Divider } from '../foundation/Divider.tsx';
import { Menu } from '../menu/Menu.tsx';
import { MenuItem } from '../menu/MenuItem.tsx';
import { SelectPopup } from '../menu/SelectPopup.tsx';
import { useSelect, type SelectOption } from '../../sdk/react/useSelect.ts';
import { Slider } from '../switches-controls/Slider.tsx';
import { Switch } from '../switches-controls/Switch.tsx';
import { Tooltip } from '../tooltip/Tooltip.tsx';
import { HoverCard, focusVisible, useHoverCard } from './calm/hoverCard.tsx';
import { DisclosureChevron, useReveal } from './Disclosure.tsx';
import { ACC_ROW_FOCUS } from './hoverInk.ts';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

/**
 * The fields of the floating settings panel (`AccSettingsPanel`), drawn
 * from the mocks (Figma "[26] Studio Explorations" 1974:213071, 1985:217759):
 * - `AccSelectField`: the UI kit filled text field as a dropdown (label
 *   over value, `arrow_drop_down`), for every pick-from-a-list setting;
 *   `AccFieldButton` is the same field opening something else.
 * - `AccPanelDivider`: the menu divider between groups (16px band, line
 *   inset 8px).
 * - `AccPanelGroup`: a titled group (Connectors,
 *   Agent, Tools…) with a `+` and a fold chevron, and one centered sentence
 *   while it's empty.
 * - `AccToggleRow`: a label and a small switch (the Playground's tools).
 * - `AccSliderField`: label over a monochrome slider and its value box.
 *
 * Lay them out in a `flex flex-col gap-3` body (the mocks' 12px rhythm).
 */

export interface SettingOption {
  value: string;
  label: string;
  /** Leading glyph in the menu row. */
  icon?: string;
  /** A line under the label in the menu row. */
  description?: string;
  /**
   * The label of the group the option sits in, in a field's menu (`AccSelectField`): options in a row with the same
   * group sit under it.
   */
  group?: string;
  /** Shown in a field's menu, never picked: the arrows step over it. Off by default. */
  disabled?: boolean;
  /** Why a disabled option can't be picked: its tooltip and its accessible description in a field's menu. */
  reason?: string;
}

export interface SettingRowSpec {
  /** Unique DOM id for the row's value dropdown. */
  id: string;
  label: string;
  /** Selected option value; null shows `placeholder`. */
  value: string | null;
  options: SettingOption[];
  /** Shown while `value` is null, e.g. "Select connector". */
  placeholder?: string;
  onChange: (value: string) => void;
}

/** The UI kit focus ring the settings rows use. */
const FOCUS_RING = ACC_ROW_FOCUS;

// ─── Select field ────────────────────────────────────────────────────────────

interface AccFieldButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'id' | 'value' | 'children'> {
  id: string;
  /** Body S, muted, above the value. */
  label: string;
  /** Body M. */
  value: React.ReactNode;
  /** A glyph before the value (Destination's cloud). */
  icon?: string;
  /** The value is a placeholder ("Select connector"): muted. */
  placeholder?: boolean;
  /** Its menu or dialog is open: holds the hover layer and turns the arrow. */
  open?: boolean;
  /**
   * The trailing glyph. `dropdown` (default): `arrow_drop_down`, for a field
   * that opens a menu. `next`: `chevron_right`, for one that moves to another
   * view (the Playground's Model field, which swaps the panel to Model
   * selection). `none`: nothing.
   */
  indicator?: 'dropdown' | 'next' | 'none';
}

/**
 * The filled field's box (the mock's 1974:213084): the surface-dim fill, 8px
 * corners, 8px padding and an 8px gap before the trailing glyph. So the text
 * column starts 12px in, and a 24px glyph centres 20px from the box's end.
 * `AccFieldButton` draws it as a button. A dialog's read-only field
 * (`AdkFactField`, `adk/shared/adkFields.tsx`) draws the same box around a
 * fact, so a contained fact and the picks beside it cannot drift.
 */
export const ACC_FIELD_BOX = 'relative isolate flex items-center gap-2 rounded-small bg-ui-surface-dim p-2';

/**
 * The mock's filled field as a button (1974:213084): label (Body S, muted)
 * over the value (Body M), `arrow_drop_down` at the end. Fill: surface-dim
 * under a 50% bright overlay (Figma Surfaces/Overlay container); the system
 * instruction box shares it. `AccSelectField` wraps it with
 * a menu; use it directly when the field opens something else (the
 * Playground's model picker).
 */
export const FieldButton = React.forwardRef<HTMLButtonElement, AccFieldButtonProps>(
  ({ id, label, value, icon, placeholder = false, open = false, indicator = 'dropdown', className, ...buttonProps }, ref) => (
    <button
      {...buttonProps}
      ref={ref}
      id={id}
      type="button"
      aria-expanded={open}
      aria-labelledby={`${id}-label ${id}-value`}
      className={cn('group/field w-full min-w-0 overflow-hidden text-left', ACC_FIELD_BOX, FOCUS_RING, className)}
    >
      <span aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-ui-surface-bright opacity-50" />
      <span
        aria-hidden
        className={cn(
          'pointer-events-none absolute inset-0 -z-10 transition-colors duration-short3 ease-standard',
          'group-hover/field:bg-ui-state-hover group-active/field:bg-ui-state-pressed',
          open && 'bg-ui-state-hover',
        )}
      />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 px-1">
        <span id={`${id}-label`} className="truncate body-small text-ui-on-surface-variant">
          {label}
        </span>
        <span id={`${id}-value`} className="flex min-w-0 items-center body-medium text-ui-on-surface">
          {/* The mock's 24px leading-icon slot with a 16px glyph, so the value starts 24px in. The slot is
              as tall as the value's line (20px), so a field with a glyph stands 55px like one without (it stood 59px
              beside its 55px siblings in a dialog). */}
          {icon && (
            <span aria-hidden className="flex h-5 w-6 shrink-0 items-center justify-center">
              <Icon size={16} className="text-ui-on-surface-variant">
                {icon}
              </Icon>
            </span>
          )}
          <span className={cn('truncate', placeholder && 'text-ui-on-surface-variant')}>{value}</span>
        </span>
      </span>
      {indicator === 'dropdown' && (
        <Icon
          size={24}
          aria-hidden
          className={cn(
            'shrink-0 text-ui-on-surface-variant transition-transform duration-short4 ease-emphasized-decelerate motion-reduce:transition-none',
            open && 'rotate-180',
          )}
        >
          arrow_drop_down
        </Icon>
      )}
      {indicator === 'next' && (
        <Icon size={24} aria-hidden className="shrink-0 text-ui-on-surface-variant">
          chevron_right
        </Icon>
      )}
    </button>
  ),
);
FieldButton.displayName = 'FieldButton';

interface AccSelectFieldSearch {
  /** The search box's placeholder. */
  placeholder: string;
  query: string;
  onQueryChange: (query: string) => void;
  /**
   * The caller already matched `row.options` to the query (a server search), so every option shows as it is
   * instead of being filtered again by its label.
   */
  matched?: boolean;
}

interface AccSelectFieldProps {
  /** One setting's spec (`AccSettingRowSpec`). */
  row: SettingRowSpec;
  className?: string;
  /** A search box at the top of the menu (the UI kit menu's own); the query clears when the menu closes. */
  search?: AccSelectFieldSearch;
  /** The id of the help line under the field, read with the field. */
  describedBy?: string;
  /** The field can't be opened (a dialog that is saving): the UI kit's disabled label, no pointer. */
  disabled?: boolean;
  /** The field takes focus when it mounts (a dialog's first field). */
  autoFocus?: boolean;
  /** Called when the select popup opens or closes. */
  onOpenChange?: (open: boolean) => void;
}

/** A setting's options as the select's: the description is the row's supporting line. */
const selectOptionsOf = (options: readonly SettingOption[]): SelectOption[] =>
  options.map((option) => ({
    value: option.value,
    label: option.label,
    icon: option.icon,
    supporting: option.description,
    group: option.group,
    disabled: option.disabled,
    reason: option.reason,
  }));

/**
 * A pick-from-a-list setting as the mock's filled field (`AccFieldButton`), the selected option's glyph before the value
 * when it has one. A select (`useSelect`): the field is a combobox that pops a listbox at the field's width,
 * drawn with the kit menu's surface and rows (`SelectPopup`); the current value is checked, and options with a `group`
 * sit under its label. Focus stays on the field while the arrows move the highlight (with a search box, in the box), so
 * it is on the field after Escape and after a pick. See `src/sdk/docs/patterns-select.md`.
 */
export const SettingsSelectField: React.FC<AccSelectFieldProps> = ({ row, className, search, describedBy, disabled, autoFocus, onOpenChange }) => {
  const options = selectOptionsOf(row.options);
  // The query clears when the popup closes (`useSelect`); a server-matched list shows every option as it is.
  const query = search && { query: search.query, onQueryChange: search.onQueryChange, matched: search.matched };
  const select = useSelect<string>({
    id: row.id,
    options,
    value: row.value,
    onValueChange: (next) => {
      if (typeof next === 'string') row.onChange(next);
    },
    disabled,
    onOpenChange,
    search: query,
    matchWidth: true,
    maxVisibleItems: search ? 8.5 : undefined,
  });
  const selected = row.options.find((o) => o.value === row.value) ?? null;

  return (
    <>
      <FieldButton
        {...(select.triggerProps({ 'aria-describedby': describedBy }) as React.ButtonHTMLAttributes<HTMLButtonElement>)}
        id={row.id}
        label={row.label}
        value={selected?.label ?? row.placeholder ?? row.label}
        icon={selected?.icon}
        placeholder={!selected}
        open={select.open}
        disabled={disabled}
        autoFocus={autoFocus}
        // 38%, the UI kit's disabled field (this Tailwind setup defines no `opacity-38`).
        className={cn(className, disabled && 'pointer-events-none opacity-[0.38]')}
      />
      <SelectPopup
        select={select}
        id={row.id}
        label={row.label}
        labelledBy={`${row.id}-label`}
        options={options}
        search={query}
        searchPlaceholder={search?.placeholder}
        supportingMaxLines={2}
      />
    </>
  );
};

// ─── Divider ─────────────────────────────────────────────────────────────────

/** The menu divider: a 16px band with a hairline inset 12px from each side, on the content's edge. */
export const SettingsPanelDivider: React.FC<{ className?: string }> = ({ className }) => (
  <div className={cn('flex h-4 shrink-0 items-center px-3', className)}>
    <Divider />
  </div>
);

// ─── Group ───────────────────────────────────────────────────────────────────

interface PanelGroupAdd {
  /** Accessible name and tooltip of the `+`, e.g. "Add connector". */
  label: string;
  /** Things to add: the `+` opens them in a menu and calls `onSelect` with the pick. */
  options?: SettingOption[];
  onSelect?: (value: string) => void;
  /** Or a plain action, when there is nothing to list. */
  onClick?: (anchor: HTMLElement) => void;
  /** Shown but not usable yet. */
  disabled?: boolean;
}

interface PanelGroupHeaderHover {
  /** Hover card title (Emphasized Body M). */
  title: React.ReactNode;
  /** Optional subtitle line under the title (Body S muted). */
  subtitle?: React.ReactNode;
  /** Plain-text explanation shown in the hover card body (Body S). */
  body: React.ReactNode;
  /** Optional data attribute naming the card for tests and probes (`data-*`). */
  marker?: `data-${string}`;
}

export interface PanelGroupProps {
  /** Prefix for DOM ids (`${id}-title`, `${id}-add`, `${id}-toggle`, `${id}-body`). */
  id: string;
  /** Body M in the panel, Body S in the popover, muted (the mock's "Connectors", "Agent", "Tools"). */
  title: string;
  /**
   * A short value at the end of the title's line, before the `+` and chevron, in Body S muted: a section's total
   * ("1,378 tok"), as an entry row carries its value. It stays while the group is folded.
   */
  meta?: React.ReactNode;
  /**
   * Optional hover card opened when the pointer rests on or keyboard focus lands on the header row, for status or
   * scope explanations that would otherwise add a prose subtext under the title.
   */
  headerHover?: PanelGroupHeaderHover;
  /** The `+` beside the title. */
  add?: PanelGroupAdd;
  /** Show the `+` only while the group is open. */
  addWhileOpen?: boolean;
  /** Folds from anywhere on its header row (chevron down while folded, turned up while open). On by default. */
  collapsible?: boolean;
  /** Start open. On by default: an untouched group says what it holds without a click. */
  defaultOpen?: boolean;
  /** The one sentence a group shows while it has no items, e.g. "No connectors added". */
  empty?: React.ReactNode;
  /**
   * `group` (default): the mock's group header, a 36px row, title in Body M muted.
   * `section`: a top-level section of a card panel that holds several, as the App builder
   * reference (:3111) draws it: a 28px header row (the title line plus 4px under it; the 36px
   * `+` and chevron overhang it), title in Body M muted. Sections sit between `AccPanelDivider`s.
   */
  variant?: 'group' | 'section';
  /**
   * How a `section`'s items stack. `flush` (default for a section): rows bring their own 8px pad
   * (`PANEL_ROW_PAD`), so title → first row text is 12px and rows sit 16px apart, text to text.
   * `spaced`: filled boxes, 8px under the header and 12px apart.
   */
  stack?: 'flush' | 'spaced';
  /** Heading level of the title (default 3). Pass 4 for a group inside a `section`. */
  level?: 3 | 4;
  /**
   * Where the title starts, in px from the column edge. 8 (default): the
   * mock's group header. 12: on the filled fields' text axis (`AccFieldButton`'s label and
   * value), for a panel that lines titles up with field text.
   */
  titleInset?: 8 | 12;
  children?: React.ReactNode;
  className?: string;
}

/**
 * The group header's fold toggle. The title is the button, and its ::after stretches over the whole
 * header row, so a click anywhere on the row folds the group and the row carries the focus ring.
 * Hover paints the state layer on that ::after, so the whole row highlights while the title and the
 * chevron keep their ink (hover highlights the
 * container, never underlines). The `+` sits above it as its own button with its own layer; the
 * chevron is decorative and lets clicks through.
 */
const HEADER_TOGGLE = cn(
  'flex h-full w-full min-w-0 items-center text-left focus:outline-none max-sm:min-h-6',
  "after:absolute after:inset-0 after:-z-10 after:rounded-medium after:content-['']",
  'after:transition-colors after:duration-short3 after:ease-standard hover:after:bg-ui-state-hover active:after:bg-ui-state-pressed',
  'focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ui-on-surface',
);

const GroupAddButton: React.FC<{ id: string; add: PanelGroupAdd }> = ({ id, add }) => {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const hasMenu = !!add.options?.length;
  return (
    <>
      <Tooltip content={add.label} disabled={anchor !== null}>
        <IconButton
          id={`${id}-add`}
          type="button"
          size={ACC_ACTION_BUTTON_SIZE}
          variant="on-surface"
          aria-label={add.label}
          aria-haspopup={hasMenu ? 'menu' : undefined}
          aria-expanded={hasMenu ? anchor !== null : undefined}
          disabled={add.disabled}
          className={ACC_ACTION_INK}
          onClick={(e) => (hasMenu ? setAnchor(e.currentTarget) : add.onClick?.(e.currentTarget))}
        >
          <Icon size={ACC_ACTION_GLYPH}>add</Icon>
        </IconButton>
      </Tooltip>
      {hasMenu && (
        <Menu anchorEl={anchor} open={anchor !== null} onClose={() => setAnchor(null)}>
          {add.options!.map((option) => (
            <MenuItem
              key={option.value}
              id={`${id}-add-${option.value}`}
              headline={option.label}
              leadingSymbol={option.icon}
              onClick={() => {
                add.onSelect?.(option.value);
                setAnchor(null);
              }}
            />
          ))}
        </Menu>
      )}
    </>
  );
};

/**
 * AccPanelGroup — a titled group in the settings panel (1974:213106): a
 * 36px header (title in Body M muted, then the `+` as a 36px icon button and
 * the fold chevron, 20px glyphs in muted ink, `ACC_ACTION_*`), then its items 12px below, or one
 * centered Body S sentence while it's empty. The whole header row is the fold
 * toggle (`HEADER_TOGGLE`), its hover the state layer across the row; the `+` stays its own
 * button. Dividers between groups are the page's (`AccPanelDivider`), so a
 * group can also open a panel or follow another.
 */
export const PanelGroup: React.FC<PanelGroupProps> = ({
  id,
  title,
  meta,
  headerHover,
  add,
  addWhileOpen = false,
  collapsible = true,
  defaultOpen = true,
  empty,
  variant = 'group',
  level = 3,
  titleInset = 8,
  stack = 'flush',
  children,
  className,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  const [headerAnchor, setHeaderAnchor] = useState<HTMLButtonElement | null>(null);
  const headerHoverCard = useHoverCard();
  const Heading = level === 4 ? 'h4' : 'h3';
  const expanded = collapsible ? open : true;
  const reveal = useReveal();
  const reduceMotion = useReducedMotion();
  // `toArray` drops null / false / undefined, so `{items.length > 0 && …}` still falls back to `empty`.
  const hasItems = React.Children.toArray(children).length > 0;
  const section = variant === 'section';
  const hoverTriggerProps = headerHover
    ? {
        ref: setHeaderAnchor,
        onPointerEnter: (e: React.PointerEvent<HTMLButtonElement>) => {
          if (e.pointerType !== 'touch') headerHoverCard.enter(e.currentTarget);
        },
        onPointerLeave: headerHoverCard.leave,
        onFocus: (e: React.FocusEvent<HTMLButtonElement>) => {
          if (focusVisible(e.currentTarget)) headerHoverCard.show();
        },
        onBlur: headerHoverCard.close,
      }
    : undefined;

  return (
    <section aria-labelledby={`${id}-title`} className={cn('flex flex-col', className)}>
      <div
        className={cn(
          'relative isolate flex items-center',
          section ? 'h-7' : 'h-9',
          titleInset === 12 ? 'pl-3' : 'pl-2',
        )}
      >
        <Heading
          id={`${id}-title`}
          className="flex min-w-0 flex-1 self-stretch items-center text-ui-on-surface-variant body-medium"
        >
          {collapsible ? (
            <button
              id={`${id}-toggle`}
              type="button"
              aria-expanded={expanded}
              aria-controls={`${id}-body`}
              {...hoverTriggerProps}
              onClick={() => {
                headerHoverCard.close();
                setOpen((v) => !v);
              }}
              className={HEADER_TOGGLE}
            >
              <span className="truncate">{title}</span>
            </button>
          ) : headerHover ? (
            <button
              id={`${id}-info`}
              type="button"
              {...hoverTriggerProps}
              onClick={() => (headerHoverCard.open ? headerHoverCard.close() : headerHoverCard.show())}
              className={HEADER_TOGGLE}
            >
              <span className="truncate">{title}</span>
            </button>
          ) : (
            <span className="block truncate">{title}</span>
          )}
        </Heading>
        {/* Lets clicks through to the row-wide toggle under it, as the chevron does. */}
        {meta != null && (
          <span
            id={`${id}-meta`}
            className={cn(
              'pointer-events-none ms-2 shrink-0 body-small tabular-nums text-ui-on-surface-variant',
              !collapsible && !add && 'me-2',
            )}
          >
            {meta}
          </span>
        )}
        <AnimatePresence>
          {headerHover && headerHoverCard.open && headerAnchor && (
            <HoverCard
              title={headerHover.title}
              meta={headerHover.subtitle}
              anchor={headerAnchor}
              inset={8}
              align="fit"
              interactive={false}
              marker={headerHover.marker}
              onPointerEnter={headerHoverCard.hold}
              onPointerLeave={headerHoverCard.leave}
            >
              <span className="block [text-wrap:pretty]">{headerHover.body}</span>
            </HoverCard>
          )}
        </AnimatePresence>
        {add && !addWhileOpen && <GroupAddButton id={id} add={add} />}
        {/* Fades in with the open group and out as it folds (Figma 2002:230547: folded groups show only the chevron). */}
        <AnimatePresence initial={false}>
          {add && addWhileOpen && expanded && (
            <motion.span
              key="add"
              className="flex"
              initial={{ opacity: 0, scale: reduceMotion ? 1 : 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: reduceMotion ? 1 : 0.8 }}
              transition={{ duration: 0.15, ease: [0.23, 1, 0.32, 1] }}
            >
              <GroupAddButton id={id} add={add} />
            </motion.span>
          )}
        </AnimatePresence>
        {collapsible && (
          <span
            aria-hidden
            className={cn(
              'pointer-events-none flex shrink-0 items-center justify-center',
              ACC_ACTION_INK,
              'size-9',
            )}
          >
            <DisclosureChevron open={expanded} size={ACC_ACTION_GLYPH} />
          </span>
        )}
      </div>
      {/* A group with nothing to show (no items, no empty sentence) is just its header: no body,
          so no gap under it either (Figma 1999:226561).
          The header → body gap (12px) is the body's top padding, so it opens and
          closes with the body instead of jumping. */}
      <AnimatePresence initial={false}>
        {expanded && (hasItems || empty) && (
          <motion.div key="body" id={`${id}-body`} {...reveal}>
            <div className={section ? (stack === 'flush' ? undefined : 'pt-2') : 'pt-3'}>
              {hasItems ? (
                <div className={cn('flex flex-col', (!section || stack === 'spaced') && 'gap-3')}>{children}</div>
              ) : (
                <p
                  className={cn(
                    'body-small text-ui-on-surface-variant',
                    // Panel: the mock's 61px band (1974:213116), 22px above and below the line.
                    'my-0.5 py-5 text-center',
                  )}
                >
                  {empty}
                </p>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
};

// ─── Switch row ──────────────────────────────────────────────────────────────

interface AccToggleRowProps {
  id: string;
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
}

/**
 * A setting that is on or off (1985:217797): a 36px row, the label in Body M
 * on-surface (a setting's name, not secondary text), the small UI kit switch at the end. The label toggles the switch.
 */
export const ToggleRow: React.FC<AccToggleRowProps> = ({ id, label, checked, onCheckedChange, disabled }) => (
  <div className="flex h-9 items-center gap-2 rounded-medium p-2">
    <label
      htmlFor={id}
      className={cn('min-w-0 flex-1 truncate body-medium text-ui-on-surface max-sm:-my-2 max-sm:py-2', disabled ? 'opacity-38' : 'cursor-pointer')}
    >
      {label}
    </label>
    <Switch id={id} size="small" checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} />
  </div>
);

// ─── Slider ──────────────────────────────────────────────────────────────────

interface AccSliderFieldProps {
  id: string;
  label: string;
  value: number;
  onChange: (value: number) => void;
  range: [number, number];
  step: number;
}

/** Decimal places of a slider step (0.1 → 1), so values snap without float noise (1.2000000000000002). */
const stepDecimals = (step: number) => {
  const text = String(step);
  return text.includes('.') ? text.length - text.indexOf('.') - 1 : 0;
};

/**
 * A panel field's heading above its control (the slider's "Output token limit" and the
 * Playground's "System prompt"): Body M muted, 8px in from the panel's content edge.
 */
const ACC_FIELD_HEADING_CLASS = 'pl-2 body-medium text-ui-on-surface-variant';

/**
 * On the wrapper of a field led by `ACC_FIELD_HEADING_CLASS`: 4px on top of the column's 12px,
 * so the heading sits 16px under the control above it and reads as its own control's (8px), not
 * the one before it (at 12px the Output token limit looked tight).
 */
export const ACC_FIELD_HEADED_CLASS = 'mt-1';

/**
 * A numeric setting (1985:217777): label in Body M muted over a 40px row with
 * the monochrome UI kit slider (on-surface track and bar thumb on a
 * surface-dim rail) and the value in a surface-dim box at the end. Values snap
 * to `step`.
 */
export const SliderField: React.FC<AccSliderFieldProps> = ({ id, label, value, onChange, range, step }) => {
  const decimals = stepDecimals(step);
  const snap = (v: number) => Number((Math.round(v / step) * step).toFixed(decimals));
  return (
    <div id={id} className={`flex flex-col ${ACC_FIELD_HEADED_CLASS}`}>
      <span id={`${id}-label`} className={ACC_FIELD_HEADING_CLASS}>
        {label}
      </span>
      <div className="flex h-10 items-center gap-4 pl-2">
        <Slider
          className="min-w-0 flex-1"
          aria-labelledby={`${id}-label`}
          value={value}
          onValueChange={(v) => onChange(snap(v))}
          valueRange={range}
          step={step}
          activeTrackColor="var(--sys-color-on-surface)"
          thumbColor="var(--sys-color-on-surface)"
          inactiveTrackColor="var(--sys-color-surface-dim)"
        />
        <output
          htmlFor={id}
          aria-labelledby={`${id}-label`}
          className="flex h-10 min-w-16 shrink-0 items-center justify-center rounded-small bg-ui-surface-dim px-3 body-medium tabular-nums text-ui-on-surface"
        >
          {Number(value.toFixed(decimals))}
        </output>
      </div>
    </div>
  );
};
