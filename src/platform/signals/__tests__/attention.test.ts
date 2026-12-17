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
import type { SignalRecord } from '../../../hub/types.ts';
import {
  classifyAttentionSignal,
  evalAllErroredTrialsOf,
  isErrorRateSignal,
  isLatencySignal,
  leadAttentionSignal,
  parseSignalFixRoute,
} from '../attention.ts';

const sig = (over: Partial<SignalRecord> = {}): SignalRecord => ({
  id: 's1',
  agent: 'billing',
  category: 'reliability',
  kind: 'cloud-monitoring.alert',
  severity: 'high',
  title: 'Alert firing',
  reason: 'Alert open on billing.',
  links: { fix_route: '/agents/billing/monitoring' },
  source: 'cloud_monitoring',
  first_seen: '2026-11-24T10:00:00Z',
  last_seen: '2026-11-24T10:00:00Z',
  state: 'open',
  admitted_to_attention: true,
  ...over,
});

describe('classifyAttentionSignal (signals/v1 typed classifier)', () => {
  it('classifies strictly by kind and canonical evidence.metric (missing or unknown -> other), never by title or reason prose', () => {
    expect(
      classifyAttentionSignal(
        sig({
          kind: 'cloud-monitoring.alert',
          title: 'p95 latency SLO breach',
          reason: 'p95 latency 12s exceeds 8s SLO',
          evidence: { metric: 'error_rate' },
        }),
      ),
    ).toBe('error-rate');

    expect(
      classifyAttentionSignal(
        sig({
          kind: 'cloud-monitoring.alert',
          title: '5xx error rate spike',
          reason: 'Error rate 9% is over 5% alert',
          evidence: { metric: 'latency_p95' },
        }),
      ),
    ).toBe('latency');

    // Missing or raw/unknown evidence.metric on cloud-monitoring.alert -> other (never guesses error-rate).
    expect(
      classifyAttentionSignal(
        sig({
          kind: 'cloud-monitoring.alert',
          title: 'Error rate 9% is over 5% alert',
          evidence: undefined,
        }),
      ),
    ).toBe('other');
    expect(
      classifyAttentionSignal(
        sig({
          kind: 'cloud-monitoring.alert',
          title: 'p95 latency SLO breach',
          evidence: { metric: 'run.googleapis.com/request_count' },
        }),
      ),
    ).toBe('other');

    expect(classifyAttentionSignal(sig({ kind: 'deploy.failed', category: 'deploy' }))).toBe('deploy-failed');
    expect(classifyAttentionSignal(sig({ kind: 'deploy.missing', category: 'deploy' }))).toBe('deploy-missing');
    expect(classifyAttentionSignal(sig({ kind: 'eval.regression', category: 'quality' }))).toBe('eval-regression');
    expect(classifyAttentionSignal(sig({ kind: 'eval.below_gate', category: 'quality' }))).toBe('eval-below-gate');
    expect(classifyAttentionSignal(sig({ kind: 'eval.inconclusive', category: 'quality' }))).toBe('eval-inconclusive');
    expect(classifyAttentionSignal(sig({ kind: 'substrate.attention', title: 'Error rate 9% is over 5% alert' }))).toBe('other');

    expect(isErrorRateSignal(sig({ evidence: { metric: 'error_rate' } }))).toBe(true);
    expect(isLatencySignal(sig({ evidence: { metric: 'latency_p95' } }))).toBe(true);
    expect(isErrorRateSignal(sig({ evidence: undefined }))).toBe(false);
  });

  it('reads all-errored eval trials strictly from structured evidence', () => {
    expect(
      evalAllErroredTrialsOf(
        sig({
          kind: 'eval.regression',
          reason: 'agent errored on all 12 trials',
        }),
      ),
    ).toBeNull();
    expect(
      evalAllErroredTrialsOf(
        sig({
          kind: 'eval.regression',
          reason: 'Generic failure text',
          evidence: { metric: 'agent_errors', value: 12 },
        }),
      ),
    ).toBe(12);
  });

  it('parses agent and fleet fix routes safely even with malformed percent-encoding', () => {
    expect(parseSignalFixRoute({ agent: 'a', links: { fix_route: '/agents/my%20bot/eval-runs?compare=r1,r2' } })).toEqual({
      kind: 'agent',
      agent: 'my bot',
      segment: 'eval-runs',
      params: { compare: 'r1,r2' },
    });
    expect(parseSignalFixRoute({ agent: 'ops', links: { fix_route: '/groups/substrate/acme%2Ffleet' } })).toEqual({
      kind: 'fleet',
      agent: 'ops',
      segment: null,
      target: 'substrate',
      fleet: 'acme/fleet',
      params: {},
    });
    expect(parseSignalFixRoute({ agent: 'a', links: { fix_route: '/agents/%E0%A4%A/monitoring' } })).toEqual({
      kind: 'agent',
      agent: '%E0%A4%A',
      segment: 'monitoring',
      params: {},
    });
  });

  it('picks the highest-priority open admitted attention signal for an agent, skipping approvals and unadmitted items', () => {
    const signals: SignalRecord[] = [
      sig({ id: 'unadmitted', kind: 'deploy.failed', category: 'deploy', admitted_to_attention: false }),
      sig({ id: 'resolved', kind: 'deploy.failed', category: 'deploy', state: 'resolved' }),
      sig({ id: 'approval', kind: 'approvals.waiting', category: 'governance' }),
      sig({ id: 'other-agent', agent: 'other', kind: 'deploy.failed', category: 'deploy' }),
      sig({ id: 'lat', kind: 'cloud-monitoring.alert', evidence: { metric: 'latency_p95' }, severity: 'critical' }),
      sig({ id: 'err', kind: 'cloud-monitoring.alert', evidence: { metric: 'error_rate' }, severity: 'high' }),
    ];
    expect(leadAttentionSignal(signals, 'billing')?.id).toBe('err');
  });
});
