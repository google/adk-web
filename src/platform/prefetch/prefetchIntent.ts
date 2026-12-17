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
 * What a row hands a read-ahead (`prefetch.ts`): what it opens, and the handlers it spreads. It imports only React, so
 * a surface that must stay free of the data layer (Home's A2UI catalog) can take the handlers from
 * `PrefetchIntentContext` without pulling in React Query.
 */

/** What a row opens: an agent (its app) or an extension fleet's own page. */
export type PrefetchSubject = { agent: string } | { fleet: { fleet: string; target: string } };

/** The handlers a row spreads; `ref` only on a list that reads its rows once on screen. */
export interface PrefetchProps {
  ref?: (el: HTMLElement | null) => void | (() => void);
  onPointerEnter: () => void;
  onPointerLeave: () => void;
  onFocus: () => void;
  onBlur: () => void;
}

/** A list's handlers for each row (`usePrefetchIntent`); `null` gives none. */
export type PrefetchIntent = (subject: PrefetchSubject | null) => Partial<PrefetchProps>;

