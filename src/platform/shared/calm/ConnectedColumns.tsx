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
 * Connected columns: the kit's adapter of the SDK `connected-cards`
 * pattern (`src/sdk/patterns/connected-cards/ConnectedCards.tsx`), which owns the treatment: 4px seams, the card corner
 * on the outline and UI kit small where two cards meet, the lead card, the grip, the drag (mouse and pen, the compact
 * leaning ghost kept over the group, the neighbours' spring, Escape), the swap glide of a reorder the host makes, the
 * gesture sound, the keys and the live region. It also owns Monitoring's whole-card
 * lift (`ghost="card"`), the freeform drag, the size glide and the card that lands itself on the drop
 * spring (`landCard`), and the board form (`form="board"`). The names and props
 * stay, so no caller changes; `useColumnOrder` is the pattern's `useConnectedCardsOrder` (`createColumnOrder`,
 * `acc.columns.<key>`).
 */
import { ConnectedCards, useConnectedCardsOrder, type ConnectedCardItem } from '../../../sdk/patterns/connected-cards/ConnectedCards.tsx';

export type ColumnItem = ConnectedCardItem;

export const ConnectedColumns = ConnectedCards;

/**
 * A person's column order, kept per page (`acc.columns.<key>`): the saved order of the ids still present, then any
 * new id where the host lists it. Changing the set never drops a saved place.
 */
export const useColumnOrder = useConnectedCardsOrder;
