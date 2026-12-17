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

import { afterEach, describe, expect, it, vi } from 'vitest';
import { bindStickyTableHeader } from '../stickyHeader.ts';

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

function makeTable(host: HTMLElement, id: string) {
  const frame = document.createElement('div');
  const scroller = document.createElement('div');
  const table = document.createElement('table');
  table.id = id;
  const thead = document.createElement('thead');
  table.append(thead);
  scroller.append(table);
  frame.append(scroller);
  host.append(frame);
  return { frame, scroller, table, thead };
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('core/lists/stickyHeader', () => {
  it('batches multiple tables on one vertical scroller with a single host rect read per scroll and skips unchanged DOM writes', () => {
    const host = document.createElement('div');
    host.id = 'shared-host';
    host.style.overflowY = 'auto';
    document.body.append(host);

    const a = makeTable(host, 'table-a');
    const b = makeTable(host, 'table-b');

    let topA = 200;
    let topB = 900;
    const hostRectSpy = vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(rect(50, 900));
    vi.spyOn(a.table, 'getBoundingClientRect').mockImplementation(() => rect(topA, 1200));
    vi.spyOn(a.thead, 'getBoundingClientRect').mockImplementation(() => rect(topA, 48));
    vi.spyOn(b.table, 'getBoundingClientRect').mockImplementation(() => rect(topB, 1200));
    vi.spyOn(b.thead, 'getBoundingClientRect').mockImplementation(() => rect(topB, 48));

    const bindA = bindStickyTableHeader({ frame: a.frame, scroller: a.scroller, inCard: true, isOverflowingX: () => false });
    const bindB = bindStickyTableHeader({ frame: b.frame, scroller: b.scroller, inCard: true, isOverflowingX: () => true });

    hostRectSpy.mockClear();
    const setAttrSpy = vi.spyOn(a.frame, 'setAttribute');

    // Scroll once: host rect is read ONCE for both tables.
    topA = -120;
    topB = 580;
    host.dispatchEvent(new Event('scroll'));

    expect(hostRectSpy).toHaveBeenCalledTimes(1);
    expect(a.frame.hasAttribute('data-acc-stuck')).toBe(true);
    expect(b.frame.hasAttribute('data-acc-stuck')).toBe(false);
    expect(setAttrSpy).toHaveBeenCalledTimes(1);

    // Second scroll while table A remains stuck: zero redundant setAttribute calls on A.
    topA = -200;
    host.dispatchEvent(new Event('scroll'));
    expect(hostRectSpy).toHaveBeenCalledTimes(2);
    expect(setAttrSpy).toHaveBeenCalledTimes(1);

    // Unbind both tables: shared scroll listener detaches cleanly.
    bindA.destroy();
    bindB.destroy();
    hostRectSpy.mockClear();
    host.dispatchEvent(new Event('scroll'));
    expect(hostRectSpy).toHaveBeenCalledTimes(0);
  });
});
