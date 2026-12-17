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

import './platform/core/bootStorageMigration.ts';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { ThemeProvider } from './contexts/ThemeContext.tsx';
import { SnackbarProvider } from './contexts/SnackbarContext.tsx';
import { UiStateProvider } from './contexts/UiStateContext.tsx';
import { prefetchDeclaredHooks } from './platform/extensions/declaredHooks.ts';
import { prefetchExtensionEntries } from './platform/extensions/useExtensionEntries.ts';
import {
  attachQueryPersistence,
  clearPersistedQueryCache,
  createAppQueryClient,
  getDefaultHubClient,
  hydrateQueryClient,
} from './platform/query/index.ts';
import { hubClientId } from './hub/index.ts';
import { OPTIONAL_SCENARIO_CHOICE } from './hub/optionalScenario.ts';
import { setHubQueryClient } from './hub/hubQueryClient.ts';
import { App } from './App.tsx';
import { relayAuthRedirect } from './features/playground/oauth/adkOAuth.ts';

function start() {
  const queryClient = createAppQueryClient();
  // Hub reads that pages and code outside React share (the agents list) live in this client too.
  setHubQueryClient(queryClient);
  const hub = getDefaultHubClient();
  const persistScope = `${window.location.origin}:${hubClientId(hub)}`;
  if (hub.transport === 'http') {
    hydrateQueryClient(queryClient, persistScope);
    attachQueryPersistence(queryClient, persistScope);
  }
  // [sample edition] On `/sample/` the fleet follows the mode: a change drops every query read from the old one.
  if (__ACC_SCENARIOS__ && OPTIONAL_SCENARIO_CHOICE) {
    window.addEventListener(OPTIONAL_SCENARIO_CHOICE.SAMPLE_FLEET_CHANGE_EVENT, () => {
      clearPersistedQueryCache(persistScope);
      void queryClient.resetQueries();
    });
  }
  prefetchExtensionEntries(queryClient, hub);
  prefetchDeclaredHooks(queryClient, hub);

  ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
    <React.StrictMode>
      <HashRouter>
        <ThemeProvider>
          <SnackbarProvider>
            <UiStateProvider>
              <App client={hub} queryClient={queryClient} />
            </UiStateProvider>
          </SnackbarProvider>
        </ThemeProvider>
      </HashRouter>
    </React.StrictMode>,
  );
}

// Sample edition: the dev server serves the live hub at `/` and the sample fleet at `/sample/`. An old
// `?scenario=<size>` link on `/` (or `?scenario=off` on `/sample/`) opens the URL that serves it before anything renders
// or calls the hub. Builds have no editions, so this is null there.
const editionMove =
  __ACC_SCENARIOS__ && OPTIONAL_SCENARIO_CHOICE
    ? OPTIONAL_SCENARIO_CHOICE.editionHref(window.location.href, OPTIONAL_SCENARIO_CHOICE.pageEdition())
    : null;
// A tool's sign-in popup coming back from the provider (adk web's OAuth relay) hands the redirect to the window that
// opened it and closes, before the app starts.
if (!relayAuthRedirect()) {
  if (editionMove) window.location.replace(editionMove);
  else start();
}
