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

// A body draws its Edit control only once it has loaded, so the section frame's Edit stands
// in until then and enters inline editing. When the body then claims Edit while inline editing is active, the claim
// takes only the frame's idle button: inline editing and the typed name stay, Done commits it, and focus returns to the
// body's Edit on the same line.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { HomeGroup } from '../../HomeGroups.tsx';
import { HeaderControl } from '../../../../platform/shared/HeaderControl.tsx';
import {
  SectionDeleteProvider,
  useSectionEdit,
  type SectionDeleteValue,
} from '../../../../platform/views/sectionDelete.tsx';
import { useSectionInlineEdit } from '../../../../platform/views/sectionInlineEdit.tsx';
import { ACC_SECTION_NAME_FIELD, accEditSection } from '../../../../copy.ts';

// Test fixtures, not product copy.
const T = { name: 'Fleet map', typed: 'Fleet map west', bodyEdit: 'Edit the body', lead: 'Lead control' };

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

/** A body whose inline edit control claims Edit while mounted and hides itself while inline editing is active. */
const ClaimingBody: React.FC = () => {
  useSectionEdit();
  const inlineEdit = useSectionInlineEdit();
  return (
    <HeaderControl>
      <button type="button">{T.lead}</button>
      {!inlineEdit?.editing && (
        <button type="button" id="body-edit" aria-label={T.bodyEdit} onClick={() => inlineEdit?.setEditing(true)}>
          {T.bodyEdit}
        </button>
      )}
    </HeaderControl>
  );
};

function setup() {
  const renameSection = vi.fn();
  const value: SectionDeleteValue = {
    viewId: 'view',
    shownIds: ['fleet', 'other'],
    canDelete: () => true,
    deleteSection: () => true,
    renameSection,
  };
  const renderSection = (loaded: boolean) => (
    <ThemeProvider>
      <SectionDeleteProvider value={value}>
        <HomeGroup
          spec={{
            id: 'fleet',
            label: T.name,
            Body: loaded ? ClaimingBody : () => null,
            scope: { viewId: 'view', sectionId: 'fleet', own: false, title: T.name, defaultTitle: T.name },
          }}
          delay={0}
        />
      </SectionDeleteProvider>
    </ThemeProvider>
  );
  const view = render(renderSection(false));
  return { renameSection, load: () => act(() => view.rerender(renderSection(true))) };
}

const frameEdit = () => document.querySelector<HTMLButtonElement>('[data-home-group-edit]');
const nameField = () => screen.getByRole('textbox', { name: ACC_SECTION_NAME_FIELD }) as HTMLInputElement;

describe('a body that claims Edit while the frame’s inline edit is active', () => {
  it('keeps inline editing and the typed name, takes only the frame button, and hands focus to the body Edit on Done', async () => {
    const { renameSection, load } = setup();
    // Loading: the frame's Edit is the section's one Edit.
    expect(frameEdit()!.getAttribute('aria-label')).toBe(accEditSection(T.name));
    fireEvent.click(frameEdit()!);
    const field = await waitFor(() => nameField());
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.change(field, { target: { value: T.typed } });

    // The body loads and claims Edit while inline editing is active.
    load();
    expect(frameEdit(), 'the claim takes the frame button').toBeNull();
    expect(nameField().value, 'typed inline name stays').toBe(T.typed);

    // Save commits the typed name, exits inline edit, and leaves the body's Edit on the line.
    const save = document.getElementById('fleet-save')!;
    fireEvent.keyDown(save, { key: 'Enter' });
    fireEvent.click(save);
    expect(renameSection).toHaveBeenCalledWith('fleet', T.typed);
    await waitFor(() => expect(screen.getAllByRole('button', { name: T.bodyEdit })).toHaveLength(1));
    await waitFor(() => expect(document.activeElement?.id).toBe('body-edit'));
  });

  it('a claim before entering edit leaves the frame no button and shows the body Edit alone', () => {
    const { load } = setup();
    load();
    expect(frameEdit()).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getAllByRole('button', { name: T.bodyEdit })).toHaveLength(1);
  });
});
