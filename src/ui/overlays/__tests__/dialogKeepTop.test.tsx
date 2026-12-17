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

// The kit Dialog's `keepTop` (optional, off by default; without it a dialog re-centers when its
// content grows under the pointer) and its header's scroll hairline (rows scrolled flush under the title).
import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Dialog } from '../Dialog.tsx';

afterEach(cleanup);

const TITLE = 'Title';
const GROW = 'Grow';
const ROW = 'Row';
const BODY = 'Body';
const frames = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 40));
  });

let offset: PropertyDescriptor | undefined;
let top = 172;
beforeEach(() => {
  offset = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetTop');
  Object.defineProperty(HTMLElement.prototype, 'offsetTop', {
    configurable: true,
    get() {
      return (this as HTMLElement).getAttribute('role') === 'dialog' ? top : 0;
    },
  });
});
afterEach(() => {
  if (offset) Object.defineProperty(HTMLElement.prototype, 'offsetTop', offset);
  top = 172;
});

const Host: React.FC<{ keepTop?: boolean }> = ({ keepTop }) => {
  const [rows, setRows] = useState(2);
  return (
    <Dialog open onClose={() => {}} title={TITLE} animation="fade" keepTop={keepTop} actions={<button>OK</button>}>
      <button onClick={() => setRows((n) => n + 10)}>{GROW}</button>
      {Array.from({ length: rows }, (_, i) => (
        <p key={i}>
          {ROW} {i}
        </p>
      ))}
    </Dialog>
  );
};
const panel = () => screen.getByRole('dialog');

describe('Dialog keepTop', () => {
  it('is off by default: the dialog centers, with no kept top and no inline placement', async () => {
    render(<Host />);
    await frames();
    expect(panel().hasAttribute('data-dialog-keep-top')).toBe(false);
    expect(panel().parentElement!.className).toMatch(/\bitems-center\b/);
    expect(panel().style.marginTop).toBe('');
    expect(panel().style.maxHeight).toBe('');
  });

  it('keeps the top it opened at while its content grows, as tall as the window allows under it', async () => {
    render(<Host keepTop />);
    await frames();
    expect(panel().getAttribute('data-dialog-keep-top')).toBe('kept');
    expect(panel().parentElement!.className).toMatch(/\bitems-start\b/);
    // The frame's 16px padding plus the margin: the panel's top stays at 172.
    expect(panel().style.marginTop).toBe('156px');
    expect(panel().style.maxHeight).toBe('calc(100vh - 204px)');
    top = 40; // what re-centering would give once the content grew
    fireEvent.click(screen.getByRole('button', { name: GROW }));
    await frames();
    expect(panel().style.marginTop).toBe('156px');
  });

  it('centers again on a window resize, then keeps the new top', async () => {
    render(<Host keepTop />);
    await frames();
    top = 120;
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    await frames();
    expect(panel().getAttribute('data-dialog-keep-top')).toBe('kept');
    expect(panel().style.marginTop).toBe('104px');
  });
});

describe('Dialog header hairline', () => {
  it('shows the hairline under the title only while the body is scrolled away from its top; the gap under the title stays 16px', () => {
    render(<Host />);
    const header = panel().querySelector('header')!;
    const body = panel().querySelector<HTMLElement>('[data-dialog-body]')!;
    // 12px under the title in the header, 4px of room in the body: 16px as before, the scroll edge 12px under the title.
    expect(header.className).toMatch(/\bpb-3\b/);
    expect(body.className).toMatch(/\bpt-1\b/);
    expect(body.className).not.toMatch(/\bmt-4\b/);
    const line = header.querySelector('[data-dialog-header-hairline]')!;
    expect(line.getAttribute('data-dialog-header-hairline')).toBe('hidden');
    expect(line.className).toContain('bg-ui-on-surface-low');
    body.scrollTop = 30;
    fireEvent.scroll(body);
    expect(line.getAttribute('data-dialog-header-hairline')).toBe('shown');
    body.scrollTop = 0;
    fireEvent.scroll(body);
    expect(line.getAttribute('data-dialog-header-hairline')).toBe('hidden');
  });

  it('draws no hairline where the caller owns the body (fullWidthContent)', () => {
    render(
      <Dialog open onClose={() => {}} title={TITLE} fullWidthContent>
        <p>{BODY}</p>
      </Dialog>,
    );
    expect(panel().querySelector('[data-dialog-header-hairline]')).toBeNull();
    expect(panel().querySelector('[data-dialog-body]')).toBeNull();
  });
});
