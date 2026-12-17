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


// The hover-card pattern:
// - The contract fails a hand-built card the docs page forbids (three actions, a divider,
//   a control in the header, a type size of its own) and still passes the owner's card, both action forms.
// - Link actions: an action with `href` is a real link with the action's look.
// - The card portals on the float layer, over a dialog; the trigger's `merge` keeps a
//   consumer's ref and handlers next to the card's.
import React, { useRef } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetHoverForTests } from '../../../core/popups/hover.ts';
import { hover, press } from '../../../testing/input.ts';
import { checkTreatment } from '../../../testing/treatment.ts';
import { expectHoverAnatomy } from '../../../../ui/shared/calm/__tests__/hoverAnatomy.ts';
import { resetTooltipsForTests } from '../../../../ui/tooltip/tooltipWarmth.ts';
import { SDK_HOVER_TEST as T } from '../../../../copy/sdkHover.ts';
import { HoverCard, type HoverCardAction } from '../HoverCard.tsx';
import { hoverCardTreatment } from '../treatment.ts';

const run = (step: () => Promise<void>) => act(step);
const card = () => document.querySelector<HTMLElement>('[data-sdk-pattern="hover-card"]');
const trigger = () => document.querySelector<HTMLElement>('[data-test="trigger"]')!;
const failures = (root: Element) => checkTreatment(root, hoverCardTreatment).failures.map((f) => f.id);

