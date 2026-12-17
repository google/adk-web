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
 * The steps list (the steps card's body on a page, bare on the Playground's canvas): Waterfall steps as a treegrid
 * (roving focus; arrows move and open, Enter picks, Esc closes the detail). A row is a turn, an agent, a workflow node, a
 * lens's episode, or a step; Time shows elapsed duration and each row's timeline bar spans its offset and duration across
 * the run. Failure is the error square, the failure word and ink: only the square is red in light mode (N3).
 */
import React, { useCallback, useMemo, useRef } from 'react';
import { cn } from '../../../lib/utils.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { CODE_FONT_FAMILY } from '../../../ui/code/codeFont.ts';
import { ACC_ROW_FOCUS, ACC_ROW_SHAPE, ACC_TEXT_ACTION } from '../../../ui/shared/hoverInk.ts';
import { createKeyCounter } from '../../../ui/shared/listKey.ts';
import { FilterHead, type HeaderFilterSpec } from '../../../ui/shared/table/HeaderFilter.tsx';
import { isLeafKind, stepNo, type Row, type Trajectory } from './model.ts';
import { fmtDur, fmtTick } from './format.ts';
import { rowKindLabel } from './kinds.ts';
import { OVERVIEW } from './selection.ts';
import { stepExtra } from '../../../platform/traces/contract.ts';
import type { Marker } from './stepFacts.ts';
import { usePhone, useScrollSelected, type UseTrajectory } from './useTrajectory.ts';
import {
  TRAJ_APPROVED,
  TRAJ_ESTIMATED_TIME,
  TRAJ_GATE_DENIED_PIN,
  TRAJ_GATE_WAITING_PIN,
  TRAJ_MARKER_ESCALATE,
  TRAJ_WARNING_WORD,
  trajMarkerConfirm,
  trajMarkerLongRunning,
  trajMarkerState,
  trajMarkerTransfer,
  TRAJ_CLEAR_SEARCH,
  TRAJ_COL_NAME,
  TRAJ_COL_TIME,
  TRAJ_COL_TIMELINE,
  TRAJ_COMPACTED,
  TRAJ_EXIT_ONE,
  TRAJ_FAILED_WORD,
  TRAJ_LIVE,
  TRAJ_NO_TIME,
  TRAJ_PARALLEL,
  TRAJ_WATERFALL_ARIA,
  TRAJ_WHO_AGENT,
  TRAJ_WHO_SYSTEM,
  TRAJ_WHO_USER,
  TRAJ_SUBAGENT,
  trajGroupSteps,
  trajNoMatch,
  trajNodeRun,
  trajPassed,
  trajFailedCount,
  trajUntitledTurn,
} from '../../../copy.ts';
const CODE: React.CSSProperties = { fontFamily: CODE_FONT_FAMILY };

const KIND_ICON: Record<string, string> = { run: 'chat_bubble', turn: 'chat_bubble', agent: 'smart_toy', node: 'hub', model: 'auto_awesome', tool: 'build', user: 'chat_bubble', reply: 'smart_toy' };
const WHO: Record<string, string> = { user: TRAJ_WHO_USER, agent: TRAJ_WHO_AGENT, system: TRAJ_WHO_SYSTEM };

/** `exit 1` from a result that names an exit code, else `failed`. */
export const failureWord = (row: Row): string => {
  if (row.problem) return row.problem.code || TRAJ_FAILED_WORD;
  const m = /exit(?:ed)?(?: with)?(?: code| status)?[: ]\s*(\d+)/i.exec(row.call?.result ?? '');
  return m && m[1] === '1' ? TRAJ_EXIT_ONE : TRAJ_FAILED_WORD;
};

/** The error square: the mark that stays error red in both themes. */
export const ErrorSquare: React.FC = () => <i aria-hidden className="inline-block size-2 shrink-0 [border-radius:2px] bg-ui-error" />;

/** The warning mark: a square in the warning role, beside its word. */
export const WarningSquare: React.FC = () => <i aria-hidden className="inline-block size-2 shrink-0 [border-radius:2px] bg-ui-warning" />;

