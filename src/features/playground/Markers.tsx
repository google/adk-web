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

// The agent's activity in the thread, drawn as UI kit Markers (tool parts,
// processing): a 16px glyph and a Body S on-surface-variant sentence, details
// indented 24px under it. They are status, not content, so they recede behind
// the agent's replies.
import React, { useId, useState } from 'react';
import { ADK_STATE_GLYPH } from '../../platform/core/glyphs.ts';
import { Icon } from '../../styles/Icons.tsx';
import { ShimmerText } from '../../ui/feedback/ShimmerText.tsx';
import { Collapse, FOCUS_RING, Spinner, cn } from '../../ui/shared/conversation/threadParts.tsx';
import { CODE_FONT_FAMILY } from '../../ui/code/codeFont.ts';
import { ACC_HOVER_LAYER, ACC_ROW_HOVER } from '../../ui/shared/hoverInk.ts';
import type { ThreadAction } from '../../archetypes/contract.ts';
import { threadActionSets } from '../../archetypes/registry.ts';
import type { ThreadUnit } from '../traces/thread.ts';
import {
  ADK_THREAD_CALLED,
  ADK_THREAD_CALLING,
  ADK_THREAD_INSPECT,
  ADK_THREAD_SAVED_ARTIFACT,
  ADK_THREAD_THINKING,
  ADK_THREAD_THOUGHT,
  ADK_THREAD_TOOL_FAILED,
  ADK_THREAD_TRANSFERRED,
  ADK_THREAD_UPDATED_STATE,
  ACC_ARIA_TOGGLE_DETAILS,
  ADK_PLAYGROUND_RUN_FAILED,
  ADK_PLAYGROUND_SEND_AGAIN,
  ADK_PLAYGROUND_SEND_FAILED,
  ADK_PLAYGROUND_SEND_STOPPED,
  ADK_PLAYGROUND_SESSION_LOAD_FAILED,
} from '../../copy.ts';

const SHIMMER_BASE = 'var(--sys-color-on-surface-variant)';
const SHIMMER_HIGHLIGHT = 'var(--sys-color-on-surface)';

/**
 * The marker row: a line of the thread that acts. Hover paints the state layer over the whole row (a 12px-corner
 * box reaching 8px past the glyph and the chevron, so the text stays on the thread's axis); the glyph, sentence
 * and chevron keep their muted ink (Oct 21 spec section 5; AGENTS.md "Hover: highlight the container, never
 * underline"). Selected (its event open in the canvas) keeps the state it had: the muted ink turns full, with no
 * fill, since the events a turn shares would otherwise stack as a column of pills.
 */
const ROW = cn(
  'group -mx-2 inline-flex min-h-7 max-w-[calc(100%+16px)] items-center gap-2 px-2 py-1 text-left disabled:cursor-default',
  ACC_ROW_HOVER,
);
/** Selected: its event is open in the canvas. */
const ROW_SELECTED = 'is-selected';
/** Muted ink on a marker: full only while its event is open (a persistent state, never hover). */
const MUTED = 'text-ui-on-surface-variant group-[.is-selected]:text-ui-on-surface';
/** Details sit under the label: 16px glyph + 8px gap. */
const DETAIL_INDENT = 'pl-6';

const Chevron: React.FC<{ open: boolean }> = ({ open }) => (
  <Icon
    size={16}
    className={cn('shrink-0 transition-transform duration-short4 ease-standard motion-reduce:transition-none', MUTED, open && 'rotate-180')}
  >
    keyboard_arrow_down
  </Icon>
);

const Glyph: React.FC<{ name: string; tone?: string }> = ({ name, tone = MUTED }) => (
  <Icon size={16} className={cn('shrink-0', tone)}>
    {name}
  </Icon>
);

const MAX_ARGS_SUMMARY_CHARS = 240;

/** Arguments as `key: value` in one line: "order_id: A1001", bounded so large payloads stay cheap. */
export const argsSummary = (args: Record<string, unknown>) => {
  let out = '';
  for (const [k, v] of Object.entries(args)) {
    const raw = typeof v === 'string' ? v : JSON.stringify(v);
    const sep = out ? ', ' : '';
    const next = `${out}${sep}${k}: ${raw}`;
    if (next.length > MAX_ARGS_SUMMARY_CHARS) {
      return `${next.slice(0, MAX_ARGS_SUMMARY_CHARS - 1)}…`;
    }
    out = next;
  }
  return out;
};

/** A JSON value as indented text for the details region. */
const pretty = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value, null, 2));

