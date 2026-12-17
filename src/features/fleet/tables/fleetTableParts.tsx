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
 * Shared Hub-backed cell components and filter/fact helpers for Fleet and Home tables.
 */
import React from 'react';
import type { AgentRow } from '../../../hub/types.ts';
import { VIZ_TONE_INK, vizTone, type VizDirection } from '../../../ui/shared/dataviz/viz.ts';
import { envKeyOf } from '../../../platform/fleet/agentDeploymentsModel.ts';
import { OVERVIEW_STAGE_ORDER } from '../../../platform/fleet/agentOverviewModel.ts';
import { scopeProjectOf } from '../../../platform/navigation/scopeGroups.ts';
import { rowDetail } from '../../../platform/metrics/fleetKpis.ts';
import { ownerEmailOf } from '../manager/managerModel.ts';
import { runtimeLabelOfGroup } from './CatalogCells.tsx';
import {
  detailOf,
  statusListOf,
  type AgentFilters,
  type AgentGroup,
  type AgentStatus,
} from '../../../platform/fleet/allAgentsModel.ts';
import { statusKeyOf, statusMatches, statusRankOf, statusWordOf } from './statusCauses.ts';
import type { ContactOwnerTarget } from '../drill/FleetDrill.tsx';
import { Hoverable, HoverTrigger, MetricCard, OwnerCard, type MetricCardChange } from './FleetHoverCard.tsx';
import { TrendMark, type TableTrendMark } from './fleetTableMarks.tsx';
import { ACC_HV2_RUNTIME_LOCAL, ACC_O28X_FLEET_MEDIAN, ACC_O28X_LAST_WEEK, ACC_O28X_THIS_MONTH, ACC_SCALE_DETAIL_MODEL, ACC_SCALE_DETAIL_TEAM, ACC_SCALE_OWNER_YOU, ACC_STAT_NO_CHANGE, ACC_STAT_VS_PRIOR_WEEK, accFleetChangePct, accO28pMailSubject, accO28pOwnerCard, accO28tProduct, accO28xCardFact, accO28xCardPeriod, accO28xTrendSr, ADK_DATA_UNMEASURED } from '../../../copy.ts';

export interface OwnerSummary {
  display: string;
  name: string;
  email: string | null;
  team?: string;
  isSelf: boolean;
}

function ownerDisplayName(raw: string): string {
  const email = ownerEmailOf(raw);
  if (!email) return raw;
  const local = email.split('@')[0] ?? email;
  const beforeBracket = raw.replace(/<[^>]*>/g, '').trim();
  if (beforeBracket && beforeBracket !== email && !beforeBracket.includes('@')) return beforeBracket;
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function teamDisplayOf(group: AgentGroup): string | undefined {
  for (const r of group.rows) {
    const raw = rowDetail(r, [ACC_SCALE_DETAIL_TEAM]);
    if (!raw) continue;
    const parts = raw.split('/').map((p) => p.trim()).filter(Boolean);
    return parts.length >= 2 ? accO28tProduct(parts[0], parts.slice(1).join(' / ')) : raw;
  }
  return undefined;
}

/** Extracts owner name, email, and team cleanly from a Hub `AgentGroup`. */
export function ownerSummaryOf(group: AgentGroup): OwnerSummary | null {
  const raw = group.owner?.trim();
  if (!raw) return null;
  const email = ownerEmailOf(raw);
  const isSelf = raw === ACC_SCALE_OWNER_YOU;
  const name = isSelf ? ACC_SCALE_OWNER_YOU : ownerDisplayName(raw);
  return {
    display: name,
    name,
    email,
    team: teamDisplayOf(group),
    isSelf,
  };
}

/** Unique contactable owners across a slice of Hub `AgentGroup` rows. */
export function contactOwnersOf(groups: readonly AgentGroup[]): ContactOwnerTarget[] {
  const out: ContactOwnerTarget[] = [];
  const seen = new Set<string>();
  for (const g of groups) {
    const owner = ownerSummaryOf(g);
    if (!owner?.email || owner.isSelf) continue;
    const key = owner.email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name: owner.name, email: owner.email });
  }
  return out;
}

/** Reads an optional model name detail across an agent's Hub rows. */
export function modelOf(rows: readonly AgentRow[]): string | undefined {
  return detailOf(rows, ACC_SCALE_DETAIL_MODEL) ?? undefined;
}

