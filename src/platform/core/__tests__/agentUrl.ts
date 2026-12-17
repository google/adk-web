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

/** A test's URL for a page: the `app` in `search` moves into `/agents/<app>`, the rest stays the query as written. */
export const agentUrl = (path: string, search = ''): string => {
  const raw = search.replace(/^\?/, '');
  const app = /(?:^|&)app=([^&]*)/.exec(raw)?.[1];
  const rest = raw.replace(/(^|&)app=[^&]*&?/, '$1').replace(/&$/, '');
  const base = app ? `/agents/${app}${['/', '/overview'].includes(path) ? '' : path}` : path;
  return rest ? `${base}?${rest}` : base;
};
