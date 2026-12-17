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
 * The right card: the Run overview, or the selected row's detail. A step has tabs (Request, Response, Tool, Usage, Raw);
 * the chosen tab stays while the step changes (`tabs.ts`). A group (turn, agent, node, episode) shows its facts. Below
 * the split container width (`SPLIT_MIN_WIDTH`) the card opens in place (drill-in). On the Playground's canvas it is no
 * card at all (`flat`).
 */
import React, { useState } from 'react';
import { cn } from '../../../lib/utils.ts';
import { CODE_FONT_FAMILY } from '../../../ui/code/codeFont.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { Button } from '../../../ui/foundation/Button.tsx';
import { Tooltip } from '../../../ui/tooltip/Tooltip.tsx';
import { ACC_TEXT_ACTION, ACC_TEXT_ACTION_SMALL } from '../../../ui/shared/hoverInk.ts';
import { StatusBadge } from '../../../ui/foundation/StatusBadge.tsx';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { ACC_CARD_SURFACE } from '../../../ui/shared/card.ts';
import { SkeletonLines } from '../../../ui/feedback/Skeleton.tsx';
import { ACC_GROUP_OUTER } from '../../../ui/shared/calm/statusGroup.ts';
import { ACC_ROW_FOCUS } from '../../../ui/shared/hoverInk.ts';
import { createKeyCounter } from '../../../ui/shared/listKey.ts';
import { SegmentedSwitch } from '../../../ui/shared/SegmentedSwitch.tsx';
import { GetCodeSnippet } from '../../../ui/shared/GetCodeSnippet.tsx';
import { TruncatedText } from '../../../sdk/patterns/truncated-text/TruncatedText.tsx';
import { MarkdownLite } from '../../../ui/shared/conversation/MarkdownLite.tsx';
import { SubTabs, subTabPanelProps, type SubTab } from '../../../platform/shared/SubTabs.tsx';
import type { AtifGate, Badge, StepBlock } from '../../../platform/traces/contract.ts';
import { VIZ_INK, VIZ_SERIES, VIZ_TONE_INK } from '../../../ui/shared/dataviz/viz.ts';
import { stepExtra } from '../../../platform/traces/contract.ts';
import type { ResolvedTraceLens } from '../registry.ts';
import { useOpenLink } from './useTraceViewData.ts';
import { fmtClock, gateLine, type RailSectionView } from '../run/traceRunModel.ts';
import { BUNDLE_KNOWN, STEP_KNOWN, otherFields } from './otherFields.ts';
import { stateDeltaOf } from './stepFacts.ts';
import { groupCacheSummary, requestDetail, rawStep, rawStepObject, usageDetail, type HistoryMessage } from './detailData.ts';
import { declarationOf, effectsOf, reasoningTokens } from './stepFacts.ts';
import { ClampedText, NeedsWhole, RawRun, StateView, ToolResultSnippet, Transcript, type WholeRun } from './TrajectoryRun.tsx';
import { fmtCost, fmtDur, fmtInt, fmtTokens, simpleDiff } from './format.ts';
import { rowKindLabel } from './kinds.ts';
import { canReplayRow } from './replay.ts';
import { ancestorIds, isLeafKind, stepNo, type OpenTrajectory, type Row, type Trajectory } from './model.ts';
import { OVERVIEW } from './selection.ts';
import { effectiveTab, tabsFor, type DetailTab } from './tabs.ts';
import type { UseTrajectory } from './useTrajectory.ts';
import type { StepState } from './useStepFill.ts';
import { ErrorSquare, WarningSquare, failureWord } from './TrajectoryTree.tsx';
import {
  TRAJ_APPROVAL,
  TRAJ_ARGUMENTS,
  trajOpenChild,
  TRAJ_BACK_TO_STEPS,
  TRAJ_CACHE_BREAK,
  TRAJ_CACHE_SHARE,
  TRAJ_CLOSE_STEP,
  TRAJ_COMMAND,
  TRAJ_COPY_STEP_LINK,
  TRAJ_LABEL_STEP,
  TRAJ_COST,
  TRAJ_CTX_ESTIMATED,
  TRAJ_CTX_HISTORY,
  TRAJ_CTX_NEEDS_TEXT,
  TRAJ_CTX_NEW,
  TRAJ_CTX_SYSTEM,
  TRAJ_CTX_TOOLS,
  TRAJ_CUMULATIVE,
  TRAJ_DETAIL_TABS,
  TRAJ_DURATION,
  TRAJ_ESTIMATED,
  TRAJ_ESTIMATED_TIME,
  TRAJ_ESTIMATED_TOKENS,
  TRAJ_OTHER_FIELDS,
  TRAJ_EXIT_OK,
  TRAJ_EXIT_STATUS,
  TRAJ_FINISH_REASON,
  TRAJ_G_AGENT,
  TRAJ_G_COST,
  TRAJ_G_ERRORS,
  TRAJ_G_FAILED_ENDS,
  TRAJ_G_FILES,
  TRAJ_G_KIND,
  TRAJ_G_NODE_PATH,
  TRAJ_G_PARALLEL,
  TRAJ_G_PHASE,
  TRAJ_G_RUNNING,
  TRAJ_G_RUNS,
  TRAJ_G_SEQUENTIAL,
  TRAJ_G_STARTED_AT,
  TRAJ_G_STATUS,
  TRAJ_G_STEPS,
  TRAJ_G_STEPS_IN,
  TRAJ_G_SUCCEEDED,
  TRAJ_G_TESTS,
  TRAJ_G_TOKENS,
  TRAJ_G_TOOLS,
  TRAJ_G_USER,
  TRAJ_IN_CONTEXT,
  TRAJ_LIST_PRICE_BASIS,
  TRAJ_MESSAGE_FORMAT,
  TRAJ_MESSAGE_LABEL,
  TRAJ_NEXT_STEP,
  TRAJ_NO_MESSAGE,
  TRAJ_NO_RESULT_YET,
  TRAJ_NO_TOKENS_NOTE,
  TRAJ_NOT_RECORDED,
  TRAJ_RELOAD,
  TRAJ_RETRY,
  TRAJ_STEP_STALE,
  TRAJ_STEP_LOADING,
  TRAJ_STEP_LOAD_FAILED,
  TRAJ_OV_EVENTS,
  TRAJ_OV_RUN,
  TRAJ_OV_RUN_DETAILS,
  TRAJ_OVERVIEW_TITLE,
  TRAJ_PREV_STEP,
  TRAJ_PREVIEW_PILL,
  TRAJ_REPLAY_HINT,
  TRAJ_REPLAY_STEP,
  TRAJ_RESULT,
  TRAJ_RESULT_FAILED,
  TRAJ_SOURCE_PILL,
  TRAJ_STEP_DETAILS,
  TRAJ_SYSTEM_INSTRUCTION,
  TRAJ_THINKING,
  TRAJ_THIS_CALL,
  TRAJ_TIME,
  TRAJ_TOOL_CALLS,
  TRAJ_TAB_MESSAGE,
  TRAJ_TAB_RAW,
  TRAJ_TAB_REQUEST,
  TRAJ_TAB_RESPONSE,
  TRAJ_TAB_TOOL,
  TRAJ_TAB_USAGE,
  trajCacheGroupValue,
  trajCacheStepValue,
  trajCtxAria,
  trajHistory,
  trajFailedCount,
  trajInputTokens,
  trajPassed,
  trajStepLabel,
  trajJumpToTurn,
  trajTurnChip,
  trajStepTitle,
  trajStepTitleLong,
  trajThisCall,
  trajToolsOffered,
  TRAJ_DECLARATION,
  TRAJ_EFFECTS,
  TRAJ_EFFECT_STATE,
  TRAJ_EFFECT_TRANSFER,
  TRAJ_ENTERED_ROOT,
  TRAJ_ENTERED_VIA,
  TRAJ_ERROR_LABEL,
  TRAJ_G_WORK,
  TRAJ_OPEN_INSPECT,
  TRAJ_OVTABS_ARIA,
  TRAJ_OVTAB_OVERVIEW,
  TRAJ_OVTAB_RAW,
  TRAJ_OVTAB_STATE,
  TRAJ_OVTAB_TRANSCRIPT,
  TRAJ_PROBLEMS,
  TRAJ_SETTINGS,
  TRAJ_USAGE_AGENT,
  TRAJ_USAGE_MODEL,
  TRAJ_USAGE_THOUGHTS,
  TRAJ_WARNING_LABEL,
  TRAJ_WARNING_WORD,
  trajAgentWork,
  trajEnteredFrom,
  trajNewSince,
  trajShowEarlier,
} from '../../../copy.ts';

