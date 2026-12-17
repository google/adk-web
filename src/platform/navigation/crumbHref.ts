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
 * The router paths the top bar's links build (`AccAgentBreadcrumb`'s crumbs and Back, `AccBarLockup`), so a crumb's href,
 * the lockup's and Back's way up land on the same address `useAdkNavigate` would.
 */
import type React from 'react';
import { deployTargetOf } from '../core/state.ts';

/** Where a bar link goes: an ADK route and the query patch `useAdkNavigate` takes (an empty value drops the key). */
export interface BarTarget {
  route: string;
  query: Record<string, string>;
}

/** The router path of a link's target: the one `useAdkNavigate` lands on from the page of agent `app`. */
export const pathOf = (params: URLSearchParams, to: BarTarget, app: string): string => deployTargetOf(to.route, params, to.query, app);

/** Whether a recorded page is the one at `to` (a router path and its query, as `pathOf` builds it). */
export const samePage = (page: { path: string; search: string } | undefined, to: string): boolean => {
  if (!page) return false;
  const at = to.indexOf('?');
  const query = (search: string) => [...new URLSearchParams(search)].map(([k, v]) => `${k}=${v}`).sort().join('&');
  return page.path === (at < 0 ? to : to.slice(0, at)) && query(page.search) === query(at < 0 ? '' : to.slice(at));
};

/** A plain primary click navigates in place; a modified or middle click follows the href (a new tab). */
export const plainClick = (e: React.MouseEvent) => !e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
