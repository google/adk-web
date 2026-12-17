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

// The text family in jsdom: page locale from markup, committed input on a real field, and the gallery demo.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { localeOf, pageLocale } from '../locale.ts';
import { bindCommittedInput } from '../committedInput.ts';
import { TextMatchDemo, demo } from '../../../gallery/demos/textMatch.demo.tsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('lang');
});

describe('pageLocale', () => {
  it('reads the nearest lang, repairing a POSIX tag', () => {
    document.documentElement.setAttribute('lang', 'en_US');
    document.body.innerHTML = '<section lang="ja-JP"><p id="inner">x</p></section><p id="outer">y</p>';
    expect(pageLocale(document.getElementById('inner'))).toBe('ja-JP');
    expect(pageLocale(document.getElementById('outer'))).toBe('en-US');
    expect(pageLocale()).toBe('en-US');
  });

  it('skips an unusable lang to the next ancestor, and stops at lang="" (unknown) for the person language', () => {
    vi.stubGlobal('navigator', { languages: ['fr-FR'] });
    document.documentElement.setAttribute('lang', 'de-DE');
    document.body.innerHTML = '<div lang="!!"><p id="bad">x</p></div><div lang=""><p id="unknown">y</p></div>';
    expect(pageLocale(document.getElementById('bad'))).toBe('de-DE');
    expect(pageLocale(document.getElementById('unknown'))).toBe('fr-FR');
  });

  it('localeOf prefers the component option, then the page', () => {
    document.documentElement.setAttribute('lang', 'es-ES');
    expect(localeOf('it_IT')).toBe('it-IT');
    expect(localeOf(undefined)).toBe('es-ES');
  });
});

describe('bindCommittedInput', () => {
  it('reports a composition once, at its end, on a real field, and removes its listeners', () => {
    const input = document.createElement('input');
    document.body.append(input);
    const remove = vi.spyOn(input, 'removeEventListener');
    const values: string[] = [];
    const unbind = bindCommittedInput(input, { onCommit: (value) => values.push(value) });
    input.dispatchEvent(new CompositionEvent('compositionstart'));
    input.value = 'とう';
    input.dispatchEvent(new InputEvent('input', { isComposing: true }));
    input.value = '東';
    input.dispatchEvent(new CompositionEvent('compositionend', { data: '東' }));
    input.dispatchEvent(new InputEvent('input'));
    input.value = '東x';
    input.dispatchEvent(new InputEvent('input'));
    expect(values).toEqual(['東', '東x']);
    unbind();
    expect(remove.mock.calls.map(([type]) => type).sort()).toEqual(['compositionend', 'compositionstart', 'input']);
    input.value = 'after';
    input.dispatchEvent(new InputEvent('input'));
    expect(values).toHaveLength(2);
  });
});

describe('text demo', () => {
  it('registers as a text behavior demo', () => {
    expect(demo).toMatchObject({ id: 'text-match', kind: 'behavior', family: 'text' });
  });

  it('highlights folded matches: "cafe" marks "Café", "strasse" marks "Straße"', () => {
    render(<TextMatchDemo />);
    const search = screen.getByRole('textbox', { name: 'Search sample agents' });
    fireEvent.change(search, { target: { value: 'cafe' } });
    const list = screen.getByRole('list', { name: 'Matching agents' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    expect(list.querySelector('mark')?.textContent).toBe('Café');
    fireEvent.change(search, { target: { value: 'strasse' } });
    expect(list.querySelector('mark')?.textContent).toBe('Straße');
  });

  it('keeps the filter still while an input method composes, then filters once at the commit', () => {
    render(<TextMatchDemo />);
    const search = screen.getByRole('textbox', { name: 'Search sample agents' }) as HTMLInputElement;
    const list = screen.getByRole('list', { name: 'Matching agents' });
    const all = within(list).getAllByRole('listitem').length;
    fireEvent.compositionStart(search);
    fireEvent.input(search, { target: { value: 'きょう' }, isComposing: true });
    expect(search.value).toBe('きょう');
    expect(within(list).getAllByRole('listitem')).toHaveLength(all);
    search.value = '京';
    fireEvent.compositionEnd(search, { data: '京' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    expect(list.querySelector('mark')?.textContent).toBe('京');
  });

  it('switches match modes: word starts drop a mid-word match', () => {
    render(<TextMatchDemo />);
    const search = screen.getByRole('textbox', { name: 'Search sample agents' });
    fireEvent.change(search, { target: { value: 'ush' } });
    const list = screen.getByRole('list', { name: 'Matching agents' });
    expect(within(list).getAllByRole('listitem').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Word starts' }));
    expect(within(list).queryAllByRole('listitem')).toHaveLength(0);
  });

  it('sends on Enter, adds a line on Shift+Enter, and brings back the sent message on ArrowUp', () => {
    render(<TextMatchDemo />);
    const box = screen.getByRole('textbox', { name: 'Message the sample agent' }) as HTMLTextAreaElement;
    box.focus();
    fireEvent.change(box, { target: { value: 'hello' } });
    expect(fireEvent.keyDown(box, { key: 'Enter', shiftKey: true })).toBe(true);
    fireEvent.keyDown(box, { key: 'Enter', isComposing: true });
    expect(screen.getByRole('list', { name: 'Sent messages' }).textContent).toBe('Nothing sent yet');
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(screen.getByRole('list', { name: 'Sent messages' }).textContent).toBe('hello');
    expect(box.value).toBe('');
    fireEvent.keyDown(box, { key: 'ArrowUp' });
    expect(box.value).toBe('hello');
  });
});
