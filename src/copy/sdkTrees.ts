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

// User-facing copy for the SDK trees family (`src/sdk/core/trees/`, lane B07): its gallery demo and the lazy-branch
// load announcements. SDK code imports this file directly, never the src/copy.ts barrel.

// ── Tree Demo ────────────────────────────────────────────────────────────────────────────────────────────
export const SDK_DEMO_TREE_TITLE = 'Tree view: keys, lazy branches and tri-state checks';
export const SDK_DEMO_TREE_LABEL = 'Sample agent run';
export const sdkDemoTreeChecked = (count: number) => (count === 1 ? '1 value checked' : `${count} values checked`);

// ── Lazy branch announcements ────────────────────────────────────────────────────────────────────────────
export const treeLoadingMessage = (label: string) => `Loading ${label}`;
export const treeLoadedMessage = (label: string, count: number) =>
  count === 1 ? `${label}: 1 item loaded` : `${label}: ${count} items loaded`;
