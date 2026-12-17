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

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tsParser from '@typescript-eslint/parser';
import { Linter, type Rule } from 'eslint';
import { describe, expect, it, vi } from 'vitest';

vi.setConfig({ testTimeout: 60_000 });

const require = createRequire(import.meta.url);
const layerBoundariesRule = require('../../eslint-rules/layer-boundaries.cjs') as Rule.RuleModule;
const ratchetEntries = require('../../eslint-rules/cross-feature-ratchet.json') as string[];

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_ROOT = path.resolve(__dirname, '../..');
const FEATURES_DIR = path.join(UI_ROOT, 'src/features');

const linter = new Linter({ configType: 'flat' });

function lintSnippet(
  code: string,
  relFile: string,
  ratchet: readonly string[] = [],
): Linter.LintMessage[] {
  return linter.verify(
    code,
    [
      {
        files: ['**/*.{ts,tsx}'],
        languageOptions: {
          parser: tsParser,
          parserOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            ecmaFeatures: { jsx: true },
          },
        },
        plugins: {
          acc: {
            rules: {
              'layer-boundaries': layerBoundariesRule,
            },
          },
        },
        rules: {
          'acc/layer-boundaries': [
            'error',
            {
              repoRoot: UI_ROOT,
              ratchet: [...ratchet],
            },
          ],
        },
      },
    ],
    { filename: path.join(UI_ROOT, relFile) },
  );
}

