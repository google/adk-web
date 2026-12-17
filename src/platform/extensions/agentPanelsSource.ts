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
 * An agent's extension panels: `GET /api/v1/agents/{agent}/panels[/{panel_id}[?item=]]` (`HubClient.listAgentPanels`,
 * `getAgentPanel`, `agent-panels/v1`). A panel is an extension's own read page that ACC has no view for (a budget, an
 * activity log); the extension sends data as a few fixed blocks and ACC draws them with its own components. The row's
 * `target` and `fleet` go along, so only the extension that owns the row is asked, about that fleet.
 *
 * The hub already checked every block (schemas/panels-hook.schema.json). The UI checks again what it
 * draws (`drawable`): a kind it doesn't know is skipped, cells are strings or finite numbers, items need string labels,
 * titles and times, lists are cut to core's caps, and a link is kept only when it is https (`isHttpsUrl`).
 *
 * A panel whose id is one of the row extension's tab ids covers that tab: the Overview's Pages card lists the panel and
 * drops the tab's link-out (`uncoveredTabs`). A panel opens in its extension's Builder entry with the agent in scope
 * (`agentPanelRoute`); an agent has no tab of its own.
 */
import { useMemo } from 'react';
import { queryOptions, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { HubError, type AgentPanelBody, type AgentPanelEntry, type AgentRow, type HubClient, type PanelActionRef, type PanelBlock, type PanelCell, type PanelChartPoint, type PanelChartSeries, type PanelChartView, type PanelConnectionEdge, type PanelConnectionNode, type PanelConnectionState, type PanelIcon, type PanelLink, type PanelNoticeItem, type PanelRowAction, type PanelRowLink, type PanelScorecard, type PanelScorecardComparison, type PanelScorecardSegment, type PanelScorecardSegmentTone, type PanelTableChildRow, type PanelTone, hubKeys, staleFor } from '../../hub/index.ts';
import { accPanelItemCrumb, accPanelItemKeyInvalid } from '../../copy.ts';
import { useHubClient } from '../query/index.ts';
import { useAppNavigate } from '../core/state.ts';
import { PAGE_ROUTE, TARGET_DEFAULTS } from '../core/pageRoute.ts';
import { agentPanelPageRoute } from './extensionEntries.ts';
import { ExtensionUnreadError, unreadOf } from './extensionUnread.ts';
import { isHttpsUrl } from '../fleet/agentActionsModel.ts';
import { isSafeExtensionMark } from './brandMarks.tsx';

/** What the panels routes need to know about the row; `extension` keeps only that extension's panels. */
export type PanelsRow = Pick<AgentRow, 'agent' | 'target' | 'fleet' | 'extension'>;

export const panelKeys = {
  list: (row: PanelsRow) => hubKeys.agentPanels(row.agent, row.target, row.fleet ?? ''),
  body: (row: PanelsRow, id: string, item = '') => hubKeys.agentPanel(row.agent, row.target, row.fleet ?? '', id, item),
};

/** One panel's body as the page draws it, with the hub's notes. */
export interface PanelRead {
  panel: AgentPanelBody | null;
  notes: string[];
}

const query = (row: PanelsRow, refresh = false, item = '') => ({
  target: row.target,
  ...(row.fleet ? { fleet: row.fleet } : {}),
  ...(item ? { item } : {}),
  ...(refresh ? { refresh } : {}),
});

/** `GET /api/v1/agents/{agent}/panels`: the row's panels; a hook the hub could not read fails the read, never "no pages". */
export async function listAgentPanels(client: HubClient, row: PanelsRow, signal?: AbortSignal): Promise<AgentPanelEntry[]> {
  const doc = await client.listAgentPanels(row.agent, query(row), signal);
  throwIfUnread(doc, row);
  return doc.panels.filter((p) => !row.extension || p.extension === row.extension);
}

function throwIfUnread(doc: unknown, row: PanelsRow): void {
  const unread = unreadOf(doc, row.extension);
  if (unread.length) throw new ExtensionUnreadError(unread);
}

/**
 * `GET /api/v1/agents/{agent}/panels/{id}[?item=]`: one panel's body, or the body of one `item` of it, with only the
 * blocks the page can draw. `refresh` reads past the hub's 30 s cache.
 */
async function readAgentPanel(client: HubClient, row: PanelsRow, id: string, signal?: AbortSignal, refresh = false, item = ''): Promise<PanelRead> {
  // A key no item can have is answered here, as an item the extension does not know, with no request.
  if (item && !isId(item)) return { panel: null, notes: [accPanelItemKeyInvalid(item)] };
  const doc = await client.getAgentPanel(row.agent, id, query(row, refresh, item), signal);
  throwIfUnread(doc, row);
  const notes = Array.isArray(doc.notes) ? doc.notes.filter((n): n is string => typeof n === 'string') : [];
  const panel = doc.panel;
  if (!panel || (row.extension && panel.extension !== row.extension)) return { panel: null, notes };
  const blocks = (Array.isArray(panel.blocks) ? panel.blocks : []).slice(0, PANEL_CAPS.blocks).map(drawable);
  return { panel: { ...panel, blocks: blocks.filter((b): b is PanelBlock => b !== null) }, notes };
}

const BLOCK_TYPES = new Set(['kv', 'table', 'timeline', 'meter', 'notice', 'scorecards', 'connections', 'chart']);
const TONES = new Set(['neutral', 'positive', 'warning', 'error']);
const SEGMENT_TONES = new Set<PanelScorecardSegmentTone>(['positive', 'accent', 'neutral', 'warning', 'error']);
const CONNECTION_STATES = new Set(['connected', 'available', 'warning', 'error']);
// Core's caps (`hub/panels.py`), applied again to what the page draws.
export const PANEL_CAPS = { blocks: 20, kvItems: 24, scorecardItems: 4, scorecardSegments: 4, sparklinePoints: 48, connectionSources: 12, connectionTargets: 12, connectionEdges: 72, columns: 8, rows: 50, rowChildren: 50, timelineItems: 100 } as const;

const isText = (value: unknown): value is string => typeof value === 'string';
const isCell = (value: unknown): value is PanelCell => isText(value) || (typeof value === 'number' && Number.isFinite(value));
const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const toneOf = (tone: unknown): PanelTone | undefined => (isText(tone) && TONES.has(tone) ? (tone as PanelTone) : undefined);
const segmentToneOf = (tone: unknown): PanelScorecardSegmentTone | undefined =>
  isText(tone) && SEGMENT_TONES.has(tone as PanelScorecardSegmentTone) ? (tone as PanelScorecardSegmentTone) : undefined;
const iconOf = (icon: unknown): PanelIcon | undefined =>
  isText(icon) && isSafeExtensionMark(icon) ? (icon as PanelIcon) : undefined;
const connectionStateOf = (state: unknown): PanelConnectionState | undefined =>
  isText(state) && CONNECTION_STATES.has(state) ? (state as PanelConnectionState) : undefined;

const safeLink = (link: unknown): PanelLink | undefined => {
  const l = link as Partial<PanelLink> | null | undefined;
  return l && isText(l.url) && isText(l.label) && isHttpsUrl(l.url) ? { label: l.label, url: l.url } : undefined;
};

/** A table's row action, when its id and param name fit the actions contract's rules. */
const rowActionOf = (value: unknown): PanelRowAction | undefined => {
  const a = value as Partial<PanelRowAction> | null | undefined;
  return a && isText(a.id) && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(a.id) && isText(a.param) && /^[a-z][a-z0-9_]{0,31}$/.test(a.param)
    ? { id: a.id, param: a.param }
    : undefined;
};

/** A notice or kv item action, when its id fits the actions contract's rule. */
const actionRefOf = (value: unknown): PanelActionRef | undefined => {
  const a = value as Partial<PanelActionRef> | null | undefined;
  if (!a || !isText(a.id) || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(a.id)) return undefined;
  const label = isText(a.label) && a.label.length > 0 ? a.label.slice(0, 80) : undefined;
  const variant = a.variant === 'primary' || a.variant === 'secondary' ? a.variant : undefined;
  let params: Record<string, string> | undefined;
  if (a.params && typeof a.params === 'object' && !Array.isArray(a.params)) {
    const clean: Record<string, string> = {};
    let count = 0;
    for (const [k, v] of Object.entries(a.params as Record<string, unknown>)) {
      if (count >= 8) break;
      if (/^[a-z][a-z0-9_]{0,31}$/.test(k) && isText(v) && v.length <= 500) {
        clean[k] = v;
        count += 1;
      }
    }
    if (count > 0) params = clean;
  }
  return {
    id: a.id,
    ...(label ? { label } : {}),
    ...(variant ? { variant } : {}),
    ...(params ? { params } : {}),
  };
};

// ACC's agent pages a table row may link to, and the id rule core checks an agent, a trace and an item against (`hub/panels.py`).
const ROW_LINK_PAGES = new Set(['overview', 'playground', 'eval-runs', 'datasets', 'deployments', 'sessions', 'traces', 'logs', 'monitoring']);
const PANEL_ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MAX_PANEL_ID = 40;
// A panel id: kebab-case, at most 40 characters, and never one of ACC's own page ids.
const isPanelId = (value: unknown): value is string =>
  isText(value) && value.length <= MAX_PANEL_ID && PANEL_ID_RE.test(value) && !ROW_LINK_PAGES.has(value);
const tabIdOf = (value: unknown): string | undefined => (isPanelId(value) ? value : undefined);
const isId = (value: unknown): value is string => isText(value) && /^[A-Za-z0-9][A-Za-z0-9_.:~@+=-]{0,255}$/.test(value) && !value.includes('..');

/**
 * A table row's link: an agent with one of ACC's pages of it (a trace only on Traces), or an agent with a panel of the
 * extension that sent the table (and an optional item of it); else null. The two forms never mix. Unlike the hub,
 * which drops the whole block on a bad link and refuses unknown keys, the UI drops only the bad link and ignores
 * unknown keys.
 */
const rowLinkOf = (value: unknown): PanelRowLink | null => {
  const l = value as Partial<Record<keyof PanelRowLink, unknown>> | null | undefined;
  if (!l || typeof l !== 'object' || !isId(l.agent)) return null;
  if (l.panel !== undefined) {
    if (l.page !== undefined || l.trace !== undefined || !isPanelId(l.panel)) return null;
    if (l.item !== undefined && !isId(l.item)) return null;
    return { agent: l.agent, panel: l.panel, ...(l.item ? { item: l.item as string } : {}) };
  }
  if (l.item !== undefined) return null;
  if (l.page !== undefined && !(isText(l.page) && ROW_LINK_PAGES.has(l.page))) return null;
  if (l.trace !== undefined && !(isId(l.trace) && l.page === 'traces')) return null;
  return { agent: l.agent, ...(l.page ? { page: l.page as PanelRowLink['page'] } : {}), ...(l.trace ? { trace: l.trace as string } : {}) };
};

/** A per-row list (`row_keys`, `row_links`), when it has one entry per row as sent. */
const perRow = (value: unknown, rows: readonly unknown[]): unknown[] | null => (Array.isArray(value) && value.length === rows.length ? value : null);

const records = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter((v): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)) : [];