/** Code-font text in the details: 13/20 Google Sans Code, muted. */
const DetailCode: React.FC<{ label: string; value: unknown }> = ({ label, value }) => (
  <div className="flex flex-col gap-0.5">
    <span className="body-small text-ui-on-surface-variant">{label}</span>
    <pre
      className="scroll-thin max-h-48 overflow-auto whitespace-pre-wrap break-words text-[13px] leading-5 text-ui-on-surface"
      style={{ fontFamily: CODE_FONT_FAMILY }}
    >
      {pretty(value)}
    </pre>
  </div>
);

/** A quiet text action under a marker, on a pill that takes the state layer. */
const TEXT_ACTION = cn(
  '-mx-2 inline-flex h-7 w-fit items-center gap-1 rounded-full px-2 body-small text-[color:var(--sys-color-accent-fixed)] focus:outline-none',
  ACC_HOVER_LAYER,
  FOCUS_RING,
);

/** The text action under a marker's details: "Inspect event". */
const InspectLink: React.FC<{ id: string; onClick: () => void }> = ({ id, onClick }) => (
  <button id={id} type="button" onClick={onClick} className={TEXT_ACTION}>
    {ADK_THREAD_INSPECT}
    <Icon size={16}>arrow_forward</Icon>
  </button>
);

type ToolUnit = Extract<ThreadUnit, { kind: 'tool' }>;

/**
 * A function call: "Calling lookup_order…" while it runs (spinner, shimmer),
 * "Called lookup_order  order_id: A1001" once answered, "lookup_order failed"
 * in error ink when the response carries an error. The row opens the call's
 * arguments and response; Inspect opens its event in the canvas.
 */
export const ToolMarker: React.FC<{ unit: ToolUnit; selected: boolean; onInspect: (eventId: string) => void }> = ({
  unit,
  selected,
  onInspect,
}) => {
  const [open, setOpen] = useState(false);
  const regionId = useId();
  const error = unit.status === 'error';
  const running = unit.status === 'running';
  const tone = error ? 'text-ui-error' : 'text-ui-on-surface-variant';
  const args = argsSummary(unit.args);

  return (
    <div role="status">
      <button
        type="button"
        id={`adk-${unit.id}`}
        className={cn(ROW, selected && ROW_SELECTED)}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={regionId}
      >
        {running ? <Spinner size={16} /> : error ? <Glyph name="error" tone="text-ui-error" /> : <Glyph name="build" />}
        {running ? (
          <ShimmerText className="min-w-0 truncate body-small" baseColor={SHIMMER_BASE} highlightColor={SHIMMER_HIGHLIGHT} highlightWidth={30}>
            {`${ADK_THREAD_CALLING} ${unit.name}…`}
          </ShimmerText>
        ) : error ? (
          <span className={cn('min-w-0 truncate body-small', tone)}>{ADK_THREAD_TOOL_FAILED.replace('{tool}', unit.name)}</span>
        ) : (
          <span className={cn('flex min-w-0 items-baseline gap-1 body-small', MUTED)}>
            <span className="shrink-0">{ADK_THREAD_CALLED}</span>
            <span className="shrink-0 body-small-emphasized">{unit.name}</span>
            {args && <span className="min-w-0 truncate">{args}</span>}
          </span>
        )}
        <Chevron open={open} />
      </button>
      <Collapse open={open} id={regionId}>
        <div className={cn('flex flex-col gap-2 pb-2 pt-1', DETAIL_INDENT)}>
          <DetailCode label="args" value={unit.args} />
          {unit.response !== undefined && <DetailCode label="response" value={unit.response} />}
          <InspectLink id={`adk-${unit.id}-inspect`} onClick={() => onInspect(unit.responseEventId ?? unit.eventId)} />
        </div>
      </Collapse>
    </div>
  );
};

/** A hand-off between agents: "Transferred to refunds_agent". */
export const TransferMarker: React.FC<{ unit: Extract<ThreadUnit, { kind: 'transfer' }>; selected: boolean; onInspect: (id: string) => void }> = ({
  unit,
  selected,
  onInspect,
}) => (
  <button type="button" id={`adk-${unit.id}`} className={cn(ROW, selected && ROW_SELECTED)} onClick={() => onInspect(unit.eventId)}>
    <Glyph name="arrow_split" />
    <span className={cn('flex min-w-0 items-baseline gap-1 body-small', MUTED)}>
      <span className="shrink-0">{ADK_THREAD_TRANSFERRED}</span>
      <span className="truncate body-small-emphasized">{unit.to}</span>
    </span>
  </button>
);

