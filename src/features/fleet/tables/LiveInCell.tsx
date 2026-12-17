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
 * Catalog Revision cell over real Hub `AgentGroup` / `AgentRow[]`:
 * shows primary environment + short revision in Body M ink (`Prod 3f9c2ab +2`), a failed
 * deploy as a 16px error glyph before the ink words, or `Not deployed` when local-only, with a focus/hover `RevisionCard` breakdown.
 */
import React from 'react';
import type { AgentRow } from '../../../hub/types.ts';
import {
  ACC_AGENT_DEPLOY_FAILED,
  ACC_AGENT_DEPLOY_LIVE,
  ACC_AGENT_DEPLOY_STOPPED,
  ACC_AGENT_DEPLOY_UPDATING,
  ACC_AGENT_STAT_NONE,
  ACC_ENV_NOT_DEPLOYED,
  ACC_CATALOG_ROLLING,
  ACC_O24_ACT_DEPLOY_FAILED,
  ACC_OVERVIEW_ENV_PROD,
  ADK_DEPLOY_STATE_UNKNOWN,
  accCatalogDeployedTo,
  accCatalogEnvLine,
  accO28xMore,
} from '../../../copy.ts';
import { cn } from '../../../lib/utils.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { compareEnvServing, envKeyOf, envLabelOf, envTierRoleOf } from '../../../ui/shared/environment.ts';
import { ACC_FOCUS_RING } from '../../../ui/shared/hoverInk.ts';
import { createKeyCounter } from '../../../ui/shared/listKey.ts';
import { HoverBody, HoverHeader } from '../../../ui/shared/calm/hoverCard.tsx';
import { relativeTime } from '../../../platform/core/format.ts';
import { catalogRevisionStateOf } from '../../../platform/fleet/rowState.ts';
import { isDeployedRow, type AgentGroup } from '../../../platform/fleet/allAgentsModel.ts';
import { TruncatedText } from '../../../sdk/patterns/truncated-text/TruncatedText.tsx';
import { useFleetHover } from './FleetHoverCard.tsx';
import { STATUS_TONE_INK } from './statusCauses.ts';

if (typeof document !== 'undefined') {
  void document.fonts?.load('13px "Google Sans Code"', '0123456789abcdef').catch(() => undefined);
}

type CatalogTrouble = 'failed' | 'updating';

interface CatalogRevision {
  envKey: string;
  envShort: string;
  envLabel: string;
  version: string;
  state: 'live' | 'updating' | 'failed' | 'stopped' | 'unknown';
  project: string;
  region: string;
  deployedAt: number;
}

export interface CatalogLive {
  revision: CatalogRevision | null;
  revisions: CatalogRevision[];
  more: number;
  trouble: CatalogTrouble | null;
  attempt: CatalogTrouble | null;
}

const STATE_WORD: Readonly<Record<CatalogRevision['state'], string>> = {
  live: ACC_AGENT_DEPLOY_LIVE,
  updating: ACC_AGENT_DEPLOY_UPDATING,
  failed: ACC_AGENT_DEPLOY_FAILED,
  stopped: ACC_AGENT_DEPLOY_STOPPED,
  unknown: ADK_DEPLOY_STATE_UNKNOWN,
};

/** The status mark before a troubled revision; status color sits on the glyph only, the words stay in ink. */
const TROUBLE_GLYPH: Record<CatalogTrouble, { glyph: string; ink: string } | null> = {
  failed: { glyph: 'error', ink: STATUS_TONE_INK.error },
  updating: null,
};

function rowStateOf(r: AgentRow): CatalogRevision['state'] {
  return catalogRevisionStateOf(r);
}

function whereParts(r: AgentRow): { project: string; region: string } {
  const parts = r.where
    .split('/')
    .map((p) => p.trim())
    .filter(Boolean);
  return {
    project: r.project ?? parts[0] ?? '',
    region: parts[1] ?? '',
  };
}

function rowTimestampMs(r: AgentRow): number {
  const ext = r as AgentRow & { updated_at?: unknown; deployed_at?: unknown; update_time?: unknown };
  const raw = ext.deployed_at ?? ext.updated_at ?? ext.update_time;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw < 1e12 ? raw * 1000 : raw;
  if (typeof raw === 'string') {
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? ms : 0;
  }
  return 0;
}