const CODE: React.CSSProperties = { fontFamily: CODE_FONT_FAMILY };
const TAB_LABEL: Record<DetailTab, string> = { request: TRAJ_TAB_REQUEST, response: TRAJ_TAB_RESPONSE, tool: TRAJ_TAB_TOOL, usage: TRAJ_TAB_USAGE, raw: TRAJ_TAB_RAW };
/**
 * The context bar's four shares (system, tools, history, new), a stack of token types, so an amount:
 * the blue family's three steps from the base, and the new turn in ink so it reads apart. An 8px bar takes no thin rule.
 */
const CTX_HUES = [...VIZ_SERIES, VIZ_INK.data];

/** One line: the label first, its value at the end in muted ink; a button when it goes to a step. */
const FactLine: React.FC<{ label: React.ReactNode; value?: React.ReactNode; bad?: boolean; onClick?: () => void; /** The value follows the label, left-aligned: a message, not a figure. */ start?: boolean }> = ({ label, value, bad, onClick, start }) => {
  // Text starts on the heading's axis in both forms: a row you can open reaches 8px past it with its hover pill.
  const cls = cn('body-medium flex min-w-0 items-baseline justify-between gap-3 border-b border-ui-on-surface-low py-2 text-left last:border-b-0', onClick ? '-mx-2 w-[calc(100%+16px)] rounded-small px-2 hover:bg-ui-state-hover' : 'w-full', onClick && ACC_ROW_FOCUS);
  const inner = (
    <>
      <span className="inline-flex shrink-0 items-center gap-1.5">{label}</span>
      <span className={cn('min-w-0 truncate tabular-nums', start ? 'flex-1 text-left' : 'text-right', bad ? 'text-[color:var(--err-ink)]' : 'text-ui-on-surface-variant')}>{value}</span>
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} className={cls}>
      {inner}
    </button>
  ) : (
    <div className={cls}>{inner}</div>
  );
};

const Label: React.FC<{ children: React.ReactNode; first?: boolean }> = ({ children, first }) => <div className={cn('body-small mb-1.5 text-ui-on-surface-variant', first ? 'mt-0' : 'mt-4')}>{children}</div>;
const NotRecorded: React.FC = () => <span className="body-medium italic text-ui-on-surface-variant">{TRAJ_NOT_RECORDED}</span>;
const Msg: React.FC<{ role?: string; children: React.ReactNode }> = ({ role, children }) => (
  <div className="body-medium mb-2 break-words rounded-large bg-ui-surface-dim px-4 py-3">
    {role && <div className="body-small mb-0.5 text-ui-on-surface-variant">{role}</div>}
    {children}
  </div>
);
const ErrBox: React.FC<{ text: string; warning?: boolean }> = ({ text, warning }) => (
  <div data-problem={warning ? 'warning' : 'error'} className={cn('body-small mb-2.5 flex items-start gap-2 break-words rounded-medium px-3.5 py-2.5 text-ui-on-surface', warning ? 'bg-ui-warning-container' : 'bg-ui-error-container')}>
    <span className="mt-1.5">{warning ? <WarningSquare /> : <ErrorSquare />}</span>
    <span>{text}</span>
  </div>
);

/** A message of the history: its role and the start of it; one click opens the whole text. */
const HistoryRow: React.FC<{ m: HistoryMessage }> = ({ m }) => {
  const [open, setOpen] = useState(false);
  const long = m.text.length > 160 || m.text.includes('\n');
  return (
    <div className="mb-1.5 rounded-large bg-ui-surface-dim px-4 py-2" data-history={m.role}>
      <button type="button" aria-expanded={long ? open : undefined} disabled={!long} onClick={() => setOpen(!open)} className={cn('body-medium flex w-full items-start gap-2 text-left', long && ACC_ROW_FOCUS)}>
        <span className="body-small w-10 shrink-0 pt-0.5 text-ui-on-surface-variant">{m.role}</span>
        <span className={cn('min-w-0 flex-1 break-words', !open && 'line-clamp-2')}>{m.text}</span>
      </button>
    </div>
  );
};

/** A disclosure: its title is a button with `aria-expanded`. */
const Section: React.FC<{ id: string; title: string; open: boolean; onToggle: () => void; children: React.ReactNode }> = ({ id, title, open, onToggle, children }) => (
  <div>
    <button type="button" id={id} aria-expanded={open} onClick={onToggle} className={cn('body-medium flex min-h-9 w-full items-center gap-2 text-left', ACC_ROW_FOCUS)}>
      <Icon size={16} aria-hidden className={cn('text-ui-on-surface-variant transition-transform duration-short3', open && 'rotate-90')}>chevron_right</Icon>
      {title}
    </button>
    {open && <div className="mb-2 ml-5">{children}</div>}
  </div>
);

/* ---------- tabs ---------- */

const ContextBar: React.FC<{ t: Trajectory; row: Row }> = ({ t, row }) => {
  const r = requestDetail(t.model, row);
  const parts: [string, number][] = r.shares && !t.preview
    ? [[TRAJ_CTX_SYSTEM, r.shares.system], [TRAJ_CTX_TOOLS, r.shares.tools], [TRAJ_CTX_HISTORY, r.shares.history], [TRAJ_CTX_NEW, r.shares.added]]
    : [];
  return (
    <>
      <div role={parts.length ? 'img' : undefined} aria-label={parts.length ? trajCtxAria(parts.map(([l, p]) => `${l} ${p}%`).join(', ')) : undefined} className="flex h-2 gap-0.5 overflow-hidden rounded-extra-small bg-ui-on-surface-low">
        {parts.map(([l, p], k) => (
          <i key={l} className="block h-full min-w-[2px]" style={{ width: `${p}%`, background: CTX_HUES[k] }} />
        ))}
      </div>
      <div className="body-small mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        {parts.map(([l, p], k) => (
          <span key={l} className="inline-flex items-center gap-1">
            <i className="inline-block size-2 rounded-full" style={{ background: CTX_HUES[k] }} />
            {l} {p}%
          </span>
        ))}
        {r.inputTokens > 0 && <span className="text-ui-on-surface-variant">{trajInputTokens(fmtInt(r.inputTokens))}</span>}
      </div>
      <div className="body-small mt-1 text-ui-on-surface-variant">{parts.length ? TRAJ_CTX_ESTIMATED : TRAJ_CTX_NEEDS_TEXT}</div>
    </>
  );
};

