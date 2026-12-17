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

/**
 * Deterministic demo conversation history for the Traces page (tests and the demo build only);
 * all sample session templates live behind `__ACC_DEMO__` so `--mode hub` strips them completely from the bundle.
 */
import type { AdkEvent, AdkSession } from '../../platform/core/adkTypes.ts';
import { FLEET_SEEDS } from '../../platform/core/agentSeeds.ts';

export const SEEDED_TRACE_COUNT = 45;

const MIN_MS = 60_000;
const HOUR_MS = 60 * MIN_MS;
const DAY_MS = 24 * HOUR_MS;

function createRng(key: string): () => number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const between = (r: () => number, lo: number, hi: number) => lo + r() * (hi - lo);
const pick = <T,>(r: () => number, list: readonly T[]): T => list[Math.floor(r() * list.length)];

function slugStamp(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
}

interface ScenarioStep {
  tool: string;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
}

interface ScenarioTemplate {
  ask: string;
  followUps?: { ask: string; tool?: ScenarioStep; reply: string }[];
  steps: ScenarioStep[];
  reply: string;
  subAgent: string;
}

type SeededTroubleKind = 'max_tokens' | 'timeout' | 'internal' | 'tool_error';

function buildScenarioTemplates(app: string): readonly ScenarioTemplate[] {
  const supportTemplates: readonly ScenarioTemplate[] = [
    {
      ask: 'Why is my invoice in euros when I paid in sterling?',
      steps: [
        {
          tool: 'check_refund_policy',
          args: { priority: 'Medium', query: 'Why is my invoice in euros when I paid in sterling?' },
          result: { policy_id: 'FX-DUP-30D', eligible: true, settlement_days: 5 },
        },
        {
          tool: 'lookup_order',
          args: { order_id: 'ORD-6304', include_fx: true },
          result: { id: 6304, billed_currency: 'EUR', paid_currency: 'GBP', duplicate_capture: true, ok: true },
        },
        {
          tool: 'check_refund_policy',
          args: { priority: 'Medium', query: 'Duplicate FX capture refund window' },
          result: { auto_approve: true, max_amount_gbp: 500 },
        },
        {
          tool: 'open_claim',
          args: { order_id: 6304, reason: 'duplicate_fx_charge' },
          result: { id: 1154, ok: true },
        },
      ],
      followUps: [
        {
          ask: 'Which email address will receive the refund confirmation?',
          tool: {
            tool: 'lookup_order',
            args: { order_id: 'ORD-6304' },
            result: { id: 6304, receipt_email: 'maya.patel@example.com', claim_id: 1154 },
          },
          reply: 'Confirmation for claim #1154 was sent to `maya.patel@example.com`.',
        },
      ],
      reply: 'I can see the duplicate charge. A refund is on its way, **3-5 business days**.',
      subAgent: 'refunds_agent',
    },
    {
      ask: 'I need to change the delivery address, it has already shipped.',
      steps: [
        {
          tool: 'lookup_order',
          args: { order_id: 'ORD-8819' },
          result: { id: 8819, carrier: 'DHL', status: 'in_transit', reroute_allowed: true },
        },
        {
          tool: 'reroute_shipment',
          args: { tracking_id: 'DHL-449102', hold_at_depot: false },
          result: { updated: true, eta_days: 2 },
        },
      ],
      followUps: [
        {
          ask: 'Will that add an extra delivery day?',
          reply: 'Rerouting adds one business day; your updated arrival estimate is Thursday.',
        },
      ],
      reply: 'Your parcel is in transit with DHL and eligible for carrier intercept. Confirm the new street address and I will reroute it.',
      subAgent: 'delivery_agent',
    },
    {
      ask: 'How long do I have to send a docking station back?',
      steps: [
        {
          tool: 'check_refund_policy',
          args: { category: 'electronics_accessories', item: 'docking station' },
          result: { window_days: 30, restocking_fee: 0, condition: 'original_packaging' },
        },
      ],
      followUps: [
        {
          ask: 'Does the 30 day return window include weekends?',
          tool: {
            tool: 'check_refund_policy',
            args: { category: 'electronics_accessories', calendar_days: true },
            result: { calendar_days: true, grace_holiday_extension: true },
          },
          reply: 'Yes, it counts 30 calendar days from delivery, including weekends.',
        },
      ],
      reply: 'You have 30 calendar days from delivery to return a docking station with zero restocking fee.',
      subAgent: 'billing_agent',
    },
    {
      ask: 'I was charged twice for the same order this month.',
      steps: [
        {
          tool: 'list_recent_charges',
          args: { days: 30, status: 'settled' },
          result: { charges: [{ id: 'ch_901', amount: 129.0 }, { id: 'ch_902', amount: 129.0 }] },
        },
        {
          tool: 'lookup_invoice',
          args: { id: 'INV-4410' },
          result: { invoice_id: 'INV-4410', duplicate_capture: 'ch_902', status: 'paid' },
        },
        {
          tool: 'open_claim',
          args: { charge_id: 'ch_902', reason: 'duplicate_settlement' },
          result: { id: 1189, reversed: true, ok: true },
        },
      ],
      followUps: [
        {
          ask: 'Can you email me the reversal receipt?',
          reply: 'Sent receipt #1189 to your billing email on file.',
        },
        {
          ask: 'Thanks, which card ending gets credited?',
          reply: 'The credit goes back to Visa ending in 4242.',
        },
      ],
      reply: 'Confirmed two $129.00 settlements on INV-4410. I reversed ch_902; funds post in 2-4 business days.',
      subAgent: 'refunds_agent',
    },
    {
      ask: 'The parcel has not moved from the depot for four days.',
      steps: [
        {
          tool: 'get_stock_level',
          args: { sku: 'DK-USB4-PRO', site: 'LON-EAST' },
          result: { on_hand: 19, reserved: 3 },
        },
        {
          tool: 'lookup_order',
          args: { order_id: 'ORD-7741' },
          result: { id: 7741, last_scan: 'Hub scan stalled', days_stalled: 4, ok: true },
        },
      ],
      reply: 'Your parcel stalled at the regional hub. Stock is available at LON-EAST, so I can dispatch a replacement today.',
      subAgent: 'delivery_agent',
    },
    {
      ask: 'Can you escalate claim 4412? Nobody has replied in a week.',
      steps: [
        {
          tool: 'lookup_invoice',
          args: { id: 'CLM-4412' },
          result: { claim_id: 4412, sla_breached: true, assigned_queue: 'tier_2' },
        },
        {
          tool: 'open_claim',
          args: { claim_id: 4412, escalate: true, priority: 'High' },
          result: { id: 4412, queue: 'priority_resolution', ok: true },
        },
      ],
      reply: 'Claim 4412 is now in priority resolution; a specialist will respond within 4 hours.',
      subAgent: 'billing_agent',
    },
  ];

  if (app === 'gear_advisor') {
    return supportTemplates.map((t, i) => ({
      ...t,
      subAgent: ['gear_advisor', 'sizing_specialist', 'inventory_agent'][i % 3],
    }));
  }
  if (app === 'docs_qa_bot') {
    return supportTemplates.map((t, i) => ({
      ...t,
      subAgent: ['docs_qa_bot', 'api_ref_agent', 'auth_guide_agent'][i % 3],
    }));
  }
  return supportTemplates;
}

