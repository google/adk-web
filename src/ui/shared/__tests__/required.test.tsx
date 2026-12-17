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

// Guards the required-action model (adapted to a pure model a host feeds): items order
// worst first, "done" is the Needs attention todo's own store (same keys), so a tick anywhere clears every level, and a
// spot stands while its item is open. Ported from the original accRequired test; its sample-fleet, policy and gear-option cases
// are not ported (no sample data here; the gear option belongs to the gear registry).
import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { resetAttentionDone, useAttentionDone } from '../../../platform/fleet/attentionDone.ts';
import {
  SEVERITY_RANK,
  markRequiredDone,
  openRequired,
  orderRequired,
  requiredAtSpot,
  undoRequiredDone,
  useRequired,
  worstSeverityOf,
  type RequiredItem,
} from '../../../platform/fleet/required.ts';

const ITEMS: RequiredItem[] = [
  { id: 'billing_assistant:evals', severity: 'needs', reason: 'Close the eval gap', page: 'eval-runs', spot: 'eval-runs:gap', agent: 'billing_assistant' },
  { id: 'support_agent:errors', severity: 'warning', reason: 'Error rate over the alert', page: 'monitoring', spot: 'monitoring:error-rate', agent: 'support_agent' },
  { id: 'support_agent:deploy', severity: 'error', reason: 'Fix the failed deploy', page: 'deployments', spot: 'deployments:failed', agent: 'support_agent' },
  { id: 'inventory_agent:errors', severity: 'warning', reason: 'Error rate over the alert', page: 'monitoring', spot: 'monitoring:error-rate', agent: 'inventory_agent' },
];

beforeEach(() => {
  resetAttentionDone();
});

describe('the pure model', () => {
  it('orders worst first, keeping the host order within a severity', () => {
    expect(orderRequired(ITEMS).map((x) => x.id)).toEqual(['support_agent:deploy', 'support_agent:errors', 'inventory_agent:errors', 'billing_assistant:evals']);
    const ranks = orderRequired(ITEMS).map((x) => SEVERITY_RANK[x.severity]);
    expect(ranks).toEqual([...ranks].sort((p, q) => p - q));
  });

  it('picks the worst severity, and none for no items', () => {
    expect(worstSeverityOf(ITEMS)).toBe('error');
    expect(worstSeverityOf(ITEMS.filter((x) => x.severity !== 'error'))).toBe('warning');
    expect(worstSeverityOf([])).toBeUndefined();
  });

  it('drops done items, and finds the worst open one at a spot', () => {
    const done = new Set(['support_agent:errors']);
    expect(openRequired(ITEMS, done).map((x) => x.id)).not.toContain('support_agent:errors');
    expect(requiredAtSpot(ITEMS, done, 'monitoring:error-rate')?.id).toBe('inventory_agent:errors');
    expect(requiredAtSpot(ITEMS, new Set(), 'logs:alerts')).toBeNull();
  });
});

describe('done: the Needs attention todo store', () => {
  it('a Mark done here is the todo tick, and the todo tick clears here (one store)', () => {
    const { result } = renderHook(() => ({ trail: useRequired(ITEMS), todo: useAttentionDone() }));
    expect(result.current.trail.open).toHaveLength(4);
    act(() => result.current.trail.markDone('support_agent:deploy'));
    expect(result.current.todo.done.has('support_agent:deploy')).toBe(true);
    expect(result.current.trail.open.map((x) => x.id)).not.toContain('support_agent:deploy');
    act(() => result.current.todo.markDone('billing_assistant:evals'));
    expect(result.current.trail.open.map((x) => x.id)).toEqual(['support_agent:errors', 'inventory_agent:errors']);
    expect(result.current.trail.lastDone).toBe('billing_assistant:evals');
  });

  it('undo brings back the one named, or the last one ticked', () => {
    const { result } = renderHook(() => useRequired(ITEMS));
    act(() => {
      markRequiredDone('support_agent:deploy');
      markRequiredDone('support_agent:errors');
    });
    expect(result.current.open).toHaveLength(2);
    act(() => undoRequiredDone('support_agent:deploy'));
    expect(result.current.open.map((x) => x.id)).toContain('support_agent:deploy');
    act(() => undoRequiredDone());
    expect(result.current.open).toHaveLength(4);
  });
});
