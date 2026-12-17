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

// Guards `[sticky table header]` (`rules/table-treatment.md` rule 7, page feedback 2026-11-30): every kit table pins
// its column header to its enclosing vertical scroll container while scrolling through a tall table, owned globally by
// `ScrollX` and the UI SDK `table` pattern (`tableTreatment`).
import { join, relative } from 'node:path';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { ScrollX } from '../../ui/shared/table/ScrollX.tsx';
import { SectionCard } from '../../ui/shared/calm/SectionCard.tsx';
import { Table } from '../../sdk/patterns/table/Table.tsx';
import { tableTreatment } from '../../sdk/patterns/table/treatment.ts';
import { checkTreatment } from '../../sdk/testing/treatment.ts';
import { PRODUCT_ROOTS, REPO, SRC, readSource, sourcePaths } from '../../../test/sourceIndex.ts';
import { LABEL_AGENT } from '../../copy.ts';

const INDEX_CSS = readSource(join(REPO, 'index.css'));
const STICKY_START = INDEX_CSS.indexOf('/* [sticky table header]');
const STICKY_END = INDEX_CSS.indexOf('/* [/sticky table header] */');
const STICKY_CSS = STICKY_START >= 0 && STICKY_END > STICKY_START ? INDEX_CSS.slice(STICKY_START, STICKY_END) : '';