/** State written by the turn: "Updated state  last_order_id, open_ticket". */
export const StateMarker: React.FC<{
  unit: Extract<ThreadUnit, { kind: 'state' | 'artifact' }>;
  selected: boolean;
  onInspect: (id: string) => void;
}> = ({ unit, selected, onInspect }) => (
  <button type="button" id={`adk-${unit.id}`} className={cn(ROW, selected && ROW_SELECTED)} onClick={() => onInspect(unit.eventId)}>
    <Glyph name={unit.kind === 'state' ? ADK_STATE_GLYPH : 'draft'} />
    <span className={cn('flex min-w-0 items-baseline gap-1 body-small', MUTED)}>
      <span className="shrink-0">{unit.kind === 'state' ? ADK_THREAD_UPDATED_STATE : ADK_THREAD_SAVED_ARTIFACT}</span>
      <span className="truncate body-small-emphasized">{unit.kind === 'state' ? unit.keys.join(', ') : unit.names.join(', ')}</span>
    </span>
  </button>
);

/**
 * A thought summary: the activity bolt and a shimmering "Thinking" while it streams,
 * then "Thought" with a chevron that shows the text.
 */
export const ThoughtMarker: React.FC<{ unit: Extract<ThreadUnit, { kind: 'thought' }> }> = ({ unit }) => {
  const [open, setOpen] = useState(false);
  const regionId = useId();
  return (
    <div>
      <button
        type="button"
        id={`adk-${unit.id}`}
        className={cn(ROW, unit.done && 'gap-0.5')}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={regionId}
        aria-label={`${unit.done ? ADK_THREAD_THOUGHT : ADK_THREAD_THINKING}. ${ACC_ARIA_TOGGLE_DETAILS}`}
      >
        {!unit.done && (
          <Icon size={16} className="shrink-0 filled-icon text-[var(--sys-color-accent-fixed)]">
            bolt
          </Icon>
        )}
        {unit.done ? (
          <span className={cn('body-small', MUTED)}>{ADK_THREAD_THOUGHT}</span>
        ) : (
          <ShimmerText className="body-small" baseColor={SHIMMER_BASE} highlightColor={SHIMMER_HIGHLIGHT} highlightWidth={30}>
            {ADK_THREAD_THINKING}
          </ShimmerText>
        )}
        <Icon
          size={20}
          className={cn(
            'shrink-0 transition-transform duration-short4 ease-standard motion-reduce:transition-none',
            MUTED,
            open && 'rotate-90',
          )}
        >
          chevron_right
        </Icon>
      </button>
      <Collapse open={open} id={regionId}>
        <p className="whitespace-pre-wrap pb-2 pt-1 body-small text-ui-on-surface-variant">{unit.text}</p>
      </Collapse>
    </div>
  );
};

/**
 * An action an archetype module draws (`playground.actions`: a shell command, code run, file read or edit, skill,
 * web search): the marker sentence for its state ("Ran a command  pytest -q", "Edited  src/invoice.py") over the
 * module's rendering, open by default so the command, output or diff reads without a click. The row folds it;
 * Inspect opens the event in the canvas.
 */
export const ActionMarker: React.FC<{
  id: string;
  action: ThreadAction;
  selected: boolean;
  /** The event Inspect opens; none for a code run, whose event the reply's Inspect reaches. */
  inspectEventId?: string;
  onInspect?: (eventId: string) => void;
}> = ({ id, action, selected, inspectEventId, onInspect }) => {
  const [open, setOpen] = useState(true);
  const regionId = useId();
  const m = action.marker;
  const running = m.status === 'running';
  const failed = m.status === 'failed';
  const timedOut = m.status === 'timed_out';
  return (
    <div role="status">
      <button
        type="button"
        id={`adk-${id}`}
        className={cn(ROW, selected && ROW_SELECTED)}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={regionId}
      >
        {running ? (
          <Spinner size={16} />
        ) : failed ? (
          <Glyph name="error" tone="text-ui-error" />
        ) : timedOut ? (
          <Glyph name="timer_off" tone="text-ui-warning" />
        ) : (
          <Glyph name={m.glyph} />
        )}
        {running ? (
          <ShimmerText className="min-w-0 truncate body-small" baseColor={SHIMMER_BASE} highlightColor={SHIMMER_HIGHLIGHT} highlightWidth={30}>
            {m.subject ? `${m.text} ${m.subject}…` : `${m.text}…`}
          </ShimmerText>
        ) : (
          <span className={cn('flex min-w-0 items-baseline gap-1 body-small', failed ? 'text-ui-error' : MUTED)}>
            <span className="shrink-0">{m.text}</span>
            {m.subject && (
              <span className={cn('min-w-0 truncate', m.code ? 'text-[13px]' : 'body-small-emphasized')} style={m.code ? { fontFamily: CODE_FONT_FAMILY } : undefined}>
                {m.subject}
              </span>
            )}
          </span>
        )}
        <Chevron open={open} />
      </button>
      <Collapse open={open} id={regionId}>
        <div className={cn('flex flex-col gap-2 pb-2 pt-1', DETAIL_INDENT)}>
          {action.render({ id: `adk-${id}-view` })}
          {inspectEventId && onInspect && <InspectLink id={`adk-${id}-inspect`} onClick={() => onInspect(inspectEventId)} />}
        </div>
      </Collapse>
    </div>
  );
};

