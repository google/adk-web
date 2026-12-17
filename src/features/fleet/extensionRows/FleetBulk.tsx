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
 * Suspend or end several agents at once from Manager's table of one fleet. An extension marks an action on an agent's
 * own row `entry: manager` with `bulk` wording for the people who may take it from Manager; the table then lets such a
 * person pick agents, and a bar runs the action once per agent through route 18, three at a time, so the extension
 * still checks each. Nothing here knows which actions exist: the bar offers what the picked agents' own lists mark.
 *
 *   - The checkboxes show only in Manager, when the fleet's own list holds a Manager action (the person acts here as
 *     a manager) and for an agent the person can do more than view; each picked agent's list is read when it is picked.
 *   - The bar says how many are picked and how many the filters hide, offers the actions the lists mark, and clears.
 *   - The confirm names the agents, says the extension's wording once, how many are skipped (an agent whose list lacks
 *     the action) and the spend against the budgets; a destructive action's confirm is the danger one.
 *   - A run shows progress and ends in one line, or lists each agent that failed with the hub's reason.
 */
import React, { useMemo, useState } from 'react';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../ui/foundation/Button.tsx';
import { cn } from '../../../lib/utils.ts';
import { ACC_TEXT_ACTION } from '../../../ui/shared/hoverInk.ts';
import { createKeyCounter } from '../../../ui/shared/listKey.ts';
import type { AgentRow } from '../../../hub/index.ts';
import { useHubClient } from '../../../platform/query/index.ts';
import { ADK_TONAL_ON_DIALOG, FormDialog } from '../../../platform/shared/fields.tsx';
import { useCapabilities } from '../../../platform/shared/capabilitiesStore.ts';
import { useMode } from '../../../platform/shared/mode.ts';
import { actionFailure } from '../../../platform/fleet/agentActionsModel.ts';
import { actionsQuery, refreshAfterAction } from '../../../platform/fleet/AgentActions.tsx';
import { bulkConfirmLines, bulkOptions, bulkSettled, isPickable, planBulk, runBulk, type BulkPlan, type PickedRow } from './bulkActionsModel.ts';
import {
  ACC_BULK_BAR_LABEL,
  ACC_BULK_CHECKING,
  ACC_BULK_CLEAR,
  ACC_BULK_DISMISS,
  BUTTON_CANCEL,
  accBulkConfirm,
  accBulkDone,
  accBulkFailure,
  accBulkHidden,
  accBulkPartial,
  accBulkProgress,
  accBulkSelected,
  accBulkTitle,
} from '../../../copy.ts';

const ID = 'adk-fleet-bulk';

interface Result {
  tone: 'ok' | 'error';
  text: string;
  failures: string[];
}

interface Running {
  doing: string;
  done: number;
  total: number;
}

export interface FleetBulk {
  /** Manager, and the person acts here as a manager: the table draws its checkboxes. */
  enabled: boolean;
  /** Whether the agent's row can be picked. */
  pickable: (agent: string) => boolean;
  selected: ReadonlySet<string>;
  running: boolean;
  toggle: (agent: string, on: boolean) => void;
  /** Picks or clears every agent of `agents` that can be picked. */
  setAll: (agents: readonly string[], on: boolean) => void;
  /** Escape clears the picks, for a keydown on the table and the bar (never on the dialog). */
  onKeyDown: (e: React.KeyboardEvent) => void;
  /** The bar and the last run's result, above the table. */
  bar: React.ReactNode;
  /** The confirm, outside the table's keydown handler. */
  dialog: React.ReactNode;
}

/**
 * `fleetRow` is the group's own row, `rows` the group's agents, `visible` the agents the table shows now (filters
 * applied), for the count of picks they hide.
 */
