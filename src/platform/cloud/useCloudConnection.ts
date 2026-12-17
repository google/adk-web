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

import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  refreshHubSession,
  seedHubSession,
  type HubClient,
  type HubSession,
} from '../../hub/index.ts';
import type { CloudStatus } from '../core/adkTypes.ts';
import { useHubClient } from '../query/index.ts';
import { invalidateCloudConnection, invalidatePinnedProjects } from '../query/domainInvalidation.ts';
import { deriveCloudStatus, selectProjects, type SelectProjectsResult } from './cloudStatus.ts';

type CloudSessionScope = 'connection' | 'pins';

/**
 * Seeds an authoritative `HubSession` into `hubKeys.session` and invalidates dependent domain caches so
 * cloud status, capabilities, and every mounted page update in place without a reload.
 */
export function applyCloudSession(
  qc: QueryClient,
  hub: HubClient,
  session: HubSession,
  options?: { scope?: CloudSessionScope },
): CloudStatus {
  seedHubSession(hub, session, qc);
  if (options?.scope === 'pins') {
    invalidatePinnedProjects(qc, hub, { preserveSession: true });
  } else {
    invalidateCloudConnection(qc, hub, { preserveSession: true });
  }
  return deriveCloudStatus(hub, session);
}

/** Forces a fresh `GET /api/v1/session?refresh=1` read and invalidates cloud-dependent domains across the app. */
export function useRecheckCloudAuth() {
  const hub = useHubClient();
  const qc = useQueryClient();
  return useMutation<HubSession, unknown, void>({
    mutationFn: () => refreshHubSession(hub, qc),
    onSuccess: () => {
      invalidateCloudConnection(qc, hub, { preserveSession: true });
    },
  });
}

export interface UseSelectCloudProjectsOptions {
  onSuccess?: (status: CloudStatus, projects: string[]) => void;
  onError?: (error: unknown) => void;
}

/** Switches active Google Cloud projects and synchronizes session and cloud-dependent caches. */
export function useSelectCloudProjects(options?: UseSelectCloudProjectsOptions) {
  const hub = useHubClient();
  const qc = useQueryClient();
  return useMutation<SelectProjectsResult, unknown, string[]>({
    mutationFn: (projects) => selectProjects(hub, projects, { invalidate: false }),
    onSuccess: ({ status, session }, projects) => {
      if (session) {
        const applied = applyCloudSession(qc, hub, session, { scope: 'connection' });
        options?.onSuccess?.(applied, projects);
        return;
      }
      invalidateCloudConnection(qc, hub, { preserveSession: true });
      options?.onSuccess?.(status, projects);
    },
    onError: (err) => {
      options?.onError?.(err);
    },
  });
}
