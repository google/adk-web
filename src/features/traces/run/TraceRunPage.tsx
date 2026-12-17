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
 * Operate → Traces → one run (`?trace=<runId>`). The `AdkPage` frame with the back slot, the run's
 * first ask as the title, one muted meta line and tonal actions (Download ATIF,
 * the extension's own Playground page when it has one, then the platforms' declared links). No accent and no
 * Approve or Deny: a
 * gate is a fact here. The body is `TrajectoryPage`.
 */
import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { Icon } from '../../../styles/Icons.tsx';
import { ROUTES } from '../../../routes.ts';
import { Button } from '../../../ui/foundation/Button.tsx';
import { cardClass } from '../../../ui/shared/motion.ts';
import { ACC_TEXT_ACTION } from '../../../ui/shared/hoverInk.ts';
import { shortId } from '../../../platform/core/format.ts';
import { useAppNavigate, useParams, useRowScope, useAppDeployments } from '../../../platform/core/state.ts';
import { deploymentLogsLinkOf, runLogsWindowOf } from '../../deployments/logs/deploymentLogsModel.ts';
import { seenTraceRow } from '../data/traceSource.ts';
import { usePlayground } from '../../../platform/extensions/playgroundLink.ts';
import { useExtensions } from '../../../platform/extensions/index.ts';
import { AsyncSurface, type AsyncSource } from '../../../platform/asyncState/index.ts';
import { ADK_CONTENT_DELAY, PageFrame } from '../../../platform/shared/PageFrame.tsx';
import type { AtifModel } from '../../../platform/traces/atifModel.ts';
import type { ActionSpec, RunRef, TraceIngestFormat } from '../../../platform/traces/contract.ts';
import { ingestFor, resolveTraceContributions, type TraceContributions } from '../registry.ts';
import { fixturesFor } from '../fixtures/index.ts';
import { MakeEvalCaseDialog } from '../MakeEvalCaseDialog.tsx';
import { viewModeOf, viewParamOf } from '../../../platform/traces/modes.ts';
import { TrajectoryDownloadMenu, TrajectoryPage, useCopyTrajectoryJson } from '../trajectory/TrajectoryPage.tsx';
import { useStepFill } from '../trajectory/useStepFill.ts';
import { stepLoader } from '../data/openTrace.ts';
import { useHubClient } from '../../../platform/query/index.ts';
import { TrajectorySkeleton, TrajectoryState } from '../trajectory/TrajectoryStates.tsx';
import {
  TraceLoadError,
  TraceRefusedError,
  loadTraceRun,
  type LoadedRun,
  type TraceIngest,
  type TraceIngestMap,
  type TraceRunLoader,
} from './loadRun.ts';
import { useOpenLink } from '../trajectory/useTraceViewData.ts';
import { fillCopy } from './traceRunModel.ts';
import {
  ADK_FLEET_VIEW_OPEN,
  TRAJ_BACK_TO_TRACES,
  TRAJ_EXPIRED_HEADING,
  TRAJ_EXPIRED_TITLE,
  TRAJ_LOADING,
  TRACES_RUN_BACK,
  TRACES_RUN_NOT_FOUND,
  TRACES_RUN_REFUSED_TITLE,
  TRACES_RUN_UNTITLED,
} from '../../../copy.ts';
import { staleFor } from '../../../hub/index.ts';

const ID = 'adk-trace-run';

/** The resolved lenses' drivers for this agent's fixture formats. */
export function ingestMapFor(app: string): TraceIngestMap {
  const out: Partial<Record<TraceIngestFormat, TraceIngest>> = {};
  for (const f of fixturesFor(app)) {
    const driver = ingestFor(app, f.format);
    if (driver) out[f.format] = driver;
  }
  return out;
}