/** The messages in order, the last 50 at first (a long run's history is thousands of lines), earlier ones on request. */
const History: React.FC<{ list: HistoryMessage[] }> = ({ list }) => {
  const [shown, setShown] = useState(50);
  const hidden = Math.max(0, list.length - shown);
  const keyOf = createKeyCounter();
  const keys = list.map((m) => keyOf(`${m.role}:${m.text.slice(0, 64)}`));
  return (
    <>
      {hidden > 0 && (
        <button type="button" className={cn(ACC_TEXT_ACTION_SMALL, 'mb-1.5')} onClick={() => setShown(shown + 200)}>
          {trajShowEarlier(hidden)}
        </button>
      )}
      {list.slice(hidden).map((m, k) => <HistoryRow key={keys[hidden + k]} m={m} />)}
    </>
  );
};

const RequestTab: React.FC<{ uid: string; t: Trajectory; row: Row; ui: UseTrajectory }> = ({ uid, t, row, ui }) => {
  const r = requestDetail(t.model, row);
  const open = (k: string, dflt: boolean) => ui.state.open[k] ?? dflt;
  const flip = (k: string, dflt: boolean) => ui.patch({ open: { ...ui.state.open, [k]: !open(k, dflt) } });
  const none = t.preview;
  return (
    <>
      <ContextBar t={t} row={row} />
      <div className="h-3" />
      <Section id={`${uid}-sys`} title={TRAJ_SYSTEM_INSTRUCTION} open={open('sys', false)} onToggle={() => flip('sys', false)}>
        {r.system && !none ? <Msg>{r.system}</Msg> : <NotRecorded />}
      </Section>
      <Section id={`${uid}-tools`} title={trajToolsOffered(r.tools && !none ? r.tools.length : null)} open={open('tools', false)} onToggle={() => flip('tools', false)}>
        {r.tools && !none ? r.tools.map((x) => (
          <div key={x.name} className="body-small flex gap-3 border-b border-ui-on-surface-low py-2 last:border-b-0">
            <b className="min-w-[120px] font-[540]" style={CODE}>{x.name}</b>
            <span className="text-ui-on-surface-variant">{x.description}</span>
          </div>
        )) : <NotRecorded />}
      </Section>
      <Section id={`${uid}-hist`} title={trajHistory(none ? null : r.history.length)} open={open('hist', false)} onToggle={() => flip('hist', false)}>
        {none ? <NotRecorded /> : <History list={r.history} />}
      </Section>
      {!none && r.newSince.length > 0 && (
        <Section id={`${uid}-new`} title={trajNewSince(r.newSince.length)} open={open('new', true)} onToggle={() => flip('new', true)}>
          <History list={r.newSince} />
        </Section>
      )}
      {r.config && !none && (
        <Section id={`${uid}-cfg`} title={TRAJ_SETTINGS} open={open('cfg', false)} onToggle={() => flip('cfg', false)}>
          <GetCodeSnippet code={JSON.stringify(r.config, null, 2)} language="json" label={TRAJ_SETTINGS} />
        </Section>
      )}
    </>
  );
};

const ResponseTab: React.FC<{ uid: string; t: Trajectory; row: Row; ui: UseTrajectory; lenses: readonly ResolvedTraceLens[]; blocks: boolean; onInspect?: (row: Row) => void }> = ({ uid, t, row, ui, lenses, blocks, onInspect }) => {
  const step = row.step as NonNullable<Row['step']>;
  // A lens's blocks for a step with no Tool tab (a model call, a reply, a transfer): they would be unreachable otherwise.
  const lensBlocks = blocks
    ? lenses
        .flatMap((l) => l.stepRenderers ?? [])
        .filter((r) => r.kinds.includes(step.kind) && (!r.matches || r.matches(step, t.model)))
        .flatMap((r) => r.blocks(step, t.model))
    : [];
  const finish = typeof step.extra?.finish_reason === 'string' ? step.extra.finish_reason : '';
  if (t.preview)
    return (
      <>
        <Label first>{TRAJ_TAB_RESPONSE}</Label>
        <NotRecorded />
        {finish && <FactLine label={TRAJ_FINISH_REASON} value={finish} />}
      </>
    );
  return (
    <>
      {row.problem && <ErrBox warning={row.problem.severity === 'warning'} text={`${row.problem.severity === 'warning' ? TRAJ_WARNING_LABEL : TRAJ_ERROR_LABEL}${row.problem.code && row.problem.code !== row.problem.message ? ` ${row.problem.code}` : ''}: ${row.problem.message}`} />}
      {step.message.trim() && !(row.problem && step.message.includes(row.problem.message)) && (
        <>
          <div className="mb-2 flex items-center justify-between">
            <span className="body-medium text-ui-on-surface-variant">{TRAJ_MESSAGE_LABEL}</span>
            <SegmentedSwitch
              id={`${uid}-md`}
              label={TRAJ_MESSAGE_FORMAT}
              value={ui.state.md}
              onChange={(md) => ui.patch({ md })}
              options={[{ id: 'preview', label: TRAJ_PREVIEW_PILL }, { id: 'source', label: TRAJ_SOURCE_PILL }]}
            />
          </div>
          {ui.state.md === 'preview' ? <MarkdownLite text={step.message} /> : <GetCodeSnippet code={step.message} language="markdown" label={TRAJ_SOURCE_PILL} />}
        </>
      )}
      {step.reasoning.trim() && (
        <>
          <Label>{TRAJ_THINKING}</Label>
          <ClampedText text={step.reasoning} className="body-medium text-ui-on-surface-variant" />
        </>
      )}
      {step.calls.length > 0 && (
        <>
          <Label>{TRAJ_TOOL_CALLS}</Label>
          {step.calls.map((c) => (
            <div key={c.id} className="body-small flex gap-3 border-b border-ui-on-surface-low py-2 last:border-b-0">
              <b className="min-w-[120px] font-[540]">{c.name}</b>
              <span className="break-words">{c.argsText}</span>
            </div>
          ))}
        </>
      )}
      {!step.message.trim() && !step.reasoning.trim() && step.calls.length === 0 && !row.problem && <span className="body-medium italic text-ui-on-surface-variant">{TRAJ_NO_MESSAGE}</span>}
      {finish && <FactLine label={TRAJ_FINISH_REASON} value={finish} />}
      {(() => {
        const keyOf = createKeyCounter();
        return lensBlocks.map((b) => (
          <div key={keyOf(`${b.kind}:${b.title ?? ''}`)} className="mt-3">
            <StepBlockView block={b} />
          </div>
        ));
      })()}
      {onInspect && (row.kind === 'model' || row.kind === 'reply') && (
        <button type="button" data-inspect className={cn(ACC_TEXT_ACTION, 'mt-4 self-start')} onClick={() => onInspect(row)}>
          <Icon size={16} aria-hidden className="text-ui-on-surface-variant">account_tree</Icon>
          {TRAJ_OPEN_INSPECT}
        </button>
      )}
    </>
  );
};

const callJson = (args: unknown, text: string) => (typeof args === 'object' && args !== null ? JSON.stringify(args, null, 2) : text);

