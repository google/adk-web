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
 * The Agent Overview's lifecycle words and its one next best action. The stages are ACC's five ADLC stages (`Build`,
 * `Evaluate`, `Ship`, `Operate`, `Improve`) from `agentOverviewModel.ts`; the Overview draws them as the
 * lifecycle ring and its inline stage items (`ring/`), which read the words here:
 * - `blockerText` / `stageDetail`: what blocks a stage, as the stage item's row says it.
 * - `nbaWords`: the next best action's words, what to do and why.
 * - `NextBestActionRow`: the action as one real UI kit button (it should
 *   feel like a button), drawn in the stage item `nbaStageOf` picks: the stage the action works in when the agent
 *   skipped it (Run an eval on a skipped Evaluate), else the current stage's.
 *
 * The linear lifecycle bar this file drew (`LifecycleBar`, its knob and dashed route) left when the ring replaced it.
 */
import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '../../../ui/foundation/Button.tsx';
import { cn } from '../../../lib/utils.ts';
import { ROUTES } from '../../../routes.ts';
import { envLabelOf, envTierRoleOf } from '../../../ui/shared/environment.ts';
import { CommandButton } from '../../../ui/shared/calm/CommandButton.tsx';
import { ACC_ROW_ACTIONS } from '../../../ui/shared/calm/calm.ts';
import { spotQuery, type SpotId } from '../../../ui/shared/spot.ts';
import { useAppNavigate } from '../../../platform/core/state.ts';
import { useCapabilities } from '../../../platform/shared/capabilitiesStore.ts';
import { rowAttention } from '../../../platform/core/extensionRowsModel.ts';
import type { Blocker, NextBestAction, OverviewStage } from '../../../platform/fleet/agentOverviewModel.ts';
import {
  accAgentCopyCommandFor,
  ACC_OVERVIEW_BLOCK_EVAL_BELOW_GATE,
  ACC_OVERVIEW_BLOCK_EVAL_INCONCLUSIVE,
  ACC_OVERVIEW_BLOCK_EVAL_REGRESSION,
  ACC_OVERVIEW_IN_PROD,
  ACC_OVERVIEW_NAV,
  ACC_OVERVIEW_NBA_ATTENTION,
  ACC_OVERVIEW_NBA_ATTENTION_WHY,
  ACC_OVERVIEW_NBA_CREATE_DATASET,
  ACC_OVERVIEW_NBA_CREATE_DATASET_WHY,
  ACC_OVERVIEW_NBA_DEPLOY_FAILED,
  ACC_OVERVIEW_NBA_ERROR_RATE,
  ACC_OVERVIEW_NBA_EVAL_FAILED,
  ACC_OVERVIEW_NBA_EVAL_REGRESSED,
  ACC_OVERVIEW_NBA_IMPROVE,
  ACC_OVERVIEW_NBA_IMPROVE_WHY,
  ACC_OVERVIEW_NBA_LABEL,
  ACC_OVERVIEW_NBA_LATENCY,
  ACC_OVERVIEW_NBA_MONITOR,
  ACC_OVERVIEW_NBA_MONITOR_WHY,
  ACC_OVERVIEW_NBA_RUN_EVAL,
  ACC_OVERVIEW_NBA_VIEW,
  ACC_OVERVIEW_NBA_VIEW_DATASETS,
  ACC_OVERVIEW_NBA_VIEW_EVALS,
  ACC_OVERVIEW_NBA_VIEW_TRACES,
  ADK_NAV_DATASETS,
  ADK_NAV_DEPLOYMENTS,
  ADK_NAV_EVAL_RUNS,
  ADK_NAV_MONITORING,
  ADK_NAV_PLAYGROUND,
  ADK_NAV_TRACES,
  accOverviewAskForRole,
  accOverviewBlockNoEval,
  accOverviewBlockNotDeployed,
  accOverviewBlocked,
  accOverviewNbaDeploy,
  accOverviewNbaDeployFailedWhy,
  accOverviewNbaDeployWhy,
  accOverviewNbaName,
  accOverviewNext,
  accOverviewSkippedEval,
} from '../../../copy.ts';

export const blockerText = (b: Blocker): string => {
  const env = envLabelOf(b.env);
  switch (b.kind) {
    case 'no-eval':
      return accOverviewBlockNoEval(env);
    case 'eval.regression':
      return ACC_OVERVIEW_BLOCK_EVAL_REGRESSION;
    case 'eval.below_gate':
      return ACC_OVERVIEW_BLOCK_EVAL_BELOW_GATE;
    case 'eval.inconclusive':
      return ACC_OVERVIEW_BLOCK_EVAL_INCONCLUSIVE;
    default:
      return accOverviewBlockNotDeployed(env);
  }
};

