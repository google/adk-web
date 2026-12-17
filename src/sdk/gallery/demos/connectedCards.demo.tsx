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
  SDK_DEMO_CONNECTED_CARDS_COLUMNS,
  SDK_DEMO_CONNECTED_CARDS_HOST,
  SDK_DEMO_CONNECTED_CARDS_HOST_LABEL,
  SDK_DEMO_CONNECTED_CARDS_LABEL,
  SDK_DEMO_CONNECTED_CARDS_LEAD,
  SDK_DEMO_CONNECTED_CARDS_TITLE,
  sdkDemoConnectedCardsReadout,
} from '../../../copy/sdkCards.ts';
import { cn } from '../../../lib/utils.ts';
import { ACC_CARD, ACC_CARD_FIGURE, ACC_CARD_MUTED, ACC_CARD_SURFACE, ACC_CARD_TITLE } from '../../../ui/shared/card.ts';
import { ConnectedCards, useConnectedCardsOrder } from '../../patterns/connected-cards/ConnectedCards.tsx';
import type { SdkDemo } from '../registry.ts';

type Column = (typeof SDK_DEMO_CONNECTED_CARDS_COLUMNS)[number];
const byId = new Map<string, Column>(SDK_DEMO_CONNECTED_CARDS_COLUMNS.map((column) => [column.id, column]));
const LEAD = `${ACC_CARD_SURFACE} relative min-w-0 p-6`;
type HostCard = (typeof SDK_DEMO_CONNECTED_CARDS_HOST)[number];
const hostById = new Map<string, HostCard>(SDK_DEMO_CONNECTED_CARDS_HOST.map((card) => [card.id, card]));

/** Two cards the host frames itself (`frame="host"`, the agent overview's status beside its links): each takes `ctx.corners`. */
const HostFramedCards: React.FC = () => {
  const [order, setOrder] = useConnectedCardsOrder(
    'sdk-demo-host',
    SDK_DEMO_CONNECTED_CARDS_HOST.map((card) => card.id),
  );
  return (
    <ConnectedCards
      id="sdk-demo-connected-host"
      label={SDK_DEMO_CONNECTED_CARDS_HOST_LABEL}
      items={order.map((id) => ({ id, label: hostById.get(id)!.label }))}
      onReorder={setOrder}
      columnsClassName="grid-cols-2"
      frame="host"
      renderCard={(item, ctx) => (
        <div className={cn(ACC_CARD, 'flex-1', ctx.corners)}>
          <div className="flex items-center gap-2">
            <span className={ACC_CARD_TITLE}>{item.label}</span>
            <span className="ms-auto flex">{ctx.handle}</span>
          </div>
          <span className={ACC_CARD_FIGURE}>{hostById.get(item.id)!.value}</span>
          <span className={ACC_CARD_MUTED}>{hostById.get(item.id)!.note}</span>
        </div>
      )}
    />
  );
};

/** Three eval runs compared as connected columns under a lead card: drag a header's grip, or use the arrow keys. */
const ConnectedCardsDemo: React.FC = () => {
  const [order, setOrder] = useConnectedCardsOrder(
    'sdk-demo',
    SDK_DEMO_CONNECTED_CARDS_COLUMNS.map((column) => column.id),
  );
  return (
    <div className="flex flex-col gap-4">
      <ConnectedCards
        id="sdk-demo-connected-cards"
        label={SDK_DEMO_CONNECTED_CARDS_LABEL}
        items={order.map((id) => ({ id, label: byId.get(id)!.label }))}
        onReorder={setOrder}
        lead={({ corners }) => (
          <div className={cn(LEAD, corners)}>
            <span className={ACC_CARD_MUTED}>{SDK_DEMO_CONNECTED_CARDS_LEAD}</span>
          </div>
        )}
        renderCard={(item, ctx) => (
          <div className="flex flex-col gap-2">
            <div data-acc-col-head="" className="flex items-center gap-2">
              <span className={ACC_CARD_TITLE}>{item.label}</span>
              <span className="ms-auto flex">{ctx.handle}</span>
            </div>
            <span className={ACC_CARD_FIGURE}>{byId.get(item.id)!.score}</span>
            <span className={ACC_CARD_MUTED}>{byId.get(item.id)!.note}</span>
          </div>
        )}
      />
      <p className="body-small text-ui-on-surface-variant" data-sdk-part="connected-cards-demo-readout">
        {sdkDemoConnectedCardsReadout(order.map((id) => byId.get(id)!.label))}
      </p>
      <HostFramedCards />
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'connected-cards',
  kind: 'pattern',
  family: 'connected-cards',
  title: SDK_DEMO_CONNECTED_CARDS_TITLE,
  helpers: ['ConnectedCards', 'useConnectedCardsOrder', 'connectedCardsTreatment', 'connectedCardsHostTreatment', 'useReorder', 'REORDER_PRESETS.columns', 'createColumnOrder'],
  Component: ConnectedCardsDemo,
};
