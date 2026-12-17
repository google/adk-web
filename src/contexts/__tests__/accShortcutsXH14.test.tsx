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

// Shortcut modal guard: the modal guard is a live check: a hidden, inert or
// closing modal holds no key, and the mode onboarding (no `aria-modal`) holds them all. A guard flag that changes after
// mount applies. The tests marked "failed before" failed on the earlier code.
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { press } from '../../sdk/testing/input.ts';
import { setShortcutPlatform } from '../../sdk/core/platform/shortcuts.ts';
import { useAccShortcuts, type AccShortcut } from '../accShortcuts.ts';

const run = (step: () => Promise<void>) => act(step);

function Harness({ entries, modal }: { entries: readonly AccShortcut[]; modal?: React.ReactNode }) {
  useAccShortcuts(entries);
  return (
    <div>
      <button type="button">plain</button>
      <input aria-label="field" />
      {modal}
    </div>
  );
}
const focus = (selector: string) => act(() => (document.querySelector(selector) as HTMLElement).focus());

beforeEach(() => setShortcutPlatform('other'));
afterEach(() => {
  cleanup();
  setShortcutPlatform();
  document.body.innerHTML = '';
});

describe('XH-14: the shortcut modal guard is live, and guard flags apply after mount', () => {
  it('a hidden, inert or closing modal holds no key (failed before: each one blocked the page)', async () => {
    const hit = vi.fn();
    const modals = [
      <div key="h" aria-modal="true" hidden />,
      <div key="i" aria-modal="true" inert />,
      <div key="c" aria-modal="true" data-state="closing" />,
      <div key="d" aria-modal="true" style={{ display: 'none' }} />,
    ];
    for (const modal of modals) {
      render(<Harness entries={[{ keys: ['j'], run: hit }]} modal={modal} />);
      await focus('button');
      await press(document, 'j', run);
      cleanup();
    }
    expect(hit).toHaveBeenCalledTimes(modals.length);
  });

  it('an open modal and the mode onboarding hold page keys (onboarding failed before)', async () => {
    const hit = vi.fn();
    for (const modal of [<div key="m" aria-modal="true" />, <div key="o" id="acc-mode-onboarding" />]) {
      render(<Harness entries={[{ keys: ['j'], run: hit }]} modal={modal} />);
      await focus('button');
      await press(document, 'j', run);
      cleanup();
    }
    expect(hit).not.toHaveBeenCalled();
    // A shortcut that says underModal still fires.
    const under = vi.fn();
    render(<Harness entries={[{ keys: ['j'], run: under, underModal: true }]} modal={<div id="acc-mode-onboarding" />} />);
    await focus('button');
    await press(document, 'j', run);
    expect(under).toHaveBeenCalledTimes(1);
  });

  it('allowInInput turned on after mount applies (failed before: frozen at the first render)', async () => {
    const hit = vi.fn();
    const view = render(<Harness entries={[{ keys: ['j'], run: hit, allowInInput: false }]} />);
    await focus('input');
    await press(document, 'j', run);
    expect(hit).not.toHaveBeenCalled();
    view.rerender(<Harness entries={[{ keys: ['j'], run: hit, allowInInput: true }]} />);
    await focus('input');
    await press(document, 'j', run);
    expect(hit).toHaveBeenCalledTimes(1);
  });
});
