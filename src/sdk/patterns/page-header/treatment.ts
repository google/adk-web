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

// A treatment contract (`testing/treatment.ts`, `TreatmentContract`), matched structurally where `checkTreatment`
// reads it: patterns may not import the testing tier.

const WHY_ONE_STYLE =
  '[one header style] Design spec ("Use a single text style in the header"): a scope after the title takes the title type and ink; nothing in the h1 sets a type role or muted ink of its own';
const WHY_NO_LEAD =
  '[no page lead] Design spec ("Avoid subtitles as much as possible"): no sentence or subtitle under the title; the one line allowed is an object page lockup byline ([extension details]), inside the lockup beside its tile';

const WHY_MANAGE_IN_MORE =
  '[manage in more] design spec, on an extension page ("Put this action in the overflow menu", and settings "should also be put in the overflow menu"): a header keeps Remove, Delete and Settings in its More menu; no labeled control in the header row says them';

const byId = (id: string): HTMLElement | null => (id && typeof document !== 'undefined' ? document.getElementById(id) : null);
/** Controls in the header row: their words and glyphs are theirs, not a line under the title. */
const HEADER_CONTROL = 'button, a, [role="button"], [role="combobox"], [role="menu"], [role="tooltip"], [role="search"], input';
/**
 * The header's controls cluster at the title line's end (`PageFrameHeader`): what stands there is the page's controls
 * and their state (a filter readout with its Clear, a freshness line), on the title's line, never a lead under it.
 */
const HEADER_CONTROLS_SLOT = '[data-adk-header-controls]';
/** A type role or muted ink a title's words must not set: the title's Headline L is the header's one style. */
const OWN_STYLE = /^(display|headline|title|body|label)-|^text-ui-on-surface-variant$/;
/**
 * The header with this id draws its title in one style: no element inside the title (`page-header-title`) sets a type
 * role or muted ink. The Builder Home hero (`data-adk-page-hero`) is its own lockup and is left out.
 */
export const oneHeaderStyle = (id: string): boolean => {
  const root = byId(id);
  if (!root) return false;
  const title = root.querySelector('[data-sdk-part="page-header-title"]');
  if (!title || title.matches('[data-adk-page-hero]')) return true;
  return [...title.querySelectorAll('*')].every((el) => !(el.getAttribute('class') ?? '').split(/\s+/).some((t) => OWN_STYLE.test(t)));
};
/**
 * The header with this id draws no lead: no paragraph and no muted line in it, apart from an object page's lockup byline,
 * which sits in the lockup (`page-header-lockup`) in the title's text column, right after the h1. That byline is the
 * lockup form's own line (the object's publisher and tagline beside its tile), not a lead for the page. The hero's
 * scope (Builder Home) is the hero's own and is left out, and so is the controls cluster at the line's end
 * (`HEADER_CONTROLS_SLOT`).
 */
export const noPageLead = (id: string): boolean => {
  const root = byId(id);
  if (!root) return false;
  // A glyph (an icon font span or an svg) is a mark, not a line; a control's words are the control's.
  const lines = [...root.querySelectorAll<HTMLElement>('p, [class~="text-ui-on-surface-variant"]')]
    .filter((el) => !el.closest('[data-adk-page-hero], [data-sdk-part="page-header-title"], [data-adk-page-scope]'))
    .filter((el) => !/(^|\s)(?:ui-symbols|material-symbols-outlined|material-symbols-rounded)(\s|$)/.test(el.getAttribute('class') ?? '') && el.tagName !== 'svg');
  return lines.every((el) => {
    if (!el.matches('[data-sdk-part="page-header-byline"]')) return el.closest(HEADER_CONTROL) !== null || el.closest(HEADER_CONTROLS_SLOT) !== null;
    const lockup = el.closest('[data-sdk-part="page-header-lockup"]');
    return !!lockup && el.previousElementSibling?.matches('[data-sdk-part="page-header-title"]') === true;
  });
};

/** Words of an act that manages the object itself: it goes in the header's More menu, never on a labeled control. */
export const MANAGE_WORDS = /\b(remove|delete|uninstall|settings)\b/i;
/** The words a control shows: its text outside glyphs (an icon is `aria-hidden`) and outside its tooltip. */
const shownText = (el: Element): string =>
  [...el.childNodes]
    .map((n) =>
      n.nodeType === 3 ? (n.textContent ?? '') : n instanceof Element && n.getAttribute('aria-hidden') !== 'true' && !n.matches('[role="tooltip"]') ? shownText(n) : '',
    )
    .join('');
/**
 * The header with this id keeps its object's destructive and settings acts in More: no labeled
 * button or link in its row shows Remove, Delete, Uninstall or Settings. An icon-only control names itself through
 * `aria-label` and shows no words, so it passes; the More menu's rows are a popup outside the row.
 */
export const manageInMore = (id: string): boolean => {
  const root = byId(id);
  if (!root) return false;
  return [...root.querySelectorAll('button, a, [role="button"]')]
    .filter((el) => !el.closest('[role="menu"], [role="dialog"], [role="tooltip"]'))
    .every((el) => !MANAGE_WORDS.test(shownText(el)));
};

/** The page header. The insets hold for a text title with no leading controls. */
export const pageHeaderTreatment = {
  pattern: 'page-header',
  parts: {
    row: [
      { kind: 'class', includes: 'pl-7', why: 'A5.03: the title starts 28px in' },
      { kind: 'class', includes: 'pr-5', why: 'A5.03 + D-59: 20px to the box, 28px to the last glyph: equal insets' },
      { kind: 'css', property: 'padding-left', expect: '28px', why: 'A5.03: 28px' },
      { kind: 'css', property: 'padding-right', expect: '20px', why: 'A5.03: 20px plus the 8px button pad' },
    ],
    title: [
      { kind: 'class', includes: 'acc-page-title', why: 'A5.01: every visible console h1 is the page title (Headline L)' },
      { kind: 'css', property: 'font-size', expect: '28px', why: 'A5.01: Headline L 28/36' },
      { kind: 'css', property: 'line-height', expect: '36px', why: 'A5.01: Headline L 28/36' },
    ],
  },
} as const;

