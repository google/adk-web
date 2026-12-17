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

// One header language on every agent page: search, the page's icons, its view controls, the environment, its
// labeled actions, then More (⋮) last. A page's body fills search, controls and environment through portals.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render as rtlRender, screen } from '@testing-library/react';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { PageFrame } from '../PageFrame.tsx';
import { pageHeaderColumnTreatment } from '../../../sdk/patterns/page-header/treatment.ts';
import { auditTreatments } from '../../../sdk/testing/treatment.ts';
import { ADK_HEADER_SEARCH_MIN, ADK_HEADER_SEARCH_WIDTH, HeaderPortal, HeaderSearch, HeaderSlots, useHeaderHosts } from '../HeaderSearch.tsx';
import { RangeMenu, rangeQuery } from '../RangeMenu.tsx';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import {
  ADK_NAV_DATASETS,
  ADK_NAV_LOGS,
  ADK_NAV_SESSIONS,
  ADK_OPERATE_DEPLOY,
  ADK_PAGE_NO_DEPLOYMENTS_BODY,
  ADK_PAGE_REFRESH,
  ADK_PAGE_SEARCH_CLEAR,
  ADK_EXT_FLEET_FILTER_ALL,
  REGISTER_BUTTON,
  adkPageRangeButton,
} from '../../../copy.ts';

const render = (ui: React.ReactElement) => rtlRender(<ThemeProvider>{ui}</ThemeProvider>);
const MORE_ITEM = { id: 'page-rename', label: 'Rename', onSelect: () => {} };
const PLACEHOLDER = 'Search runs';
const SCOPE = ADK_EXT_FLEET_FILTER_ALL.toLowerCase();

const Search: React.FC<{ initial?: string; onValue?: (v: string) => void }> = ({ initial = '', onValue }) => {
  const [value, setValue] = useState(initial);
  return (
    <HeaderSearch
      id="s"
      value={value}
      onChange={(v) => {
        setValue(v);
        onValue?.(v);
      }}
      placeholder={PLACEHOLDER}
    />
  );
};

