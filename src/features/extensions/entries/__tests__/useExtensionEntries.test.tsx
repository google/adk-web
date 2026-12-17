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

// The nav's extension entries are read at app boot, so the nav (or the phone sheet) finds them cached on first paint.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { createFakeHubClient } from '../../../../hub/testing/index.ts';
import { prefetchExtensionEntries, useExtensionEntries } from '../../../../platform/extensions/useExtensionEntries.ts';

import { PlatformQueryProvider, type HubClient } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
afterEach(() => {
  window.localStorage.clear();
  cleanup();
  testHubClient = undefined;
});

const Probe: React.FC = () => <output data-testid="n">{useExtensionEntries().length}</output>;

describe('prefetchExtensionEntries', () => {
  it('reads the session before any component mounts, and a later mount shows the entries with no second read', async () => {
    const fake = createFakeHubClient();
    const session = await fake.getSession();
    const getSession = vi.spyOn(fake, 'getSession').mockResolvedValue({
      ...session,
      extension_entries: [{ extension: 'substrate', label: 'Substrate', mode: 'builder', placement: { group: 'extensions' } }],
    });
    testHubClient = fake;
    const client = new QueryClient();

    prefetchExtensionEntries(client, fake);
    expect(getSession).toHaveBeenCalledTimes(1);
    await client.getQueryCache().find({ queryKey: ['adk', 'nav', 'extension-entries'] })?.promise;
    const cached = client.getQueryData<unknown[]>(['adk', 'nav', 'extension-entries']);
    expect(cached).toHaveLength(1);

    render(<PlatformQueryProvider client={testHubClient} queryClient={client}><Probe /></PlatformQueryProvider>);
    expect(screen.getByTestId('n').textContent).toBe('1');
    expect(getSession).toHaveBeenCalledTimes(1);
  });

  it('draws the last visit\'s entries on first paint, before the read answers', () => {
    const raw = [{ extension: 'substrate', label: 'Substrate', mode: 'builder', placement: { group: 'extensions' } }];
    window.localStorage.setItem('acc.nav.extensionEntries', JSON.stringify(raw));
    const fake = createFakeHubClient();
    vi.spyOn(fake, 'getSession').mockReturnValue(new Promise(() => {}));
    testHubClient = fake;

    render(<PlatformQueryProvider client={testHubClient} queryClient={new QueryClient()}><Probe /></PlatformQueryProvider>);

    expect(screen.getByTestId('n').textContent).toBe('1');
  });
});
