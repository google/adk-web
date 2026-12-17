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

// Form pieces every ACC dialog shares. A dialog's body is ONE stack of rows, 12px apart
// (`AdkRows`). A field is the UI kit filled field with its label INSIDE the box, 55px for one line: a pick
// (`AdkSelectField`, a dropdown whatever its number of options), typed text (`AdkTextField`, `AdkTextArea`) and a value
// the form holds but nobody edits there (`AdkFactField`) are one box. A reported fact is a row of text on the stack's
// two columns, a label column and a value column; switches and checks are rows inside a card of the stack
// (`AdkRowCard`, `AdkRowSection`). Nothing folds: a dialog shows every row it has.
// The frame is `AdkDialog` (Headline S title, 24px insets, footer actions). The outlined `ADK_FIELD` stays for panel
// editors only.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Dialog, DialogHeaderHairline } from '../../ui/overlays/Dialog.tsx';
import { Switch } from '../../ui/switches-controls/Switch.tsx';
import { Tooltip } from '../../ui/tooltip/Tooltip.tsx';
import { ACC_CARD_EDGE } from '../../ui/shared/card.ts';
import { ACC_ELEVATION } from '../../ui/shared/elevation.ts';
import { ACC_FIELD_BOX, SettingsSelectField } from '../../ui/shared/SettingsFields.tsx';
import { cn } from '../../lib/utils.ts';

export interface TextFieldProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'id'> {
  id: string;
  label: string;
  /** Body S muted, 4px under the field. A dialog form keeps none: use `tip`. */
  help?: React.ReactNode;
  /**
   * The field's "why", a hover away and read with the field: the plain UI kit tooltip
   * over the filled field box (`disableFocusListener`, so hovering anywhere on the box shows it without typing holding
   * it open) and an `sr-only` span the input is `aria-describedby`.
   */
  tip?: string;
  /** Said in the help's place, in error ink, with the field's edge in error too; empty while the value is fine. */
  error?: string;
}

/**
 * A line under a filled field (its help, its error, a warning that already applies): on the box's 12px text inset at
 * both ends, where the label and the value inside the box start.
 */
export const ADK_FIELD_LINE_INSET = 'px-3';

/**
 * A field's help or error line: Body S, 4px under the field. Under a filled box (`underBox`, every field owner here) it
 * takes the box's text inset (`ADK_FIELD_LINE_INSET`); under a list of control lines (the eval run's metrics) it stays
 * on the column's edge, where those lines start.
 */
export const FieldHelp: React.FC<{ id: string; error?: string; underBox?: boolean; children?: React.ReactNode }> = ({ id, error, underBox, children }) =>
  error || children ? (
    <p id={id} className={cn('pt-1 body-small', underBox && ADK_FIELD_LINE_INSET, error ? 'text-ui-error' : 'text-ui-on-surface-variant')}>
      {error || children}
    </p>
  ) : null;

// ─── The rows stack ──────────────────────────────────────────────────────────────────────────────────────────────

/** The stack's two columns, for its rows of text: the label column as wide as its widest label, the value column the rest. */
const ROWS_COLUMNS: React.CSSProperties = { gridTemplateColumns: 'auto minmax(0, 1fr)' };

/**
 * The gap between two rows of a dialog body: 12px, UI kit spacing M (App builder's Configure panel stacks its fields 12px apart). Fields, facts, checks and groups are all rows, so
 * one step separates them all. 8px (S) is only for the lines INSIDE one row (`ADK_ROW_LINES`).
 */
const ADK_ROWS_GAP = 'gap-y-3';

/** A row that takes the stack's whole width: a field's box, a switch row, an error line, a row of buttons or chips. */
export const ADK_ROW_SPAN = 'col-span-full min-w-0';

/**
 * A dialog's body: one stack of rows, 12px apart (`ADK_ROWS_GAP`), the rhythm of the
 * settings panel the field comes from. A field's box takes the stack's width. A row of text (a fact, a
 * check, a list) puts its label on the body's edge and its value on the value column's edge, 24px after the widest
 * label, so every value starts on one x. Nothing in it folds or hides: a dialog shows every row it has.
 */
