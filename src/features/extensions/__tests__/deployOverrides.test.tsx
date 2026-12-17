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

// Deploy customization through `commands.override.deploy` + `inputs` (Phase 6a.4): agents-cli's precedence (one
// override per command; project scope beats user scope; first installed wins at one scope), and the Deploy dialog's
// copy-only extension panel with "Provided by", flag guidance, and a copyable CLI snippet.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import type { ExtensionSpec } from '../../../platform/extensions/spec.ts';
import {
  ExtensionHostProvider,
  createExtensionHost,
  type ExtensionHost,
} from '../../../platform/extensions/index.ts';
import { DeployExtensionHooks, buildExtensionDeployPreFlightLog } from '../../../platform/extensions/DeployExtensionHooks.tsx';
import {
  deployCliPreview,
  deployInputFields,
  deployOverrideFor,
  overrideInvocation,
  resolveCommandOverride,
} from '../../../platform/extensions/deployOverrides.ts';

function makeSpec(
  id: string,
  displayName: string,
  scope: 'user' | 'project',
  options: {
    project?: string;
    installed?: boolean;
    deploy?: ExtensionSpec['overrides']['deploy'];
  } = {},
): ExtensionSpec {
  const installed = options.installed ?? true;
  return {
    id,
    name: id,
    displayName,
    version: '1.0.0',
    tier: 'enterprise',
    manifest: {
      schema: 'agents-cli-extension/v1alpha1',
      name: id,
      ...(options.deploy ? { commands: { override: { deploy: options.deploy } } } : {}),
    },
    packageSource: `pypi:${id}`,
    description: `${displayName} extension`,
    icon: 'extension',
    installed,
    enabled: installed,
    renderMode: 'a2ui',
    scope,
    extensionRoot: scope === 'project' ? `./extensions/${id}` : `~/.config/agents-cli/extensions/${id}`,
    tabKind: 'bundle',
    readCommands: [],
    writeCommands: [],
    commands: {},
    tabs: [],
    cliCommands: options.deploy ? ['agents-cli deploy'] : [],
    overrides: options.deploy ? { deploy: options.deploy } : {},
    installs: installed
      ? [{ name: id, source: `pypi:${id}`, ref: '1.0.0', sha: '0'.repeat(40), scope, ...(options.project ? { project: options.project } : {}) }]
      : [],
    manifestYaml: '',
  };
}

const EXAMPLE_GATE = makeSpec('example-gate', 'Example Change Gate', 'project', {
  project: 'billing_assistant',
  deploy: {
    run: ['uv', 'run', '--project', './', 'example-gate', 'deploy'],
    description: 'Attach change approval metadata.',
    inputs: {
      attach_gate: { type: 'boolean', title: 'Attach change gate', default: true },
      gate_schedule: { type: 'string', title: 'Audit schedule', default: '0 */6 * * *' },
    },
  },
});

const PARTNER_RUNTIME = makeSpec('partner-runtime', 'Partner Runtime', 'user', {
  deploy: {
    run: ['uv', 'run', '--no-project', 'python', 'scripts/runtime.py', 'deploy'],
    description: 'Deploy onto a partner sandbox pool.',
    inputs: {
      runtime: {
        type: 'select',
        title: 'Sandbox runtime',
        default: 'microvm',
        options: [
          { value: 'microvm', label: 'MicroVM' },
          { value: 'container', label: 'Container' },
        ],
      },
      session_budget: { type: 'string', title: 'Session budget cap', default: '5.00' },
    },
  },
});

const PLAIN_EXT = makeSpec('plain-ext', 'Plain Ext', 'user');

const ext = (id: string, scope: 'user' | 'project', overrides: string[] = ['deploy']): ExtensionSpec =>
  makeSpec(id, id.toUpperCase(), scope, {
    deploy: overrides.includes('deploy') ? { run: [id, 'deploy'] } : undefined,
  });

