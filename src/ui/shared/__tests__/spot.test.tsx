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

// Guards the action spot: a link's `spot=` lands on the element
// that owns it (scroll, focus, the accent-container fill on its fill box) and the key leaves the URL. The fill alone marks
// the landing: no callout, words, Dismiss or other control is drawn. Once the page has settled (`ACC_SPOT_DELAY_MS`) the
// fill flashes with no hold (rise `ACC_SPOT_RISE_MS`, fade away `ACC_SPOT_FADE_MS`, 3s) and the
// landing ends, with focus kept on the element. A strip's words are the element's accessible description while it lands.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React, { useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import {
  ACC_SPOT_DELAY_MS,
  ACC_SPOT_FADE_MS,
  ACC_SPOT_FLASH_MS,
  ACC_SPOT_RISE_MS,
  Spot,
  resetAccSpotPending,
  type SpotStrip,
} from '../Spot.tsx';
import { ACC_ENTRANCE_MS } from '../motion.ts';
import { spotQuery, isAccSpot } from '../spot.ts';
import { agentUrl } from '../../../platform/core/__tests__/agentUrl.ts';

const Where: React.FC = () => {
  const { search } = useLocation();
  return <span data-testid="search">{search}</span>;
};

const strip: SpotStrip = { title: 'Deploy failed · Dev · 2h ago', fact: 'Image pull failed' };

const renderAt = (search: string, ui: React.ReactNode) =>
  render(
    <ThemeProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/deployments', search)]}>
          {ui}
          <Where />
          <button type="button" data-testid="elsewhere">
            elsewhere
          </button>
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );

const spotEl = (id: string) => document.querySelector(`[data-acc-spot~="${id}"]`) as HTMLElement;
/** Nothing of the old callout: no callout node, wrap or row, and no control inside the spot. */
const expectFillAlone = (el: HTMLElement) => {
  expect(document.querySelector('[data-acc-spot-callout], [data-acc-spot-callout-wrap], [data-acc-spot-callout-row]')).toBeNull();
  expect(within(el).queryAllByRole('button')).toEqual([]);
  expect(within(el).queryAllByRole('group')).toEqual([]);
};
const fakeTimers = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));

