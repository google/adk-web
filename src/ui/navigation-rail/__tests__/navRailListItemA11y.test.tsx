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

// A row's bare-icon trailing element is a glyph, not a nested button, and the header gear is named.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { UiStateProvider } from '../../../contexts/UiStateContext.tsx';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { MemoryRouter } from 'react-router-dom';
import { NavRailListItem } from '../NavRailListItem.tsx';
import { Icon } from '../../../styles/Icons.tsx';
import { TOOLTIP_SETTINGS_HELP } from '../../../copy.ts';

afterEach(cleanup);

const wrap = (ui: React.ReactElement) =>
  render(
    <MemoryRouter>
      <ThemeProvider>
        <UiStateProvider>{ui}</UiStateProvider>
      </ThemeProvider>
    </MemoryRouter>,
  );

describe('NavRailListItem accessibility', () => {
  it('draws a bare icon trailing element in a span, with no button inside the row button', () => {
    const { container } = wrap(
      <NavRailListItem headline="Row" variant="section" trailingContent={<Icon>open_in_new</Icon>} onClick={() => {}} />,
    );
    expect(container.querySelector('button button')).toBeNull();
    const glyph = screen.getByText('open_in_new');
    expect(glyph.parentElement?.tagName).toBe('SPAN');
    expect(glyph.closest('button')).toBe(container.querySelector('button'));
  });

  it('does the same for a pinned list-item row', () => {
    wrap(
      <NavRailListItem headline="Chat" variant="list-item" pinned showPinIndicator trailingContent={<Icon>open_in_new</Icon>} onClick={() => {}} />,
    );
    const glyph = screen.getByText('open_in_new');
    expect(glyph.parentElement?.tagName).toBe('SPAN');
    // At most the row's own button wraps the glyph, never a second one.
    expect(glyph.closest('button')?.parentElement?.closest('button') ?? null).toBeNull();
  });

  it('names the settings gear', () => {
    wrap(<NavRailListItem headline="Nav" variant="profile" onSettingsClick={() => {}} />);
    expect(screen.getAllByRole('button', { name: TOOLTIP_SETTINGS_HELP }).length).toBeGreaterThan(0);
  });
});
