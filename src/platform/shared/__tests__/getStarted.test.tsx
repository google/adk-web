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

// Guards CLI-backed empty states: they render one interactive tonal `Copy command` pill button
// (`AdkCommandRow`) that visibly says `Copy command` beside the `agents-cli` command and flips to `Copied` on click.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render as rtlRender, screen } from '@testing-library/react';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { EmptyState } from '../PageFrame.tsx';
import {
  ACC_CALM_COPIED,
  ACC_HV2_COPY_COMMAND,
  ADK_NAV_DEPLOYMENTS,
  ADK_SESSIONS_V2_EMPTY_BODY,
  ADK_SESSIONS_V2_EMPTY_COMMAND,
  ADK_SESSIONS_V2_EMPTY_TITLE,
} from '../../../copy.ts';

const render = (ui: React.ReactElement) => rtlRender(<ThemeProvider>{ui}</ThemeProvider>);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AdkEmptyState: explicit Copy command pill CTA (A17, `[empty states]`)', () => {
  it('draws no command row when an action button is passed', () => {
    render(
      <EmptyState
        id="empty"
        scene="traces"
        scope="page"
        title={ADK_SESSIONS_V2_EMPTY_TITLE}
        body={ADK_SESSIONS_V2_EMPTY_BODY}
        action={{ label: ADK_NAV_DEPLOYMENTS, onClick: () => {} }}
        nested
      />,
    );
    expect(document.getElementById('empty-command')).toBeNull();
    expect(document.querySelector('[data-adk-command]')).toBeNull();
    expect(document.getElementById('empty-action')).toBeTruthy();
  });

  it('renders one interactive Copy command pill button with the command in code type and flips to Copied on click', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    render(
      <EmptyState
        id="empty"
        scene="traces"
        scope="page"
        title={ADK_SESSIONS_V2_EMPTY_TITLE}
        body={ADK_SESSIONS_V2_EMPTY_BODY}
        command={ADK_SESSIONS_V2_EMPTY_COMMAND}
        nested
      />,
    );
    const row = document.getElementById('empty-command')!;
    expect(row.closest('[data-acc-empty-actions]')).toBeTruthy();
    expect(document.querySelector('ol')).toBeNull();
    const copy = screen.getByRole('button', { name: `${ACC_HV2_COPY_COMMAND}: ${ADK_SESSIONS_V2_EMPTY_COMMAND}` });
    expect(copy.id).toBe('empty-command-copy');
    expect(copy.className).toContain('bg-ui-on-surface-low');
    expect(copy.textContent).toContain(ACC_HV2_COPY_COMMAND);
    expect(copy.querySelector('code')!.textContent).toBe(ADK_SESSIONS_V2_EMPTY_COMMAND);
    await act(async () => {
      fireEvent.click(copy);
    });
    expect(writeText).toHaveBeenCalledWith(ADK_SESSIONS_V2_EMPTY_COMMAND);
    expect(screen.getAllByText(ACC_CALM_COPIED).length).toBeGreaterThan(0);
  });

  it('names the copy button with `commandLabel` when given', () => {
    render(
      <EmptyState
        id="empty"
        scene="traces"
        scope="page"
        title={ADK_SESSIONS_V2_EMPTY_TITLE}
        body={ADK_SESSIONS_V2_EMPTY_BODY}
        command={ADK_SESSIONS_V2_EMPTY_COMMAND}
        commandLabel={ADK_NAV_DEPLOYMENTS}
        nested
      />,
    );
    expect(document.getElementById('empty-command-copy')!.getAttribute('aria-label')).toBe(ADK_NAV_DEPLOYMENTS);
  });
});
