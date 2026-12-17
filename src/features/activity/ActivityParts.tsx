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

// The feed's rows: a "Now" card for a running command, a list row for the rest. Every field renders as text.
import React, { useEffect, useState } from 'react';
import { cn } from '../../lib/utils.ts';
import { Icon } from '../../styles/Icons.tsx';
import {
  ACTIVITY_BUILT_IN,
  ACTIVITY_EARLIER,
  ACTIVITY_EMPTY_AFTER,
  ACTIVITY_EMPTY_BEFORE,
  ACTIVITY_EMPTY_CODE,
  ACTIVITY_EMPTY_TITLE,
  ACTIVITY_OFF_AFTER,
  ACTIVITY_OFF_BEFORE,
  ACTIVITY_OFF_CODE,
  ACTIVITY_NO_AGENT,
  ACTIVITY_NO_AGENT_HINT,
  ACTIVITY_NOW,
  ACTIVITY_RUNNING,
  ACTIVITY_UNSUPPORTED_AFTER,
  ACTIVITY_UNSUPPORTED_BEFORE,
  ACTIVITY_UNSUPPORTED_CODE,
} from '../../copy.ts';
import type { ActivityRow } from '../../hub/activityFeed.ts';
import { useActivityFeed } from '../../hub/activityStore.ts';
import { CODE_FONT_FAMILY } from '../../ui/code/codeFont.ts';
import { StatusShape } from '../../ui/shared/StatusShape.tsx';
import { ACC_CARD_DIVIDER_ABOVE } from '../../ui/shared/card.ts';
import { callerName, formatDuration, formatStart, rowDurationMs, rowLink, rowResult } from './activityFormat.ts';
import { ActivityOpenLink } from './ActivityLink.tsx';
import { useAutoStartOff } from './useAutoStartOff.ts';

/** The current time, ticking each second while `active`. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

const callerIcon = (c: string) => (c === 'person' ? 'person' : c === 'acc' ? 'hub' : 'smart_toy');

const CallerChip: React.FC<{ caller: string }> = ({ caller }) => (
  <span className="inline-flex min-w-0 items-center gap-1.5 body-small text-ui-on-surface">
    <span aria-hidden className="flex shrink-0 items-center text-ui-on-surface-variant">
      <Icon size={16}>{callerIcon(caller)}</Icon>
    </span>
    <span className="truncate">{callerName(caller)}</span>
  </span>
);

const StatusMark: React.FC<{ status: ActivityRow['status'] }> = ({ status }) =>
  status === 'running' ? (
    <span aria-hidden className="inline-block size-2.5 shrink-0 animate-pulse rounded-full bg-ui-accent motion-reduce:animate-none" />
  ) : status === 'passed' ? (
    <StatusShape tone="ok" />
  ) : status === 'failed' ? (
    <StatusShape tone="error" />
  ) : (
    <span aria-hidden className="inline-block size-2.5 shrink-0 rounded-full ring-1 ring-inset ring-ui-on-surface-variant" />
  );

const ResultLabel: React.FC<{ row: ActivityRow }> = ({ row }) => {
  const { label, detail } = rowResult(row);
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 body-small text-ui-on-surface">
      <StatusMark status={row.status} />
      <span className="shrink-0">{label}</span>
      {detail && (
        <span className="truncate text-ui-on-surface-variant" style={{ fontFamily: CODE_FONT_FAMILY }} title={detail}>
          {detail}
        </span>
      )}
    </span>
  );
};

/** `repo` is shown as its folder name; the full path is the tooltip. */
const folderOf = (repo: string) => repo.split(/[\\/]/).filter(Boolean).pop() ?? repo;

const WhereText: React.FC<{ row: ActivityRow; showRepo?: boolean }> = ({ row, showRepo = true }) => {
  const folder = showRepo && row.repo ? folderOf(row.repo) : null;
  // Avoid repeating the agent name when the repo folder shares it.
  const distinctFolder = folder && folder !== row.agent ? folder : null;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 body-small text-ui-on-surface-variant">
      {row.agent ? (
        <span className="truncate text-ui-on-surface" style={{ fontFamily: CODE_FONT_FAMILY }} title={row.repo ?? undefined}>{row.agent}</span>
      ) : (
        <span title={ACTIVITY_NO_AGENT_HINT}>{ACTIVITY_NO_AGENT}</span>
      )}
      {distinctFolder && <span className="truncate" title={row.repo ?? undefined}>{distinctFolder}</span>}
      <span className="shrink-0">{row.extension ?? ACTIVITY_BUILT_IN}</span>
    </span>
  );
};