function renderHooks(app?: string, host?: ExtensionHost) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
  return render(
    <ThemeProvider>
      <QueryClientProvider client={client}>
        <ExtensionHostProvider host={host}>
          <MemoryRouter>
            <DeployExtensionHooks app={app} />
          </MemoryRouter>
        </ExtensionHostProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("agents-cli's override precedence (extension/_loader.py load_extension_set)", () => {
  it('runs the first user-scope override and ignores a later one at the same scope', () => {
    const r = resolveCommandOverride('deploy', [ext('a', 'user'), ext('b', 'user')]);
    expect(r.winner?.extension.id).toBe('a');
    expect(r.shadowed.map((s) => [s.extension.id, s.winner.id, s.why])).toEqual([['b', 'a', 'order']]);
  });

  it('lets a project-scope override replace a user-scope one, wherever it sits in install order', () => {
    const r = resolveCommandOverride('deploy', [ext('p', 'project'), ext('a', 'user'), ext('b', 'user')]);
    expect(r.winner?.extension.id).toBe('p');
    expect(r.shadowed.map((s) => [s.extension.id, s.winner.id, s.why])).toEqual([
      ['b', 'a', 'order'],
      ['a', 'p', 'scope'],
    ]);
  });

  it('keeps the first of two project-scope overrides', () => {
    const r = resolveCommandOverride('deploy', [ext('a', 'user'), ext('p', 'project'), ext('q', 'project')]);
    expect(r.winner?.extension.id).toBe('p');
    expect(r.shadowed.map((s) => [s.extension.id, s.why])).toEqual([
      ['a', 'scope'],
      ['q', 'order'],
    ]);
  });

  it('leaves the built-in to run when nothing overrides the command', () => {
    expect(resolveCommandOverride('deploy', [ext('a', 'user', ['eval.run'])])).toEqual({ command: 'deploy', shadowed: [] });
  });
});

describe('extension deploy overrides from manifests', () => {
  it('reads overrides from manifests (commands.override)', () => {
    expect(Object.keys(EXAMPLE_GATE.overrides)).toEqual(['deploy']);
    expect(Object.keys(PARTNER_RUNTIME.overrides)).toEqual(['deploy']);
    expect(PLAIN_EXT.overrides).toEqual({});
    expect(deployInputFields(EXAMPLE_GATE.overrides.deploy).map((f) => f.flag)).toEqual(['--attach-gate', '--gate-schedule']);
  });

  it('gives each agent the override of the installed extension that applies to it', () => {
    const extensions = [EXAMPLE_GATE, PARTNER_RUNTIME];
    expect(deployOverrideFor(extensions, 'billing_assistant').winner?.extension.id).toBe('example-gate');
    expect(deployOverrideFor(extensions, 'other_agent').winner?.extension.id).toBe('partner-runtime');
    expect(deployOverrideFor([EXAMPLE_GATE], 'other_agent').winner).toBeUndefined();
  });

  it('runs a project-scope override over a user-scope one, and says the user-scope one is ignored', () => {
    const host = createExtensionHost({
      initialExtensions: [
        PARTNER_RUNTIME,
        { ...EXAMPLE_GATE, installed: false, enabled: false, installs: [] },
      ],
    });
    host.installExtension('example-gate', 'gear_advisor');
    const r = deployOverrideFor(host.getState().extensions, 'gear_advisor');
    expect(r.winner?.extension.id).toBe('example-gate');
    expect(r.shadowed.map((s) => `${s.extension.id} (${s.why})`)).toEqual(['partner-runtime (scope)']);
  });

  it('builds the command from the override and the inputs, booleans as bare flags', () => {
    const gate = EXAMPLE_GATE.overrides.deploy!;
    expect(deployCliPreview(gate)).toBe('agents-cli deploy --attach-gate --gate-schedule="0 */6 * * *"');
    expect(deployCliPreview(gate, { attach_gate: false, gate_schedule: '0 7 * * *' })).toBe('agents-cli deploy --gate-schedule="0 7 * * *"');
    expect(overrideInvocation(PARTNER_RUNTIME.overrides.deploy!)).toBe(
      'uv run --no-project python scripts/runtime.py deploy --runtime=microvm --session-budget=5.00',
    );
  });
});

describe('the Deploy dialog renders extension deploy flags as copy-only guidance (#1983)', () => {
  it('lists deploy override flags as read-only guidance with a copyable command and copy-only note', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const host = createExtensionHost({ initialExtensions: [EXAMPLE_GATE] });
    renderHooks('billing_assistant', host);
    const panel = document.getElementById('adk-deploy-ext')!;
    expect(screen.getByText('Provided by Example Change Gate')).toBeTruthy();
    expect(document.getElementById('adk-deploy-ext-note')?.textContent).toMatch(/Deploy button does not send extension flags/i);
    expect(screen.getByText('Attach change gate (--attach-gate)')).toBeTruthy();
    expect(screen.getByText('Audit schedule (--gate-schedule)')).toBeTruthy();
    expect(within(panel).queryByRole('switch')).toBeNull();
    expect(within(panel).queryByRole('combobox')).toBeNull();
    expect(within(panel).queryByRole('textbox')).toBeNull();
    expect(document.querySelector('#adk-deploy-ext-command pre')?.textContent).toBe(
      'agents-cli deploy --attach-gate --gate-schedule="0 */6 * * *"',
    );
    const cmdBox = document.getElementById('adk-deploy-ext-command')!;
    await act(async () => {
      fireEvent.click(within(cmdBox).getByRole('button', { name: 'Copy code' }));
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenCalledWith('agents-cli deploy --attach-gate --gate-schedule="0 */6 * * *"');
    expect(within(cmdBox).getByText('Copied')).toBeTruthy();
  });

  it('lists user-scope runtime flags without form inputs', () => {
    const host = createExtensionHost({ initialExtensions: [PARTNER_RUNTIME] });
    renderHooks('pr_reviewer', host);
    const panel = document.getElementById('adk-deploy-ext')!;
    expect(screen.getByText('Provided by Partner Runtime')).toBeTruthy();
    expect(screen.getByText('Sandbox runtime (--runtime)')).toBeTruthy();
    expect(screen.getByText('Session budget cap (--session-budget)')).toBeTruthy();
    expect(within(panel).queryByRole('combobox')).toBeNull();
    expect(within(panel).queryByRole('textbox')).toBeNull();
    expect(document.querySelector('#adk-deploy-ext-command pre')?.textContent).toBe(
      'agents-cli deploy --runtime=microvm --session-budget=5.00',
    );
  });

  it('shows the winning override and lists the ignored ones when several apply', () => {
    const userSecond = makeSpec('user-second', 'User Second', 'user', {
      deploy: { run: ['user-second', 'deploy'], inputs: { flag: { type: 'string', title: 'Flag', default: 'x' } } },
    });
    const host = createExtensionHost({
      initialExtensions: [
        PARTNER_RUNTIME,
        userSecond,
        { ...EXAMPLE_GATE, installed: false, enabled: false, installs: [] },
      ],
    });
    host.installExtension('example-gate', 'gear_advisor');
    renderHooks('gear_advisor', host);
    expect(screen.getByText('Provided by Example Change Gate')).toBeTruthy();
    expect(screen.getByText('Attach change gate (--attach-gate)')).toBeTruthy();
    expect(document.getElementById('adk-deploy-ext-shadowed-partner-runtime')?.textContent).toContain('project scope wins over user scope');
    expect(document.getElementById('adk-deploy-ext-shadowed-user-second')?.textContent).toContain('Partner Runtime was installed first at the same scope');
  });

  it('draws nothing when no override applies', () => {
    const host = createExtensionHost({ initialExtensions: [EXAMPLE_GATE] });
    const { container } = renderHooks('gear_advisor', host);
    expect(container.textContent).toBe('');
  });

  it('starts the deploy log with the override agents-cli runs and the ones it ignores', () => {
    expect(buildExtensionDeployPreFlightLog('gear_advisor', {}, [EXAMPLE_GATE])).toBe('');
    expect(buildExtensionDeployPreFlightLog('billing_assistant', { attach_gate: true, gate_schedule: '0 * * * *' }, [EXAMPLE_GATE])).toBe(
      '[ext:example-gate] agents-cli deploy runs the example-gate override: uv run --project ./ example-gate deploy --attach-gate --gate-schedule="0 * * * *"\n',
    );
    const host = createExtensionHost({
      initialExtensions: [PARTNER_RUNTIME, { ...EXAMPLE_GATE, installed: false, enabled: false, installs: [] }],
    });
    host.installExtension('example-gate', 'gear_advisor');
    const log = buildExtensionDeployPreFlightLog('gear_advisor', {}, host.getState().extensions);
    expect(log).toContain('[ext:example-gate] agents-cli deploy runs the example-gate override:');
    expect(log).toContain('[ext:partner-runtime] Deploy override ignored:');
  });
});
