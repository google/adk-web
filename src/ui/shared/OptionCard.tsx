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
 * One choice in a form's option cards: a `role="radio"` card with a glyph, a title and an optional line,
 * the selected card's outline drawn inside its edge. Option cards are separate objects, so their `radiogroup` keeps
 * them apart with `ACC_CARD_GAP`, never joined as tiles.
 */
import React from 'react';
import { cn } from '../../lib/utils.ts';
import { Icon } from '../../styles/Icons.tsx';
import { StatusBadge } from '../foundation/StatusBadge.tsx';
import { ACC_CARD, ACC_CARD_STATE_LAYER, ACC_CARD_TITLE } from './card.ts';
import { ACC_FOCUS_RING } from './hoverInk.ts';

export interface OptionCardProps {
  id: string;
  selected: boolean;
  /** A Material Symbol name, or a node of its own (a brand logo) at 24px. */
  glyph: string | React.ReactNode;
  title: string;
  description?: string;
  tag?: string;
  disabled?: boolean;
  onSelect: () => void;
}

export const OptionCard: React.FC<OptionCardProps> = ({ id, selected, glyph, title, description, tag, disabled, onSelect }) => (
  <button
    id={id}
    type="button"
    role="radio"
    aria-checked={selected}
    disabled={disabled}
    onClick={onSelect}
    className={cn(
      ACC_CARD,
      ACC_CARD_STATE_LAYER,
      ACC_FOCUS_RING,
      // The card's own 12px gap gives way to the lines' spacing: 12px under the glyph, 4px under the title.
      'relative cursor-pointer items-start !gap-0 text-left disabled:cursor-default',
      selected && 'ring-1 ring-inset ring-ui-on-surface',
    )}
  >
    {tag && <StatusBadge variant="label" label={tag} className="absolute right-4 top-4" />}
    {typeof glyph === 'string' ? (
      <Icon size={24} aria-hidden className={selected ? 'text-ui-on-surface' : 'text-ui-on-surface-variant'}>
        {glyph}
      </Icon>
    ) : (
      glyph
    )}
    <span className={cn(ACC_CARD_TITLE, 'mt-3 block')}>{title}</span>
    {description && <span className="mt-1 block body-small text-ui-on-surface-variant">{description}</span>}
  </button>
);
