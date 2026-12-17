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

// Guards the connected cluster and its group fill: the section card that closes a Key metrics cluster sits in the grid's
// last row, across the slots the cards leave empty (a row of its own when they fill theirs), 4px from its neighbors, with
// the card corner only on the cluster's four outer corners. It moves with the cards:
// a grip at its title line's end, the keys and a
// drag that lifts it whole, its width kept wherever it goes.
import React, { useState } from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { ACC_MGR_COST_MODELS_TITLE } from '../../../../copy.ts';
import { SectionCard } from '../SectionCard.tsx';
import { ACC_STATUS_MORPH, type Status } from '../../../../platform/shared/calm/StatusCard.tsx';
import { StatusCluster } from '../StatusCluster.tsx';
import { StatusGrid } from '../../../../platform/shared/calm/StatusGrid.tsx';
import { StatusTailCard } from '../../../../platform/shared/calm/StatusTailCard.tsx';
import { ACC_ELEVATION } from '../../elevation.ts';
import { ACC_GROUP_GAP } from '../statusGroup.ts';
import { statusFillOf } from '../groupFill.ts';

const status = (id: string): Status => ({ id, title: id, value: '1' });
const frames = () => act(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => r())))));
const classes = (el: Element) => el.className.split(/\s+/);

const drawCluster = (ids: string[], maxColumns: 3 | 4 = 3) =>
  render(
    <ThemeProvider>
      <StatusCluster count={ids.length} hasTail maxColumns={maxColumns} data-home-group-sections="test">
        <StatusGrid
          statuses={ids.map(status)}
          onReorder={() => undefined}
          maxColumns={maxColumns}
          tail={{
            id: 'tail',
            label: 'Tail',
            card: (
              <SectionCard id="tail-card">
                <div data-tail-body="" />
              </SectionCard>
            ),
          }}
        />
      </StatusCluster>
    </ThemeProvider>,
  );

const CARDS = ['a', 'b', 'c', 'd'];

/** A host that keeps the cards' order and the chart's place, as a Manager section does. */
const MovingTailHost: React.FC<{ onReorder: (ids: string[], at?: number) => void }> = ({ onReorder }) => {
  const [ids, setIds] = useState(CARDS);
  const [at, setAt] = useState<number | null>(null);
  return (
    <StatusCluster count={ids.length} tailAt={at ?? undefined} hasTail maxColumns={3}>
      <StatusGrid
        statuses={ids.map(status)}
        onReorder={(next, place) => {
          onReorder(next, place);
          setIds(next);
          setAt(place ?? null);
        }}
        maxColumns={3}
        tail={{
          id: 'chart',
          label: ACC_MGR_COST_MODELS_TITLE,
          at,
          card: (
            <StatusTailCard id="tail-card" title={ACC_MGR_COST_MODELS_TITLE}>
              <div data-tail-body="" />
            </StatusTailCard>
          ),
        }}
      />
    </StatusCluster>
  );
};
const drawMovingTail = (onReorder: (ids: string[], at?: number) => void = () => undefined) =>
  render(
    <ThemeProvider>
      <MovingTailHost onReorder={onReorder} />
    </ThemeProvider>,
  );
/** Each card's and the tail's classes match the fill with the tail after `at` cards. */
const expectFilled = (at: number) => {
  const fill = statusFillOf(CARDS.length, 3, true, at);
  const grid = document.querySelector('[data-acc-status-grid]')!;
  const tailItem = grid.children[at];
  expect(tailItem.hasAttribute('data-acc-status-tail'), `tail at ${at}`).toBe(true);
  for (const c of fill.tailSpan.split(' ')) expect(classes(tailItem)).toContain(c);
  for (const c of fill.tailCorners.split(' ')) expect(classes(document.getElementById('tail-card')!)).toContain(c);
  CARDS.forEach((id, i) => {
    const cell = document.getElementById(id)!;
    for (const c of fill.cellSpan(i).split(' ')) expect(classes(cell.closest('li')!), `${id} span`).toContain(c);
    for (const c of fill.cellCorners(i).split(' ')) expect(classes(cell), `${id} corners`).toContain(c);
  });
};

