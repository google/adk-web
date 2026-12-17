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

import {
  createHubClient,
  hubQueryClient,
  setHubQueryClient,
  type HubClient,
} from '../../hub/index.ts';
import { resetHubQueryClientForTests } from '../../hub/hubQueryClient.ts';

export { hubQueryClient, setHubQueryClient, resetHubQueryClientForTests };

let defaultClient: HubClient | null = null;

/**
 * The canonical default `HubClient` for boot setup (`main.tsx`) and `PlatformQueryProvider` fallback.
 * Tests pass a fake client via `<PlatformQueryProvider client={...}>` or `createTestQueryWrapper(client)`.
 */
export function getDefaultHubClient(): HubClient {
  return (defaultClient ??= createHubClient());
}