/** The ATIF as a file: the document as it was written (a 2.0 bundle whole, and a run opened from its outline read in full), pretty-printed. */
function downloadAtif(content: unknown, model: AtifModel, run: RunRef) {
  const text = JSON.stringify(content, null, 2);
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(model.summary.sessionId || run.runId).replace(/[^\w.:-]+/g, '_')}.atif.json`;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface TraceRunPageProps {
  app: string;
  runId: string;
  /** The environment the run was listed in; the hub reads a deployed agent's trace from it. */
  env?: string;
  onBack: () => void;
  /** Defaults to the plain fixture loader; the list passes its seeded `loadSampleRun`. */
  load?: TraceRunLoader;
}

/** Clean short session/trace id for the header and meta row (never a fixture filename). */
export function traceDisplayId(sessionId: string | undefined, runId: string): string {
  const raw = sessionId && !/\.(json|jsonl)$/i.test(sessionId) ? sessionId : '';
  if (raw) return raw.length <= 16 ? raw : shortId(raw, 8);
  const tail = runId.split(':').pop() ?? runId;
  const stem = tail.replace(/\.(atif-e\.jsonl|atif\.jsonl|atif-b\.json|atif\.json|json|jsonl)$/i, '');
  return shortId(stem || runId, 12);
}

export const TraceRunPage: React.FC<TraceRunPageProps> = ({ app, runId, env, onBack, load = loadTraceRun }) => {
  const extensions = useExtensions();
  const contributions = useMemo(() => resolveTraceContributions(app, extensions), [app, extensions]);
  const scope = useRowScope();
  // `?trajectory=` opens a child of a 2.0 bundle; the hub keeps the document, so the child is the same read.
  const trajectory = useParams().params.get('trajectory') || undefined;
  const query = useQuery({
    queryKey: ['traces', 'run', app, runId, env ?? '', scope.target ?? '', scope.fleet ?? '', trajectory ?? ''],
    queryFn: () => load(app, runId, ingestMapFor(app), env, scope, trajectory),
    retry: false,
    staleTime: staleFor('static'),
  });
  const back = { label: TRACES_RUN_BACK, onClick: onBack };
  const heading = traceDisplayId(undefined, runId);
  const refused = query.error instanceof TraceRefusedError ? query.error.message : null;
  const runSource: AsyncSource<LoadedRun | null, Error> = {
    data: refused ? null : query.data,
    isPending: refused ? false : query.isPending,
    error: refused ? null : query.error,
    retry: () => void query.refetch(),
    isEmpty: (d) => Boolean(refused) || !d,
  };

  return (
    <AsyncSurface
      id={ID}
      source={runSource}
      resetKey={`${app}|${runId}|${env ?? ''}|${trajectory ?? ''}`}
      loading={{
        id: `${ID}-loading`,
        label: TRAJ_LOADING,
        wrap: () => (
          <PageFrame id={ID} title={heading} back={back}>
            <TrajectorySkeleton id={`${ID}-loading`} />
          </PageFrame>
        ),
      }}
      error={(err, retryFn) => (
        <PageFrame id={ID} title={heading} back={back}>
          <TrajectoryState
            id={`${ID}-error`}
            kind="error"
            message={err instanceof TraceLoadError ? err.message : undefined}
            onRetry={retryFn}
          />
        </PageFrame>
      )}
      empty={() =>
        refused
          ? {
              id: `${ID}-refused`,
              scene: 'unreachable',
              scope: 'page',
              title: TRACES_RUN_REFUSED_TITLE,
              body: refused,
              action: back,
            }
          : {
              id: `${ID}-not-found`,
              scene: 'search',
              scope: 'page',
              nested: true,
              title: TRAJ_EXPIRED_TITLE,
              body: fillCopy(TRACES_RUN_NOT_FOUND, { app }),
              action: { label: TRAJ_BACK_TO_TRACES, onClick: onBack },
            }
      }
      emptyWrap={(node) =>
        refused ? (
          <PageFrame id={ID} title={heading} back={back} wrapTitle>
            <motion.div variants={cardClass} custom={ADK_CONTENT_DELAY}>
              {node}
            </motion.div>
          </PageFrame>
        ) : (
          <PageFrame id={ID} title={TRAJ_EXPIRED_HEADING} back={back}>
            {node}
          </PageFrame>
        )
      }
    >
      {(loaded) =>
        loaded ? (
          <TraceRunLoaded
            key={`${app}|${runId}|${trajectory ?? ''}`}
            app={app}
            run={loaded.ref}
            model={loaded.model}
            back={back}
            contributions={contributions}
            onReload={() => void query.refetch()}
          />
        ) : null
      }
    </AsyncSurface>
  );
};

const TONAL = { variant: 'tonal-kit', size: 'ui-small' } as const;

export const TraceDownloadButton: React.FC<{ id: string; model: AtifModel; run: RunRef }> = ({ id, model, run }) => {
  const doc = model.native?.document ?? model.raw;
  const copyJson = useCopyTrajectoryJson(() => navigator.clipboard.writeText(JSON.stringify(doc, null, 2)));
  return <TrajectoryDownloadMenu id={id} onAtif={() => downloadAtif(doc, model, run)} onCopy={copyJson} />;
};

const TraceRunLoaded: React.FC<{
  app: string;
  run: RunRef;
  model: AtifModel;
  back: { label: string; onClick: () => void };
  contributions: TraceContributions;
  onReload: () => void;
}> = ({ app, run, model: opened, back, contributions, onReload }) => {
  const hub = useHubClient();
  const scope = useRowScope();
  // A run opened from its outline reads a step's content when it opens (route 8c).
  const loader = useMemo(() => (opened.partial ? stepLoader(hub, app, run.runId, { env: run.env, scope }) : undefined), [hub, opened, app, run.runId, run.env, scope]);
  const fill = useStepFill(opened, loader, onReload);
  const model = fill.model;
  const [evalModel, setEvalModel] = useState<AtifModel | null>(null);
  const { params, update } = useParams();
  const openLink = useOpenLink();
  const playground = usePlayground(app);
  const { mine: deployments } = useAppDeployments(app);
  const [evalCaseOpen, setEvalCaseOpen] = useState(false);
  const s = model.summary;
  const displayId = traceDisplayId(s.sessionId, run.runId);
  const title = model.turns[0]?.ask || fillCopy(TRACES_RUN_UNTITLED, { id: displayId });
  const platformActions: { a: ActionSpec; href: string }[] = contributions.platform.flatMap((p) =>
    (p.actions ?? []).flatMap((a) => {
      const href = a.href(run);
      return href ? [{ a, href }] : [];
    }),
  );
  // The platforms' declared links are quiet text actions before Download.
  const platformLinks = platformActions.map(({ a, href }) => (
    <button key={a.id} id={`${ID}-action-${a.id}`} type="button" onClick={() => openLink(href)} className={ACC_TEXT_ACTION}>
      {a.label}
      <Icon size={16} aria-hidden className="shrink-0 text-ui-on-surface-variant">
        {href.startsWith('/') ? 'chevron_right' : 'open_in_new'}
      </Icon>
    </button>
  ));
  // The row this run was opened from names the logs window.
  const seen = seenTraceRow(app, run.runId);
  const deployment = deployments[0]?.id;
  const navigate = useAppNavigate();
  const startMs = seen ? Date.parse(seen.row.start) : NaN;
  const durationMs = seen?.row.duration_ms;
  // A row with no duration links with `from` alone, so its logs window has no end.
  const logsWindow = !Number.isFinite(startMs)
    ? {}
    : durationMs === undefined
      ? { from: runLogsWindowOf(startMs / 1000, 0).from }
      : runLogsWindowOf(startMs / 1000, durationMs);
  const onViewLogs = deployment
    ? () => navigate(ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, { app, ...deploymentLogsLinkOf({ deployment, trace: run.runId, ...logsWindow }) })
    : undefined;
  const tonal = TONAL;
  const download = () => void fill.document().then((doc) => downloadAtif(doc, model, run), () => {});
  // An eval case needs every prompt and tool result, so a run opened from its outline is read whole first.
  const makeEvalCase = () =>
    void fill.whole().then(
      (whole) => {
        setEvalModel(whole);
        setEvalCaseOpen(true);
      },
      () => {},
    );
  return (
    <>
      <TrajectoryPage
        id={ID}
        app={app}
        run={run}
        model={model}
        contributions={contributions}
        title={title}
        back={back}
        extraActions={
          <>
            {playground.opener && (
              // The serving extension's own page stands in for the Playground, on its origin in a new tab.
              <Button id={`${ID}-playground`} {...tonal} icon={<Icon>open_in_new</Icon>} disabled={playground.opener.opening} onClick={playground.opener.open}>
                {fillCopy(ADK_FLEET_VIEW_OPEN, { title: playground.opener.title })}
              </Button>
            )}
            {platformLinks}
          </>
        }
        extraMore={[
          ...(playground.opener ? [{ id: `${ID}-playground`, label: fillCopy(ADK_FLEET_VIEW_OPEN, { title: playground.opener.title }), icon: 'open_in_new', disabled: playground.opener.opening, onSelect: () => playground.opener?.open() }] : []),
          ...platformActions.map(({ a, href }) => ({ id: `${ID}-action-${a.id}`, label: a.label, icon: href.startsWith('/') ? 'chevron_right' : 'open_in_new', onSelect: () => openLink(href) })),
        ]}
        onCopyJson={() => fill.document().then((doc) => navigator.clipboard.writeText(JSON.stringify(doc, null, 2)))}
        onDownloadAtif={download}
        onMakeEvalCase={makeEvalCase}
        fill={fill}
        onViewLogs={onViewLogs}
        initialMode={params.get('view') ? viewModeOf(params.get('view')) : undefined}
        onModeChange={(mode) => update({ view: viewParamOf(mode) })}
        initialSelection={params.get('node')}
        onSelectionChange={(id) => update({ node: id })}
        onOpenTrajectory={(id, replace) => update({ trajectory: id, node: null }, { push: !replace })}
      />
      <MakeEvalCaseDialog id={`${ID}-eval-case`} open={evalCaseOpen} onClose={() => setEvalCaseOpen(false)} model={evalModel ?? model} traceId={run.runId} />
    </>
  );
};

/**
 * The Traces route: a run page while `?trace=` names a run, else the list (`AdkTracesView`).
 * The switch lives here so neither page calls its hooks conditionally.
 */
export function useTraceParam(): { app: string; runId: string; env: string | undefined; clear: () => void } {
  const { app, params, update } = useParams();
  return { app, runId: params.get('trace') || '', env: params.get('env') || undefined, clear: () => update({ trace: null, trajectory: null }) };
}
