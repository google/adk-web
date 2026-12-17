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

// The three toast hosts that existed are adapters of the one owner, with their call sites unchanged:
// `useSnackbar().showSnackbar` (SnackbarProvider), the extension Undo toast (`showExtensionRemovedToast`, covered with
// its real extension context in `features/extensions/__tests__/uxV2Extensions.test.tsx`) and the eval run result
// (`toast.show` with the inverse look, from `runEvalLauncher.tsx`). The provider's one host draws all of them, on any
// page, and a fallback host mounted beside it draws nothing.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { SnackbarProvider, useSnackbar } from '../../../../contexts/SnackbarContext.tsx';
import { ToastHost } from '../Toast.tsx';
import { toast } from '../toastStore.ts';
import { openEvalRun } from '../../../../features/evals/dialogs/evalRunOpener.tsx';
import { press, settle } from '../../../testing/input.ts';

const run = (step: () => Promise<void>) => act(step);

// Test fixtures, not product copy.
const T = { notice: 'The browser blocked the new tab', fire: 'Fire', retry: 'Try again', run: 'Eval run finished: 11 of 12 cases passed', open: 'Open run' };

afterEach(() => {
  act(() => void toast.dismiss());
  cleanup();
  document.body.innerHTML = '';
});

const roots = () => [...document.querySelectorAll<HTMLElement>('[data-sdk-pattern="toast"]')];

const Fire: React.FC<{ onRetry?: () => void }> = ({ onRetry }) => {
  const { showSnackbar } = useSnackbar();
  return (
    <button type="button" onClick={() => showSnackbar(T.notice, { twoLine: true, actionLabel: onRetry ? T.retry : undefined, onActionClick: onRetry })}>
      {T.fire}
    </button>
  );
};

describe('toast adapters', () => {
  it('showSnackbar draws the surface look through the one host, with a fallback host beside it drawing nothing', async () => {
    render(
      <SnackbarProvider>
        <Fire />
        <ToastHost />
      </SnackbarProvider>,
    );
    act(() => screen.getByRole('button', { name: T.fire }).click());
    await settle(run);
    expect(roots()).toHaveLength(1);
    expect(roots()[0]!.getAttribute('data-sdk-variant')).toBe('surface');
    expect(roots()[0]!.querySelector('[data-sdk-part="toast-surface"]')?.className).toContain('min-h-[80px]');
  });

  it('showSnackbar actions get the owner keys: F6 reaches the action, Escape dismisses', async () => {
    let retried = 0;
    render(
      <SnackbarProvider>
        <Fire onRetry={() => (retried += 1)} />
      </SnackbarProvider>,
    );
    const fire = screen.getByRole('button', { name: T.fire });
    fire.focus();
    await press(document, 'Enter', run);
    expect(document.activeElement).toBe(fire);
    await press(document, 'F6', run);
    expect(document.activeElement?.textContent).toBe(T.retry);
    await press(document, 'Escape', run);
    expect(toast.current()).toBeNull();
    expect(retried).toBe(0);
    expect(document.activeElement).toBe(fire);
  });

  it('draws the eval run result in the inverse look on any page, with its old ids', async () => {
    render(
      <SnackbarProvider>
        <p>{T.fire}</p>
      </SnackbarProvider>,
    );
    act(() => void toast.show(T.run, { id: 'adk-eval-snackbar', variant: 'inverse', action: { label: T.open, onClick: () => void openEvalRun('a', 'r') } }));
    await settle(run);
    expect(roots()).toHaveLength(1);
    expect(roots()[0]!.getAttribute('data-sdk-variant')).toBe('inverse');
    expect(document.getElementById('adk-eval-snackbar')?.textContent).toContain(T.run);
    expect(document.getElementById('adk-eval-snackbar-action')?.textContent).toBe(T.open);
    // No opener mounted (no shell here): the action reports that it could not open.
    expect(openEvalRun('a', 'r')).toBe(false);
  });

  it('a new message from another host replaces the one on screen', async () => {
    render(
      <SnackbarProvider>
        <Fire />
      </SnackbarProvider>,
    );
    act(() => screen.getByRole('button', { name: T.fire }).click());
    act(() => void toast.show(T.run, { variant: 'inverse' }));
    await settle(run);
    expect(roots()).toHaveLength(1);
    expect(document.body.textContent).not.toContain(T.notice);
  });
});
