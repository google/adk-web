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
 * The `tile-group` treatment contract (`checkTreatment` reads it): the measurable facts of joined stat tiles. Class and
 * attribute facts run anywhere; CSS facts run in a real browser (the gallery page, `#/tune/sdk`).
 *
 * Patterns sit above `testing` in no tier, so the contract matches `TreatmentContract` (`testing/treatment.ts`)
 * structurally (`as const`); the pattern's test passes it to `checkTreatment`, which type-checks the shape. Which corner
 * takes which token is `groupCornerIssues` (`groupCornerAudit.ts`): a fact sees one value at a time (review XG-12).
 */
import { ACC_CARD_SURFACE } from '../../../ui/shared/card.ts';
import { ACC_GROUP_GAP } from '../../../ui/shared/calm/statusGroup.ts';
import { GROUP_GAP_PX, GROUP_INNER_PX, GROUP_OUTER_PX } from '../../core/groups/groupCorners.ts';

const WHY_SEAM = '[joined tiles] rules/connected-columns.md 4a, D-154: tiles of one subject sit 4px apart (ACC_GROUP_GAP)';
const WHY_CORNER = '[joined tiles] the card corner on the outline, UI kit small where two tiles meet (groupCornerClass)';
const WHY_FRAME = '[card frames] every tile keeps the in-page card frame: surface-bright with its edge, 16px on every side';
const WHY_COLUMNS = '[joined tiles] the columns come from the group width (useTileGroup), never a breakpoint grid';
const WHY_NO_REPEAT =
  '[figure subtext no repeat] Phil 2026-11-30 ("there is a 2 in the larger text, remove the 2 in the small text. this is a redundancy issue"): a stat tile subtext never repeats the hero figure above or beside it';
const WHY_NO_HEADER_UNIT =
  '[figure unit no header repeat] Phil 2026-11-30 ("Remove the \'people\' text here, that\'s no longer needed. We have it in the header"): a stat tile figure never repeats a counted noun already named in its title';
const WHY_NO_REDUNDANT_SUBTEXT =
  '[figure subtext no redundant] Phil 2026-11-30: omit redundant subtext (ok/failed splits, tautological scope filler, zero-count restatements) at rest and do not move it into a hover tooltip';
const WHY_NO_POSITIVE_DOT =
  '[no redundant status dot] Phil 2026-11-30: stat tiles never carry a bare positive/green status dot; reserve status dots for warnings and errors';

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
const seam = `${GROUP_GAP_PX}px`;
const surfaceClass = ACC_CARD_SURFACE.split(/\s+/)[0];

export const tileGroupTreatment = {
  pattern: 'tile-group',
  parts: {
    root: [
      { kind: 'class', includes: 'grid', why: WHY_COLUMNS },
      { kind: 'class', includes: ACC_GROUP_GAP, why: WHY_SEAM },
      { kind: 'attr', name: 'data-sdk-columns', expect: /^[1-9]\d*$/, why: WHY_COLUMNS },
      { kind: 'css', property: 'row-gap', expect: seam, why: WHY_SEAM },
      { kind: 'css', property: 'column-gap', expect: seam, why: WHY_SEAM },
    ],
    tile: [
      { kind: 'class', includes: surfaceClass, why: WHY_FRAME },
      { kind: 'class', includes: 'p-4', why: WHY_FRAME },
      { kind: 'attr', name: 'data-sdk-corners', expect: /^[oi]{4}$/, why: WHY_CORNER },
      { kind: 'attr', name: 'data-sdk-figure-repeat', expect: (v: string) => v !== 'true', why: WHY_NO_REPEAT },
      { kind: 'attr', name: 'data-sdk-header-unit-repeat', expect: (v: string) => v !== 'true', why: WHY_NO_HEADER_UNIT },
      { kind: 'attr', name: 'data-sdk-redundant-subtext', expect: (v: string) => v === '', why: WHY_NO_REDUNDANT_SUBTEXT },
      { kind: 'attr', name: 'data-sdk-positive-mark', expect: (v: string) => v !== 'true', why: WHY_NO_POSITIVE_DOT },
      { kind: 'css', property: 'border-start-start-radius', expect: radius, why: WHY_CORNER },
      { kind: 'css', property: 'border-start-end-radius', expect: radius, why: WHY_CORNER },
      { kind: 'css', property: 'border-end-start-radius', expect: radius, why: WHY_CORNER },
      { kind: 'css', property: 'border-end-end-radius', expect: radius, why: WHY_CORNER },
    ],
  },
} as const;
