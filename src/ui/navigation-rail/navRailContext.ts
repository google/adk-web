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

// The rail's shared context and reveal classes: a leaf module, so NavRail and NavRailListItem both import it
// without importing each other.
import React from 'react';

// Asymmetric opacity reveal for elements that should FADE in once the rail has
// opened up room for them — trailing content (pins, badges, counts, timestamps,
// the ⋮ menu), section labels, the wordmark, etc. (Top-level item LABELS do NOT
// use this — they sit at full opacity and are clip-revealed by the width; see
// NavRailListItem.)
//
// The rail's WIDTH animates over 200ms on emphasized-decelerate, a strong
// ease-out (see the <nav> `transition-[width]` in NavRail.tsx).
// If these elements simply faded in over the same 200ms, they'd become
// visible while the rail was still narrow — appearing cramped and overlapping
// the nav item labels before there's room for them. To prevent that, the reveal
// is intentionally asymmetric and coordinated with the width animation:
//   • Expanding  → WAIT for the width to open up room (delay), THEN fade in.
//   • Collapsing → fade out IMMEDIATELY (no delay, faster) so the content is
//     gone before the rail finishes narrowing and can never overlap.
// The 100ms delay + 100ms fade on the strong ease-out lands the fade-in in the
// back half of the 200ms width animation (finishing as the width settles), by
// which point the front-loaded emphasized-decelerate width is ~90% open —
// comfortably clear of the icons.
export const navRailRevealClasses = (expanded: boolean): string =>
  expanded
    ? 'opacity-100 transition-opacity ease-[cubic-bezier(0.23,1,0.32,1)] duration-100 delay-100'
    : 'opacity-0 transition-opacity ease-out duration-100 delay-0';

// Trailing content (PREVIEW badges, counts, pins, ⋮ menus, timestamps) fades in
// only once the rail has NEARLY finished expanding — AFTER the nav item label
// has been revealed and the right edge has moved out to make room, so wide
// trailing labels never overlap the item label. A CSS *animation* is used (not a
// transition) because the trailing slot often MOUNTS FRESH on expand (e.g. the
// PREVIEW badge is `trailingContent={isNavExpanded ? … : undefined}`), and a
// transition would not animate on mount — it would pop in instantly. Applied in
// NavRailListItem; see the keyframe in index.css.
export const NAV_RAIL_TRAILING_FADE_IN_CLASS = 'nav-rail-trailing-fade-in';

export const NavRailContext = React.createContext<{ 
    selectedStyle?: 'tonal' | 'workspace' | 'project';
    isExpanded?: boolean;
}>({});
