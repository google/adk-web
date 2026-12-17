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

import type { TreatmentContract } from '../../core/kernel/treatment.ts';

const tokens = (classes: string) => classes.split(/\s+/).filter(Boolean);
/** A class's state prefix: `hover:bg-x` gives `hover`, `group-hover:opacity-100` gives `group-hover`, `bg-x` gives ''. */
const variantOf = (token: string) => token.slice(0, Math.max(0, token.lastIndexOf(':')));
const utilityOf = (token: string) => token.slice(token.lastIndexOf(':') + 1);

/** No paint on the edge in any state: a fill, a border, a shadow, a ring or an outline (only `outline-none`). */
const edgeDrawsNothing = (classes: string): boolean =>
  !tokens(classes).some((token) => {
    const utility = utilityOf(token).replace(/^-/, '');
    return /^(bg|border|shadow|ring|divide|outline)(-|$)/.test(utility) && utility !== 'outline-none';
  });

/** The edge, found by its id, holds the focus mark alone: no grip element, no hover line element, no text. */
const edgeHoldsOnlyTheMark = (id: string): boolean => {
  if (!id || typeof document === 'undefined') return false;
  const el = document.getElementById(id);
  return !!el && !el.textContent?.trim() && [...el.children].every((child) => child.getAttribute('data-sdk-part') === 'split-mark');
};

/** The mark is 2px across (`w-0.5` or `h-0.5`) and nothing about it changes on hover. */
const markIsTheFocusMark = (classes: string): boolean =>
  tokens(classes).some((token) => token === 'w-0.5' || token === 'h-0.5') && !tokens(classes).some((token) => variantOf(token).includes('hover'));

/** The panes keep their axis at every width: no phone stack corners (review P3-07). */
const noPhoneCorners = (classes: string): boolean => !/(^|\s)max-sm:rounded-/.test(classes);

/**
 * The measurable facts of a resize edge (the edge shows only the resize cursor, no
 * grip, no hover line, no tooltip, and a 2px focus mark). The class and child facts run anywhere, jsdom included, so a
 * hand-built edge with a grip, a hover line or a fill fails in a unit test. The CSS facts run in a
 * real browser.
 */
export const splitTreatment = {
  pattern: 'split',
  // A page or container check fails a hand-built splitter: a focusable separator outside a split root that no SDK
  // owner (`useResize` marks its edges `data-sdk-resize`) rendered (review wave3-patterns P3-12).
  copy: '[role="separator"][tabindex]',
  parts: {
    edge: [
      { kind: 'attr', name: 'role', expect: 'separator', why: 'APG window splitter: the edge is a separator' },
      { kind: 'attr', name: 'tabindex', expect: '0', why: 'APG window splitter: a keyboard user reaches the edge with Tab' },
      { kind: 'attr', name: 'aria-controls', expect: /\S/, why: 'APG window splitter: the edge names the primary pane' },
      { kind: 'attr', name: 'title', expect: '', why: 'D-83: no tooltip on a resize edge' },
      { kind: 'class', includes: 'focus-visible:outline-none', why: 'D-83: the 2px mark replaces the focus ring' },
      { kind: 'css', property: 'cursor', expect: /^(col|row)-resize$/, why: 'D-83: the resize cursor is the one cue' },
      { kind: 'css', property: 'background-color', expect: 'rgba(0, 0, 0, 0)', why: 'D-83: the edge draws nothing at rest' },
      { kind: 'attr', name: 'style', expect: /(^|;\s*)(width|height): 4px/, why: "canon A2.10: the separator is the joined pair's 4px seam" },
      { kind: 'attr', name: 'class', expect: edgeDrawsNothing, why: 'D-83: no fill, hover line, border, shadow or ring on the edge, at rest or in any state' },
      { kind: 'attr', name: 'id', expect: edgeHoldsOnlyTheMark, why: 'D-83: the edge holds the 2px focus mark alone: no grip, no line element, no "Drag to resize" text' },
    ],
    mark: [
      { kind: 'class', includes: 'bg-ui-on-surface', why: 'D-83: the focus mark is on-surface ink' },
      { kind: 'class', includes: 'opacity-0', why: 'D-83: no hover line; the mark is hidden at rest and on hover' },
      { kind: 'class', includes: 'group-focus-visible:opacity-100', why: 'D-83: the mark shows on keyboard focus only' },
      { kind: 'css', property: 'opacity', expect: '0', why: 'D-83: nothing drawn at rest' },
      { kind: 'attr', name: 'class', expect: markIsTheFocusMark, why: 'D-83: the mark is 2px and shows on keyboard focus, never on hover' },
    ],
    primary: [
      { kind: 'attr', name: 'id', expect: /\S/, why: 'APG window splitter: aria-controls needs the pane id' },
      { kind: 'attr', name: 'class', expect: noPhoneCorners, why: 'canon A2.10: the joined corners hold at every width; the panes never stack' },
    ],
    secondary: [{ kind: 'attr', name: 'class', expect: noPhoneCorners, why: 'canon A2.10: the joined corners hold at every width; the panes never stack' }],
  },
} as const satisfies TreatmentContract;
