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

// ACC's hover card, made accessible. The APG has no hover card pattern; this rule set follows its non-modal dialog
// guidance and WCAG 2.2 SC 1.4.13 (see docs/popups.md, "Hover cards and assistive technology"): a focusable trigger
// that keyboard focus opens without moving focus; a card exposed to assistive technology (never aria-hidden) as a
// dialog named by its title; the trigger pointing at it (aria-details, or aria-describedby / aria-controls); Tab from
// the trigger into the card's controls and Shift+Tab back; Escape closing it with focus on the trigger; Tab past its
// last control closing it; every id reference resolving; and the pointer able to cross onto it and rest. Start with
// the card closed.

import { canFocus, tabbables } from '../../core/kernel/dom.ts';
import { hoverExclusivityFaults } from '../../core/popups/index.ts';
import { danglingReferences, describe, roleOf } from '../aria.ts';
import type { PatternDefinition, PatternRule, RuleContext } from '../engine.ts';
import { referencedText } from './dialog.ts';
import { crossOnto, hoverOpen, isPresent, leaveFar, markKeyboard, takesPointer } from './tooltip.ts';

interface CardShared {
  trigger: HTMLElement | null;
  card: HTMLElement | null;
}

const shared = (context: RuleContext) => context.shared as unknown as CardShared;
const LINKS = ['aria-details', 'aria-controls', 'aria-describedby'] as const;
const idsOf = (el: Element | null, attribute: string) => (el?.getAttribute(attribute) ?? '').split(/\s+/).filter(Boolean);

/** The open card: what the trigger points at, else the last shown element marked as a hover card. */
function findCard(context: RuleContext): HTMLElement | null {
  const { trigger } = shared(context);
  for (const attribute of LINKS) {
    for (const id of idsOf(trigger, attribute)) {
      const el = context.doc.getElementById(id);
      if (el && isPresent(el) && !el.closest('[data-sdk-part$="-description"]')) {
        const card = el.closest<HTMLElement>('[data-sdk-preset], [role="dialog"], [role="group"], [role="region"]') ?? el;
        if (isPresent(card)) return card;
      }
    }
  }
  return [...context.doc.querySelectorAll<HTMLElement>('[data-sdk-preset="hovercard"], [data-hovercard]')].filter((el) => isPresent(el)).at(-1) ?? null;
}

async function focusOpen(context: RuleContext): Promise<HTMLElement | null> {
  const { trigger } = shared(context);
  if (!trigger) return null;
  if (context.doc.activeElement === trigger) await context.step(() => trigger.blur());
  markKeyboard(context.doc);
  await context.step(() => trigger.focus());
  const card = findCard(context);
  shared(context).card = card;
  context.watch(card);
  return card;
}

