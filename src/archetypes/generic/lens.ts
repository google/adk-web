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

// The generic module's trace lens (`operate.traces`): Traces resolves it only for agents with a node no other
// module claims. It matches every span (it's last in registry order, so it only gets what no other resolved lens
// matched) and draws nothing of its own but the run's kind: the note that ACC has no dedicated support for it yet.
import type { TraceLens } from '../contract.ts';
import { GENERIC_ARCHETYPE_ID } from './id.ts';
import { genericNoSupport } from './copy.ts';

export const genericLens: TraceLens = {
  id: GENERIC_ARCHETYPE_ID,
  matches: () => true,
  palette: {},
  runLabel: (span) => genericNoSupport(span.archetype ? [span.archetype] : []),
};
