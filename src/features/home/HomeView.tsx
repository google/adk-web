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

import React, { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { UnifiedHome } from './UnifiedHome.tsx';
import { FleetGroupPage } from '../fleet/group/FleetGroupPage.tsx';
import { fleetGroupFromPath } from '../../platform/fleet/fleetGroupModel.ts';

/**
 * Home (`/` with any `?view=` tab, or `/groups/...` for one fleet): the one Home shell with its view tabs
 * (`UnifiedHome`), or a fleet group's own page on `/groups/...`.
 */
export const HomeView: React.FC = () => {
  const location = useLocation();
  const found = fleetGroupFromPath(location.pathname)?.group;
  const fleet = found?.fleet;
  const target = found?.target;
  const group = useMemo(() => (fleet && target ? { fleet, target } : null), [fleet, target]);
  // Another fleet is another page: its tab and dialog state start over.
  if (group) return <FleetGroupPage key={`${group.target}:${group.fleet}`} group={group} />;
  return <UnifiedHome />;
};
