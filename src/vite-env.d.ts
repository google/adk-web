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

/** False in the hub build (`vite build --mode hub`), which drops fixtures and demo data; true everywhere else. */
declare const __ACC_DEMO__: boolean;
/** False in the hub build (`vite build --mode hub`): the sample-fleet scenarios (`_internal/scenario/`) drop out. True in the
 * research build (`--mode research`) and everywhere else. */
declare const __ACC_SCENARIOS__: boolean;
/** Default sample-fleet scenario id for non-hub builds (defaults to `'off'`). */
declare const __ACC_DEFAULT_SCENARIO__: string;
/** When true in a non-hub build, merges the live hub's own agents alongside the active sample fleet. */
declare const __ACC_HYBRID_SCENARIO__: boolean;
/** False in the alpha hub build (`vite build --mode hub`): drops optional internal modules; true in dev, test, research and demo builds. */
declare const __ACC_OPTIONAL_MODULES__: boolean;

/** The build's own `import.meta.env` values, beside Vite's (`services/hub/config.ts` reads them). */
interface ImportMetaEnv {
  /** `fixture` or `http`: the hub transport, ahead of the `<meta name="agents-cli-hub">` tag. */
  readonly VITE_HUB_TRANSPORT?: string;
  /** The /api/v1 prefix the HTTP transport calls. */
  readonly VITE_HUB_BASE_URL?: string;
}
