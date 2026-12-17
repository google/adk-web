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
 * A page section's card (consistent corner radius and paddings, on Home and the
 * Contract page). One owner, so every section that draws its body in a card
 * draws the same one: the in-page card frame (`ACC_CARD`: surface-bright with the inset edge, UI kit large corners,
 * 16px on every side) around an 8px room (`ACC_SECTION_CARD_ROOM`), so the content sits 24px from
 * the card's edges, UI kit spacing `xxl`: the room of the key-metrics reference, which the Key
 * metrics card (`ACC_STATUS_LI`, a `p-2` wrapper around a `p-4` cell) and the Fleet map's grid (`p-6` group blocks in a
 * card with no padding) already give. A row's highlight still reaches 8px past the content, so on every section card it
 * ends 16px from the card's edge, where the Key metrics' acting cell ends its layer.
 *
 * The frame takes no padding or corners from a call site (the guard `shared/calm/__tests__/cardFrames.test.ts`); a host
 * passes layout classes only (`className` on the card, `innerClassName` on the room: a flex column, a gap). Hosts: the
 * Needs attention tables (Alerts, the stage pages), the fleet tables' frame (`FleetAgentsTable`), the Contract page's six
 * sections and its skeleton. Change the room here and in the two owners above together.
 *
 * Its body knows it sits in a section card (`AccSectionCardContext`), so a table in it can follow the gear's Table style:
 * `AdkScrollX` in Card as table spans the card edge to edge and index.css draws the rest.
 *
 * A body that is itself a canvas (the Inspector's Agent graph) passes `canvas`, and the canvas is the card:
 * index.css drops the frame's padding and the room, and draws the card's edge as a 1px border over its fill
 * (the inset ring paints under the card's children, so the canvas would hide it), clipping the canvas to the corners.
 */
import React, { createContext } from 'react';
import { cn } from '../../../lib/utils.ts';
import { ACC_CARD } from '../card.ts';
import { StatusClusterContext, clusterTailClass, useStatusCluster } from './StatusCluster.tsx';

/** The room inside the frame: 8px, so the frame's 16px plus it put the content 24px from the card's edges. */
export const ACC_SECTION_CARD_ROOM = 'p-2';

/**
 * True inside a section card's body: the bleed a table takes in Card as table (24px, the frame's 16px plus the room's
 * 8px) is measured from this card. A table nested in a table resets it to `false` (`AdkScrollX`), so only the section's
 * own table follows it.
 */
export const SectionCardContext = createContext(false);

export const SectionCard: React.FC<
  {
    id?: string;
    /** Layout classes for the card itself (never padding or corners: the frame owns them). */
    className?: string;
    /** Layout classes for the room (a flex column, a gap). */
    innerClassName?: string;
    /** The body is a canvas that runs to the card's edge: no padding or room (set in index.css). */
    canvas?: boolean;
    children: React.ReactNode;
  } & Record<`data-${string}`, string | undefined>
> = ({ id, className, innerClassName, canvas, children, ...data }) => {
  const cluster = useStatusCluster();
  return (
    <div
      id={id}
      data-section-card=""
      data-section-card-canvas={canvas ? '' : undefined}
      data-acc-cluster-tail={cluster?.hasTail ? '' : undefined}
      className={cn(ACC_CARD, clusterTailClass(cluster), className)}
      {...data}
    >
      <div className={cn(ACC_SECTION_CARD_ROOM, innerClassName)}>
        <StatusClusterContext.Provider value={null}>
          <SectionCardContext.Provider value>{children}</SectionCardContext.Provider>
        </StatusClusterContext.Provider>
      </div>
    </div>
  );
};
