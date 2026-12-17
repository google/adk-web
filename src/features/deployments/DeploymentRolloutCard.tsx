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

import React, { useEffect, useRef, useState } from 'react';
import { Icon } from '../../styles/Icons.tsx';
import { CODE_FONT_FAMILY } from '../../ui/code/codeFont.ts';
import { Button } from '../../ui/foundation/Button.tsx';
import { CircularProgressIndicator } from '../../ui/progress-indicators/CircularProgressIndicator.tsx';
import { SectionCard } from '../../ui/shared/calm/SectionCard.tsx';
import type { Deployment } from '../../platform/core/adkTypes.ts';
import { TARGET_LABEL } from '../../platform/core/format.ts';
import { fill } from '../../platform/shared/evalFormat.ts';
import { PageStatusMark } from '../../platform/shared/PageFrame.tsx';
import {
  cancelDeployJob,
  isDeployJobActive,
  type DeployJobSnapshot,
  type DeployRolloutStep,
} from './deployJobStore.ts';
import {
  ACC_DEP_ROLLOUT_DISMISS,
  ACC_DEP_ROLLOUT_HIDE_LOG,
  ACC_DEP_ROLLOUT_RUNNING_REMOTE,
  ACC_DEP_ROLLOUT_SHOW_LOG,
  ACC_DEP_ROLLOUT_TITLE_CANCELLED,
  ACC_DEP_ROLLOUT_TITLE_FAILED,
  ACC_DEP_ROLLOUT_TITLE_INTERRUPTED,
  ACC_DEP_ROLLOUT_TITLE_RUNNING,
  ACC_DEP_ROLLOUT_TITLE_SUCCEEDED,
  ADK_DEPLOY_DIALOG_CANCEL,
  ADK_DEPLOY_DIALOG_CANCELLING,
  ADK_DEPLOY_DIALOG_LOG_WAIT,
  ADK_DEPLOY_DIALOG_OUTPUT,
  ADK_DEPLOY_DIALOG_STARTING,
  ADK_DEPLOY_DIALOG_SUCCEEDED_WITH_WARNING,
} from '../../copy.ts';

const ID = 'adk-deploy-rollout';

const StepStatusIcon: React.FC<{ status: DeployRolloutStep['status'] }> = ({ status }) => {
  if (status === 'done') {
    return (
      <Icon size={16} className="shrink-0 text-ui-positive">
        check_circle
      </Icon>
    );
  }
  if (status === 'failed') {
    return (
      <Icon size={16} className="shrink-0 text-ui-error">
        error
      </Icon>
    );
  }
  return (
    <span aria-hidden className="inline-flex size-4 shrink-0 items-center justify-center">
      <span className="size-2 animate-pulse rounded-full bg-[color:var(--sys-color-accent-fixed)] motion-reduce:animate-none" />
    </span>
  );
};

const RolloutHeaderStatus: React.FC<{
  deployment: Deployment;
  job: DeployJobSnapshot | null;
}> = ({ deployment, job }) => {
  if (!job) {
    return (
      <>
        <CircularProgressIndicator
          isIndeterminate
          size={18}
          strokeWidth={2}
          className="shrink-0 text-[var(--sys-color-accent-fixed)]"
        />
        <span>{ACC_DEP_ROLLOUT_RUNNING_REMOTE}</span>
      </>
    );
  }
  if (isDeployJobActive(job)) {
    const targetLabel = TARGET_LABEL[deployment.target] ?? deployment.target;
    return (
      <>
        <CircularProgressIndicator
          isIndeterminate
          size={18}
          strokeWidth={2}
          className="shrink-0 text-[var(--sys-color-accent-fixed)]"
        />
        <span>
          {job.phase === 'starting'
            ? ADK_DEPLOY_DIALOG_STARTING
            : fill(ACC_DEP_ROLLOUT_TITLE_RUNNING, { target: targetLabel })}
        </span>
      </>
    );
  }
  if (job.phase === 'succeeded') {
    return job.warning ? (
      <PageStatusMark tone="warning" label={ADK_DEPLOY_DIALOG_SUCCEEDED_WITH_WARNING} />
    ) : (
      <PageStatusMark tone="positive" label={ACC_DEP_ROLLOUT_TITLE_SUCCEEDED} />
    );
  }
  if (job.phase === 'cancelled') {
    return <PageStatusMark tone="neutral" label={ACC_DEP_ROLLOUT_TITLE_CANCELLED} />;
  }
  if (job.phase === 'interrupted') {
    return <PageStatusMark tone="warning" label={ACC_DEP_ROLLOUT_TITLE_INTERRUPTED} />;
  }
  return <PageStatusMark tone="error" label={ACC_DEP_ROLLOUT_TITLE_FAILED} />;
};

