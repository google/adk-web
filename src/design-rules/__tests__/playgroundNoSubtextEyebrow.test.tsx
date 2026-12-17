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

// Guards `[no subtext eyebrow]` (`rules/no-subtext-eyebrow.md`):
// 1. Playground empty-session splash (`PlaygroundSplash`) shows the scene and a concise, human, actionable heading
//    alone, with no subtext paragraph under the heading.
// 2. Playground starter prompts (`PlaygroundComposer` + `StarterPrompts`) render with no eyebrow/subtitle label above
//    the list.
import React from 'react';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../routes.ts';
import { PlatformQueryProvider } from '../../platform/query/index.ts';
import { createFakeFleetHubClient } from '../../hub/testing/createFakeHubClient.ts';
import { ADK_PLAYGROUND_SPLASH_TITLE } from '../../copy.ts';
import { PlaygroundSplash } from '../../features/playground/PlaygroundSplash.tsx';
import { PlaygroundView } from '../../features/playground/PlaygroundView.tsx';
import { SRC, readSource } from '../../../test/sourceIndex.ts';

const NOW = Date.parse('2026-11-18T16:00:00Z');
const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');

afterEach(cleanup);

describe('[no subtext eyebrow] Playground splash carries no subtext and starter prompts carry no eyebrow', () => {
  it('renders PlaygroundSplash with a concise heading and no subtext paragraph', () => {
    render(
      <ThemeProvider>
        <PlaygroundSplash />
      </ThemeProvider>,
    );

    const splash = document.getElementById('adk-playground-splash');
    expect(splash).not.toBeNull();

    const heading = splash!.querySelector('h2');
    expect(heading?.textContent).toBe(ADK_PLAYGROUND_SPLASH_TITLE);
    expect(ADK_PLAYGROUND_SPLASH_TITLE).not.toBe('Try your agent');
    expect(ADK_PLAYGROUND_SPLASH_TITLE).not.toBe('Start a chat');
    expect(ADK_PLAYGROUND_SPLASH_TITLE.length).toBeLessThanOrEqual(32);
    expect(ADK_PLAYGROUND_SPLASH_TITLE.endsWith('.')).toBe(false);

    // No subtext <p> inside the splash.
    expect(splash!.querySelectorAll('p')).toHaveLength(0);
  });

  it('renders PlaygroundView starter prompts with no eyebrow label above the list', async () => {
    const client = createFakeFleetHubClient({ scenario: 'enterprise', now: NOW });
    render(
      <MemoryRouter initialEntries={['/agents/billing_assistant/playground']}>
        <ThemeProvider>
          <PlatformQueryProvider
            client={client}
            queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
          >
            <Routes>
              <Route path={`/agents/:app${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}`} element={<PlaygroundView />} />
            </Routes>
          </PlatformQueryProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(document.querySelectorAll('button[id^="adk-starter-"]').length).toBeGreaterThan(0));
    expect(document.getElementById('adk-starter-label')).toBeNull();

    const starterButton = document.getElementById('adk-starter-0');
    const list = starterButton?.closest('ul');
    expect(list).not.toBeNull();
    // No eyebrow paragraph or heading preceding the starter list inside its wrapper.
    expect(list!.parentElement!.querySelectorAll('p, h1, h2, h3, h4, h5, h6')).toHaveLength(0);

    // Splash sits on the same screen with no subtext.
    const splash = document.getElementById('adk-playground-splash');
    expect(splash).not.toBeNull();
    expect(splash!.querySelectorAll('p')).toHaveLength(0);
  });

  it('keeps PlaygroundSplash, PlaygroundComposer, and StarterPrompts free of subtext and eyebrow markup', () => {
    const splashSrc = stripComments(readSource(path.join(SRC, 'features/playground/PlaygroundSplash.tsx')));
    expect(splashSrc).not.toMatch(/<p\b/);
    expect(splashSrc).not.toMatch(/ADK_PLAYGROUND_SPLASH_BODY/);

    const composerSrc = stripComments(readSource(path.join(SRC, 'features/playground/PlaygroundComposer.tsx')));
    expect(composerSrc).not.toMatch(/adk-starter-label|startersLabel/);

    const startersSrc = stripComments(readSource(path.join(SRC, 'ui/shared/StarterPrompts.tsx')));
    expect(startersSrc).not.toMatch(/<p\b|<h[1-6]\b/);
  });
});