/**
 * Code the model ran (ADK built-in execution): drawn by the first archetype module that draws code runs (an editor
 * with its output panel and outcome), else as its code under a plain marker.
 */
export const CodeMarker: React.FC<{ unit: Extract<ThreadUnit, { kind: 'code' }>; selected: boolean; onInspect: (eventId: string) => void }> = ({
  unit,
  selected,
  onInspect,
}) => {
  const draw = threadActionSets().find((actions) => actions.code)?.code;
  if (!draw) return <DetailCode label={unit.language ?? ''} value={unit.code} />;
  const action = draw({ code: unit.code, language: unit.language, output: unit.output, outcome: unit.outcome, settled: !!unit.settled });
  return <ActionMarker id={unit.id} selected={selected} inspectEventId={unit.eventId} onInspect={onInspect} action={action} />;
};

/** An error the run ended on: the one marker that raises its voice, detail lines under the summary. */
export const ErrorMarker: React.FC<{ message: string; id: string }> = ({ message, id }) => {
  const newlineAt = message.indexOf('\n');
  const headline = newlineAt >= 0 ? message.slice(0, newlineAt) : message;
  const detail = newlineAt >= 0 ? message.slice(newlineAt + 1) : '';
  return (
    <div id={`adk-${id}`} role="alert" className="flex flex-col gap-0.5">
      <span className="flex items-center gap-2">
        <Glyph name="error" tone="text-ui-error" />
        <span className="body-small text-ui-error">{headline}</span>
      </span>
      {detail.trim() && <p className={cn('whitespace-pre-wrap body-small text-ui-on-surface-variant', DETAIL_INDENT)}>{detail}</p>}
    </div>
  );
};

/**
 * Under the thread: the session that couldn't be opened, the run that failed, or the message that never reached the
 * agent (`sendFailed`: it failed or was stopped first), with `onRetry` to send it again.
 */
export const RunErrorMarker: React.FC<{
  loadError: string | null;
  error: string | null;
  sendFailed: boolean;
  onRetry: (() => void) | null;
}> = ({ loadError, error, sendFailed, onRetry }) => {
  if (!loadError && !error && !sendFailed) return null;
  const message = loadError
    ? ADK_PLAYGROUND_SESSION_LOAD_FAILED.replace('{message}', loadError)
    : error !== null && (sendFailed ? ADK_PLAYGROUND_SEND_FAILED : ADK_PLAYGROUND_RUN_FAILED).replace('{message}', error);
  return (
    <div className="mt-4 flex flex-col gap-1">
      {message ? (
        <ErrorMarker id="run-error" message={message} />
      ) : (
        <span id="adk-run-stopped" className="flex items-center gap-2">
          <Glyph name="stop_circle" />
          <span className={cn('body-small', MUTED)}>{ADK_PLAYGROUND_SEND_STOPPED}</span>
        </span>
      )}
      {onRetry && (
        <div className={DETAIL_INDENT}>
          <button id="adk-run-error-retry" type="button" onClick={onRetry} className={TEXT_ACTION}>
            {ADK_PLAYGROUND_SEND_AGAIN}
          </button>
        </div>
      )}
    </div>
  );
};

/** The agent is working and nothing has arrived yet: the activity bolt and a shimmering "Thinking". */
export const WorkingMarker: React.FC = () => (
  <div role="status" className="inline-flex min-h-7 items-center gap-2 py-1">
    <Icon size={16} className="shrink-0 filled-icon text-[var(--sys-color-accent-fixed)]">
      bolt
    </Icon>
    <ShimmerText className="body-small" baseColor={SHIMMER_BASE} highlightColor={SHIMMER_HIGHLIGHT} highlightWidth={30}>
      {ADK_THREAD_THINKING}
    </ShimmerText>
  </div>
);

/**
 * What a replay has to say under the chat: why it did not start (an alert) and which prompts it left unsent. The
 * status region stays mounted, so a screen reader announces its text when it changes.
 */
export const ReplayNotice: React.FC<{ error: string | null; unsent: string | null }> = ({ error, unsent }) => (
  <>
    {error && (
      <div className="mt-4">
        <ErrorMarker id="replay-error" message={error} />
      </div>
    )}
    <p id="adk-replay-notice" role="status" className={cn('body-small', unsent && 'mt-4', 'text-ui-on-surface-variant')}>
      {unsent}
    </p>
  </>
);