const FailureWord: React.FC<{ word: string }> = ({ word }) => (
  <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[color:var(--err-ink)]">
    <ErrorSquare />
    {word}
  </span>
);

const MARKER_ICON: Record<Marker['kind'], string> = { transfer: 'arrow_forward', state: 'tune', confirmation: 'help', longRunning: 'schedule', escalate: 'priority_high' };
const markerText = (m: Marker): string =>
  m.kind === 'transfer' ? trajMarkerTransfer(m.text) : m.kind === 'state' ? trajMarkerState(m.text) : m.kind === 'confirmation' ? trajMarkerConfirm(m.text) : m.kind === 'longRunning' ? trajMarkerLongRunning(m.text) : TRAJ_MARKER_ESCALATE;

/** A step's markers: transfer, state change, confirmation, long-running call, escalation, each a glyph with its sentence as the label. */
const MarkerChips: React.FC<{ markers: readonly Marker[] }> = ({ markers }) => {
  const keyOf = createKeyCounter();
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-ui-on-surface-variant">
      {markers.map((m) => (
        <span key={keyOf(`${m.kind}:${m.text}`)} data-marker={m.kind} title={markerText(m)} aria-label={markerText(m)} role="img" className="inline-flex size-5 items-center justify-center">
          <Icon size={16} aria-hidden>{MARKER_ICON[m.kind]}</Icon>
        </span>
      ))}
    </span>
  );
};

const Chevron: React.FC<{ open: boolean | null; onToggle: () => void }> = ({ open, onToggle }) => (
  <span
    aria-hidden
    onClick={
      open === null
        ? undefined
        : (e) => {
            e.stopPropagation();
            onToggle();
          }
    }
    className={cn('-my-1 -mr-1 inline-flex size-6 shrink-0 items-center justify-center text-ui-on-surface-variant hover:text-ui-on-surface', open === null && 'pointer-events-none')}
  >
    {open !== null && (
      <Icon size={16} className={cn('transition-transform duration-short3', open && 'rotate-90')}>
        chevron_right
      </Icon>
    )}
  </span>
);

interface RowViewProps {
  id: string;
  t: Trajectory;
  row: Row;
  /** Position among the visible siblings at the same level, and how many there are (`aria-posinset`, `aria-setsize`). */
  pos: number;
  size: number;
  open: boolean;
  selected: boolean;
  tabbable: boolean;
  search: boolean;
  phaseLabel: (key: string) => string;
  phaseHue: (key: string) => string;
  phone: boolean;
  /** The Playground's canvas: no card around the list, so the row's fill reaches 8px past its text in the row shape. */
  compact: boolean;
  wide?: boolean;
  singleTurn: boolean;
  onPick: (rowId: string) => void;
  onToggle: (rowId: string) => void;
}

