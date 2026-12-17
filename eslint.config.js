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

// Flat ESLint config.
//
// Loads:
//  - @eslint/js (recommended) — basic JS hygiene
//  - @typescript-eslint (recommended) — TS-aware rules
//  - eslint-plugin-react-hooks — verifies the rules of Hooks (deps array, etc.)
//  - local `acc/no-inline-user-copy` — enforces /AGENTS.md "User-facing copy"
//  - local `acc/archetype-boundaries` — archetype modules import only the module kit
//
// `npm run lint` runs `eslint .` with this config, after the supply-chain check
// and the typecheck. Every error fails it; there is no baseline. Warnings do not.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import js from '@eslint/js';
import tsParser from '@typescript-eslint/parser';
import tsPlugin from '@typescript-eslint/eslint-plugin';
import reactHooksPlugin from 'eslint-plugin-react-hooks';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const accPlugin = require('./eslint-rules/index.cjs');
const optionalLintPath = path.join(__dirname, 'eslint-rules/_internal/rules.cjs');
const optionalLint = fs.existsSync(optionalLintPath) ? require(optionalLintPath) : {};
const crossFeatureRatchet = require('./eslint-rules/cross-feature-ratchet.json');
const handRolledRatchet = require('./eslint-rules/hand-rolled-ratchet.json');

// The archetype module kit: everything an archetype module (`adk/archetypes/<id>/`) may import
// besides its own folder and packages. `acc/archetype-boundaries` enforces it; the list and
// the reasons are in src/archetypes/README.md
// ("The module kit"). Add to the kit by moving a thing to a shared place, not by listing a surface.
const ARCHETYPE_KIT = [
  // The contract.
  'src/archetypes/contract.ts',
  // Types and formatting.
  'src/platform/core/adkTypes.ts',
  'src/platform/core/format.ts',
  // Data: hooks, the API they call, agents-cli facts and the sample agents' seeds.
  'src/platform/core/state.ts',
  'src/platform/core/runtimeScope.ts',
  'src/platform/core/agentFacts.ts',
  'src/platform/core/agentSeeds.ts',
  'src/platform/query/PlatformQueryProvider.tsx',
  'src/hub/HubClient.ts',
  'src/hub/fixtureTransport.ts',
  // Shared UI: the ADK page frame, async page state, stores any page opens (Add to dataset), and shared UI kit.
  'src/platform/shared/',
  'src/platform/asyncState/',
  'src/platform/extensions/index.ts',
  'src/ui/shared/',
  // The trace contract, the ATIF model and analysis, and the lens kit.
  'src/platform/traces/contract.ts',
  'src/platform/traces/atifModel.ts',
  'src/platform/traces/promptCache.ts',
  'src/features/traces/atif/analyze.ts',
  'src/features/traces/lensKit.ts',
  // Copy, routes and icons.
  'src/copy.ts',
  'src/copy/',
  'src/routes.ts',
  'src/styles/',
  // UI primitives kit.
  'src/ui/',
  // The ACC UI SDK: behaviors, React bindings and styled patterns (src/sdk/README.md).
  'src/sdk/',
];
// The SDK's dev-only tiers: the gallery and the testing kit (tests import it; they are exempt from this rule).
const ARCHETYPE_KIT_EXCEPT = ['src/sdk/gallery/', 'src/sdk/testing/'];

