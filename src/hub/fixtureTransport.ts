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

// The one switch every sample-data gate reads: sample agents, seeded eval rates and revisions, and sample metrics
// show only under the fixture transport. On HTTP a fact the hub doesn't serve shows as unmeasured, never as a sample.
// A build that drops the fixture transport changes this helper alone: in the hub build (`__ACC_DEMO__` false) it is
// always false, so every gated sample drops out of the bundle.
import type { HubClient } from './HubClient.ts';

export const isFixtureTransport = (client: Pick<HubClient, 'transport'>): boolean => __ACC_DEMO__ && client.transport === 'fixture';
