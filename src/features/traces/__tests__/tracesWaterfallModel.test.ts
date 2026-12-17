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

// Unit tests for Stage 1 + Stage 2 conversation-trace models: seeded 30-day conversations (demo only),
// wire TraceListRow conversion, trouble extraction, histogram buckets, telemetry source + BigQuery SQL,
// (The Stage 2 tree is tested in `detail/__tests__/traceTree.test.ts`.)
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AdkSession } from '../../../platform/core/adkTypes.ts';
import { SEEDED_TRACE_COUNT, seededTraceSessions } from '../tracesSeed.ts';
import {
  buildHistogramBuckets,
  buildTelemetrySql,
  conversationTraceFromWireRow,
  conversationTraceOf,
  filterConversationTraces,
  mergeConversationTraces,
  telemetrySourceOf,
  troubleBreakdownOf,
} from '../tracesWaterfallModel.ts';

const ANCHOR_MS = Date.UTC(2026, 10, 11, 20, 0, 0);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('seededTraceSessions and mergeConversationTraces', () => {
  it('generates deterministic ~45 conversations across 30 days with trouble codes and multi-turn flows', () => {
    const first = seededTraceSessions('billing_assistant', ANCHOR_MS);
    const second = seededTraceSessions('billing_assistant', ANCHOR_MS);
    expect(first).toHaveLength(SEEDED_TRACE_COUNT);
    expect(first.map((s) => s.id)).toEqual(second.map((s) => s.id));

    const rows = mergeConversationTraces([], first, 'billing_assistant');
    expect(rows).toHaveLength(SEEDED_TRACE_COUNT);
    expect(rows[0].asked).toBe('Why is my invoice in euros when I paid in sterling?');
    expect(rows[0].trouble).toBeNull();
    expect(rows[0].turns).toBe(2);
    expect(rows[0].tools).toEqual(['check_refund_policy', 'lookup_order', 'open_claim']);

    const troubles = troubleBreakdownOf(rows).map((t) => t.code);
    expect(troubles).toEqual(
      expect.arrayContaining([
        'MAX_TOKENS',
        'TIMEOUT: lookup_invoice',
        '500 INTERNAL',
        'TOOL_ERROR: get_stock_level',
      ]),
    );
  });

  it('merges live sessions above seeded history and wire rows without duplicates', () => {
    const live: AdkSession = {
      id: 'live-s1',
      appName: 'billing_assistant',
      userId: 'user',
      state: {},
      lastUpdateTime: ANCHOR_MS / 1000,
      events: [
        {
          id: 'e1',
          invocationId: 'inv-live',
          author: 'user',
          timestamp: ANCHOR_MS / 1000 - 2,
          content: { role: 'user', parts: [{ text: 'Live prompt from adk web' }] },
        },
        {
          id: 'e2',
          invocationId: 'inv-live',
          author: 'billing_assistant',
          timestamp: ANCHOR_MS / 1000,
          content: { role: 'model', parts: [{ text: 'Live reply' }] },
          usageMetadata: { promptTokenCount: 410, candidatesTokenCount: 28 },
        },
      ],
    };
    const seeded = seededTraceSessions('billing_assistant', ANCHOR_MS);
    const wire = [
      { id: 'live-s1', start: new Date(ANCHOR_MS).toISOString(), status: 'succeeded' as const, source: 'deployed' as const, ask: 'dup', first_tool: '' },
      { id: 'ct-1', start: new Date(ANCHOR_MS - 60_000).toISOString(), status: 'succeeded' as const, source: 'deployed' as const, ask: '/scheduler/tick', first_tool: '' },
      { id: 'ct-2', start: new Date(ANCHOR_MS - 120_000).toISOString(), status: 'failed' as const, source: 'deployed' as const, ask: '/ws/chat', first_tool: 'lookup_invoice' },
    ];
    const merged = mergeConversationTraces([live], seeded, 'billing_assistant', wire);
    expect(merged).toHaveLength(SEEDED_TRACE_COUNT + 3);
    expect(merged[0].sessionId).toBe('live-s1');
    expect(merged[0].inputTokens).toBe(410);
    expect(merged[0].outputTokens).toBe(28);
    expect(merged[0].trouble).toBeNull();

    const ct1 = merged.find((r) => r.sessionId === 'ct-1')!;
    expect(ct1.trouble).toBeNull();
    expect(ct1.wireOnly).toBe(true);

    const ct2 = merged.find((r) => r.sessionId === 'ct-2')!;
    expect(ct2.trouble).toBe('TOOL_ERROR: lookup_invoice');
    expect(ct2.troubleTone).toBe('error');
  });

  it('returns zero seeded sessions and no demo project strings when __ACC_DEMO__ is false (--mode hub)', async () => {
    vi.stubGlobal('__ACC_DEMO__', false);
    const seedMod = await import('../tracesSeed.ts');
    const wfMod = await import('../tracesWaterfallModel.ts');
    expect(seedMod.seededTraceSessions('support_agent', ANCHOR_MS)).toEqual([]);
    const hubSrc = wfMod.telemetrySourceOf('support_agent', 'cloud');
    expect(hubSrc.kind).toBe('cloud-trace');
    expect(hubSrc.table).not.toMatch(/trailhead/i);
  });
});

