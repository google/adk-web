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
 * The one rule for "does this Builder stage have anything for the agent in scope?". It reads plain facts (no hooks, no
 * fetches), so a stage's route guard and the nav decide with the same call: the nav leaves out a stage that doesn't apply.
 * It restates no rule: the native tabs come from `nativeAgentTabs` (`extensions/replacesGuard.ts`), an archetype page's from its
 * `PageSpec.matches`, Playground's from the rows' `you_can`.
 *
 * No facts (no agent in scope, or what decides isn't loaded yet) means every stage applies, so nothing is hidden on a guess.
 */
import { isDeployTarget, type AgentAction, type AgentRow } from '../../hub/index.ts';
import { extensionLabelOf, isExtensionRow, isUnlisted } from '../core/extensionRowsModel.ts';
import { targetLabelOf } from '../fleet/fleetMapModel.ts';
import {
  ACC_STAGE_GAP_EXTENSION_FALLBACK,
  accStageGapExtension,
  accStageGapNoLocalRepo,
  accStageGapNotOffered,
  accStageGapViewOnly,
} from '../../copy.ts';

export type StageId =
  | 'inspector'
  | 'playground'
  | 'eval-runs'
  | 'datasets'
  | 'deployments'
  | 'sessions'
  | 'traces'
  | 'logs'
  | 'monitoring'
  | 'policy'
  | 'gates'
  | 'capabilities'
  | 'instances';

export interface StageFacts {
  /** `nativeAgentTabs` for the agent. */
  allowedNativeTabs: readonly string[];
  /** Every listed row has `target: 'none'`: no repo, no runtime. */
  noEndpoint?: boolean;
  /** The native runtime runs it (not an extension's). */
  isAdk: boolean;
  /** An extension's tab replaces the Playground. */
  playgroundReplaced: boolean;
  /** The union of the agent's rows' `you_can`; null while unknown. */
  youCan: readonly AgentAction[] | null;
  /** Whether one of the agent's rows is a local repo; null while unknown. */
  hasLocalRepo: boolean | null;
  /** What ACC calls the extension that runs the agent, when one does. */
  extensionLabel: string;
  /** The name of the extension that runs the agent (its row's `extension`), empty for a core agent: its Builder entry is for it alone. */
  extension: string;
  /** Where the agent runs, as the not-available page words it: the extension's label, else the target (Cloud Run, Local). */
  runsOn: string;
  /** An archetype page's own `matches`, and whether it needs the local repo (`PageSpec`). */
  page(id: string): { matches: boolean; localOnly: boolean };
}

const NO_ROWS: readonly AgentRow[] = [];
const DEFAULT_PAGE: StageFacts['page'] = () => ({ matches: false, localOnly: false });

export interface BuildStageFactsInput {
  app: string;
  rows: readonly AgentRow[];
  tabState: {
    allowedNativeTabs: readonly string[];
    noEndpoint: boolean;
    isAdk: boolean;
    playgroundReplacement?: unknown;
  };
  page?: StageFacts['page'];
}

/** Build `StageFacts` for `app` from its catalog/unlisted rows and resolved tab state. */
export function buildStageFactsFromRows({ app, rows, tabState, page }: BuildStageFactsInput): StageFacts {
  const mine = rows.filter((r) => r.agent === app && !isUnlisted(r));
  const unlistedMine = mine.length ? NO_ROWS : rows.filter((r) => r.agent === app && isUnlisted(r));
  const unlistedOnly = unlistedMine.length > 0;
  const unlistedDeployable = unlistedOnly && unlistedMine.some((r) => isDeployTarget(r.target));
  const youCan = unlistedOnly
    ? unlistedDeployable
      ? [...new Set<AgentAction>(unlistedMine.flatMap((r) => r.you_can))]
      : []
    : mine.length
      ? [...new Set<AgentAction>(mine.flatMap((r) => r.you_can))]
      : null;
  const extRow = mine.find(isExtensionRow);
  return {
    allowedNativeTabs: unlistedOnly
      ? unlistedDeployable
        ? ['overview', 'playground', 'deployments']
        : ['overview']
      : tabState.allowedNativeTabs,
    noEndpoint: !unlistedOnly && tabState.noEndpoint,
    isAdk: tabState.isAdk,
    playgroundReplaced: !unlistedOnly && Boolean(tabState.playgroundReplacement),
    youCan,
    hasLocalRepo: unlistedOnly ? false : mine.length ? mine.some((r) => r.target === 'local') : null,
    extensionLabel: extRow ? extensionLabelOf(extRow) : '',
    extension: extRow ? (extRow.extension ?? extRow.target) : '',
    runsOn: mine.length ? targetLabelOf(extRow ?? mine[0]) : unlistedOnly ? targetLabelOf(unlistedMine[0]) : '',
    page: unlistedOnly ? DEFAULT_PAGE : (page ?? DEFAULT_PAGE),
  };
}

export type StageGap = 'extension' | 'no-local-repo' | 'view-only' | 'not-offered';

export type StageVerdict = { applies: true } | { applies: false; reason: StageGap };

/** The native tab each core stage needs; Gates reads like Datasets (it runs the repo's evals). */
const NATIVE_TAB: Record<string, string> = {
  inspector: 'inspector',
  playground: 'playground',
  'eval-runs': 'eval-runs',
  datasets: 'datasets',
  gates: 'datasets',
  deployments: 'deployments',
  sessions: 'sessions',
  traces: 'traces',
  logs: 'logs',
  monitoring: 'monitoring',
};

export function stageVerdict(stage: string, facts?: StageFacts): StageVerdict {
  if (!facts) return { applies: true };
  const no = (reason: StageGap): StageVerdict => ({ applies: false, reason });
  const tab = NATIVE_TAB[stage];
  if (tab) {
    if (stage === 'playground' && facts.playgroundReplaced) return { applies: true };
    if (!facts.allowedNativeTabs.includes(tab)) return no(!facts.isAdk ? 'extension' : 'not-offered');
    if (stage === 'playground' && facts.youCan && !facts.youCan.some((a) => a === 'chat' || a === 'build')) return no('view-only');
    return { applies: true };
  }
  // An archetype's page: a no-endpoint agent has no runtime for it; otherwise the page decides for itself.
  if (facts.noEndpoint) return no('not-offered');
  const page = facts.page(stage);
  if (page.matches) return { applies: true };
  if (!facts.isAdk) return no('extension');
  return no(page.localOnly && facts.hasLocalRepo === false ? 'no-local-repo' : 'not-offered');
}

/** Whether `stage` has anything for the agent. */
export const stageApplies = (stage: string, facts?: StageFacts): boolean => stageVerdict(stage, facts).applies;

/** One sentence for why `stage` (its label) is off for `agent`: the left panel's disabled row says it under the pointer. */
export function stageGapSentence(reason: StageGap, stage: string, agent: string, facts?: StageFacts): string {
  switch (reason) {
    case 'extension':
      return accStageGapExtension(stage, agent, facts?.runsOn || facts?.extensionLabel || ACC_STAGE_GAP_EXTENSION_FALLBACK);
    case 'no-local-repo':
      return accStageGapNoLocalRepo(stage, agent);
    case 'view-only':
      return accStageGapViewOnly(stage, agent);
    default:
      return accStageGapNotOffered(stage, agent);
  }
}
