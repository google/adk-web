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

/** The left card's modes and their `?view=` values. Every mode reads and moves the one selection (`useTrajectory`). */
export type ViewMode = 'waterfall' | 'context';
export const VIEW_MODES: readonly ViewMode[] = ['waterfall', 'context'];

/** `?view=` to a mode. Legacy view params (`tree`, `story`, `timeline`, `graph`) and unknown values land on Waterfall. */
export function viewModeOf(param: string | null | undefined): ViewMode {
  return VIEW_MODES.find((m) => m === param) ?? 'waterfall';
}

/** A mode as its `?view=` value; Waterfall is the default and leaves the URL clean. */
export const viewParamOf = (mode: ViewMode): string | null => (mode === 'waterfall' ? null : mode);
