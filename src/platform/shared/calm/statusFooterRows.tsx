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
 * A Key metrics card footer's rows: their
 * types, their recipe and their one renderer, the rows under the card's thin line (`AccStatusFooterRows` in
 * `AccStatusCard.tsx`). `AccStatusCard.tsx` re-exports the types, which the builders read from there.
 */
import React from 'react';
import { useInRouterContext } from 'react-router-dom';
import { cn } from '../../../lib/utils.ts';
import { ROUTES } from '../../../routes.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { Tooltip } from '../../../ui/tooltip/Tooltip.tsx';
import { TruncatedText } from '../../../sdk/patterns/truncated-text/TruncatedText.tsx';
import { useKeyboardFocus } from '../../../ui/shared/useKeyboardFocus.ts';
import { useAppHref, useAppNavigate } from '../../core/state.ts';
import { VIZ_INK, VIZ_TONE_TEXT, type VizTone } from '../../../ui/shared/dataviz/viz.ts';
import { ACC_FOCUS_RING, ACC_ROW_BLEED, ACC_ROW_HOVER } from '../../../ui/shared/hoverInk.ts';

export interface StatusFooterTarget {
  route: string;
  query?: Record<string, string>;
}

/** One footer row: its label, its bar's length and its value, as text at the row's end. */
export interface StatusFooterRow {
  label: string;
  value: string;
  /**
   * The agent the row names, by id, when the row is one agent ("inventory_agent" in Error rate's footer): the row is then a
   * link to that agent's Overview. Unset for a row that is no single agent: a model, an
   * environment, a severity, a median.
   */
  agent?: string;
  /**
   * The row's destination: the page the card's figure opens, narrowed to the row (an environment in Active deployments, a
   * model in Spend, an agent in Error rate), with its own hover state.
   * It wins over `agent`'s Overview fallback.
   */
  to?: StatusFooterTarget;
  /**
   * The row's size, 0 to 1: its share of the card's whole (the figure the rows make up, or the population they count in),
   * or of the largest row when the rows are rates no whole adds up to (an error rate, a p95). Every row of a footer takes
   * the same whole, so the rows compare: the largest row's bar spans the bar column and each other bar is as long as its
   * share against it. A list footer (`kind: 'list'`) draws no bar, so its rows need none.
   */
  share?: number;
  /**
   * A list row whose value is a movement ("−12 pts", "+1.2 s"): the value takes the move's status role, red for bad news
   * and green for good. Unset for a figure that is not a move ("63%", "29 days ago").
   */
  tone?: VizTone;
}

/**
 * A Key metrics card's footer: up to three rows under a thin line, what makes up
 * the figure (the top three models by tokens or spend, the serving agents per environment), each a label, a bar and its
 * value.
 */
export interface StatusFooter {
  /** The rows' accessible name ("Top models by tokens"): what the rows are. Their tooltip says it where no `title` is set. */
  label: string;
  /**
   * The footer's short name, where `label` is a sentence ("Compared with peers"): the rows' tooltip says it
   * (`accStatusFooterName`); unset, it says `label`.
   */
  title?: string;
  rows: readonly StatusFooterRow[];
  /** One muted line when there are no rows ("No model usage yet"). */
  empty?: string;
  /**
   * `bars` (the default): three columns, the label, a bar compared with the largest and the value as text.
   * `list`: the top three things to look at, worst first, each row's value as text at the row's end and no bar.
   */
  kind?: 'bars' | 'list';
}

/**
 * A footer bar's height, 4px: the product's inline track (the tables' lifecycle dashes, `TRACK_DASH`), one even step under
 * the Data Viz guide's 6px inline bar.
 */
const FOOTER_BAR_PX = 4;
/**
 * A bar footer's three columns, left-aligned and equally spaced: the labels' column as wide as the card's widest label, up to 45% of the row, where a
 * label end-truncates; the bars' column taking what the labels and the values leave; the values' column as wide as the
 * widest value. So the three sit one gap apart on painted edges: the widest label 12px before the bars, the longest bar
 * 12px before the widest value. Before, the labels' column was 45% of the row whatever it held, which left 53 to 136px
 * between the words and the bars beside the 12px between the bars and the values.
 */
const FOOTER_COLUMNS = 'grid-cols-[fit-content(45%)_minmax(0,1fr)_auto]';
/**
 * A bar footer's grid: the three columns every row shares, 12px apart; the rows 4px apart, with three lines' room
 * whatever they hold. Every bar of a card starts on one line; across cards that line follows each card's own labels.
 */
