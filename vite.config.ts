/// <reference types="vitest/config" />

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
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { defineConfig, loadEnv, type Plugin, type UserConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { bundleManifestPlugin } from './vite-plugins/bundleManifest.ts';
import { liveHubDevPlugin, liveHubProxy } from './vite-plugins/liveHubDev.ts';
import { stripHtmlCommentsPlugin } from './vite-plugins/stripHtmlComments.ts';
import { thirdPartyNoticesPlugin } from './vite-plugins/thirdPartyNotices.ts';

// public/ folders only the demo uses (agent builder and sample persona avatars); hub builds omit them.
const DEMO_ONLY_PUBLIC_DIRS = ['hero-agents', 'images/avatars'];

/** Removes `dirs` from the build output after Vite copies public/ into it. */
function dropPublicDirs(dirs: string[]): Plugin {
  let outDir = '';
  return {
    name: 'acc-drop-public-dirs',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      for (const dir of dirs) fs.rmSync(path.join(outDir, dir), { recursive: true, force: true });
    },
  };
}

interface OptionalViteConfig {
  isHubBuild?: boolean;
  define?: Record<string, string>;
  plugins?: Plugin[];
  css?: UserConfig['css'];
}

export default defineConfig(async ({ mode }) => {
  const env = loadEnv(mode, '.', '');
  const hubUrl = env.ACC_HUB || 'http://127.0.0.1:8090';

  const optionalVitePath = path.resolve(__dirname, 'eslint-rules/_internal/vite.mjs');
  const optionalConfig: OptionalViteConfig | null = fs.existsSync(optionalVitePath)
    ? ((await import(pathToFileURL(optionalVitePath).href)) as {
        resolveInternalViteConfig: (opts: {
          mode: string;
          env: Record<string, string>;
          root: string;
        }) => OptionalViteConfig;
      }).resolveInternalViteConfig({ mode, env, root: __dirname })
    : null;
  const isHubBuild = optionalConfig?.isHubBuild ?? mode === 'hub';

  return {
  // Relative asset paths, so the build also works from a subdirectory.
  base: './',
  ...(optionalConfig?.css ? { css: optionalConfig.css } : {}),
  server: {
    port: 3041,
    strictPort: false,
    // Loopback only: the dev proxy forwards to a hub that takes no token. Node may bind only ::1 for `localhost`, so open http://localhost:3041, not 127.0.0.1.
    host: 'localhost',
    proxy: liveHubProxy(hubUrl),
  },
  define: {
    __ACC_DEMO__: JSON.stringify(!isHubBuild),
    __ACC_SCENARIOS__: JSON.stringify(false),
    __ACC_DEFAULT_SCENARIO__: JSON.stringify('off'),
    __ACC_HYBRID_SCENARIO__: JSON.stringify(false),
    __ACC_OPTIONAL_MODULES__: JSON.stringify(false),
    ...optionalConfig?.define,
  },
  plugins: [
    react(),
    liveHubDevPlugin(hubUrl, { autoActivateHttp: env.VITE_HUB_TRANSPORT !== 'fixture' }),
    ...(optionalConfig?.plugins ?? []),
    ...(isHubBuild ? [dropPublicDirs(DEMO_ONLY_PUBLIC_DIRS), bundleManifestPlugin()] : []),
    stripHtmlCommentsPlugin(),
    thirdPartyNoticesPlugin({
      droppedPublicDirs: isHubBuild ? DEMO_ONLY_PUBLIC_DIRS : [],
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
    dedupe: ['react', 'react-dom'],
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined;
          if (
            id.includes('/react/') ||
            id.includes('/react-dom/') ||
            id.includes('/react-router') ||
            id.includes('/scheduler/')
          ) {
            return 'vendor-react';
          }
          if (
            id.includes('/framer-motion/') ||
            id.includes('/motion-dom/') ||
            id.includes('/motion-utils/')
          ) {
            return 'vendor-motion';
          }
          if (id.includes('/@tanstack/')) return 'vendor-query';
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./test/setup.ts'],
    // Builds the scan guards' shared source index once per run (`test/sourceIndex.ts`).
    globalSetup: ['./test/sourceIndexSetup.ts'],
    include: ['**/__tests__/**/*.test.{ts,tsx}'],
    exclude: ['**/node_modules/**', '**/dist/**'],
  },
  };
});