const RANGES = [
  { value: '1h', label: 'Last hour' },
  { value: '1d', label: 'Last day' },
] as const;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('AdkPage: one header order', () => {
  it('draws search, icons, view controls, environment, labeled actions, then More, whichever way each arrives', () => {
    render(
      <PageFrame
        id="page"
        title={ADK_NAV_SESSIONS}
        more={[MORE_ITEM]}
        actions={<HeaderIconButton id="page-icon" icon="refresh" label={ADK_PAGE_REFRESH} />}
        primary={<button id="page-primary">{ADK_OPERATE_DEPLOY}</button>}
      >
        {/* The body portals its search, icons, range and environment up into the header. */}
        <Search />
        <HeaderPortal slot="icons">
          <HeaderIconButton id="page-portal-icon" icon="add_2" label={REGISTER_BUTTON} />
        </HeaderPortal>
        <HeaderPortal slot="controls">
          <RangeMenu id="page-range" value="1h" options={RANGES} onChange={() => {}} />
        </HeaderPortal>
        <HeaderPortal slot="environment">
          <button id="page-env">prod</button>
        </HeaderPortal>
        <p id="page-body">body</p>
      </PageFrame>,
    );
    const order = ['s-toggle', 'page-icon', 'page-portal-icon', 'page-range', 'page-env', 'page-primary', 'page-more'].map((id) => document.getElementById(id)!);
    for (const el of order) expect(el).toBeTruthy();
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    // Everything sits in the title row's cluster, not in the body.
    const cluster = document.querySelector('[data-adk-header-controls]')!;
    for (const el of order) expect(cluster.contains(el)).toBe(true);
    expect(cluster.contains(document.getElementById('page-body'))).toBe(false);
    const more = document.querySelector('[data-adk-header-more]')!;
    expect(cluster.lastElementChild).toBe(more);
  });

  it('takes controls and environment as props too, in the same spots', () => {
    render(
      <PageFrame id="page" title={ADK_NAV_LOGS} controls={<button id="c">range</button>} environment={<button id="e">env</button>} primary={<button id="p">go</button>}>
        <p>body</p>
      </PageFrame>,
    );
    const slotOf = (id: string) => document.getElementById(id)!.parentElement!.getAttribute('data-adk-header-slot');
    expect([slotOf('c'), slotOf('e'), slotOf('p')]).toEqual(['controls', 'environment', 'primary']);
  });

  it('puts the cluster on its own row under a wrapped title', () => {
    render(
      <PageFrame id="page" title={ADK_PAGE_NO_DEPLOYMENTS_BODY} wrapTitle primary={<button id="p">go</button>}>
        <p>body</p>
      </PageFrame>,
    );
    const h1 = document.querySelector('#page h1')!;
    expect(h1.nextElementSibling).toBe(document.querySelector('[data-adk-header-controls]'));
  });

  it('clamps a wrapped title to two lines without an HTML title attribute', () => {
    render(
      <PageFrame id="page" title={ADK_PAGE_NO_DEPLOYMENTS_BODY} wrapTitle primary={<button id="p">go</button>}>
        <p>body</p>
      </PageFrame>,
    );
    const h1 = document.querySelector('#page h1')!;
    expect(h1.className).toContain('line-clamp-2');
    expect(h1.hasAttribute('title')).toBe(false);
    expect(h1.getAttribute('data-sdk-title-wrap')).toBe('clamped');
  });

  it("wraps an 'unclamped' title to as many lines as it needs, over the whole width, with the cluster on its own row and no tag", () => {
    render(
      <PageFrame id="page" title={ADK_PAGE_NO_DEPLOYMENTS_BODY} wrapTitle="unclamped" tag={ADK_NAV_LOGS} primary={<button id="p">go</button>}>
        <p>body</p>
      </PageFrame>,
    );
    const h1 = document.querySelector('#page h1')!;
    expect(h1.getAttribute('data-sdk-title-wrap')).toBe('unclamped');
    expect(h1.className).toContain('break-words');
    expect(h1.className).not.toMatch(/line-clamp|truncate|whitespace-nowrap/);
    expect(h1.hasAttribute('title')).toBe(false);
    expect(h1.textContent).toBe(ADK_PAGE_NO_DEPLOYMENTS_BODY);
    expect(h1.nextElementSibling).toBe(document.querySelector('[data-adk-header-controls]'));
    expect(document.querySelector('#page [data-sdk-part="page-header-row"]')).toBeNull();
    expect(document.getElementById('page-tag')).toBeNull();
    // It is still the column header: the Headline L title, the text axis, one header style, no lead.
    const report = auditTreatments(document.body, [{ name: 'pageHeaderColumnTreatment', contract: pageHeaderColumnTreatment }]);
    expect(report.uncovered).toEqual([]);
    expect(report.contracts.flatMap((c) => c.failures.map((f) => `${c.name}: ${f.id}: ${f.message}`))).toEqual([]);
  });

  it("renders an 'unclamped' title cleanly in the h1 without concatenating scopeLabel or setting a title attribute", () => {
    render(
      <PageFrame id="page" title={ADK_PAGE_NO_DEPLOYMENTS_BODY} scopeLabel={ADK_EXT_FLEET_FILTER_ALL} wrapTitle="unclamped">
        <p>body</p>
      </PageFrame>,
    );
    const h1 = document.querySelector('#page h1')!;
    expect(h1.getAttribute('data-sdk-title-wrap')).toBe('unclamped');
    expect(h1.className).toContain('break-words');
    expect(h1.hasAttribute('title')).toBe(false);
    expect(h1.textContent).toBe(ADK_PAGE_NO_DEPLOYMENTS_BODY);
    expect(document.querySelector('#page [data-adk-page-scope]')).toBeNull();
  });

  it('draws no line under the title', () => {
    render(
      <PageFrame id="page" title={ADK_NAV_DATASETS} more={[MORE_ITEM]}>
        <p>body</p>
      </PageFrame>,
    );
    const row = document.querySelector('#page h1')!.parentElement!;
    // The hero is the title's row alone (and a back link when there is one): nothing under it.
    expect(row.parentElement!.children).toHaveLength(1);
    expect(row.textContent).not.toContain('v2');
  });
});

