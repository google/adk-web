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

// User-facing copy for the select pattern (`src/sdk/patterns/select/`) and its gallery demo. The select announces
// through the listbox's messages (`sdkLists.ts`). SDK code imports this file directly, never the src/copy.ts barrel.
// Keep every export name unique across copy/*.ts.

/** A trigger's accessible name: the label, then the value in words ("Time range: Last 7 days"). */
export const sdkSelectName = (label: string, value: string) => (value ? `${label}: ${value}` : label);

/** A multiple select's value in words when several are picked. */
export const sdkSelectCount = (count: number) => `${count} selected`;

// Gallery demo
export const SDK_DEMO_SELECT_TITLE = 'Selects: value pickers';
export const SDK_DEMO_SELECT_ENV_LABEL = 'Environment';
export const SDK_DEMO_SELECT_RANGE_LABEL = 'Time range';
export const SDK_DEMO_SELECT_REGION_LABEL = 'Regions';
export const SDK_DEMO_SELECT_REGION_PLACEHOLDER = 'Pick regions';
export const SDK_DEMO_SELECT_ENVS = [
  { value: 'production', label: 'Production', supporting: 'Cloud Run, us-central1', icon: 'cloud' },
  { value: 'staging', label: 'Staging', supporting: 'GKE, europe-west4', icon: 'deployed_code' },
  { value: 'development', label: 'Development', supporting: 'Local', icon: 'laptop' },
  { value: 'sandbox', label: 'Sandbox', supporting: 'Not deployed', icon: 'cloud_off', disabled: true },
] as const;
export const SDK_DEMO_SELECT_RANGES = [
  { value: '1h', label: 'Last hour' },
  { value: '1d', label: 'Last 24 hours' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
] as const;
export const SDK_DEMO_SELECT_REGIONS = [
  { value: 'us', label: 'United States' },
  { value: 'eu', label: 'Europe' },
  { value: 'asia', label: 'Asia Pacific' },
] as const;
export const sdkDemoSelectSaid = (label: string, value: string) => `${label} is now ${value}.`;
