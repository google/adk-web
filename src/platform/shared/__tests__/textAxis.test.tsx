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

// Guards the page text axis, which lines content up with the rounded cards on both sides. Everything outside a card
// starts 4px in from the content edge and ends 4px in: the page title, the header's end controls, the
// section titles and their lines' end, and a free-standing block such as the get-started block's line.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render as rtlRender } from '@testing-library/react';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { EmptyState, PageFrame, Section } from '../PageFrame.tsx';
import {
  ACC_SECTION_TITLE,
  ACC_SECTION_TITLE_FLUSH,
  ACC_TEXT_INSET,
  ACC_TEXT_INSET_END,
  ACC_TEXT_INSET_START,
} from '../../../ui/shared/calm/calm.ts';
import { ADK_NAV_DATASETS, ADK_NAV_SESSIONS, ADK_PAGE_RETRY, ADK_SESSIONS_V2_EMPTY_BODY, ADK_SESSIONS_V2_EMPTY_COMMAND, ADK_SESSIONS_V2_EMPTY_TITLE } from '../../../copy.ts';

const render = (ui: React.ReactElement) => rtlRender(<ThemeProvider>{ui}</ThemeProvider>);
const classes = (el: Element | null | undefined) => (el?.getAttribute('class') ?? '').split(/\s+/);

afterEach(cleanup);

describe('the page text axis (F5)', () => {
  it('is UI kit xs (4px) at both ends: an even ramp step, the title on it, the flush title with none', () => {
    expect(ACC_TEXT_INSET).toBe('px-1');
    expect(ACC_TEXT_INSET_START).toBe('ps-1');
    expect(ACC_TEXT_INSET_END).toBe('pe-1');
    expect(ACC_SECTION_TITLE.split(' ')).toContain(ACC_TEXT_INSET_START);
    expect(ACC_SECTION_TITLE_FLUSH).not.toMatch(/\b(px|ps|pe)-/);
  });

  it('the page header carries it: the title and the end controls share one inset block, a sub-view adding no back link', () => {
    render(
      <PageFrame id="page" title={ADK_NAV_SESSIONS} back={{ onClick: () => {} }} primary={<button id="p">{ADK_PAGE_RETRY}</button>}>
        <p>body</p>
      </PageFrame>,
    );
    const hero = document.querySelector('#page h1')!.closest(`.${ACC_TEXT_INSET}`)!;
    expect(hero).toBeTruthy();
    expect(hero.contains(document.getElementById('p'))).toBe(true);
    // The top bar's trail is the one way up: no back link above the title.
    expect(document.getElementById('page-back')).toBeNull();
    expect(hero.textContent).not.toContain('chevron_left');
  });

  it('a page section’s title starts on it and its line ends on it', () => {
    render(
      <Section id="sec" title={ADK_NAV_SESSIONS} caption={ADK_NAV_DATASETS}>
        <p>body</p>
      </Section>,
    );
    const title = document.getElementById('sec-title')!;
    expect(classes(title)).toContain(ACC_TEXT_INSET_START);
    expect(classes(title.parentElement)).toContain(ACC_TEXT_INSET_END);
  });

  it('a free-standing empty state centers directly on the page ground with no card wrapper', () => {
    render(
      <EmptyState
        id="gs"
        scene="traces"
        scope="page"
        title={ADK_SESSIONS_V2_EMPTY_TITLE}
        body={ADK_SESSIONS_V2_EMPTY_BODY}
        command={ADK_SESSIONS_V2_EMPTY_COMMAND}
        nested
      />,
    );
    expect(classes(document.getElementById('gs'))).toContain('text-center');
    expect(document.getElementById('gs-command')).toBeTruthy();
  });
});
