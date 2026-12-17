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

// Something failed (Design spec: "use the illustrations and keep that simple. The button in the
// middle should be 'Refresh'. Use a similar treatment to what we have for the empty states"). Two looks, one owner:
// - `page` and `section`: a page, tab or section that failed to load or draw. The empty-state lockup on the ground,
//   drawn by the `empty-state` pattern: the `unreachable` scene, "Something went wrong", the message as the one muted
//   line, then one centered tonal Refresh. No card, no error glyph, no button at the line's end.
// - `inline`: one part failed while the rest of the page still shows. One compact card: the error glyph, the message,
//   Refresh at the end. Never the lockup among content.
// A pattern of its own, not a form of `empty-state`: it owns a role (`alert`), a retry and the wait of a spent quota,
// and a third look (`inline`) that an empty state never takes.

import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { cn } from '../../../lib/utils.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { Button } from '../../../ui/foundation/Button.tsx';
import { ACC_CARD, ACC_CARD_BUTTON, ACC_CARD_HEADER, ACC_CARD_LEAD, ACC_CARD_TITLE } from '../../../ui/shared/card.ts';
import { EMPTY_STATE_ACTION, type EmptyScope } from '../../../ui/shared/illustration/EmptyStateIllustration.tsx';
import { cardClass } from '../../../ui/shared/motion.ts';
import { ACC_ERROR_TITLE } from '../../../copy/foundations.ts';
import { ADK_PAGE_RETRY } from '../../../copy.ts';
import { EmptyState } from '../empty-state/EmptyState.tsx';
import { SectionEmptySuppress } from '../section-header/sectionEmpty.tsx';

/** The pattern's name on its root (`data-sdk-pattern`). */
export const ERROR_STATE_PATTERN = 'error-state';

/** Where an error state stands: `page` and `section` are the lockup at that scope; `inline` is one failed part. */
export type ErrorScope = EmptyScope | 'inline';

export type ErrorStatePatternProps = {
  /** The root keeps the site's id; Refresh is `<id>-retry`. */
  id: string;
  /** The one body line: the site's facts. Never ends in "Try again": the button says what to do. */
  message: string;
  /** Re-runs the failed read (or resets the crashed view). Absent, Refresh reloads the page. */
  onRetry?: () => void;
  /** Defaults to `page`. */
  scope?: ErrorScope;
  /** A failure only time fixes (a spent quota): Refresh waits this long, then the retry runs once by itself. */
  retryAfterMs?: number;
  /** Said after the message while Refresh waits. */
  retryNote?: string;
  /** A block on the page's timeline: the state enters with the card motion at this delay. Absent, no motion. */
  enter?: number;
};

/**
 * The inline look's `data-sdk-variant`: the two looks share parts (the root, Refresh), so the variant is what keeps each
 * contract on the roots of its own look in a page audit (`treatmentApplies`). An attribute only; the lockup has none.
 */
export const ERROR_STATE_INLINE_VARIANT = 'inline';

const reloadPage = () => window.location.reload();
const part = (name: string) => ({ 'data-sdk-part': `${ERROR_STATE_PATTERN}-${name}` });

/** The inline card's frame: a block on the timeline at `enter`, or still inside a block that already enters. */
const InlineFrame: React.FC<{ id: string; scope: ErrorScope; enter?: number; children: React.ReactNode }> = ({ id, scope, enter, children }) =>
  enter === undefined ? (
    <div id={id} role="alert" data-sdk-pattern={ERROR_STATE_PATTERN} data-sdk-variant={ERROR_STATE_INLINE_VARIANT} data-sdk-scope={scope} className={ACC_CARD}>
      {children}
    </div>
  ) : (
    <motion.div id={id} role="alert" data-sdk-pattern={ERROR_STATE_PATTERN} data-sdk-variant={ERROR_STATE_INLINE_VARIANT} data-sdk-scope={scope} className={ACC_CARD} variants={cardClass} custom={enter}>
      {children}
    </motion.div>
  );

/** A failed page, tab or section (the lockup with one centered Refresh), or one failed part (`inline`). */
export const ErrorState: React.FC<ErrorStatePatternProps> = ({ id, message, onRetry, scope = 'page', retryAfterMs, retryNote, enter }) => {
  // A failure that only time fixes: Refresh waits, then the retry runs once by itself, so nothing hammers the hub.
  const [elapsed, setElapsed] = useState(false);
  const waiting = retryAfterMs !== undefined && !elapsed;
  const retry = useRef(onRetry);
  useEffect(() => {
    retry.current = onRetry;
  });
  useEffect(() => {
    if (retryAfterMs === undefined) return;
    const t = setTimeout(() => {
      setElapsed(true);
      retry.current?.();
    }, retryAfterMs);
    return () => clearTimeout(t);
  }, [retryAfterMs]);
  const body = waiting && retryNote ? `${message} ${retryNote}` : message;
  const refresh = onRetry ?? reloadPage;
  if (scope === 'inline') {
    return (
      <InlineFrame id={id} scope={scope} enter={enter}>
        <div className={cn(ACC_CARD_HEADER, 'items-center gap-3')}>
          <div className="flex min-w-0 flex-1 items-start gap-2">
            <span className={ACC_CARD_LEAD}>
              <Icon size={20} aria-hidden className="text-ui-error" {...part('glyph')}>
                error
              </Icon>
            </span>
            <p className={cn('min-w-0', ACC_CARD_TITLE)} {...part('message')}>
              {body}
            </p>
          </div>
          <Button id={`${id}-retry`} type="button" {...ACC_CARD_BUTTON} className={cn(ACC_CARD_BUTTON.className, 'shrink-0')} disabled={waiting} onClick={refresh} {...part('retry')}>
            {ADK_PAGE_RETRY}
          </Button>
        </div>
      </InlineFrame>
    );
  }
  return (
    <div id={id} role="alert" data-acc-error={scope} data-sdk-pattern={ERROR_STATE_PATTERN} data-sdk-scope={scope} className="w-full min-w-0">
      <SectionEmptySuppress>
        <EmptyState
          id={`${id}-lockup`}
          scope={scope}
          scene="unreachable"
          title={ACC_ERROR_TITLE}
          body={body}
          enter={enter}
          slot={
            <Button id={`${id}-retry`} type="button" {...EMPTY_STATE_ACTION} disabled={waiting} onClick={refresh} {...part('retry')}>
              {ADK_PAGE_RETRY}
            </Button>
          }
        />
      </SectionEmptySuppress>
    </div>
  );
};
