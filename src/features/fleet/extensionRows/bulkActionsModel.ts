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
 * Pure rules for picking several agents in Manager and running one action on each (an action the extension marks
 * `entry: manager` with `bulk`, on an agent row). Core adds no route: each agent runs the single-agent action through
 * route 18, so the extension still checks every one. The model decides which actions the bar offers, whom a plan
 * targets and skips, the confirm's words and how a run goes (a few at a time, every failure kept with its error).
 */
import type { AgentActionSpec, AgentRow } from '../../../hub/index.ts';
import { formatUsd } from '../manager/managerModel.ts';
import {
  accBulkNames,
  accBulkSkipped,
  accBulkSpend,
  accBulkSpendNoBudget,
} from '../../../copy.ts';

export type BulkRow = AgentRow & { fleet: string };

/** An agent picked, with its own list of actions: `undefined` while it is read, `null` when it could not be read. */
export interface PickedRow {
  row: BulkRow;
  actions: readonly AgentActionSpec[] | null | undefined;
}

/** How many run at once: each is a hook that opens its own connection to the fleet. */
export const BULK_CONCURRENCY = 3;
const NAMED = 5;

/**
 * A row the person may pick: an extension's agent (not the fleet's own row) the person can do more than view. The
 * extension's own list decides what each may take, so a picked row it offers nothing is skipped.
 */
export const isPickable = (row: AgentRow): row is BulkRow =>
  !!row.fleet && row.kind !== 'group' && row.kind !== 'fleet' && row.you_can.some((a) => a !== 'view');

/** An action ACC's bar may run on several agents: marked manager, with its bulk wording. */
export const isBulkAction = (action: AgentActionSpec): boolean =>
  action.entry === 'manager' && !!action.bulk && action.kind !== 'approval' && action.result !== 'info';

export interface BulkOption {
  id: string;
  extension: string;
  title: string;
  destructive: boolean;
  /** The action as it runs, for progress; the title when the extension says none. */
  doing: string;
}

const optionKey = (o: { extension: string; id: string }) => `${o.extension}\u0000${o.id}`;

/** Whether every picked agent's list has been read (or failed). */
export const bulkSettled = (picked: readonly PickedRow[]): boolean => picked.every((p) => p.actions !== undefined);

/** The actions the bar offers: those any picked agent lists, a plain one before a destructive one. */
export function bulkOptions(picked: readonly PickedRow[]): BulkOption[] {
  const found = new Map<string, BulkOption>();
  for (const { actions } of picked) {
    for (const action of actions ?? []) {
      if (!isBulkAction(action) || found.has(optionKey(action))) continue;
      found.set(optionKey(action), { id: action.id, extension: action.extension, title: action.title, destructive: action.destructive, doing: action.bulk?.doing ?? action.title });
    }
  }
  return [...found.values()].sort((a, b) => Number(a.destructive) - Number(b.destructive));
}

export interface BulkPlan {
  option: BulkOption;
  targets: { row: BulkRow; action: AgentActionSpec }[];
  /** Picked agents whose own list doesn't offer the action (or couldn't be read). */
  skipped: BulkRow[];
}

export function planBulk(option: BulkOption, picked: readonly PickedRow[]): BulkPlan {
  const targets: BulkPlan['targets'] = [];
  const skipped: BulkRow[] = [];
  for (const { row, actions } of picked) {
    const action = actions?.find((a) => isBulkAction(a) && optionKey(a) === optionKey(option));
    if (action) targets.push({ row, action });
    else skipped.push(row);
  }
  return { option, targets, skipped };
}

/** Up to five names, then how many more. */
export const nameList = (names: readonly string[]): string => accBulkNames(names.slice(0, NAMED).join(', '), Math.max(0, names.length - NAMED));

/** The confirm's lines under its title: the agents, the extension's wording once, what is skipped, and the spend. */
export function bulkConfirmLines(plan: BulkPlan): string[] {
  const lines = [`${nameList(plan.targets.map((t) => t.row.agent))}.`];
  const wording = plan.targets[0]?.action.bulk?.confirm;
  if (wording) lines.push(wording);
  if (plan.skipped.length) lines.push(accBulkSkipped(plan.option.title, plan.skipped.length));
  const figures = plan.targets.flatMap((t) => (t.action.bulk ? [t.action.bulk] : []));
  if (figures.some((f) => f.spent_usd !== undefined)) {
    const spent = figures.reduce((sum, f) => sum + (f.spent_usd ?? 0), 0);
    const budget = figures.reduce((sum, f) => sum + (f.budget_usd ?? 0), 0);
    lines.push(budget > 0 ? accBulkSpend(formatUsd(spent), formatUsd(budget)) : accBulkSpendNoBudget(formatUsd(spent)));
  }
  return lines;
}

export interface BulkRun<T> {
  succeeded: T[];
  failed: { item: T; error: unknown }[];
}

/**
 * Runs `run` on each item, `BULK_CONCURRENCY` at a time, to the end whatever fails. `onDone` gets the count finished
 * after each one, for the bar's progress.
 */
export async function runBulk<T>(items: readonly T[], run: (item: T) => Promise<void>, onDone?: (done: number) => void): Promise<BulkRun<T>> {
  const queue = [...items];
  const result: BulkRun<T> = { succeeded: [], failed: [] };
  let done = 0;
  const worker = async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
      try {
        await run(item);
        result.succeeded.push(item);
      } catch (error) {
        result.failed.push({ item, error });
      }
      onDone?.(++done);
    }
  };
  await Promise.all(Array.from({ length: Math.min(BULK_CONCURRENCY, queue.length) }, worker));
  return result;
}
