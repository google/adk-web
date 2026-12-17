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

// The corner audit's layout path (the one a browser runs, `run-treatments.cjs`), in jsdom with stubbed boxes and radii:
// a Key metrics group's closing card (the tail, `metric-grid-tail`) sits in the grid as one more piece, and every corner
// that touches it is a seam. The forms a product screen draws: the tail across a row of its own under a full row, the
// tail beside a card in the last row, and the tail moved to another place. Before the tail counted, Manager Home's
// seam corners against it were read as outline corners (6 corners in 5 groups).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GROUP_CORNERS, GROUP_GAP_PX, GROUP_INNER_PX, GROUP_OUTER_PX } from '../../../core/groups/groupCorners.ts';
import { patternCornerIssues } from '../groupCornerAudit.ts';

const PROPERTY = { ss: 'border-start-start-radius', se: 'border-start-end-radius', es: 'border-end-start-radius', ee: 'border-end-end-radius' } as const;
const W = 300;
const H = 120;
const x = (column: number) => column * (W + GROUP_GAP_PX);
const y = (row: number) => row * (H + GROUP_GAP_PX);

/** A piece of the grid: a cell or the tail, its grid area (column, row, span) and its corner word (`o` outer, `i` inner). */
interface Piece {
  id: string;
  tail?: boolean;
  column: number;
  row: number;
  span?: number;
  corners: string;
}

const boxes = new Map<Element, DOMRect>();
const radii = new Map<Element, Record<string, string>>();
const rect = (left: number, top: number, width: number, height: number) =>
  ({ x: left, y: top, left, top, width, height, right: left + width, bottom: top + height, toJSON: () => ({}) }) as DOMRect;

/** Draws the grid as `MetricGrid` does: one `<li>` per piece, the tail's section card in its item, boxes and radii stubbed. */
function grid(pieces: readonly Piece[]): void {
  const cluster = document.createElement('div');
  cluster.setAttribute('data-acc-status-cluster', '');
  const ul = document.createElement('ul');
  ul.setAttribute('data-sdk-pattern', 'metric-grid');
  cluster.append(ul);
  for (const piece of pieces) {
    const li = document.createElement('li');
    li.setAttribute('data-sdk-part', piece.tail ? 'metric-grid-tail' : 'metric-grid-cell');
    const card = document.createElement('div');
    card.id = piece.id;
    if (piece.tail) card.setAttribute('data-acc-cluster-tail', '');
    else {
      card.setAttribute('data-acc-status-frame', '');
      card.setAttribute('data-acc-status-size', 'm');
    }
    li.append(card);
    ul.append(li);
    const box = rect(x(piece.column), y(piece.row), (piece.span ?? 1) * W + ((piece.span ?? 1) - 1) * GROUP_GAP_PX, H);
    boxes.set(li, box);
    boxes.set(card, box);
    radii.set(card, Object.fromEntries(GROUP_CORNERS.map((key, i) => [PROPERTY[key], `${piece.corners[i] === 'o' ? GROUP_OUTER_PX : GROUP_INNER_PX}px`])));
  }
  document.body.append(cluster);
}

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return boxes.get(this) ?? rect(0, 0, 0, 0);
  });
  const real = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element, pseudo?: string | null) => {
    const own = radii.get(el);
    if (!own) return real(el, pseudo);
    return { direction: 'ltr', fontSize: '16px', getPropertyValue: (property: string) => own[property] ?? '' } as unknown as CSSStyleDeclaration;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  boxes.clear();
  radii.clear();
  document.body.innerHTML = '';
});

describe('the corner audit, layout path: the tail of a Key metrics group is one of its frames', () => {
  it('a row of 3 cards and the tail across under them: every corner against the tail is a seam', () => {
    grid([
      { id: 'a', column: 0, row: 0, corners: 'oiii' },
      { id: 'b', column: 1, row: 0, corners: 'iiii' },
      { id: 'c', column: 2, row: 0, corners: 'ioii' },
      { id: 'tail', tail: true, column: 0, row: 1, span: 3, corners: 'iioo' },
    ]);
    expect(patternCornerIssues(document, 'metric-grid')).toEqual([]);
  });

  it('3 cards, then 1 card and the tail across 2: the last card and the tail share a seam', () => {
    grid([
      { id: 'a', column: 0, row: 0, corners: 'oiii' },
      { id: 'b', column: 1, row: 0, corners: 'iiii' },
      { id: 'c', column: 2, row: 0, corners: 'ioii' },
      { id: 'd', column: 0, row: 1, corners: 'iioi' },
      { id: 'tail', tail: true, column: 1, row: 1, span: 2, corners: 'iiio' },
    ]);
    expect(patternCornerIssues(document, 'metric-grid')).toEqual([]);
  });

  it('the tail moved first: it opens the group and the cards follow it', () => {
    grid([
      { id: 'tail', tail: true, column: 0, row: 0, span: 2, corners: 'oiii' },
      { id: 'a', column: 2, row: 0, corners: 'ioii' },
      { id: 'b', column: 0, row: 1, corners: 'iioi' },
      { id: 'c', column: 1, row: 1, corners: 'iiii' },
      { id: 'd', column: 2, row: 1, corners: 'iiio' },
    ]);
    expect(patternCornerIssues(document, 'metric-grid')).toEqual([]);
  });

  it('checks the tail’s own corners, and a card that rounds a seam against the tail to the card corner fails', () => {
    grid([
      { id: 'a', column: 0, row: 0, corners: 'oiii' },
      { id: 'b', column: 1, row: 0, corners: 'iiii' },
      { id: 'c', column: 2, row: 0, corners: 'iooi' },
      { id: 'd', column: 0, row: 1, corners: 'iioi' },
      { id: 'tail', tail: true, column: 1, row: 1, span: 2, corners: 'oiio' },
    ]);
    expect(patternCornerIssues(document, 'metric-grid')).toEqual([
      `#c es: wants inner ${GROUP_INNER_PX}px, computes ${GROUP_OUTER_PX}`,
      `#tail ss: wants inner ${GROUP_INNER_PX}px, computes ${GROUP_OUTER_PX}`,
    ]);
  });
});
