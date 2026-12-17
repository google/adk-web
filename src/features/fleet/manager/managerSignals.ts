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
 * Pure, synchronous, zero-waterfall fleet signal helpers for Manager pages and `navBadges`.
 *
 * Operates directly on `AgentRow[]` (`agents-list/v1`) and `SignalRecord[]` (`signals/v1`), never
 * parsing `details` labels or running regex classifiers over `row.attention`.
 */
import type { AgentRow, SignalRecord } from '../../../hub/types.ts';
import { envTierRoleOf } from '../../../platform/fleet/agentDeploymentsModel.ts';
import { isListedAgentRow, isServingRow, isShadowAgentRow, isUnlistedAgentRow } from '../../../platform/fleet/fleetFacts.ts';
import { rowInTeam, type Team } from '../../../platform/navigation/scopeGroups.ts';

/** Listed agent row predicate: delegates to canonical `isListedAgentRow` in `platform/fleet/fleetFacts.ts`. */
export const isManagerListedRow = isListedAgentRow;

export { isShadowAgentRow };

const shadowRowPriority = (row: AgentRow): number => {
  if (isUnlistedAgentRow(row)) return 0;
  if (isServingRow(row) && envTierRoleOf(row) === 'prod') return 1;
  if (isServingRow(row)) return 2;
  return 3;
};

/**
 * Unlisted or unregistered shadow agent rows (`isShadowAgentRow`) in `rows`, deduplicated to one representative row per
 * distinct agent (matching Fleet Map and All Agents) and sorted by agent name.
 */
export function shadowAgentRows(rows: readonly AgentRow[]): AgentRow[] {
  const byAgent = new Map<string, AgentRow>();
  for (const row of rows) {
    if (!isShadowAgentRow(row)) continue;
    const prev = byAgent.get(row.agent);
    if (!prev || shadowRowPriority(row) < shadowRowPriority(prev)) {
      byAgent.set(row.agent, row);
    }
  }
  return [...byAgent.values()].sort((a, b) => a.agent.localeCompare(b.agent));
}

/** True when at least one shadow agent row (`isShadowAgentRow`) exists in `rows`. */
export function hasShadowAgents(rows: readonly AgentRow[]): boolean {
  return rows.some(isShadowAgentRow);
}

/** True when a `signals/v1` record is active (`open` or `acknowledged`). */
export const isActiveSignal = (signal: SignalRecord): boolean =>
  signal.state === 'open' || signal.state === 'acknowledged';

const inAgentScope = (signal: SignalRecord, scopedAgents?: ReadonlySet<string>): boolean =>
  !scopedAgents || scopedAgents.has(signal.agent);

/** Active firing alert or failed/missing deploy signal from `signals/v1`. */
const isFiringAlertSignal = (signal: SignalRecord): boolean =>
  isActiveSignal(signal) &&
  (signal.kind === 'cloud-monitoring.alert' ||
    signal.kind.endsWith('.alert') ||
    signal.category === 'deploy' ||
    signal.kind.endsWith('.attention'));

export function firingAlertSignals(
  signals: readonly SignalRecord[],
  scopedAgents?: ReadonlySet<string>,
): SignalRecord[] {
  return signals.filter((s) => inAgentScope(s, scopedAgents) && isFiringAlertSignal(s));
}

/** Active budget breach signal (`budget.breach` or `budget.threshold`) from `signals/v1`. */
const isBudgetBreachSignal = (signal: SignalRecord): boolean =>
  isActiveSignal(signal) && (signal.kind === 'budget.breach' || signal.kind === 'budget.threshold');

export function overBudgetSignals(
  signals: readonly SignalRecord[],
  scopedAgents?: ReadonlySet<string>,
): SignalRecord[] {
  return signals.filter((s) => inAgentScope(s, scopedAgents) && isBudgetBreachSignal(s));
}

/** Active spend spike signal (`spend.spike`) from `signals/v1`. */
const isSpendSpikeSignal = (signal: SignalRecord): boolean =>
  isActiveSignal(signal) && signal.kind === 'spend.spike';

export function spendSpikeSignals(
  signals: readonly SignalRecord[],
  scopedAgents?: ReadonlySet<string>,
): SignalRecord[] {
  return signals.filter((s) => inAgentScope(s, scopedAgents) && isSpendSpikeSignal(s));
}

/** Active security signal (`category === 'security'`) from `signals/v1`. */
const isSecuritySignal = (signal: SignalRecord): boolean =>
  isActiveSignal(signal) && signal.category === 'security';

export function securitySignals(
  signals: readonly SignalRecord[],
  scopedAgents?: ReadonlySet<string>,
): SignalRecord[] {
  return signals.filter((s) => inAgentScope(s, scopedAgents) && isSecuritySignal(s));
}

/** Active governance model-policy signal from `signals/v1`. */
const isUnapprovedModelSignal = (signal: SignalRecord): boolean =>
  isActiveSignal(signal) &&
  signal.category === 'governance' &&
  (signal.kind === 'model.unapproved' ||
    signal.kind === 'governance.unapproved_model' ||
    signal.kind === 'policy.unapproved_model' ||
    signal.kind.includes('model') ||
    signal.evidence?.metric === 'model');

export function unapprovedModelSignals(
  signals: readonly SignalRecord[],
  scopedAgents?: ReadonlySet<string>,
): SignalRecord[] {
  return signals.filter((s) => inAgentScope(s, scopedAgents) && isUnapprovedModelSignal(s));
}

interface ManagerNavSignals {
  firingAlerts: number;
  hasFiringAlerts: boolean;
  overBudget: number;
  hasOverBudget: boolean;
  shadowAgents: number;
  hasShadowAgents: boolean;
}

/**
 * Computes all three Manager nav badge signals (Alerts, Cost, Agent Registry) in one team-scoped helper.
 */
export function managerNavSignals(
  rows: readonly AgentRow[],
  team?: Team | null,
  signals: readonly SignalRecord[] = [],
): ManagerNavSignals {
  const scoped = team ? rows.filter((r) => rowInTeam(r, team)) : rows;
  const listed = scoped.filter(isManagerListedRow);
  const scopedAgents = team || listed.length > 0 ? new Set(listed.map((r) => r.agent)) : undefined;
  const alerts = firingAlertSignals(signals, scopedAgents);
  const over = overBudgetSignals(signals, scopedAgents);
  const shadow = shadowAgentRows(scoped);
  return {
    firingAlerts: alerts.length,
    hasFiringAlerts: alerts.length > 0,
    overBudget: over.length,
    hasOverBudget: over.length > 0,
    shadowAgents: shadow.length,
    hasShadowAgents: shadow.length > 0,
  };
}