/**
 * The block as the page draws it, or null for a kind it can't draw: only string or finite number cells, only items
 * whose label, title and time are strings, only https links and known tones, and no more rows or items than core keeps.
 */
export function drawable(block: PanelBlock): PanelBlock | null {
  const raw = block as unknown as Record<string, unknown> | null;
  if (!raw || typeof raw !== 'object' || !isText(raw.type) || !BLOCK_TYPES.has(raw.type)) return null;
  const title = isText(raw.title) ? { title: raw.title } : {};
  switch (raw.type) {
    case 'kv': {
      const items = records(raw.items)
        .filter((i) => isText(i.label) && isCell(i.value))
        .slice(0, PANEL_CAPS.kvItems)
        .map((i) => ({
          label: i.label as string,
          value: i.value as PanelCell,
          ...(safeLink(i.link) ? { link: safeLink(i.link) } : {}),
          ...(actionRefOf(i.action) ? { action: actionRefOf(i.action) } : {}),
        }));
      return items.length ? { type: 'kv', ...title, items } : null;
    }
    case 'timeline': {
      if (!Array.isArray(raw.items)) return null;
      const items = records(raw.items)
        .filter((i) => isText(i.time) && isText(i.title))
        .slice(0, PANEL_CAPS.timelineItems)
        .map((i) => ({
          time: i.time as string,
          title: i.title as string,
          ...(isText(i.detail) ? { detail: i.detail } : {}),
          ...(toneOf(i.tone) ? { tone: toneOf(i.tone) } : {}),
          ...(iconOf(i.icon) ? { icon: iconOf(i.icon) } : {}),
          ...(safeLink(i.link) ? { link: safeLink(i.link) } : {}),
        }));
      return { type: 'timeline', ...title, items };
    }
    case 'table': {
      if (!Array.isArray(raw.columns) || !Array.isArray(raw.rows)) return null;
      const columns = raw.columns.filter(isText).slice(0, PANEL_CAPS.columns);
      if (!columns.length) return null;
      const sanitizeRows = (source: Record<string, unknown>) => {
        const sent = Array.isArray(source.rows) ? (source.rows as unknown[]) : [];
        const kept = sent.flatMap((r, i) => (Array.isArray(r) ? [i] : [])).slice(0, PANEL_CAPS.rows);
        const rows = kept.map((i) => (sent[i] as unknown[]).filter(isCell).slice(0, columns.length));
        const keys = perRow(source.row_keys, sent);
        const links = perRow(source.row_links, sent);
        const icons = perRow(source.row_icons, sent);
        const tones = perRow(source.row_tones, sent);
        const badges = perRow(source.row_badges, sent);
        const children = perRow(source.row_children, sent);
        const sanitizeChildRow = (rawChild: unknown): PanelTableChildRow | null => {
          if (!rawChild || typeof rawChild !== 'object' || Array.isArray(rawChild)) return null;
          const c = rawChild as Record<string, unknown>;
          if (!Array.isArray(c.cells)) return null;
          const childCells = c.cells.filter(isCell).slice(0, columns.length);
          if (childCells.length !== columns.length) return null;
          const depth =
            typeof c.depth === 'number' && Number.isInteger(c.depth) && c.depth >= 1 && c.depth <= 4 ? c.depth : undefined;
          return {
            cells: childCells,
            ...(toneOf(c.tone) ? { tone: toneOf(c.tone) } : {}),
            ...(iconOf(c.icon) ? { icon: iconOf(c.icon) } : {}),
            ...(depth !== undefined ? { depth } : {}),
          };
        };
        return {
          rows,
          ...(keys && kept.every((i) => isText(keys[i]) && keys[i] !== '') ? { row_keys: kept.map((i) => keys[i] as string) } : {}),
          ...(links ? { row_links: kept.map((i) => rowLinkOf(links[i])) } : {}),
          ...(icons ? { row_icons: kept.map((i) => iconOf(icons[i]) ?? null) } : {}),
          ...(tones ? { row_tones: kept.map((i) => toneOf(tones[i]) ?? null) } : {}),
          ...(badges ? { row_badges: kept.map((i) => (isText(badges[i]) && badges[i] !== '' ? (badges[i] as string).slice(0, 80) : null)) } : {}),
          ...(children
            ? {
                row_children: kept.map((i) => {
                  const entry = children[i];
                  if (!Array.isArray(entry)) return null;
                  const cleanKids = entry
                    .slice(0, PANEL_CAPS.rowChildren)
                    .map(sanitizeChildRow)
                    .filter((item): item is PanelTableChildRow => item !== null);
                  return cleanKids.length > 0 ? cleanKids : null;
                }),
              }
            : {}),
        };
      };
      const baseRows = sanitizeRows(raw);
      const action = rowActionOf(raw.action);
      const sortable = raw.sortable === true ? true : undefined;
      const pageSize =
        typeof raw.page_size === 'number' && Number.isInteger(raw.page_size) && raw.page_size >= 1 && raw.page_size <= PANEL_CAPS.rows
          ? raw.page_size
          : undefined;
      const defaultView = isText(raw.default_view) && raw.default_view ? raw.default_view : undefined;
      const views = Array.isArray(raw.views)
        ? records(raw.views)
            .filter((v) => isText(v.id) && v.id.length > 0 && isText(v.label) && v.label.length > 0 && Array.isArray(v.rows))
            .slice(0, 8)
            .map((v) => ({
              id: v.id as string,
              label: v.label as string,
              ...sanitizeRows(v),
            }))
        : undefined;
      return {
        type: 'table',
        ...title,
        columns,
        ...baseRows,
        ...(sortable ? { sortable: true } : {}),
        ...(action ? { action } : {}),
        ...(pageSize !== undefined ? { page_size: pageSize } : {}),
        ...(defaultView ? { default_view: defaultView } : {}),
        ...(views && views.length > 0 ? { views } : {}),
      };
    }
    case 'scorecards': {
      const items = records(raw.items)
        .filter((i) => isText(i.label) && isCell(i.value))
        .slice(0, PANEL_CAPS.scorecardItems)
        .map((i): PanelScorecard => {
          const rawSpark = Array.isArray(i.sparkline) ? i.sparkline : null;
          const spark =
            rawSpark && rawSpark.length >= 2 && rawSpark.every(isFiniteNumber)
              ? (rawSpark as number[]).slice(0, PANEL_CAPS.sparklinePoints)
              : undefined;
          const pts =
            spark && rawSpark && Array.isArray(i.points) && i.points.length === rawSpark.length && i.points.every(isText)
              ? (i.points as string[]).slice(0, spark.length)
              : undefined;
          const segments: PanelScorecardSegment[] | undefined = Array.isArray(i.segments)
            ? records(i.segments)
                .filter((s) => isText(s.label) && s.label.length > 0 && isFiniteNumber(s.value) && s.value >= 0)
                .slice(0, PANEL_CAPS.scorecardSegments)
                .map((s) => ({
                  label: (s.label as string).slice(0, 80),
                  value: s.value as number,
                  ...(isText(s.detail) && s.detail.length > 0 ? { detail: s.detail.slice(0, 80) } : {}),
                  ...(segmentToneOf(s.tone) ? { tone: segmentToneOf(s.tone) } : {}),
                }))
            : undefined;
          const rawComp = i.comparison as Record<string, unknown> | null | undefined;
          const comparison: PanelScorecardComparison | undefined =
            rawComp &&
            typeof rawComp === 'object' &&
            !Array.isArray(rawComp) &&
            isText(rawComp.label) &&
            rawComp.label.length > 0 &&
            isFiniteNumber(rawComp.value) &&
            rawComp.value >= 0 &&
            isFiniteNumber(rawComp.reference) &&
            rawComp.reference >= 0
              ? {
                  label: rawComp.label.slice(0, 80),
                  value: rawComp.value,
                  reference: rawComp.reference,
                  ...(isText(rawComp.detail) && rawComp.detail.length > 0
                    ? { detail: rawComp.detail.slice(0, 80) }
                    : {}),
                }
              : undefined;
          return {
            label: i.label as string,
            value: i.value as PanelCell,
            ...(isText(i.unit) ? { unit: i.unit } : {}),
            ...(isText(i.detail) ? { detail: i.detail } : {}),
            ...(toneOf(i.tone) ? { tone: toneOf(i.tone) } : {}),
            ...(spark ? { sparkline: spark } : {}),
            ...(pts ? { points: pts } : {}),
            ...(tabIdOf(i.tab) ? { tab: tabIdOf(i.tab) } : {}),
            ...(segments && segments.length > 0 ? { segments } : {}),
            ...(comparison ? { comparison } : {}),
          };
        });
      return items.length ? { type: 'scorecards', ...title, items } : null;
    }
    case 'connections': {
      const nodeOf = (rawNode: unknown): PanelConnectionNode | null => {
        if (!rawNode || typeof rawNode !== 'object' || Array.isArray(rawNode)) return null;
        const n = rawNode as Record<string, unknown>;
        if (!isText(n.label) || !n.label) return null;
        const icon = iconOf(n.icon);
        const state = connectionStateOf(n.state);
        const link = safeLink(n.link);
        const action = actionRefOf(n.action);
        return {
          label: n.label,
          ...(isText(n.detail) && n.detail ? { detail: n.detail } : {}),
          ...(icon ? { icon } : {}),
          ...(state ? { state } : {}),
          ...(isText(n.metric) && n.metric ? { metric: n.metric } : {}),
          ...(link ? { link } : {}),
          ...(action ? { action } : {}),
        };
      };
      const sources = records(raw.sources)
        .map(nodeOf)
        .filter((n): n is PanelConnectionNode => n !== null)
        .slice(0, PANEL_CAPS.connectionSources);
      const targets = records(raw.targets)
        .map(nodeOf)
        .filter((n): n is PanelConnectionNode => n !== null)
        .slice(0, PANEL_CAPS.connectionTargets);
      if (!sources.length || !targets.length) return null;
      const via = raw.via !== undefined ? nodeOf(raw.via) : null;
      let edges: PanelConnectionEdge[] | undefined;
      if (Array.isArray(raw.edges)) {
        const seen = new Set<string>();
        edges = [];
        for (const rawEdge of records(raw.edges).slice(0, PANEL_CAPS.connectionEdges)) {
          const src = rawEdge.source;
          const tgt = rawEdge.target;
          if (typeof src !== 'number' || !Number.isInteger(src) || src < 0 || src >= sources.length) continue;
          if (typeof tgt !== 'number' || !Number.isInteger(tgt) || tgt < 0 || tgt >= targets.length) continue;
          const pair = `${src}:${tgt}`;
          if (seen.has(pair)) continue;
          seen.add(pair);
          const state = connectionStateOf(rawEdge.state);
          edges.push({ source: src, target: tgt, ...(state ? { state } : {}) });
        }
      }
      return {
        type: 'connections',
        ...title,
        sources,
        ...(via ? { via } : {}),
        targets,
        ...(edges !== undefined ? { edges } : {}),
      };
    }
    case 'meter': {
      const { value, max } = raw;
      if (typeof value !== 'number' || !Number.isFinite(value) || typeof max !== 'number' || !Number.isFinite(max) || max <= 0 || !isText(raw.label)) return null;
      const layout = raw.layout === 'row' || raw.layout === 'tile' ? raw.layout : undefined;
      const sectionTitle = isText(raw.section_title) && raw.section_title.trim() ? raw.section_title.trim().slice(0, 80) : undefined;
      return {
        type: 'meter',
        ...title,
        label: raw.label,
        value,
        max,
        ...(isText(raw.unit) ? { unit: raw.unit } : {}),
        ...(toneOf(raw.tone) ? { tone: toneOf(raw.tone) } : {}),
        ...(isText(raw.detail) ? { detail: raw.detail } : {}),
        ...(tabIdOf(raw.tab) ? { tab: tabIdOf(raw.tab) } : {}),
        ...(layout ? { layout } : {}),
        ...(sectionTitle ? { section_title: sectionTitle } : {}),
      };
    }
    case 'notice': {
      if (!isText(raw.text)) return null;
      const items: PanelNoticeItem[] | undefined = Array.isArray(raw.items)
        ? records(raw.items)
            .filter((item) => isText(item.title) && item.title.length > 0)
            .slice(0, 10)
            .map((item) => {
              const itemAction = actionRefOf(item.action);
              return {
                title: (item.title as string).slice(0, 80),
                ...(isText(item.detail) && item.detail.length > 0 ? { detail: item.detail.slice(0, 500) } : {}),
                ...(itemAction ? { action: itemAction } : {}),
              };
            })
        : undefined;
      return {
        type: 'notice',
        ...title,
        tone: toneOf(raw.tone) ?? 'neutral',
        text: raw.text,
        ...(safeLink(raw.link) ? { link: safeLink(raw.link) } : {}),
        ...(actionRefOf(raw.action) ? { action: actionRefOf(raw.action) } : {}),
        ...(items && items.length > 0 ? { items } : {}),
      };
    }
    case 'chart': {
      const parseSeries = (rawSeries: unknown): PanelChartSeries[] | undefined => {
        if (!Array.isArray(rawSeries)) return undefined;
        const out: PanelChartSeries[] = [];
        for (const s of records(rawSeries).slice(0, 6)) {
          if (!isText(s.name) || !s.name || !Array.isArray(s.points)) continue;
          const pts: PanelChartPoint[] = [];
          for (const pt of records(s.points).slice(0, 100)) {
            if (!isText(pt.label) || !pt.label || typeof pt.v !== 'number' || !Number.isFinite(pt.v)) continue;
            pts.push({
              ...(isText(pt.t) && pt.t ? { t: pt.t } : {}),
              label: pt.label,
              v: pt.v,
            });
          }
          const tone = segmentToneOf(s.tone);
          out.push({ name: s.name, ...(tone ? { tone } : {}), points: pts });
        }
        return out.length > 0 ? out : undefined;
      };
      const series = parseSeries(raw.series);
      const rawViews = Array.isArray(raw.views) ? records(raw.views).slice(0, 8) : [];
      const views: PanelChartView[] = [];
      for (const v of rawViews) {
        if (!isText(v.id) || !v.id || !isText(v.label) || !v.label) continue;
        const vSeries = parseSeries(v.series);
        if (!vSeries) continue;
        const bucket = v.bucket === 'hour' || v.bucket === 'day' ? v.bucket : undefined;
        views.push({
          id: v.id,
          label: v.label,
          ...(bucket ? { bucket } : {}),
          ...(isText(v.summary) && v.summary ? { summary: v.summary } : {}),
          series: vSeries,
        });
      }
      if (!series && views.length === 0) return null;
      const defaultView =
        isText(raw.default_view) && views.some((v) => v.id === raw.default_view)
          ? raw.default_view
          : undefined;
      const chartId =
        isText(raw.id) && raw.id.length <= 64 && /^[a-z0-9][a-z0-9._:-]{0,63}$/i.test(raw.id) ? raw.id : undefined;
      const customizable = raw.customizable === true ? true : undefined;
      return {
        type: 'chart',
        ...(chartId ? { id: chartId } : {}),
        ...title,
        ...(isText(raw.section_title) && raw.section_title ? { section_title: raw.section_title } : {}),
        ...(customizable ? { customizable: true } : {}),
        kind: 'line',
        ...(isText(raw.unit) && raw.unit ? { unit: raw.unit } : {}),
        ...(isText(raw.summary) && raw.summary ? { summary: raw.summary } : {}),
        ...(series ? { series } : {}),
        ...(views.length > 0 ? { views } : {}),
        ...(defaultView ? { default_view: defaultView } : {}),
      };
    }
  }
  return null;
}