export function latencyTextOf(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return ADK_DATA_UNMEASURED;
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`;
}

export interface AgentFacetFilters extends AgentFilters {
  /** The furthest deployment tier (`?stage=Prod`): Manager Home's inventory bars narrow to it; no header shows it. */
  stage: readonly string[];
  /** The lifecycle stage the Lifecycle header filters (`?lifecycle=Evaluate`), as the Overview's ring names it. */
  lifecycle: readonly string[];
  owner: readonly string[];
  model: readonly string[];
  project: readonly string[];
  /** The regions the agent's rows run in (`?region=us-central1`): Home reads every region, the table narrows. */
  region: readonly string[];
}

/**
 * The region a row runs in: its `region` field, else the region half of `project / region` in `where`, else the
 * location of a resource name in `where` (`projects/p/locations/us-east1/services/s`); null for a row with none of
 * these (a local repo with no manifest region, an extension's fleet).
 */
export function regionOfRow(row: Pick<AgentRow, 'region' | 'where' | 'target'>): string | null {
  if (row.region) return row.region;
  if (row.target === 'local') return null;
  const parts = row.where.split(' / ').map((s) => s.trim());
  if (parts.length === 2 && /^[a-z]+(-[a-z0-9]+)*$/.test(parts[1])) return parts[1];
  return /^projects\/[^/]+\/locations\/([a-z]+(?:-[a-z0-9]+)*)\//.exec(row.where)?.[1] ?? null;
}

/** Every region an agent's rows run in, A to Z. */
const regionsOfGroup = (g: Pick<AgentGroup, 'rows'>): string[] =>
  [...new Set(g.rows.map(regionOfRow).filter((r): r is string => !!r))].sort();

export const NO_AGENT_FACET_FILTERS: AgentFacetFilters = {
  find: '',
  status: [],
  runtime: [],
  env: [],
  stage: [],
  lifecycle: [],
  owner: [],
  model: [],
  project: [],
  region: [],
};

export const hasAgentFacetFilters = (f: AgentFacetFilters): boolean =>
  !!f.find.trim() ||
  f.status.length > 0 ||
  f.runtime.length > 0 ||
  f.env.length > 0 ||
  f.stage.length > 0 ||
  f.lifecycle.length > 0 ||
  f.owner.length > 0 ||
  f.model.length > 0 ||
  f.project.length > 0 ||
  f.region.length > 0;

const listOf = (raw: string | null): string[] =>
  raw ? raw.split(',').map((s) => s.trim()).filter(Boolean) : [];

export function facetAgentFiltersOf(params: URLSearchParams): AgentFacetFilters {
  return {
    find: params.get('find') ?? '',
    status: statusListOf(listOf(params.get('status'))),
    runtime: listOf(params.get('runtime')),
    env: listOf(params.get('env')).map((e) => envKeyOf(e)),
    stage: listOf(params.get('stage')),
    lifecycle: listOf(params.get('lifecycle')),
    owner: listOf(params.get('owner')),
    model: listOf(params.get('model')),
    project: listOf(params.get('project')),
    region: listOf(params.get('region')),
  };
}

export function withFacetAgentFilters(params: URLSearchParams, patch: Partial<AgentFacetFilters>): URLSearchParams {
  const next = new URLSearchParams(params);
  const put = (k: string, v: string) => (v ? next.set(k, v) : next.delete(k));
  if (patch.find !== undefined) put('find', patch.find);
  if (patch.status !== undefined) put('status', patch.status.join(','));
  if (patch.runtime !== undefined) put('runtime', patch.runtime.join(','));
  if (patch.env !== undefined) put('env', patch.env.join(','));
  if (patch.stage !== undefined) put('stage', patch.stage.join(','));
  if (patch.lifecycle !== undefined) put('lifecycle', patch.lifecycle.join(','));
  if (patch.owner !== undefined) put('owner', patch.owner.join(','));
  if (patch.model !== undefined) put('model', patch.model.join(','));
  if (patch.project !== undefined) put('project', patch.project.join(','));
  if (patch.region !== undefined) put('region', patch.region.join(','));
  return next;
}

/**
 * The table's own filters where a view owns the address's `?env=` (inside a view, the view's environment already narrows
 * the rows): `env` is the view's, never one of the table's filters, so it neither counts as a
 * filter (no "matching" foot, no second filter state) nor leaves with the table's Clear.
 */
export const withoutViewEnv = (f: AgentFacetFilters): AgentFacetFilters => (f.env.length > 0 ? { ...f, env: [] } : f);

/** The table's Clear: every table filter off; `?env=` stays where a view owns it (`withoutViewEnv`). */
export function clearAgentFacetFilters(viewOwnsEnv: boolean): Partial<AgentFacetFilters> {
  if (!viewOwnsEnv) return NO_AGENT_FACET_FILTERS;
  const { env: _viewEnv, ...tableFilters } = NO_AGENT_FACET_FILTERS;
  return tableFilters;
}

export function filterAgentFacetGroups(groups: readonly AgentGroup[], f: AgentFacetFilters): AgentGroup[] {
  const q = f.find.trim().toLowerCase();
  if (!hasAgentFacetFilters(f)) return [...groups];
  return groups.filter((g) => {
    if (f.status.length && !statusMatches(g, f.status)) return false;
    if (f.stage.length && !f.stage.includes(g.stage)) return false;
    if (f.lifecycle.length && !(g.lifecycle && f.lifecycle.includes(g.lifecycle.current))) return false;
    if (f.runtime.length && !g.runtimes.some((r) => f.runtime.includes(r)) && !f.runtime.includes(runtimeLabelOfGroup(g))) {
      return false;
    }
    if (f.env.length && !g.envs.some((e) => f.env.includes(envKeyOf(e)) || f.env.includes(e))) return false;
    if (f.owner.length) {
      const owner = ownerSummaryOf(g)?.display ?? '';
      if (!owner || !f.owner.includes(owner)) return false;
    }
    if (f.model.length) {
      const model = modelOf(g.rows) ?? '';
      if (!model || !f.model.includes(model)) return false;
    }
    if (f.region.length && !regionsOfGroup(g).some((r) => f.region.includes(r))) return false;
    if (f.project.length) {
      const projects = g.rows.map((r) => scopeProjectOf(r)).filter((p): p is string => Boolean(p));
      if (!projects.some((p) => f.project.includes(p))) return false;
    }
    if (!q) return true;
    const owner = ownerSummaryOf(g)?.display.toLowerCase() ?? '';
    const model = modelOf(g.rows)?.toLowerCase() ?? '';
    return (
      g.agent.toLowerCase().includes(q) ||
      (g.displayName?.toLowerCase().includes(q) ?? false) ||
      (g.reason?.toLowerCase().includes(q) ?? false) ||
      (g.owner?.toLowerCase().includes(q) ?? false) ||
      owner.includes(q) ||
      (g.team?.toLowerCase().includes(q) ?? false) ||
      (model.length > 0 && model.includes(q)) ||
      g.rows.some((r) => scopeProjectOf(r)?.toLowerCase().includes(q) ?? false) ||
      g.runtimes.some((r) => r.toLowerCase().includes(q)) ||
      statusWordOf(g).toLowerCase().includes(q) ||
      (g.lifecycle?.current.toLowerCase().includes(q) ?? false)
    );
  });
}

/**
 * A header filter's options and counts, from the rows the other filters leave. Status lists the words its cells show:
 * one option per word, worst first, its count the rows showing it, `labels` its words.
 */
export function facetCountsFor<K extends 'status' | 'lifecycle' | 'runtime' | 'owner' | 'model' | 'region'>(
  groups: readonly AgentGroup[],
  filters: AgentFacetFilters,
  facet: K,
): { options: string[]; counts: Map<string, number>; labels?: Map<string, string> } {
  const pool = filterAgentFacetGroups(groups, { ...filters, [facet]: [] });
  const counts = new Map<string, number>();
  if (facet === 'status') {
    const labels = new Map<string, string>();
    const rank = new Map<string, number>();
    for (const g of [...pool, ...groups]) {
      const key = statusKeyOf(g);
      if (labels.has(key)) continue;
      labels.set(key, statusWordOf(g));
      rank.set(key, statusRankOf(g));
    }
    for (const g of pool) counts.set(statusKeyOf(g), (counts.get(statusKeyOf(g)) ?? 0) + 1);
    const present = new Set([...counts.keys(), ...filters.status.filter((s) => labels.has(s))]);
    const options = [...present].sort(
      (a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0) || (labels.get(a) ?? a).localeCompare(labels.get(b) ?? b),
    );
    return { options, counts, labels };
  }
  for (const g of pool) {
    if (facet === 'region') {
      for (const r of regionsOfGroup(g)) counts.set(r, (counts.get(r) ?? 0) + 1);
      continue;
    }
    if (facet === 'runtime') {
      const seenRuntimes = new Set([...g.runtimes, runtimeLabelOfGroup(g)].filter(Boolean));
      for (const r of seenRuntimes) counts.set(r, (counts.get(r) ?? 0) + 1);
      continue;
    }
    const key =
      facet === 'lifecycle'
        ? g.lifecycle?.current
        : facet === 'model'
          ? modelOf(g.rows)
          : ownerSummaryOf(g)?.display;
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  if (facet === 'lifecycle') {
    const present = new Set([...counts.keys(), ...filters.lifecycle]);
    return { options: OVERVIEW_STAGE_ORDER.filter((s) => present.has(s)), counts };
  }
  if (facet === 'runtime') {
    const runtimes = Array.from(new Set([...counts.keys(), ...filters.runtime])).sort((a, b) =>
      a === ACC_HV2_RUNTIME_LOCAL ? -1 : b === ACC_HV2_RUNTIME_LOCAL ? 1 : a.localeCompare(b),
    );
    return { options: runtimes, counts };
  }
  if (facet === 'region') {
    return { options: Array.from(new Set([...counts.keys(), ...filters.region])).sort((a, b) => a.localeCompare(b)), counts };
  }
  if (facet === 'model') {
    const models = Array.from(new Set([...counts.keys(), ...filters.model])).sort((a, b) => a.localeCompare(b));
    return { options: models, counts };
  }
  const owners = Array.from(new Set([...counts.keys(), ...filters.owner])).sort((a, b) => a.localeCompare(b));
  return { options: owners, counts };
}

export interface HubMetricCellProps {
  hoverKey: string;
  metric: 'latency' | 'cost';
  text: string;
  title: string;
  /** The hover card's period when the figure is not over the metric's usual one, such as a running total (`ACC_METRIC_TO_DATE`). */
  period?: string;
  deltaRatio?: number | null;
  medianText?: string;
  modelName?: string;
  trend?: TableTrendMark;
}

function metricChangeOf(deltaRatio: number | null | undefined, basis: string): MetricCardChange | undefined {
  if (deltaRatio === null || deltaRatio === undefined || !Number.isFinite(deltaRatio)) return undefined;
  if (Math.abs(deltaRatio) < 0.0005) return { direction: 'none', tone: 'neutral', amount: ACC_STAT_NO_CHANGE, basis };
  const direction: VizDirection = deltaRatio > 0 ? 'up' : 'down';
  return {
    direction,
    tone: vizTone(direction, false),
    amount: accFleetChangePct(Math.abs(deltaRatio * 100).toFixed(1)),
    basis,
  };
}

/** Numeric table cell in regular Body M ink with optional 16px trend arrow and hover card. */
export const HubMetricCell: React.FC<HubMetricCellProps> = ({
  hoverKey,
  metric,
  text,
  title,
  period,
  deltaRatio,
  medianText,
  modelName,
  trend,
}) => {
  const measured = text !== ADK_DATA_UNMEASURED;
  const basis = period ?? (metric === 'latency' ? ACC_O28X_LAST_WEEK : ACC_O28X_THIS_MONTH);
  const change = measured ? metricChangeOf(deltaRatio, metric === 'latency' ? ACC_STAT_VS_PRIOR_WEEK : basis) : undefined;
  const facts = [
    ...(medianText ? [accO28xCardFact(ACC_O28X_FLEET_MEDIAN, medianText)] : []),
    ...(modelName ? [accO28xCardFact(ACC_SCALE_DETAIL_MODEL, modelName)] : []),
  ];
  // A figure over another period always has a card, since the card is the only place that names the period.
  const hasCard = measured && (Boolean(period) || facts.length > 0 || Boolean(change));

  return (
    <span className="inline-flex items-center justify-end whitespace-nowrap text-ui-on-surface" data-metric={metric}>
      <Hoverable
        hoverKey={hoverKey}
        className="gap-1"
        card={
          hasCard
            ? () => (
                <MetricCard metric={metric} title={title} period={accO28xCardPeriod(basis)} change={change} facts={facts} />
              )
            : undefined
        }
      >
        <span>{text}</span>
        {trend && <TrendMark trend={trend} />}
      </Hoverable>
      {change && change.direction !== 'none' && (
        <span className="sr-only">{accO28xTrendSr(change.direction, change.amount, change.basis ?? '')}</span>
      )}
    </span>
  );
};

export interface OwnerCellProps {
  group: AgentGroup;
}

/** Owner cell in primary `on-surface` ink with an interactive profile card (Chat + Email) when an owner exists. */
export const OwnerCell: React.FC<OwnerCellProps> = ({ group }) => {
  const owner = ownerSummaryOf(group);
  if (!owner) return <span className="text-ui-on-surface">{ADK_DATA_UNMEASURED}</span>;

  const label = <span className="min-w-0 truncate text-ui-on-surface">{owner.display}</span>;
  if (!owner.email || owner.isSelf) {
    return (
      <Hoverable
        hoverKey={`owner-${group.agent}`}
        card={() => <OwnerCard name={owner.name} team={owner.team} email={owner.email} showActions={false} />}
      >
        {label}
      </Hoverable>
    );
  }

  return (
    <HoverTrigger
      hoverKey={`owner-${group.agent}`}
      label={accO28pOwnerCard(owner.name)}
      card={() => (
        <OwnerCard
          name={owner.name}
          team={owner.team}
          email={owner.email}
          subject={accO28pMailSubject(group.agent)}
        />
      )}
    >
      {label}
    </HoverTrigger>
  );
};

export { VIZ_TONE_INK };
export type { AgentStatus };