export default [
  {
    ignores: [
      'node_modules/**',
      'dist/**',
      'build/**',
      'vendor/**',
      '.playwright-mcp/**',
      'public/**',
      'scratch/**',
      'test/**',
      'e2e/**',
      '**/.venv/**',
    ],
  },
  // Base recommended JS rules.
  js.configs.recommended,
  {
    files: ['**/*.{ts,tsx,js,jsx}'],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        ecmaFeatures: { jsx: true },
      },
      // Browser + Node + ES globals so the recommended rules don't
      // false-positive on `window`, `document`, `process`, etc.
      globals: {
        // Browser
        window: 'readonly',
        document: 'readonly',
        navigator: 'readonly',
        console: 'readonly',
        fetch: 'readonly',
        URL: 'readonly',
        URLSearchParams: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
        setInterval: 'readonly',
        clearInterval: 'readonly',
        requestAnimationFrame: 'readonly',
        cancelAnimationFrame: 'readonly',
        localStorage: 'readonly',
        sessionStorage: 'readonly',
        HTMLElement: 'readonly',
        HTMLInputElement: 'readonly',
        HTMLButtonElement: 'readonly',
        HTMLDivElement: 'readonly',
        HTMLAnchorElement: 'readonly',
        HTMLTextAreaElement: 'readonly',
        HTMLImageElement: 'readonly',
        Element: 'readonly',
        Event: 'readonly',
        MouseEvent: 'readonly',
        KeyboardEvent: 'readonly',
        FocusEvent: 'readonly',
        DragEvent: 'readonly',
        TouchEvent: 'readonly',
        WheelEvent: 'readonly',
        PointerEvent: 'readonly',
        File: 'readonly',
        FileReader: 'readonly',
        FormData: 'readonly',
        Blob: 'readonly',
        AbortController: 'readonly',
        ResizeObserver: 'readonly',
        IntersectionObserver: 'readonly',
        MutationObserver: 'readonly',
        // Node
        process: 'readonly',
        Buffer: 'readonly',
        __dirname: 'readonly',
        __filename: 'readonly',
        global: 'readonly',
        // Test
        describe: 'readonly',
        it: 'readonly',
        test: 'readonly',
        expect: 'readonly',
        beforeAll: 'readonly',
        afterAll: 'readonly',
        beforeEach: 'readonly',
        afterEach: 'readonly',
      },
    },
    plugins: {
      acc: accPlugin,
      '@typescript-eslint': tsPlugin,
      'react-hooks': reactHooksPlugin,
    },
    rules: {
      // Local copy enforcement (existing).
      'acc/no-inline-user-copy': [
        'error',
        { repoRoot: __dirname },
      ],
      // Archetype module boundaries.
      'acc/archetype-boundaries': [
        'error',
        {
          repoRoot: __dirname,
          archetypes: 'src/archetypes',
          ...(optionalLint.archetypeOptions || {}),
          kit: ARCHETYPE_KIT,
          kitExcept: ARCHETYPE_KIT_EXCEPT,
        },
      ],
      // React hooks correctness.
      ...reactHooksPlugin.configs.recommended.rules,
      // TypeScript-aware variants of the JS rules that misfire on TS syntax.
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
      'no-undef': 'off', // TS handles this and the JS rule misfires on TS types
      '@typescript-eslint/no-explicit-any': 'warn',
      // The recommended JS preset turns these into errors; downgrade where
      // they conflict with established patterns in this codebase.
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-prototype-builtins': 'off',
      'no-useless-escape': 'off',
      'no-case-declarations': 'off',
      'no-async-promise-executor': 'off',
      'no-control-regex': 'off',
      'no-cond-assign': 'off',
      'no-fallthrough': 'off',
      'no-misleading-character-class': 'off',
      'no-self-assign': 'off',
      'no-sparse-arrays': 'off',
      'no-irregular-whitespace': 'off',
      'no-constant-binary-expression': 'off',
      'no-constant-condition': 'off',
      'no-extra-boolean-cast': 'off',
      'no-redeclare': 'off', // TS handles this; merge declarations are fine
      'no-dupe-keys': 'off', // surfaced by tsc as well
      'no-unsafe-finally': 'off',
      'no-loss-of-precision': 'off',
      'getter-return': 'off',
      'valid-typeof': 'off',
    },
  },
  ...(optionalLint.configs || []).map((cfg) => ({ ...cfg, plugins: { acc: accPlugin } })),
  // Layer and cross-feature boundaries on non-test source files.
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['**/__tests__/**', '**/*.test.*', '**/*.spec.*'],
    plugins: {
      acc: accPlugin,
    },
    rules: {
      'acc/layer-boundaries': [
        'error',
        {
          repoRoot: __dirname,
          ratchet: crossFeatureRatchet,
        },
      ],
    },
  },
  // Behaviors an owner provides are not written by hand (src/sdk/docs/guards.md).
  {
    files: ['src/**/*.{ts,tsx,js,jsx,mts,cts}'],
    ignores: ['**/__tests__/**', '**/*.test.*', '**/*.spec.*'],
    plugins: { acc: accPlugin },
    rules: {
      'acc/no-hand-rolled-behavior': [
        'error',
        {
          repoRoot: __dirname,
          ratchet: {
            files: {
              ...handRolledRatchet.files,
              ...(optionalLint.handRolledRatchet?.files || {}),
            },
          },
        },
      ],
    },
  },
  // Disallow raw <EmptyState> / <PageLoading>; use <AsyncSurface>.
  {
    files: ['src/features/**/*.tsx', 'src/archetypes/**/*.tsx', 'src/_internal/**/*.tsx'],
    ignores: ['**/__tests__/**', '**/*.test.*', '**/*.spec.*'],
    plugins: {
      acc: accPlugin,
    },
    rules: {
      'acc/no-raw-empty-state': [
        'error',
        {
          repoRoot: __dirname,
        },
      ],
    },
  },
  // Disallow hardcoded extension names in non-test core src/.
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: [
      ...(optionalLint.extensionNameIgnores || []),
      'src/hub/fixtureSeed.ts',
      'src/copy/**',
      'src/copy.ts',
      // Pure demo fixture files (no-op in hub builds).
      'src/platform/evals/evalsFixture.ts',
      '**/__tests__/**',
      '**/*.test.*',
      '**/*.spec.*',
    ],
    plugins: {
      acc: accPlugin,
    },
    rules: {
      'acc/no-extension-names-in-core': 'error',
    },
  },
  // CommonJS Node scripts (build/lint/check tooling under scripts/, hooks,
  // and eslint-rules). These run in Node, not the browser, so declare Node
  // globals and treat `require`/`module` as CommonJS. Without this block,
  // `.cjs` files fall through to the base preset and false-positive on
  // `process`, `console`, `require`, etc.
  {
    files: ['**/*.cjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: {
        process: 'readonly',
        console: 'readonly',
        Buffer: 'readonly',
        __dirname: 'readonly',
        __filename: 'readonly',
        global: 'readonly',
        module: 'writable',
        require: 'readonly',
        exports: 'writable',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
        URL: 'readonly',
      },
    },
    rules: {
      'no-undef': 'off',
    },
  },
  // ESM Node scripts (`.mjs` build/codegen tooling under scripts/). Same Node
  // globals as the `.cjs` block above, but parsed as ES modules — these use
  // `import`/`export` rather than `require`/`module`. Without this block they
  // fall through to the base preset and false-positive on `process`/`console`.
  {
    files: ['**/*.mjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        process: 'readonly',
        console: 'readonly',
        Buffer: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
        URL: 'readonly',
      },
    },
    rules: {
      'no-undef': 'off',
    },
  },
];
