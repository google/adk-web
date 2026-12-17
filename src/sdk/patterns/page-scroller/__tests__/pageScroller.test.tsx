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

// The page-scroller pattern (overlay page scrollbar): every page scroller hides
// the classic native scrollbar so full-bleed bands reach the edge with zero right-hand gap and folds move the page only
// vertically, while painting an overlay scrollbar that fades away when idle and reveals on scroll or scrollbar-area
// hover. The owner meets its contract, `PageFrame` and the SDK gallery draw their scroll through it, and a page
// scroller built by hand beside it is found as a copy.
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { PageScroller } from '../PageScroller.tsx';
import { pageScrollerTreatment } from '../treatment.ts';
import { checkTreatment } from '../../../testing/treatment.ts';
import { PageFrame } from '../../../../platform/shared/PageFrame.tsx';

const GALLERY_MODULES = import.meta.glob<{ default: React.ComponentType }>('../../../gallery/SdkGalleryPage.tsx', { eager: true });
const SdkGalleryPage = Object.values(GALLERY_MODULES)[0]?.default;

// Test fixtures, not product copy.
const T = { title: 'Deployments' };

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  cleanup();
});

const failures = (root: Element) => checkTreatment(root, pageScrollerTreatment).failures.map((f) => `${f.id}: ${f.message}`);

function mockOverflow(viewport: HTMLElement, { scrollHeight, clientHeight, scrollTop = 0 }: { scrollHeight: number; clientHeight: number; scrollTop?: number }) {
  let top = scrollTop;
  Object.defineProperty(viewport, 'scrollHeight', { configurable: true, get: () => scrollHeight });
  Object.defineProperty(viewport, 'clientHeight', { configurable: true, get: () => clientHeight });
  Object.defineProperty(viewport, 'scrollTop', {
    configurable: true,
    get: () => top,
    set: (v: number) => {
      top = Math.max(0, Math.min(Math.max(0, scrollHeight - clientHeight), v));
    },
  });
}

