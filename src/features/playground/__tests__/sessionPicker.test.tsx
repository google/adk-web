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

// The session menu's rows all start on its text edge (all the content is left aligned). Session titles take no glyph slot, so they start under New session's plus, and the plus
// moves 2px toward the start so its ink meets the titles' ink (measured at 1512×910: both at x 277).
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { HeaderLabel, SessionPicker } from '../HeaderPickers.tsx';
import type { SessionItem } from '../../traces/useSessionLists.ts';
import { ADK_SESSION_GLYPH, ADK_TRACES_GLYPH } from '../../../platform/core/glyphs.ts';
import { ADK_HEADER_SESSIONS_LOADING, ADK_PLAYGROUND_CURRENT_SESSION, ADK_PLAYGROUND_NEW_SESSION } from '../../../copy.ts';
import { Icon } from '../../../styles/Icons.tsx';

afterEach(cleanup);

const session = (id: string, title: string): SessionItem => ({ id, app: 'a', title, updated: '4m', lastUpdateTime: 1 });

const openMenu = (sessions: SessionItem[] | undefined) => {
  render(
    <ThemeProvider>
      <SessionPicker label={ADK_PLAYGROUND_NEW_SESSION} sessions={sessions} currentId="s2" onPick={vi.fn()} />
    </ThemeProvider>,
  );
  fireEvent.click(document.getElementById('adk-header-session')!);
};

/** A MenuItem's leading slot: the 20px box before its text column. */
const glyphSlot = (id: string) => document.getElementById(id)!.querySelector('.w-5.h-5');

describe('Session menu', () => {
  it('starts every session title on the text edge, with no glyph slot', () => {
    openMenu([session('s1', 'Show my charges'), session('s2', 'Refund the last order')]);
    for (const id of ['adk-header-session-s1', 'adk-header-session-s2']) {
      expect(document.getElementById(id)).toBeTruthy();
      expect(glyphSlot(id)).toBeNull();
    }
  });

  it('moves New session’s plus onto the titles’ ink', () => {
    openMenu([session('s1', 'Show my charges')]);
    const slot = glyphSlot('adk-header-session-new');
    expect(slot?.textContent).toBe('add_2');
    expect(slot?.className).toContain('-ml-0.5');
  });

  it('starts No sessions on the text edge too', () => {
    openMenu([]);
    expect(document.getElementById('adk-header-session-none')).toBeTruthy();
    expect(glyphSlot('adk-header-session-none')).toBeNull();
  });

  it('shows skeleton rows on the text edge while sessions are loading', () => {
    openMenu(undefined);
    const loading = document.getElementById('adk-header-session-loading')!;
    expect(loading).toBeTruthy();
    expect(loading.getAttribute('role')).toBe('status');
    expect(loading.getAttribute('aria-label')).toBe(ADK_HEADER_SESSIONS_LOADING);
    expect(loading.querySelectorAll('[data-skeleton-bone]').length).toBeGreaterThanOrEqual(3);
    expect(loading.querySelector('.w-5.h-5')).toBeNull();
    expect(document.getElementById('adk-header-session-none')).toBeNull();
  });
});

