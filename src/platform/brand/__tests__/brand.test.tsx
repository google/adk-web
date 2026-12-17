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

// Guards the brand (the product is "ACC", and the ADK logo stays): one mark and one name everywhere the
// shell shows them (the sidebar header and the page title), no Logo option, and the sidebar header draws them with a
// nav row's anatomy.
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.setConfig({ testTimeout: 30_000 });
import { cleanup, render, renderHook } from '@testing-library/react';
import { ACC_BRAND_MARK_SIZE, BrandMark, useBrand } from '../brand.tsx';
import { ACC_PRODUCT_NAME, ARIA_COLLAPSE_SIDEBAR, ARIA_EXPAND_SIDEBAR } from '../../../copy.ts';
import { ADK_LOGO_SRC } from '../../core/glyphs.ts';
import { NavRailHeader } from '../../../ui/navigation-rail/NavRailHeader.tsx';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => fs.readFileSync(path.resolve(here, rel), 'utf8');

afterEach(cleanup);

describe('brand', () => {
  it('names the product Command Center beside the ADK mark and in the page title, and uses the ADK vector mark as the favicon', () => {
    expect(ACC_PRODUCT_NAME).toBe('Command Center');
    const html = read('../../../../index.html');
    expect(html).toContain(`<title>${ACC_PRODUCT_NAME}</title>`);
    expect(html).toContain(`<link rel="icon" type="image/svg+xml" href="${ADK_LOGO_SRC}" />`);
    expect(html).not.toContain('adk.webp');
    const { result } = renderHook(() => useBrand());
    expect(result.current.name).toBe(ACC_PRODUCT_NAME);
    const { container } = render(<>{result.current.mark}</>);
    const img = container.querySelector('img')!;
    expect(img.getAttribute('src')).toBe(ADK_LOGO_SRC);
    expect(img.getAttribute('width')).toBe(String(ACC_BRAND_MARK_SIZE));
    // The mark draws larger than the header's 20px glyph slot, so the preflight's max-width must not shrink it.
    expect(img.className).toContain('max-w-[96px]');
  });

  it('keeps AccBrandMark’s props, so Home can draw the mark large', () => {
    const { container } = render(<BrandMark size={96} className="custom" />);
    const img = container.querySelector('img')!;
    expect(img.getAttribute('src')).toBe(ADK_LOGO_SRC);
    expect(img.getAttribute('width')).toBe('96');
    expect(img.className).toBe('custom object-contain');
    expect(img.getAttribute('alt')).toBe('');
  });

  it('has no Logo option and no alternative marks', () => {
    expect(read('../brand.tsx')).not.toMatch(/acc\.logo|persistedChoice/);
    const logos = fs.readdirSync(path.resolve(here, '../../../../public/images/logos'));
    expect(logos.filter((f) => f.startsWith('acc-'))).toEqual([]);
  });

  it('draws the mark in the nav rows’ 20px glyph slot and the name on their label axis', () => {
    const { result } = renderHook(() => useBrand());
    const { getByText } = render(<NavRailHeader isExpanded onToggleExpand={() => {}} brand={result.current} />);
    const name = getByText(ACC_PRODUCT_NAME);
    const slot = name.previousElementSibling as HTMLElement;
    expect(slot.className).toContain('w-5');
    expect(slot.querySelector('img')).not.toBeNull();
    // 24px: ink 16×18, 1.7× the name's 10.7px cap height (measured), like the UI kit's side nav spark.
    expect(ACC_BRAND_MARK_SIZE).toBe(24);
    // Body M emphasized (15/20 w540), the agent level's title role: it ends at x 215, 27px clear of the
    // collapse toggle's 36px button at the 288px nav width (17px w470 left 4px).
    expect(name.className).toContain('body-medium-emphasized');
    expect(name.getAttribute('style')).toBeNull();
    // 8px from the slot (a nav row's icon-to-label gap); the slot starts 16px in, on the rows' glyph slot.
    expect(name.parentElement!.className).toContain('gap-2');
    expect(name.parentElement!.className).toContain('pl-1.5');
  });

  it('names the sidebar toggle in both states and keeps the expand toggle where the mark was', () => {
    const { result } = renderHook(() => useBrand());
    const open = render(<NavRailHeader isExpanded onToggleExpand={() => {}} brand={result.current} />);
    expect(open.getByRole('button', { name: ARIA_COLLAPSE_SIDEBAR })).toBeTruthy();
    open.unmount();
    const closed = render(<NavRailHeader isExpanded={false} onToggleExpand={() => {}} brand={result.current} />);
    const expand = closed.getByRole('button', { name: ARIA_EXPAND_SIDEBAR });
    expect(expand.getAttribute('data-nav-toggle')).toBe('mark');
    expect(expand.querySelector('img')).not.toBeNull();
  });
});
