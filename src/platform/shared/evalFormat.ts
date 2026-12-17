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

// Number formats the Eval runs page and the archetype sections share, so a score,
// a pass rate or a cost reads the same on every surface.
import type React from 'react';
import { CODE_FONT_FAMILY } from '../../ui/code/codeFont.ts';
export const EVAL_CODE_STYLE: React.CSSProperties = { fontFamily: CODE_FONT_FAMILY };

/** A 0–1 score with two decimals: "0.86". */
export const formatScore = (score: number | undefined) => (score === undefined || Number.isNaN(score) ? '–' : score.toFixed(2));

/** A 0–1 rate as a whole percent: "83%". */
export const formatPercent = (rate: number) => (Number.isNaN(rate) ? '–' : `${Math.round(rate * 100)}%`);

/** Fills `{key}` placeholders in a copy string. */
export const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (m, key: string) => (key in values ? String(values[key]) : m));