export const ACC_STATUS_FOOTER_GRID = `grid min-h-[calc(3lh+8px)] ${FOOTER_COLUMNS} content-start gap-x-3 gap-y-1 body-small`;
/** A list footer's rows (`kind: 'list'`): one column, the bar footer's rhythm and room. */
const FOOTER_LIST = 'grid min-h-[calc(3lh+8px)] grid-cols-[minmax(0,1fr)] content-start gap-y-1 body-small';
/** A bar footer's row: one line of the shared grid (a subgrid), its label, bar and value on the grid's three columns. */
export const ACC_STATUS_FOOTER_ROW = 'col-span-full grid min-w-0 [grid-template-columns:subgrid] items-center';
/**
 * A list footer's row (`kind: 'list'`): the label, end-truncating, then its value as text ending on the content edge,
 * 12px clear of the label, both on one baseline.
 */
const ACC_STATUS_FOOTER_LIST_ROW = 'flex min-w-0 items-baseline justify-between gap-x-3';
/**
 * The bar's column: one Body S line tall, its bar on the column's start, so every bar of a card starts on one line and grows from it.
 */
const ACC_STATUS_FOOTER_BARS = 'flex h-[1lh] min-w-0 items-center';
/**
 * The value's column: the row's figure as text, "the absolute numbers", tabular and ending on the content edge, so the
 * values of a card line up on their last digit. No value hides behind a hover: a row has no tooltip of its own.
 */
const ACC_STATUS_FOOTER_VALUE = 'whitespace-nowrap text-right tabular-nums';

/**
 * A footer's ink: the primary ink, on-surface, the figure's, on the label and the value alike; the bar alone takes color (`FOOTER_BAR_LEAD`).
 */
const FOOTER_INK = 'text-ui-on-surface';
/**
 * A footer row's bar: ONE bar with no track behind it, thin and simple: a 4px line with round ends. `length` is the share of the bar's
 * column (0 to 1: its share against the footer's largest). A length above 0 is at least the bar's height, so a sliver
 * still reads as a dot; 0 draws nothing.
 */
const FOOTER_BAR = 'h-1 rounded-full';
/**
 * The bars' color, after the UI kit Data Viz guide's bar
 * chart, "each year a step deeper in the UI kit blue, 2027 in the accent": the takeaway, the footer's first row with a bar
 * (the builders sort it first), in Gemini blue, accent-fixed, the UI kit chart series ink (`VIZ_INK.accent`); every
 * other bar a lighter step of the same blue, as context is a lighter step of the data ink. The labels
 * and the values stay in the primary ink.
 */
const FOOTER_BAR_LEAD = VIZ_INK.accent;
const FOOTER_BAR_STEP = VIZ_INK.accentStep;

const FooterBar: React.FC<{ length: number; lead: boolean }> = ({ length, lead }) =>
  length > 0 ? (
    <span
      aria-hidden
      data-acc-footer-fill=""
      data-acc-footer-lead={lead ? '' : undefined}
      className={FOOTER_BAR}
      style={{
        width: `${+(Math.min(1, length) * 100).toFixed(2)}%`,
        minWidth: FOOTER_BAR_PX,
        backgroundColor: lead ? FOOTER_BAR_LEAD : FOOTER_BAR_STEP,
      }}
    />
  ) : null;

/**
 * Each row's bar: its length against the footer's largest row, 0 to 1 (the largest row's bar spans the bars' column and every other bar is as
 * long as its share against it), and whether it is the takeaway, the first row with a bar, in Gemini blue (the builders
 * sort it first).
 */
const accStatusFooterBars = (footer: StatusFooter): { length: number; lead: boolean }[] => {
  const top = Math.max(0, ...footer.rows.map((r) => r.share ?? 0));
  const lead = footer.rows.findIndex((r) => (r.share ?? 0) > 0);
  return footer.rows.map((r, i) => ({ length: top > 0 ? (r.share ?? 0) / top : 0, lead: i === lead }));
};

/** A value's ink: a movement's status role when its builder set a tone, else the footer's ink. */
const valueInk = (r: StatusFooterRow) => (r.tone && r.tone !== 'neutral' ? VIZ_TONE_TEXT[r.tone] : FOOTER_INK);

/**
 * What a footer's rows are, in a few words ("Top models by spend", "Compared with peers"): its short name where its
 * builder wrote one, else the rows' accessible name. The rows' tooltip says it.
 */
