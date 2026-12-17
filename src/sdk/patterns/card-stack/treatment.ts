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
 * The `card-stack` treatment contract (`checkTreatment` reads it): the measurable facts of a connected stack of row
 * cards. `cardStackRunIssues` adds the per-card fact a contract can't state: exactly one of each slot on every card.
 *
 * Patterns sit above `testing` in no tier, so the contract matches `TreatmentContract` (`testing/treatment.ts`)
 * structurally (`as const`); the pattern's test passes it to `checkTreatment`, which type-checks the shape. Which corner
 * takes which token is `groupCornerIssues` (`tile-group/groupCornerAudit.ts`): a fact sees one value at a time.
 */
import { ACC_CARD_SURFACE, ACC_CARD_TITLE } from '../../../ui/shared/card.ts';
import { ACC_GROUP_GAP } from '../../../ui/shared/calm/statusGroup.ts';
import { ACC_CARD_STACK_SHOW_LESS, ACC_CARD_STACK_SHOW_MORE } from '../../../copy/sdkTiles.ts';
import { GROUP_GAP_PX, GROUP_INNER_PX, GROUP_OUTER_PX } from '../../core/groups/groupCorners.ts';
import { CARD_STACK_PAGE_SIZE } from './CardStack.tsx';

const WHY_SEAM = 'D-138 [attention gmail list]: one connected vertical stack, cards 4px apart (ACC_GROUP_GAP)';
const WHY_CORNER = 'D-138 / D-131: the card corner on the stack top and bottom, UI kit small on inner seams';
const WHY_FRAME = '[card frames] every card keeps the in-page card frame: surface-bright with its edge, 16px on every side';
const WHY_LINE = '[attention one line] the headline is one line of Emphasized Body M, end-truncated';
const WHY_RUN = 'D-142 [three slots]: the primary card button, one icon-only action, then More, in every state';
const WHY_OPEN =
  'WCAG 4.1.2 (review wave2-xfamily XG-06, wave2-cards C-09): a card that opens makes its headline the link; the card is never a link around its buttons';
const WHY_SHOW_MORE =
  `[card stack show more] CardStack Show more loads ${CARD_STACK_PAGE_SIZE} items at a time through the CardStack owner with a quiet Show less collapse once expanded, never dumping the whole queue or hand-rolling a separate toggle`;
const WHY_SHOW_MORE_CARD =
  '[card stack show more] Pagination joins a pageable card stack as its compact closing card (connected corners, 4px seam, content-driven height), never a pill floating in the foot';

/**
 * The corner tokens are rem-based and the kit draws them through the corner shape's extent (`--acc-corner-extent`, 1.2
 * for the squircle the app turns on), so a radius passes when it is the card corner or UI kit small at the root's font
 * scale times that extent. The default card corner is checked; a person who moves the gear's Card corner slider changes
 * the outer value on purpose.
 */
const rootScale = () => {
  const root = typeof document === 'undefined' ? null : document.documentElement;
  const style = root?.ownerDocument.defaultView?.getComputedStyle(root);
  const size = parseFloat(style?.fontSize ?? '');
  const extent = parseFloat(style?.getPropertyValue('--acc-corner-extent') ?? '');
  return (Number.isFinite(size) && size > 0 ? size / 16 : 1) * (Number.isFinite(extent) && extent > 0 ? extent : 1);
};
const radius = (value: string) => {
  const px = parseFloat(value);
  const scale = rootScale();
  return [GROUP_OUTER_PX, GROUP_INNER_PX].some((token) => Math.abs(px - token * scale) < 0.5);
};
const surfaceClass = ACC_CARD_SURFACE.split(/\s+/)[0];
const titleClass = ACC_CARD_TITLE.split(/\s+/)[0];

export const cardStackTreatment = {
  pattern: 'card-stack',
  parts: {
    root: [
      { kind: 'class', includes: 'flex-col', why: WHY_SEAM },
      { kind: 'class', includes: ACC_GROUP_GAP, why: WHY_SEAM },
      { kind: 'css', property: 'row-gap', expect: `${GROUP_GAP_PX}px`, why: WHY_SEAM },
      {
        kind: 'attr',
        name: 'data-sdk-page-size',
        expect: (value: string) => value === '' || value === String(CARD_STACK_PAGE_SIZE),
        why: WHY_SHOW_MORE,
      },
    ],
    item: [
      { kind: 'class', includes: surfaceClass, why: WHY_FRAME },
      { kind: 'class', includes: 'p-4', why: WHY_FRAME },
      { kind: 'attr', name: 'data-sdk-corners', expect: /^[oi]{4}$/, why: WHY_CORNER },
      { kind: 'attr', name: 'role', expect: (value: string) => value === '', why: WHY_OPEN },
      { kind: 'attr', name: 'tabindex', expect: (value: string) => value === '', why: WHY_OPEN },
      { kind: 'css', property: 'border-start-start-radius', expect: radius, why: WHY_CORNER },
      { kind: 'css', property: 'border-start-end-radius', expect: radius, why: WHY_CORNER },
      { kind: 'css', property: 'border-end-start-radius', expect: radius, why: WHY_CORNER },
      { kind: 'css', property: 'border-end-end-radius', expect: radius, why: WHY_CORNER },
    ],
    title: [
      { kind: 'class', includes: titleClass, why: WHY_LINE },
      { kind: 'class', includes: 'truncate', why: WHY_LINE },
    ],
    primary: [
      { kind: 'class', includes: 'border', why: `${WHY_RUN}; the card button, never the accent` },
      { kind: 'attr', name: 'type', expect: 'button', why: WHY_RUN },
    ],
    secondary: [{ kind: 'attr', name: 'aria-label', expect: /\S/, why: `${WHY_RUN}; an icon-only action needs its name` }],
    more: [],
    open: [
      { kind: 'attr', name: 'role', expect: 'link', why: WHY_OPEN },
      { kind: 'attr', name: 'tabindex', expect: '0', why: WHY_OPEN },
    ],
    'show-more-card': [
      { kind: 'class', includes: surfaceClass, why: WHY_SHOW_MORE_CARD },
      { kind: 'class', includes: 'rounded-card', why: WHY_SHOW_MORE_CARD },
      { kind: 'attr', name: 'data-sdk-page-size', expect: String(CARD_STACK_PAGE_SIZE), why: WHY_SHOW_MORE },
      { kind: 'attr', name: 'data-sdk-corners', expect: /^[oi]{4}$/, why: WHY_CORNER },
      { kind: 'css', property: 'border-start-start-radius', expect: radius, why: WHY_CORNER },
      { kind: 'css', property: 'border-start-end-radius', expect: radius, why: WHY_CORNER },
      { kind: 'css', property: 'border-end-start-radius', expect: radius, why: WHY_CORNER },
      { kind: 'css', property: 'border-end-end-radius', expect: radius, why: WHY_CORNER },
    ],
  },
  /** Only a card that opens something has the headline link, and only a pageable stack adds the Show more card; every item card has all three run slots. */
  optional: ['open', 'show-more-card'],
} as const;

