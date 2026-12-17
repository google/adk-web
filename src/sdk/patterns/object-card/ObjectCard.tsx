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
 * `object-card`: one card for one object that has a state, on every page that shows such objects,
 * with one treatment kept consistent across the different pages.
 *
 * Anatomy (the contract is `treatment.ts`):
 * - The title at the top start, alone on its line (no subtitle, tag or glyph). What the object is opens from the title
 *   on hover and keyboard focus (`summary`), in a hover card.
 * - The status as one dot in the top end corner, named in words by its tooltip and accessible name.
 * - The body: a list, one line per item (`items`), never a table or label | value rows. An item's details and its own
 *   actions sit in its hover card (the hover card form for per-item actions, `HoverDialogFloat`: a key moves focus in,
 *   Escape hands it back).
 * - The footer: one CTA, the card button, at the start edge of the card's foot.
 *
 * A gallery of object cards is one connected group: `ObjectCardGallery`
 * lays the cards on the kit tile group with `fill` (4px seams, small inner corners, a short last row filled), so a host
 * passes no corner or span itself.
 *
 * The drawing is the kit's `ObjectCard` (`src/ui/shared/ObjectCard.tsx`, same props): the kit may not import a pattern
 * (`acc/layer-boundaries`), and kit hosts and the rule name that file. This module is the one import for a screen.
 */
import React from 'react';
import { ACC_TILE_GROUP, useTileGroup } from '../../../ui/shared/calm/tileGroup.ts';

import { ObjectCard as KitObjectCard, type ObjectCardProps } from '../../../ui/shared/ObjectCard.tsx';
import { cn } from '../../../lib/utils.ts';
import { ACC_CARD, ACC_CARD_HEADER, ACC_CARD_TITLE } from '../../../ui/shared/card.ts';
import { SkeletonBone, SkeletonCardButton, SkeletonLine } from '../../../ui/feedback/Skeleton.tsx';

export type { ObjectCardAction, ObjectCardItem, ObjectCardProps, ObjectCardStatus, ObjectStatusTone } from '../../../ui/shared/ObjectCard.tsx';

/** The object card (same props as the kit's, which draws it): title, corner dot, a list of items, one CTA. */
export const ObjectCard: React.FC<ObjectCardProps> = KitObjectCard;

export const OBJECT_CARD_PATTERN = 'object-card';

/** One card's place in a gallery: its corners in the group and its span on a short last row. Spread both on the card. */
export interface ObjectCardSlot {
  index: number;
  /** The group's corners for this card (they override the card corner). Join any class of your own after it. */
  className: string;
  /** Its span when it fills a short last row; undefined otherwise. */
  style: React.CSSProperties | undefined;
}

export interface ObjectCardGalleryProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'children' | 'className' | 'style'> {
  id: string;
  /** How many cards. */
  count: number;
  /** The narrowest a card gets before the group drops a column, px. */
  minWidth: number;
  /** Renders card `index` in its slot: an `ObjectCard` (or a wrapper holding one) with the slot's class and style. */
  children: (slot: ObjectCardSlot) => React.ReactNode;
}

/**
 * A gallery of object cards: one connected group on the kit tile group with `fill` (`useTileGroup(count, min, { fill:
 * true })`), its columns from its own width. Each card takes its slot's corners and span.
 *
 * ```tsx
 * <ObjectCardGallery id="acc-sources-list" count={entries.length} minWidth={440}>
 *   {(slot) => <ObjectCard key={entries[slot.index].id} {...cardOf(entries[slot.index])} className={slot.className} style={slot.style} />}
 * </ObjectCardGallery>
 * ```
 */
export const ObjectCardGallery: React.FC<ObjectCardGalleryProps> = ({ id, count, minWidth, children, ...rest }) => {
  const [ref, group] = useTileGroup<HTMLDivElement>(count, minWidth, { fill: true });
  const slots: React.ReactNode[] = [];
  for (let index = 0; index < count; index++) {
    const span = group.spanOf(index);
    slots.push(children({ index, className: group.cornersOf(index), style: span > 1 ? { gridColumn: `span ${span} / span ${span}` } : undefined }));
  }
  return (
    <div {...rest} id={id} ref={ref} className={ACC_TILE_GROUP} style={group.style} data-columns={group.columns} data-sdk-object-card-gallery="">
      {slots}
    </div>
  );
};

/** Bone lengths for a card's title and its item lines, varied from card to card so the group reads as words. */
const SKELETON_TITLES = [144, 112, 168, 128];
const SKELETON_ITEMS = [208, 176, 232, 160, 192];

/**
 * A gallery while its objects load: the same connected group
 * (`ObjectCardGallery`, its columns from its width, its corners and spans), each card in the object card's frame
 * (`ACC_CARD`) with its title line, `items` item rows (each item's mark and words, bones) and its one action at the
 * foot (the card button's frame, its label a bone: `SkeletonCardButton`), each glint a beat after the card before; the
 * status dot comes with the object. No words. Decorative: the host's status names what is loading.
 */
export const ObjectCardGallerySkeleton: React.FC<{ id: string; count?: number; minWidth: number; items?: number }> = ({ id, count = 4, minWidth, items = 2 }) => (
  <ObjectCardGallery id={id} count={count} minWidth={minWidth} aria-hidden data-object-card-gallery-skeleton="">
    {(slot) => (
      <div key={slot.index} data-object-card-skeleton="" className={cn(ACC_CARD, slot.className)} style={slot.style}>
        <div className={ACC_CARD_HEADER}>
          <SkeletonLine className={ACC_CARD_TITLE} width={SKELETON_TITLES[slot.index % SKELETON_TITLES.length]} delay={slot.index * 80} />
        </div>
        <div className="flex flex-col">
          {Array.from({ length: items }, (_, i) => (
            <div key={i} className="flex min-h-8 items-center gap-2 body-medium">
              <SkeletonBone shape="circle" width={16} delay={slot.index * 80 + (i + 1) * 60} />
              <SkeletonBone width={SKELETON_ITEMS[(slot.index + i) % SKELETON_ITEMS.length]} delay={slot.index * 80 + (i + 1) * 60} />
            </div>
          ))}
        </div>
        <SkeletonCardButton width={48} delay={slot.index * 80 + (items + 1) * 60} className="mt-auto self-start" />
      </div>
    )}
  </ObjectCardGallery>
);
