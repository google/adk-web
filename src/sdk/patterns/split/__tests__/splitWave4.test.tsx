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

// The split pattern: side-by-side panes keep the joined pair's corners
// at every width, every pane keeps its minimum and the root never overflows at a narrow root, a lone pane
// takes the card corner all round, and the treatment contract fails a hand-built edge's forbidden forms (a grip, a
// hover line, a fill).
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { resetInputTracking } from '../../../core/kernel/index.ts';
import { press } from '../../../testing/input.ts';
import { checkTreatment } from '../../../testing/treatment.ts';
import { Split, type SplitProps } from '../Split.tsx';
import { splitTreatment } from '../treatment.ts';

// Test fixtures, not product copy.
const T = { edge: 'Resize the panel', panel: 'Panel', rest: 'Conversation' };
const run = (step: () => Promise<void>) => act(step);

// The root's measured size: jsdom lays nothing out, so the test sets the split root's box and drives its observer.
let rootWidth = 0;
let rootHeight = 0;
const observers: { callback: ResizeObserverCallback; targets: Element[] }[] = [];
class ObserverMock {
  targets: Element[] = [];
  constructor(private callback: ResizeObserverCallback) {
    observers.push(this as unknown as { callback: ResizeObserverCallback; targets: Element[] });
  }
  observe(target: Element) {
    this.targets.push(target);
  }
  unobserve() {}
  disconnect() {
    this.targets = [];
  }
}
const resizeRoot = async (width: number, height = rootHeight) => {
  rootWidth = width;
  rootHeight = height;
  await act(async () => {
    for (const observer of observers) if (observer.targets.length) observer.callback([], observer as unknown as ResizeObserver);
  });
};
const isSplitRoot = (el: Element) => el.getAttribute('data-sdk-pattern') === 'split';

beforeEach(() => {
  localStorage.clear();
  rootWidth = 0;
  rootHeight = 0;
  observers.length = 0;
  vi.stubGlobal('ResizeObserver', ObserverMock);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return isSplitRoot(this) ? rootWidth : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return isSplitRoot(this) ? rootHeight : 0;
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  resetInputTracking();
});

const mount = (props: Partial<SplitProps> = {}) =>
  render(<Split id="s" label={T.edge} primary={T.panel} secondary={T.rest} min={200} max={360} defaultSize={280} {...props} />);
const edgeOf = () => document.getElementById('s-edge') as HTMLElement;
const primaryOf = () => document.getElementById('s-primary') as HTMLElement;
const secondaryOf = () => document.querySelector('#s [data-sdk-part="split-secondary"]') as HTMLElement;
const valueOf = (name: string) => Number(edgeOf().getAttribute(name));
const keys = async (...names: string[]) => {
  edgeOf().focus();
  for (const name of names) await press(document, name, run);
};
const px = (value: string) => Number(value.replace('px', ''));

describe('P3-07: side-by-side panes keep the joined pair corners at every width', () => {
  it('gives no phone-stack corner class to panes that never stack', () => {
    for (const props of [{ side: 'start' as const }, { side: 'end' as const }, { axis: 'y' as const }]) {
      const { unmount } = mount({ panes: 'cards', ...props });
      for (const pane of [primaryOf(), secondaryOf()]) expect(pane.className, `${JSON.stringify(props)}: ${pane.className}`).not.toMatch(/max-sm:rounded/);
      unmount();
    }
  });
});

