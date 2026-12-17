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

// The in-page card, flat on the page (level 0 of the elevation ladder, accElevation.ts): one look for every card on
// the ADK pages.
// Guard: __tests__/cardSurface.test.ts.

/**
 * A card's edge: the UI kit low-emphasis border toned down for cards (`--acc-card-edge` in index.css: on-surface-low at
 * 75% in light, black 6%; at 50% in dark, white 6%), a 1px hairline inside the card's edge. An inset ring, so it takes no room: padding, content and every
 * measured layout keep their inset. Not elevation, and not a state: cards stay flat, and a state outline (picked,
 * selected) draws over it.
 */
export const ACC_CARD_EDGE = 'ring-1 ring-inset ring-[color:var(--acc-card-edge)]';

/**
 * A card's surface (a brighter surface color than the canvas, with the UI kit's border treatment): surface-bright, one step above the canvas the panel shares (#FFF on
 * #FDFCFC in light, #1F1F1F on #171717 in dark), and the edge, which is what sets a light card off its canvas. No shadow.
 * Each card sets its own corners and padding. Inside it the normal ladder holds (index.css), so a fill inside a card is
 * `ACC_CARD_INSET_FILL`.
 */
export const ACC_CARD_SURFACE = `bg-ui-surface-bright ${ACC_CARD_EDGE}`;

/**
 * A fill inside a card (a template's prompt bubble, a command row, a selected row): the tonal fill, one step under the
 * card in both themes (#F2F0F0 on #FFF; #171717 on #1F1F1F, the ladder a bright card restores). Never `bg-ui-surface`,
 * which matches the canvas, nearly white on a white card.
 */
export const ACC_CARD_INSET_FILL = 'bg-ui-surface-dim';

/** The card's fill as a color, for marks that knock out to it (a chart's hover dot ring). */
export const ACC_CARD_FILL = 'var(--sys-color-surface-bright)';

/**
 * The dotted stage under a graph or a canvas (the agent graph on Inspect and in the Playground canvas card, the harness
 * canvas builder): the page canvas's color in every host (`--acc-stage-surface` in index.css, #FDFCFC light, #171717
 * dark) under a 16px grid of on-surface-low dots. One owner, so the stage never paints two colors on two pages;
 * `bg-ui-surface` would follow the dark ladder of whatever layer holds it.
 */
export const ACC_DOTTED_STAGE =
  'bg-[color:var(--acc-stage-surface)] [background-image:radial-gradient(var(--sys-color-on-surface-low)_1px,transparent_1px)] [background-size:16px_16px]';

/**
 * The inset block inside a section card (a card never holds a card): a deployment's opened
 * details: the inset fill, 16px padding, and corners concentric with the card's
 * (`.acc-card-inset-corner` in index.css: the card corner token less 24px, never under 0; at C10 24px that is square).
 */
export const ACC_CARD_INSET_BLOCK = `${ACC_CARD_INSET_FILL} acc-card-inset-corner p-4`;

/**
 * A line between two blocks inside a card (the Contract document's sections): 1px in the
 * card's own edge tone (`--acc-card-edge`, as the Key metrics card's cell dividers), never the full on-surface-low a
 * divider between regions takes, so the card draws one hairline tone inside and out. On the block's top edge across its
 * width, which is the content's, as a `::before` layer that takes no room (`DIVIDER_ABOVE`'s construction). The one
 * owner of a hairline inside a card (guard: `__tests__/dividers.test.tsx`).
 */
export const ACC_CARD_DIVIDER_ABOVE =
  "relative before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:h-px before:bg-[color:var(--acc-card-edge)] before:content-['']";

/**
 * A vertical line between two side-by-side sections inside a card (the Development lifecycle's ring and stage items):
 * 1px in the card's own edge tone (`--acc-card-edge`), on the second section's start edge
 * from top to bottom of the card's content, as a `::before` layer that takes no room.
 */
export const ACC_CARD_DIVIDER_START =
  "relative before:pointer-events-none before:absolute before:inset-y-0 before:start-0 before:w-px before:bg-[color:var(--acc-card-edge)] before:content-['']";

/** A card that acts, drawn without `ui-state-layer`: hover paints the state layer over the fill and under the content. */
export const ACC_CARD_STATE_LAYER = [
  'relative isolate',
  "after:pointer-events-none after:absolute after:inset-0 after:-z-10 after:rounded-[inherit] after:content-['']",
  'after:transition-colors after:duration-short3 after:ease-standard hover:after:bg-ui-state-hover active:after:bg-ui-state-pressed',
].join(' ');

/**
 * A button on a card: the outlined button in both themes (no fill, a hairline, full-ink label, the state layer on
 * hover), the card's edge in the same on-surface-low. Spread it on `<Button>`. No accent: a page keeps its one.
 */
export const ACC_CARD_BUTTON = { variant: 'tonal-kit', size: 'ui-small', className: '!bg-transparent border border-ui-on-surface-low' } as const;

// ── One card anatomy for the whole site ──────────────────────────────────────────────────────────────────────────
// A card is a header over a content area. The header is the title, with an optional leading glyph or status mark
// centred on the title's first line and an optional trailing action. The content is rows, a table, a chart or one
// figure. Two type styles per card: the title, and Body M for everything else (ink for content and values, muted for
// secondary words). A third style only where one number is the card's point (`ACC_CARD_FIGURE`).

/**
 * The card frame: the card surface, the card corner token (`rounded-card`: baked at UI kit large-max 24px per C10,
 * `--acc-card-corner`) and 16px on every side, header over content 12px apart. Every in-page card on every page takes
 * it, the status cards' frame too (`ACC_STATUS_CARD`), so cards of one weight share their corners and padding.
 */
export const ACC_CARD = `${ACC_CARD_SURFACE} flex min-w-0 flex-col gap-3 rounded-card p-4`;

/** The header row: a leading glyph or mark (in a slot one title line tall), the title, then any trailing action at the end. */
export const ACC_CARD_HEADER = 'flex min-h-5 min-w-0 items-start gap-2';

/** The slot that centres a leading glyph or status mark on the title's first line (Icons rule 2b). */
export const ACC_CARD_LEAD = 'flex h-5 shrink-0 items-center';

/** Type style 1, the card title: Emphasized Body M in ink. */
export const ACC_CARD_TITLE = 'body-medium-emphasized text-ui-on-surface';

/** Type style 2, the card's content: Body M in ink. */
export const ACC_CARD_TEXT = 'body-medium text-ui-on-surface';

/** Type style 2 for secondary words (a detail, a value's unit, a gate): Body M muted. Same style, quieter ink. */
export const ACC_CARD_MUTED = 'body-medium text-ui-on-surface-variant';

/** The optional third style, only for a card whose point is one number: Headline S. */
export const ACC_CARD_FIGURE = 'headline-small tabular-nums text-ui-on-surface';

/** A list inside a card: single-line rows with no dividers; a row that acts adds `ACC_ROW_HOVER` and `ACC_ROW_BLEED` (its text on the card's axis, its fill 8px past it). */
export const ACC_CARD_LIST = 'flex min-w-0 flex-col';

/** One list cell: one line, 40px, its label first and any value at the end. */
export const ACC_CARD_ROW = 'flex min-h-10 w-full min-w-0 items-center gap-3 text-left';
