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
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, act } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import {
  HubError,
  type ExtensionBindingsDoc,
  type ExtensionSettingSpec,
  type ExtensionSettingWrite,
  type ExtensionSettingsDoc,
  type HubClient,
} from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import {
  ACC_EXT_SETTINGS_NUMBER_INVALID,
  ACC_EXT_SETTINGS_READ_ONLY_NOTE,
  ACC_EXT_SETTINGS_REMOTE_USER_NOTE,
  ACC_EXT_SETTINGS_SECRET_REF_HINT,
  ACC_EXT_SETTINGS_SECRET_REF_INVALID,
  ACC_EXT_SETTINGS_SOURCE_LABELS,
} from '../../../../copy.ts';
import { resetAccModeForTests, setAccHostOverride } from '../../../../platform/shared/mode.ts';
import { ExtensionSettingsSection } from '../ExtensionSettingsSection.tsx';
import {
  effectiveSettingValue,
  effectiveSourceOf,
  hasRemoteUserOverride,
  overlayRemoteUserSettings,
  parseNumberSetting,
  readRemoteUserSettings,
  resetScopeFor,
  resolveAppliesToMode,
  userSettingsStorageKey,
  validateSecretRef,
  writeRemoteUserSetting,
  writeScopeFor,
} from '../settingModel.ts';

import { PlatformQueryProvider } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
function wrap(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={qc}>
      <ThemeProvider>
        <MemoryRouter>{ui}</MemoryRouter>
      </ThemeProvider>
    </PlatformQueryProvider>,
  );
}

const makeSetting = (over: Partial<ExtensionSettingSpec>): ExtensionSettingSpec => ({
  id: 's',
  label: 'Setting',
  type: 'string',
  scope: 'project',
  ...over,
});

const installFakeHub = (overrides: Partial<HubClient> = {}) => {
  const base = createFakeHubClient();
  const client = createFakeHubClient({
    getSession: async (signal) => {
      const session = await base.getSession(signal);
      return {
        ...session,
        host: 'local',
        signed_in: true,
        capabilities: { cloud_writes: true, extension_actions: ['test-ext'] },
      };
    },
    ...overrides,
  });
  testHubClient = client;
  return client;
};

