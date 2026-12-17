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

export {
  MetricReadout,
  fleetMetricHoverOf,
} from './MetricReadout.tsx';
export { metricProvenanceOf, provenanceHoverOf } from './provenanceHover.ts';
export { fleetMetricsQuery, useFleetMetrics } from './useFleetMetrics.ts';
export {
  agentReadingsOf,
  displayLatencyIdOf,
  useAgentReadings,
  type AgentReading,
  type AgentReadings,
  type DisplayedLatencyReading,
} from './agentReadings.ts';
export {
  DEFAULT_FLEET_METRICS_QUERY,
  FleetMetricsScopeProvider,
  sameFleetMetricsQuery,
  useFleetMetricsScope,
} from './fleetMetricsScope.tsx';
export {
  formatReadoutBasis,
  formatReadoutCoverage,
  formatReadoutValue,
  formatReadoutVsPrior,
  formatReadoutWindow,
  hasExplicitBasis,
} from './formatReadout.ts';
