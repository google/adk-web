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

// Every product shortcut runs on the SDK's `bindShortcuts` through `useAccShortcuts`, with one rule.
// A shortcut does not fire in a text field, while an input method composes, or under an open modal, unless it says so
// (`allowInInput`, `underModal`). A held key fires once. The debug keys of `UiStateProvider` keep their keys.
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { press } from '../../sdk/testing/input.ts';
import { setShortcutPlatform } from '../../sdk/core/platform/shortcuts.ts';
import { useAccShortcuts, type AccShortcut } from '../accShortcuts.ts';
import { UiStateProvider, useUiState } from '../UiStateContext.tsx';

const run = (step: () => Promise<void>) => act(step);

function Harness({ entries }: { entries: readonly AccShortcut[] }) {
  useAccShortcuts(entries);
  return (
    <div>
      <button type="button">plain</button>
      <input aria-label="field" />
      <textarea aria-label="area" />
      <div aria-label="editor" contentEditable suppressContentEditableWarning />
    </div>
  );
}

const focus = (el: HTMLElement | null) => act(() => el!.focus());
const keydown = (target: EventTarget, init: KeyboardEventInit) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
  });

beforeEach(() => setShortcutPlatform('other'));
afterEach(() => {
  cleanup();
  setShortcutPlatform();
  document.body.innerHTML = '';
});

describe('useAccShortcuts: one rule for every product shortcut', () => {
  it('fires a plain key outside text fields and never inside one', async () => {
    const hit = vi.fn();
    render(<Harness entries={[{ keys: ['j'], run: hit }]} />);
    focus(document.querySelector('button'));
    await press(document, 'j', run);
    expect(hit).toHaveBeenCalledTimes(1);
    for (const selector of ['input', 'textarea', '[contenteditable]']) {
      focus(document.querySelector<HTMLElement>(selector));
      await press(document, 'j', run);
    }
    expect(hit).toHaveBeenCalledTimes(1);
  });

  it('never fires while an input method composes', async () => {
    const hit = vi.fn();
    render(<Harness entries={[{ keys: ['escape'], run: hit }]} />);
    focus(document.querySelector('button'));
    keydown(document.activeElement!, { key: 'Escape', isComposing: true });
    keydown(document.activeElement!, { key: 'Escape', keyCode: 229 });
    expect(hit).not.toHaveBeenCalled();
    await press(document, 'Escape', run);
    expect(hit).toHaveBeenCalledTimes(1);
  });

  it('stays out under an open modal unless it says underModal', async () => {
    const page = vi.fn();
    const bar = vi.fn();
    render(
      <Harness
        entries={[
          { keys: ['j'], run: page },
          { keys: ['mod+k'], underModal: true, run: bar },
        ]}
      />,
    );
    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    document.body.append(modal);
    focus(document.querySelector('button'));
    await press(document, 'j', run);
    await press(document, 'Control+k', run);
    expect(page).not.toHaveBeenCalled();
    expect(bar).toHaveBeenCalledTimes(1);
    modal.remove();
    await press(document, 'j', run);
    expect(page).toHaveBeenCalledTimes(1);
  });

  it('runs from a text field only when the entry says allowInInput', async () => {
    const allowed = vi.fn();
    const plain = vi.fn();
    render(
      <Harness
        entries={[
          { keys: ['ctrl+shift+o'], allowInInput: true, run: allowed },
          { keys: ['alt+i'], run: plain },
        ]}
      />,
    );
    focus(document.querySelector('input'));
    await press(document, 'Control+Shift+o', run);
    await press(document, 'Alt+i', run);
    expect(allowed).toHaveBeenCalledTimes(1);
    expect(plain).not.toHaveBeenCalled();
  });

  it('fires once for a held key and leaves a key another handler took', () => {
    const hit = vi.fn();
    render(<Harness entries={[{ keys: ['mod+k'], allowInInput: true, run: hit }]} />);
    keydown(document.body, { key: 'k', ctrlKey: true });
    keydown(document.body, { key: 'k', ctrlKey: true, repeat: true });
    expect(hit).toHaveBeenCalledTimes(1);
    const taken = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true });
    taken.preventDefault();
    act(() => {
      document.body.dispatchEvent(taken);
    });
    expect(hit).toHaveBeenCalledTimes(1);
  });

  it('reads the latest run and when without binding again', async () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(<Harness entries={[{ keys: ['j'], run: first, when: () => true }]} />);
    rerender(<Harness entries={[{ keys: ['j'], run: second, when: () => true }]} />);
    focus(document.querySelector('button'));
    await press(document, 'j', run);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    rerender(<Harness entries={[{ keys: ['j'], run: second, when: () => false }]} />);
    await press(document, 'j', run);
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe('UiStateProvider debug shortcuts keep their keys', () => {
  const mount = () => {
    const { result } = renderHook(() => useUiState(), { wrapper: UiStateProvider });
    return () => result.current;
  };

  it('Option/Alt+I toggles outside fields, and not inside one', async () => {
    const ui = mount();
    await press(document, 'Alt+i', run);
    expect(ui().isInspectorActive).toBe(true);

    const field = document.createElement('input');
    document.body.append(field);
    focus(field);
    // Option+I on a German Mac types a dead circumflex: it stays in the field.
    await press(document, 'Alt+i', run);
    expect(ui().isInspectorActive).toBe(true);
  });

  it('Ctrl+Shift+O goes to the new chat from anywhere, a text field included', async () => {
    mount();
    window.location.hash = '#/agents';
    const field = document.createElement('textarea');
    document.body.append(field);
    focus(field);
    await press(document, 'Control+Shift+o', run);
    expect(window.location.hash).toBe('#/');
  });

  it('a composing Alt+L clears nothing', () => {
    mount();
    window.localStorage.setItem('acc.keep', '1');
    keydown(document.body, { key: 'l', code: 'KeyL', altKey: true, isComposing: true });
    expect(window.localStorage.getItem('acc.keep')).toBe('1');
    window.localStorage.removeItem('acc.keep');
  });
});

// The migrated sites hold no hand-built keydown listener: a new one must go through `useAccShortcuts`.
describe('guard: product shortcut sites stay on the SDK', () => {
  const SITES = [
    'features/ask/AskHost.tsx',
    'contexts/UiStateContext.tsx',
    'features/traces/ConversationTraceDetail.tsx',
    'features/evals/experiments/useExperimentsView.tsx',
    'features/traces/trajectory/TrajectoryView.tsx',
    'features/monitoring/MonitoringView.tsx',
    'ui/shared/canvas/CanvasFullscreenFrame.tsx',
    'features/fleet/home/HomeTickRail.tsx',
  ];
  const src = path.resolve(__dirname, '../..');

  it.each(SITES)('%s adds no window or document keydown listener', (file) => {
    const text = fs.readFileSync(path.join(src, file), 'utf8');
    expect(text).not.toMatch(/addEventListener\(\s*['"`]key(down|up)['"`]/);
    expect(text).toMatch(/useAccShortcuts|bindAccShortcuts/);
  });
});