export function catalogLiveOf(group: AgentGroup): CatalogLive {
  const deployed = group.rows.filter(isDeployedRow);
  const sortedDeployed = [...deployed].sort(compareEnvServing);
  const revisions: CatalogRevision[] = sortedDeployed.map((r) => {
    const key = envKeyOf(r.env ?? 'prod');
    const label = r.env ? envLabelOf(r.env) : ACC_OVERVIEW_ENV_PROD;
    const { project, region } = whereParts(r);
    const rawRef = r.ref?.trim() ?? '';
    return {
      envKey: key,
      envShort: label,
      envLabel: label,
      version: rawRef ? rawRef.slice(0, 7) : ACC_AGENT_STAT_NONE,
      state: rowStateOf(r),
      project,
      region,
      deployedAt: rowTimestampMs(r),
    };
  });

  const prodIdx = sortedDeployed.findIndex((r) => envTierRoleOf(r) === 'prod');
  const primary =
    (prodIdx >= 0 ? revisions[prodIdx] : undefined) ??
    revisions.find((r) => r.state === 'live' || r.state === 'updating') ??
    revisions[0] ??
    null;

  const hasFailed = revisions.some((r) => r.state === 'failed');
  const hasUpdating = revisions.some((r) => r.state === 'updating');
  const trouble: CatalogTrouble | null =
    primary?.state === 'failed' || hasFailed ? 'failed' : primary?.state === 'updating' || hasUpdating ? 'updating' : null;
  const attempt: CatalogTrouble | null =
    primary && hasFailed && primary.state !== 'failed'
      ? 'failed'
      : primary && hasUpdating && primary.state !== 'updating'
        ? 'updating'
        : null;

  return {
    revision: primary,
    revisions,
    more: primary ? Math.max(0, revisions.length - 1) : 0,
    trouble,
    attempt,
  };
}

const catalogEnvLine = (r: CatalogRevision, now = Date.now()) =>
  accCatalogEnvLine(
    r.envLabel,
    r.version,
    STATE_WORD[r.state],
    r.project,
    r.region,
    r.deployedAt > 0 ? relativeTime(r.deployedAt, now) : ACC_AGENT_STAT_NONE,
  );

function catalogCardLines(live: CatalogLive, now = Date.now()): string[] {
  const attempt =
    live.attempt === 'failed'
      ? ACC_O24_ACT_DEPLOY_FAILED
      : live.attempt === 'updating'
        ? ACC_CATALOG_ROLLING
        : null;
  return [...live.revisions.map((r) => catalogEnvLine(r, now)), ...(attempt ? [attempt] : [])];
}

const RevisionCard: React.FC<{ live: CatalogLive }> = ({ live }) => {
  const keyOf = createKeyCounter();
  return (
    <div className="flex w-max flex-col" data-hovercard="revision">
      <HoverHeader title={accCatalogDeployedTo(live.revisions.length)} titleProps={{ 'data-hovercard-title': '' }} />
      <HoverBody as="ul" data-revision-lines="">
        {catalogCardLines(live).map((line, i) => {
          const rev = live.revisions[i];
          const base = rev ? `${rev.envKey}:${rev.project}:${rev.region}` : 'attempt';
          return (
            <li key={keyOf(base)} className="whitespace-nowrap" data-revision-line={rev?.envKey ?? 'attempt'}>
              {line}
            </li>
          );
        })}
      </HoverBody>
    </div>
  );
};

export const LiveInCell: React.FC<{ group: AgentGroup }> = ({ group }) => {
  const hover = useFleetHover();
  const live = catalogLiveOf(group);
  if (!live.revision) {
    return (
      <span className="min-w-0 text-ui-on-surface" data-live-in="none">
        <TruncatedText text={ACC_ENV_NOT_DEPLOYED} focusable={false} />
      </span>
    );
  }
  const { revision, more, trouble } = live;
  const key = `revision-${group.agent}`;
  const card = () => <RevisionCard live={live} />;
  const lines = catalogCardLines(live);
  const mark = trouble ? TROUBLE_GLYPH[trouble] : null;
  return (
    <span
      tabIndex={hover ? 0 : undefined}
      data-live-in={revision.envKey}
      data-trouble={trouble ?? undefined}
      data-fleet-hover={hover ? key : undefined}
      className={cn('inline-flex min-w-0 max-w-full items-center whitespace-nowrap rounded-extra-small', ACC_FOCUS_RING)}
      onPointerEnter={(e) => {
        if (hover && e.pointerType !== 'touch') {
          hover.open({ key, anchor: e.currentTarget, interactive: false, card, fromPointer: true });
        }
      }}
      onPointerLeave={(e) => {
        if (hover && e.pointerType !== 'touch') hover.scheduleClose(key);
      }}
      onFocus={(e) => {
        if (hover && e.target === e.currentTarget && e.currentTarget.matches(':focus-visible')) {
          hover.open({ key, anchor: e.currentTarget, interactive: false, card });
        }
      }}
      onBlur={(e) => {
        if (hover && e.target === e.currentTarget) hover.scheduleClose(key);
      }}
    >
      <span aria-hidden className="inline-flex min-w-0 items-center gap-1.5 text-ui-on-surface">
        {mark && (
          <span data-live-glyph="" data-tone={trouble ?? undefined} className="flex h-5 w-4 shrink-0 items-center justify-center">
            <Icon size={16} className={mark.ink}>
              {mark.glyph}
            </Icon>
          </span>
        )}
        {hover ? (
          <span className="min-w-0 truncate">
            {revision.envShort}{' '}
            <span data-live-revision="" data-live-mark={trouble ?? undefined}>
              {revision.version}
            </span>
          </span>
        ) : (
          <TruncatedText text={`${revision.envShort} ${revision.version}`} focusable={false} />
        )}
        {more > 0 && (
          <span className="ml-0.5 shrink-0" data-live-more="">
            {accO28xMore(more)}
          </span>
        )}
      </span>
      <span className="sr-only">{[accCatalogDeployedTo(live.revisions.length), ...lines].join('. ')}</span>
    </span>
  );
};