/** The tabs no panel covers: a panel with a tab's id, from the same extension, replaces that tab's link. */
export function uncoveredTabs<T extends { id: string; extension?: string }>(tabs: readonly T[], panels: readonly AgentPanelEntry[]): T[] {
  return tabs.filter((t) => !panels.some((p) => p.id === t.id && (!t.extension || t.extension === p.extension)));
}

/**
 * Opens a table row's link; `extension` is the extension of the panel body the row sits in, the one a panel link names.
 * `AgentPanelContent` passes it from the body it draws.
 */
export type PanelPageLinkOpener = (link: PanelRowLink, extension: string) => void;

/**
 * Opens a table row's link on the row's own fleet, so the agent opens as its extension's, as from the fleet's rows:
 * an ACC page as `/agents/<agent>/<page>?fleet=&target=` (and `&trace=`), a panel of `extension` as
 * `/agents/<agent>/ext/<extension>/<panel>?fleet=&target=` (and `&item=`). None without a row.
 */
export function usePanelRowLinkOpener(row: Pick<AgentRow, 'fleet' | 'target'> | null): PanelPageLinkOpener | undefined {
  const navigate = useAppNavigate();
  const fleet = row?.fleet ?? '';
  const target = row?.target ?? '';
  return useMemo<PanelPageLinkOpener | undefined>(
    () => (target ? (link, extension) => {
          if (link.panel) {
            // Without an extension, fall back to the agent's Overview (same as a page link with no `page`).
            if (!extension) {
              navigate(PAGE_ROUTE.overview, { app: link.agent, fleet, target });
              return;
            }
            const { route, extra } = agentPanelPageRoute(link.agent, extension, link.panel);
            navigate(route, { ...extra, fleet, target, item: link.item ?? '' });
            return;
          }
          const page = link.page ?? 'overview';
          // A retired page (sessions, logs) goes where its route went, with its default view.
          navigate(PAGE_ROUTE[page] ?? `/${page}`, { app: link.agent, fleet, target, trace: link.trace ?? '', ...(TARGET_DEFAULTS[page] ?? {}) });
        } : undefined),
    [navigate, fleet, target],
  );
}