/**
 * A full-bleed header whose title is controls (the Playground's agent and session pickers, `titleInset="control"`): the
 * row starts and ends 20px in, so a picker's 8px padding puts its text on the 28px line; the pickers keep their
 * Emphasized Body L. The root carries `data-sdk-variant="control"`.
 */
export const pageHeaderControlTreatment = {
  pattern: 'page-header',
  variant: 'control',
  parts: {
    row: [
      { kind: 'class', includes: 'pl-5', why: 'A5.03: a picker title starts 20px in, its text on the 28px line' },
      { kind: 'class', includes: 'pr-5', why: 'A5.03 + D-59: 20px to the box, 28px to the last glyph' },
      { kind: 'css', property: 'padding-left', expect: '20px', why: 'A5.03: 20px plus the picker pad' },
      { kind: 'css', property: 'padding-right', expect: '20px', why: 'A5.03: 20px plus the button pad' },
    ],
    title: [
      { kind: 'class', includes: 'body-large-emphasized', why: 'a picker title keeps Emphasized Body L' },
    ],
  },
} as const;

/**
 * A page in the 1200px column (`PageFrame`, through `PageHeaderColumn`): the header sits on the page's text axis, 4px
 * in at both ends, its row at least 36px (the controls' height), the Headline L title alone. The root
 * carries `data-sdk-variant="column"`. A prompt-length title that wraps (`wrapTitle`, clamped to two lines, or
 * `'unclamped'`, as many lines as it needs) has no row of its own: its h1 carries `data-sdk-title-wrap`.
 */
export const pageHeaderColumnTreatment = {
  pattern: 'page-header',
  variant: 'column',
  optional: ['row'],
  parts: {
    root: [
      { kind: 'class', includes: 'px-1', why: '[text axis]: the header starts and ends 4px in' },
      { kind: 'attr', name: 'id', expect: oneHeaderStyle, why: WHY_ONE_STYLE },
      { kind: 'attr', name: 'id', expect: noPageLead, why: WHY_NO_LEAD },
      { kind: 'attr', name: 'id', expect: manageInMore, why: WHY_MANAGE_IN_MORE },
      { kind: 'css', property: 'padding-left', expect: '4px', why: '[text axis]: 4px' },
      { kind: 'css', property: 'padding-right', expect: '4px', why: '[text axis]: 4px' },
    ],
    row: [
      { kind: 'class', includes: 'min-h-9', why: 'A5.02: the row holds the 36px controls on the title line' },
    ],
    title: [
      { kind: 'class', includes: 'acc-page-title', why: 'A5.01: every visible console h1 is the page title (Headline L)' },
      { kind: 'css', property: 'font-size', expect: '28px', why: 'A5.01: Headline L 28/36' },
      { kind: 'css', property: 'line-height', expect: '36px', why: 'A5.01: Headline L 28/36' },
    ],
  },
} as const;

/**
 * A centered landing hero inside `PageHeaderColumn` (`hero` prop on Home): keeps Display M (`36/44`) above the
 * column body on the text axis (`data-sdk-variant="column-hero"`).
 */
export const pageHeaderColumnHeroTreatment = {
  pattern: 'page-header',
  variant: 'column-hero',
  optional: ['row'],
  parts: {
    root: [
      { kind: 'class', includes: 'px-1', why: '[text axis]: the header starts and ends 4px in' },
      { kind: 'attr', name: 'id', expect: oneHeaderStyle, why: WHY_ONE_STYLE },
      { kind: 'attr', name: 'id', expect: noPageLead, why: WHY_NO_LEAD },
      { kind: 'attr', name: 'id', expect: manageInMore, why: WHY_MANAGE_IN_MORE },
      { kind: 'css', property: 'padding-left', expect: '4px', why: '[text axis]: 4px' },
      { kind: 'css', property: 'padding-right', expect: '4px', why: '[text axis]: 4px' },
    ],
    title: [
      { kind: 'class', includes: 'acc-page-title', why: 'Landing hero keeps Display M (36/44)' },
      { kind: 'css', property: 'font-size', expect: '36px', why: 'Landing hero: Display M 36/44' },
      { kind: 'css', property: 'line-height', expect: '44px', why: 'Landing hero: Display M 36/44' },
    ],
  },
} as const;

/**
 * A column page whose outer tab already names it (`PageFrame` `titleHidden`) but whose header row still holds
 * controls: the h1 is for screen readers only, the row keeps the text axis. The root carries
 * `data-sdk-variant="column-untitled"`.
 */
export const pageHeaderColumnUntitledTreatment = {
  pattern: 'page-header',
  variant: 'column-untitled',
  parts: {
    root: [
      { kind: 'class', includes: 'px-1', why: '[text axis]: the header starts and ends 4px in' },
      { kind: 'attr', name: 'id', expect: noPageLead, why: WHY_NO_LEAD },
      { kind: 'attr', name: 'id', expect: manageInMore, why: WHY_MANAGE_IN_MORE },
      { kind: 'css', property: 'padding-left', expect: '4px', why: '[text axis]: 4px' },
    ],
    row: [
      { kind: 'class', includes: 'min-h-9', why: 'A5.02: the row holds the 36px controls' },
    ],
  },
} as const;
