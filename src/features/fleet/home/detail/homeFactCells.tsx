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
 * Ready cells of `HomeFactTable`, reusing ACC's existing table cell owners
 * (`FleetAgentCell`, `OwnerCell`, `VIZ_TONE_TEXT`, `STATUS_TONE_INK`, `ACC_CELL_TRUNCATE`, `relativeTime`).
 */
import React from 'react';
import { cn } from '../../../../lib/utils.ts';
import { Icon } from '../../../../styles/Icons.tsx';
import { Tooltip } from '../../../../ui/tooltip/Tooltip.tsx';
import {
  ACC_AGENT_STAT_NONE,
  accFleetChangePct,
  accChange,
  accO28xPts,
} from '../../../../copy.ts';
import { ACC_FOCUS_RING } from '../../../../ui/shared/hoverInk.ts';
import { VIZ_TONE_TEXT, vizTone } from '../../../../ui/shared/dataviz/viz.ts';
import { ACC_CELL_TRUNCATE } from '../../../../ui/shared/table/Table.tsx';
import { compactNumber, relativeTime } from '../../../../platform/core/format.ts';
import { formatEvalSummaryScore, type EvalScoreFormat } from '../../../../platform/evals/evalVerdict.ts';
import { formatPercent } from '../../../../platform/shared/evalFormat.ts';
import { formatUsd } from '../../manager/managerModel.ts';
import type { AgentGroup } from '../../../../platform/fleet/allAgentsModel.ts';
import { OwnerCell } from '../../tables/fleetTableParts.tsx';
import { FleetAgentCell } from '../../../../platform/navigation/RowPin.tsx';
import { STATUS_TONE_INK } from '../../tables/statusCauses.ts';

export const FactAgent: React.FC<{ id: string; name: string }> = ({ id, name }) => (
  <FleetAgentCell id={id} name={name} />
);

export const FactOwner: React.FC<{ group?: AgentGroup; owner?: string | null }> = ({ group, owner }) => {
  if (group) return <OwnerCell group={group} />;
  return owner ? (
    <span className={ACC_CELL_TRUNCATE}>{owner}</span>
  ) : (
    <span>{ACC_AGENT_STAT_NONE}</span>
  );
};

export const FactText: React.FC<{ text: string }> = ({ text }) => (
  <span className={ACC_CELL_TRUNCATE}>{text}</span>
);

/** Kept for callers outside the detail views (`IssuesGroup`); drawn in ink like `FactText`. */
export const FactMuted: React.FC<{ text: string }> = ({ text }) => (
  <span className={ACC_CELL_TRUNCATE}>{text}</span>
);

/** An identifier (model id, revision, account): Body M in ink like the agents table's names, never the code face (rule 3). */
export const FactCode: React.FC<{ text: string }> = ({ text }) => (
  <span className={ACC_CELL_TRUNCATE}>{text}</span>
);

export const FactCount: React.FC<{ value: number | null | undefined; compact?: boolean }> = ({
  value,
  compact = false,
}) => {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return <span>{ACC_AGENT_STAT_NONE}</span>;
  }
  return <span>{compact ? compactNumber(value) : value.toLocaleString('en-US')}</span>;
};

export const FactMoney: React.FC<{ value: number | null | undefined }> = ({ value }) => {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return <span>{ACC_AGENT_STAT_NONE}</span>;
  }
  return <span>{formatUsd(value)}</span>;
};

export const FactPercent: React.FC<{ value: number | null | undefined; scoreFormat?: EvalScoreFormat }> = ({
  value,
  scoreFormat,
}) => {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return <span>{ACC_AGENT_STAT_NONE}</span>;
  }
  return <span className="tabular-nums">{scoreFormat ? formatEvalSummaryScore(value, scoreFormat) : formatPercent(value)}</span>;
};

export interface FactChangeWords {
  direction: 'up' | 'down' | 'none';
  amount: string;
}

export const FactChange: React.FC<{
  value: number | null | undefined;
  unit?: 'pct' | 'pts';
  upIsGood: boolean;
  basis: string;
  words?: FactChangeWords;
}> = ({ value, unit = 'pct', upIsGood, basis, words }) => {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return <span>{ACC_AGENT_STAT_NONE}</span>;
  }
  const whole = unit === 'pct' ? Math.round(value * 100) : Math.round(value);
  const direction = words?.direction ?? (whole > 0 ? 'up' : whole < 0 ? 'down' : 'none');
  const amount =
    words?.amount ??
    (unit === 'pct' ? accFleetChangePct(String(Math.abs(whole))) : accO28xPts(String(Math.abs(whole))));
  const ink = direction === 'none' ? undefined : VIZ_TONE_TEXT[vizTone(direction, upIsGood)];
  return (
    <span className="inline-flex items-center gap-1">
      <span className="sr-only">{accChange(direction, amount, basis)}</span>
      <span aria-hidden className="flex size-4 shrink-0 items-center justify-center" data-trend={direction}>
        {direction !== 'none' && (
          <Icon size={16} className={ink}>
            {direction === 'up' ? 'arrow_upward' : 'arrow_downward'}
          </Icon>
        )}
      </span>
      <span aria-hidden className="tabular-nums">
        {direction === 'none' ? amount : `${direction === 'up' ? '+' : '−'}${amount}`}
      </span>
    </span>
  );
};

const factExactTime = (at: number | string): string => {
  const ms = typeof at === 'number' ? (at < 1e12 ? at * 1000 : at) : Date.parse(at);
  return Number.isNaN(ms)
    ? ''
    : new Date(ms).toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
};

export const FactTime: React.FC<{ at: number | string | null | undefined; now?: number }> = ({
  at,
  now,
}) => {
  const text = at === null || at === undefined || at === 0 ? '' : relativeTime(at, now);
  if (!text) return <span>{ACC_AGENT_STAT_NONE}</span>;
  return (
    <Tooltip content={factExactTime(at!)} placement="top">
      <span tabIndex={0} data-fact="time" className={cn('rounded-small', ACC_FOCUS_RING)}>
        {text}
      </span>
    </Tooltip>
  );
};

export type FactTone = 'error' | 'warning' | 'positive' | 'neutral';

/** The 16px status mark before the words, as `StatusCell` draws it; a neutral state has no mark. */
const TONE_GLYPH: Record<FactTone, { glyph: string; ink: string } | null> = {
  error: { glyph: 'error', ink: STATUS_TONE_INK.error },
  warning: { glyph: 'warning', ink: STATUS_TONE_INK.warning },
  positive: { glyph: 'check_circle', ink: STATUS_TONE_INK.healthy },
  neutral: null,
};

/** A state word: status color on the 16px glyph only, the words in ink. */
export const FactState: React.FC<{ word: string; tone: FactTone }> = ({ word, tone }) => {
  const mark = TONE_GLYPH[tone];
  return (
    <span data-fact="state" data-tone={tone} className="inline-flex min-w-0 max-w-full items-center gap-1.5 whitespace-nowrap">
      {mark && (
        <span data-fact-glyph="" aria-hidden="true" className="flex h-5 w-4 shrink-0 items-center justify-center">
          <Icon size={16} className={mark.ink}>
            {mark.glyph}
          </Icon>
        </span>
      )}
      <span className="min-w-0 truncate text-ui-on-surface">{word}</span>
    </span>
  );
};
