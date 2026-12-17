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

import { describe, expect, it } from 'vitest';
import { fmtDur } from '../format.ts';
import { buildTrajectory, formatLabel, headerTags, previewOf, readerNote } from '../model.ts';
import { runContextCalls } from '../stepViewsModel.ts';
import { analyze } from '../../atif/analyze.ts';
import fullV2 from '../../atif/__tests__/atif2/full_session.atif2.json?raw';
import fullV1 from '../../atif/__tests__/atif2/full_session.atif.json?raw';
import cloudTrace from '../../atif/__tests__/versions/cloud_trace_v1_8.atif.json?raw';
import { coreRun, harnessRun, model, workflowRun } from './fixtures.ts';

describe('buildTrajectory', () => {
  it('groups a multi-agent core run into turns and agents, with a row per model and tool call', () => {
    const t = buildTrajectory(coreRun());
    expect(t.rows.map((r) => `${r.depth}:${r.kind}`)).toEqual([
      '0:turn', '1:user', '1:agent', '2:model', '2:tool', '1:agent', '2:model', '0:turn', '1:user', '1:agent', '2:model', '2:tool', '2:model',
    ]);
    expect(t.leaves.map((l) => l.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(t.multiAgent).toBe(true);
    expect(t.errors.map((e) => e.name)).toEqual(['cancel_order']);
  });

  it('reads times from the step extras and a tool result extra, not from spans', () => {
    const t = buildTrajectory(coreRun());
    const tool = t.leaves.find((l) => l.name === 'transfer_to_agent');
    expect(tool?.d).toBe(100);
    const model = t.leaves.find((l) => l.n === 2);
    expect(model?.t).toBe(4000);
    expect(model?.d).toBe(1000);
    expect(t.timed).toBe(true);
  });

  it('counts tokens once per step and sums them up the parents', () => {
    const t = buildTrajectory(coreRun());
    expect(t.agg.get('t1')?.tokens).toBe(373 + 84 + 780 + 150);
    expect(t.agg.get('t2')?.errors).toBe(1);
  });

  it('merges a tool step into one row with its narration on line 2 when the lens asks', () => {
    const t = buildTrajectory(harnessRun(), { merged: true });
    expect(t.leaves.map((l) => l.kind)).toEqual(['user', 'tool', 'tool', 'tool', 'reply']);
    expect(t.leaves[1].line2).toBe('Let me read the parser.');
    expect(t.leaves[3].error).toBe(true);
  });

  it('puts steps into the lens episodes under their turn', () => {
    const episodes = [
      { start: 0, end: 1, key: 'explore', label: 'Read the parser', token: 'blue' as const },
      { start: 2, end: 4, key: 'edit', label: 'Fix and test', token: 'orange' as const, status: 'failed' as const },
    ];
    const t = buildTrajectory(harnessRun(), { merged: true, episodes });
    expect(t.rows.filter((r) => r.kind === 'ep').map((r) => [r.id, r.name, r.seg?.status])).toEqual([['e1', 'Read the parser', undefined], ['e2', 'Fix and test', 'failed']]);
    expect(t.agg.get('e2')?.leaves).toBe(3);
  });

  it('groups a workflow by node path and marks overlapping nodes as parallel', () => {
    const t = buildTrajectory(workflowRun(), { nodes: true });
    const nodes = t.rows.filter((r) => r.kind === 'node');
    expect(t.rows[0].kind).toBe('run');
    expect(t.rows[0].name).toBe('refund_workflow');
    expect(nodes.map((n) => [n.name, n.parallel])).toEqual([['triage', false], ['route', false], ['billing', true], ['notify', true]]);
    // Deterministic function node (`route`, no model_name/metrics) is a reply leaf, not a model call.
    expect(t.leaves.filter((l) => l.kind === 'model')).toHaveLength(3);
    expect(runContextCalls(workflowRun())).toHaveLength(3);
  });

  it('marks the last row and its parents live while the run is open', () => {
    const open = harnessRun();
    open.turns[open.turns.length - 1].running = true;
    const t = buildTrajectory(open, { merged: true });
    expect(t.running).toBe(true);
    expect(t.rows.filter((r) => r.live).map((r) => r.kind)).toEqual(['turn', 'reply']);
  });
});

describe('fmtDur', () => {
  it('never prints 60 seconds', () => {
    expect(fmtDur(239_600)).toBe('4m 00s');
    expect(fmtDur(59_996)).toBe('1m 00s');
    expect(fmtDur(1400)).toBe('1.40s');
    expect(fmtDur(null)).toBe('');
  });
});

describe('group time', () => {
  it('shows no time for a workflow node whose steps have no duration', () => {
    const doc = workflowRun();
    const raw = doc.raw as unknown as { steps: { timestamp: string; extra: Record<string, unknown> }[] };
    // No measured duration and the same timestamp throughout: nothing says how long a step took.
    for (const s of raw.steps) s.timestamp = '2026-11-13T17:00:00.000Z';
    for (const s of raw.steps.slice(1)) {
      delete s.extra.duration_ms;
      delete s.extra.started_at;
      delete s.extra.ended_at;
    }
    const t = buildTrajectory(model(raw as unknown as Record<string, unknown>), { nodes: true });
    const nodes = t.rows.filter((r) => r.kind === 'node');
    expect(nodes.length).toBeGreaterThan(0);
    for (const n of nodes) expect(n.d, n.name).toBeNull();
  });
});

describe('the version note: who made the document decides what is a preview', () => {
  const read = (text: string, extra?: Record<string, unknown>) => {
    const doc = JSON.parse(text) as Record<string, unknown>;
    const r = analyze(extra ? { ...doc, extra: { ...(doc.extra as object), ...extra } } : doc);
    if (r.ok === false) throw new Error(r.error);
    return r.model;
  };

  it('a 2.0 run is no preview and has no content gap', () => {
    const m = read(fullV2);
    expect(previewOf(m)).toBeNull();
    expect(buildTrajectory(m).preview).toBe(false);
    expect(headerTags('BigQuery', formatLabel(m))).toEqual(['Source: BigQuery']);
  });

  it.each(['gcs', 'substrate', 'harbor'])('a 1.x run a hub served from %s is an older format', (source) => {
    const m = read(fullV1, { source });
    expect(previewOf(m)).toEqual({ kind: 'older', version: 'ATIF-v1.8' });
    expect(buildTrajectory(m).preview).toBe(false);
  });

  const withHub = (hub: Record<string, unknown>, version?: string) => {
    const doc = JSON.parse(fullV2) as { schema_version: string; extensions: Record<string, unknown> };
    doc.extensions['com.google.agents-cli'] = hub;
    if (version) doc.schema_version = version;
    return read(JSON.stringify(doc));
  };

  it.each(['gcs', 'substrate'])('a 1.x run the hub upgraded to 2.0 from %s is still an older format, and says which', (source) => {
    const m = withHub({ source, source_version: 'ATIF-v1.8' });
    expect(previewOf(m)).toEqual({ kind: 'older', version: 'ATIF-v1.8' });
    expect(formatLabel(m)).toBe('ATIF 1.8');
    expect(headerTags('Cloud Storage', formatLabel(m))).toEqual(['Source: Cloud Storage']);
  });

  it('a 2.0 document a producer wrote itself (GCS or a hook) is no preview', () => {
    const m = withHub({}, 'ATIF-v2.0');
    expect(previewOf(m)).toBeNull();
    expect(formatLabel(m)).toBe('ATIF 2.0');
  });

  it('a 2.1 document and the hub notes on it show as written', () => {
    const m = withHub({ reader_notes: ["Trajectory uses schema_version 'ATIF-v2.1', newer than ATIF-v2.0; reading best effort."] }, 'ATIF-v2.1');
    expect(previewOf(m)).toBeNull();
    expect(readerNote(m)?.text).toContain('ATIF-v2.1');
    expect(formatLabel(m)).toBe('ATIF 2.1');
  });

  it('a document converted in the UI has no source: no preview, only its format', () => {
    const m = read(fullV1);
    expect(previewOf(m)).toBeNull();
    expect(readerNote(m)).toBeNull();
  });

  it.each(['bigquery', 'local'])('a %s read that fell back to 1.8 shows the hub\'s notes, not an older-format banner', (source) => {
    const m = read(fullV1, { source, reader_notes: ['The 2.0 document failed validation: bad step.'] });
    expect(previewOf(m)).toBeNull();
    expect(readerNote(m)).toEqual({ text: 'Read as ATIF 1.8: the hub could not build 2.0 for this run.', detail: 'The 2.0 document failed validation: bad step.' });
  });

  it('a Cloud Trace run that lost the content is a preview with no prompts or tool results', () => {
    const m = read(cloudTrace);
    expect(previewOf(m)).toEqual({ kind: 'cloud_trace', version: 'ATIF-v1.8' });
    expect(buildTrajectory(m).preview).toBe(true);
  });

  it('a 2.0 document shows the hub notes as written (truncation)', () => {
    const doc = JSON.parse(fullV2) as { extensions: { 'com.google.adk': Record<string, unknown> } };
    doc.extensions['com.google.adk'].reader_notes = ['Opened truncated at 2,000 steps.'];
    const m = read(JSON.stringify(doc));
    expect(previewOf(m)).toBeNull();
    expect(readerNote(m)).toEqual({ text: 'Opened truncated at 2,000 steps.' });
  });

  it('the Source pill is dropped when it says what the marker says', () => {
    const doc = JSON.parse(cloudTrace) as { extra: Record<string, unknown> };
    delete doc.extra.losses;
    const m = read(JSON.stringify(doc));
    expect(formatLabel(m)).toBe('Cloud Trace');
    expect(headerTags('Cloud Trace', formatLabel(m))).toEqual([]);
    expect(formatLabel(read(fullV1, { source: 'gcs' }))).toBe('ATIF 1.8');
    expect(headerTags('Cloud Storage', 'ATIF 1.8')).toEqual(['Source: Cloud Storage']);
  });

  it('a Cloud Trace run that kept the content still gets the same marker note', () => {
    const doc = JSON.parse(cloudTrace) as { extra: Record<string, unknown> };
    delete doc.extra.losses;
    doc.extra.content_captured = true;
    const m = read(JSON.stringify(doc));
    expect(previewOf(m)).toEqual({ kind: 'cloud_trace', version: 'ATIF-v1.8' });
    expect(buildTrajectory(m).preview).toBe(false);
  });

  it('a versionless file says so', () => {
    const m = read(JSON.stringify({ steps: [{ source: 'user', message: 'hi' }] }));
    expect(previewOf(m)).toBeNull();
  });
});