/** Memoized on primitives and stable callbacks: moving the selection re-renders two rows, not the run. */
const RowView = React.memo(function RowView({ id, t, row, pos, size, open, selected, tabbable, search, phaseLabel, phaseHue, phone, compact, wide, singleTurn, onPick, onToggle }: RowViewProps) {
  // A test hook: counts the rows that render, so a guard can say a pick re-renders two, not the run.
  (globalThis as { __trajRowRender?: () => void }).__trajRowRender?.();
  const g = t.agg.get(row.id);
  const leaf = isLeafKind(row.kind);
  // The ATIF step id, once per step: a step's tool rows carry the model row's number, not another.
  const firstOfStep = !row.step || t.leafOfStep.get(row.step.i) === row;
  const indent = row.depth * 16;
  const failedGroup = row.kind === 'ep' && row.seg?.status === 'failed';
  const failed = row.error || failedGroup;
  let line1: React.ReactNode;
  let line2: React.ReactNode = null;
  const chev = <Chevron open={row.group ? open || search : null} onToggle={() => onToggle(row.id)} />;
  if (row.kind === 'turn') {
    const repeatedAsk =
      singleTurn &&
      Boolean(row.name) &&
      t.rows.some(
        (r) =>
          r.parent === row.id &&
          r.kind === 'user' &&
          Boolean(r.name) &&
          (r.name === row.name || row.name.startsWith(r.name.slice(0, 40))),
      );
    line1 = (
      <>
        {chev}
        <Icon size={16} aria-hidden className="shrink-0 text-ui-on-surface-variant">{KIND_ICON.turn}</Icon>
        <span className="min-w-0 truncate">{repeatedAsk || !row.name ? trajUntitledTurn(Number(row.id.slice(1))) : row.name}</span>
      </>
    );
  } else if (row.kind === 'ep') {
    line1 = (
      <>
        {chev}
        <span aria-hidden className="mr-0.5 mt-0.5 h-4 w-1 shrink-0 [border-radius:2px]" style={{ background: phaseHue(row.seg?.key ?? '') }} />
        <span className="inline-flex min-w-0 flex-wrap items-baseline gap-x-1.5 whitespace-normal">
          <span className="body-medium-emphasized">{phaseLabel(row.seg?.key ?? '')}</span>
          <span className="text-ui-on-surface-variant">{row.name}</span>
        </span>
        {!phone && <span className="shrink-0 whitespace-nowrap text-ui-on-surface-variant">{trajGroupSteps(g?.steps ?? 0)}</span>}
        {!phone && failedGroup && <FailureWord word={TRAJ_FAILED_WORD} />}
      </>
    );
    // On a phone the meta takes the second line, so the episode's name keeps the width.
    if (phone)
      line2 = (
        <span className="inline-flex items-center gap-2">
          {trajGroupSteps(g?.steps ?? 0)}
          {failedGroup && <FailureWord word={TRAJ_FAILED_WORD} />}
        </span>
      );
  } else if (row.kind === 'user' || row.kind === 'reply') {
    line1 = (
      <>
        {chev}
        <span className="min-w-[22px] shrink-0 text-right tabular-nums text-ui-on-surface-variant">{firstOfStep ? stepNo(row) : ''}</span>
        <Icon size={16} aria-hidden className="shrink-0 text-ui-on-surface-variant">{KIND_ICON[row.kind]}</Icon>
        <span className="shrink-0 text-ui-on-surface-variant">{WHO[row.who] ?? TRAJ_WHO_AGENT}</span>
        <span className="min-w-0 flex-1 truncate">{row.name}</span>
      </>
    );
  } else if (leaf) {
    const pins = row.step ? <StepPins step={row.step} /> : null;
    const child = row.call ? t.model.bundle?.children.get(row.call.id) : undefined;
    const hasTrailing = row.error || row.warning || row.markers.length > 0;
    const showDetail =
      Boolean(row.detail) &&
      !child &&
      !phone &&
      (!compact || wide) &&
      row.name.length < 18 &&
      (!hasTrailing || (row.detail.length <= 20 && row.name.length + row.detail.length <= 32));
    line1 = (
      <>
        {chev}
        <span className="min-w-[22px] shrink-0 text-right tabular-nums text-ui-on-surface-variant">{firstOfStep ? stepNo(row) : ''}</span>
        <Icon size={16} aria-hidden className="shrink-0 text-ui-on-surface-variant">{child ? KIND_ICON.agent : KIND_ICON[row.kind]}</Icon>
        <span className={cn('min-w-0 truncate', showDetail && 'shrink', row.error && 'text-[color:var(--err-ink)]')} style={row.name ? CODE : undefined}>{row.name || rowKindLabel(row)}</span>
        {child && <span data-subagent-tag="" className="shrink-0 rounded-small bg-ui-on-surface-low px-1.5 body-small text-ui-on-surface-variant">{TRAJ_SUBAGENT}</span>}
        {showDetail && <span className="min-w-0 flex-1 truncate text-ui-on-surface-variant" style={CODE}>{row.detail}</span>}
        {!showDetail && <span className="flex-1" />}
        {pins}
        {row.markers.length > 0 && <MarkerChips markers={row.markers} />}
        {row.warning && (
          <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap">
            <WarningSquare />
            {row.problem?.code || TRAJ_WARNING_WORD}
          </span>
        )}
        {row.error && <FailureWord word={failureWord(row)} />}
      </>
    );
    if (row.tests || row.line2)
      line2 = (
        <>
          {row.tests && (
            <span className="text-ui-on-surface-variant">
              {trajPassed(row.tests.passed)}
              {row.tests.failed > 0 && (
                <>
                  {', '}
                  <span className="text-[color:var(--err-ink)]">{trajFailedCount(row.tests.failed)}</span>
                </>
              )}
              {row.line2 && ', '}
            </span>
          )}
          {row.line2}
        </>
      );
  } else {
    const name = row.kind === 'agent' ? row.name : trajNodeRun(row.name, row.detail);
    line1 = (
      <>
        {chev}
        <Icon size={16} aria-hidden className="shrink-0 text-ui-on-surface-variant">{KIND_ICON[row.kind]}</Icon>
        <span className={cn('min-w-0 truncate', failed && 'text-[color:var(--err-ink)]')} style={CODE}>{name}</span>
        {row.parallel && <span className="shrink-0 rounded-small bg-ui-on-surface-low px-1.5">{TRAJ_PARALLEL}</span>}
        {g && g.errors > 0 && row.kind === 'node' && <ErrorSquare />}
      </>
    );
  }
  // An estimate (worked out from the steps around it) reads with a "~".
  const time = row.live ? TRAJ_LIVE : row.d === null ? TRAJ_NO_TIME : `${row.estimated ? '~' : ''}${fmtDur(row.d)}`;
  return (
    <div
      role="row"
      id={`${id}-row-${row.id}`}
      data-fk={`row:${row.id}`}
      data-row={row.id}
      data-kind={row.kind}
      tabIndex={tabbable ? 0 : -1}
      aria-level={row.depth + 1}
      aria-posinset={pos}
      aria-setsize={size}
      aria-expanded={row.group ? open || search : undefined}
      aria-selected={selected}
      onClick={() => onPick(row.id)}
      className={cn(
        'relative grid min-h-8 cursor-pointer items-center gap-x-2 [content-visibility:auto]',
        // In a card the fill spans the card; on the canvas it reaches 8px past the text, in the row shape.
        compact ? cn('px-2', ACC_ROW_SHAPE) : 'px-4',
        // A row with a second line is about 56 px: the estimate keeps the scrollbar and scroll-to-row jumps on target.
        line2 ? '[contain-intrinsic-size:auto_56px]' : '[contain-intrinsic-size:auto_32px]',
        'grid-cols-[var(--traj-cols)]',
        // The hover layers over the selected fill instead of replacing it.
        selected ? 'bg-ui-surface-dim hover:[background-image:linear-gradient(var(--sys-color-state-hover),var(--sys-color-state-hover))]' : 'hover:bg-ui-state-hover',
        // The rule between episodes stays on the text's edges when the row is rounded.
        row.kind === 'ep' && (compact ? 'before:absolute before:inset-x-2 before:top-0 before:h-px before:bg-ui-on-surface-low first:before:hidden' : 'border-t border-ui-on-surface-low first:border-t-0'),
        ACC_ROW_FOCUS,
      )}
    >
      <div role="gridcell" className="flex min-w-0 flex-col justify-center py-1.5" style={{ paddingLeft: indent }}>
        <div className={cn('body-medium flex min-h-5 min-w-0 items-center gap-1.5 whitespace-nowrap', row.kind === 'ep' && 'items-start')}>
          {/* A model row with no name already reads "Model call". */}
          {(row.name || !leaf) && <span className="sr-only">{rowKindLabel(row)}</span>}
          {line1}
        </div>
        {line2 && (
          <div className={cn('body-small truncate text-ui-on-surface-variant', row.kind === 'turn' || row.kind === 'ep' ? 'ml-11' : 'ml-[72px]')}>{line2}</div>
        )}
      </div>
      <div role="gridcell" className="relative flex items-center justify-end self-stretch tabular-nums text-ui-on-surface-variant">
        <span className="body-small" title={row.estimated && row.d !== null ? TRAJ_ESTIMATED_TIME : undefined}>{time}</span>
      </div>
      <div role="gridcell" className="relative min-h-8 self-stretch bg-[linear-gradient(90deg,var(--sys-color-on-surface-low)_1px,transparent_1px)] [background-size:25%_100%]">
        {t.timed && (
          <i
            aria-hidden
            className={cn(
              'absolute top-1/2 -mt-[7px] h-3.5 min-w-[3px] rounded-extra-small ring-1 ring-inset',
              failed ? 'ring-ui-error bg-ui-error' : 'ring-ui-on-surface-variant',
              !failed && (leaf ? 'bg-ui-on-surface-variant' : 'bg-ui-on-surface-low'),
              row.live && 'border-r-dashed',
              row.estimated && !failed && 'bg-[repeating-linear-gradient(135deg,transparent_0_3px,var(--sys-color-surface-bright)_3px_5px)]',
            )}
            data-estimated={row.estimated || undefined}
            style={{ left: `${(row.t / (t.total || 1)) * 100}%`, width: `${Math.max(((row.d ?? 0) / (t.total || 1)) * 100, 0.4)}%` }}
          />
        )}
      </div>
    </div>
  );
});

