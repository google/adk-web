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

// `FormDialog`'s header: the optional `titleContent` slot, a field in the title's place (a section's name in its Edit
// dialog; the title line holds the name and nothing else, so there is no `headerEnd` slot), and the header's hairline
// while the body is scrolled (so rows never scroll flush under the subheadline).
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { FormDialog } from '../fields.tsx';

afterEach(cleanup);

const TITLE = 'Cost & usage';
const LEAD = 'Pick the key stats shown in Cost & usage.';
const FIELD = 'Section name';
const ROW = 'Row';

const draw = (titleContent?: React.ReactNode, keepTop?: boolean) =>
  render(
    <FormDialog id="fd" open onClose={() => {}} title={TITLE} lead={LEAD} titleContent={titleContent} keepTop={keepTop} actions={<button>OK</button>}>
      <p>{ROW}</p>
    </FormDialog>,
  );

describe('FormDialog titleContent', () => {
  it('draws the title alone on its line without it, as before, and has no end slot on the title line', () => {
    draw();
    const header = screen.getByRole('dialog').querySelector('form > header')!;
    expect(header.querySelector('[data-dialog-title-line], [data-dialog-header-end]')).toBeNull();
    expect(header.firstElementChild?.tagName).toBe('H2');
    expect(header.firstElementChild?.textContent).toBe(TITLE);
    expect(header.querySelector('button')).toBeNull();
  });

  it('draws the field inside the heading, which still names the dialog, with the subheadline under it', () => {
    draw(<input aria-label={FIELD} defaultValue={TITLE} />);
    const header = screen.getByRole('dialog').querySelector('form > header')!;
    const title = header.firstElementChild as HTMLElement;
    expect(title.tagName).toBe('H2');
    expect(title.className.split(' ')).toEqual(expect.arrayContaining(['headline-small', 'flex', 'min-w-0']));
    expect(title.contains(screen.getByRole('textbox', { name: FIELD }))).toBe(true);
    expect(screen.getByRole('dialog').getAttribute('aria-labelledby')).toBe(title.id);
    expect(header.querySelector('button')).toBeNull();
    expect(title.nextElementSibling?.textContent).toBe(LEAD);
  });

  it('passes keepTop to the kit Dialog; unset, the dialog centers as before', () => {
    draw(undefined, true);
    expect(screen.getByRole('dialog').hasAttribute('data-dialog-keep-top')).toBe(true);
    cleanup();
    draw();
    expect(screen.getByRole('dialog').hasAttribute('data-dialog-keep-top')).toBe(false);
  });
});

describe('FormDialog header hairline', () => {
  it('shows the hairline while the body is scrolled away from its top, and still reports both scroll edges', () => {
    draw();
    const dialog = screen.getByRole('dialog');
    const header = dialog.querySelector('form > header')!;
    const body = dialog.querySelector<HTMLElement>('[data-dialog-body]')!;
    expect(header.className).toMatch(/\bpb-3\b/);
    expect(body.className).toMatch(/\bpt-1\b/);
    const line = header.querySelector('[data-dialog-header-hairline]')!;
    expect(line.getAttribute('data-dialog-header-hairline')).toBe('hidden');
    Object.defineProperty(body, 'scrollHeight', { configurable: true, value: 900 });
    Object.defineProperty(body, 'clientHeight', { configurable: true, value: 400 });
    body.scrollTop = 40;
    fireEvent.scroll(body);
    expect(line.getAttribute('data-dialog-header-hairline')).toBe('shown');
    expect(body.getAttribute('data-scroll-edges')).toBe('top bottom');
    // The top edge is the hairline now; only the bottom fades (jsdom drops `mask-image`: checked in the browser).
    body.scrollTop = 0;
    fireEvent.scroll(body);
    expect(line.getAttribute('data-dialog-header-hairline')).toBe('hidden');
  });
});
