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

// The page header pattern: the Headline L title alone, equal insets, About leading the More menu, and no prop
// that could put a subtitle, meta line or info glyph on the title.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PageHeader, PageHeaderColumn, pageHeaderRowWraps } from '../PageHeader.tsx';
import {
  pageHeaderColumnHeroTreatment,
  pageHeaderColumnTreatment,
  pageHeaderColumnUntitledTreatment,
  pageHeaderControlTreatment,
  pageHeaderTreatment,
} from '../treatment.ts';
import { checkTreatment } from '../../../testing/treatment.ts';

// Test fixtures, not product copy.
const T = { title: 'Evaluation runs', about: 'About' };

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('the page header pattern', () => {
  it('meets its treatment contract', () => {
    const { container } = render(<PageHeader title={T.title} idPrefix="p" entrance="none" />);
    const report = checkTreatment(container, pageHeaderTreatment);
    expect(report.failures.map((f) => `${f.id}: ${f.message}`)).toEqual([]);
    expect(report.results.filter((r) => r.status === 'pass').length).toBeGreaterThanOrEqual(3);
  });

  it('draws the title alone: the h1 is the only text in its column', () => {
    render(<PageHeader title={T.title} idPrefix="p" entrance="none" />);
    const h1 = screen.getByRole('heading', { level: 1, name: T.title });
    expect(h1.parentElement!.children).toHaveLength(1);
  });

  it('places optional titleActions beside the h1 without polluting the heading name', () => {
    const { container } = render(
      <PageHeader
        title={<button type="button">{T.title}</button>}
        titleActions={<button id="p-new" type="button">{T.about}</button>}
        titleInset="control"
        idPrefix="p"
        entrance="none"
      />,
    );
    const h1 = screen.getByRole('heading', { level: 1, name: T.title });
    const action = document.getElementById('p-new')!;
    expect(action.closest('h1')).toBeNull();
    expect(action.closest('[data-sdk-part="page-header-title-actions"]')).toBeTruthy();
    expect(h1.compareDocumentPosition(action) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(checkTreatment(container, pageHeaderControlTreatment).failures).toEqual([]);
  });

  it('puts the page facts behind About, first in the More menu', async () => {
    const onOpen = vi.fn();
    render(<PageHeader title={T.title} idPrefix="p" entrance="none" facts={{ label: T.about, onOpen }} moreItems={[{ id: 'p-x', label: 'X', onSelect: () => {} }]} />);
    await act(async () => fireEvent.click(document.getElementById('p-more')!));
    const rows = [...document.querySelectorAll('[data-acc-menu-item]')].map((el) => el.getAttribute('data-acc-menu-item'));
    expect(rows[0]).toBe('p-about');
    expect(rows).toContain('p-x');
  });

  it('declares no subtitle, meta or titleInfo prop', () => {
    const src = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'PageHeader.tsx'), 'utf8');
    expect(src).not.toMatch(/\b(subtitle|meta|titleInfo|lead)\??\s*:/);
  });

  it('keeps its part names when the title node is replaced (FT-14: they were set once at mount)', () => {
    const { rerender } = render(<PageHeader title={T.title} idPrefix="p" entrance="none" />);
    expect(document.querySelector('[data-sdk-part="page-header-title"]')!.textContent).toBe(T.title);
    rerender(<PageHeader title={<span>{T.about}</span>} titleInset="control" idPrefix="p" entrance="none" />);
    const title = document.querySelector('[data-sdk-part="page-header-title"]')!;
    expect(title.textContent).toBe(T.about);
    expect(title.closest('[data-sdk-part="page-header-row"]')).not.toBeNull();
    expect(checkTreatment(document.body, { pattern: 'page-header', parts: { row: [{ kind: 'attr', name: 'data-sdk-part', expect: 'page-header-row', why: 'named' }] } }).passed).toBe(true);
  });

  it('draws a column page header (PageFrame\'s) as a pattern root of its own look, its h1 the Headline L title', () => {
    const { container } = render(<PageHeaderColumn title={T.title} end={<button type="button">{T.about}</button>} />);
    const root = container.querySelector('[data-sdk-pattern="page-header"]')!;
    expect(root.getAttribute('data-sdk-variant')).toBe('column');
    expect(screen.getByRole('heading', { level: 1, name: T.title }).getAttribute('data-sdk-part')).toBe('page-header-title');
    expect(checkTreatment(container, pageHeaderColumnTreatment).failures).toEqual([]);
  });

  it('draws a centered hero as column-hero keeping Display M', () => {
    const { container } = render(<PageHeaderColumn title={T.title} hero={{ content: T.title, gapClass: 'gap-4' }} end={null} />);
    expect(container.querySelector('[data-sdk-pattern="page-header"]')!.getAttribute('data-sdk-variant')).toBe('column-hero');
    expect(checkTreatment(container, pageHeaderColumnHeroTreatment).failures).toEqual([]);
  });

  it('shows a kit overflow Tooltip and makes the heading keyboard-focusable when truncated', () => {
    const longTitle = 'Investigate payment-webhook timeout across multiple retries and workers';
    const scrollDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth');
    const clientDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
      configurable: true,
      get() {
        return this.tagName === 'H1' ? 600 : 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get() {
        return this.tagName === 'H1' ? 240 : 0;
      },
    });
    try {
      render(<PageHeaderColumn title={longTitle} end={null} />);
      const h1 = screen.getByRole('heading', { level: 1, name: longTitle });
      expect(h1.hasAttribute('data-truncated')).toBe(true);
      expect(h1.getAttribute('tabindex')).toBe('0');
      expect(h1.getAttribute('title')).toBeNull();
      fireEvent.mouseEnter(h1);
      expect(screen.getByRole('tooltip').textContent).toBe(longTitle);
    } finally {
      if (scrollDesc) Object.defineProperty(HTMLElement.prototype, 'scrollWidth', scrollDesc);
      else delete (HTMLElement.prototype as { scrollWidth?: number }).scrollWidth;
      if (clientDesc) Object.defineProperty(HTMLElement.prototype, 'clientWidth', clientDesc);
      else delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
    }
  });

  it('a hidden title keeps the row on the text axis under its own look', () => {
    const { container } = render(<PageHeaderColumn title={T.title} titleHidden end={<button type="button">{T.about}</button>} />);
    expect(container.querySelector('[data-sdk-pattern="page-header"]')!.getAttribute('data-sdk-variant')).toBe('column-untitled');
    expect(screen.getByRole('heading', { level: 1, name: T.title }).className).toBe('sr-only');
    expect(checkTreatment(container, pageHeaderColumnUntitledTreatment).failures).toEqual([]);
  });

  it('the hero look pins its aside to the column edge, out of the centring', () => {
    render(<PageHeaderColumn title={T.title} hero={{ content: T.title, gapClass: 'gap-4', id: 'hero-title', aside: <span>{T.about}</span> }} end={null} />);
    const h1 = screen.getByRole('heading', { level: 1, name: T.title });
    expect(h1.id).toBe('hero-title');
    const aside = screen.getByText(T.about).parentElement!;
    expect(aside.className).toContain('absolute');
    expect(aside.className).toContain('-end-1');
    expect(aside.parentElement!.className).toContain('relative');
  });

  it('the docs page says what the owner does under 640px: the run wraps under the title (P3-18)', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const owner = fs.readFileSync(path.join(here, '../../../../ui/shared/PageHeader.tsx'), 'utf8');
    const docs = fs.readFileSync(path.join(here, '../../../docs/patterns-page-header.md'), 'utf8');
    // The owner wraps on a phone (the baseline's layout at 390px)...
    expect(owner).toMatch(/max-sm:flex-wrap/);
    // ...so the page may not promise one line at every width.
    expect(docs).toMatch(/Under 640px[^.\n]*wraps under the title/);
  });

  it('wraps column header controls by the row width, not a viewport media query (#2076)', () => {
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
    try {
      const { container } = render(<PageHeaderColumn title={T.title} end={<button type="button">{T.about}</button>} />);
      const root = container.querySelector('[data-sdk-pattern="page-header"]')!;
      const row = container.querySelector('[data-sdk-part="page-header-row"]')!;
      const notify = (width: number) => {
        act(() => {
          for (const o of observers) {
            if (o.targets.includes(row)) {
              o.cb([{ target: row, contentRect: { width, height: 44 } as DOMRectReadOnly } as unknown as ResizeObserverEntry], o as unknown as ResizeObserver);
            }
          }
        });
      };

      // Never relies on viewport `max-xl:` wrapping; starts single-row before measurement.
      expect(row.className).not.toContain('max-xl:');
      expect(row.className.split(/\s+/)).not.toContain('flex-wrap');
      expect(root.hasAttribute('data-wraps')).toBe(false);

      // Narrow container (< 960px, e.g. 960px viewport with 240px nav open -> 654px row): wraps.
      notify(654);
      expect(row.className.split(/\s+/)).toContain('flex-wrap');
      expect(row.className.split(/\s+/)).toContain('gap-y-2');
      expect(root.hasAttribute('data-wraps')).toBe(true);

      // Wide container (>= 960px, e.g. 1100px viewport with 52px collapsed nav -> 982px row): single row.
      notify(982);
      expect(row.className.split(/\s+/)).not.toContain('flex-wrap');
      expect(root.hasAttribute('data-wraps')).toBe(false);

      // Resizing back down below 960px re-enables wrapping.
      notify(846);
      expect(row.className.split(/\s+/)).toContain('flex-wrap');
      expect(root.hasAttribute('data-wraps')).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('measures clientWidth synchronously in layout so narrow headers do not flash unwrapped, and uses clientWidth over fractional contentRect (#2076)', () => {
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
    const origDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    let stubWidth = 654;
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get: () => stubWidth,
    });
    let endRenders = 0;
    const TrackedEnd: React.FC = () => {
      endRenders += 1;
      return <button type="button">{T.about}</button>;
    };
    try {
      expect(pageHeaderRowWraps(0)).toBe(false);
      expect(pageHeaderRowWraps(959)).toBe(true);
      expect(pageHeaderRowWraps(960)).toBe(false);

      const { container } = render(<PageHeaderColumn title={T.title} end={<TrackedEnd />} />);
      const root = container.querySelector('[data-sdk-pattern="page-header"]')!;
      const row = container.querySelector('[data-sdk-part="page-header-row"]')!;

      // Before ResizeObserver ever fires, narrow clientWidth (654px) is already reflected synchronously.
      expect(row.className.split(/\s+/)).toContain('flex-wrap');
      expect(root.hasAttribute('data-wraps')).toBe(true);

      const rendersAfterMount = endRenders;
      const fire = (contentRectWidth: number) => {
        act(() => {
          for (const o of observers) {
            if (o.targets.includes(row)) {
              o.cb(
                [{ target: row, contentRect: { width: contentRectWidth, height: 44 } as DOMRectReadOnly } as unknown as ResizeObserverEntry],
                o as unknown as ResizeObserver,
              );
            }
          }
        });
      };

      // Pixel-by-pixel resizes within the narrow band do not re-render.
      stubWidth = 655;
      fire(655);
      stubWidth = 720;
      fire(720);
      expect(endRenders).toBe(rendersAfterMount);

      // Fractional zoom disagreement: clientWidth is 960 (matches PageFrameHeader), contentRect.width is 959.6.
      // PageHeaderColumn must follow integer clientWidth (960 -> not wrapped).
      stubWidth = 960;
      fire(959.6);
      expect(row.className.split(/\s+/)).not.toContain('flex-wrap');
      expect(root.hasAttribute('data-wraps')).toBe(false);
    } finally {
      if (origDesc) Object.defineProperty(HTMLElement.prototype, 'clientWidth', origDesc);
      else delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
      vi.unstubAllGlobals();
    }
  });
});
