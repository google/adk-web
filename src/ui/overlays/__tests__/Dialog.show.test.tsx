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

// The Dialog's own enter and exit (`animation="scale"`, the default): it mounts hidden so the first frame paints the
// start of the transition, shows two frames later, hides the moment it closes and unmounts once the exit has played.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { Dialog } from '../Dialog.tsx';
import { FormDialog } from '../../../platform/shared/fields.tsx';

afterEach(cleanup);

const TITLE = 'Title';
const BODY = 'body';
const noop = () => {};
const panel = () => document.querySelector<HTMLElement>('[role="dialog"]');
const classes = () => panel()?.className.split(' ') ?? [];
const dialog = (open: boolean) => (
  <Dialog open={open} onClose={noop} title={TITLE}>
    {BODY}
  </Dialog>
);

describe('Dialog show and hide', () => {
  it('stays unmounted while closed', () => {
    render(dialog(false));
    expect(panel()).toBeNull();
  });

  it('mounts hidden when it opens, then shows', async () => {
    const { rerender } = render(dialog(false));
    rerender(dialog(true));
    expect(classes()).toContain('opacity-0');
    expect(classes()).toContain('scale-95');
    await waitFor(() => expect(classes()).toContain('opacity-100'));
    expect(classes()).toContain('scale-100');
  });

  it('mounted open, is hidden on its first frame, then shows', async () => {
    render(dialog(true));
    expect(classes()).toContain('opacity-0');
    await waitFor(() => expect(classes()).toContain('opacity-100'));
  });

  it('hides the moment it closes and unmounts once the exit has played', async () => {
    const { rerender } = render(dialog(true));
    await waitFor(() => expect(classes()).toContain('opacity-100'));
    rerender(dialog(false));
    expect(classes()).toContain('opacity-0');
    await waitFor(() => expect(panel()).toBeNull(), { timeout: 1500 });
  });

  it('opened again before the exit ends, stays mounted and shows', async () => {
    const { rerender } = render(dialog(true));
    await waitFor(() => expect(classes()).toContain('opacity-100'));
    rerender(dialog(false));
    rerender(dialog(true));
    await waitFor(() => expect(classes()).toContain('opacity-100'));
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(panel()).not.toBeNull();
  });

  it('caps height at viewport - 64px with a scrolling body and non-shrinking header/actions', () => {
    render(
      <Dialog open onClose={noop} title={TITLE} actions={<button type="button">{BODY}</button>}>
        <p>{BODY}</p>
      </Dialog>,
    );
    const dialogEl = panel()!;
    expect(dialogEl.className.split(/\s+/)).toContain('max-h-[calc(100vh-64px)]');

    const header = dialogEl.querySelector('header')!;
    const footer = dialogEl.querySelector('footer')!;
    expect(header.className.split(/\s+/)).toContain('shrink-0');
    expect(footer.className.split(/\s+/)).toContain('shrink-0');

    const scroller = dialogEl.children[1] as HTMLElement;
    const scrollerClasses = scroller.className.split(/\s+/);
    expect(scrollerClasses).toContain('overflow-y-auto');
    expect(scrollerClasses).not.toContain('overflow-hidden');
  });

  it('caps FormDialog at viewport - 64px with a scrolling body and non-shrinking header/actions', () => {
    render(
      <FormDialog id="tall-form" open onClose={noop} title={TITLE} actions={<button type="button">{BODY}</button>}>
        <p>{BODY}</p>
      </FormDialog>,
    );
    const dialogEl = panel()!;
    expect(dialogEl.className.split(/\s+/)).toContain('max-h-[calc(100vh-64px)]');

    const form = document.getElementById('tall-form')!;
    const header = form.querySelector('header')!;
    const footer = form.querySelector('footer')!;
    expect(header.className.split(/\s+/)).toContain('shrink-0');
    expect(footer.className.split(/\s+/)).toContain('shrink-0');

    const body = form.children[1] as HTMLElement;
    expect(body.className.split(/\s+/)).toContain('overflow-y-auto');
  });
});
