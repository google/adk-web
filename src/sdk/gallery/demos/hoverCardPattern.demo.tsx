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
import {
  SDK_HOVER_DEMO_BODY,
  SDK_HOVER_DEMO_CHAT,
  SDK_HOVER_DEMO_EMAIL,
  SDK_HOVER_DEMO_HINT,
  SDK_HOVER_DEMO_OWNERS,
  SDK_HOVER_DEMO_TITLE,
} from '../../../copy/sdkHover.ts';
import { Avatar } from '../../../ui/foundation/Avatar.tsx';
import { ACC_FOCUS_RING } from '../../../ui/shared/hoverInk.ts';
import { HoverCard } from '../../patterns/hover-card/HoverCard.tsx';
import type { SdkDemo } from '../registry.ts';

type OwnerKey = keyof typeof SDK_HOVER_DEMO_OWNERS;
const KEYS = Object.keys(SDK_HOVER_DEMO_OWNERS) as OwnerKey[];

/** A name in ink that a rest or keyboard focus opens: a real button, so the keyboard reaches it. */
const NAME = `-mx-1 rounded-extra-small px-1 body-medium text-ui-on-surface ${ACC_FOCUS_RING}`;

/** Two owners in a row, each with its card: one card follows the pointer, and Tab reaches each card's actions. */
export const HoverCardPatternDemo: React.FC = () => (
  <div className="flex flex-col gap-3" data-demo="hover-card-pattern">
    <div className="flex flex-wrap items-center gap-6">
      {KEYS.map((key) => {
        const owner = SDK_HOVER_DEMO_OWNERS[key];
        return (
          <HoverCard
            key={key}
            marker="data-demo-owner-card"
            title={owner.name}
            meta={[owner.team, owner.email]}
            lead={<Avatar alt={owner.name} size={32} decorative className="mt-1 self-start" />}
            actions={[
              { label: SDK_HOVER_DEMO_CHAT, icon: 'chat', onPress: () => undefined },
              // A destination is a link (`href`), never a button that calls `window.open`.
              { label: SDK_HOVER_DEMO_EMAIL, href: `mailto:${owner.email}` },
            ]}
            trigger={(props) => (
              <button type="button" {...props} className={NAME} data-demo={`owner-${key}`}>
                {owner.name}
              </button>
            )}
          >
            {SDK_HOVER_DEMO_BODY}
          </HoverCard>
        );
      })}
    </div>
    <p className="body-small text-ui-on-surface-variant">{SDK_HOVER_DEMO_HINT}</p>
  </div>
);

export const demo: SdkDemo = {
  id: 'hover-card-pattern',
  kind: 'pattern',
  family: 'hover-card',
  title: SDK_HOVER_DEMO_TITLE,
  helpers: ['HoverCard', 'hoverCardTreatment', 'hoverCardPreset'],
  Component: HoverCardPatternDemo,
};
