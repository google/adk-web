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
 * Monitoring with no agent picked: renders the attention-sorted
 * All-agents Monitoring Pick table (`MonitoringPick`), where anomalous and failing agents lead and each row opens
 * that agent's Monitoring view (`/agents/<agent>`).
 */
import React from 'react';
import { MonitoringPick } from '../navigation/SectionPicks.tsx';

export const MonitoringAllAgents: React.FC = () => <MonitoringPick />;
