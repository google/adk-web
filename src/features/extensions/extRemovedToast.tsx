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

/**
 * The extension removal Undo toast: an adapter of the toast pattern
 * (`src/sdk/patterns/toast/`), which draws it, times it, announces it and gives Undo its keys. Removing an extension
 * from a tab (`AdkExtTabFrame`), the drawer or the hub calls `showExtensionRemovedToast`; Undo restores the extension
 * from its snapshot, in its place. `ExtensionRemovedToastHost`, mounted once in the shell, hands this module the
 * restore action (it needs the extension context) and is a fallback toast host where no `SnackbarProvider` is
 * mounted (tests).
 */
import React, { useEffect } from 'react';
import { ToastHost } from '../../sdk/patterns/toast/Toast.tsx';
import { toast } from '../../sdk/patterns/toast/toastStore.ts';
import { useExtensionActions, type RemovedExtensionSnapshot } from '../../platform/extensions/index.ts';
import { ADK_EXT_UNDO } from '../../copy.ts';

/** The visible toast's id, kept for tests and the sample's capture. */
const EXT_REMOVED_TOAST_ID = 'adk-ext-removed-toast';

type Restore = (snapshot: RemovedExtensionSnapshot) => void;
let restorer: Restore | null = null;
/** The key of the Undo toast this module showed last, so `clear` never closes another toast. */
let shownKey: number | null = null;

export function showExtensionRemovedToast(message: string, snapshot: RemovedExtensionSnapshot): void {
  const restore = restorer;
  shownKey = toast.show(message, {
    id: EXT_REMOVED_TOAST_ID,
    variant: 'surface',
    // The full 512px width this toast always had (N1 keeps the look).
    wide: true,
    action: restore ? { label: ADK_EXT_UNDO, onClick: () => restore(snapshot) } : undefined,
  });
}

export function clearExtensionRemovedToast(): void {
  if (shownKey === null) return;
  toast.dismiss(shownKey);
  shownKey = null;
}

export const ExtensionRemovedToastHost: React.FC = () => {
  const { restoreExtension } = useExtensionActions();
  useEffect(() => {
    restorer = restoreExtension;
    return () => {
      if (restorer === restoreExtension) restorer = null;
    };
  }, [restoreExtension]);
  return <ToastHost />;
};
