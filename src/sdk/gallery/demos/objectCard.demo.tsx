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
import { SDK_OBJECT_CARD_DEMO as CARDS, SDK_OBJECT_CARD_HINT, SDK_OBJECT_CARD_TITLE } from '../../../copy/sdkObjectCard.ts';
import { ObjectCard, ObjectCardGallery, type ObjectCardItem } from '../../patterns/object-card/ObjectCard.tsx';
import type { SdkDemo } from '../registry.ts';

type Card = (typeof CARDS)[number];
const itemsOf = (card: Card): ObjectCardItem[] =>
  card.items.map((item) => ({
    id: item.id,
    label: item.label,
    state: { done: item.done, label: item.state },
    hover: { meta: item.meta, lines: [item.line], actions: [{ id: `demo-oc-${card.id}-${item.id}-act`, label: item.action, onClick: () => undefined }] },
  }));

/** Three objects with a state as one connected gallery: title, corner dot, a list whose items hold their actions, one CTA. */
export const ObjectCardDemo: React.FC = () => (
  <div className="flex flex-col gap-3" data-demo="object-card">
    <ObjectCardGallery id="demo-object-cards" count={CARDS.length} minWidth={260}>
      {({ index, className, style }) => {
        const card = CARDS[index];
        return (
          <ObjectCard
            key={card.id}
            id={`demo-oc-${card.id}`}
            title={card.title}
            summary={{ meta: card.kind, lines: [card.feeds] }}
            status={card.status}
            items={itemsOf(card)}
            cta={{ label: card.cta, onClick: () => undefined }}
            className={className}
            style={style}
          />
        );
      }}
    </ObjectCardGallery>
    <p className="body-small text-ui-on-surface-variant">{SDK_OBJECT_CARD_HINT}</p>
  </div>
);

export const demo: SdkDemo = {
  id: 'object-card',
  kind: 'pattern',
  family: 'object-card',
  title: SDK_OBJECT_CARD_TITLE,
  helpers: ['ObjectCard', 'ObjectCardGallery', 'objectCardTreatment'],
  Component: ObjectCardDemo,
};