export const Rows: React.FC<{ id?: string; className?: string; children: React.ReactNode }> = ({ id, className, children }) => (
  <div id={id} data-adk-rows="" className={cn('grid items-start gap-x-6', ADK_ROWS_GAP, className)} style={ROWS_COLUMNS}>
    {children}
  </div>
);

/** A text row's label: Body M muted, in the label column. */
const ADK_ROW_LABEL = 'body-medium text-ui-on-surface-variant';
/** Beside a 32px control the label is as tall as the control, so its words centre on the control's first line. */
const ROW_LABEL_CONTROL = `${ADK_ROW_LABEL} flex min-h-8 items-center`;

interface AdkRowProps {
  /** The label column's words. Omit them for a row that continues the one above (a note, a list's second line). */
  label?: React.ReactNode;
  /** The control the label names: a press on the label puts focus in it. */
  labelFor?: string;
  /** The label's id, for a value named through `aria-labelledby`. */
  labelId?: string;
  /** The value holds 32px controls (a list of checkbox lines), so the label centres on the first. A text value leaves this off. */
  control?: boolean;
  /** The label's "why": the plain UI kit tooltip on the label alone. */
  tip?: string;
  /** Classes for the value cell. */
  className?: string;
  children: React.ReactNode;
}

/**
 * One row of text on the stack's two columns: its label in the label column, its value in the value column. The
 * wrapper takes no box of its own (`contents`), so the two cells are the grid's. `AdkFact` is this row for a plain
 * value; use `AdkRow` itself for a value that is a list or a preview (the metric lines of an eval run). A field is
 * never this row: its label is inside its box.
 */
export const FieldRow: React.FC<AdkRowProps> = ({ label, labelFor, labelId, control, tip, className, children }) => {
  const cls = control ? ROW_LABEL_CONTROL : ADK_ROW_LABEL;
  const none = label === undefined || label === null || label === false;
  const words = none ? (
    <span aria-hidden />
  ) : labelFor ? (
    <label id={labelId} htmlFor={labelFor} className={cls}>
      {label}
    </label>
  ) : (
    <span id={labelId} className={cls}>
      {label}
    </span>
  );
  return (
    <div data-adk-row="" className="contents">
      {tip && !none ? (
        <Tooltip content={tip} placement="top" align="start">
          {words}
        </Tooltip>
      ) : (
        words
      )}
      <div className={cn('min-w-0', className)}>{children}</div>
    </div>
  );
};

// ─── Fields ──────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The filled field's box: surface-dim under the 50% bright overlay, 8px
 * corners, the label in Body S muted INSIDE the box over the value in Body M, both 12px from the box's edge; 55px for
 * one line. The hover state layer, and a 2px on-surface ring inside the box while its control has focus.
 * `AccFieldButton` draws the same box for a pick, class for class, so a dialog's typed fields, picks and contained
 * facts are one family.
 */
export const ADK_BOX =
  'group/field relative isolate flex w-full min-w-0 flex-col overflow-hidden rounded-small bg-ui-surface-dim ' +
  'focus-within:outline focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-ui-on-surface';

/** The box while its value is wrong: a 1px error edge at rest, the 2px focus ring in error too. */
export const ADK_BOX_ERROR = 'outline outline-1 -outline-offset-1 outline-ui-error focus-within:!outline-ui-error';

/** A layer under a box's content. It takes the box's corner itself, so a box that clips nothing (`AdkFactField`) still paints a rounded fill. */
const BOX_LAYER = 'pointer-events-none absolute inset-0 -z-10 rounded-[inherit]';

/** The box's fill overlay (Figma Surfaces/Overlay container) and, for a box that takes input, its hover state layer. */
const BoxLayers: React.FC<{ still?: boolean }> = ({ still }) => (
  <>
    <span aria-hidden className={`${BOX_LAYER} bg-ui-surface-bright opacity-50`} />
    {!still && <span aria-hidden className={`${BOX_LAYER} transition-colors duration-short3 ease-standard group-hover/field:bg-ui-state-hover`} />}
  </>
);

