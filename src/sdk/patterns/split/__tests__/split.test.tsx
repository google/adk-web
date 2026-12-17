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

// The split pattern: two panes and the window splitter between them, on `useResize`. Keys, Enter, double click,
// drag, snap, saved size, right to left, the stacked axis, a controlled size, `checkPattern('splitter')` and the edge
// treatment contract.
import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createMemoryStorage } from '../../../core/preferences/storage.ts';
import { resetInputTracking } from '../../../core/kernel/index.ts';
import { checkPattern } from '../../../testing/checkPattern.ts';
import { formatReport } from '../../../testing/engine.ts';
import { drag, press } from '../../../testing/input.ts';
import { checkTreatment } from '../../../testing/treatment.ts';
import { Split, type SplitProps } from '../Split.tsx';
import { splitTreatment } from '../treatment.ts';

// Test fixtures, not product copy.
const T = { edge: 'Resize the list', list: 'List', detail: 'Detail' };
const run = (step: () => Promise<void>) => act(step);

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('dir');
  resetInputTracking();
});

const mount = (props: Partial<SplitProps> = {}, dir?: 'rtl') =>
  render(
    <div dir={dir}>
      <Split id="s" label={T.edge} primary={T.list} secondary={T.detail} min={200} max={480} defaultSize={280} {...props} />
    </div>,
  );
const edgeOf = () => document.getElementById('s-edge') as HTMLElement;
const now = () => Number(edgeOf().getAttribute('aria-valuenow'));
const keys = async (...names: string[]) => {
  edgeOf().focus();
  const seen: number[] = [];
  for (const name of names) {
    await press(document, name, run);
    seen.push(now());
  }
  return seen;
};
const dragBy = async (dx: number, dy = 0) => {
  const at = { x: 100, y: 100 };
  const path = [at, ...[1, 2, 3, 4].map((i) => ({ x: at.x + (dx * i) / 4, y: at.y + (dy * i) / 4 }))];
  await drag(edgeOf(), path, {}, run);
};

describe('Split: structure', () => {
  it('names the primary pane, carries the size, and marks its parts', () => {
    mount();
    const root = document.getElementById('s') as HTMLElement;
    expect(root.getAttribute('data-sdk-pattern')).toBe('split');
    const edge = edgeOf();
    expect(edge.getAttribute('role')).toBe('separator');
    expect(edge.getAttribute('aria-controls')).toBe('s-primary');
    expect(edge.getAttribute('aria-label')).toBe(T.edge);
    expect([edge.getAttribute('aria-valuenow'), edge.getAttribute('aria-valuemin'), edge.getAttribute('aria-valuemax')]).toEqual(['280', '200', '480']);
    expect(edge.getAttribute('aria-orientation')).toBe('vertical');
    expect(edge.tabIndex).toBe(0);
    expect(edge.style.cursor).toBe('col-resize');
    expect(edge.hasAttribute('title')).toBe(false);
    expect((document.getElementById('s-primary') as HTMLElement).style.flexBasis).toBe('280px');
  });

  it('makes the edge the 4px seam, and gives cards the joined pair corners by place', () => {
    mount({ panes: 'cards', side: 'end' });
    expect(edgeOf().style.width).toBe('4px');
    const primary = document.getElementById('s-primary') as HTMLElement;
    const secondary = document.querySelector('[data-sdk-part="split-secondary"]') as HTMLElement;
    // The secondary pane leads the row here: card corners at the start, small ones at the seam.
    expect(secondary.className).toMatch(/rounded-ss-card/);
    expect(secondary.className).toMatch(/rounded-se-small/);
    expect(primary.className).toMatch(/rounded-se-card/);
    expect(primary.className).toMatch(/rounded-ss-small/);
    expect(primary.className).toMatch(/bg-ui-surface-bright/);
    cleanup();
    mount({ axis: 'y' });
    expect(edgeOf().style.height).toBe('4px');
    expect((document.getElementById('s-primary') as HTMLElement).className).not.toMatch(/bg-ui-surface-bright/);
  });

  it('puts the primary pane after the edge on the end side', () => {
    mount({ side: 'end' });
    const parts = [...(document.getElementById('s') as HTMLElement).children].map((el) => el.getAttribute('data-sdk-part'));
    expect(parts).toEqual(['split-secondary', 'split-edge', 'split-primary']);
  });

  it('meets its treatment contract, and the contract fails a grip, a tooltip and a missing pane', () => {
    mount();
    const report = checkTreatment(document.getElementById('s') as Element, splitTreatment);
    expect(report.passed, report.failures.map((f) => `${f.id}: ${f.message}`).join('\n')).toBe(true);
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div id="broken" data-sdk-pattern="split"><div data-sdk-part="split-edge" role="separator" tabindex="-1" title="Drag to resize" class="cursor-col-resize"><span data-sdk-part="split-mark" class="bg-ui-on-surface-low opacity-100"></span></div></div>',
    );
    const broken = checkTreatment(document.getElementById('broken') as Element, splitTreatment);
    const failed = broken.failures.map((f) => f.id);
    expect(failed).toEqual(
      expect.arrayContaining(['split/edge/tabindex', 'split/edge/aria-controls', 'split/edge/title', 'split/edge/style', 'split/mark/class:bg-ui-on-surface', 'split/mark/class:opacity-0', 'split/primary/id']),
    );
  });
});