const seedCache = new Map<string, AdkSession[]>();

function buildSeededTraceSessions(app: string, anchorMs: number): AdkSession[] {
  const roundedAnchor = Math.floor(anchorMs / MIN_MS) * MIN_MS;
  const cacheKey = `${app}|${roundedAnchor}`;
  const cached = seedCache.get(cacheKey);
  if (cached) return cached;

  const r = createRng(`traces-swimlane-seed/${app}`);
  const templates = buildScenarioTemplates(app);
  const seedMeta = FLEET_SEEDS[app];
  const modelName = seedMeta?.language === 'Go' || seedMeta?.language === 'Java' ? 'gemini-2.5-pro' : 'gemini-2.5-flash';
  const sessions: AdkSession[] = [];

  for (let idx = 0; idx < SEEDED_TRACE_COUNT; idx++) {
    const ageMs =
      idx === 0
        ? 18 * MIN_MS
        : idx < 6
          ? (idx * 3.2 + between(r, 0.3, 1.8)) * HOUR_MS
          : ((idx - 5) / (SEEDED_TRACE_COUNT - 5)) * 29 * DAY_MS + between(r, -4 * HOUR_MS, 4 * HOUR_MS);
    const startMs = Math.max(MIN_MS, Math.round(roundedAnchor - Math.max(15 * MIN_MS, ageMs)));

    const troubleKind: SeededTroubleKind | null =
      idx === 2
        ? 'max_tokens'
        : idx === 5
          ? 'timeout'
          : idx === 8
            ? 'internal'
            : idx === 9
              ? 'tool_error'
              : idx === 15
                ? 'timeout'
                : idx === 22
                  ? 'tool_error'
                  : idx === 23
                    ? 'max_tokens'
                    : idx === 31
                      ? 'internal'
                      : idx === 37
                        ? 'timeout'
                        : null;

    const slow = idx === 4 || idx === 14 || idx === 27;
    const tpl = templates[idx % templates.length];
    const sessionId = `${slugStamp(startMs)}-${String(idx).padStart(2, '0')}`;
    const events: AdkEvent[] = [];
    let evSeq = 0;
    const nextEventId = () => `ev-${sessionId}-${++evSeq}`;

    let cursorMs = startMs;
    const inv1 = `inv-${sessionId}-1`;

    events.push({
      id: nextEventId(),
      invocationId: inv1,
      author: 'user',
      timestamp: cursorMs / 1000,
      content: { role: 'user', parts: [{ text: tpl.ask }] },
    });

    const stepCount = tpl.steps.length;
    for (let sIdx = 0; sIdx < stepCount; sIdx++) {
      const step = tpl.steps[sIdx];
      const isLastStep = sIdx === stepCount - 1;
      const callId = `call-${sessionId}-${sIdx + 1}`;
      cursorMs += Math.round(between(r, 240, 720));

      const toolName =
        isLastStep && troubleKind === 'timeout'
          ? idx === 5
            ? 'lookup_invoice'
            : step.tool
          : isLastStep && troubleKind === 'tool_error'
            ? idx === 9
              ? 'get_stock_level'
              : step.tool
            : step.tool;

      const promptTok = Math.round(between(r, 580, 1420));
      const outTok = Math.round(between(r, 18, 64));

      events.push({
        id: nextEventId(),
        invocationId: inv1,
        author: tpl.subAgent,
        timestamp: cursorMs / 1000,
        modelVersion: modelName,
        content: {
          role: 'model',
          parts: [{ functionCall: { id: callId, name: toolName, args: step.args } }],
        },
        usageMetadata: {
          promptTokenCount: promptTok,
          candidatesTokenCount: outTok,
          totalTokenCount: promptTok + outTok,
        },
      });

      if (isLastStep && troubleKind === 'timeout') {
        cursorMs += Math.round(10_200 + between(r, 80, 650));
        events.push({
          id: nextEventId(),
          invocationId: inv1,
          author: tpl.subAgent,
          timestamp: cursorMs / 1000,
          content: {
            role: 'user',
            parts: [
              {
                functionResponse: {
                  id: callId,
                  name: toolName,
                  response: { error: `TimeoutError: ${toolName} exceeded 10000ms deadline` },
                },
              },
            ],
          },
        });
        break;
      }

      cursorMs += Math.round(slow && isLastStep ? between(r, 11_200, 18_400) : between(r, 180, 890));
      const erroredTool = isLastStep && troubleKind === 'tool_error';
      events.push({
        id: nextEventId(),
        invocationId: inv1,
        author: tpl.subAgent,
        timestamp: cursorMs / 1000,
        content: {
          role: 'user',
          parts: [
            {
              functionResponse: {
                id: callId,
                name: toolName,
                response: erroredTool
                  ? { error: `Upstream service unavailable in ${toolName}`, status: 503 }
                  : step.result,
              },
            },
          ],
        },
      });
    }

    if (troubleKind === 'internal') {
      cursorMs += Math.round(between(r, 420, 1400));
      events.push({
        id: nextEventId(),
        invocationId: inv1,
        author: tpl.subAgent,
        timestamp: cursorMs / 1000,
        modelVersion: modelName,
        errorCode: '500',
        errorMessage: '500 INTERNAL: upstream model inference error',
      });
    } else if (troubleKind === 'max_tokens') {
      cursorMs += Math.round(between(r, 820, 2300));
      events.push({
        id: nextEventId(),
        invocationId: inv1,
        author: tpl.subAgent,
        timestamp: cursorMs / 1000,
        modelVersion: modelName,
        errorCode: 'MAX_TOKENS',
        errorMessage: 'MAX_TOKENS: output truncated at max_output_tokens limit (2048)',
        usageMetadata: { promptTokenCount: 1640, candidatesTokenCount: 2048, totalTokenCount: 3688 },
      });
    } else if (troubleKind === null) {
      cursorMs += Math.round(between(r, 320, 960));
      const promptTok = Math.round(between(r, 720, 1650));
      const outTok = Math.round(between(r, 36, 145));
      events.push({
        id: nextEventId(),
        invocationId: inv1,
        author: tpl.subAgent,
        timestamp: cursorMs / 1000,
        modelVersion: modelName,
        content: {
          role: 'model',
          parts: [
            { text: 'Verified order and policy constraints against current account ledger.', thought: true },
            { text: tpl.reply },
          ],
        },
        usageMetadata: {
          promptTokenCount: promptTok,
          candidatesTokenCount: outTok,
          thoughtsTokenCount: 24,
          totalTokenCount: promptTok + outTok + 24,
        },
      });

      const extraTurns = tpl.followUps ? Math.min(tpl.followUps.length, 1 + (idx % 2)) : 0;
      for (let t = 0; t < extraTurns; t++) {
        const fu = tpl.followUps![t];
        const invN = `inv-${sessionId}-${t + 2}`;
        cursorMs += Math.round(between(r, 900, 2_200));
        events.push({
          id: nextEventId(),
          invocationId: invN,
          author: 'user',
          timestamp: cursorMs / 1000,
          content: { role: 'user', parts: [{ text: fu.ask }] },
        });
        if (fu.tool) {
          const fuCallId = `call-${sessionId}-fu-${t + 1}`;
          cursorMs += Math.round(between(r, 260, 620));
          events.push({
            id: nextEventId(),
            invocationId: invN,
            author: tpl.subAgent,
            timestamp: cursorMs / 1000,
            modelVersion: modelName,
            content: { role: 'model', parts: [{ functionCall: { id: fuCallId, name: fu.tool.tool, args: fu.tool.args } }] },
            usageMetadata: { promptTokenCount: 980, candidatesTokenCount: 32, totalTokenCount: 1012 },
          });
          cursorMs += Math.round(between(r, 220, 540));
          events.push({
            id: nextEventId(),
            invocationId: invN,
            author: tpl.subAgent,
            timestamp: cursorMs / 1000,
            content: { role: 'user', parts: [{ functionResponse: { id: fuCallId, name: fu.tool.tool, response: fu.tool.result } }] },
          });
        }
        cursorMs += Math.round(between(r, 340, 880));
        events.push({
          id: nextEventId(),
          invocationId: invN,
          author: tpl.subAgent,
          timestamp: cursorMs / 1000,
          modelVersion: modelName,
          content: { role: 'model', parts: [{ text: fu.reply }] },
          usageMetadata: { promptTokenCount: 1120, candidatesTokenCount: 58, totalTokenCount: 1178 },
        });
      }
    }

    sessions.push({
      id: sessionId,
      appName: app,
      userId: pick(r, ['maya.patel', 'jordan.lee', 'sam.okafor', 'priya.raman', 'alex.chen']),
      state: { 'acc.seeded': true },
      events,
      lastUpdateTime: events[events.length - 1].timestamp ?? startMs / 1000,
    });
  }

  sessions.sort((a, b) => b.lastUpdateTime - a.lastUpdateTime);
  seedCache.set(cacheKey, sessions);
  return sessions;
}

/** Returns deterministic demo conversation sessions only in `__ACC_DEMO__` builds; always `[]` in `--mode hub`. */
export function seededTraceSessions(app: string, anchorMs = Date.now()): AdkSession[] {
  if (!__ACC_DEMO__ || !app) return [];
  return buildSeededTraceSessions(app, anchorMs);
}