beforeEach(() => {
  resetHoverForTests();
  resetTooltipsForTests();
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const Owner: React.FC<{ actions: readonly HoverCardAction[] }> = ({ actions }) => (
  <HoverCard
    title={T.owner}
    meta={T.ownerTeam}
    actions={actions}
    trigger={(props) => (
      <button type="button" {...props} data-test="trigger">
        {T.owner}
      </button>
    )}
  >
    {T.ownerBody}
  </HoverCard>
);

/** The owner's card, open, as markup: what a hand-built copy starts from. */
async function ownerCard(actions: readonly HoverCardAction[] = [{ label: T.chat, onPress: () => undefined }]) {
  render(<Owner actions={actions} />);
  await hover(trigger(), {}, run);
  return card()!;
}

describe('P3-11: the contract holds what the docs page forbids', () => {
  it('passes the owner’s card, with a button action and with a link action', async () => {
    const buttons = await ownerCard([
      { label: T.chat, onPress: () => undefined },
      { label: T.retry, onPress: () => undefined },
    ]);
    expect(failures(buttons)).toEqual([]);
    expectHoverAnatomy(buttons);
    cleanup();
    // `expectHoverAnatomy` reads an action as a button only, so the link form proves the contract here.
    const link = await ownerCard([
      { label: T.chat, onPress: () => undefined },
      { label: T.retry, href: 'https://example.com/profile' },
    ]);
    expect(failures(link)).toEqual([]);
  });

  it('fails a copy with a third action', async () => {
    const root = await ownerCard();
    const foot = root.querySelector('[data-sdk-part="hover-card-foot"]')!;
    foot.insertAdjacentHTML('beforeend', '<button type="button">Two</button><button type="button">Three</button>');
    expect(failures(root)).toContain('hover-card/root/id');
  });

  it('fails a copy with a divider', async () => {
    const root = await ownerCard();
    root.querySelector('[data-sdk-part="hover-card-body"]')!.insertAdjacentHTML('beforebegin', '<hr />');
    expect(failures(root)).toContain('hover-card/root/id');
  });

  it('fails a copy with a control in the header', async () => {
    const root = await ownerCard();
    root.querySelector('[data-sdk-part="hover-card-title"]')!.insertAdjacentHTML('beforeend', '<button type="button" aria-label="Close">x</button>');
    const ids = failures(root);
    expect(ids).toContain('hover-card/title/id');
  });

  it('fails a copy whose body sets a type size of its own', async () => {
    const root = await ownerCard();
    root.querySelector('[data-sdk-part="hover-card-body"]')!.insertAdjacentHTML('beforeend', '<span class="text-[11px]">fine print</span>');
    expect(failures(root)).toContain('hover-card/body/id');
  });

  it('fails the review’s hand-built copy (a header button, an hr, three foot buttons, a text-[11px] body) on each count', () => {
    document.body.innerHTML = `
      <div id="hc" role="dialog" aria-labelledby="hc-t" data-sdk-pattern="hover-card" class="rounded-medium p-4 body-small max-w-[293px]">
        <div id="hc-t" data-sdk-part="hover-card-title" data-hover-header=""><span>Maria</span><button type="button">More</button></div>
        <hr />
        <div id="hc-b" data-sdk-part="hover-card-body" data-hover-body="" style="margin-top: 12px"><span class="text-[11px]">Owns 4 agents.</span></div>
        <div data-sdk-part="hover-card-foot" data-hover-foot=""><button type="button">A</button><button type="button">B</button><button type="button">C</button></div>
      </div>`;
    const ids = failures(document.getElementById('hc')!);
    expect(ids).toEqual(expect.arrayContaining(['hover-card/root/id', 'hover-card/title/id', 'hover-card/body/id']));
  });
});

describe('a link action', () => {
  it('renders a real link with the action’s look, reached by Tab inside the card', async () => {
    const onPress = vi.fn();
    render(
      <Owner
        actions={[
          { label: T.chat, onPress: () => undefined },
          { label: T.retry, href: 'https://example.com/profile', newTab: true, onPress },
        ]}
      />,
    );
    await press(document, 'Tab', run);
    expect(card()).not.toBeNull();
    const link = card()!.querySelector<HTMLAnchorElement>('a[data-hover-action]')!;
    expect(link.getAttribute('href')).toBe('https://example.com/profile');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.hasAttribute('data-hover-primary'), 'second: the quiet text action').toBe(false);
    const button = card()!.querySelector<HTMLElement>('button[data-hover-action]')!;
    expect(link.className.replace(' no-underline', '')).toBe(button.className.replace(/ ui-state-layer/, ''));
    await press(document, 'Tab', run);
    expect(document.activeElement, 'Tab: the primary').toBe(button);
    await press(document, 'Tab', run);
    expect(document.activeElement, 'Tab: the link').toBe(link);
  });

  it('a lone link is the primary on the gray pill', async () => {
    const root = await ownerCard([{ label: T.retry, href: '/profile' }]);
    const link = root.querySelector<HTMLAnchorElement>('a[data-hover-action]')!;
    expect(link.hasAttribute('data-hover-primary')).toBe(true);
    expect(link.getAttribute('style') ?? '').toContain('--sys-color-on-surface-low');
    expect(link.getAttribute('target')).toBeNull();
  });
});

describe('XH-06: the layer and the trigger', () => {
  it('portals on the float layer, over a dialog (30000) and under a tooltip (99999)', async () => {
    const root = await ownerCard();
    expect(root.className.split(/\s+/)).toContain('z-[40000]');
    expect(root.className).not.toMatch(/z-\[1000\]/);
  });

  it('merge keeps the consumer’s ref and handlers next to the card’s', async () => {
    const onFocus = vi.fn();
    let seen: HTMLElement | null = null;
    const Own: React.FC = () => {
      const ref = useRef<HTMLElement | null>(null);
      return (
        <HoverCard
          title={T.owner}
          trigger={(_props, merge) => (
            <button
              type="button"
              data-test="trigger"
              {...merge({
                ref: (el: HTMLElement | null) => {
                  ref.current = el;
                  seen = el;
                },
                onFocus,
                'aria-describedby': 'hint',
              })}
            >
              {T.owner}
            </button>
          )}
        >
          {T.ownerBody}
        </HoverCard>
      );
    };
    render(
      <>
        <span id="hint">hint</span>
        <Own />
      </>,
    );
    expect(seen).toBe(trigger());
    await press(document, 'Tab', run);
    expect(onFocus).toHaveBeenCalled();
    expect(card(), 'the card’s own focus handler still opens it').not.toBeNull();
    expect(trigger().getAttribute('aria-describedby')?.split(' ')).toContain('hint');
  });
});
