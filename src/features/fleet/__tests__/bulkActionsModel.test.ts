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

// The pure rules of picking several agents in Manager: which actions the bar offers, who a plan targets and skips,
// the confirm's words, and a run that goes a few at a time and reports each failure.
import { describe, expect, it } from 'vitest';
import type { AgentActionSpec, AgentRow } from '../../../hub/index.ts';
import {
  bulkConfirmLines,
  bulkOptions,
  bulkSettled,
  isBulkAction,
  isPickable,
  nameList,
  planBulk,
  runBulk,
  type PickedRow,
} from '../extensionRows/bulkActionsModel.ts';

const FLEET = 'proj/zone/cluster/ns';
const agentRow = (agent: string, over: Partial<AgentRow> = {}): AgentRow & { fleet: string } => ({
  agent,
  target: 'substrate',
  extension: 'substrate',
  where: FLEET,
  fleet: FLEET,
  state: 'awake',
  you_can: ['view', 'chat'],
  stage: 'Dev',
  kind: 'actor',
  ...over,
});

const spec = (over: Partial<AgentActionSpec>): AgentActionSpec => ({ extension: 'substrate', id: 'open', title: 'Open', destructive: false, result: 'state', params: [], ...over });
const SUSPEND = spec({ id: 'suspend', title: 'Suspend', entry: 'manager', bulk: { confirm: 'Each keeps its workspace.', doing: 'Suspending' } });
const END = (spent?: number, budget?: number) =>
  spec({ id: 'end', title: 'End', destructive: true, confirm: 'End x?', entry: 'manager', bulk: { confirm: 'It cannot be undone.', ...(spent === undefined ? {} : { spent_usd: spent }), ...(budget === undefined ? {} : { budget_usd: budget }) } });
const PLAIN_SUSPEND = spec({ id: 'suspend', title: 'Suspend' });

const picked = (...entries: [string, readonly AgentActionSpec[] | null | undefined][]): PickedRow[] => entries.map(([agent, actions]) => ({ row: agentRow(agent), actions }));

describe('which rows can be picked', () => {
  it('is an agent the person can do more than view, never the fleet row or one they only view', () => {
    expect(isPickable(agentRow('ann'))).toBe(true);
    expect(isPickable(agentRow('bob', { you_can: ['view'] }))).toBe(false);
    expect(isPickable(agentRow('fleet', { kind: 'fleet', you_can: ['view', 'chat'] }))).toBe(false);
    expect(isPickable(agentRow('fleet', { kind: 'group', you_can: ['view', 'chat'] }))).toBe(false);
    expect(isPickable({ ...agentRow('ann'), fleet: undefined } as unknown as AgentRow)).toBe(false);
  });
});

describe('a bulk action', () => {
  it('is marked manager and carries its bulk wording, and is neither an approval nor an info action', () => {
    expect(isBulkAction(SUSPEND)).toBe(true);
    expect(isBulkAction(PLAIN_SUSPEND)).toBe(false);
    expect(isBulkAction({ ...SUSPEND, entry: 'builder' })).toBe(false);
    expect(isBulkAction({ ...SUSPEND, kind: 'approval' })).toBe(false);
    expect(isBulkAction({ ...SUSPEND, result: 'info' })).toBe(false);
  });

  it('is offered by the union of the picked agents, the plain action first and the destructive one last', () => {
    const rows = picked(['a', [END(), SUSPEND]], ['b', [END()]]);
    expect(bulkOptions(rows).map((o) => [o.id, o.title, o.destructive])).toEqual([
      ['suspend', 'Suspend', false],
      ['end', 'End', true],
    ]);
  });

  it('is not offered from an unmarked action, or from a list not read yet', () => {
    expect(bulkOptions(picked(['a', [PLAIN_SUSPEND]], ['b', undefined], ['c', null]))).toEqual([]);
    expect(bulkSettled(picked(['a', [SUSPEND]], ['b', undefined]))).toBe(false);
    expect(bulkSettled(picked(['a', [SUSPEND]], ['b', null]))).toBe(true);
  });
});

