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


// The Key metrics owner's per-cell slots (review wave2-cards C-05, F1b request 8): a status mark at the title line's end
// that never takes the grip's slot, and a cell body the grid hands through, so a host such as the extension agent
// Overview keeps the owner's grip, reorder and Edit. Plus the guard that the Overview uses the owner and puts no track
// bar or pill button in a Key metrics cell (review wave2-sweep S1).
import fs from 'node:fs';
import path from 'node:path';
import { SRC } from '../../../../../test/sourceIndex.ts';
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { MOVE, StatusGrid } from '../StatusGrid.tsx';
import { GLIDE_ID } from '../../../../sdk/core/drag/dragPreview.ts';
import type { Status } from '../StatusCard.tsx';
import { checkTreatment } from '../../../../sdk/testing/treatment.ts';
import { metricGridTreatment } from '../../../../sdk/patterns/metric-grid/treatment.ts';
import { patternCornerIssues } from '../../../../sdk/patterns/tile-group/groupCornerAudit.ts';

afterEach(() => cleanup());

const statuses: Status[] = [
  { id: 'state', title: 'State', value: 'awake', detail: 'claude-code' },
  { id: 'attention', title: 'Attention', value: 'Flagged', detail: '1 approval waiting', mark: <span data-test-mark="" /> },
  {
    id: 'budget',
    title: 'Budget',
    value: '$6.42',
    detail: 'of $25.00',
    footer: { label: 'Model spend: $6.42 of $25.00', kind: 'list', rows: [{ label: 'Used', value: '26%' }, { label: 'Left', value: '$18.58' }] },
  },
  { id: 'pending', title: 'Loading', value: '', body: <span data-test-body="" /> },
];

describe('StatusGrid cell slots', () => {
  it('draws a mark at the title line end, beside the grip, never in its slot', () => {
    render(<StatusGrid statuses={statuses} onReorder={() => {}} maxColumns={3} />);
    const cell = document.getElementById('attention')!;
    const mark = cell.querySelector('[data-acc-status-mark]')!;
    expect(mark.querySelector('[data-test-mark]')).not.toBeNull();
    // The grip keeps its own corner; the mark sits in the head, outside it.
    const corner = cell.querySelector('[data-acc-status-corner]')!;
    expect(corner.querySelector('[data-acc-status-grip]')).not.toBeNull();
    expect(corner.contains(mark)).toBe(false);
    expect(mark.parentElement?.hasAttribute('data-acc-status-head')).toBe(true);
    // Every cell keeps one grip: the owner's reorder reaches the cell with a mark too.
    expect(document.querySelectorAll('[data-acc-status-grip]')).toHaveLength(statuses.length);
  });

  it('hands a cell body through, inside the cell, after its content', () => {
    render(<StatusGrid statuses={statuses} onReorder={() => {}} maxColumns={3} />);
    const cell = document.getElementById('pending')!;
    expect(cell.querySelector('[data-test-body]')).not.toBeNull();
  });

  it('keeps the owner contract and the corners by position with the slots in use', () => {
    render(<StatusGrid statuses={statuses} onReorder={() => {}} maxColumns={3} />);
    expect(checkTreatment(document.body, metricGridTreatment).failures.map((f) => f.id)).toEqual([]);
    // No layout in jsdom: the audit has no word to read on a Key metrics cell, so it finds nothing to fault.
    expect(patternCornerIssues(document, 'metric-grid')).toEqual([]);
  });
});

describe('the StatusGrid adapter API (C-12)', () => {
  it('names the glide a card plays by the SDK id, so a lookup by MOVE finds it', () => {
    expect(MOVE).toBe(GLIDE_ID);
  });
});

describe('the extension agent Overview uses the Key metrics owner (C-05, S1)', () => {
  const source = fs.readFileSync(path.join(SRC, 'features/agent/overview/AgentExtensionOverview.tsx'), 'utf8');

  it('renders its metrics through KeyMetricsSection, never a hand-composed grid', () => {
    expect(source).toMatch(/<KeyMetricsSection\b/);
    for (const hand of [/\bstatusGridOf\(/, /\bstatusCornersOf\(/, /data-acc-status-group/, /handle=\{/]) expect(source).not.toMatch(hand);
  });

  it('puts no track bar and no pill button in a Key metrics cell (A3.12, A3.14)', () => {
    expect(source).not.toMatch(/\bPanelMeterBar\b/);
    expect(source).not.toMatch(/\bACC_CARD_BUTTON\b/);
    expect(source).not.toMatch(/<Button\b/);
  });
});
