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

// A run opened from its outline shows no figure that needs the tool content a lens reads, until every step is in.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { analyze } from '../../atif/analyze.ts';
import { fillDocument, lightDocument, type TraceOutlineDoc } from '../../atif/outlineDoc.ts';
import { registerArchetype } from '../../../../archetypes/registry.ts';
import { lensScopes, resolveTraceContributions, type ResolvedTraceLens } from '../../registry.ts';
import { traceSlots } from '../traceRunModel.ts';

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as Record<string, unknown> & { steps: unknown[] };

const contentLens: ResolvedTraceLens = {
  id: 'fake-content-lens',
  moduleId: 'fake-content-lens',
  matches: () => true,
  palette: { work: 'blue' },
  needsContent: true,
  railSections: [{ id: 'content-metrics', title: 'Content metrics', rows: () => [{ label: 'Files', value: '3' }] }],
  segments: () => [{ key: 'work', label: 'Phase 1', token: 'blue', start: 0, end: 1 }],
};
const lenses = [contentLens];
const contributions = { lenses, platform: [] };
const slotsOf = (doc: unknown) => {
  const r = analyze(doc);
  if (r.ok === false) throw new Error(r.error);
  return traceSlots(r.model, contributions, lensScopes(r.model, lenses, 'bot'), undefined);
};

it('the registry keeps the needsContent flag on lenses it resolves', () => {
  const unregister = registerArchetype({
    id: 'fake-content-archetype',
    label: 'Fake Content Archetype',
    claims: (n) => n.kind === 'llm-agent' && 10,
    operate: {
      traces: {
        id: 'fake-content-lens',
        matches: () => true,
        palette: {},
        needsContent: true,
      },
    },
  });
  try {
    expect(resolveTraceContributions('llm_assistant').lenses.some((l) => l.needsContent)).toBe(true);
  } finally {
    unregister();
  }
  expect(resolveTraceContributions('llm_assistant').lenses.some((l) => l.needsContent)).toBe(false);
});

describe('a partial run from its outline', () => {
  const whole = read('../../atif/__tests__/golden/claude_session.atif.json');
  const light = lightDocument(read('../../atif/__tests__/outline/claude_session.atif.outline.json') as unknown as TraceOutlineDoc)!;

  it('draws no content-dependent section or phase from steps it has no content for, and says so', () => {
    const a = slotsOf(whole);
    const b = slotsOf(light);
    expect(a.partial).toBe(false);
    expect(a.rail.length + a.segments.length).toBeGreaterThan(0);
    expect(b.partial).toBe(true);
    expect(b.rail.map((r) => r.id)).not.toEqual(expect.arrayContaining(a.rail.filter((r) => r.id !== 'errors').map((r) => r.id)));
    expect(b.segments).toEqual([]);
  });

  it('draws them all once every step is read', () => {
    const filled = fillDocument(light, { schema: 'trace-steps/v1', session_id: 's', total_steps: whole.steps.length, steps: whole.steps as Record<string, unknown>[], request_shared: undefined });
    expect(JSON.parse(JSON.stringify(slotsOf(filled)))).toEqual(JSON.parse(JSON.stringify(slotsOf(whole))));
  });
});
