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
 * Operate → Traces: deployed traffic per environment, read from telemetry rather than a deployment's
 * session store (design constraints: no extra reads on the operational database, no
 * dependency on each session-store shape, and content that can be de-identified before anyone reads it).
 *
 * Tiered source, one shape (ATIF) in the UI:
 *   - `cloud_trace`: the default. Agent Runtime deploys already set GOOGLE_CLOUD_AGENT_ENGINE_ENABLE_TELEMETRY=true,
 *     so traces exist with no setup. Message content is in spans only where the environment turned capture on.
 *   - `bigquery`: once BigQuery telemetry is provisioned and recorded (`trajectories: bq://...`), which adds
 *     history, search and ATIF export.
 *
 * The list's runs come from `list/sampleRuns.ts` (real ATIF fixtures, varied per run).
 */
import type { AgentEnvironmentBinding } from '../../hub/fixtureEnvironments.ts';

export type TraceSource = 'cloud_trace' | 'bigquery';
export interface EnvTelemetry {
  source: TraceSource;
  contentCaptured: boolean;
  /** BigQuery telemetry is configured for the environment. */
  bigQueryProvisioned: boolean;
  denied: boolean;
}

/**
 * Environments that keep message content out of their spans (`app:env`). Only one, so the redacted state stays
 * visible somewhere in the sample fleet.
 */
const UNCAPTURED_ENVS: ReadonlySet<string> = !__ACC_DEMO__ ? new Set() : new Set(['inventory_agent:staging']);

/**
 * Telemetry state for one environment. Dev captures content and reads Cloud Trace; staging and prod have BigQuery
 * (`agents-cli infra cicd`) and capture content, except the uncaptured environment, which stays on Cloud Trace.
 */
export function envTelemetry(env: AgentEnvironmentBinding, bigQueryOverride = false, app = ''): EnvTelemetry {
  const uncaptured = UNCAPTURED_ENVS.has(`${app}:${env.id}`);
  const bigQueryProvisioned = bigQueryOverride || (env.tier !== 'dev' && !uncaptured);
  return {
    source: bigQueryProvisioned ? 'bigquery' : 'cloud_trace',
    contentCaptured: !uncaptured,
    bigQueryProvisioned,
    denied: env.reconcile === 'denied',
  };
}
