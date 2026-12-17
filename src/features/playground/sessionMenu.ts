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

import type { MoreMenuItem } from '../../ui/shared/MoreMenu.tsx';
import type { AdkEvent, AdkSession } from '../../platform/core/adkTypes.ts';
import { archetypesFor } from '../../archetypes/registry.ts';
import {
  ACC_DATASET_SAVE_ACTION,
  ADK_PLAYGROUND_MENU_COMPACT,
  ADK_PLAYGROUND_MENU_COPY_SESSION_ID,
  ADK_PLAYGROUND_MENU_DELETE,
  ADK_PLAYGROUND_MENU_EXPORT,
  ADK_PLAYGROUND_MENU_RENAME,
} from '../../copy.ts';

/** Downloads the session and its events as `<agent>-<session>.json`. */
const exportSession = (app: string, session: AdkSession, events: AdkEvent[]) => {
  const blob = new Blob([JSON.stringify({ ...session, events }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${app}-${session.id}.json`;
  a.click();
  URL.revokeObjectURL(url);
};

/**
 * The Playground header's More menu: rename the session, copy its id, export it, optional module compaction, delete it.
 * Rename and delete are for local sessions only (a deployed or replayed one belongs to the cloud); rename also needs a
 * runtime session (`canRename`: a sample or a module's own store has none).
 */
export const sessionMenu = ({
  app,
  session,
  events,
  local,
  onDelete,
  onRename,
  canRename = false,
  onSaveToDataset,
  canSaveToDataset = false,
  onCompact,
}: {
  app: string;
  session: AdkSession | null;
  events: AdkEvent[];
  local: boolean;
  onDelete: () => void;
  onRename?: () => void;
  canRename?: boolean;
  onSaveToDataset?: () => void;
  canSaveToDataset?: boolean;
  onCompact?: () => void;
}): MoreMenuItem[] => {
  const canCompact = archetypesFor(app).modules.some((m) => m.playground?.canCompactSession?.(app));
  return [
    ...(onRename
      ? [{ id: 'adk-menu-rename', label: ADK_PLAYGROUND_MENU_RENAME, icon: 'edit', disabled: !session || !local || !canRename, onSelect: onRename }]
      : []),
    {
      id: 'adk-menu-copy-id',
      label: ADK_PLAYGROUND_MENU_COPY_SESSION_ID,
      icon: 'content_copy',
      disabled: !session,
      onSelect: () => session && navigator.clipboard?.writeText(session.id).catch(() => {}),
    },
    { id: 'adk-menu-export', label: ADK_PLAYGROUND_MENU_EXPORT, icon: 'download', disabled: !session, onSelect: () => session && exportSession(app, session, events) },
    ...(onSaveToDataset
      ? [{ id: 'adk-menu-save-dataset', label: ACC_DATASET_SAVE_ACTION, icon: 'dataset', disabled: !session || !local || !canSaveToDataset, onSelect: onSaveToDataset }]
      : []),
    ...(canCompact && session && local && onCompact
      ? [{ id: 'adk-menu-compact', label: ADK_PLAYGROUND_MENU_COMPACT, icon: 'savings', onSelect: onCompact }]
      : []),
    { type: 'divider', id: 'adk-menu-divider' },
    { id: 'adk-menu-delete', label: ADK_PLAYGROUND_MENU_DELETE, icon: 'delete', disabled: !session || !local, onSelect: onDelete },
  ];
};