/** Compaction and approval marks on a step's first line. */
const StepPins: React.FC<{ step: NonNullable<Row['step']> }> = ({ step }) => {
  const gate = stepExtra(step).gate;
  if (!step.compaction && !gate) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-ui-on-surface-variant">
      {step.compaction && TRAJ_COMPACTED}
      {gate && (gate.status === 'approved' ? TRAJ_APPROVED : gate.status === 'denied' ? TRAJ_GATE_DENIED_PIN : TRAJ_GATE_WAITING_PIN)}
    </span>
  );
};

export interface TrajectoryTreeProps {
  id: string;
  t: Trajectory;
  ui: UseTrajectory;
  /** The Playground's canvas: narrower layout without full-page width. */
  compact?: boolean;
  /** Playground canvas >= 560px wide: gives the Name column extra room. */
  wide?: boolean;
  phaseLabel?: (key: string) => string;
  phaseHue?: (key: string) => string;
  /** The Name header's Turn filter, on a run of several turns. */
  turnFilter?: HeaderFilterSpec;
}

const IDENTITY = (key: string) => key;
const INK = () => 'var(--sys-color-on-surface-variant)';

export const TrajectoryTree: React.FC<TrajectoryTreeProps> = ({ id, t, ui, compact, wide, phaseLabel = IDENTITY, phaseHue = INK, turnFilter }) => {
  const body = useRef<HTMLDivElement>(null);
  const phone = usePhone();
  const { rows, matches } = ui.rows;
  const search = matches !== null;
  const selId = ui.state.tree.sel && ui.state.tree.sel !== OVERVIEW ? ui.state.tree.sel : null;
  useScrollSelected(body, selId, rows.length);
  const cols = phone
    ? 'minmax(84px,150px) 56px minmax(0,1fr)'
    : compact
      ? wide
        ? 'minmax(150px,230px) 60px minmax(0,1fr)'
        : 'minmax(108px,160px) 56px minmax(0,1fr)'
      : 'minmax(180px,290px) 64px minmax(0,1fr)';
  const focusId = rows.some((r) => r.id === ui.state.tree.focus) ? ui.state.tree.focus : (rows.find((r) => r.id === selId) ?? rows[0])?.id;
  // Sibling positions among the visible rows, for `aria-posinset` and `aria-setsize`.
  const sibs = useMemo(() => {
    const total = new Map<string | null, number>();
    for (const r of rows) total.set(r.parent, (total.get(r.parent) ?? 0) + 1);
    const seen = new Map<string | null, number>();
    return rows.map((r) => {
      const pos = (seen.get(r.parent) ?? 0) + 1;
      seen.set(r.parent, pos);
      return { pos, size: total.get(r.parent) ?? 1 };
    });
  }, [rows]);
  const singleTurn = useMemo(() => t.rows.filter((r) => r.parent === null && r.kind === 'turn').length === 1, [t.rows]);
  const { select, toggle, layout } = ui;
  const pick = useCallback((rowId: string) => select(rowId, layout === 'split' ? `row:${rowId}` : 'dclose'), [select, layout]);
  const ticks = (phone ? [0, 4] : [0, 1, 2, 3, 4]).map((i) => fmtTick((t.total * i) / 4, t.total));

  const move = (el: HTMLElement | null) => {
    if (!el) return;
    ui.setFocusRow(el.dataset.row as string);
    el.focus();
    el.scrollIntoView?.({ block: 'nearest' });
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[role="row"][data-row]');
    if (!el || e.target !== el) return;
    const list = [...(body.current?.querySelectorAll<HTMLElement>('[role="row"][data-row]') ?? [])];
    const i = list.indexOf(el);
    const row = t.byId.get(el.dataset.row as string);
    if (!row) return;
    const open = row.group ? el.getAttribute('aria-expanded') === 'true' : null;
    const go = (to: HTMLElement | undefined) => {
      e.preventDefault();
      move(to ?? null);
    };
    if (e.key === 'ArrowDown') go(list[Math.min(list.length - 1, i + 1)]);
    else if (e.key === 'ArrowUp') go(list[Math.max(0, i - 1)]);
    else if (e.key === 'Home') go(list[0]);
    else if (e.key === 'End') go(list[list.length - 1]);
    else if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (open === false) ui.expand(row.id);
      else if (open) move(list[i + 1]);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (open && !search) ui.collapse(row.id);
      else if (row.parent) move(list.find((r) => r.dataset.row === row.parent) ?? null);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      ui.select(row.id, ui.layout === 'split' ? `row:${row.id}` : 'dclose');
    }
  };

  return (
    <div role="treegrid" aria-label={TRAJ_WATERFALL_ARIA} aria-rowcount={rows.length} className="flex min-h-0 flex-1 flex-col" style={{ '--traj-cols': cols } as React.CSSProperties}>
      <div role="row" className="grid h-8 shrink-0 grid-cols-[var(--traj-cols)] items-center gap-x-2 px-4 body-small text-ui-on-surface-variant">
        <span role="columnheader" className="group/th">
          {turnFilter ? (
            <FilterHead id={`${id}-filter-turn`} filter={turnFilter}>
              {TRAJ_COL_NAME}
            </FilterHead>
          ) : (
            TRAJ_COL_NAME
          )}
        </span>
        <span role="columnheader" className="group/th text-right">{TRAJ_COL_TIME}</span>
        <div role="columnheader" aria-label={TRAJ_COL_TIMELINE} className="group/th flex justify-between gap-1.5 tabular-nums">
          {(() => {
            const keyOf = createKeyCounter();
            return ticks.map((tick) => (
              <span key={keyOf(tick)}>{tick}</span>
            ));
          })()}
        </div>
      </div>
      <div ref={body} role="rowgroup" className={cn('min-h-0 flex-1 overflow-auto', compact ? 'px-2 pb-4' : 'pb-2')} onKeyDown={onKeyDown}>
        {rows.length === 0 && (
          <div role="row">
            <div role="gridcell" className={cn('body-medium flex flex-wrap items-center gap-2 py-6 text-ui-on-surface-variant', compact ? 'px-2' : 'px-4')}>
              {trajNoMatch(ui.state.q)}
              <button type="button" data-fk="clear" onClick={() => ui.setQuery('')} className={ACC_TEXT_ACTION}>
                {TRAJ_CLEAR_SEARCH}
              </button>
            </div>
          </div>
        )}
        {rows.map((row, i) => (
          <RowView
            key={row.id}
            id={id}
            t={t}
            row={row}
            pos={sibs[i].pos}
            size={sibs[i].size}
            open={!ui.state.tree.collapsed.has(row.id)}
            selected={selId === row.id}
            tabbable={row.id === focusId}
            search={search}
            phaseLabel={phaseLabel}
            phaseHue={phaseHue}
            phone={phone}
            compact={!!compact}
            wide={wide}
            singleTurn={singleTurn}
            onPick={pick}
            onToggle={toggle}
          />
        ))}
      </div>
    </div>
  );
};