describe('acc/layer-boundaries', () => {
  describe('one-way layer boundaries (zero exceptions)', () => {
    const forbiddenCases: ReadonlyArray<{
      label: string;
      file: string;
      spec: string;
      expectedRuleMessage: string;
    }> = [
      // ui -> hub, platform, features, archetypes, app
      { label: 'ui -> hub', file: 'src/ui/Button.tsx', spec: '../hub/client.ts', expectedRuleMessage: "Layer 'src/ui/'" },
      { label: 'ui -> platform', file: 'src/ui/Button.tsx', spec: '../platform/core/runtimeScope.ts', expectedRuleMessage: "Layer 'src/ui/'" },
      { label: 'ui -> features', file: 'src/ui/Button.tsx', spec: '../features/home/index.ts', expectedRuleMessage: "Layer 'src/ui/'" },
      { label: 'ui -> archetypes', file: 'src/ui/Button.tsx', spec: '../archetypes/contract.ts', expectedRuleMessage: "Layer 'src/ui/'" },
      { label: 'ui -> app', file: 'src/ui/Button.tsx', spec: '../app/AppShell.tsx', expectedRuleMessage: "Layer 'src/ui/'" },

      // hub -> ui, platform, features, archetypes, app
      { label: 'hub -> ui', file: 'src/hub/client.ts', spec: '../ui/Button.tsx', expectedRuleMessage: "Layer 'src/hub/'" },
      { label: 'hub -> platform', file: 'src/hub/client.ts', spec: '../platform/core/runtimeScope.ts', expectedRuleMessage: "Layer 'src/hub/'" },
      { label: 'hub -> features', file: 'src/hub/client.ts', spec: '../features/fleet/index.ts', expectedRuleMessage: "Layer 'src/hub/'" },
      { label: 'hub -> archetypes', file: 'src/hub/client.ts', spec: '../archetypes/contract.ts', expectedRuleMessage: "Layer 'src/hub/'" },
      { label: 'hub -> app', file: 'src/hub/client.ts', spec: '../app/AppShell.tsx', expectedRuleMessage: "Layer 'src/hub/'" },

      // platform -> features, app, and non-contract archetypes
      { label: 'platform -> features', file: 'src/platform/core/runtimeScope.ts', spec: '../../features/home/index.ts', expectedRuleMessage: "Layer 'src/platform/'" },
      { label: 'platform -> app', file: 'src/platform/core/runtimeScope.ts', spec: '../../app/AppShell.tsx', expectedRuleMessage: "Layer 'src/platform/'" },
      {
        label: 'platform -> archetypes/registry.ts',
        file: 'src/platform/core/runtimeScope.ts',
        spec: '../../archetypes/registry.ts',
        expectedRuleMessage: "may only import 'src/archetypes/contract.ts'",
      },
      {
        label: 'platform -> archetypes module',
        file: 'src/platform/core/runtimeScope.ts',
        spec: '../../archetypes/llm-agent/index.ts',
        expectedRuleMessage: "may only import 'src/archetypes/contract.ts'",
      },

      // archetypes -> app
      { label: 'archetypes -> app', file: 'src/archetypes/registry.ts', spec: '../app/AppShell.tsx', expectedRuleMessage: "Layer 'src/archetypes/'" },

      // features -> app
      { label: 'features -> app', file: 'src/features/home/HomePage.tsx', spec: '../../app/AppShell.tsx', expectedRuleMessage: "Layer 'src/features/'" },

      // shared code outside _internal -> _internal
      { label: 'features -> _internal', file: 'src/features/playground/PlaygroundView.tsx', spec: '../../_internal/sample/index.ts', expectedRuleMessage: "outside 'src/_internal/'" },
      { label: 'app -> _internal', file: 'src/app/AppShell.tsx', spec: '../_internal/index.ts', expectedRuleMessage: "outside 'src/_internal/'" },
      { label: 'archetypes -> _internal', file: 'src/archetypes/registry.ts', spec: '../_internal/index.ts', expectedRuleMessage: "outside 'src/_internal/'" },
      { label: 'platform -> _internal', file: 'src/platform/core/runtimeScope.ts', spec: '../../_internal/sample/sampleApi.ts', expectedRuleMessage: "outside 'src/_internal/'" },
      { label: 'root src -> _internal', file: 'src/main.tsx', spec: './_internal/index.ts', expectedRuleMessage: "outside 'src/_internal/'" },

      // _internal -> app
      { label: '_internal -> app', file: 'src/_internal/sample/index.ts', spec: '../../app/AppShell.tsx', expectedRuleMessage: "Layer 'src/_internal/'" },
    ];

    for (const tc of forbiddenCases) {
      it(`rejects ${tc.label}`, () => {
        const messages = lintSnippet(`import x from '${tc.spec}';\nvoid x;\n`, tc.file);
        expect(messages).toHaveLength(1);
        expect(messages[0].ruleId).toBe('acc/layer-boundaries');
        expect(messages[0].message).toContain(tc.expectedRuleMessage);
      });
    }

    it('rejects forbidden imports via re-exports, dynamic import, and @/ alias', () => {
      const code = [
        "export { a } from '@/src/features/home/index.ts';",
        "export * from '../app/AppShell.tsx';",
        "export const load = () => import('../hub/client.ts');",
      ].join('\n');
      const messages = lintSnippet(code, 'src/ui/Card.tsx');
      expect(messages).toHaveLength(3);
      expect(messages.every((m) => m.ruleId === 'acc/layer-boundaries')).toBe(true);
    });
  });

  describe('allowed downward and same-layer imports', () => {
    const allowedCases: ReadonlyArray<{ label: string; file: string; spec: string }> = [
      { label: 'ui -> ui', file: 'src/ui/Card.tsx', spec: './Button.tsx' },
      { label: 'ui -> copy', file: 'src/ui/Card.tsx', spec: '../copy.ts' },
      { label: 'ui -> external package', file: 'src/ui/Card.tsx', spec: 'react' },
      { label: 'hub -> hub', file: 'src/hub/http/client.ts', spec: '../types.ts' },
      { label: 'platform -> hub', file: 'src/platform/core/runtimeScope.ts', spec: '../../hub/client.ts' },
      { label: 'platform -> ui', file: 'src/platform/shared/Frame.tsx', spec: '../../ui/Button.tsx' },
      { label: 'platform -> archetypes/contract.ts', file: 'src/platform/core/runtimeScope.ts', spec: '../../archetypes/contract.ts' },
      { label: 'archetypes -> platform', file: 'src/archetypes/llm-agent/index.ts', spec: '../../platform/core/adkTypes.ts' },
      { label: 'features -> same feature', file: 'src/features/home/HomePage.tsx', spec: './homeModel.ts' },
      { label: 'features -> platform', file: 'src/features/home/HomePage.tsx', spec: '../../platform/core/runtimeScope.ts' },
      { label: 'features -> ui', file: 'src/features/home/HomePage.tsx', spec: '../../ui/Button.tsx' },
      { label: 'features -> hub', file: 'src/features/home/HomePage.tsx', spec: '../../hub/client.ts' },
      { label: 'features -> archetypes/registry.ts', file: 'src/features/home/HomePage.tsx', spec: '../../archetypes/registry.ts' },
      { label: 'app -> features', file: 'src/app/AppShell.tsx', spec: '../features/home/HomePage.tsx' },
      { label: 'app -> archetypes', file: 'src/app/AppShell.tsx', spec: '../archetypes/registry.ts' },
      { label: 'app -> platform', file: 'src/app/AppShell.tsx', spec: '../platform/core/runtimeScope.ts' },
      { label: 'app -> hub', file: 'src/app/AppShell.tsx', spec: '../hub/client.ts' },
      { label: 'app -> ui', file: 'src/app/AppShell.tsx', spec: '../ui/Button.tsx' },
      { label: '_internal -> _internal', file: 'src/_internal/index.ts', spec: './sample/index.ts' },
      { label: '_internal -> archetypes/contract.ts', file: 'src/_internal/sample/index.ts', spec: '../../archetypes/contract.ts' },
      { label: '_internal -> platform', file: 'src/_internal/sample/index.ts', spec: '../../platform/core/adkTypes.ts' },
    ];

    for (const tc of allowedCases) {
      it(`allows ${tc.label}`, () => {
        const messages = lintSnippet(`import x from '${tc.spec}';\nvoid x;\n`, tc.file);
        expect(messages).toEqual([]);
      });
    }
  });

  describe('SDK tiers (src/sdk/README.md, Tiers)', () => {
    const rejected: ReadonlyArray<{ label: string; file: string; spec: string; message: string }> = [
      { label: 'core -> react', file: 'src/sdk/core/focus/rovingFocus.ts', spec: '../../react/usePrimitive.ts', message: "tier 'react'" },
      { label: 'core -> testing', file: 'src/sdk/core/kernel/store.ts', spec: '../../testing/index.ts', message: "tier 'testing'" },
      { label: 'core -> kit', file: 'src/sdk/core/kernel/store.ts', spec: '../../../ui/menu/Menu.tsx', message: 'sits below the kit' },
      { label: 'core -> copy barrel', file: 'src/sdk/core/kernel/store.ts', spec: '../../../copy.ts', message: 'sits below the kit' },
      { label: 'react -> patterns', file: 'src/sdk/react/usePrimitive.ts', spec: '../patterns/index.ts', message: "tier 'patterns'" },
      { label: 'react -> kit', file: 'src/sdk/react/usePrimitive.ts', spec: '../../ui/shared/motion.ts', message: 'sits below the kit' },
      { label: 'testing -> react', file: 'src/sdk/testing/engine.ts', spec: '../react/index.ts', message: "tier 'react'" },
      { label: 'sound -> kit', file: 'src/sdk/sound/gestureFeedback.ts', spec: '../../ui/shared/gestureSound.ts', message: 'sits below the kit' },
      { label: 'patterns -> testing', file: 'src/sdk/patterns/table/Table.tsx', spec: '../../testing/index.ts', message: "tier 'testing'" },
      { label: 'patterns -> platform', file: 'src/sdk/patterns/table/Table.tsx', spec: '../../../platform/core/runtimeScope.ts', message: "Layer 'src/sdk/'" },
      { label: 'facade -> features', file: 'src/sdk/index.ts', spec: '../features/home/index.ts', message: "Layer 'src/sdk/'" },
      { label: 'ui -> patterns', file: 'src/ui/menu/Menu.tsx', spec: '../../sdk/patterns/index.ts', message: "only the SDK's lower tiers" },
      { label: 'ui -> facade', file: 'src/ui/menu/Menu.tsx', spec: '../../sdk/index.ts', message: "only the SDK's lower tiers" },
      { label: 'hub -> core', file: 'src/hub/client.ts', spec: '../sdk/core/index.ts', message: "Layer 'src/hub/'" },
      { label: 'platform -> gallery', file: 'src/platform/shared/Frame.tsx', spec: '../../sdk/gallery/registry.ts', message: 'dev-only' },
      { label: 'features -> testing', file: 'src/features/home/HomePage.tsx', spec: '../../sdk/testing/index.ts', message: 'dev-only' },
    ];
    for (const tc of rejected) {
      it(`rejects ${tc.label}`, () => {
        const messages = lintSnippet(`import x from '${tc.spec}';\nvoid x;\n`, tc.file);
        expect(messages).toHaveLength(1);
        expect(messages[0].ruleId).toBe('acc/layer-boundaries');
        expect(messages[0].message).toContain(tc.message);
      });
    }

    const allowed: ReadonlyArray<{ label: string; file: string; spec: string }> = [
      { label: 'core -> core', file: 'src/sdk/core/focus/rovingFocus.ts', spec: '../kernel/store.ts' },
      { label: 'core -> SDK copy lane file', file: 'src/sdk/core/kernel/messages.ts', spec: '../../../copy/sdk.ts' },
      { label: 'core -> package', file: 'src/sdk/core/kernel/store.ts', spec: 'react' },
      { label: 'react -> core', file: 'src/sdk/react/usePrimitive.ts', spec: '../core/kernel/primitive.ts' },
      { label: 'react -> sound', file: 'src/sdk/react/useReorder.ts', spec: '../sound/index.ts' },
      { label: 'testing -> core', file: 'src/sdk/testing/engine.ts', spec: '../core/kernel/dom.ts' },
      { label: 'patterns -> kit', file: 'src/sdk/patterns/table/Table.tsx', spec: '../../../ui/shared/calm/statusGroup.ts' },
      { label: 'patterns -> react', file: 'src/sdk/patterns/table/Table.tsx', spec: '../../react/index.ts' },
      { label: 'patterns -> copy barrel', file: 'src/sdk/patterns/table/Table.tsx', spec: '../../../copy.ts' },
      { label: 'facade -> patterns', file: 'src/sdk/index.ts', spec: './patterns/index.ts' },
      { label: 'gallery -> testing', file: 'src/sdk/gallery/SdkGalleryPage.tsx', spec: '../testing/index.ts' },
      { label: 'ui -> core', file: 'src/ui/menu/Menu.tsx', spec: '../../sdk/core/index.ts' },
      { label: 'ui -> react', file: 'src/ui/menu/Menu.tsx', spec: '../../sdk/react/index.ts' },
      { label: 'platform -> facade', file: 'src/platform/shared/Frame.tsx', spec: '../../sdk/index.ts' },
      { label: 'archetypes -> patterns', file: 'src/archetypes/llm-agent/index.ts', spec: '../../sdk/patterns/index.ts' },
    ];
    for (const tc of allowed) {
      it(`allows ${tc.label}`, () => {
        const messages = lintSnippet(`import x from '${tc.spec}';\nvoid x;\n`, tc.file);
        expect(messages).toEqual([]);
      });
    }
  });

  describe('cross-feature boundaries and ratchet', () => {
    it('rejects a new cross-feature deep import and points to features/<B>/index.ts', () => {
      const messages = lintSnippet(
        "import { foo } from '../fleet/internal/model.ts';\nvoid foo;\n",
        'src/features/home/HomePage.tsx',
      );
      expect(messages).toHaveLength(1);
      expect(messages[0].ruleId).toBe('acc/layer-boundaries');
      expect(messages[0].message).toContain('src/features/fleet/index.ts');
    });

    it('allows importing another feature through index.ts, index.tsx, or directory barrel', () => {
      const code = [
        "import { a } from '../fleet/index.ts';",
        "import { b } from '../traces/index.tsx';",
        "import { c } from '../evals/index';",
        "import { d } from '../monitoring';",
        "import { e } from '@/src/features/onboarding/index.ts';",
        'void a; void b; void c; void d; void e;',
      ].join('\n');
      const messages = lintSnippet(code, 'src/features/home/HomePage.tsx');
      expect(messages).toEqual([]);
    });

    it('allows a ratcheted cross-feature deep import', () => {
      const messages = lintSnippet(
        "import { foo } from '../fleet/internal/model.ts';\nvoid foo;\n",
        'src/features/home/HomePage.tsx',
        ['src/features/home/HomePage.tsx -> src/features/fleet/internal/model.ts'],
      );
      expect(messages).toEqual([]);
    });

    it('exempts test files under __tests__/, *.test.*, and *.spec.*', () => {
      const code = "import x from '../../app/AppShell.tsx';\nimport y from '../fleet/deep.ts';\nvoid x; void y;\n";
      expect(lintSnippet(code, 'src/features/home/__tests__/HomePage.test.tsx')).toEqual([]);
      expect(lintSnippet(code, 'src/features/home/HomePage.test.tsx')).toEqual([]);
      expect(lintSnippet(code, 'src/features/home/HomePage.spec.ts')).toEqual([]);
    });
  });

  describe('cross-feature-ratchet.json hygiene', () => {
    it('is sorted, deduplicated, and has zero stale entries', () => {
      const sortedUnique = [...new Set(ratchetEntries)].sort();
      expect(ratchetEntries).toEqual(sortedUnique);

      const liveEdges = collectLiveCrossFeatureDeepEdges();
      const stale = ratchetEntries.filter((edge) => !liveEdges.has(edge));
      expect(stale).toEqual([]);

      const ratchetSet = new Set(ratchetEntries);
      const missing = [...liveEdges].filter((edge) => !ratchetSet.has(edge)).sort();
      expect(missing).toEqual([]);
    });
  });

  describe('feature dependency graph (zero cycles)', () => {
    it('has zero strongly connected components of size > 1 across src/features/*', () => {
      const graph = collectFeatureDependencyGraph();
      const cycles = findMultiNodeSccs(graph);
      expect(cycles).toEqual([]);
    });
  });
});

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTsFiles(full));
    else if (/\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

function isTestPath(relPath: string): boolean {
  return /(^|\/)__tests__\//.test(relPath) || /\.(test|spec)\.[jt]sx?$/.test(relPath);
}

function resolveImportSpec(relFile: string, spec: string): string | null {
  const clean = spec.split('?')[0];
  let raw: string;
  if (clean.startsWith('.')) {
    raw = path.posix.normalize(path.posix.join(path.posix.dirname(relFile), clean));
  } else if (clean.startsWith('@/')) {
    raw = path.posix.normalize(clean.slice(2));
  } else {
    return null;
  }
  return raw.replace(/\/+$/, '');
}

function isAstNode(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && typeof (value as Record<string, unknown>).type === 'string';
}

function visitImportSpecs(node: unknown, onSpec: (spec: string) => void): void {
  if (!isAstNode(node)) return;
  const nodeType = node.type;
  if (
    nodeType === 'ImportDeclaration' ||
    nodeType === 'ExportNamedDeclaration' ||
    nodeType === 'ExportAllDeclaration' ||
    nodeType === 'ImportExpression'
  ) {
    const source = node.source;
    if (isAstNode(source) && source.type === 'Literal' && typeof source.value === 'string') {
      onSpec(source.value);
    }
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === 'parent') continue;
    if (Array.isArray(value)) {
      for (const item of value) visitImportSpecs(item, onSpec);
    } else if (isAstNode(value)) {
      visitImportSpecs(value, onSpec);
    }
  }
}

