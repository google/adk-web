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

import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { SDK_HOVER_ACTIONS_DEMO as ITEMS, SDK_HOVER_ACTIONS_HINT, SDK_HOVER_ACTIONS_TITLE } from '../../../copy/sdkHover.ts';
import { ACC_HOVER_CARD, HoverAction, HoverBody, HoverFoot, HoverHeader, focusVisible, hoverUnder } from '../../../ui/shared/calm/hoverCard.tsx';
import { ACC_FOCUS_RING } from '../../../ui/shared/hoverInk.ts';
import { HoverDialogFloat, useHover } from '../../patterns/hover-card/HoverCard.tsx';
import type { SdkDemo } from '../registry.ts';

type Item = (typeof ITEMS)[number];
const ROW = `flex min-h-8 w-fit items-center rounded-small px-1 text-left body-medium text-ui-on-surface ${ACC_FOCUS_RING}`;

/**
 * One card shared by items whose cards hold actions (`HoverDialogFloat` on `useHover`), as an object card's list does:
 * the form is the dialog, moves focus in on a key and out on Tab, and closes on Escape or a press outside.
 */
export const HoverCardActionsDemo: React.FC = () => {
  const rows = useRef(new Map<string, HTMLButtonElement>());
  const shownRef = useRef<unknown>(null);
  const refocus = useCallback(() => {
    if (typeof shownRef.current === 'string') rows.current.get(shownRef.current)?.focus({ preventScroll: true });
  }, []);
  const hover = useHover({
    onEscape: refocus,
    closeOnOutsidePress: () => true,
    contains: (t) => [...rows.current.values()].some((r) => r.contains(t)),
  });
  useLayoutEffect(() => {
    shownRef.current = hover.shown;
  }, [hover.shown]);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [focusInto, setFocusInto] = useState(false);
  const shown: Item | undefined = ITEMS.find((i) => i.id === hover.shown);
  const done = () => {
    refocus();
    hover.close();
  };
  return (
    <div className="flex flex-col gap-3" data-demo="hover-card-actions">
      <ul className="flex flex-col">
        {ITEMS.map((item) => (
          <li key={item.id}>
            <button
              ref={(el) => {
                if (el) rows.current.set(item.id, el);
                else rows.current.delete(item.id);
              }}
              type="button"
              aria-haspopup="dialog"
              aria-expanded={hover.shown === item.id}
              data-demo={`item-${item.id}`}
              className={ROW}
              onPointerEnter={(e) => {
                if (e.pointerType === 'touch') return;
                setAnchor(e.currentTarget);
                hover.enter(item.id, e.currentTarget);
              }}
              onPointerLeave={hover.leave}
              onFocus={(e) => {
                if (!focusVisible(e.currentTarget)) return;
                setAnchor(e.currentTarget);
                hover.show(item.id);
              }}
              onClick={(e) => {
                setAnchor(e.currentTarget);
                hover.show(item.id);
                if (e.detail === 0) setFocusInto(true);
              }}
            >
              {item.label}
            </button>
          </li>
        ))}
      </ul>
      <AnimatePresence>
        {shown && anchor && (
          <HoverDialogFloat
            label={shown.label}
            focusInto={focusInto}
            onFocused={() => setFocusInto(false)}
            onTabOut={done}
            anchor={anchor}
            placeKey={shown.id}
            place={(own, a) => hoverUnder(own, a, 'start', 16)}
            onPointerEnter={hover.hold}
            onPointerLeave={hover.leave}
            data-demo-actions-card={shown.id}
          >
            <div className={ACC_HOVER_CARD} style={{ width: 'max-content', maxWidth: 293 }}>
              <HoverHeader title={shown.label} meta={shown.meta} />
              <HoverBody>{shown.line}</HoverBody>
              <HoverFoot>
                <HoverAction primary onClick={done}>
                  {shown.primary}
                </HoverAction>
                <HoverAction onClick={done}>{shown.secondary}</HoverAction>
              </HoverFoot>
            </div>
          </HoverDialogFloat>
        )}
      </AnimatePresence>
      <p className="body-small text-ui-on-surface-variant">{SDK_HOVER_ACTIONS_HINT}</p>
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'hover-card-actions',
  kind: 'pattern',
  family: 'hover-card',
  order: 2,
  title: SDK_HOVER_ACTIONS_TITLE,
  helpers: ['HoverDialogFloat', 'useHover'],
  Component: HoverCardActionsDemo,
};
