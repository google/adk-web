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

// Which extension a row came from, and whether ACC has it off, read from data only: the row's `extension` (else its
// `target`) and each manifest's name and `acc.serves.targets`. Core names no extension.
import { describe, expect, it } from 'vitest';
import type { AgentRow } from '../../../hub/index.ts';
import type { ExtensionManifest } from '../../../platform/extensions/manifest.ts';
import { enabledExtensionTargets, isRowExtensionOff, servedTargetsOf, type ExtensionSpec } from '../../../platform/extensions/spec.ts';

type Spec = Pick<ExtensionSpec, 'id' | 'name' | 'displayName' | 'installed' | 'enabled' | 'manifest'>;

const spec = (name: string, over: Partial<Spec> = {}, targets?: string[]): Spec => ({
  id: name,
  name,
  displayName: over.displayName ?? name,
  installed: true,
  enabled: true,
  manifest: { schema: 'agents-cli-extension/v1alpha1', name, acc: targets ? { serves: { targets } } : {} } as ExtensionManifest,
  ...over,
});

const row = (r: Partial<AgentRow>): Pick<AgentRow, 'target' | 'extension'> => ({ target: 'acme-fleets', ...r });

describe('extension ownership', () => {
  it("serves an extension's own name and its acc.serves.targets, never a core target", () => {
    expect(servedTargetsOf(spec('acme', {}, ['acme-fleets']))).toEqual(['acme', 'acme-fleets']);
    expect(servedTargetsOf(spec('acme'))).toEqual(['acme']);
    expect(servedTargetsOf(spec('acme', {}, ['cloud_run', 'gke', 'local', 'other', 'agent_runtime']))).toEqual(['acme']);
  });

  it.each([
    ['by the row extension', row({ extension: 'acme' }), [spec('acme', { enabled: false })], true],
    ['by a served target', row({}), [spec('acme', { enabled: false }, ['acme-fleets'])], true],
    ['when one owner is on', row({}), [spec('acme', { enabled: false }, ['acme-fleets']), spec('acme-2', {}, ['acme-fleets'])], false],
    ['when it is installed and enabled', row({ extension: 'acme' }), [spec('acme')], false],
    ['when ACC knows no extension for the row (a hub build: the hub decides)', row({}), [], false],
    ['for a core row', row({ target: 'cloud_run' }), [spec('acme', { enabled: false }, ['acme-fleets'])], false],
    ['for a core row an extension claims', row({ target: 'cloud_run' }), [spec('acme', { enabled: false }, ['cloud_run'])], false],
  ])('drops a row of an extension that is off: %s', (_name, r, specs, off) => {
    expect(isRowExtensionOff(specs, r)).toBe(off);
  });

  it('lists the targets of the extensions installed and enabled, labelled with their display name', () => {
    expect(
      enabledExtensionTargets([
        spec('acme', { displayName: 'Acme Fleets' }, ['acme-fleets']),
        spec('off', { enabled: false }, ['off-target']),
        spec('not-installed', { installed: false }, ['nope']),
        spec('no-targets'),
      ]),
    ).toEqual([{ target: 'acme-fleets', label: 'Acme Fleets' }]);
  });
});
