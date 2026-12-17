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

import React, { useCallback, useState } from 'react';
import { SDK_GALLERY_RTL } from '../../../copy/sdk.ts';
import {
  SDK_DEMO_POSITION_ANCHOR,
  SDK_DEMO_POSITION_FLIPPED,
  SDK_DEMO_POSITION_FLOAT_BODY,
  SDK_DEMO_POSITION_FLOAT_TITLE,
  SDK_DEMO_POSITION_HIDDEN,
  SDK_DEMO_POSITION_HINT,
  SDK_DEMO_POSITION_INSIDE,
  SDK_DEMO_POSITION_NOT_PLACED,
  SDK_DEMO_POSITION_PRESET_GROUP,
  SDK_DEMO_POSITION_PRESETS,
  SDK_DEMO_POSITION_SIDE_GROUP,
  SDK_DEMO_POSITION_SIDES,
  SDK_DEMO_POSITION_STAGE,
  SDK_DEMO_POSITION_TITLE,
  sdkDemoPlacement,
} from '../../../copy/sdkPositioning.ts';
import { hoverCardPlacement, menuPlacement, tooltipPlacement, type PositionOptions } from '../../core/positioning/index.ts';
import { usePosition } from '../../react/usePosition.ts';
import type { SdkDemo } from '../registry.ts';

type Preset = keyof typeof SDK_DEMO_POSITION_PRESETS;
type DemoSide = keyof typeof SDK_DEMO_POSITION_SIDES;
const PRESETS = Object.keys(SDK_DEMO_POSITION_PRESETS) as Preset[];
const SIDES = Object.keys(SDK_DEMO_POSITION_SIDES) as DemoSide[];

const TOGGLE =
  'h-8 rounded-full border border-ui-on-surface-low px-3 body-small text-ui-on-surface-variant transition-colors duration-150 hover:bg-ui-state-hover aria-pressed:bg-ui-surface-dim aria-pressed:text-ui-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface disabled:opacity-40';
const STAGE =
  'relative h-64 overflow-y-auto rounded-medium border border-ui-on-surface-low bg-ui-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const ANCHOR =
  'inline-flex h-9 items-center rounded-full border border-ui-on-surface-low bg-ui-surface-bright px-4 body-medium text-ui-on-surface transition-colors duration-150 hover:bg-ui-state-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const FLOAT =
  'pointer-events-none z-10 flex w-60 flex-col gap-1 rounded-medium bg-ui-surface-bright p-4 shadow-elevation-1 data-[anchor-hidden]:invisible';

function optionsFor(preset: Preset, side: DemoSide): PositionOptions {
  if (preset === 'menu') return menuPlacement();
  if (preset === 'hover') return hoverCardPlacement({ align: 'fit' });
  if (preset === 'tooltip') return tooltipPlacement({ placement: 'top' });
  return { side, align: 'center', sideOffset: 8 };
}

/** One float placed by `usePosition` against a button in a scrolling box: kit presets, any side, RTL and a collision boundary. */
const PositionDemo: React.FC = () => {
  const [preset, setPreset] = useState<Preset>('hover');
  const [side, setSide] = useState<DemoSide>('bottom');
  const [rtl, setRtl] = useState(false);
  const [inside, setInside] = useState(true);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const [hidden, setHidden] = useState(false);
  // The box opens scrolled to its middle, so the anchor starts in sight with room on both sides.
  const stageRef = useCallback((el: HTMLDivElement | null) => {
    if (el) el.scrollTop = (el.scrollHeight - el.clientHeight) / 2;
    setStage(el);
  }, []);
  const { ref, placement } = usePosition({
    anchor,
    ...optionsFor(preset, side),
    boundary: inside ? stage : null,
    onAnchorHidden: (isHidden) => setHidden(isHidden),
  });
  const notes = [placement?.flipped ? SDK_DEMO_POSITION_FLIPPED : null, hidden ? SDK_DEMO_POSITION_HIDDEN : null].filter((note): note is string => note !== null);

  return (
    <div className="flex flex-col gap-4" dir={rtl ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={SDK_DEMO_POSITION_PRESET_GROUP}>
        {PRESETS.map((key) => (
          <button key={key} type="button" className={TOGGLE} aria-pressed={preset === key} data-position-preset={key} onClick={() => setPreset(key)}>
            {SDK_DEMO_POSITION_PRESETS[key]}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={SDK_DEMO_POSITION_SIDE_GROUP}>
        {SIDES.map((key) => (
          <button key={key} type="button" className={TOGGLE} aria-pressed={side === key} disabled={preset !== 'custom'} data-position-side={key} onClick={() => setSide(key)}>
            {SDK_DEMO_POSITION_SIDES[key]}
          </button>
        ))}
        <button type="button" className={TOGGLE} aria-pressed={rtl} onClick={() => setRtl((on) => !on)}>
          {SDK_GALLERY_RTL}
        </button>
        <button type="button" className={TOGGLE} aria-pressed={inside} onClick={() => setInside((on) => !on)}>
          {SDK_DEMO_POSITION_INSIDE}
        </button>
      </div>
      <div ref={stageRef} className={STAGE} tabIndex={0} role="region" aria-label={SDK_DEMO_POSITION_STAGE} data-sdk-part="position-demo-stage">
        <div className="flex h-[720px] items-center justify-center">
          <button ref={setAnchor} type="button" className={ANCHOR} data-sdk-part="position-demo-anchor">
            {SDK_DEMO_POSITION_ANCHOR}
          </button>
        </div>
      </div>
      <div ref={ref} className={FLOAT} aria-hidden="true" data-sdk-part="position-demo-float">
        <span className="body-medium-emphasized text-ui-on-surface">{SDK_DEMO_POSITION_FLOAT_TITLE}</span>
        <span className="body-small text-ui-on-surface-variant">{SDK_DEMO_POSITION_FLOAT_BODY}</span>
      </div>
      <p className="body-small text-ui-on-surface-variant">{SDK_DEMO_POSITION_HINT}</p>
      <p className="body-small text-ui-on-surface-variant" aria-live="polite" data-sdk-part="position-demo-readout">
        {placement ? sdkDemoPlacement(placement.side, placement.align, notes) : SDK_DEMO_POSITION_NOT_PLACED}
      </p>
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'position',
  kind: 'behavior',
  family: 'positioning',
  title: SDK_DEMO_POSITION_TITLE,
  helpers: ['position', 'computePosition', 'menuPlacement', 'hoverCardPlacement', 'tooltipPlacement', 'usePosition'],
  Component: PositionDemo,
};
