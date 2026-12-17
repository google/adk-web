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

import { useId } from 'react';

/**
 * A stable id that is safe in a CSS selector: `useId`'s value with every character but letters, digits, `-` and
 * `_` dropped, after a prefix. An explicit id wins. Stable across renders and server rendering.
 */
export function useStableId(explicit?: string, prefix = 'sdk'): string {
  const generated = useId().replace(/[^A-Za-z0-9_-]/g, '');
  return explicit ?? `${prefix}-${generated}`;
}
