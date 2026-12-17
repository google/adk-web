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
 * The hover card anatomy, asserted on a rendered card (`accHoverCard.tsx` "The anatomy"):
 * every hover card reads header, body, action, from the shared parts, and sets no type size of its own. Each card kind's
 * rendered test calls `expectHoverAnatomy` on its surface (the element with the frame's classes, `ACC_HOVER_CARD`);
 * `hoverCardCensus.test.ts` checks that every card goes through an owner, which draws these parts.
 */
import { expect } from 'vitest';
import { ACC_TEXT_ACTION_BOX } from '../../hoverInk.ts';
import { ACC_HOVER_TITLE, HOVER_BODY_ICON_SELECTOR } from '../hoverCard.tsx';

/** A UI kit type role class (`body-small`, `headline-small`, `body-medium-emphasized`, …). */
const TYPE_ROLE = /^(display|headline|body)-(large|medium|small)(-emphasized)?$/;

const tokens = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);
const show = (el: Element) => `<${el.tagName.toLowerCase()} class="${el.getAttribute('class') ?? ''}">${(el.textContent ?? '').slice(0, 40)}`;

/** What draws a label | value table in a body: a definition list, a table, rows set apart to the two ends, or a column grid. */
export const HOVER_TABLE_VIEW = 'dl, table, [role="table"], [role="grid"], [data-hover-rows], .justify-between, [class*="grid-cols-"]';
/** The one hover card that keeps a table (its stages beside their states): the agents table's Stage card. */
export const HOVER_TABLE_EXCEPTION = '[data-lifecycle-mini-card]';
/** Any icon glyph or inline SVG inside a hover card's body text. */
export const HOVER_BODY_ICON = HOVER_BODY_ICON_SELECTOR;
/** A control in a body row: the row is a setting, not label | value text. */
const HOVER_ROW_CONTROL = 'button, input, select, [role="radio"], [role="radiogroup"], [role="switch"], [role="checkbox"]';
/** A control a foot may hold. */
const FOOT_CONTROL = 'button, a[href], [role="button"]';

/** Which part a top-level element of the card is. */
const partOf = (el: Element) =>
  el.hasAttribute('data-hover-header') ? 'header' : el.hasAttribute('data-hover-body') ? 'body' : el.hasAttribute('data-hover-foot') ? 'foot' : 'other';

/** The type role a part may carry: the title, the action, and the frame's own Body S. */
const allowedRole = (el: Element, role: string) =>
  role === 'body-small' || (role === 'body-medium-emphasized' && el.hasAttribute('data-hover-title')) || (role === 'body-medium' && el.hasAttribute('data-hover-action'));

/**
 * Asserts the anatomy on `surface`: its content (its children, or the children of the single `[data-hovercard]` wrapper
 * inside it; `.sr-only` and `[role="status"]` elements aside) is one `[data-hover-header]`, then at most one
 * `[data-hover-body]`, then at most one `[data-hover-foot]`, in that order; the title in `ACC_HOVER_TITLE` and every
 * action in `ACC_TEXT_ACTION_BOX`; the header's lines 4px apart; the body 12px under the header, its lines 4px or its
 * blocks 8px apart; the foot 10px / -6px around a 32px text action or 8px / -8px around a 36px control; and no type role
 * class inside the card but the title's, the action's and Body S.
 * Actions: at most two text actions, the first the primary on its gray pill
 * (`data-hover-primary`, on-surface-low under the state layer), the only one; a foot that leads with it sits 16px under
 * the body with the pill on the frame's padding (16px / 0px).
 * Body and foot: the body is text, lines or bullets (`HoverBullets`), never a table or
 * label | value rows (`HOVER_TABLE_VIEW`), except the agents table's Stage card
 * (`data-lifecycle-mini-card`, `HOVER_TABLE_EXCEPTION`); the foot holds actions only, never a line of text.
 */
