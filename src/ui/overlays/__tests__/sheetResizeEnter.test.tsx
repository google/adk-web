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

// Review wave3-xfamily XH-10 (side note), R4 request 1: the sheet's resize edge resets on Enter alone. Enter with a
// command key, or Enter while an input method composes, leaves the width alone, as the core's own Enter does.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Sheet } from '../Sheet.tsx';
import { ACC_EXT_ARIA_RESIZE, ACC_NAV_EXTENSIONS_FOOT } from '../../../copy.ts';

afterEach(cleanup);

function renderSheet() {
  const onReset = vi.fn();
  render(
    <Sheet
      id="enter-sheet"
      open
      onClose={() => {}}
      title={ACC_NAV_EXTENSIONS_FOOT}
      resize={{ width: 700, min: 384, max: 900, defaultWidth: 520, label: ACC_EXT_ARIA_RESIZE, onChange: () => {}, onReset }}
    >
      <div />
    </Sheet>,
  );
  return { onReset, edge: screen.getByRole('separator', { name: ACC_EXT_ARIA_RESIZE }) };
}

describe('Sheet resize edge: Enter', () => {
  it('resets on Enter alone', () => {
    const { onReset, edge } = renderSheet();
    fireEvent.keyDown(edge, { key: 'Enter' });
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it.each([{ ctrlKey: true }, { metaKey: true }, { altKey: true }])('leaves the width alone on Enter with %o', (mods) => {
    const { onReset, edge } = renderSheet();
    fireEvent.keyDown(edge, { key: 'Enter', ...mods });
    expect(onReset).not.toHaveBeenCalled();
  });

  it('leaves the width alone on Enter while an input method composes', () => {
    const { onReset, edge } = renderSheet();
    fireEvent.keyDown(edge, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(edge, { key: 'Process', keyCode: 229 });
    expect(onReset).not.toHaveBeenCalled();
  });
});