/** The label inside the box: Body S muted, 8px under the box's top and 12px from its side. */
const ADK_BOX_LABEL = 'truncate body-small text-ui-on-surface-variant';

/** The text a box edits: Body M ink on the box's 12px inset, with no box of its own. */
const BOX_TEXT =
  'w-full min-w-0 bg-transparent px-3 body-medium text-ui-on-surface placeholder:text-ui-on-surface-variant focus:outline-none ' +
  'disabled:text-ui-state-disabled-label';

/** A typed field's label, inside its box: a press on it puts focus in the field; its tip opens on its words alone. */
const BoxLabel: React.FC<{ id: string; label: string; tip?: string }> = ({ id, label, tip }) => (
  <label id={`${id}-label`} htmlFor={id} className={cn(ADK_BOX_LABEL, 'block cursor-text px-3 pt-2')}>
    {tip ? (
      <Tooltip content={tip} placement="top" align="start">
        <span>{label}</span>
      </Tooltip>
    ) : (
      label
    )}
  </label>
);

/** A field's ids of description, deduped and in order: the caller's, then its help or error line, then its tip. */
const describedOf = (id: string, passed: string | undefined, help: boolean, tip: boolean): string | undefined =>
  [...new Set([...(passed ?? '').split(/\s+/), help ? `${id}-help` : '', tip ? `${id}-tip` : ''].filter(Boolean))].join(' ') || undefined;

/** A tip said to assistive tech with the control it describes. */
const SrTip: React.FC<{ id: string; tip?: string }> = ({ id, tip }) =>
  tip ? (
    <span id={`${id}-tip`} className="sr-only">
      {tip}
    </span>
  ) : null;

/** A one-line text field: the filled box, its label inside over the text it edits. 55px. */
export const FormTextField: React.FC<TextFieldProps> = ({ id, label, help, tip, error, className, 'aria-describedby': describedBy, ...input }) => {
  const box = (
    <div data-filled-field="" className={cn(ADK_BOX, error && ADK_BOX_ERROR)}>
      <BoxLayers />
      <BoxLabel id={id} label={label} />
      <input
        id={id}
        type="text"
        aria-invalid={error ? true : undefined}
        {...input}
        aria-describedby={describedOf(id, describedBy, !!(help || error), !!tip)}
        className={cn(BOX_TEXT, 'pb-2 pt-0.5')}
      />
    </div>
  );
  return (
    <div data-adk-row="" className={cn(ADK_ROW_SPAN, 'flex flex-col', className)}>
      {tip ? (
        <Tooltip content={tip} disableFocusListener placement="top" align="start">
          <div>{box}</div>
        </Tooltip>
      ) : (
        box
      )}
      <SrTip id={id} tip={tip} />
      <FieldHelp id={`${id}-help`} error={error} underBox>
        {help}
      </FieldHelp>
    </div>
  );
};

export interface TextAreaProps extends Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'> {
  id: string;
  /**
   * The label inside the box. Omit it only where the dialog's title already names the field (the one field of a
   * dialog): `aria-label` names it then.
   */
  label?: string;
  /** The field's "why": a tooltip on the label's words and an `sr-only` description. */
  tip?: string;
  /** Said in error ink under the field, with its edge in error; empty while the value is fine. */
  error?: string;
  /** The text area's own classes: its height bounds (default 80 to 192px) and, for code, its type. */
  fieldClassName?: string;
}

/**
 * A text area in the filled box, its label inside over the words: the words grow with their content between the
 * height bounds, then scroll inside the box, under the label.
 */
export const TextArea = React.forwardRef<HTMLTextAreaElement, TextAreaProps>(
  ({ id, label, tip, error, className, fieldClassName, 'aria-describedby': describedBy, ...area }, ref) => (
    <div data-adk-row="" className={cn(ADK_ROW_SPAN, 'flex flex-col', className)}>
      <div data-filled-field="" className={cn(ADK_BOX, error && ADK_BOX_ERROR)}>
        <BoxLayers />
        {label && <BoxLabel id={id} label={label} tip={tip} />}
        <textarea
          ref={ref}
          id={id}
          aria-invalid={error ? true : undefined}
          {...area}
          aria-describedby={describedOf(id, describedBy, !!error, !!tip)}
          className={cn(BOX_TEXT, 'scroll-thin resize-none [field-sizing:content]', label ? 'pb-2 pt-0.5' : 'py-2', fieldClassName ?? 'max-h-48 min-h-20')}
        />
      </div>
      <SrTip id={id} tip={tip} />
      <FieldHelp id={`${id}-help`} error={error} underBox />
    </div>
  ),
);
TextArea.displayName = 'TextArea';

