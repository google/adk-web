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

// Modal in place: a modal opened from an action sits over the page that pressed it, and the
// page behind keeps its address, element, scroll and text while the modal is open and after it closes. Drives the
// gallery recipe (the kit Dialog from the page's own state) with `press`, checks the dialog with `checkPattern`, and
// proves the contract catches a modal that navigates.
import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { resetHoverForTests } from '../../core/popups/hover.ts';
import { demo } from '../../gallery/demos/modalInPlace.demo.tsx';
import { checkPattern } from '../checkPattern.ts';
import { formatReport } from '../engine.ts';
import { press } from '../input.ts';
import { modalInPlaceFaults, snapshotPage } from '../modalInPlace.ts';

const run = (step: () => Promise<void>) => act(step);
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

beforeEach(() => {
  resetHoverForTests();
  window.location.hash = '#/agents/invoice';
});
afterEach(async () => {
  cleanup();
  await wait(20);
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('style');
});

const Recipe = demo.Component;

async function openRecipe() {
  render(
    <ThemeProvider>
      <div data-page="" style={{ height: 120, overflow: 'auto' }}>
        <Recipe />
      </div>
    </ThemeProvider>,
  );
  const page = document.querySelector('[data-page]')!;
  page.scrollTop = 40;
  const before = snapshotPage(page);
  const trigger = document.getElementById('sdk-demo-modal-place-open')!;
  await act(async () => trigger.focus());
  await press(document, 'Enter', run);
  await wait(30);
  return { before, trigger };
}

describe('a modal opens over the page that pressed it (`[modal in place]`)', () => {
  it('open: a modal dialog by the WAI-ARIA pattern, and the page behind is unchanged', async () => {
    const { before, trigger } = await openRecipe();
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(modalInPlaceFaults(before)).toEqual([]);
    const report = await checkPattern(document.body, 'dialog', { run, trigger });
    expect(report.failures, formatReport(report)).toEqual([]);
  });

  it('Escape closes the modal alone: focus back on the action, the page as it was', async () => {
    const { before, trigger } = await openRecipe();
    await press(document, 'Escape', run);
    await wait(200);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(modalInPlaceFaults(before)).toEqual([]);
  });

  it('the contract is live: a modal that a route hosts fails it', async () => {
    const RouteModal: React.FC = () => {
      const [shown, setShown] = useState(false);
      return (
        <div data-page="">
          <button
            type="button"
            id="nav-open"
            onClick={() => {
              window.location.hash = '#/new-agent';
              setShown(true);
            }}
          >
            {demo.title}
          </button>
          {shown ? <p>{demo.id}</p> : null}
        </div>
      );
    };
    render(<RouteModal />);
    const before = snapshotPage(document.querySelector('[data-page]')!);
    document.getElementById('nav-open')!.focus();
    await press(document, 'Enter', run);
    const faults = modalInPlaceFaults(before);
    expect(faults.some((f) => /address changed/.test(f))).toBe(true);
    expect(faults.some((f) => /text changed/.test(f))).toBe(true);
  });
});