/** A lens's block in the Tool tab: facts, code, a diff or markdown. A failed fact leads with the error square. */
const StepBlockView: React.FC<{ block: StepBlock }> = ({ block }) => {
  if (block.kind === 'facts') {
    const keyOf = createKeyCounter();
    return (
      <>
        {block.title && <Label first>{block.title}</Label>}
        {block.rows.map((r) => (
          <FactLine key={keyOf(r.label)} bad={r.tone === 'bad'} label={r.label} value={<>{r.tone === 'bad' && <ErrorSquare />} {r.value}</>} />
        ))}
      </>
    );
  }
  if (block.kind === 'code') return <GetCodeSnippet code={block.code} language={block.language ?? 'text'} label={block.title} />;
  if (block.kind === 'diff') return <GetCodeSnippet code={simpleDiff(block.path, block.before, block.after)} language="diff" label={block.title} />;
  return (
    <>
      {block.title && <Label first>{block.title}</Label>}
      <MarkdownLite text={block.text} />
    </>
  );
};

/** In the mock's order: the approval, what the lens draws (command and exit, or the change), the arguments, the result. */
const ToolTab: React.FC<{ t: Trajectory; row: Row; merged: boolean; lenses: readonly ResolvedTraceLens[]; gate: AtifGate | undefined; onOpenTrajectory?: OpenTrajectory; onInspect?: (row: Row) => void }> = ({ t, row, merged, lenses, gate, onOpenTrajectory, onInspect }) => {
  const step = row.step as NonNullable<Row['step']>;
  if (t.preview)
    return (
      <>
        <Label first>{TRAJ_ARGUMENTS}</Label>
        <NotRecorded />
        <Label>{TRAJ_RESULT}</Label>
        <NotRecorded />
      </>
    );
  const calls = merged ? step.calls : row.call ? [row.call] : [];
  const blocks = lenses
    .flatMap((l) => l.stepRenderers ?? [])
    .filter((r) => r.kinds.includes(step.kind) && (!r.matches || r.matches(step, t.model)))
    .flatMap((r) => r.blocks(step, t.model));
  const childLinks = onOpenTrajectory
    ? calls.flatMap((c) => {
        const child = t.model.bundle?.children.get(c.id);
        return child ? [{ id: c.id, child }] : [];
      })
    : [];
  return (
    <>
      {childLinks.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-2">
          {childLinks.map(({ id: callId, child }) => (
            <Button key={callId} type="button" variant="tonal-kit" size="ui-small" onClick={() => onOpenTrajectory?.(child.trajectoryId)}>
              {trajOpenChild(child.agentName)}
            </Button>
          ))}
        </div>
      )}
      {gate && <FactLine label={TRAJ_APPROVAL} value={gateLine(gate)} />}
      {(() => {
        const keyOf = createKeyCounter();
        return blocks.map((b, k) => (
          <div key={keyOf(`${b.kind}:${b.title ?? ''}`)} className={k > 0 || gate || childLinks.length > 0 ? 'mt-3' : undefined}>
            <StepBlockView block={b} />
          </div>
        ));
      })()}
      {calls.map((c, k) => {
        // A lens that draws the step shows the command and its exit itself.
        const cmd = !blocks.length && typeof (c.args as { command?: unknown })?.command === 'string' ? (c.args as { command: string }).command : '';
        return (
          <div key={c.id}>
            {cmd && (
              <>
                <Label first={k === 0 && !gate && childLinks.length === 0}>{TRAJ_COMMAND}</Label>
                <GetCodeSnippet code={`$ ${cmd}`} language="shell" label={c.name} />
                <FactLine label={TRAJ_EXIT_STATUS} bad={c.error} value={c.error ? <span className="inline-flex items-center gap-1.5"><ErrorSquare />{failureWord({ ...row, call: c })}</span> : <span className="text-ui-positive">{TRAJ_EXIT_OK}</span>} />
              </>
            )}
            <Label first={k === 0 && !cmd && !gate && !blocks.length && childLinks.length === 0}>{TRAJ_ARGUMENTS}</Label>
            <GetCodeSnippet code={callJson(c.args, c.argsText)} language="json" label={c.name} />
            <Label>{c.error ? TRAJ_RESULT_FAILED : TRAJ_RESULT}</Label>
            {c.result === null ? (
              <span className="body-medium text-ui-on-surface-variant">{TRAJ_NO_RESULT_YET}</span>
            ) : (
              <>
                {c.error && <ErrBox text={c.result.slice(0, 400)} />}
                {(!c.error || c.result.length > 400) && <ToolResultSnippet result={c.result} />}
              </>
            )}
            <CallExtras t={t} step={step} call={c} />
          </div>
        );
      })}
      {onInspect && (
        <button type="button" data-inspect className={cn(ACC_TEXT_ACTION, 'mt-4 self-start')} onClick={() => onInspect(row)}>
          <Icon size={16} aria-hidden className="text-ui-on-surface-variant">account_tree</Icon>
          {TRAJ_OPEN_INSPECT}
        </button>
      )}
    </>
  );
};

/** What a tool call changed (state, a transfer) and the declaration the model was given for it. */
const CallExtras: React.FC<{ t: Trajectory; step: NonNullable<Row['step']>; call: NonNullable<Row['call']> }> = ({ t, step, call }) => {
  const fx = effectsOf(t.model, step, call);
  const decl = declarationOf(t.model, step, call.name);
  if (!fx && !decl) return null;
  return (
    <>
      {fx && (
        <>
          <Label>{TRAJ_EFFECTS}</Label>
          {fx.state && <FactLine start label={TRAJ_EFFECT_STATE} value={<span style={CODE}>{Object.entries(fx.state).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join(', ')}</span>} />}
          {fx.transfer && <FactLine label={TRAJ_EFFECT_TRANSFER} value={fx.transfer} />}
        </>
      )}
      {decl && (
        <>
          <Label>{TRAJ_DECLARATION}</Label>
          {decl.description && <div className="body-medium mb-2 text-ui-on-surface-variant">{decl.description}</div>}
          {decl.parameters && <GetCodeSnippet code={decl.parameters} language="json" label={call.name} bounded />}
        </>
      )}
    </>
  );
};

/** Fields the document holds that no dedicated place draws, so none is dropped. Hidden when there are none. */
const OtherFieldsList: React.FC<{ fields: readonly [string, string][]; id: string }> = ({ fields, id }) => {
  if (fields.length === 0) return null;
  const keyOf = createKeyCounter();
  return (
    <div id={id} data-other-fields className="mt-3">
      <div className="body-medium-emphasized mb-1">{TRAJ_OTHER_FIELDS}</div>
      {fields.map(([path, value]) => (
        <FactLine key={keyOf(path)} label={<span style={CODE}>{path}</span>} value={value} start />
      ))}
    </div>
  );
};

/** A figure the UI worked out because the document has no field for it: marked, with its basis on hover. */
const Estimated: React.FC<{ basis: string }> = ({ basis }) => (
  <span data-estimated className="text-ui-on-surface-variant" title={basis}>{TRAJ_ESTIMATED}</span>
);

