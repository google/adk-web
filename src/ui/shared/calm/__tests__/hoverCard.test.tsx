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

// The hover card's React side (`accHoverCard.tsx`): hosts share one slot, a scroll takes the card down at once, and a
// card whose rows are on their way opens on a skeleton. It reads header, body in the shared parts:
// every card has a title.
import React from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { AnimatePresence } from 'framer-motion';
import { beforeEach, describe, expect, it } from 'vitest';
import { HoverBullets, HoverCard, HoverSkeleton, useHoverCard, type HoverBullet } from '../hoverCard.tsx';
import { resetHoverQuietForTests } from '../../../tooltip/hoverQuiet.ts';
import { resetAccHoverForTests } from '../hover.ts';
import { expectHoverAnatomy } from './hoverAnatomy.ts';

// The original test/setup.ts resets the page's one hover slot and the scroll quiet after every test; ours does it here.
beforeEach(() => {
  resetHoverQuietForTests();
  resetAccHoverForTests();
});

/** One host: a trigger whose card shows `bullets` (or the skeleton while `loading`). */
const Host: React.FC<{ name: string; bullets: HoverBullet[]; loading?: number }> = ({ name, bullets, loading }) => {
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
  const hover = useHoverCard();
  return (
    <>
      <span ref={setAnchor} data-trigger={name} onPointerEnter={(e) => hover.enter(e.currentTarget)} onPointerLeave={hover.leave}>
        {name}
      </span>
      <AnimatePresence>
        {hover.open && anchor && (
          <HoverCard key="card" title={`${name} requests`} meta={`${name} owner`} bullets={bullets} loading={loading} anchor={anchor} marker={`data-card-${name}`} onPointerEnter={hover.hold} onPointerLeave={hover.leave} />
        )}
      </AnimatePresence>
    </>
  );
};

const trigger = (name: string) => document.querySelector<HTMLElement>(`[data-trigger="${name}"]`)!;
const card = (name: string) => document.querySelector<HTMLElement>(`[data-card-${name}]`);
const bullets: HoverBullet[] = [{ text: '9.7K per day' }, { text: '68K this week' }];

describe('AccHoverCard', () => {
  it('is there in its final state the moment the pointer arrives', () => {
    render(<Host name="a" bullets={bullets} />);
    fireEvent.pointerEnter(trigger('a'));
    expect(card('a')).not.toBeNull();
    // Placed before paint: no fade in, nothing hidden once placed.
    expect(card('a')!.style.visibility).toBe('');
    expect(card('a')!.style.opacity).toBe('');
    // The header: its title over its subtitle; the body: the facts as bullets, never label | value rows
    //.
    expect(card('a')!.querySelector('[data-hover-title]')!.textContent).toBe('a requests');
    expect(card('a')!.querySelector('[data-hover-meta]')!.textContent).toBe('a owner');
    expect([...card('a')!.querySelectorAll('[data-hover-body] [data-hover-bullet]')].map((b) => b.textContent)).toEqual(['9.7K per day', '68K this week']);
    expect(card('a')!.querySelector('dl, [data-hover-rows]')).toBeNull();
    expectHoverAnatomy(card('a')!.firstElementChild as HTMLElement);
  });

  it('hands off between hosts in one frame: the next card shows, the last one is gone', () => {
    render(
      <>
        <Host name="a" bullets={bullets} />
        <Host name="b" bullets={[{ text: '3.21B tokens' }]} />
      </>,
    );
    fireEvent.pointerEnter(trigger('a'));
    fireEvent.pointerLeave(trigger('a'));
    fireEvent.pointerEnter(trigger('b'));
    expect(card('b')).not.toBeNull();
    expect(card('a')).toBeNull();
  });

  it('is gone at once on a scroll', () => {
    render(<Host name="a" bullets={bullets} />);
    fireEvent.pointerEnter(trigger('a'));
    act(() => {
      fireEvent.scroll(window);
    });
    expect(card('a')).toBeNull();
  });

  it('opens on skeleton bullets while its facts are on their way', () => {
    render(<Host name="a" bullets={[]} loading={3} />);
    fireEvent.pointerEnter(trigger('a'));
    const skeleton = card('a')!.querySelector('[data-acc-hover-skeleton]')!;
    expect(skeleton).not.toBeNull();
    // A ghost dot and one bone per bullet; the glint runs inside each bone, never across the card's body;
    // decorative, as the card is.
    expect(skeleton.className).not.toContain('acc-viz-skeleton');
    const bones = skeleton.querySelectorAll('.acc-viz-skeleton');
    expect(bones).toHaveLength(3);
    for (const bone of bones) expect(bone.children).toHaveLength(0);
    expect(skeleton).toHaveAttribute('aria-hidden', 'true');
    expect(skeleton.children).toHaveLength(3);
  });

  it('draws as many skeleton rows as it is told', () => {
    const { container } = render(<HoverSkeleton rows={2} />);
    expect(container.querySelector('[data-acc-hover-skeleton]')!.children).toHaveLength(4);
  });

  it('draws one fact as a plain line and several as bullets: a muted 4px dot, the words 8px after it', () => {
    const { container, rerender } = render(<HoverBullets items={['Model: gemini-2.5-flash']} />);
    expect(container.querySelector('[data-hover-line]')!.textContent).toBe('Model: gemini-2.5-flash');
    expect(container.querySelector('[data-hover-bullet]')).toBeNull();
    rerender(<HoverBullets items={[{ text: 'Measured · Cloud Monitoring', attr: 'data-basis' }, '343 of 354 agents measured']} />);
    const items = [...container.querySelectorAll<HTMLElement>('[data-hover-bullet]')];
    expect(items.map((b) => b.textContent)).toEqual(['Measured · Cloud Monitoring', '343 of 354 agents measured']);
    expect(items[0]).toHaveAttribute('data-basis');
    expect(items[0].style.gap).toBe('8px');
    const mark = items[0].firstElementChild as HTMLElement;
    expect(mark).toHaveAttribute('aria-hidden', 'true');
    expect(mark.className).toContain('text-ui-on-surface-variant');
    expect((mark.firstElementChild as HTMLElement).style.width).toBe('4px');
    expect(container.querySelector<HTMLElement>('[data-hover-bullets]')!.style.gap).toBe('4px');
  });
});
