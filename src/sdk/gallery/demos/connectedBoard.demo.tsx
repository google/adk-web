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


import React from 'react';
import {
  SDK_DEMO_CONNECTED_BOARD_CARDS,
  SDK_DEMO_CONNECTED_BOARD_LABEL,
  SDK_DEMO_CONNECTED_BOARD_TITLE,
  sdkDemoConnectedBoardReadout,
} from '../../../copy/sdkConnectedBoard.ts';
import { cn } from '../../../lib/utils.ts';
import { ACC_CARD, ACC_CARD_FIGURE, ACC_CARD_HEADER, ACC_CARD_MUTED, ACC_CARD_TITLE } from '../../../ui/shared/card.ts';
import { ConnectedCards, useConnectedCardsOrder } from '../../patterns/connected-cards/ConnectedCards.tsx';
import type { SdkDemo } from '../registry.ts';

type Card = (typeof SDK_DEMO_CONNECTED_BOARD_CARDS)[number];
const byId = new Map<string, Card>(SDK_DEMO_CONNECTED_BOARD_CARDS.map((card) => [card.id, card]));

/**
 * One subject's cards as a board (`form="board"`): mixed widths fill the rows and the outline stays one rectangle, a
 * grip on every card. Drag a tile or the full-width card: it lifts whole (`ghost="card"`), goes anywhere, the others
 * glide and resize out of its way, and on the drop the card itself lands on the drop spring. Keys on a grip move it.
 */
const ConnectedBoardDemo: React.FC = () => {
  const [order, setOrder] = useConnectedCardsOrder(
    'sdk-demo-board',
    SDK_DEMO_CONNECTED_BOARD_CARDS.map((card) => card.id),
  );
  return (
    <div className="flex flex-col gap-4">
      <ConnectedCards
        id="sdk-demo-connected-board"
        label={SDK_DEMO_CONNECTED_BOARD_LABEL}
        items={order.map((id) => ({ id, label: byId.get(id)!.label, width: byId.get(id)!.width }))}
        onReorder={setOrder}
        form="board"
        frame="host"
        ghost="card"
        renderCard={(item, ctx) => (
          <div className={cn(ACC_CARD, 'flex-1', ctx.corners)}>
            <div className={cn(ACC_CARD_HEADER, 'justify-between gap-4')}>
              <h3 className={ACC_CARD_TITLE}>{item.label}</h3>
              {ctx.handle}
            </div>
            <span className={ACC_CARD_FIGURE}>{byId.get(item.id)!.figure}</span>
            <span className={ACC_CARD_MUTED}>{byId.get(item.id)!.detail}</span>
          </div>
        )}
      />
      <p className="body-small text-ui-on-surface-variant" data-sdk-part="connected-cards-board-demo-readout">
        {sdkDemoConnectedBoardReadout(order.map((id) => byId.get(id)!.label))}
      </p>
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'connected-cards-board',
  kind: 'pattern',
  family: 'connected-cards',
  title: SDK_DEMO_CONNECTED_BOARD_TITLE,
  helpers: ['ConnectedCards', 'useConnectedCardsOrder', 'connectedCardsBoardTreatment', 'connectedCardsLiftTreatment', 'boardCornerClasses', 'dropSeconds', 'releaseSpeed'],
  Component: ConnectedBoardDemo,
};
