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
 * Build > Inspector: `/inspector` hosts the agent graph canvas and right-hand tab panel.
 * The Playground keeps its own Session panel and Graph / Trace / Events canvas beside the chat, as on
 * `stephen/builder-default-pages`; the Inspector is a separate Build row before Playground.
 */
import { ROUTES } from '../../routes.ts';
import type { Module } from './moduleTypes.ts';
import { ADK_NAV_INSPECTOR, ADK_RAIL_DESC_INSPECTOR } from '../../copy/inspector.ts';

export const ADK_INSPECTOR_ROUTE = `${ROUTES.DEV_TOOLS_ADK}/inspector`;

export const ADK_INSPECTOR_MODULE: Module = {
  id: 'inspector',
  group: 'build',
  label: ADK_NAV_INSPECTOR,
  description: ADK_RAIL_DESC_INSPECTOR,
  icon: 'account_tree',
  route: ADK_INSPECTOR_ROUTE,
};

/** The modules with Build -> Inspector placed before Playground. */
export const withInspector = (modules: Module[]): Module[] => {
  if (modules.some((m) => m.id === 'inspector')) return modules;
  const idx = modules.findIndex((m) => m.id === 'playground');
  if (idx < 0) return [...modules, ADK_INSPECTOR_MODULE];
  return [...modules.slice(0, idx), ADK_INSPECTOR_MODULE, ...modules.slice(idx)];
};
