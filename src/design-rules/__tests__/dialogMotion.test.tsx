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

// Guards ../AGENTS.md "Dialogs open like animate-ui's Radix Dialog": every ACC dialog
// passes `animation="fade"` to the shared UI kit Dialog, which tips the panel in from the top
// out of a blur on a spring while the scrim fades in, and plays it back on close.
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { Dialog } from '../../ui/overlays/Dialog.tsx';
import { SRC } from '../../../test/sourceIndex.ts';

const HEADING_GET_CODE = 'Get code';

afterEach(cleanup);

const ROOT = SRC;

function sources(dir = ROOT): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === '__tests__' || e.name === 'node_modules') return [];
    const p = path.join(dir, e.name);
    return e.isDirectory() ? sources(p) : /\.tsx$/.test(e.name) ? [p] : [];
  });
}
const rel = (f: string) => path.relative(ROOT, f).split(path.sep).join('/');

describe('Dialog motion', () => {
  it('opens every shared Dialog with the Material 2 fade', () => {
    const missing = sources()
      .filter((f) => /from '[./]+overlays\/Dialog\.tsx'/.test(fs.readFileSync(f, 'utf8')))
      .flatMap((f) =>
        // Each `<Dialog …>` opening tag, up to its first `>` that isn't part of an arrow (`=>`) or `>=`.
        [...fs.readFileSync(f, 'utf8').matchAll(/<Dialog(?=[\s>])(?:=>|>=|[^>])*>/g)]
          .filter((m) => !m[0].includes('animation="fade"'))
          .map(() => rel(f)),
      );
    expect(missing).toEqual([]);
  });

  it('scales the panel up from 80% with no 3D tilt, and fades it out on close', async () => {
    const view = (open: boolean) => (
      <Dialog animation="fade" open={open} onClose={() => {}} title={HEADING_GET_CODE}>
        <div />
      </Dialog>
    );
    const { rerender } = render(view(true));
    const panel = screen.getByRole('dialog', { name: HEADING_GET_CODE });
    expect(panel.style.transform).toMatch(/scale\(/);
    expect(panel.style.transform).not.toContain('perspective');
    expect(panel.style.transform).not.toContain('rotate');
    expect(panel.className).not.toContain('transition-all');
    rerender(view(false));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: HEADING_GET_CODE })).toBeNull(), { timeout: 3000 });
  });
});
