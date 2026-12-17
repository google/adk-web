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
import { SDK_DEMO_TOOLTIP_HINT, SDK_DEMO_TOOLTIP_TEXT, SDK_DEMO_TOOLTIP_TITLE, SDK_DEMO_TOOLTIP_TRIGGERS } from '../../../copy/sdkPopups.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { tooltipPreset } from '../../core/popups/presets.ts';
import { usePopup } from '../../react/usePopup.ts';
import type { SdkDemo } from '../registry.ts';

type TipKey = keyof typeof SDK_DEMO_TOOLTIP_TRIGGERS;
const KEYS = Object.keys(SDK_DEMO_TOOLTIP_TRIGGERS) as TipKey[];
const GLYPHS: Record<TipKey, string> = { copy: 'link', pin: 'keep', share: 'share' };

const ICON_BUTTON =
  'inline-flex h-9 w-9 items-center justify-center rounded-full text-ui-on-surface transition-colors duration-150 hover:bg-ui-state-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
// The kit tooltip's plain frame (`ui/tooltip/Tooltip.tsx`): the tooltip surface, small corners,
// Body S, 240px at most, the float glow, and no pointer: the tip leaves in the same frame as the pointer leaves its
// trigger (tooltips.07). `tooltipPreset` writes `pointer-events: none` itself; the class says so to the reader.
const TIP =
  'pointer-events-none z-[99999] max-w-[240px] rounded-small bg-ui-tooltip-surface px-3 py-1.5 body-small text-ui-tooltip-on-surface shadow-ui-1';

/** One icon button with its tooltip on `tooltipPreset`. */
const TipButton: React.FC<{ tip: TipKey }> = ({ tip }) => {
  const popup = usePopup(tooltipPreset);
  return (
    <>
      <button type="button" {...popup.props('trigger')} className={ICON_BUTTON} aria-label={SDK_DEMO_TOOLTIP_TRIGGERS[tip]} data-demo={`tip-${tip}`}>
        <Icon size={20} aria-hidden>
          {GLYPHS[tip]}
        </Icon>
      </button>
      {popup.mounted &&
        createPortal(
          <div {...popup.props('content')} className={TIP} data-demo={`tip-${tip}-content`}>
            {SDK_DEMO_TOOLTIP_TEXT[tip]}
          </div>,
          document.body,
        )}
    </>
  );
};

/** A toolbar of icon buttons, each with a tooltip: one shows at a time, it opens at once, and it leaves with the pointer. */
export const TooltipDemo: React.FC = () => (
  <div className="flex flex-col gap-3" data-demo="tooltips">
    <div className="flex items-center gap-2">
      {KEYS.map((key) => (
        <TipButton key={key} tip={key} />
      ))}
    </div>
    <p className="body-small text-ui-on-surface-variant">{SDK_DEMO_TOOLTIP_HINT}</p>
  </div>
);

export const demo: SdkDemo = {
  id: 'tooltip',
  kind: 'behavior',
  family: 'popups',
  order: 30,
  title: SDK_DEMO_TOOLTIP_TITLE,
  helpers: ['usePopup', 'tooltipPreset', 'createHoverIntent', 'insideBridge'],
  Component: TooltipDemo,
};
