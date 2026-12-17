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

// Pieces the Eval runs views share: the row checkbox, the open-on-Enter
// row behavior, a label that shows its full text when it truncates, a quiet
// stat and the toggle pill.
import React, { useEffect, useRef, useState } from 'react';
import { DataTableCell } from '../../ui/data-display/DataTable.tsx';
import { Checkbox } from '../../ui/switches-controls/Checkbox.tsx';
import { cn } from '../../lib/utils.ts';
import { Icon } from '../../styles/Icons.tsx';
import type { FilterOption, HeaderFilterSpec } from '../../ui/shared/table/HeaderFilter.tsx';
import { ROW_PRESS_GUARD } from '../../ui/shared/table/cellKeys.ts';
import { TABLE_SELECT_COLUMN_WIDTH } from '../../ui/shared/table/Table.tsx';
import { TruncatedText } from '../../sdk/patterns/truncated-text/TruncatedText.tsx';
import { Tooltip } from '../../ui/tooltip/Tooltip.tsx';
import type { EvalRun } from './evalRunModel.ts';
import { chipOf, runLabelledName } from './experimentStats.ts';
import { EVAL_CODE_STYLE } from './EvalBits.tsx';
import { fill } from '../shared/evalFormat.ts';
import { ADK_EVAL_SELECT_ROW } from '../../copy.ts';

/**
 * Row classes every eval table shares: separators only and a focus ring inside the row. The row's hover layer is
 * `DataTableRow`'s own (keep it on: the row opens something); its text keeps its ink.
 */
export const ROW_CLASS =
  '!border-ui-on-surface-low cursor-pointer focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ui-on-surface';

/**
 * Prefetches row details after dwelling on hover (`dwellMs`) so quick sweeps over a table never trigger
 * unnecessary requests, and prefetches immediately when the row itself receives keyboard focus.
 */
export function useHoverPrefetch(onPrefetch?: () => void, dwellMs = 80) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fnRef = useRef(onPrefetch);
  useEffect(() => {
    fnRef.current = onPrefetch;
  }, [onPrefetch]);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => clearTimer, []);

  return {
    onPointerEnter: () => {
      if (!fnRef.current) return;
      clearTimer();
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        fnRef.current?.();
      }, dwellMs);
    },
    onPointerLeave: () => {
      clearTimer();
    },
    onFocus: (e: React.FocusEvent) => {
      if (e.target === e.currentTarget) fnRef.current?.();
    },
  };
}

/**
 * A focusable row that opens on click or Enter; `focused` lets a truncated title show its tooltip. Pass `onClick`
 * on the row itself (`onClick={open.onClick} {...open.props}`), so the row reads as one that acts.
 */
export function useRowOpen(onOpen: () => void, onPrefetch?: () => void) {
  const [focused, setFocused] = useState(false);
  const prefetch = useHoverPrefetch(onPrefetch);
  return {
    focused,
    onClick: onOpen,
    props: {
      tabIndex: 0,
      ...(onPrefetch
        ? { onPointerEnter: prefetch.onPointerEnter, onPointerLeave: prefetch.onPointerLeave }
        : {}),
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      },
      onFocus: (e: React.FocusEvent) => {
        if (e.target === e.currentTarget) {
          setFocused(true);
          prefetch.onFocus(e);
        }
      },
      onBlur: () => setFocused(false),
    },
  };
}

/**
 * A header filter over one URL value (`status=regressed`, `harnessName=…`): the menu checks at most one option, a new pick
 * replaces the old one, and Clear (or unchecking the pick) sets the value back to `all`. Options with no rows are left out.
 */
export function singlePickFilter(
  id: string,
  label: string,
  value: string,
  options: readonly FilterOption[],
  onPick: (value: string) => void,
  all = 'all',
): HeaderFilterSpec {
  const picked = new Set(value === all ? [] : [value]);
  return {
    id,
    label,
    options: options.filter((o) => (o.count ?? 0) > 0 || picked.has(o.id)),
    picked,
    onChange: (next) => {
      const added = [...next].find((v) => !picked.has(v));
      onPick(added ?? (next.size ? [...next][0] : all));
    },
  };
}

/**
 * A column's header filter when it has something to pick: a filter whose every option counts 0 draws no funnel (an empty
 * menu helps no one); a filter with fields (a range, `form`) always draws one. Pass the result as a kit column's `filter`.
 */