describe('AdkPage: one More per page', () => {
  // The page draws the one ⋮ (`AdkPage more`); a page never adds a second in its header, and
  // `AccMoreMenu` is the one the page draws.
  const ADK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const files = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) return e.name === '__tests__' ? [] : files(p);
      return p.endsWith('.tsx') ? [p] : [];
    });

  it('has no hand-drawn more_vert button in any agent page', () => {
    const offenders = files(ADK)
      .filter((f) => fs.readFileSync(f, 'utf8').includes('icon="more_vert"'))
      .map((f) => path.relative(ADK, f));
    expect(offenders).toEqual([]);
  });
});

describe('AdkHeaderSearch: the field, open at rest (`[header search]`)', () => {
  it('rests as the inline search field in a search landmark, named by its placeholder, with no icon and no focus', () => {
    render(<Search />);
    const input = document.getElementById('s') as HTMLInputElement;
    expect(input.placeholder).toBe(PLACEHOLDER);
    expect(screen.getByRole('search', { name: PLACEHOLDER }).contains(input)).toBe(true);
    expect(document.getElementById('s-toggle')).toBeNull();
    expect(document.activeElement).not.toBe(input);
    // The UI kit inline search: a 36px pill, the hairline on surface-bright.
    const field = input.closest('label')!;
    for (const c of ['h-9', 'rounded-full', 'border-ui-on-surface-low', 'bg-ui-surface-bright']) expect(field.className).toContain(c);
  });

  it('shows Clear only with words; Esc clears them, keeps the field and keeps the key from the page', () => {
    const onValue = vi.fn();
    const pageKey = vi.fn();
    render(<Search onValue={onValue} />);
    const input = document.getElementById('s') as HTMLInputElement;
    expect(screen.queryByRole('button', { name: ADK_PAGE_SEARCH_CLEAR })).toBeNull();
    fireEvent.change(input, { target: { value: 'invoice' } });
    expect(onValue).toHaveBeenLastCalledWith('invoice');
    expect(screen.getByRole('button', { name: ADK_PAGE_SEARCH_CLEAR })).toBeTruthy();
    window.addEventListener('keydown', pageKey);
    input.focus();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onValue).toHaveBeenLastCalledWith('');
    expect(pageKey).not.toHaveBeenCalled();
    // No words: the page's own Escape gets the key.
    fireEvent.keyDown(input, { key: 'Escape' });
    window.removeEventListener('keydown', pageKey);
    expect(pageKey).toHaveBeenCalledTimes(1);
    expect(document.getElementById('s')).toBe(input);
  });

  it('takes the header slot’s width, 280px giving way to 160px, and marks the slot open', () => {
    expect([ADK_HEADER_SEARCH_WIDTH, ADK_HEADER_SEARCH_MIN]).toEqual([280, 160]);
    render(
      <PageFrame id="page" title={ADK_NAV_SESSIONS}>
        <div id="body">
          <Search />
        </div>
      </PageFrame>,
    );
    const input = document.getElementById('s')!;
    expect(document.getElementById('body')!.contains(input)).toBe(false);
    const host = document.querySelector('[data-adk-header-slot="search"]')!;
    expect(host.contains(input)).toBe(true);
    expect(host.getAttribute('data-adk-header-search')).toBe('open');
    for (const c of ['w-[280px]', 'min-w-40', 'shrink']) expect(host.className.split(/\s+/)).toContain(c);
    // The field fills its slot.
    expect(input.closest('label')!.className).toContain('w-full');
  });

  it('draws no search mark when the page renders no search', () => {
    render(
      <PageFrame id="page" title={ADK_NAV_SESSIONS}>
        <div />
      </PageFrame>,
    );
    expect(document.querySelector('[data-adk-header-search]')).toBeNull();
  });
});

