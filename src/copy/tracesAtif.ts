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

// User-facing copy for the ATIF analyzer: why a file won't open. (The
// names the harness lens falls back on for an episode live in the harness module's copy.ts.)
// Re-exported from src/copy.ts: import it from there like any other string.

export const TRACES_ATIF_EMPTY_FILE = 'The file is empty.';
export const tracesAtifNotJson = (reason: string): string => `This isn't JSON: ${reason}`;
export const TRACES_ATIF_NOT_OBJECT =
  "This isn't an ATIF trajectory: expected a JSON object with a steps list.";
export const tracesAtifNoStepsList = (version: string): string =>
  `This ${version} file has no steps list.`;
export const TRACES_ATIF_NO_SCHEMA_OR_STEPS =
  "This isn't an ATIF trajectory: it has no schema_version or steps list.";
export const tracesAtifWrongSchema = (version: string): string =>
  `This isn't an ATIF trajectory: schema_version is "${version}".`;
export const tracesAtifUnsupportedVersion = (version: string): string =>
  `This viewer reads ATIF-v1.x and v2.x; this file is "${version}".`;
export const TRACES_ATIF_NO_SOURCE =
  "This isn't an ATIF trajectory: no schema_version and no step has a source.";
export const tracesAtifTooManySteps = (steps: number, max: number): string =>
  `This trajectory has ${steps} steps; the viewer opens up to ${max}.`;
export const TRACES_ATIF_NO_STEPS = 'This trajectory has no steps yet.';

/** What a step reads in place of a content part it does not render (never raw JSON). */
const MEDIA_KIND: Readonly<Record<string, string>> = { audio: 'Audio clip', image: 'Image' };
export const tracesAtifMediaPart = (part: {
  type: string;
  mediaType: string;
  path: string;
  durationSec: number | null;
}): string => {
  const kind = MEDIA_KIND[part.type] ?? `Unsupported "${part.type}" part`;
  const facts = [
    part.mediaType,
    part.durationSec !== null ? `${Math.round(part.durationSec * 10) / 10} s` : '',
  ].filter(Boolean);
  const where = part.path || 'no file named';
  return `[${kind}: ${where}${facts.length ? ` (${facts.join(', ')})` : ''}. Not played in this viewer.]`;
};

/** A 2.0 document the reader cannot open. */
export const TRACES_ATIF_V2_NOT_TRAJECTORY =
  'This ATIF-v2 file is neither a trajectory nor a bundle with trajectories.';
export const tracesAtifV2NoTrajectory = (id: string): string =>
  `The bundle has no trajectory "${id}".`;