export interface FieldOption {
  value: string;
  label: string;
  /** A glyph before the option in the menu and before the value in the field. */
  icon?: string;
  /** A line under the label in the menu. */
  description?: string;
  /** The label of the group the option sits under in the menu. */
  group?: string;
  /** Shown in the menu, never picked: the arrows step over it. Off by default. */
  disabled?: boolean;
  /** Why a disabled option can't be picked: its tooltip and its accessible description in the menu. */
  reason?: string;
}

export interface SelectFieldProps {
  id: string;
  label: string;
  /** Null shows `placeholder`. */
  value: string | null;
  onChange: (value: string) => void;
  options: FieldOption[];
  placeholder?: string;
  /** A search box at the top of the options, for a long list (`AccSelectField search`). */
  search?: React.ComponentProps<typeof SettingsSelectField>['search'];
  /** Body S muted, 4px under the field. A dialog form keeps none: use `tip`. */
  help?: React.ReactNode;
  /** Said in error ink under the field, with its edge in error; empty while the value is fine. */
  error?: string;
  /**
   * The field's "why", a hover away and read with the field: the plain UI kit tooltip over the field, never held by
   * the menu's focus (`disableFocusListener`), and an `sr-only` span the field is `aria-describedby`.
   */
  tip?: string;
  disabled?: boolean;
  /** The field takes focus when the dialog opens. */
  autoFocus?: boolean;
  /** Called when the select popup opens or closes. */
  onOpenChange?: (open: boolean) => void;
  className?: string;
  'aria-describedby'?: string;
  /** A line under the field, which the field sets on its box's text inset: a warning that already applies (uncommitted files under Source). */
  children?: React.ReactNode;
}

/**
 * A pick, whatever its number of options: the filled field, its label inside over its value, a
 * drop arrow at its end. It is the settings field (`SettingsSelectField`) on the select owner (`useSelect`):
 * a combobox that pops a listbox at the field's width, drawn with the kit menu's surface and rows. A dialog draws no
 * segmented control and no radio rows for a pick, so one dialog family holds one pick control. Never build a dialog
 * pick on the kit `Menu`; see `src/sdk/docs/patterns-select.md`.
 */
export const FormSelectField: React.FC<SelectFieldProps> = ({
  id,
  label,
  value,
  onChange,
  options,
  placeholder,
  search,
  help,
  error,
  tip,
  disabled,
  autoFocus,
  onOpenChange,
  className,
  'aria-describedby': describedBy,
  children,
}) => {
  const field = (
    <SettingsSelectField
      row={{ id, label, value, options, placeholder, onChange }}
      search={search}
      describedBy={describedOf(id, describedBy, !!(help || error), !!tip)}
      disabled={disabled}
      autoFocus={autoFocus}
      onOpenChange={onOpenChange}
      className={error ? 'outline outline-1 -outline-offset-1 outline-ui-error' : undefined}
    />
  );
  return (
    <div data-adk-row="" className={cn(ADK_ROW_SPAN, 'flex flex-col', className)}>
      {tip ? (
        <Tooltip content={tip} disableFocusListener placement="top" align="start">
          <div>{field}</div>
        </Tooltip>
      ) : (
        field
      )}
      <SrTip id={id} tip={tip} />
      <FieldHelp id={`${id}-help`} error={error} underBox>
        {help}
      </FieldHelp>
      {children && <div className={ADK_FIELD_LINE_INSET}>{children}</div>}
    </div>
  );
};

