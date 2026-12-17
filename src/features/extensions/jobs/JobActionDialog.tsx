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
 * An extension's job dialog (route 18j): the extension's way to connect an agent, such as
 * Agent Channels' Publish an agent. Every step is one dialog with footer actions, the confirm tonal beside
 * a text Cancel, and no accent fill inside it:
 *
 * 1. Pick: the agent (unless the press already named it), then what to run, as option cards: the agent's job
 *    actions from this extension (`agent-actions/v1` `result: job`), each with its brand mark when it names one.
 * 2. Run: the run's stages as one-line rows with a trailing mark: a spinner while running, a check when done,
 *    the error mark when one failed. A step that waits for the person shows what to do there: a link to open, values to
 *    copy, and fields to fill (a secret one masked). Continue starts the run again with what they typed; the inputs go
 *    to the hub in that request only.
 * 3. Done: the run's own next step (`next_step`: a link such as Open in Slack), or why it stopped and Try again.
 *
 * On the team instance nothing runs here: the dialog says to start it from a local ACC and shows the command.
 * When no fixed agent is given, `agents` is empty, and `command` is set, the dialog shows the CLI command with a single Done button.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { cn } from '../../../lib/utils.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { Button } from '../../../ui/foundation/Button.tsx';
import { CircularProgressIndicator } from '../../../ui/progress-indicators/CircularProgressIndicator.tsx';
import { ACC_CARD_GAP } from '../../../ui/shared/calm/calm.ts';
import { CommandButton } from '../../../ui/shared/calm/CommandButton.tsx';
import { ACC_TEXT_ACTION } from '../../../ui/shared/hoverInk.ts';
import { Fact, FactList } from '../../../ui/shared/FactList.tsx';
import { OptionCard } from '../../../ui/shared/OptionCard.tsx';
import { CODE_FONT_FAMILY } from '../../../ui/code/codeFont.ts';
import { hubKeys, staleFor, type AgentActionSpec } from '../../../hub/index.ts';
import { useHubClient, type HubClient } from '../../../platform/query/index.ts';
import { ExtensionMark, isSafeExtensionMark } from '../../../platform/extensions/brandMarks.tsx';
import { ADK_TONAL_ON_DIALOG, FormDialog, FormSelectField, FormTextField, Rows } from '../../../platform/shared/fields.tsx';
import { stagesOf, useActionJob, type JobHandoff } from './actionJob.ts';
import {
  ACC_EXT_JOB_AGENT_LABEL,
  ACC_EXT_JOB_AGENT_PLACEHOLDER,
  ACC_EXT_JOB_CANCEL,
  ACC_EXT_JOB_CHOICE_PLACEHOLDER,
  ACC_EXT_JOB_CLI_FALLBACK_LEAD,
  ACC_EXT_JOB_CONTINUE,
  ACC_EXT_JOB_COPY,
  ACC_EXT_JOB_DONE,
  ACC_EXT_JOB_FAILED,
  ACC_EXT_JOB_LOADING_ACTIONS,
  ACC_EXT_JOB_LOG_LABEL,
  ACC_EXT_JOB_NO_ACTIONS,
  ACC_EXT_JOB_NO_AGENTS_CLI_LEAD,
  ACC_EXT_JOB_OPEN_LINK,
  ACC_EXT_JOB_PICK_LABEL,
  ACC_EXT_JOB_REMOTE_COMMAND,
  ACC_EXT_JOB_REMOTE_LEAD,
  ACC_EXT_JOB_START,
  ACC_EXT_JOB_STARTING,
  ACC_EXT_JOB_STEP_DONE,
  ACC_EXT_JOB_STEP_FAILED,
  ACC_EXT_JOB_STEP_PENDING,
  ACC_EXT_JOB_STOP,
  ACC_EXT_JOB_STOPPED,
  ACC_EXT_JOB_SUCCEEDED,
  ACC_EXT_JOB_TRY_AGAIN,
  ACC_EXT_JOB_WAITING,
  accExtJobLead,
  accExtJobStepCount,
  accExtJobStepState,
} from '../../../copy.ts';

