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
 * Shell host for the right-hand Extensions drawer, mounted once in `AccShell` so it
 * opens over any page without remounting the page or altering the breadcrumb.
 */
import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { ROUTES, agentOfPath } from '../../routes.ts';
import { levelFor } from '../navigation/level.ts';
import { ExtensionsDrawer } from './ExtensionsDrawer.tsx';
import { closeAccExtensions, noteExtensionsHostMounted, useExtensionsDrawerState } from '../../platform/extensions/drawerStore.ts';

const ConnectedExtensionsDrawer: React.FC = () => {
  const state = useExtensionsDrawerState();
  const location = useLocation();
  const urlPath = location.pathname;
  const lastPath = useRef(urlPath);
  useLayoutEffect(() => {
    const prev = lastPath.current;
    lastPath.current = urlPath;
    // `/extensions` opens the drawer, then redirects to the landing: that move keeps it open. Any other move closes it,
    // an extension's details page (`/extensions/<id>`) included: a card opens the page and the drawer gives way.
    const onExtensions = (path: string) => path === ROUTES.DEV_TOOLS_ADK_EXTENSIONS;
    if (prev !== urlPath && !onExtensions(prev) && !onExtensions(urlPath)) {
      closeAccExtensions();
    }
  }, [urlPath]);
  const urlLevel = levelFor({ path: urlPath, search: location.search });
  const routeAgent = urlLevel === 'agent' ? agentOfPath(urlPath) : '';
  const agent = state.agent || routeAgent || undefined;

  return (
    <ExtensionsDrawer open={state.open} agent={agent} onClose={closeAccExtensions} openCount={state.openCount} />
  );
};

export const ExtensionsHost: React.FC = () => {
  useEffect(() => noteExtensionsHostMounted(), []);
  return <ConnectedExtensionsDrawer />;
};

