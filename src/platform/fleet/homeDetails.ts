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
 * Manager Home detail subpage registry:
 * pure metadata with no component import so `ia/accBreadcrumbTrail.ts` reads it without cycles.
 * Every card & key number on Manager Home links to `fleet-detail/<group>/<id>` under `Home / <detail>`.
 */
import { fleetDetailPath } from '../../routes.ts';
import {
  ACC_EVAL_BELOW_BASELINE,
  ACC_KM_ACTIVE,
  ACC_KM_ERRORS,
  ACC_KM_INCIDENTS,
  ACC_KM_LATENCY,
  ACC_KM_REQUESTS,
  ACC_KM_SPEND,
  ACC_KM_TITLE,
  ACC_KM_TOKENS,
  ACC_KM_EXT_TOKENS,
  ACC_MGR_COST_KPI_SPEND,
  ACC_CARD_CLOUD,
  ACC_DETAIL_EVAL_RESULTS,
  ACC_DETAIL_LIMITS,
  ACC_DETAIL_MODELS,
  ACC_DETAIL_SPIKES,
  ACC_FIX4_CARD_PROJECTS,
  ACC_GROUP_COST,
  ACC_GROUP_GOVERNANCE,
  ACC_GROUP_INVENTORY,
  ACC_GROUP_ISSUES,
  ACC_ISSUES_HEALTH,
  ACC_ISSUES_SECURITY,
  ACC_KPI_FIRING,
  ACC_O24_MAP_BREACH_IDENTITY,
  ACC_STAGE_KPI_IN_DEV,
  ACC_STAGE_KPI_SHADOW,
} from '../../copy.ts';
import { narrowingOf } from '../navigation/narrowing.ts';

export const HOME_GROUP_KEYS = ['kpis', 'inventory', 'cost', 'issues', 'governance'] as const;
export type HomeGroupKey = (typeof HOME_GROUP_KEYS)[number];

export const HOME_GROUP_TITLES: Readonly<Record<HomeGroupKey, string>> = {
  kpis: ACC_KM_TITLE,
  inventory: ACC_GROUP_INVENTORY,
  cost: ACC_GROUP_COST,
  issues: ACC_GROUP_ISSUES,
  governance: ACC_GROUP_GOVERNANCE,
};

export interface HomeDetailMeta {
  id: string;
  group: HomeGroupKey;
  title: string;
  /**
   * The URL filters the view's table narrows by, in the order its crumb names them: a metric
   * card's footer item opens the card's view with one of them set, and the breadcrumb then ends with its value.
   */
  filters?: readonly string[];
}

