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
 * `tile-group`: a row or grid of stat tiles that sums up one subject, as one connected group (Design spec: "those cards should connect to each other, similar
 * to the key metrics cards on the home page").
 *
 * - The tiles sit 4px apart (`ACC_GROUP_GAP`), the card corner on the group's outline and UI kit small (8px) where two
 *   tiles meet (`groupCornerClass`), so the set reads as one shape cut into tiles. A short last row's step is a second
 *   outer corner.
 * - The columns come from the group's own width (`useTileGroup`): every tile on one row while each keeps the host's
 *   minimum, else the count that leaves the fewest empty slots in the last row (five tiles read 3 + 2, never 4 + 1).
 * - No grip and no reorder: the tiles are a fixed summary, not a list the person arranges. A Key metrics grid the person
 *   arranges is `StatusGrid` (platform), not this pattern.
 * - Each tile keeps the card anatomy (`ACC_CARD`: the title, then the tile's own figure, trend and detail as children).
 *   Only the gap and the corners are the group's, and a call site sets neither.
 *
 * - `fill` (a gallery of object cards): no row keeps an empty slot; a shorter row's tiles widen to share
 *   it, and only the rectangle's four corners take the card corner. The root then carries its rows (`data-sdk-fill`).
 *
 * The root carries `data-sdk-pattern="tile-group"` and its columns (`data-sdk-columns`); every tile carries
 * `data-sdk-part="tile-group-tile"` and its corners by position (`data-sdk-corners`: `o` outer, `i` inner, in the order
 * top start, top end, bottom start, bottom end). The contract is `treatment.ts`.
 */
import React, { createContext, useContext, useEffect, useLayoutEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { cn } from '../../../lib/utils.ts';
import { ACC_CARD, ACC_CARD_FIGURE, ACC_CARD_HEADER, ACC_CARD_SURFACE, ACC_CARD_TITLE } from '../../../ui/shared/card.ts';
import { ACC_FOCUS_RING } from '../../../ui/shared/hoverInk.ts';
import { groupCornerClass } from '../../../ui/shared/calm/statusGroup.ts';
import { ACC_TILE_GROUP, fillCornerClass } from '../../../ui/shared/calm/tileGroup.ts';
import { cardClass } from '../../../ui/shared/motion.ts';
import { HOVER_CARD_FIGURE_TRIGGER, HoverCard, type HoverBullet, type HoverCardAction } from '../hover-card/HoverCard.tsx';
import { GROUP_CORNERS, groupOuterCorners, type GroupCorners } from '../../core/groups/groupCorners.ts';
import { TILE_MIN_PRESETS } from '../../core/groups/tileGrid.ts';
import { groupFillWord } from '../../core/groups/groupFill.ts';
import { sdkWarn } from '../../core/kernel/dev.ts';
import {
  elementHasPositiveStatusDot,
  elementHasRedundantSubtext,
  elementRepeatsFigure,
  elementRepeatsHeaderUnit,
  sdkFigureRepeatWarning,
  sdkHeaderUnitRepeatWarning,
  sdkPositiveStatusDotWarning,
  sdkRedundantSubtextWarning,
} from '../../core/text/restText.ts';
import { useTileGroup } from '../../react/useTileGroup.ts';

export const TILE_GROUP_PATTERN = 'tile-group';

/** The narrowest a tile gets before its row breaks, by host (`TILE_MIN_PRESETS`): `page` (200px) by default. */
export type TileGroupMinWidth = keyof typeof TILE_MIN_PRESETS;

/** A tile's corners as the `data-sdk-corners` word: `o` for the card corner, `i` for the small one, ss se es ee. */
export const tileCornersWord = (corners: GroupCorners): string => GROUP_CORNERS.map((k) => (corners[k] ? 'o' : 'i')).join('');

interface TileSlot {
  index: number;
  count: number;
  columns: number;
  compact: boolean;
  /** With `fill`: the tile's corners in the filled group and the tracks it spans. */
  fill?: { corners: GroupCorners; span: number };
}

/** A tile outside a group stands alone: the card corner all round. */
const LONE: TileSlot = { index: 0, count: 1, columns: 1, compact: false };
const TileSlotContext = createContext<TileSlot>(LONE);

export interface TileGroupProps {
  id?: string;
  /** The group's accessible name: the subject the tiles sum up ("Monitoring summary"). */
  label: string;
  /** The host's tile minimum (`TILE_MIN_PRESETS`). Default `page`. */
  minWidth?: TileGroupMinWidth;
  /** A placeholder group while the figures load: the root becomes a busy status named by `label`. */
  busy?: boolean;
  /** Hears the columns the group chose, after each change (a readout, a test). */
  onColumnsChange?: (columns: number) => void;
  /**
   * No row with an empty slot (a gallery of object cards): the rows
   * split the tiles as evenly as they can and a shorter row's tiles widen to share it, so the outline is one rectangle.
   * Off by default: a stat tile summary keeps its columns.
   */
  fill?: boolean;
  /** With `fill`, a full-width card joins 4px under the last row, so bottom corners stay small. */
  below?: boolean;
  /** Compact density for narrow columns (e.g. trace figure strips): 12px padding, muted Body S title. */
  compact?: boolean;
  /** `TileGroupTile` elements, in reading order. Anything else is left out. */
  children: React.ReactNode;
}

/** The connected group: measures its own width, sets the columns and hands each tile its place. */
export const TileGroup: React.FC<TileGroupProps> = ({ id, label, minWidth = 'page', busy = false, onColumnsChange, fill = false, below = false, compact = false, children }) => {
  const tiles = React.Children.toArray(children).filter(React.isValidElement);
  const count = Math.max(1, tiles.length);
  const { attach, columns, style, corners, spanOf, fill: rows } = useTileGroup({ count, minWidth: TILE_MIN_PRESETS[minWidth], fill, below });
  useEffect(() => {
    onColumnsChange?.(columns);
  }, [columns, onColumnsChange]);
  return (
    <div
      ref={attach}
      id={id}
      role={busy ? 'status' : 'group'}
      aria-label={label}
      aria-busy={busy || undefined}
      className={cn(ACC_TILE_GROUP, 'min-w-0')}
      style={style}
      data-sdk-pattern={TILE_GROUP_PATTERN}
      data-sdk-columns={columns}
      data-sdk-fill={rows ? groupFillWord(rows) : undefined}
    >
      {tiles.map((tile, index) => (
        <TileSlotContext.Provider key={tile.key ?? index} value={{ index, count, columns, compact, fill: rows ? { corners: corners(index), span: spanOf(index) } : undefined }}>
          {tile}
        </TileSlotContext.Provider>
      ))}
    </div>
  );
};

/** Provenance and optional title actions shown on hover/focus of a `TileGroupTile`'s title and figure. */
export interface TileHover {
  title?: string;
  subtitle?: React.ReactNode;
  bullets?: readonly (string | HoverBullet)[];
  marker?: `data-${string}`;
  /** Actions attach strictly to the title hover card; the figure hover card stays read-only. */
  actions?: readonly HoverCardAction[];
}

export interface TileGroupTileProps {
  id?: string;
  /** The tile's name, as the card anatomy's title (Emphasized Body M). Leave it out for a placeholder tile. */
  title?: React.ReactNode;
  /** Optional hero figure rendered under the title and wrapped with read-only hover provenance when `hover` is set. */
  figure?: React.ReactNode;
  /** Optional baseline-aligned trailing element beside `figure` (e.g. `VizDelta` or a compact count). */
  figureTrailing?: React.ReactNode;
  /** Optional data/id attributes placed on the figure trigger wrapper. */
  figureProps?: Record<string, string | undefined>;
  /** Hover provenance attached to both the tile title and hero figure. */
  hover?: TileHover;
  /** Optional click handler attached strictly to the title trigger (never the figure). */
  onTitleClick?: () => void;
  /** Marks the title trigger with `aria-current="true"` when it selects the active headline metric. */
  titleCurrent?: boolean;
  /** The tile's entrance delay in seconds, on the page's card entrance (`cardClass`). Unset, the tile does not animate. */
  enter?: number;
  /** A placeholder tile: the height of a loaded tile, its content at the foot. */
  skeleton?: boolean;
  /** The tile's own anatomy under its title: the figure, a trend, a sparkline, one muted line. */
  children?: React.ReactNode;
}

/** The skeleton's height: a loaded tile's (title, figure, sparkline and detail). */
const SKELETON = 'h-[180px] justify-end';

/** Compact tile frame for narrow columns: card surface with 12px padding and corners from the group. */
const COMPACT_TILE = `${ACC_CARD_SURFACE} flex min-w-0 flex-col gap-1 rounded-card p-3`;
const COMPACT_TITLE = 'truncate body-small text-ui-on-surface-variant';

/** One tile: the card frame with its corners by its place in the group. */
export const TileGroupTile: React.FC<TileGroupTileProps> = ({
  id,
  title,
  figure,
  figureTrailing,
  figureProps,
  hover,
  onTitleClick,
  titleCurrent,
  enter,
  skeleton = false,
  children,
}) => {
  const { index, count, columns, compact, fill } = useContext(TileSlotContext);
  const tileRef = useRef<HTMLDivElement | null>(null);
  const corners = fill ? fill.corners : groupOuterCorners(index, count, columns);
  const className = cn(compact ? COMPACT_TILE : ACC_CARD, skeleton && SKELETON, fill ? fillCornerClass(corners) : groupCornerClass(index, count, { columns, phone: false }));
  const span = fill && fill.span > 1 ? fill.span : 0;
  useLayoutEffect(() => {
    const el = tileRef.current;
    if (!el || skeleton) return;
    const headerUnitHit = elementRepeatsHeaderUnit(el);
    if (headerUnitHit) {
      el.setAttribute('data-sdk-header-unit-repeat', 'true');
      sdkWarn(sdkHeaderUnitRepeatWarning('TileGroupTile', headerUnitHit.title, headerUnitHit.figure, headerUnitHit.unit));
    } else {
      el.removeAttribute('data-sdk-header-unit-repeat');
    }
    const repeatHit = elementRepeatsFigure(el);
    if (repeatHit) {
      el.setAttribute('data-sdk-figure-repeat', 'true');
      sdkWarn(sdkFigureRepeatWarning('TileGroupTile', repeatHit.figure, repeatHit.subtext));
    } else {
      el.removeAttribute('data-sdk-figure-repeat');
    }
    const redundantHit = elementHasRedundantSubtext(el);
    if (redundantHit) {
      el.setAttribute('data-sdk-redundant-subtext', redundantHit.reason);
      if (redundantHit.reason !== 'repeats-figure') {
        sdkWarn(sdkRedundantSubtextWarning('TileGroupTile', redundantHit.figure, redundantHit.subtext, redundantHit.reason));
      }
    } else {
      el.removeAttribute('data-sdk-redundant-subtext');
    }
    if (elementHasPositiveStatusDot(el)) {
      el.setAttribute('data-sdk-positive-mark', 'true');
      sdkWarn(sdkPositiveStatusDotWarning('TileGroupTile'));
    } else {
      el.removeAttribute('data-sdk-positive-mark');
    }
  });
  const parts = {
    ref: tileRef,
    id,
    className,
    style: span ? { gridColumn: `span ${span} / span ${span}` } : undefined,
    'data-sdk-part': `${TILE_GROUP_PATTERN}-tile`,
    'data-sdk-corners': tileCornersWord(corners),
  };
  const hoverBullets = hover?.bullets?.filter((b): b is string | HoverBullet => Boolean(b));
  const hasHover =
    !skeleton &&
    Boolean(hover && (hover.subtitle !== undefined || (hoverBullets && hoverBullets.length > 0) || (hover.actions && hover.actions.length > 0)));
  const hoverTitle = hover?.title ?? (typeof title === 'string' ? title : '');

  const titleNode =
    title !== undefined && title !== null ? (
      hasHover ? (
        <HoverCard
          title={hoverTitle}
          subtitle={hover?.subtitle}
          bullets={hoverBullets}
          marker={hover?.marker}
          actions={hover?.actions}
          interactive={Boolean(hover?.actions?.length)}
          trigger={(props, merge) => (
            <button
              type="button"
              {...(onTitleClick ? merge({ onClick: onTitleClick }) : props)}
              aria-current={titleCurrent ? 'true' : undefined}
              className={cn(
                'inline-flex min-w-0 max-w-full items-center rounded-extra-small text-left',
                onTitleClick ? 'cursor-pointer' : 'cursor-default',
                ACC_FOCUS_RING,
              )}
            >
              {title}
            </button>
          )}
        />
      ) : onTitleClick ? (
        <button
          type="button"
          onClick={onTitleClick}
          aria-current={titleCurrent ? 'true' : undefined}
          className={cn('inline-flex min-w-0 max-w-full cursor-pointer items-center rounded-extra-small text-left', ACC_FOCUS_RING)}
        >
          {title}
        </button>
      ) : (
        title
      )
    ) : null;

  const figureElement =
    figure !== undefined && figure !== null
      ? React.isValidElement(figure)
        ? figure
        : <span className={ACC_CARD_FIGURE}>{figure}</span>
      : null;

  const figureRow =
    figureElement !== null || figureTrailing !== undefined ? (
      <div className={compact ? 'flex min-w-0 flex-wrap items-baseline gap-x-2' : 'flex flex-wrap items-baseline gap-x-3 gap-y-1'}>
        {figureElement !== null &&
          (hasHover ? (
            <HoverCard
              title={hoverTitle}
              subtitle={hover?.subtitle}
              bullets={hoverBullets}
              marker={hover?.marker}
              interactive={false}
              trigger={(props) => (
                <button type="button" {...props} {...figureProps} className={HOVER_CARD_FIGURE_TRIGGER}>
                  {figureElement}
                </button>
              )}
            />
          ) : figureProps ? (
            <span {...figureProps} className="inline-flex items-baseline gap-1">
              {figureElement}
            </span>
          ) : (
            figureElement
          ))}
        {figureTrailing}
      </div>
    ) : null;

  const body = (
    <>
      {titleNode !== null &&
        (compact ? (
          <h3 className={COMPACT_TITLE} title={typeof title === 'string' && !hasHover ? title : undefined} data-sdk-part={`${TILE_GROUP_PATTERN}-title`}>
            {titleNode}
          </h3>
        ) : (
          <div className={ACC_CARD_HEADER} data-sdk-part={`${TILE_GROUP_PATTERN}-title`}>
            <h3 className={cn(ACC_CARD_TITLE, 'min-w-0 flex-1')}>{titleNode}</h3>
          </div>
        ))}
      {figureRow}
      {children}
    </>
  );
  return enter === undefined ? (
    <div {...parts}>{body}</div>
  ) : (
    <motion.div {...parts} variants={cardClass} custom={enter}>
      {body}
    </motion.div>
  );
};
