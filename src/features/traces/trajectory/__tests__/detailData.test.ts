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
import { groupCacheSummary, requestDetail, usageDetail } from '../detailData.ts';
import { buildTrajectory } from '../model.ts';
import { tabsFor, effectiveTab } from '../tabs.ts';
import { coreRun, model } from './fixtures.ts';

const withRequest = () => {
  const m = coreRun();
  const raw = m.raw as unknown as { steps: { extra?: Record<string, unknown> }[]; extra?: Record<string, unknown> };
  raw.extra = { request_shared: { system: { s1: 'You are orders_agent.' }, tools: { t1: [{ name: 'cancel_order', description: 'Cancel an unshipped order.' }] } } };
  raw.steps[2].extra = { ...raw.steps[2].extra, request: { system_ref: 's1', tools_ref: 't1' } };
  return model(raw as unknown as Record<string, unknown>);
};

describe('request detail from ATIF', () => {
  it('resolves the system text and tool list through extra.request_shared', () => {
    const t = buildTrajectory(withRequest());
    const row = t.leaves.find((l) => l.n === 4) as NonNullable<(typeof t.leaves)[number]>;
    const r = requestDetail(t.model, row);
    expect(r.system).toBe('You are orders_agent.');
    expect(r.tools).toEqual([{ name: 'cancel_order', description: 'Cancel an unshipped order.' }]);
    expect(r.shares && r.shares.system + r.shares.tools + r.shares.history + r.shares.added).toBe(100);
  });

  it('says nothing was recorded when the step has no request, and lists the history from earlier steps', () => {
    const t = buildTrajectory(coreRun());
    const row = t.leaves.find((l) => l.n === 4) as NonNullable<(typeof t.leaves)[number]>;
    const r = requestDetail(t.model, row);
    expect(r.system).toBeNull();
    expect(r.tools).toBeNull();
    // Everything before the previous call is history; the call itself, its tool result and anything since are new.
    expect(r.history.map((h) => h.role)).toEqual(['user']);
    expect(r.newSince.map((h) => h.role)).toEqual(['model', 'tool']);
    expect(r.config).toBeNull();
  });

  it('gives usage numbers once per step: the tool row of a step adds none', () => {
    const t = buildTrajectory(coreRun());
    const modelRow = t.leaves.find((l) => l.n === 2) as NonNullable<(typeof t.leaves)[number]>;
    const toolRow = t.leaves.find((l) => l.n === 3) as NonNullable<(typeof t.leaves)[number]>;
    expect(usageDetail(t, modelRow).addsTokens).toBe(true);
    expect(usageDetail(t, modelRow).input).toBe(373);
    expect(usageDetail(t, modelRow).costRecorded).toBe(false);
    expect(usageDetail(t, toolRow).addsTokens).toBe(false);
    expect(t.agg.get(t.rows.find((r) => r.kind === 'turn')!.id)?.costRecorded).toBe(false);
  });

  it('tracks explicit $0 cost_usd as recorded while keeping omitted cost unrecorded', () => {
    const raw = JSON.parse(JSON.stringify(coreRun().raw)) as { steps: { metrics?: Record<string, unknown> }[] };
    raw.steps[1].metrics = { ...raw.steps[1].metrics, cost_usd: 0 };
    const t = buildTrajectory(model(raw));
    const modelRow = t.leaves.find((l) => l.n === 2) as NonNullable<(typeof t.leaves)[number]>;
    expect(t.model.summary.hasCost).toBe(true);
    expect(usageDetail(t, modelRow).costRecorded).toBe(true);
    expect(usageDetail(t, modelRow).cost).toBe(0);
    expect(t.agg.get(t.rows.find((r) => r.kind === 'turn')!.id)?.costRecorded).toBe(true);
  });
});

describe('detail tabs', () => {
  const t = buildTrajectory(coreRun());
  const model_ = t.leaves[1];
  const tool = t.leaves[2];
  it('has the spec tabs per row kind', () => {
    expect(tabsFor(model_, false)).toEqual(['request', 'response', 'usage', 'raw']);
    expect(tabsFor(tool, false)).toEqual(['tool', 'raw']);
    expect(tabsFor(tool, true)).toEqual(['request', 'response', 'tool', 'usage', 'raw']);
    expect(tabsFor(t.leaves[0], false)).toEqual(['response', 'usage', 'raw']);
  });
  it('keeps the chosen tab while the step changes, and falls back when the new step lacks it', () => {
    expect(effectiveTab('usage', model_, false)).toBe('usage');
    expect(effectiveTab('usage', tool, false)).toBe('tool');
    expect(effectiveTab(null, model_, false)).toBe('request');
    expect(effectiveTab('raw', tool, false)).toBe('raw');
  });
});

describe('prompt-cache step classification and group rollup in detailData', () => {
  const m = model({
    schema_version: 'ATIF-v1.8',
    session_id: 'cache-sess',
    agent: { name: 'coder', version: '1' },
    steps: [
      { step_id: 1, source: 'user', message: 'Fix test' },
      { step_id: 2, source: 'agent', message: 'Reading', metrics: { prompt_tokens: 1000, completion_tokens: 50, cached_tokens: 0 } },
      { step_id: 3, source: 'agent', message: 'Editing', metrics: { prompt_tokens: 2000, completion_tokens: 50, cached_tokens: 1800 } },
      {
        step_id: 4,
        source: 'agent',
        message: 'Done',
        metrics: { prompt_tokens: 2000, completion_tokens: 50, cached_tokens: 0 },
        extra: { cache_break: { reason: 'WorkspaceSkills' } },
      },
    ],
  });
  const t = buildTrajectory(m);

  it('classifies cold warming, warm hits, and explicit breaks without hiding 0% steps', () => {
    const s1 = usageDetail(t, t.leaves[1]);
    const s2 = usageDetail(t, t.leaves[2]);
    const s3 = usageDetail(t, t.leaves[3]);
    expect(s1.cacheState).toBe('warming');
    expect(s1.cachedPct).toBe(0);
    expect(s2.cacheState).toBe('warm');
    expect(s2.cachedPct).toBe(90);
    expect(s3.cacheState).toBe('break');
    expect(s3.cacheBreakReason).toBe('WorkspaceSkills');
  });

  it('computes turn-level overallPct vs steady-state warmPct and breakCount', () => {
    const turn = t.rows.find((r) => r.kind === 'turn')!;
    const summary = groupCacheSummary(t, t.agg.get(turn.id)!);
    expect(summary.overallPct).toBe(36);
    expect(summary.warmPct).toBe(45);
    expect(summary.breakCount).toBe(1);
    expect(summary.callCount).toBe(3);
  });
});