export interface JobActionDialogProps {
  id: string;
  open: boolean;
  onClose: () => void;
  /** The extension's wire name: only its job actions are offered. */
  extension: string;
  title: string;
  media?: React.ReactNode;
  /** The agents the person may pick from, when the press named none. */
  agents: readonly string[];
  /** Optional accessibility label for the option cards group (falls back to `ACC_EXT_JOB_PICK_LABEL`). */
  pickLabel?: string;
  /** The agent the press named (a Ready row), else the dialog asks. */
  agent?: string;
  /**
   * Optional CLI command shown as a fallback when no job can run in ACC:
   * on the team instance, when no agent is pickable, or when the chosen agent offers no job action.
   */
  command?: string;
  /** The team instance: nothing runs here (route 18j is local only). */
  remote: boolean;
  /** A run finished: the host reads what it changed again. */
  onFinished?: () => void;
}

const jobActionsQuery = (hub: HubClient, agent: string) => ({
  queryKey: hubKeys.agentJobActions(agent),
  queryFn: ({ signal }: { signal: AbortSignal }) => hub.listAgentActions(agent, {}, signal),
  staleTime: staleFor('actions'),
  refetchOnWindowFocus: false,
  retry: false,
});

export const JobActionDialog: React.FC<JobActionDialogProps> = ({ id, open, onClose, extension, title, pickLabel, media, agents, agent: fixed, command, remote, onFinished }) => {
  const hub = useHubClient();
  // The host mounts the dialog afresh for each press (`key`), so a press starts with its agent and nothing typed.
  const [agent, setAgent] = useState<string | null>(fixed ?? null);
  const [chosen, setAction] = useState<string | null>(null);
  const [inputs, setInputs] = useState<Record<string, string>>({});

  const list = useQuery({ ...jobActionsQuery(hub, agent ?? ''), enabled: open && !remote && !!agent });
  const offered = useMemo<AgentActionSpec[]>(
    () => (list.data?.actions ?? []).filter((a) => a.extension === extension && a.result === 'job'),
    [list.data, extension],
  );
  // One offer is the pick.
  const action = chosen ?? (offered.length === 1 ? offered[0].id : null);
  const picked = offered.find((a) => a.id === action);
  const job = useActionJob(agent, action);
  const { view } = job;

  const finished = view.status === 'succeeded';
  useEffect(() => {
    if (finished) onFinished?.();
  }, [finished, onFinished]);

  const close = () => {
    setInputs({});
    onClose();
  };
  const handoff = view.status === 'waiting' ? view.handoff : undefined;
  const missing = handoff?.fields.some((f) => !inputs[f.name]?.trim()) ?? false;
  const resume = () => {
    const typed = handoff && handoff.fields.length ? { [handoff.action]: Object.fromEntries(handoff.fields.map((f) => [f.name, inputs[f.name] ?? ''])) } : undefined;
    setInputs({});
    job.start(typed);
  };

  const cliOnlyCommand = !remote && !fixed && agents.length === 0 ? command : undefined;

  const footer = (() => {
    const text = (label: string, onClick: () => void, key: string) => (
      <Button id={`${id}-${key}`} type="button" variant="on-surface" size="ui-small" onClick={onClick}>
        {label}
      </Button>
    );
    const tonal = (label: string, onClick: () => void, key: string, disabled = false) => (
      <Button id={`${id}-${key}`} type="button" variant="tonal-kit" size="ui-small" className={ADK_TONAL_ON_DIALOG} disabled={disabled} onClick={onClick}>
        {label}
      </Button>
    );
    if (remote || cliOnlyCommand) return tonal(ACC_EXT_JOB_DONE, close, 'done');
    switch (view.status) {
      case 'idle':
        return (
          <>
            {text(ACC_EXT_JOB_CANCEL, close, 'cancel')}
            {tonal(ACC_EXT_JOB_START, () => job.start(), 'start', !agent || !picked)}
          </>
        );
      case 'starting':
      case 'running':
        return tonal(ACC_EXT_JOB_STOP, job.stop, 'stop');
      case 'waiting':
        return (
          <>
            {text(ACC_EXT_JOB_CANCEL, close, 'cancel')}
            {tonal(ACC_EXT_JOB_CONTINUE, resume, 'continue', missing)}
          </>
        );
      case 'succeeded':
        return tonal(ACC_EXT_JOB_DONE, close, 'done');
      default:
        return (
          <>
            {text(ACC_EXT_JOB_CANCEL, close, 'cancel')}
            {tonal(ACC_EXT_JOB_TRY_AGAIN, () => job.start(), 'retry')}
          </>
        );
    }
  })();

  return (
    <FormDialog
      id={id}
      open={open}
      onClose={close}
      width={560}
      title={title}
      lead={agent ? accExtJobLead(agent, picked?.title) : undefined}
      media={media}
      actions={footer}
    >
      {remote ? (
        <CliNote id={`${id}-remote`} lead={ACC_EXT_JOB_REMOTE_LEAD} command={command ?? ACC_EXT_JOB_REMOTE_COMMAND} />
      ) : cliOnlyCommand ? (
        <CliNote id={`${id}-no-agents-cli`} lead={ACC_EXT_JOB_NO_AGENTS_CLI_LEAD} command={cliOnlyCommand} />
      ) : view.status === 'idle' ? (
        <Rows id={`${id}-pick`}>
          {!fixed && (
            <FormSelectField
              id={`${id}-agent`}
              label={ACC_EXT_JOB_AGENT_LABEL}
              placeholder={ACC_EXT_JOB_AGENT_PLACEHOLDER}
              value={agent}
              onChange={(value) => {
                setAgent(value);
                setAction(null);
              }}
              options={agents.map((a) => ({ value: a, label: a }))}
            />
          )}
          {agent && (
            <ActionCards
              id={`${id}-actions`}
              loading={list.isLoading}
              actions={offered}
              notes={list.data?.notes}
              picked={action}
              onPick={setAction}
              pickLabel={pickLabel}
              fallbackCommand={command}
            />
          )}
        </Rows>
      ) : (
        <RunView id={id} view={view} handoff={handoff} inputs={inputs} onInput={(name, value) => setInputs((v) => ({ ...v, [name]: value }))} />
      )}
    </FormDialog>
  );
};

