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

import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config.ts';
import { BalancedSequencer } from './test/balancedSequencer.ts';
import { loadInternalTestConfig } from './test/internalConfig.ts';

// Pure-node source-scan guards: the design guards plus the
// handful of source-index scan guards that live alongside the modules they guard.
const SOURCE_SCAN_GUARDS = [
  'src/__tests__/guardExemptions.test.ts',
  'src/design-rules/__tests__/**/*.test.ts',
  'src/hub/__tests__/readPolicyGuard.test.ts',
  'src/platform/core/__tests__/hover.test.ts',
  'src/sdk/docs/__tests__/docsExamples.test.ts',
  'src/sdk/docs/__tests__/docsIndex.test.ts',
  'src/sdk/patterns/toast/__tests__/oneToastOwner.test.ts',
  'src/ui/menu/__tests__/menuFrame.test.ts',
  'src/ui/shared/calm/__tests__/cardFrames.test.ts',
  'src/ui/shared/calm/__tests__/hoverCardCensus.test.ts',
  'src/ui/shared/gear/__tests__/gearRegistry.test.ts',
];

// ESLint RuleTester meta-tests: test the custom lint rules themselves rather than
// application source. Split into their own Vitest project so CI can path-gate them
// to eslint-rules/ changes while local `vitest run` still runs everything.
const ESLINT_RULE_TESTS = [
  'src/__tests__/noHandRolledBehavior.test.ts',
  'src/__tests__/layerBoundaries.test.ts',
];

// `.test.ts` files that require jsdom (`window`, `document`, `sessionStorage`,
// `HTMLFormElement`, or `@testing-library/react`). Every other `.test.ts` runs
// in the fast `node` project.
const DOM_TS_TESTS = [
  'src/features/agent/overview/ring/__tests__/ringTune.test.ts',
  'src/features/onboarding/__tests__/meshPalette.test.ts',
  'src/features/onboarding/__tests__/onboardPersist.test.ts',
  'src/features/playground/oauth/__tests__/adkOAuth.test.ts',
  'src/features/traces/data/__tests__/hubTraceSource.test.ts',
  'src/features/traces/trajectory/__tests__/useStepFill.test.ts',
  'src/hub/__tests__/agentsList.test.ts',
  'src/hub/__tests__/hubClient.test.ts',
  ...loadInternalTestConfig().domTsTests,
  'src/platform/cloud/__tests__/signOut.test.ts',
  'src/platform/core/__tests__/hubBuildSamples.test.ts',
  'src/platform/core/__tests__/storageMigration.test.ts',
  'src/platform/core/__tests__/surfaceMatrix.test.ts',
  'src/platform/navigation/__tests__/cameFrom.test.ts',
  'src/platform/navigation/__tests__/recent.test.ts',
  'src/platform/shared/__tests__/keyMetricsStore.test.ts',
  'src/ui/shared/__tests__/prefStorage.test.ts',
  'src/ui/shared/calm/__tests__/hover.test.ts',
];

const COMMON_EXCLUDE = ['**/node_modules/**', '**/dist/**'];

export default defineConfig(async (env) => {
  const resolved = typeof viteConfig === 'function' ? await viteConfig(env) : viteConfig;
  const base = { ...resolved };
  delete base.test;

  return mergeConfig(
    base,
    defineConfig({
      test: {
        // Builds the scan guards' shared source index once per run (`test/sourceIndex.ts`).
        globalSetup: ['./test/sourceIndexSetup.ts'],
        sequence: {
          sequencer: BalancedSequencer,
        },
        projects: [
          {
            extends: true,
            test: {
              name: 'design-guards',
              environment: 'node',
              isolate: false,
              globals: true,
              setupFiles: ['./test/setup-node.ts'],
              include: SOURCE_SCAN_GUARDS,
              exclude: COMMON_EXCLUDE,
              // A scan guard reads and parses the whole source tree, so its time follows the machine's load. It
              // fails on a finding, never on a slow run: at the default 5 s a busy machine cut guards off with
              // nothing wrong in the tree.
              testTimeout: 60_000,
            },
          },
          {
            extends: true,
            test: {
              name: 'eslint-rules',
              environment: 'node',
              globals: true,
              setupFiles: ['./test/setup-node.ts'],
              include: ESLINT_RULE_TESTS,
              exclude: COMMON_EXCLUDE,
              testTimeout: 60_000,
            },
          },
          {
            extends: true,
            test: {
              name: 'unit',
              environment: 'node',
              isolate: false,
              globals: true,
              setupFiles: ['./test/setup-node.ts'],
              include: ['**/__tests__/**/*.test.ts'],
              exclude: [...COMMON_EXCLUDE, ...SOURCE_SCAN_GUARDS, ...ESLINT_RULE_TESTS, ...DOM_TS_TESTS],
            },
          },
          {
            extends: true,
            test: {
              name: 'dom',
              environment: 'jsdom',
              globals: true,
              setupFiles: ['./test/setup.ts'],
              include: ['**/__tests__/**/*.test.tsx', ...DOM_TS_TESTS],
              exclude: COMMON_EXCLUDE,
            },
          },
        ],
      },
    }),
  );
});
