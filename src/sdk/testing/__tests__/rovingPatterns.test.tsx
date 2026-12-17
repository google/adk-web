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

// checkPattern's toolbar, tabs, radio-group and grid rules: each passes on a group built from the SDK and names the
// rules a hand-rolled copy breaks (the ACC census cases: tabs with no keys, tabs without Home and End, radio cards that
// are each a Tab stop, a grid whose every cell is a Tab stop).
import React, { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { demo as gridDemo } from '../../gallery/demos/gridFocus.demo.tsx';
import { demo as rovingDemo } from '../../gallery/demos/rovingFocus.demo.tsx';
import { useRovingFocus } from '../../react/useRovingFocus.ts';
import { checkPattern, supportedPatterns } from '../checkPattern.ts';
import { formatReport } from '../engine.ts';

const run = (step: () => Promise<void>) => act(step);

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const VIEWS = ['Overview', 'Runs', 'Settings'];
const VIEWS_LABEL = 'Agent views';
const SIZES = ['Small', 'Medium', 'Large'];
const SIZES_LABEL = 'Card size';

/** Tabs on useRovingFocus: the stop on the active tab, wrapping arrows, Home and End, automatic or manual activation. */
function Tabs({ manual = false, dir = 'ltr' }: { manual?: boolean; dir?: 'ltr' | 'rtl' }) {
  const [selected, setSelected] = useState(VIEWS[0] as string);
  const roving = useRovingFocus({
    orientation: 'horizontal',
    loop: true,
    remember: false,
    onMove: (move) => (manual ? undefined : setSelected(move.key)),
  });
  return (
    <div dir={dir}>
      <div role="tablist" aria-label={VIEWS_LABEL}>
        {VIEWS.map((view) => (
          <button
            key={view}
            id={`tab-${view}`}
            type="button"
            role="tab"
            aria-selected={selected === view}
            aria-controls={`panel-${view}`}
            onClick={() => setSelected(view)}
            {...roving.itemProps(view, { preferred: selected === view })}
          >
            {view}
          </button>
        ))}
      </div>
      {VIEWS.map((view) => (
        <div key={view} id={`panel-${view}`} role="tabpanel" aria-labelledby={`tab-${view}`} hidden={selected !== view}>
          {view}
        </div>
      ))}
    </div>
  );
}

/** A radio group on useRovingFocus: every arrow moves and checks, wrapping; Space checks. */
function Radios() {
  const [checked, setChecked] = useState(SIZES[1] as string);
  const roving = useRovingFocus({ orientation: 'both', loop: true, remember: false, onMove: (move) => setChecked(move.key) });
  return (
    <div role="radiogroup" aria-label={SIZES_LABEL}>
      {SIZES.map((size) => (
        <button key={size} type="button" role="radio" aria-checked={checked === size} onClick={() => setChecked(size)} {...roving.itemProps(size, { preferred: checked === size })}>
          {size}
        </button>
      ))}
    </div>
  );
}

describe('roving pattern rule sets', () => {
  it('registers toolbar, tabs, radio-group and grid', () => {
    expect(supportedPatterns()).toEqual(expect.arrayContaining(['toolbar', 'tabs', 'radio-group', 'grid']));
  });

  it('passes every toolbar rule on the roving focus demo', async () => {
    const { container } = render(<rovingDemo.Component />);
    const report = await checkPattern(container, 'toolbar', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
    expect(report.results.map((r) => r.id)).toEqual([
      'toolbar/present',
      'toolbar/items',
      'toolbar/name',
      'toolbar/references',
      'toolbar/one-tab-stop',
      'toolbar/arrow-keys',
      'toolbar/wraps',
      'toolbar/home-end',
      'toolbar/enter-activates',
      'toolbar/focus-kept',
    ]);
  });

  it('names the toolbar rules a group of plain buttons breaks', async () => {
    document.body.innerHTML = `<div role="toolbar"><button>Bold</button><button>Italic</button><button>Link</button></div>`;
    const report = await checkPattern(document.body, 'toolbar');
    expect(report.failures.map((r) => r.id)).toEqual(expect.arrayContaining(['toolbar/one-tab-stop', 'toolbar/arrow-keys']));
  });

  it('passes every tabs rule with automatic activation, manual activation and right to left', async () => {
    for (const props of [{}, { manual: true }, { dir: 'rtl' as const }]) {
      const { container, unmount } = render(<Tabs {...props} />);
      const report = await checkPattern(container, 'tabs', { run });
      expect(report.failures, formatReport(report)).toEqual([]);
      unmount();
    }
  });

  it('names the tabs rules broken by tabs with no keys and by tabs without Home and End', async () => {
    document.body.innerHTML = `<div role="tablist" aria-label="Views">
      <button role="tab" id="a" aria-selected="true" aria-controls="pa" tabindex="0">A</button>
      <button role="tab" id="b" aria-selected="false" aria-controls="pb" tabindex="-1">B</button></div>
      <div role="tabpanel" id="pa" aria-labelledby="a">A</div><div id="pb">B</div>`;
    const noKeys = await checkPattern(document.body, 'tabs');
    expect(noKeys.failures.map((r) => r.id)).toEqual(expect.arrayContaining(['tabs/arrow-keys', 'tabs/panels']));

    document.body.innerHTML = `<div role="tablist" aria-label="Views">${['a', 'b', 'c']
      .map((key, i) => `<button role="tab" id="${key}" aria-selected="${i === 0}" aria-controls="p${key}" tabindex="${i === 0 ? 0 : -1}">${key}</button>`)
      .join('')}</div>${['a', 'b', 'c'].map((key) => `<div role="tabpanel" id="p${key}" aria-labelledby="${key}"></div>`).join('')}`;
    const list = document.querySelector('[role="tablist"]') as HTMLElement;
    const tabs = [...list.querySelectorAll<HTMLElement>('[role="tab"]')];
    list.addEventListener('keydown', (event) => {
      const at = tabs.indexOf(document.activeElement as HTMLElement);
      const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (!step) return;
      event.preventDefault();
      tabs[(at + step + tabs.length) % tabs.length]?.focus();
    });
    const noHomeEnd = await checkPattern(document.body, 'tabs', { activate: false });
    expect(noHomeEnd.failures.map((r) => r.id)).toEqual(['tabs/home-end']);
  });

  it('passes every radio group rule on a roving radio group', async () => {
    const { container } = render(<Radios />);
    const report = await checkPattern(container, 'radio-group', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
    expect(report.results.find((r) => r.id === 'radio-group/home-end')?.status).toBe('skip');
  });

  it('names the radio group rules broken by option cards that are each a Tab stop', async () => {
    document.body.innerHTML = `<div role="radiogroup" aria-label="Identity">
      <button role="radio" aria-checked="true">Agent</button><button role="radio" aria-checked="false">Person</button></div>`;
    const report = await checkPattern(document.body, 'radio-group');
    expect(report.failures.map((r) => r.id)).toEqual(expect.arrayContaining(['radio-group/one-tab-stop', 'radio-group/arrow-keys']));
  });

  it('passes every grid rule on the grid focus demo', async () => {
    const { container } = render(<gridDemo.Component />);
    const grid = container.querySelector('[role="grid"]') as HTMLElement;
    const report = await checkPattern(grid, 'grid', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
    expect(report.results.every((r) => r.status === 'pass')).toBe(true);
  });

  it('names the grid rules broken by a grid whose every cell is a Tab stop', async () => {
    document.body.innerHTML = `<div role="grid"><div role="row"><div role="gridcell" tabindex="0">1</div><div role="gridcell" tabindex="0">2</div></div></div>`;
    const report = await checkPattern(document.body, 'grid');
    expect(report.failures.map((r) => r.id)).toEqual(expect.arrayContaining(['grid/name', 'grid/one-tab-stop']));
  });
});
