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

import { useCallback, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { HubError } from '../../hub/index.ts';
import { useHubClient } from '../query/index.ts';
import { useCloudStatus } from '../core/state.ts';
import { readStored, writeStored } from '../storage/webStorage.ts';
import { applyCloudSession } from './useCloudConnection.ts';

const REMOTE_PINNED_KEY = 'acc.cloud.pinnedProjects';

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

const EMPTY_PINS: string[] = [];
let lastRaw: string | null = null;
let lastParsed: string[] = EMPTY_PINS;

function readRemotePinnedProjects(): string[] {
  const raw = readStored(REMOTE_PINNED_KEY);
  if (raw === lastRaw) return lastParsed;
  lastRaw = raw;
  if (!raw) {
    lastParsed = EMPTY_PINS;
    return lastParsed;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    lastParsed = Array.isArray(parsed)
      ? [...new Set(parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0))]
      : EMPTY_PINS;
  } catch {
    lastParsed = EMPTY_PINS;
  }
  return lastParsed;
}

function writeRemotePinnedProjects(projects: string[]): void {
  const cleaned = [...new Set(projects.map((p) => p.trim()).filter(Boolean))];
  writeStored(REMOTE_PINNED_KEY, cleaned.length > 0 ? JSON.stringify(cleaned) : null);
  emit();
}

function subscribeRemotePinnedProjects(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Clears remote-mode pinned projects stored in web storage (for test isolation). */
export function resetRemotePinnedProjects(): void {
  writeStored(REMOTE_PINNED_KEY, null);
  lastRaw = null;
  lastParsed = EMPTY_PINS;
  emit();
}

export interface PinnedProjectsState {
  pinnedProjects: string[];
  isPinned: (projectId: string) => boolean;
  togglePin: (projectId: string) => Promise<void>;
}

/**
 * Reads and toggles pinned Google Cloud projects.
 * Local hubs persist pins in `hub.yaml` via `PUT /api/v1/settings/projects`; remote read-only hubs (or 403)
 * fall back to `webStorage` so pinned quick-switch items work without backend writes.
 */
export function usePinnedProjects(): PinnedProjectsState {
  const status = useCloudStatus();
  const hub = useHubClient();
  const qc = useQueryClient();
  const remotePins = useSyncExternalStore(
    subscribeRemotePinnedProjects,
    readRemotePinnedProjects,
    () => EMPTY_PINS,
  );
  const isRemote = status.data?.host === 'remote';
  const sessionPins = status.data?.pinnedProjects ?? EMPTY_PINS;
  const pinnedProjects = isRemote ? (remotePins.length > 0 ? remotePins : sessionPins) : sessionPins;

  const isPinned = useCallback(
    (projectId: string) => pinnedProjects.includes(projectId),
    [pinnedProjects],
  );

  const togglePin = useCallback(
    async (projectId: string) => {
      const target = projectId.trim();
      if (!target) return;
      const next = pinnedProjects.includes(target)
        ? pinnedProjects.filter((p) => p !== target)
        : [...pinnedProjects, target];
      if (isRemote) {
        writeRemotePinnedProjects(next);
        return;
      }
      try {
        const updated = await hub.setProjects({ pinnedProjects: next });
        applyCloudSession(qc, hub, updated, { scope: 'pins' });
      } catch (err) {
        if (err instanceof HubError && err.status === 403) {
          writeRemotePinnedProjects(next);
          return;
        }
        throw err;
      }
    },
    [hub, isRemote, pinnedProjects, qc],
  );

  return { pinnedProjects, isPinned, togglePin };
}
