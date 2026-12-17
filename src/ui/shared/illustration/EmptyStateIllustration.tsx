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
 * An empty state with its picture: the scene, a title, one line, then the action, centred as one
 * block, standing on the page's ground with no card, fill or border of its own: it breaks out of the container.
 * Material 2's empty-state guidance (Material 3 has none): a non-interactive image with a tagline, never something that
 * looks pressable. `AdkEmptyState` draws through it, so every empty-state experience shares it.
 *
 * Two scopes; a line inside a table (a table filtered or searched to nothing) stays one muted line, never this:
 * - `page`: the state is the page's whole body or its main area. The 200 by 160 scene; the title in Headline S, 24px
 *   under it; one Body M muted line, 8px under the title; the action 24px under the line.
 * - `section`: the state is one section among others, or a canvas tab. The 120 by 96 scene; the title in Emphasized Body
 *   M, 16px under it; one Body S muted line, 4px under the title; the action 16px under the line.
 *
 * The line keeps a 420px measure and two lines at most. The action is the UI kit tonal button; with `commit` at page
 * scope it is the page's one committing action, the accent button: only where the state is the page's body, its action
 * creates, connects or runs something, and the page shows no other accent fill. `slot` takes the action's place for a
 * state whose next step is not a button (the unregistered agent's command line). The picture is decorative
 * (`aria-hidden`); every fact and action is live text from `copy.ts`.
 */
import React from 'react';
import { motion } from 'framer-motion';
import { Button } from '../../foundation/Button.tsx';
import { cardClass } from '../motion.ts';
import { Scene } from './Scene.tsx';
import type { SceneName } from './scenes.tsx';

const cn = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(' ');

export type EmptyScope = 'page' | 'section';

/**
 * Visual layout of an empty state:
 * - `lockup` (default): centered vertical block directly on the page or section ground.
 * - `banner`: compact horizontal inline banner (`surface-dim`, `rounded-card`, `p-4`) with a mini spot
 *   illustration on the start edge, title and body stacked beside it, and one CTA at the end.
 */
export type EmptyVariant = 'lockup' | 'banner';

export interface EmptyAction {
  label: string;
  onClick: () => void;
  /** The accessible name when the label alone is too short to say what it acts on. */
  ariaLabel?: string;
}

/**
 * The tonal fill. The tonal button paints surface-dim in light and surface-bright in dark, so it vanished on a card in
 * dark (measured on the Material review page). On-surface-low is translucent ink that composites over any ground.
 */
const PRIMARY_FILL = '!bg-ui-on-surface-low';

/** The tonal action's button props, for a host that draws its own button in `slot` (the error state's Refresh). */
export const EMPTY_STATE_ACTION = { variant: 'tonal-kit', size: 'ui-small', className: PRIMARY_FILL } as const;

/** The slots' type and room per scope (a wide, single-line-first body measure). */
const SCOPE = {
  page: {
    root: 'px-6 py-12',
    title: 'mt-6 max-w-[640px] headline-small',
    body: 'mt-2 max-w-[820px] body-medium',
    actions: 'mt-6',
  },
  section: {
    root: 'px-4 py-8',
    title: 'mt-4 max-w-[520px] body-medium-emphasized',
    body: 'mt-1 max-w-[680px] body-small',
    actions: 'mt-4',
  },
} as const;

export type EmptyStateIllustrationProps = {
  id: string;
  scope: EmptyScope;
  /** The picture, by its registry name (`accScenes.tsx`). */
  scene: SceneName;
  title: string;
  body: React.ReactNode;
  /** Layout treatment: default centered `lockup` on the ground, or compact horizontal `banner`. */
  variant?: EmptyVariant;
  /** The action is the page's one committing action: the accent button in place of the tonal one (page scope only). */
  commit?: boolean;
  /** A block on the page's timeline: the root enters with `accCard` at this delay. Unset: no motion of its own. */
  enter?: number;
  className?: string;
  /**
   * A pattern's part prefix: the lockup takes `data-sdk-part="<part>-lockup"`, its title `<part>-title`, its body line
   * `<part>-body` and its actions `<part>-actions`, on every render (the SDK empty-state pattern passes `empty-state`).
   */
  part?: string;
} & (
  | { action: EmptyAction; slot?: never }
  | { slot: React.ReactNode; action?: never }
);

export const EmptyStateIllustration: React.FC<EmptyStateIllustrationProps> = ({
  id,
  scope,
  scene,
  title,
  body,
  variant = 'lockup',
  action,
  commit = false,
  slot,
  enter,
  className,
  part,
}) => {
  const Root = enter === undefined ? 'div' : motion.div;
  const rootMotion = enter === undefined ? {} : { variants: cardClass, custom: enter };
  if (variant === 'banner') {
    return (
      <Root
        id={id}
        data-acc-empty="banner"
        data-sdk-part={part ? `${part}-lockup` : undefined}
        className={cn(
          'flex w-full min-w-0 flex-wrap items-center justify-between gap-4 rounded-card bg-ui-surface-dim p-4 text-start',
          className,
        )}
        {...rootMotion}
      >
        <div className="flex min-w-0 flex-1 basis-[260px] items-center gap-3">
          <Scene name={scene} size="spot" />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p data-sdk-part={part ? `${part}-title` : undefined} className="body-medium-emphasized text-ui-on-surface">
              {title}
            </p>
            <p data-sdk-part={part ? `${part}-body` : undefined} className="body-small text-ui-on-surface-variant">
              {body}
            </p>
          </div>
        </div>
        <div data-acc-empty-actions="" data-sdk-part={part ? `${part}-actions` : undefined} className="flex max-w-full shrink-0 items-center pe-2">
          {slot ??
            (action && (
              <Button
                id={`${id}-action`}
                variant="bright"
                size="ui-small"
                className="dark:!bg-ui-on-surface-low"
                aria-label={action.ariaLabel}
                onClick={action.onClick}
              >
                {action.label}
              </Button>
            ))}
        </div>
      </Root>
    );
  }
  const s = SCOPE[scope];
  return (
    <Root id={id} data-acc-empty={scope} data-sdk-part={part ? `${part}-lockup` : undefined} className={cn('flex w-full min-w-0 flex-col items-center text-center', s.root, className)} {...rootMotion}>
      <Scene name={scene} size={scope} />
      <p data-sdk-part={part ? `${part}-title` : undefined} className={cn('text-balance text-ui-on-surface', s.title)}>
        {title}
      </p>
      <p data-sdk-part={part ? `${part}-body` : undefined} className={cn('text-ui-on-surface-variant', s.body)}>
        {body}
      </p>
      <div data-acc-empty-actions="" data-sdk-part={part ? `${part}-actions` : undefined} className={cn('flex max-w-full items-center justify-center', s.actions)}>
        {slot ??
          (action &&
            (commit && scope === 'page' ? (
              <Button id={`${id}-action`} data-acc-empty-commit="" variant="accent" size="ui-small" aria-label={action.ariaLabel} onClick={action.onClick}>
                {action.label}
              </Button>
            ) : (
              <Button id={`${id}-action`} {...EMPTY_STATE_ACTION} aria-label={action.ariaLabel} onClick={action.onClick}>
                {action.label}
              </Button>
            )))}
      </div>
    </Root>
  );
};