/** Where an agent's panel opens: `/agents/<agent>/ext/<extension>/<id>` (`AdkAgentPanelPage`), on the row's own fleet. */
export const agentPanelRoute = (row: Pick<AgentRow, 'agent' | 'extension' | 'target' | 'fleet'>, id: string): { route: string; extra: Record<string, string> } =>
  agentPanelPageRoute(row.agent, row.extension ?? row.target, id, { target: row.target, fleet: row.fleet });

/** How long a read of a row's panels list stays fresh; the nav's read of a fleet's list shares it. */
const PANELS_STALE_MS = staleFor('detail');

/** The panels list and a panel's body as query options: the pages' own entries, which a prefetch fills too. */
export const agentPanelsQuery = (row: PanelsRow, client: HubClient) =>
  queryOptions({
    queryKey: panelKeys.list(row),
    queryFn: ({ signal }) => listAgentPanels(client, row, signal),
    staleTime: PANELS_STALE_MS,
    // A failed list stays failed, with Try again, until asked: a page mounting on it must not read it again at once.
    retryOnMount: false,
  });
/** A body read the front end answered with a bare 5xx (Cloud Run past capacity: 500 at once, no hub JSON) is asked again this many times; the hub's own failure (a hook that timed out) is not, */
const PANEL_BODY_RETRIES = 2;
/** this long after each failure: a person waits seconds, not the 20 s until the next focus or mount. */
const PANEL_BODY_RETRY_MS = 1000;
export const agentPanelQuery = (row: PanelsRow, id: string, client: HubClient, item = '') =>
  queryOptions({
    queryKey: panelKeys.body(row, id, item),
    queryFn: ({ signal }) => readAgentPanel(client, row, id, signal, false, item),
    staleTime: staleFor('detail'),
    retry: (count, err) => count < PANEL_BODY_RETRIES && err instanceof HubError && err.status >= 500 && err.code === 'bad_response',
    retryDelay: PANEL_BODY_RETRY_MS,
  });

