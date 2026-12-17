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

// Footer rows share a contextual Tooltip named by `footer.title ?? footer.label`
// in both plain text mode and 3-column bar subgrid mode, but lifted ghost cards carry no tab stop.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { StatusCard, type Status } from '../../../../platform/shared/calm/StatusCard.tsx';
import { setAccKpiFooterStyle } from '../kpiFooterStyle.ts';

const statusWithTitle: Status = {
  id: 'err',
  title: 'Error rate',
  value: '1.2%',
  footer: {
    label: 'Agents sorted by error share over the selected period',
    title: 'Highest error share',
    rows: [
      { label: 'router', value: '0.8%', share: 0.8 },
      { label: 'planner', value: '0.4%', share: 0.4 },
    ],
  },
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  setAccKpiFooterStyle('text');
});

describe('KPI footer tooltip', () => {
  it('shows footer.title when set and footer.label otherwise on hover/focus', () => {
    vi.useFakeTimers();
    const { container } = render(
      <ThemeProvider>
        <StatusCard status={statusWithTitle} frame="cell" />
      </ThemeProvider>,
    );
    const trigger = container.querySelector('[data-acc-footer-tip]') as HTMLElement;
    expect(trigger).toBeTruthy();
    expect(trigger.getAttribute('tabindex')).toBe('0');
    fireEvent.mouseEnter(trigger);
    expect(screen.getByRole('tooltip').textContent).toBe('Highest error share');
    fireEvent.mouseLeave(trigger);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('falls back to footer.label in bars mode and omits tab stop when lifted', () => {
    setAccKpiFooterStyle('rows');
    const noTitle: Status = {
      ...statusWithTitle,
      footer: { ...statusWithTitle.footer!, title: undefined, label: 'Top contributors' },
    };
    const { container, rerender } = render(
      <ThemeProvider>
        <StatusCard status={noTitle} frame="cell" />
      </ThemeProvider>,
    );
    const trigger = container.querySelector('[data-acc-footer-tip]') as HTMLElement;
    fireEvent.mouseEnter(trigger);
    expect(screen.getByRole('tooltip').textContent).toBe('Top contributors');

    rerender(
      <ThemeProvider>
        <StatusCard status={noTitle} frame="cell" lifted />
      </ThemeProvider>,
    );
    expect(container.querySelector('[data-acc-footer-tip]')).toBeNull();
  });
});