describe('Split: keys', () => {
  it('passes checkPattern("splitter") with a default size and with a collapse', async () => {
    for (const props of [{}, { collapsible: true }, { unit: 'percent' as const, min: 30, max: 70, defaultSize: 57 }]) {
      const { unmount } = mount(props);
      const report = await checkPattern(document.getElementById('s') as Element, 'splitter', { run });
      expect(report.passed, formatReport(report)).toBe(true);
      unmount();
    }
  });

  it('steps 16px, Shift four steps, Home and End to the limits', async () => {
    mount();
    expect(await keys('ArrowRight', 'ArrowLeft', 'ArrowLeft', 'Shift+ArrowRight', 'End', 'Home')).toEqual([296, 280, 264, 328, 480, 200]);
  });

  it('flips the arrows for an end-side pane and in right-to-left text', async () => {
    mount({ side: 'end' });
    expect(await keys('ArrowLeft', 'ArrowRight')).toEqual([296, 280]);
    cleanup();
    mount({}, 'rtl');
    expect(await keys('ArrowLeft', 'ArrowRight')).toEqual([296, 280]);
  });

  it('steps a stacked split with Up and Down', async () => {
    mount({ axis: 'y' });
    expect(edgeOf().getAttribute('aria-orientation')).toBe('horizontal');
    expect(edgeOf().style.cursor).toBe('row-resize');
    expect(await keys('ArrowDown', 'ArrowUp', 'ArrowRight')).toEqual([296, 280, 280]);
  });

  it('collapses and restores on Enter, and hides the collapsed pane', async () => {
    mount({ collapsible: true, panes: 'cards' });
    const pane = document.getElementById('s-primary') as HTMLElement;
    expect(await keys('ArrowRight', 'Enter')).toEqual([296, 0]);
    expect(pane.hidden).toBe(true);
    // The card's `flex` would beat the hidden attribute: the collapsed pane takes `hidden` alone.
    expect(pane.className).toBe('hidden');
    expect(edgeOf().getAttribute('data-collapsed')).not.toBeNull();
    expect(await keys('Enter')).toEqual([296]);
    expect(pane.hidden).toBe(false);
    expect(document.activeElement).toBe(edgeOf());
  });

  it('goes to the default and back on Enter without a collapse, and resets on a double click', async () => {
    mount();
    expect(await keys('End', 'Enter', 'Enter')).toEqual([480, 280, 480]);
    await run(async () => void fireEvent.doubleClick(edgeOf()));
    expect(now()).toBe(280);
  });

  it('stops a key step on a snap point', async () => {
    mount({ snap: [300] });
    expect(await keys('ArrowRight', 'ArrowRight', 'ArrowRight')).toEqual([296, 300, 316]);
  });
});

describe('Split: pointer', () => {
  it('follows a drag and keeps the size within the limits', async () => {
    mount();
    await dragBy(40);
    expect(now()).toBe(320);
    await dragBy(-400);
    expect(now()).toBe(200);
  });

  it('grows an end-side pane when the edge moves toward the start', async () => {
    mount({ side: 'end' });
    await dragBy(-40);
    expect(now()).toBe(320);
  });

  it('lands a drag within 8px of a snap point on it', async () => {
    mount({ snap: [320] });
    await dragBy(34);
    expect(now()).toBe(320);
  });
});

describe('Split: saved and controlled sizes', () => {
  it('saves after a drag and after each key, removes the key at the default, and reads it at mount', async () => {
    const storage = createMemoryStorage('split');
    mount({ storage });
    await dragBy(40);
    expect(storage.get()).toBe('320');
    await keys('ArrowRight');
    expect(storage.get()).toBe('336');
    await keys('Enter');
    expect(storage.get()).toBeNull();
    await keys('Enter');
    expect(storage.get()).toBe('336');
    cleanup();
    mount({ storage });
    expect(now()).toBe(336);
  });

  it('commits and saves the size it moved to when the host controls it (XG-08)', async () => {
    const storage = createMemoryStorage('split-controlled');
    const commits: number[] = [];
    const Host: React.FC = () => {
      const [size, setSize] = useState(280);
      return (
        <Split id="s" label={T.edge} primary={T.list} secondary={T.detail} min={200} max={480} defaultSize={280} storage={storage} value={size} onValueChange={setSize} onValueCommit={(next) => commits.push(next)} />
      );
    };
    render(<Host />);
    await dragBy(40);
    expect([now(), storage.get()]).toEqual([320, '320']);
    await keys('ArrowRight', 'ArrowRight');
    expect([now(), storage.get()]).toEqual([352, '352']);
    expect(commits).toEqual([320, 336, 352]);
  });

  it('uses a share of the root for the percent unit', async () => {
    mount({ unit: 'percent', min: 30, max: 70, defaultSize: 57 });
    expect((document.getElementById('s-primary') as HTMLElement).style.flexBasis).toBe('57%');
    expect(edgeOf().getAttribute('aria-valuetext')).toBe('57%');
    expect(await keys('ArrowRight', 'End')).toEqual([59, 70]);
  });
});