export const statusFooterName = (footer: StatusFooter): string => footer.title ?? footer.label;

/**
 * The rows as their tooltip's target (`tip`): one tab stop, so the keyboard reaches what the pointer does, with the
 * product's focus ring 2px around the rows (the sparkline's ring, `VizSparkline`).
 */
const FOOTER_TIP_TARGET = `rounded-extra-small ${ACC_FOCUS_RING}`;
/**
 * A row that names an agent, as a link, or a row with its own
 * `to`: the whole row is the link, its label, bar and value, as an agents table's row is.
 * It takes the product's row highlight (`ACC_ROW_HOVER`: the state layer in the row shape, the pointer, the keyboard ring
 * inside), 8px past the text at each end (`ACC_ROW_BLEED`) and 2px into the 4px between the rows, so no row moves and
 * two rows' highlights never overlap, and a 16px chevron that grows in at the value's end on hover or focus. The label
 * and the value keep their ink; nothing underlines.
 */
const FOOTER_AGENT_ROW = `group/acc-foot-row ${ACC_ROW_HOVER} ${ACC_ROW_BLEED} -my-0.5 py-0.5 max-sm:-my-1 max-sm:py-1`;

/** A plain primary click goes in place; a modified or middle click follows the href (a new tab). */
const plainClick = (e: React.MouseEvent) => !e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

const FooterRowLink: React.FC<{
  target: StatusFooterTarget;
  agent?: string;
  className: string;
  children: (focused: boolean) => React.ReactNode;
}> = ({ target, agent, className, children }) => {
  const navigate = useAppNavigate();
  const query = target.query ?? {};
  const href = useAppHref(target.route, query);
  const { focused, focusProps } = useKeyboardFocus();
  return (
    <a
      href={href}
      data-acc-footer-link=""
      data-acc-footer-agent={agent}
      className={cn(className, FOOTER_AGENT_ROW)}
      {...focusProps}
      onFocus={(e) => {
        focusProps.onFocus(e);
        // When a cut label opens its own tooltip on keyboard focus, keep the footer's outer Tooltip from overwriting it.
        if (e.currentTarget.querySelector('[data-truncated]') && e.currentTarget.matches(':focus-visible')) e.stopPropagation();
      }}
      onClick={(e) => {
        if (!plainClick(e)) return;
        e.preventDefault();
        navigate(target.route, query);
      }}
    >
      {children(focused)}
    </a>
  );
};

/** Keeps focus on a cut non-linked label from bubbling into the footer list's outer Tooltip and losing its slot. */
const keepCutLabelFocus = (e: React.FocusEvent<HTMLLIElement>) => {
  if (e.target instanceof Element && e.target.hasAttribute('data-truncated')) e.stopPropagation();
};

const rowTargetOf = (r: StatusFooterRow): StatusFooterTarget | null =>
  r.to ?? (r.agent ? { route: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, query: { app: r.agent } } : null);

/**
 * A footer's rows, under the card's thin line. A bar footer: three columns the rows share, the label, its bar from one
 * start line, its value as text. A list footer (`kind: 'list'`): the things to look at, worst first, each value as text.
 * `plain` draws a bar footer the list's way, with its bar chart hidden: each row its label and its value at the row's end
 * (the text footer style, the shipped default, `accKpiFooterStyle.ts`), marked
 * `data-acc-footer-plain`. No value hides behind a hover: a row has no tooltip, and no tab stop unless it is a link (`links`), and a screen
 * reader reads each row as its label and its value. The host draws the empty line.
 *
 * `tip` says what the rows are (e.g. the top spenders): the pointer on the rows, or keyboard focus, opens the UI kit plain tooltip with the
 * footer's own name (`accStatusFooterName`), hung from the rows it explains: 6px under them,
 * starting on their start edge, so it covers no row and stands clear of the figure. The rows are then one tab stop
 * (`data-acc-footer-tip`).
 *
 * `links`: a row that names an agent (`agent`) is a link to its Overview, and a row with
 * `to` is a link to its own detail, both through `FooterRowLink`, the row's cells inside
 * it and a chevron at the value's end on hover or focus. Each such row is a tab stop, so the rows' own stop leaves; focus
 * on a row opens the same tooltip. Off for the ghost a drag lifts and outside a router, which draw plain rows.
 */
