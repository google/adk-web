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

// Toggling tiles or Reset in KeyMetricsDialog previews live on the canvas before Save
// and restores cleanly on Cancel.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { KeyMetricsDialog } from '../../../features/metrics/KeyMetricsDialog.tsx';
import type { KeyMetricsEntry } from '../../../features/metrics/KeyMetricsSection.tsx';
import { ACC_KM_DIALOG_RESET, BUTTON_CANCEL, BUTTON_SAVE } from '../../../copy.ts';

afterEach(cleanup);

const makeEntry = (key: string, title: string, value: string): KeyMetricsEntry => ({
  key,
  status: { id: `m-${key}`, title, value },
});

describe('KeyMetricsDialog live preview', () => {
  it('streams draft key changes through onPreview on toggle and Reset before Save', () => {
    const onPreview = vi.fn();
    const onSave = vi.fn();
    const onClose = vi.fn();
    const catalog = [makeEntry('a', 'Metric A', '10'), makeEntry('b', 'Metric B', '20'), makeEntry('c', 'Metric C', '30')];
    render(
      <ThemeProvider>
        <KeyMetricsDialog
          id="km-dialog"
          open
          catalog={catalog}
          shown={['a', 'b']}
          defaults={['b', 'c']}
          onPreview={onPreview}
          onSave={onSave}
          onClose={onClose}
        />
      </ThemeProvider>,
    );

    const checkC = screen.getByRole('checkbox', { name: /Metric C/i });
    fireEvent.click(checkC);
    expect(onPreview).toHaveBeenLastCalledWith(['a', 'b', 'c']);
    expect(onSave).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: ACC_KM_DIALOG_RESET }));
    expect(onPreview).toHaveBeenLastCalledWith(['b', 'c']);

    fireEvent.click(screen.getByRole('button', { name: BUTTON_SAVE }));
    expect(onSave).toHaveBeenCalledWith(['b', 'c']);

    fireEvent.click(screen.getByRole('button', { name: BUTTON_CANCEL }));
    expect(onClose).toHaveBeenCalled();
  });
});