describe('conversationTraceOf & conversationTraceFromWireRow trouble classification', () => {
  it('leaves trouble null on healthy sessions/wire rows and formats specific reason codes on broken ones', () => {
    const cleanWire = conversationTraceFromWireRow(
      { id: 'ok-1', start: new Date(ANCHOR_MS).toISOString(), status: 'succeeded', source: 'deployed', ask: 'Hello', first_tool: '' },
      'hr-bot',
      'hr-bot',
    )!;
    expect(cleanWire.trouble).toBeNull();

    const clean = conversationTraceOf(
      {
        id: 'c1',
        appName: 'a',
        userId: 'u',
        state: {},
        lastUpdateTime: 100,
        events: [
          { id: '1', author: 'user', timestamp: 98, content: { role: 'user', parts: [{ text: 'Hi' }] } },
          { id: '2', author: 'a', timestamp: 100, content: { role: 'model', parts: [{ text: 'Hello!' }] } },
        ],
      },
      'a',
    )!;
    expect(clean.trouble).toBeNull();

    const maxTok = conversationTraceOf(
      {
        id: 'err-mt',
        appName: 'a',
        userId: 'u',
        state: {},
        lastUpdateTime: 100,
        events: [
          { id: '1', author: 'user', timestamp: 98, content: { role: 'user', parts: [{ text: 'Long report' }] } },
          { id: '2', author: 'a', timestamp: 100, errorCode: 'MAX_TOKENS', errorMessage: 'Truncated' },
        ],
      },
      'a',
    )!;
    expect(maxTok.trouble).toBe('MAX_TOKENS');
    expect(maxTok.troubleTone).toBe('warning');

    const timeout = conversationTraceOf(
      {
        id: 'err-to',
        appName: 'a',
        userId: 'u',
        state: {},
        lastUpdateTime: 100,
        events: [
          { id: '1', author: 'user', timestamp: 90, content: { role: 'user', parts: [{ text: 'Check invoice' }] } },
          { id: '2', author: 'a', timestamp: 91, content: { role: 'model', parts: [{ functionCall: { id: 'k1', name: 'lookup_invoice', args: {} } }] } },
          { id: '3', author: 'a', timestamp: 100, content: { role: 'user', parts: [{ functionResponse: { id: 'k1', name: 'lookup_invoice', response: { error: 'DeadlineExceeded timeout' } } }] } },
        ],
      },
      'a',
    )!;
    expect(timeout.trouble).toBe('TIMEOUT: lookup_invoice');
    expect(timeout.troubleTone).toBe('warning');
  });
});

describe('histogram buckets, filtering, and BigQuery SQL', () => {
  it('buckets all rows by time window and narrows rows via fromMs/toMs', () => {
    const seeded = seededTraceSessions('billing_assistant', ANCHOR_MS);
    const rows = mergeConversationTraces([], seeded, 'billing_assistant');
    const buckets = buildHistogramBuckets(rows, '30d', null, null, ANCHOR_MS);
    expect(buckets).toHaveLength(30);
    expect(buckets.reduce((s, b) => s + b.total, 0)).toBe(rows.length);
    expect(buckets.some((b) => b.trouble > 0)).toBe(true);

    const narrowed = filterConversationTraces(
      rows,
      {
        query: '',
        failedOnly: true,
        trouble: null,
        tool: null,
        slowOnly: false,
        window: '30d',
        fromMs: buckets[20].startMs,
        toMs: buckets[29].endMs,
      },
      ANCHOR_MS,
    );
    expect(narrowed.every((r) => r.trouble !== null)).toBe(true);
  });

  it('builds copyable BigQuery SQL reflecting active filters and telemetry source', () => {
    const srcLocal = telemetrySourceOf('billing_assistant', 'local', 'proj-1');
    expect(srcLocal.kind).toBe('local');
    expect(srcLocal.label).toBe('Local runtime');

    const srcCloudTrace = telemetrySourceOf('docs_qa_bot', 'cloud', 'proj-1', false);
    expect(srcCloudTrace.kind).toBe('cloud-trace');
    expect(srcCloudTrace.label).toBe('Cloud Trace');

    const srcBq = telemetrySourceOf('support_agent', 'cloud', 'proj-1');
    expect(srcBq.kind).toBe('bigquery');
    expect(srcBq.label).toBe('proj-1.support_agent_telemetry');

    const srcExplicitBq = telemetrySourceOf('support_agent', 'cloud', 'proj-1', false, {
      source: 'bigquery',
      bigQueryProvisioned: true,
      locationUri: 'bq://data-proj.custom_dataset',
    });
    expect(srcExplicitBq.kind).toBe('bigquery');
    expect(srcExplicitBq.label).toBe('data-proj.custom_dataset');
    expect(srcExplicitBq.table).toBe('data-proj.custom_dataset');

    const sql = buildTelemetrySql(srcBq, {
      query: 'euros',
      failedOnly: true,
      trouble: 'MAX_TOKENS',
      tool: 'lookup_order',
      slowOnly: true,
      window: '7d',
      fromMs: null,
      toMs: null,
    });
    expect(sql).toContain('FROM `proj-1.support_agent_telemetry.conversations`');
    expect(sql).toContain('INTERVAL 7 DAY');
    expect(sql).toContain("trouble_code = 'MAX_TOKENS'");
    expect(sql).toContain("'lookup_order' IN UNNEST(tool_names)");
    expect(sql).toContain('duration_ms > 10000');
  });
});
