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
 * The run's own tabs in the overview card, and what a turn shows below its facts: the Transcript (the conversation in
 * order, a tool line opens its arguments and result in place, thinking is one click away), State (every state change and
 * the state after the run) and Raw (the whole document). All read ATIF only.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { cn } from '../../../lib/utils.ts';
import { CODE_FONT_FAMILY } from '../../../ui/code/codeFont.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { ACC_ROW_FOCUS, ACC_TEXT_ACTION, ACC_TEXT_ACTION_SMALL } from '../../../ui/shared/hoverInk.ts';
import { createKeyCounter } from '../../../ui/shared/listKey.ts';
import { GetCodeSnippet } from '../../../ui/shared/GetCodeSnippet.tsx';
import { SkeletonLines } from '../../../ui/feedback/Skeleton.tsx';
import { MarkdownLite } from '../../../ui/shared/conversation/MarkdownLite.tsx';
import type { AtifModel } from '../../../platform/traces/atifModel.ts';
import { stateChangesOf, transcriptOf, type TranscriptLine } from './stepFacts.ts';
import { formatToolResult } from './format.ts';
import {
  TRAJ_ARGUMENTS,
  TRAJ_HIDE_THINKING,
  TRAJ_RAW_TRUNCATED,
  TRAJ_RETRY,
  TRAJ_WHOLE_LOADING,
  TRAJ_WHOLE_NOTE,
  TRAJ_WHOLE_READ,
  TRAJ_RESULT,
  TRAJ_ROLE_TOOL,
  TRAJ_ROLE_USER,
  TRAJ_SHOW_LESS,
  TRAJ_SHOW_MORE,
  TRAJ_SHOW_THINKING,
  TRAJ_STATE_CHANGES,
  TRAJ_STATE_EMPTY,
  TRAJ_STATE_FINAL,
  TRAJ_WHOLE_READ_FAILED,
  TRAJ_THINKING,
  TRAJ_TRANSCRIPT_EMPTY,
  trajStateBy,
  trajStepLabel,
} from '../../../copy.ts';

const CODE: React.CSSProperties = { fontFamily: CODE_FONT_FAMILY };
const LINES_SHOWN = 6;

/** Text clamped to six lines, with Show more and Show less (a long thinking block must not push the rest off the card). */
export const ClampedText: React.FC<{ text: string; className?: string }> = ({ text, className }) => {
  const [open, setOpen] = useState(false);
  const long = text.split('\n').length > LINES_SHOWN || text.length > 600;
  return (
    <div>
      <div className={cn('whitespace-pre-wrap break-words', className)} style={!open && long ? { display: '-webkit-box', WebkitLineClamp: LINES_SHOWN, WebkitBoxOrient: 'vertical', overflow: 'hidden' } : undefined}>
        {text}
      </div>
      {long && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={cn(ACC_TEXT_ACTION_SMALL, 'mt-1')}>
          {open ? TRAJ_SHOW_LESS : TRAJ_SHOW_MORE}
        </button>
      )}
    </div>
  );
};

/** Bounded tool result snippet with JSON pretty-printing memoized per result string. */
export const ToolResultSnippet: React.FC<{ result: string; label?: string }> = ({ result, label = TRAJ_RESULT }) => {
  const formatted = useMemo(() => formatToolResult(result), [result]);
  return <GetCodeSnippet code={formatted.code} language={formatted.language} label={label} bounded />;
};

