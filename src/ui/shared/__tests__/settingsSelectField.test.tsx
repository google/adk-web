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

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { SettingsSelectField } from '../SettingsFields.tsx';
import { Rows, FormSelectField } from '../../../platform/shared/fields.tsx';
import { ADK_PAGE_ENVIRONMENT } from '../../../copy.ts';

afterEach(cleanup);

const OPTIONS = [
  { value: 'new', label: 'New repo' },
  { value: 'old', label: 'Existing repo' },
];

function expectDropdownField(id: string, label: string) {
  const field = document.getElementById(id)!;
  expect(field.tagName).toBe('BUTTON');
  expect(field).toHaveAttribute('aria-haspopup', 'listbox');
  const inside = document.getElementById(`${id}-label`)!;
  const value = document.getElementById(`${id}-value`)!;
  expect(field.contains(inside), 'the label is inside the box').toBe(true);
  expect(inside.textContent).toBe(label);
  expect(inside.compareDocumentPosition(value) & Node.DOCUMENT_POSITION_FOLLOWING, 'the label comes before the value').toBeTruthy();
  expect(field).toHaveAttribute('aria-labelledby', `${id}-label ${id}-value`);
  expect(inside.className).toContain('body-small');
  expect(inside.className).toContain('text-ui-on-surface-variant');
  expect(value.className).toContain('body-medium');
  expect(value.className).toContain('text-ui-on-surface');
  const cls = field.className.split(/\s+/);
  expect(cls).toEqual(expect.arrayContaining(['rounded-small', 'p-2', 'bg-ui-surface-dim']));
  expect(cls.filter((c) => /^(h-8|h-9|rounded-large|rounded-full|border)$/.test(c)), 'no pill, no fixed height, no outline').toEqual([]);
  const glyphs = [...field.querySelectorAll('[aria-hidden]')].filter((g) => g.textContent === 'arrow_drop_down');
  expect(glyphs).toHaveLength(1);
  expect((glyphs[0] as HTMLElement).style.fontSize).toBe('24px');
  expect(screen.getAllByText(label)).toHaveLength(1);
  return field;
}

describe('SettingsSelectField and FormSelectField', () => {
  it('holds its label inside its box and opens the listbox', () => {
    const onChange = vi.fn();
    render(<SettingsSelectField row={{ id: 'repo', label: 'Repository', value: 'new', options: OPTIONS, onChange }} />);
    const field = expectDropdownField('repo', 'Repository');
    expect(field).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(field);
    expect(field).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Existing repo' }));
    expect(onChange).toHaveBeenCalledWith('old');
  });

  it('a dialog pick is the same field, with no label column beside it', () => {
    render(
      <Rows>
        <FormSelectField id="env" label={ADK_PAGE_ENVIRONMENT} value="new" options={OPTIONS} onChange={() => {}} />
      </Rows>,
    );
    expectDropdownField('env', ADK_PAGE_ENVIRONMENT);
  });
});