describe('P3-08: every pane keeps its minimum and the root never overflows', () => {
  it('limits the primary pane to the room the other pane leaves, and reports that limit', async () => {
    rootWidth = 334;
    mount({ side: 'end', secondaryMin: 120, panes: 'cards' });
    // 334 - the 4px seam - the other pane's 120 = 210.
    expect(valueOf('aria-valuemax')).toBe(210);
    expect(valueOf('aria-valuenow')).toBe(210);
    expect(px(primaryOf().style.flexBasis)).toBe(210);
    await keys('End');
    expect(valueOf('aria-valuenow')).toBe(210);
    expect(px(primaryOf().style.flexBasis) + 4 + 120).toBeLessThanOrEqual(334);
    await keys('ArrowRight');
    // The end-side pane grows toward the start: ArrowLeft grows, ArrowRight shrinks.
    expect(valueOf('aria-valuenow')).toBe(200);
  });

  it('keeps the asked size and gives it back when the root widens again', async () => {
    rootWidth = 334;
    mount({ secondaryMin: 120 });
    expect(valueOf('aria-valuenow')).toBe(210);
    await resizeRoot(900);
    expect(valueOf('aria-valuemax')).toBe(360);
    expect(valueOf('aria-valuenow')).toBe(280);
    expect(primaryOf().style.flexBasis).toBe('280px');
  });

  it('keeps the other pane at the primary minimum by default, and never lets the primary pane past the root', () => {
    rootWidth = 334;
    mount();
    // Both minimums (200 + 4 + 200) do not fit in 334: the primary keeps its own minimum, the other pane the rest.
    expect(valueOf('aria-valuemax')).toBe(200);
    expect(px(primaryOf().style.flexBasis)).toBe(200);
    expect(primaryOf().style.maxWidth).toBe('calc(100% - 4px)');
    cleanup();
    rootWidth = 900;
    mount();
    expect(valueOf('aria-valuemax')).toBe(360);
  });

  it('limits a stacked split by the root height', async () => {
    rootWidth = 600;
    rootHeight = 160;
    mount({ axis: 'y', min: 48, max: 160, defaultSize: 96, secondaryMin: 48 });
    expect(valueOf('aria-valuemax')).toBe(108);
    expect(primaryOf().style.maxHeight).toBe('calc(100% - 4px)');
    await keys('End');
    expect(valueOf('aria-valuenow')).toBe(108);
  });

  it('leaves a share alone: its limits already hold the other pane', () => {
    rootWidth = 334;
    mount({ unit: 'percent', min: 30, max: 70, defaultSize: 57 });
    expect(valueOf('aria-valuemax')).toBe(70);
    cleanup();
    mount({ unit: 'percent', min: 30, max: 70, defaultSize: 57, secondaryMin: 40 });
    expect(valueOf('aria-valuemax')).toBe(60);
  });
});

describe('P3-09: a collapsed split leaves one card with the card corner all round', () => {
  it('drops the seam corners from the pane that stands alone, and puts them back on restore', async () => {
    mount({ collapsible: true, panes: 'cards', side: 'end' });
    await keys('Enter');
    expect(primaryOf().hidden).toBe(true);
    const lone = secondaryOf().className;
    for (const corner of ['ss', 'se', 'es', 'ee']) expect(lone).toContain(`rounded-${corner}-card`);
    expect(lone).not.toMatch(/rounded-(ss|se|es|ee)-small/);
    await keys('Enter');
    expect(secondaryOf().className).toMatch(/rounded-se-small/);
  });
});

describe('P3-11: the edge contract fails what D-83 forbids', () => {
  /** A copy of a real split with new ids, so only the change under test differs from the owner's markup. */
  const copyWith = (change: (copy: HTMLElement) => void) => {
    const copy = (document.getElementById('s') as HTMLElement).cloneNode(true) as HTMLElement;
    copy.id = 'c';
    (copy.querySelector('[data-sdk-part="split-edge"]') as HTMLElement).id = 'c-edge';
    (copy.querySelector('[data-sdk-part="split-edge"]') as HTMLElement).setAttribute('aria-controls', 'c-primary');
    (copy.querySelector('[data-sdk-part="split-primary"]') as HTMLElement).id = 'c-primary';
    change(copy);
    document.body.append(copy);
    return checkTreatment(copy, splitTreatment).failures.map((f) => f.id);
  };
  const edgeIn = (copy: HTMLElement) => copy.querySelector('[data-sdk-part="split-edge"]') as HTMLElement;
  const markIn = (copy: HTMLElement) => copy.querySelector('[data-sdk-part="split-mark"]') as HTMLElement;

  it('passes the owner, and an unchanged copy of it', () => {
    mount({ panes: 'cards' });
    const report = checkTreatment(document.getElementById('s') as Element, splitTreatment);
    expect(report.passed, report.failures.map((f) => `${f.id}: ${f.message}`).join('\n')).toBe(true);
    expect(copyWith(() => undefined)).toEqual([]);
  });

  it('fails a hover line or a fill on the edge', () => {
    mount();
    expect(copyWith((copy) => edgeIn(copy).classList.add('hover:bg-ui-on-surface-variant'))).toContain('split/edge/class');
    expect(copyWith((copy) => edgeIn(copy).classList.add('bg-ui-on-surface-low'))).toContain('split/edge/class');
    expect(copyWith((copy) => edgeIn(copy).classList.add('data-[dragging]:border-l'))).toContain('split/edge/class');
  });

  it('fails a grip inside the edge', () => {
    mount();
    const failed = copyWith((copy) =>
      edgeIn(copy).insertAdjacentHTML('beforeend', '<span class="absolute h-8 w-1 rounded-full bg-ui-on-surface-variant"></span>'),
    );
    expect(failed).toContain('split/edge/id');
  });

  it('fails a mark that shows on hover or is thicker than 2px', () => {
    mount();
    expect(copyWith((copy) => markIn(copy).classList.add('group-hover:opacity-100'))).toContain('split/mark/class');
    expect(
      copyWith((copy) => {
        markIn(copy).classList.remove('w-0.5');
        markIn(copy).classList.add('w-1');
      }),
    ).toContain('split/mark/class');
  });
});