describe('a plan', () => {
  it('targets only the agents whose own list offers the action and counts the rest as skipped', () => {
    const rows = picked(['awake1', [SUSPEND, END()]], ['asleep', [END()]], ['awake2', [SUSPEND, END()]], ['unread', null]);
    const [suspend] = bulkOptions(rows);
    const plan = planBulk(suspend, rows);
    expect(plan.targets.map((t) => t.row.agent)).toEqual(['awake1', 'awake2']);
    expect(plan.skipped.map((r) => r.agent)).toEqual(['asleep', 'unread']);
  });

  it('targets every picked agent for an action all of them list', () => {
    const rows = picked(['a', [END(1, 5)]], ['b', [END(2, 5)]]);
    const plan = planBulk(bulkOptions(rows)[0], rows);
    expect(plan.targets).toHaveLength(2);
    expect(plan.skipped).toEqual([]);
  });
});

describe('the confirm', () => {
  const plan = (rows: PickedRow[], id: string) => planBulk(bulkOptions(rows).find((o) => o.id === id)!, rows);

  it('names up to five agents, then how many more', () => {
    expect(nameList(['a', 'b'])).toBe('a, b');
    expect(nameList(['a', 'b', 'c', 'd', 'e'])).toBe('a, b, c, d, e');
    expect(nameList(['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toBe('a, b, c, d, e and 2 more');
  });

  it("says Suspend's wording once and how many it skips, with no spend", () => {
    const rows = picked(['a', [SUSPEND]], ['b', [END()]], ['c', [END()]]);
    expect(bulkConfirmLines(plan(rows, 'suspend'))).toEqual([
      'a.',
      'Each keeps its workspace.',
      'Suspend isn\u2019t offered for 2 selected agents right now, so they are skipped.',
    ]);
  });

  it('says the skipped agent in the singular', () => {
    const rows = picked(['a', [SUSPEND]], ['b', [END()]]);
    expect(bulkConfirmLines(plan(rows, 'suspend'))[2]).toBe('Suspend isn\u2019t offered for 1 selected agent right now, so it is skipped.');
  });

  it('adds the total spent against the total of the budgets when an agent sends its spend', () => {
    const rows = picked(['a', [END(0.27, 5)]], ['b', [END(1.5, 10)]], ['c', [END(0.1)]]);
    expect(bulkConfirmLines(plan(rows, 'end'))).toEqual(['a, b, c.', 'It cannot be undone.', 'Together they have spent $1.87 of $15.00 in budgets.']);
  });

  it('says so when none of them has a budget, and says nothing of spend when none sends it', () => {
    expect(bulkConfirmLines(plan(picked(['a', [END(2)]], ['b', [END(0)]]), 'end'))[2]).toBe('Together they have spent $2.00. None of them has a budget.');
    expect(bulkConfirmLines(plan(picked(['a', [END()]]), 'end'))).toEqual(['a.', 'It cannot be undone.']);
  });
});

describe('a run', () => {
  const deferred = () => {
    let resolve!: () => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<void>((res, rej) => ((resolve = res), (reject = rej)));
    return { promise, resolve, reject };
  };
  const tick = () => new Promise((r) => setTimeout(r, 0));

  it('runs at most three at a time, starts the next as one finishes, and reports progress after each', async () => {
    const items = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    const gates = new Map(items.map((i) => [i, deferred()]));
    let inFlight = 0;
    let peak = 0;
    const started: string[] = [];
    const progress: number[] = [];
    const done = runBulk(
      items,
      async (item) => {
        started.push(item);
        peak = Math.max(peak, ++inFlight);
        await gates.get(item)!.promise;
        inFlight--;
      },
      (n) => progress.push(n),
    );
    await tick();
    expect(started).toEqual(['a', 'b', 'c']);
    gates.get('b')!.resolve();
    await tick();
    expect(started).toEqual(['a', 'b', 'c', 'd']);
    for (const g of gates.values()) g.resolve();
    const result = await done;
    expect(peak).toBe(3);
    expect(progress).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(result.succeeded).toEqual(expect.arrayContaining(items));
    expect(result.failed).toEqual([]);
  });

  it('goes on after a failure and gives each failed item with its error', async () => {
    const boom = new Error('refused');
    const result = await runBulk(['a', 'b', 'c', 'd'], async (item) => {
      if (item === 'b' || item === 'd') throw item === 'b' ? boom : 'plain';
    });
    expect(result.succeeded).toEqual(['a', 'c']);
    expect(result.failed).toEqual([
      { item: 'b', error: boom },
      { item: 'd', error: 'plain' },
    ]);
  });

  it('is done at once with nothing to run', async () => {
    expect(await runBulk([], async () => undefined)).toEqual({ succeeded: [], failed: [] });
  });
});
