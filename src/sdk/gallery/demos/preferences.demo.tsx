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

import React, { useEffect, useRef, useState } from 'react';
import {
  SDK_DEMO_PREFS_BLOCK,
  SDK_DEMO_PREFS_SCHEME,
  SDK_DEMO_PREFS_SCHEMES,
  SDK_DEMO_PREFS_TITLE,
  sdkDemoPrefsContrast,
  sdkDemoPrefsPointer,
  sdkDemoPrefsResolved,
  sdkDemoPrefsSaved,
  sdkDemoPrefsViewport,
} from '../../../copy/sdkPlatform.ts';
import { bindViewport, type ViewportState } from '../../core/platform/viewport.ts';
import { createColorScheme, type ColorSchemeValue } from '../../core/preferences/colorScheme.ts';
import { MEDIA_FEATURES, createMediaFeature } from '../../core/preferences/mediaFeature.ts';
import { createPointerKind } from '../../core/preferences/pointerKind.ts';
import { createLocalStorage, type StorageStatus, type ValueStorage } from '../../core/preferences/storage.ts';
import { usePreference } from '../../react/usePreference.ts';
import type { SdkDemo } from '../registry.ts';

const SCHEMES = Object.keys(SDK_DEMO_PREFS_SCHEMES) as ColorSchemeValue[];

const TOGGLE =
  'h-8 rounded-full border border-ui-on-surface-low px-3 body-small text-ui-on-surface-variant transition-colors duration-150 hover:bg-ui-state-hover aria-pressed:bg-ui-surface-dim aria-pressed:text-ui-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const LINE = 'body-small text-ui-on-surface-variant';

/** The demo's own key (never the app theme), with a switch that makes writes fail the way blocked storage does. */
function demoStorage(): ValueStorage & { block(on: boolean): void } {
  const real = createLocalStorage('acc.sdk-demo.scheme');
  let blocked = false;
  let status: StorageStatus = 'ok';
  return {
    ...real,
    set(value) {
      status = blocked ? 'unavailable' : 'ok';
      return blocked ? false : real.set(value);
    },
    status: () => status,
    block(on) {
      blocked = on;
    },
  };
}

function createKit() {
  const storage = demoStorage();
  return {
    storage,
    scheme: createColorScheme({ storage, attribute: 'data-color-scheme' }),
    pointer: createPointerKind(),
    forced: createMediaFeature(MEDIA_FEATURES.forcedColors),
    contrast: createMediaFeature(MEDIA_FEATURES.moreContrast),
  };
}

/** A color scheme pick saved under a readable key, what it resolves to, the pointer, contrast and the viewport. */
const PreferencesDemo: React.FC = () => {
  const [kit] = useState(createKit);
  const [blocked, setBlocked] = useState(false);
  const [viewport, setViewport] = useState<ViewportState | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const scheme = usePreference(kit.scheme);
  const pointer = usePreference(kit.pointer);
  const forced = usePreference(kit.forced);
  const contrast = usePreference(kit.contrast);

  useEffect(() => {
    const root = rootRef.current;
    return root ? bindViewport(root, { onChange: setViewport }) : undefined;
  }, []);

  const pick = (value: ColorSchemeValue, event: React.MouseEvent) => {
    kit.scheme.set(value, { reason: 'item-press', event: event.nativeEvent });
  };

  return (
    <div ref={rootRef} data-sdk-part="preferences-demo" data-color-scheme={scheme.value} className="flex flex-col gap-4">
      <div role="group" aria-label={SDK_DEMO_PREFS_SCHEME} className="flex flex-wrap items-center gap-2" data-sdk-part="preferences-scheme">
        {SCHEMES.map((value) => (
          <button key={value} type="button" className={TOGGLE} aria-pressed={scheme.value === value} onClick={(event) => pick(value, event)}>
            {SDK_DEMO_PREFS_SCHEMES[value]}
          </button>
        ))}
        <button
          type="button"
          className={TOGGLE}
          aria-pressed={blocked}
          onClick={() => {
            kit.storage.block(!blocked);
            setBlocked(!blocked);
          }}
        >
          {SDK_DEMO_PREFS_BLOCK}
        </button>
      </div>
      <div className="flex flex-col gap-1" aria-live="polite" data-sdk-part="preferences-readout">
        <p className={LINE}>{sdkDemoPrefsResolved(scheme.resolved)}</p>
        <p className={LINE} data-sdk-part="preferences-status">
          {sdkDemoPrefsSaved(kit.scheme.status())}
        </p>
      </div>
      <div className="flex flex-col gap-1">
        <p className={LINE}>{sdkDemoPrefsPointer(pointer.pointer, pointer.hover)}</p>
        <p className={LINE}>{sdkDemoPrefsContrast(forced.matches, contrast.matches)}</p>
        {viewport ? <p className={LINE}>{sdkDemoPrefsViewport(viewport.width, viewport.height, viewport.keyboard)}</p> : null}
      </div>
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'preferences',
  kind: 'behavior',
  family: 'platform',
  order: 1,
  title: SDK_DEMO_PREFS_TITLE,
  helpers: ['createPreference', 'createColorScheme', 'createLocalStorage', 'createPointerKind', 'createMediaFeature', 'bindViewport', 'usePreference'],
  Component: PreferencesDemo,
};