let scrolled: Element[] = [];
beforeEach(() => {
  resetAccSpotPending();
  scrolled = [];
  Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
    scrolled.push(this);
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } })),
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('AccSpot', () => {
  it('lands on the matching spot: landed, scrolled, focused, filled; no callout; the words describe it; the URL loses the key', async () => {
    fakeTimers();
    renderAt('?app=a&spot=deployments:prod', (
      <>
        <Spot id="deployments:prod" strip={strip}>
          prod
        </Spot>
        <Spot id="deployments:failed" strip={strip}>
          failed
        </Spot>
      </>
    ));
    const prod = spotEl('deployments:prod');
    expect(prod.hasAttribute('data-acc-spot-landed')).toBe(true);
    expect(scrolled).toEqual([prod]);
    expect(document.activeElement).toBe(prod);
    expectFillAlone(prod);
    expect(prod.getAttribute('aria-describedby')).toBe('acc-spot-deployments-prod-desc');
    const desc = document.getElementById('acc-spot-deployments-prod-desc')!;
    expect(desc.className).toBe('sr-only');
    expect(desc.textContent).toBe('Deploy failed · Dev · 2h ago Image pull failed');
    expect(prod).toHaveAccessibleDescription('Deploy failed · Dev · 2h ago Image pull failed');
    const box = prod.querySelector(':scope > .acc-spot-box') as HTMLElement;
    expect(box.textContent).toBe('prod');
    expect(screen.queryByRole('status')).toBeNull();
    expect(spotEl('deployments:failed').hasAttribute('data-acc-spot-landed')).toBe(false);
    expect(document.getElementById('acc-spot-deployments-failed-desc')).toBeNull();
    await act(async () => {});
    expect(screen.getByTestId('search').textContent).toBe('');
    advance(16);
    expect(prod.hasAttribute('data-acc-spot-fill')).toBe(false);
    advance(ACC_SPOT_DELAY_MS);
    expect(prod.hasAttribute('data-acc-spot-fill')).toBe(true);
  });

  it('two instances on one page both read the key before it leaves', () => {
    renderAt('?spot=deployments:failed', (
      <>
        <Spot id="deployments:prod">a</Spot>
        <Spot id="deployments:failed">b</Spot>
      </>
    ));
    expect(spotEl('deployments:failed').hasAttribute('data-acc-spot-landed')).toBe(true);
    expect(spotEl('deployments:prod').hasAttribute('data-acc-spot-landed')).toBe(false);
  });

  it('an element that mounts after the key left the URL still lands (a table row after its data)', async () => {
    const Late: React.FC = () => {
      const [shown, setShown] = useState(false);
      return (
        <>
          <Spot id="deployments:promote">header</Spot>
          <button type="button" data-testid="load" onClick={() => setShown(true)} />
          {shown && <Spot id="deployments:failed">row</Spot>}
        </>
      );
    };
    renderAt('?spot=deployments:failed', <Late />);
    await act(async () => {});
    expect(screen.getByTestId('search').textContent).toBe('');
    fireEvent.click(screen.getByTestId('load'));
    expect(spotEl('deployments:failed').hasAttribute('data-acc-spot-landed')).toBe(true);
  });

  it('a landed row drawn again under a new key lands again (the claim is handed back)', async () => {
    const Redraw: React.FC = () => {
      const [k, setK] = useState(0);
      return (
        <>
          <Spot key={k} id="deployments:failed">row</Spot>
          <button type="button" data-testid="redraw" onClick={() => setK(1)} />
        </>
      );
    };
    renderAt('?spot=deployments:failed', <Redraw />);
    await act(async () => {});
    fireEvent.click(screen.getByTestId('redraw'));
    expect(spotEl('deployments:failed').hasAttribute('data-acc-spot-landed')).toBe(true);
  });

  it('a spot with several ids lands on the one the link names, described by its words', () => {
    renderAt('?spot=overview:gateway', (
      <Spot id={['overview:identity', 'overview:gateway']} strip={(id) => ({ title: `step ${id}` })}>
        x
      </Spot>
    ));
    const el = spotEl('overview:gateway');
    expect(el.getAttribute('data-acc-spot')).toBe('overview:identity overview:gateway');
    expect(el).toHaveAccessibleDescription('step overview:gateway');
    expectFillAlone(el);
  });

  it('a card spot is a column: the description, then one fill box that holds the card alone', () => {
    renderAt('?spot=monitoring:latency', (
      <Spot id="monitoring:latency" corner="card" strip={strip} className="flex flex-1 flex-col">
        <div data-testid="card">card</div>
      </Spot>
    ));
    const tag = spotEl('monitoring:latency');
    expect(tag.className.split(/\s+/)).toEqual(expect.arrayContaining(['acc-spot', 'acc-spot-card', 'flex', 'flex-1', 'flex-col']));
    const [desc, box] = Array.from(tag.children) as HTMLElement[];
    expect(tag.children).toHaveLength(2);
    expect(desc.id).toBe('acc-spot-monitoring-latency-desc');
    expect(desc.className).toBe('sr-only');
    expect(box.className.split(/\s+/)).toEqual(['acc-spot-box', 'flex', 'min-h-0', 'flex-1', 'flex-col']);
    expect(Array.from(box.children)).toEqual([screen.getByTestId('card')]);
    expectFillAlone(tag);
  });

  it('a section spot holds its content alone in its fill box, in a card or on the page', () => {
    renderAt('?spot=contract:gap', (
      <div data-section-card="">
        <Spot id="contract:gap" corner="section" strip={strip}>
          <p data-testid="rule">rule</p>
        </Spot>
      </div>
    ));
    const tag = spotEl('contract:gap');
    expect(tag.className.split(/\s+/)).toContain('acc-spot-section');
    const box = tag.querySelector(':scope > .acc-spot-box') as HTMLElement;
    expect(box.className).toBe('acc-spot-box');
    expect(Array.from(box.children)).toEqual([screen.getByTestId('rule')]);
    expectFillAlone(tag);
    cleanup();
    resetAccSpotPending();
    renderAt('?spot=contract:gap', <Spot id="contract:gap">rule</Spot>);
    const bare = spotEl('contract:gap');
    // No words: no description, only the fill box.
    expect(Array.from(bare.children).map((c) => c.className)).toEqual(['acc-spot-box']);
    expect(bare.getAttribute('aria-describedby')).toBeNull();
  });

  it('a row spot keeps its rows as they are: no callout row and no description, its cells take the fill', () => {
    fakeTimers();
    renderAt('?spot=deployments:failed', (
      <table>
        <Spot as="tbody" corner="row" id="deployments:failed" strip={strip}>
          <tr className="acc-tr">
            <td>a</td>
            <td>b</td>
          </tr>
          <tr data-failed="">
            <td colSpan={2}>failed</td>
          </tr>
        </Spot>
      </table>
    ));
    const tbody = spotEl('deployments:failed');
    expect(tbody.tagName).toBe('TBODY');
    const rows = Array.from(tbody.children) as HTMLTableRowElement[];
    expect(rows).toHaveLength(2);
    expect(rows[0].children[0].textContent).toBe('a');
    expect(rows[1].hasAttribute('data-failed')).toBe(true);
    expect(tbody.getAttribute('aria-describedby')).toBeNull();
    expectFillAlone(tbody);
    advance(ACC_SPOT_DELAY_MS);
    expect(tbody.hasAttribute('data-acc-spot-fill')).toBe(true);
  });

  it('index.css: no callout rules; one keyframe flash with no hold, both halves on a sine ease-in-out', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const css = fs.readFileSync(path.resolve(here, '../../../../index.css'), 'utf8');
    const block = css.slice(css.indexOf('/* [spot]'), css.indexOf('/* [/spot] */'));
    expect(block.length).toBeGreaterThan(0);
    expect(css).not.toContain('data-acc-spot-callout');
    // A section's fill box and a row's cells run the flash for ACC_SPOT_FLASH_MS. A card runs it on itself, from its own
    // fill and edge, so each frame is a straight mix (a card fading out over a box filling in mixes to the curve squared).
    const run = `${ACC_SPOT_FLASH_MS}ms cubic-bezier(0.37, 0, 0.63, 1) both; }`;
    expect(block).toContain('.acc-spot-section[data-acc-spot-fill] > .acc-spot-box,\n');
    expect(block).toContain(`.acc-spot-row[data-acc-spot-fill] > tr.acc-tr > :is(td, th)::after { animation: acc-spot-flash ${run}`);
    expect(block).toContain(`.acc-spot-card[data-acc-spot-fill] > .acc-spot-box > * { animation: acc-spot-flash-card ${run}`);
    expect(block).not.toMatch(/\.acc-spot-card\[data-acc-spot-fill\] > \.acc-spot-box(,| \{)/);
    // One keyframe, the peak at the end of the rise. The element's own fill is the start and the end: nothing holds.
    const peak = `${((ACC_SPOT_RISE_MS / ACC_SPOT_FLASH_MS) * 100).toFixed(4)}%`;
    expect(block.match(/@keyframes acc-spot-flash \{([^]*?)\n\}/)![1].trim()).toBe(`${peak} { background-color: var(--sys-color-accent-container); }`);
    expect(block.match(/@keyframes acc-spot-flash-card \{([^]*?)\n\}/)![1].trim()).toBe(
      `${peak} { background-color: var(--sys-color-accent-container); border-color: transparent; box-shadow: none; }`,
    );
    // No transitions, and no reduced-motion override: the flash is the only fill (a color change), so it always runs.
    expect(block).not.toMatch(/transition(-[a-z]+)?\s*:/);
    expect(block).not.toContain('prefers-reduced-motion');
    expect(block).not.toMatch(/animation: none/);
    // The landing's focus never draws a ring, so none pops in when the fill fades.
    expect(block).toContain('.acc-spot:focus { outline: none; }');
    expect(block).not.toMatch(/acc-spot[^{}]*:focus-visible[^{}]*\{[^}]*outline: 2px/);
  });

  it('a tall element lands on its top; any other in the middle', () => {
    const calls: ScrollIntoViewOptions[] = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element, o?: boolean | ScrollIntoViewOptions) {
      calls.push(o as ScrollIntoViewOptions);
    });
    const innerHeight = window.innerHeight;
    Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true });
    const tall = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => ({ top: 2000, bottom: 5000, left: 0, right: 1000, width: 1000, height: 3000, x: 0, y: 2000, toJSON: () => ({}) }) as DOMRect,
    );
    try {
      renderAt('?spot=logs:alerts', (
        <Spot id="logs:alerts" corner="card" strip={strip}>
          logs
        </Spot>
      ));
      expect(calls[0]).toMatchObject({ block: 'start' });
      cleanup();
      resetAccSpotPending();
      calls.length = 0;
      tall.mockImplementation(() => ({ top: 2000, bottom: 2300, left: 0, right: 1000, width: 1000, height: 300, x: 0, y: 2000, toJSON: () => ({}) }) as DOMRect);
      renderAt('?spot=logs:alerts', (
        <Spot id="logs:alerts" corner="card" strip={strip}>
          logs
        </Spot>
      ));
      expect(calls[0]).toMatchObject({ block: 'center' });
    } finally {
      tall.mockRestore();
      Object.defineProperty(window, 'innerHeight', { value: innerHeight, configurable: true });
    }
  });

  it('a link to the page already on screen lands again', async () => {
    const nav = React.createRef<(to: string) => void>() as React.MutableRefObject<((to: string) => void) | null>;
    const Nav: React.FC = () => {
      const navigate = useNavigate();
      useEffect(() => {
        nav.current = (to) => navigate(to);
      }, [navigate]);
      return null;
    };
    renderAt('?app=a', (
      <>
        <Nav />
        <Spot id="logs:alerts" strip={{ title: 'Alert firing' }}>
          logs
        </Spot>
      </>
    ));
    const logs = spotEl('logs:alerts');
    expect(logs.hasAttribute('data-acc-spot-landed')).toBe(false);
    act(() => nav.current!('/agents/a/deployments?spot=logs:alerts'));
    expect(logs.hasAttribute('data-acc-spot-landed')).toBe(true);
    expect(logs).toHaveAccessibleDescription('Alert firing');
    await act(async () => {});
    expect(screen.getByTestId('search').textContent).toBe('');
  });

  it('without a matching key it renders its element and nothing else', () => {
    renderAt('?spot=nope', <Spot id="deployments:prod">prod</Spot>);
    const prod = spotEl('deployments:prod');
    expect(prod.hasAttribute('data-acc-spot-landed')).toBe(false);
    expect(prod.getAttribute('tabindex')).toBeNull();
    expect(scrolled).toEqual([]);
  });

  it('onLand runs after the key left the URL', async () => {
    const seen: string[] = [];
    const OnLand: React.FC = () => {
      const { search } = useLocation();
      return <Spot id="sessions:failed" onLand={() => seen.push(search)}>s</Spot>;
    };
    renderAt('?app=a&spot=sessions:failed', <OnLand />);
    await act(async () => {});
    expect(seen).toEqual(['']);
  });
});

