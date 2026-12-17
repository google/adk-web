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

// The ActionBar on the ACC UI SDK's roving focus (lane P07): `checkPattern('toolbar')` passes on the real bar, and the
// keys hold: one Tab stop that remembers the action focused last, Left and Right across the trailing group with no
// wrap, Home and End, disabled actions skipped, Left and Right swapped in right-to-left text.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ActionBar } from '../ActionBar.tsx';
import { checkPattern } from '../../../sdk/testing/checkPattern.ts';
import { formatReport } from '../../../sdk/testing/engine.ts';
import { press } from '../../../sdk/testing/input.ts';

const run = (step: () => Promise<void>) => act(step);

// Test fixtures, not product copy.
const T = { bar: 'Reply actions', copy: 'Copy', graph: 'View graph', trace: 'View trace', share: 'Share', listen: 'Read aloud' };

const Harness: React.FC<{ disabledTrace?: boolean; onCopy?: () => void }> = ({ disabledTrace, onCopy }) => (
  <ThemeProvider>
    <ActionBar
      aria-label={T.bar}
      actions={[
        { id: 'copy', icon: 'content_copy', label: T.copy, onClick: onCopy },
        { id: 'graph', icon: 'account_tree', label: T.graph },
        { id: 'trace', icon: 'timeline', label: T.trace, disabled: disabledTrace },
        { id: 'share', icon: 'share', label: T.share },
      ]}
      trailingActions={[{ id: 'tts', icon: 'volume_up', label: T.listen }]}
    />
  </ThemeProvider>
);

const buttons = () => screen.getAllByRole('button');
const focusedName = () => (document.activeElement as HTMLElement | null)?.getAttribute('aria-label');

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute('dir');
});

describe('ActionBar passes checkPattern("toolbar")', () => {
  it('passes every rule of the WAI-ARIA toolbar pattern', async () => {
    // StrictMode, as the dev server runs: refs attach, detach and attach again (through the Tooltip).
    render(
      <React.StrictMode>
        <Harness />
      </React.StrictMode>,
    );
    const bar = screen.getByRole('toolbar', { name: T.bar });
    const report = await checkPattern(bar, 'toolbar', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
    const statuses = Object.fromEntries(report.results.map((r) => [r.id, r.status]));
    for (const id of ['present', 'items', 'references', 'one-tab-stop', 'arrow-keys', 'home-end']) {
      expect(statuses[`toolbar/${id}`], id).toBe('pass');
    }
  });

  it('passes with a disabled action in the middle', async () => {
    render(<Harness disabledTrace />);
    const report = await checkPattern(screen.getByRole('toolbar'), 'toolbar', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
  });
});

describe('keys', () => {
  it('is one Tab stop: the first action, then the one focused last', async () => {
    render(<Harness />);
    expect(buttons().map((b) => b.tabIndex)).toEqual([0, -1, -1, -1, -1]);
    act(() => buttons()[0].focus());
    await press(document, 'ArrowRight', run);
    await press(document, 'ArrowRight', run);
    expect(focusedName()).toBe(T.trace);
    expect(buttons().map((b) => b.tabIndex)).toEqual([-1, -1, 0, -1, -1]);
  });

  it('walks into the trailing group, stops at either end, and takes Home and End', async () => {
    render(<Harness />);
    act(() => buttons()[0].focus());
    await press(document, 'ArrowLeft', run);
    expect(focusedName()).toBe(T.copy);
    await press(document, 'End', run);
    expect(focusedName()).toBe(T.listen);
    await press(document, 'ArrowRight', run);
    expect(focusedName()).toBe(T.listen);
    await press(document, 'ArrowLeft', run);
    expect(focusedName()).toBe(T.share);
    await press(document, 'Home', run);
    expect(focusedName()).toBe(T.copy);
  });

  it('skips a disabled action', async () => {
    render(<Harness disabledTrace />);
    act(() => buttons()[1].focus());
    await press(document, 'ArrowRight', run);
    expect(focusedName()).toBe(T.share);
    await press(document, 'ArrowLeft', run);
    expect(focusedName()).toBe(T.graph);
  });

  it('swaps Left and Right in right-to-left text', async () => {
    document.documentElement.setAttribute('dir', 'rtl');
    render(<Harness />);
    act(() => buttons()[0].focus());
    await press(document, 'ArrowLeft', run);
    expect(focusedName()).toBe(T.graph);
    await press(document, 'ArrowRight', run);
    expect(focusedName()).toBe(T.copy);
  });

  it('moves focus only: an arrow runs no action; Enter on the focused one does', async () => {
    const onCopy = vi.fn();
    render(<Harness onCopy={onCopy} />);
    act(() => buttons()[1].focus());
    await press(document, 'ArrowLeft', run);
    expect(onCopy).not.toHaveBeenCalled();
    await press(document, 'Enter', run);
    expect(onCopy).toHaveBeenCalledTimes(1);
  });

  it('marks the bar and its actions as built on the SDK', () => {
    render(<Harness />);
    expect(screen.getByRole('toolbar')).toHaveAttribute('data-sdk-part', 'action-bar');
    for (const b of buttons()) expect(b).toHaveAttribute('data-sdk-part', 'action-bar-action');
  });
});
