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

import React, { useState } from 'react';
import {
  SDK_DEMO_CARD_STACK_BODY,
  SDK_DEMO_CARD_STACK_COPY,
  SDK_DEMO_CARD_STACK_DEFER,
  SDK_DEMO_CARD_STACK_DETAIL,
  SDK_DEMO_CARD_STACK_DONE,
  SDK_DEMO_CARD_STACK_EMPTY,
  SDK_DEMO_CARD_STACK_ITEMS,
  SDK_DEMO_CARD_STACK_LABEL,
  SDK_DEMO_CARD_STACK_RESET,
  SDK_DEMO_CARD_STACK_TITLE,
  sdkDemoCardStackDone,
  sdkDemoCardStackDoneAria,
  sdkDemoCardStackMoreAria,
  sdkDemoCardStackOpened,
} from '../../../copy/sdkTiles.ts';
import { CARD_STACK_AT_REST, CardStack, CardStackItem } from '../../patterns/card-stack/CardStack.tsx';
import type { SdkDemo } from '../registry.ts';

const TOGGLE =
  'h-8 rounded-full border border-ui-on-surface-low px-3 body-small text-ui-on-surface-variant transition-colors duration-150 hover:bg-ui-state-hover aria-pressed:bg-ui-surface-dim aria-pressed:text-ui-on-surface disabled:opacity-[0.38] disabled:hover:bg-transparent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const READOUT = 'body-small text-ui-on-surface-variant';
const DETAIL = 'body-small text-ui-on-surface-variant';

/** A to-do stack: mark items done and watch the corners follow; More holds the rest. */
const CardStackDemo: React.FC = () => {
  const [done, setDone] = useState<readonly string[]>([]);
  const [detail, setDetail] = useState(false);
  const [said, setSaid] = useState('');
  const shown = SDK_DEMO_CARD_STACK_ITEMS.filter((item) => !done.includes(item.id));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={TOGGLE} aria-pressed={detail} onClick={() => setDetail((on) => !on)}>
          {SDK_DEMO_CARD_STACK_BODY}
        </button>
        <button type="button" className={TOGGLE} disabled={done.length === 0} onClick={() => setDone([])}>
          {SDK_DEMO_CARD_STACK_RESET}
        </button>
      </div>
      <div className="max-w-[720px]">
        {shown.length > 0 ? (
          <CardStack id="sdk-demo-card-stack" label={SDK_DEMO_CARD_STACK_LABEL} initialCount={CARD_STACK_AT_REST}>
            {shown.map((item) => (
              <CardStackItem
                key={item.id}
                id={`sdk-demo-card-stack-${item.id}`}
                title={item.headline}
                primary={{ id: `sdk-demo-card-stack-${item.id}-open`, label: item.cta, icon: item.glyph, onClick: () => setSaid(sdkDemoCardStackOpened(item.cta)) }}
                secondary={{
                  id: `sdk-demo-card-stack-${item.id}-done`,
                  icon: 'check',
                  label: sdkDemoCardStackDoneAria(item.headline),
                  tooltip: SDK_DEMO_CARD_STACK_DONE,
                  onClick: () => {
                    setDone((ids) => [...ids, item.id]);
                    setSaid(sdkDemoCardStackDone(item.headline));
                  },
                }}
                more={{
                  label: sdkDemoCardStackMoreAria(item.headline),
                  items: [
                    { id: `sdk-demo-card-stack-${item.id}-defer`, label: SDK_DEMO_CARD_STACK_DEFER, onSelect: () => setSaid(SDK_DEMO_CARD_STACK_DEFER) },
                    { id: `sdk-demo-card-stack-${item.id}-copy`, label: SDK_DEMO_CARD_STACK_COPY, onSelect: () => setSaid(SDK_DEMO_CARD_STACK_COPY) },
                  ],
                }}
              >
                {detail ? <span className={DETAIL}>{SDK_DEMO_CARD_STACK_DETAIL}</span> : null}
              </CardStackItem>
            ))}
          </CardStack>
        ) : (
          <p className="px-1 body-small text-ui-on-surface-variant">{SDK_DEMO_CARD_STACK_EMPTY}</p>
        )}
      </div>
      <p className={READOUT} aria-live="polite" data-sdk-part="card-stack-demo-readout">
        {said}
      </p>
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'card-stack',
  kind: 'pattern',
  family: 'card-stack',
  title: SDK_DEMO_CARD_STACK_TITLE,
  helpers: ['CardStack', 'CardStackItem', 'CARD_STACK_AT_REST', 'CARD_STACK_PAGE_SIZE', 'cardStackTreatment', 'cardStackShowMoreIssues'],
  Component: CardStackDemo,
};
