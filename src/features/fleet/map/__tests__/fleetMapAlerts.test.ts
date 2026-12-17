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

// A firing Cloud Monitoring alert makes an agent's square an issue that names itself,
// as the retired fixture `production.alert` once did.
import { describe, expect, it } from 'vitest';
import type { AgentRow, SignalRecord } from '../../../../hub/index.ts';
import { fleetMapColumns, fleetMapOrder } from '../../../../platform/fleet/fleetMapModel.ts';
import { firingAlertsByAgent } from '../../../../platform/signals/firingAlerts.ts';

const row = (r: Partial<AgentRow>): AgentRow => ({ agent: 'a', target: 'cloud_run', where: 'p / r', state: 'serving', you_can: ['view'], stage: 'Prod', ...r });

const alert = (over: Partial<SignalRecord>): SignalRecord => ({
  id: 'alert',
  agent: 'shipping_options_agent',
  category: 'reliability',
  kind: 'cloud-monitoring.alert',
  severity: 'high',
  title: 'Error rate 12.0% exceeds 5% alert',
  reason: 'Error rate is over the 5% alert',
  evidence: { metric: 'error_rate', value: 0.12, threshold: 0.05 },
  links: { fix_route: '/agents/shipping_options_agent/monitoring' },
  source: 'cloud_monitoring',
  first_seen: '2026-11-24T10:00:00Z',
  last_seen: '2026-11-24T10:00:00Z',
  state: 'open',
  admitted_to_attention: true,
  ...over,
});

describe('[fleet alert issue]', () => {
  it('keeps each agent’s most severe open Cloud Monitoring alert', () => {
    const alerts = firingAlertsByAgent([
      alert({ id: 'high' }),
      alert({ id: 'crit', severity: 'critical' }),
      alert({ id: 'closed', agent: 'quiet_agent', state: 'resolved' }),
      alert({ id: 'deploy', agent: 'deploy_agent', kind: 'deploy.failed' }),
    ]);
    expect([...alerts.keys()]).toEqual(['shipping_options_agent']);
    expect(alerts.get('shipping_options_agent')?.id).toBe('crit');
  });

  it('makes the square an issue that names the error rate, in its stage blue', () => {
    const rows = [row({ agent: 'shipping_options_agent' }), row({ agent: 'calm_agent' })];
    const alerts = firingAlertsByAgent([alert({})]);
    const squares = fleetMapColumns(rows, 'lifecycle', { alerts }).flatMap((c) => c.squares);
    const hot = squares.find((s) => s.agent === 'shipping_options_agent')!;
    expect(hot.health).toBe('error');
    expect(hot.reason).toBe('Error rate 12.0%');
    expect(squares.find((s) => s.agent === 'calm_agent')!.health).toBe('healthy');

    const entry = fleetMapOrder(rows, { alerts }).find((e) => e.kind === 'agent' && e.agent === 'shipping_options_agent');
    expect(entry && 'health' in entry ? entry.health : null).toBe('error');
  });

  it('names a non-error alert by its own title', () => {
    const rows = [row({ agent: 'address_validator' })];
    const alerts = firingAlertsByAgent([alert({ agent: 'address_validator', title: 'p95 latency 9.8 s exceeds 8.0 s SLO', evidence: { metric: 'latency_p95', value: 9800 } })]);
    const sq = fleetMapColumns(rows, 'lifecycle', { alerts }).flatMap((c) => c.squares)[0];
    expect(sq.reason).toBe('p95 latency 9.8 s exceeds 8.0 s SLO');
  });
});
