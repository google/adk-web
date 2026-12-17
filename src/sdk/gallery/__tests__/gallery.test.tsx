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

// The gallery finds every demo file by itself, and each demo renders.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import SdkGalleryPage from '../SdkGalleryPage.tsx';
import { SDK_DEMOS } from '../registry.ts';

afterEach(cleanup);

describe('SDK gallery', () => {
  it('registers every demo file, with unique kebab-case ids', () => {
    const ids = SDK_DEMOS.map((demo) => demo.id);
    expect(ids).toEqual(expect.arrayContaining(['roving-focus', 'menu-button']));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => /^[a-z][a-z0-9-]*$/.test(id))).toBe(true);
  });

  it('renders a section per demo with its live parts', () => {
    const { container } = render(<SdkGalleryPage />);
    for (const demo of SDK_DEMOS) expect(container.querySelector(`[data-sdk-demo="${demo.id}"]`)).not.toBeNull();
    expect(container.querySelector('[data-sdk-part="menu-button-trigger"]')).not.toBeNull();
    expect(container.querySelector('[data-sdk-part="roving-focus-demo"]')).not.toBeNull();
  });
});
