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

// The toast pattern: one host draws every toast, a new message replaces the old, Undo restores the item in
// its place, a screen reader hears the message once (polite) and reaches the action by F6, the countdown waits under
// the pointer and focus, Escape dismisses from inside, the toast never takes focus, and both looks meet their contracts.
import React, { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { ToastHost, TOAST_EXIT_MS } from '../Toast.tsx';
import { createToaster, type Toaster, type ToastCloseReason } from '../toastStore.ts';
import { removeForUndo } from '../removeForUndo.ts';
import { toastInverseTreatment, toastSurfaceTreatment } from '../treatment.ts';
import { checkTreatment } from '../../../testing/treatment.ts';
import { hover, leave, pointer, press, settle } from '../../../testing/input.ts';
import { resetInputTracking } from '../../../core/kernel/index.ts';
import { SDK_TOAST_REGION_LABEL } from '../../../../copy/sdkToast.ts';

const run = (step: () => Promise<void>) => act(step);
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

// Test fixtures, not product copy.
const T = { removed: 'Removed Billing assistant', undo: 'Undo', saved: 'Saved', other: 'Copied', open: 'Open run', trigger: 'Remove' };

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
});

const roots = () => [...document.querySelectorAll<HTMLElement>('[data-sdk-pattern="toast"]')];
const politeText = () => document.querySelector('[data-sdk-announcer="polite"]')?.textContent ?? '';

