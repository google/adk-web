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
 * Test helper: the nav entries extensions add, built from manifest specs so tests can feed `navModelFor`. One entry
 * per manifest tab of each extension in effect for the agent (installed for it and enabled, `spec.ts` `installFor`), in the lifecycle group the
 * tab names. Each tab entry carries its extension's name (`source`), so the nav can say what added it.
 */
import { ADK_MODULES, type Module } from '../../../platform/navigation/modules.ts';
import { NATIVE_ADK_EXTENSION, resolveExtensionTabs } from '../../../platform/extensions/replacesGuard.ts';
import { inEffectFor, installFor, type ExtensionSpec, type ExtensionTabSpec } from '../../../platform/extensions/spec.ts';
import { defaultExtensionSpecs, useExtensions } from '../../../platform/extensions/index.ts';

/**
 * The ADK navigation modules extensions contribute: one entry per manifest tab (`acc.tabs.<id>`: title, group, icon) of each extension in effect
 * for `app` (with no agent, of each installed one), in store order, routed at `/ext/<extension>/<tab>`
 * and placed in the group the tab names (Build, Evaluate, Ship or Operate).
 * Every extension mounts its own entries, so any number of partner or enterprise tabs show at once. An entry's id is
 * its tab id, or `<extension>/<tab>` when another entry already uses that id. Archetype modules' own pages (Policy) reach the nav
 * through the registry instead (`ia/accNavModel.ts` → `accModulePagesFor`).
 */
export function extensionModulesFor(
  specs: readonly ExtensionSpec[] = defaultExtensionSpecs(),
  app?: string,
  servingExtensions?: readonly string[],
): Module[] {
  const modules: Module[] = [];
  const activeSpecs = specs.filter((spec) => spec.tabs.length > 0 && inEffectFor(spec, app));
  const hasReplaces = activeSpecs.some((spec) => spec.tabs.some((t) => Boolean(t.replaces)));

  let orderedTabs: { spec: ExtensionSpec; tab: ExtensionTabSpec }[];
  if (hasReplaces) {
    const entries = activeSpecs.flatMap((spec) => {
      const scope = installFor(spec, app)?.scope ?? spec.scope ?? 'user';
      return spec.tabs.map((tab) => ({
        extension: spec.id,
        scope,
        id: tab.id,
        title: tab.title,
        group: tab.group,
        ...(tab.replaces ? { replaces: tab.replaces } : {}),
      }));
    });
    const resolved = resolveExtensionTabs(entries, { servingExtensions: servingExtensions ?? [NATIVE_ADK_EXTENSION] });
    const keptKeys = new Set(resolved.added.map((e) => `${e.extension}\u0000${e.id}`));
    orderedTabs = activeSpecs.flatMap((spec) =>
      spec.tabs.filter((tab) => keptKeys.has(`${spec.id}\u0000${tab.id}`)).map((tab) => ({ spec, tab })),
    );
  } else {
    orderedTabs = activeSpecs.flatMap((spec) => spec.tabs.map((tab) => ({ spec, tab })));
  }

  const taken = new Set<string>(ADK_MODULES.map((m) => m.id));
  for (const { spec, tab } of orderedTabs) {
    const id = taken.has(tab.id) ? `${spec.id}/${tab.id}` : tab.id;
    taken.add(id);
    modules.push({
      id,
      group: tab.group,
      label: tab.title,
      source: spec.displayName,
      description: tab.description,
      icon: tab.icon,
      route: tab.route,
      ...(tab.link ? { externalLink: true } : {}),
    });
  }
  return modules;
}

export function useActiveExtensionModules(app?: string, servingExtensions?: readonly string[]): Module[] {
  const extensions = useExtensions();
  return extensionModulesFor(extensions, app, servingExtensions);
}
