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
import { SDK_HOVER_FACTS_DEMO as D, SDK_HOVER_FACTS_HINT, SDK_HOVER_FACTS_TITLE } from '../../../copy/sdkHover.ts';
import { ACC_FOCUS_RING } from '../../../ui/shared/hoverInk.ts';
import { HoverCard, factLinesOf } from '../../patterns/hover-card/HoverCard.tsx';
import type { SdkDemo } from '../registry.ts';

const FIGURE = `-mx-1 self-start rounded-extra-small px-1 body-medium text-ui-on-surface ${ACC_FOCUS_RING}`;

/**
 * The anatomy with a subtitle and named facts: the
 * title alone on its line, the window as the subtitle, then one bullet per fact that names itself (`factLinesOf`).
 */
export const HoverCardFactsDemo: React.FC = () => (
  <div className="flex flex-col gap-3" data-demo="hover-card-facts">
    <HoverCard
      marker="data-demo-facts-card"
      title={D.title}
      subtitle={D.subtitle}
      bullets={factLinesOf(D.facts, 'demo')}
      trigger={(props) => (
        <button type="button" {...props} className={FIGURE} data-demo="facts-trigger">
          {D.trigger}
        </button>
      )}
    />
    <p className="body-small text-ui-on-surface-variant">{SDK_HOVER_FACTS_HINT}</p>
  </div>
);

export const demo: SdkDemo = {
  id: 'hover-card-facts',
  kind: 'pattern',
  family: 'hover-card',
  order: 1,
  title: SDK_HOVER_FACTS_TITLE,
  helpers: ['HoverCard subtitle', 'HoverBullets', 'factLinesOf'],
  Component: HoverCardFactsDemo,
};