/** A page with a trigger that removes a row and shows the Undo toast. */
const UndoPage: React.FC<{ toaster: Toaster }> = ({ toaster }) => {
  const [rows, setRows] = useState(['Invoice triage', 'Billing assistant', 'Support router']);
  const remove = (name: string) => {
    const removal = removeForUndo(rows, (r) => r, name);
    if (!removal) return;
    setRows(removal.items);
    toaster.show(T.removed, { id: 'undo-toast', action: { label: T.undo, onClick: () => setRows((now) => removal.restore(now)) } });
  };
  return (
    <>
      <ul>
        {rows.map((r) => (
          <li key={r} data-row={r}>
            {r}
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => remove('Billing assistant')}>
        {T.trigger}
      </button>
      <ToastHost toaster={toaster} />
    </>
  );
};
const rowOrder = () => [...document.querySelectorAll('[data-row]')].map((el) => el.getAttribute('data-row'));

describe('the toast pattern', () => {
  it('draws from one host: a second host draws nothing until the first unmounts', async () => {
    const toaster = createToaster();
    const First: React.FC<{ on: boolean }> = ({ on }) => (on ? <ToastHost toaster={toaster} /> : null);
    const { rerender } = render(
      <>
        <First on />
        <ToastHost toaster={toaster} />
      </>,
    );
    act(() => void toaster.show(T.saved));
    await settle(run);
    expect(roots()).toHaveLength(1);
    rerender(
      <>
        <First on={false} />
        <ToastHost toaster={toaster} />
      </>,
    );
    await settle(run);
    expect(roots()).toHaveLength(1);
    expect(roots()[0]!.textContent).toContain(T.saved);
  });

  it('replaces the toast on screen with a new message, and tells the old one why it left', async () => {
    const toaster = createToaster();
    const reasons: ToastCloseReason[] = [];
    render(<ToastHost toaster={toaster} />);
    act(() => void toaster.show(T.saved, { onClose: (reason) => reasons.push(reason) }));
    act(() => void toaster.show(T.other));
    await settle(run);
    expect(roots()).toHaveLength(1);
    expect(roots()[0]!.textContent).toContain(T.other);
    expect(document.body.textContent).not.toContain(T.saved);
    expect(reasons).toEqual(['replaced']);
  });

  it('runs Undo, which puts the row back in its place, then closes', async () => {
    const toaster = createToaster();
    render(<UndoPage toaster={toaster} />);
    await pointer(screen.getByRole('button', { name: T.trigger }), {}, run);
    expect(rowOrder()).toEqual(['Invoice triage', 'Support router']);
    await pointer(screen.getByRole('button', { name: T.undo }), {}, run);
    expect(rowOrder()).toEqual(['Invoice triage', 'Billing assistant', 'Support router']);
    expect(toaster.current()).toBeNull();
    // The leaving toast plays its exit as a picture: hidden from readers, inert, and without its ids.
    expect(roots()[0]?.getAttribute('data-sdk-state')).toBe('closing');
    expect(roots()[0]?.getAttribute('aria-hidden')).toBe('true');
    expect(roots()[0]?.hasAttribute('inert')).toBe(true);
    expect(document.getElementById('undo-toast')).toBeNull();
    await wait(TOAST_EXIT_MS.surface + 50);
    expect(roots()).toHaveLength(0);
  });

  it('is heard once, in the polite region, with the action and its key; the toast itself is no live region (F-09)', async () => {
    const toaster = createToaster();
    render(<UndoPage toaster={toaster} />);
    await pointer(screen.getByRole('button', { name: T.trigger }), {}, run);
    expect(politeText()).toBe(`${T.removed}. ${T.undo}: press F6`);
    const root = roots()[0]!;
    expect(root.getAttribute('role')).toBe('region');
    expect(root.getAttribute('aria-label')).toBe(SDK_TOAST_REGION_LABEL);
    expect(root.getAttribute('aria-keyshortcuts')).toBe('F6');
    expect(root.querySelector('[aria-live], [role="status"], [role="alert"]')).toBeNull();
    const regions = [...document.querySelectorAll('[aria-live]')].filter((el) => el.textContent?.includes(T.removed));
    expect(regions).toHaveLength(1);
  });

  it('never takes focus by itself; F6 reaches the action, Tab past it goes back, F6 again too', async () => {
    const toaster = createToaster();
    render(<UndoPage toaster={toaster} />);
    const trigger = screen.getByRole('button', { name: T.trigger });
    trigger.focus();
    await press(document, 'Enter', run);
    expect(document.activeElement).toBe(trigger);
    await press(document, 'F6', run);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: T.undo }));
    await press(document, 'Tab', run);
    expect(document.activeElement).toBe(trigger);
    await press(document, 'F6', run);
    await press(document, 'F6', run);
    expect(document.activeElement).toBe(trigger);
  });

  it('Escape dismisses it while focus is inside, and focus goes back where it was', async () => {
    const toaster = createToaster();
    render(<UndoPage toaster={toaster} />);
    const trigger = screen.getByRole('button', { name: T.trigger });
    trigger.focus();
    await press(document, 'Enter', run);
    await press(document, 'F6', run);
    await press(document, 'Escape', run);
    expect(toaster.current()).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(rowOrder()).toEqual(['Invoice triage', 'Support router']);
  });

  it('Undo from the keyboard restores the row and returns focus to the page', async () => {
    const toaster = createToaster();
    render(<UndoPage toaster={toaster} />);
    const trigger = screen.getByRole('button', { name: T.trigger });
    trigger.focus();
    await press(document, 'Enter', run);
    await press(document, 'F6', run);
    await press(document, 'Enter', run);
    expect(rowOrder()).toEqual(['Invoice triage', 'Billing assistant', 'Support router']);
    expect(document.activeElement).toBe(trigger);
  });

  it('waits while the pointer is on it and leaves after the time it had left', async () => {
    const toaster = createToaster();
    render(<ToastHost toaster={toaster} />);
    act(() => void toaster.show(T.saved, { duration: 150 }));
    await settle(run);
    const root = roots()[0]!;
    await hover(root, {}, run);
    expect(toaster.paused()).toBe(true);
    await wait(250);
    expect(toaster.current()?.message).toBe(T.saved);
    await leave(root, {}, run);
    expect(toaster.paused()).toBe(false);
    await wait(250);
    expect(toaster.current()).toBeNull();
  });

  it('waits while focus is inside, and resumes when focus leaves', async () => {
    const toaster = createToaster();
    render(<UndoPage toaster={toaster} />);
    const trigger = screen.getByRole('button', { name: T.trigger });
    trigger.focus();
    await press(document, 'Enter', run);
    await press(document, 'F6', run);
    expect(toaster.paused()).toBe(true);
    await press(document, 'Tab', run);
    expect(document.activeElement).toBe(trigger);
    expect(toaster.paused()).toBe(false);
  });

  it('meets the surface contract, with reduced motion dropping the rise', async () => {
    const toaster = createToaster();
    render(<ToastHost toaster={toaster} />);
    act(() => void toaster.show(T.removed, { action: { label: T.undo, onClick: () => {} } }));
    await settle(run);
    const report = checkTreatment(document.body, toastSurfaceTreatment);
    expect(report.failures.map((f) => `${f.id}: ${f.message}`)).toEqual([]);
    expect(report.results.filter((r) => r.status === 'pass').length).toBeGreaterThanOrEqual(10);
    expect(roots()[0]!.getAttribute('data-sdk-state')).toBe('open');
    expect(roots()[0]!.className).toContain('sm:w-auto');
  });

  it('keeps the wide surface at the full 512px width (the extension Undo toast) and the lower-left position', async () => {
    const toaster = createToaster();
    render(<ToastHost toaster={toaster} />);
    act(() => void toaster.show(T.removed, { wide: true }));
    await settle(run);
    expect(roots()[0]!.className).not.toContain('sm:w-auto');
    expect(roots()[0]!.className).toContain('max-w-[512px]');
    act(() => void toaster.show(T.saved, { position: 'bottom-left' }));
    await settle(run);
    expect(roots()[0]!.className).toContain('left-6');
  });

  it('meets the inverse contract (the eval run pill), with its ids', async () => {
    const toaster = createToaster();
    render(<ToastHost toaster={toaster} />);
    act(() => void toaster.show(T.saved, { variant: 'inverse', id: 'eval-toast', action: { label: T.open, onClick: () => {} } }));
    await settle(run);
    const report = checkTreatment(document.body, toastInverseTreatment);
    expect(report.failures.map((f) => `${f.id}: ${f.message}`)).toEqual([]);
    expect(document.getElementById('eval-toast')?.getAttribute('data-sdk-part')).toBe('toast-surface');
    expect(document.getElementById('eval-toast-action')?.textContent).toBe(T.open);
    // The surface contract does not claim the inverse look.
    expect(checkTreatment(document.body, toastSurfaceTreatment).passed).toBe(false);
  });
});

describe('removeForUndo', () => {
  const key = (s: string) => s;
  it('restores the item after the row it followed, even when the list changed since', () => {
    const removal = removeForUndo(['a', 'b', 'c', 'd'], key, 'c')!;
    expect(removal.items).toEqual(['a', 'b', 'd']);
    expect(removal.restore(['a', 'b', 'd'])).toEqual(['a', 'b', 'c', 'd']);
    expect(removal.restore(['x', 'a', 'b', 'd'])).toEqual(['x', 'a', 'b', 'c', 'd']);
    // Its neighbor before is gone too: it goes back before the row it preceded.
    expect(removal.restore(['a', 'd'])).toEqual(['a', 'c', 'd']);
  });

  it('puts the first row back first, never twice, and returns null for a missing key', () => {
    const removal = removeForUndo(['a', 'b'], key, 'a')!;
    expect(removal.restore(['b'])).toEqual(['a', 'b']);
    expect(removal.restore(['a', 'b'])).toEqual(['a', 'b']);
    expect(removeForUndo(['a'], key, 'z')).toBeNull();
  });
});
