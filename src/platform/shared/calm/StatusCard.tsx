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
 * The status card: one card treatment for the high-level
 * figures of the Agent overview and the Fleet overview. Three elements, stacked:
 *
 * 1. the header, the metric's title, as the UI kit chart header's eyebrow (Body S muted);
 * 2. the primary figure, the card's point (Headline M ink, tabular figures);
 * 3. one row under the figure, one Body S line tall in every state, so a card never changes height when its trend lands.
 *    A change is the trend, plain text on the card with no pill: the arrow and the amount in ink
 *    ("↑ 11.4%"). What it compares with is not in the row; the row's
 *    screen reader label keeps the whole change ("Up 11.4% vs Oct"). A figure that moved shows its arrow and amount in the change's status
 *    role, green for good news and red for bad (tokens and spend
 *    rising are bad news). Otherwise the row holds one Body S muted line of state ("No production traffic", "in 2
 *    projects"), or nothing. No status shape leads that line: its words already say the state.
 *
 * A status has no hover card: the title, the figure, the change and the footer say it. A card whose figure counts things a person
 * goes to (Fleet overview's Security incidents) still lists them in a menu that hangs from the title and figure line
 * (`AccStatusMenu.tsx`), and is then no button.
 *
 * A Key metrics card whose change has a series draws a sparkline at its figure line's end: up to 80×26, its bottom on the figure's baseline, an accent-fixed line with a 12% wash and a dot
 * on the latest value, taking the line's free room and never wrapping the change. Standalone (`frame="card"`: Monitoring's
 * tiles, the bento's stats) it is a tonal card
 * (surface-dim, no border, no shadow), 16px corners and 16px on every side, 4px between the rows; a
 * card that acts is one button with the card state layer.
 *
 * In a row (`AccStatusCards`, every page's Key metrics) each status is its own card. A Key metrics card: the in-page card frame (16px corners and padding) around an 8px room,
 * so its text sits 24px from its edges (the room Home's section cards give); the title alone on its line; the
 * figure (Display M) under it with its change, or else its context, 8px after it on its baseline (on the same line as
 * the biggest type, so it stays in view while the card is hovered); then, when the status has one, a footer: a 1px line in the card's edge tone and up to
 * three rows on three shared columns, each its label, one thin bar that starts on the column's start and is compared with
 * the largest, and its value as text at the row's end (the Homes: the top three models, the environment split).
 * The cards of one Key metrics grid are one connected group
 * (`accStatusGroup.ts`): 4px apart, the card corner on the group's outer corners and UI kit small on
 * every inner one, on the in-page card's colors; it replaces the card gap between them. A
 * host that reorders the cards (`AccStatusGrid`) passes a grip as `handle`: it shows at the title line's end on hover and
 * keyboard focus, by opacity only, in room the line keeps at rest, so nothing moves; the change never fades. A cell never
 * acts: no button, state layer or click, whatever its status carries.
 * The sparkline is the one thing on a card that answers a hover: the pointer skims its points, the dot follows, and a
 * quick tooltip names the point ("Nov 7: 712M"). The footer says its
 * values as text; the pointer or keyboard focus on its rows opens one plain tooltip that says what the rows are ("Top
 * models by spend").
 *
 * The drill affordance lives on the figure and the
 * footer rows, never on the card. A linked figure and its inline change are one pill link with a trailing chevron that
 * shows on hover or focus; each footer row or chart bar with a destination is its own link. The card keeps no state layer
 * and no click.
 */
import React, { useLayoutEffect, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { cn } from '../../../lib/utils.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { ACC_CARD_DIVIDER_ABOVE, ACC_CARD_STATE_LAYER, ACC_CARD_SURFACE } from '../../../ui/shared/card.ts';
import { VIZ_TONE_TEXT, type VizDirection, type VizTone } from '../../../ui/shared/dataviz/viz.ts';
import { VizSparkline } from '../../../ui/shared/dataviz/VizParts.tsx';
import { ACC_FLOAT_SURFACE } from '../../../ui/shared/elevation.ts';
import { ACC_HOVER_CLOSE_MS, HoverCard, focusVisible, useHoverCard, type HoverBullet } from '../../../ui/shared/calm/hoverCard.tsx';
import { StatusMenuFigure, type StatusMenu } from '../../../ui/shared/calm/StatusMenu.tsx';
import { useKpiFooterStyle } from '../../../ui/shared/calm/kpiFooterStyle.ts';
import { StatusFooterChartView, type StatusFooterChart } from './StatusFooterChart.tsx';
import { StatusFooterList, statusFooterName, type StatusFooter, type StatusFooterRow } from './statusFooterRows.tsx';
import { TruncatedText } from '../../../sdk/patterns/truncated-text/TruncatedText.tsx';
import { sdkWarn } from '../../../sdk/core/kernel/dev.ts';
import {
  elementHasPositiveStatusDot,
  elementHasRedundantSubtext,
  elementRepeatsFigure,
  figureRepeatsHeaderUnit,
  redundantHoverBulletReason,
  redundantSubtextReason,
  repeatsFigure,
  sdkFigureRepeatWarning,
  sdkHeaderUnitRepeatWarning,
  sdkPositiveStatusDotWarning,
  sdkRedundantSubtextWarning,
} from '../../../sdk/core/text/restText.ts';
import { useKeyboardFocus } from '../../../ui/shared/useKeyboardFocus.ts';
import type { StatusSeries } from '../../../ui/shared/calm/statusSeries.ts';
import {
  ACC_STATUS_MORPH,
  compactStatusGridClassOf,
  compactStatusGroupLayoutOf,
  groupCornerClass,
  statusColumnsOf,
  statusGridClassOf,
  statusGroupLayoutOf,
  statusTailCornersOf,
  STATUS_GRID_BY_COLUMNS,
} from '../../../ui/shared/calm/statusGroup.ts';
export { ACC_STATUS_MORPH, statusColumnsOf, statusGroupLayoutOf, statusTailCornersOf };
import { ACC_FOCUS_RING, ACC_TEXT_ACTION_SMALL } from '../../../ui/shared/hoverInk.ts';
import { plainClick } from '../../navigation/crumbHref.ts';
import { Spot } from '../../../ui/shared/Spot.tsx';
import type { SpotId } from '../../../ui/shared/spot.ts';

export type { StatusMenu, StatusMenuItem } from '../../../ui/shared/calm/StatusMenu.tsx';
// A change's series lives in `accStatusSeries.ts`, a module with no React in it, so the models that build one stay pure.
export type { StatusSeries } from '../../../ui/shared/calm/statusSeries.ts';
// A footer's rows live in `accStatusFooterRows.tsx`; the builders read their types from here.
export type { StatusFooter, StatusFooterRow } from './statusFooterRows.tsx';
export type { StatusFooterChart, StatusFooterChartPoint, StatusFooterChartState } from './StatusFooterChart.tsx';
export type StatusDetail = StatusFooterRow;

/** The card: the tonal surface, the card corner token (`rounded-card`, 24px: `--acc-card-corner`, `ACC_CARD_CORNER_PX`), 16px on every side, 4px between header, figure and subtext. */
export const ACC_STATUS_CARD = `${ACC_CARD_SURFACE} flex min-w-0 flex-col gap-1 rounded-card p-4`;
/** Element 1, the header: Body S muted, so the figure is the hero (the chart header's eyebrow). */
export const ACC_STATUS_TITLE = 'body-small text-ui-on-surface-variant';
/** Element 2, the primary figure: Headline M (24/28 w380), one step above a Headline S section title. */
export const ACC_STATUS_FIGURE = 'headline-medium tabular-nums text-ui-on-surface max-w-full';
/** The figure one step up, Headline L (28/36): a bento stat tile that leads its grid (`size="l"`). */
const ACC_STATUS_FIGURE_L = 'headline-large tabular-nums text-ui-on-surface max-w-full';
/** The figure two steps up, Display M (36/44): the one hero number of a bento grid (`size="xl"`). */
export const ACC_STATUS_FIGURE_XL = 'display-medium tabular-nums text-ui-on-surface max-w-full';
/** The figure's class per size; one type class per element (`cn` joins, it never merges). */
const FIGURE_CLASS = { m: ACC_STATUS_FIGURE, l: ACC_STATUS_FIGURE_L, xl: ACC_STATUS_FIGURE_XL } as const;
export type StatusSize = keyof typeof FIGURE_CLASS;
/**
 * `eyebrow`: title, figure, row (a standalone card). `figureFirst`: figure, title, row (Apple's number first, label
 * under). `inline`: the title, then ONE line, the figure with its change (or, with none, its context) on its baseline (a
 * Key metrics card).
 */
export type StatusLayout = 'eyebrow' | 'figureFirst' | 'inline';
/** Element 3's line of state: Body S muted. */
export const ACC_STATUS_SUB = 'body-small tabular-nums text-ui-on-surface-variant';
/** Element 3's row: one Body S line tall whatever it holds. */
export const ACC_STATUS_ROW = `flex min-h-[1lh] min-w-0 items-center ${ACC_STATUS_SUB}`;
/**
 * The inline layout's figure line (a Key metrics card): the figure, then its change (or, with none, its context) 6px after
 * it on the figure's baseline. It wraps: a context too wide to sit beside the figure drops under it
 * onto its left edge, 4px down, and never truncates. No row height of its own: the 44px figure line keeps the card's
 * height whatever it holds. A sparkline, when the change has a series, takes the line's free room at its end (basis 0, so
 * it never forces the change to wrap) and draws nothing under 40px.
 */
export const ACC_STATUS_LINE = 'flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-1';
/** The inline change or context: Body S on the figure's baseline, with no row height. */
export const ACC_STATUS_INLINE = `inline-flex min-w-0 max-w-full items-baseline ${ACC_STATUS_SUB}`;
/**
 * The trend: the arrow, the amount and the comparison as plain Body S, no fill, corners or padding. The text sits on its
 * baseline, so beside a figure (the fleet tables' hover card) the line aligns on the figure's baseline. It never grows
 * past the row: in a card too narrow for it the comparison end-truncates, never the arrow or the amount (the row's
 * screen reader label keeps the whole change).
 */
const ACC_STATUS_TREND = 'inline-flex min-w-0 max-w-full items-baseline gap-1 whitespace-nowrap body-small tabular-nums text-ui-on-surface';
/**
 * The trend's arrow (16px, in the tone's ink): centered on the text's line, and pulled 3px back, since its glyph's ink
 * starts 3.5px into its box. So its ink starts on the text axis of the lines above it, as a trend without an arrow does.
 */
const ACC_STATUS_TREND_ARROW = '-ml-[3px] shrink-0 self-center';
/**
 * Key metrics cards, four across from a 900px window, two by two under it (one column on a phone), as one connected group
 * 4px apart (`ACC_GROUP_GAP`, not the card gap `ACC_CARD_GAP`):
 * the grid for four statuses, and for seven or eight. The count picks the columns (`accStatusColumnsOf`), so every row sits
 * on the same columns and no row is left nearly empty.
 */
export const ACC_STATUS_GRID = STATUS_GRID_BY_COLUMNS[4];
/** Each column count's grid, from the kit's one table (`STATUS_GRID_BY_COLUMNS`, which the `metric-grid` pattern reads too). */
export const statusGridOf = statusGridClassOf;
/**
 * Whether the card at `index` keeps the foot's line: a card in its row ends with a foot, the rows
 * read at the grid's columns from 900px. Per row: a grid of eight whose first row has
 * no foot keeps no empty line there.
 */
export const statusFootRoomOf = (feet: readonly boolean[], index: number, maxColumns: 3 | 4 = 4): boolean => {
  const columns = statusColumnsOf(feet.length, maxColumns);
  const start = Math.floor(index / columns) * columns;
  return feet.slice(start, start + columns).some(Boolean);
};
/** The corner classes of the cell at `index` of a Key metrics group of `count` (`accGroupCornerClass`). */
export const statusCornersOf = (index: number, count: number, below = false, maxColumns: 3 | 4 = 4): string =>
  groupCornerClass(index, count, statusGroupLayoutOf(count, maxColumns), below);
/**
 * A Key metrics card's frame: the in-page card (surface-bright with its inside edge, the card corner token, 16px on every
 * side). In a group the host passes the cell's corners by position
 * (`accStatusCornersOf`), whose per-corner classes override `rounded-card`; with none (a cell alone,
 * or every cell while a card is held in a drag) it is the card corner all round. `group/acc-kpi` scopes the grip's reveal
 * to the card.
 */
export const ACC_STATUS_CELL = `${ACC_CARD_SURFACE} group/acc-kpi relative flex w-full min-w-0 rounded-card p-4`;
/** The 8px room inside the frame: the card's text sits 24px from its edges, the room Home's section cards give. */
export const ACC_STATUS_ROOM = 'flex min-w-0 flex-1 flex-col p-2';
/**
 * The ghost a drag lifts (`AccStatusGrid`): the same frame on a level-2 float (as a dragged row), with the
 * card corner on all four corners while it is held; the grid morphs it from and back to its slot's.
 */
export const ACC_STATUS_CELL_LIFTED = `${ACC_FLOAT_SURFACE} relative flex w-full min-w-0 rounded-card p-4`;
/**
 * A hover surface's own padding: under a Key metrics card's figure line the incidents menu stands this far left of the
 * figure, so its rows' text starts on the figure's edge (its 8px frame and its rows' 8px inset).
 */
const HOVER_TEXT_INSET = 16;
/** A grid item holding one card: it stretches the card to its row's height, so the cards of a row end on one line. */
export const ACC_STATUS_LI = 'flex min-w-0';
/**
 * The card's first line: the title alone, and on a card that reorders the grip's corner at the line's end, at least 8px
 * after it. One Body S line, its items centred on it. The change sits on the figure's line.
 */
export const ACC_STATUS_HEAD = 'flex min-w-0 items-center gap-x-2 body-small';
/**
 * The grip's slot without `ms-auto`, used inside an edit-actions cluster that already holds `ms-auto`.
 */
export const ACC_STATUS_CORNER_INLINE = 'relative flex h-[1lh] w-[22px] shrink-0 items-center';
/**
 * The line's end on a card that reorders, and on the ghost its drag lifts (so the ghost's title truncates as the card's):
 * the grip's room, kept at rest too, so the title never runs under the grip. 22px wide, the 36px grip's reach into the
 * content (it pulls 14px past the content's end); one Body S line tall.
 */
export const ACC_STATUS_CORNER = `ms-auto ${ACC_STATUS_CORNER_INLINE}`;
/**
 * The grip: shown while the pointer is on the card or keyboard focus is in it (the focus a press leaves shows nothing), by
 * opacity alone (150ms on the standard curve; none under reduced motion). A 36px icon button centred on the line, pulled
 * 14px past the content's end so its dots' ink ends on the content edge.
 */
export const ACC_STATUS_HANDLE =
  'absolute -end-3.5 top-1/2 -translate-y-1/2 opacity-0 max-sm:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity duration-short3 ease-standard group-hover/acc-kpi:opacity-100 group-has-[:focus-visible]/acc-kpi:opacity-100 motion-reduce:transition-none';
/** Always-visible grip style when a card is in inline edit mode (avoids `opacity-0`/`opacity-100` class conflicts). */
export const ACC_STATUS_HANDLE_EDITING =
  'absolute -end-3.5 top-1/2 -translate-y-1/2 opacity-100 transition-opacity duration-short3 ease-standard motion-reduce:transition-none';
/** Active resize highlight on a card frame using the accent-fixed CSS variable (`--sys-color-accent-fixed`). */
export const ACC_CARD_RESIZING = 'outline outline-[1.5px] -outline-offset-1 outline-[color:var(--sys-color-accent-fixed)] z-10';
/** The incidents menu's widest (`AccStatusMenu.tsx` caps it at 320px): what a card checks against the window's edge. */
const MENU_MAX_W = 320;

type StatusDirection = VizDirection;
export type StatusTone = VizTone;

export interface StatusChange {
  direction: StatusDirection;
  tone: StatusTone;
  /** The trend's words after its arrow: "8.2%", "0.4 pts", "No change". */
  amount: string;
  /** What the change compares with, after the amount: "vs Sep", "vs prior 7 days". */
  basis: string;
  /** The change in words for assistive tech: "Up 8.2% from last month". */
  label: string;
}

export interface StatusLink {
  href: string;
  label: string;
  onOpen?: () => void;
}

/** True only for cross-origin http(s) URLs; same-origin absolute hash URLs from `useHref` stay in-tab. */
function isExternalHref(href: string): boolean {
  if (!/^https?:\/\//i.test(href)) return false;
  if (typeof window === 'undefined' || !window.location?.origin || window.location.origin === 'null') return true;
  try {
    return new URL(href).origin !== window.location.origin;
  } catch {
    return false;
  }
}

interface StatusDetailAction {
  id?: string;
  label: string;
  ariaLabel?: string;
  onClick: () => void;
}

/**
 * A status's hover card (a Key metrics card's provenance): the title (the status's own by default), a subtitle (`meta`:
 * the window, "Last 7 days") and the facts as bullets ("343 of 354 agents measured"). No label | value rows and no
 * footnote under them.
 */
export interface StatusHover {
  title?: string;
  meta?: string | readonly string[];
  metaAttr?: `data-${string}`;
  bullets?: readonly HoverBullet[];
  marker?: `data-${string}`;
}

export interface Status {
  id: string;
  title: string;
  value: string;
  unit?: string;
  /** Element 3 as a change against an earlier period: the trend. */
  change?: StatusChange;
  /**
   * The series behind the change, when its owner has one: a Key metrics card draws it as a sparkline at the figure line's
   * end. Read only with `change`; a card with a change and no series (Fleet overview's Security
   * incidents against last month) draws none.
   */
  series?: StatusSeries;
  /**
   * Element 3 as a line of state or context ("No production traffic", "of 116 cloud agents"), its words alone: no status
   * shape leads it.
   */
  detail?: string;
  /** Quiet inline action button shown alongside `detail` when the card figure has no link (e.g. unready source setup). */
  detailAction?: StatusDetailAction;
  /** A detail that may run past the card (a list of names, Needs attention's Issue clusters): one line, end-truncated. */
  detailTruncate?: boolean;
  details?: StatusDetail[];
  /** Provenance hover card (the window, then the basis, coverage and prior figure as bullets) on hover or keyboard focus only. */
  hover?: StatusHover;
  /** What makes up the figure, at a Key metrics card's foot under a thin line. */
  footer?: StatusFooter;
  footerChart?: StatusFooterChart;
  /**
   * The card's one action, its last part: a link to the whole list the figure stands for when the
   * list is longer than the footer ("All 11 shadow agents"). The caller passes the node (a `HomeDetailLink`); the card
   * places it on the text axis, one Body S line, 16px under the footer's rows (or 12px under the footer's line when the
   * card has no rows), and adds no style of its own. One link, never a row of buttons.
   */
  foot?: React.ReactNode;
  /** The things the figure counts, in a hover menu on it; a card with one is no button. */
  menu?: StatusMenu;
  link?: StatusLink;
  /** A standalone card that acts (it filters or opens something). A Key metrics cell ignores it: a cell never acts. */
  onClick?: () => void;
  /** The acting card's accessible name. */
  actionLabel?: string;
  /**
   * A Key metrics cell's status mark (the attention warning, `PageStatusMark`): at the title line's end, before the
   * grip's room, so the grip keeps its own slot (review wave2-cards C-05). A mark only; the words stay on the figure.
   */
  mark?: React.ReactNode;
  /**
   * A Key metrics cell's own body, after its footer (a loading placeholder): the per-cell slot the grid hands through, so
   * a host keeps the owner's grip, reorder and Edit. Never a second card, a track bar or a button row.
   */
  body?: React.ReactNode;
  /** The landing spot a link can send someone to (`Spot`): the cell flashes the spot fill when it lands there. */
  spot?: SpotId;
}

/**
 * The change as the trend: its words for assistive tech, then the arrow (16px) and the amount, both in the tone's status
 * role when the figure moved. A figure that didn't move ("No change", "New this month") keeps its words in ink.
 */
const AccStatusTrend: React.FC<{ change: StatusChange; arrowClass: string }> = ({ change: { direction, tone, amount, label }, arrowClass }) => {
  const ink = direction === 'none' ? undefined : VIZ_TONE_TEXT[tone];
  return (
    <>
      <span className="sr-only">{label}</span>
      <span aria-hidden className={ACC_STATUS_TREND} data-acc-status-trend>
        {direction !== 'none' && (
          <Icon size={16} className={cn(arrowClass, ink)}>
            {direction === 'up' ? 'arrow_upward' : 'arrow_downward'}
          </Icon>
        )}
        <span className={cn('shrink-0', ink)} data-acc-status-amount="">
          {amount}
        </span>
      </span>
    </>
  );
};

/**
 * The row under a figure (element 3): the trend, or the line of state. Exported for a host that lays a status out
 * another way (the Fleet overview bento's Security incidents strip), so the trend has one owner.
 * The trend is the arrow and the amount; what it compares with is in the screen reader label.
 */
const AccStatusSub: React.FC<{ s: Status; inline?: boolean }> = ({ s, inline = false }) => {
  if (inline) return <AccStatusInline s={s} />;
  if (s.change) {
    return (
      <span className={ACC_STATUS_ROW} data-acc-status-sub data-tone={s.change.tone}>
        <AccStatusTrend change={s.change} arrowClass={ACC_STATUS_TREND_ARROW} />
      </span>
    );
  }
  return (
    <span className={ACC_STATUS_ROW}>
      {s.detail && (
        <span data-acc-status-sub data-acc-status-detail="" className={s.detailTruncate ? 'min-w-0 truncate' : undefined}>
          {s.detail}
        </span>
      )}
    </span>
  );
};

/**
 * What sits on a figure's baseline (a Key metrics card), 6px after it: the change as the trend (on the same line as
 * the biggest type, so it stays in view while the card is hovered), then the detail in Body S muted, its words alone, when the
 * status has one. No builder sets both today; the line wraps if one does. A whitespace-only detail draws nothing. The
 * arrow takes the trend's 3px pull-back (`ACC_STATUS_TREND_ARROW`), so inside the drill pill its ink starts where the
 * amount would.
 */
const AccStatusInline: React.FC<{ s: Status }> = ({ s }) => {
  const detail = s.detail?.trim() ? s.detail : undefined;
  return (
    <>
      {s.change && (
        <span className={cn(ACC_STATUS_INLINE, 'shrink-0')} data-acc-status-sub data-tone={s.change.tone}>
          <AccStatusTrend change={s.change} arrowClass={ACC_STATUS_TREND_ARROW} />
        </span>
      )}
      {detail && (
        <span data-acc-status-sub data-acc-status-detail="" className={cn(ACC_STATUS_INLINE, s.detailTruncate && 'truncate')}>
          {detail}
        </span>
      )}
      {s.detailAction && (
        <button
          id={s.detailAction.id}
          type="button"
          onClick={s.detailAction.onClick}
          aria-label={s.detailAction.ariaLabel}
          data-acc-status-detail-action=""
          className={ACC_TEXT_ACTION_SMALL}
        >
          {s.detailAction.label}
        </button>
      )}
    </>
  );
};

/**
 * A change's sparkline at the figure line's end. On the line's baseline a box with no text takes
 * its bottom edge as its baseline, so the sparkline's bottom sits on the figure's; 26px puts its top near the Display M
 * figure's cap. It takes the line's free room (`flex: 1 1 0`, `min-width: 0`) up to 80px and never forces the change to
 * wrap; `ms-auto` pushes it to the line's end; under 40px it draws nothing (measured: at 1280×800 with four cards a 34px
 * line beside three hidden ones read as uneven, so that row hides all four). Inline styles for the numbers: a hover or a
 * drag can mount it, and the runtime Tailwind compiles new classes late.
 *
 * The pointer skims it (`VizSparkline points`): the dot follows the pointer from point to point and a
 * quick tooltip names each one ("Nov 7: 712M"); the keyboard reaches the same points. `still` (a drag's ghost) draws the
 * line alone.
 */
const AccStatusSpark: React.FC<{ series: StatusSeries; still?: boolean }> = ({ series, still }) => (
  <span data-acc-status-spark="" className="ms-auto min-w-0" style={{ flex: '1 1 0px', maxWidth: 80, height: 26 }}>
    <VizSparkline values={[...series.values]} label={series.label} height={26} minWidth={40} points={still ? undefined : series.points} />
  </span>
);

/**
 * A Key metrics card's footer: a 1px line in the card's edge tone across the content (`ACC_CARD_DIVIDER_ABOVE`, the one
 * owner of a line inside a card), 16px under the figure line, then the rows 12px under it, 4px apart
 * (`AccStatusFooterList` in `accStatusFooterRows.tsx`, the rows' one renderer). A bar footer is three columns the rows
 * share: the label in Body S (end-truncated when the column
 * runs short), its bar starting on the bars' column's start, and its value as tabular text ending on the content edge,
 * the label and the value in the primary ink, the bars in the guide's blues. No value hides behind a hover, and a screen
 * reader reads each row as its label and its value. What the rows are is one hover away: the
 * pointer on the rows, or keyboard focus (the rows are one tab stop), opens the UI kit plain tooltip with the footer's
 * name (`accStatusFooterName`: "Top models by spend"), hung 6px under the rows it explains. A row that names an agent is a
 * link to the agent's Overview, and a row with a `to` is a link to its own detail, each
 * with its own hover and a trailing chevron. The empty line and the ghost a drag lifts
 * (`live` off) open nothing, and the ghost's rows link nowhere. The rows hold three lines' room whatever they hold and the
 * footer sits at the card's foot, so the lines of a row of cards meet one height. With the text footer style (`plain`,
 * the shipped default, `accKpiFooterStyle.ts`) the rows keep their label and value and lose their bar.
 */
const AccStatusFooterRows: React.FC<{ footer: StatusFooter; plain: boolean; live: boolean; foot?: React.ReactNode }> = ({
  footer,
  plain,
  live,
  foot,
}) => (
  <div className="mt-auto pt-4" data-acc-status-footer="">
    <div className={cn(ACC_CARD_DIVIDER_ABOVE, 'pt-3')}>
      {footer.rows.length > 0 ? (
        <StatusFooterList footer={footer} plain={plain} tip={live ? statusFooterName(footer) : undefined} links={live} />
      ) : (
        <p className="min-h-[calc(3lh+8px)] body-small text-ui-on-surface-variant">{footer.empty}</p>
      )}
      {foot}
    </div>
  </div>
);

/**
 * The foot's line: one Body S line (17px, the footer rows' size), its content on the text axis. The
 * link it holds sets its own type: `HomeDetailAnchor size="card"`, the quiet text action in Body S
 * (`ACC_TEXT_ACTION_SMALL`), its 28px pill pulled back to the 17px line so it takes no room, and its 6px start bleed, so
 * its label starts on the title's edge. 16px under
 * the footer's rows (UI kit l, four times the 4px between the rows, the gap the card leaves between its figure line and
 * its footer), so it reads as the card's action and not a fourth row; 12px under the footer's line when the card has no
 * rows, as the rows would be. With the footer's rows holding three lines' room whatever they hold, the foot sits on the
 * card's bottom inset, 24px from the edge, as the title sits 24px from the top.
 */
export const ACC_STATUS_FOOT = 'flex h-[1lh] min-w-0 items-center body-small text-ui-on-surface';

/**
 * The foot (`foot`), or, on a card of a group where another card has one (`room`), the same line left empty, so the
 * footers and the feet of a row each share one line and the cards end on one line. `under` is 16px under the rows, or
 * nothing directly under the footer's line. `still` (the ghost a drag lifts) makes the foot inert: no tab stop or press
 * inside the `aria-hidden` float.
 */
const AccStatusFoot: React.FC<{ foot?: React.ReactNode; under?: boolean; still?: boolean }> = ({ foot, under = true, still = false }) =>
  foot ? (
    <div className={cn(ACC_STATUS_FOOT, under && 'mt-4')} data-acc-status-foot="" inert={still || undefined}>
      {foot}
    </div>
  ) : (
    <div aria-hidden className={cn(ACC_STATUS_FOOT, under && 'mt-4')} data-acc-status-foot-room="" />
  );

/**
 * One status card. Optional, for the Fleet overview bento; every other caller passes `status` only and
 * renders as before: `size` steps the figure up (m, l, xl), `layout` puts the figure first, `children` render inside the
 * card after the row (the Active deployments bar), and `className` / `style` join the root. A call site passes layout
 * only there (`min-w-0`, `gridArea`), never padding or corners: the frame owns them.
 * `frame="cell"` draws it as one of `AccStatusCards`' Key metrics cards (`ACC_STATUS_CELL`), never a
 * button: a cell ignores `onClick`. A cell defaults to `size="xl"` (Display M) and
 * `layout="inline"`: the title, then the figure with its change (or its context) on its baseline, then the footer when the
 * status has one. `handle` (a cell only) is a control shown at the title line's end while
 * the pointer or focus is on the card (the grip), in room the line keeps at rest; `lifted` draws the cell as the ghost a
 * drag carries (a level-2 float, a sparkline that answers nothing, no tab stop), keeping the same room.
 */
export const StatusCard: React.FC<{
  status: Status;
  size?: StatusSize;
  layout?: StatusLayout;
  frame?: 'card' | 'cell';
  handle?: React.ReactNode;
  lifted?: boolean;
  /** A cell in a connected group: its corners by position (`accStatusCornersOf`); unset, the card corner all round. */
  corners?: string;
  /** A cell whose corners ease when they change (`ACC_STATUS_MORPH`): the reordering grid, once it has painted. */
  morph?: boolean;
  /**
   * A cell of a group where some card has a `foot`: a cell with a footer and no foot keeps the foot's
   * line empty, so the group's footers and feet line up. The group's hosts set it; unset, nothing changes.
   */
  footRoom?: boolean;
  /** Inline edit mode: suppresses links, menus, hover cards and footer links, marks `data-card-editing`, and keeps header controls visible. */
  editing?: boolean;
  /** Inline header action controls rendered before `handle` in the top-right title corner when `editing` is true. */
  editActions?: React.ReactNode;
  /** Resize overlay rendered directly inside the card root (`relative`) so edge/corner resize handles align to the card frame. */
  resizeOverlay?: React.ReactNode;
  /** True while this card is actively being resized: draws an accent-fixed outline above neighbors. */
  resizing?: boolean;
  /** Compact 2-per-row square cell layout below 640px for dense narrow-pane metric cards. */
  compactNarrow?: boolean;
  className?: string;
  style?: React.CSSProperties;
  children?: React.ReactNode;
}> = ({
  status: s,
  size: sizeProp,
  layout: layoutProp,
  frame = 'card',
  handle,
  lifted = false,
  corners,
  morph = false,
  footRoom = false,
  editing = false,
  editActions,
  resizeOverlay,
  resizing = false,
  compactNarrow = false,
  className,
  style,
  children,
}) => {
  const cell = frame === 'cell';
  // The Key metrics card footer style: text rows by default, bar rows when set (`accKpiFooterStyle.ts`).
  const footerStyle = useKpiFooterStyle();
  const size: StatusSize = sizeProp ?? (cell ? 'xl' : 'm');
  const layout: StatusLayout = layoutProp ?? (cell ? 'inline' : 'eyebrow');
  const inline = layout === 'inline';
  const figureClass = cn(FIGURE_CLASS[size], compactNarrow && 'max-sm:!text-[24px] max-sm:!leading-[28px]');
  const [card, setCard] = useState<HTMLElement | null>(null);
  // A cell's title and figure line, one block: what the incidents menu hangs from, anchored next to
  // the element hovered. A standalone card is its own block.
  const [content, setContent] = useState<HTMLElement | null>(null);
  const surface = cell ? content : card;
  // A cell's incidents menu hangs from a zero-size anchor at the figure line's foot, 16px left of the figure, so the menu's
  // 16px inset puts its rows' text on the figure's edge.
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  // Near the window's right edge the menu ends on the content instead (its widest, 320px, would pass the window's 8px
  // margin start-aligned): the anchor moves to the line's other end and the menu lines up with its right.
  const [menuEnd, setMenuEnd] = useState(false);
  const hasMenu = !editing && !!s.menu?.items.length;
  useLayoutEffect(() => {
    if (!cell || !hasMenu || !content) return;
    const measure = () => setMenuEnd(content.getBoundingClientRect().left - HOVER_TEXT_INSET + MENU_MAX_W > window.innerWidth - 8);
    measure();
    // Measured again when the person reaches the figure: at mount the page's entrance may still be moving it.
    window.addEventListener('resize', measure);
    content.addEventListener('pointerenter', measure);
    content.addEventListener('focusin', measure);
    return () => {
      window.removeEventListener('resize', measure);
      content.removeEventListener('pointerenter', measure);
      content.removeEventListener('focusin', measure);
    };
  }, [cell, hasMenu, content]);
  // A menu takes the card's action: its rows are what a person goes to.
  const menu = !lifted && !editing && s.menu?.items.length ? s.menu : undefined;
  const hover = useHoverCard();
  const hoverSpec = !lifted && !editing ? s.hover : undefined;
  // The provenance hover card triggers strictly on the card's title and hero
  // figure, never on the whole card, top-three footer items, drag grip, or sparkline.
  const hoverHandlers = hoverSpec
    ? {
        onPointerEnter: (e: React.PointerEvent<HTMLElement>) => {
          if (e.pointerType === 'touch') return;
          if (e.target instanceof Element && e.target.closest('[data-truncated]')) return;
          hover.enter(e.currentTarget);
        },
        onPointerLeave: () => hover.schedule(false, ACC_HOVER_CLOSE_MS),
        onFocus: (e: React.FocusEvent<HTMLElement>) => {
          if (e.target instanceof Element && e.target.hasAttribute('data-truncated')) return;
          if (e.currentTarget.querySelector('[data-truncated]') && e.target instanceof Element && e.target.matches('[data-acc-status-link]')) return;
          if (focusVisible(e.target)) hover.show();
        },
        onBlur: (e: React.FocusEvent<HTMLElement>) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) hover.close();
        },
      }
    : undefined;
  const actsFocusHandlers = hoverSpec
    ? {
        onFocus: (e: React.FocusEvent<HTMLElement>) => {
          if (focusVisible(e.target)) hover.show();
        },
        onBlur: (e: React.FocusEvent<HTMLElement>) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) hover.close();
        },
      }
    : undefined;
  // An unmeasured figure ('–') never links.
  const link = !lifted && !editing && !menu && s.value !== '\u2013' ? s.link : undefined;
  const external = link ? isExternalHref(link.href) : false;
  const { focused: linkFocused, focusProps: linkFocusProps } = useKeyboardFocus();
  // Only a standalone card acts; a Key metrics cell reads like its neighbours, with no click or state layer. A card with a
  // foot does not act either: the foot is its action, and a link inside a button is no valid control.
  const acts = !cell && !editing && !menu && !s.foot && !!s.onClick;
  const title = (
    <span className={ACC_STATUS_TITLE} data-acc-status-title="" data-acc-status-hover-trigger={hoverSpec ? 'title' : undefined} {...hoverHandlers}>
      {s.title}
    </span>
  );
  // The menu figure aligns itself to its top (`self-start`); its own wrapper is the baseline item on the inline line.
  const menuFigure = menu && (
    <StatusMenuFigure id={s.id} value={s.value} menu={menu} card={surface} anchor={cell ? menuAnchor : undefined} align={cell && menuEnd ? 'right' : 'left'} className={figureClass} />
  );
  const rawFigure = (
    <span
      className={figureClass}
      data-acc-status-figure
      data-acc-status-hover-trigger={!link && !menu && hoverSpec ? 'figure' : undefined}
      {...(!link && !menu ? hoverHandlers : undefined)}
    >
      {s.unit ? (
        <>
          {s.value}
          <span className="sr-only"> </span>
          <span className="ms-1 body-small font-normal text-ui-on-surface" data-acc-status-unit="">
            {s.unit}
          </span>
        </>
      ) : (
        <TruncatedText text={s.value} focusable={!link} open={linkFocused} className="block max-w-full" />
      )}
    </span>
  );
  const inlineDetail = s.detail?.trim() ? s.detail : undefined;
  // A card's figure never repeats a unit already named in its title, and redundant subtext is omitted outright
  // (never shown at rest or moved into the hover card).
  const fullFigure = s.unit ? `${s.value} ${s.unit}` : s.value;
  const headerUnitRepeat = !lifted ? figureRepeatsHeaderUnit(s.title, s.value, s.unit) : null;
  if (headerUnitRepeat) {
    sdkWarn(sdkHeaderUnitRepeatWarning('StatusCard', s.title, fullFigure, headerUnitRepeat));
  }
  const detailRepeats = !lifted && Boolean(inlineDetail && repeatsFigure(fullFigure, inlineDetail));
  const redundantDetailReason = !lifted && inlineDetail ? redundantSubtextReason(s.title, fullFigure, inlineDetail) : null;
  if (redundantDetailReason && inlineDetail) {
    sdkWarn(sdkRedundantSubtextWarning('StatusCard', fullFigure, inlineDetail, redundantDetailReason));
  }
  let redundantHover = false;
  if (!lifted && s.hover?.bullets?.length) {
    for (const bullet of s.hover.bullets) {
      if (typeof bullet.text !== 'string') continue;
      const hoverReason = redundantHoverBulletReason(s.title, fullFigure, bullet.text);
      if (hoverReason) {
        redundantHover = true;
        sdkWarn(sdkRedundantSubtextWarning('StatusCard', fullFigure, bullet.text, hoverReason, 'hover'));
        break;
      }
    }
  }
  useLayoutEffect(() => {
    if (lifted || !card) return;
    // Key metrics and scorecard cells never render a positive/green status dot.
    if (cell && elementHasPositiveStatusDot(card)) {
      card.setAttribute('data-sdk-positive-mark', 'true');
      sdkWarn(sdkPositiveStatusDotWarning('StatusCard'));
    } else {
      card.removeAttribute('data-sdk-positive-mark');
    }
    if (!children) return;
    if (!detailRepeats) {
      const hit = elementRepeatsFigure(card);
      if (hit) {
        card.setAttribute('data-sdk-figure-repeat', 'true');
        sdkWarn(sdkFigureRepeatWarning('StatusCard', hit.figure, hit.subtext));
      } else {
        card.removeAttribute('data-sdk-figure-repeat');
      }
    }
    if (!redundantDetailReason) {
      const redundantHit = elementHasRedundantSubtext(card);
      if (redundantHit) {
        card.setAttribute('data-sdk-redundant-subtext', redundantHit.reason);
        if (redundantHit.reason !== 'repeats-figure') {
          sdkWarn(sdkRedundantSubtextWarning('StatusCard', redundantHit.figure, redundantHit.subtext, redundantHit.reason));
        }
      } else {
        card.removeAttribute('data-sdk-redundant-subtext');
      }
    }
  });
  const hasInlineSub = inline && Boolean(s.change || inlineDetail);
  const linkLabel = link
    ? [
        s.unit ? `${s.value} ${s.unit}` : s.value,
        inline ? s.change?.label : undefined,
        inline ? inlineDetail : undefined,
        link.label,
      ]
        .filter(Boolean)
        .join(', ')
    : undefined;
  const arrow = (
    <span
      aria-hidden
      data-acc-status-arrow=""
      className={cn(
        'flex shrink-0 items-center justify-center self-center text-ui-on-surface-variant opacity-0 transition-[opacity,transform] duration-short3 ease-standard group-hover/acc-fig:translate-x-0.5 group-hover/acc-fig:opacity-100 group-focus-visible/acc-fig:translate-x-0.5 group-focus-visible/acc-fig:opacity-100 motion-reduce:transition-none',
        hasInlineSub ? '-my-1 -ms-1 size-4' : '-ms-1 size-5',
      )}
    >
      <Icon size={hasInlineSub ? 16 : 20}>{external ? 'open_in_new' : 'chevron_right'}</Icon>
    </span>
  );
  // Preserve the exact flex-wrap figure/subtext grouping when editing disables a card's link so entering inline edit
  // causes zero vertical height shift on cards with wrapped subtext + sparkline (e.g. p95 latency).
  const keepLinkLayout = !lifted && editing && !menu && s.value !== '\u2013' && Boolean(s.link);
  const figure = menuFigure ? (
    inline ? (
      <span className="inline-flex">{menuFigure}</span>
    ) : (
      menuFigure
    )
  ) : link ? (
    <a
      href={link.href}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      aria-label={linkLabel}
      data-acc-status-link=""
      data-acc-status-hover-trigger={hoverSpec ? 'figure' : undefined}
      onPointerEnter={hoverHandlers?.onPointerEnter}
      onPointerLeave={hoverHandlers?.onPointerLeave}
      onFocus={(e) => {
        linkFocusProps.onFocus(e);
        hoverHandlers?.onFocus(e);
      }}
      onBlur={(e) => {
        linkFocusProps.onBlur();
        hoverHandlers?.onBlur(e);
      }}
      onClick={(e) => {
        if (!link.onOpen || !plainClick(e)) return;
        e.preventDefault();
        e.stopPropagation();
        link.onOpen();
      }}
      className={cn(
        'group/acc-fig -ms-2 inline-flex min-w-0 max-w-full flex-wrap items-baseline gap-x-1.5 gap-y-1 rounded-medium ps-2 pe-1 no-underline transition-colors duration-short3 ease-standard hover:bg-ui-state-hover active:bg-ui-state-pressed',
        ACC_FOCUS_RING,
      )}
    >
      {rawFigure}
      {hasInlineSub ? (
        <span className="inline-flex min-w-0 max-w-full flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
          <AccStatusSub s={s} inline />
          {arrow}
        </span>
      ) : (
        arrow
      )}
    </a>
  ) : keepLinkLayout ? (
    <span className="-ms-2 inline-flex min-w-0 max-w-full flex-wrap items-baseline gap-x-1.5 gap-y-1 ps-2 pe-1">
      {rawFigure}
      {hasInlineSub && (
        <span className="inline-flex min-w-0 max-w-full flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
          <AccStatusSub s={s.detailAction ? { ...s, detailAction: undefined } : s} inline />
        </span>
      )}
    </span>
  ) : (
    rawFigure
  );
  // A linked figure (or its edit-mode geometry mirror) carries its inline change inside the wrapper, so the line draws it only when absent.
  const inlineSub =
    link || keepLinkLayout ? null : (
      <AccStatusSub s={(lifted || editing) && s.detailAction ? { ...s, detailAction: undefined } : s} inline />
    );
  // The series' sparkline, at the figure line's end, when its owner gave at least 3 points (with or without prior change).
  const spark = !s.footerChart && s.series && s.series.values.length >= 3 ? <AccStatusSpark series={s.series} still={lifted || editing} /> : null;
  // The grip's corner, on a card that reorders and on its drag ghost: the room stays at rest, so the title never runs under
  // the grip, and the ghost's title truncates as the card's. The change sits on the figure's line and never fades.
  const handleClass = editing ? ACC_STATUS_HANDLE_EDITING : ACC_STATUS_HANDLE;
  const corner = cell && (handle || lifted) && (
    <span className={ACC_STATUS_CORNER} data-acc-status-corner="">
      {handle && !lifted && (
        <span className={handleClass} data-acc-status-handle="">
          {handle}
        </span>
      )}
    </span>
  );
  const trailingHeaderControls =
    cell && editing && editActions && !lifted ? (
      <span className="ms-auto flex shrink-0 items-center gap-0.5" data-acc-status-actions="">
        <span className="inline-flex h-[1lh] shrink-0 items-center gap-0.5" data-acc-status-edit-actions="">
          {editActions}
        </span>
        {handle && (
          <span className={ACC_STATUS_CORNER_INLINE} data-acc-status-corner="">
            <span className={ACC_STATUS_HANDLE_EDITING} data-acc-status-handle="">
              {handle}
            </span>
          </span>
        )}
      </span>
    ) : (
      corner
    );
  const inner = cell ? (
    <>
      <span className={ACC_STATUS_HEAD} data-acc-status-head="">
        <span
          className="inline-flex min-w-0 items-center"
          data-acc-status-hover-trigger={hoverSpec ? 'title' : undefined}
          {...hoverHandlers}
        >
          <TruncatedText text={s.title} focusable={!lifted} className={ACC_STATUS_TITLE} data={{ 'data-acc-status-title': '' }} />
        </span>
        {s.mark && (
          <span className="inline-flex shrink-0 items-center" data-acc-status-mark="">
            {s.mark}
          </span>
        )}
        {trailingHeaderControls}
      </span>
      <span className={ACC_STATUS_LINE} data-acc-status-line>
        {figure}
        {inlineSub}
        {spark}
      </span>
    </>
  ) : (
    <>
      {(layout === 'eyebrow' || inline) && title}
      {inline ? (
        <span className={ACC_STATUS_LINE} data-acc-status-line>
          {figure}
          {inlineSub}
          {spark}
        </span>
      ) : (
        figure
      )}
      {layout === 'figureFirst' && title}
      {!inline && <AccStatusSub s={s} />}
    </>
  );
  // The foot: after the footer's rows; or, on a cell of a group where another card has a foot, the
  // same line kept empty. A card with no footer draws the footer's line all the same, where a footer's would be (16px under
  // the figure line; on the standalone card its 4px row gap and 12px), and its foot at least 12px under it, on the card's
  // bottom inset: in a row of taller cards the line meets theirs and the foot meets their feet. A cell with neither draws
  // nothing.
  const footLine = s.foot || footRoom ? <AccStatusFoot foot={s.foot} still={lifted || editing} /> : null;
  const footBlock = s.foot ? (
    <div className={cn('flex flex-1 flex-col', cell ? 'pt-4' : 'pt-3')} data-acc-status-footer="">
      <div className={cn(ACC_CARD_DIVIDER_ABOVE, 'flex flex-1 flex-col justify-end pt-3')}>
        <AccStatusFoot foot={s.foot} under={false} still={lifted || editing} />
      </div>
    </div>
  ) : null;
  const body = cell ? (
    <span className={cn(ACC_STATUS_ROOM, compactNarrow && 'max-sm:!p-1.5 max-sm:justify-between')}>
      <span ref={setContent} className={cn('relative flex min-w-0 flex-col gap-3', compactNarrow && 'max-sm:gap-1.5')} data-acc-status-content>
        {inner}
        {menu && (
          <span
            ref={setMenuAnchor}
            aria-hidden
            data-acc-status-menu-anchor
            className={cn('pointer-events-none absolute bottom-0 h-0 w-0', menuEnd ? '-right-4' : '-left-4')}
          />
        )}
      </span>
      {s.footerChart ? (
        <StatusFooterChartView chart={s.footerChart} still={lifted || editing} />
      ) : (
        <>
          {s.footer && <AccStatusFooterRows footer={s.footer} plain={footerStyle === 'text'} live={!lifted && !editing} foot={footLine} />}
          {!s.footer && footBlock}
        </>
      )}
      {s.body}
      {children}
    </span>
  ) : (
    <>
      {inner}
      {children}
      {footBlock}
    </>
  );
  if (cell && lifted) {
    return (
      <div aria-hidden id={`${s.id}-ghost`} data-acc-status-size={size} style={style} className={cn(ACC_STATUS_CELL_LIFTED, className)}>
        {body}
      </div>
    );
  }
  const hoverAnchor = surface ?? card;
  const hoverNode = (
    <AnimatePresence>
      {hover.open && hoverAnchor && hoverSpec && (
        <HoverCard
          key="status-hover"
          title={hoverSpec.title ?? s.title}
          meta={
            hoverSpec.metaAttr && typeof hoverSpec.meta === 'string' ? (
              <span {...{ [hoverSpec.metaAttr]: '' }}>{hoverSpec.meta}</span>
            ) : (
              hoverSpec.meta
            )
          }
          anchor={hoverAnchor}
          inset={cell ? 16 : 0}
          align="fit"
          interactive={false}
          marker={hoverSpec.marker ?? 'data-acc-status-hovercard'}
          bullets={hoverSpec.bullets}
          onPointerEnter={hover.hold}
          onPointerLeave={() => hover.schedule(false, ACC_HOVER_CLOSE_MS)}
        />
      )}
    </AnimatePresence>
  );
  const root = (node: React.ReactNode) =>
    cell && s.spot ? (
      <Spot id={s.spot} corner="card" className="flex min-w-0 flex-1">
        {node}
      </Spot>
    ) : (
      node
    );
  return acts ? (
    <>
      <button
        ref={setCard}
        id={s.id}
        type="button"
        data-acc-status-size={size}
        data-sdk-figure-repeat={detailRepeats ? 'true' : undefined}
        data-sdk-header-unit-repeat={headerUnitRepeat ? 'true' : undefined}
        data-sdk-redundant-subtext={redundantDetailReason ?? undefined}
        data-sdk-redundant-hover={redundantHover ? 'true' : undefined}
        style={style}
        onClick={s.onClick}
        aria-label={s.actionLabel}
        className={cn(ACC_STATUS_CARD, ACC_CARD_STATE_LAYER, `w-full text-left ${ACC_FOCUS_RING}`, className)}
        {...actsFocusHandlers}
      >
        {body}
      </button>
      {hoverNode}
    </>
  ) : (
    <>
      {root(
        <div
          ref={setCard}
          id={s.id}
          data-acc-status-size={size}
          data-sdk-figure-repeat={detailRepeats ? 'true' : undefined}
          data-sdk-header-unit-repeat={headerUnitRepeat ? 'true' : undefined}
          data-sdk-redundant-subtext={redundantDetailReason ?? undefined}
          data-sdk-redundant-hover={redundantHover ? 'true' : undefined}
          data-card-editing={editing ? '' : undefined}
          style={style}
          className={cn(
            // Inside a spot's column box the cell grows to the row's height, as its neighbours do in theirs.
            cell
              ? cn(ACC_STATUS_CELL, corners, morph && ACC_STATUS_MORPH, s.spot && 'flex-1', compactNarrow && 'max-sm:!p-2 max-sm:aspect-square')
              : cn(ACC_STATUS_CARD, 'w-full', resizeOverlay ? 'relative' : undefined),
            resizing && ACC_CARD_RESIZING,
            className,
          )}
          data-compact-narrow={compactNarrow ? '' : undefined}
          data-acc-group-cell={cell && corners ? '' : undefined}
          data-acc-status-frame={cell ? '' : undefined}
        >
          {body}
          {resizeOverlay}
        </div>,
      )}
      {hoverNode}
    </>
  );
};

/**
 * A row of statuses that does not reorder, as the same connected group as Key metrics: the cells 4px
 * apart, the card corner on the group's outer corners and UI kit small inside, as many across as there are up to four
 * from a 900px window, two across under it. For a host of the same cell that is no Key metrics
 * section: the trace's facts (`size="m"`). A Key metrics section reorders through `AccStatusGrid`, the same group.
 */
export const StatusCards: React.FC<{
  statuses: Status[];
  size?: StatusSize;
  compactNarrow?: boolean;
  className?: string;
  'data-o22-mark'?: string;
}> = ({ statuses, size, compactNarrow = false, className, ...rest }) => {
  // A foot on any card keeps its line on every card with a footer.
  const footRoom = statuses.some((s) => s.foot);
  const gridClass = compactNarrow ? compactStatusGridClassOf(statuses.length) : statusGridOf(statuses.length);
  const cornersFor = (i: number) =>
    compactNarrow
      ? groupCornerClass(i, statuses.length, compactStatusGroupLayoutOf(statuses.length))
      : statusCornersOf(i, statuses.length);
  return (
    <ul
      className={cn(gridClass, className)}
      data-o22-mark={rest['data-o22-mark']}
      data-acc-status-group=""
      data-compact-narrow={compactNarrow ? '' : undefined}
    >
      {statuses.map((s, i) => (
        <li key={s.id} className={ACC_STATUS_LI}>
          <StatusCard
            status={s}
            frame="cell"
            size={size}
            corners={cornersFor(i)}
            footRoom={footRoom}
            compactNarrow={compactNarrow}
          />
        </li>
      ))}
    </ul>
  );
};