export const StatusFooterList: React.FC<{ footer: StatusFooter; plain?: boolean; tip?: string; links?: boolean }> = ({
  footer,
  plain = false,
  tip,
  links = false,
}) => {
  const inRouter = useInRouterContext();
  const canLink = links && inRouter;
  const bars = accStatusFooterBars(footer);
  const list = footer.kind === 'list';
  const linked = canLink && footer.rows.some((r) => Boolean(rowTargetOf(r)));
  const target = tip ? { 'data-acc-footer-tip': '', ...(linked ? {} : { tabIndex: 0 }) } : undefined;
  const rows =
    list || plain ? (
      <ul
        aria-label={footer.label}
        {...target}
        className={tip ? cn(FOOTER_LIST, FOOTER_TIP_TARGET) : FOOTER_LIST}
        data-acc-footer-list=""
        data-acc-footer-plain={list ? undefined : ''}
      >
        {footer.rows.map((r) => {
          const rowTo = canLink ? rowTargetOf(r) : null;
          const cells = (rowFocused: boolean) => (
            <>
              <TruncatedText text={r.label} focusable={links && !rowTo} open={rowFocused} className={FOOTER_INK} />{' '}
              <span className={cn('inline-flex shrink-0 items-center whitespace-nowrap tabular-nums', valueInk(r))}>
                <span data-acc-footer-value="">{r.value}</span>
                {rowTo && (
                  <span
                    aria-hidden
                    data-acc-footer-arrow=""
                    className="-me-1 flex w-0 items-center justify-end overflow-hidden text-ui-on-surface-variant opacity-0 transition-[width,opacity] duration-short3 ease-standard group-hover/acc-foot-row:w-4 group-hover/acc-foot-row:opacity-100 group-focus-visible/acc-foot-row:w-4 group-focus-visible/acc-foot-row:opacity-100 motion-reduce:transition-none"
                  >
                    <Icon size={16}>chevron_right</Icon>
                  </span>
                )}
              </span>
            </>
          );
          return rowTo ? (
            <li key={r.label} className="min-w-0" data-acc-footer-row="">
              <FooterRowLink target={rowTo} agent={r.agent} className={ACC_STATUS_FOOTER_LIST_ROW}>
                {cells}
              </FooterRowLink>
            </li>
          ) : (
            <li key={r.label} className={ACC_STATUS_FOOTER_LIST_ROW} data-acc-footer-row="" onFocus={keepCutLabelFocus}>
              {cells(false)}
            </li>
          );
        })}
      </ul>
    ) : (
      <ul
        aria-label={footer.label}
        {...target}
        className={tip ? cn(ACC_STATUS_FOOTER_GRID, FOOTER_TIP_TARGET) : ACC_STATUS_FOOTER_GRID}
        data-acc-footer-bars=""
      >
        {footer.rows.map((r, i) => {
          const rowTo = canLink ? rowTargetOf(r) : null;
          const cells = (rowFocused: boolean) => (
            <>
              <TruncatedText text={r.label} focusable={links && !rowTo} open={rowFocused} className={FOOTER_INK} />{' '}
              <span aria-hidden className={ACC_STATUS_FOOTER_BARS} data-acc-footer-bar="">
                <FooterBar length={bars[i].length} lead={bars[i].lead} />
              </span>{' '}
              <span className={cn(ACC_STATUS_FOOTER_VALUE, 'inline-flex items-center justify-end', valueInk(r))}>
                <span data-acc-footer-value="">{r.value}</span>
                {rowTo && (
                  <span
                    aria-hidden
                    data-acc-footer-arrow=""
                    className="-me-1 flex w-0 items-center justify-end overflow-hidden text-ui-on-surface-variant opacity-0 transition-[width,opacity] duration-short3 ease-standard group-hover/acc-foot-row:w-4 group-hover/acc-foot-row:opacity-100 group-focus-visible/acc-foot-row:w-4 group-focus-visible/acc-foot-row:opacity-100 motion-reduce:transition-none"
                  >
                    <Icon size={16}>chevron_right</Icon>
                  </span>
                )}
              </span>
            </>
          );
          return (
            <li key={r.label} className={ACC_STATUS_FOOTER_ROW} data-acc-footer-row="" onFocus={rowTo ? undefined : keepCutLabelFocus}>
              {rowTo ? (
                <FooterRowLink target={rowTo} agent={r.agent} className={ACC_STATUS_FOOTER_ROW}>
                  {cells}
                </FooterRowLink>
              ) : (
                cells(false)
              )}
            </li>
          );
        })}
      </ul>
    );
  return tip ? (
    <Tooltip content={tip} placement="bottom" align="start">
      {rows}
    </Tooltip>
  ) : (
    rows
  );
};