describe('the page-scroller pattern', () => {
  it('meets its contract: zero-gutter viewport, overlay scrollbar and forwarded ref/id on the viewport', () => {
    const ref = React.createRef<HTMLDivElement>();
    const { container } = render(
      <PageScroller ref={ref} id="p">
        <div>rows</div>
      </PageScroller>,
    );
    const root = container.querySelector('[data-sdk-pattern="page-scroller"]')!;
    const viewport = root.querySelector<HTMLElement>('[data-sdk-part="page-scroller-viewport"]')!;
    const track = root.querySelector<HTMLElement>('[data-sdk-part="page-scroller-scrollbar"]')!;
    expect(viewport.id).toBe('p');
    expect(ref.current).toBe(viewport);
    expect(track.getAttribute('data-visible')).toBe('false');
    expect(failures(container)).toEqual([]);
    // The CSS facts (computed `scrollbar-width: none`, `overflow-y: auto`) run in a browser, and only they skip here.
    expect(checkTreatment(container, pageScrollerTreatment).skipped.map((s) => s.id)).toEqual([
      'page-scroller/viewport/scrollbar-width',
      'page-scroller/viewport/overflow-y',
    ]);
  });

  it('fails a viewport without hidden native scrollbars or gutter, and a page scroller built by hand beside the owner (self-check)', () => {
    const { container } = render(
      <div>
        <div data-sdk-pattern="page-scroller" className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
          <div data-sdk-part="page-scroller-viewport" data-acc-zoom-scroller="" className="min-h-0 flex-1 overflow-y-auto scroll-thin" />
        </div>
        <div data-acc-zoom-scroller="" className="min-h-0 flex-1 overflow-y-auto custom-scrollbar-content [scrollbar-gutter:stable]" />
      </div>,
    );
    const ids = checkTreatment(container, pageScrollerTreatment).failures.map((f) => f.id);
    expect(ids).toContain('page-scroller/viewport/class:custom-scrollbar-content');
    expect(ids).toContain('page-scroller/viewport/class:[scrollbar-gutter:stable]');
    expect(ids).toContain('page-scroller/scrollbar/class:absolute');
    expect(ids).toContain('page-scroller/copy');
  });

  it('reveals the overlay scrollbar on scroll, fades it out when idle, and keeps it visible while hovering the scrollbar area', () => {
    vi.useFakeTimers();
    const { container } = render(
      <PageScroller id="scroll-test">
        <div>rows</div>
      </PageScroller>,
    );
    const viewport = container.querySelector<HTMLElement>('[data-acc-zoom-scroller]')!;
    const track = container.querySelector<HTMLElement>('[data-sdk-part="page-scroller-scrollbar"]')!;
    const thumb = container.querySelector<HTMLElement>('[data-sdk-part="page-scroller-thumb"]')!;
    mockOverflow(viewport, { scrollHeight: 2000, clientHeight: 500, scrollTop: 0 });

    // Hidden at rest on mount.
    expect(track.getAttribute('data-visible')).toBe('false');
    expect(track.className).toContain('opacity-0');

    // Scrolling shows the thumb and updates its geometry without keeping it stuck visible.
    viewport.scrollTop = 300;
    fireEvent.scroll(viewport);
    expect(track.getAttribute('data-scrollable')).toBe('true');
    expect(track.getAttribute('data-visible')).toBe('true');
    expect(track.className).toContain('opacity-100');
    expect(parseFloat(thumb.style.height)).toBeGreaterThan(28);
    expect(thumb.style.transform).toMatch(/^translateY\([\d.]+px\)$/);

    // Idle after scroll fades it away.
    act(() => {
      vi.advanceTimersByTime(1100);
    });
    expect(track.getAttribute('data-visible')).toBe('false');
    expect(track.className).toContain('opacity-0');

    // Hovering the scrollbar area reveals it and holds it open past the scroll idle window.
    fireEvent.pointerEnter(track, { pointerType: 'mouse' });
    expect(track.getAttribute('data-visible')).toBe('true');
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(track.getAttribute('data-visible')).toBe('true');

    // Leaving the scrollbar area fades it out promptly.
    fireEvent.pointerLeave(track, { pointerType: 'mouse' });
    expect(track.getAttribute('data-visible')).toBe('false');
    expect(track.className).toContain('opacity-0');
  });

  it('stays hidden and non-interactive when content fits without overflowing', () => {
    const { container } = render(
      <PageScroller id="fits-test">
        <div>rows</div>
      </PageScroller>,
    );
    const viewport = container.querySelector<HTMLElement>('[data-acc-zoom-scroller]')!;
    const track = container.querySelector<HTMLElement>('[data-sdk-part="page-scroller-scrollbar"]')!;
    mockOverflow(viewport, { scrollHeight: 400, clientHeight: 500 });

    fireEvent.pointerEnter(track, { pointerType: 'mouse' });
    expect(track.getAttribute('data-scrollable')).toBe('false');
    expect(track.getAttribute('data-visible')).toBe('false');
    expect(track.className).toContain('pointer-events-none');
  });

  it('supports clicking the track and dragging the overlay thumb to scroll, with Escape cancel', () => {
    const { container } = render(
      <PageScroller id="drag-test">
        <div>rows</div>
      </PageScroller>,
    );
    const viewport = container.querySelector<HTMLElement>('[data-acc-zoom-scroller]')!;
    const track = container.querySelector<HTMLElement>('[data-sdk-part="page-scroller-scrollbar"]')!;
    const thumb = container.querySelector<HTMLElement>('[data-sdk-part="page-scroller-thumb"]')!;
    mockOverflow(viewport, { scrollHeight: 2000, clientHeight: 500, scrollTop: 0 });
    vi.spyOn(track, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      bottom: 500,
      left: 984,
      right: 1000,
      width: 16,
      height: 500,
      x: 984,
      y: 0,
      toJSON: () => ({}),
    });

    // Reveal first via hover.
    fireEvent.pointerEnter(track, { pointerType: 'mouse' });
    expect(track.getAttribute('data-visible')).toBe('true');

    // Drag the thumb downward by half the travel.
    fireEvent.pointerDown(thumb, { button: 0, isPrimary: true, pointerId: 1, pointerType: 'mouse', clientX: 992, clientY: 60 });
    expect(track.getAttribute('data-dragging')).toBe('true');
    fireEvent.pointerMove(window, { pointerId: 1, pointerType: 'mouse', buttons: 1, clientX: 992, clientY: 244 });
    expect(viewport.scrollTop).toBeGreaterThan(500);

    // Pressing Escape restores the drag start scrollTop and hides when pointer is outside.
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(viewport.scrollTop).toBe(0);
    expect(track.getAttribute('data-dragging')).toBeNull();

    // Clicking empty track jumps straight to that scroll ratio and releasing outside fades out.
    fireEvent.pointerDown(track, { button: 0, isPrimary: true, pointerId: 2, pointerType: 'mouse', clientX: 992, clientY: 250 });
    expect(viewport.scrollTop).toBeGreaterThan(600);
    fireEvent.pointerUp(window, { pointerId: 2, pointerType: 'mouse', clientX: 400, clientY: 250 });
    expect(track.getAttribute('data-visible')).toBe('false');
  });

  it('is the scroller of every PageFrame page, with no hand-built one beside it', () => {
    const { container } = render(
      <PageFrame id="page" title={T.title}>
        <div>rows</div>
      </PageFrame>,
    );
    expect(container.querySelectorAll('[data-sdk-pattern="page-scroller"]')).toHaveLength(1);
    expect(failures(container)).toEqual([]);
  });

  // Renders the whole gallery page (3.4 s on a CI runner): a budget of its own.
  it.skipIf(!SdkGalleryPage)('is the scroller of the SDK gallery page', () => {
    const Gallery = SdkGalleryPage!;
    const { container } = render(<Gallery />);
    const gallery = container.querySelector('[data-sdk-gallery]')!;
    const scroller = gallery.querySelector(':scope > [data-sdk-pattern="page-scroller"]');
    expect(scroller).not.toBeNull();
    expect(checkTreatment(scroller!, pageScrollerTreatment).failures).toEqual([]);
  }, 30_000);

  it('takes no className, so no host can drop the scroller contract', () => {
    const src = fs.readFileSync(path.join(SRC, 'sdk/patterns/page-scroller/PageScroller.tsx'), 'utf8');
    expect(src).toMatch(/Omit<React\.HTMLAttributes<HTMLDivElement>, 'className'>/);
    expect(src).toMatch(/data-sdk-pattern=\{PAGE_SCROLLER_PATTERN\}/);
    expect(src).toMatch(/data-sdk-part="page-scroller-viewport" data-acc-zoom-scroller="" className=\{ACC_PAGE_SCROLLER\}/);
  });
});