/**
 * A setting that is on or off, as a row in a card of the stack (`AdkRowCard`; UI kit settings rows: label first,
 * switch last): its words in Body M ink on the card's 12px room, the fields' text axis, the small switch at the row's
 * end, 12px inside the card's edge. The words toggle the switch.
 */
export const SwitchRow: React.FC<{ id: string; label: string; checked: boolean; onCheckedChange: (checked: boolean) => void; disabled?: boolean }> = ({
  id,
  label,
  checked,
  onCheckedChange,
  disabled,
}) => (
  <div data-adk-row="" className={cn(ADK_ROW_SPAN, 'flex min-h-8 items-center gap-3')}>
    <label htmlFor={id} className={cn('min-w-0 flex-1 body-medium text-ui-on-surface', disabled ? 'opacity-38' : 'cursor-pointer')}>
      {label}
    </label>
    <Switch id={id} size="small" checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} />
  </div>
);

// ─── Read-only rows ──────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A value the form holds but nobody edits there, contained as the fields are: the filled
 * field's box (`ACC_FIELD_BOX`, the one a pick draws), its label inside over the value, 55px for one line. It is
 * read-only, so it has no hover layer, no pointer and no drop arrow. `end` holds the one action that changes the value
 * somewhere else, its glyph on the drop arrows' column.
 *
 * The box clips nothing: the action's centre is 20px from the box's end, so a 36px icon
 * button stands 2px inside the edge and its focus ring passes the edge by 3px. `overflow-hidden` here cuts that ring.
 */
export const FactField: React.FC<{
  /** The value's id; the label takes `<id>-label`. */
  id: string;
  label: string;
  children: React.ReactNode;
  end?: React.ReactNode;
  /** Describes the value for assistive tech (a basis, a note) without a visible line. */
  describedBy?: string;
  className?: string;
}> = ({ id, label, children, end, describedBy, className }) => (
  <div data-adk-row="" data-fact-field="" className={cn(ADK_ROW_SPAN, ACC_FIELD_BOX, className)}>
    <BoxLayers still />
    <span className="flex min-w-0 flex-1 flex-col gap-0.5 px-1">
      <span id={`${id}-label`} className={ADK_BOX_LABEL}>
        {label}
      </span>
      <span id={id} aria-describedby={describedBy} className="min-w-0 break-words body-medium text-ui-on-surface">
        {children}
      </span>
    </span>
    {/* A 36px icon button keeps the box at a field's 55px; its centre sits on the drop arrows' centre, 20px from the box's end. */}
    {end && <span className="-my-0.5 -me-1.5 flex shrink-0 items-center">{end}</span>}
  </div>
);

/**
 * A fact a dialog reports, as a row of text on the stack's two columns: its label in the
 * label column, its value in Body M ink on the value column's edge. `end` holds the row's one quiet action at the
 * line's end; the row then stands as tall as a control.
 */
export const Fact: React.FC<{
  id?: string;
  label: React.ReactNode;
  children: React.ReactNode;
  end?: React.ReactNode;
  /** Describes the value for assistive tech (a basis, a note) without a visible line. */
  describedBy?: string;
  className?: string;
}> = ({ id, label, children, end, describedBy, className }) => (
  <FieldRow label={label} control={!!end} className={cn('flex min-w-0 items-center gap-3', end ? 'min-h-8' : undefined, className)}>
    <span id={id} aria-describedby={describedBy} className="min-w-0 flex-1 break-words body-medium text-ui-on-surface">
      {children}
    </span>
    {/* A 36px icon button keeps the row at a control's 32px. */}
    {end && <span className="-my-0.5 flex shrink-0 items-center">{end}</span>}
  </FieldRow>
);

/**
 * A card in a dialog's stack: an outlined box (no fill and no shadow, the in-page cards'
 * toned edge `ACC_CARD_EDGE`), so a filled field inside it still reads. 16px corners, the dialog's 40px less its
 * 24px padding, and 12px of room on every side.
 */
export const ADK_ROW_CARD = `${ACC_CARD_EDGE} rounded-large p-3`;

