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

// The header icon button's `tone="tonal"` (the UI kit tonal icon button, full ink) for the
// one action a row leads to, and a per-row More whose accessible name differs from its "More" tooltip.
import React from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { TOOLTIP_MORE } from '../../../copy.ts';
import { ACC_ACTION_INK, ACC_PANEL_ACTION_INK, HeaderIconButton } from '../HeaderIconButton.tsx';
import { MoreMenu } from '../MoreMenu.tsx';

const LABEL = 'Install';
const ROW_MORE = 'More for Datadog';

describe('AccHeaderIconButton tone', () => {
  it('quiet (default): no container at rest, the glyph in primary `on-surface` ink (`[primary action ink]`)', () => {
    render(<HeaderIconButton id="a" icon="download" label={LABEL} />);
    const b = screen.getByRole('button', { name: LABEL });
    expect(b.className).toContain(ACC_ACTION_INK);
    expect(b.className).not.toContain('text-ui-on-surface-variant');
    expect(b.className).toContain('bg-transparent');
  });

  it('tonal: the tonal container with the glyph in primary `on-surface` ink', () => {
    render(<HeaderIconButton id="a" icon="download" label={LABEL} tone="tonal" />);
    const b = screen.getByRole('button', { name: LABEL });
    expect(b.className).toContain(ACC_PANEL_ACTION_INK);
    expect(b.className).not.toContain('text-ui-on-surface-variant');
    expect(b.className).toContain('bg-ui-surface-dim');
    expect(b.className).not.toContain('bg-transparent');
  });
});

describe('AccMoreMenu label and tooltip', () => {
  it('a row More is named for its row while its tooltip stays More', () => {
    render(
      <ThemeProvider>
        <MoreMenu idPrefix="row" items={[]} label={ROW_MORE} tooltip={TOOLTIP_MORE} />
      </ThemeProvider>,
    );
    const trigger = screen.getByRole('button', { name: ROW_MORE });
    fireEvent.mouseEnter(trigger);
    expect(screen.getByRole('tooltip')).toHaveTextContent(TOOLTIP_MORE);
  });

  it('unset, the name and the tooltip are both More', () => {
    render(
      <ThemeProvider>
        <MoreMenu idPrefix="page" items={[]} />
      </ThemeProvider>,
    );
    const trigger = screen.getByRole('button', { name: TOOLTIP_MORE });
    fireEvent.mouseEnter(trigger);
    expect(screen.getByRole('tooltip')).toHaveTextContent(TOOLTIP_MORE);
  });
});
