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
 * A portal target at the bottom of the nav rail, above the profile row.
 *
 * `NavRail` mounts the slot in both rail states and registers it here; a page
 * portals its own chrome into it (presenter controls, say) and
 * falls back to its own placement while `useNavRailFooterSlot()` returns null
 * (a surface without a rail). The slot is remounted on every expand/collapse,
 * so `expanded` is always current for the element you get.
 */
interface NavRailFooterSlot {
  el: HTMLElement;
  /** Expanded rail: 272px of room. Collapsed: a 36px column. */
  expanded: boolean;
}

/** Mounted slots, newest last; the newest one wins. */
const slots: HTMLElement[] = [];
let current: NavRailFooterSlot | null = null;

const publish = () => {
  const el = slots[slots.length - 1] ?? null;
  if (el === (current?.el ?? null)) return;
  current = el ? { el, expanded: el.dataset.navRailFooterSlot !== 'collapsed' } : null;
};

/** Ref callback (React 19, with cleanup) for the slot element in `NavRail`. */
export const registerNavRailFooterSlot = (el: HTMLElement | null) => {
  if (!el) return;
  slots.push(el);
  publish();
  return () => {
    const i = slots.indexOf(el);
    if (i >= 0) slots.splice(i, 1);
    publish();
  };
};
