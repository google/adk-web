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

// Guards the object card's anatomy: the title
// at the top start with no subtitle, the status as one dot in the top end corner named in words, the body a list whose
// items hold their details and actions in hover cards, and one footer CTA on the start edge.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ObjectCard, type ObjectCardItem } from '../ObjectCard.tsx';
import { ACC_CARD_BUTTON, ACC_CARD_TITLE } from '../card.ts';
import { expectHoverAnatomy } from '../calm/__tests__/hoverAnatomy.ts';
import { resetAccHoverForTests } from '../calm/hover.ts';

const ITEMS: ObjectCardItem[] = [
  {
    id: 'api:cloudtrace.googleapis.com',
    label: 'Cloud Trace API',
    state: { done: true, label: 'Satisfied' },
    hover: {
      meta: 'Google Cloud API · cloudtrace.googleapis.com',
      lines: ['Free, reversible setup', 'Cost: Free to enable.'],
      actions: [
        { label: 'Open in Cloud Console', href: 'https://console.cloud.google.com/apis/library/cloudtrace.googleapis.com' },
        { label: 'Read docs', href: 'https://cloud.google.com/trace/docs' },
      ],
    },
  },
  {
    id: 'iam_role:roles/cloudtrace.user',
    label: 'Cloud Trace User role',
    state: { done: false, label: 'Missing' },
    hover: { meta: 'IAM role · roles/cloudtrace.user', lines: ['Ask your project admin'], actions: [{ label: 'Copy command', onClick: vi.fn() }] },
  },
  // An item with no state and no hover card: a bullet and its words, no button.
  { id: 'note', label: 'Reads the last 7 days' },
];

const TITLE = 'Cloud Trace & BigQuery';
const SUMMARY = { meta: 'Reliability', lines: ['Feeds traces, token_usage'] };
const STATUS = { tone: 'warning', label: 'Needs setup' } as const;
const CTA_LABEL = 'Set up';

const card = (onCta = vi.fn()) =>
  render(<ObjectCard id="card" title={TITLE} summary={SUMMARY} status={STATUS} items={ITEMS} cta={{ label: CTA_LABEL, onClick: onCta }} />);

describe('the object card (`[object card]`)', () => {
  afterEach(() => {
    cleanup();
    resetAccHoverForTests();
  });

  it('draws the title alone at the top start and the status as one dot in the top end corner', () => {
    card();
    const header = document.querySelector<HTMLElement>('#card [data-object-card-header]')!;
    const [title, dot] = [...header.children] as HTMLElement[];
    expect(title.tagName).toBe('H2');
    expect(title.className).toContain(ACC_CARD_TITLE.split(' ')[0]);
    expect(title.textContent).toBe('Cloud Trace & BigQuery');
    // The dot ends the header row; its words are its accessible name, and no word sits beside it.
    expect(dot.getAttribute('role')).toBe('img');
    expect(dot.getAttribute('aria-label')).toBe('Needs setup');
    expect(dot.textContent).toBe('');
    expect(header.className).toContain('justify-between');
    // No subtitle: nothing between the header and the list.
    expect(header.nextElementSibling?.tagName).toBe('UL');
  });

  it('lists the items, one line each, with a done, open or bullet mark and the state for screen readers', () => {
    card();
    const rows = [...document.querySelectorAll<HTMLElement>('#card [data-object-card-item]')];
    expect(rows.map((r) => r.querySelector('[data-object-card-label]')?.textContent)).toEqual([
      'Cloud Trace API',
      'Cloud Trace User role',
      'Reads the last 7 days',
    ]);
    expect(rows.map((r) => r.querySelector('[data-object-card-mark]')?.getAttribute('data-object-card-mark'))).toEqual(['done', 'open', 'bullet']);
    expect(rows[1].querySelector('[data-object-card-mark]')!.className).toContain('text-ui-warning');
    expect(rows.map((r) => r.querySelector('.sr-only')?.textContent ?? null)).toEqual(['Satisfied', 'Missing', null]);
    // Only an item with a hover card is a control.
    expect(rows.map((r) => !!r.querySelector('button'))).toEqual([true, true, false]);
    // No table, no label | value rows.
    expect(document.querySelector('#card table, #card dl')).toBeNull();
  });

  it('ends with one CTA, the card button, at the footer’s start', () => {
    const onCta = vi.fn();
    card(onCta);
    const footer = document.querySelector<HTMLElement>('#card [data-object-card-footer]')!;
    expect(footer).toBe(document.querySelector('#card')!.lastElementChild);
    const buttons = footer.querySelectorAll('button');
    expect(buttons).toHaveLength(1);
    expect(buttons[0].className).toContain(ACC_CARD_BUTTON.className.split(' ')[0]);
    expect(footer.className).not.toMatch(/justify-(end|between|center)/);
    fireEvent.click(buttons[0]);
    expect(onCta).toHaveBeenCalledTimes(1);
  });

  it('opens an item’s hover card with its details and at most two actions, primary first, to the anatomy', () => {
    card();
    fireEvent.pointerEnter(document.getElementById('card-item-api-cloudtrace-googleapis-com')!, { pointerType: 'mouse' });
    const hovercard = document.querySelector<HTMLElement>('[data-hovercard="object-item"]')!;
    expect(hovercard.querySelector('[data-hover-title]')?.textContent).toBe('Cloud Trace API');
    expect(hovercard.querySelector('[data-hover-meta]')?.textContent).toBe('Google Cloud API · cloudtrace.googleapis.com');
    expect(hovercard.querySelector('[data-object-card-item-state]')?.textContent).toBe('Satisfied');
    const links = [...hovercard.querySelectorAll<HTMLAnchorElement>('[data-hover-action]')];
    expect(links.map((a) => a.textContent)).toEqual(['Open in Cloud Console', 'Read docs']);
    expect(links[0].hasAttribute('data-hover-primary')).toBe(true);
    expect(links.every((a) => a.target === '_blank' && a.rel.includes('noopener'))).toBe(true);
    expectHoverAnatomy(hovercard);
  });

  it('moves focus into the card on a key press, and Escape hands it back to the item', async () => {
    card();
    const row = document.getElementById('card-item-iam_role-roles-cloudtrace-user')!;
    row.focus();
    fireEvent.click(row, { detail: 0 });
    const action = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-hovercard="object-item"] [data-hover-action]');
      expect(el).not.toBeNull();
      return el!;
    });
    expect(row.getAttribute('aria-expanded')).toBe('true');
    action.focus();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.querySelector('[data-hovercard="object-item"]')).toBeNull();
    expect(document.activeElement).toBe(row);
  });

  it('opens the summary from the title: the kind as its meta line, the state and lines in its body', () => {
    card();
    const trigger = document.querySelector<HTMLElement>('#card [data-object-card-summary-trigger]')!;
    expect(trigger.tabIndex).toBe(0);
    fireEvent.pointerEnter(trigger, { pointerType: 'mouse' });
    const summary = document.querySelector<HTMLElement>('[data-object-card-summary] > div')!;
    expect(summary.querySelector('[data-hover-title]')?.textContent).toBe('Cloud Trace & BigQuery');
    expect(summary.querySelector('[data-hover-meta]')?.textContent).toBe('Reliability');
    expect(summary.querySelector('[data-object-card-summary-state]')?.textContent).toBe('Needs setup');
    expect(screen.getByText('Feeds traces, token_usage')).toBeTruthy();
    expectHoverAnatomy(summary);
  });
});
