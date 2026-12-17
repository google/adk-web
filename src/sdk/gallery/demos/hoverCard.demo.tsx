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
import { createPortal } from 'react-dom';
import {
  SDK_DEMO_HOVERCARD_ACTION,
  SDK_DEMO_HOVERCARD_FIGURES,
  SDK_DEMO_HOVERCARD_HINT,
  SDK_DEMO_HOVERCARD_TEXT,
  SDK_DEMO_HOVERCARD_TITLE,
  SDK_DEMO_HOVERCARD_TRIGGERS,
} from '../../../copy/sdkPopups.ts';
import { ACC_HOVER_CARD, HoverAction, HoverBody, HoverFoot, HoverHeader } from '../../../ui/shared/calm/hoverCard.tsx';
import { hoverCardPreset } from '../../core/popups/presets.ts';
import { usePopup } from '../../react/usePopup.ts';
import type { SdkDemo } from '../registry.ts';

type CardKey = keyof typeof SDK_DEMO_HOVERCARD_TRIGGERS;
const KEYS = Object.keys(SDK_DEMO_HOVERCARD_TRIGGERS) as CardKey[];

const FIGURE =
  'flex flex-col items-start gap-1 rounded-medium px-4 py-3 text-start text-ui-on-surface transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
// ACC's hover card frame (`ACC_HOVER_CARD`: the float surface, 12px corners, 16px padding, Body S in ink), up to the
// 293px measure, fading 100ms only when the pointer left (`data-exit="instant"` otherwise). Its anatomy is the kit's one
// header, body and foot (`HoverHeader`, `HoverBody`, `HoverFoot` with `HoverAction`): they own the type
// set and the gaps, so a card never draws its own. The popup's title and description parts go on the header and the body.
const CARD = `${ACC_HOVER_CARD} z-[1000] flex w-max max-w-[293px] flex-col transition-opacity duration-100 ease-[cubic-bezier(0.22,1,0.36,1)] data-[state=closing]:opacity-0 data-[exit=instant]:transition-none motion-reduce:transition-none`;

/** One Key metrics figure with its hover card on `hoverCardPreset`. */
const Figure: React.FC<{ card: CardKey }> = ({ card }) => {
  const popup = usePopup(hoverCardPreset);
  return (
    <>
      <button type="button" {...popup.props('trigger')} className={FIGURE} data-demo={`card-${card}`}>
        <span className="body-small text-ui-on-surface-variant">{SDK_DEMO_HOVERCARD_TRIGGERS[card]}</span>
        <span className="headline-small">{SDK_DEMO_HOVERCARD_FIGURES[card]}</span>
      </button>
      {popup.mounted &&
        createPortal(
          <div {...popup.props('content')} className={CARD} data-demo={`card-${card}-content`}>
            <HoverHeader {...popup.props('title')} title={SDK_DEMO_HOVERCARD_TRIGGERS[card]} />
            <HoverBody {...popup.props('description')}>{SDK_DEMO_HOVERCARD_TEXT[card]}</HoverBody>
            <HoverFoot>
              <HoverAction onClick={() => popup.api.close('close-press')}>{SDK_DEMO_HOVERCARD_ACTION}</HoverAction>
            </HoverFoot>
          </div>,
          document.body,
        )}
    </>
  );
};

/** A row of figures: one card follows the pointer, gliding between neighbours, and keyboard focus opens it too. */
export const HoverCardDemo: React.FC = () => (
  <div className="flex flex-col gap-3" data-demo="hovercards">
    <div className="flex flex-wrap items-start gap-4">
      {KEYS.map((key) => (
        <Figure key={key} card={key} />
      ))}
    </div>
    <p className="body-small text-ui-on-surface-variant">{SDK_DEMO_HOVERCARD_HINT}</p>
  </div>
);

export const demo: SdkDemo = {
  id: 'hover-card',
  kind: 'behavior',
  family: 'popups',
  order: 40,
  title: SDK_DEMO_HOVERCARD_TITLE,
  helpers: ['usePopup', 'hoverCardPreset', 'claimHover', 'glideFrom', 'createHoverIntent'],
  Component: HoverCardDemo,
};
