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
 * The `hover-card` treatment contract (`checkTreatment` reads it): the measurable facts of a hover card. Class and
 * attribute facts run anywhere; CSS facts run in a real browser (the gallery page, `#/tune/sdk`).
 *
 * Patterns sit above `testing` in no tier, so the contract matches `TreatmentContract` structurally (`as const`); the
 * pattern's test passes it to `checkTreatment`, which type-checks the shape.
 */
const WHY_FRAME = '[hover card anatomy] A6.01, D-137: the float surface, 12px corners, 16px padding, Body S in ink (ACC_HOVER_CARD)';
const WHY_NAMED = '[hover card anatomy] a non-modal dialog named by its title, never aria-hidden (WCAG 1.3.1, 4.1.2)';
const WHY_TITLE = '[hover card anatomy] A6.03, A6.04: the header first, its title in Emphasized Body M (HoverHeader)';
const WHY_BODY = '[hover card anatomy] A6.05: the body 12px under the header, Body S';
const WHY_FOOT = '[hover card actions] A6.06, D-143: at most two actions, the first the primary on the gray pill, 16px under the body';
const WHY_WIDTH = '[hover card anatomy] A6.02: as wide as its words, up to 293px';

const WHY_TWO_ACTIONS = '[hover card actions] A6.06, D-143: the foot holds at most two actions (buttons or links), and no control sits elsewhere';
const WHY_NO_DIVIDER = '[hover card anatomy] A6.03: header, body, foot and nothing else; no divider (<hr>, role="separator")';
const WHY_HEADER = '[hover card anatomy] [core hover card lockup] rule 1: no control in the header';
const WHY_TYPE = '[hover card anatomy] A6.04: no type size of its own in the body (no text-[..] or leading-[..] class, no inline font size)';
const WHY_NO_TABLE =
  '[hover card body] Design spec ("just use a bullet points treatment; no need to have this table view"): the body is lines or bullets (HoverBullets, factLinesOf), never a table or label | value rows; the one table kept is the agents table Stage card (LifecycleMini), not this pattern';
const WHY_NO_BODY_ICON =
  '[hover body no icons] Design spec ("no need to have the icon in the body text in the hover context menu. remove it. Apply this as a global rule for our UI SDK"): the body is plain text or HoverBullets, with no icons, glyphs, or inline SVGs';
const WHY_NO_FOOTER = '[hover card body] Design spec ("please remove the footer"): no line of text after the body; the foot holds actions only';
const WHY_ORDER = '[hover card body] header, an optional body, an optional foot, in that order, one of each';
const WHY_PASSIVE =
  '[provenance in hover] [chart hover stable]: a card that takes no pointer (interactive={false}, pointer-events-none) holds no control, so nothing in it is out of reach';
const WHY_SUBTITLE = '[hover card body] [kpi scope on hover]: the optional subtitle is the first line under the title, Body S muted, 4px under it';

const px = (value: string) => parseFloat(value);

// Structure facts. A fact reads one attribute of one element, so these read an id the part carries (the root's own id,
// the title's id, the body's id) and look up the element in its document: the card the id names is then checked as a
// whole. A copy that lacks the id fails as well. Review wave3-patterns P3-11: the docs page bans these, so the contract
// fails them.
const CONTROL = 'button, a[href], input, select, textarea, [role="button"], [role="link"], [tabindex]:not([tabindex="-1"])';
const byId = (id: string): HTMLElement | null => (id && typeof document !== 'undefined' ? document.getElementById(id) : null);
const rootOf = (el: Element | null) => el?.closest('[data-sdk-pattern="hover-card"]') ?? null;

/** The card with this id: at most two actions, all in the foot; no divider anywhere; only header, body and foot on top. */
const wholeCard = (id: string): boolean => {
  const root = byId(id);
  if (!root || !root.matches('[data-sdk-pattern="hover-card"]')) return false;
  const foot = root.querySelector('[data-sdk-part="hover-card-foot"]');
  const controls = [...root.querySelectorAll(CONTROL)];
  const inFoot = controls.filter((c) => foot?.contains(c));
  const elsewhere = controls.filter((c) => !foot?.contains(c) && !root.querySelector('[data-sdk-part="hover-card-body"]')?.contains(c));
  if (inFoot.length > 2 || elsewhere.length > 0) return false;
  if (root.querySelector('hr, [role="separator"]')) return false;
  return [...root.children].every((child) => child.matches('[data-sdk-part^="hover-card-"]'));
};
/** What draws a table or label | value rows: a definition list, a table or grid role, rows set apart to two ends, a column grid. */
const TABLE_VIEW = 'dl, table, [role="table"], [role="grid"], [data-hover-rows], .justify-between, [class*="grid-cols-"]';
/** A list in the body that is not the bullets' own. */
const STRAY_LIST = 'ul:not([data-hover-bullets]), ol';
/** Any icon glyph or inline SVG inside a hover card's body text. */
const BODY_ICON = '.ui-symbols, .material-symbols-outlined, .material-symbols-rounded, [class*="symbols"], svg';

