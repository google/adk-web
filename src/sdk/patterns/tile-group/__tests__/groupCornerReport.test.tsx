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

// The corner audit says what it read (`patternCornerReport`): groups, frames read, groups it could not read, and the
// same issues as `patternCornerIssues`. A group that gives no frame is unread, never a silent pass (Nov 24: the
// gallery's Key metrics demo gave 0 frames and printed "pass"). And it reads the connected groups a host frames
// (`frame="host"`) and the board (`form="board"`), which draw no frame part: an agent's Overview, the harness overview,
// the Agent Monitoring board. In jsdom with stubbed boxes and radii, as `groupCornerLayout.test.tsx`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GROUP_CORNERS, GROUP_GAP_PX, GROUP_INNER_PX, GROUP_OUTER_PX } from '../../../core/groups/groupCorners.ts';
import { BOARD_WIDE, boardOuterCorners, boardRowsOf, type BoardWidth } from '../../connected-cards/board.ts';
import { patternCornerIssues, patternCornerReport } from '../groupCornerAudit.ts';

const PROPERTY = { ss: 'border-start-start-radius', se: 'border-start-end-radius', es: 'border-end-start-radius', ee: 'border-end-end-radius' } as const;
const W = 300;
const H = 120;

const boxes = new Map<Element, DOMRect>();
const radii = new Map<Element, Record<string, string>>();
const rect = (left: number, top: number, width: number, height: number) =>
  ({ x: left, y: top, left, top, width, height, right: left + width, bottom: top + height, toJSON: () => ({}) }) as DOMRect;

/** Stubs an element's box and its four radii from a corner word (`o` the card corner, `i` UI kit small). */
function draw(el: Element, box: DOMRect, word: string): void {
  boxes.set(el, box);
  radii.set(el, Object.fromEntries(GROUP_CORNERS.map((key, i) => [PROPERTY[key], `${word[i] === 'o' ? GROUP_OUTER_PX : GROUP_INNER_PX}px`])));
}

/** The corner classes `ctx.corners` gives a host for a corner word. */
const cornerClasses = (word: string) => GROUP_CORNERS.map((key, i) => `rounded-${key}-${word[i] === 'o' ? 'card' : 'small'}`).join(' ');

const el = (tag: string, attrs: Record<string, string> = {}, ...children: Element[]) => {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  node.append(...children);
  return node;
};

/** A Key metrics group as `MetricGrid` draws it: one cell per card, side by side. */
function metricRow(words: readonly string[]): Element {
  const ul = el('ul', { 'data-sdk-pattern': 'metric-grid' });
  words.forEach((word, i) => {
    const card = el('div', { id: `m${i}`, 'data-acc-status-frame': '', 'data-acc-status-size': 'm' });
    ul.append(el('li', { 'data-sdk-part': 'metric-grid-cell' }, card));
    draw(card, rect(i * (W + GROUP_GAP_PX), 0, W, H), word);
  });
  document.body.append(ul);
  return ul;
}

/** A connected group's root and its slots, as `ConnectedCards` draws them. */
const columnsRoot = (variant: 'host' | 'board') => el('div', { role: 'list', 'data-sdk-pattern': 'connected-cards', 'data-sdk-variant': variant, 'data-acc-columns': '' });
const slot = (key: string, ...children: Element[]) => el('div', { role: 'listitem', 'data-acc-col': key, 'data-sdk-part': 'connected-cards-card' }, ...children);

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return boxes.get(this) ?? rect(0, 0, 0, 0);
  });
  const real = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((node: Element, pseudo?: string | null) => {
    const own = radii.get(node);
    if (!own) return real(node, pseudo);
    return { direction: 'ltr', fontSize: '16px', getPropertyValue: (property: string) => own[property] ?? '' } as unknown as CSSStyleDeclaration;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  boxes.clear();
  radii.clear();
  document.body.innerHTML = '';
});

describe('patternCornerReport: what the corner audit read', () => {
  it('a group with frames: one group, every frame read, none unread, no issue', () => {
    metricRow(['oioi', 'iiii', 'ioio']);
    expect(patternCornerReport(document, 'metric-grid')).toEqual({ groups: 1, frames: 3, unread: 0, issues: [] });
  });

  it('a group whose children are not frames is unread, and gives no issue', () => {
    document.body.append(el('div', { 'data-sdk-pattern': 'tile-group' }, el('div', { class: 'rounded-card' })));
    expect(patternCornerReport(document, 'tile-group')).toEqual({ groups: 1, frames: 0, unread: 1, issues: [] });
  });

  it('an empty group is not unread', () => {
    document.body.append(el('div', { 'data-sdk-pattern': 'tile-group' }));
    expect(patternCornerReport(document, 'tile-group')).toEqual({ groups: 1, frames: 0, unread: 0, issues: [] });
  });

  it('its issues are exactly patternCornerIssues on the same page', () => {
    metricRow(['oooo', 'iiii', 'ioio']);
    document.body.append(el('div', { 'data-sdk-pattern': 'metric-grid' }, el('span')));
    const report = patternCornerReport(document, 'metric-grid');
    expect(report.issues).toEqual(patternCornerIssues(document, 'metric-grid'));
    expect(report.issues).toEqual([`#m0 se: wants inner ${GROUP_INNER_PX}px, computes ${GROUP_OUTER_PX}`, `#m0 ee: wants inner ${GROUP_INNER_PX}px, computes ${GROUP_OUTER_PX}`]);
    expect(report).toMatchObject({ groups: 2, frames: 3, unread: 1 });
  });
});

