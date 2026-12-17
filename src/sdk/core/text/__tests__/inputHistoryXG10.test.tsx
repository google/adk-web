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

// The textarea edge rule on wrapped rows, and an unsent draft kept
// when the entries change while the person browses the history.
//
// jsdom lays nothing out, so the first part gives text a small monospace layout: each character is 10px wide, rows
// are 20px high, a row holds 10 characters, and words wrap whole at spaces (a space at a row's end hangs). Chromium
// evidence for the same cases is in the lane report.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { atTextEdge, createInputHistory, type HistoryDirection } from '../inputHistory.ts';

const PER_ROW = 10;
const ROW = 20;

/** The row of each character of `text`, wrapped greedily at spaces like `white-space: pre-wrap`. */
function rowsOf(text: string): number[] {
  const rows: number[] = [];
  let row = 0;
  let column = 0;
  const words = text.match(/\S+|\s/g) ?? [];
  for (const word of words) {
    if (word === '\n') {
      rows.push(row);
      row += 1;
      column = 0;
      continue;
    }
    if (word === ' ') {
      // A space hangs at the end of a full row.
      rows.push(row);
      column += 1;
      continue;
    }
    if (column > 0 && column + word.length > PER_ROW) {
      row += 1;
      column = 0;
    }
    for (let index = 0; index < word.length; index += 1) {
      if (column >= PER_ROW) {
        row += 1;
        column = 0;
      }
      rows.push(row);
      column += 1;
    }
  }
  return rows;
}

const saved = {
  range: Object.getOwnPropertyDescriptor(Range.prototype, 'getBoundingClientRect'),
  offsetTop: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetTop'),
};

beforeEach(() => {
  // A range over one character of a text node reports that character's row.
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value(this: Range) {
      const node = this.startContainer;
      const text = node.nodeType === Node.TEXT_NODE ? (node.textContent ?? '') : '';
      const row = rowsOf(text)[this.startOffset] ?? 0;
      return { top: row * ROW, bottom: row * ROW + ROW, left: 0, right: 10, width: 10, height: ROW, x: 0, y: row * ROW, toJSON: () => ({}) } as DOMRect;
    },
  });
  // The earlier measurement read a span's offsetTop after the text before it: give it the row where the span's
  // first word lands, the way a browser does, so both measurements meet the same layout.
  Object.defineProperty(HTMLElement.prototype, 'offsetTop', {
    configurable: true,
    get(this: HTMLElement) {
      const parent = this.parentElement;
      if (!parent || this.localName !== 'span') return 0;
      const before = [...parent.childNodes].slice(0, [...parent.childNodes].indexOf(this)).map((node) => node.textContent ?? '').join('');
      const all = before + (this.textContent ?? '');
      return (rowsOf(all)[before.length] ?? 0) * ROW;
    },
  });
});

afterEach(() => {
  if (saved.range) Object.defineProperty(Range.prototype, 'getBoundingClientRect', saved.range);
  else delete (Range.prototype as unknown as Record<string, unknown>).getBoundingClientRect;
  if (saved.offsetTop) Object.defineProperty(HTMLElement.prototype, 'offsetTop', saved.offsetTop);
  document.body.innerHTML = '';
});

function textarea(value: string): HTMLTextAreaElement {
  const el = document.createElement('textarea');
  Object.defineProperty(el, 'clientWidth', { configurable: true, get: () => PER_ROW * 10 });
  el.value = value;
  document.body.append(el);
  el.focus();
  return el;
}

function edgeAt(el: HTMLTextAreaElement, caret: number, direction: HistoryDirection): boolean {
  el.setSelectionRange(caret, caret);
  let result = false;
  const listen = (event: KeyboardEvent) => {
    result = atTextEdge(direction, event);
  };
  el.addEventListener('keydown', listen);
  el.dispatchEvent(new KeyboardEvent('keydown', { key: direction === 'up' ? 'ArrowUp' : 'ArrowDown', bubbles: true }));
  el.removeEventListener('keydown', listen);
  return result;
}

