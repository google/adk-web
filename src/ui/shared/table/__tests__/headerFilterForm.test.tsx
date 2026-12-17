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

// A form header filter (the eval runs table's Score, Cost and Started ranges) holds fields, so its float is the SDK
// popover, not a menu (conformance `popover.escape-closes` fails on a menu with `role="dialog"`): focus in on the first field, Escape closes with focus back on the funnel, Tab past the last field
// closes and moves on, Shift+Tab before the first goes back to the funnel, a press outside closes it. It keeps the
// kit Menu's frame.
import React, { useState } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { HeaderFilter, formFilter } from '../HeaderFilter.tsx';
import { checkPattern } from '../../../../sdk/testing/checkPattern.ts';
import { formatReport } from '../../../../sdk/testing/engine.ts';
import { pointer, press, settle } from '../../../../sdk/testing/input.ts';
import { resetInputTracking } from '../../../../sdk/core/kernel/index.ts';
import { resetHoverForTests } from '../../../../sdk/core/popups/hover.ts';
import { accO28hFilterTitle } from '../../../../copy.ts';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';

const run = (step: () => Promise<void>) => act(step);
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

// Test fixtures, not product copy.
const T = { label: 'Score', lowest: 'Lowest score', highest: 'Highest score', after: 'Next column', page: 'Page' };

afterEach(async () => {
  cleanup();
  await wait(20);
  document.body.innerHTML = '';
  resetInputTracking();
  resetHoverForTests();
});

/** A header with a form filter, a control after it in the page, and something to press outside. */
const Form: React.FC<{ picks?: string[] }> = ({ picks = [] }) => {
  const [anchor, setAnchor] = useState<HTMLSpanElement | null>(null);
  const filter = formFilter('f-range', T.label, {
    picks,
    body: (
      <div role="group" aria-label={T.label}>
        <input id="f-min" type="number" aria-label={T.lowest} />
        <input id="f-max" type="number" aria-label={T.highest} />
      </div>
    ),
    onClear: () => {},
  });
  return (
    <ThemeProvider>
      <span ref={setAnchor}>
        {T.label}
        <HeaderFilter id="f-filter" filter={filter} anchor={anchor} />
      </span>
      <button type="button" id="after">
        {T.after}
      </button>
      <p id="page">{T.page}</p>
    </ThemeProvider>
  );
};

const funnel = () => document.getElementById('f-filter') as HTMLElement;
const float = () => document.getElementById('f-filter-menu');
const focused = () => document.activeElement as HTMLElement | null;

async function openByKey(ui: React.ReactElement = <Form />) {
  render(ui);
  await act(async () => funnel().focus());
  await press(document, 'Enter', run);
  await settle(run);
}

describe('a form header filter floats in the SDK popover', () => {
  it('is a non-modal dialog named "<label> filter" with no menu roles, its funnel says it opens a dialog, focus on the first field', async () => {
    await openByKey();
    const el = float()!;
    expect(el.getAttribute('role')).toBe('dialog');
    expect(el.getAttribute('aria-modal')).toBeNull();
    expect(el.getAttribute('aria-label')).toBe(accO28hFilterTitle(T.label));
    expect(el.getAttribute('data-sdk-preset')).toBe('header-filter-form');
    expect(el.querySelector('[role="menu"], [role^="menuitem"]')).toBeNull();
    expect(funnel().getAttribute('aria-haspopup')).toBe('dialog');
    expect(funnel().getAttribute('aria-expanded')).toBe('true');
    expect(funnel().getAttribute('aria-controls')).toBe('f-filter-menu');
    expect(focused()?.id).toBe('f-min');
  });

  it('Escape in a field closes it and hands focus back to the funnel, which opens no card', async () => {
    await openByKey(<Form picks={['0.8 to 1']} />);
    await press(document, 'Escape', run);
    await wait(250);
    expect(float()).toBeNull();
    expect(focused()).toBe(funnel());
    expect(funnel().getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('[data-hovercard="filter"]')).toBeNull();
  });

  it('Tab walks the fields, then closes it and moves on from the funnel; Shift+Tab before the first field goes back to the funnel', async () => {
    await openByKey();
    await press(document, 'Tab', run);
    expect(focused()?.id).toBe('f-max');
    await press(document, 'Tab', run);
    await wait(250);
    expect(float()).toBeNull();
    expect(focused()?.id).toBe('after');
    await act(async () => funnel().focus());
    await press(document, 'Enter', run);
    await settle(run);
    expect(focused()?.id).toBe('f-min');
    await press(document, 'Shift+Tab', run);
    expect(focused()).toBe(funnel());
  });

  it('a press outside closes it; a press on the funnel toggles it', async () => {
    await openByKey();
    await pointer(document.getElementById('page')!, {}, run);
    await wait(250);
    expect(float()).toBeNull();
    await act(async () => funnel().click());
    await settle(run);
    expect(float()).not.toBeNull();
    await act(async () => funnel().click());
    await wait(250);
    expect(float()).toBeNull();
  });

  it('passes the dialog rules a non-modal dialog shares (name, references, focus inside, Escape)', async () => {
    await openByKey();
    // The modal-only rules (aria-modal, an inert page, a Tab trap) do not apply to a popover.
    const report = await checkPattern(document.body, 'dialog', {
      run,
      trigger: funnel(),
      skip: ['dialog/aria-modal', 'dialog/page-inert', 'dialog/tab-wraps'],
    });
    expect(report.failures, formatReport(report)).toEqual([]);
  });

  it('keeps the kit Menu frame: the float glow, 12px corner, 8px padding, surface-bright', async () => {
    await openByKey();
    const el = float()!;
    for (const cls of ['fixed', 'py-2', 'px-2', 'rounded-medium', 'shadow-[0_0_20px_0_var(--sys-color-elevation-1)]', 'min-w-[240px]']) {
      expect(el.classList.contains(cls), cls).toBe(true);
    }
    expect(el.style.backgroundColor).toBe('var(--sys-color-surface-bright)');
  });
});
