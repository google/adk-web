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

// The card-stack pattern (dom project): its treatment contract, joined corners by position, the three-slot run on
// every card in every state, More holding the rest, a card that opens by Enter, and the gallery demo.
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkTreatment } from '../../../testing/treatment.ts';
import { press } from '../../../testing/input.ts';
import { setSdkStrict } from '../../../core/kernel/dev.ts';
import { demo } from '../../../gallery/demos/cardStack.demo.tsx';
import {
  ACC_CARD_STACK_SHOW_LESS,
  ACC_CARD_STACK_SHOW_MORE,
  SDK_DEMO_CARD_STACK_ITEMS,
  SDK_DEMO_CARD_STACK_LABEL,
  SDK_DEMO_CARD_STACK_RESET,
} from '../../../../copy/sdkTiles.ts';
import {
  CARD_STACK_AT_REST,
  CARD_STACK_PAGE_SIZE,
  CardStack,
  CardStackItem,
  CardStackShowMore,
  ProgressiveShowMoreControls,
  nextCardStackShown,
} from '../CardStack.tsx';
import { ACC_HOME_ATTENTION_SHOW_FEWER, ACC_HOME_ATTENTION_SHOW_MORE } from '../../../../copy.ts';
import { cardStackRunIssues, cardStackShowMoreIssues, cardStackTreatment } from '../treatment.ts';
import { groupCornerIssues } from '../../tile-group/groupCornerAudit.ts';

const run = (step: () => Promise<void>) => act(step);

afterEach(() => {
  setSdkStrict(false);
  cleanup();
  document.body.innerHTML = '';
});

const Stack: React.FC<{
  count: number;
  initialCount?: number;
  pageSize?: number;
  footerEnd?: React.ReactNode;
  onPrimary?: (i: number) => void;
  onDone?: (i: number) => void;
  onOpen?: (i: number) => void;
  onDefer?: (i: number) => void;
  busy?: boolean;
}> = ({ count, initialCount, pageSize, footerEnd, onPrimary, onDone, onOpen, onDefer, busy }) => (
  <CardStack id="todo" label={SDK_DEMO_CARD_STACK_LABEL} initialCount={initialCount} pageSize={pageSize} footerEnd={footerEnd}>
    {Array.from({ length: count }, (_, i) => (
      <CardStackItem
        key={i}
        id={`todo-${i}`}
        title={`Item ${i}`}
        primary={{ id: `todo-${i}-open`, label: 'Open Monitoring', icon: 'monitoring', onClick: () => onPrimary?.(i) }}
        secondary={{ id: `todo-${i}-done`, icon: 'check', label: `Mark done: Item ${i}`, tooltip: 'Mark done', disabled: busy, onClick: () => onDone?.(i) }}
        more={{ label: `More for Item ${i}`, items: [{ id: `todo-${i}-defer`, label: 'Defer', onSelect: () => onDefer?.(i) }] }}
        onOpen={onOpen ? () => onOpen(i) : undefined}
        openLabel={onOpen ? `Item ${i}, Open Monitoring` : undefined}
        data={{ 'data-host-item': String(i) }}
      />
    ))}
  </CardStack>
);

const items = () => [...document.querySelectorAll<HTMLElement>('[data-sdk-part="card-stack-item"]')];