/** `GET /api/v1/extensions/{extension}/panels/{id}` (route 20x), sanitized through `drawable()`. */
async function readExtensionPanel(
  client: HubClient,
  extension: string,
  id: string,
  signal?: AbortSignal,
  refresh = false,
): Promise<PanelRead> {
  const doc = await client.getExtensionPanel(extension, id, signal, refresh ? { refresh: true } : undefined);
  const notes = Array.isArray(doc.notes) ? doc.notes.filter((n): n is string => typeof n === 'string') : [];
  const panel = doc.panel;
  if (!panel) return { panel: null, notes };
  const blocks = (Array.isArray(panel.blocks) ? panel.blocks : []).slice(0, PANEL_CAPS.blocks).map(drawable);
  return { panel: { ...panel, blocks: blocks.filter((b): b is PanelBlock => b !== null) }, notes };
}

/** An extension's own pages (route 19x), shared by its details page and its Home cell. */
export const extensionPagesQuery = (extension: string, client: HubClient) =>
  queryOptions({
    queryKey: hubKeys.extensionPages(extension),
    queryFn: ({ signal }) => client.listExtensionPanels(extension, signal),
    staleTime: staleFor('catalog'),
    refetchOnWindowFocus: false,
    retry: false,
  });
/** One of an extension's own pages (route 20x), in the shape `AgentPanelContent` draws. */
export const extensionPageQuery = (extension: string, id: string, client: HubClient) =>
  queryOptions({
    queryKey: hubKeys.extensionPage(extension, id),
    queryFn: ({ signal }) => readExtensionPanel(client, extension, id, signal),
    staleTime: staleFor('detail'),
    refetchOnWindowFocus: false,
    retry: false,
  });