const Line: React.FC<{ line: TranscriptLine; model: AtifModel; onStep?: (step: number) => void }> = ({ line, model, onStep }) => {
  const [open, setOpen] = useState(false);
  const [thinking, setThinking] = useState(false);
  if (line.kind === 'tool' && line.call) {
    const c = line.call;
    return (
      <div data-transcript="tool" className="mb-1">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={cn('body-small flex min-h-8 w-full items-center gap-2 rounded-small px-2 text-left hover:bg-ui-state-hover', ACC_ROW_FOCUS)}>
          <Icon size={16} aria-hidden className={cn('text-ui-on-surface-variant transition-transform duration-short3', open && 'rotate-90')}>chevron_right</Icon>
          <span className="text-ui-on-surface-variant">{TRAJ_ROLE_TOOL}</span>
          <b className="font-[540]" style={CODE}>{c.name}</b>
          <span className="min-w-0 flex-1 truncate text-ui-on-surface-variant" style={CODE}>{c.argsText.replace(/\s+/g, ' ').slice(0, 120)}</span>
        </button>
        {open && (
          <div className="ml-6">
            <div className="body-small mb-1 mt-2 text-ui-on-surface-variant">{TRAJ_ARGUMENTS}</div>
            <GetCodeSnippet code={typeof c.args === 'object' && c.args !== null ? JSON.stringify(c.args, null, 2) : c.argsText} language="json" label={c.name} />
            <div className="body-small mb-1 mt-3 text-ui-on-surface-variant">{TRAJ_RESULT}</div>
            {c.result === null ? null : <ToolResultSnippet result={c.result} />}
            {onStep && (
              <button type="button" className={cn(ACC_TEXT_ACTION_SMALL, 'mt-2')} onClick={() => onStep(line.step)}>
                {trajStepLabel(model.steps[line.step]?.id ?? line.step + 1)}
              </button>
            )}
          </div>
        )}
      </div>
    );
  }
  return (
    <div data-transcript={line.kind} className="body-medium mb-2 break-words rounded-large bg-ui-surface-dim px-4 py-3">
      {line.kind === 'user' && <div className="body-small mb-0.5 text-ui-on-surface-variant">{TRAJ_ROLE_USER}</div>}
      {line.thinking && (
        <div className="mb-1">
          <button type="button" aria-expanded={thinking} onClick={() => setThinking(!thinking)} className={ACC_TEXT_ACTION_SMALL}>
            {thinking ? TRAJ_HIDE_THINKING : TRAJ_SHOW_THINKING}
          </button>
          {thinking && (
            <div className="mb-1 mt-1 text-ui-on-surface-variant">
              <div className="body-small mb-0.5">{TRAJ_THINKING}</div>
              <ClampedText text={line.thinking} />
            </div>
          )}
        </div>
      )}
      {line.text && <MarkdownLite text={line.text} />}
    </div>
  );
};

/** The conversation in order. `turn` (0-based) limits it to one turn. */
export const Transcript: React.FC<{ model: AtifModel; turn?: number; onStep?: (step: number) => void }> = ({ model, turn, onStep }) => {
  const lines = useMemo(() => transcriptOf(model, turn), [model, turn]);
  // A run of two thousand steps shows its first lines and opens the rest on request.
  const [shown, setShown] = useState(120);
  if (lines.length === 0) return <span className="body-medium italic text-ui-on-surface-variant">{TRAJ_TRANSCRIPT_EMPTY}</span>;
  const keyOf = createKeyCounter();
  return (
    <div data-transcript-list>
      {lines.slice(0, shown).map((l) => (
        <Line key={keyOf(`${l.step}:${l.kind}:${l.call?.id ?? ''}`)} line={l} model={model} onStep={onStep} />
      ))}
      {lines.length > shown && (
        <button type="button" className={ACC_TEXT_ACTION} onClick={() => setShown(shown + 240)}>
          {TRAJ_SHOW_MORE}
        </button>
      )}
    </div>
  );
};

/** Every state change in order, then the state after the run. */
export const StateView: React.FC<{ model: AtifModel; agentOf: (step: AtifModel['steps'][number]) => string | undefined }> = ({ model, agentOf }) => {
  const { changes, final } = useMemo(() => stateChangesOf(model, agentOf), [model, agentOf]);
  if (!changes.length) return <span className="body-medium italic text-ui-on-surface-variant">{TRAJ_STATE_EMPTY}</span>;
  const keyOf = createKeyCounter();
  return (
    <>
      <div className="body-medium-emphasized mb-1">{TRAJ_STATE_CHANGES}</div>
      {changes.map((c) => (
        <div key={keyOf(`${c.step}:${c.key}`)} data-state-change={c.key} className="body-small flex flex-col gap-0.5 border-b border-ui-on-surface-low py-2 last:border-b-0">
          <span className="flex items-baseline justify-between gap-3">
            <b className="font-[540]" style={CODE}>{c.key}</b>
            <span className="text-ui-on-surface-variant">{trajStateBy(c.by, c.turn)}</span>
          </span>
          <span className="break-words text-ui-on-surface-variant" style={CODE}>{typeof c.value === 'string' ? c.value : JSON.stringify(c.value)}</span>
        </div>
      ))}
      <div className="body-medium-emphasized mb-1 mt-5">{TRAJ_STATE_FINAL}</div>
      <GetCodeSnippet code={JSON.stringify(final, null, 2)} language="json" label={TRAJ_STATE_FINAL} />
    </>
  );
};

