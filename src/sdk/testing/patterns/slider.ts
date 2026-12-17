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

// The WAI-ARIA slider pattern (https://www.w3.org/WAI/ARIA/apg/patterns/slider/): every slider thumb in the root has
// a name and a value inside its range, takes focus, and its keys move the value: Up and Right raise it (Left in right
// to left), Down and Left lower it, Home and End go to the ends, Page Up and Page Down (optional) take larger steps.
// The checks put the value back where it was. A two-axis thumb (`createArea`, `data-sdk-value-y`) moves y with Up,
// Down and the page keys, and x with the rest. Native `<input type="range">` counts.

import { canFocus } from '../../core/kernel/dom.ts';
import { isRTL } from '../../core/kernel/env.ts';
import { accessibleName, danglingReferences, isShown } from '../aria.ts';
import type { PatternDefinition, PatternRule, RuleContext } from '../engine.ts';

interface SliderShared {
  thumbs: HTMLElement[];
}
const shared = (context: RuleContext) => context.shared as unknown as SliderShared;
const SOURCE = '(APG slider)';

const isRange = (el: Element): el is HTMLInputElement => el instanceof HTMLInputElement && el.type === 'range';
const isSlider = (el: Element) => el.getAttribute('role')?.trim().split(/\s+/)[0] === 'slider' || (isRange(el) && !el.getAttribute('role'));
const isOff = (el: Element) => el.getAttribute('aria-disabled') === 'true' || (el as HTMLInputElement).disabled === true;
const isReadOnly = (el: Element) => el.getAttribute('aria-readonly') === 'true';
const isVertical = (el: Element) => (el.getAttribute('aria-orientation') ?? (el as HTMLElement).dataset?.orientation) === 'vertical';
const hasY = (el: Element) => el.hasAttribute('data-sdk-value-y');

const num = (raw: string | null | undefined, fallback: number) => (raw === null || raw === undefined || raw === '' ? fallback : Number(raw));
/** The value a screen reader reads: `aria-valuenow`, else a range input's own value. */
export const sliderValue = (el: Element): number => num(el.getAttribute('aria-valuenow'), isRange(el) ? Number(el.value) : NaN);
export const sliderMin = (el: Element): number => num(el.getAttribute('aria-valuemin'), isRange(el) ? num(el.min, 0) : 0);
export const sliderMax = (el: Element): number => num(el.getAttribute('aria-valuemax'), isRange(el) ? num(el.max, 100) : 100);
const yValue = (el: Element) => Number(el.getAttribute('data-sdk-value-y'));
const yMin = (el: Element) => num(el.getAttribute('data-sdk-value-y-min'), 0);
const yMax = (el: Element) => num(el.getAttribute('data-sdk-value-y-max'), 1);

interface Axis {
  read: () => number;
  min: () => number;
  max: () => number;
  up: string;
  down: string;
  name: string;
}

/** The axes a thumb's keys move, each with its raise and lower keys. */
function axesOf(thumb: HTMLElement): Axis[] {
  const rtl = isRTL(thumb);
  const across: Axis = {
    read: () => sliderValue(thumb),
    min: () => sliderMin(thumb),
    max: () => sliderMax(thumb),
    up: rtl ? 'ArrowLeft' : 'ArrowRight',
    down: rtl ? 'ArrowRight' : 'ArrowLeft',
    name: 'aria-valuenow',
  };
  if (hasY(thumb)) return [across, { read: () => yValue(thumb), min: () => yMin(thumb), max: () => yMax(thumb), up: 'ArrowUp', down: 'ArrowDown', name: 'the y value' }];
  const upDown: Axis = { ...across, up: 'ArrowUp', down: 'ArrowDown' };
  return isVertical(thumb) ? [upDown] : [upDown, across];
}

const focus = async (context: RuleContext, el: HTMLElement) => {
  if (context.doc.activeElement !== el) await context.step(() => el.focus());
};

