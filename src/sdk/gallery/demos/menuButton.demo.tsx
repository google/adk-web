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
  SDK_DEMO_MENU_ITEMS,
  SDK_DEMO_MENU_NO_ACTION,
  SDK_DEMO_MENU_TITLE,
  SDK_DEMO_MENU_TRIGGER,
  SDK_PRESENCE_PHASES,
  sdkDemoLastAction,
  sdkDemoPhase,
} from '../../../copy/sdk.ts';
import { usePrimitive } from '../../react/usePrimitive.ts';
import type { SdkDemo } from '../registry.ts';
import { menuButton } from './menuButton.ts';

type ItemKey = keyof typeof SDK_DEMO_MENU_ITEMS;
const KEYS = Object.keys(SDK_DEMO_MENU_ITEMS) as ItemKey[];
const DISABLED = new Set<string>(['pause']);

const TRIGGER =
  'inline-flex h-9 items-center rounded-full border border-ui-on-surface-low bg-ui-surface-bright px-4 body-medium text-ui-on-surface transition-colors duration-150 hover:bg-ui-state-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const POPUP =
  'absolute start-0 top-full z-10 mt-1 flex min-w-[200px] origin-top-left flex-col rounded-medium bg-ui-surface-bright p-1 shadow-elevation-1 transition-[opacity,transform] duration-150 ease-out data-[state=closing]:scale-95 data-[state=closing]:opacity-0 motion-reduce:transition-none';
const ITEM =
  'flex h-9 w-full items-center rounded-small px-3 text-start body-medium text-ui-on-surface outline-none transition-colors duration-150 hover:bg-ui-state-hover focus-visible:bg-ui-state-hover aria-disabled:text-ui-on-surface-variant aria-disabled:hover:bg-transparent';

/** The exemplar primitive in React: `usePrimitive(menuButton)` with the kit's surface tokens. */
export const MenuButtonDemo: React.FC = () => {
  const [last, setLast] = useState<ItemKey | null>(null);
  const { part, state } = usePrimitive(menuButton, { onAction: (key) => setLast(key as ItemKey) });
  const popup = part('popup');

  return (
    <div className="flex flex-col gap-4">
      <div className="relative self-start">
        <button {...part('trigger').props} className={TRIGGER}>
          {SDK_DEMO_MENU_TRIGGER}
        </button>
        {popup.present ? (
          <div {...popup.props} className={POPUP}>
            {KEYS.map((key) => (
              <button key={key} {...part('item', { key, props: { disabled: DISABLED.has(key) } }).props} className={ITEM}>
                {SDK_DEMO_MENU_ITEMS[key]}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className="flex flex-col gap-1 body-small text-ui-on-surface-variant">
        <p aria-live="polite">{last ? sdkDemoLastAction(SDK_DEMO_MENU_ITEMS[last]) : SDK_DEMO_MENU_NO_ACTION}</p>
        <p>{sdkDemoPhase(SDK_PRESENCE_PHASES[state.phase])}</p>
      </div>
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'menu-button',
  kind: 'behavior',
  family: 'popups',
  title: SDK_DEMO_MENU_TITLE,
  helpers: ['definePrimitive', 'usePrimitive', 'createRovingFocus', 'bindLayer', 'createPresence', 'createFocusReturn'],
  Component: MenuButtonDemo,
};
