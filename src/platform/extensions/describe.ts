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
 * An extension in words, the way the fleet Extensions page and an agent's Powered by section say it: where it comes
 * from (you, or the repos of the agents that list it) and what it adds (its tabs by title, then its commands).
 */
import type { ExtensionSpec } from './spec.ts';
import { ADK_EXT_SOURCE_YOU, accExtSourceRepo } from '../../copy.ts';

/** Where an installed extension comes from, in words: you (user scope), else the repos of the agents that list it. */
export function extensionSourceLabel(ext: Pick<ExtensionSpec, 'installs' | 'scope'>): string {
  if (ext.installs.some((i) => i.scope === 'user') || (!ext.installs.length && ext.scope === 'user')) return ADK_EXT_SOURCE_YOU;
  return accExtSourceRepo(ext.installs.flatMap((i) => (i.project ? [i.project] : [])));
}

