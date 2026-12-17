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

// A toast that already ends a sentence is read without a second stop.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { ToastHost } from '../Toast.tsx';
import { createToaster } from '../toastStore.ts';
import { settle } from '../../../testing/input.ts';

const run = (step: () => Promise<void>) => act(step);
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const politeText = () => document.querySelector('[data-sdk-announcer="polite"]')?.textContent ?? '';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

// Test fixtures, not product copy.
const T = { used: 'Your credits are used.', undo: 'Undo' };

describe('toast announcements', () => {
  it('#1002: a message that ends a sentence gets no second stop before the action hint', async () => {
    const toaster = createToaster();
    render(<ToastHost toaster={toaster} />);
    act(() => void toaster.show(T.used, { action: { label: T.undo, onClick: () => {} } }));
    await settle(run);
    await wait(10);
    expect(politeText()).toContain(T.used);
    expect(politeText()).not.toContain('..');
    expect(politeText()).toMatch(/^Your credits are used\. Undo/);
  });
});
