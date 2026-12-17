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

import { describe, expect, it } from 'vitest';
import { hasMaterialSymbol } from '../../../styles/materialSymbolsSubset.ts';
import { BUILTIN_VIEWS } from '../builtinViews.ts';
import { DEFAULT_VIEW_ICON, VIEW_ICON_OPTIONS, resolveViewIcon } from '../viewIcons.ts';

describe('viewIcons', () => {
  it('includes only icons carried by MATERIAL_SYMBOLS_SUBSET', () => {
    expect(VIEW_ICON_OPTIONS.length).toBeGreaterThanOrEqual(20);
    for (const option of VIEW_ICON_OPTIONS) {
      expect(hasMaterialSymbol(option.id), option.id).toBe(true);
    }
    for (const view of BUILTIN_VIEWS) {
      expect(view.icon, view.id).toBeTruthy();
      expect(hasMaterialSymbol(view.icon!), view.icon).toBe(true);
    }
  });

  it('resolves subset icons cleanly and falls back for missing names', () => {
    expect(resolveViewIcon('paid')).toBe('paid');
    expect(resolveViewIcon('  monitoring  ')).toBe('monitoring');
    expect(resolveViewIcon('space_dashboard_2')).toBe(DEFAULT_VIEW_ICON);
    expect(resolveViewIcon('report')).toBe(DEFAULT_VIEW_ICON);
    expect(resolveViewIcon('')).toBe(DEFAULT_VIEW_ICON);
    expect(resolveViewIcon(null)).toBe(DEFAULT_VIEW_ICON);
    expect(resolveViewIcon(undefined)).toBe(DEFAULT_VIEW_ICON);
  });
});