/**
 * A stage's second line: what blocks the next stage (current), what blocks this one (ahead), where the agent went
 * without it (skipped: "Deployed to Staging with no eval run"); nothing once finished.
 */
export function stageDetail(stage: OverviewStage): string | null {
  if (stage.state === 'done' || stage.notApplicable) return null;
  if (stage.state === 'skipped') return stage.blocker ? accOverviewSkippedEval(envLabelOf(stage.blocker.env)) : null;
  if (stage.state === 'current') {
    // A runtime breach or an unexplained eval regression is what the stage is about now, in the hub's words (as Home's to-do).
    if (stage.attention) return stage.attention;
    if (stage.blocker) return accOverviewNext(blockerText(stage.blocker));
    if (stage.note) return stage.note;
    return stage.id === 'Operate' ? ACC_OVERVIEW_IN_PROD : null;
  }
  return stage.blocker ? accOverviewBlocked(blockerText(stage.blocker)) : null;
}

const PAGE_NAME: Record<string, string> = {
  [ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS]: ADK_NAV_DEPLOYMENTS,
  [ROUTES.DEV_TOOLS_ADK_EVAL_RUNS]: ADK_NAV_EVAL_RUNS,
  [ROUTES.DEV_TOOLS_ADK_MONITORING]: ADK_NAV_MONITORING,
  [ROUTES.DEV_TOOLS_ADK_PLAYGROUND]: ADK_NAV_PLAYGROUND,
  [ROUTES.DEV_TOOLS_ADK_DATASETS]: ADK_NAV_DATASETS,
  [ROUTES.DEV_TOOLS_ADK_TRACES]: ADK_NAV_TRACES,
};

/** The page an action opens, as the left panel names it: the end of its button's accessible name. */
const nbaPageName = (nba: NextBestAction): string => PAGE_NAME[nba.route] ?? ACC_OVERVIEW_NAV;

/** The action's words: what to do, and why when the agent's facts say it. */
export function nbaWords(nba: NextBestAction): { title: string; why?: string } {
  const hubLabel = nba.label?.trim();
  const withHub = (out: { title: string; why?: string }): { title: string; why?: string } =>
    hubLabel ? { ...out, title: hubLabel, ...(nba.reason && !out.why ? { why: nba.reason } : {}) } : out;
  switch (nba.kind) {
    case 'deploy-failed':
      return withHub({
        title: ACC_OVERVIEW_NBA_DEPLOY_FAILED,
        why: nba.row ? accOverviewNbaDeployFailedWhy(nba.row.env ? envLabelOf(nba.row.env) : nba.row.target, nba.row.state) : undefined,
      });
    case 'error-rate':
      return withHub({ title: ACC_OVERVIEW_NBA_ERROR_RATE, why: attentionWhy(nba) });
    case 'latency':
      return withHub({ title: ACC_OVERVIEW_NBA_LATENCY, why: attentionWhy(nba) });
    case 'eval-regressed':
      return withHub({ title: ACC_OVERVIEW_NBA_EVAL_REGRESSED, why: attentionWhy(nba) });
    case 'attention':
      return withHub({ title: ACC_OVERVIEW_NBA_ATTENTION, why: attentionWhy(nba) });
    case 'eval-failed':
      return withHub({ title: ACC_OVERVIEW_NBA_EVAL_FAILED, why: nba.reason ?? (nba.blocker && blockerText(nba.blocker)) });
    case 'create-dataset':
      return withHub({ title: ACC_OVERVIEW_NBA_CREATE_DATASET, why: ACC_OVERVIEW_NBA_CREATE_DATASET_WHY });
    case 'improve':
      return withHub({ title: ACC_OVERVIEW_NBA_IMPROVE, why: ACC_OVERVIEW_NBA_IMPROVE_WHY });
    case 'run-eval':
      return withHub({ title: ACC_OVERVIEW_NBA_RUN_EVAL, why: nba.reason ?? (nba.blocker && blockerText(nba.blocker)) });
    case 'deploy': {
      const env = nba.env ? envLabelOf(nba.env) : '';
      return withHub({ title: accOverviewNbaDeploy(env), why: env ? accOverviewNbaDeployWhy(env) : undefined });
    }
    case 'monitor':
      return withHub({ title: ACC_OVERVIEW_NBA_MONITOR, why: nba.reason ?? ACC_OVERVIEW_NBA_MONITOR_WHY });
    case 'view': {
      const reason = nba.reason ?? (nba.blocker && blockerText(nba.blocker));
      const title =
        nba.route === ROUTES.DEV_TOOLS_ADK_EVAL_RUNS
          ? ACC_OVERVIEW_NBA_VIEW_EVALS
          : nba.route === ROUTES.DEV_TOOLS_ADK_TRACES
            ? ACC_OVERVIEW_NBA_VIEW_TRACES
            : nba.route === ROUTES.DEV_TOOLS_ADK_DATASETS
              ? ACC_OVERVIEW_NBA_VIEW_DATASETS
              : ACC_OVERVIEW_NBA_VIEW;
      return withHub({ title, why: reason && nba.role ? accOverviewAskForRole(reason, nba.role) : reason });
    }
  }
}