describe('patternCornerReport: groups a host frames, and the board', () => {
  /** Two host-framed columns side by side; the second as an agent's Overview draws it, the corner grip first. */
  function hostPair(words: readonly [string, string]): void {
    const root = columnsRoot('host');
    words.forEach((word, i) => {
      const card = el('section', { class: `flex-1 rounded-card ${cornerClasses(i === 0 ? 'oioi' : 'ioio')}` }, el('h3', { class: 'rounded-small' }));
      const grip = el('span', { 'data-acc-col-corner-grip': '', class: 'absolute end-4 top-4' }, el('button', { class: 'rounded-full' }));
      root.append(i === 0 ? slot('status', card) : slot('links', grip, card));
      draw(card, rect(i * (W + GROUP_GAP_PX), 0, W, H), word);
    });
    document.body.append(root);
  }

  it('reads each host card as its column’s frame: the outline takes the card corner, the seam small', () => {
    hostPair(['oioi', 'ioio']);
    expect(patternCornerReport(document, 'connected-cards')).toEqual({ groups: 1, frames: 2, unread: 0, issues: [] });
  });

  it('a host card that rounds its seam to the card corner fails, named by its column', () => {
    hostPair(['oioi', 'ooio']);
    expect(patternCornerReport(document, 'connected-cards')).toEqual({
      groups: 1,
      frames: 2,
      unread: 0,
      issues: [`column links section ss: wants inner ${GROUP_INNER_PX}px, computes ${GROUP_OUTER_PX}`],
    });
  });

  /**
   * A board as Agent Monitoring draws it: each slot holds the entrance wrapper, then the spot's fill that takes the
   * card's corners (`data-acc-col-corners`) over the card, or the card alone. Rows of mixed widths over 6 tracks, each
   * card's box from its row (a row's cards widen to fill it), its radii from `wrong` or else the board's own corners.
   */
  function board(widths: readonly BoardWidth[], wrong: Record<number, string> = {}): void {
    const rows = boardRowsOf(widths);
    const outer = boardOuterCorners(rows, widths.length);
    const root = columnsRoot('board');
    const { tracks: totalTracks, span } = BOARD_WIDE;
    const track = (W * 3 - GROUP_GAP_PX * (totalTracks - 1)) / totalTracks;
    rows.forEach((row, r) => {
      const used = row.reduce((sum, i) => sum + span[widths[i]], 0);
      let left = 0;
      for (const i of row) {
        const tracks = (span[widths[i]] * totalTracks) / used;
        const width = tracks * track + (tracks - 1) * GROUP_GAP_PX;
        const word = wrong[i] ?? GROUP_CORNERS.map((key) => (outer[i][key] ? 'o' : 'i')).join('');
        const card = el('div', { class: `flex-1 ${cornerClasses(word)}` });
        const frame = i % 2 === 0 ? el('div', { 'data-acc-col-corners': '', class: cornerClasses(word) }, card) : card;
        root.append(slot(`c${i}`, el('div', { class: 'flex flex-1 flex-col', 'data-board-width': widths[i] }, frame)));
        draw(frame, rect(left, r * (H + GROUP_GAP_PX), width, H), word);
        left += width + GROUP_GAP_PX;
      }
    });
    document.body.append(root);
  }

  it('a board of two rows with mixed widths: the rectangle’s four corners take the card corner, every other one small', () => {
    board(['full', 'half', 'half', 'third', 'third', 'third']);
    expect(patternCornerReport(document, 'connected-cards')).toEqual({ groups: 1, frames: 6, unread: 0, issues: [] });
  });

  it('on the board, the neighbors come from the boxes: a half card rounded as if it closed the board fails at its seams', () => {
    board(['half', 'half', 'third', 'third', 'third'], { 1: 'oooo' });
    expect(patternCornerReport(document, 'connected-cards').issues).toEqual([
      `column c1 div ss: wants inner ${GROUP_INNER_PX}px, computes ${GROUP_OUTER_PX}`,
      `column c1 div es: wants inner ${GROUP_INNER_PX}px, computes ${GROUP_OUTER_PX}`,
      `column c1 div ee: wants inner ${GROUP_INNER_PX}px, computes ${GROUP_OUTER_PX}`,
    ]);
  });
});