// Presses `key` while it moves `axis` toward `target`, as many times as the first press's move fits.
async function pressToward(context: RuleContext, axis: Axis, target: number, key: string) {
  const below = axis.read() < target;
  const distance = Math.abs(target - axis.read());
  let presses = 1;
  for (let press = 0; press < presses && axis.read() !== target; press++) {
    const before = axis.read();
    await context.press(key);
    const moved = below ? axis.read() - before : before - axis.read();
    if (moved <= 0) return;
    if (!press) presses = Math.floor(distance / moved + 1e-9);
  }
}

async function restore(context: RuleContext, axis: Axis, start: number) {
  if (axis.read() === start) return;
  await pressToward(context, axis, start, axis.read() < start ? axis.up : axis.down);
}

const enabled = (context: RuleContext) => shared(context).thumbs.filter((el) => !isOff(el) && !isReadOnly(el));

const rules: PatternRule[] = [
  {
    id: 'present',
    title: 'The root holds a slider',
    run(context) {
      if (!shared(context).thumbs.length) context.fail(`has no element with role slider, so it is not a slider ${SOURCE}.`, context.root);
    },
  },
  {
    id: 'name',
    title: 'Every thumb has a name',
    requires: ['present'],
    run(context) {
      for (const thumb of shared(context).thumbs) {
        const native = isRange(thumb) ? [...(thumb.labels ?? [])].length > 0 : false;
        if (!accessibleName(thumb) && !native) context.fail(`each thumb needs its own aria-label or aria-labelledby ${SOURCE}.`, thumb);
      }
    },
  },
  {
    id: 'value',
    title: 'Every thumb has a value inside its range',
    requires: ['present'],
    run(context) {
      for (const thumb of shared(context).thumbs) {
        const now = sliderValue(thumb);
        const [min, max] = [sliderMin(thumb), sliderMax(thumb)];
        if (!Number.isFinite(now)) context.fail(`has no aria-valuenow, the value a screen reader reads ${SOURCE}.`, thumb);
        else if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) context.fail(`aria-valuemin ${min} and aria-valuemax ${max} are not a range ${SOURCE}.`, thumb);
        else if (now < min || now > max) context.fail(`aria-valuenow ${now} sits outside ${min} to ${max} ${SOURCE}.`, thumb);
      }
    },
  },
  {
    id: 'orientation',
    title: 'aria-orientation, when set, is horizontal or vertical',
    requires: ['present'],
    run(context) {
      for (const thumb of shared(context).thumbs) {
        const value = thumb.getAttribute('aria-orientation');
        if (value !== null && value !== 'horizontal' && value !== 'vertical') context.fail(`aria-orientation is "${value}" ${SOURCE}.`, thumb);
      }
    },
  },
  {
    id: 'references',
    title: 'Every id reference resolves',
    requires: ['present'],
    run(context) {
      for (const thumb of shared(context).thumbs) {
        for (const { attribute, id } of danglingReferences(thumb)) context.fail(`${attribute} points at "${id}", which is not in the page (ARIA).`, thumb);
      }
    },
  },
  {
    id: 'focusable',
    title: 'Every enabled thumb takes focus',
    requires: ['present'],
    run(context) {
      for (const thumb of shared(context).thumbs) {
        if (!isOff(thumb) && !canFocus(thumb)) context.fail(`a thumb is reached with Tab: tabindex="0" ${SOURCE}.`, thumb);
      }
    },
  },
  {
    id: 'arrows',
    title: 'Arrow keys raise and lower the value',
    requires: ['value', 'focusable'],
    async run(context) {
      const thumbs = enabled(context);
      if (!thumbs.length) return context.skip('every thumb is disabled or read-only.');
      for (const thumb of thumbs) {
        await focus(context, thumb);
        for (const axis of axesOf(thumb)) {
          const start = axis.read();
          // At the top, lower first; each pair must move both ways.
          const order: [string, boolean][] = start >= axis.max() ? [[axis.down, false], [axis.up, true]] : [[axis.up, true], [axis.down, false]];
          for (const [key, raise] of order) {
            const before = axis.read();
            await context.press(key);
            const after = axis.read();
            if (raise ? !(after > before) : !(after < before)) {
              context.fail(`${key} should ${raise ? 'raise' : 'lower'} ${axis.name} from ${before}, but it is ${after} ${SOURCE}.`, thumb);
            }
          }
          await restore(context, axis, start);
        }
      }
    },
  },
  {
    id: 'home-end',
    title: 'Home and End go to the minimum and the maximum',
    requires: ['value', 'focusable'],
    async run(context) {
      const thumbs = enabled(context);
      if (!thumbs.length) return context.skip('every thumb is disabled or read-only.');
      for (const thumb of thumbs) {
        await focus(context, thumb);
        // x for a two-axis thumb; a one-axis thumb reads one value whichever keys move it.
        const axis = axesOf(thumb)[0] as Axis;
        const start = axis.read();
        await context.press('End');
        if (axis.read() !== axis.max()) context.fail(`End should set the value to its maximum, ${axis.max()}, but it is ${axis.read()} ${SOURCE}.`, thumb);
        await context.press('Home');
        if (axis.read() !== axis.min()) context.fail(`Home should set the value to its minimum, ${axis.min()}, but it is ${axis.read()} ${SOURCE}.`, thumb);
        if (axis.max() - start < start - axis.min()) await context.press('End');
        await restore(context, axis, start);
        if (axis.read() !== start) context.fail(`the arrow keys could not bring the value back to ${start}; it is ${axis.read()} ${SOURCE}.`, thumb);
      }
    },
  },
  {
    id: 'page-keys',
    title: 'Page Up raises and Page Down lowers, when they move it',
    requires: ['value', 'focusable'],
    async run(context) {
      const thumbs = enabled(context);
      if (!thumbs.length) return context.skip('every thumb is disabled or read-only.');
      let tried = false;
      for (const thumb of thumbs) {
        await focus(context, thumb);
        // The page keys move y on a two-axis thumb.
        const axis = axesOf(thumb).at(hasY(thumb) ? 1 : 0) as Axis;
        const start = axis.read();
        const first: [string, boolean] = start >= axis.max() ? ['PageDown', false] : ['PageUp', true];
        await context.press(first[0]);
        const after = axis.read();
        if (after === start) continue;
        tried = true;
        if (first[1] ? after < start : after > start) context.fail(`${first[0]} moved the value the wrong way, from ${start} to ${after} ${SOURCE}.`, thumb);
        await restore(context, axis, start);
      }
      if (!tried) context.skip('the page keys move no thumb (optional in the APG).');
    },
  },
  {
    id: 'readonly-stays',
    title: 'A read-only or disabled thumb keeps its value',
    requires: ['present'],
    async run(context) {
      const still = shared(context).thumbs.filter((el) => (isOff(el) || isReadOnly(el)) && canFocus(el));
      if (!still.length) return context.skip('no focusable read-only or disabled thumb.');
      for (const thumb of still) {
        await focus(context, thumb);
        const before = sliderValue(thumb);
        await context.press(before >= sliderMax(thumb) ? 'ArrowLeft' : 'ArrowRight');
        await context.press('End');
        if (sliderValue(thumb) !== before) context.fail(`a read-only or disabled thumb changed from ${before} to ${sliderValue(thumb)} (ARIA: aria-readonly).`, thumb);
      }
    },
  },
];

export const pattern: PatternDefinition = {
  name: 'slider',
  locate(context) {
    const candidates = [context.root, ...context.root.querySelectorAll('[role], input[type="range"]')];
    shared(context).thumbs = candidates.filter((el): el is HTMLElement => el instanceof HTMLElement && isSlider(el) && isShown(el));
    return null;
  },
  rules,
};