const ActionCards: React.FC<{
  id: string;
  loading: boolean;
  actions: readonly AgentActionSpec[];
  notes?: readonly string[];
  picked: string | null;
  onPick: (id: string) => void;
  pickLabel?: string;
  fallbackCommand?: string;
}> = ({ id, loading, actions, notes, picked, onPick, pickLabel, fallbackCommand }) => {
  if (loading) return <p className="body-medium text-ui-on-surface-variant">{ACC_EXT_JOB_LOADING_ACTIONS}</p>;
  if (!actions.length) {
    const cleanNotes = [...new Set((notes ?? []).map((n) => n.trim()).filter(Boolean))];
    return (
      <div id={`${id}-empty`} className="flex flex-col gap-3">
        {cleanNotes.length > 0 && (
          <ul id={`${id}-notes`} className="flex flex-col gap-1.5">
            {cleanNotes.map((note) => (
              <li key={note} className="body-medium text-ui-on-surface-variant [overflow-wrap:anywhere]">
                {note}
              </li>
            ))}
          </ul>
        )}
        {fallbackCommand ? (
          <CliNote id={`${id}-cli`} lead={ACC_EXT_JOB_CLI_FALLBACK_LEAD} command={fallbackCommand} />
        ) : cleanNotes.length === 0 ? (
          <p className="body-medium text-ui-on-surface-variant">{ACC_EXT_JOB_NO_ACTIONS}</p>
        ) : null}
      </div>
    );
  }
  return (
    <div role="radiogroup" aria-label={pickLabel || ACC_EXT_JOB_PICK_LABEL} id={id} className={cn('grid grid-cols-1 sm:grid-cols-3', ACC_CARD_GAP)}>
      {actions.map((a) => (
        <OptionCard
          key={a.id}
          id={`${id}-${a.id}`}
          selected={a.id === picked}
          glyph={
            a.mark && isSafeExtensionMark(a.mark) ? (
              <ExtensionMark icon={a.mark} size={24} />
            ) : (
              'bolt'
            )
          }
          title={a.title}
          onSelect={() => onPick(a.id)}
        />
      ))}
    </div>
  );
};

