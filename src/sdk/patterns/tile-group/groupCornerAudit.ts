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


/**
 * The corner check a treatment fact can't state (review wave2-xfamily XG-12): in a connected group, every corner on the
 * group's outline takes the card corner and every corner where two cards meet takes UI kit small. A fact reads one value
 * of one element, so it can say a radius is one of the two tokens, but not which one this corner needs; a group that
 * rounds every corner to the card corner passes it.
 *
 * In a browser it reads the layout: a corner is an inner one when another card of the group sits against one of its two
 * sides (within three seams), else an outer one, and it compares the computed logical radius with the token, scaled by
 * the root font size and the corner extent. In jsdom (no layout) it reads the cards' `data-sdk-corners` word against
 * their corner classes (`rounded-ss-card`, `rounded-es-small`, ...). The tile group, the card stack, the Key metrics grid
 * and the connected columns all run it in their tests, and the browser runner can run it on any page.
 */
import { GROUP_CORNERS, GROUP_GAP_PX, GROUP_INNER_PX, GROUP_OUTER_PX, type GroupCorners } from '../../core/groups/groupCorners.ts';

type Corner = keyof GroupCorners;

/** CSS logical radius property per corner key. */
const PROPERTY: Readonly<Record<Corner, string>> = {
  ss: 'border-start-start-radius',
  se: 'border-start-end-radius',
  es: 'border-end-start-radius',
  ee: 'border-end-end-radius',
};

const scaleOf = (doc: Document): number => {
  const style = doc.defaultView?.getComputedStyle(doc.documentElement);
  const size = parseFloat(style?.fontSize ?? '');
  const extent = parseFloat(style?.getPropertyValue('--acc-corner-extent') ?? '');
  return (Number.isFinite(size) && size > 0 ? size / 16 : 1) * (Number.isFinite(extent) && extent > 0 ? extent : 1);
};

/** A frame's name in an issue: its id, its part, the connected column it frames (a host's card), or its tag. */
const describeEl = (el: Element): string => {
  if (el.id) return `#${el.id}`;
  const part = el.getAttribute('data-sdk-part');
  if (part) return part;
  const column = el.closest('[data-acc-col]')?.getAttribute('data-acc-col');
  return column ? `column ${column} ${el.tagName.toLowerCase()}` : el.tagName.toLowerCase();
};

/** The corners each frame needs from where the others sit (browser layout); null when nothing has a box (jsdom). */
function cornersByLayout(frames: readonly Element[], rtl: boolean, joined: readonly Element[]): GroupCorners[] | null {
  const rects = frames.map((el) => el.getBoundingClientRect());
  if (rects.every((r) => r.width === 0 && r.height === 0)) return null;
  const joinedRects = joined.map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
  const reach = GROUP_GAP_PX * 3;
  const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0) > 1;
  return rects.map((r, i) => {
    const others = [...rects.filter((_, j) => j !== i), ...joinedRects];
    const above = others.some((o) => o.bottom <= r.top + 1 && r.top - o.bottom < reach && overlap(r.left, r.right, o.left, o.right));
    const below = others.some((o) => o.top >= r.bottom - 1 && o.top - r.bottom < reach && overlap(r.left, r.right, o.left, o.right));
    const left = others.some((o) => o.right <= r.left + 1 && r.left - o.right < reach && overlap(r.top, r.bottom, o.top, o.bottom));
    const right = others.some((o) => o.left >= r.right - 1 && o.left - r.right < reach && overlap(r.top, r.bottom, o.top, o.bottom));
    const start = rtl ? right : left;
    const end = rtl ? left : right;
    return { ss: !above && !start, se: !above && !end, es: !below && !start, ee: !below && !end };
  });
}

/** The corners a frame's `data-sdk-corners` word names (`o` outer, `i` inner, in ss se es ee order), or null. */
function cornersByWord(el: Element): GroupCorners | null {
  const word = el.getAttribute('data-sdk-corners');
  if (!word || !/^[oi]{4}$/.test(word)) return null;
  const out = {} as GroupCorners;
  GROUP_CORNERS.forEach((key, i) => {
    out[key] = word[i] === 'o';
  });
  return out;
}

