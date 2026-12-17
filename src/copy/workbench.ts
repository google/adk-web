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

// Copy seam for the AccWorkbench primitives, menu search empty state, and breadcrumb trail.
// Re-exported from src/copy.ts: import it from there like any other string.

export const ACC_SEARCH_EMPTY_TITLE = 'No results';
export const ACC_SEARCH_EMPTY_DESC = 'Try a different search term.';

export const ACC_WORKBENCH_NONE_TITLE = 'Nothing matches these filters';
export const ACC_WORKBENCH_CLOSE = 'Close details';

export const ACC_CRUMB_NAV = 'Breadcrumb';
export const accCrumbBack = (label: string) => `Back to ${label}`;
