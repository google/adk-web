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

// Guards loading shapes and skeleton bones. A loading placeholder promises only
// the shape of what arrives: the label alone by default; for a table, the table it will be (its header labels in their
// columns, its card and the lines between rows) with a bone in each cell; for cards, the view's own skeleton; a canvas
// (the agent graph) never shows rows. The glint runs only on the skeleton's
// bones, never across the block that holds them, so every element that carries it is a leaf.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { readSource, sourcePaths } from '../../../../test/sourceIndex.ts';
import { PageLoading, SectionSkeleton } from '../PageFrame.tsx';
import { StatusGridSkeleton } from '../calm/StatusGrid.tsx';
import { TableSkeleton } from '../../../sdk/patterns/table/Table.tsx';
import { HoverSkeleton } from '../../../ui/shared/calm/hoverCard.tsx';
import { VizSkeleton, VizSkeletonPill } from '../../../ui/shared/dataviz/VizParts.tsx';
import { SkeletonBone, SkeletonLine, SkeletonLines } from '../../../ui/feedback/Skeleton.tsx';
import { CardStackSkeleton } from '../../../sdk/patterns/card-stack/CardStack.tsx';
import { PanelEntryRowSkeleton } from '../../../ui/shared/panel/PanelEntryRow.tsx';
import { ACC_HV2_COL_AGENT, ADK_EVAL_CASES, ADK_GRAPH_LOADING, ADK_PAGE_LOADING, LABEL_NAME } from '../../../copy.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

const COLUMNS = [
  { key: 'name', label: LABEL_NAME, fill: true },
  { key: 'agent', label: ACC_HV2_COL_AGENT },
  { key: 'cases', label: ADK_EVAL_CASES, numeric: true },
];

/** Every element that carries the glint: each must be a bone (no element inside it). */
const glinting = (root: ParentNode) => [...root.querySelectorAll('.acc-viz-skeleton, .acc-viz-glint')];

/** The words a sighted person sees in `root`: its text outside the screen-reader-only spans. */
const visibleText = (root: Element) => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let text = '';
  for (let node = walker.nextNode(); node; node = walker.nextNode()) if (!node.parentElement?.closest('.sr-only')) text += node.textContent ?? '';
  return text.trim();
};

afterEach(cleanup);

describe('PageLoading shapes', () => {
  it('shows no words by default: nothing on screen, the status named for a screen reader', () => {
    const { container } = render(<PageLoading id="l" label={ADK_PAGE_LOADING} nested />);
    const status = container.querySelector('[role="status"]')!;
    expect(status.getAttribute('aria-label')).toBe(ADK_PAGE_LOADING);
    expect(status.getAttribute('data-page-loading')).toBe('none');
    expect(visibleText(status)).toBe('');
    expect(status.querySelector('.sr-only')!.textContent).toBe(ADK_PAGE_LOADING);
    expect(container.querySelector('[data-page-loading-table], [data-page-loading-cards]')).toBeNull();
    expect(glinting(container)).toHaveLength(0);
  });

  it('draws the table it will be for the table shape: header labels, card, rows, a bone per cell', () => {
    const { container } = render(<PageLoading id="l" shape="table" table={{ title: ADK_EVAL_CASES, columns: COLUMNS, rows: 4 }} label={ADK_PAGE_LOADING} nested />);
    // No loading words over it: the title and header labels are the table's own.
    expect(visibleText(container.querySelector('[role="status"]')!)).not.toContain(ADK_PAGE_LOADING);
    const table = container.querySelector('[data-page-loading-table]')!;
    // The table pattern's frame: its title line, its section card, its header labels in the columns' order.
    expect(table.querySelector('[data-table-skeleton-section] h2')!.textContent).toBe(ADK_EVAL_CASES);
    expect(table.querySelector('[data-section-card]')).not.toBeNull();
    expect([...table.querySelectorAll('thead th')].map((th) => th.textContent)).toEqual([LABEL_NAME, ACC_HV2_COL_AGENT, ADK_EVAL_CASES]);
    // Rows of the kit's 48px cells, each cell's words one bone; a figure's bone stands at the cell's end.
    const rows = [...table.querySelectorAll('[data-table-skeleton-rows] > tr')];
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      const cells = [...row.children];
      expect(cells).toHaveLength(3);
      for (const cell of cells) expect(cell.querySelectorAll('[data-skeleton-bone]')).toHaveLength(1);
      expect(cells[2].className).toContain('text-right');
    }
    expect(container.querySelector('[data-page-loading-cards]')).toBeNull();
  });

  it('draws the view\'s own skeleton for the cards shape', () => {
    const { container } = render(<PageLoading id="l" shape="cards" skeleton={<SectionSkeleton id="s" title={ADK_EVAL_CASES} rows={2} />} label={ADK_PAGE_LOADING} nested />);
    const cards = container.querySelector('[data-page-loading-cards]')!;
    expect(cards.querySelector('[data-section-skeleton] h2')!.textContent).toBe(ADK_EVAL_CASES);
    expect(cards.querySelector('[data-section-card]')).not.toBeNull();
    expect(container.querySelector('[data-page-loading-table]')).toBeNull();
  });

  it('holds a canvas\'s block empty, with no words and no drawn node', () => {
    const { container } = render(<PageLoading id="l" shape="canvas" label={ADK_GRAPH_LOADING} />);
    const status = container.querySelector('[role="status"]')!;
    expect(status.getAttribute('data-page-loading')).toBe('canvas');
    expect(status.getAttribute('aria-label')).toBe(ADK_GRAPH_LOADING);
    expect(visibleText(status)).toBe('');
    expect(container.querySelector('[data-page-loading-table], [data-page-loading-cards]')).toBeNull();
    expect(glinting(container)).toHaveLength(0);
  });

  it('waits before it shows, so a quick read flashes nothing', () => {
    const shapes = [
      <PageLoading key="none" id="l-none" label={ADK_PAGE_LOADING} nested />,
      <PageLoading key="table" id="l-table" shape="table" table={{ columns: COLUMNS }} label={ADK_PAGE_LOADING} nested />,
      <PageLoading key="cards" id="l-cards" shape="cards" skeleton={<SectionSkeleton id="s" />} label={ADK_PAGE_LOADING} nested />,
      <PageLoading key="canvas" id="l-canvas" shape="canvas" label={ADK_PAGE_LOADING} />,
    ];
    for (const node of shapes) {
      const { container } = render(node);
      expect(container.querySelector('.acc-loading-wait')).toBeTruthy();
      cleanup();
    }
  });
});

