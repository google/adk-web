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
 * layer-boundaries
 *
 * Enforces the one-way layer architecture and cross-feature import
 * boundaries under `ui/src/`:
 *
 *   1. One-way layer imports (zero exceptions):
 *      - `src/ui/**`         -> never `hub`, `platform`, `features`, `archetypes`, `app`
 *      - `src/hub/**`        -> never `ui`, `platform`, `features`, `archetypes`, `app`
 *      - `src/platform/**`   -> never `features`, `app`; from `archetypes` only `src/archetypes/contract.ts`
 *      - `src/archetypes/**` -> never `app` (kit rules stay in `acc/archetype-boundaries`)
 *      - `src/features/**`   -> never `app`
 *
 *   2. The SDK layer (`src/sdk/`, see src/sdk/README.md "Tiers"):
 *      - Lower tiers `core`, `react`, `sound`, `testing` sit below the kit: they import no other layer, and outside
 *        `src/sdk/` only `src/copy/sdk*.ts`. Inside the SDK: `core` imports `core`; `sound` imports `core`;
 *        `react` imports `core` and `sound`; `testing` imports `core`.
 *      - Upper tiers `patterns` and the facade `src/sdk/index.ts` sit above the kit and below `platform`: they may
 *        import `src/ui/`, never `hub`, `platform`, `features`, `archetypes` or `app`, and never `testing`.
 *        `gallery` (dev only) may import any SDK tier.
 *      - `src/ui/` imports only the lower tiers; `src/hub/` imports no SDK tier; other layers never import the
 *        dev-only `gallery` or `testing` from production code.
 *
 *   3. Cross-feature boundary with a shrinking ratchet:
 *      - A file in `src/features/<A>/**` importing `src/features/<B>/**` (`A !== B`)
 *        may only import `src/features/<B>/index.ts` (or `index.tsx`), unless the exact
 *        `"<importer> -> <target>"` edge is listed in `ratchet`
 *        (`ui/eslint-rules/cross-feature-ratchet.json`).
 *
 * Tests (`__tests__/`, `*.test.*`, `*.spec.*`) are exempt.
 */

const path = require('path');

const LAYERS = new Set(['ui', 'hub', 'platform', 'archetypes', '_internal', 'features', 'app', 'sdk']);

const FORBIDDEN_LAYERS = {
  ui: new Set(['hub', 'platform', 'archetypes', '_internal', 'features', 'app']),
  hub: new Set(['ui', 'platform', 'archetypes', '_internal', 'features', 'app', 'sdk']),
  sdk: new Set(['hub', 'platform', 'archetypes', '_internal', 'features', 'app']),
  platform: new Set(['features', 'app', '_internal']),
  archetypes: new Set(['app', '_internal']),
  _internal: new Set(['app']),
  features: new Set(['app', '_internal']),
  app: new Set(['_internal']),
};

const stripExt = (p) => p.replace(/\.(tsx?|jsx?|mjs|cjs)$/, '');

// SDK tiers. Lower tiers sit below the kit; upper tiers above it.
const SDK_LOWER = new Set(['core', 'react', 'sound', 'testing']);
const SDK_ALLOWED = {
  core: new Set(['core']),
  sound: new Set(['core', 'sound']),
  react: new Set(['core', 'sound', 'react']),
  testing: new Set(['core', 'testing']),
  patterns: new Set(['core', 'sound', 'react', 'patterns']),
  facade: new Set(['core', 'sound', 'react', 'patterns']),
  gallery: new Set(['core', 'sound', 'react', 'testing', 'patterns', 'facade', 'gallery', 'docs']),
  docs: new Set(['core', 'sound', 'react', 'testing', 'patterns', 'facade']),
};
const SDK_DEV_ONLY = new Set(['gallery', 'testing']);

const sdkTierOf = (relPath) => {
  if (!relPath.startsWith('src/sdk/')) return null;
  const rest = relPath.slice('src/sdk/'.length);
  if (stripExt(rest) === 'index') return 'facade';
  const seg = rest.split('/')[0];
  return Object.prototype.hasOwnProperty.call(SDK_ALLOWED, seg) ? seg : 'facade';
};

// The only files outside src/sdk/ a lower SDK tier may import: the SDK copy lane files.
const isSdkCopy = (target) => /^src\/copy\/sdk[A-Za-z0-9]*(\.ts)?$/.test(target);

const isTestFile = (relPath) =>
  /(^|\/)__tests__\//.test(relPath) || /\.(test|spec)\.[jt]sx?$/.test(relPath);

const layerOf = (relPath) => {
  if (!relPath.startsWith('src/')) return null;
  const seg = relPath.slice(4).split('/')[0];
  return LAYERS.has(seg) ? seg : null;
};

const resolveSpec = (file, spec) => {
  const cleanSpec = spec.split('?')[0];
  let raw;
  if (cleanSpec.startsWith('.')) {
    raw = path.posix.normalize(path.posix.join(path.posix.dirname(file), cleanSpec));
  } else if (cleanSpec.startsWith('@/')) {
    raw = path.posix.normalize(cleanSpec.slice(2));
  } else {
    return null;
  }
  return raw.replace(/\/+$/, '');
};