describe('AdkHeaderSearch in a header too short for the field: the icon that opens it', () => {
  /** A header that measured no room: the search draws the icon that opens it. */
  const CompactHeader: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { hosts, searchMode, setSearchHost } = useHeaderHosts(true);
    return (
      <>
        <div ref={setSearchHost} />
        <HeaderSlots hosts={hosts} searchMode={searchMode}>
          {children}
        </HeaderSlots>
      </>
    );
  };

  it('rests as the header search icon, named by the field, with no field', () => {
    render(
      <CompactHeader>
        <Search />
      </CompactHeader>,
    );
    expect(screen.getByRole('button', { name: PLACEHOLDER }).id).toBe('s-toggle');
    expect(document.getElementById('s')).toBeNull();
  });

  it('grows into the field with focus at once, and shows Clear only with words', () => {
    const onValue = vi.fn();
    render(
      <CompactHeader>
        <Search onValue={onValue} />
      </CompactHeader>,
    );
    fireEvent.click(screen.getByRole('button', { name: PLACEHOLDER }));
    const input = document.getElementById('s') as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    expect(screen.getByRole('search', { name: PLACEHOLDER })).toBeTruthy();
    expect(screen.queryByRole('button', { name: ADK_PAGE_SEARCH_CLEAR })).toBeNull();
    fireEvent.change(input, { target: { value: 'invoice' } });
    expect(onValue).toHaveBeenLastCalledWith('invoice');
    expect(screen.getByRole('button', { name: ADK_PAGE_SEARCH_CLEAR })).toBeTruthy();
  });

  it('opens at rest with words that came with the page; Escape clears, closes and hands focus back to the icon', () => {
    vi.useFakeTimers();
    const onValue = vi.fn();
    render(
      <CompactHeader>
        <Search initial="invoice" onValue={onValue} />
      </CompactHeader>,
    );
    const input = document.getElementById('s') as HTMLInputElement;
    expect(input.value).toBe('invoice');
    input.focus();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onValue).toHaveBeenLastCalledWith('');
    expect(document.activeElement?.id).toBe('s-toggle');
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(document.getElementById('s')).toBeNull();
  });
});

describe('AdkPage: the scope after the title (T12)', () => {
  it('renders the page title cleanly in h1 and places the scope beside it as a quiet badge without a middle dot', () => {
    const { unmount } = render(
      <PageFrame id="page" title={ADK_NAV_SESSIONS} scopeLabel={SCOPE}>
        <p>body</p>
      </PageFrame>,
    );
    const h1 = document.querySelector('#page h1')!;
    expect(h1.textContent).toBe(ADK_NAV_SESSIONS);
    const scope = document.querySelector('#page [data-adk-page-scope]')!;
    expect(scope).toBeTruthy();
    expect(scope.textContent).toBe(SCOPE);
    expect(h1.contains(scope)).toBe(false);
    unmount();
    render(
      <PageFrame id="page" title={ADK_NAV_SESSIONS}>
        <p>body</p>
      </PageFrame>,
    );
    expect(document.querySelector('#page h1')!.textContent).toBe(ADK_NAV_SESSIONS);
    expect(document.querySelector('[data-adk-page-scope]')).toBeNull();
  });
});