/** A row's attention, as the hub says it: the classified reason, else the row's own, else the generic line. */
function attentionWhy(nba: NextBestAction): string {
  if (nba.reason?.trim()) return nba.reason.trim();
  const reason = nba.row ? rowAttention(nba.row) : null;
  return typeof reason === 'string' ? reason : ACC_OVERVIEW_NBA_ATTENTION_WHY;
}

/**
 * The button's UI kit variant: tonal, on the section card (surface-bright). Surface-dim in light and
 * dark (the repo's `tonal-kit` paints surface-bright in dark, the card's own fill, so dark takes surface-dim back).
 */
const NBA_BUTTON_LOOK = { variant: 'tonal-kit', className: 'dark:!bg-ui-surface-dim' } as const;

const isProd = (nba: Pick<NextBestAction, 'env' | 'envTier'>) =>
  !!nba.env && (nba.envTier !== undefined ? nba.envTier === 'prod' : envTierRoleOf({ env: nba.env }) === 'prod');

export function nbaSpotOf(nba: NextBestAction): SpotId | undefined {
  if (nba.kind === 'run-eval') return 'eval-runs:run';
  if (nba.kind === 'eval-failed' || nba.kind === 'eval-regressed') return 'eval-runs:compare';
  if (nba.kind === 'create-dataset') return 'datasets:new';
  if (nba.kind === 'error-rate') return 'monitoring:error-rate';
  if (nba.kind === 'latency') return 'monitoring:latency';
  if (nba.kind === 'deploy') return isProd(nba) ? 'deployments:prod' : 'deployments:promote';
  if (nba.kind === 'deploy-failed') return 'deployments:failed';
  if (nba.kind === 'attention' && nba.route === ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS) return 'deployments:failed';
  if (nba.kind === 'view' && nba.route === ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS) return isProd(nba) ? 'deployments:prod' : 'deployments:promote';
  return undefined;
}

/** The Agents CLI twin, only where a real command does the step (`cli/src/google/agents/cli/eval`, `deploy`). */
export function nbaCommandOf(nba: NextBestAction): string | undefined {
  if (nba.kind === 'run-eval' || nba.kind === 'eval-failed' || nba.kind === 'eval-regressed') return 'agents-cli eval run';
  // No non-deprecated dataset-creation CLI command yet.
  if (nba.kind === 'deploy' || nba.kind === 'deploy-failed') return 'agents-cli deploy';
  return undefined;
}

/**
 * The one next best action, in the stage item `nbaStageOf` picks: one UI kit button, 36px (`ui-small`), a pill, its label the
 * action (`nbaWords().title`), text only, navigating with `?spot=`. Why stays in its name (`accOverviewNbaName`), which
 * ends with the page it opens. Where the Agents CLI performs the step, a hover/focus-revealed CLI copy twin sits next
 * to the button.
 */
export const NextBestActionRow: React.FC<{ nba: NextBestAction }> = ({ nba }) => {
  const navigate = useAppNavigate();
  const [searchParams] = useSearchParams();
  const { canWrite, canWriteCloud } = useCapabilities({ params: searchParams });
  const { title, why } = nbaWords(nba);
  const look = NBA_BUTTON_LOOK;
  const spot = nbaSpotOf(nba);
  const canRunCommand = nba.kind === 'deploy' || nba.kind === 'deploy-failed' ? canWriteCloud : canWrite;
  const command = canRunCommand ? nbaCommandOf(nba) : undefined;
  return (
    <div
      role="group"
      aria-label={ACC_OVERVIEW_NBA_LABEL}
      className="group flex w-fit min-w-0 max-w-full items-center gap-1"
      data-lifecycle-nba=""
      data-nba-kind={nba.kind}
      data-nba-action="tonal"
    >
      <Button
        id="agent-overview-nba"
        type="button"
        variant={look.variant}
        size="ui-small"
        aria-label={accOverviewNbaName(title, why, nbaPageName(nba))}
        className={cn('min-w-0 max-w-full shrink cursor-pointer max-sm:h-auto max-sm:min-h-8 max-sm:py-1.5 max-sm:text-left', look.className)}
        onClick={() => navigate(nba.route, spotQuery(spot, nba.params ?? {}))}
      >
        <span data-nba-title className="max-sm:whitespace-normal">{title}</span>
      </Button>
      {command && (
        <div className={ACC_ROW_ACTIONS}>
          <CommandButton id="agent-nba-cmd" command={command} label={accAgentCopyCommandFor(title)} />
        </div>
      )}
    </div>
  );
};