const UsageTab: React.FC<{ t: Trajectory; row: Row }> = ({ t, row }) => {
  const u = usageDetail(t, row);
  const est = (v: string) => (u.estimated ? <>{v} <Estimated basis={TRAJ_ESTIMATED_TOKENS} /></> : v);
  const step = row.step as NonNullable<Row['step']>;
  const abs = t.model.summary.start !== null ? t.model.summary.start + row.t : step.ts;
  const thoughts = reasoningTokens(t.model, step);
  const hasStepCost = t.model.summary.hasCost && t.model.steps.some((st) => Boolean(st.metrics?.costRecorded));
  const cumulative = hasStepCost ? `${fmtTokens(u.cumTokens)}, ${fmtCost(u.cumCost)}` : fmtTokens(u.cumTokens);
  const stepListPrice =
    step.metrics?.costSource === 'cloudbilling_catalog' || (!step.metrics?.costSource && t.model.summary.pricing?.source === 'cloudbilling_catalog');
  return (
    <>
      {abs !== null && <FactLine label={TRAJ_TIME} value={fmtClock(abs)} />}
      {step.model && row.kind !== 'user' && <FactLine label={TRAJ_USAGE_MODEL} value={<span style={CODE}>{step.model}</span>} />}
      {row.agent && <FactLine label={TRAJ_USAGE_AGENT} value={<span style={CODE}>{row.agent}</span>} />}
      {u.addsTokens && (
        <>
          <FactLine label={TRAJ_IN_CONTEXT} value={est(fmtInt(u.inContext))} />
          <FactLine label={TRAJ_THIS_CALL} value={est(trajThisCall(fmtInt(u.input), fmtInt(u.output)))} />
          <FactLine
            label={TRAJ_COST}
            value={
              u.costRecorded ? (
                stepListPrice ? (
                  <>
                    {est(fmtCost(u.cost))} <span className="text-ui-on-surface-variant">{TRAJ_LIST_PRICE_BASIS}</span>
                  </>
                ) : (
                  est(fmtCost(u.cost))
                )
              ) : (
                TRAJ_NOT_RECORDED
              )
            }
          />
          <FactLine label={TRAJ_CUMULATIVE} value={cumulative} />
          {u.cacheState !== 'none' && u.cachedPct !== null && (
            <FactLine
              label={TRAJ_CACHE_SHARE}
              value={trajCacheStepValue(u.cacheState, u.cachedPct, fmtInt(u.cachedTokens), fmtInt(u.input))}
            />
          )}
          {u.cacheBreakReason && (
            <FactLine
              label={TRAJ_CACHE_BREAK}
              value={
                <span className="inline-flex items-center gap-1.5">
                  <WarningSquare />
                  <span style={CODE}>{u.cacheBreakReason}</span>
                </span>
              }
            />
          )}
          {thoughts !== null && <FactLine label={TRAJ_USAGE_THOUGHTS} value={fmtInt(thoughts)} />}
        </>
      )}
      {row.d !== null && <FactLine label={TRAJ_DURATION} value={row.estimated ? <>{`~${fmtDur(row.d)}`} <Estimated basis={TRAJ_ESTIMATED_TIME} /></> : fmtDur(row.d)} />}
      {!u.addsTokens && (
        <>
          <FactLine label={TRAJ_CUMULATIVE} value={cumulative} />
          <div className="body-small mt-1 text-ui-on-surface-variant">{TRAJ_NO_TOKENS_NOTE}</div>
        </>
      )}
      <OtherFieldsList id="tv-step-other-fields" fields={otherFields(rawStepObject(t.model, row), STEP_KNOWN)} />
    </>
  );
};

const GroupBody: React.FC<{ t: Trajectory; row: Row; phaseLabel: (k: string) => string; onInspect?: (row: Row) => void; onStep?: (step: number) => void }> = ({ t, row, phaseLabel, onInspect, onStep }) => {
  const g = t.agg.get(row.id);
  if (!g) return null;
  const ep = row.kind === 'ep';
  // How an agent was entered: the agent before it in the turn handed over, or it is where the turn began.
  const prevAgent = row.kind === 'agent' ? t.rows.slice(0, t.rows.indexOf(row)).reverse().find((r) => r.kind === 'agent' && r.parent === row.parent) : undefined;
  const entered = prevAgent ? trajEnteredFrom(prevAgent.name) : TRAJ_ENTERED_ROOT;
  const inside = t.leaves.filter((l) => l.n >= g.a && l.n <= g.b);
  const work = { model: new Set(inside.filter((l) => l.kind === 'model' || l.kind === 'reply').map((l) => l.step?.i)).size, tool: inside.filter((l) => l.call).length };
  const groupCache = groupCacheSummary(t, g);
  const rows: [string, React.ReactNode][] = [
    [TRAJ_G_KIND, rowKindLabel(row)],
    ...(ep ? ([[TRAJ_G_PHASE, phaseLabel(row.seg?.key ?? '')], [TRAJ_G_STEPS, `${stepNo(t.leaves[g.a - 1])}\u2013${stepNo(t.leaves[g.b - 1])} (${g.steps})`], [TRAJ_G_STATUS, row.seg?.status === 'failed' ? <span className="inline-flex items-center gap-1.5 text-[color:var(--err-ink)]"><ErrorSquare />{TRAJ_G_FAILED_ENDS}</span> : TRAJ_G_SUCCEEDED]] as [string, React.ReactNode][]) : []),
    ...(row.kind === 'node' ? ([[TRAJ_G_NODE_PATH, row.name], [TRAJ_G_RUNS, row.parallel ? TRAJ_G_PARALLEL : TRAJ_G_SEQUENTIAL]] as [string, React.ReactNode][]) : []),
    ...(row.kind === 'agent' ? ([[TRAJ_ENTERED_VIA, entered], [TRAJ_G_WORK, trajAgentWork(work.model, work.tool)]] as [string, React.ReactNode][]) : []),
    [TRAJ_G_STARTED_AT, fmtDur(row.t)],
    [TRAJ_DURATION, row.live ? TRAJ_G_RUNNING : row.d === null ? '' : fmtDur(row.d)],
    ...(ep ? [] : ([[TRAJ_G_STEPS_IN, g.steps]] as [string, React.ReactNode][])),
    [TRAJ_G_TOKENS, fmtTokens(g.tokens)],
    ...(groupCache.state !== 'none'
      ? ([[TRAJ_CACHE_SHARE, trajCacheGroupValue(groupCache.state, groupCache.overallPct, groupCache.warmPct, fmtTokens(groupCache.totalCached), fmtTokens(groupCache.totalPrompt), groupCache.breakCount)]] as [string, React.ReactNode][])
      : []),
    [TRAJ_G_COST, g.costRecorded ? fmtCost(g.cost) : TRAJ_NOT_RECORDED],
    ...(g.tools.length ? ([[TRAJ_G_TOOLS, g.tools.join(', ')]] as [string, React.ReactNode][]) : []),
    ...(g.files.length ? ([[TRAJ_G_FILES, g.files.map((f) => f.split('/').pop()).join(', ')]] as [string, React.ReactNode][]) : []),
    ...(g.passed || g.failed ? ([[TRAJ_G_TESTS, `${trajPassed(g.passed)}, ${trajFailedCount(g.failed)}`]] as [string, React.ReactNode][]) : []),
    ...(g.errors ? ([[TRAJ_G_ERRORS, g.errors]] as [string, React.ReactNode][]) : []),
  ];
  const lastModel = t.leaves.filter((l) => (row.kind === 'turn' ? l.parent !== null && g.a <= l.n && l.n <= g.b : false) && l.kind !== 'user').at(-1);
  const user = row.kind === 'turn' ? t.leaves.find((l) => l.n === g.a && l.kind === 'user') : null;
  return (
    <>
      <dl className="m-0 grid grid-cols-[132px_1fr] gap-x-3 gap-y-2 body-medium">
        {rows.map(([k, v]) => (
          <React.Fragment key={k}>
            <dt className="text-ui-on-surface-variant">{k}</dt>
            <dd className="m-0 min-w-0 break-words tabular-nums">{v}</dd>
          </React.Fragment>
        ))}
      </dl>
      {user && (
        <>
          <Label>{TRAJ_G_USER}</Label>
          <Msg>{user.step?.message}</Msg>
        </>
      )}
      {lastModel?.step?.message && (
        <>
          <Label>{TRAJ_G_AGENT}</Label>
          <Msg>{lastModel.step.message}</Msg>
        </>
      )}
      {(row.kind === 'agent' || row.kind === 'node') && onInspect && (
        <button type="button" data-inspect className={cn(ACC_TEXT_ACTION, 'mt-4')} onClick={() => onInspect(row)}>
          <Icon size={16} aria-hidden className="text-ui-on-surface-variant">account_tree</Icon>
          {TRAJ_OPEN_INSPECT}
        </button>
      )}
      {row.kind === 'turn' && (
        <>
          <div className="body-medium-emphasized mb-2 mt-5">{TRAJ_OVTAB_TRANSCRIPT}</div>
          <Transcript model={t.model} turn={Number(row.id.slice(1)) - 1} onStep={onStep} />
        </>
      )}
    </>
  );
};

