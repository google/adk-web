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
 * The facts `accStageApplies` reads, for the agent in scope: what `useAgentTabState` resolved, the hub rows for the
 * agent (`you_can`, local repo, the extension that runs it) and the archetype pages' own `matches`. An extension agent's
 * tabs follow the hooks its extension declares, so its facts also wait for the session that lists them. `facts` stays
 * undefined (every stage applies) with no agent and until all of it has loaded, so a page never flashes and flips.
 */
import { useMemo } from 'react';
import { useAgentTabState } from '../../platform/extensions/agentTabRules.ts';
import { useHubAgents } from '../../platform/fleet/useHubAgents.ts';
import type { AgentRow } from '../../hub/index.ts';
import { modulePages, useArchetypeProbesAnswered, useArchetypeProbesSettled } from '../../archetypes/registry.ts';
import { buildStageFactsFromRows, type StageFacts } from '../../platform/navigation/rowApplies.ts';

const NO_ROWS: readonly AgentRow[] = [];

const pageFacts = (app: string) => (id: string) => {
  const spec = modulePages().find((p) => p.id === id);
  return { matches: spec?.matches ? spec.matches(app) : true, localOnly: !!spec?.localOnly };
};

/**
 * `stage` and `probe` say what to wait for: only Eval runs of an extension agent needs the eval read, only a probing page
 * the probe. `probe: true` starts it. `'passive'` never does (the nav must not cold-start a runtime): it waits for an
 * answer some page already started, and only for a native ADK agent, since an eval-results or extension agent decides
 * without it.
 */
export function useStageFacts(app: string, opts: { stage?: string; probe?: boolean | 'passive' } = {}): { ready: boolean; facts?: StageFacts } {
  const tabState = useAgentTabState(app);
  const hub = useHubAgents({ unlistedIfMissing: app });
  const rows = hub.data?.rows ?? NO_ROWS;
  const listLoaded = !!hub.data || !!hub.error;
  const { noEndpoint } = tabState;
  const answered = useArchetypeProbesAnswered(app);
  const startedProbe = useArchetypeProbesSettled(opts.probe === true ? app : '');
  const probed = opts.probe === 'passive' ? !(tabState.isAdk && !noEndpoint) || answered : startedProbe;
  // Declared hooks decide Eval runs of an extension agent, so the eval read is only for a hub that doesn't report them.
  const needsEvalRead = opts.stage === 'eval-runs' && !tabState.isAdk && !tabState.hooksKnown;
  const hooksPending = !!tabState.extension && !tabState.hooksSettled;
  const ready = !app || (tabState.hubLoaded && (!needsEvalRead || tabState.ready) && listLoaded && probed && !hooksPending);
  return useMemo(() => {
    if (!app || !ready) return { ready };
    return {
      ready,
      facts: buildStageFactsFromRows({
        app,
        rows,
        tabState,
        page: pageFacts(app),
      }),
    };
  }, [app, ready, rows, tabState]);
}
