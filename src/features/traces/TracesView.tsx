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
 * Operate -> Traces:
 *   - For extension-owned agents (Substrate/Harbor) and demo-mode ATIF fixture agents: preserves the extension
 *     run list (`ExtensionTracesList`) -> `TraceRunPage` (strict lens & platform gating).
 *   - For core ADK agents, local `adk web` sessions, Cloud Trace / BigQuery deployments, and `?session=` / `?atif=` /
 *     ADK `?trace=` deep links: renders the Two-Stage Traces experience (`ConversationTracesView`):
 *       - Stage 1 (List): Volume & Trouble stacked histogram (`TracesHistogram`), then the conversations table in the
 *         Home agents table's treatment (`TracesTable`): its header (total, search, edit
 *         columns), filters in the Trouble, Agent and Tools headers, blank `Trouble` when healthy. The time range sits in
 *         the page header; the source, its SQL and `BigQueryDialog` in More.
 *       - Stage 2 (Inspection): `‹ Traces` back link preserving filters, `J`/`K` stepping,
 *         `Copy JSON`, `Download`, `View logs` (`/deployments?view=logs`), meta line, and the
 *         two-pane vertical Chronological Waterfall + Transcript & Span Inspector (`TrajectoryPage`).
 *
 * Supply-chain & hub-build rule: sample sessions in `tracesSeed.ts` are strictly gated behind `__ACC_DEMO__` and
 * `seeded` defaults to `false`; `--mode hub` reads exclusively through `HubClient` (`hubTraceSource` & `useTraceSessions`).
 */
import React, { useMemo } from 'react';
import { ROUTES } from '../../routes.ts';
import { envLabelOf } from '../../ui/shared/environment.ts';
import type { AgentEnvironmentBinding } from '../../hub/fixtureEnvironments.ts';
import { isFixtureTransport } from '../../hub/index.ts';
import { useHubClient } from '../../platform/query/index.ts';
import { dataAdapterTraceFixtures } from '../../platform/core/dataAdapterSamples.ts';
import { isExtensionRow, isGroupRow, isUnlisted } from '../../platform/core/extensionRowsModel.ts';
import { useAppNavigate, useParams, useRowScope } from '../../platform/core/state.ts';
import { useAgentRows } from '../../platform/fleet/useHubAgents.ts';
import { AsyncSurface, type AsyncSource } from '../../platform/asyncState/index.ts';
import { PageFrame } from '../../platform/shared/PageFrame.tsx';
import { deploymentLogsLinkOf, runLogsWindowOf } from '../deployments/logs/deploymentLogsModel.ts';
import { fixturesFor } from './fixtures/index.ts';
import { ConversationTracesView } from './ConversationTracesView.tsx';
import { ExtensionTracesList } from './ExtensionTracesList.tsx';
import { TracesHistogramSkeleton } from './TracesHistogram.tsx';
import { tracesSkeletonTable } from './TracesTable.tsx';
import {
  ATIF_PARAM,
  SESSION_PARAM,
  TRACES_ID,
  type BuildViewLogsLink,
  type TraceEnvOption,
} from './tracesViewParams.ts';
import {
  ACC_INSPECTOR_TRACES_EMPTY_BODY,
  ACC_INSPECTOR_TRACES_EMPTY_TITLE,
  ACC_STAGE_CLEAR_FILTER,
  ACC_TRACES_LOADING,
  ADK_LOCAL_PILL,
  ADK_NAV_TRACES,
  ADK_SESSIONS_SOURCE_LOCAL,
} from '../../copy.ts';

export { localTierPollMs } from './tracesViewParams.ts';

const buildExtensionEnvOptions = (envs: readonly AgentEnvironmentBinding[]): TraceEnvOption[] =>
  envs.map((e) => ({
    value: e.id,
    label: envLabelOf(e.id),
    supporting: `${e.gcpProjectId}, ${e.region}`,
  }));