/**
 * Every corner of the group's cards that has the wrong token, as `"<card> <corner>: wants outer|inner, <found>"`.
 * `frames` are the elements that draw the card corners (a tile, a stack card, a Key metrics card, a column's frame).
 * `joined` are cards that join the group by its seam but are not checked here: a connected group's lead card over its
 * columns, a closing card that sits beside a Key metrics grid rather than in it. They count as neighbors. (A tail inside
 * the grid, `metric-grid-tail`, is one of the `frames`.)
 */
export function groupCornerIssues(frames: readonly Element[], joined: readonly Element[] = []): string[] {
  if (frames.length === 0) return [];
  const doc = frames[0].ownerDocument;
  const rtl = doc.defaultView?.getComputedStyle(frames[0]).direction === 'rtl';
  const byLayout = cornersByLayout(frames, rtl, joined);
  const issues: string[] = [];
  if (byLayout) {
    const scale = scaleOf(doc);
    frames.forEach((el, i) => {
      const style = doc.defaultView?.getComputedStyle(el);
      for (const key of GROUP_CORNERS) {
        const want = byLayout[i][key] ? GROUP_OUTER_PX : GROUP_INNER_PX;
        const got = parseFloat(style?.getPropertyValue(PROPERTY[key]) ?? '');
        if (!(Math.abs(got - want * scale) < 0.5)) issues.push(`${describeEl(el)} ${key}: wants ${byLayout[i][key] ? 'outer' : 'inner'} ${want * scale}px, computes ${Number.isFinite(got) ? got : 'none'}`);
      }
    });
    return issues;
  }
  // No layout (jsdom): the word each card carries against its corner classes.
  for (const el of frames) {
    const want = cornersByWord(el);
    if (!want) continue;
    for (const key of GROUP_CORNERS) {
      const token = want[key] ? 'card' : 'small';
      if (!el.classList.contains(`rounded-${key}-${token}`)) issues.push(`${describeEl(el)} ${key}: wants rounded-${key}-${token}`);
    }
  }
  return issues;
}

/**
 * The group's own frames, by pattern: the elements that draw each card's corners. A Key metrics group's frames are its
 * cells' cards and the card that closes the cluster (the tail, `metric-grid-tail`), which sits in the grid as one more
 * piece; `patternCornerIssues` finds them per piece as `MetricGrid` does (`framesOf`), since a host may leave its cards
 * unmarked.
 */
export const GROUP_FRAME_SELECTOR: Readonly<Record<'tile-group' | 'card-stack' | 'metric-grid' | 'connected-cards', string>> = {
  'tile-group': '[data-sdk-part="tile-group-tile"]',
  'card-stack': '[data-sdk-part="card-stack-item"], [data-sdk-part="card-stack-show-more-card"]',
  'metric-grid': '[data-sdk-part="metric-grid-cell"] [data-acc-status-size], [data-sdk-part="metric-grid-tail"] [data-acc-cluster-tail]',
  'connected-cards': '[data-sdk-part="connected-cards-frame"]',
};

/** A Key metrics piece (a cell or the tail): its pattern part on the grid's item. */
const METRIC_PIECE = '[data-sdk-part="metric-grid-cell"], [data-sdk-part="metric-grid-tail"]';

/**
 * The element that draws a Key metrics piece's corners, as `MetricGrid`'s `frameOf` finds it: the card a host marks (a
 * status card's frame, the section card that closes the cluster), else a status card, else the piece's first child (a
 * host's own card, like the gallery's).
 */
const metricFrameOf = (piece: Element): Element | null =>
  piece.querySelector('[data-acc-status-frame], [data-acc-cluster-tail]') ?? piece.querySelector('[data-acc-status-size]') ?? piece.firstElementChild;

/** A connected column's slot: one per card, whoever draws the card's frame. */
const COLUMN_SLOT = '[data-sdk-part="connected-cards-card"]';
/** A group corner class at any breakpoint (`rounded-ss-card`, `lg:rounded-ee-small`): what `ctx.corners` gives a host. */
const GROUP_CORNER_CLASS = /(?:^|:)rounded-(?:ss|se|es|ee)-(?:card|small)$/;

