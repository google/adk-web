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
 * User-facing strings for Builder Home metrics, Needs attention signals,
 * source readiness prompts, and the lifecycle return loop.
 *
 * Kept separate from copy.ts to preserve file ownership boundaries.
 */

export const ACC_BM_KEY_METRICS_EMPTY = 'No fleet metrics reported yet.';
export const ACC_BM_KEY_METRICS_LOADING = 'Loading fleet metrics...';
export const ACC_BM_KEY_METRICS_NOT_READY_HINT =
  'Connect missing data sources to populate all fleet metrics.';
export const ACC_BM_LOCAL_SESSIONS = 'Local sessions';
export const ACC_BM_LOCAL_SESSIONS_7D = 'Local sessions, last 7 days';
export const ACC_BM_CLOUD_MONITORING = 'Cloud Monitoring';
export const ACC_BM_CLOUD_MONITORING_7D = 'Cloud Monitoring, last 7 days';
export const ACC_BM_TURNS_BIGQUERY = 'Turns (BigQuery)';
export const ACC_BM_TURNS_CLOUD_TRACE = 'Turns (Cloud Trace)';
export const ACC_BM_TURNS_GCS = 'Turns (Cloud Storage)';

export const ACC_BM_ATTENTION_LOADING = 'Loading attention signals...';
export const ACC_BM_ATTENTION_ERROR = 'Could not load attention signals.';

/** Lifecycle return step ("Production feeds evals"). */
export const ACC_BM_LOOP_TITLE = 'Production feeds evals';
export const ACC_BM_LOOP_CLOSED = 'Loop closed';
export const ACC_BM_LOOP_OPEN = 'Not set up';
export const ACC_BM_LOOP_HINT_OPEN =
  'Route production traces into eval datasets to close the loop.';
export const ACC_BM_LOOP_HINT_CLOSED =
  'Production traces and feedback feed new eval cases.';

export function accBmLoopStatus(closed: boolean, lap: number): string {
  if (!closed) return ACC_BM_LOOP_OPEN;
  return lap > 0 ? `${ACC_BM_LOOP_CLOSED}, lap ${lap}` : ACC_BM_LOOP_CLOSED;
}

export function accBmFleetMapLoopLabel(closed: boolean, lap: number): string {
  if (!closed) return `${ACC_BM_LOOP_TITLE}: not set up`;
  return lap > 0
    ? `${ACC_BM_LOOP_TITLE}, lap ${lap}`
    : `${ACC_BM_LOOP_TITLE}: closed`;
}
