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
 * Guided setup dialog for a data source (`CliStepDialog.tsx` + `NewDeployDialog.tsx` pattern).
 *
 * - Shows "Ask your project admin" (or org/billing admin) for non-self-serve requirements.
 * - Provides one-click confirmation + job runner (`POST /api/v1/sources/{source}/setup`) ONLY for
 *   `self_serve: true` free, reversible API steps (when writes are allowed).
 * - Shows deep links (`Open in Cloud Console`, `Read docs`), shell command snippet, and "Check again"
 *   for paid tiers, allowlists, and IAM grants.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Button } from '../../ui/foundation/Button.tsx';
import { CircularProgressIndicator } from '../../ui/progress-indicators/CircularProgressIndicator.tsx';
import { GetCodeSnippet } from '../../ui/shared/GetCodeSnippet.tsx';
import { CODE_FONT_FAMILY } from '../../ui/code/codeFont.ts';
import { ACC_CARD_BUTTON, ACC_CARD_INSET_FILL } from '../../ui/shared/card.ts';
import { ACC_TEXT_ACTION } from '../../ui/shared/hoverInk.ts';
import { PageStatusMark } from '../../platform/shared/PageFrame.tsx';
import { ADK_ROW_SPAN, ADK_TONAL_ON_DIALOG, Fact, FormDialog, Rows } from '../../platform/shared/fields.tsx';
import { useCapabilities } from '../../platform/shared/capabilitiesStore.ts';
import type { JobEvent } from '../../hub/index.ts';
import {
  getSourcesTransport,
  isSafeHttpsUrl,
  isSelfServeRequirement,
  type SourceRequirement,
  type SourceStatusEntry,
  type SourcesTransport,
} from './sourcesApi.ts';
import {
  ACC_SOURCES_CANCEL,
  ACC_SOURCES_CANCELLING,
  ACC_SOURCES_CHECK_AGAIN,
  ACC_SOURCES_CHECK_FAILED,
  ACC_SOURCES_CLI_LABEL,
  ACC_SOURCES_DONE,
  ACC_SOURCES_FEEDS_LABEL,
  ACC_SOURCES_FREE_REVERSIBLE_LEAD,
  ACC_SOURCES_JOB_CANCELLED,
  ACC_SOURCES_JOB_FAILED,
  ACC_SOURCES_JOB_LOG_WAIT,
  ACC_SOURCES_JOB_OUTPUT,
  ACC_SOURCES_JOB_RUNNING,
  ACC_SOURCES_JOB_STARTING,
  ACC_SOURCES_JOB_SUCCEEDED,
  ACC_SOURCES_KIND_LABELS,
  ACC_SOURCES_MANUAL_ONLY_LEAD,
  ACC_SOURCES_OPEN_CONSOLE,
  ACC_SOURCES_PROJECT_LABEL,
  ACC_SOURCES_READ_DOCS,
  ACC_SOURCES_READ_ONLY_NOTE,
  ACC_SOURCES_READY_LEAD,
  ACC_SOURCES_RUN_SETUP,
  ACC_SOURCES_SELF_SERVE_BADGE,
  ACC_SOURCES_STOP,
  ACC_SOURCES_WHO_LABELS,
  accSourcesCommandHint,
  accSourcesCostNote,
  accSourcesDialogTitle,
} from '../../copy/sources.ts';

type JobPhase = 'idle' | 'starting' | 'running' | 'succeeded' | 'failed' | 'cancelled';

function formatJobEvent(event: JobEvent): string | null {
  if (typeof event.message === 'string' && event.message) return event.message;
  if (typeof event.text === 'string' && event.text) return event.text;
  if (event.type === 'error') {
    const err = event.error as Record<string, unknown> | undefined;
    if (err && typeof err.message === 'string') return err.message;
  }
  return null;
}

