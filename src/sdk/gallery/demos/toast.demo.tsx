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
  SDK_DEMO_TOAST_AGENTS,
  SDK_DEMO_TOAST_EMPTY,
  SDK_DEMO_TOAST_HINT,
  SDK_DEMO_TOAST_REMOVE,
  SDK_DEMO_TOAST_REMOVE_NAMED,
  SDK_DEMO_TOAST_REMOVED,
  SDK_DEMO_TOAST_RESET,
  SDK_DEMO_TOAST_RUN,
  SDK_DEMO_TOAST_RUN_DONE,
  SDK_DEMO_TOAST_RUN_OPEN,
  SDK_DEMO_TOAST_TITLE,
  SDK_DEMO_TOAST_UNDO,
} from '../../../copy/sdkToast.ts';
import { Button } from '../../../ui/foundation/Button.tsx';
import { toast } from '../../patterns/toast/toastStore.ts';
import { focusAfterRemoval, removeForUndo } from '../../patterns/toast/removeForUndo.ts';
import type { SdkDemo } from '../registry.ts';

const fill = (text: string, name: string) => text.replace('{name}', name);
/** Each row's Remove button id, so focus can find the row that takes a removed row's place. */
const removeId = (name: string) => `sdk-demo-toast-remove-${name.replace(/[^a-zA-Z0-9]/g, '-')}`;
const EMPTY_ACTION_ID = 'sdk-demo-toast-empty-action';

/**
 * The product toast after a removal: the row leaves, the toast says so with Undo, and Undo puts the row back in its
 * place. The app's one host (in `SnackbarProvider`) draws it; the page never draws a toast or an inline "Removed" line.
 */
const ToastDemo: React.FC = () => {
  const [agents, setAgents] = useState<string[]>([...SDK_DEMO_TOAST_AGENTS]);

  const remove = (name: string) => {
    const removal = removeForUndo(agents, (a) => a, name);
    if (!removal) return;
    setAgents(removal.items);
    // Focus goes to the row that took its place (else the empty state's action), never to the page.
    focusAfterRemoval(() => document.getElementById(removal.neighbor === null ? EMPTY_ACTION_ID : removeId(removal.neighbor)));
    toast.show(fill(SDK_DEMO_TOAST_REMOVED, name), {
      id: 'sdk-demo-toast',
      action: {
        label: SDK_DEMO_TOAST_UNDO,
        onClick: () => {
          setAgents((now) => removal.restore(now));
          focusAfterRemoval(() => document.getElementById(removeId(name)));
        },
      },
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="body-medium text-ui-on-surface-variant">{SDK_DEMO_TOAST_HINT}</p>
      {agents.length ? (
        <ul id="sdk-demo-toast-rows" className="flex flex-col">
          {agents.map((name) => (
            <li key={name} className="flex h-12 items-center justify-between gap-3 body-medium text-ui-on-surface">
              <span className="min-w-0 truncate">{name}</span>
              <Button id={removeId(name)} variant="on-surface" size="ui-small" aria-label={fill(SDK_DEMO_TOAST_REMOVE_NAMED, name)} onClick={() => remove(name)}>
                {SDK_DEMO_TOAST_REMOVE}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex items-center gap-3">
          <p className="body-medium text-ui-on-surface-variant">{SDK_DEMO_TOAST_EMPTY}</p>
          <Button id={EMPTY_ACTION_ID} variant="on-surface" size="ui-small" onClick={() => setAgents([...SDK_DEMO_TOAST_AGENTS])}>
            {SDK_DEMO_TOAST_RESET}
          </Button>
        </div>
      )}
      <div>
        <Button
          id="sdk-demo-toast-inverse"
          variant="tonal-kit"
          size="ui-small"
          onClick={() => toast.show(SDK_DEMO_TOAST_RUN_DONE, { variant: 'inverse', action: { label: SDK_DEMO_TOAST_RUN_OPEN, onClick: () => {} } })}
        >
          {SDK_DEMO_TOAST_RUN}
        </Button>
      </div>
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'toast',
  kind: 'pattern',
  family: 'toast',
  title: SDK_DEMO_TOAST_TITLE,
  helpers: ['toast', 'ToastHost', 'removeForUndo', 'focusAfterRemoval', 'toastSurfaceTreatment', 'toastInverseTreatment'],
  Component: ToastDemo,
};
