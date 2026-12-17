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
  SDK_DEMO_SHORTCUTS_ACTIONS,
  SDK_DEMO_SHORTCUTS_APPLE,
  SDK_DEMO_SHORTCUTS_FIELD,
  SDK_DEMO_SHORTCUTS_IDLE,
  SDK_DEMO_SHORTCUTS_LIST,
  SDK_DEMO_SHORTCUTS_TITLE,
  sdkDemoShortcutRan,
} from '../../../copy/sdkPlatform.ts';
import { ariaKeyshortcuts, bindShortcuts, formatShortcut, isApplePlatform } from '../../core/platform/shortcuts.ts';
import type { SdkDemo } from '../registry.ts';

type Action = keyof typeof SDK_DEMO_SHORTCUTS_ACTIONS;

/** Each sample action and its shortcut: Command or Control, a punctuation key, the plus key, a sequence, a plain key. */
const SHORTCUTS: readonly { action: Action; keys: string }[] = [
  { action: 'commandBar', keys: 'mod+k' },
  { action: 'newChat', keys: 'mod+shift+o' },
  { action: 'help', keys: '?' },
  { action: 'zoomIn', keys: 'mod++' },
  { action: 'goInbox', keys: 'g i' },
  { action: 'nextTrace', keys: 'j' },
];

const TOGGLE =
  'h-8 rounded-full border border-ui-on-surface-low px-3 body-small text-ui-on-surface-variant transition-colors duration-150 hover:bg-ui-state-hover aria-pressed:bg-ui-surface-dim aria-pressed:text-ui-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const ROW =
  'flex h-9 w-full items-center justify-between gap-6 rounded-small px-3 text-start body-medium text-ui-on-surface transition-colors duration-150 hover:bg-ui-state-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const HINT = 'body-small text-ui-on-surface-variant';
const FIELD =
  'h-9 w-72 rounded-small border border-ui-on-surface-low bg-ui-surface-bright px-3 body-medium text-ui-on-surface placeholder:text-ui-on-surface-variant focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';

/**
 * A scoped shortcut set: focus anything inside, then press a shortcut. Hints follow the platform (`⌘K` or `Ctrl+K`),
 * buttons carry `aria-keyshortcuts`, plain keys stay text in the field, and `G then I` is a one-second sequence.
 */
const ShortcutsDemo: React.FC = () => {
  const [apple, setApple] = useState(isApplePlatform);
  const [ran, setRan] = useState<Action | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    return bindShortcuts(
      root,
      SHORTCUTS.map(({ action, keys }) => ({ keys, run: () => setRan(action), description: SDK_DEMO_SHORTCUTS_ACTIONS[action] })),
      { apple },
    );
  }, [apple]);

  return (
    <div ref={rootRef} data-sdk-part="shortcuts-demo" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={TOGGLE} aria-pressed={apple} onClick={() => setApple((on) => !on)}>
          {SDK_DEMO_SHORTCUTS_APPLE}
        </button>
      </div>
      <ul aria-label={SDK_DEMO_SHORTCUTS_LIST} className="flex w-96 flex-col gap-1">
        {SHORTCUTS.map(({ action, keys }) => {
          const aria = ariaKeyshortcuts(keys, apple);
          return (
            <li key={action}>
              <button type="button" className={ROW} aria-keyshortcuts={aria || undefined} onClick={() => setRan(action)} data-sdk-part="shortcuts-item">
                <span>{SDK_DEMO_SHORTCUTS_ACTIONS[action]}</span>
                <kbd className={HINT} aria-hidden="true" data-sdk-part="shortcuts-hint" data-keys={keys}>
                  {formatShortcut(keys, apple)}
                </kbd>
              </button>
            </li>
          );
        })}
      </ul>
      <input type="text" aria-label={SDK_DEMO_SHORTCUTS_FIELD} placeholder={SDK_DEMO_SHORTCUTS_FIELD} className={FIELD} data-sdk-part="shortcuts-field" />
      <p className="body-small text-ui-on-surface-variant" aria-live="polite" data-sdk-part="shortcuts-readout">
        {ran ? sdkDemoShortcutRan(SDK_DEMO_SHORTCUTS_ACTIONS[ran]) : SDK_DEMO_SHORTCUTS_IDLE}
      </p>
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'shortcuts',
  kind: 'behavior',
  family: 'platform',
  title: SDK_DEMO_SHORTCUTS_TITLE,
  helpers: ['matchesShortcut', 'formatShortcut', 'ariaKeyshortcuts', 'bindShortcuts', 'createShortcutSequence'],
  Component: ShortcutsDemo,
};
