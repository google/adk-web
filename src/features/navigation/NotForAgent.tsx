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
 * What a Builder stage page shows when it has nothing for the agent in scope (a link to a stage the nav leaves out): the
 * page's own title, then one card (`AdkEmptyState`) that names the stage, the agent and what runs it, a sentence when the
 * reason isn't that, and one button that clears the agent filter so the stage opens for every agent. The URL stays, so
 * Back works. `AccStageGuard` decides with `accStageVerdict` and mounts the page otherwise.
 */
import React from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { AsyncSurface, type AsyncSource, type AsyncSurfaceEmpty } from '../../platform/asyncState/index.ts';
import { useAppNavigate, useApp } from '../../platform/core/state.ts';
import { PageFrame } from '../../platform/shared/PageFrame.tsx';
import { ADK_NAV_INSPECTOR } from '../../copy/inspector.ts';
import { useStageFacts } from './useStageFacts.ts';
import { stageVerdict, type StageFacts, type StageGap, type StageId } from '../../platform/navigation/rowApplies.ts';
import {
  ACC_GATES_TITLE,
  ACC_STAGE_CHECKING,
  ADK_NAV_CAPABILITIES,
  ADK_NAV_DATASETS,
  ADK_NAV_DEPLOYMENTS,
  ADK_NAV_EVAL_RUNS,
  ADK_NAV_INSTANCES,
  ADK_NAV_LOGS,
  ADK_NAV_MONITORING,
  ADK_NAV_PLAYGROUND,
  ADK_NAV_POLICY,
  ADK_NAV_SESSIONS,
  ADK_NAV_TRACES,
  accStageGapNoLocalRepo,
  accStageGapViewOnly,
  accStageNotForAgentTitle,
  ACC_STAGE_CLEAR_FILTER,
  ACC_STAGE_GAP_DEFAULT_BODY,
} from '../../copy.ts';

const STAGE_LABEL: Record<string, string> = {
  inspector: ADK_NAV_INSPECTOR,
  playground: ADK_NAV_PLAYGROUND,
  'eval-runs': ADK_NAV_EVAL_RUNS,
  datasets: ADK_NAV_DATASETS,
  deployments: ADK_NAV_DEPLOYMENTS,
  sessions: ADK_NAV_SESSIONS,
  traces: ADK_NAV_TRACES,
  logs: ADK_NAV_LOGS,
  monitoring: ADK_NAV_MONITORING,
  policy: ADK_NAV_POLICY,
  gates: ACC_GATES_TITLE,
  capabilities: ADK_NAV_CAPABILITIES,
  instances: ADK_NAV_INSTANCES,
};

/** A concise body line explaining why the stage is unavailable and how to recover. */
const reasonText = (reason: StageGap, stage: string, agent: string): string => {
  switch (reason) {
    case 'no-local-repo':
      return accStageGapNoLocalRepo(stage, agent);
    case 'view-only':
      return accStageGapViewOnly(stage, agent);
    default:
      return ACC_STAGE_GAP_DEFAULT_BODY;
  }
};

function notForAgentEmpty(
  stage: string,
  label: string,
  app: string,
  reason: StageGap,
  facts: StageFacts,
  onClear: () => void,
): AsyncSurfaceEmpty {
  return {
    id: `acc-not-for-agent-${stage}-state`,
    scene: 'unavailable',
    scope: 'page',
    title: accStageNotForAgentTitle(label, app, facts.runsOn),
    body: reasonText(reason, label, app),
    action: { label: ACC_STAGE_CLEAR_FILTER, onClick: onClear },
  };
}

/**
 * Mounts a stage's page only when the one rule says it has something for the agent in the URL; else `AccNotForAgent`.
 * Until what the rule reads has loaded the page's own loading state shows, never the page and then a redirect. With no
 * agent in scope the page opens as it always did. `probe`: the stage is an archetype page, whose `matches` waits on a
 * runtime probe.
 */
export const StageGuard: React.FC<{ stage: StageId | string; label?: string; probe?: boolean; children: React.ReactNode }> = ({ stage, label: given, probe, children }) => {
  const app = useApp();
  const navigate = useAppNavigate();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const repo = params.get('repo') ?? '';
  const { ready, facts } = useStageFacts(app, { stage, probe });
  const label = given ?? STAGE_LABEL[stage] ?? stage;
  if (!app) return <>{children}</>;
  const pending = !ready || !facts;
  const verdict = !pending ? stageVerdict(stage, facts) : null;
  const denied = verdict && 'reason' in verdict ? verdict.reason : null;
  const guardSource: AsyncSource<StageFacts | null> = {
    data: pending ? undefined : denied ? null : facts,
    isPending: pending,
    error: null,
    isEmpty: (d) => d === null,
  };
  const emptySpec: AsyncSurfaceEmpty =
    denied && facts
      ? notForAgentEmpty(stage, label, app, denied, facts, () => navigate(pathname, { app: '' }))
      : {
          id: `acc-not-for-agent-${stage}-state`,
          scene: 'unavailable',
          scope: 'page',
          title: label,
          body: ACC_STAGE_GAP_DEFAULT_BODY,
          action: { label: ACC_STAGE_CLEAR_FILTER, onClick: () => navigate(pathname, { app: '' }) },
        };

  return (
    <AsyncSurface
      id={`acc-stage-${stage}`}
      source={guardSource}
      resetKey={repo ? `${stage}:${app}:${repo}` : `${stage}:${app}`}
      loading={{
        id: `acc-stage-${stage}-loading-state`,
        label: ACC_STAGE_CHECKING,
        nested: true,
        wrap: (node) => (
          <PageFrame id={`acc-stage-${stage}-loading`} title={label} scopeLabel={app}>
            {node}
          </PageFrame>
        ),
      }}
      empty={emptySpec}
      emptyWrap={(node) => (
        <PageFrame id={`acc-not-for-agent-${stage}`} title={label} scopeLabel={app}>
          {node}
        </PageFrame>
      )}
    >
      {() => <>{children}</>}
    </AsyncSurface>
  );
};
