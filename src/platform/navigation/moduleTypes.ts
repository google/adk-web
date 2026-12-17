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

export type ModuleId =
  | 'home'
  // Settings: a top-level page with no nav entry (the gear opens it).
  | 'settings'
  | 'overview'
  | 'inspector'
  | 'playground'
  | 'eval-runs'
  | 'datasets'
  | 'deployments'
  | 'traces'
  | 'monitoring'
  // An extension's tab (`adk/extensions/routes.ts`); the nav names the entry after the tab.
  | 'extension-tab'
  // An extension's Builder or Manager entry (`adk/extensions/entries/`): a top-level page.
  | 'extension-entry'
  // An archetype module's own page (`operate.pages`, `ia/accNavModel.ts`), named by its path, or an extension tab's
  // nav entry (its tab id; `extensionModulesFor`).
  | (string & {});

/**
 * `global`: the top level (Home). `overview`: the agent level's first row, above its lifecycle groups, since
 * it summarizes all of them. The rest are the agent level's lifecycle groups.
 */
export type ModuleGroup = 'global' | 'overview' | 'build' | 'evaluate' | 'ship' | 'operate' | 'extensions' | 'quality';

export interface Module {
  id: ModuleId;
  group: ModuleGroup;
  label: string;
  /** The icons-only tooltip's second line: what the page is for, or that it is coming. */
  description: string;
  /** A Material Symbols Rounded ligature. */
  icon: string;
  /** Unset: not built yet. */
  route?: string;
  /** Optional query parameters when opening this module (e.g. `?extension=` or `?page=`). */
  query?: Record<string, string>;
  /** Runs or inspects the local agent folder, so cloud-only agents gate it off. */
  localOnly?: boolean;
  /** Link tab (`link:` in `agents-cli-extension.yaml`): opens an external console in a new browser tab. */
  externalLink?: boolean;
  /** The row opens the extension's Playground in a new browser tab instead of routing (`playgroundLink.ts`). */
  opensOutside?: boolean;
  /** Held in place, off, while ACC learns whether the agent has the page (an extension's Playground), so the nav doesn't move. */
  pending?: boolean;
  /** The extension that added this page (its display name); unset for ACC's own pages. */
  source?: string;
  /**
   * The extension that added this page, by its canonical id (`canonicalExtensionId`, the drawer's key): the agent
   * panel's Extensions group orders rows by it, in the drawer's order.
   */
  extension?: string;
  /** An extension's tab: the core page in its group it follows (its placement's `after`); unset: after them all. */
  after?: string;
}