function collectLiveCrossFeatureDeepEdges(): Set<string> {
  const edges = new Set<string>();
  for (const absPath of walkTsFiles(FEATURES_DIR)) {
    const relFile = path.relative(UI_ROOT, absPath).split(path.sep).join('/');
    if (isTestPath(relFile)) continue;
    const fromFeature = relFile.split('/')[2];
    const code = fs.readFileSync(absPath, 'utf8');
    const ast = tsParser.parse(code, {
      filePath: absPath,
      ecmaVersion: 'latest',
      sourceType: 'module',
      ecmaFeatures: { jsx: absPath.endsWith('.tsx') },
    });
    visitImportSpecs(ast, (spec) => {
      const target = resolveImportSpec(relFile, spec);
      if (!target || !target.startsWith('src/features/')) return;
      const toParts = target.split('/');
      const toFeature = toParts[2];
      if (!toFeature || toFeature === fromFeature) return;
      const rest = toParts.slice(3).join('/');
      if (rest === '' || rest === 'index' || rest === 'index.ts' || rest === 'index.tsx') return;
      edges.add(`${relFile} -> ${target}`);
    });
  }
  return edges;
}

function collectFeatureDependencyGraph(): Map<string, Set<string>> {
  const graph = new Map<string, Set<string>>();
  for (const entry of fs.readdirSync(FEATURES_DIR, { withFileTypes: true })) {
    if (entry.isDirectory()) graph.set(entry.name, new Set());
  }
  for (const absPath of walkTsFiles(FEATURES_DIR)) {
    const relFile = path.relative(UI_ROOT, absPath).split(path.sep).join('/');
    if (isTestPath(relFile)) continue;
    const fromFeature = relFile.split('/')[2];
    const code = fs.readFileSync(absPath, 'utf8');
    const ast = tsParser.parse(code, {
      filePath: absPath,
      ecmaVersion: 'latest',
      sourceType: 'module',
      ecmaFeatures: { jsx: absPath.endsWith('.tsx') },
    });
    visitImportSpecs(ast, (spec) => {
      const target = resolveImportSpec(relFile, spec);
      if (!target || !target.startsWith('src/features/')) return;
      const toFeature = target.split('/')[2];
      if (!toFeature || toFeature === fromFeature) return;
      const deps = graph.get(fromFeature);
      if (deps) deps.add(toFeature);
    });
  }
  return graph;
}

function findMultiNodeSccs(graph: Map<string, Set<string>>): string[][] {
  let nextIndex = 0;
  const stack: string[] = [];
  const onStack = new Set<string>();
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const sccs: string[][] = [];

  const strongConnect = (v: string): void => {
    indices.set(v, nextIndex);
    lowlink.set(v, nextIndex);
    nextIndex += 1;
    stack.push(v);
    onStack.add(v);

    for (const w of graph.get(v) ?? []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const component: string[] = [];
      while (true) {
        const w = stack.pop()!;
        onStack.delete(w);
        component.push(w);
        if (w === v) break;
      }
      if (component.length > 1) {
        sccs.push(component.sort());
      }
    }
  };

  for (const node of [...graph.keys()].sort()) {
    if (!indices.has(node)) strongConnect(node);
  }
  return sccs.sort((a, b) => a[0].localeCompare(b[0]));
}