export const pickableFilter = (filter: HeaderFilterSpec | undefined): HeaderFilterSpec | undefined =>
  filter && (filter.form || filter.options.length > 0) ? filter : undefined;

/**
 * A run's candidate cell content: the candidate's display name on one line, truncated.
 * Baseline lives only in Compare and Saved experiments (eval-runs spec), never as a pill on a run row.
 */
export const RunName: React.FC<{ exp: EvalRun; label?: string | null }> = ({ exp, label }) => (
  <span className="flex min-w-0 items-center gap-2">
    <TruncatedText text={runLabelledName(exp, label)} focusable={false} className="min-w-0 flex-1" />
  </span>
);

/**
 * A change as Body M words in ink: "+0.04", "−0.12", "±0". When `significant`, a 16px
 * arrow in the status color leads the figure; otherwise the figure stands alone. `approx` adds the ≈ mark.
 */
export const DeltaText: React.FC<{ id?: string; change: number | null | undefined; significant: boolean; tooltip?: string; approx?: string }> = ({
  id,
  change,
  significant,
  tooltip,
  approx,
}) => {
  const chip = chipOf(change, significant);
  const body = (
    <span id={id} data-state={chip.state} className="inline-flex items-center gap-1 whitespace-nowrap body-medium tabular-nums text-ui-on-surface">
      {(chip.state === 'up' || chip.state === 'down') && (
        <Icon size={16} className={chip.state === 'up' ? 'text-ui-positive' : 'text-ui-error'} aria-hidden>
          {chip.state === 'up' ? 'arrow_upward' : 'arrow_downward'}
        </Icon>
      )}
      {chip.text}
      {approx && (
        <span data-approx aria-label={approx}>
          ≈
        </span>
      )}
    </span>
  );
  const tip = [tooltip, approx].filter(Boolean).join('. ');
  return tip ? (
    <Tooltip content={tip}>
      <span className="inline-flex">{body}</span>
    </Tooltip>
  ) : (
    body
  );
};

/**
 * The row's checkbox: its click, Enter and Space never open the row; the row keys still reach the table (review
 * wave2-frames-tables FT-01). The box sits on the page's left edge.
 */
export const RowCheckbox: React.FC<{ id: string; checked: boolean; onChange: () => void; title: string }> = ({ id, checked, onChange, title }) => (
  <DataTableCell data-col="select" className="py-0" {...ROW_PRESS_GUARD}>
    <Checkbox id={id} checked={checked} onChange={onChange} aria-label={fill(ADK_EVAL_SELECT_ROW, { title })} className="-ml-2" />
  </DataTableCell>
);

/** The checkbox column's width, px, its padding included: the kit's (`TABLE_SELECT_COLUMN_WIDTH`), 44px as before the kit. */
export const ROW_CHECKBOX_WIDTH = TABLE_SELECT_COLUMN_WIDTH;

/** Code-font text at Body S: a revision, a path. */
export const Code: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => (
  <span className={cn('text-[13px] leading-5', className)} style={EVAL_CODE_STYLE}>
    {children}
  </span>
);

/**
 * A 28px toggle pill (Diff, a filter): ink words, the selected-filter accent container when pressed.
 * With `expanded` it is a disclosure instead: `aria-expanded` over `controls`, a trailing chevron, no selected fill.
 */
export const TogglePill: React.FC<{
  id: string;
  pressed?: boolean;
  expanded?: boolean;
  controls?: string;
  onToggle: () => void;
  children: React.ReactNode;
  className?: string;
}> = ({ id, pressed = false, expanded, controls, onToggle, children, className }) => (
  <button
    id={id}
    type="button"
    {...(expanded === undefined ? { 'aria-pressed': pressed } : { 'aria-expanded': expanded, 'aria-controls': controls })}
    onClick={onToggle}
    className={cn(
      'ui-state-layer relative inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 body-small text-ui-on-surface',
      pressed && expanded === undefined ? 'bg-ui-accent-container' : 'bg-ui-on-surface-low',
      'focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface',
      className,
    )}
  >
    {children}
    {expanded !== undefined && (
      <Icon size={16} aria-hidden className="text-ui-on-surface-variant">
        {expanded ? 'expand_less' : 'expand_more'}
      </Icon>
    )}
  </button>
);

