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

// One agent picker (Oct 20 redesign decision 1): the nav names and switches the agent, so the Playground header
// keeps only its session picker.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { resetAccModeForTests, setAccMode } from '../../../platform/shared/mode.ts';
import { setSessionReadOnly } from '../../../platform/shared/readOnlyStore.ts';
import { PlaygroundHeader } from '../PlaygroundHeader.tsx';
import { UI_OPTICAL_BALANCE, uiIconWeight } from '../../../styles/Icons.tsx';
import { ADK_PLAYGROUND_CURRENT_SESSION, ADK_PLAYGROUND_MENU_COPY_SESSION_ID } from '../../../copy.ts';

afterEach(() => {
  cleanup();
  resetAccModeForTests();
});

describe('Playground header', () => {
  it('shows the session picker alone', () => {
    render(
      <MemoryRouter>
        <ThemeProvider>
          <QueryClientProvider client={new QueryClient()}>
            <PlaygroundHeader
              source={{ kind: 'local' }}
              sessionLabel="Show my charges from the last month"
              sessions={[]}
              sessionId="s1"
              onSessionChange={vi.fn()}
              onNewSession={vi.fn()}
              onDeploy={vi.fn()}
            />
          </QueryClientProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );
    expect(document.getElementById('adk-header-agent')).toBeNull();
    expect(document.getElementById('adk-header-session')).toBeTruthy();
  });

  // The pencil read as "edit", not "create". New session is the UI kit plus
  // (`add_2` among `edit_square` and `search`; `add` draws a much smaller cross), on the left beside the session
  // pill, outside `<h1>`.
  it('draws New session as a plus beside the session pill on the left, not a pencil', () => {
    render(
      <MemoryRouter>
        <ThemeProvider>
          <QueryClientProvider client={new QueryClient()}>
            <PlaygroundHeader
              source={{ kind: 'local' }}
              sessionLabel={ADK_PLAYGROUND_CURRENT_SESSION}
              sessions={[]}
              sessionId=""
              onSessionChange={vi.fn()}
              onNewSession={vi.fn()}
              onDeploy={vi.fn()}
            />
          </QueryClientProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );
    const sessionPill = document.getElementById('adk-header-session')!;
    const button = document.getElementById('adk-playground-new-session')!;
    const chatGlyph = sessionPill.firstElementChild as HTMLElement;
    const plusGlyph = button.firstElementChild as HTMLElement;
    expect(sessionPill.getAttribute('aria-label')).toBe('Session: Current session. Choose another session');
    expect(button.getAttribute('aria-label')).toBe('New session');
    expect(button.textContent).toContain('add_2');
    expect(button.textContent).not.toContain('edit_square');
    // Shares the session pill's 32px borderless tonal pill format and 16px glyph ramp.
    for (const cls of ['h-8', 'w-8', 'rounded-full', 'bg-ui-surface-dim', 'text-ui-on-surface']) {
      expect(button.classList.contains(cls)).toBe(true);
    }
    expect(button.classList.contains('border')).toBe(false);
    expect(plusGlyph.style.fontSize).toBe(chatGlyph.style.fontSize);
    const expectedFvs = (el: HTMLElement) =>
      `'wght' ${uiIconWeight(16) + (UI_OPTICAL_BALANCE[el.textContent ?? '']?.weight ?? 0)}, 'opsz' 20`;
    expect(plusGlyph.style.fontVariationSettings).toBe(expectedFvs(plusGlyph));
    expect(chatGlyph.style.fontVariationSettings).toBe(expectedFvs(chatGlyph));
    // Sits beside the session pill in the start cluster, outside `<h1>` and before the right-hand actions.
    expect(button.closest('h1')).toBeNull();
    expect(button.closest('[data-sdk-part="page-header-title-actions"]')).toBeTruthy();
    expect(button.closest('[data-o22-mark="c-head-1"]')).toBe(sessionPill.closest('[data-o22-mark="c-head-1"]'));
    expect(button.closest('[data-o22-mark="c-head-3"]')).toBeNull();
    expect(sessionPill.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows Deploy in Builder mode and hides it in Manager mode (#186), with no standalone Try button', () => {
    const { unmount } = render(
      <MemoryRouter>
        <ThemeProvider>
          <QueryClientProvider client={new QueryClient()}>
            <PlaygroundHeader
              source={{ kind: 'local' }}
              sessionLabel="Test session"
              sessions={[]}
              sessionId="s1"
              onSessionChange={vi.fn()}
              onNewSession={vi.fn()}
              onDeploy={vi.fn()}
            />
          </QueryClientProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );
    expect(document.getElementById('adk-playground-deploy')).toBeTruthy();
    expect(document.getElementById('adk-playground-try')).toBeNull();
    expect(document.getElementById('adk-playground-sessions')).toBeNull();
    expect(document.getElementById('adk-playground-source-switch')).toBeNull();
    unmount();

    setAccMode('manager');
    setSessionReadOnly(true);
    render(
      <MemoryRouter>
        <ThemeProvider>
          <QueryClientProvider client={new QueryClient()}>
            <PlaygroundHeader
              source={{ kind: 'local' }}
              sessionLabel="Test session"
              sessions={[]}
              sessionId="s1"
              onSessionChange={vi.fn()}
              onNewSession={vi.fn()}
              onDeploy={vi.fn()}
            />
          </QueryClientProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );
    expect(document.getElementById('adk-playground-deploy')).toBeNull();
  });

  it('keeps the panel toggle and drops local/archetype header badges per C7', () => {
    const onToggle = vi.fn();
    render(
      <MemoryRouter>
        <ThemeProvider>
          <QueryClientProvider client={new QueryClient()}>
            <PlaygroundHeader
              source={{ kind: 'local' }}
              sessionLabel="Test session"
              sessions={[]}
              sessionId="s1"
              onSessionChange={vi.fn()}
              onNewSession={vi.fn()}
              panelToggle={{ open: false, onToggle }}
            />
          </QueryClientProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );
    expect(document.getElementById('adk-header-agent-kind')).toBeNull();
    expect(document.getElementById('adk-playground-try')).toBeNull();
    expect(document.getElementById('adk-playground-source-switch')).toBeNull();
    fireEvent.click(document.getElementById('adk-playground-header-panel')!);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  // More (`#adk-playground-header-more`) sits at the far left of its icon button group. More leads the right-hand run (Deploy); New session sits beside the session pill on the left;
  // the side panel toggle still ends the row, on the edge the panel opens from.
  it('leads the icon run with More, and keeps the panel toggle last', () => {
    const moreItems = [{ id: 'copy-id', label: ADK_PLAYGROUND_MENU_COPY_SESSION_ID, icon: 'content_copy', onSelect: vi.fn() }];
    const header = (panelOpen: boolean) => (
      <MemoryRouter>
        <ThemeProvider>
          <QueryClientProvider client={new QueryClient()}>
            <PlaygroundHeader
              source={{ kind: 'local' }}
              sessionLabel="Test session"
              sessions={[]}
              sessionId="s1"
              onSessionChange={vi.fn()}
              onNewSession={vi.fn()}
              onDeploy={vi.fn()}
              moreItems={moreItems}
              panelToggle={{ open: panelOpen, onToggle: vi.fn() }}
            />
          </QueryClientProvider>
        </ThemeProvider>
      </MemoryRouter>
    );
    const runIds = () =>
      [...document.querySelectorAll('header button[id]')]
        .filter((b) => !b.closest('[data-o22-mark="c-head-1"]'))
        .map((b) => b.id);
    const { rerender } = render(header(true));
    expect(runIds()).toEqual(['adk-playground-header-more', 'adk-playground-deploy']);
    // More takes its end-of-row optical shift only through `last:`, so it applies when every action folds into More.
    expect(document.querySelector('[data-acc-header-more]')!.className).toMatch(/(^|\s)last:-mr-1\.5(\s|$)/);
    rerender(header(false));
    expect(runIds()).toEqual([
      'adk-playground-header-more',
      'adk-playground-deploy',
      'adk-playground-header-panel',
    ]);
    expect(document.querySelector('[data-acc-header-more]')!.className).not.toContain('-mr-1.5');
  });
});