describe('settingModel helpers', () => {
  it('validates secret_ref as Secret Manager paths or env placeholders and rejects literal tokens', () => {
    expect(validateSecretRef('projects/demo-proj/secrets/bot-token')).toBeNull();
    expect(validateSecretRef('projects/demo.1/secrets/bot_token/versions/latest')).toBeNull();
    expect(validateSecretRef('  ${SLACK_BOT_TOKEN}  ')).toBeNull();

    expect(validateSecretRef('')).toBe(ACC_EXT_SETTINGS_SECRET_REF_INVALID);
    expect(validateSecretRef('   ')).toBe(ACC_EXT_SETTINGS_SECRET_REF_INVALID);
    expect(validateSecretRef('xoxb-1234567890-abcdef')).toBe(ACC_EXT_SETTINGS_SECRET_REF_INVALID);
    expect(validateSecretRef('sk-ant-api03-secret')).toBe(ACC_EXT_SETTINGS_SECRET_REF_INVALID);
    expect(validateSecretRef('AIzaSyDummyKey123')).toBe(ACC_EXT_SETTINGS_SECRET_REF_INVALID);
    expect(validateSecretRef('plain-password')).toBe(ACC_EXT_SETTINGS_SECRET_REF_INVALID);
  });

  it('parses finite numbers cleanly and rejects empty or non-numeric input', () => {
    expect(parseNumberSetting('0')).toEqual({ ok: true, value: 0 });
    expect(parseNumberSetting(' 42.5 ')).toEqual({ ok: true, value: 42.5 });
    expect(parseNumberSetting('-3')).toEqual({ ok: true, value: -3 });

    expect(parseNumberSetting('')).toEqual({ ok: false, error: ACC_EXT_SETTINGS_NUMBER_INVALID });
    expect(parseNumberSetting('   ')).toEqual({ ok: false, error: ACC_EXT_SETTINGS_NUMBER_INVALID });
    expect(parseNumberSetting('abc')).toEqual({ ok: false, error: ACC_EXT_SETTINGS_NUMBER_INVALID });
    expect(parseNumberSetting('Infinity')).toEqual({ ok: false, error: ACC_EXT_SETTINGS_NUMBER_INVALID });
  });

  it('resolves effective value, effective source, and write/reset scopes', () => {
    expect(effectiveSettingValue(makeSetting({ type: 'bool', value: false, default: true }))).toBe(false);
    expect(effectiveSettingValue(makeSetting({ type: 'number', value: 0, default: 60 }))).toBe(0);
    expect(
      effectiveSettingValue(makeSetting({ type: 'string', value: null, default: 'fallback', effective_from: 'project' })),
    ).toBeNull();
    expect(effectiveSettingValue(makeSetting({ type: 'string', default: 'def' }))).toBe('def');

    expect(effectiveSourceOf(makeSetting({ effective_from: 'fleet', value: 'x', scope: 'project' }))).toBe('fleet');
    expect(effectiveSourceOf(makeSetting({ value: 'x', scope: 'user' }))).toBe('user');
    expect(effectiveSourceOf(makeSetting({ scope: 'user' }))).toBe('default');

    expect(writeScopeFor(makeSetting({ scope: 'agent' }), 'alpha')).toEqual({ scope: 'agent', agent: 'alpha' });
    expect(writeScopeFor(makeSetting({ scope: 'agent' }))).toEqual({ scope: 'project' });
    expect(resetScopeFor(makeSetting({ scope: 'project', effective_from: 'user' }))).toEqual({ scope: 'user' });
    expect(resetScopeFor(makeSetting({ scope: 'project', effective_from: 'agent' }), 'alpha')).toEqual({
      scope: 'agent',
      agent: 'alpha',
    });
  });

  it('resolves applies_to modes across owns, binds, overlays, all, and error fallbacks', () => {
    const ownedRows: ExtensionBindingsDoc = {
      schema: 'extension-bindings/v1',
      extension: 'substrate',
      applies_to: 'owns',
      bindings: [
        { agent: 'dev-a', summary: 'Awake on pool', target: 'substrate', fleet: 'team', status: 'awake' },
        { agent: 'dev-a', summary: 'Second', target: 'substrate' },
      ],
      notes: ['Pool active'],
    };
    expect(
      resolveAppliesToMode({
        bindingsDoc: ownedRows,
        bindingsError: false,
        hasBindingsHook: true,
        canLocalOverlayPicker: true,
        canExplicitOverlayPicker: true,
        ownedAgentsFromFleet: [],
      }),
    ).toMatchObject({ kind: 'owns', ownedCount: 2, ownedAgents: ['dev-a'], notes: ['Pool active'] });

    expect(
      resolveAppliesToMode({
        bindingsDoc: { schema: 'extension-bindings/v1', extension: 'substrate', applies_to: 'owns', bindings: [], notes: [] },
        bindingsError: false,
        hasBindingsHook: true,
        canLocalOverlayPicker: true,
        canExplicitOverlayPicker: true,
        ownedAgentsFromFleet: ['actor-1', 'actor-2'],
      }),
    ).toMatchObject({ kind: 'owns', ownedCount: 2, ownedAgents: ['actor-1', 'actor-2'] });

    expect(
      resolveAppliesToMode({
        bindingsDoc: { schema: 'extension-bindings/v1', extension: 'ch', applies_to: 'binds', bindings: [], notes: [] },
        bindingsError: false,
        hasBindingsHook: true,
        canLocalOverlayPicker: true,
        canExplicitOverlayPicker: true,
        ownedAgentsFromFleet: [],
      }),
    ).toMatchObject({ kind: 'binds', bindings: [] });

    expect(
      resolveAppliesToMode({
        bindingsDoc: { schema: 'extension-bindings/v1', extension: 'arize', applies_to: 'overlays', bindings: [], notes: [] },
        bindingsError: false,
        hasBindingsHook: false,
        canLocalOverlayPicker: false,
        canExplicitOverlayPicker: false,
        ownedAgentsFromFleet: [],
      }),
    ).toMatchObject({ kind: 'overlays-readonly' });

    expect(
      resolveAppliesToMode({
        bindingsDoc: { schema: 'extension-bindings/v1', extension: 'arize', applies_to: 'all', bindings: [], notes: [] },
        bindingsError: false,
        hasBindingsHook: false,
        canLocalOverlayPicker: true,
        canExplicitOverlayPicker: true,
        ownedAgentsFromFleet: [],
      }),
    ).toMatchObject({ kind: 'overlays-picker' });

    expect(
      resolveAppliesToMode({
        bindingsDoc: { schema: 'extension-bindings/v1', extension: 'global-ext', applies_to: 'all', bindings: [], notes: [] },
        bindingsError: false,
        hasBindingsHook: true,
        canLocalOverlayPicker: true,
        canExplicitOverlayPicker: true,
        ownedAgentsFromFleet: [],
      }),
    ).toMatchObject({ kind: 'all' });

    expect(
      resolveAppliesToMode({
        bindingsDoc: undefined,
        bindingsError: true,
        hasBindingsHook: false,
        canLocalOverlayPicker: true,
        canExplicitOverlayPicker: true,
        ownedAgentsFromFleet: [],
      }),
    ).toMatchObject({ kind: 'overlays-picker' });
  });
});