const ActivityNowCard: React.FC<{ row: ActivityRow; now: number; frozenAt?: number }> = ({ row, now, frozenAt }) => {
  const link = rowLink(row);
  return (
    <li data-activity-row={row.id} data-activity-now="" className="list-none rounded-large bg-ui-surface-bright p-4">
      <div className="flex items-center gap-2">
        <StatusMark status="running" />
        <span className="sr-only">{ACTIVITY_RUNNING}</span>
        <CallerChip caller={row.caller} />
        <span className="ml-auto body-large tabular-nums text-ui-on-surface">{formatDuration(rowDurationMs(row, now, frozenAt))}</span>
      </div>
      <p className="mt-2 truncate body-large text-ui-on-surface" style={{ fontFamily: CODE_FONT_FAMILY }} title={row.command}>{row.command}</p>
      <div className="flex items-center gap-2">
        <WhereText row={row} />
        {link && <ActivityOpenLink {...link} />}
      </div>
    </li>
  );
};

const ActivityListRow: React.FC<{ row: ActivityRow; now: number; frozenAt?: number; first?: boolean }> = ({ row, now, frozenAt, first }) => {
  const link = rowLink(row);
  return (
    <li data-activity-row={row.id} className={cn('list-none py-2', !first && ACC_CARD_DIVIDER_ABOVE)}>
      <div className="flex items-center gap-2">
        <CallerChip caller={row.caller} />
        <span className="min-w-0 flex-1 truncate body-small text-ui-on-surface" style={{ fontFamily: CODE_FONT_FAMILY }} title={row.command}>{row.command}</span>
        <span className="shrink-0 body-small tabular-nums text-ui-on-surface-variant">{formatDuration(rowDurationMs(row, now, frozenAt))}</span>
      </div>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
        <ResultLabel row={row} />
        <WhereText row={row} />
        <span className="body-small text-ui-on-surface-variant">{formatStart(row.startedAt, now)}</span>
        {link && <ActivityOpenLink {...link} />}
      </div>
    </li>
  );
};

export const ActivityEmpty: React.FC = () => {
  const off = useAutoStartOff();
  return (
    <p role="status" className="px-6 py-10 text-center body-medium text-ui-on-surface-variant">
      {off ? (
        <>
          {ACTIVITY_OFF_BEFORE}
          <code style={{ fontFamily: CODE_FONT_FAMILY }}>{ACTIVITY_OFF_CODE}</code>
          {ACTIVITY_OFF_AFTER}
        </>
      ) : (
        <>
          <span className="text-ui-on-surface">{ACTIVITY_EMPTY_TITLE}</span> {ACTIVITY_EMPTY_BEFORE}
          <code style={{ fontFamily: CODE_FONT_FAMILY }}>{ACTIVITY_EMPTY_CODE}</code>
          {ACTIVITY_EMPTY_AFTER}
        </>
      )}
    </p>
  );
};

/** A local hub older than the feed: the stream answered 404. */
export const ActivityUnsupported: React.FC = () => (
  <p role="status" className="px-6 py-10 text-center body-medium text-ui-on-surface-variant">
    {ACTIVITY_UNSUPPORTED_BEFORE}
    <code style={{ fontFamily: CODE_FONT_FAMILY }}>{ACTIVITY_UNSUPPORTED_CODE}</code>
    {ACTIVITY_UNSUPPORTED_AFTER}
  </p>
);

/** Running commands as "Now" cards (no progress bar), then the rest as a list. Empty rows show the one empty state. */
export const ActivityList: React.FC<{ rows: readonly ActivityRow[]; id: string }> = ({ rows, id }) => {
  const running = rows.filter((r) => r.status === 'running');
  const done = rows.filter((r) => r.status !== 'running');
  const { frozen } = useActivityFeed();
  const now = useNow(running.length > 0);
  if (rows.length === 0) return <ActivityEmpty />;
  return (
    <div id={id} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
      {running.length > 0 && (
        <section aria-label={ACTIVITY_NOW} className="flex flex-col gap-2">
          <h3 className="body-small-emphasized text-ui-on-surface-variant">{ACTIVITY_NOW}</h3>
          <ul className="m-0 flex flex-col gap-2 p-0">{running.map((r) => <ActivityNowCard key={r.id} row={r} now={now} frozenAt={frozen.get(r.id)} />)}</ul>
        </section>
      )}
      {done.length > 0 && (
        <section aria-label={ACTIVITY_EARLIER} className="flex flex-col gap-1">
          {running.length > 0 && <h3 className="body-small-emphasized text-ui-on-surface-variant">{ACTIVITY_EARLIER}</h3>}
          <ul className="m-0 p-0">{done.map((r, i) => <ActivityListRow key={r.id} row={r} now={now} frozenAt={frozen.get(r.id)} first={i === 0} />)}</ul>
        </section>
      )}
    </div>
  );
};