/** Every card whose run is not exactly one primary, one icon-only action and one More, in that order. */
export function cardStackRunIssues(root: Element): string[] {
  const issues: string[] = [];
  root.querySelectorAll('[data-sdk-part="card-stack-item"]').forEach((item) => {
    const run = item.querySelector('[data-sdk-part="card-stack-run"]');
    const slots = run ? [...run.children].map((el) => el.getAttribute('data-sdk-part')) : [];
    const want = ['card-stack-primary', 'card-stack-secondary', 'card-stack-more'];
    if (slots.join() !== want.join()) issues.push(`${item.id || 'a card'}: run is [${slots.join(', ')}]`);
  });
  return issues;
}

const SHOW_MORE_WORDS = /^show\b.*\bmore$/i;
const SHOW_LESS_WORDS = /^show\b.*\b(?:less|fewer)$/i;
const SHOW_MORE_CARD = 'card-stack-show-more-card';

/**
 * Checks the Show more card across every `CardStack` under `root`:
 * - Every paginated stack uses `data-sdk-page-size="5"` (`CARD_STACK_PAGE_SIZE`).
 * - Its Show more / quiet Show less lives in the closing `card-stack-show-more-card` inside the stack's list,
 *   carrying `data-sdk-page-size="5"` and bare `"Show more"` / `"Show less"` labels; never a pill floating in the foot.
 * - No hand-rolled Show more or Show less button sits outside a `CardStack` in its parent container (or `#<id>-foot`).
 */
export function cardStackShowMoreIssues(root: Element): string[] {
  const issues: string[] = [];
  const stacks = root.matches('[data-sdk-pattern="card-stack"]')
    ? [root]
    : [...root.querySelectorAll('[data-sdk-pattern="card-stack"]')];
  const want = String(CARD_STACK_PAGE_SIZE);

  for (const stack of stacks) {
    const pageSize = stack.getAttribute('data-sdk-page-size');
    if (pageSize !== null && pageSize !== want) {
      issues.push(`${stack.id || 'card-stack'}: expected data-sdk-page-size="${want}", got "${pageSize}" (${WHY_SHOW_MORE})`);
    }
    const scope = stack.parentElement;
    if (!scope) continue;
    for (const button of scope.querySelectorAll('button')) {
      if (button.closest('[data-sdk-pattern="table"], table')) continue;
      const part = button.getAttribute('data-sdk-part');
      const label = (button.firstElementChild?.textContent ?? button.textContent ?? '').trim();
      const name = button.id || part || label;
      const inClosingCard = stack.contains(button) && Boolean(button.closest(`[data-sdk-part="${SHOW_MORE_CARD}"]`));
      if (part === SHOW_MORE_CARD || part === 'card-stack-show-more' || part === 'card-stack-show-less') {
        if (!stack.contains(button)) {
          issues.push(`${name}: Show more sits outside the stack; it is the stack's closing card (${WHY_SHOW_MORE_CARD})`);
          continue;
        }
        if (part === SHOW_MORE_CARD || part === 'card-stack-show-more') {
          const btnStep = button.getAttribute('data-sdk-page-size');
          if (btnStep !== want) {
            issues.push(`${name}: expected data-sdk-page-size="${want}", got "${btnStep ?? ''}" (${WHY_SHOW_MORE})`);
          }
        }
        const wantLabel =
          part === 'card-stack-show-less' || button.getAttribute('data-sdk-action') === 'show-less'
            ? ACC_CARD_STACK_SHOW_LESS
            : ACC_CARD_STACK_SHOW_MORE;
        if (label !== wantLabel) {
          issues.push(`${name}: expected label "${wantLabel}", got "${label}"`);
        }
        if (!inClosingCard) {
          issues.push(`${name}: Show more sits outside the closing card (${WHY_SHOW_MORE_CARD})`);
        }
      } else if (SHOW_MORE_WORDS.test(label) || SHOW_LESS_WORDS.test(label)) {
        issues.push(`${name}: hand-rolled pagination beside CardStack; use CardStack initialCount (${WHY_SHOW_MORE_CARD})`);
      }
    }
  }
  return issues;
}