// The trigger (#adk-header-session): the icon and text use primary colors, and the chat session icon differs from
// the trace icon: glyph and value in primary ink in every state, the caret muted as on every labeled picker.
describe('Session picker trigger', () => {
  const parts = (id: string) => {
    const el = document.getElementById(id)!;
    const [glyph, label, caret] = [...el.children];
    return { el, glyph, label, caret };
  };
  const isMuted = (el: Element) => el.classList.contains('text-ui-on-surface-variant');
  const title = session('s1', 'Refund the last order').title;

  it('draws its glyph and value in primary ink, and only the caret muted', () => {
    render(
      <ThemeProvider>
        <SessionPicker label={title} sessions={[]} currentId="" onPick={vi.fn()} />
      </ThemeProvider>,
    );
    const { el, glyph, label, caret } = parts('adk-header-session');
    expect(el.classList.contains('text-ui-on-surface')).toBe(true);
    for (const part of [el, glyph, label]) expect(isMuted(part)).toBe(false);
    expect(caret.textContent).toBe('arrow_drop_down');
    expect(isMuted(caret)).toBe(true);
  });

  it('keeps that ink and tonal pill format on a deployed, cloud-only or replayed session’s label', () => {
    render(<HeaderLabel id="adk-header-session" icon={ADK_SESSION_GLYPH} label={ADK_PLAYGROUND_CURRENT_SESSION} />);
    const { el, glyph, label } = parts('adk-header-session');
    expect(el.classList.contains('text-ui-on-surface')).toBe(true);
    expect(el.classList.contains('rounded-full')).toBe(true);
    expect(el.classList.contains('bg-ui-surface-dim')).toBe(true);
    expect(el.classList.contains('pl-3')).toBe(true);
    expect(el.classList.contains('pr-3')).toBe(true);
    expect(el.classList.contains('border')).toBe(false);
    for (const part of [el, glyph, label]) expect(isMuted(part)).toBe(false);
  });

  it('carries a chat glyph of its own, never the Traces glyph', () => {
    render(
      <ThemeProvider>
        <SessionPicker label={ADK_PLAYGROUND_NEW_SESSION} sessions={[]} currentId="" onPick={vi.fn()} />
      </ThemeProvider>,
    );
    expect(ADK_SESSION_GLYPH).toBeTruthy();
    expect(ADK_SESSION_GLYPH).not.toBe(ADK_TRACES_GLYPH);
    expect(parts('adk-header-session').glyph.textContent).toBe(ADK_SESSION_GLYPH);
  });

  it('renders the interactive session picker as a borderless tonal pill with state layer and Current session fallback copy', () => {
    render(
      <ThemeProvider>
        <SessionPicker label={ADK_PLAYGROUND_CURRENT_SESSION} sessions={[]} currentId="" onPick={vi.fn()} />
      </ThemeProvider>,
    );
    const el = document.getElementById('adk-header-session')!;
    expect(el.classList.contains('rounded-full')).toBe(true);
    expect(el.classList.contains('bg-ui-surface-dim')).toBe(true);
    expect(el.classList.contains('pl-3')).toBe(true);
    expect(el.classList.contains('pr-2')).toBe(true);
    expect(el.classList.contains('border')).toBe(false);
    expect(el.getAttribute('aria-label')).toBe('Session: Current session. Choose another session');
    expect(el.textContent).toContain('Current session');
    fireEvent.click(el);
    expect(el.classList.contains('after:bg-ui-state-hover')).toBe(true);
    expect(document.getElementById('adk-header-session-new')!.textContent).toContain(ADK_PLAYGROUND_NEW_SESSION);
  });

  // The value needs no semi-bold treatment. The value is Body S, and the glyphs lose
  // the 540 that matched the semi-bold: they weigh what a bare 16px <Icon> weighs.
  it('sets its value in Body S, not semi-bold, with its glyphs at the Icon ramp', () => {
    render(
      <ThemeProvider>
        <SessionPicker label={title} sessions={[]} currentId="" onPick={vi.fn()} />
        <HeaderLabel id="adk-header-label" icon={ADK_SESSION_GLYPH} label={title} />
        <div id="bare-glyphs">
          <Icon size={16}>{ADK_SESSION_GLYPH}</Icon>
          <Icon size={16}>arrow_drop_down</Icon>
        </div>
      </ThemeProvider>,
    );
    const weightOf = (el: Element) => (el as HTMLElement).style.fontVariationSettings;
    const [bareGlyph, bareCaret] = [...document.getElementById('bare-glyphs')!.children];
    for (const id of ['adk-header-session', 'adk-header-label']) {
      const { glyph, label, caret } = parts(id);
      expect(label.classList.contains('body-small')).toBe(true);
      expect(label.classList.contains('body-small-emphasized')).toBe(false);
      expect(weightOf(glyph)).toBe(weightOf(bareGlyph));
      if (caret) expect(weightOf(caret)).toBe(weightOf(bareCaret));
    }
  });

  it('caps pill width and truncates long session titles on both SessionPicker and HeaderLabel', () => {
    const longTitle = 'Bug against v0-legacy: custom_metrics in our old eval config are ignored when running evals across every dataset';
    render(
      <ThemeProvider>
        <SessionPicker label={longTitle} sessions={[]} currentId="" onPick={vi.fn()} />
        <HeaderLabel id="adk-header-label" icon={ADK_SESSION_GLYPH} label={longTitle} />
      </ThemeProvider>,
    );
    for (const id of ['adk-header-session', 'adk-header-label']) {
      const { el, label } = parts(id);
      expect(el.className).toContain('max-w-[260px]');
      expect(label.className).toContain('truncate');
    }
  });
});