/** A card of rows across the stack (the deploy's switches), its rows 12px apart. */
export const RowCard: React.FC<{ id?: string; children: React.ReactNode }> = ({ id, children }) => (
  <div id={id} data-adk-card="" className={cn(ADK_ROW_SPAN, ADK_ROW_CARD, 'flex flex-col', ADK_ROWS_GAP)}>
    {children}
  </div>
);

export interface FormDialogProps {
  id: string;
  open: boolean;
  onClose: () => void;
  title: string;
  /**
   * Body M muted. Over content it is the subheadline, 4px under the title (the UI kit Custom dialog); in a dialog with
   * no content it is the supporting text, 16px under the title (the UI kit Basic dialog).
   */
  lead?: React.ReactNode;
  children?: React.ReactNode;
  /**
   * Footer actions, right-aligned and 36px: the dismiss first (Cancel, Back, Close), then the tonal confirm, or the red
   * `destructive` one when the dialog deletes or discards. A dialog with nothing to confirm ends in a tonal Done.
   */
  actions: React.ReactNode;
  /** 420px for a question or one field, 560px for a form, 800px for content (583 / 720 retained for legacy callers). */
  width?: 420 | 560 | 583 | 720 | 800;
  onSubmit?: () => void;
  /**
   * An identity mark that leads the header (an extension's tile): it sits on the 24px edge
   * with the title and subheadline 12px after it, centred on their block. Without it the header is as before.
   */
  media?: React.ReactNode;
  /**
   * What the heading draws in place of `title` (optional; a section's name field in its Edit dialog,
   * `SectionNameField`): it stands on the title's 24px line and text axis, inside the heading, which
   * still names the dialog. `title` stays the dialog's name for a reader. Unset: the title's text, as before.
   */
  titleContent?: React.ReactNode;
  /**
   * Keep the dialog's top edge from the moment it is open (the kit `Dialog`'s `keepTop`, off by default): content that
   * grows grows the dialog downward to the window's margin, then the body scrolls; content that shrinks keeps the top.
   */
  keepTop?: boolean;
}

const DIALOG_SIZE: Record<NonNullable<FormDialogProps['width']>, 'small' | 'medium' | 'large'> = {
  420: 'small',
  560: 'medium',
  583: 'medium',
  720: 'large',
  800: 'large',
};

/** How far the dialog body's edge fade reaches: content under it reads as cut by the scroll edge, not by the frame. */
const DIALOG_EDGE_FADE = 24;

/**
 * Which edges of a scroll box have more content past them (Argon r2, gate-a: the Deploy dialog's last field was
 * sliced by the scroll edge with no cue). Re-measures on scroll, on resize and when the content changes size.
 */
export function useScrollEdges<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [edges, setEdges] = useState({ top: false, bottom: false });
  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const top = el.scrollTop > 1;
    const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
    setEdges((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }));
  }, []);
  const setRef = useCallback(
    (el: T | null) => {
      ref.current = el;
      measure();
    },
    [measure],
  );
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    Array.from(el.children).forEach((c) => ro.observe(c));
    const mo = typeof MutationObserver === 'undefined' ? undefined : new MutationObserver(measure);
    mo?.observe(el, { childList: true, subtree: true });
    return () => {
      ro.disconnect();
      mo?.disconnect();
    };
  });
  return { ref: setRef, onScroll: measure, edges };
}

/** The mask that fades a scroll box's edges where more content waits past them; none when it all fits. */
export const scrollEdgeMask = ({ top, bottom }: { top: boolean; bottom: boolean }): React.CSSProperties => {
  if (!top && !bottom) return {};
  const mask = `linear-gradient(to bottom, ${top ? 'transparent' : 'black'} 0, black ${DIALOG_EDGE_FADE}px, black calc(100% - ${DIALOG_EDGE_FADE}px), ${bottom ? 'transparent' : 'black'} 100%)`;
  return { maskImage: mask, WebkitMaskImage: mask };
};

/**
 * The scrolling body of a dialog, 16px under the header's text: the header keeps 12px under its last line and the body
 * 4px of room above its first row (room for a focus ring), so the scroll edge stands 12px under the subheadline. Scrolled
 * away from its top, the header's hairline shows on that edge (so rows never scroll flush under the
 * subheadline, text cut against text); where more content waits below, the bottom edge fades, so nothing is cut
 * silently. No bottom padding: the footer's 16px is the room above the actions.
 */
