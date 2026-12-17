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

// Public unit contract for `tracePlatformFor`: builds declarative trace slots strictly from a manifest's `acc.traces` block.
import { describe, expect, it } from 'vitest';
import type { ExtensionSpec } from '../../../platform/extensions/spec.ts';
import { tracePlatformFor } from '../../traces/traceSlots.ts';

function makeSpec(id: string, traces?: ExtensionSpec['manifest']['acc'] extends infer A ? A extends { traces?: infer T } ? T : never : never): ExtensionSpec {
  return {
    id,
    name: id,
    displayName: id,
    version: '1.0.0',
    tier: 'partner',
    manifest: {
      schema: 'agents-cli-extension/v1alpha1',
      name: id,
      acc: traces ? { traces } : undefined,
    },
    packageSource: `pypi:${id}`,
    description: `${id} extension`,
    icon: 'extension',
    installed: true,
    enabled: true,
    renderMode: 'a2ui',
    scope: 'user',
    extensionRoot: `~/.config/agents-cli/extensions/${id}`,
    tabKind: 'bundle',
    readCommands: [],
    writeCommands: [],
    commands: {},
    tabs: [],
    cliCommands: [],
    overrides: {},
    installs: [],
    manifestYaml: '',
  };
}

describe('tracePlatformFor', () => {
  it('returns null when an extension declares no acc.traces block', () => {
    expect(tracePlatformFor(makeSpec('plain-ext'))).toBeNull();
  });

  it('maps declarative columns, filters, actions, source, marks, facts, and patterns', () => {
    const ext = makeSpec('partner-ext', {
      source: { title: 'Partner traces', command: 'partner-runs' },
      run_facts: 'partner-run-facts',
      timeline_marks: 'partner-marks',
      patterns: 'partner-patterns',
      list_columns: [{ id: 'cluster', title: 'Cluster' }],
      list_filters: [{ id: 'in-cluster', title: '{count} clustered' }],
      actions: [{ id: 'open-run', title: 'Open in Partner', icon: 'open_in_new' }],
    });

    const contrib = tracePlatformFor(ext);
    expect(contrib).not.toBeNull();
    expect(contrib?.extensionId).toBe('partner-ext');
    expect(contrib?.traceSource).toBeDefined();
    expect(contrib?.runFacts).toBeTypeOf('function');
    expect(contrib?.timelineMarks).toBeTypeOf('function');
    expect(contrib?.patternProvider).toBeTypeOf('function');
    expect(contrib?.listColumns?.map((c) => c.id)).toEqual(['cluster']);
    expect(contrib?.listFilters?.map((f) => f.id)).toEqual(['in-cluster']);
    expect(contrib?.actions?.map((a) => a.id)).toEqual(['open-run']);
  });
});
