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
 * Manager Home group: Fleet map.
 * Wraps `AdkFleetMap` over team-scoped Hub rows. Its title carries the agent total, open and folded, and the folded line
 * says how many agents have issues.
 */
import React from 'react';
import { accFoldedMapAttention } from '../../../../copy.ts';
import { FleetMap } from '../../map/FleetMap.tsx';
import { fleetMapOrder } from '../../../../platform/fleet/fleetMapModel.ts';
import { firingAlertsByAgent } from '../../../../platform/signals/firingAlerts.ts';
import { useManagerHomeData, type ManagerHomeData } from '../managerHomeContext.tsx';

export const FleetMapGroupBody: React.FC = () => {
  const { scope, evals } = useManagerHomeData();
  return <FleetMap rows={scope.scopedRows} evals={evals} titleHidden />;
};

/** Listed ACC agents on the map (unlisted registry entries do not count toward folded attention). */
const listedMapEntries = ({ scope, evals, signals }: ManagerHomeData) =>
  fleetMapOrder(scope.scopedRows, {
    evals,
    alerts: signals ? firingAlertsByAgent(signals.signals) : undefined,
  }).filter((e) => e.kind !== 'unlisted');

/** Every agent square shown on the map (registered and shadow tiles): the bare total after the title. */
export function fleetMapGroupCount(data: ManagerHomeData): number | null {
  return fleetMapOrder(data.scope.scopedRows, { evals: data.evals }).length || null;
}

export function fleetMapGroupSummary(data: ManagerHomeData): string | null {
  const entries = listedMapEntries(data);
  if (entries.length === 0) return null;
  const attention = entries.filter((e) => e.kind === 'agent' && (e.health === 'error' || e.health === 'warning')).length;
  return accFoldedMapAttention(attention);
}