describe('AdkPage: header wraps by row width, not viewport (#2076)', () => {
  const withRowMeasure = (opts: { matchMediaXl: boolean; rowWidth: number; titleScrollWidth: number }) => {
    const observers: { cb: ResizeObserverCallback; targets: Element[] }[] = [];
    class ResizeObserverMock {
      targets: Element[] = [];
      constructor(public cb: ResizeObserverCallback) {
        observers.push(this);
      }
      observe(el: Element) {
        this.targets.push(el);
      }
      unobserve() {}
      disconnect() {
        this.targets = [];
      }
    }
    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    const origMatchMedia = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn((query: string) => ({
        matches: query.includes('1280') ? opts.matchMediaXl : false,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
        onchange: null,
      })),
    });

    const rendered = render(
      <PageFrame id="page" title={ADK_NAV_SESSIONS}>
        <Search />
      </PageFrame>,
    );
    const row = rendered.container.querySelector<HTMLDivElement>('[data-sdk-part="page-header-row"]')!;
    const h1 = rendered.container.querySelector<HTMLHeadingElement>('#page h1')!;
    Object.defineProperty(row, 'clientWidth', { configurable: true, value: opts.rowWidth });
    Object.defineProperty(h1, 'scrollWidth', { configurable: true, value: opts.titleScrollWidth });
    act(() => {
      for (const o of observers) {
        if (o.targets.includes(row)) {
          o.cb([{ target: row, contentRect: { width: opts.rowWidth, height: 44 } as DOMRectReadOnly } as unknown as ResizeObserverEntry], o as unknown as ResizeObserver);
        }
      }
    });
    return {
      ...rendered,
      restore: () => {
        Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: origMatchMedia });
        vi.unstubAllGlobals();
      },
    };
  };

  it('keeps single-row search room on a wide row (>= 960px) even when viewport is below 1280px (collapsed side rail)', () => {
    const { container, restore } = withRowMeasure({ matchMediaXl: false, rowWidth: 982, titleScrollWidth: 850 });
    try {
      const slot = container.querySelector('[data-adk-header-slot="search"]')!;
      // 982 - 16 - 1 - 850 = 115px < ADK_HEADER_SEARCH_MIN (160px), so search must fall back to compact on the title row.
      expect(slot.getAttribute('data-adk-header-search')).toBe('compact');
      const cluster = container.querySelector('[data-adk-header-controls]')!;
      expect(cluster.className).not.toContain('max-xl:');
      for (const s of cluster.querySelectorAll('[data-adk-header-slot]')) {
        expect(s.className).not.toContain('max-xl:');
      }
    } finally {
      restore();
    }
  });

  it('gives search its own wrapped row on a narrow row (< 960px) even when viewport is >= 1280px', () => {
    const { container, restore } = withRowMeasure({ matchMediaXl: true, rowWidth: 654, titleScrollWidth: 550 });
    try {
      const slot = container.querySelector('[data-adk-header-slot="search"]')!;
      // Row is < 960px, so controls wrap under the title and search gets the full 653px row -> stays open.
      expect(slot.getAttribute('data-adk-header-search')).toBe('open');
    } finally {
      restore();
    }
  });
});

describe('AdkRangeMenu', () => {
  it('is a quiet menu button named for its range; a pick reports the value', async () => {
    const onChange = vi.fn();
    render(<RangeMenu id="r" value="1h" options={RANGES} onChange={onChange} />);
    const trigger = document.getElementById('r')!;
    expect(trigger.getAttribute('aria-label')).toBe(adkPageRangeButton('Last hour'));
    expect(trigger.textContent).toContain('Last hour');
    fireEvent.click(trigger);
    fireEvent.click(await screen.findByText('Last day'));
    expect(onChange).toHaveBeenCalledWith('1d');
  });

  it('maps a range to the hub since and until', () => {
    const now = Date.UTC(2026, 10, 3, 12, 0, 0);
    expect(rangeQuery('1h', now)).toEqual({ since: '2026-11-03T11:00:00.000Z', until: '2026-11-03T12:00:00.000Z' });
    expect(rangeQuery('7d', now).since).toBe('2026-10-27T12:00:00.000Z');
  });
});
