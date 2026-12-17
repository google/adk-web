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

// The WAI-ARIA window splitter pattern (https://www.w3.org/WAI/ARIA/apg/patterns/windowsplitter/): a focusable
// separator with a name, aria-valuenow inside aria-valuemin and aria-valuemax, and aria-controls naming the primary
// pane. A vertical splitter moves with Left and Right, a horizontal one with Up and Down; Home and End go to the
// limits; Enter collapses the pane and Enter again restores it (an edge without a collapse goes to its default size
// and back). ACC adds the resize edge treatment: the resize cursor is the one cue, with no tooltip and
// nothing drawn at rest. The checks put the size back where it was.

import { canFocus } from '../../core/kernel/dom.ts';
import { accessibleName, danglingReferences, describe, isShown } from '../aria.ts';
import type { PatternDefinition, PatternRule, RuleContext } from '../engine.ts';

interface SplitterShared {
  edges: HTMLElement[];
}
const shared = (context: RuleContext) => context.shared as unknown as SplitterShared;
const SOURCE = '(APG window splitter)';
const ACC = '(ACC resize edge, UI kit D-83)';

const isOff = (el: Element) => el.getAttribute('aria-disabled') === 'true';
const vertical = (el: Element) => el.getAttribute('aria-orientation') === 'vertical';
const now = (el: Element) => Number(el.getAttribute('aria-valuenow'));
const min = (el: Element) => Number(el.getAttribute('aria-valuemin'));
const max = (el: Element) => Number(el.getAttribute('aria-valuemax'));
const keysOf = (el: Element): [string, string] => (vertical(el) ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']);
const CURSORS: Record<'vertical' | 'horizontal', readonly string[]> = {
  vertical: ['col-resize', 'ew-resize', 'e-resize', 'w-resize'],
  horizontal: ['row-resize', 'ns-resize', 'n-resize', 's-resize'],
};

const focus = async (context: RuleContext, el: HTMLElement) => {
  if (context.doc.activeElement !== el) await context.step(() => el.focus());
};

/** Brings the size back to `start` with the arrow keys, from whichever side. */
async function restore(context: RuleContext, el: HTMLElement, start: number) {
  for (const key of keysOf(el)) {
    for (let guard = 0; guard < 400 && now(el) !== start; guard++) {
      const before = now(el);
      const distance = Math.abs(start - before);
      await context.press(key);
      const after = Math.abs(start - now(el));
      if (after >= distance) {
        // That key moved away (or not at all): undo it and try the other.
        if (now(el) !== before) await context.press(keysOf(el).find((other) => other !== key) as string);
        break;
      }
    }
  }
}

const enabled = (context: RuleContext) => shared(context).edges.filter((el) => !isOff(el));

const rules: PatternRule[] = [
  {
    id: 'present',
    title: 'The root holds a focusable separator',
    run(context) {
      if (!shared(context).edges.length) context.fail(`has no focusable element with role separator, so it is not a window splitter ${SOURCE}.`, context.root);
    },
  },
  {
    id: 'name',
    title: 'Every splitter has a name',
    requires: ['present'],
    run(context) {
      for (const el of shared(context).edges) if (!accessibleName(el)) context.fail(`a splitter needs aria-label or aria-labelledby ${SOURCE}.`, el);
    },
  },
  {
    id: 'value',
    title: 'aria-valuenow sits inside aria-valuemin and aria-valuemax',
    requires: ['present'],
    run(context) {
      for (const el of shared(context).edges) {
        if (!el.hasAttribute('aria-valuenow')) context.fail(`has no aria-valuenow, the primary pane's size ${SOURCE}.`, el);
        else if (!el.hasAttribute('aria-valuemin') || !el.hasAttribute('aria-valuemax')) context.fail(`needs aria-valuemin and aria-valuemax ${SOURCE}.`, el);
        else if (![now(el), min(el), max(el)].every(Number.isFinite) || min(el) > max(el)) context.fail(`the values ${now(el)}, ${min(el)} to ${max(el)} are not numbers in a range ${SOURCE}.`, el);
        else if (now(el) < min(el) || now(el) > max(el)) context.fail(`aria-valuenow ${now(el)} sits outside ${min(el)} to ${max(el)} ${SOURCE}.`, el);
      }
    },
  },
  {
    id: 'orientation',
    title: 'aria-orientation is vertical or horizontal',
    requires: ['present'],
    run(context) {
      for (const el of shared(context).edges) {
        const value = el.getAttribute('aria-orientation');
        if (value !== null && value !== 'vertical' && value !== 'horizontal') context.fail(`aria-orientation is "${value}" ${SOURCE}.`, el);
      }
    },
  },
  {
    id: 'controls',
    title: 'aria-controls names the primary pane',
    requires: ['present'],
    run(context) {
      for (const el of shared(context).edges) {
        if (!el.getAttribute('aria-controls')) context.fail(`names no pane; give it aria-controls with the primary pane's id ${SOURCE}.`, el);
      }
      for (const el of shared(context).edges) {
        for (const { attribute, id } of danglingReferences(el)) context.fail(`${attribute} points at "${id}", which is not in the page (ARIA).`, el);
      }
    },
  },
  {
    id: 'arrows',
    title: 'The arrow keys along the edge move it both ways',
    requires: ['value'],
    async run(context) {
      const edges = enabled(context);
      if (!edges.length) return context.skip('every splitter is disabled.');
      for (const el of edges) {
        await focus(context, el);
        const start = now(el);
        const [a, b] = keysOf(el);
        await context.press(a);
        const afterA = now(el);
        await context.press(b);
        const afterB = now(el);
        // At a limit one key does nothing; the other must still move it.
        if (afterA === start && afterB === start) context.fail(`${a} and ${b} left aria-valuenow at ${start} ${SOURCE}.`, el);
        else if (afterA !== start && afterB === afterA) context.fail(`${b} should move the edge back after ${a}, but aria-valuenow stayed ${afterA} ${SOURCE}.`, el);
        await restore(context, el, start);
      }
    },
  },
  {
    id: 'home-end',
    title: 'Home and End go to the limits',
    requires: ['value'],
    async run(context) {
      const edges = enabled(context);
      if (!edges.length) return context.skip('every splitter is disabled.');
      for (const el of edges) {
        await focus(context, el);
        const start = now(el);
        await context.press('End');
        if (now(el) !== max(el)) context.fail(`End should set aria-valuenow to aria-valuemax ${max(el)}, but it is ${now(el)} ${SOURCE}.`, el);
        await context.press('Home');
        if (now(el) !== min(el)) context.fail(`Home should set aria-valuenow to aria-valuemin ${min(el)}, but it is ${now(el)} ${SOURCE}.`, el);
        if (max(el) - start < start - min(el)) await context.press('End');
        await restore(context, el, start);
      }
    },
  },
  {
    id: 'enter-toggles',
    title: 'Enter collapses (or resets) the pane, and Enter again restores it',
    requires: ['value'],
    async run(context) {
      const edges = enabled(context);
      if (!edges.length) return context.skip('every splitter is disabled.');
      for (const el of edges) {
        await focus(context, el);
        const start = now(el);
        await context.press('Enter');
        let before = start;
        if (now(el) === start) {
          // Already at the default: move off it, then Enter must go there and back.
          const [a, b] = keysOf(el);
          await context.press(a);
          if (now(el) === start) await context.press(b);
          before = now(el);
          await context.press('Enter');
        }
        const toggled = now(el);
        if (toggled === before) {
          context.fail(`Enter should collapse the pane, or take it to its default size, but aria-valuenow stayed ${before} ${SOURCE}.`, el);
        } else {
          await context.press('Enter');
          if (now(el) !== before) context.fail(`Enter again should restore aria-valuenow to ${before}, but it is ${now(el)} ${SOURCE}.`, el);
        }
        if (context.doc.activeElement !== el) context.fail(`focus should stay on the splitter after Enter, but went to ${describe(context.doc.activeElement)} ${SOURCE}.`, el);
        await restore(context, el, start);
      }
    },
  },
  {
    id: 'cursor',
    title: 'The resize cursor is the cue',
    requires: ['present'],
    run(context) {
      const view = context.doc.defaultView;
      for (const el of enabled(context)) {
        const cursor = view?.getComputedStyle(el).cursor ?? '';
        const wanted = CURSORS[vertical(el) ? 'vertical' : 'horizontal'];
        if (!wanted.includes(cursor)) context.fail(`shows cursor "${cursor || 'auto'}"; a resize edge shows ${wanted[0]} ${ACC}.`, el);
      }
    },
  },
  {
    id: 'no-tooltip',
    title: 'No tooltip on the edge',
    requires: ['present'],
    run(context) {
      for (const el of shared(context).edges) {
        if (el.hasAttribute('title')) context.fail(`has a title tooltip; the cursor is the cue, with no "Drag to resize" text ${ACC}.`, el);
        const described = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
        if (described.some((id) => context.doc.getElementById(id)?.getAttribute('role') === 'tooltip')) context.fail(`is described by a tooltip ${ACC}.`, el);
      }
    },
  },
  {
    id: 'no-grip',
    title: 'Nothing draws at rest: no grip, no line',
    requires: ['present'],
    async run(context) {
      const view = context.doc.defaultView;
      const edges = shared(context).edges.filter((el) => {
        const box = el.getBoundingClientRect();
        return box.width > 0 || box.height > 0;
      });
      if (!edges.length) return context.skip('needs layout (a real browser).');
      const active = context.doc.activeElement as HTMLElement | null;
      if (active && edges.includes(active)) await context.step(() => active.blur());
      // A focus mark fading out after the blur is not drawn at rest: wait for running transitions to end.
      const running = edges.flatMap((el) => el.getAnimations?.({ subtree: true }) ?? []);
      if (running.length) {
        await context.step(() => {});
        await Promise.race([Promise.all(running.map((animation) => animation.finished.catch(() => undefined))), new Promise((resolve) => setTimeout(resolve, 1000))]);
      }
      const painted = (el: Element) => {
        const style = view?.getComputedStyle(el);
        if (!style || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
        const box = el.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) return false;
        const fill = style.backgroundColor;
        const filled = !!fill && fill !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(fill);
        const lined = ['Top', 'Right', 'Bottom', 'Left'].some((side) => parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0);
        return filled || lined || style.boxShadow !== 'none';
      };
      for (const el of edges) {
        const hidden = (node: Element) => {
          for (let at: Element | null = node; at && at !== el.parentElement; at = at.parentElement) {
            const style = view?.getComputedStyle(at);
            if (style && (style.visibility === 'hidden' || Number(style.opacity) === 0)) return true;
          }
          return false;
        };
        const drawn = [el, ...el.querySelectorAll('*')].find((node) => !hidden(node) && painted(node));
        if (drawn) context.fail(`${describe(drawn)} draws at rest; an edge shows only the cursor, and a 2px mark on keyboard focus ${ACC}.`, el);
      }
    },
  },
];

export const pattern: PatternDefinition = {
  name: 'splitter',
  locate(context) {
    const all = [context.root, ...context.root.querySelectorAll('[role="separator"]')];
    shared(context).edges = all.filter(
      (el): el is HTMLElement => el instanceof HTMLElement && el.getAttribute('role') === 'separator' && isShown(el) && (canFocus(el) || isOff(el)),
    );
    return null;
  },
  rules,
};
