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

// `[freshness tooltip]` (`rules/freshness-tooltip.md`): a page's data freshness ("updated 4 minutes ago") is the
// refresh button's tooltip, never a label beside it. `AdkFreshness` owns the button on every page that refreshes.
import path from 'node:path';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import { ADK_PAGE_REFRESH } from '../../copy.ts';
import { SRC, linesMatching, sourceFiles, PRODUCT_ROOTS } from '../../../test/sourceIndex.ts';
import { Freshness } from '../../platform/shared/PageFrame.tsx';

const ID = 'page';
const MINUTE = 60_000;
const OWNER = 'src/platform/shared/Freshness.tsx';

type Props = React.ComponentProps<typeof Freshness>;
const renderFreshness = (props: Partial<Props> = {}) =>
  render(
    <ThemeProvider>
      <Freshness id={ID} updatedAt={Date.now() - MINUTE} refreshing={false} onRefresh={() => undefined} {...props} />
    </ThemeProvider>,
  );
const button = () => document.getElementById(`${ID}-refresh`) as HTMLButtonElement;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('AdkFreshness', () => {
  it('draws the refresh button alone: no Updated label beside it', () => {
    const { container } = renderFreshness();
    expect(button()).toHaveAccessibleName(ADK_PAGE_REFRESH);
    expect(container.querySelectorAll('button')).toHaveLength(1);
    expect(screen.queryByText(/updated/i)).toBeNull();
    expect(container.textContent?.replace('refresh', '').trim()).toBe('');
  });

  it('says the action and how fresh the data is in the tooltip, on hover and on keyboard focus', () => {
    renderFreshness();
    fireEvent.mouseEnter(button());
    expect(screen.getByRole('tooltip')).toHaveTextContent('Refresh (updated 1 minute ago)');
    expect(button()).toHaveAccessibleDescription('Refresh (updated 1 minute ago)');
    fireEvent.mouseLeave(button());
    cleanup();
    renderFreshness();
    fireEvent.keyDown(window, { key: 'Tab' });
    fireEvent.focus(button());
    expect(screen.getByRole('tooltip')).toHaveTextContent('Refresh (updated 1 minute ago)');
  });

  it('turns the action to Refreshing while a read runs', () => {
    renderFreshness({ refreshing: true });
    fireEvent.mouseEnter(button());
    expect(screen.getByRole('tooltip')).toHaveTextContent('Refreshing (updated 1 minute ago)');
  });

  it('names only the action before the first read', () => {
    renderFreshness({ updatedAt: 0 });
    fireEvent.mouseEnter(button());
    expect(screen.getByRole('tooltip')).toHaveTextContent(/^Refresh$/);
    cleanup();
    renderFreshness({ updatedAt: 0, refreshing: true });
    fireEvent.mouseEnter(button());
    expect(screen.getByRole('tooltip')).toHaveTextContent(/^Refreshing$/);
  });

  it('reads the time when the tooltip opens, not when the page last drew', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const start = Date.UTC(2026, 10, 17, 16, 0);
    vi.setSystemTime(start);
    renderFreshness({ updatedAt: start - MINUTE });
    vi.setSystemTime(start + 4 * MINUTE);
    fireEvent.mouseEnter(button());
    expect(screen.getByRole('tooltip')).toHaveTextContent('Refresh (updated 5 minutes ago)');
  });
});

describe('every refresh goes through AdkFreshness', () => {
  it('draws the refresh glyph in the owner only', () => {
    const hits = linesMatching(/icon=\{?["'`]refresh["'`]|>\s*refresh\s*</, sourceFiles(PRODUCT_ROOTS, { ext: /\.tsx$/ }));
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.filter((h) => h.path !== OWNER).map((h) => `${h.path}:${h.line}`)).toEqual([]);
  });

  it('keeps no "Updated {time}" label string in the copy', () => {
    const files = [...sourceFiles(SRC, { recursive: false }).filter((f) => f.path === 'src/copy.ts'), ...sourceFiles(path.join(SRC, 'copy'))];
    expect(files.length).toBeGreaterThan(1);
    expect(linesMatching(/=\s*['"`]Updated \{/, files).map((h) => `${h.path}:${h.line}`)).toEqual([]);
  });
});
