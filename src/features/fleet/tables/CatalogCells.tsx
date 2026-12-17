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
 * Catalog Runtime cell for `AllAgentsTable` over `AgentGroup` / `AgentRow`.
 */
import React from 'react';
import {
  ACC_ASK_RUNTIME_AGENT_RUNTIME,
  ACC_ASK_RUNTIME_CLOUD_RUN,
  ACC_ASK_RUNTIME_GKE,
  ACC_ASK_RUNTIME_LOCAL,
  ADK_FLEET_MAP_TARGET_NONE,
  ADK_FLEET_MAP_TARGET_OTHER,
} from '../../../copy.ts';
import { primaryDeployedRow, type AgentGroup } from '../../../platform/fleet/allAgentsModel.ts';
import type { AgentRow } from '../../../hub/types.ts';
import { extensionLabelOf, isEndpointRow } from '../../../platform/core/extensionRowsModel.ts';
import { TruncatedText } from '../../../sdk/patterns/truncated-text/TruncatedText.tsx';

const TARGET_LABEL: Readonly<Record<string, string>> = {
  agent_runtime: ACC_ASK_RUNTIME_AGENT_RUNTIME,
  cloud_run: ACC_ASK_RUNTIME_CLOUD_RUN,
  gke: ACC_ASK_RUNTIME_GKE,
  local: ACC_ASK_RUNTIME_LOCAL,
  other: ADK_FLEET_MAP_TARGET_OTHER,
  none: ADK_FLEET_MAP_TARGET_NONE,
};

/** Resolves the primary runtime display label from a slice of agent rows, preferring highest serving tier then recency. */
export function runtimeLabelOfRows(rows: readonly AgentRow[], fallback = ''): string {
  const deployed = primaryDeployedRow(rows, (r) => isEndpointRow(r) && r.target !== 'other');
  const target = deployed?.target ?? rows[0]?.target;
  if (!target) return fallback;
  return TARGET_LABEL[target] ?? (deployed ? extensionLabelOf(deployed) : fallback);
}

/** Resolves the primary runtime display label for a group, preferring highest serving tier then recency. */
export function runtimeLabelOfGroup(group: AgentGroup): string {
  return runtimeLabelOfRows(group.rows, group.runtime);
}

export const RuntimeCell: React.FC<{ group: AgentGroup }> = ({ group }) => (
  <span className="min-w-0" data-runtime={group.runtime}>
    <TruncatedText text={runtimeLabelOfGroup(group)} focusable={false} />
  </span>
);
