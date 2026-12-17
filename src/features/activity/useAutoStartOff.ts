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

// True when a local hub says `acc_auto_start: false` is set in hub.yaml (`hub-session/v1` `activity.auto_start`).
import { useQuery } from '@tanstack/react-query';
import { useHubClient } from '../../platform/query/index.ts';
import { hubSessionQuery } from '../../hub/index.ts';

export function useAutoStartOff(): boolean {
  const hub = useHubClient();
  const session = useQuery({
    ...hubSessionQuery(hub),
    refetchOnWindowFocus: false,
  });
  return session.data?.activity?.auto_start === false;
}