/** The extension's own pages list (route 19x), for entries with no fleet group row behind them. */
export function useExtensionPanels(extension: string, enabled = true) {
  const hub = useHubClient();
  return useQuery({
    ...extensionPagesQuery(extension, hub),
    enabled: enabled && !!extension,
  });
}

/** One extension-scoped panel's body (route 20x), and `refresh`, which reads it past the hub's cache. */
export function useExtensionPanel(extension: string, id: string, enabled = true) {
  const queryClient = useQueryClient();
  const hub = useHubClient();
  const read = useQuery({
    ...extensionPageQuery(extension, id, hub),
    enabled: enabled && !!extension && !!id,
  });
  const refresh = () => {
    if (!extension || !id) return;
    void queryClient
      .fetchQuery({
        queryKey: hubKeys.extensionPage(extension, id),
        queryFn: ({ signal }) => readExtensionPanel(hub, extension, id, signal, true),
        staleTime: staleFor('live'),
      })
      .catch(() => undefined);
  };
  return { read, refresh };
}

// The key a hook with no row holds; it never reads.
const NO_ROW: PanelsRow = { agent: '', target: '' };

/** The row's panels (route 19). */
export function useAgentPanels(row: PanelsRow | null) {
  const hub = useHubClient();
  return useQuery({
    ...agentPanelsQuery(row ?? NO_ROW, hub),
    enabled: !!row?.agent && !!row.target,
    retry: false,
  });
}