const RAW_CAP = 200_000;

/** The document as read, the start of it when it is very large (the highlighter walks every line). */
const RawText: React.FC<{ document: unknown }> = ({ document: doc }) => {
  const text = useMemo(() => JSON.stringify(doc, null, 2) ?? '', [doc]);
  const cut = text.length > RAW_CAP;
  return (
    <>
      <GetCodeSnippet code={cut ? text.slice(0, RAW_CAP) : text} language="json" label="ATIF" bounded />
      {cut && <div className="body-small mt-2 text-ui-on-surface-variant">{TRAJ_RAW_TRUNCATED}</div>}
    </>
  );
};

/** What a run opened from its outline can still reach: the whole document and the whole run, read from the hub on request. */
export interface WholeRun {
  document: () => Promise<unknown>;
  whole: () => Promise<AtifModel>;
}

type Read<T> = { state: 'idle' | 'loading' | 'failed' } | { state: 'done'; value: T };

/** Reads once on request (or on mount with `auto`); a failure says so and offers Retry. Never falls back to the outline's rows. */
function useRead<T>(read: () => Promise<T>, auto: boolean): [Read<T>, () => void] {
  const [r, setR] = useState<Read<T>>({ state: auto ? 'loading' : 'idle' });
  const run = React.useCallback(() => {
    setR({ state: 'loading' });
    read().then(
      (value) => setR({ state: 'done', value }),
      () => setR({ state: 'failed' }),
    );
  }, [read]);
  const started = React.useRef(false);
  useEffect(() => {
    if (auto && !started.current) {
      started.current = true;
      run();
    }
  }, [auto, run]);
  return [r, run];
}

const Reading: React.FC<{ state: 'idle' | 'loading' | 'failed'; onRead: () => void; idleLabel: string }> = ({ state, onRead, idleLabel }) =>
  state === 'loading' ? (
    // The whole run while it is read: lines of bones where its text will stand, never words; the
    // status names it for a screen reader.
    <div role="status" aria-label={TRAJ_WHOLE_LOADING}>
      <span className="sr-only">{TRAJ_WHOLE_LOADING}</span>
      <SkeletonLines className="body-medium" />
    </div>
  ) : (
    <div role="status" className="body-medium flex flex-wrap items-center gap-3 text-ui-on-surface-variant">
      {state === 'failed' ? TRAJ_WHOLE_READ_FAILED : TRAJ_WHOLE_NOTE}
      <button type="button" className={ACC_TEXT_ACTION} onClick={onRead}>
        {state === 'failed' ? TRAJ_RETRY : idleLabel}
      </button>
    </div>
  );

/**
 * The whole-run Raw tab. A whole document draws at once; a run opened from its outline reads route 8 (never the outline's
 * light rows, which are not what the file holds).
 */
export const RawRun: React.FC<{ document: unknown; whole?: WholeRun }> = ({ document: doc, whole }) => {
  if (!whole) return <RawText document={doc} />;
  return <RawFromHub load={whole.document} />;
};

const RawFromHub: React.FC<{ load: () => Promise<unknown> }> = ({ load }) => {
  const [r, run] = useRead(load, true);
  return r.state === 'done' ? <RawText document={r.value} /> : <Reading state={r.state} onRead={run} idleLabel={TRAJ_WHOLE_READ} />;
};

/**
 * What needs every step's content (the transcript, the state): drawn at once from a whole run, and from an outline run
 * only once the whole run is read, behind a note and a button.
 */
export const NeedsWhole: React.FC<{ model: AtifModel; whole?: WholeRun; children: (model: AtifModel) => React.ReactNode }> = ({ model, whole, children }) => {
  if (!model.partial) return <>{children(model)}</>;
  return whole ? <WholeGate whole={whole.whole}>{children}</WholeGate> : <p role="status" className="body-medium text-ui-on-surface-variant">{TRAJ_WHOLE_NOTE}</p>;
};

const WholeGate: React.FC<{ whole: () => Promise<AtifModel>; children: (model: AtifModel) => React.ReactNode }> = ({ whole, children }) => {
  const [r, run] = useRead(whole, false);
  return r.state === 'done' ? <>{children(r.value)}</> : <Reading state={r.state} onRead={run} idleLabel={TRAJ_WHOLE_READ} />;
};
