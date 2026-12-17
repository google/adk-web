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

// Test helper: the top bar's trail for the page on screen, as the sub-view that page handed to the breadcrumb makes it
// (`Home / <agent> / <panel> / <item>`), read from `output[data-testid="trail"]`. Render it beside the page, with the
// `CrumbBack` helper that presses the bar's Back.
import React from 'react';
import { useLocation } from 'react-router-dom';
import { useBreadcrumbSubviewOf } from '../../../ui/shared/tabs/breadcrumbSubview.ts';
import { breadcrumbTrail } from '../breadcrumbTrail.ts';

export const TrailProbe: React.FC = () => {
  const { pathname, search } = useLocation();
  const sub = useBreadcrumbSubviewOf();
  const crumbs = breadcrumbTrail({ mode: 'builder', path: pathname, search, subview: sub?.label, subviewParents: sub?.parents?.map((p) => p.label) });
  return <output data-testid="trail">{crumbs.map((c) => c.label).join(' / ')}</output>;
};