const buildConversationEnvOptions = (
  envs: readonly AgentEnvironmentBinding[],
  hasLocal: boolean,
): TraceEnvOption[] => [
  ...(hasLocal
    ? [{ value: 'local', label: ADK_LOCAL_PILL, supporting: ADK_SESSIONS_SOURCE_LOCAL, icon: 'laptop' }]
    : []),
  ...envs.map((e) => ({
    value: e.id,
    label: envLabelOf(e.id),
    supporting: `${e.gcpProjectId}, ${e.region}`,
    icon: 'layers',
  })),
];

const buildViewLogsLink: BuildViewLogsLink = ({ deployment, trace, startSec, durationMs }) =>
  deploymentLogsLinkOf({
    deployment,
    trace,
    ...(startSec !== undefined && durationMs !== undefined ? runLogsWindowOf(startSec, durationMs) : {}),
  });

export const TracesView: React.FC<{ app?: string; seeded?: boolean }> = ({
  app: appProp,
  seeded = false,
}) => {
  const hub = useHubClient();
  const navigate = useAppNavigate();
  const { app: urlApp, params } = useParams();
  const app = appProp ?? urlApp;
  const scope = useRowScope();
  const samples = __ACC_DEMO__ && isFixtureTransport(hub);

  const sessionParam = params.get(SESSION_PARAM);
  const atifParam = params.get(ATIF_PARAM);

  const needsAgentRows = !samples && !sessionParam && !atifParam && !(scope.fleet && scope.target);
  const agentRows = useAgentRows({ enabled: needsAgentRows });

  const isExtensionAgent = useMemo(() => {
    if (sessionParam || atifParam) return false;
    if (scope.fleet && scope.target) return true;
    if (samples) {
      return fixturesFor(app).length > 0 || Boolean(dataAdapterTraceFixtures.runs[app]);
    }
    const mine = (agentRows.data ?? []).filter((r) => r.agent === app);
    const hasCoreOrLocal = mine.some((r) => !isExtensionRow(r) && !isUnlisted(r));
    const hasExt = mine.some((r) => isExtensionRow(r) && !isGroupRow(r));
    return !hasCoreOrLocal && hasExt;
  }, [sessionParam, atifParam, scope.fleet, scope.target, samples, app, agentRows.data]);

  const rowsPending = needsAgentRows && agentRows.isLoading;
  const rowsSource = useMemo<AsyncSource<boolean>>(
    () => ({
      data: rowsPending ? undefined : isExtensionAgent,
      isPending: rowsPending,
      error: null,
      isEmpty: () => false,
    }),
    [rowsPending, isExtensionAgent],
  );

  const wrapPage = (node: React.ReactNode) => (
    <PageFrame id={TRACES_ID} title={ADK_NAV_TRACES}>
      {node}
    </PageFrame>
  );

  return (
    <AsyncSurface
      id={TRACES_ID}
      source={rowsSource}
      resetKey={app}
      loading={{
        id: `${TRACES_ID}-loading`,
        shape: 'table',
        label: ACC_TRACES_LOADING,
        table: tracesSkeletonTable(),
        lead: <TracesHistogramSkeleton label={ACC_TRACES_LOADING} />,
        wrap: wrapPage,
      }}
      empty={{
        id: `${TRACES_ID}-empty`,
        scene: 'traces',
        scope: 'page',
        title: ACC_INSPECTOR_TRACES_EMPTY_TITLE,
        body: ACC_INSPECTOR_TRACES_EMPTY_BODY,
        action: { label: ACC_STAGE_CLEAR_FILTER, onClick: () => navigate(ROUTES.DEV_TOOLS_ADK_TRACES, { app: '' }) },
      }}
    >
      {(extensionAgent) =>
        extensionAgent ? (
          <PageFrame id={TRACES_ID} title={ADK_NAV_TRACES}>
            <ExtensionTracesList
              key={app}
              app={app}
              linkedEnv={params.get('env') || ''}
              formatEnvOptions={buildExtensionEnvOptions}
            />
          </PageFrame>
        ) : (
          <ConversationTracesView
            key={app}
            app={app}
            linkedEnv={params.get('env') || ''}
            seeded={seeded}
            formatEnvOptions={buildConversationEnvOptions}
            buildViewLogsLink={buildViewLogsLink}
          />
        )
      }
    </AsyncSurface>
  );
};

