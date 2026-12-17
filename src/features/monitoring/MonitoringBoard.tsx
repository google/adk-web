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
 * Monitoring's cards as one connected group, the same treatment as the key metrics cards. Every card can be dragged
 * to reorder them, including the full-width chart.
 *
 * Every card on the page (the turn charts, the summary tiles, the metric charts) is one list through the connected
 * columns owner (`ConnectedColumns`): 4px seams, a grip at the end of every card's header line (the full-width charts'
 * too), the keys, and the person's order kept per page (`useColumnOrder`). A drag lifts the whole card, the Key metrics'
 * way (`ghost="card"`): the card itself on glow 1, every corner the card corner, leaning with the drag's
 * speed, the other cards gliding out of its way.
 *
 * Each card has a width: a full-width chart takes its row, a chart half a row, a summary tile a third (half under `lg`,
 * where every chart takes its row). The cards fill rows in their order, and a row the next card does not fit in closes
 * with its cards widening to fill it: the outline stays one rectangle, so only its four corners take the
 * card corner and every other corner is UI kit small. The browser lays out the rows (a wrapping flex row, each card's
 * basis its width, `grow`), so a held card's place reflows the same way while it moves; the corners read the same rows
 * from the order (`boardRowsOf`). A chart that holds a spot lands under its fill alone: the fill
 * takes the card's corners (`data-acc-col-corners`, index.css).
 */
import React from 'react';
import { motion } from 'framer-motion';
import { cn } from '../../lib/utils.ts';
import { Spot, type SpotStrip } from '../../ui/shared/Spot.tsx';
import type { SpotId } from '../../ui/shared/spot.ts';
import { ACC_CARD_STAGGER_S, cardClass } from '../../ui/shared/motion.ts';
import { ConnectedColumns, useColumnOrder } from '../../platform/shared/calm/ConnectedColumns.tsx';
import type { BoardWidth } from '../../sdk/patterns/connected-cards/board.ts';
import { ACC_MON_BOARD_LABEL } from '../../copy.ts';

// The board's geometry is the owner's board form (`sdk/patterns/connected-cards/board.ts`); its names stay here for the
// page's skeleton and tests.
export {
  BOARD_NARROW,
  BOARD_SLOT,
  BOARD_WIDE,
  boardCornerClasses,
  boardOuterCorners,
  boardRowsOf,
  type BoardWidth,
} from '../../sdk/patterns/connected-cards/board.ts';

export interface BoardCard {
  /** Unique on the board, and the key its place is kept under. */
  key: string;
  /** The card's title: its grip's name and its ghost while held. */
  label: string;
  width: BoardWidth;
  /** The spot this card holds, when any; its words are the landing's screen-reader description. */
  spot?: { id: SpotId; strip?: SpotStrip };
  /** The card, given its corners (with the morph) and its grip for the end of its header line. */
  render: (frame: { className: string; handle: React.ReactNode }) => React.ReactNode;
}

/** Where the person's order is kept (`acc.columns.<key>`). */
const BOARD_STORE = 'monitoring-board';

/** The page's entrance runs 30ms apart over the first cards; the rest, most of them below the fold, enter with the last. */
const STAGGERED = 8;

/** One card of the board: its entrance beat, its width, its corners, and its spot's fill on the same corners. */
const BoardSlot: React.FC<{ card: BoardCard; corners: string; handle: React.ReactNode; custom: number }> = ({ card, corners, handle, custom }) => {
  const body = card.render({ className: cn('flex-1', corners), handle });
  return (
    <motion.div className="flex flex-1 flex-col" variants={cardClass} custom={custom} data-board-width={card.width}>
      {card.spot ? (
        <Spot id={card.spot.id} strip={card.spot.strip} corner="card" className={cn('flex flex-1 flex-col', corners)} data-acc-col-corners="">
          {body}
        </Spot>
      ) : (
        body
      )}
    </motion.div>
  );
};

export const MonitoringBoard: React.FC<{ id: string; storageKey?: string; cards: readonly BoardCard[]; delay: number }> = ({
  id,
  storageKey = BOARD_STORE,
  cards,
  delay,
}) => {
  const [order, setOrder] = useColumnOrder(
    storageKey,
    cards.map((c) => c.key),
  );
  const byKey = new Map(cards.map((c) => [c.key, c]));
  const shown = order.filter((k) => byKey.has(k));
  if (shown.length === 0) return null;
  return (
    <ConnectedColumns
      id={`${id}-board`}
      label={ACC_MON_BOARD_LABEL}
      items={shown.map((k) => ({ id: k, label: byKey.get(k)!.label, width: byKey.get(k)!.width }))}
      onReorder={setOrder}
      // The owner's board form: the wrapping row, each card at its width, the rectangle's corners.
      form="board"
      frame="host"
      // A chart or a tile lifts whole, the Key metrics' way: no collapse to its header.
      ghost="card"
      renderCard={(item, ctx) => (
        <BoardSlot
          card={byKey.get(item.id)!}
          corners={ctx.corners}
          handle={ctx.handle}
          custom={delay + Math.min(ctx.index, STAGGERED) * ACC_CARD_STAGGER_S}
        />
      )}
    />
  );
};
