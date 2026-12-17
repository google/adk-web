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

// usePreference: React reads a preference, a color scheme or a pointer kind, re-renders on change, survives
// StrictMode, renders initialState on the server, and unsubscribes on unmount.
import React, { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { usePreference } from '../../../react/usePreference.ts';
import { createColorScheme } from '../colorScheme.ts';
import { createPreference } from '../preference.ts';
import { createLocalStorage, createMemoryStorage } from '../storage.ts';
import { installMatchMedia, otherTabWrites } from './mediaHarness.ts';

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

const Value: React.FC<{ source: Parameters<typeof usePreference<{ value: string }>>[0] }> = ({ source }) => <output>{usePreference(source).value}</output>;

describe('usePreference', () => {
  it('renders the value and re-renders on a pick, in StrictMode', () => {
    const preference = createPreference({ values: ['a', 'b'], defaultValue: 'a', storage: createMemoryStorage('acc.hook') });
    render(
      <StrictMode>
        <Value source={preference} />
      </StrictMode>,
    );
    expect(screen.getByRole('status').textContent).toBe('a');
    act(() => {
      preference.set('b');
    });
    expect(screen.getByRole('status').textContent).toBe('b');
  });

  it('follows another tab', () => {
    const preference = createPreference({ values: ['a', 'b'], defaultValue: 'a', storage: createLocalStorage('acc.hook.tab') });
    render(<Value source={preference} />);
    act(() => otherTabWrites('acc.hook.tab', 'b'));
    expect(screen.getByRole('status').textContent).toBe('b');
  });

  it('renders initialState on the server, so hydration matches', () => {
    localStorage.setItem('acc.hook.server', 'b');
    const preference = createPreference({ values: ['a', 'b'], defaultValue: 'a', storage: createLocalStorage('acc.hook.server'), hydrate: true });
    expect(renderToString(<Value source={preference} />)).toContain('a');
  });

  it('reads a color scheme and follows the system', () => {
    const media = installMatchMedia({ '(prefers-color-scheme: dark)': false });
    const scheme = createColorScheme();
    const Resolved = () => <output>{usePreference(scheme).resolved}</output>;
    render(<Resolved />);
    expect(screen.getByRole('status').textContent).toBe('light');
    act(() => media.set('(prefers-color-scheme: dark)', true));
    expect(screen.getByRole('status').textContent).toBe('dark');
    cleanup();
    expect(media.listeners('(prefers-color-scheme: dark)')).toBe(0);
    media.restore();
  });

  it('unsubscribes on unmount, leaving no storage listener', () => {
    const remove = vi.spyOn(window, 'removeEventListener');
    const preference = createPreference({ values: ['a', 'b'], defaultValue: 'a', storage: createLocalStorage('acc.hook.leave') });
    const { unmount } = render(<Value source={preference} />);
    unmount();
    expect(remove.mock.calls.some(([type]) => type === 'storage')).toBe(true);
  });
});
