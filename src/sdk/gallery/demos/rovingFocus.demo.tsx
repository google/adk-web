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
import { SDK_DEMO_ROVING_ITEMS, SDK_DEMO_ROVING_LIST, SDK_DEMO_ROVING_TITLE, SDK_GALLERY_ROW, SDK_GALLERY_RTL, sdkDemoFocused } from '../../../copy/sdk.ts';
import { useRovingFocus } from '../../react/useRovingFocus.ts';
import type { SdkDemo } from '../registry.ts';

const KEYS = Object.keys(SDK_DEMO_ROVING_ITEMS) as (keyof typeof SDK_DEMO_ROVING_ITEMS)[];
const DISABLED = new Set<string>(['refunds']);

const TOGGLE =
  'h-8 rounded-full border border-ui-on-surface-low px-3 body-small text-ui-on-surface-variant transition-colors duration-150 hover:bg-ui-state-hover aria-pressed:bg-ui-surface-dim aria-pressed:text-ui-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const ITEM =
  'flex h-9 items-center rounded-small px-3 text-start body-medium text-ui-on-surface transition-colors duration-150 hover:bg-ui-state-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface aria-disabled:text-ui-on-surface-variant aria-disabled:hover:bg-transparent';

/** A vertical group with one Tab stop: arrows, Home, End, typeahead (press C twice), a disabled item that still takes focus. */
const RovingFocusDemo: React.FC = () => {
  const [row, setRow] = useState(false);
  const [rtl, setRtl] = useState(false);
  const roving = useRovingFocus({ orientation: row ? 'horizontal' : 'vertical', loop: true, typeahead: true });
  const stop = roving.stop ? SDK_DEMO_ROVING_ITEMS[roving.stop as keyof typeof SDK_DEMO_ROVING_ITEMS] : '';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={TOGGLE} aria-pressed={row} onClick={() => setRow((on) => !on)}>
          {SDK_GALLERY_ROW}
        </button>
        <button type="button" className={TOGGLE} aria-pressed={rtl} onClick={() => setRtl((on) => !on)}>
          {SDK_GALLERY_RTL}
        </button>
      </div>
      <div
        role="toolbar"
        aria-label={SDK_DEMO_ROVING_LIST}
        aria-orientation={row ? 'horizontal' : 'vertical'}
        dir={rtl ? 'rtl' : 'ltr'}
        data-sdk-part="roving-focus-demo"
        className={row ? 'flex flex-wrap gap-1' : 'flex w-64 flex-col gap-1'}
      >
        {KEYS.map((key) => (
          <button
            key={key}
            type="button"
            aria-disabled={DISABLED.has(key) ? 'true' : undefined}
            className={ITEM}
            {...roving.itemProps(key, { disabled: DISABLED.has(key) })}
          >
            {SDK_DEMO_ROVING_ITEMS[key]}
          </button>
        ))}
      </div>
      <p className="body-small text-ui-on-surface-variant" aria-live="polite">
        {stop ? sdkDemoFocused(stop) : null}
      </p>
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'roving-focus',
  kind: 'behavior',
  family: 'focus',
  title: SDK_DEMO_ROVING_TITLE,
  helpers: ['createRovingFocus', 'createTypeahead', 'useRovingFocus'],
  Component: RovingFocusDemo,
};