export const DeploymentRolloutCard: React.FC<{
  app: string;
  deployment: Deployment;
  job: DeployJobSnapshot | null;
  onDismiss?: () => void;
}> = ({ app, deployment, job, onDismiss }) => {
  const remoteDeploying = deployment.deployState === 'deploying';
  const [logToggle, setLogToggle] = useState<{ jobId: string | null; open: boolean } | null>(null);
  const logRef = useRef<HTMLPreElement | null>(null);

  const active = job ? isDeployJobActive(job) : remoteDeploying;
  const phase = job?.phase ?? 'running';
  const autoExpanded = phase === 'failed' || phase === 'interrupted';
  const logKey = job?.jobId ?? null;
  const logOpen = logToggle && logToggle.jobId === logKey ? logToggle.open : autoExpanded;
  const logText = job?.logLines.join('\n') ?? '';

  useEffect(() => {
    const el = logRef.current;
    if (el && logOpen) el.scrollTop = el.scrollHeight;
  }, [logText, logOpen]);

  if (!job && !remoteDeploying) return null;

  return (
    <SectionCard id={`${ID}-status`} data-phase={phase} innerClassName="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="status" className="flex min-w-0 items-center gap-2 body-medium text-ui-on-surface">
          <RolloutHeaderStatus deployment={deployment} job={job} />
        </div>
        {job && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              id={`${ID}-log-toggle`}
              type="button"
              variant="on-surface"
              size="ui-small"
              aria-expanded={logOpen}
              aria-controls={`${ID}-log`}
              trailingIcon={<Icon size={16}>{logOpen ? 'expand_less' : 'expand_more'}</Icon>}
              onClick={() => setLogToggle({ jobId: logKey, open: !logOpen })}
            >
              {logOpen ? ACC_DEP_ROLLOUT_HIDE_LOG : ACC_DEP_ROLLOUT_SHOW_LOG}
            </Button>
            {active ? (
              <Button
                id={`${ID}-cancel`}
                type="button"
                variant="on-surface"
                size="ui-small"
                disabled={!job.jobId || job.cancelling}
                onClick={() => void cancelDeployJob(app)}
              >
                {job.cancelling ? ADK_DEPLOY_DIALOG_CANCELLING : ADK_DEPLOY_DIALOG_CANCEL}
              </Button>
            ) : (
              onDismiss && (
                <Button id={`${ID}-dismiss`} type="button" variant="on-surface" size="ui-small" onClick={onDismiss}>
                  {ACC_DEP_ROLLOUT_DISMISS}
                </Button>
              )
            )}
          </div>
        )}
      </div>

      {job && job.steps.length > 0 && (
        <ol id={`${ID}-steps`} className="flex flex-col gap-1.5 border-t border-ui-on-surface-low pt-3">
          {job.steps.map((step) => (
            <li key={step.id} data-rollout-step={step.id} data-step-status={step.status} className="flex items-center gap-2">
              <StepStatusIcon status={step.status} />
              <span className="body-small font-medium text-ui-on-surface">{step.label}</span>
              {step.message && step.message !== step.label && (
                <span className="min-w-0 truncate body-small text-ui-on-surface-variant">{step.message}</span>
              )}
            </li>
          ))}
        </ol>
      )}

      {job?.warning && (
        <p id={`${ID}-warning`} role="alert" className="body-small text-ui-on-surface [text-wrap:pretty]">
          {job.warning}
        </p>
      )}
      {job?.error && (
        <p id={`${ID}-error`} role="alert" className="body-small text-ui-error [text-wrap:pretty]">
          {job.error}
        </p>
      )}

      {job && logOpen && (
        <pre
          ref={logRef}
          id={`${ID}-log`}
          aria-label={ADK_DEPLOY_DIALOG_OUTPUT}
          className="scroll-thin max-h-[260px] overflow-auto whitespace-pre-wrap break-words rounded-large bg-[var(--sys-color-code-background)] px-4 py-3 text-[13px] leading-5 text-[color:var(--sys-color-code-primary-text)]"
          style={{ fontFamily: CODE_FONT_FAMILY }}
        >
          {logText || (active ? ADK_DEPLOY_DIALOG_LOG_WAIT : ADK_DEPLOY_DIALOG_OUTPUT)}
        </pre>
      )}
    </SectionCard>
  );
};
