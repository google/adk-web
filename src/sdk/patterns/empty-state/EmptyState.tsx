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

// Nothing to show yet. Two looks, one owner each:
// - `EmptyState`: a page, tab or section with nothing yet. One block on the ground (no card, fill or border): the
//   scene, a title, one body line, then exactly one call to action (an `action`, or a `slot` element such as the
//   Copy command pill). The type takes one of the two, so a lockup with no action does not compile.
// - `EmptyLine`: inside a card, and a table filtered or searched to nothing: one muted Body M line, its actions
//   icon-only at the row's end. Never the lockup.
// The lockup's drawing is the kit's `EmptyStateIllustration` (scene sizes, type and room per scope).

import React from 'react';
import {
  EmptyStateIllustration,
  type EmptyAction,
  type EmptyScope,
  type EmptyVariant,
} from '../../../ui/shared/illustration/EmptyStateIllustration.tsx';
import type { SceneName } from '../../../ui/shared/illustration/scenes.tsx';
import { useRegisterEmptyState } from '../section-header/sectionEmpty.tsx';

export type { EmptyVariant };

/** The `data-sdk-variant` on a compact horizontal banner empty state (`emptyBannerTreatment`). */
export const EMPTY_STATE_BANNER_VARIANT = 'banner';

export type EmptyStateCta =
  | {
      /** The one action: the tonal button; `accent` makes it the page's one committing action (page scope only). */
      action: EmptyAction & { accent?: boolean };
      slot?: never;
    }
  | {
      /** The one call to action that is not a button (the Copy command pill). An element: null does not compile. */
      slot: React.ReactElement;
      action?: never;
    };

export type EmptyStatePatternProps = {
  id: string;
  /** `page`: the page's or tab's whole body (200 by 160 scene). `section`: one section among others (120 by 96). */
  scope: EmptyScope;
  /** The picture, by its registry name; each context has its own. */
  scene: SceneName;
  /** From `src/copy*`. */
  title: string;
  /** One line that wraps only when the width runs out. */
  body: React.ReactNode;
  /** Layout treatment: default centered `lockup` on the ground, or compact horizontal `banner`. */
  variant?: EmptyVariant;
  /** A block on the page's timeline: the lockup enters with the card motion at this delay. */
  enter?: number;
} & EmptyStateCta;

// The kit lockup names its parts for the census and `checkTreatment` from its `part` prop, on every render (FT-14;
// F2c request 6: the pattern no longer finds the kit's nodes by selector and names them after the commit).
const PART = 'empty-state';

/** The empty-state lockup (or compact inline banner): scene, title, one body line, one call to action. */
export const EmptyState: React.FC<EmptyStatePatternProps> = ({ id, scope, scene, title, body, variant = 'lockup', action, slot, enter }) => {
  // An illustrated empty-state lockup names what is empty, so its enclosing section
  // hides its visible title line while this lockup is mounted.
  useRegisterEmptyState();
  const sdkVariant = variant === 'banner' ? EMPTY_STATE_BANNER_VARIANT : undefined;
  return (
    // `contents`: the wrapper draws no box, so the lockup sits on its host's ground and layout as before.
    <div data-sdk-pattern="empty-state" data-sdk-variant={sdkVariant} data-sdk-scope={scope} className="contents">
      {action ? (
        <EmptyStateIllustration
          id={id}
          scope={scope}
          scene={scene}
          title={title}
          body={body}
          variant={variant}
          action={{ label: action.label, onClick: action.onClick, ariaLabel: action.ariaLabel }}
          commit={action.accent}
          enter={enter}
          part={PART}
        />
      ) : (
        <EmptyStateIllustration id={id} scope={scope} scene={scene} title={title} body={body} variant={variant} slot={slot} enter={enter} part={PART} />
      )}
    </div>
  );
};

/**
 * Nothing in a card or in a filtered table: one muted Body M line on the card's text edge, with no scene, title or
 * glyph, and no minimum height; `actions` are icon-only buttons with tooltips at the row's end (the one that creates
 * is tonal).
 */
export const EmptyLine: React.FC<{ id: string; text: string; actions?: React.ReactNode }> = ({ id, text, actions }) => (
  <div id={id} data-sdk-pattern="empty-state" data-sdk-scope="line" className="flex min-w-0 items-center justify-between gap-4">
    <p data-sdk-part="empty-state-line" className="min-w-0 body-medium text-ui-on-surface-variant">
      {text}
    </p>
    {actions && (
      <div data-sdk-part="empty-state-line-actions" className="flex shrink-0 items-center gap-0.5 self-center -my-1.5">
        {actions}
      </div>
    )}
  </div>
);