describe('review wave 2 xfamily XG-10, part 1: the edge rule on wrapped rows', () => {
  // "Please check abcdefgh" wraps as "Please " / "check " / "abcdefgh": rows 0, 1, 2.
  const VALUE = 'Please check abcdefgh';

  it('XG-10: a caret between a hanging space and a wrapped word is not at the bottom edge (it may show on either row)', () => {
    const el = textarea(VALUE);
    expect(rowsOf(VALUE)[12]).toBe(1);
    expect(rowsOf(VALUE)[13]).toBe(2);
    expect(edgeAt(el, 13, 'down')).toBe(false);
  });

  it('XG-10: a caret inside the last row is at the bottom edge; one on a middle row is at no edge', () => {
    const el = textarea(VALUE);
    expect(edgeAt(el, 16, 'down')).toBe(true);
    expect(edgeAt(el, 9, 'down')).toBe(false);
    expect(edgeAt(el, 9, 'up')).toBe(false);
    expect(edgeAt(el, 3, 'up')).toBe(true);
  });

  it('XG-10: a one-row text that fills its row is at both edges (no trailing character may wrap it)', () => {
    const el = textarea('abcdefghij');
    expect(edgeAt(el, 4, 'down')).toBe(true);
    expect(edgeAt(el, 4, 'up')).toBe(true);
  });

  it('a caret right after a newline sits on the row below it, unambiguously', () => {
    const el = textarea('first\nlast');
    expect(edgeAt(el, 6, 'down')).toBe(true);
    expect(edgeAt(el, 5, 'up')).toBe(true);
  });
});

describe('review wave 2 xfamily XG-10, part 2: the draft survives new entries while browsing', () => {
  function setup(entries: string[]) {
    const el = document.createElement('input');
    document.body.append(el);
    el.focus();
    let list = entries;
    const history = createInputHistory<string>({
      entries: () => list,
      read: () => el.value,
      write: (value) => {
        el.value = value;
      },
    });
    return {
      el,
      history,
      setEntries(next: string[]) {
        list = next;
      },
    };
  }

  it('XG-10: an entry added while a recalled one shows keeps the place; ArrowDown still returns the unsent draft', () => {
    const { el, history, setEntries } = setup(['old-1', 'old-2']);
    el.value = 'my important unsent draft';
    expect(history.step('up')).toBe(true);
    expect(el.value).toBe('old-2');
    setEntries(['old-1', 'old-2', 'old-3']);
    expect(history.position()).toEqual({ index: 1, count: 3, draft: false });
    expect(history.step('down')).toBe(true);
    expect(el.value).toBe('old-3');
    expect(history.step('down')).toBe(true);
    expect(el.value).toBe('my important unsent draft');
  });

  it('XG-10: the reviewer sequence (up, new entry, down, up, down) never loses the draft', () => {
    const { el, history, setEntries } = setup(['old-1', 'old-2']);
    el.value = 'my important unsent draft';
    history.step('up');
    setEntries(['old-1', 'old-2', 'old-3']);
    history.step('down');
    history.step('up');
    history.step('down');
    history.step('down');
    expect(el.value).toBe('my important unsent draft');
  });

  it('XG-10: entries trimmed at the front keep the recalled entry and an edit on another entry', () => {
    const { el, history, setEntries } = setup(['a', 'b', 'c']);
    el.value = 'draft';
    history.step('up');
    el.value = 'c edited';
    history.step('up');
    expect(el.value).toBe('b');
    setEntries(['b', 'c', 'd']);
    expect(history.position().index).toBe(0);
    history.step('down');
    expect(el.value).toBe('c edited');
  });

  it('XG-10: when the recalled entry is gone, the next step neither overwrites nor loses the draft', () => {
    const { el, history, setEntries } = setup(['a', 'b']);
    el.value = 'draft';
    history.step('up');
    expect(el.value).toBe('b');
    setEntries(['a']);
    expect(history.step('up')).toBe(true);
    expect(el.value).toBe('a');
    expect(history.step('down')).toBe(true);
    expect(el.value).toBe('draft');
  });
});