export function expectHoverAnatomy(surface: HTMLElement): void {
  const wrappers = [...surface.querySelectorAll('[data-hovercard]')].filter((w) => w !== surface);
  const holder = wrappers.length === 1 ? wrappers[0] : surface;
  const parts = [...holder.children].filter((c) => !c.classList.contains('sr-only') && c.getAttribute('role') !== 'status');
  const kinds = parts.map(partOf);
  expect(kinds, `parts of ${show(surface)}`).not.toContain('other');
  expect(kinds[0], 'the header comes first').toBe('header');
  expect(kinds.filter((k) => k === 'header'), 'one header').toHaveLength(1);
  expect(kinds.filter((k) => k === 'body').length, 'at most one body').toBeLessThanOrEqual(1);
  expect(kinds.filter((k) => k === 'foot').length, 'at most one foot').toBeLessThanOrEqual(1);
  const order = { header: 0, body: 1, foot: 2, other: 3 };
  expect(
    kinds.every((k, i) => i === 0 || order[k] > order[kinds[i - 1]]),
    `header, body, foot in order: ${kinds.join(', ')}`,
  ).toBe(true);

  const header = parts[0] as HTMLElement;
  const title = header.querySelector<HTMLElement>('[data-hover-title]');
  expect(title, 'the header holds the title').not.toBeNull();
  expect(tokens(title!)).toEqual(expect.arrayContaining(ACC_HOVER_TITLE.split(' ')));
  // The header's lines sit 4px apart: the gap of the column that holds the title (the header, or its text column).
  let column: HTMLElement | null = title!.parentElement;
  while (column && column !== header && !column.style.gap) column = column.parentElement;
  expect(column?.style.gap, 'the header’s lines 4px apart').toBe('4px');

  const body = parts.find((p) => partOf(p) === 'body') as HTMLElement | undefined;
  if (body) {
    expect(body.style.marginTop, 'the body 12px under the header').toBe('12px');
    expect(['4px', '8px'], `the body’s gap ${body.style.gap}`).toContain(body.style.gap);
  }

  if (body && !(surface.matches(HOVER_TABLE_EXCEPTION) || surface.querySelector(HOVER_TABLE_EXCEPTION))) {
    // A row that holds a control (a setting and its Allow / Ask / Deny) is a form row, not a fact beside its value.
    const tables = [...body.querySelectorAll(HOVER_TABLE_VIEW)].filter((el) => /^(DL|TABLE)$/.test(el.tagName) || !el.querySelector(HOVER_ROW_CONTROL)).map(show);
    expect(tables, 'the body is lines or bullets, never a table or label | value rows ([hover card body])').toEqual([]);
    const bodyIcons = [...body.querySelectorAll(HOVER_BODY_ICON)].map(show);
    expect(bodyIcons, 'no icon, glyph or SVG in a hover card’s body text ([hover body no icons])').toEqual([]);
  } else if (body) {
    // Even the Stage card exception keeps its stage text rows free of body icons.
    const stageIcons = [...body.querySelectorAll(`[data-mini-card-stages] ${HOVER_BODY_ICON.split(', ').join(', [data-mini-card-stages] ')}`)].map(show);
    expect(stageIcons, 'no icon in the Stage card’s body text rows ([hover body no icons])').toEqual([]);
  }

  const foot = parts.find((p) => partOf(p) === 'foot') as HTMLElement | undefined;
  if (foot) {
    // Actions only: no line of text in the foot (a caveat, a footnote, a timestamp), beside or instead of its actions.
    const words = [...foot.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim());
    const strays = [...foot.children].filter((c) => !c.matches(FOOT_CONTROL) && !c.querySelector(FOOT_CONTROL)).map(show);
    expect([...words.map((n) => n.textContent ?? ''), ...strays], 'the foot holds actions only, no text footer ([hover card body])').toEqual([]);
  }
  const actions = [...surface.querySelectorAll<HTMLElement>('[data-hover-action]')];
  if (foot) {
    const margins = `${foot.style.marginTop} / ${foot.style.marginBottom}`.replace(/ 0$/, ' 0px');
    const led = actions[0]?.hasAttribute('data-hover-primary');
    expect(led ? ['16px / 0px'] : ['10px / -6px', '8px / -8px'], `the foot’s margins ${margins}`).toContain(margins);
  }
  expect(actions.length, 'at most two actions in a card').toBeLessThanOrEqual(2);
  if (actions.length) {
    expect(actions[0].hasAttribute('data-hover-primary'), `the first action is the primary: ${show(actions[0])}`).toBe(true);
    expect(actions.filter((a) => a.hasAttribute('data-hover-primary')), 'one primary').toHaveLength(1);
    expect(tokens(actions[0]), 'the primary’s state layer stacks on its fill').toContain('ui-state-layer');
    expect(actions[0].getAttribute('style') ?? '', 'the primary’s gray pill').toContain('--sys-color-on-surface-low');
  }
  for (const action of actions) {
    // A hover card action is a button, or a link with an href (`HoverLink`).
    expect(action.tagName === 'BUTTON' || (action.tagName === 'A' && action.hasAttribute('href')), `an action is a button or a link: ${show(action)}`).toBe(true);
    expect(tokens(action)).toEqual(expect.arrayContaining(ACC_TEXT_ACTION_BOX.split(' ')));
    expect(tokens(action), 'no text action bleed').not.toContain('acc-text-action');
  }

  // A header's lead (a header whose text column is not the header itself) is a component of its own: the owner card's
  // UI kit Monogram sets its initial's type. Not the card's text, so its type is the component's.
  const leads = column === header ? [] : [...header.children].filter((c) => !c.contains(title));
  const stray = [surface, ...surface.querySelectorAll('*')]
    .filter((el) => !leads.some((l) => l.contains(el)))
    .flatMap((el) =>
      tokens(el)
        .filter((t) => TYPE_ROLE.test(t) && !allowedRole(el, t))
        .map((t) => `${t} on ${show(el)}`),
    );
  expect(stray, 'no type size of a card’s own').toEqual([]);

  // No type size of its own in the body either way: an inline font size, weight or line height, or an arbitrary size
  // class, sets type outside the roles.
  const inline = [...surface.querySelectorAll<HTMLElement>('[data-hover-body], [data-hover-body] *')]
    .filter((el) => !leads.some((l) => l.contains(el)))
    // A glyph sizes itself through the icon component (its font size is the glyph's box, not text).
    .filter((el) => !tokens(el).some((t) => /symbols/.test(t)))
    .filter((el) => el.style.fontSize || el.style.fontWeight || el.style.lineHeight || tokens(el).some((t) => /^(text|leading)-\[\d/.test(t)))
    .map(show);
  expect(inline, 'no inline font size, weight or line height in a card’s body').toEqual([]);
}
