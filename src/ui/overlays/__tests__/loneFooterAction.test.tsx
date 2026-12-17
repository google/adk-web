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

// With no eval set read yet, New eval run's footer holds
// one action, and a lone action is tonal, not a text button in ink.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ExtensionHostProvider, createExtensionHost } from '../../../platform/extensions/index.ts';
import { NewEvalRunDialog } from '../../../features/evals/dialogs/NewEvalRunDialog.tsx';
import { dialogFooterFaults, footerButtons } from '../dialogFooter.ts';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('V4F-10: New eval run, before its eval sets are read', () => {
  it('shows one footer action, and it is tonal', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false, staleTime: Infinity } } });
    render(
      <QueryClientProvider client={client}>
        <ExtensionHostProvider host={createExtensionHost()}>
          <ThemeProvider>
            <MemoryRouter>
              <NewEvalRunDialog app="fixture_agent" open onClose={() => undefined} onStart={() => undefined} />
            </MemoryRouter>
          </ThemeProvider>
        </ExtensionHostProvider>
      </QueryClientProvider>,
    );
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 40)));
    const panel = document.querySelector('[role="dialog"]')!;
    expect(panel).not.toBeNull();
    expect(footerButtons(panel)).toHaveLength(1);
    expect(dialogFooterFaults(panel)).toEqual([]);
  });
});