/**
 * The breadcrumb's last crumb on an item page: the body's title, else the item's key while the title is unknown. The
 * trail drops a last crumb that repeats its parent, which would leave the page without a sub-view and its Back, so a
 * label equal to the panel's title gives way to the key, and that to a worded key.
 */
export function itemCrumbLabel(panelTitle: string, itemTitle: string | undefined, item: string): string {
  if (itemTitle && itemTitle !== panelTitle) return itemTitle;
  return item !== panelTitle ? item : accPanelItemCrumb(item);
}

/**
 * One panel's body (route 20), or with `item` the body of one item of it, and `refresh`, which reads the same body
 * again past the hub's cache (the page's refresh button).
 */
export function useAgentPanel(row: PanelsRow | null, id: string, item = '') {
  const queryClient = useQueryClient();
  const hub = useHubClient();
  const read = useQuery({
    ...agentPanelQuery(row ?? NO_ROW, id, hub, item),
    enabled: !!row?.agent && !!row.target && !!id,
  });
  const refresh = () => {
    if (!row) return;
    void queryClient
      .fetchQuery({ queryKey: panelKeys.body(row, id, item), queryFn: ({ signal }) => readAgentPanel(hub, row, id, signal, true, item), staleTime: staleFor('live') })
      // The query keeps the error and the page shows it.
      .catch(() => undefined);
  };
  return { read, refresh };
}