describe('[skeleton bones] the glint runs on bones only, never across a block', () => {
  const owners: [string, React.ReactElement][] = [
    ['TableSkeleton', <TableSkeleton key="t" id="t" title={ADK_EVAL_CASES} columns={[...COLUMNS, { key: 'select', label: '', name: LABEL_NAME, fixed: 44, bone: 'box' }]} />],
    ['SectionSkeleton', <SectionSkeleton key="s" id="s" title={ADK_EVAL_CASES} />],
    ['StatusGridSkeleton', <StatusGridSkeleton key="g" titles={[ADK_EVAL_CASES, null, null]} footerRows={2} />],
    ['HoverSkeleton', <HoverSkeleton key="h" rows={3} bullets />],
    ['HoverSkeleton rows', <HoverSkeleton key="hr" rows={3} />],
    ['VizSkeleton bars', <VizSkeleton key="vb" kind="bars" height={80} label={ADK_PAGE_LOADING} />],
    ['VizSkeleton line', <VizSkeleton key="vl" kind="line" height={32} label={ADK_PAGE_LOADING} />],
    ['VizSkeletonPill', <VizSkeletonPill key="p" />],
    ['SkeletonLine', <SkeletonLine key="l" className="body-medium" width={80} />],
    ['SkeletonLines', <SkeletonLines key="ls" className="body-medium" />],
    ['CardStackSkeleton', <CardStackSkeleton key="cs" />],
    ['PanelEntryRowSkeleton', <PanelEntryRowSkeleton key="pe" />],
    ['PageLoading table', <PageLoading key="pl" id="pl" shape="table" table={{ columns: COLUMNS }} label={ADK_PAGE_LOADING} nested />],
  ];

  it.each(owners)('%s: every glinting element is a leaf', (_name, node) => {
    const { container } = render(node);
    const marks = glinting(container);
    expect(marks.length).toBeGreaterThan(0);
    for (const mark of marks) expect(mark.children).toHaveLength(0);
  });

  it('a skeleton\'s frame never glints: the table, its card, its header and its rows carry no glint', () => {
    const { container } = render(<TableSkeleton id="t" columns={COLUMNS} />);
    for (const el of container.querySelectorAll('table, thead, tbody, tr, th, td, [data-section-card]')) {
      expect(el.classList.contains('acc-viz-skeleton')).toBe(false);
    }
  });

  it('a bone is decorative and keeps the line it stands in', () => {
    const { container } = render(<SkeletonBone width={40} />);
    const bone = container.querySelector('[data-skeleton-bone]')!;
    expect(bone.getAttribute('aria-hidden')).toBe('true');
    expect((bone as HTMLElement).style.height).toBe('0.8em');
  });

  // Only the bone owners write the glint's class: every other file draws its bones through them, so no host can put the
  // glint on a block again.
  const BONE_OWNERS = new Set(['ui/feedback/Skeleton.tsx', 'ui/shared/dataviz/VizParts.tsx']);
  const files = sourcePaths(ROOT, { ext: /\.tsx?$/ }).filter((abs) => !abs.includes('__tests__'));

  it('finds the source files', () => {
    expect(files.length).toBeGreaterThan(100);
  });

  it('no file outside the bone owners writes the glint class', () => {
    const offenders = files
      .map((abs) => path.relative(ROOT, abs).split(path.sep).join('/'))
      .filter((rel) => !BONE_OWNERS.has(rel))
      .filter((rel) => /['"`\s]acc-viz-(skeleton|glint)['"`\s]/.test(readSource(path.join(ROOT, rel)).replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '')));
    expect(offenders).toEqual([]);
  });
});

describe('the graph and the playground canvas never load in a table shape', () => {
  const files = sourcePaths(ROOT, { ext: /\.tsx$/ }).filter((abs) => {
    const rel = path.relative(ROOT, abs).split(path.sep).join('/');
    return (rel.startsWith('features/inspector/graph/') || rel.startsWith('features/playground/canvas/')) && !rel.includes('__tests__');
  });

  it('finds the canvas files', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files.map((f) => [path.relative(ROOT, f), f]))('%s', (_rel, abs) => {
    const src = readSource(abs);
    expect(src).not.toMatch(/<PageLoading\b[^>]*shape="(table|cards)"/);
    expect(src).not.toMatch(/shape: '(table|cards)'/);
  });
});
