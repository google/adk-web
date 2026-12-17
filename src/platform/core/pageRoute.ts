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

import { ROUTES } from '../../routes.ts';

/** The agent page each target names. */
export const PAGE_ROUTE: Record<string, string> = {
  overview: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW,
  playground: ROUTES.DEV_TOOLS_ADK_PLAYGROUND,
  capabilities: ROUTES.DEV_TOOLS_ADK_INSPECTOR,
  traces: ROUTES.DEV_TOOLS_ADK_TRACES,
  'eval-runs': ROUTES.DEV_TOOLS_ADK_EVAL_RUNS,
  datasets: ROUTES.DEV_TOOLS_ADK_DATASETS,
  deployments: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS,
  sessions: ROUTES.DEV_TOOLS_ADK_TRACES,
  logs: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS,
  monitoring: ROUTES.DEV_TOOLS_ADK_MONITORING,
  instances: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS,
  fleet: ROUTES.DEV_TOOLS_ADK_HOME,
};

export const TARGET_DEFAULTS: Record<string, Record<string, string>> = {
  capabilities: { tab: 'capabilities' },
  logs: { view: 'logs' },
};
