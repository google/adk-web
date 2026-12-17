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

// Guards Card as table: the entire container card is the table, and it is the only table style. Every table that is a section card's body is Card as table: `AdkScrollX` spans the card edge to edge and
// index.css draws the header row and its 15px labels (no band and no line), the
// rows' reach, the pulls to the card's top and bottom, and the card's one-tone border and clip. A table outside a section
// card, or inside another table, keeps its frame. No switch is left: no gear row, no `?tables=` link, no stored style.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { ScrollX } from '../../../../platform/shared/PageFrame.tsx';
import { SectionCard } from '../../calm/SectionCard.tsx';
import { LABEL_AGENT as ACC_O24_LIST_COL_AGENT } from '../../../../copy.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const INDEX_CSS = fs.readFileSync(path.resolve(HERE, '../../../../../index.css'), 'utf8');
const BLOCK = INDEX_CSS.slice(INDEX_CSS.indexOf('/* [card table]'), INDEX_CSS.indexOf('/* [/card table] */'));

const Table: React.FC<{ id: string }> = ({ id }) => (
  <ScrollX>
    <table id={id}>
      <thead>
        <tr>
          <th>{ACC_O24_LIST_COL_AGENT}</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>billing_assistant</td>
        </tr>
      </tbody>
    </table>
  </ScrollX>
);

/** The frame `AdkScrollX` draws around a table, and its scroller. */
const frameOf = (id: string) => {
  const frame = document.getElementById(id)!.parentElement!.parentElement!;
  return { frame, scroller: frame.firstElementChild as HTMLElement };
};

afterEach(cleanup);

describe('Card as table, the one style since 2026-11-06', () => {
  it('makes a section card’s table the card: the 24px frame and the mark', () => {
    render(
      <SectionCard id="card">
        <Table id="t" />
      </SectionCard>,
    );
    const { frame, scroller } = frameOf('t');
    expect(frame.hasAttribute('data-acc-table-card')).toBe(true);
    // The frame and the scroller trade the card's 16px plus its room's 8px, so the table keeps its place and width.
    expect(frame.className).toContain('-mx-6');
    expect(frame.className).not.toContain('-mx-2');
    expect(scroller.className).toContain('px-6');
    expect(scroller.className).not.toContain('px-2');
  });

  it('leaves a table outside a section card, or inside another table, as it is', () => {
    render(
      <>
        <Table id="loose" />
        <SectionCard id="card">
          <ScrollX>
            <div>
              <Table id="nested" />
            </div>
          </ScrollX>
        </SectionCard>
      </>,
    );
    expect(frameOf('loose').frame.hasAttribute('data-acc-table-card')).toBe(false);
    expect(frameOf('nested').frame.hasAttribute('data-acc-table-card')).toBe(false);
    expect(document.querySelectorAll('[data-acc-table-card]')).toHaveLength(1);
  });

  it('sizes the header, draws the reach, the pulls and the frame in index.css', () => {
    expect(BLOCK.length).toBeGreaterThan(0);
    // The header row: the label's box 20px under the table's top edge, its 20px line, 12px under it, on the card's own
    // fill with nothing under it (the same background color and no bottom border): the scroller paints no band and no line.
    expect(BLOCK).toMatch(/\[data-acc-table-card\] \{\s*--acc-table-head-top: 20px;\s*--acc-table-band: calc\(var\(--acc-table-head-top\) \+ var\(--Line-height-Body-M-emphasized, 20px\) \+ 12px\);\s*\}/);
    expect(BLOCK).not.toMatch(/background-image|linear-gradient|surface-dim/);
    // In a table and in a grid table the header cell pads its own top, so a column's resize edge spans the whole row, and
    // its grip's one-line slot comes down with the label.
    expect(BLOCK).toMatch(/> table > thead > tr > th \{\s*height: var\(--acc-table-band\);\s*padding-block: var\(--acc-table-head-top\) 12px;\s*vertical-align: top;\s*\}/);
    expect(BLOCK).toContain("> [role='table'] > [role='row']:first-child { height: var(--acc-table-band); }");
    expect(BLOCK).toContain("> [role='table'] > [role='row']:first-child > [role='columnheader'] { padding-top: var(--acc-table-head-top); }");
    expect(BLOCK).toContain('[data-acc-table-card] [data-col-resize] { padding-top: var(--acc-table-head-top); }');
    // A table pulled to the card's top starts inside the card's 1px border: 19px of padding keeps the label 20px from the
    // card's edge.
    expect(BLOCK).toMatch(/:first-child \{ margin-top: -31px; --acc-table-head-top: calc\(20px - 1px\); \}/);
    // A lit row reaches the card's edges, square.
    expect(BLOCK).toMatch(/tr\.acc-tr > :is\(td, th\):first-child::after \{\s*inset-inline-start: -24px;\s*border-start-start-radius: 0;\s*border-end-start-radius: 0;/);
    expect(BLOCK).toMatch(/tr\.acc-tr > :is\(td, th\):last-child::after \{\s*inset-inline-end: -24px;\s*border-start-end-radius: 0;\s*border-end-end-radius: 0;/);
    expect(BLOCK).toMatch(/\[data-acc-table-card\] \.acc-grid-row \{[^}]*margin-inline: -24px;[^}]*padding-inline: 24px;[^}]*border-radius: 0;/);
    // The pulls to the card's top and bottom (the room's 24px plus the scroller's 8px, less the card's 1px border).
    expect(BLOCK).toMatch(/\[data-section-card\] > div > \[data-acc-table-card\]:first-child,[\s\S]*?\{ margin-top: -31px; /);
    expect(BLOCK).toMatch(/\[data-section-card\] > div > \[data-acc-table-card\]:last-child,[\s\S]*?\{ margin-bottom: -31px; \}/);
    // The labels are Emphasized Body M, 15/20, the sort button's own type included.
    expect(BLOCK).toMatch(/> thead > tr > th \[data-acc-head\],[\s\S]*?font-size: var\(--Font-size-Body-M-emphasized, 15px\);\s*line-height: var\(--Line-height-Body-M-emphasized, 20px\);/);
    expect(BLOCK).toContain("> [role='table'] > [role='row']:first-child [data-acc-head] {");
    // The card's edge is one real border over its own fill, one tone along the band and the rows (so the header's
    // border never looks disconnected from the rest of the table), with no ring and no overlay.
    expect(BLOCK).toMatch(
      /\[data-section-card\]:has\(\[data-acc-table-card\]\) \{\s*overflow: clip;\s*border: 1px solid var\(--acc-card-edge\);\s*padding: 15px;\s*box-shadow: none;\s*\}/,
    );
    expect(BLOCK).not.toContain('[data-section-card]:has([data-acc-table-card])::after');
  });

  it('leaves no Table style switch behind: no store, no link, no gear row, no copy', () => {
    const SRC = path.resolve(HERE, '../../../..');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (e.name !== '__tests__' && e.name !== 'node_modules') walk(p);
        } else if (/\.(ts|tsx)$/.test(e.name)) files.push(p);
      }
    };
    walk(SRC);
    const hits = files.filter((f) => /accTableStyle|acc\.nov4\.tableStyle|get\(['"]tables['"]\)|ACC_TABLE_STYLE_|useAccTableStyle/.test(fs.readFileSync(f, 'utf8')));
    expect(hits.map((f) => path.relative(SRC, f))).toEqual([]);
  });
});