/**
 * The element that draws a connected column's corners. Columns the pattern frames (`frame="section"`) carry the
 * `connected-cards-frame` part. A host-framed group (`frame="host"`, root variant `host`) and the board (variant
 * `board`) draw no frame part: the host's card takes `ctx.corners`. So, per slot, as the Key metrics path does: the frame
 * part, else the card a host marks (a spot's fill that takes the card's corners, `data-acc-col-corners`), else the
 * outermost element with a group corner class, else the slot's section card, else its card (the first child that is not
 * the corner grip, as `ConnectedCards`' `cardIn` finds it). A host that drops `ctx.corners` falls to its card, which
 * then shows its wrong corners rather than nothing.
 */
function columnFrameOf(slot: Element, own: (el: Element) => boolean): Element | null {
  const first = (selector: string) => [...slot.querySelectorAll(selector)].find(own) ?? null;
  return (
    first(GROUP_FRAME_SELECTOR['connected-cards']) ??
    first('[data-acc-col-corners]') ??
    [...slot.querySelectorAll('[class]')].find((el) => own(el) && [...el.classList].some((c) => GROUP_CORNER_CLASS.test(c))) ??
    first('[data-section-card]') ??
    [...slot.children].find((child) => !child.hasAttribute('data-acc-col-corner-grip')) ??
    null
  );
}

/**
 * The frames of one group root: every piece of a Key metrics grid, the tail included; every column of a connected group,
 * host-framed or a board included; the selector's matches otherwise.
 */
function framesOf(root: Element, pattern: keyof typeof GROUP_FRAME_SELECTOR): Element[] {
  const own = (el: Element) => el.closest(`[data-sdk-pattern="${pattern}"]`) === root;
  if (pattern === 'connected-cards') {
    return [...root.querySelectorAll(COLUMN_SLOT)]
      .filter(own)
      .map((slot) => columnFrameOf(slot, own))
      .filter((el): el is Element => el !== null);
  }
  if (pattern !== 'metric-grid') return [...root.querySelectorAll(GROUP_FRAME_SELECTOR[pattern])].filter(own);
  return [...root.querySelectorAll(METRIC_PIECE)]
    .filter(own)
    .map(metricFrameOf)
    .filter((el): el is Element => el !== null);
}

/** The cards that join a group from outside its root: a connected group's lead, a Key metrics cluster's tail. */
function joinedOf(root: Element): Element[] {
  const lead = root.closest('[data-acc-columns-group]')?.querySelector(':scope > [data-acc-columns-lead] > *');
  const cluster = root.closest('[data-acc-status-cluster]');
  const tail = cluster ? [...cluster.children].filter((child) => !child.contains(root)) : [];
  return [...(lead ? [lead] : []), ...tail];
}

/** What the audit read of every group of `pattern` inside `scope`, and what it found. */
export interface PatternCornerReport {
  /** Group roots found. */
  groups: number;
  /** Frames read over all groups. */
  frames: number;
  /** Groups with at least one element child and no frame: the audit is blind there (an empty group is not unread). */
  unread: number;
  /** Exactly `patternCornerIssues`. */
  issues: string[];
}

/**
 * `patternCornerIssues` with what it read. A group with no frame has nothing to compare and gives no issue, so a list of
 * issues alone can't tell a pass from a check that read nothing (Nov 24: the gallery's Key metrics demo gave 0 frames
 * and printed "pass"). One walk serves both functions, so they cannot disagree.
 */
export function patternCornerReport(scope: ParentNode, pattern: keyof typeof GROUP_FRAME_SELECTOR): PatternCornerReport {
  const report: PatternCornerReport = { groups: 0, frames: 0, unread: 0, issues: [] };
  for (const root of scope.querySelectorAll(`[data-sdk-pattern="${pattern}"]`)) {
    const frames = framesOf(root, pattern);
    report.groups += 1;
    report.frames += frames.length;
    if (frames.length === 0 && root.firstElementChild) report.unread += 1;
    report.issues.push(...groupCornerIssues(frames, joinedOf(root)));
  }
  return report;
}

/** `groupCornerIssues` for every group of `pattern` inside `scope`. */
export function patternCornerIssues(scope: ParentNode, pattern: keyof typeof GROUP_FRAME_SELECTOR): string[] {
  return patternCornerReport(scope, pattern).issues;
}
