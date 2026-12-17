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

import React from 'react';
import { registerRouteChunkPreloader, type RouteChunkKind } from '../platform/prefetch/prefetch.ts';

const loadAgentOverview = () => import('../features/agent/overview/AgentOverviewPage.tsx');
const loadFleetPage = () => import('../features/fleet/FleetPage.tsx');

export const PlaygroundView = React.lazy(() =>
  import('../features/playground/PlaygroundView.tsx').then((m) => ({ default: m.PlaygroundView })),
);
export const InspectorView = React.lazy(() =>
  import('../features/inspector/InspectorView.tsx').then((m) => ({ default: m.InspectorView })),
);
export const DeploymentsView = React.lazy(() =>
  import('../features/deployments/DeploymentsView.tsx').then((m) => ({ default: m.DeploymentsView })),
);
export const EvalRunsView = React.lazy(() =>
  import('../features/evals/runs/EvalRunsView.tsx').then((m) => ({ default: m.EvalRunsView })),
);
export const DatasetsView = React.lazy(() =>
  import('../features/evals/datasets/DatasetsView.tsx').then((m) => ({ default: m.DatasetsView })),
);
export const TracesRoute = React.lazy(() =>
  import('../features/traces/run/TracesRoute.tsx').then((m) => ({ default: m.TracesRoute })),
);
export const MonitoringView = React.lazy(() =>
  import('../features/monitoring/MonitoringView.tsx').then((m) => ({ default: m.MonitoringView })),
);
export const AgentOverviewPage = React.lazy(() =>
  loadAgentOverview().then((m) => ({ default: m.AgentOverviewPage })),
);
export const AgentPanelPage = React.lazy(() =>
  import('../features/agent/panels/AgentPanelPage.tsx').then((m) => ({ default: m.AgentPanelPage })),
);
export const ExtensionsPage = React.lazy(() =>
  import('../features/extensions/ExtensionsHubView.tsx').then((m) => ({ default: m.ExtensionsPage })),
);
export const ExtensionDetailsPage = React.lazy(() =>
  import('../features/extensions/details/ExtensionDetailsPage.tsx').then((m) => ({ default: m.ExtensionDetailsPage })),
);
export const ExtensionEntryPage = React.lazy(() =>
  import('../features/extensions/entries/ExtensionEntryPage.tsx').then((m) => ({ default: m.ExtensionEntryPage })),
);
export const NewAgentPage = React.lazy(() =>
  import('../features/fleet/identity/NewAgentPage.tsx').then((m) => ({ default: m.NewAgentPage })),
);
export const CustomViewBuilderPage = React.lazy(() =>
  import('../features/views/CustomViewBuilderPage.tsx').then((m) => ({ default: m.CustomViewBuilderPage })),
);
export const ModeOnboarding = React.lazy(() =>
  import('../features/onboarding/ModeOnboarding.tsx').then((m) => ({ default: m.ModeOnboarding })),
);
export const ManagerHomeDetailPage = React.lazy(() =>
  import('../features/fleet/home/detail/ManagerHomeDetailPage.tsx').then((m) => ({ default: m.ManagerHomeDetailPage })),
);
export const FleetPage = React.lazy(() => loadFleetPage().then((m) => ({ default: m.FleetPage })));
export const DataSourcesPage = React.lazy(() =>
  import('../features/sources/index.ts').then((m) => ({ default: m.DataSourcesPage })),
);

registerRouteChunkPreloader((kind: RouteChunkKind) => {
  if (kind === 'agent') void loadAgentOverview();
  else if (kind === 'fleet') void loadFleetPage();
});