type MeterBlock = Extract<PanelBlock, { type: 'meter' }>;
type TimelineBlock = Extract<PanelBlock, { type: 'timeline' }>;

/** What an extension agent's Overview draws from its panels: the first meter and the first timeline with events. */
export interface OverviewPanelFacts {
  /** Still reading a panel the Overview needs. */
  loading: boolean;
  meter: { panel: AgentPanelEntry; block: MeterBlock } | null;
  timeline: { panel: AgentPanelEntry; block: TimelineBlock } | null;
}

/** The Overview reads at most this many panels' bodies, in the extension's order; each is a hook run. */
export const OVERVIEW_PANEL_READS = 4;

/**
 * The panels the Overview reads, and whether it reads them all at once: those the extension marks `overview: true`,
 * else its first panels, read two at a time until a meter and a timeline turn up (`overviewPanelsToRead`).
 */
function overviewPanels(panels: readonly AgentPanelEntry[]): { panels: AgentPanelEntry[]; marked: boolean } {
  const marked = panels.filter((p) => p.overview === true);
  return { panels: (marked.length ? marked : panels).slice(0, OVERVIEW_PANEL_READS), marked: marked.length > 0 };
}
/** It reads this many at once, then one more at a time only while a meter or a timeline is still missing. */
const OVERVIEW_PANELS_AT_ONCE = 2;

/** The panels whose bodies the Overview reads before any has arrived: every marked one, else the first two. */
export function overviewFirstPanels(panels: readonly AgentPanelEntry[]): AgentPanelEntry[] {
  const { panels: read, marked } = overviewPanels(panels);
  return marked ? read : read.slice(0, OVERVIEW_PANELS_AT_ONCE);
}

/** The first meter and the first timeline with events across `bodies` (route 20 reads of `panels`, same order). */
function overviewPanelFacts(
  panels: readonly AgentPanelEntry[],
  bodies: readonly (AgentPanelBody | null | undefined)[],
): Omit<OverviewPanelFacts, 'loading'> {
  let meter: OverviewPanelFacts['meter'] = null;
  let timeline: OverviewPanelFacts['timeline'] = null;
  for (const [i, panel] of panels.entries()) {
    for (const block of bodies[i]?.blocks ?? []) {
      if (!meter && block.type === 'meter') meter = { panel, block };
      if (!timeline && block.type === 'timeline' && block.items.length > 0) timeline = { panel, block };
    }
  }
  return { meter, timeline };
}

/**
 * Which of `panels` to read: the first two, then each next one only once every earlier read settled (`settled`) and
 * the bodies read so far (`bodies`) still lack a meter or a timeline.
 */
function overviewPanelsToRead(
  panels: readonly AgentPanelEntry[],
  bodies: readonly (AgentPanelBody | null | undefined)[],
  settled: readonly boolean[],
): boolean[] {
  return panels.map((_, i) => {
    if (i < OVERVIEW_PANELS_AT_ONCE) return true;
    if (!settled.slice(0, i).every(Boolean)) return false;
    const found = overviewPanelFacts(panels.slice(0, i), bodies.slice(0, i));
    return !found.meter || !found.timeline;
  });
}

/** The row's Overview facts from the panels it marks, else its first ones, read with the panel page's own queries (so opening one is instant). */
export function useOverviewPanelFacts(row: PanelsRow | null): OverviewPanelFacts {
  const queryClient = useQueryClient();
  const hub = useHubClient();
  const list = useAgentPanels(row);
  const { panels, marked } = overviewPanels(list.data ?? []);
  // What earlier reads hold now; useQueries re-renders on each, so the next read starts as soon as it is needed.
  const states = panels.map((p) => queryClient.getQueryState<PanelRead>(panelKeys.body(row!, p.id)));
  const enabled = marked
    ? panels.map(() => true)
    : overviewPanelsToRead(
        panels,
        states.map((s) => s?.data?.panel),
        states.map((s) => s?.status === 'success' || s?.status === 'error'),
      );
  const reads = useQueries({
    queries: panels.map((p, i) => ({ ...agentPanelQuery(row!, p.id, hub), enabled: enabled[i], retry: false })),
  });
  const facts = overviewPanelFacts(
    panels,
    reads.map((r) => r.data?.panel),
  );
  return { loading: list.isLoading || reads.some((r, i) => enabled[i] && r.isLoading), ...facts };
}
