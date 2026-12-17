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

/** Number formats of the trajectory view: durations as the tree draws them (`1.40s`, `5m 03s`), whole numbers with separators. */
import { fmtTokens } from '../atif/analyze.ts';
import { fmtCost } from '../run/traceRunModel.ts';

export const fmtDur = (ms: number | null): string => {
  if (ms === null) return '';
  const s = ms / 1000;
  if (s < 59.995) return `${s.toFixed(2)}s`;
  const whole = Math.round(s);
  return `${Math.floor(whole / 60)}m ${String(whole % 60).padStart(2, '0')}s`;
};
export const fmtInt = (n: number): string => Math.round(n).toLocaleString('en-US');
export { fmtCost, fmtTokens };

/** Axis ticks of the waterfall: whole minutes past two minutes, else seconds. */
export const fmtTick = (ms: number, total: number): string => (total >= 120_000 ? `${Math.round(ms / 60_000)}m` : `${(ms / 1000).toFixed(1)}s`);

/** A unified diff from before/after, line by line: enough for a one-edit step. */
export function simpleDiff(path: string, before: string, after: string): string {
  const a = before.split('\n');
  const b = after.split('\n');
  return [`--- ${path}`, `+++ ${path}`, ...a.map((l) => `-${l}`), ...b.map((l) => `+${l}`)].join('\n');
}

/** Skip JSON pretty-printing past this length so huge tool payloads never block render. */
export const TOOL_RESULT_PRETTY_LIMIT = 100_000;

/** Pretty-print a valid JSON object/array tool result like Arguments; keep non-JSON or oversized output raw as text. */
export function formatToolResult(text: string): { code: string; language: 'json' | 'text' } {
  if (text.length <= TOOL_RESULT_PRETTY_LIMIT && /^\s*[[{]/.test(text)) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed === 'object' && parsed !== null) {
        return { code: JSON.stringify(parsed, null, 2), language: 'json' };
      }
    } catch {
      // Not valid JSON (for example "[INFO] ..." or truncated output): render raw as text.
    }
  }
  return { code: text, language: 'text' };
}