/* ---------- overview ---------- */

export interface OverviewData {
  /** The lenses' sections (top tools, files, tests, approvals) and the platforms' facts. */
  sections: RailSectionView[];
  /** The Run section's rows: agent, model, counts, start. */
  run: { label: string; value: string }[];
  /** Run details, collapsed: the run's own facts, then each platform's facts as a section of its own. */
  details: { label: string; value: string }[];
  platformFacts: RailSectionView[];
  /** What the platforms marked on the run (a Slack message, a wake): each opens its step. */
  events: { label: string; kind?: string; step?: number; at?: number }[];
  /** Sections an archetype module adds to the run (a workspace's changes), closed until opened. */
  extras: { id: string; label: string; render: () => React.ReactNode }[];
  /** The document as read, for Raw. */
  document: unknown;
  /** What a run opened from its outline can still read in full (route 8); absent on a whole run. */
  whole?: WholeRun;
  /** The agent that ran a step, for State's "by". */
  agentOf: (step: NonNullable<Row['step']>) => string | undefined;
}

const ALL_OV_TABS = ['overview', 'transcript', 'state', 'raw'] as const;
const OV_LABEL = { overview: TRAJ_OVTAB_OVERVIEW, transcript: TRAJ_OVTAB_TRANSCRIPT, state: TRAJ_OVTAB_STATE, raw: TRAJ_OVTAB_RAW };

/** Only web links and in-app routes open: a fact's link comes from an extension, so never `javascript:` or `data:`. */
export const isSafeHref = (href: string): boolean => /^https?:\/\//i.test(href) || (href.startsWith('/') && !href.startsWith('//'));

const Overview: React.FC<{ uid: string; t: Trajectory; ui: UseTrajectory; data: OverviewData }> = ({ uid, t, ui, data }) => {
  // State shows only when a step carries a state delta (BigQuery's plugin drops it); an outline run has not read its steps yet.
  const hasState = t.model.partial || t.model.steps.some((st) => stateDeltaOf(st));
  const OV_TABS: readonly (typeof ALL_OV_TABS)[number][] = hasState ? ALL_OV_TABS : ALL_OV_TABS.filter((k) => k !== 'state');
  const tab = OV_TABS.includes(ui.state.ovTab) ? ui.state.ovTab : 'overview';
  const ovTabs: readonly (SubTab & { key: (typeof ALL_OV_TABS)[number] })[] = OV_TABS.map((k) => ({ key: k, title: OV_LABEL[k] }));
  const curOvTab = ovTabs.find((x) => x.key === tab) ?? ovTabs[0];
  const pickStep = (i: number) => {
    const leaf = t.leafOfStep.get(i);
    if (leaf) ui.select(leaf.id, ui.layout === 'split' ? `row:${leaf.id}` : 'dclose');
  };
  return (
    <>
      <div className="-mt-2 mb-3 border-b border-ui-on-surface-low">
        <SubTabs id={`${uid}-ov`} label={TRAJ_OVTABS_ARIA} tabs={ovTabs} current={curOvTab} onOpen={(next) => ui.patch({ ovTab: next.key })} look="underline" />
      </div>
      <div {...subTabPanelProps(`${uid}-ov`, ovTabs, curOvTab)}>
        {tab === 'transcript' ? <NeedsWhole model={t.model} whole={data.whole}>{(m) => <Transcript model={m} onStep={pickStep} />}</NeedsWhole> : tab === 'state' ? <NeedsWhole model={t.model} whole={data.whole}>{(m) => <StateView model={m} agentOf={data.agentOf} />}</NeedsWhole> : tab === 'raw' ? <RawRun document={data.document} whole={t.model.partial ? data.whole : undefined} /> : <><OverviewBody uid={uid} t={t} ui={ui} data={data} />{!t.model.partial && <OtherFieldsList id="tv-run-other-fields" fields={otherFields(data.document, BUNDLE_KNOWN)} />}</>}
      </div>
    </>
  );
};

const OverviewBody: React.FC<{ uid: string; t: Trajectory; ui: UseTrajectory; data: OverviewData }> = ({ uid, t, ui, data }) => {
  const openLink = useOpenLink();
  // A section row names an ATIF step: its tool row when it made a call (the rows say what ran), else its first.
  const stepOf = (i: number | undefined) => (i === undefined ? undefined : (t.leaves.find((l) => l.step?.i === i && l.kind === 'tool') ?? t.leafOfStep.get(i))?.n);
  const open = ui.state.open.rd ?? false;
  return (
    <>
      {t.problems.length > 0 && (
        <div data-problems>
          <div className="body-medium-emphasized mb-1">{t.warnings.length ? TRAJ_PROBLEMS : TRAJ_G_ERRORS}</div>
          {t.problems.map((e) => (
            <FactLine
              key={e.id}
              bad={e.error}
              start
              onClick={() => ui.select(e.id)}
              label={<>{e.error ? <ErrorSquare /> : <WarningSquare />}{trajStepLabel(stepNo(e))}</>}
              value={e.problem ? `${e.problem.code && e.problem.code !== e.problem.message ? `${e.problem.code}: ` : ''}${e.problem.message}` : `${e.name}: ${(e.call?.result ?? '').split('\n').find((l) => l.trim()) ?? ''}`}
            />
          ))}
        </div>
      )}
      {data.sections.map((sec) => {
        const keyOf = createKeyCounter();
        return (
          <div key={sec.id} data-rail-section={sec.id}>
            <div className="body-medium-emphasized mb-1 mt-5">{sec.title}</div>
            {sec.rows.map((r) => {
              const n = stepOf(r.step);
              return (
                <FactLine
                  key={keyOf(`${r.label}:${r.step ?? ''}`)}
                  bad={r.tone === 'bad'}
                  onClick={n ? () => ui.selectN(n) : undefined}
                  label={<>{r.tone === 'bad' && <ErrorSquare />}{r.label}</>}
                  value={<>{r.share !== undefined && <i className="mr-2 inline-block h-1 [border-radius:2px] bg-ui-on-surface-variant align-middle" style={{ width: `${r.share * 60}px` }} />}{r.value}</>}
                />
              );
            })}
          </div>
        );
      })}
      {data.events.length > 0 && (
        <div>
          <div className="body-medium-emphasized mb-1 mt-5">{TRAJ_OV_EVENTS}</div>
          {(() => {
            const keyOf = createKeyCounter();
            return data.events.map((e) => {
              const n = stepOf(e.step);
              // Each row starts with its step, as Errors and Tests do, or with its time when it has no step.
              const lead = n && e.step !== undefined ? trajStepLabel(t.model.steps[e.step]?.id ?? n) : e.at ? fmtClock(e.at) : '';
              return (
                <div key={keyOf(`${e.kind ?? ''}:${e.step ?? ''}:${e.at ?? ''}:${e.label}`)} data-trace-mark={e.kind}>
                  <FactLine start label={lead} value={e.label} onClick={n ? () => ui.selectN(n) : undefined} />
                </div>
              );
            });
          })()}
        </div>
      )}
      {data.extras.map((x) => (
        <div key={x.id} className="mt-3">
          <Section id={`${uid}-x-${x.id}`} title={x.label} open={ui.state.open[`x:${x.id}`] ?? false} onToggle={() => ui.patch({ open: { ...ui.state.open, [`x:${x.id}`]: !(ui.state.open[`x:${x.id}`] ?? false) } })}>
            {x.render()}
          </Section>
        </div>
      ))}
      <div className="body-medium-emphasized mb-1 mt-5">{data.run.length ? TRAJ_OV_RUN : ''}</div>
      {data.run.map((r) => <FactLine key={r.label} label={r.label} value={r.value} />)}
      {(data.details.length > 0 || data.platformFacts.length > 0) && (
        <div className="mt-3">
          <Section id={`${uid}-rd`} title={TRAJ_OV_RUN_DETAILS} open={open} onToggle={() => ui.patch({ open: { ...ui.state.open, rd: !open } })}>
            {data.details.map((r) => <FactLine key={r.label} label={r.label} value={r.value} />)}
            {data.platformFacts.map((sec) => {
              const keyOf = createKeyCounter();
              return (
                <div key={sec.id} data-rail-section={sec.id}>
                  <div className="body-small mb-1 mt-3 text-ui-on-surface-variant">{sec.title}</div>
                  {sec.rows.map((r) => {
                    const href = r.href && isSafeHref(r.href) ? r.href : null;
                    return (
                      <FactLine
                        key={keyOf(`${r.label}:${r.step ?? ''}`)}
                        label={r.label}
                        value={<>{r.value}{href && <Icon size={16} aria-hidden className="ml-1 inline-block align-middle">{href.startsWith('/') ? 'chevron_right' : 'open_in_new'}</Icon>}</>}
                        onClick={href ? () => openLink(href) : undefined}
                      />
                    );
                  })}
                </div>
              );
            })}
          </Section>
        </div>
      )}
    </>
  );
};

