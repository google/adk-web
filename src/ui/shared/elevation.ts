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

// The ACC elevation ladder: levels, each with one edge treatment (not a
// hairline on one raised surface and a shadow on another). UI kit elevation is one ambient glow (0 0 20px) in the
// theme-aware "Elevation/1" and "Elevation/2" colors (colors-ge.ts: 4% / 11%
// black in light, 28% / 40% in dark), wrapped by the `shadow-ui-*` utilities
// in index.html. Rules: ../AGENTS.md "Elevation: one ladder". Guard:
// __tests__/elevation.test.ts.
//
//   level 0  The page (`surface`: the content canvas, one step above the base
//            behind the nav; accShellGeometry.ts).
//            In-page content stays flat on it: thread cards, option cards and
//            tiles, rows. No edge, no shadow and no outline: a card is a tonal
//            fill (accCard.ts), and hover is a state layer, not a lift.
//   level 1  Docked panels: the floating settings panel, the canvas card, the
//            Playground's panel, and a chat box in the page with nothing
//            scrolling under it (Home, New agent: ACC_COMPOSER_INPAGE).
//            `surface-bright` and the raised edge (a 1px on-surface-low
//            hairline that takes no room), no shadow.
//   level 2  Floats over the page: the Playground's chat box, toolbars, hint chips, a
//            dragged row. `surface-bright`, the same raised edge, and glow 1.
//            The chat box shares the right panel's surface and edge; only
//            its glow differs, because the thread scrolls under it.
//            UI kit menus (`menu/Menu`) sit at glow 1 on their own.
//   level 3  Overlays on a float or on the app preview: comment pins and
//            popovers, the lightbox image, the canvas Settings popover. Glow 2.
//
// Every level above the page shares the one edge, so a raised surface always
// shows where it ends, on any content; the glow alone says how high it sits.

export const ACC_ELEVATION = {
  float: 'shadow-ui-1',
  overlay: 'shadow-ui-2',
} as const;

/**
 * The raised edge, the one edge treatment of every level above the page: a 1px on-surface-low hairline drawn on an
 * `::after` layer over the content, so like Figma's inside stroke it takes no room (content keeps its exact inset),
 * and edge-to-edge content (a preview, charts, the canvas toolbar) can't paint over it the way it covered an inset
 * outline. `isolate` keeps the layer's z-index inside the surface. Needs a corner radius on the surface itself.
 */
export const ACC_RAISED_EDGE =
  'relative isolate after:pointer-events-none after:absolute after:inset-0 after:z-50 after:rounded-[inherit] after:border after:border-ui-on-surface-low';

/** The levels as surfaces (see the ladder above). Level 3 is `ACC_ELEVATION.overlay` on a level 2 surface. */
export const ACC_LEVEL = {
  /** Level 0: the page. */
  page: 'bg-ui-surface',
  /** Level 1: docked panels (settings panel, canvas card). */
  docked: `bg-ui-surface-bright ${ACC_RAISED_EDGE}`,
  /** Level 2: floats (chat box, toolbars, a dragged row). */
  float: `bg-ui-surface-bright ${ACC_RAISED_EDGE} ${ACC_ELEVATION.float}`,
} as const;

/** A floating surface (level 2): bright fill, the raised edge, glow 1. */
export const ACC_FLOAT_SURFACE = ACC_LEVEL.float;

/**
 * A float that has to stand apart from the content under it (a canvas
 * toolbar): the UI kit inverse surface, the tooltip's colors (black in
 * light, white in dark), at elevation 1 with no stroke. `ui-inverse`
 * (index.css) flips the on-surface roles and state layers inside it, so its
 * UI kit controls need no overrides.
 */
export const ACC_FLOAT_SURFACE_INVERSE = `ui-inverse bg-ui-tooltip-surface ${ACC_ELEVATION.float}`;

/**
 * The canvas card and the floating settings panel (Figma "[26] Studio Explorations" 1974:213071): level 1, the
 * raised edge with no glow. Kept as its own name for the frames that already use it.
 */
export const ACC_CANVAS_CARD_STROKE = ACC_RAISED_EDGE;

