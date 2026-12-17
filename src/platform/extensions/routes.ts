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
 * Extension tab routes, built from manifests: `/ext/<extension>/<tab>`. Nothing here names an extension.
 */
import { ROUTES } from '../../routes.ts';

/** The route of an extension's tab. */
export const extensionTabRoute = (extension: string, tab: string): string =>
  `${ROUTES.DEV_TOOLS_ADK_EXT}/${encodeURIComponent(extension)}/${encodeURIComponent(tab)}`;

/** What a route names: an extension's tab, or only a tab id. */
export type ExtensionTabRef = { extension: string; tab: string } | { extension?: undefined; tab: string };

interface TabOwner {
  id: string;
  installed: boolean;
  enabled: boolean;
  tabs: readonly { id: string }[];
}

/**
 * The extension a tab ref resolves to: by name, or, with only a tab id, the first extension declaring it,
 * preferring an enabled one, then an installed one, then any (a catalog extension still renders its page).
 */
export function extensionForTab<T extends TabOwner>(specs: readonly T[], ref: ExtensionTabRef): T | undefined {
  const declares = (e: T) => e.tabs.some((t) => t.id === ref.tab);
  if (ref.extension !== undefined) return specs.find((e) => e.id === ref.extension && declares(e));
  const candidates = specs.filter(declares);
  return candidates.find((e) => e.installed && e.enabled) ?? candidates.find((e) => e.installed) ?? candidates[0];
}