describe('AccSpot fill timing', () => {
  it('waits ACC_SPOT_DELAY_MS for the page to settle, flashes for ACC_SPOT_FLASH_MS with no hold, then ends the landing; focus stays on the spot', () => {
    expect(ACC_SPOT_DELAY_MS).toBe(ACC_ENTRANCE_MS);
    expect(ACC_SPOT_FADE_MS).toBe(3_000);
    expect(ACC_SPOT_FLASH_MS).toBe(ACC_SPOT_RISE_MS + ACC_SPOT_FADE_MS);
    fakeTimers();
    renderAt('?spot=deployments:prod', (
      <Spot id="deployments:prod" strip={strip}>
        prod
      </Spot>
    ));
    const prod = spotEl('deployments:prod');
    advance(ACC_SPOT_DELAY_MS - 1);
    // Landed and described; the page is still settling, so no flash yet.
    expect(prod.hasAttribute('data-acc-spot-landed')).toBe(true);
    expect(prod.hasAttribute('data-acc-spot-fill')).toBe(false);
    expect(prod).toHaveAccessibleDescription('Deploy failed · Dev · 2h ago Image pull failed');
    advance(1);
    expect(prod.hasAttribute('data-acc-spot-fill')).toBe(true);
    advance(ACC_SPOT_FLASH_MS - 1);
    expect(prod.hasAttribute('data-acc-spot-fill')).toBe(true);
    expect(prod.hasAttribute('data-acc-spot-landed')).toBe(true);
    advance(1);
    // The flash has run (index.css ends it on the element's own fill): no fill, no landing, no description.
    expect(prod.hasAttribute('data-acc-spot-fill')).toBe(false);
    expect(prod.hasAttribute('data-acc-spot-landed')).toBe(false);
    expect(prod.getAttribute('aria-describedby')).toBeNull();
    expect(document.getElementById('acc-spot-deployments-prod-desc')).toBeNull();
    expect(document.activeElement).toBe(prod);
    expect(prod.getAttribute('tabindex')).toBe('-1');
  });

  it('a press outside, Escape, a blur or Tab never end the fill early', () => {
    fakeTimers();
    renderAt('?spot=deployments:prod', (
      <Spot id="deployments:prod" strip={strip}>
        prod
      </Spot>
    ));
    const prod = spotEl('deployments:prod');
    advance(16);
    fireEvent.pointerDown(screen.getByTestId('elsewhere'));
    fireEvent.click(screen.getByTestId('elsewhere'));
    fireEvent.keyDown(prod, { key: 'Escape' });
    expect(fireEvent.keyDown(prod, { key: 'Tab' })).toBe(true);
    fireEvent.blur(prod, { relatedTarget: screen.getByTestId('elsewhere') });
    screen.getByTestId('elsewhere').focus();
    advance(ACC_SPOT_DELAY_MS);
    advance(ACC_SPOT_FLASH_MS - 100);
    expect(prod.hasAttribute('data-acc-spot-landed')).toBe(true);
    expect(prod.hasAttribute('data-acc-spot-fill')).toBe(true);
    advance(100);
    expect(prod.hasAttribute('data-acc-spot-fill')).toBe(false);
  });

  it('a new landing on the same element starts the flash again', () => {
    fakeTimers();
    const nav = { current: null as ((to: string) => void) | null };
    const Nav: React.FC = () => {
      const navigate = useNavigate();
      useEffect(() => {
        nav.current = (to) => navigate(to);
      }, [navigate]);
      return null;
    };
    renderAt('?spot=logs:alerts', (
      <>
        <Nav />
        <Spot id="logs:alerts">logs</Spot>
      </>
    ));
    const logs = spotEl('logs:alerts');
    advance(16);
    advance(2_000);
    expect(logs.hasAttribute('data-acc-spot-fill')).toBe(true);
    act(() => nav.current!('/deployments?spot=logs:alerts'));
    advance(16);
    // The flash starts over from the element's own fill once the page has settled, past the first flash's end.
    expect(logs.hasAttribute('data-acc-spot-fill')).toBe(false);
    advance(ACC_SPOT_DELAY_MS);
    advance(ACC_SPOT_FLASH_MS - 100);
    expect(logs.hasAttribute('data-acc-spot-fill')).toBe(true);
    advance(100);
    expect(logs.hasAttribute('data-acc-spot-fill')).toBe(false);
  });
});

describe('AccSpot without a landing', () => {
  it('shows no fill and no description, and stays out of focus', () => {
    renderAt('?app=a', (
      <Spot id="deployments:failed" strip={strip}>
        failed
      </Spot>
    ));
    const el = spotEl('deployments:failed');
    expect(el.hasAttribute('data-acc-spot-landed')).toBe(false);
    expect(el.hasAttribute('data-acc-spot-fill')).toBe(false);
    expect(el.getAttribute('aria-describedby')).toBeNull();
    expect(el.getAttribute('tabindex')).toBeNull();
    expect(scrolled).toEqual([]);
    expectFillAlone(el);
  });
});

describe('accSpot vocabulary', () => {
  it('knows its spots and builds spot queries', () => {
    expect(isAccSpot('logs:alerts')).toBe(true);
    expect(isAccSpot('overview:attention')).toBe(true);
    expect(isAccSpot('overview:gateway')).toBe(true);
    expect(isAccSpot('nope')).toBe(false);
    expect(spotQuery('issues:open', { app: 'a' })).toEqual({ app: 'a', spot: 'issues:open' });
    expect(spotQuery(undefined, { app: 'a' })).toEqual({ app: 'a' });
  });
});
