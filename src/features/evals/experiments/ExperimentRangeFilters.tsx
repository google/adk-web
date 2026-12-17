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

// The runs table's numeric and date filters: score, cost and tokens per trial, and the start day. Each is the
// header filter of the column it filters (replacing the "More filters" pill and panel):
// the funnel opens a float with its fields, and the URL holds what they set (`experimentFilters.ts`).
import React, { useState } from 'react';
import { cn } from '../../../lib/utils.ts';
import { formFilter, type HeaderFilterSpec } from '../../../ui/shared/table/HeaderFilter.tsx';
import { fill } from '../../../platform/shared/evalFormat.ts';
import { parseRange, type DateRange, type Range } from './experimentFilters.ts';
import {
  ADK_EXP_FILTER_FROM,
  ADK_EXP_FILTER_FROM_DAY,
  ADK_EXP_FILTER_HIGHEST,
  ADK_EXP_FILTER_LOWEST,
  ADK_EXP_FILTER_MAX,
  ADK_EXP_FILTER_MIN,
  ADK_EXP_FILTER_TO_DAY,
  ADK_EXP_FILTER_UNTIL,
  adkExpDaysWords,
  adkExpRangeWords,
} from '../../../copy.ts';

const FIELD =
  'h-9 w-full rounded-small border border-transparent bg-ui-surface-dim px-3 body-medium tabular-nums text-ui-on-surface focus:border-ui-on-surface focus:outline-none';

/** A number field that keeps what is typed ("0.") and sets the URL once it reads as a number or is empty. */
const NumberField: React.FC<{
  id: string;
  label: string;
  value: number | null;
  step: number;
  onValue: (v: number | null) => void;
}> = ({ id, label, value, step, onValue }) => {
  const [draft, setDraft] = useState(value === null ? '' : String(value));
  const [seen, setSeen] = useState(value);
  // A change from elsewhere (Clear, the back button) replaces the draft, during render.
  if (seen !== value) {
    setSeen(value);
    if (parseRange(draft).min !== value) setDraft(value === null ? '' : String(value));
  }
  return (
    <input
      id={id}
      type="number"
      inputMode="decimal"
      step={step}
      min={0}
      aria-label={label}
      value={draft}
      onChange={(e) => {
        setDraft(e.target.value);
        const parsed = parseRange(e.target.value).min;
        if (e.target.value.trim() === '' || parsed !== null) onValue(parsed);
      }}
      className={cn(FIELD, 'text-right')}
    />
  );
};

/** A field's visible label (Body S muted) over the field, the two as one unit. */
const Labeled: React.FC<{ label: string; htmlFor: string; children: React.ReactNode }> = ({ label, htmlFor, children }) => (
  <div className="flex min-w-0 flex-1 flex-col gap-1">
    <label htmlFor={htmlFor} className="body-small text-ui-on-surface-variant">
      {label}
    </label>
    {children}
  </div>
);

/** A number column's range as its header filter: Lowest and Highest side by side in the funnel's float. */
export function rangeHeadFilter(opts: {
  id: string;
  /** The fields' id prefix, unique on the page (the funnel's id): `<fieldId>-min`, `<fieldId>-max`. Default `id`. */
  fieldId?: string;
  label: string;
  range: Range;
  step: number;
  /** How a bound reads in the funnel's name and hover card ("$0.05", "12,000"). */
  format?: (n: number) => string;
  onRange: (r: Range) => void;
}): HeaderFilterSpec {
  const { id, label, range, step, onRange } = opts;
  const f = opts.fieldId ?? id;
  const format = opts.format ?? String;
  const set = range.min !== null || range.max !== null;
  return formFilter(id, label, {
    picks: set ? [adkExpRangeWords(range.min === null ? null : format(range.min), range.max === null ? null : format(range.max))] : [],
    onClear: () => onRange({ min: null, max: null }),
    body: (
      <div role="group" aria-label={label} className="flex w-56 items-end gap-2">
        <Labeled label={ADK_EXP_FILTER_MIN} htmlFor={`${f}-min`}>
          <NumberField id={`${f}-min`} label={fill(ADK_EXP_FILTER_LOWEST, { name: label })} value={range.min} step={step} onValue={(min) => onRange({ ...range, min })} />
        </Labeled>
        <Labeled label={ADK_EXP_FILTER_MAX} htmlFor={`${f}-max`}>
          <NumberField id={`${f}-max`} label={fill(ADK_EXP_FILTER_HIGHEST, { name: label })} value={range.max} step={step} onValue={(max) => onRange({ ...range, max })} />
        </Labeled>
      </div>
    ),
  });
}

/** The start day as its header filter: From and To days, one over the other, in the funnel's float. */
export function daysHeadFilter(opts: {
  id: string;
  /** The fields' id prefix, unique on the page (the funnel's id): `<fieldId>-from`, `<fieldId>-to`. Default `id`. */
  fieldId?: string;
  label: string;
  days: DateRange;
  /** How a day reads in the funnel's name and hover card ("Nov 1"). */
  format?: (day: string) => string;
  onDays: (d: DateRange) => void;
}): HeaderFilterSpec {
  const { id, label, days, onDays } = opts;
  const f = opts.fieldId ?? id;
  const format = opts.format ?? String;
  const set = days.from !== null || days.to !== null;
  return formFilter(id, label, {
    picks: set ? [adkExpDaysWords(days.from === null ? null : format(days.from), days.to === null ? null : format(days.to))] : [],
    onClear: () => onDays({ from: null, to: null }),
    body: (
      <div role="group" aria-label={label} className="flex w-56 flex-col gap-3">
        <Labeled label={ADK_EXP_FILTER_FROM} htmlFor={`${f}-from`}>
          <input
            id={`${f}-from`}
            type="date"
            aria-label={ADK_EXP_FILTER_FROM_DAY}
            value={days.from ?? ''}
            onChange={(e) => onDays({ ...days, from: e.target.value || null })}
            className={FIELD}
          />
        </Labeled>
        <Labeled label={ADK_EXP_FILTER_UNTIL} htmlFor={`${f}-to`}>
          <input
            id={`${f}-to`}
            type="date"
            aria-label={ADK_EXP_FILTER_TO_DAY}
            value={days.to ?? ''}
            onChange={(e) => onDays({ ...days, to: e.target.value || null })}
            className={FIELD}
          />
        </Labeled>
      </div>
    ),
  });
}
