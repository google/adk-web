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

// The series behind a Key metrics card's change: what its sparkline draws and what each point says when the pointer
// skims it. No React here: the models that build a status import it.
import { accSparkPoint } from '../../../copy.ts';

/**
 * What a change's sparkline draws (a trend shows as a graph on the right, consistently across all the key metrics
 * cards): the values behind the figure and its basis, oldest first (this month's days, the last 14 days,
 * the dataset's runs), and what they are for assistive tech ("Trend: this month, by day"). A builder sets it only from a
 * series its owner already holds (the trend owner's daily series, the eval store's runs), never from a figure and its
 * basis alone.
 */
export interface StatusSeries {
  values: readonly number[];
  label: string;
  /**
   * Each value in words, one per value: its day or its run, then the value as the card writes its figure ("Nov 7: 712M",
   * "Gemini 4.0: 75%"). The sparkline's skim says them: the tooltip on the point under the pointer, and each point's
   * accessible name.
   */
  points: readonly string[];
}

/**
 * The calendar day `back` days before `end`'s, in a point's words: "Nov 7". By the calendar, never by 24-hour steps, so
 * a 25-hour day (a clock change) names no day twice.
 */
const dayBefore = (end: number, back: number) => {
  const d = new Date(end);
  d.setDate(d.getDate() - back);
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric' });
};

/** Format an ISO bucket date ("Nov 7") cleanly, falling back to `dayBefore` relative to `end`. */
const bucketDayLabel = (start: string | undefined, end: number, back: number): string => {
  if (start) {
    const ms = Date.parse(start);
    if (Number.isFinite(ms)) return new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  }
  return dayBefore(end, back);
};

/** Build a sparkline series directly from `(start, value)` buckets; requires at least 3 points. */
export const statusBucketSeries = (
  buckets: readonly { start?: string; value: number }[],
  label: string,
  format: (v: number) => string,
  end: number,
): StatusSeries | undefined => {
  if (buckets.length < 3) return undefined;
  return {
    values: buckets.map((b) => b.value),
    label,
    points: buckets.map((b, i) => accSparkPoint(bucketDayLabel(b.start, end, buckets.length - 1 - i), format(b.value))),
  };
};
