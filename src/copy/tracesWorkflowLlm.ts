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

// User-facing copy the LlmAgent and Workflow Traces lenses share:
// path separators, counts and durations. Each lens's own strings live in its module's copy
// (each one's `copy.ts` under adk/archetypes/). Re-exported from src/copy.ts:
// import it from there like any other string.

/** Joins node or agent names along a path. */
export const TRACES_WFLLM_PATH_SEPARATOR = ' → ';

/* Counts and durations */

export const TRACES_WFLLM_CALLS_ONE = '1 call';
export const TRACES_WFLLM_CALLS_MANY = '{count} calls';
/** Appended to a call count: ` ({count} failed)`. */
export const TRACES_WFLLM_CALLS_FAILED = '{calls} ({count} failed)';
export const TRACES_WFLLM_STEPS_ONE = '1 step';
export const TRACES_WFLLM_STEPS_MANY = '{count} steps';
export const TRACES_WFLLM_DURATION_MS = '{n} ms';
export const TRACES_WFLLM_DURATION_S = '{n} s';
export const TRACES_WFLLM_DURATION_MIN = '{n} min';
export const TRACES_WFLLM_DURATION_MIN_S = '{m} min {s} s';
export const TRACES_WFLLM_DURATION_H_MIN = '{h} h {m} min';
