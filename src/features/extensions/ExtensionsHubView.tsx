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
 * Legacy `/extensions` fallback route: opens the right-hand Extensions drawer and
 * redirects to the mode's landing, or deep-links `?ext=<id>` straight to `/extensions/<id>`.
 */
import React, { useLayoutEffect } from 'react';
import { Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { ROUTES } from '../../routes.ts';
import { openAccExtensions } from '../../platform/extensions/drawerStore.ts';
import { useScope } from '../../platform/navigation/scope.ts';

export const ExtensionsPage: React.FC = () => {
  const scope = useScope();
  const scopedAgent = scope.kind === 'agent' ? scope.app : undefined;
  const location = useLocation();
  const [params] = useSearchParams();

  const ext = params.get('ext')?.trim() ?? '';
  useLayoutEffect(() => {
    if (!ext) openAccExtensions({ agent: scopedAgent || null });
  }, [ext, scopedAgent]);

  const query = new URLSearchParams(location.search);
  query.delete('browse');
  query.delete('tab');

  if (ext) {
    query.delete('ext');
    const search = query.toString();
    return (
      <Navigate
        to={{ pathname: `${ROUTES.DEV_TOOLS_ADK_EXTENSIONS}/${encodeURIComponent(ext)}`, search: search ? `?${search}` : '' }}
        replace
      />
    );
  }

  const search = query.toString();
  return <Navigate to={{ pathname: ROUTES.DEV_TOOLS_ADK_HOME, search: search ? `?${search}` : '' }} replace />;
};