const rect = (top: number, height: number, width = 800) =>
  ({
    x: 0,
    y: top,
    top,
    left: 0,
    width,
    height,
    right: width,
    bottom: top + height,
    toJSON: () => ({}),
  }) as DOMRect;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('sticky table column headers (`[sticky table header]`)', () => {
  it('defines the sticky header CSS contract in index.css with role tokens, 1px hairline while stuck, and no shadow', () => {
    expect(STICKY_CSS.length).toBeGreaterThan(0);
    // Native CSS sticky on both semantic `<table>` and CSS-grid `[role="table"]`.
    expect(STICKY_CSS).toMatch(/\[data-acc-scrollx\]\[data-acc-sticky-head\] > \.custom-scrollbar-content > table > thead[\s\S]*?position: sticky;/);
    expect(STICKY_CSS).toMatch(/\[role='table'\] > \[role='row'\]:first-child[\s\S]*?position: sticky;/);
    // Horizontal-overflow fallback translates the same header element via `--acc-sticky-y`.
    expect(STICKY_CSS).toMatch(/\[data-acc-overflow-x\] > \.custom-scrollbar-content > table > thead[\s\S]*?transform: translateY\(var\(--acc-sticky-y, 0px\)\);/);
    // Opaque surface backdrop and 1px hairline apply only while `[data-acc-stuck]`.
    expect(STICKY_CSS).toContain('--acc-table-head-bg: var(--sys-color-surface);');
    expect(STICKY_CSS).toContain('--acc-table-head-bg: var(--sys-color-surface-bright);');
    expect(STICKY_CSS).toMatch(/\[data-acc-stuck\] > \.custom-scrollbar-content > table > thead > tr > th::after[\s\S]*?background-color: var\(--acc-table-head-bg\);/);
    expect(STICKY_CSS).toContain('box-shadow: inset 0 -1px 0 var(--sys-color-on-surface-low);');
    // Card table gutters extend 24px edge to edge; loose table gutters extend 8px.
    expect(STICKY_CSS).toMatch(/\[data-acc-table-card\]\[data-acc-sticky-head\]\[data-acc-stuck\][\s\S]*?th:first-child::after \{\s*inset-inline-start: -24px;\s*\}/);
    expect(STICKY_CSS).toMatch(/\[data-acc-table-card\]\[data-acc-sticky-head\]\[data-acc-stuck\][\s\S]*?th:last-child::after \{\s*inset-inline-end: -24px;\s*\}/);
    // Flat in-page treatment: no drop shadow, no raw hex/rgb colors.
    expect(STICKY_CSS).not.toMatch(/elevation|#[0-9a-f]{3,8}|rgba?\(/i);
  });

  it('uses overflow-x-clip when fitting and toggles data-acc-stuck as the enclosing vertical scroller scrolls', () => {
    let tableTop = 200;
    const tableHeight = 1400;
    const headHeight = 51;
    const scrollerTop = 53;

    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.id === 'page-scroller') return rect(scrollerTop, 900);
      if (this.id === 'agents-table') return rect(tableTop, tableHeight);
      if (this.tagName === 'THEAD') return rect(Math.max(scrollerTop, tableTop), headHeight);
      return rect(0, 0);
    });

    render(
      <div id="page-scroller" style={{ overflowY: 'auto', height: 900 }}>
        <SectionCard>
          <ScrollX>
            <table id="agents-table">
              <thead>
                <tr>
                  <th>{LABEL_AGENT}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>alpha</td>
                </tr>
              </tbody>
            </table>
          </ScrollX>
        </SectionCard>
      </div>,
    );

    const frame = document.querySelector<HTMLElement>('[data-acc-scrollx]')!;
    const content = frame.querySelector<HTMLElement>('.custom-scrollbar-content')!;
    const vScroller = document.getElementById('page-scroller')!;

    expect(frame.hasAttribute('data-acc-sticky-head')).toBe(true);
    expect(frame.hasAttribute('data-acc-overflow-x')).toBe(false);
    expect(content.className).toContain('overflow-x-clip');
    expect(content.className).toContain('overflow-y-visible');
    expect(frame.hasAttribute('data-acc-stuck')).toBe(false);

    // Scroll down past the table top: header enters stuck state without needing `--acc-sticky-y`.
    tableTop = -160;
    act(() => {
      fireEvent.scroll(vScroller);
    });
    expect(frame.hasAttribute('data-acc-stuck')).toBe(true);
    expect(frame.style.getPropertyValue('--acc-sticky-y')).toBe('');

    // Scroll back to rest: stuck state clears cleanly.
    tableTop = 200;
    act(() => {
      fireEvent.scroll(vScroller);
    });
    expect(frame.hasAttribute('data-acc-stuck')).toBe(false);

    // Scroll completely past the bottom of the table: stuck state clears.
    tableTop = -1500;
    act(() => {
      fireEvent.scroll(vScroller);
    });
    expect(frame.hasAttribute('data-acc-stuck')).toBe(false);
  });

  it('switches to overflow-x-auto and syncs --acc-sticky-y when the table overflows horizontally', () => {
    let tableTop = -180;
    const tableHeight = 1400;
    const headHeight = 51;
    const scrollerTop = 53;

    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(1400);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.id === 'wide-scroller') return rect(scrollerTop, 900);
      if (this.id === 'wide-table') return rect(tableTop, tableHeight, 1400);
      if (this.tagName === 'THEAD') return rect(tableTop, headHeight, 1400);
      return rect(0, 0);
    });

    render(
      <div id="wide-scroller" style={{ overflowY: 'auto', height: 900 }}>
        <SectionCard>
          <ScrollX>
            <table id="wide-table">
              <thead>
                <tr>
                  <th>{LABEL_AGENT}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>alpha</td>
                </tr>
              </tbody>
            </table>
          </ScrollX>
        </SectionCard>
      </div>,
    );

    const frame = document.querySelector<HTMLElement>('[data-acc-scrollx]')!;
    const content = frame.querySelector<HTMLElement>('.custom-scrollbar-content')!;
    const vScroller = document.getElementById('wide-scroller')!;

    expect(frame.hasAttribute('data-acc-overflow-x')).toBe(true);
    expect(content.className).toContain('overflow-x-auto');
    expect(frame.hasAttribute('data-acc-stuck')).toBe(true);
    // Offset = scrollerTop (53) - tableTop (-180) = 233px.
    expect(frame.style.getPropertyValue('--acc-sticky-y')).toBe('233px');

    // Near the bottom of the table, offset clamps to tableHeight - headHeight (1349px).
    tableTop = -1330;
    act(() => {
      fireEvent.scroll(vScroller);
    });
    expect(frame.style.getPropertyValue('--acc-sticky-y')).toBe('1349px');
  });

  it('is enforced by the UI SDK table pattern and treatment contract, and catches stickyHead={false}', () => {
    const { unmount } = render(
      <Table
        id="sdk-sticky-check"
        label={LABEL_AGENT}
        columns={[{ key: 'agent', label: LABEL_AGENT, cell: (r) => r }]}
        rows={['alpha', 'beta']}
        rowKey={(r) => r}
        resize={false}
      />,
    );
    const report = checkTreatment(document.body, tableTreatment);
    expect(report.failures.map((f) => `${f.id}: ${f.message}`)).toEqual([]);
    expect(report.results.some((r) => r.id === 'table/scroller/data-acc-sticky-head' && r.status === 'pass')).toBe(true);
    expect(document.querySelector('[data-sdk-part="table-thead"]')).not.toBeNull();
    unmount();

    // Mutation proof: opting out of sticky headers fails the SDK table treatment contract.
    render(
      <div data-sdk-pattern="table">
        <SectionCard data-sdk-part="table-card">
          <ScrollX stickyHead={false} data={{ 'data-sdk-part': 'table-scroller' }}>
            <table data-sdk-part="table-grid">
              <thead data-sdk-part="table-thead">
                <tr>
                  <th data-sdk-part="table-head" data-col="agent" className="text-ui-on-surface">
                    {LABEL_AGENT}
                  </th>
                </tr>
              </thead>
            </table>
          </ScrollX>
        </SectionCard>
      </div>,
    );
    const broken = checkTreatment(document.body, tableTreatment);
    expect(broken.passed).toBe(false);
    expect(broken.failures.map((f) => f.id)).toContain('table/scroller/data-acc-sticky-head');
  });

  it('no product table disables stickyHead on ScrollX', () => {
    const productFiles = sourcePaths(PRODUCT_ROOTS).filter((p) => p.endsWith('.tsx'));
    expect(productFiles.length).toBeGreaterThan(20);
    const optOuts = productFiles
      .filter((abs) => /<ScrollX\b[^>]*stickyHead\s*=\s*\{\s*false\s*\}/.test(readSource(abs)))
      .map((abs) => relative(SRC, abs));
    expect(optOuts, 'product tables must keep sticky column headers enabled').toEqual([]);
  });
});
