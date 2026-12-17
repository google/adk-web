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
 * `/fleet`, Manager Home's old address: Fleet overview is now the first default tab of Home (`/`),
 * so `/fleet` opens `/` and keeps the scope it named (`env`, `team`, `focus`). Pages under `/fleet-detail/...` stay
 * where they are.
 */
import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { ROUTES } from '../../routes.ts';

/** The query `/fleet` hands to Fleet overview. */
const KEPT_PARAMS = ['env', 'team', 'focus'] as const;

/** `/fleet`'s query as Fleet overview's (bare `/` plus any kept scope params). */
export function managerTabSearch(search: string): string {
  const from = new URLSearchParams(search);
  const to = new URLSearchParams();
  for (const key of KEPT_PARAMS) {
    const value = from.get(key);
    if (value) to.set(key, value);
  }
  const q = to.toString();
  return q ? `?${q}` : '';
}

export const FleetPage: React.FC = () => {
  const { search } = useLocation();
  return <Navigate to={{ pathname: ROUTES.DEV_TOOLS_ADK_HOME, search: managerTabSearch(search) }} replace />;
};
