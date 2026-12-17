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

// Chips on the ACC UI SDK's roving focus (lane P07): a `ChipGroup` of interactive chips passes
// `checkPattern('toolbar')`; a chip in a group keeps its look, its caller's handlers and ref; a chip outside a group,
// and a display chip, render as before.
import React, { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Chip } from '../Chips.tsx';
import { ChipGroup } from '../ChipGroup.tsx';
import { checkPattern } from '../../../../sdk/testing/checkPattern.ts';
import { formatReport } from '../../../../sdk/testing/engine.ts';
import { press } from '../../../../sdk/testing/input.ts';

const run = (step: () => Promise<void>) => act(step);

// Test fixtures, not product copy.
const T = { group: 'Filter runs', running: 'Running', failed: 'Failed', queued: 'Queued', done: 'Done' };

const Harness: React.FC<{ onFailed?: () => void; queuedOff?: boolean; failedRef?: React.Ref<HTMLElement> }> = ({ onFailed, queuedOff, failedRef }) => (
  <ChipGroup label={T.group}>
    <Chip label={T.running} aria-pressed />
    <Chip label={T.failed} onClick={onFailed} aria-pressed={false} ref={failedRef} />
    <Chip label={T.queued} aria-disabled={queuedOff || undefined} />
    <Chip label={T.done} />
  </ChipGroup>
);

const chips = () => screen.getAllByRole('button');
const focusedName = () => (document.activeElement as HTMLElement | null)?.textContent;

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute('dir');
});

describe('ChipGroup passes checkPattern("toolbar")', () => {
  it('passes every rule of the WAI-ARIA toolbar pattern', async () => {
    render(
      <React.StrictMode>
        <Harness />
      </React.StrictMode>,
    );
    const bar = screen.getByRole('toolbar', { name: T.group });
    const report = await checkPattern(bar, 'toolbar', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
    const statuses = Object.fromEntries(report.results.map((r) => [r.id, r.status]));
    for (const id of ['present', 'items', 'one-tab-stop', 'arrow-keys', 'home-end']) expect(statuses[`toolbar/${id}`], id).toBe('pass');
  });
});

describe('keys and props', () => {
  it('is one Tab stop that remembers the chip focused last; arrows stop at the ends; Home and End', async () => {
    render(<Harness />);
    expect(chips().map((c) => c.tabIndex)).toEqual([0, -1, -1, -1]);
    act(() => chips()[0].focus());
    await press(document, 'ArrowLeft', run);
    expect(focusedName()).toBe(T.running);
    await press(document, 'ArrowRight', run);
    expect(focusedName()).toBe(T.failed);
    expect(chips().map((c) => c.tabIndex)).toEqual([-1, 0, -1, -1]);
    await press(document, 'End', run);
    expect(focusedName()).toBe(T.done);
    await press(document, 'ArrowRight', run);
    expect(focusedName()).toBe(T.done);
    await press(document, 'Home', run);
    expect(focusedName()).toBe(T.running);
  });

  it('skips a chip with aria-disabled, and swaps Left and Right in right-to-left text', async () => {
    document.documentElement.setAttribute('dir', 'rtl');
    render(<Harness queuedOff />);
    act(() => chips()[1].focus());
    await press(document, 'ArrowLeft', run);
    expect(focusedName()).toBe(T.done);
    await press(document, 'ArrowRight', run);
    expect(focusedName()).toBe(T.failed);
  });

  it("keeps the caller's onClick, aria state and ref, and the chip's own look", () => {
    const onFailed = vi.fn();
    const ref = createRef<HTMLElement>();
    render(<Harness onFailed={onFailed} failedRef={ref} />);
    const failed = screen.getByRole('button', { name: T.failed });
    expect(ref.current).toBe(failed);
    expect(failed).toHaveAttribute('aria-pressed', 'false');
    expect(failed.className).toContain('bg-ui-surface-dim');
    expect(failed.className).toContain('rounded-full');
    expect(failed).toHaveAttribute('data-sdk-part', 'chip-group-chip');
    fireEvent.click(failed);
    expect(onFailed).toHaveBeenCalledTimes(1);
  });

  it('outside a group a chip is its own Tab stop, and a display chip is a span, as before', () => {
    render(
      <>
        <Chip label={T.running} />
        <Chip label={T.done} interactive={false} />
      </>,
    );
    const button = screen.getByRole('button', { name: T.running });
    expect(button.tabIndex).toBe(0);
    expect(button).not.toHaveAttribute('data-sdk-part');
    expect(screen.getByText(T.done).closest('span[class*="rounded-full"]')).not.toBeNull();
    expect(screen.queryAllByRole('button')).toHaveLength(1);
  });
});