const isFeatureBarrel = (rest) =>
  rest === '' || rest === 'index' || rest === 'index.ts' || rest === 'index.tsx';

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Enforce one-way layer imports and cross-feature barrel boundaries.',
    },
    schema: [
      {
        type: 'object',
        properties: {
          repoRoot: { type: 'string' },
          ratchet: { type: 'array', items: { type: 'string' } },
        },
        required: ['repoRoot'],
        additionalProperties: false,
      },
    ],
    messages: {
      forbiddenLayer:
        "Layer 'src/{{fromLayer}}/' must not import '{{target}}' from 'src/{{toLayer}}/' (one-way layer boundaries).",
      forbiddenInternal:
        "Shared code '{{file}}' outside 'src/_internal/' must not import internal module '{{target}}' (ui/src/_internal/README.md).",
      platformArchetype:
        "Layer 'src/platform/' may only import 'src/archetypes/contract.ts' from 'src/archetypes/', not '{{target}}'.",
      sdkTier:
        "SDK tier 'src/sdk/{{fromTier}}' must not import '{{target}}' (tier '{{toTier}}'). It may import: {{allowed}} (src/sdk/README.md, Tiers).",
      sdkOutside:
        "SDK tier 'src/sdk/{{fromTier}}' sits below the kit: outside src/sdk/ it may import only src/copy/sdk*.ts, not '{{target}}' (src/sdk/README.md, Tiers).",
      uiSdkUpper:
        "Layer 'src/ui/' may import only the SDK's lower tiers (core, react, sound, testing), not '{{target}}' (src/sdk/README.md, Tiers).",
      sdkDevOnly:
        "'{{target}}' is the SDK's dev-only '{{toTier}}' tier; production code in 'src/{{fromLayer}}/' must not import it (src/sdk/README.md, Tiers).",
      crossFeatureDeep:
        "Feature '{{fromFeature}}' must not deep-import '{{target}}' from feature '{{toFeature}}'. Import from 'src/features/{{toFeature}}/index.ts' instead.",
    },
  },

  create(context) {
    const opts = context.options[0] || {};
    const repoRoot = opts.repoRoot;
    const ratchet = new Set(opts.ratchet || []);
    const filename = context.filename || context.getFilename();
    const file = path.relative(repoRoot, filename).split(path.sep).join('/');

    if (file.startsWith('..') || !file.startsWith('src/') || !/\.tsx?$/.test(file)) return {};
    if (isTestFile(file)) return {};

    const fromLayer = layerOf(file);
    const inInternal = file.startsWith('src/_internal/');

    const forbidden = fromLayer ? FORBIDDEN_LAYERS[fromLayer] : new Set();
    const fromFeature = fromLayer === 'features' ? file.split('/')[2] : null;
    const fromTier = fromLayer === 'sdk' ? sdkTierOf(file) : null;

    function checkSdk(node, target, toLayer) {
      if (fromTier) {
        if (toLayer === 'sdk') {
          const toTier = sdkTierOf(target);
          if (!SDK_ALLOWED[fromTier].has(toTier)) {
            context.report({
              node,
              messageId: 'sdkTier',
              data: { fromTier, toTier, target, allowed: [...SDK_ALLOWED[fromTier]].join(', ') },
            });
          }
          return true;
        }
        if (SDK_LOWER.has(fromTier) && !isSdkCopy(target)) {
          context.report({ node, messageId: 'sdkOutside', data: { fromTier, target } });
          return true;
        }
        return false;
      }
      if (toLayer !== 'sdk') return false;
      const toTier = sdkTierOf(target);
      if (fromLayer === 'ui' && !SDK_LOWER.has(toTier)) {
        context.report({ node, messageId: 'uiSdkUpper', data: { target } });
        return true;
      }
      if (SDK_DEV_ONLY.has(toTier) && fromLayer !== 'ui') {
        context.report({ node, messageId: 'sdkDevOnly', data: { target, toTier, fromLayer } });
        return true;
      }
      return false;
    }

    function check(node, spec) {
      if (typeof spec !== 'string') return;
      const target = resolveSpec(file, spec);
      if (!target) return;
      if (!inInternal && (target === 'src/_internal' || target.startsWith('src/_internal/'))) {
        context.report({
          node,
          messageId: 'forbiddenInternal',
          data: { file, target },
        });
        return;
      }
      if (!fromLayer) return;
      const toLayer = layerOf(target);
      if (fromTier && !forbidden.has(toLayer) && checkSdk(node, target, toLayer)) return;
      if (!toLayer) return;
      if (!fromTier && checkSdk(node, target, toLayer)) return;

      if (forbidden.has(toLayer)) {
        context.report({
          node,
          messageId: 'forbiddenLayer',
          data: { fromLayer, toLayer, target },
        });
        return;
      }

      if (fromLayer === 'platform' && toLayer === 'archetypes') {
        if (stripExt(target) !== 'src/archetypes/contract') {
          context.report({
            node,
            messageId: 'platformArchetype',
            data: { target },
          });
        }
        return;
      }

      if (fromLayer === 'features' && toLayer === 'features' && fromFeature) {
        const toParts = target.split('/');
        const toFeature = toParts[2];
        if (!toFeature || toFeature === fromFeature) return;
        const rest = toParts.slice(3).join('/');
        if (isFeatureBarrel(rest)) return;
        const edge = `${file} -> ${target}`;
        if (!ratchet.has(edge)) {
          context.report({
            node,
            messageId: 'crossFeatureDeep',
            data: { fromFeature, toFeature, target },
          });
        }
      }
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