describe('card-stack', () => {
  it('meets its treatment contract and keeps the three-slot run on every card', () => {
    render(<Stack count={4} />);
    const report = checkTreatment(document.body, cardStackTreatment);
    expect(report.failures.map((f) => `${f.id}: ${f.message}`)).toEqual([]);
    expect(cardStackRunIssues(document.body)).toEqual([]);
    expect(screen.getByRole('list', { name: SDK_DEMO_CARD_STACK_LABEL }).children).toHaveLength(4);
  });

  it('joins the stack: the card corner on its top and bottom, small where two cards meet, a lone card round', () => {
    const { rerender } = render(<Stack count={3} />);
    expect(items().map((el) => el.getAttribute('data-sdk-corners'))).toEqual(['ooii', 'iiii', 'iioo']);
    expect(items()[0].className).toMatch(/\brounded-ss-card\b.*\brounded-es-small\b|\brounded-es-small\b.*\brounded-ss-card\b/);
    rerender(<Stack count={1} />);
    expect(items().map((el) => el.getAttribute('data-sdk-corners'))).toEqual(['oooo']);
  });

  it('runs the primary and the icon-only action, keeps a disabled slot in place, and puts the rest in More', async () => {
    const onPrimary = vi.fn();
    const onDone = vi.fn();
    const onDefer = vi.fn();
    const { rerender } = render(<Stack count={2} onPrimary={onPrimary} onDone={onDone} onDefer={onDefer} />);
    fireEvent.click(document.getElementById('todo-1-open')!);
    expect(onPrimary).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getByRole('button', { name: 'Mark done: Item 0' }));
    expect(onDone).toHaveBeenCalledWith(0);
    fireEvent.click(screen.getByRole('button', { name: 'More for Item 1' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Defer' }));
    expect(onDefer).toHaveBeenCalledWith(1);

    rerender(<Stack count={2} busy />);
    expect(screen.getByRole('button', { name: 'Mark done: Item 0' })).toBeDisabled();
    expect(cardStackRunIssues(document.body)).toEqual([]);
  });

  it('opens a card from its headline link, never a link around buttons (XG-06, C-09)', async () => {
    const onOpen = vi.fn();
    const onPrimary = vi.fn();
    render(<Stack count={2} onOpen={onOpen} onPrimary={onPrimary} />);
    // The article is no control: no role and no tab stop. The headline is the link, and no button sits inside it.
    for (const item of items()) {
      expect(item).not.toHaveAttribute('role');
      expect(item).not.toHaveAttribute('tabindex');
    }
    const link = screen.getByRole('link', { name: 'Item 1, Open Monitoring' });
    expect(link.closest('[data-sdk-part="card-stack-title"]')).not.toBeNull();
    expect(link.querySelector('button')).toBeNull();
    for (const link of screen.getAllByRole('link')) expect(link.querySelectorAll('button, [role="button"], a').length).toBe(0);
    expect(checkTreatment(document.body, cardStackTreatment).failures.map((f) => f.id)).toEqual([]);

    await act(async () => link.focus());
    await press(document, 'Enter', run);
    expect(onOpen).toHaveBeenCalledWith(1);
    // A link takes plain Enter only: Space scrolls, and a chord or an input method's pick is not a press.
    await press(document, ' ', run);
    fireEvent.keyDown(link, { key: 'Enter', metaKey: true });
    fireEvent.keyDown(link, { key: 'Enter', isComposing: true });
    expect(onOpen).toHaveBeenCalledTimes(1);
    // A press anywhere on the card lands on the headline's stretched hit area; the run's buttons take their own.
    fireEvent.click(link);
    expect(onOpen).toHaveBeenCalledTimes(2);
    fireEvent.click(document.getElementById('todo-0-open')!);
    expect(onPrimary).toHaveBeenCalledWith(0);
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it('moves between headlines with the arrows', async () => {
    render(<Stack count={3} onOpen={() => {}} />);
    const links = screen.getAllByRole('link');
    await act(async () => links[0].focus());
    await press(document, 'ArrowDown', run);
    expect(document.activeElement).toBe(links[1]);
    await press(document, 'ArrowDown', run);
    await press(document, 'ArrowDown', run);
    expect(document.activeElement).toBe(links[2]);
    await press(document, 'ArrowUp', run);
    expect(document.activeElement).toBe(links[1]);
  });

  it('lets every key from the run reach the page: Escape, shortcuts, a composite above (XG-06 part 3)', () => {
    const above = vi.fn();
    render(
      <div onKeyDown={(event) => above(event.key)}>
        <Stack count={1} onOpen={() => {}} />
      </div>,
    );
    for (const key of ['Escape', 'ArrowDown', 'k', 'Enter', ' ']) fireEvent.keyDown(document.getElementById('todo-0-open')!, { key });
    expect(above.mock.calls.map(([key]) => key)).toEqual(['Escape', 'ArrowDown', 'k', 'Enter', ' ']);
  });

  it('keeps an action that is off in its slot, focusable, with its reason (C-11)', () => {
    render(
      <CardStack label={SDK_DEMO_CARD_STACK_LABEL}>
        <CardStackItem
          id="ro"
          title={SDK_DEMO_CARD_STACK_ITEMS[0].headline}
          primary={{ id: 'ro-open', label: 'Approve', disabled: true, reason: 'Read only in Manager', onClick: () => { throw new Error('locked'); } }}
          secondary={{ id: 'ro-deny', icon: 'close', label: 'Deny', disabled: true, reason: 'Read only in Manager', onClick: () => { throw new Error('locked'); } }}
          more={{ items: [] }}
        />
      </CardStack>,
    );
    const approve = document.getElementById('ro-open')!;
    const deny = document.getElementById('ro-deny')!;
    for (const el of [approve, deny]) {
      expect(el).not.toBeDisabled();
      expect(el).toHaveAttribute('aria-disabled', 'true');
    }
    expect(approve.className).toContain('!bg-ui-state-disabled');
    // A press does nothing.
    fireEvent.click(approve);
    fireEvent.click(deny);
    expect(cardStackRunIssues(document.body)).toEqual([]);
  });

  it('puts the card corner on the outline and small on seams, checked per corner (XG-12)', () => {
    render(<Stack count={3} />);
    expect(groupCornerIssues(items())).toEqual([]);
    // The drift the review measured: the card corner on every corner. The four-corner check catches it.
    items()[1].className = items()[1].className.replace(/rounded-(ss|se|es|ee)-small/g, 'rounded-$1-card');
    expect(groupCornerIssues(items())).toHaveLength(4);
  });

  it('keeps the host data attributes on its card', () => {
    render(<Stack count={2} />);
    expect(items()[1]).toHaveAttribute('data-host-item', '1');
  });

  it('renders its gallery demo as a pattern that meets the contract', () => {
    render(<demo.Component />);
    expect(demo.kind).toBe('pattern');
    expect(checkTreatment(document.body, cardStackTreatment).failures).toEqual([]);
    expect(cardStackRunIssues(document.body)).toEqual([]);
    expect(cardStackShowMoreIssues(document.body)).toEqual([]);
    // Gallery demo paginates 3 at rest -> +5 (8) -> remaining (10).
    expect(items()).toHaveLength(CARD_STACK_AT_REST);
    fireEvent.click(document.getElementById('sdk-demo-card-stack-more')!);
    expect(items()).toHaveLength(CARD_STACK_AT_REST + CARD_STACK_PAGE_SIZE);
  });

  it('draws nothing when given zero items ([empty attention hidden])', () => {
    const { container } = render(<Stack count={0} />);
    expect(container.firstChild).toBeNull();
    expect(document.getElementById('todo')).toBeNull();
  });

  it('paginates incrementally by 5 on Show more, offers quiet Show less once expanded, and restores focus on collapse ([card stack show more])', async () => {
    render(<Stack count={15} initialCount={CARD_STACK_AT_REST} onOpen={() => {}} />);
    expect(CARD_STACK_PAGE_SIZE).toBe(5);
    expect(items()).toHaveLength(3);
    expect(checkTreatment(document.body, cardStackTreatment).failures).toEqual([]);
    expect(cardStackShowMoreIssues(document.body)).toEqual([]);

    const more = () => document.getElementById('todo-more') as HTMLButtonElement | null;
    const less = () => document.getElementById('todo-less') as HTMLButtonElement | null;

    expect(more()?.firstElementChild?.textContent).toBe(ACC_CARD_STACK_SHOW_MORE);
    // Show more is the stack's closing connected card, never a pill in a foot under it.
    expect(document.getElementById('todo')?.contains(more())).toBe(true);
    expect(more()?.getAttribute('data-sdk-part')).toBe('card-stack-show-more-card');
    expect(more()?.getAttribute('data-sdk-page-size')).toBe('5');
    expect(more()?.getAttribute('data-sdk-corners')).toBe('iioo');
    expect(items()[2].getAttribute('data-sdk-corners')).toBe('iiii');
    expect(document.getElementById('todo-foot')).toBeNull();
    expect(less()).toBeNull();

    // 3 -> 8 (+5): closing card holds sibling Show more and quiet Show less buttons (never nested).
    fireEvent.click(more()!);
    expect(items()).toHaveLength(8);
    expect(more()).not.toBeNull();
    expect(less()).not.toBeNull();
    expect(less()?.textContent).toContain(ACC_CARD_STACK_SHOW_LESS);
    expect(less()?.className).toContain('text-ui-on-surface-variant');
    expect(more()?.contains(less())).toBe(false);
    expect(checkTreatment(document.body, cardStackTreatment).failures).toEqual([]);
    expect(cardStackShowMoreIssues(document.body)).toEqual([]);

    // 8 -> 13 (+5)
    fireEvent.click(more()!);
    expect(items()).toHaveLength(13);
    expect(more()).not.toBeNull();
    expect(less()).not.toBeNull();

    // 13 -> 15 (final partial page): Show more hides, quiet Show less remains as closing card, and focus moves to item 13.
    await act(async () => more()!.focus());
    await press(document, 'Enter', run);
    expect(items()).toHaveLength(15);
    expect(more()).toBeNull();
    expect(less()).not.toBeNull();
    expect(less()?.getAttribute('data-sdk-part')).toBe('card-stack-show-more-card');
    expect(less()?.getAttribute('data-sdk-corners')).toBe('iioo');
    expect(document.getElementById('todo-foot')).toBeNull();
    expect(document.activeElement).toBe(items()[13].querySelector('[data-card-stack-open]'));
    expect(checkTreatment(document.body, cardStackTreatment).failures).toEqual([]);
    expect(cardStackShowMoreIssues(document.body)).toEqual([]);

    // Clicking Show less collapses back to 3 items, anchors scroll if scrolled past top, and focuses Show more.
    const stackEl = document.getElementById('todo')!;
    const scrollIntoView = vi.fn();
    stackEl.getBoundingClientRect = () => ({ top: -120 } as DOMRect);
    stackEl.scrollIntoView = scrollIntoView;
    await act(async () => less()!.focus());
    fireEvent.click(less()!);
    expect(items()).toHaveLength(3);
    expect(less()).toBeNull();
    expect(more()).not.toBeNull();
    expect(document.activeElement).toBe(more());
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('keeps footerEnd reachable at 0 items while omitting the empty list shell', () => {
    render(<Stack count={0} initialCount={CARD_STACK_AT_REST} footerEnd={<button id="todo-undo" type="button">{SDK_DEMO_CARD_STACK_RESET}</button>} />);
    expect(document.getElementById('todo')).toBeNull();
    expect(document.getElementById('todo-foot')).not.toBeNull();
    expect(document.getElementById('todo-undo')).not.toBeNull();
  });

  it('keeps Show more inside the stack and only footerEnd in the foot when both show', () => {
    render(<Stack count={6} initialCount={CARD_STACK_AT_REST} footerEnd={<button id="todo-undo" type="button">{SDK_DEMO_CARD_STACK_RESET}</button>} />);
    const foot = document.getElementById('todo-foot')!;
    expect(foot.contains(document.getElementById('todo-undo'))).toBe(true);
    expect(foot.contains(document.getElementById('todo-more'))).toBe(false);
    expect(document.getElementById('todo')?.contains(document.getElementById('todo-more'))).toBe(true);
    expect(cardStackShowMoreIssues(document.body)).toEqual([]);
  });

  it('flags a Show more card moved out of the stack into its foot', () => {
    render(
      <div>
        <Stack count={2} />
        <div id="todo-foot">
          <button type="button" data-sdk-part="card-stack-show-more-card" data-sdk-page-size="5">
            <span>{ACC_CARD_STACK_SHOW_MORE}</span>
          </button>
        </div>
      </div>,
    );
    expect(cardStackShowMoreIssues(document.body).join('\n')).toContain('outside the stack');
  });

  it('enforces pageSize === 5 via sdkWarn (strict throws) and cardStackTreatment / cardStackShowMoreIssues', () => {
    expect(nextCardStackShown(3, 20)).toBe(8);
    expect(nextCardStackShown(18, 20)).toBe(20);

    setSdkStrict(true);
    expect(() => nextCardStackShown(3, 20, 10)).toThrow(/\[card stack show more\]/);
    expect(() => render(<Stack count={12} initialCount={3} pageSize={10} />)).toThrow(/\[card stack show more\]/);
    expect(() => render(<Stack count={12} initialCount={0} />)).toThrow(/\[card stack show more\]/);
    setSdkStrict(false);
    cleanup();

    // In non-strict mode, the DOM attributes let checkTreatment and cardStackShowMoreIssues catch the drift.
    render(<Stack count={12} initialCount={3} pageSize={10} />);
    expect(checkTreatment(document.body, cardStackTreatment).failures.map((f) => f.message).join('\n')).toContain('[card stack show more]');
    expect(cardStackShowMoreIssues(document.body).join('\n')).toContain('[card stack show more]');
  });

  it('keeps stack slots shrink-0 inside a relative list for smooth inline expansion ([inline expand motion])', () => {
    render(<Stack count={10} initialCount={CARD_STACK_AT_REST} />);
    const ul = document.getElementById('todo')!;
    expect(ul.className).toContain('relative');
    const slots = [...ul.querySelectorAll<HTMLElement>(':scope > [data-sdk-part="card-stack-slot"]')];
    expect(slots).toHaveLength(4);
    for (const slot of slots) {
      expect(slot.className).toContain('shrink-0');
    }
  });
});

describe('CardStackShowMore: the stack\'s Show more, Home\'s one Show more (UI review finding 10)', () => {
  afterEach(cleanup);

  it('draws a 36px pill of Body M words, then the 20px expand_more glyph, and runs its action', () => {
    const onClick = vi.fn();
    render(<CardStackShowMore id="more" label={ACC_HOME_ATTENTION_SHOW_MORE} controls="list" onClick={onClick} />);
    const button = screen.getByRole('button', { name: ACC_HOME_ATTENTION_SHOW_MORE });
    expect(button.getAttribute('data-sdk-part')).toBe('card-stack-show-more');
    expect(button.getAttribute('aria-controls')).toBe('list');
    expect(button.hasAttribute('aria-expanded')).toBe(false);
    expect(button.className.split(/\s+/)).toEqual(expect.arrayContaining(['h-9', 'rounded-full', 'body-medium', 'text-ui-on-surface']));
    expect(button.querySelector('span')?.textContent).toBe(ACC_HOME_ATTENTION_SHOW_MORE);
    expect(button.querySelector('[aria-hidden]')?.textContent).toBe('expand_more');
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('turns to Show fewer with expand_less, and says so, when it folds back', () => {
    render(<CardStackShowMore label={ACC_HOME_ATTENTION_SHOW_FEWER} expanded onClick={() => {}} />);
    const button = screen.getByRole('button', { name: ACC_HOME_ATTENTION_SHOW_FEWER });
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(button.querySelector('[aria-hidden]')?.textContent).toBe('expand_less');
  });
});

describe('CardStackShowMoreCard: Show more as the closing connected card inside CardStack', () => {
  afterEach(cleanup);

  it('connects as the last card with iioo corners, meets the treatment contract, and keeps dynamic content height', () => {
    render(<Stack count={5} initialCount={CARD_STACK_AT_REST} />);
    const report = checkTreatment(document.body, cardStackTreatment);
    expect(report.failures.map((f) => `${f.id}: ${f.message}`)).toEqual([]);
    expect(cardStackRunIssues(document.body)).toEqual([]);
    expect(cardStackShowMoreIssues(document.body)).toEqual([]);

    const cards = [...document.querySelectorAll<HTMLElement>('[data-sdk-part="card-stack-item"], [data-sdk-part="card-stack-show-more-card"]')];
    expect(cards.map((el) => el.getAttribute('data-sdk-corners'))).toEqual(['ooii', 'iiii', 'iiii', 'iioo']);
    expect(groupCornerIssues(cards)).toEqual([]);

    const more = document.getElementById('todo-more')!;
    expect(more.tagName).toBe('BUTTON');
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(more.getAttribute('aria-controls')).toBe('todo');
    // Dynamic height from content + vertical padding, never a fixed height class.
    expect(more.className.split(/\s+/)).not.toEqual(expect.arrayContaining(['h-9', 'h-12', 'h-[72px]']));
    expect(more.className).toContain('py-3');
    fireEvent.click(more);
    expect(items()).toHaveLength(5);
    expect(document.getElementById('todo-more')).toBeNull();
    const less = document.getElementById('todo-less')!;
    expect(less.tagName).toBe('BUTTON');
    expect(less.getAttribute('data-sdk-part')).toBe('card-stack-show-more-card');
    expect(less.getAttribute('data-sdk-corners')).toBe('iioo');
    expect(items()[4].getAttribute('data-sdk-corners')).toBe('iiii');
  });
});

describe('ProgressiveShowMoreControls: shared footer pagination controls', () => {
  afterEach(cleanup);

  it('renders Show more at rest, paired Show more + quiet Show less while partially expanded, and Show less when complete', () => {
    const onShowMore = vi.fn();
    const onShowLess = vi.fn();
    const { rerender } = render(
      <ProgressiveShowMoreControls idPrefix="tbl" controls="tbl-grid" hasMore canCollapse={false} onShowMore={onShowMore} onShowLess={onShowLess} />,
    );
    expect(document.getElementById('tbl-more')).not.toBeNull();
    expect(document.getElementById('tbl-less')).toBeNull();
    fireEvent.click(document.getElementById('tbl-more')!);
    expect(onShowMore).toHaveBeenCalledTimes(1);

    rerender(<ProgressiveShowMoreControls idPrefix="tbl" controls="tbl-grid" hasMore canCollapse onShowMore={onShowMore} onShowLess={onShowLess} />);
    expect(document.getElementById('tbl-more')).not.toBeNull();
    const less = document.getElementById('tbl-less')!;
    expect(less.className).toContain('text-ui-on-surface-variant');
    fireEvent.click(less);
    expect(onShowLess).toHaveBeenCalledTimes(1);

    rerender(<ProgressiveShowMoreControls idPrefix="tbl" controls="tbl-grid" hasMore={false} canCollapse onShowMore={onShowMore} onShowLess={onShowLess} />);
    expect(document.getElementById('tbl-more')).toBeNull();
    expect(document.getElementById('tbl-less')).not.toBeNull();
  });
});