describe('AccStatusCluster (`[connected cluster]`, `[group fill]`)', () => {
  it('draws the tail as the grid’s last item, across the last row’s empty slots, 4px from the cards', () => {
    // Four cards on three columns: 3, then 1 and the tail across 2 (Cost & usage).
    const ids = ['a', 'b', 'c', 'd'];
    drawCluster(ids);
    const fill = statusFillOf(ids.length, 3, true);
    expect(fill.wide.rows).toEqual([[1, 1, 1], [1, 2]]);
    const cluster = document.querySelector('[data-home-group-sections="test"]')!;
    expect(cluster.hasAttribute('data-acc-status-cluster')).toBe(true);
    const grid = cluster.querySelector('[data-acc-status-grid]')!;
    expect(classes(grid)).toContain(ACC_GROUP_GAP);
    const tailItem = grid.lastElementChild!;
    expect(tailItem.hasAttribute('data-acc-status-tail')).toBe(true);
    for (const c of fill.tailSpan.split(' ')) expect(classes(tailItem)).toContain(c);
    ids.forEach((id, i) => {
      for (const c of fill.cellCorners(i).split(' ')) expect(classes(document.getElementById(id)!)).toContain(c);
    });
    const tail = document.getElementById('tail-card')!;
    expect(tail.closest('[data-acc-status-tail]')).toBe(tailItem);
    expect(tail.hasAttribute('data-acc-cluster-tail')).toBe(true);
    // It fills its slot: the slot's width, the row's height.
    expect(classes(tail)).toContain('flex-1');
    for (const c of fill.tailCorners.split(' ')) expect(classes(tail)).toContain(c);
    // Only the cluster's four outer corners are the card corner: c's bottom end meets the tail at every width (it was a
    // fifth outer corner over the empty slots), and the tail closes the bottom end.
    expect(fill.cellCorners(2)).toContain('min-[900px]:rounded-se-card');
    expect(fill.cellCorners(2)).not.toMatch(/rounded-ee-card/);
    expect(fill.tailCorners).toContain('rounded-ee-card');
    expect(tail.className.includes(ACC_STATUS_MORPH)).toBe(false);
  });

  it('gives the tail a row of its own, full width, when the cards fill theirs', () => {
    const ids = ['a', 'b', 'c'];
    drawCluster(ids);
    const fill = statusFillOf(ids.length, 3, true);
    expect(fill.wide.rows).toEqual([[1, 1, 1], [3]]);
    const tailItem = document.querySelector('[data-acc-status-tail]')!;
    expect(classes(tailItem)).toContain('min-[900px]:col-span-3');
    const tail = document.getElementById('tail-card')!;
    for (const c of fill.tailCorners.split(' ')) expect(classes(tail)).toContain(c);
  });

  it('fills the last row without a tail: the shorter row’s cards widen to share it', () => {
    const ids = ['a', 'b', 'c', 'd', 'e'];
    render(
      <ThemeProvider>
        <StatusCluster count={ids.length} hasTail={false} data-home-group-sections="cost">
          <StatusGrid statuses={ids.map(status)} onReorder={() => undefined} maxColumns={3} />
        </StatusCluster>
      </ThemeProvider>,
    );
    const cluster = document.querySelector('[data-home-group-sections="cost"]')!;
    expect(cluster.hasAttribute('data-acc-status-cluster')).toBe(false);
    expect(document.querySelector('[data-acc-status-tail]')).toBeNull();
    const fill = statusFillOf(ids.length, 3);
    expect(fill.wide.rows).toEqual([[2, 2, 2], [3, 3]]);
    ids.forEach((id, i) => {
      const cell = document.getElementById(id)!;
      for (const c of fill.cellCorners(i).split(' ')) expect(classes(cell)).toContain(c);
      for (const c of fill.cellSpan(i).split(' ')) expect(classes(cell.closest('li')!)).toContain(c);
    });
  });

  it('rounds every corner of the tail card to rounded-card while a Key metrics card is held, then re-forms on Escape', async () => {
    const ids = ['a', 'b', 'c'];
    drawCluster(ids, 4);
    await frames();
    const tail = document.getElementById('tail-card')!;
    expect(tail.className.includes(ACC_STATUS_MORPH)).toBe(true);
    const grip = document.querySelector('#a [data-acc-status-grip]')!;
    fireEvent.pointerDown(grip, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 10, clientY: 10 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 30, clientY: 20 });
    expect(tail.className).not.toMatch(/rounded-(ss|se|es|ee)-/);
    for (const id of ids) expect(document.getElementById(id)!.className).not.toMatch(/rounded-(ss|se|es|ee)-/);
    fireEvent.keyDown(window, { key: 'Escape' });
    for (const c of statusFillOf(ids.length, 4, true).tailCorners.split(' ')) expect(classes(tail)).toContain(c);
  });

  it('moves the tail like a card: a grip at its title line’s end, the keys, its place told to the host', () => {
    const onReorder = vi.fn();
    drawMovingTail(onReorder);
    const grip = document.getElementById('chart-move')!;
    expect(grip).toHaveAccessibleName('Move Spend by model');
    // In the cards' grip slot at the end of its title line, shown on the card's hover or focus.
    expect(grip.closest('[data-acc-status-tail-head]')).toBeTruthy();
    expect(grip.closest('[data-acc-status-handle]')!.className).toContain('group-hover/acc-kpi:opacity-100');
    expect(classes(document.getElementById('tail-card')!)).toContain('group/acc-kpi');
    expectFilled(4);
    act(() => grip.focus());
    // First: it keeps its two slots, beside the first card, and the other three take the row under it.
    fireEvent.keyDown(grip, { key: 'Home' });
    expect(onReorder).toHaveBeenLastCalledWith(CARDS, 0);
    expect(statusFillOf(4, 3, true, 0).wide.rows).toEqual([[2, 1], [1, 1, 1]]);
    expectFilled(0);
    expect(document.activeElement).toBe(grip);
    expect(document.querySelector('[data-acc-status-live]')!.textContent).toBe('Spend by model moved to 1 of 5');
    // Third: the row it doesn't fit in closes with its two cards widened, and the last card takes the row it left.
    fireEvent.keyDown(grip, { key: 'ArrowRight' });
    fireEvent.keyDown(grip, { key: 'ArrowRight' });
    expect(onReorder).toHaveBeenLastCalledWith(CARDS, 2);
    expect(statusFillOf(4, 3, true, 2).wide.rows).toEqual([[3, 3], [4, 2], [6]]);
    expectFilled(2);
    fireEvent.keyDown(grip, { key: 'End' });
    expect(onReorder).toHaveBeenLastCalledWith(CARDS, 4);
    expectFilled(4);
  });

  it('lifts the tail whole on a drag, a copy of its card on glow 1, and re-forms the group on Escape', async () => {
    drawMovingTail();
    await frames();
    const grip = document.getElementById('chart-move')!;
    fireEvent.pointerDown(grip, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 10, clientY: 10 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 30, clientY: 20 });
    const ghost = document.querySelector<HTMLElement>('[data-acc-status-ghost]')!;
    expect(ghost.getAttribute('data-acc-status-lift')).toBe('card');
    expect(classes(ghost)).toContain(ACC_ELEVATION.float);
    // The copy of the card, with no ids and out of the tab order.
    expect(ghost.firstElementChild!.hasAttribute('data-acc-status-tail-card')).toBe(true);
    expect(ghost.querySelector('[id]')).toBeNull();
    expect(ghost.hasAttribute('inert')).toBe(true);
    // Its slot stays empty while every piece shows the card corner all round.
    expect(classes(document.querySelector('[data-acc-status-tail]')!)).toContain('opacity-0');
    for (const id of ['tail-card', ...CARDS]) expect(document.getElementById(id)!.className, id).not.toMatch(/rounded-(ss|se|es|ee)-/);
    fireEvent.keyDown(window, { key: 'Escape' });
    await frames();
    expect(document.querySelector('[data-acc-status-ghost]')).toBeNull();
    expectFilled(4);
  });

  it('supports align="top" on StatusTailCard to place the body below the header and pin the caption at the foot', () => {
    render(
      <ThemeProvider>
        <StatusCluster count={2} hasTail maxColumns={3}>
          <StatusGrid
            statuses={[status('a'), status('b')]}
            onReorder={() => undefined}
            maxColumns={3}
            tail={{
              id: 'models',
              label: ACC_MGR_COST_MODELS_TITLE,
              card: (
                <StatusTailCard
                  id="top-tail-card"
                  title={ACC_MGR_COST_MODELS_TITLE}
                  align="top"
                  caption={<p data-top-caption="">{ACC_MGR_COST_MODELS_TITLE}</p>}
                >
                  <div data-top-body="" />
                </StatusTailCard>
              ),
            }}
          />
        </StatusCluster>
      </ThemeProvider>,
    );
    const card = document.getElementById('top-tail-card')!;
    const body = card.querySelector<HTMLElement>('[data-acc-status-tail-body]')!;
    const caption = card.querySelector<HTMLElement>('[data-acc-status-tail-caption]')!;
    expect(body.className).not.toContain('mt-auto');
    expect(body.querySelector('[data-top-body]')).toBeTruthy();
    expect(caption.className).toContain('mt-auto');
    expect(caption.querySelector('[data-top-caption]')).toBeTruthy();
  });
});
