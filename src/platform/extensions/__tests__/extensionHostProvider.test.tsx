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

import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import {
  ACC_EXTENSIONS_STATE_KEY,
  ExtensionHostProvider,
  createExtensionHost,
  createTestExtensionHostWrapper,
  defaultExtensionSpecs,
  useExtensionActions,
  useExtensionHostState,
  useExtensions,
} from '../index.ts';
import type { ExtensionSpec } from '../spec.ts';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const OFFERED_ID = 'example-offered';
const INSTALLED_ID = 'example-installed';

const SYNTHETIC_SPECS: readonly ExtensionSpec[] = [
  {
    id: OFFERED_ID,
    name: OFFERED_ID,
    displayName: 'Example Offered',
    version: '1.0.0',
    tier: 'partner',
    manifest: { schema: 'agents-cli-extension/v1alpha1', name: OFFERED_ID },
    packageSource: 'pypi:acc-ext-example-offered==1.0.0',
    description: 'Offered example extension',
    icon: 'extension',
    installed: false,
    enabled: false,
    renderMode: 'a2ui',
    scope: 'user',
    extensionRoot: `~/.config/agents-cli/extensions/${OFFERED_ID}`,
    tabKind: 'bundle',
    readCommands: [],
    writeCommands: [],
    commands: {},
    tabs: [],
    cliCommands: [],
    overrides: {},
    installs: [],
    manifestYaml: '',
  },
  {
    id: INSTALLED_ID,
    name: INSTALLED_ID,
    displayName: 'Example Installed',
    version: '1.0.0',
    tier: '1p',
    manifest: { schema: 'agents-cli-extension/v1alpha1', name: INSTALLED_ID },
    packageSource: `https://github.com/google/${INSTALLED_ID}`,
    description: 'Installed example extension',
    icon: 'extension',
    installed: true,
    enabled: true,
    renderMode: 'a2ui',
    scope: 'user',
    extensionRoot: `~/.config/agents-cli/extensions/${INSTALLED_ID}`,
    tabKind: 'bundle',
    readCommands: [],
    writeCommands: [],
    commands: {},
    tabs: [],
    cliCommands: [],
    overrides: {},
    installs: [{ name: INSTALLED_ID, source: `https://github.com/google/${INSTALLED_ID}`, ref: 'v1.0.0', sha: '0'.repeat(40), scope: 'user' }],
    manifestYaml: '',
  },
];

const ExtensionProbe: React.FC<{ testId: string }> = ({ testId }) => {
  const { extensions, hostMode } = useExtensionHostState();
  const offered = extensions.find((e) => e.id === OFFERED_ID);
  const installed = extensions.find((e) => e.id === INSTALLED_ID);
  return (
    <output data-testid={testId}>
      {`${hostMode}|offered=${String(offered?.installed)}|installedEnabled=${String(installed?.enabled)}`}
    </output>
  );
};

describe('ExtensionHostProvider', () => {
  it('isolates concurrently mounted provider trees with zero shared state or localStorage leakage', () => {
    const hostA = createExtensionHost({ initialExtensions: SYNTHETIC_SPECS });
    const hostB = createExtensionHost({ initialExtensions: SYNTHETIC_SPECS });

    render(
      <div>
        <ExtensionHostProvider host={hostA}>
          <ExtensionProbe testId="host-a" />
        </ExtensionHostProvider>
        <ExtensionHostProvider host={hostB}>
          <ExtensionProbe testId="host-b" />
        </ExtensionHostProvider>
      </div>,
    );

    expect(screen.getByTestId('host-a').textContent).toBe('local|offered=false|installedEnabled=true');
    expect(screen.getByTestId('host-b').textContent).toBe('local|offered=false|installedEnabled=true');

    act(() => {
      hostA.installExtension(OFFERED_ID);
      hostA.setHostMode('remote');
      hostB.toggleExtension(INSTALLED_ID, false);
    });

    expect(screen.getByTestId('host-a').textContent).toBe('remote|offered=true|installedEnabled=true');
    expect(screen.getByTestId('host-b').textContent).toBe('local|offered=false|installedEnabled=false');
    expect(window.localStorage.getItem(ACC_EXTENSIONS_STATE_KEY)).toBeNull();
  });

  it('starts every sequentially mounted provider fresh without any reset helper', () => {
    const first = renderHook(
      () => ({ extensions: useExtensions(), actions: useExtensionActions() }),
      { wrapper: createTestExtensionHostWrapper({ initialExtensions: SYNTHETIC_SPECS }) },
    );

    expect(first.result.current.extensions.find((e) => e.id === OFFERED_ID)?.installed).toBe(false);
    act(() => {
      first.result.current.actions.installExtension(OFFERED_ID);
    });
    expect(first.result.current.extensions.find((e) => e.id === OFFERED_ID)?.installed).toBe(true);
    first.unmount();

    const second = renderHook(
      () => useExtensions(),
      { wrapper: createTestExtensionHostWrapper({ initialExtensions: SYNTHETIC_SPECS }) },
    );
    expect(second.result.current.find((e) => e.id === OFFERED_ID)?.installed).toBe(false);
  });

  it('falls back to the frozen read-only baseline outside a provider and rejects mutations', () => {
    const { result } = renderHook(() => ({
      state: useExtensionHostState(),
      actions: useExtensionActions(),
    }));

    expect(result.current.state.extensions.length).toBe(defaultExtensionSpecs().length);
    expect(result.current.state.hostMode).toBe('local');
    const baselineId = defaultExtensionSpecs()[0]?.id ?? OFFERED_ID;
    expect(() => result.current.actions.installExtension(baselineId)).toThrow(/ExtensionHostProvider/);
    expect(() => result.current.actions.toggleExtension(baselineId, false)).toThrow(/ExtensionHostProvider/);
  });

  it('persists overrides to localStorage only when storageKey is explicitly configured', () => {
    const persisted = createExtensionHost({ initialExtensions: SYNTHETIC_SPECS, storageKey: ACC_EXTENSIONS_STATE_KEY });
    persisted.installExtension(OFFERED_ID);
    expect(window.localStorage.getItem(ACC_EXTENSIONS_STATE_KEY)).toBeTruthy();

    const reloaded = createExtensionHost({ initialExtensions: SYNTHETIC_SPECS, storageKey: ACC_EXTENSIONS_STATE_KEY });
    expect(reloaded.getState().extensions.find((e) => e.id === OFFERED_ID)?.installed).toBe(true);

    const ephemeral = createExtensionHost({ initialExtensions: SYNTHETIC_SPECS });
    expect(ephemeral.getState().extensions.find((e) => e.id === OFFERED_ID)?.installed).toBe(false);
  });
});
