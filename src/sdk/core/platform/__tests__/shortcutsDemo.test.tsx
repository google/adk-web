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

// The shortcuts and preferences gallery demos: the keyshortcuts rule set passes on the shortcuts demo, a bad fixture
// fails it, keys run actions, and the preferences demo picks, saves and reports blocked storage.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { checkPattern } from '../../../testing/checkPattern.ts';
import { formatReport } from '../../../testing/engine.ts';
import { demo as shortcutsDemo } from '../../../gallery/demos/shortcuts.demo.tsx';
import { demo as preferencesDemo } from '../../../gallery/demos/preferences.demo.tsx';
import { setShortcutPlatform } from '../shortcuts.ts';

const run = (step: () => Promise<void>) => act(step);

beforeEach(() => setShortcutPlatform('other'));
afterEach(() => {
  cleanup();
  setShortcutPlatform();
  localStorage.clear();
  document.body.innerHTML = '';
});

describe('shortcuts demo', () => {
  it('passes the keyshortcuts rule set on both platforms', async () => {
    const { container } = render(<shortcutsDemo.Component />);
    let report = await checkPattern(container, 'keyshortcuts', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
    expect(report.results.find((result) => result.id === 'keyshortcuts/hint-agrees')?.status).toBe('pass');
    fireEvent.click(screen.getByRole('button', { name: 'Apple keys' }));
    report = await checkPattern(container, 'keyshortcuts', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
    expect(container.querySelector('[aria-keyshortcuts="Meta+K"]')).not.toBeNull();
  });

  it('runs shortcuts from inside the demo, keeps plain keys as text in the field, and runs the g i sequence', () => {
    const { container } = render(<shortcutsDemo.Component />);
    const readout = container.querySelector('[data-sdk-part="shortcuts-readout"]')!;
    const first = container.querySelector<HTMLElement>('[data-sdk-part="shortcuts-item"]')!;
    first.focus();
    fireEvent.keyDown(first, { key: 'k', ctrlKey: true });
    expect(readout.textContent).toBe('Ran: Open the command bar');
    fireEvent.keyDown(first, { key: '?', shiftKey: true });
    expect(readout.textContent).toBe('Ran: Show shortcuts');
    const field = container.querySelector<HTMLInputElement>('[data-sdk-part="shortcuts-field"]')!;
    fireEvent.keyDown(field, { key: 'j' });
    expect(readout.textContent).toBe('Ran: Show shortcuts');
    fireEvent.keyDown(first, { key: 'g' });
    fireEvent.keyDown(first, { key: 'i' });
    expect(readout.textContent).toBe('Ran: Go to the inbox');
    expect(container.querySelector('[data-keys="g i"]')?.textContent).toBe('\u2066G then I\u2069');
  });

  it('fails a fixture with malformed, duplicated and unnamed shortcuts', async () => {
    document.body.innerHTML = `
      <div id="fixture">
        <button aria-keyshortcuts="K+Control">One</button>
        <button aria-keyshortcuts="Control+K">Two</button>
        <button aria-keyshortcuts="Alt+J Control+K"></button>
        <button aria-keyshortcuts="Control++">Four</button>
      </div>`;
    const report = await checkPattern(document.getElementById('fixture')!, 'keyshortcuts', { run });
    const failed = new Set(report.failures.map((result) => result.id));
    expect(failed).toEqual(new Set(['keyshortcuts/syntax', 'keyshortcuts/named', 'keyshortcuts/unique']));
  });
});

describe('preferences demo', () => {
  it('picks a scheme, saves it under its readable key, and reports blocked storage', () => {
    const { container } = render(<preferencesDemo.Component />);
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }));
    expect(localStorage.getItem('acc.sdk-demo.scheme')).toBe('dark');
    expect(container.querySelector('[data-sdk-part="preferences-demo"]')?.getAttribute('data-color-scheme')).toBe('dark');
    expect(screen.getByRole('button', { name: 'Dark' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Block storage' }));
    fireEvent.click(screen.getByRole('button', { name: 'Light' }));
    expect(localStorage.getItem('acc.sdk-demo.scheme')).toBe('dark');
    expect(container.querySelector('[data-sdk-part="preferences-status"]')?.textContent).toContain('Not saved');
    expect(container.textContent).toContain('Shows: light');
  });
});