/* ---------- the card ---------- */

export interface TrajectoryDetailProps {
  id: string;
  t: Trajectory;
  ui: UseTrajectory;
  merged: boolean;
  lenses: readonly ResolvedTraceLens[];
  /** The platforms' step badges by step index (`useTracePlatformData`). */
  badges?: Readonly<Record<number, readonly Badge[]>>;
  overview: OverviewData;
  phaseLabel: (key: string) => string;
  onCopyStepLink?: () => void;
  /** Opens a step-anchored human label dialog for the opened step (and its tool call when viewing a tool row). */
  onAnnotateStep?: (target: { stepId: number; actionId?: string }) => void;
  onOpenTrajectory?: OpenTrajectory;
  /** "Replay from here" (the Playground only): offered on a user message. */
  onReplay?: (row: Row) => void;
  /** "Open in Inspect": a tool, agent or node row's agent in the Inspector. */
  onInspect?: (row: Row) => void;
  /** A run opened from its outline: whether the opened step's content has come, and a way to ask again. */
  fill?: { state: (stepId: number) => StepState; retry: (stepId: number) => void; reload: () => void };
  /**
   * The Playground's canvas: the step sits on the canvas, which is its frame. No card, no rule under the header or the
   * tabs, and pill tabs like the canvas's own (UI kit: one tab style per area).
   */
  flat?: boolean;
  /**
   * The card's corner classes. Beside the steps (the split view) it is the pair's end: the card corner outside, UI kit
   * small where it meets the steps (`accGroupCornerClass`). Alone, the card corner.
   */
  corners?: string;
}