describe('ExtensionSettingsSection', () => {
  afterEach(() => {
    cleanup();
    testHubClient = undefined;
  });

  const makeFullDoc = (settings: ExtensionSettingSpec[], notes: string[] = []): ExtensionSettingsDoc => ({
    schema: 'extension-settings/v1',
    extension: 'test-ext',
    settings,
    notes,
  });

  const allTypedSpecs: ExtensionSettingSpec[] = [
    {
      id: 'log_level',
      label: 'Log level',
      type: 'enum',
      scope: 'project',
      default: 'info',
      value: 'warn',
      effective_from: 'project',
      options: [
        { value: 'info', label: 'Info' },
        { value: 'warn', label: 'Warn' },
        { value: 'debug', label: 'Debug' },
      ],
      description: 'Tracing verbosity',
    },
    {
      id: 'enabled',
      label: 'Enable traces',
      type: 'bool',
      scope: 'user',
      default: false,
      value: false,
      effective_from: 'default',
    },
    {
      id: 'idle_minutes',
      label: 'Idle timeout',
      type: 'number',
      scope: 'agent',
      unit: 'min',
      default: 60,
      value: 30,
      effective_from: 'agent',
    },
    {
      id: 'endpoint',
      label: 'Collector host',
      type: 'string',
      scope: 'fleet',
      default: 'localhost',
      value: 'collector.internal',
      effective_from: 'fleet',
    },
    {
      id: 'watched_agents',
      label: 'Watched agents',
      type: 'agents',
      scope: 'project',
      default: [],
      value: ['alpha'],
      effective_from: 'user',
    },
    {
      id: 'api_secret',
      label: 'API token ref',
      type: 'secret_ref',
      scope: 'project',
      default: '',
      value: '${OTEL_TOKEN}',
      effective_from: 'default',
    },
  ];

  it('fetches settings with agent query, renders all 6 typed controls + scope pills, validates secret_ref & number, and saves via putExtensionSetting', async () => {
    const writes: ExtensionSettingWrite[] = [];
    let currentSettings = allTypedSpecs;

    const getExtensionSettings = vi.fn(async () => makeFullDoc(currentSettings, ['Restart actors to pick up changes']));
    const putExtensionSetting = vi.fn(async (_ext: string, write: ExtensionSettingWrite) => {
      writes.push(write);
      currentSettings = currentSettings.map((spec) =>
        spec.id === write.key
          ? {
              ...spec,
              value: write.value === null ? spec.default : write.value,
              effective_from: write.value === null ? 'default' : write.scope,
            }
          : spec,
      );
      return makeFullDoc(currentSettings);
    });

    installFakeHub({ getExtensionSettings, putExtensionSetting });

    wrap(
      <ExtensionSettingsSection
        idPrefix="test-ext"
        extensionName="test-ext"
        open={true}
        agent="alpha"
        candidateAgents={['alpha', 'beta']}
        readOnly={false}
      />,
    );

    await waitFor(() => expect(document.getElementById('test-ext-settings')).toBeTruthy());
    expect(getExtensionSettings).toHaveBeenCalledWith('test-ext', { agent: 'alpha' });

    // Source scope pills and conditional Reset button
    expect(document.getElementById('test-ext-setting-log_level-source')?.textContent).toBe(
      ACC_EXT_SETTINGS_SOURCE_LABELS.project,
    );
    expect(document.getElementById('test-ext-setting-enabled-source')?.textContent).toBe(
      ACC_EXT_SETTINGS_SOURCE_LABELS.default,
    );
    expect(document.getElementById('test-ext-setting-idle_minutes-source')?.textContent).toBe(
      ACC_EXT_SETTINGS_SOURCE_LABELS.agent,
    );
    expect(document.getElementById('test-ext-setting-endpoint-source')?.textContent).toBe(
      ACC_EXT_SETTINGS_SOURCE_LABELS.fleet,
    );
    expect(document.getElementById('test-ext-setting-watched_agents-source')?.textContent).toBe(
      ACC_EXT_SETTINGS_SOURCE_LABELS.user,
    );
    expect(document.getElementById('test-ext-setting-enabled-reset')).toBeNull();
    expect(document.getElementById('test-ext-setting-log_level-reset')).toBeTruthy();

    // Unit badge on number field + secret_ref non-secret hint
    const numberRow = document.querySelector('[data-ext-setting="idle_minutes"]')!;
    expect(numberRow.querySelector('[data-setting-unit]')?.textContent).toBe('min');
    expect(screen.getByText(ACC_EXT_SETTINGS_SECRET_REF_HINT)).toBeTruthy();
    expect(screen.getByText('Restart actors to pick up changes')).toBeTruthy();

    // 1. bool toggle
    fireEvent.click(document.getElementById('test-ext-setting-enabled')!);
    await waitFor(() =>
      expect(writes).toContainEqual({ key: 'enabled', value: true, scope: 'user' }),
    );

    // 2. enum AccSelectField select
    fireEvent.click(document.getElementById('test-ext-setting-log_level')!);
    fireEvent.click(await screen.findByText('Debug'));
    await waitFor(() =>
      expect(writes).toContainEqual({ key: 'log_level', value: 'debug', scope: 'project' }),
    );

    // 3. number validation + save with agent scope
    const numInput = document.getElementById('test-ext-setting-idle_minutes') as HTMLInputElement;
    const numSave = document.getElementById('test-ext-setting-idle_minutes-save') as HTMLButtonElement;
    fireEvent.change(numInput, { target: { value: '' } });
    expect(screen.getByText(ACC_EXT_SETTINGS_NUMBER_INVALID)).toBeTruthy();
    expect(numSave.disabled).toBe(true);
    fireEvent.change(numInput, { target: { value: '90' } });
    expect(numSave.disabled).toBe(false);
    fireEvent.click(numSave);
    await waitFor(() =>
      expect(writes).toContainEqual({ key: 'idle_minutes', value: 90, scope: 'agent', agent: 'alpha' }),
    );

    // 4. string save via Enter
    const strInput = document.getElementById('test-ext-setting-endpoint') as HTMLInputElement;
    fireEvent.change(strInput, { target: { value: 'collector.prod' } });
    fireEvent.keyDown(strInput, { key: 'Enter' });
    await waitFor(() =>
      expect(writes).toContainEqual({ key: 'endpoint', value: 'collector.prod', scope: 'fleet' }),
    );

    // 5. agents multi-select toggle
    fireEvent.click(document.getElementById('test-ext-setting-watched_agents')!);
    const betaBox = await screen.findByRole('option', { name: 'beta' });
    fireEvent.click(betaBox);
    await waitFor(() =>
      expect(writes).toContainEqual({ key: 'watched_agents', value: ['alpha', 'beta'], scope: 'project' }),
    );

    // 6. secret_ref non-secret validation blocks raw token, allows Secret Manager path
    const secretInput = document.getElementById('test-ext-setting-api_secret') as HTMLInputElement;
    const secretSave = document.getElementById('test-ext-setting-api_secret-save') as HTMLButtonElement;
    fireEvent.change(secretInput, { target: { value: 'xoxb-secret-token' } });
    expect(screen.getByText(ACC_EXT_SETTINGS_SECRET_REF_INVALID)).toBeTruthy();
    expect(secretSave.disabled).toBe(true);
    fireEvent.change(secretInput, { target: { value: '  projects/demo/secrets/otel/versions/latest  ' } });
    expect(secretSave.disabled).toBe(false);
    fireEvent.click(secretSave);
    await waitFor(() =>
      expect(writes).toContainEqual({
        key: 'api_secret',
        value: 'projects/demo/secrets/otel/versions/latest',
        scope: 'project',
      }),
    );

    // 7. Reset sends value: null targeting effective_from scope
    fireEvent.click(document.getElementById('test-ext-setting-log_level-reset')!);
    await waitFor(() =>
      expect(writes).toContainEqual({ key: 'log_level', value: null, scope: 'project' }),
    );
  });

  it('disables writes and hides Save/Reset when readOnly is true', async () => {
    const putExtensionSetting = vi.fn();
    installFakeHub({
      getExtensionSettings: vi.fn(async () => makeFullDoc(allTypedSpecs)),
      putExtensionSetting,
    });

    wrap(
      <ExtensionSettingsSection
        idPrefix="test-ro"
        extensionName="test-ext"
        open={true}
        candidateAgents={['alpha']}
        readOnly={true}
      />,
    );

    await waitFor(() => expect(document.getElementById('test-ro-settings')).toBeTruthy());
    expect(document.getElementById('test-ro-settings-readonly')?.textContent).toBe(ACC_EXT_SETTINGS_READ_ONLY_NOTE);
    expect(document.getElementById('test-ro-setting-log_level-reset')).toBeNull();
    expect(document.getElementById('test-ro-setting-endpoint-save')).toBeNull();
    expect((document.getElementById('test-ro-setting-enabled') as HTMLButtonElement).disabled).toBe(true);
    expect((document.getElementById('test-ro-setting-endpoint') as HTMLInputElement).disabled).toBe(true);
    expect(putExtensionSetting).not.toHaveBeenCalled();
  });

  it('renders save error inline when putExtensionSetting rejects and hides section on 404', async () => {
    const putExtensionSetting = vi.fn().mockRejectedValue(new HubError('Permission denied', 403, 'forbidden'));
    installFakeHub({
      getExtensionSettings: vi.fn(async () =>
        makeFullDoc([makeSetting({ id: 'mode', label: 'Mode', type: 'bool', default: false })]),
      ),
      putExtensionSetting,
    });

    const { rerender } = wrap(
      <ExtensionSettingsSection
        idPrefix="test-err"
        extensionName="test-ext"
        open={true}
        candidateAgents={[]}
        readOnly={false}
      />,
    );

    await waitFor(() => expect(document.getElementById('test-err-setting-mode')).toBeTruthy());
    fireEvent.click(document.getElementById('test-err-setting-mode')!);
    await waitFor(() => {
      expect(document.getElementById('test-err-settings-error')?.textContent).toBe('Permission denied');
    });

    // When a subsequent extension returns 404 from settings hook, section stays hidden
    testHubClient = createFakeHubClient({
        getExtensionSettings: vi.fn().mockRejectedValue(new HubError('Not found', 404, 'not_found')),
      });
    rerender(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ThemeProvider>
          <MemoryRouter>
            <ExtensionSettingsSection
              idPrefix="test-err"
              extensionName="other-ext"
              open={true}
              candidateAgents={[]}
              readOnly={false}
            />
          </MemoryRouter>
        </ThemeProvider>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(document.getElementById('test-err-settings')).toBeNull());
  });

  it('persists only user-scoped settings in browser localStorage per email on host === remote while keeping project/fleet/agent read-only (#789)', async () => {
    window.localStorage.clear();
    resetAccModeForTests();
    setAccHostOverride('remote');

    expect(userSettingsStorageKey('Alice@Example.com', 'test-ext')).toBe(
      'acc.extensions.userSettings.alice@example.com.test-ext',
    );
    window.localStorage.setItem('acc.extensions.userSettings.corrupt.test-ext', '{bad json');
    expect(readRemoteUserSettings('corrupt', 'test-ext')).toEqual({});

    let activeEmail = 'alice@example.com';
    const putExtensionSetting = vi.fn();
    installFakeHub({
      getSession: async () => ({
        schema: 'hub-session/v1',
        host: 'remote',
        signed_in: true,
        credential_source: 'iap_user',
        email: activeEmail,
        catalog_projects: [],
        capabilities: { cloud_writes: false },
        notes: [],
      }),
      getExtensionSettings: vi.fn(async () => makeFullDoc(allTypedSpecs)),
      putExtensionSetting,
    });

    try {
      const first = wrap(
        <ExtensionSettingsSection
          idPrefix="test-rem"
          extensionName="test-ext"
          open={true}
          agent="alpha"
          candidateAgents={['alpha']}
          readOnly={false}
          remote={true}
        />,
      );

      await waitFor(() => expect(document.getElementById('test-rem-settings')).toBeTruthy());
      expect(document.getElementById('test-rem-settings-readonly')?.textContent).toBe(
        ACC_EXT_SETTINGS_REMOTE_USER_NOTE,
      );

      // Non-user scopes remain strictly read-only on remote.
      expect((document.getElementById('test-rem-setting-idle_minutes') as HTMLInputElement).disabled).toBe(true);
      expect((document.getElementById('test-rem-setting-endpoint') as HTMLInputElement).disabled).toBe(true);
      expect((document.getElementById('test-rem-setting-api_secret') as HTMLInputElement).disabled).toBe(true);
      expect(document.getElementById('test-rem-setting-endpoint-save')).toBeNull();
      expect(document.getElementById('test-rem-setting-idle_minutes-reset')).toBeNull();

      // User-scoped setting (`enabled`) is editable, saves in localStorage per email, and supports Reset.
      const userSwitch = document.getElementById('test-rem-setting-enabled') as HTMLButtonElement;
      expect(userSwitch.disabled).toBe(false);
      expect(userSwitch.getAttribute('aria-checked')).toBe('false');
      fireEvent.click(userSwitch);

      expect(putExtensionSetting).not.toHaveBeenCalled();
      expect(hasRemoteUserOverride('alice@example.com', 'test-ext', 'enabled')).toBe(true);
      expect(window.localStorage.getItem('acc.extensions.userSettings.alice@example.com.test-ext')).toBe(
        JSON.stringify({ enabled: true }),
      );
      await waitFor(() => {
        expect(userSwitch.getAttribute('aria-checked')).toBe('true');
        expect(document.getElementById('test-rem-setting-enabled-source')?.textContent).toBe(
          ACC_EXT_SETTINGS_SOURCE_LABELS.user,
        );
      });

      // Pure overlay helper ignores tampered non-user keys in storage.
      window.localStorage.setItem(
        'acc.extensions.userSettings.alice@example.com.test-ext',
        JSON.stringify({ enabled: true, endpoint: 'evil.internal' }),
      );
      const overlaid = overlayRemoteUserSettings(makeFullDoc(allTypedSpecs), 'alice@example.com');
      expect(overlaid.settings.find((s) => s.id === 'enabled')?.value).toBe(true);
      expect(overlaid.settings.find((s) => s.id === 'endpoint')?.value).toBe('collector.internal');

      // Different signed-in user does not see Alice's stored setting and saves under their own key.
      first.unmount();
      activeEmail = 'bob@example.com';
      const second = wrap(
        <ExtensionSettingsSection
          idPrefix="test-rem-bob"
          extensionName="test-ext"
          open={true}
          agent="alpha"
          candidateAgents={['alpha']}
          readOnly={false}
          remote={true}
        />,
      );
      await waitFor(() => expect(document.getElementById('test-rem-bob-setting-enabled')).toBeTruthy());
      const bobSwitch = document.getElementById('test-rem-bob-setting-enabled') as HTMLButtonElement;
      expect(bobSwitch.getAttribute('aria-checked')).toBe('false');
      act(() => writeRemoteUserSetting('bob@example.com', 'test-ext', 'enabled', true));
      await waitFor(() => expect(bobSwitch.getAttribute('aria-checked')).toBe('true'));
      expect(window.localStorage.getItem('acc.extensions.userSettings.bob@example.com.test-ext')).toBe(
        JSON.stringify({ enabled: true }),
      );

      // Clicking Reset removes Bob's override from localStorage cleanly without PUT.
      fireEvent.click(document.getElementById('test-rem-bob-setting-enabled-reset')!);
      await waitFor(() => expect(bobSwitch.getAttribute('aria-checked')).toBe('false'));
      expect(window.localStorage.getItem('acc.extensions.userSettings.bob@example.com.test-ext')).toBeNull();
      expect(putExtensionSetting).not.toHaveBeenCalled();
      second.unmount();
    } finally {
      window.localStorage.clear();
      resetAccModeForTests();
    }
  });
});