export function useFleetBulk({ fleetRow, rows, visible }: { fleetRow: AgentRow | null; rows: readonly AgentRow[]; visible: readonly string[] }): FleetBulk {
  const client = useHubClient();
  const { mode } = useMode();
  const caps = useCapabilities();
  const queryClient = useQueryClient();
  const [picks, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [plan, setPlan] = useState<BulkPlan | null>(null);
  const [running, setRunning] = useState<Running | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  const byAgent = useMemo(() => new Map(rows.filter(isPickable).map((r) => [r.agent, r])), [rows]);
  const manager = mode === 'manager';
  const reaches = (row: AgentRow) => caps.canRunExtensionAction(row.extension, 'manager');

  // The person acts here as a manager when the fleet's own list holds an action for Manager.
  const [fleetList] = useQueries({
    queries: [
      {
        ...actionsQuery(fleetRow?.agent ?? '', fleetRow?.target ?? '', fleetRow?.fleet ?? '', fleetRow?.approvals_waiting, client),
        enabled: manager && !!fleetRow?.fleet && reaches(fleetRow),
      },
    ],
  });
  const enabled = manager && !!fleetList.data?.actions.some((a) => a.entry === 'manager' && caps.canRunExtensionAction(a.extension, a));

  // A pick whose agent left the list (ended, or the fleet re-read) counts for nothing.
  const selected = useMemo(() => new Set([...picks].filter((a) => byAgent.has(a))), [picks, byAgent]);

  const pickedRows = useMemo(() => [...selected].flatMap((a) => (byAgent.has(a) ? [byAgent.get(a)!] : [])), [selected, byAgent]);
  const lists = useQueries({
    queries: pickedRows.map((r) => ({
      ...actionsQuery(r.agent, r.target, r.fleet, r.approvals_waiting, client),
      enabled: enabled && reaches(r),
    })),
  });
  const picked: PickedRow[] = pickedRows.map((row, i) => {
    const query = lists[i];
    if (query?.isError) return { row, actions: null };
    if (!query?.data) return { row, actions: reaches(row) ? undefined : null };
    return { row, actions: query.data.actions.filter((a) => a.result !== 'job' && a.extension === row.extension && caps.canRunExtensionAction(a.extension, a)) };
  });
  const settled = bulkSettled(picked);
  const options = settled ? bulkOptions(picked) : [];
  const hidden = pickedRows.filter((r) => !visible.includes(r.agent)).length;

  const clear = () => setSelected(new Set());
  const start = async (current: BulkPlan) => {
    const { option, targets } = current;
    setPlan(null);
    setResult(null);
    setRunning({ doing: option.doing, done: 0, total: targets.length });
    const run = await runBulk(
      targets,
      async ({ row, action }) => {
        // The person confirmed a destructive action for every agent in the bulk confirm.
        await client.runAgentAction(row.agent, action.id, {}, { target: row.target, fleet: row.fleet }, undefined, { confirmed: action.destructive });
      },
      (done) => setRunning((cur) => (cur ? { ...cur, done } : cur)),
    );
    // Every agent's state may have moved, a failed one included (a timeout may still have run).
    for (const { row } of targets) refreshAfterAction(queryClient, row.agent, row.fleet, false);
    if (targets[0]) refreshAfterAction(queryClient, targets[0].row.agent, targets[0].row.fleet, true); // one agents refresh for the run
    const succeeded = new Set(run.succeeded.map((t) => t.row.agent));
    setSelected(new Set([...selected].filter((a) => !succeeded.has(a))));
    setRunning(null);
    const failures = run.failed.map(({ item, error }) => accBulkFailure(item.row.agent, actionFailure(error, item.action, item.row.agent).message));
    setResult(
      failures.length
        ? { tone: 'error', text: accBulkPartial(option.title, run.succeeded.length, targets.length), failures }
        : { tone: 'ok', text: accBulkDone(option.title, targets.length), failures: [] },
    );
  };

  const busy = running !== null;
  const bar =
    selected.size > 0 || busy || result ? (
      <div className="sticky top-0 z-10 flex flex-col gap-2">
        {(selected.size > 0 || busy) && (
          <div
            id={ID}
            role="toolbar"
            aria-label={ACC_BULK_BAR_LABEL}
            className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-large bg-ui-surface-dim px-4 py-2"
          >
            <span id={`${ID}-count`} role="status" className="body-medium text-ui-on-surface">
              {running ? accBulkProgress(running.doing, running.done, running.total) : accBulkSelected(selected.size)}
            </span>
            {hidden > 0 && !busy && (
              <span id={`${ID}-hidden`} className="body-small text-ui-on-surface-variant">
                {accBulkHidden(hidden)}
              </span>
            )}
            {!settled && !busy && (
              <span id={`${ID}-checking`} className="body-small text-ui-on-surface-variant">
                {ACC_BULK_CHECKING}
              </span>
            )}
            <span className="flex flex-wrap items-center gap-2">
              {options.map((o) => (
                <Button
                  key={`${o.extension}/${o.id}`}
                  id={`${ID}-${o.id}`}
                  type="button"
                  variant="on-surface"
                  size="ui-small"
                  disabled={busy}
                  className={cn(o.destructive && '!text-ui-error')}
                  onClick={() => setPlan(planBulk(o, picked))}
                >
                  {o.title}
                </Button>
              ))}
              <Button id={`${ID}-clear`} type="button" variant="on-surface" size="ui-small" disabled={busy} onClick={clear}>
                {ACC_BULK_CLEAR}
              </Button>
            </span>
          </div>
        )}
        {result && !busy && (
          <div id={`${ID}-result`} role={result.tone === 'error' ? 'alert' : 'status'} className="flex flex-col gap-1 body-small">
            <p className={result.tone === 'error' ? 'text-ui-error' : 'text-ui-on-surface-variant'}>
              {result.text}{' '}
              <button id={`${ID}-dismiss`} type="button" onClick={() => setResult(null)} className={cn(ACC_TEXT_ACTION, '!h-6 mx-0 body-small')}>
                {ACC_BULK_DISMISS}
              </button>
            </p>
            {result.failures.length > 0 && (
              <ul className="list-disc pl-5 text-ui-on-surface-variant">
                {result.failures.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    ) : null;

  return {
    enabled,
    pickable: (agent) => byAgent.has(agent),
    selected,
    running: busy,
    toggle: (agent, on) => {
      const next = new Set(selected);
      if (on && byAgent.has(agent)) next.add(agent);
      else next.delete(agent);
      setSelected(next);
    },
    setAll: (agents, on) => {
      const next = new Set(selected);
      for (const a of agents) if (byAgent.has(a)) (on ? next.add(a) : next.delete(a));
      setSelected(next);
    },
    onKeyDown: (e) => {
      if (e.key !== 'Escape' || busy || e.defaultPrevented || selected.size === 0) return;
      clear();
    },
    bar,
    dialog: plan ? <BulkConfirm plan={plan} onCancel={() => setPlan(null)} onConfirm={() => void start(plan)} /> : null,
  };
}

const BulkConfirm: React.FC<{ plan: BulkPlan; onCancel: () => void; onConfirm: () => void }> = ({ plan, onCancel, onConfirm }) => {
  const { option, targets } = plan;
  const id = `${ID}-confirm`;
  const keyOf = createKeyCounter();
  return (
    <FormDialog
      id={id}
      open
      onClose={onCancel}
      width={420}
      title={accBulkTitle(option.title, targets.length)}
      lead={bulkConfirmLines(plan).map((line) => (
        <p key={keyOf(line)}>{line}</p>
      ))}
      onSubmit={onConfirm}
      actions={
        <>
          <Button id={`${id}-cancel`} type="button" variant="on-surface" size="ui-small" onClick={onCancel}>
            {BUTTON_CANCEL}
          </Button>
          <Button
            id={`${id}-confirm`}
            type="submit"
            // A destructive confirm is the error-filled variant, its label on the surface (white in light, #1f1f1f in dark),
            // with the variant's own state layers and disabled state.
            variant={option.destructive ? 'destructive' : 'tonal-kit'}
            size="ui-small"
            className={option.destructive ? undefined : ADK_TONAL_ON_DIALOG}
          >
            {accBulkConfirm(option.title, targets.length)}
          </Button>
        </>
      }
    >
      {null}
    </FormDialog>
  );
};
