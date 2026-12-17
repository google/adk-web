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

'use strict';

/**
 * archetype-boundaries
 *
 * Keeps archetype modules (`adk/archetypes/<id>/`) behind their contract (adk/archetypes/README.md,
 * "Boundaries"):
 *
 *   1. A module imports only its own folder, the module kit (the `kit` option: the contract, types,
 *      formatting, data hooks, shared UI, the trace contract and ATIF model, copy, UI kit
 *      components) and packages. Never another module, the registry, another surface's pages or
 *      views, or `adk/extensions/**`.
 *   2. Core (everything outside `adk/archetypes/`) imports only `archetypes/registry.ts` and
 *      `archetypes/contract.ts`, never a module's files.
 *   3. A kit file never imports `archetypes/registry.ts`: the registry loads every module, and every
 *      module loads the kit, so that would be an import cycle.
 *
 * Tests (`__tests__/`, `*.test.*`) are exempt: they may render anything.
 *
 * Paths in the options are repo-relative, `/`-separated. A kit entry ending in `/` is a folder;
 * any other entry is one file (its extension is optional). `kitExcept` lists folders inside a kit
 * folder that are not in the kit (UI kit `views/`: other surfaces).
 */

const path = require('path');

const stripExt = (p) => p.replace(/\.(tsx?|jsx?|mjs|cjs)$/, '');

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Archetype modules import only their own folder and the module kit; core reaches modules only through the registry.',
    },
    schema: [
      {
        type: 'object',
        properties: {
          repoRoot: { type: 'string' },
          archetypes: { type: 'string' },
          internalArchetypes: { type: 'string' },
          internalNonModules: { type: 'array', items: { type: 'string' } },
          kit: { type: 'array', items: { type: 'string' } },
          kitExcept: { type: 'array', items: { type: 'string' } },
        },
        required: ['repoRoot', 'archetypes', 'kit'],
        additionalProperties: false,
      },
    ],
    messages: {
      otherModule:
        "Archetype module '{{module}}' imports '{{target}}', inside archetypes/ or _internal/ but not its own folder or the contract. A module never imports another module or the registry (adk/archetypes/README.md, Boundaries).",
      outsideKit:
        "Archetype module '{{module}}' imports '{{target}}', which is not in the module kit. Use the kit, or move what you need into a shared kit location (adk/archetypes/README.md, The module kit).",
      coreReach:
        "Core imports '{{target}}' from inside an archetype module. Core reaches modules only through archetypes/registry.ts and archetypes/contract.ts.",
      kitRegistry:
        "'{{file}}' is in the module kit, so it must not import archetypes/registry.ts: the registry loads every module, which loads the kit (an import cycle).",
    },
  },

  create(context) {
    const opts = context.options[0] || {};
    const repoRoot = opts.repoRoot;
    const arch = opts.archetypes.replace(/\/?$/, '/');
    const internalArch = opts.internalArchetypes ? opts.internalArchetypes.replace(/\/?$/, '/') : null;
    const kit = opts.kit || [];
    const kitExcept = (opts.kitExcept || []).map((p) => p.replace(/\/?$/, '/'));
    const filename = context.filename || context.getFilename();
    const file = path.relative(repoRoot, filename).split(path.sep).join('/');
    if (file.startsWith('..')) return {};
    if (/(^|\/)__tests__\//.test(file) || /\.(test|spec)\.[jt]sx?$/.test(file)) return {};

    // A file entry matches exactly; a folder entry matches below it unless a `kitExcept` folder inside that entry
    // holds the target (UI kit `views/`), and a longer folder entry still wins (`views/command-center/shared/`).
    const inKit = (target) => {
      const bare = stripExt(target);
      if (kit.some((entry) => !entry.endsWith('/') && stripExt(entry) === bare)) return true;
      const folder = kit.filter((entry) => entry.endsWith('/') && target.startsWith(entry)).sort((a, b) => b.length - a.length)[0];
      if (!folder) return false;
      return !kitExcept.some((dir) => dir.length > folder.length && dir.startsWith(folder) && target.startsWith(dir));
    };
    const rest = file.startsWith(arch) ? file.slice(arch.length).split('/') : null;
    const internalRest = internalArch && file.startsWith(internalArch) ? file.slice(internalArch.length).split('/') : null;
    const internalNonModules = new Set(opts.internalNonModules || []);
    // The module this file belongs to; null for core, non-archetype _internal/* subsystems, and root files.
    let moduleRoot = null;
    let moduleId = null;
    if (rest && rest.length > 1 && rest[0] !== '__tests__') {
      moduleRoot = arch;
      moduleId = rest[0];
    } else if (internalRest && internalRest.length > 1 && internalRest[0] !== '__tests__' && !internalNonModules.has(internalRest[0])) {
      moduleRoot = internalArch;
      moduleId = internalRest[0];
    }
    const isCore = !rest && !internalRest;
    const fileInKit = isCore && inKit(file);
    const registry = `${arch}registry`;
    const contract = `${arch}contract`;

    const resolve = (spec) => {
      if (spec.startsWith('.')) return path.posix.normalize(path.posix.join(path.posix.dirname(file), spec));
      if (spec.startsWith('@/')) return spec.slice(2);
      return null; // a package
    };

    function check(node, spec) {
      if (typeof spec !== 'string') return;
      const target = resolve(spec);
      if (!target) return;
      const bare = stripExt(target);
      const inAnyArchRoot = target.startsWith(arch) || (internalArch && target.startsWith(internalArch));
      if (moduleId && moduleRoot) {
        if (target.startsWith(`${moduleRoot}${moduleId}/`) || inKit(target)) return;
        context.report({ node, messageId: inAnyArchRoot ? 'otherModule' : 'outsideKit', data: { module: moduleId, target } });
        return;
      }
      if (!isCore) return;
      if (inAnyArchRoot && bare !== registry && bare !== contract) {
        context.report({ node, messageId: 'coreReach', data: { target } });
        return;
      }
      if (fileInKit && bare === registry) context.report({ node, messageId: 'kitRegistry', data: { file } });
    }

    const fromSource = (node) => {
      if (node.source && node.source.type === 'Literal') check(node.source, node.source.value);
    };
    return {
      ImportDeclaration: fromSource,
      ExportNamedDeclaration: fromSource,
      ExportAllDeclaration: fromSource,
      ImportExpression(node) {
        if (node.source && node.source.type === 'Literal') check(node.source, node.source.value);
      },
    };
  },
};