const RequirementDetails: React.FC<{ req: SourceRequirement; prefixId: string }> = ({ req, prefixId }) => (
  <div id={prefixId} className={`${ADK_ROW_SPAN} flex flex-col gap-2 rounded-large ${ACC_CARD_INSET_FILL} p-4`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="body-medium-emphasized text-ui-on-surface">{req.label}</span>
      <span className="body-small text-ui-on-surface-variant">
        {isSelfServeRequirement(req) ? ACC_SOURCES_SELF_SERVE_BADGE : ACC_SOURCES_WHO_LABELS[req.who]}
      </span>
    </div>
    <span className="body-small text-ui-on-surface-variant">
      {ACC_SOURCES_KIND_LABELS[req.kind]}: {req.id}
    </span>
    {req.cost_note && <p className="body-small text-ui-on-surface">{accSourcesCostNote(req.cost_note)}</p>}
    <div className="flex flex-wrap items-center gap-3">
      {isSafeHttpsUrl(req.how.console_url) && (
        <a
          href={req.how.console_url}
          target="_blank"
          rel="noopener noreferrer"
          className={ACC_TEXT_ACTION}
        >
          {ACC_SOURCES_OPEN_CONSOLE}
        </a>
      )}
      {isSafeHttpsUrl(req.how.docs_url) && (
        <a
          href={req.how.docs_url}
          target="_blank"
          rel="noopener noreferrer"
          className={ACC_TEXT_ACTION}
        >
          {ACC_SOURCES_READ_DOCS}
        </a>
      )}
    </div>
    {req.how.command && <GetCodeSnippet language="shell" label={ACC_SOURCES_CLI_LABEL} code={req.how.command} />}
  </div>
);

export interface SourceSetupDialogProps {
  open: boolean;
  onClose: () => void;
  entry: SourceStatusEntry;
  project?: string | null;
  transport?: SourcesTransport;
  onCheckAgain?: () => Promise<void> | void;
}

export const SourceSetupDialog: React.FC<SourceSetupDialogProps> = ({
  open,
  onClose,
  entry,
  project,
  transport,
  onCheckAgain,
}) => {
  const { canWrite } = useCapabilities();
  const readOnly = !canWrite;
  const id = `acc-source-setup-${entry.id}`;
  const unsatisfied = entry.requirements.filter((r) => !r.satisfied);
  const selfServeSteps = unsatisfied.filter(isSelfServeRequirement);
  const manualSteps = unsatisfied.filter((r) => !isSelfServeRequirement(r));
  const canRunSelfServe = selfServeSteps.length > 0 && !readOnly;

  const [phase, setPhase] = useState<JobPhase>('idle');
  const [jobId, setJobId] = useState<string | null>(null);
  const [logLines, setLogLines] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [checking, setChecking] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) {
      setPhase('idle');
      setJobId(null);
      setLogLines([]);
      setError(null);
      setCancelling(false);
      setChecking(false);
    }
  }

  useEffect(
    () => () => {
      abortRef.current?.abort();
      abortRef.current = null;
    },
    [],
  );

  const handleClose = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    onClose();
  };

  const activeTransport = transport ?? getSourcesTransport();
  const running = phase === 'starting' || phase === 'running';
  const finished = phase === 'succeeded' || phase === 'failed' || phase === 'cancelled';
  const inJobView = running || finished;

  const handleCheckAgain = async () => {
    if (checking || !onCheckAgain) return;
    setChecking(true);
    setError(null);
    try {
      await onCheckAgain();
    } catch (err) {
      setError(err instanceof Error ? err.message : ACC_SOURCES_CHECK_FAILED);
    } finally {
      setChecking(false);
    }
  };

  const handleStartSetup = async () => {
    if (!canRunSelfServe || running) return;
    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    setPhase('starting');
    setError(null);
    setLogLines([]);
    setCancelling(false);

    try {
      const started = await activeTransport.startSourceSetup(entry.id, {
        project: project ?? undefined,
        signal: abort.signal,
      });
      if (abort.signal.aborted) return;
      setJobId(started.job_id);
      setPhase('running');

      let finalPhase: JobPhase = 'succeeded';
      for await (const event of activeTransport.streamJobEvents(started.job_id, 0, abort.signal)) {
        if (abort.signal.aborted) return;
        const line = formatJobEvent(event);
        if (line) {
          setLogLines((prev) => [...prev, line]);
        }
        if (event.type === 'error') {
          const errObj = event.error as Record<string, unknown> | undefined;
          if (errObj && typeof errObj.message === 'string') {
            setError(errObj.message);
          }
          finalPhase = 'failed';
        }
        if (event.type === 'job_end') {
          finalPhase =
            event.state === 'succeeded'
              ? 'succeeded'
              : event.state === 'cancelled'
                ? 'cancelled'
                : 'failed';
        }
      }
      setPhase(finalPhase);
      if (finalPhase === 'succeeded' && onCheckAgain) {
        await onCheckAgain();
      }
    } catch (err) {
      if (abort.signal.aborted) return;
      setError(err instanceof Error ? err.message : ACC_SOURCES_JOB_FAILED);
      setPhase('failed');
    }
  };

  const handleStop = async () => {
    if (!jobId || cancelling) return;
    setCancelling(true);
    try {
      await activeTransport.cancelJob(jobId);
    } catch {
      setCancelling(false);
    }
  };

  const lead =
    unsatisfied.length === 0
      ? ACC_SOURCES_READY_LEAD
      : selfServeSteps.length > 0
        ? ACC_SOURCES_FREE_REVERSIBLE_LEAD
        : ACC_SOURCES_MANUAL_ONLY_LEAD;

  const actions = running ? (
    <Button
      key="stop"
      id={`${id}-stop`}
      type="button"
      variant="on-surface"
      size="ui-small"
      disabled={!jobId || cancelling}
      onClick={() => void handleStop()}
    >
      {cancelling ? ACC_SOURCES_CANCELLING : ACC_SOURCES_STOP}
    </Button>
  ) : finished ? (
    <>
      {onCheckAgain && (
        <Button
          key="recheck"
          id={`${id}-check-again`}
          type="button"
          {...ACC_CARD_BUTTON}
          disabled={checking}
          onClick={() => void handleCheckAgain()}
        >
          {ACC_SOURCES_CHECK_AGAIN}
        </Button>
      )}
      <Button
        key="done"
        id={`${id}-done`}
        type="button"
        variant="tonal-kit"
        size="ui-small"
        className={ADK_TONAL_ON_DIALOG}
        onClick={handleClose}
      >
        {ACC_SOURCES_DONE}
      </Button>
    </>
  ) : (
    <>
      <Button key="cancel" id={`${id}-cancel`} type="button" variant="on-surface" size="ui-small" onClick={handleClose}>
        {ACC_SOURCES_CANCEL}
      </Button>
      {onCheckAgain && (
        <Button
          key="recheck"
          id={`${id}-check-again`}
          type="button"
          {...ACC_CARD_BUTTON}
          disabled={checking}
          onClick={() => void handleCheckAgain()}
        >
          {ACC_SOURCES_CHECK_AGAIN}
        </Button>
      )}
      {canRunSelfServe && (
        <Button
          key="confirm"
          id={`${id}-confirm`}
          type="submit"
          variant="tonal-kit"
          size="ui-small"
          className={ADK_TONAL_ON_DIALOG}
        >
          {ACC_SOURCES_RUN_SETUP}
        </Button>
      )}
    </>
  );

  return (
    <FormDialog
      id={id}
      open={open}
      onClose={handleClose}
      title={accSourcesDialogTitle(entry.label)}
      lead={<p>{lead}</p>}
      onSubmit={canRunSelfServe && !inJobView ? () => void handleStartSetup() : undefined}
      actions={actions}
    >
      {inJobView ? (
        <div id={`${id}-job`} className="flex flex-col gap-3">
          <div id={`${id}-job-status`} role="status" className="flex items-center gap-2 body-medium text-ui-on-surface">
            {running ? (
              <>
                <CircularProgressIndicator isIndeterminate size={18} strokeWidth={2} className="text-[var(--sys-color-accent-fixed)]" />
                <span>{phase === 'starting' ? ACC_SOURCES_JOB_STARTING : ACC_SOURCES_JOB_RUNNING}</span>
              </>
            ) : phase === 'succeeded' ? (
              <PageStatusMark tone="positive" label={ACC_SOURCES_JOB_SUCCEEDED} />
            ) : phase === 'cancelled' ? (
              <PageStatusMark tone="neutral" label={ACC_SOURCES_JOB_CANCELLED} />
            ) : (
              <PageStatusMark tone="error" label={ACC_SOURCES_JOB_FAILED} />
            )}
          </div>
          {error && (
            <p id={`${id}-error`} className="body-small text-ui-error">
              {error}
            </p>
          )}
          <pre
            id={`${id}-log`}
            aria-label={ACC_SOURCES_JOB_OUTPUT}
            className="scroll-thin h-56 overflow-auto whitespace-pre-wrap break-words rounded-large bg-[var(--sys-color-code-background)] px-4 py-3 text-[13px] leading-5 text-[color:var(--sys-color-code-primary-text)]"
            style={{ fontFamily: CODE_FONT_FAMILY }}
          >
            {logLines.join('\n') || (running ? ACC_SOURCES_JOB_LOG_WAIT : ACC_SOURCES_JOB_OUTPUT)}
          </pre>
        </div>
      ) : (
        <Rows id={`${id}-rows`}>
          {project && (
            <Fact id={`${id}-project`} label={ACC_SOURCES_PROJECT_LABEL}>
              {project}
            </Fact>
          )}
          <Fact id={`${id}-feeds`} label={ACC_SOURCES_FEEDS_LABEL}>
            {entry.feeds.join(', ')}
          </Fact>
          {readOnly && selfServeSteps.length > 0 && (
            <p id={`${id}-readonly`} className={`${ADK_ROW_SPAN} body-small text-ui-on-surface-variant`}>
              {ACC_SOURCES_READ_ONLY_NOTE}
            </p>
          )}
          {error && (
            <p id={`${id}-error`} className={`${ADK_ROW_SPAN} body-small text-ui-error`}>
              {error}
            </p>
          )}
          {selfServeSteps.map((req) => (
            <RequirementDetails key={`${req.kind}:${req.id}`} req={req} prefixId={`${id}-req-${req.id}`} />
          ))}
          {manualSteps.map((req) => (
            <RequirementDetails key={`${req.kind}:${req.id}`} req={req} prefixId={`${id}-req-${req.id}`} />
          ))}
          {selfServeSteps.length > 0 && (
            <div className={ADK_ROW_SPAN}>
              <GetCodeSnippet language="shell" label={ACC_SOURCES_CLI_LABEL} code={accSourcesCommandHint(entry.id, project)} />
            </div>
          )}
        </Rows>
      )}
    </FormDialog>
  );
};
