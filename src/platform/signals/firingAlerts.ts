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

import { useMemo } from 'react';
import type { SignalRecord } from '../../hub/index.ts';
import { useSignals } from './useSignals.ts';

const NO_ALERTS: ReadonlyMap<string, SignalRecord> = new Map();

/**
 * Each agent's firing Cloud Monitoring alert (`cloud-monitoring.alert`, open), the most severe first: the fleet views'
 * issue state reads it, as the retired fixture `production.alert` once did.
 */
export function firingAlertsByAgent(signals: readonly SignalRecord[]): ReadonlyMap<string, SignalRecord> {
  const rank: Record<SignalRecord['severity'], number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
  const out = new Map<string, SignalRecord>();
  for (const s of signals) {
    if (s.kind !== 'cloud-monitoring.alert' || s.state !== 'open') continue;
    const held = out.get(s.agent);
    if (!held || rank[s.severity] < rank[held.severity]) out.set(s.agent, s);
  }
  return out;
}

/** The fleet's firing alerts by agent, derived from shared `signals/v1` (`view: 'all'`). */
export function useFiringAlertsByAgent(): ReadonlyMap<string, SignalRecord> {
  const { data } = useSignals({ view: 'all' });
  return useMemo(() => (data ? firingAlertsByAgent(data.signals) : NO_ALERTS), [data]);
}
