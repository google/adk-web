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

// The kit Dialog always has a name (WCAG 4.1.2).
// - `title` with `hideHeader` and no `titleId`: the title still names the dialog.
// - `titleId` with no `title` (a caller that draws its own heading): that heading names the dialog.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { Dialog } from '../Dialog.tsx';

const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

afterEach(async () => {
  cleanup();
  await wait(20);
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('style');
});

// Test fixtures, not product copy.
const T = { rename: 'Rename agent', custom: 'Custom heading', body: 'Body' };

/** The dialog's name as a screen reader computes it from `aria-labelledby`, else `aria-label`. */
const nameOf = (panel: Element) => {
  const ids = (panel.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean);
  const named = ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim();
  return named || panel.getAttribute('aria-label') || '';
};
const dialog = () => document.querySelector('[role="dialog"]')!;
const dangling = (panel: Element) =>
  (panel.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter((id) => id && !document.getElementById(id));

describe('V4F-01 / XJ-04: the kit Dialog always has a name', () => {
  it('title with hideHeader and no titleId: named by the title, no id points at nothing', () => {
    render(<ThemeProvider><Dialog open onClose={() => undefined} title={T.rename} hideHeader><p>{T.body}</p></Dialog></ThemeProvider>);
    expect(dangling(dialog())).toEqual([]);
    expect(nameOf(dialog())).toBe(T.rename);
  });

  it('titleId with no title: the caller\'s own heading names the dialog', () => {
    render(
      <ThemeProvider>
        <Dialog open onClose={() => undefined} hideHeader titleId="custom-h2">
          <h2 id="custom-h2">{T.custom}</h2>
        </Dialog>
      </ThemeProvider>,
    );
    expect(dialog().getAttribute('aria-labelledby')).toBe('custom-h2');
    expect(nameOf(dialog())).toBe(T.custom);
  });

  it('a full-screen dialog with titleId and no title is named by that heading', () => {
    render(
      <ThemeProvider>
        <Dialog open onClose={() => undefined} variant="full-screen" titleId="custom-h2">
          <h2 id="custom-h2">{T.custom}</h2>
        </Dialog>
      </ThemeProvider>,
    );
    expect(nameOf(dialog())).toBe(T.custom);
  });

  it('a shown title still names the dialog by its heading (unchanged)', () => {
    render(<ThemeProvider><Dialog open onClose={() => undefined} title={T.rename}><p>{T.body}</p></Dialog></ThemeProvider>);
    const heading = document.getElementById(dialog().getAttribute('aria-labelledby')!);
    expect(heading?.tagName).toBe('H2');
    expect(nameOf(dialog())).toBe(T.rename);
  });
});