export const TrajectoryDetail: React.FC<TrajectoryDetailProps> = ({ id, t, ui, merged, lenses, badges, overview, phaseLabel, onCopyStepLink, onAnnotateStep, onOpenTrajectory, onReplay, onInspect, fill, flat, corners = ACC_GROUP_OUTER }) => {
  const sel = ui.sel;
  const row = sel && sel !== OVERVIEW ? t.byId.get(sel) : undefined;
  const drill = ui.layout === 'drill';
  const leaf = row && isLeafKind(row.kind) ? row : null;
  const tab = leaf ? effectiveTab(ui.state.tab, leaf, merged) : null;
  const tabs = leaf ? tabsFor(leaf, merged) : [];
  const title = !row
    ? TRAJ_OVERVIEW_TITLE
    : leaf
      ? drill
        ? trajStepTitle(stepNo(leaf), t.model.steps.length, rowKindLabel(leaf))
        : trajStepTitleLong(stepNo(leaf), rowKindLabel(leaf))
      : rowKindLabel(row);
  const closeLabel = TRAJ_CLOSE_STEP;
  const showClose = !!row && !drill;
  const gate = leaf?.step ? stepExtra(leaf.step).gate : undefined;
  // The turn the step belongs to: one click selects it (no turn rows under a workflow).
  const turnRow = leaf ? ancestorIds(t, leaf.id).map((a) => t.byId.get(a)).find((r) => r?.kind === 'turn') : undefined;
  const stepBadges = (leaf?.step ? badges?.[leaf.step.i] : undefined) ?? [];
  // Only the outline's fields are in until the step is read: Usage shows them, the other tabs say the content is on its way.
  const stepState = leaf?.step && fill ? fill.state(leaf.step.id) : 'full';
  const waiting = leaf?.step && stepState !== 'full' && tab !== 'usage' ? (
    stepState === 'stale' || stepState === 'failed' ? (
      <div role="status" className="body-medium flex items-center gap-3 text-ui-on-surface-variant">
        {stepState === 'stale' ? TRAJ_STEP_STALE : TRAJ_STEP_LOAD_FAILED}
        <button
          type="button"
          className={ACC_TEXT_ACTION}
          onClick={() => {
            if (stepState === 'stale') fill?.reload();
            else fill?.retry(leaf.step!.id);
            // The button goes with the message: focus stays in the panel.
            document.getElementById(`${id}-tabpanel`)?.focus({ preventScroll: true });
          }}
        >
          {stepState === 'stale' ? TRAJ_RELOAD : TRAJ_RETRY}
        </button>
      </div>
    ) : (
      // The step's content while it is read: lines of bones where its words will stand, never words;
      // the status names it for a screen reader.
      <div role="status" aria-label={TRAJ_STEP_LOADING}>
        <span className="sr-only">{TRAJ_STEP_LOADING}</span>
        <SkeletonLines className="body-medium" />
      </div>
    )
  ) : null;
  const body = waiting ? waiting : !row ? (
    <Overview uid={id} t={t} ui={ui} data={overview} />
  ) : leaf ? (
    tab === 'request' ? <RequestTab uid={id} t={t} row={leaf} ui={ui} /> : tab === 'response' ? <ResponseTab uid={id} t={t} row={leaf} ui={ui} lenses={lenses} blocks={!tabs.includes('tool')} onInspect={onInspect} /> : tab === 'tool' ? <ToolTab t={t} row={leaf} merged={merged} lenses={lenses} gate={gate} onOpenTrajectory={onOpenTrajectory} onInspect={onInspect} /> : tab === 'usage' ? <UsageTab t={t} row={leaf} /> : <GetCodeSnippet code={rawStep(t.model, leaf)} language="json" label={TRAJ_TAB_RAW} />
  ) : (
    <GroupBody t={t} row={row as Row} phaseLabel={phaseLabel} onInspect={onInspect} onStep={(i) => { const l = t.leafOfStep.get(i); if (l) ui.select(l.id, ui.layout === 'split' ? `row:${l.id}` : 'dclose'); }} />
  );
  const detailTabs: readonly (SubTab & { key: DetailTab })[] = tabs.map((k) => ({
    key: k,
    title: k === 'response' && leaf?.kind === 'user' ? TRAJ_TAB_MESSAGE : TAB_LABEL[k],
  }));
  const curDetailTab = detailTabs.find((x) => x.key === tab) ?? detailTabs[0];
  // On the canvas it leads the step arrows in words alone, so the selected pill tab is
  // the only fill under the title; in a card it keeps its own row over the tabs.
  const replay = leaf && onReplay && canReplayRow(leaf) ? (
    <Tooltip content={TRAJ_REPLAY_HINT} placement="bottom" align={flat ? 'center' : 'start'}>
      <Button id={`${id}-replay`} type="button" variant="tonal-kit" size="ui-small" icon={flat ? undefined : <Icon size={20} aria-hidden>replay</Icon>} className={cn('max-sm:h-11', flat && 'shrink-0')} onClick={() => onReplay(leaf)}>
        {TRAJ_REPLAY_STEP}
      </Button>
    </Tooltip>
  ) : null;
  const stepName = leaf && (leaf.kind === 'model' || leaf.kind === 'tool') ? leaf.name : '';
  const stepDur = leaf && !leaf.live ? fmtDur(leaf.d) : '';
  const hasStepMeta = Boolean(leaf && (stepName || turnRow || stepDur || leaf.error || leaf.warning));
  const hasHeaderActions = Boolean(leaf || (row && onCopyStepLink) || showClose);
  return (
    <section
      aria-label={row ? TRAJ_STEP_DETAILS : TRAJ_OVERVIEW_TITLE}
      className={cn('flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden', !flat && cn(corners, ACC_CARD_SURFACE))}
    >
      {/* On the canvas the buttons' glyphs sit on the text's 16px edge at both ends. In a card the header is 52px over its
          1px rule in every state (the overview's title alone, a step's buttons), as the steps card's band beside it, so
          the two rules meet across the seam. */}
      <div className={cn('flex items-center gap-2 py-2', flat ? 'min-h-[52px] px-2' : cn('min-h-[53px] border-b border-ui-on-surface-low pr-2', drill ? 'pl-2' : 'pl-5'))}>
        {drill && <HeaderIconButton id={`${id}-back`} data-fk="dclose" icon="arrow_back" label={TRAJ_BACK_TO_STEPS} onClick={ui.closeDetail} className="max-sm:size-11" />}
        <span className="body-medium-emphasized min-w-0 truncate">{title}</span>
        <span className="flex-1" />
        {flat && replay}
        {hasHeaderActions && (
          <span className="flex shrink-0 items-center">
            {leaf && (
              <>
                <HeaderIconButton id={`${id}-prev-step`} icon="chevron_left" label={TRAJ_PREV_STEP} disabled={!ui.canStep(-1)} onClick={() => ui.stepBy(-1)} className="max-sm:size-11" />
                <HeaderIconButton id={`${id}-next-step`} icon="chevron_right" label={TRAJ_NEXT_STEP} disabled={!ui.canStep(1)} onClick={() => ui.stepBy(1)} className="max-sm:size-11" />
              </>
            )}
            {leaf?.step && onAnnotateStep && (
              <HeaderIconButton
                id={`${id}-annotate-step`}
                icon="rate_review"
                label={TRAJ_LABEL_STEP}
                onClick={() => {
                  const step = leaf?.step;
                  if (!step) return;
                  const stepNum = step.id >= 1 ? step.id : step.i + 1;
                  onAnnotateStep({ stepId: stepNum, ...(leaf.call ? { actionId: leaf.call.id } : {}) });
                }}
                className="max-sm:size-11"
              />
            )}
            {row && onCopyStepLink && <HeaderIconButton id={`${id}-copy-link`} icon="content_copy" label={TRAJ_COPY_STEP_LINK} onClick={onCopyStepLink} className="max-sm:hidden" />}
            {showClose && <HeaderIconButton id={`${id}-close`} data-fk="dclose" icon="close" label={closeLabel} onClick={ui.closeDetail} className="max-sm:size-11" />}
          </span>
        )}
      </div>
      {hasStepMeta && (
        <div className={cn('flex items-center gap-2', flat ? 'px-4 pb-2 pt-1' : 'px-5 pb-1 pt-2')}>
          {stepName && (
            <span className="min-w-0 flex-1" style={CODE}>
              <TruncatedText text={stepName} className="body-small text-ui-on-surface" />
            </span>
          )}
          <span className={cn('flex shrink-0 items-center gap-2', !stepName && 'flex-wrap')}>
            {turnRow && (
              <button type="button" data-fk="jump-turn" aria-label={trajJumpToTurn(turnRow.id.slice(1))} title={trajJumpToTurn(turnRow.id.slice(1))} onClick={() => ui.select(turnRow.id, ui.layout === 'split' ? `row:${turnRow.id}` : 'dclose')} className={cn('body-small inline-flex h-7 shrink-0 items-center rounded-full px-2 text-ui-on-surface-variant hover:bg-ui-state-hover', !stepName && '-ml-2', ACC_ROW_FOCUS)}>
                {trajTurnChip(turnRow.id.slice(1))}
              </button>
            )}
            {stepDur && <span className="body-small shrink-0 tabular-nums text-ui-on-surface-variant">{stepDur}</span>}
            {leaf?.error && <span className="body-small inline-flex shrink-0 items-center gap-1.5 text-[color:var(--err-ink)]"><ErrorSquare />{failureWord(leaf)}</span>}
            {leaf?.warning && <span className="body-small inline-flex shrink-0 items-center gap-1.5"><WarningSquare />{leaf.problem?.code || TRAJ_WARNING_WORD}</span>}
          </span>
        </div>
      )}
      {!flat && replay && <div className="border-b border-ui-on-surface-low px-3 py-2">{replay}</div>}
      {leaf && (
        <div className={flat ? 'px-4 pb-1' : 'border-b border-ui-on-surface-low px-3'}>
          <SubTabs id={id} label={TRAJ_DETAIL_TABS} tabs={detailTabs} current={curDetailTab} onOpen={(next) => ui.setTab(next.key)} look={flat ? 'fill' : 'underline'} />
        </div>
      )}
      <div {...(leaf ? subTabPanelProps(id, detailTabs, curDetailTab) : {})} tabIndex={0} className={cn('min-h-0 flex-1 overflow-auto pt-4', flat ? 'px-4 pb-4' : 'px-5 pb-5', ACC_ROW_FOCUS)}>
        {stepBadges.length > 0 && (
          <div data-trace-badges className="mb-3 flex flex-wrap gap-1.5">
            {(() => {
              const keyOf = createKeyCounter();
              return stepBadges.map((b) => (
                <StatusBadge
                  key={keyOf(`${b.tone ?? ''}:${b.label}`)}
                  variant="label"
                  label={
                    <span className="inline-flex items-center gap-1.5">
                      <span aria-hidden className="size-2 shrink-0 rounded-extra-small" style={{ background: VIZ_TONE_INK[b.tone ?? 'neutral'] }} />
                      {b.label}
                    </span>
                  }
                />
              ));
            })()}
          </div>
        )}
        {body}
      </div>
    </section>
  );
};