/** Manager Home second-level detail subpages, by group. */
export const HOME_DETAILS = [
  // Key metrics (`kpis`)
  { id: 'tokens', group: 'kpis', title: ACC_KM_TOKENS, filters: ['model', 'agent'] },
  // The extensions' own tokens for the window (`ext-tokens`, `metrics/v1`): a card and a breakdown of their own.
  { id: 'ext-tokens', group: 'kpis', title: ACC_KM_EXT_TOKENS, filters: ['model', 'agent'] },
  { id: 'spend', group: 'kpis', title: ACC_KM_SPEND, filters: ['model', 'agent'] },
  { id: 'active', group: 'kpis', title: ACC_KM_ACTIVE, filters: ['env', 'runtime', 'project', 'agent'] },
  { id: 'incidents', group: 'kpis', title: ACC_KM_INCIDENTS, filters: ['agent'] },
  { id: 'requests', group: 'kpis', title: ACC_KM_REQUESTS, filters: ['agent'] },
  { id: 'errors', group: 'kpis', title: ACC_KM_ERRORS, filters: ['agent'] },
  { id: 'latency', group: 'kpis', title: ACC_KM_LATENCY, filters: ['agent'] },
  // Inventory & quality (`inventory`)
  { id: 'evals', group: 'inventory', title: ACC_DETAIL_EVAL_RESULTS, filters: ['status', 'agent'] },
  { id: 'projects', group: 'inventory', title: ACC_FIX4_CARD_PROJECTS, filters: ['project', 'env'] },
  { id: 'cloud', group: 'inventory', title: ACC_CARD_CLOUD, filters: ['runtime', 'stage', 'lifecycle', 'project', 'model', 'env'] },
  { id: 'in-dev', group: 'inventory', title: ACC_STAGE_KPI_IN_DEV, filters: ['stage', 'lifecycle', 'runtime', 'project', 'model', 'env'] },
  { id: 'below-baseline', group: 'inventory', title: ACC_EVAL_BELOW_BASELINE, filters: ['status', 'agent'] },
  // Cost & usage (`cost`)
  { id: 'spend', group: 'cost', title: ACC_MGR_COST_KPI_SPEND, filters: ['model', 'agent'] },
  { id: 'spikes', group: 'cost', title: ACC_DETAIL_SPIKES, filters: ['agent'] },
  { id: 'limits', group: 'cost', title: ACC_DETAIL_LIMITS, filters: ['agent'] },
  // Active issues (`issues`)
  { id: 'firing', group: 'issues', title: ACC_KPI_FIRING, filters: ['task', 'team', 'agent'] },
  { id: 'health', group: 'issues', title: ACC_ISSUES_HEALTH, filters: ['agent'] },
  { id: 'security', group: 'issues', title: ACC_ISSUES_SECURITY, filters: ['agent'] },
  { id: 'all', group: 'issues', title: ACC_GROUP_ISSUES, filters: ['task', 'team', 'agent'] },
  // Governance (`governance`)
  { id: 'shadow', group: 'governance', title: ACC_STAGE_KPI_SHADOW, filters: ['project', 'runtime', 'agent'] },
  { id: 'identity', group: 'governance', title: ACC_O24_MAP_BREACH_IDENTITY, filters: ['runtime', 'agent'] },
  { id: 'models', group: 'governance', title: ACC_DETAIL_MODELS, filters: ['model', 'policy', 'agent'] },
] as const satisfies readonly HomeDetailMeta[];

export type HomeDetail = (typeof HOME_DETAILS)[number];
type ViewOf<D> = D extends { group: infer G extends string; id: infer I extends string } ? `${G}.${I}` : never;
export type HomeDetailView = ViewOf<HomeDetail>;

export const homeDetailView = (d: HomeDetail): HomeDetailView => `${d.group}.${d.id}` as HomeDetailView;

export const homeDetailOf = (view: string | null | undefined): HomeDetail | null => {
  if (!view) return null;
  return HOME_DETAILS.find((d) => homeDetailView(d) === view) ?? null;
};

/** Whether the detail is its group's own page (same title): trail omits the duplicate detail crumb. */
export const homeDetailIsGroupPage = (d: HomeDetailMeta): boolean => d.title === HOME_GROUP_TITLES[d.group];

export const homeDetailQuery = (
  view: string,
  extra: Record<string, string | null | undefined> = {},
): Record<string, string> => {
  const query: Record<string, string> = { view };
  for (const [k, v] of Object.entries(extra)) if (v) query[k] = v;
  return query;
};

export const homeDetailHref = (view: string, extra?: Record<string, string | null | undefined>): string => {
  const query = homeDetailQuery(view, extra);
  delete query.view;
  const search = new URLSearchParams(query).toString();
  return `${fleetDetailPath(view)}${search ? `?${search}` : ''}`;
};

/**
 * What a detail view is narrowed to: the values of its filters in the URL, in the view's
 * filter order, or null while it shows its whole list. The breadcrumb ends with it, so a footer item's page reads
 * `Home / <card's page> / <item>` and the parent crumb opens the hero's view.
 */
export const homeDetailNarrowing = (detail: HomeDetailMeta, params: URLSearchParams): string | null =>
  narrowingOf(detail.filters ?? [], params);
