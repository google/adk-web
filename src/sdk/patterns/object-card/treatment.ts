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
 * The `object-card` treatment contract (`checkTreatment` reads it): the measurable facts of an object
 * card. Class and attribute facts run anywhere; CSS facts in a browser.
 * Structure facts read the id a part carries and look the element up, as the hover card contract does.
 */
const WHY_FRAME = '[object card] the card anatomy (ACC_CARD): the card surface, 16px padding, 12px between its parts';
const WHY_TITLE = '[object card] rule 1: the title at the top start, alone, in the card title style (ACC_CARD_TITLE)';
const WHY_HEADER = '[object card] rules 1, 2: the header holds the title and at most the status dot, nothing else (no subtitle, tag or glyph)';
const WHY_DOT = '[object card] rule 2: the status is one dot in the top end corner, named in words, no word beside it';
const WHY_LIST = '[object card] rule 3: the body is a list, one line per item, never a table or label | value rows';
const WHY_FOOT = '[object card] rule 4: the footer holds one CTA at the card foot, on the start edge';
const WHY_ORDER = '[object card] header, then the list, then the footer; no line of text between the header and the body (no subtitle)';

const byId = (id: string): HTMLElement | null => (id && typeof document !== 'undefined' ? document.getElementById(id) : null);
const TABLE_VIEW = 'table, dl, [role="table"], [role="grid"], [class*="grid-cols-"]';

/** The card with this id: header first, the list next when it has one, the footer last; no table anywhere in it. */
const wholeCard = (id: string): boolean => {
  const root = byId(id);
  if (!root || !root.matches('[data-sdk-pattern="object-card"]')) return false;
  const kids = [...root.children];
  if (kids[0]?.getAttribute('data-sdk-part') !== 'object-card-header') return false;
  const next = kids[1];
  // Right under the header: the list, a body the host gave (one list or one line), or the footer; never a stray text line.
  if (next && next.matches('p, span, small') && !next.querySelector('ul, button')) return false;
  const footer = root.querySelector(':scope > [data-sdk-part="object-card-footer"]');
  if (footer && kids[kids.length - 1] !== footer) return false;
  return root.querySelector(TABLE_VIEW) === null;
};
/** The header with this id: the title, then at most the status dot. */
const loneTitle = (id: string): boolean => {
  const title = byId(id);
  const header = title?.parentElement;
  if (!title || !header?.matches('[data-sdk-part="object-card-header"]')) return false;
  const rest = [...header.children].filter((c) => c !== title);
  return /^H[23]$/.test(title.tagName) && rest.every((c) => c.matches('[data-sdk-part="object-card-status"]')) && rest.length <= 1;
};
/** The status with this id: the header's last child, named, with no words of its own. */
const dotStatus = (id: string): boolean => {
  const dot = byId(id);
  return !!dot && dot.parentElement?.lastElementChild === dot && (dot.getAttribute('aria-label') ?? '').trim() !== '' && (dot.textContent ?? '').trim() === '';
};
/** The list with this id: every child an item. */
const itemsOnly = (id: string): boolean => {
  const list = byId(id);
  return !!list && list.tagName === 'UL' && [...list.children].every((c) => c.tagName === 'LI' && c.matches('[data-sdk-part="object-card-item"]'));
};

export const objectCardTreatment = {
  pattern: 'object-card',
  parts: {
    root: [
      { kind: 'class', includes: 'p-4', why: WHY_FRAME },
      { kind: 'class', includes: 'gap-3', why: WHY_FRAME },
      { kind: 'attr', name: 'id', expect: wholeCard, why: `${WHY_ORDER}; ${WHY_LIST}` },
      { kind: 'css', property: 'padding-top', expect: '16px', why: WHY_FRAME },
    ],
    header: [{ kind: 'class', includes: 'justify-between', why: WHY_DOT }],
    title: [
      { kind: 'class', includes: 'body-medium-emphasized', why: WHY_TITLE },
      { kind: 'attr', name: 'id', expect: loneTitle, why: WHY_HEADER },
    ],
    status: [
      { kind: 'attr', name: 'role', expect: 'img', why: WHY_DOT },
      { kind: 'attr', name: 'id', expect: dotStatus, why: WHY_DOT },
    ],
    list: [{ kind: 'attr', name: 'id', expect: itemsOnly, why: WHY_LIST }],
    footer: [
      { kind: 'class', includes: 'mt-auto', why: WHY_FOOT },
      { kind: 'css', property: 'justify-content', expect: (v: string) => v === 'normal' || v === 'flex-start' || v === 'start', why: WHY_FOOT },
    ],
  },
  optional: ['status', 'list', 'footer'],
  // A card built by hand: an article that draws the object card's corner dot outside the owner.
  copy: 'article [role="img"][aria-label] > .size-2.rounded-full',
} as const;

