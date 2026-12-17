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

import React, { Suspense, useEffect } from 'react';
import { Route, Routes } from 'react-router-dom';
import type { QueryClient } from '@tanstack/react-query';
import { AppRoutes } from './app/Routes.tsx';
import { ActionTabPage } from './features/action-tab/ActionTabPage.tsx';
import { Shell } from './app/Shell.tsx';
import type { HubClient } from './hub/index.ts';
import { SurfaceErrorBoundary } from './platform/asyncState/SurfaceErrorBoundary.tsx';
import { ACC_EXTENSIONS_STATE_KEY, ExtensionHostProvider } from './platform/extensions/index.ts';
import { PlatformQueryProvider } from './platform/query/index.ts';
import { OPTIONAL_TUNE_PAGES } from './platform/optionalModules.ts';
import { setAccHostOverride } from './platform/shared/capabilitiesStore.ts';
import { ROUTES } from './routes.ts';

// Dev-only design tuning routes (`make ui-dev`, Vitest). `import.meta.env.DEV` is false in every `vite build`
// (hub, research, static preview), so these chunks are never emitted and production bundles do not grow.
const IconEffectsPage = import.meta.env.DEV ? (OPTIONAL_TUNE_PAGES.iconEffects ?? null) : null;
const IconSelectedPage = import.meta.env.DEV ? (OPTIONAL_TUNE_PAGES.iconSelected ?? null) : null;
const ScenesPage = import.meta.env.DEV ? (OPTIONAL_TUNE_PAGES.scenes ?? null) : null;
const SDK_GALLERY_LOADERS =
  __ACC_DEMO__ && import.meta.env.DEV
    ? import.meta.glob<{ default: React.ComponentType }>('./sdk/gallery/SdkGalleryPage.tsx')
    : {};
const loadSdkGallery = Object.values(SDK_GALLERY_LOADERS)[0];
const SdkGalleryPage = loadSdkGallery ? React.lazy(loadSdkGallery) : null;

export interface AppProps {
  client?: HubClient;
  queryClient?: QueryClient;
}

export const App: React.FC<AppProps> = ({ client, queryClient }) => {
  // Dotted link underlines: index.css `body.app-links-dotted a`.
  useEffect(() => {
    document.body.classList.add('app-links-dotted');
  }, []);

  return (
    <PlatformQueryProvider client={client} queryClient={queryClient}>
      <ExtensionHostProvider
        storageKey={ACC_EXTENSIONS_STATE_KEY}
        onHostModeChange={(hostMode) => setAccHostOverride(hostMode === 'remote' ? 'remote' : null)}
      >
        <SurfaceErrorBoundary id="acc-shell" nested>
          <Routes>
            {/* The tab an action with a one-time link opens: the whole page, no nav. */}
            <Route path={ROUTES.DEV_TOOLS_ADK_OPEN} element={<ActionTabPage />} />
            {IconEffectsPage && <Route path="tune/icon-effects" element={<Suspense fallback={null}><IconEffectsPage /></Suspense>} />}
            {IconSelectedPage && <Route path="tune/icon-selected" element={<Suspense fallback={null}><IconSelectedPage /></Suspense>} />}
            {ScenesPage && <Route path="tune/scenes" element={<Suspense fallback={null}><ScenesPage /></Suspense>} />}
            {SdkGalleryPage && <Route path="tune/sdk" element={<Suspense fallback={null}><SdkGalleryPage /></Suspense>} />}
            <Route
              path="*"
              element={
                <Shell>
                  <AppRoutes />
                </Shell>
              }
            />
          </Routes>
        </SurfaceErrorBoundary>
      </ExtensionHostProvider>
    </PlatformQueryProvider>
  );
};
