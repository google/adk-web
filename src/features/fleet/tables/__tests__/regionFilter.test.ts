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

// Fetch broadly, filter in the UI: Home reads every region; the agents table narrows by the region a row
// runs in, from the rows it already holds.
import { describe, expect, it } from 'vitest';
import type { AgentRow } from '../../../../hub/types.ts';
import { agentGroupsOf, groupRowsByAgent } from '../../../../platform/fleet/allAgentsModel.ts';
import { NO_AGENT_FACET_FILTERS, facetAgentFiltersOf, facetCountsFor, filterAgentFacetGroups, regionOfRow, withFacetAgentFilters } from '../fleetTableParts.tsx';

const row = (agent: string, where: string, extra: Partial<AgentRow> = {}): AgentRow =>
  ({ agent, target: 'cloud_run', where, state: 'serving', you_can: ['view'], stage: 'Prod', env: 'prod', ...extra }) as AgentRow;

const ROWS = [
  row('billing', 'acme-prod / us-central1'),
  row('billing', 'acme-prod / europe-west1', { env: 'staging' }),
  row('triage', 'acme-prod / us-east1', { target: 'agent_runtime' }),
  row('local_bot', '~/code/local_bot', { target: 'local', stage: 'Build', env: undefined }),
  row('manifest_bot', '~/code/manifest_bot', { target: 'local', stage: 'Build', env: undefined, region: 'asia-east1' }),
];
const groups = agentGroupsOf(groupRowsByAgent(ROWS));

describe('Region filter', () => {
  it('reads a row region from `region`, else from the region half of `project / region`; none for a plain local repo', () => {
    expect(ROWS.map(regionOfRow)).toEqual(['us-central1', 'europe-west1', 'us-east1', null, 'asia-east1']);
  });

  it('reads the location of a resource name, as Cloud Run and Agent Runtime rows give it', () => {
    expect(regionOfRow(row('github', 'projects/acme-prod/locations/us-east1/services/github'))).toBe('us-east1');
    expect(regionOfRow(row('engine', 'projects/123/locations/us-central1/reasoningEngines/9', { target: 'agent_runtime' }))).toBe(
      'us-central1',
    );
    expect(regionOfRow(row('pod', 'acme-prod/us-central1-a/cluster/ns', { target: 'substrate' }))).toBeNull();
  });

  it('offers every region the rows name, A to Z, each counted by the agents running there', () => {
    const facet = facetCountsFor(groups, NO_AGENT_FACET_FILTERS, 'region');
    expect(facet.options).toEqual(['asia-east1', 'europe-west1', 'us-central1', 'us-east1']);
    expect(facet.counts.get('us-central1')).toBe(1);
  });

  it('keeps the agents with a row in a picked region, and round-trips the pick in the URL', () => {
    const params = withFacetAgentFilters(new URLSearchParams(), { region: ['europe-west1', 'us-east1'] });
    expect(params.get('region')).toBe('europe-west1,us-east1');
    const filters = facetAgentFiltersOf(params);
    expect(filterAgentFacetGroups(groups, filters).map((g) => g.agent).sort()).toEqual(['billing', 'triage']);
  });
});
