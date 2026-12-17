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

// The hover card census: every hover card goes through an owner, so a new host that
// uses one needs no entry here. The owners are the SDK pattern (`sdk/patterns/hover-card/HoverCard.tsx`, on
// `hoverCardPreset`), the kit adapter (`ui/shared/calm/hoverCard.tsx`: `useHover`, `useHoverCard`, `useHoverMenu`,
// `HoverFloat`, `HoverDialogFloat`, `HoverCard`) and the fleet tables' provider on it (`Hoverable`, `HoverTrigger`,
// `useFleetHover`). What the owners draw is proven by rendering in `hoverCardRenderedCensus.test.tsx`: it opens each form
// and finds each card by what it renders (a hover card header in the frame), never by a list.
//
// The guard finds hover cards built without an owner, by what a file renders and by what it imports:
//   - FRAME: it draws the hover card's frame or parts (`ACC_HOVER_CARD`, `HoverHeader`, `data-hover-header`) but
//     neither renders nor hands its card to an owner, or draws them in a portal of its own;
//   - FLOAT: it opens a tip or a card of its own on a resting pointer (`onPointerEnter` and `createPortal` with the
//     float surface and `role="tooltip"` or `"dialog"`), outside an owner;
//   - SLOT: it reaches past the owners into the page's hover slot (`ui/shared/calm/hover.ts`, `sdk/core/popups/hover.ts`).
// `HAND_BUILT` lists the files found today, each with its owner to move to. It can only shrink: a new file fails, and a
// listed file that no longer hand-builds fails until its entry is removed. Never add an entry to pass.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SRC, readSource, sourcePaths } from '../../../../../test/sourceIndex.ts';

/** The owners and the slot's own modules: they build what the rest must not. */
const OWNERS = new Set([
  'ui/shared/calm/hoverCard.tsx',
  'ui/shared/calm/hover.ts',
  'sdk/patterns/hover-card/HoverCard.tsx',
  'sdk/patterns/hover-card/treatment.ts',
  'ui/tooltip/hoverQuiet.ts',
  'ui/tooltip/tooltipWarmth.ts',
]);
/** The SDK's popup machinery owns the slot it defines. */
const OWNER_DIRS = ['sdk/core/popups/'];

const FRAME = /\bACC_HOVER_CARD\b|<HoverHeader\b|data-hover-header/;
const USES_OWNER = /<HoverFloat\b|<HoverCard\b|usePopup\(\s*hoverCardPreset|\buseHover(Card|Menu)?\(|<Hoverable\b|<HoverTrigger\b|\buseFleetHover\(/;
const FLOAT = /onPointerEnter[\s\S]*createPortal|createPortal[\s\S]*onPointerEnter/;
const FLOAT_SURFACE = /\bACC_FLOAT_SURFACE(_INVERSE)?\b/;
/** What the float is: a tip or a card (a toast or a menu is another family's). */
const FLOAT_ROLE = /role="(tooltip|dialog)"/;
/** An owner's float: the frame drawn in a portal of a file's own is hand-built, even beside owner hooks. */
const OWNER_FLOAT = /<HoverFloat\b|<HoverCard\b|usePopup\(\s*hoverCardPreset/;
const SLOT = /from\s+'[^']*(?:calm\/hover|popups\/hover|\.\/hover)\.ts'/;

/** Hand-built hover surfaces left today, each with the owner it moves to. Shrink only. */
const HAND_BUILT: Record<string, string> = {
  'features/fleet/home/HomeTickRail.tsx':
    'FLOAT: an inverse tip pill on a resting pointer, outside the hover slot; move it to the kit Tooltip',
};

const rel = (f: string) => path.relative(SRC, f).split(path.sep).join('/');
const isTest = (f: string) => /(^|\/)__tests__\/|\.test\.tsx?$|\.spec\.tsx?$/.test(f);

/** Why a file hand-builds a hover card, or null when it does not. */
export function handBuiltReason(file: string, code: string): string | null {
  if (OWNERS.has(file) || OWNER_DIRS.some((d) => file.startsWith(d))) return null;
  const owner = USES_OWNER.test(code);
  if (SLOT.test(code)) return 'SLOT';
  if (FRAME.test(code) && (!owner || (/createPortal\(/.test(code) && !OWNER_FLOAT.test(code)))) return 'FRAME';
  if (FLOAT.test(code) && FLOAT_SURFACE.test(code) && FLOAT_ROLE.test(code) && !owner) return 'FLOAT';
  return null;
}

const handBuilt = () =>
  sourcePaths(SRC)
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => [rel(f), f] as const)
    .filter(([file]) => !isTest(file))
    .map(([file, f]) => [file, handBuiltReason(file, readSource(f))] as const)
    .filter((entry): entry is readonly [string, string] => entry[1] !== null);

describe('the hover card census', () => {
  it('finds no hover card built without an owner, beyond the shrinking list', () => {
    const found = handBuilt();
    const fresh = found.filter(([file]) => !(file in HAND_BUILT)).map(([file, why]) => `${file} (${why})`);
    expect(fresh, 'build the card with HoverCard (sdk/patterns/hover-card) or the kit owner (ui/shared/calm/hoverCard.tsx); see src/sdk/docs/patterns-hover-card.md').toEqual([]);
  });

  it('lists only files that still hand-build one (the list can only shrink)', () => {
    const found = new Set(handBuilt().map(([file]) => file));
    expect(Object.keys(HAND_BUILT).filter((file) => !found.has(file))).toEqual([]);
  });

  it('sees the owners’ hosts, so an empty scan cannot pass for a clean one', () => {
    const hosts = sourcePaths(SRC)
      .filter((f) => /\.tsx$/.test(f) && !isTest(rel(f)))
      .filter((f) => USES_OWNER.test(readSource(f)));
    expect(hosts.length).toBeGreaterThanOrEqual(8);
  });

  it('flags each kind of hand-built card it names', () => {
    expect(handBuiltReason('features/x/A.tsx', "<div className={ACC_HOVER_CARD}><HoverHeader title='t' /></div>")).toBe('FRAME');
    expect(handBuiltReason('features/x/B.tsx', "import { claimAccHover } from '../../ui/shared/calm/hover.ts';")).toBe('SLOT');
    expect(
      handBuiltReason('features/x/C.tsx', "<span onPointerEnter={open} />{open && createPortal(<div role=\"tooltip\" className={ACC_FLOAT_SURFACE} />, document.body)}"),
    ).toBe('FLOAT');
    // Legacy fleet provider pattern: owner hooks around a portal of its own.
    expect(handBuiltReason('features/x/E.tsx', "const api = useFleetHover(); createPortal(<div className={ACC_HOVER_CARD} />, document.body)")).toBe('FRAME');
    expect(handBuiltReason('features/x/D.tsx', "<HoverFloat anchor={a}><div className={ACC_HOVER_CARD}><HoverHeader title='t' /></div></HoverFloat>")).toBeNull();
  });
});