const AdkDialogBody: React.FC<{
  scroll: ReturnType<typeof useScrollEdges<HTMLDivElement>>;
  children: React.ReactNode;
}> = ({ scroll: { ref, onScroll, edges }, children }) => (
  <div
    ref={ref}
    onScroll={onScroll}
    data-dialog-body=""
    data-scroll-edges={[edges.top && 'top', edges.bottom && 'bottom'].filter(Boolean).join(' ') || undefined}
    style={scrollEdgeMask({ top: false, bottom: edges.bottom })}
    className="scroll-thin relative flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-6 pt-1"
  >
    {children}
  </div>
);

/**
 * The UI kit dialog as App builder frames every dialog: surface-bright, 40px corners, Elevation 1 over the scrim, no
 * ✕. The Headline S title sits 24px from the top and sides with its subheadline 4px under it, both fixed while the
 * content scrolls 16px below; the footer's actions sit 16px from the edges. Opens with the M2 fade.
 */
export const FormDialog: React.FC<
  FormDialogProps & {
    /**
     * `alertdialog` for a destructive question (Delete, Revoke, Discard): the WAI-ARIA alert dialog, described by its
     * body; a press on the scrim does not answer it. Defaults to `dialog`.
     */
    role?: 'dialog' | 'alertdialog';
  }
> = ({ id, open, onClose, title, lead, children, actions, width = 560, onSubmit, media, role, titleContent, keepTop }) => {
  const content = React.Children.toArray(children).length > 0;
  const subhead = content ? lead : null;
  const scroll = useScrollEdges<HTMLDivElement>();
  // The title's own id, unique per dialog, so a dialog over a dialog never takes the other's name (review
  // wave3-overlays M-02). The kit Dialog labels itself with it (`titleId`).
  const uid = React.useId();
  const titleId = `${id}-title-${uid.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const titleEl = (
    <h2 id={titleId} className={cn('headline-small text-ui-on-surface', titleContent != null && 'flex min-w-0')}>
      {titleContent ?? title}
    </h2>
  );
  const heading = (
    <>
      {titleEl}
      {subhead && (
        <div data-dialog-lead className="flex flex-col gap-1 body-medium text-ui-on-surface-variant">
          {subhead}
        </div>
      )}
    </>
  );
  return (
    <Dialog
      animation="fade"
      open={open}
      onClose={onClose}
      title={title}
      titleId={titleId}
      role={role}
      size={DIALOG_SIZE[width]}
      hideHeader
      hideCloseButton
      fullWidthContent
      keepTop={keepTop}
      className={cn(width === 583 && '!max-w-[583px]', width === 720 && '!max-w-[720px]', ACC_ELEVATION.float)}
    >
      <form
        id={id}
        className="flex min-h-0 flex-1 flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit?.();
        }}
      >
        {media ? (
          <header data-dialog-media-header="" className="relative flex shrink-0 items-center gap-3 px-6 pb-3 pt-6">
            {media}
            <div className="flex min-w-0 flex-1 flex-col gap-1">{heading}</div>
            <DialogHeaderHairline shown={scroll.edges.top} />
          </header>
        ) : (
          <header className="relative flex shrink-0 flex-col gap-1 px-6 pb-3 pt-6">
            {heading}
            <DialogHeaderHairline shown={scroll.edges.top} />
          </header>
        )}
        <AdkDialogBody scroll={scroll}>
          {content
            ? children
            : lead && (
                <div data-dialog-lead className="flex flex-col gap-1 body-medium text-ui-on-surface-variant">
                  {lead}
                </div>
              )}
        </AdkDialogBody>
        <footer className="flex shrink-0 items-center justify-end gap-2 p-4">{actions}</footer>
      </form>
    </Dialog>
  );
};

/** Tonal is surface-dim; the repo's tonal turns surface-bright in dark, which is the dialog's own fill. */
export const ADK_TONAL_ON_DIALOG = 'dark:!bg-ui-surface-dim';