const rules: PatternRule[] = [
  {
    id: 'trigger',
    title: 'The trigger is in the page and takes focus',
    run(context) {
      const { trigger } = shared(context);
      if (!trigger) return context.fail('no trigger found: pass options.trigger.', context.root);
      if (!canFocus(trigger) || trigger.tabIndex < 0) {
        context.fail('the trigger must take keyboard focus (a button or a link), so the card has a keyboard path (WCAG 2.1.1).', trigger);
      }
    },
  },
  {
    id: 'focus-opens',
    title: 'Keyboard focus on the trigger opens the card and leaves focus on the trigger',
    requires: ['trigger'],
    async run(context) {
      const card = await focusOpen(context);
      const { trigger } = shared(context);
      if (!card) return context.fail('keyboard focus on the trigger opened no card the trigger points at (aria-details).', trigger);
      if (context.doc.activeElement !== trigger) context.fail(`opening on focus moved focus to ${describe(context.doc.activeElement)}; it stays on the trigger.`, card);
    },
  },
  {
    id: 'exposed',
    title: 'The open card is exposed to assistive technology (never aria-hidden)',
    requires: ['focus-opens'],
    run(context) {
      const { card } = shared(context);
      if (!card) return;
      for (let node: Element | null = card; node; node = node.parentElement) {
        if (node.getAttribute('aria-hidden') === 'true') {
          return context.fail('the open card (or an ancestor) is aria-hidden, so assistive technology never reaches it; drop aria-hidden and name it.', node);
        }
      }
    },
  },
  {
    id: 'role-name',
    title: 'The card is a dialog named by its title',
    requires: ['focus-opens'],
    run(context) {
      const { card } = shared(context);
      if (!card) return;
      if (roleOf(card) !== 'dialog') context.fail(`the card has role "${roleOf(card) || 'none'}"; give it role dialog (non-modal), so its content is a named place (APG dialog).`, card);
      if (card.getAttribute('aria-modal') === 'true') context.fail('a hover card is not modal: drop aria-modal.', card);
      if (!referencedText(card, 'aria-labelledby') && !card.getAttribute('aria-label')?.trim()) {
        context.fail('the card needs aria-labelledby pointing at its title, or aria-label (APG dialog).', card);
      }
    },
  },
  {
    id: 'trigger-link',
    title: 'The trigger points at the card (aria-details)',
    requires: ['focus-opens'],
    run(context) {
      const { trigger, card } = shared(context);
      if (!card || !trigger) return;
      const linked = LINKS.some((attribute) => idsOf(trigger, attribute).some((id) => card.id === id || !!card.querySelector(`[id="${id}"]`)));
      if (!linked) context.fail('the trigger must point at the open card: aria-details with the card id (and aria-describedby at its summary).', trigger);
    },
  },
  {
    id: 'references',
    title: 'Every id reference on the trigger and in the card resolves',
    requires: ['focus-opens'],
    run(context) {
      const { trigger, card } = shared(context);
      for (const scope of [trigger, card]) {
        if (!scope) continue;
        for (const { el, attribute, id } of danglingReferences(scope)) context.fail(`${attribute} points at "${id}", which is not in the page (ARIA).`, el);
      }
    },
  },
  {
    id: 'tab-enters',
    title: "Tab from the trigger reaches the card's first control, Shift+Tab comes back",
    requires: ['focus-opens'],
    async run(context) {
      const { trigger, card } = shared(context);
      if (!trigger || !card) return;
      const first = tabbables(card)[0];
      if (!first) return context.skip('the card holds no control');
      if (context.doc.activeElement !== trigger) await context.step(() => trigger.focus());
      await context.press('Tab');
      if (context.doc.activeElement !== first) {
        return context.fail(`Tab from the trigger went to ${describe(context.doc.activeElement)}, not the card's first control; the card is portaled, so move focus in (WCAG 2.1.1).`, trigger);
      }
      if (!isPresent(card)) return context.fail('the card closed when focus moved into it.', card);
      await context.press('Shift+Tab');
      if (context.doc.activeElement !== trigger) context.fail(`Shift+Tab from the card's first control went to ${describe(context.doc.activeElement)}, not the trigger.`, first);
    },
  },
  {
    id: 'escape-closes',
    title: 'Escape closes the card, with focus on the trigger (WCAG 1.4.13 dismissable)',
    requires: ['focus-opens'],
    async run(context) {
      const { trigger } = shared(context);
      const card = findCard(context) ?? (await focusOpen(context));
      if (!trigger || !card) return;
      const first = tabbables(card)[0];
      if (first) await context.step(() => first.focus());
      await context.press('Escape');
      if (isPresent(card)) return context.fail('Escape should close the card (WCAG 1.4.13 dismissable).', card);
      if (context.doc.activeElement !== trigger) context.fail(`Escape left focus on ${describe(context.doc.activeElement)}; it goes back to the trigger.`, trigger);
    },
  },
  {
    id: 'tab-out-closes',
    title: 'Tab past the last control closes the card and moves on',
    requires: ['tab-enters'],
    async run(context) {
      const card = await focusOpen(context);
      if (!card) return context.fail('keyboard focus did not open the card again.', shared(context).trigger);
      const last = tabbables(card).at(-1);
      if (!last) return context.skip('the card holds no control');
      await context.step(() => last.focus());
      await context.press('Tab');
      if (isPresent(card)) context.fail('the card stayed open after Tab moved focus past its last control.', card);
      if (card.contains(context.doc.activeElement)) context.fail('focus stayed inside the closed card after Tab.', card);
    },
  },
  {
    id: 'hover-opens',
    title: 'The pointer arriving on the trigger opens the card',
    requires: ['trigger'],
    async run(context) {
      const { trigger } = shared(context);
      if (!trigger) return;
      await hoverOpen(context, trigger);
      const card = findCard(context);
      shared(context).card = card;
      context.watch(card);
      if (!card) return context.fail('the pointer arriving on the trigger opened no card.', trigger);
      for (const fault of hoverExclusivityFaults(context.doc)) context.fail(fault, card);
    },
  },
  {
    id: 'hoverable',
    title: 'The pointer can cross onto the card and rest there (WCAG 1.4.13 hoverable)',
    requires: ['hover-opens'],
    async run(context) {
      const { trigger, card } = shared(context);
      if (!trigger || !card) return;
      if (!takesPointer(card)) return context.fail('the card has pointer-events: none, so the pointer cannot reach its content (WCAG 1.4.13 hoverable).', card);
      await crossOnto(context, trigger, card);
      if (!isPresent(card)) context.fail('the card closed while the pointer crossed onto it (WCAG 1.4.13 hoverable).', card);
    },
  },
  {
    id: 'leave-closes',
    title: 'Leaving for somewhere else closes it after the grace',
    requires: ['hover-opens'],
    async run(context) {
      const card = findCard(context);
      if (!card) return context.skip('no open card to leave');
      await leaveFar(context, card);
      if (isPresent(card)) context.fail('the card stayed after the pointer left the trigger and the card for somewhere else.', card);
    },
  },
];

export const pattern: PatternDefinition = {
  name: 'hovercard',
  locate(context) {
    const state = shared(context);
    const root = context.root as HTMLElement;
    const selector = '[data-sdk-part$="-trigger"], [aria-details]';
    state.trigger = (context.options.trigger as HTMLElement | null | undefined) ?? (root.matches(selector) ? root : (root.querySelector<HTMLElement>(selector) ?? root));
    state.card = null;
    return null;
  },
  rules,
};