function activeStageIndex(stages: readonly { phase: string; state: string }[], status: string): number {
  if (stages.length === 0) return 0;
  if (status === 'succeeded') return stages.length - 1;
  const active = stages.findIndex((s) => s.state === 'running' || s.state === 'waiting' || s.state === 'failed');
  if (active >= 0) return active;
  let lastDone = -1;
  for (let i = 0; i < stages.length; i += 1) {
    if (stages[i].state === 'done') lastDone = i;
  }
  return lastDone >= 0 ? lastDone : 0;
}

const RunView: React.FC<{
  id: string;
  view: ReturnType<typeof useActionJob>['view'];
  handoff?: JobHandoff;
  inputs: Record<string, string>;
  onInput: (name: string, value: string) => void;
}> = ({ id, view, handoff, inputs, onInput }) => {
  const stages = stagesOf(view.steps, view.phases);
  const nextStep = nextStepOf(view.result);
  const activeIndex = activeStageIndex(stages, view.status);
  return (
    <div className="flex flex-col gap-4">
      {stages.length > 0 && (
        <div id={`${id}-progress`} className="flex items-center justify-between gap-3">
          <span className="body-small text-ui-on-surface-variant">{accExtJobStepCount(activeIndex + 1, stages.length, stages[activeIndex]?.phase)}</span>
          <span aria-hidden className="flex items-center gap-1.5">
            {stages.map((s, i) => (
              <span key={s.phase} className={cn('h-1.5 rounded-full transition-all', i === activeIndex ? 'w-5 bg-ui-on-surface' : 'w-1.5 bg-ui-on-surface-low')} />
            ))}
          </span>
        </div>
      )}
      <ol id={`${id}-stages`} className="flex flex-col">
        {view.status === 'starting' && stages.length === 0 && <StageRow label={ACC_EXT_JOB_STARTING} state="running" />}
        {stages.map((s, i) => {
          const waiting = !!handoff && i === stages.length - 1 && s.state === 'running';
          return <StageRow key={s.phase} label={s.phase} state={waiting ? 'waiting' : s.state} />;
        })}
      </ol>
      {handoff && <HandoffBlock id={`${id}-handoff`} handoff={handoff} inputs={inputs} onInput={onInput} />}
      {view.status === 'succeeded' && (
        <div role="status" className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3 body-medium text-ui-on-surface">
            <span>{nextStep?.text ?? ACC_EXT_JOB_SUCCEEDED}</span>
            {nextStep?.url && (
              <Button id={`${id}-next`} variant="outlined" size="ui-small" href={nextStep.url} target="_blank" rel="noopener noreferrer">
                {ACC_EXT_JOB_OPEN_LINK}
              </Button>
            )}
          </div>
          {nextStep && nextStep.copyValues.length > 0 && (
            <div id={`${id}-next-copy`} className="flex flex-col gap-2">
              {nextStep.copyValues.map((cv, i) => (
                <div key={`${cv.label}-${i}`} className="flex items-center justify-between gap-2 rounded-medium bg-ui-surface-dim py-2 pe-2 ps-3">
                  <div className="min-w-0 flex-1">
                    <div className="body-small text-ui-on-surface-variant">{cv.label}</div>
                    <div className="body-small text-ui-on-surface [overflow-wrap:anywhere]" style={{ fontFamily: CODE_FONT_FAMILY }}>
                      {cv.value}
                    </div>
                  </div>
                  <CommandButton id={`${id}-copy-${i}`} command={cv.value} label={ACC_EXT_JOB_COPY} />
                </div>
              ))}
            </div>
          )}
          {nextStep && nextStep.details.length > 0 && (
            <ul id={`${id}-next-details`} className="flex flex-col gap-1.5 rounded-medium bg-ui-surface-dim px-4 py-3 body-small text-ui-on-surface">
              {nextStep.details.map((line, i) => (
                <li key={`${i}-${line}`} className="[overflow-wrap:anywhere]">
                  {line}
                </li>
              ))}
            </ul>
          )}
          {nextStep && nextStep.warnings.length > 0 && (
            <div id={`${id}-next-warnings`} className="flex flex-col gap-2">
              {nextStep.warnings.map((w, i) => (
                <div
                  key={`${w.tone}-${i}`}
                  className={cn(
                    'flex items-start gap-2 rounded-medium px-3 py-2 body-small text-ui-on-surface',
                    w.tone === 'warn' ? 'bg-ui-warning-container' : 'bg-ui-surface-dim',
                  )}
                >
                  {w.tone === 'warn' && <Icon size={16} aria-hidden className="mt-0.5 shrink-0 text-ui-warning">warning</Icon>}
                  <span className="[overflow-wrap:anywhere]">{w.text}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {(view.status === 'failed' || view.status === 'cancelled') && (
        <p role="alert" className="body-medium text-ui-on-surface">
          {view.status === 'cancelled' ? ACC_EXT_JOB_STOPPED : view.error ?? ACC_EXT_JOB_FAILED}
        </p>
      )}
      {view.progress.length > 0 && (
        <details id={`${id}-log`} className="body-small text-ui-on-surface-variant">
          <summary className="cursor-pointer">{ACC_EXT_JOB_LOG_LABEL}</summary>
          <ul className="mt-2 flex flex-col gap-1">
            {view.progress.map((line, i) => (
              <li key={`${i}-${line}`}>{line}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
};

/** One stage: its name, then its state as a trailing mark at the same height; words only for the person's turn. */
const StageRow: React.FC<{ label: string; state: 'running' | 'done' | 'failed' | 'waiting' | 'pending' }> = ({ label, state }) => {
  const words =
    state === 'done'
      ? ACC_EXT_JOB_STEP_DONE
      : state === 'failed'
        ? ACC_EXT_JOB_STEP_FAILED
        : state === 'waiting'
          ? ACC_EXT_JOB_WAITING
          : state === 'pending'
            ? ACC_EXT_JOB_STEP_PENDING
            : '';
  return (
    <li data-stage-state={state} className={cn('flex h-10 items-center justify-between gap-3 body-medium', state === 'pending' ? 'text-ui-on-surface-variant' : 'text-ui-on-surface')}>
      <span className={state === 'running' ? 'acc-label-shimmer' : undefined}>{label}</span>
      <span className="sr-only">{accExtJobStepState(label, words || state)}</span>
      {state === 'running' && <CircularProgressIndicator isIndeterminate size={16} strokeWidth={2} className="text-ui-on-surface" />}
      {state === 'done' && <Icon size={20} aria-hidden className="text-ui-on-surface">check</Icon>}
      {state === 'failed' && <Icon size={20} aria-hidden className="text-ui-error">error</Icon>}
      {state === 'waiting' && <span aria-hidden className="body-small text-ui-on-surface-variant">{ACC_EXT_JOB_WAITING}</span>}
    </li>
  );
};

/** What the person does at a waiting step, on the dialog's inset fill: the line, guides, values to copy, fields to fill. */
const HandoffBlock: React.FC<{ id: string; handoff: JobHandoff; inputs: Record<string, string>; onInput: (name: string, value: string) => void }> = ({ id, handoff, inputs, onInput }) => (
  <div id={id} className="flex flex-col gap-3 rounded-medium bg-ui-surface-dim px-4 py-3">
    <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="body-medium font-[540] text-ui-on-surface">{handoff.title}</span>
        {handoff.message && <span className="body-medium text-ui-on-surface">{handoff.message}</span>}
      </div>
      {handoff.url && (
        <Button id={`${id}-open`} variant="outlined" size="ui-small" className="shrink-0" href={handoff.url} target="_blank" rel="noopener noreferrer">
          {ACC_EXT_JOB_OPEN_LINK}
        </Button>
      )}
    </div>
    {handoff.guides.length > 0 && (
      <ol id={`${id}-guides`} className="flex list-decimal flex-col gap-2 ps-5 body-small text-ui-on-surface">
        {handoff.guides.map((g, i) => (
          <li key={`${g.title}-${i}`} className="space-y-0.5 [overflow-wrap:anywhere]">
            <div className="font-[540]">{g.title}</div>
            {g.detail && <div className="text-ui-on-surface-variant">{g.detail}</div>}
            {g.url && (
              <a href={g.url} target="_blank" rel="noopener noreferrer" className={cn(ACC_TEXT_ACTION, 'inline-flex items-center gap-1')}>
                {g.linkLabel ?? ACC_EXT_JOB_OPEN_LINK}
                <Icon size={16} aria-hidden className="text-ui-on-surface-variant">
                  open_in_new
                </Icon>
              </a>
            )}
          </li>
        ))}
      </ol>
    )}
    {handoff.values.length > 0 && (
      <FactList>
        {handoff.values.map(([k, v]) => (
          <Fact key={k} label={k} valueClassName="[overflow-wrap:anywhere]">
            <span style={{ fontFamily: CODE_FONT_FAMILY }}>{v}</span>
          </Fact>
        ))}
      </FactList>
    )}
    {handoff.fields.map((f) =>
      f.choices && f.choices.length > 0 ? (
        <FormSelectField
          key={f.name}
          id={`${id}-${f.name}`}
          label={f.label}
          placeholder={ACC_EXT_JOB_CHOICE_PLACEHOLDER}
          value={inputs[f.name] || null}
          onChange={(value) => onInput(f.name, value)}
          options={f.choices.map((c) => ({
            value: c.value,
            label: c.label,
            ...(c.detail ? { description: c.detail } : {}),
          }))}
        />
      ) : (
        <FormTextField
          key={f.name}
          id={`${id}-${f.name}`}
          label={f.label}
          type={f.secret ? 'password' : 'text'}
          autoComplete="off"
          spellCheck={false}
          value={inputs[f.name] ?? ''}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => onInput(f.name, e.target.value)}
        />
      ),
    )}
  </div>
);

const CliNote: React.FC<{ id: string; lead: string; command: string }> = ({ id, lead, command }) => (
  <div id={id} className="flex flex-col gap-3">
    <p className="body-medium text-ui-on-surface">{lead}</p>
    <div className="flex items-center justify-between gap-2 rounded-medium bg-ui-surface-dim py-2 pe-2 ps-4">
      <pre
        className="min-w-0 flex-1 whitespace-pre-wrap body-medium text-ui-on-surface [overflow-wrap:anywhere]"
        style={{ fontFamily: CODE_FONT_FAMILY }}
      >
        {command}
      </pre>
      <CommandButton id="acc-job-cli-cmd" command={command} />
    </div>
  </div>
);

interface ParsedNextStep {
  url?: string;
  text?: string;
  details: readonly string[];
  copyValues: readonly { label: string; value: string }[];
  warnings: readonly { tone: 'warn' | 'info'; text: string }[];
}

/** The run's own next step (`next_step` in its result: a title, instruction, copy values, warnings, details, and link). */
function nextStepOf(result: Record<string, unknown> | undefined): ParsedNextStep | null {
  const raw = result?.next_step;
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const url = typeof r.url === 'string' && /^https:\/\//.test(r.url) ? r.url : undefined;
  const text = [r.title, r.instruction].filter((t): t is string => typeof t === 'string' && !!t.trim()).join('. ') || undefined;
  const details = Array.isArray(r.details) ? r.details.filter((d): d is string => typeof d === 'string' && !!d.trim()).map((d) => d.trim()) : [];
  const copyValues = Array.isArray(r.copy_values)
    ? r.copy_values.flatMap((cv): { label: string; value: string }[] => {
        if (!cv || typeof cv !== 'object') return [];
        const entry = cv as Record<string, unknown>;
        if (entry.secret === true) return [];
        const label = typeof entry.label === 'string' ? entry.label.trim() : '';
        const value = typeof entry.value === 'string' ? entry.value.trim() : '';
        return label && value ? [{ label, value }] : [];
      })
    : [];
  const warnings = Array.isArray(r.warnings)
    ? r.warnings.flatMap((w): { tone: 'warn' | 'info'; text: string }[] => {
        if (!w || typeof w !== 'object') return [];
        const entry = w as Record<string, unknown>;
        const msg = typeof entry.text === 'string' ? entry.text.trim() : '';
        if (!msg) return [];
        return [{ tone: entry.tone === 'info' ? 'info' : 'warn', text: msg }];
      })
    : [];
  return url || text || details.length > 0 || copyValues.length > 0 || warnings.length > 0 ? { url, text, details, copyValues, warnings } : null;
}
