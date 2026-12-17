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
 * A panel's blocks, drawn with ACC's own components: the extension sends data in six fixed kinds
 * (schemas/panels-hook.schema.json) and never markup, so everything renders as text.
 *
 * The page reads like every other page: what the panel sums up first,
 * then its records, 40px apart (`ACC_SECTIONS`).
 *
 * - The summary: every `notice`, `meter` and `kv` block, in the extension's order, as one connected group like Key
 *   metrics (4px seams, the card corner on the group's outline, UI kit small inside). Notices
 *   lead it as full-width rows (a status mark for a tone that is one, the line, and its button when the page can run its
 *   action, `blockAction`). Meters and key-values are its tiles, every tile on one row while each keeps 280px, a lone
 *   tile across the whole row: a meter is a Key metrics cell (`AccStatusCard`: its title, the figure in Display M with
 *   "of" its maximum on the figure's baseline, or what a percent counts, a thin bar in the chart blue where that card
 *   draws its hairline, then its detail);
 *   a key-value block keeps the cell's frame and title over one-line rows, the label in ink and the value muted at the
 *   row's end.
 * - A `scorecards` block: KPI tiles joined like Key metrics (`useAccTileGroup`, `ACC_TILE_GROUP`), with optional sparklines.
 * - A `table`: under its own header (`AdkTableSection`: the title and its row count), on a section card, in the shared
 *   table (`useAccTable`: columns fitted to their content, the longest words taking the room the others leave and ending
 *   in an ellipsis, optional allowlisted `row_icons` and `row_tones` on column 0); with a row action, a button under an
 *   Actions column that opens the row's action on that row's key (`row_keys`), else its first cell, when the page can run
 *   it (`rowAction`); a row with a link (`row_links`, one of ACC's own pages of an agent or a panel of the extension
 *   that printed the table) opens it on a click, when the page opens links (`openLink`).
 * - A `timeline`: under its title (`AdkSection`), on a section card, one line per event, newest first: its status mark,
 *   optional allowlisted icon, the event, its detail muted, and its time at the line's end.
 *
 * Links open the extension's https page in a new tab.
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { cn } from '../../lib/utils.ts';
import { Icon } from '../../styles/Icons.tsx';
import type {
  PanelActionRef,
  PanelBlock,
  PanelCell,
  PanelChartBlock as PanelChartBlockType,
  PanelConnectionNode,
  PanelConnectionState,
  PanelLink,
  PanelRangeOption,
  PanelRangePlacement,
  PanelRangeStyle,
  PanelRowAction,
  PanelRowLink,
  PanelScorecard,
  PanelScorecardComparison,
  PanelScorecardSegment,
  PanelScorecardSegmentTone,
  PanelTableChildRow,
  PanelTone,
} from '../../hub/index.ts';
import { ExtensionMark } from './brandMarks.tsx';
import { PanelChartGroup, type PanelChartItem } from './PanelChartGroup.tsx';
import { PanelSectionStack, type PanelStackItem } from './PanelSectionStack.tsx';
import { Button } from '../../ui/foundation/Button.tsx';
import { IconButton } from '../../ui/actions/IconButton.tsx';
import { DataTableCell, DataTableRow } from '../../ui/data-display/DataTable.tsx';
import { Tooltip } from '../../ui/tooltip/Tooltip.tsx';
import {
  ACC_CARD_EDGE,
  ACC_CARD_INSET_FILL,
  ACC_CARD_LIST,
  ACC_CARD_MUTED,
  ACC_CARD_TEXT,
  ACC_CARD_TITLE,
} from '../../ui/shared/card.ts';
import { HeaderIconButton } from '../../ui/shared/HeaderIconButton.tsx';
import { SectionInlineEditBar } from '../../ui/shared/SectionInlineEditBar.tsx';
import { SegmentedSwitch } from '../../ui/shared/SegmentedSwitch.tsx';
import { ACC_ROW_FOCUS, ACC_TEXT_ACTION } from '../../ui/shared/hoverInk.ts';
import { cardClass } from '../../ui/shared/motion.ts';
import { SectionCard } from '../../ui/shared/calm/SectionCard.tsx';
import { ACC_STATUS_CELL, ACC_STATUS_LI, ACC_STATUS_ROOM, ACC_STATUS_TITLE, StatusCard, StatusCards, type Status, type StatusLink } from '../shared/calm/StatusCard.tsx';
import { groupCornerClass, groupLeadStackCornerClass } from '../../ui/shared/calm/statusGroup.ts';
import { ACC_TILE_GROUP, useTileGroup } from '../../ui/shared/calm/tileGroup.ts';
import { ACC_SECTION, ACC_SECTIONS } from '../../ui/shared/calm/calm.ts';
import { VIZ_DASH, VIZ_INK } from '../../ui/shared/dataviz/viz.ts';
import { sanitizeRedundantSubtext, stripRedundantFigureUnit } from '../../sdk/core/text/restText.ts';
import { SECTION_HEADER_GROUP, SectionTitleRow } from '../../sdk/patterns/section-header/SectionHeader.tsx';
import { toast } from '../../sdk/patterns/toast/toastStore.ts';
import { TruncatedText } from '../../sdk/patterns/truncated-text/TruncatedText.tsx';
import { VizSparkline } from '../../ui/shared/dataviz/VizParts.tsx';
import { ACC_CELL_TRUNCATE, ColGroup, TableHead, tableLayout, useTable, type TableColumn } from '../../ui/shared/table/Table.tsx';
import { ROW_PRESS_GUARD } from '../../ui/shared/table/cellKeys.ts';
import { relativeTime, shortDate } from '../core/format.ts';
import { PageStatusMark, ScrollX, Section, SectionLevelContext, sectionDelay, useSectionLevel } from '../shared/PageFrame.tsx';
import { DeferredSection } from '../shared/DeferredSection.tsx';
import { SubTabs, subTabPanelProps, type SubTab } from '../shared/SubTabs.tsx';
import { RangeMenu } from '../shared/RangeMenu.tsx';
import { TableSection } from '../shared/TableSection.tsx';
import { isHttpsUrl } from '../fleet/agentActionsModel.ts';
import { getViewHidden, getViewOrder, setViewHiddenAll, setViewOrder } from '../views/viewLayoutStore.ts';
import {
  ACC_PANEL_CONNECTION_AVAILABLE,
  ACC_PANEL_CONNECTION_CONNECTED,
  ACC_PANEL_CONNECTION_ERROR,
  ACC_PANEL_CONNECTION_WARNING,
  ACC_PANEL_CONNECTIONS_ARIA,
  ACC_PANEL_CONNECTIONS_SHOW_LESS,
  ACC_PANEL_ROW_ACTIONS_COLUMN,
  ACC_PANEL_ROW_LINK_COLUMN,
  ACC_PANEL_SECTION_CHARTS,
  ACC_PANEL_SECTION_CONFIGURATION,
  ACC_PANEL_SECTION_CONNECTIONS,
  ACC_PANEL_SECTION_KEY_METRICS,
  ACC_PANEL_TABLE_EMPTY,
  ACC_PANEL_TABLE_VIEWS_ARIA,
  ACC_PANEL_TIMELINE_EMPTY,
  ACC_PANEL_CONNECTIONS_SHOW_MORE,
  ADK_PAGE_RANGE,
  DATA_TABLE_NEXT_PAGE,
  DATA_TABLE_PREVIOUS_PAGE,
  accEditSection,
  accPanelMeterLabel,
  accPanelMeterOf,
  accPanelMeterRemaining,
  accPanelRowActionAria,
  accPanelRowLinkAria,
  accPanelTableExpandRowAria,
  accPanelTablePageRange,
} from '../../copy.ts';

type NoticeBlock = Extract<PanelBlock, { type: 'notice' }>;
type MeterBlock = Extract<PanelBlock, { type: 'meter' }>;
type KvBlock = Extract<PanelBlock, { type: 'kv' }>;
type ScorecardsBlockType = Extract<PanelBlock, { type: 'scorecards' }>;
type ConnectionsBlockType = Extract<PanelBlock, { type: 'connections' }>;
type TableBlock = Extract<PanelBlock, { type: 'table' }>;
type TimelineBlock = Extract<PanelBlock, { type: 'timeline' }>;

const TONES: readonly PanelTone[] = ['neutral', 'positive', 'warning', 'error'];
const toneOf = (tone: PanelTone | undefined): PanelTone => (tone && TONES.includes(tone) ? tone : 'neutral');

/** A meter's numbers: dollars for `USD`, a percent sign after the figure for `%`, else the number and the unit. */
export function meterNumber(value: number, unit?: string): string {
  if (unit === 'USD') return `$${value.toFixed(2)}`;
  const text = Number.isInteger(value) ? value.toLocaleString('en-US') : value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (unit === '%') return `${text}%`;
  return unit ? `${text} ${unit}` : text;
}

/** A label as words inside a line: its first letter lowercased, unless the word is a name or an acronym ("AQuA", "SLO"). */
const inLine = (label: string) => (/^[A-Z][a-z]/.test(label) ? `${label[0].toLowerCase()}${label.slice(1)}` : label);

/**
 * The words on a meter's figure baseline, as a Key metrics card's context ("23 of 26 agents"): what an amount is out of
 * ("of $25.00"); for a percent of 100, what it counts ("runs with no failure cluster"), its label, when a title names the
 * card. The label is the tile's title otherwise, so it says nothing more.
 */
const meterContext = (block: MeterBlock): string | undefined => {
  if (block.unit !== '%' || block.max !== 100) return accPanelMeterOf(meterNumber(block.max, block.unit));
  return block.title && block.label !== block.title ? inLine(block.label) : undefined;
};

const cellText = (cell: PanelCell | undefined) => (typeof cell === 'number' ? cell.toLocaleString('en-US') : (cell ?? ''));

/** A figure as a Key metrics cell's words: its title, the figure and the context under it. */
export interface PanelFigure {
  title: string;
  value: string;
  detail?: string;
}

/** A meter's cell words (`MeterTile`'s own, and a pinned extension's Home cell, so both say the same). */
export function meterFigure(block: MeterBlock): PanelFigure {
  const detail = meterContext(block);
  return { title: block.title || block.label, value: meterNumber(block.value, block.unit), ...(detail ? { detail } : {}) };
}

/**
 * A scorecard's cell words, as its tile shows them: its label, the figure (dropping any counted unit already named in the
 * label), and its non-redundant detail.
 */
export function scorecardFigure(item: PanelScorecard): PanelFigure {
  const { value, unit } = stripRedundantFigureUnit(item.label, cellText(item.value), item.unit);
  const fullValue = `${value}${unit ? ` ${unit}` : ''}`;
  const detail = item.detail ? sanitizeRedundantSubtext(item.label, fullValue, item.detail) : undefined;
  return { title: item.label, value: fullValue, ...(detail ? { detail } : {}) };
}

/** A timeline time: the date and the clock, local. */
function eventTime(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  const clock = new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return `${shortDate(ms)}, ${clock}`;
}

/** A tone's 8px status mark (`AdkStatusMark`'s), centred on the first line of the words beside it (Icons rule 2b). */
const DOT: Record<PanelTone, string> = {
  neutral: 'bg-ui-on-surface-variant',
  positive: 'bg-ui-positive',
  warning: 'bg-ui-warning',
  error: 'bg-ui-error',
};
const ToneDot: React.FC<{ tone: PanelTone }> = ({ tone }) => (
  <span aria-hidden data-tone={tone} className="flex h-[1lh] shrink-0 items-center">
    <span className={cn('size-2 rounded-full', DOT[tone])} />
  </span>
);

const LinkOut: React.FC<{ id: string; link: PanelLink }> = ({ id, link }) => {
  const external = isHttpsUrl(link.url);
  return (
    <a
      id={id}
      href={link.url}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      title={link.label}
      className={cn(ACC_TEXT_ACTION, 'w-fit max-w-full')}
    >
      <span className="min-w-0 truncate">{link.label}</span>
      <Icon size={16} className="shrink-0 text-ui-on-surface-variant">
        open_in_new
      </Icon>
    </a>
  );
};

/**
 * A resolved panel action button: its label, what a click runs, and optional `variant` or `disabled` while an action
 * request is running.
 */
type PanelActionButton = { label: string; run: () => void; variant?: 'primary' | 'secondary'; disabled?: boolean };

/**
 * What a table row's action does on this page, or null when the page can't run it for that row's key or first cell
 * (the person isn't offered the action, or the value isn't one of its choices).
 */
export type PanelRowActionFor = (action: PanelRowAction, key: PanelCell) => PanelActionButton | null;

/** What a block's action (notice, kv item, or connection node) does on this page, or null when the person isn't offered it. */
export type PanelBlockActionFor = (action: PanelActionRef) => PanelActionButton | null;

/** Opens a table row's link, an ACC page of an agent, on the page's own fleet. */
export type PanelRowLinkOpener = (link: PanelRowLink) => void;

/** Builds the figure drill link when a meter or scorecard targets another tab on the same extension page. */
export type PanelTabLinkFor = (tab: string) => StatusLink | null;

/** The button of a block's own action, beside the line it sits on. */
const BlockAction: React.FC<{ id: string; action: PanelActionRef | undefined; blockAction?: PanelBlockActionFor; className?: string }> = ({ id, action, blockAction, className }) => {
  const found = action && blockAction ? blockAction(action) : null;
  return found ? (
    <Button
      id={id}
      variant={found.variant === 'primary' ? 'tonal-kit' : 'outlined'}
      size="ui-small"
      className={className}
      disabled={found.disabled}
      onClick={found.run}
    >
      {found.label}
    </Button>
  ) : null;
};

// ── Meters ───────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A meter's bar: 4px, full radius, the value's share of the maximum in the chart blue on the gauge track (an amount).
 * Past the maximum it is full; the figure says how far. Its state is the dot before the
 * meter's detail, never the bar's color.
 */
const PanelMeterBar: React.FC<{ id?: string; block: MeterBlock; className?: string }> = ({ id, block, className }) => {
  const share = Math.max(0, Math.min(1, block.value / block.max));
  return (
    <div
      id={id}
      role="progressbar"
      aria-valuenow={Math.round(share * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={accPanelMeterLabel(block.label, meterNumber(block.value, block.unit), meterNumber(block.max, block.unit))}
      className={cn('relative h-1 w-full shrink-0 overflow-hidden rounded-full', className)}
      style={{ background: VIZ_INK.track }}
    >
      <span
        data-meter-fill=""
        className="absolute inset-y-0 start-0 rounded-full transition-[width] duration-300 ease-standard motion-reduce:transition-none"
        style={{ width: `${share * 100}%`, background: VIZ_INK.accent }}
      />
    </div>
  );
};

/** A meter's detail, led by its status mark when its tone is a warning or an error. */
const MeterDetail: React.FC<{ block: MeterBlock; className?: string }> = ({ block, className }) => {
  const tone = toneOf(block.tone);
  return (
    <p className={cn('flex min-w-0 items-start gap-2', className)}>
      {(tone === 'warning' || tone === 'error') && <ToneDot tone={tone} />}
      <span className="min-w-0 break-words">{block.detail}</span>
    </p>
  );
};

/**
 * A meter as a Key metrics cell: its title, the figure, then the bar where a Key metrics card draws its hairline (16px
 * under the figure line), and its detail 12px under the bar, where that card's footer starts.
 */
const MeterTile: React.FC<{ id: string; block: MeterBlock; corners: string; openTab?: PanelTabLinkFor }> = ({ id, block, corners, openTab }) => {
  const link = block.tab && openTab ? (openTab(block.tab) ?? undefined) : undefined;
  return (
    <div id={id} data-block="meter" className={ACC_STATUS_LI}>
      <StatusCard
        frame="cell"
        corners={corners}
        status={{ id: `${id}-card`, ...meterFigure(block), ...(link ? { link } : {}) }}
      >
        <PanelMeterBar id={`${id}-bar`} block={block} className="mt-4" />
        {block.detail && <MeterDetail block={block} className="mt-3 body-small text-ui-on-surface-variant" />}
      </StatusCard>
    </div>
  );
};

/**
 * Compact meter row card (`layout: 'row'`): pool name, percentage, and reset label
 * sitting tightly together on one line, with the thin progress bar directly underneath.
 * Stacks in a single column capped at half page width (left-aligned) on wide screens and full width at 400 px.
 */
const MeterRowCard: React.FC<{ id: string; block: MeterBlock; corners: string }> = ({ id, block, corners }) => {
  const tone = toneOf(block.tone);
  const title = block.title || block.label;
  const pctText = block.unit === '%' ? accPanelMeterRemaining(meterNumber(block.value, block.unit)) : meterNumber(block.value, block.unit);
  return (
    <div
      id={id}
      data-block="meter"
      data-meter-layout="row"
      className={cn(ACC_STATUS_CELL, 'flex w-full min-w-0 flex-col gap-2 px-4 py-2.5', corners)}
    >
      <div className="flex w-full min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
        <div className="flex min-w-0 items-center gap-2">
          <ToneDot tone={tone} />
          <span id={`${id}-title`} className="min-w-0 truncate body-medium font-medium text-ui-on-surface" title={title}>
            {title}
          </span>
        </div>
        <div className="flex shrink-0 items-baseline gap-2">
          <span id={`${id}-value`} className="body-small font-medium tabular-nums text-ui-on-surface whitespace-nowrap">
            {pctText}
          </span>
          {block.detail && (
            <span className="body-small tabular-nums text-ui-on-surface-variant whitespace-nowrap">
              {block.detail}
            </span>
          )}
        </div>
      </div>
      <PanelMeterBar id={`${id}-bar`} block={block} />
    </div>
  );
};

// ── Key-values ───────────────────────────────────────────────────────────────────────────────────────────────────

// One line per item, stacked on a phone so a long value keeps its width (`cn` does not merge classes, so not ACC_CARD_ROW).
const KV_ROW = 'flex min-h-10 w-full min-w-0 items-start gap-4 py-2.5 text-left max-sm:flex-col max-sm:gap-0.5';

/**
 * A key-value block as a tile: the cell's frame and title (Body S muted) over its rows. The title is the section's
 * heading level, as a table's header is, so the page's outline reads in order.
 */
const KvTile: React.FC<{ id: string; block: KvBlock; blockAction?: PanelBlockActionFor; corners: string }> = ({ id, block, blockAction, corners }) => {
  const Heading = useSectionLevel() === 3 ? 'h3' : 'h2';
  return (
    <section id={id} data-block="kv" aria-labelledby={block.title ? `${id}-title` : undefined} className={cn(ACC_STATUS_CELL, corners)}>
      <div className={ACC_STATUS_ROOM}>
        {block.title && (
          <Heading id={`${id}-title`} className={ACC_STATUS_TITLE}>
            {block.title}
          </Heading>
        )}
        {/* The rows' own 10px take back the room's inset, so the first and last lines sit 24px from the card's edges. */}
        <dl className={cn(ACC_CARD_LIST, block.title ? '-mb-2.5' : '-my-2.5')}>
          {block.items.map((item, i) => (
            <div key={`${item.label}-${i}`} className={KV_ROW}>
              <dt className={cn(ACC_CARD_TEXT, 'min-w-0 shrink-0 sm:max-w-[45%]')}>{item.label}</dt>
              <dd className={cn(ACC_CARD_MUTED, 'min-w-0 flex-1 break-words sm:text-right')}>
                {item.link || (item.action && blockAction?.(item.action)) ? (
                  <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 sm:justify-end">
                    {cellText(item.value) !== '' && <span>{cellText(item.value)}</span>}
                    {item.link && <LinkOut id={`${id}-link-${i}`} link={item.link} />}
                    <BlockAction id={`${id}-action-${i}`} action={item.action} blockAction={blockAction} />
                  </span>
                ) : (
                  cellText(item.value)
                )}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
};

// ── Notices ──────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A notice as a lead row of the summary: the status mark (none for a neutral line, which names no state), the line in
 * ink (muted under a title, which leads in Emphasized Body M), its link, and its button at the row's end.
 */
const NoticeLead: React.FC<{ id: string; block: NoticeBlock; blockAction?: PanelBlockActionFor; corners: string }> = ({ id, block, blockAction, corners }) => {
  const tone = toneOf(block.tone);
  const items = block.items ?? [];
  return (
    <section id={id} data-block="notice" data-tone={tone} className={cn(ACC_STATUS_CELL, 'col-span-full', corners)}>
      <div className={ACC_STATUS_ROOM}>
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-3">
          <div className="flex min-w-0 flex-1 basis-48 items-start gap-2 body-medium">
            {tone !== 'neutral' && <ToneDot tone={tone} />}
            <div className="flex min-w-0 flex-col gap-1">
              {block.title && <span className={ACC_CARD_TITLE}>{block.title}</span>}
              <p className={cn(block.title ? ACC_CARD_MUTED : ACC_CARD_TEXT, 'break-words')} role={tone === 'error' ? 'alert' : undefined}>
                {block.text}
              </p>
              {block.link && <LinkOut id={`${id}-link`} link={block.link} />}
            </div>
          </div>
          <BlockAction id={`${id}-action`} action={block.action} blockAction={blockAction} className="shrink-0" />
        </div>
        {items.length > 0 && (
          <ul data-notice-items="" className="mt-3 flex min-w-0 flex-col divide-y divide-ui-on-surface-low border-t border-ui-on-surface-low">
            {items.map((item, idx) => (
              <li key={`${item.title}-${idx}`} data-notice-item="" className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5 first:pt-3 last:pb-0">
                <div className="flex min-w-0 flex-1 basis-44 flex-col gap-0.5">
                  <span className="body-medium font-medium text-ui-on-surface break-words">{item.title}</span>
                  {item.detail && <span className={cn(ACC_CARD_MUTED, 'break-words')}>{item.detail}</span>}
                </div>
                <BlockAction id={`${id}-item-action-${idx}`} action={item.action} blockAction={blockAction} className="shrink-0" />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
};

// ── The summary group ────────────────────────────────────────────────────────────────────────────────────────────

/** The narrowest a panel tile gets before its row breaks: room for a key-value row's label and value side by side. */
const PANEL_TILE_MIN = 280;

type Item<B extends PanelBlock = PanelBlock> = { block: B; index: number };
type PanelActions = {
  rowAction?: PanelRowActionFor;
  openLink?: PanelRowLinkOpener;
  blockAction?: PanelBlockActionFor;
  openTab?: PanelTabLinkFor;
  /** Lets the user reorder and collapse top-level sections on this panel, persisted via `viewLayoutStore`. */
  reorderable?: boolean;
  /** Optional page-level time ranges rendered once at the top via `RangeMenu` or `SegmentedSwitch`. */
  ranges?: readonly PanelRangeOption[];
  /** Optional initial range id matching one of `ranges[*].id`. */
  defaultRange?: string;
  /** Range control style (`pills` renders `SegmentedSwitch` when 5 or fewer choices, else `RangeMenu`). */
  rangeStyle?: PanelRangeStyle;
  /** Range control placement (`left` aligns left directly under the leading chart section title, else `right`). */
  rangePlacement?: PanelRangePlacement;
  /** Stable key (`<extension>:<panelId>`) scoping persisted section order, folds, and table sort. */
  panelStorageKey?: string;
};

/**
 * The notices, meters and key-values as one connected group (Key metrics' shape): the notices
 * as full-width rows over the tiles, the tiles on the columns the group's width fits. A lone tile fills the row, so it
 * ends where the notices over it and the records under it end.
 */
const PanelSummary: React.FC<{ id: string; blocksId: string; leads: Item<NoticeBlock>[]; tiles: Item<MeterBlock | KvBlock>[]; blockAction?: PanelBlockActionFor; openTab?: PanelTabLinkFor; delay: number }> = ({
  id,
  blocksId,
  leads,
  tiles,
  blockAction,
  openTab,
  delay,
}) => {
  const allRowMeters = tiles.length > 0 && tiles.every(({ block }) => block.type === 'meter' && block.layout === 'row');
  const [ref, group] = useTileGroup<HTMLDivElement>(allRowMeters ? 1 : Math.max(1, tiles.length), PANEL_TILE_MIN);
  // Row meters stack in a single column capped at half page width (left-aligned) on wide screens and full width at 400 px.
  const layout = { columns: allRowMeters ? 1 : tiles.length ? group.columns : 1, phone: false };
  const groupNode = (
    <motion.div
      ref={ref}
      id={id}
      data-panel-summary=""
      variants={cardClass}
      custom={delay}
      className={ACC_TILE_GROUP}
      style={{ gridTemplateColumns: `repeat(${layout.columns}, minmax(0, 1fr))` }}
    >
      {leads.map(({ block, index }, i) => (
        <NoticeLead key={index} id={`${blocksId}-${index}`} block={block} blockAction={blockAction} corners={groupLeadStackCornerClass(i, leads.length, tiles.length, layout)} />
      ))}
      {tiles.map(({ block, index }, i) => {
        const corners = groupCornerClass(i, tiles.length, layout, false, leads.length > 0);
        if (block.type === 'meter') {
          return block.layout === 'row' ? (
            <MeterRowCard key={index} id={`${blocksId}-${index}`} block={block} corners={corners} />
          ) : (
            <MeterTile key={index} id={`${blocksId}-${index}`} block={block} corners={corners} openTab={openTab} />
          );
        }
        return <KvTile key={index} id={`${blocksId}-${index}`} block={block} blockAction={blockAction} corners={corners} />;
      })}
    </motion.div>
  );
  return allRowMeters ? <div className="w-full md:max-w-[50%]">{groupNode}</div> : groupNode;
};

// ── Scorecards ───────────────────────────────────────────────────────────────────────────────────────────────────

const SEGMENT_TONE_COLOR: Record<PanelScorecardSegmentTone, string> = {
  positive: 'var(--sys-color-positive)',
  accent: 'var(--sys-color-accent-fixed)',
  warning: 'var(--sys-color-warning)',
  error: 'var(--sys-color-error)',
  neutral: 'var(--sys-color-outline)',
};

const ScorecardSegmentsBar: React.FC<{ id: string; label: string; segments: readonly PanelScorecardSegment[] }> = ({
  id,
  label,
  segments,
}) => {
  const total = segments.reduce((sum, seg) => sum + Math.max(0, seg.value), 0);
  return (
    <div id={`${id}-segments`} data-scorecard-segments="" className="mt-3 flex min-w-0 flex-col gap-2 max-sm:mt-2">
      <div
        role="img"
        aria-label={`${label}: ${segments.map((s) => `${s.label} ${s.detail ?? s.value}`).join(', ')}`}
        className="flex h-2 w-full overflow-hidden rounded-full"
        style={{ background: VIZ_INK.track }}
      >
        {total > 0 &&
          segments.map((seg, idx) => {
            const pct = (Math.max(0, seg.value) / total) * 100;
            if (pct <= 0) return null;
            const tone: PanelScorecardSegmentTone = seg.tone ?? 'neutral';
            return (
              <span
                key={`${seg.label}-${idx}`}
                data-segment-tone={tone}
                className="h-full transition-[width] duration-300 ease-standard motion-reduce:transition-none"
                style={{ width: `${pct}%`, backgroundColor: SEGMENT_TONE_COLOR[tone] }}
              />
            );
          })}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 body-small tabular-nums text-ui-on-surface-variant sm:gap-x-4">
        {segments.map((seg, idx) => {
          const tone: PanelScorecardSegmentTone = seg.tone ?? 'neutral';
          return (
            <span key={`${seg.label}-${idx}`} data-segment-legend={tone} className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span
                aria-hidden
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: SEGMENT_TONE_COLOR[tone] }}
              />
              <span className="text-ui-on-surface">{seg.label}</span>
              <span>{seg.detail ?? seg.value.toLocaleString('en-US')}</span>
            </span>
          );
        })}
      </div>
    </div>
  );
};

const ScorecardComparisonBar: React.FC<{ id: string; comparison: PanelScorecardComparison }> = ({
  id,
  comparison,
}) => {
  const value = Math.max(0, comparison.value);
  const reference = Math.max(0, comparison.reference);
  const hasRef = reference > 0;
  const pct = hasRef ? Math.round((value / reference) * 100) : value > 0 ? 100 : 0;
  const isOverflow = (hasRef && value > reference) || (!hasRef && value > 0);
  const basePct = hasRef ? (isOverflow ? (reference / value) * 100 : Math.min(100, (value / reference) * 100)) : 0;
  const overflowPct = isOverflow ? (hasRef ? ((value - reference) / value) * 100 : 100) : 0;
  const subtext = comparison.detail ?? `${pct}%`;

  return (
    <div id={`${id}-comparison`} data-scorecard-comparison="" className="mt-3 flex min-w-0 flex-col gap-1.5 border-t border-ui-on-surface-low pt-3 max-sm:mt-2.5 max-sm:pt-2.5">
      <span data-comparison-label="" className="body-small text-ui-on-surface break-words">
        {comparison.label}
      </span>
      <div
        role="progressbar"
        aria-label={comparison.label}
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={Math.max(100, pct)}
        className="relative flex h-2 w-full overflow-hidden rounded-full"
        style={{ background: VIZ_INK.track }}
      >
        {basePct > 0 && (
          <span
            data-comparison-base=""
            className="h-full transition-[width] duration-300 ease-standard motion-reduce:transition-none"
            style={{ width: `${basePct}%`, backgroundColor: VIZ_INK.accent }}
          />
        )}
        {overflowPct > 0 && (
          <span
            data-comparison-overflow=""
            className={cn(
              'h-full transition-[width] duration-300 ease-standard motion-reduce:transition-none',
              basePct > 0 && 'border-s-2 border-ui-surface',
            )}
            style={{ width: `${overflowPct}%`, backgroundColor: 'var(--sys-color-warning)' }}
          />
        )}
      </div>
      <span
        data-comparison-pct=""
        className={cn(
          'body-small tabular-nums',
          isOverflow ? 'font-medium text-ui-on-surface' : 'text-ui-on-surface-variant',
        )}
      >
        {subtext}
      </span>
    </div>
  );
};

/**
 * A scorecards block drawn through `StatusCards` (`StatusCard frame="cell"`), the same owner as pinned extension
 * modules on Home: Display M figure, Body S title, inline warning/error status mark, optional figure drill link when
 * `item.tab` names another tab, optional sparkline, optional horizontal split bar (`segments`), and optional
 * reference progress bar (`comparison`) in `Status.body`.
 */
const PanelScorecardsSection: React.FC<{
  id: string;
  block: ScorecardsBlockType;
  defaultTitle?: string;
  delay: number;
  openTab?: PanelTabLinkFor;
  headerEnd?: React.ReactNode;
  bare?: boolean;
}> = ({
  id,
  block,
  defaultTitle,
  delay,
  openTab,
  headerEnd,
  bare = false,
}) => {
  const statuses: Status[] = block.items.map((item, i) => {
    const tone = toneOf(item.tone);
    const markTone = tone === 'error' ? 'error' : tone === 'warning' ? 'warning' : undefined;
    const { value, unit } = stripRedundantFigureUnit(item.label, cellText(item.value), item.unit);
    const fullValue = `${value}${unit ? ` ${unit}` : ''}`;
    const hasSegments = Boolean(item.segments && item.segments.length > 0);
    const detail = !hasSegments && item.detail ? sanitizeRedundantSubtext(item.label, fullValue, item.detail) : undefined;
    const link = item.tab && openTab ? (openTab(item.tab) ?? undefined) : undefined;
    const primaryBody = hasSegments ? (
      <ScorecardSegmentsBar id={`${id}-item-${i}`} label={item.label} segments={item.segments!} />
    ) : item.sparkline && item.sparkline.length >= 2 ? (
      <VizSparkline className="mt-3 max-sm:mt-1.5" height={24} values={item.sparkline} min={0} points={item.points} label={`${item.label}: ${fullValue}`} />
    ) : null;
    const comparisonBody = item.comparison ? (
      <ScorecardComparisonBar id={`${id}-item-${i}`} comparison={item.comparison} />
    ) : null;
    const body =
      primaryBody || comparisonBody ? (
        <>
          {primaryBody}
          {comparisonBody}
        </>
      ) : undefined;
    return {
      id: `${id}-item-${i}`,
      title: item.label,
      value,
      ...(unit ? { unit } : {}),
      ...(detail ? { detail } : {}),
      ...(markTone ? { mark: <PageStatusMark id={`${id}-item-${i}-mark`} tone={markTone} label="" /> } : {}),
      ...(link ? { link } : {}),
      ...(body ? { body } : {}),
    };
  });
  const hasRichBody = block.items.some((item) => Boolean((item.segments && item.segments.length > 0) || item.comparison));
  const grid = (
    <motion.div data-block="scorecards" variants={cardClass} custom={delay}>
      <StatusCards statuses={statuses} compactNarrow={!hasRichBody} />
    </motion.div>
  );
  if (bare) return grid;
  const title = block.title ?? defaultTitle;
  return title ? (
    <Section id={id} title={title} end={headerEnd} delay={delay}>
      {grid}
    </Section>
  ) : (
    <section id={id}>{grid}</section>
  );
};

// ── Connections ──────────────────────────────────────────────────────────────────────────────────────────────────

const MAX_INLINE_AVAILABLE = 4;

const CONNECTION_STATE_LABEL: Record<PanelConnectionState, string> = {
  connected: ACC_PANEL_CONNECTION_CONNECTED,
  available: ACC_PANEL_CONNECTION_AVAILABLE,
  warning: ACC_PANEL_CONNECTION_WARNING,
  error: ACC_PANEL_CONNECTION_ERROR,
};

/**
 * Edge strokes follow the Fleet map active blue (`--acc-map-stage-4`):
 * solid blue signals a working connection, amber/red mark anomalies, and muted dashed ink marks available targets.
 */
export const CONNECTION_EDGE_STROKE: Record<PanelConnectionState, { stroke: string; width: number; dash?: string; opacity: number }> = {
  connected: { stroke: 'var(--acc-map-stage-4)', width: 2, opacity: 0.9 },
  warning: { stroke: 'var(--sys-color-warning)', width: 2, opacity: 0.95 },
  error: { stroke: 'var(--sys-color-error)', width: 2, opacity: 0.95 },
  available: { stroke: VIZ_INK.baseline, width: 1.5, dash: VIZ_DASH.plan, opacity: 0.55 },
};

const nodeStateOf = (node: PanelConnectionNode): PanelConnectionState => node.state ?? 'connected';

type IndexedConnectionNode = { node: PanelConnectionNode; index: number };
type LogicalConnectionEdge = {
  key: string;
  sourceIndex?: number;
  targetIndex?: number;
  via?: boolean;
  state: PanelConnectionState;
};
type ConnectionEdge = LogicalConnectionEdge & { x1: number; y1: number; x2: number; y2: number };
type ConnectionHoverTarget = { role: 'source'; index: number } | { role: 'via' } | { role: 'target'; index: number };
type NodeHighlight = 'none' | 'direct' | 'connected' | 'dimmed';

const deriveDirectEdgeState = (src: PanelConnectionNode, tgt: PanelConnectionNode): PanelConnectionState => {
  const s = nodeStateOf(src);
  const t = nodeStateOf(tgt);
  if (s === 'available' || t === 'available') return 'available';
  if (s === 'error' || t === 'error') return 'error';
  if (s === 'warning' || t === 'warning') return 'warning';
  return 'connected';
};

const partitionConnectionNodes = (nodes: readonly PanelConnectionNode[], expanded: boolean) => {
  const active: IndexedConnectionNode[] = [];
  const avail: IndexedConnectionNode[] = [];
  nodes.forEach((node, index) => {
    if (nodeStateOf(node) === 'available') avail.push({ node, index });
    else active.push({ node, index });
  });
  const shownAvail = expanded ? avail : avail.slice(0, MAX_INLINE_AVAILABLE);
  return {
    visible: [...active, ...shownAvail],
    hiddenAvailableCount: Math.max(0, avail.length - MAX_INLINE_AVAILABLE),
    hasConnected: active.length > 0,
    hasAvailable: avail.length > 0,
  };
};

const bezierPath = (e: ConnectionEdge): string => {
  const cx = (e.x1 + e.x2) / 2;
  return `M ${e.x1.toFixed(1)} ${e.y1.toFixed(1)} C ${cx.toFixed(1)} ${e.y1.toFixed(1)}, ${cx.toFixed(1)} ${e.y2.toFixed(1)}, ${e.x2.toFixed(1)} ${e.y2.toFixed(1)}`;
};

const ConnectionNodeCard: React.FC<{
  id: string;
  node: PanelConnectionNode;
  role: 'source' | 'via' | 'target';
  fallbackIcon: string;
  highlight: NodeHighlight;
  onHighlightStart: () => void;
  onHighlightEnd: () => void;
  nodeRef: (el: HTMLDivElement | null) => void;
  blockAction?: PanelBlockActionFor;
}> = ({ id, node, role, fallbackIcon, highlight, onHighlightStart, onHighlightEnd, nodeRef, blockAction }) => {
  const state = nodeStateOf(node);
  const available = state === 'available';
  // The solid blue connection line already signals a working connection; only anomalies take a dot.
  const anomalyTone = state === 'warning' || state === 'error' ? state : undefined;
  const showMetricInline = role !== 'via' && !available && Boolean(node.metric);
  const secondary =
    role === 'via' && node.metric
      ? [node.detail, node.metric].filter(Boolean).join(', ')
      : node.detail || (available ? ACC_PANEL_CONNECTION_AVAILABLE : undefined);
  const hasAction = Boolean(node.action && blockAction?.(node.action));
  const hasInteractiveChild = Boolean(node.link || hasAction);
  const surfaceClass = available
    ? cn(
        'bg-ui-surface outline-1 outline-dashed -outline-offset-1',
        highlight === 'dimmed'
          ? 'outline-ui-on-surface-low opacity-30'
          : highlight === 'direct' || highlight === 'connected'
            ? 'outline-ui-on-surface-variant opacity-100'
            : 'outline-ui-on-surface-low opacity-75',
      )
    : cn(
        ACC_CARD_INSET_FILL,
        highlight === 'direct' ? 'ring-1 ring-inset ring-ui-on-surface-variant' : ACC_CARD_EDGE,
        highlight === 'dimmed' ? 'opacity-30' : 'opacity-100',
      );
  return (
    <div
      ref={nodeRef}
      id={id}
      tabIndex={hasInteractiveChild ? undefined : 0}
      data-connection-node={role}
      data-connection-state={state}
      data-connection-highlight={highlight === 'none' ? undefined : highlight === 'dimmed' ? 'dimmed' : 'active'}
      onPointerEnter={onHighlightStart}
      onPointerLeave={onHighlightEnd}
      onFocus={onHighlightStart}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onHighlightEnd();
      }}
      className={cn(
        'relative z-10 flex min-w-0 flex-col gap-1.5 rounded-medium px-3 py-2.5 transition-[opacity,box-shadow] duration-short3 ease-standard motion-reduce:transition-none',
        ACC_ROW_FOCUS,
        surfaceClass,
      )}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span className={cn('flex size-5 shrink-0 items-center justify-center', available && 'opacity-60')}>
          {node.icon ? (
            <ExtensionMark icon={node.icon} size={18} />
          ) : (
            <Icon size={18} className="text-ui-on-surface-variant">
              {fallbackIcon}
            </Icon>
          )}
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-w-0 items-center justify-between gap-3">
            <TruncatedText
              text={node.label}
              focusable={false}
              className={cn('body-medium font-medium', available ? 'text-ui-on-surface-variant' : 'text-ui-on-surface')}
            />
            {(anomalyTone || showMetricInline) && (
              <span className="flex shrink-0 items-center gap-1.5">
                {anomalyTone && <ToneDot tone={anomalyTone} />}
                {showMetricInline && (
                  <span
                    className="body-small whitespace-nowrap tabular-nums text-ui-on-surface"
                    aria-label={`${CONNECTION_STATE_LABEL[state]}: ${node.metric}`}
                  >
                    {node.metric}
                  </span>
                )}
              </span>
            )}
          </div>
          {secondary && <TruncatedText text={secondary} focusable={false} className="body-small text-ui-on-surface-variant" />}
        </div>
      </div>
      {hasInteractiveChild && (
        <div className="flex flex-wrap items-center justify-end gap-2 ps-7">
          {node.link && <LinkOut id={`${id}-link`} link={node.link} />}
          <BlockAction id={`${id}-action`} action={node.action} blockAction={blockAction} />
        </div>
      )}
    </div>
  );
};

/**
 * Left-to-right routing pipeline (`sources[] -> optional via -> targets[]`) with SVG bezier curves colored by node
 * state: solid Fleet map blue (`--acc-map-stage-4`) for connected, status ink for warning/error, muted dashed ink for
 * available. Node columns size dynamically to show full labels wherever room allows, and hovering or focusing any node
 * highlights its connections and dims the rest.
 */
const PanelConnectionsSection: React.FC<{
  id: string;
  block: ConnectionsBlockType;
  defaultTitle?: string;
  delay: number;
  blockAction?: PanelBlockActionFor;
  headerEnd?: React.ReactNode;
  bare?: boolean;
}> = ({ id, block, defaultTitle, delay, blockAction, headerEnd, bare = false }) => {
  const [expandedSources, setExpandedSources] = useState(false);
  const [expandedTargets, setExpandedTargets] = useState(false);
  const [hovered, setHovered] = useState<ConnectionHoverTarget | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const sourceEls = useRef<Map<number, HTMLDivElement>>(new Map());
  const viaEl = useRef<HTMLDivElement | null>(null);
  const targetEls = useRef<Map<number, HTMLDivElement>>(new Map());
  const [edges, setEdges] = useState<ConnectionEdge[]>([]);

  const sourcePart = useMemo(() => partitionConnectionNodes(block.sources, expandedSources), [block.sources, expandedSources]);
  const targetPart = useMemo(() => partitionConnectionNodes(block.targets, expandedTargets), [block.targets, expandedTargets]);
  const hasConnected = sourcePart.hasConnected || targetPart.hasConnected;
  const hasAvailable = sourcePart.hasAvailable || targetPart.hasAvailable;
  const sourcesHaveIcons = useMemo(() => block.sources.some((s) => Boolean(s.icon)), [block.sources]);
  const sourceFallbackIcon = sourcesHaveIcons ? 'cable' : 'smart_toy';
  const targetFallbackIcon = sourcesHaveIcons ? 'smart_toy' : 'cable';

  const logicalEdges = useMemo<LogicalConnectionEdge[]>(() => {
    const next: LogicalConnectionEdge[] = [];
    if (block.via) {
      const viaState = nodeStateOf(block.via);
      for (const { node: src, index: si } of sourcePart.visible) {
        const srcState = nodeStateOf(src);
        const edgeState: PanelConnectionState =
          srcState === 'available' ? 'available' : viaState === 'error' || viaState === 'warning' ? viaState : srcState;
        next.push({ key: `s-${si}-v`, sourceIndex: si, via: true, state: edgeState });
      }
      for (const { node: tgt, index: ti } of targetPart.visible) {
        const tgtState = nodeStateOf(tgt);
        const edgeState: PanelConnectionState = tgtState === 'available' ? 'available' : viaState === 'error' ? 'error' : tgtState;
        next.push({ key: `v-t-${ti}`, targetIndex: ti, via: true, state: edgeState });
      }
      return next;
    }
    const visibleSourceIds = new Set(sourcePart.visible.map((s) => s.index));
    const visibleTargetIds = new Set(targetPart.visible.map((t) => t.index));
    if (block.edges !== undefined) {
      for (const e of block.edges) {
        if (!visibleSourceIds.has(e.source) || !visibleTargetIds.has(e.target)) continue;
        const src = block.sources[e.source];
        const tgt = block.targets[e.target];
        if (!src || !tgt) continue;
        next.push({
          key: `s-${e.source}-t-${e.target}`,
          sourceIndex: e.source,
          targetIndex: e.target,
          state: e.state ?? deriveDirectEdgeState(src, tgt),
        });
      }
      return next;
    }
    for (const { node: src, index: si } of sourcePart.visible) {
      for (const { node: tgt, index: ti } of targetPart.visible) {
        next.push({
          key: `s-${si}-t-${ti}`,
          sourceIndex: si,
          targetIndex: ti,
          state: deriveDirectEdgeState(src, tgt),
        });
      }
    }
    return next;
  }, [block.sources, block.via, block.targets, block.edges, sourcePart.visible, targetPart.visible]);

  const highlightSets = useMemo(() => {
    if (!hovered) return null;
    const activeEdges = new Set<string>();
    const activeSources = new Set<number>();
    const activeTargets = new Set<number>();
    let activeVia = false;

    if (block.via) {
      if (hovered.role === 'source') {
        activeSources.add(hovered.index);
        activeVia = true;
        for (const e of logicalEdges) {
          if (e.sourceIndex === hovered.index) activeEdges.add(e.key);
        }
        const targetEdges = logicalEdges.filter((e) => e.targetIndex !== undefined);
        const connectedTargetEdges = targetEdges.filter((e) => e.state !== 'available');
        const chosen = connectedTargetEdges.length > 0 ? connectedTargetEdges : targetEdges;
        for (const e of chosen) {
          activeEdges.add(e.key);
          if (e.targetIndex !== undefined) activeTargets.add(e.targetIndex);
        }
      } else if (hovered.role === 'target') {
        activeTargets.add(hovered.index);
        activeVia = true;
        for (const e of logicalEdges) {
          if (e.targetIndex === hovered.index) activeEdges.add(e.key);
        }
        const sourceEdges = logicalEdges.filter((e) => e.sourceIndex !== undefined);
        const connectedSourceEdges = sourceEdges.filter((e) => e.state !== 'available');
        const chosen = connectedSourceEdges.length > 0 ? connectedSourceEdges : sourceEdges;
        for (const e of chosen) {
          activeEdges.add(e.key);
          if (e.sourceIndex !== undefined) activeSources.add(e.sourceIndex);
        }
      } else {
        activeVia = true;
        const connectedEdges = logicalEdges.filter((e) => e.state !== 'available');
        const chosen = connectedEdges.length > 0 ? connectedEdges : logicalEdges;
        for (const e of chosen) {
          activeEdges.add(e.key);
          if (e.sourceIndex !== undefined) activeSources.add(e.sourceIndex);
          if (e.targetIndex !== undefined) activeTargets.add(e.targetIndex);
        }
      }
    } else if (hovered.role === 'source') {
      activeSources.add(hovered.index);
      for (const e of logicalEdges) {
        if (e.sourceIndex === hovered.index) {
          activeEdges.add(e.key);
          if (e.targetIndex !== undefined) activeTargets.add(e.targetIndex);
        }
      }
    } else if (hovered.role === 'target') {
      activeTargets.add(hovered.index);
      for (const e of logicalEdges) {
        if (e.targetIndex === hovered.index) {
          activeEdges.add(e.key);
          if (e.sourceIndex !== undefined) activeSources.add(e.sourceIndex);
        }
      }
    }
    return { activeEdges, activeSources, activeVia, activeTargets };
  }, [hovered, block.via, logicalEdges]);

  const highlightFor = (role: 'source' | 'via' | 'target', index?: number): NodeHighlight => {
    if (!hovered || !highlightSets) return 'none';
    if (role === 'via') {
      if (hovered.role === 'via') return 'direct';
      return highlightSets.activeVia ? 'connected' : 'dimmed';
    }
    if (role === 'source' && index !== undefined) {
      if (hovered.role === 'source' && hovered.index === index) return 'direct';
      return highlightSets.activeSources.has(index) ? 'connected' : 'dimmed';
    }
    if (role === 'target' && index !== undefined) {
      if (hovered.role === 'target' && hovered.index === index) return 'direct';
      return highlightSets.activeTargets.has(index) ? 'connected' : 'dimmed';
    }
    return 'dimmed';
  };

  const computeEdges = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    const box = root.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return;
    const rightMid = (el: HTMLDivElement) => {
      const r = el.getBoundingClientRect();
      return { x: r.right - box.left, y: r.top + r.height / 2 - box.top };
    };
    const leftMid = (el: HTMLDivElement) => {
      const r = el.getBoundingClientRect();
      return { x: r.left - box.left, y: r.top + r.height / 2 - box.top };
    };
    const via = block.via ? viaEl.current : null;
    const viaLeft = via ? leftMid(via) : null;
    const viaRight = via ? rightMid(via) : null;
    const next: ConnectionEdge[] = [];
    for (const edge of logicalEdges) {
      if (edge.via) {
        if (edge.sourceIndex !== undefined && viaLeft) {
          const sEl = sourceEls.current.get(edge.sourceIndex);
          if (!sEl) continue;
          const p1 = rightMid(sEl);
          next.push({ ...edge, x1: p1.x, y1: p1.y, x2: viaLeft.x, y2: viaLeft.y });
        } else if (edge.targetIndex !== undefined && viaRight) {
          const tEl = targetEls.current.get(edge.targetIndex);
          if (!tEl) continue;
          const p2 = leftMid(tEl);
          next.push({ ...edge, x1: viaRight.x, y1: viaRight.y, x2: p2.x, y2: p2.y });
        }
      } else if (edge.sourceIndex !== undefined && edge.targetIndex !== undefined) {
        const sEl = sourceEls.current.get(edge.sourceIndex);
        const tEl = targetEls.current.get(edge.targetIndex);
        if (!sEl || !tEl) continue;
        const p1 = rightMid(sEl);
        const p2 = leftMid(tEl);
        next.push({ ...edge, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
      }
    }
    setEdges(next);
  }, [block.via, logicalEdges]);

  useLayoutEffect(() => {
    computeEdges();
    const root = rootRef.current;
    if (!root || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(computeEdges);
    ro.observe(root);
    return () => ro.disconnect();
  }, [computeEdges]);

  useEffect(() => {
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    if (!fonts?.ready) return;
    let cancelled = false;
    void fonts.ready.then(() => {
      if (!cancelled) computeEdges();
    });
    return () => {
      cancelled = true;
    };
  }, [computeEdges]);

  // Draw highlighted edges last so active curves paint cleanly above dimmed ones.
  const orderedEdges = useMemo(() => {
    if (!highlightSets) return edges;
    const dimmed: ConnectionEdge[] = [];
    const active: ConnectionEdge[] = [];
    for (const e of edges) {
      if (highlightSets.activeEdges.has(e.key)) active.push(e);
      else dimmed.push(e);
    }
    return [...dimmed, ...active];
  }, [edges, highlightSets]);

  const card = (
    <SectionCard id={`${id}-card`} data-block="connections">
      <div className="flex flex-col gap-4" role="group" aria-label={block.title || ACC_PANEL_CONNECTIONS_ARIA}>
        {hasConnected && hasAvailable && (
          <div className="flex flex-wrap items-center justify-end gap-4 body-small text-ui-on-surface-variant">
            <span className="inline-flex items-center gap-1.5">
              <svg aria-hidden width="18" height="8" viewBox="0 0 18 8">
                <line x1="0" y1="4" x2="18" y2="4" stroke={CONNECTION_EDGE_STROKE.connected.stroke} strokeWidth="2" strokeLinecap="round" />
              </svg>
              {ACC_PANEL_CONNECTION_CONNECTED}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <svg aria-hidden width="18" height="8" viewBox="0 0 18 8">
                <line x1="0" y1="4" x2="18" y2="4" stroke={VIZ_INK.baseline} strokeWidth="1.5" strokeDasharray={VIZ_DASH.plan} opacity="0.65" />
              </svg>
              {ACC_PANEL_CONNECTION_AVAILABLE}
            </span>
          </div>
        )}
        <div
          ref={rootRef}
          className="relative flex flex-col gap-4 md:flex-row md:items-center md:justify-between md:gap-12 lg:gap-16"
          onPointerLeave={() => setHovered(null)}
        >
          {orderedEdges.length > 0 && (
            <svg aria-hidden className="pointer-events-none absolute inset-0 size-full overflow-visible max-md:hidden">
              {orderedEdges.map((edge) => {
                const style = CONNECTION_EDGE_STROKE[edge.state];
                const isActive = highlightSets ? highlightSets.activeEdges.has(edge.key) : null;
                const opacity = isActive === null ? style.opacity : isActive ? 1 : 0.14;
                const strokeWidth = isActive === true ? style.width + 0.75 : style.width;
                const dotRadius = isActive === true ? 3.5 : isActive === false ? 2.5 : 3;
                return (
                  <g
                    key={edge.key}
                    data-connection-edge={edge.state}
                    data-connection-highlight={isActive === null ? undefined : isActive ? 'active' : 'dimmed'}
                    className="transition-opacity duration-short3 ease-standard motion-reduce:transition-none"
                    style={{ opacity }}
                  >
                    <path
                      d={bezierPath(edge)}
                      fill="none"
                      stroke={style.stroke}
                      strokeWidth={strokeWidth}
                      strokeDasharray={style.dash}
                      strokeLinecap="round"
                    />
                    <circle cx={edge.x1} cy={edge.y1} r={dotRadius} fill={style.stroke} />
                    <circle cx={edge.x2} cy={edge.y2} r={dotRadius} fill={style.stroke} />
                  </g>
                );
              })}
            </svg>
          )}
          <div className="flex min-w-0 flex-col gap-2.5 md:shrink md:basis-auto md:grow-0">
            {sourcePart.visible.map(({ node: src, index }, i) => (
              <ConnectionNodeCard
                key={`${src.label}-${index}`}
                id={`${id}-source-${i}`}
                node={src}
                role="source"
                fallbackIcon={sourceFallbackIcon}
                highlight={highlightFor('source', index)}
                onHighlightStart={() => setHovered({ role: 'source', index })}
                onHighlightEnd={() => setHovered((cur) => (cur?.role === 'source' && cur.index === index ? null : cur))}
                nodeRef={(el) => {
                  if (el) sourceEls.current.set(index, el);
                  else sourceEls.current.delete(index);
                }}
                blockAction={blockAction}
              />
            ))}
            {sourcePart.hiddenAvailableCount > 0 && (
              <div className="pt-1">
                <Button id={`${id}-toggle-available-sources`} variant="text" size="ui-small" onClick={() => setExpandedSources((v) => !v)}>
                  {expandedSources ? ACC_PANEL_CONNECTIONS_SHOW_LESS : ACC_PANEL_CONNECTIONS_SHOW_MORE}
                </Button>
              </div>
            )}
          </div>
          {block.via && (
            <>
              <div className="flex justify-center md:hidden" aria-hidden>
                <Icon size={18} className="text-ui-on-surface-variant">
                  arrow_downward
                </Icon>
              </div>
              <div className="flex min-w-0 flex-col md:shrink md:basis-auto md:grow-0">
                <ConnectionNodeCard
                  id={`${id}-via`}
                  node={block.via}
                  role="via"
                  fallbackIcon="hub"
                  highlight={highlightFor('via')}
                  onHighlightStart={() => setHovered({ role: 'via' })}
                  onHighlightEnd={() => setHovered((cur) => (cur?.role === 'via' ? null : cur))}
                  nodeRef={(el) => {
                    viaEl.current = el;
                  }}
                  blockAction={blockAction}
                />
              </div>
            </>
          )}
          <div className="flex justify-center md:hidden" aria-hidden>
            <Icon size={18} className="text-ui-on-surface-variant">
              arrow_downward
            </Icon>
          </div>
          <div className="flex min-w-0 flex-col gap-2.5 md:shrink md:basis-auto md:grow-0">
            {targetPart.visible.map(({ node: tgt, index }, i) => (
              <ConnectionNodeCard
                key={`${tgt.label}-${index}`}
                id={`${id}-target-${i}`}
                node={tgt}
                role="target"
                fallbackIcon={targetFallbackIcon}
                highlight={highlightFor('target', index)}
                onHighlightStart={() => setHovered({ role: 'target', index })}
                onHighlightEnd={() => setHovered((cur) => (cur?.role === 'target' && cur.index === index ? null : cur))}
                nodeRef={(el) => {
                  if (el) targetEls.current.set(index, el);
                  else targetEls.current.delete(index);
                }}
                blockAction={blockAction}
              />
            ))}
            {targetPart.hiddenAvailableCount > 0 && (
              <div className="pt-1">
                <Button id={`${id}-toggle-available`} variant="text" size="ui-small" onClick={() => setExpandedTargets((v) => !v)}>
                  {expandedTargets ? ACC_PANEL_CONNECTIONS_SHOW_LESS : ACC_PANEL_CONNECTIONS_SHOW_MORE}
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </SectionCard>
  );
  if (bare) return card;
  const title = block.title ?? defaultTitle;
  return title ? (
    <Section id={id} title={title} end={headerEnd} delay={delay}>
      {card}
    </Section>
  ) : (
    <motion.section id={id} variants={cardClass} custom={delay}>
      {card}
    </motion.section>
  );
};

// ── Tables ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** A row and its place in the extension's rows. */
type PanelRowItem = { r: number; cells: readonly PanelCell[] };

/** Words longer than this take the room the other columns leave (a cause, a message) and end in an ellipsis. */
const PANEL_FILL_CHARS = 40;
/** A column of words longer than this may narrow and end in an ellipsis; shorter words, times and figures never do. */
const PANEL_SHRINK_CHARS = 24;
/** The filling column's words: up to two Body M lines, then an ellipsis. */
const PANEL_FILL_TEXT = 'line-clamp-2 min-w-0 break-words';
/** The least the first column (the row's name) keeps when the table is short of room, px. */
const PANEL_NAME_FLOOR = 160;
/**
 * The least the filling column keeps, px: about 50 characters over its two lines, so the names narrow first; at 1024px
 * with the nav open a six-column table still fits without scrolling sideways.
 */
const PANEL_FILL_FLOOR = 184;

/** Severity order for state columns when sorting extension tables. */
const PANEL_STATE_RANK: Readonly<Record<string, number>> = {
  ERROR: 6,
  FAILED: 6,
  STUCK: 5,
  WARNING: 5,
  RUNNING: 4,
  ACTIVE: 4,
  WAITING: 3,
  IDLE: 2,
  DONE: 1,
};

const COMPACT_DURATION_RE = /^(?:<\s*1m|(?:(\d+)d\s*)?(?:(\d+)h\s*)?(?:(\d+)m)?(?:(\d+)s)?)$/i;
const COMPACT_METRIC_RE = /^\$?(-?\d[\d,]*(?:\.\d+)?)\s*([KMB%])?$/i;

/**
 * Parses a panel table cell into a sortable primitive: numbers, abbreviated quantities (`140.3M`, `22.2K`, `85%`),
 * compact durations (`<1m`, `42m`, `2h15m`), or state severity; missing markers (`-`, `?`) return null so they stay last.
 */
function parsePanelSortValue(cell: PanelCell | undefined, colLabel: string): number | string | null {
  if (cell === undefined || cell === null) return null;
  if (typeof cell === 'number') return Number.isFinite(cell) ? cell : null;
  const trimmed = cell.trim();
  if (!trimmed || trimmed === '-' || trimmed === '?' || trimmed === '—') return null;

  const upper = trimmed.toUpperCase();
  if (colLabel.trim().toLowerCase() === 'state' && upper in PANEL_STATE_RANK) {
    return PANEL_STATE_RANK[upper];
  }

  if (trimmed === '<1m' || trimmed === '< 1m') return 30;
  if (trimmed === '<1s' || trimmed === '< 1s') return 0.5;
  const dur = COMPACT_DURATION_RE.exec(trimmed);
  if (dur && (dur[1] || dur[2] || dur[3] || dur[4])) {
    const days = Number(dur[1] ?? 0);
    const hours = Number(dur[2] ?? 0);
    const mins = Number(dur[3] ?? 0);
    const secs = Number(dur[4] ?? 0);
    return days * 86400 + hours * 3600 + mins * 60 + secs;
  }

  const num = COMPACT_METRIC_RE.exec(trimmed);
  if (num) {
    const base = Number(num[1].replace(/,/g, ''));
    if (Number.isFinite(base)) {
      const suffix = (num[2] ?? '').toUpperCase();
      const mult = suffix === 'B' ? 1e9 : suffix === 'M' ? 1e6 : suffix === 'K' ? 1e3 : 1;
      return base * mult;
    }
  }
  return trimmed.toLowerCase();
}

const isDescendingFirstColumn = (label: string, numeric: boolean): boolean => {
  if (numeric) return true;
  const low = label.trim().toLowerCase();
  return (
    low === 'state' ||
    low.includes('token') ||
    low === 'total' ||
    low === 'sessions' ||
    low === 'on task' ||
    low === 'idle for'
  );
};

/**
 * The shared table's columns for an extension's table: figures right-aligned and never cut; the first column (the row's
 * name) and long words may narrow to an ellipsis before the table scrolls sideways; the longest words after the first
 * column fill. When `block.sortable` is true, every data column sorts ascending and descending.
 */
function panelColumns(block: TableBlock, withActions: boolean, withLinks: boolean): TableColumn<PanelRowItem>[] {
  const lengths = block.columns.map((_, c) => block.rows.map((row) => String(cellText(row[c])).length));
  const numeric = block.columns.map((_, c) => block.rows.length > 0 && block.rows.every((row) => typeof row[c] === 'number'));
  const longest = lengths.map((l) => Math.max(0, ...l));
  let fill = -1;
  longest.forEach((n, c) => {
    if (c > 0 && !numeric[c] && n > PANEL_FILL_CHARS && (fill < 0 || n > longest[fill])) fill = c;
  });
  const sortable = block.sortable === true;
  const columns: TableColumn<PanelRowItem>[] = block.columns.map((label, c) => {
    const sortProps = sortable
      ? {
          value: (row: PanelRowItem) => parsePanelSortValue(row.cells[c], label),
          descendingFirst: isDescendingFirstColumn(label, numeric[c]),
        }
      : {};
    const base = { key: `c${c}`, label, numeric: numeric[c], ...sortProps };
    if (c === fill) return { ...base, fill: true, floor: PANEL_FILL_FLOOR };
    if (!numeric[c] && (c === 0 || longest[c] > PANEL_SHRINK_CHARS)) return { ...base, shrink: true, ...(c === 0 ? { floor: PANEL_NAME_FLOOR } : {}) };
    return base;
  });
  if (withActions) columns.push({ key: 'actions', label: ACC_PANEL_ROW_ACTIONS_COLUMN, numeric: true, fixed: true });
  if (withLinks) columns.push({ key: 'link', label: <span className="sr-only">{ACC_PANEL_ROW_LINK_COLUMN}</span>, name: ACC_PANEL_ROW_LINK_COLUMN, fixed: true });
  return columns;
}

const rowKeyOf = (row: PanelRowItem) => String(row.r);
const rowShownOf = (row: PanelRowItem) => row.cells.map((c) => cellText(c)).join('\u241f');

const PanelTable: React.FC<{
  id: string;
  sortId: string;
  block: TableBlock;
  emptyText?: string;
  page?: number;
  pageSize?: number | null;
  rowAction?: PanelRowActionFor;
  openLink?: PanelRowLinkOpener;
}> = ({ id, sortId, block, emptyText = ACC_PANEL_TABLE_EMPTY, page = 0, pageSize = null, rowAction, openLink }) => {
  const [expandedKeys, setExpandedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const toggleExpanded = useCallback((rowStableKey: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(rowStableKey)) next.delete(rowStableKey);
      else next.add(rowStableKey);
      return next;
    });
  }, []);

  // Asked once per row, not again on the table's measuring pass.
  const actions = useMemo(
    () =>
      block.rows.map((row, r) => {
        const key = block.row_keys?.[r] ?? row[0];
        return block.action && rowAction && key !== undefined ? rowAction(block.action, key) : null;
      }),
    [block, rowAction],
  );
  const withActions = actions.some(Boolean);
  const links = useMemo(() => block.rows.map((_, r) => (openLink ? (block.row_links?.[r] ?? null) : null)), [block, openLink]);
  const withLinks = links.some(Boolean);
  const columns = useMemo(() => panelColumns(block, withActions, withLinks), [block, withActions, withLinks]);
  const items = useMemo(() => block.rows.map((cells, r) => ({ r, cells })), [block.rows]);
  const { tableRef, ...parts } = useTable({
    id: sortId,
    columns,
    rows: items,
    rowKey: rowKeyOf,
    measureKey: rowShownOf,
    initialSort: null,
    fitOptions: { squeeze: true },
    persistSort: block.sortable ? 'local' : 'session',
  });
  const table = { ...parts, tableRef };
  const visibleRows = useMemo(() => {
    if (!pageSize || parts.widths.measuring) return parts.rows;
    const totalPages = Math.max(1, Math.ceil(parts.rows.length / pageSize));
    const safePage = Math.min(page, totalPages - 1);
    const start = safePage * pageSize;
    return parts.rows.slice(start, start + pageSize);
  }, [parts.rows, parts.widths.measuring, pageSize, page]);

  if (block.rows.length === 0) return <p className={ACC_CARD_MUTED}>{emptyText}</p>;
  return (
    <ScrollX>
      <table ref={tableRef} id={`${id}-table`} aria-label={block.title} {...tableLayout(parts.widths)}>
        <ColGroup columns={parts.widths} />
        <TableHead id={`${id}-table`} table={table} />
        <tbody>
          {visibleRows.map(({ r, cells }, i) => {
            const action = actions[r];
            const link = links[r];
            const open = link && openLink ? () => openLink(link) : undefined;
            const stableKey = block.row_keys?.[r] ?? String(r);
            const children: readonly PanelTableChildRow[] = block.row_children?.[r] ?? [];
            const hasChildren = children.length > 0;
            const isExpanded = hasChildren && expandedKeys.has(stableKey);
            const rowBadge = block.row_badges?.[r] ?? null;
            const badgeIsAlert = Boolean(rowBadge && /\b(error|stuck)\b/i.test(rowBadge));
            const nameColIdx = block.columns[0]?.trim().toLowerCase() === 'state' && cells.length > 1 ? 1 : 0;
            const name = String(cellText(cells[nameColIdx] ?? cells[0]));
            const drawn = parts.columns.map((column) => {
              if (column.key === 'actions')
                return (
                  // `Button` sets `disabled:pointer-events-none`, so a click on a disabled button lands on this cell and
                  // would reach the row and open its link; `ROW_PRESS_GUARD` stops clicks plus Enter and Space while
                  // letting row navigation keys reach the table.
                  <DataTableCell key="actions" data-col="actions" numeric className="whitespace-nowrap" {...ROW_PRESS_GUARD}>
                    {action && (
                      <Button
                        id={`${id}-row-${r}-action`}
                        variant="outlined"
                        size="ui-small"
                        disabled={action.disabled}
                        aria-label={accPanelRowActionAria(action.label, name)}
                        onClick={action.run}
                      >
                        {action.label}
                      </Button>
                    )}
                  </DataTableCell>
                );
              if (column.key === 'link')
                return (
                  <DataTableCell key="link" data-col="link">
                    {open && (
                      <Tooltip content={accPanelRowLinkAria(name)}>
                        <button
                          type="button"
                          role="link"
                          id={`${id}-row-${r}-link`}
                          aria-label={accPanelRowLinkAria(name)}
                          onClick={(e: React.MouseEvent) => (e.stopPropagation(), open())}
                          className={cn('flex rounded-full text-ui-on-surface', ACC_ROW_FOCUS)}
                        >
                          <Icon size={20}>chevron_right</Icon>
                        </button>
                      </Tooltip>
                    )}
                  </DataTableCell>
                );
              const colIdx = Number(column.key.slice(1));
              const cell = cells[colIdx];
              const text = cellText(cell);
              const rowIcon = colIdx === 0 ? (block.row_icons?.[r] ?? null) : null;
              const rawRowTone = colIdx === 0 ? (block.row_tones?.[r] ?? null) : null;
              const rowTone = rawRowTone === 'warning' || rawRowTone === 'error' ? rawRowTone : null;
              const label = column.fill ? (
                <span className={parts.widths.measuring ? 'whitespace-nowrap' : PANEL_FILL_TEXT} title={String(text)}>
                  {text}
                </span>
              ) : column.shrink ? (
                <span className={ACC_CELL_TRUNCATE} title={String(text)}>
                  {text}
                </span>
              ) : (
                <span className={typeof cell === 'number' ? 'tabular-nums' : undefined}>{text}</span>
              );
              const badgeNode =
                colIdx === 1 && rowBadge ? (
                  <span
                    data-row-badge=""
                    className={cn(
                      'inline-flex shrink-0 items-center rounded-full px-2 py-0.5 label-small tabular-nums whitespace-nowrap',
                      ACC_CARD_INSET_FILL,
                      badgeIsAlert ? 'text-ui-error' : 'text-ui-on-surface',
                    )}
                  >
                    {rowBadge}
                  </span>
                ) : null;
              return (
                <DataTableCell
                  key={column.key}
                  data-col={column.key}
                  numeric={column.numeric}
                  className={column.fill ? 'py-2' : column.shrink ? undefined : 'whitespace-nowrap'}
                >
                  {colIdx === 0 && (hasChildren || rowIcon || rowTone) ? (
                    <span className="inline-flex min-w-0 max-w-full items-center gap-1.5">
                      {hasChildren && (
                        <Tooltip content={accPanelTableExpandRowAria(name, isExpanded)}>
                          <button
                            type="button"
                            id={`${id}-row-${r}-expand`}
                            data-row-expand={stableKey}
                            aria-expanded={isExpanded}
                            aria-label={accPanelTableExpandRowAria(name, isExpanded)}
                            onClick={(e: React.MouseEvent) => (e.stopPropagation(), toggleExpanded(stableKey))}
                            className={cn(
                              'inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-ui-on-surface',
                              ACC_ROW_FOCUS,
                            )}
                          >
                            <Icon size={16}>{isExpanded ? 'expand_more' : 'chevron_right'}</Icon>
                          </button>
                        </Tooltip>
                      )}
                      {rowIcon && <ExtensionMark icon={rowIcon} size={18} />}
                      {rowTone && <ToneDot tone={toneOf(rowTone)} />}
                      {label}
                    </span>
                  ) : badgeNode ? (
                    <span className="flex min-w-0 max-w-full flex-col items-start gap-1 sm:inline-flex sm:flex-row sm:items-center sm:gap-2">
                      {label}
                      {badgeNode}
                    </span>
                  ) : (
                    label
                  )}
                </DataTableCell>
              );
            });
            const isLastTop = i === visibleRows.length - 1;
            const parentRow = open ? (
              <DataTableRow key={stableKey} id={`${id}-row-${r}`} divider={!isLastTop || isExpanded} onClick={open} className="cursor-pointer">
                {drawn}
              </DataTableRow>
            ) : (
              <DataTableRow key={stableKey} id={`${id}-row-${r}`} divider={!isLastTop || isExpanded} hoverLayer={false}>
                {drawn}
              </DataTableRow>
            );
            if (!isExpanded) return parentRow;
            return (
              <React.Fragment key={stableKey}>
                {parentRow}
                {children.map((child, ci) => {
                  const childDepth = Math.max(1, Math.min(4, child.depth ?? 1));
                  const childTone = child.tone === 'warning' || child.tone === 'error' ? child.tone : null;
                  const isLastChild = ci === children.length - 1;
                  return (
                    <DataTableRow
                      key={`${stableKey}-child-${ci}`}
                      id={`${id}-row-${r}-child-${ci}`}
                      data-table-child-row={stableKey}
                      divider={!isLastTop || !isLastChild}
                      hoverLayer={false}
                      className={ACC_CARD_INSET_FILL}
                    >
                      {parts.columns.map((column) => {
                        if (column.key === 'actions' || column.key === 'link') {
                          return <DataTableCell key={column.key} data-col={column.key} />;
                        }
                        const colIdx = Number(column.key.slice(1));
                        const cell = child.cells[colIdx];
                        const text = cellText(cell);
                        const indentPx = colIdx === 1 ? childDepth * 16 : 0;
                        return (
                          <DataTableCell
                            key={column.key}
                            data-col={column.key}
                            numeric={column.numeric}
                            className={column.fill ? 'py-1.5' : column.shrink ? undefined : 'whitespace-nowrap'}
                          >
                            {colIdx === 0 ? (
                              <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 ps-5">
                                {child.icon && <ExtensionMark icon={child.icon} size={16} />}
                                {childTone && <ToneDot tone={toneOf(childTone)} />}
                                <span>{text}</span>
                              </span>
                            ) : (
                              <span
                                className={column.shrink ? ACC_CELL_TRUNCATE : typeof cell === 'number' ? 'tabular-nums' : undefined}
                                style={indentPx ? { paddingInlineStart: indentPx } : undefined}
                                title={String(text)}
                              >
                                {text}
                              </span>
                            )}
                          </DataTableCell>
                        );
                      })}
                    </DataTableRow>
                  );
                })}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
    </ScrollX>
  );
};

/** A table under its header (the title and its row count), on a section card; untitled, the card alone. */
const PanelTableSection: React.FC<{
  id: string;
  block: TableBlock;
  delay: number;
  headerActions?: React.ReactNode;
  storageScope?: string;
  activeRange?: string;
  bare?: boolean;
} & Pick<PanelActions, 'rowAction' | 'openLink'>> = ({
  id,
  block,
  delay,
  headerActions,
  storageScope,
  activeRange,
  bare = false,
  rowAction,
  openLink,
}) => {
  const views = block.views && block.views.length > 0 ? block.views : null;
  const rangeDrivenView =
    activeRange && views ? views.find((v) => v.id === activeRange) ?? null : null;
  const initialViewId = views
    ? (views.find((v) => v.id === block.default_view)?.id ?? views[0].id)
    : '';
  const [selectedViewId, setSelectedViewId] = useState(initialViewId);
  const [page, setPage] = useState(0);

  const activeView = rangeDrivenView ?? (views ? (views.find((v) => v.id === selectedViewId) ?? views[0]) : null);
  const activeBlock = useMemo<TableBlock>(() => {
    if (!activeView) return block;
    return {
      ...block,
      rows: activeView.rows,
      row_keys: activeView.row_keys,
      row_links: activeView.row_links,
      row_icons: activeView.row_icons,
      row_tones: activeView.row_tones,
    };
  }, [block, activeView]);

  const pageSize = block.page_size && block.page_size > 0 ? block.page_size : null;
  const totalRows = activeBlock.rows.length;
  const totalPages = pageSize ? Math.max(1, Math.ceil(totalRows / pageSize)) : 1;
  const safePage = Math.min(page, totalPages - 1);
  const sortId = storageScope
    ? `${storageScope}:${slugOf(block.title ?? 'table')}`
    : `${id}-table`;

  const handleSelectView = (viewId: string) => {
    setSelectedViewId(viewId);
    setPage(0);
  };

  const startRow = pageSize && totalRows > 0 ? safePage * pageSize + 1 : 0;
  const endRow = pageSize ? Math.min((safePage + 1) * pageSize, totalRows) : totalRows;

  const viewTabs: SubTab[] = useMemo(
    () => (views ? views.map((v) => ({ key: v.id, title: v.label })) : []),
    [views],
  );
  const currentViewTab = activeView ? viewTabs.find((t) => t.key === activeView.id) : undefined;
  const viewsId = `${id}-views`;

  const showLocalViews = viewTabs.length > 1 && !rangeDrivenView;

  const card = (
    <div className="flex min-w-0 flex-col gap-3">
      {showLocalViews && (
        <div data-table-views="" className="flex items-center justify-start">
          <SubTabs
            id={viewsId}
            label={ACC_PANEL_TABLE_VIEWS_ARIA}
            tabs={viewTabs}
            current={currentViewTab}
            onOpen={(tab) => handleSelectView(tab.key)}
          />
        </div>
      )}
      <SectionCard id={`${id}-card`} data-block="table" {...(showLocalViews ? subTabPanelProps(viewsId, viewTabs, currentViewTab) : {})}>
        <PanelTable
          id={id}
          sortId={sortId}
          block={activeBlock}
          page={safePage}
          pageSize={pageSize}
          rowAction={rowAction}
          openLink={openLink}
        />
        {pageSize && totalRows > pageSize && (
          <div
            data-table-pagination=""
            className="mt-3 flex items-center justify-end gap-3 border-t border-ui-on-surface-low pt-2.5 body-small text-ui-on-surface-variant"
          >
            <span data-table-page-range="" className="tabular-nums">
              {accPanelTablePageRange(startRow, endRow, totalRows)}
            </span>
            <div className="flex items-center">
              <Tooltip content={DATA_TABLE_PREVIOUS_PAGE}>
                <IconButton
                  id={`${id}-prev-page`}
                  onClick={() => setPage(Math.max(0, safePage - 1))}
                  disabled={safePage === 0}
                  aria-label={DATA_TABLE_PREVIOUS_PAGE}
                >
                  <Icon>chevron_left</Icon>
                </IconButton>
              </Tooltip>
              <Tooltip content={DATA_TABLE_NEXT_PAGE}>
                <IconButton
                  id={`${id}-next-page`}
                  onClick={() => setPage(Math.min(totalPages - 1, safePage + 1))}
                  disabled={safePage >= totalPages - 1}
                  aria-label={DATA_TABLE_NEXT_PAGE}
                >
                  <Icon>chevron_right</Icon>
                </IconButton>
              </Tooltip>
            </div>
          </div>
        )}
      </SectionCard>
    </div>
  );
  if (bare) return card;
  return block.title ? (
    <TableSection id={id} title={block.title} count={totalRows} actions={headerActions} actionsShown={Boolean(headerActions)} delay={delay}>
      {card}
    </TableSection>
  ) : (
    <motion.section id={id} variants={cardClass} custom={delay}>
      {card}
    </motion.section>
  );
};

// ── Timelines ────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A timeline block's rows, newest first, one line each: the status mark, optional allowlisted icon, the event, its
 * detail muted (the detail ends in an ellipsis first), its link, and the time at the line's end. The Overview draws the
 * newest events of the agent's first timeline too, in its own card.
 */
export const PanelTimeline: React.FC<{ id: string; block: TimelineBlock }> = ({ id, block }) =>
  block.items.length === 0 ? (
    <p className={ACC_CARD_MUTED}>{ACC_PANEL_TIMELINE_EMPTY}</p>
  ) : (
    // The rows' own 10px take back the card's inset, so the first and last lines sit on it.
    <ol id={`${id}-events`} className={cn(ACC_CARD_LIST, '-my-2.5')}>
      {block.items.map((item, i) => (
        <li key={`${item.time}-${i}`} className="flex min-h-10 min-w-0 items-start gap-4 py-2.5 body-medium max-sm:flex-col max-sm:gap-0.5">
          <span className="flex min-w-0 flex-1 items-start gap-2">
            {item.icon && (
              <span className="flex h-[1lh] shrink-0 items-center">
                <ExtensionMark icon={item.icon} size={16} />
              </span>
            )}
            <ToneDot tone={toneOf(item.tone)} />
            <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
              <span className={cn(ACC_CARD_TEXT, 'max-w-full shrink-0 truncate')} title={item.title}>
                {item.title}
              </span>
              {item.detail && (
                <span className={cn(ACC_CARD_MUTED, 'min-w-0 flex-1 basis-40 truncate')} title={item.detail}>
                  {item.detail}
                </span>
              )}
              {item.link && <LinkOut id={`${id}-link-${i}`} link={item.link} />}
            </span>
          </span>
          <time dateTime={item.time} title={relativeTime(item.time)} className={cn(ACC_CARD_MUTED, 'shrink-0 tabular-nums max-sm:ps-4 sm:text-right')}>
            {eventTime(item.time)}
          </time>
        </li>
      ))}
    </ol>
  );

/** A timeline under its title, on a section card; untitled, the card alone. */
const PanelTimelineSection: React.FC<{ id: string; block: TimelineBlock; delay: number; headerEnd?: React.ReactNode; bare?: boolean }> = ({ id, block, delay, headerEnd, bare = false }) => {
  const card = (
    <SectionCard id={`${id}-card`} data-block="timeline">
      <PanelTimeline id={id} block={block} />
    </SectionCard>
  );
  if (bare) return card;
  return block.title ? (
    <Section id={id} title={block.title} end={headerEnd} delay={delay}>
      {card}
    </Section>
  ) : (
    <motion.section id={id} variants={cardClass} custom={delay}>
      {card}
    </motion.section>
  );
};

const slugOf = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'section';

const CHART_KEY_RE = /^[a-z0-9][a-z0-9._:-]{0,95}$/i;

function buildChartItems(items: readonly Item<PanelChartBlockType>[]): PanelChartItem[] {
  const seen = new Map<string, number>();
  return items.map(({ block, index }) => {
    const raw =
      block.id && CHART_KEY_RE.test(block.id)
        ? block.id
        : slugOf(block.title ?? `chart-${index}`);
    const count = seen.get(raw) ?? 0;
    seen.set(raw, count + 1);
    return { key: count === 0 ? raw : `${raw}-${count}`, block, index };
  });
}

/**
 * Every block of a panel:
 * - For standard summary-and-record panels: notices, meters and key-values join as one summary
 *   group on top, then tables and timelines follow in order.
 * - For panels using visual hero blocks (`connections`, `scorecards`, or `chart`): notices still lead on top, and
 *   remaining blocks follow the extension's order with consecutive `meter` / `kv` blocks joined into a balanced tile
 *   group and consecutive `chart` blocks laid out as individual cards in a 2-column grid separated by the 16px card
 *   gap. When `reorderable` is true, multi-section panels render through `PanelSectionStack` (drag-to-reorder +
 *   collapse persisted in `viewLayoutStore`).
 */
export const AgentPanelBlocks: React.FC<{ id: string; blocks: readonly PanelBlock[] } & PanelActions> = ({
  id,
  blocks,
  rowAction,
  openLink,
  blockAction,
  openTab,
  reorderable = false,
  ranges,
  defaultRange,
  rangeStyle,
  rangePlacement,
  panelStorageKey,
}) => {
  const panelScope = panelStorageKey ?? id;
  const hasVisualHero = blocks.some(
    (b) => b.type === 'connections' || b.type === 'scorecards' || b.type === 'chart',
  );

  const [chartEditState, setChartEditState] = useState<{
    scope: string;
    groupKey: string;
    viewId: string;
    defaultKeys: string[];
    order: string[];
    hidden: string[];
  } | null>(null);
  const activeChartEdit = chartEditState?.scope === panelScope ? chartEditState : null;
  const editingChartGroup = activeChartEdit?.groupKey ?? null;
  const enterChartEdit = useCallback(
    (groupKey: string, storageViewId: string, defaultKeys: string[]) => {
      setChartEditState({
        scope: panelScope,
        groupKey,
        viewId: storageViewId,
        defaultKeys,
        order: getViewOrder(storageViewId, defaultKeys),
        hidden: [...getViewHidden(storageViewId)],
      });
    },
    [panelScope],
  );
  const cancelChartEdit = useCallback(() => {
    if (activeChartEdit) {
      setViewOrder(activeChartEdit.viewId, activeChartEdit.order, activeChartEdit.defaultKeys);
      setViewHiddenAll(activeChartEdit.viewId, activeChartEdit.hidden);
      toast.dismiss();
    }
    setChartEditState(null);
  }, [activeChartEdit]);
  const saveChartEdit = useCallback(() => {
    setChartEditState(null);
  }, []);

  const panelRanges = ranges && ranges.length >= 2 ? ranges : null;
  const initialRange = panelRanges
    ? (panelRanges.find((r) => r.id === defaultRange)?.id ?? panelRanges[0]!.id)
    : '';
  const [rangeState, setRangeState] = useState<{ scope: string; value: string }>(() => ({
    scope: panelScope,
    value: initialRange,
  }));
  const activeRange = panelRanges
    ? (panelRanges.find((r) => r.id === (rangeState.scope === panelScope ? rangeState.value : initialRange))?.id ??
      initialRange)
    : undefined;
  const setActiveRange = useCallback(
    (next: string) => {
      setRangeState({ scope: panelScope, value: next });
    },
    [panelScope],
  );

  const activeRangeOption =
    panelRanges && activeRange ? (panelRanges.find((r) => r.id === activeRange) ?? panelRanges[0]) : undefined;
  const usePills = rangeStyle === 'pills' && Boolean(panelRanges && panelRanges.length <= 5);
  const isLeftRange = rangePlacement === 'left';

  const rangeControl =
    panelRanges && activeRange ? (
      usePills ? (
        <SegmentedSwitch
          id={`${id}-range`}
          label={ADK_PAGE_RANGE}
          options={panelRanges.map((r) => ({ id: r.id, label: r.label }))}
          value={activeRange}
          onChange={setActiveRange}
        />
      ) : (
        <RangeMenu
          id={`${id}-range`}
          value={activeRange}
          options={panelRanges.map((r) => ({ value: r.id, label: r.label }))}
          onChange={setActiveRange}
        />
      )
    ) : null;

  const rangeBar =
    rangeControl ? (
      <div
        data-panel-range-bar=""
        data-panel-range-style={usePills ? 'pills' : 'dropdown'}
        data-panel-range-placement={isLeftRange ? 'left' : 'right'}
        className={cn(
          'flex flex-wrap items-center gap-x-4 gap-y-2',
          isLeftRange
            ? 'justify-start'
            : activeRangeOption?.timeframe
              ? 'justify-between'
              : 'justify-end',
        )}
      >
        {isLeftRange ? (
          <>
            {rangeControl}
            {activeRangeOption?.timeframe && (
              <p
                data-panel-range-timeframe=""
                className="body-medium-emphasized tabular-nums text-ui-on-surface"
              >
                {activeRangeOption.timeframe}
              </p>
            )}
          </>
        ) : (
          <>
            {activeRangeOption?.timeframe && (
              <p
                data-panel-range-timeframe=""
                className="body-large-emphasized tabular-nums text-ui-on-surface"
              >
                {activeRangeOption.timeframe}
              </p>
            )}
            {rangeControl}
          </>
        )}
      </div>
    ) : null;

  if (!hasVisualHero) {
    const leads: Item<NoticeBlock>[] = [];
    const tiles: Item<MeterBlock | KvBlock>[] = [];
    const records: Item<TableBlock | TimelineBlock>[] = [];
    blocks.forEach((block, index) => {
      if (block.type === 'notice') leads.push({ block, index });
      else if (block.type === 'meter' || block.type === 'kv') tiles.push({ block, index });
      else if (block.type === 'table' || block.type === 'timeline') records.push({ block, index });
    });
    const summary = leads.length + tiles.length > 0;
    return (
      <div id={id} className={ACC_SECTIONS}>
        {rangeBar}
        {summary && <PanelSummary id={`${id}-summary`} blocksId={id} leads={leads} tiles={tiles} blockAction={blockAction} openTab={openTab} delay={sectionDelay(0)} />}
        {records.map(({ block, index }, i) => {
          const delay = sectionDelay(i + (summary ? 1 : 0));
          const eager = i < (summary ? 1 : 2);
          const section =
            block.type === 'table' ? (
              <PanelTableSection block={block} id={`${id}-${index}`} delay={delay} storageScope={panelStorageKey} activeRange={activeRange} rowAction={rowAction} openLink={openLink} />
            ) : (
              <PanelTimelineSection block={block} id={`${id}-${index}`} delay={delay} />
            );
          return (
            <DeferredSection key={index} eager={eager} minHeight={120}>
              {section}
            </DeferredSection>
          );
        })}
      </div>
    );
  }

  const leads: Item<NoticeBlock>[] = [];
  type Group =
    | { kind: 'tiles'; key: string; title: string; sectionTitle?: string; items: Item<MeterBlock | KvBlock>[] }
    | { kind: 'charts'; key: string; title: string; items: Item<PanelChartBlockType>[] }
    | {
        kind: 'block';
        key: string;
        title: string;
        item: Item<ScorecardsBlockType | ConnectionsBlockType | TableBlock | TimelineBlock>;
      };
  const rawGroups: (
    | { kind: 'tiles'; items: Item<MeterBlock | KvBlock>[] }
    | { kind: 'charts'; items: Item<PanelChartBlockType>[] }
    | { kind: 'block'; item: Item<ScorecardsBlockType | ConnectionsBlockType | TableBlock | TimelineBlock> }
  )[] = [];
  blocks.forEach((block, index) => {
    if (block.type === 'notice') {
      leads.push({ block, index });
    } else if (block.type === 'meter' || block.type === 'kv') {
      const prev = rawGroups[rawGroups.length - 1];
      if (prev && prev.kind === 'tiles') prev.items.push({ block, index });
      else rawGroups.push({ kind: 'tiles', items: [{ block, index }] });
    } else if (block.type === 'chart') {
      const prev = rawGroups[rawGroups.length - 1];
      if (prev && prev.kind === 'charts') prev.items.push({ block, index });
      else rawGroups.push({ kind: 'charts', items: [{ block, index }] });
    } else {
      rawGroups.push({ kind: 'block', item: { block, index } });
    }
  });

  const multiSection = rawGroups.length > 1;
  const seenKeys = new Map<string, number>();
  const uniqueKey = (base: string) => {
    const n = seenKeys.get(base) ?? 0;
    seenKeys.set(base, n + 1);
    return n === 0 ? base : `${base}-${n}`;
  };

  const groups: Group[] = rawGroups.map((group) => {
    if (group.kind === 'tiles') {
      const meterSectionTitle = group.items.find(
        (t): t is Item<MeterBlock> => t.block.type === 'meter' && Boolean(t.block.section_title),
      )?.block.section_title;
      const singleKvTitle =
        reorderable && group.items.length === 1 && group.items[0].block.type === 'kv' && group.items[0].block.title
          ? group.items[0].block.title
          : undefined;
      const resolvedTitle = meterSectionTitle ?? singleKvTitle ?? ACC_PANEL_SECTION_CONFIGURATION;
      const baseKind = group.items.every((t) => t.block.type === 'meter') ? 'meters' : 'tiles';
      return {
        kind: 'tiles',
        key: uniqueKey(`${baseKind}:${slugOf(resolvedTitle)}`),
        title: resolvedTitle,
        ...(meterSectionTitle || singleKvTitle ? { sectionTitle: meterSectionTitle ?? singleKvTitle } : {}),
        items: group.items,
      };
    }
    if (group.kind === 'charts') {
      const sectionTitle =
        group.items.find((c) => Boolean(c.block.section_title))?.block.section_title ??
        (group.items.length === 1 ? group.items[0].block.title : undefined) ??
        ACC_PANEL_SECTION_CHARTS;
      return {
        kind: 'charts',
        key: uniqueKey(`charts:${slugOf(sectionTitle)}`),
        title: sectionTitle,
        items: group.items,
      };
    }
    const { block } = group.item;
    const fallbackTitle =
      block.type === 'scorecards'
        ? ACC_PANEL_SECTION_KEY_METRICS
        : block.type === 'connections'
          ? ACC_PANEL_SECTION_CONNECTIONS
          : block.type;
    const title = block.title ?? fallbackTitle;
    return {
      kind: 'block',
      key: uniqueKey(`${block.type}:${slugOf(title)}`),
      title,
      item: group.item,
    };
  });

  const canReorder = reorderable && multiSection;
  const hasLead = leads.length > 0;
  const firstChartGroupKey = groups.find((g) => g.kind === 'charts')?.key ?? null;
  const placeRangeInCharts = Boolean(rangeBar && isLeftRange && firstChartGroupKey);

  const chartMetaFor = (group: Extract<Group, { kind: 'charts' }>) => {
    const chartItems = buildChartItems(group.items);
    const defaultKeys = chartItems.map((c) => c.key);
    const customizable = group.items.some((c) => c.block.customizable === true);
    const storageViewId = `panel:${panelScope}:${group.key}`;
    const isEditing = customizable && editingChartGroup === group.key;
    return { chartItems, defaultKeys, customizable, storageViewId, isEditing };
  };

  const renderGroupBody = (group: Group, delay: number, bare: boolean): React.ReactNode => {
    if (group.kind === 'tiles') {
      const firstIndex = group.items[0].index;
      const displayItems =
        group.sectionTitle && group.items.length === 1 && group.items[0].block.type === 'kv'
          ? [{ ...group.items[0], block: { ...group.items[0].block, title: undefined } }]
          : group.items;
      const summaryNode = (
        <PanelSummary
          key={`tiles-${firstIndex}`}
          id={`${id}-tiles-${firstIndex}`}
          blocksId={id}
          leads={[]}
          tiles={displayItems}
          blockAction={blockAction}
          openTab={openTab}
          delay={delay}
        />
      );
      if (bare) return summaryNode;
      if (group.sectionTitle) {
        return (
          <Section id={`${id}-tiles-${firstIndex}-section`} title={group.sectionTitle} delay={delay}>
            <SectionLevelContext.Provider value={3}>{summaryNode}</SectionLevelContext.Provider>
          </Section>
        );
      }
      if (multiSection && group.items.every((t) => t.block.type === 'kv')) {
        return (
          <Section id={`${id}-tiles-${firstIndex}-section`} title={ACC_PANEL_SECTION_CONFIGURATION} delay={delay}>
            <SectionLevelContext.Provider value={3}>{summaryNode}</SectionLevelContext.Provider>
          </Section>
        );
      }
      return summaryNode;
    }

    if (group.kind === 'charts') {
      const firstIndex = group.items[0].index;
      const { chartItems, defaultKeys, customizable, storageViewId, isEditing } = chartMetaFor(group);
      const topControl = placeRangeInCharts && group.key === firstChartGroupKey ? rangeBar : undefined;
      const chartGrid = (
        <PanelChartGroup
          id={id}
          sectionTitle={group.title}
          storageViewId={storageViewId}
          items={chartItems}
          activeRange={activeRange}
          customizable={customizable}
          editing={isEditing}
          onCancelEdit={cancelChartEdit}
          topControl={topControl}
        />
      );
      if (bare) return chartGrid;
      if (customizable) {
        const sectionDomId = `${id}-charts-${firstIndex}-section`;
        const titleDomId = `${sectionDomId}-title`;
        return (
          <section
            id={sectionDomId}
            aria-labelledby={titleDomId}
            data-panel-section-editing={isEditing ? '' : undefined}
            className={cn(SECTION_HEADER_GROUP, ACC_SECTION, 'min-w-0')}
          >
            <SectionTitleRow
              titleId={titleDomId}
              title={group.title}
              actionsShown={isEditing}
              entrance={{ variants: cardClass, custom: delay }}
              actions={
                isEditing ? (
                  <SectionInlineEditBar
                    id={sectionDomId}
                    sectionLabel={group.title}
                    alignEnd
                    barData={{ 'data-panel-section-edit-bar': '' }}
                    cancelData={{ 'data-panel-section-edit-cancel': '' }}
                    saveData={{ 'data-panel-section-edit-save': '' }}
                    onCancel={cancelChartEdit}
                    onSave={saveChartEdit}
                  />
                ) : (
                  <HeaderIconButton
                    id={`${sectionDomId}-edit`}
                    icon="edit"
                    label={accEditSection(group.title)}
                    data-panel-section-edit=""
                    onClick={() => enterChartEdit(group.key, storageViewId, defaultKeys)}
                  />
                )
              }
            />
            {chartGrid}
          </section>
        );
      }
      return (
        <Section id={`${id}-charts-${firstIndex}-section`} title={group.title} delay={delay}>
          {chartGrid}
        </Section>
      );
    }

    const { block, index } = group.item;
    if (block.type === 'scorecards') {
      return (
        <PanelScorecardsSection
          id={`${id}-${index}`}
          block={block}
          defaultTitle={multiSection ? ACC_PANEL_SECTION_KEY_METRICS : undefined}
          delay={delay}
          openTab={openTab}
          bare={bare}
        />
      );
    }
    if (block.type === 'connections') {
      return (
        <PanelConnectionsSection
          id={`${id}-${index}`}
          block={block}
          defaultTitle={multiSection ? ACC_PANEL_SECTION_CONNECTIONS : undefined}
          delay={delay}
          blockAction={blockAction}
          bare={bare}
        />
      );
    }
    if (block.type === 'table') {
      return (
        <PanelTableSection
          id={`${id}-${index}`}
          block={block}
          delay={delay}
          storageScope={panelStorageKey}
          activeRange={activeRange}
          rowAction={rowAction}
          openLink={openLink}
          bare={bare}
        />
      );
    }
    return <PanelTimelineSection id={`${id}-${index}`} block={block} delay={delay} bare={bare} />;
  };

  if (canReorder) {
    const viewId = `panel:${panelScope}`;
    const stackItems: PanelStackItem[] = groups.map((group, i) => {
      const delay = sectionDelay(i + (hasLead ? 1 : 0));
      let count: number | undefined;
      let foldedSummary: string | undefined;
      let edit: PanelStackItem['edit'];
      if (group.kind === 'block' && group.item.block.type === 'table') {
        const tb = group.item.block;
        const matchedView = activeRange && tb.views ? tb.views.find((v) => v.id === activeRange) : undefined;
        count = (matchedView ? matchedView.rows : tb.rows).length;
      } else if (group.kind === 'charts') {
        const { defaultKeys, customizable, storageViewId, isEditing } = chartMetaFor(group);
        if (customizable) {
          edit = {
            editing: isEditing,
            onEnter: () => enterChartEdit(group.key, storageViewId, defaultKeys),
            onCancel: cancelChartEdit,
            onSave: saveChartEdit,
          };
        }
        const summaries = group.items
          .map((c) => {
            const v = activeRange && c.block.views ? c.block.views.find((vw) => vw.id === activeRange) : undefined;
            const text = v?.summary ?? c.block.summary;
            return text ? `${c.block.title ? `${c.block.title} ` : ''}${text.split(' · ')[0].replace(/\s+total$/, '')}` : null;
          })
          .filter((x): x is string => Boolean(x));
        if (summaries.length > 0) foldedSummary = summaries.slice(0, 2).join(', ');
      } else if (group.kind === 'tiles') {
        const meters = group.items.filter((t): t is Item<MeterBlock> => t.block.type === 'meter');
        if (meters.length > 0) {
          foldedSummary = `${meters.length} ${meters.length === 1 ? 'pool' : 'pools'}`;
        }
      }
      return {
        id: group.key,
        title: group.title,
        count,
        foldedSummary,
        edit,
        body: renderGroupBody(group, delay, true),
      };
    });

    return (
      <div id={id} className={ACC_SECTIONS} data-panel-reorderable="">
        {!placeRangeInCharts && rangeBar}
        {hasLead && (
          <PanelSummary
            id={`${id}-summary`}
            blocksId={id}
            leads={leads}
            tiles={[]}
            blockAction={blockAction}
            openTab={openTab}
            delay={sectionDelay(0)}
          />
        )}
        <PanelSectionStack id={id} viewId={viewId} items={stackItems} delayOffset={hasLead ? 1 : 0} />
      </div>
    );
  }

  return (
    <div id={id} className={ACC_SECTIONS}>
      {!placeRangeInCharts && rangeBar}
      {hasLead && (
        <PanelSummary
          id={`${id}-summary`}
          blocksId={id}
          leads={leads}
          tiles={[]}
          blockAction={blockAction}
          openTab={openTab}
          delay={sectionDelay(0)}
        />
      )}
      {groups.map((group, i) => {
        const delay = sectionDelay(i + (hasLead ? 1 : 0));
        return (
          <div key={group.key} data-panel-section={group.key}>
            {renderGroupBody(group, delay, false)}
          </div>
        );
      })}
    </div>
  );
};
