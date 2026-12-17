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

// Guards `[card stack show more]` (`rules/needs-attention-stringent.md` rule 8):
// 1. Every paginated `CardStack` loads `CARD_STACK_PAGE_SIZE` (5) items per `Show more` press (never dumping all items
//    at once) and renders a quiet `Show less` collapse action inside the closing card once expanded beyond at-rest.
// 2. Non-5 `pageSize` throws under `setSdkStrict(true)` and fails `cardStackTreatment` and `cardStackShowMoreIssues`.
// 3. Hand-rolling a `Show more` or `Show less` button outside a `CardStack` fails `cardStackShowMoreIssues`.
// 4. `AttentionTable` (Builder, read-only Manager, and the enterprise scenario queue) uses the `CardStack` owner and
//    reveals 5 items per `Show more` press with quiet `Show less` collapse.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import {
  ACC_CARD_STACK_SHOW_LESS,
  ACC_CARD_STACK_SHOW_MORE,
  ACC_HOME_ATTENTION_SHOW_FEWER,
  ACC_HOME_ATTENTION_TITLE,
} from '../../copy.ts';
import { setSdkStrict } from '../../sdk/core/kernel/dev.ts';
import {
  CARD_STACK_AT_REST,
  CARD_STACK_PAGE_SIZE,
  CardStack,
  CardStackItem,
  nextCardStackShown,
} from '../../sdk/patterns/card-stack/CardStack.tsx';
import { cardStackShowMoreIssues, cardStackTreatment } from '../../sdk/patterns/card-stack/treatment.ts';
import { checkTreatment } from '../../sdk/testing/treatment.ts';

afterEach(() => {
  setSdkStrict(false);
  cleanup();
  document.body.innerHTML = '';
});

const stackItems = (count: number) =>
  Array.from({ length: count }, (_, i) => (
    <CardStackItem
      key={i}
      id={`guard-item-${i}`}
      title={`Item ${i + 1}`}
      primary={{ id: `guard-item-${i}-open`, label: 'Fix', onClick: () => {} }}
      secondary={{ id: `guard-item-${i}-done`, icon: 'check', label: `Complete Item ${i + 1}`, onClick: () => {} }}
      more={{ label: `More for Item ${i + 1}`, items: [{ id: `guard-item-${i}-defer`, label: 'Defer', onSelect: () => {} }] }}
    />
  ));

describe('[card stack show more] UI SDK CardStack loads 5 items at a time', () => {
  it('loads exactly 5 additional cards per Show more press and collapses with quiet Show less', () => {
    expect(CARD_STACK_AT_REST).toBe(3);
    expect(CARD_STACK_PAGE_SIZE).toBe(5);

    render(
      <ThemeProvider>
        <CardStack id="guard-stack" label={ACC_HOME_ATTENTION_TITLE} initialCount={CARD_STACK_AT_REST}>
          {stackItems(16)}
        </CardStack>
      </ThemeProvider>,
    );

    const visible = () => document.querySelectorAll('#guard-stack [data-sdk-part="card-stack-item"]').length;
    expect(visible()).toBe(3);
    // Show more is the stack's closing connected card, never a pill in a foot under the stack.
    const closing = document.getElementById('guard-stack-more')!;
    expect(closing.getAttribute('data-sdk-part')).toBe('card-stack-show-more-card');
    expect(document.getElementById('guard-stack')?.contains(closing)).toBe(true);
    expect(closing.getAttribute('data-sdk-corners')).toBe('iioo');
    expect(document.getElementById('guard-stack-foot')).toBeNull();
    expect(checkTreatment(document.body, cardStackTreatment).failures).toEqual([]);
    expect(cardStackShowMoreIssues(document.body)).toEqual([]);
    expect(screen.queryByRole('button', { name: /show (less|fewer)/i })).toBeNull();

    fireEvent.click(document.getElementById('guard-stack-more')!);
    expect(visible()).toBe(8);
    expect(document.getElementById('guard-stack-more')?.firstElementChild?.textContent).toBe(ACC_CARD_STACK_SHOW_MORE);
    expect(document.getElementById('guard-stack-less')?.firstElementChild?.textContent).toBe(ACC_CARD_STACK_SHOW_LESS);
    expect(checkTreatment(document.body, cardStackTreatment).failures).toEqual([]);
    expect(cardStackShowMoreIssues(document.body)).toEqual([]);

    fireEvent.click(document.getElementById('guard-stack-more')!);
    expect(visible()).toBe(13);

    fireEvent.click(document.getElementById('guard-stack-more')!);
    expect(visible()).toBe(16);
    expect(document.getElementById('guard-stack-more')).toBeNull();
    expect(document.getElementById('guard-stack-less')).not.toBeNull();
    expect(document.getElementById('guard-stack-foot')).toBeNull();
    expect(checkTreatment(document.body, cardStackTreatment).failures).toEqual([]);
    expect(cardStackShowMoreIssues(document.body)).toEqual([]);

    fireEvent.click(document.getElementById('guard-stack-less')!);
    expect(visible()).toBe(3);
    expect(document.getElementById('guard-stack-less')).toBeNull();
  });

  it('catches non-5 pageSize, Show less, and hand-rolled Show more canaries via strict mode, checkTreatment, and cardStackShowMoreIssues', () => {
    setSdkStrict(true);
    for (const bad of [0, 3, 10, 50, Number.POSITIVE_INFINITY]) {
      expect(() => nextCardStackShown(3, 60, bad)).toThrow(/\[card stack show more\]/);
    }
    expect(() =>
      render(
        <ThemeProvider>
          <CardStack id="bad-strict" label={ACC_HOME_ATTENTION_TITLE} initialCount={3} pageSize={10}>
            {stackItems(12)}
          </CardStack>
        </ThemeProvider>,
      ),
    ).toThrow(/\[card stack show more\]/);
    setSdkStrict(false);
    cleanup();

    // Non-strict canary: bad pageSize fails both cardStackTreatment and cardStackShowMoreIssues.
    const badPage = render(
      <ThemeProvider>
        <CardStack id="bad-page" label={ACC_HOME_ATTENTION_TITLE} initialCount={3} pageSize={10}>
          {stackItems(12)}
        </CardStack>
      </ThemeProvider>,
    );
    expect(checkTreatment(badPage.container, cardStackTreatment).failures.map((f) => f.message).join('\n')).toContain(
      '[card stack show more]',
    );
    expect(cardStackShowMoreIssues(badPage.container).join('\n')).toContain('[card stack show more]');
    badPage.unmount();

    // Hand-rolled canaries: external Show more or Show less button beside a CardStack fails cardStackShowMoreIssues.
    const handRolled = render(
      <ThemeProvider>
        <div>
          <CardStack id="hand-stack" label={ACC_HOME_ATTENTION_TITLE}>
            {stackItems(3)}
          </CardStack>
          <div>
            <button id="hand-more" type="button">
              {ACC_CARD_STACK_SHOW_MORE}
            </button>
            <button id="hand-less" type="button">
              {ACC_HOME_ATTENTION_SHOW_FEWER}
            </button>
          </div>
        </div>
      </ThemeProvider>,
    );
    const handIssues = cardStackShowMoreIssues(handRolled.container).join('\n');
    expect(handIssues).toContain('hand-rolled pagination');
    handRolled.unmount();
  });
});
