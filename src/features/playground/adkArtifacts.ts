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

// The session's artifacts as the Playground lists them. ADK keeps every save of a name as a new version (an image
// saved twice as `image.jpg` is versions 0 and 1), and each event's `artifactDelta` names the version it saved, as
// adk web reads it. A name saved more than once is listed once per version, newest first, so an earlier one stays
// reachable; a name saved once (or not seen in the events) is one row that opens its latest version.
import type { AdkEvent } from '../../platform/core/adkTypes.ts';

export interface AdkArtifactRef {
  name: string;
  /** The version to open; absent opens the latest. */
  version?: number;
}

/** One row per artifact, and one per version for a name saved more than once. */
export function artifactRefs(names: readonly string[], events: readonly AdkEvent[]): AdkArtifactRef[] {
  const versions = new Map<string, Set<number>>();
  for (const event of events) {
    for (const [name, version] of Object.entries(event.actions?.artifactDelta ?? {})) {
      if (typeof version !== 'number') continue;
      if (!versions.has(name)) versions.set(name, new Set());
      versions.get(name)!.add(version);
    }
  }
  return names.flatMap((name) => {
    const seen = [...(versions.get(name) ?? [])].sort((a, b) => b - a);
    return seen.length > 1 ? seen.map((version) => ({ name, version })) : [{ name }];
  });
}

/** A stable key for a row. */
export const artifactKey = (ref: AdkArtifactRef) => (ref.version === undefined ? ref.name : `${ref.name}@${ref.version}`);