/** The card with this id draws no table and no stray list in its body (the header's status line may set its ends apart). */
const noTable = (id: string): boolean => {
  const root = byId(id);
  const body = root?.querySelector('[data-sdk-part="hover-card-body"]');
  if (!root) return false;
  return !body || (body.querySelector(TABLE_VIEW) === null && body.querySelector(STRAY_LIST) === null);
};
/** The body with this id renders plain text or bullets, with no icons, glyphs, or inline SVGs. */
const noBodyIcons = (id: string): boolean => {
  const body = byId(id);
  if (!body || !rootOf(body)) return false;
  return body.querySelector(BODY_ICON) === null;
};
/** The card with this id: header, then at most one body, then at most one foot; the foot holds controls and no words of its own. */
const noTextFooter = (id: string): boolean => {
  const root = byId(id);
  if (!root) return false;
  const order = [...root.children].map((c) => c.getAttribute('data-sdk-part'));
  const rank = { 'hover-card-title': 0, 'hover-card-body': 1, 'hover-card-foot': 2 } as Record<string, number>;
  if (order[0] !== 'hover-card-title' || order.some((p, i) => p === null || rank[p] === undefined || (i > 0 && rank[p] <= rank[order[i - 1]!]))) return false;
  const foot = root.querySelector('[data-sdk-part="hover-card-foot"]');
  if (!foot) return true;
  const words = [...foot.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '');
  return !words && [...foot.children].every((c) => c.matches(CONTROL) || c.querySelector(CONTROL) !== null);
};

/** The card with this id, when it takes no pointer (`interactive={false}`), holds no control. */
const passiveHasNoControl = (id: string): boolean => {
  const root = byId(id);
  if (!root) return false;
  return !root.classList.contains('pointer-events-none') || root.querySelector(CONTROL) === null;
};

/** The header with this id holds no control (a close, an overflow, an action). */
const quietHeader = (id: string): boolean => {
  const header = byId(id);
  return !!header && !!rootOf(header) && header.querySelector(CONTROL) === null;
};
/** The body with this id sets no type of its own. */
const plainBody = (id: string): boolean => {
  const body = byId(id);
  if (!body || !rootOf(body)) return false;
  return [body, ...body.querySelectorAll<HTMLElement>('*')].every(
    (el) =>
      !(el instanceof HTMLElement && (el.style.fontSize || el.style.lineHeight || el.style.fontWeight)) &&
      !(el.getAttribute('class') ?? '').split(/\s+/).some((t) => /^(text|leading)-\[\d/.test(t)),
  );
};

export const hoverCardTreatment = {
  pattern: 'hover-card',
  parts: {
    root: [
      { kind: 'class', includes: 'rounded-medium', why: WHY_FRAME },
      { kind: 'class', includes: 'p-4', why: WHY_FRAME },
      { kind: 'class', includes: 'body-small', why: WHY_FRAME },
      { kind: 'class', includes: 'max-w-[293px]', why: WHY_WIDTH },
      { kind: 'attr', name: 'role', expect: 'dialog', why: WHY_NAMED },
      { kind: 'attr', name: 'id', expect: wholeCard, why: `${WHY_TWO_ACTIONS}; ${WHY_NO_DIVIDER}` },
      { kind: 'attr', name: 'id', expect: noTable, why: WHY_NO_TABLE },
      { kind: 'attr', name: 'id', expect: noTextFooter, why: `${WHY_ORDER}; ${WHY_NO_FOOTER}` },
      { kind: 'attr', name: 'id', expect: passiveHasNoControl, why: WHY_PASSIVE },
      { kind: 'attr', name: 'aria-labelledby', expect: /\S/, why: WHY_NAMED },
      { kind: 'attr', name: 'aria-hidden', expect: (v: string) => v !== 'true', why: WHY_NAMED },
      { kind: 'css', property: 'padding-top', expect: '16px', why: WHY_FRAME },
      { kind: 'css', property: 'border-top-left-radius', expect: (v: string) => px(v) >= 12 && px(v) <= 14.5, why: WHY_FRAME },
      { kind: 'css', property: 'font-size', expect: '13px', why: WHY_FRAME },
    ],
    title: [
      { kind: 'attr', name: 'data-hover-header', expect: '', why: WHY_TITLE },
      { kind: 'attr', name: 'id', expect: quietHeader, why: `${WHY_NAMED}; ${WHY_HEADER}` },
    ],
    subtitle: [
      { kind: 'attr', name: 'data-hover-subtitle', expect: '', why: WHY_SUBTITLE },
      { kind: 'class', includes: 'text-ui-on-surface-variant', why: WHY_SUBTITLE },
      { kind: 'css', property: 'font-size', expect: '13px', why: WHY_SUBTITLE },
    ],
    body: [
      { kind: 'attr', name: 'data-hover-body', expect: '', why: WHY_BODY },
      { kind: 'css', property: 'margin-top', expect: '12px', jsdom: true, why: WHY_BODY },
      { kind: 'attr', name: 'id', expect: plainBody, why: WHY_TYPE },
      { kind: 'attr', name: 'id', expect: noBodyIcons, why: WHY_NO_BODY_ICON },
      { kind: 'css', property: 'font-size', expect: '13px', why: WHY_TYPE },
    ],
    foot: [{ kind: 'attr', name: 'data-hover-foot', expect: '', why: WHY_FOOT }],
  },
  optional: ['subtitle', 'body', 'foot'],
} as const;
