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

// Fold and reorder are abilities of a section, off by default. Both forms of the
// section-header pattern against their contracts: a section with no ability shows no chevron and no grip, its title
// toggles nothing, and nothing is stored; a section whose host passes the abilities folds through the host's toggle,
// and the pattern still keeps no state of its own.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { SectionHeader } from '../SectionHeader.tsx';
import { sectionHeaderFoldTreatment, sectionHeaderNoAbilitiesTreatment, sectionHeaderTreatment } from '../treatment.ts';
import { checkTreatment } from '../../../testing/treatment.ts';
import { press } from '../../../testing/input.ts';
import { HeaderIconButton } from '../../../../ui/shared/HeaderIconButton.tsx';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';

// Test fixtures, not product copy.
const T = { title: 'Agents', summary: '4 agents', fold: 'Fold Agents', move: 'Move Agents', body: 'Body' };

const fails = (root: Element, contract: Parameters<typeof checkTreatment>[1]) =>
  checkTreatment(root, contract).failures.map((f) => `${f.id}: ${f.message}`);

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('section abilities: fold and reorder, off by default', () => {
  it('a section with no ability: no chevron, no grip, a title that toggles nothing, nothing stored', () => {
    const { container } = render(
      <SectionHeader id="s" title={T.title}>
        <p>{T.body}</p>
      </SectionHeader>,
    );
    const root = container.querySelector('[data-sdk-pattern="section-header"]')!;
    expect(fails(root, sectionHeaderTreatment)).toEqual([]);
    expect(fails(root, sectionHeaderNoAbilitiesTreatment)).toEqual([]);
    expect(fails(root, sectionHeaderFoldTreatment).length).toBeGreaterThan(0);
    expect(root.querySelectorAll('button, [aria-expanded], [aria-roledescription], [draggable="true"]')).toHaveLength(0);
    const title = root.querySelector<HTMLElement>('[data-sdk-part="section-header-title"]')!;
    expect(title.hasAttribute('tabindex')).toBe(false);
    fireEvent.click(title);
    expect(root.querySelector('p')!.textContent).toBe(T.body);
    expect(localStorage.length).toBe(0);
  });

  it('the fold look without the toggle (Builder Home) is still a section with no ability', () => {
    const { container } = render(
      <SectionHeader id="s" title={T.title} fold={{ summary: <span>{T.summary}</span> }}>
        <p>{T.body}</p>
      </SectionHeader>,
    );
    const root = container.querySelector('[data-sdk-pattern="section-header"]')!;
    expect(fails(root, sectionHeaderNoAbilitiesTreatment)).toEqual([]);
    const title = root.querySelector<HTMLElement>('[data-sdk-part="section-header-title"]')!;
    expect(title.classList.contains('cursor-pointer')).toBe(false);
    expect(root.querySelectorAll('button')).toHaveLength(0);
    expect(localStorage.length).toBe(0);
  });

  it('a section whose host passes both abilities folds through the host and keeps no state of its own', async () => {
    const onToggle = vi.fn();
    const Host: React.FC = () => {
      const [open, setOpen] = React.useState(true);
      const toggle = () => {
        onToggle();
        setOpen((o) => !o);
      };
      return (
        <SectionHeader
          id="s"
          title={T.title}
          fold={{ onToggle: toggle, summary: open ? null : <span>{T.summary}</span> }}
          actions={
            <>
              <HeaderIconButton id="s-move" icon="drag_indicator" label={T.move} data-home-group-grip="" />
              <HeaderIconButton id="s-fold" icon="expand_less" label={T.fold} aria-expanded={open} onClick={toggle} />
            </>
          }
        >
          {open && <p>{T.body}</p>}
        </SectionHeader>
      );
    };
    const { container } = render(
      <ThemeProvider>
        <Host />
      </ThemeProvider>,
    );
    const root = container.querySelector('[data-sdk-pattern="section-header"]')!;
    expect(fails(root, sectionHeaderFoldTreatment)).toEqual([]);
    expect(fails(root, sectionHeaderNoAbilitiesTreatment).length).toBeGreaterThan(0);
    const chevron = root.querySelector<HTMLElement>('#s-fold')!;
    expect(root.querySelector('[data-home-group-grip]')).not.toBeNull();
    chevron.focus();
    await act(() => press(document, 'Enter'));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(root.querySelector('p')).toBeNull();
    expect(root.textContent).toContain(T.summary);
    fireEvent.click(root.querySelector('[data-sdk-part="section-header-title"]')!);
    expect(onToggle).toHaveBeenCalledTimes(2);
    expect(root.querySelector('p')!.textContent).toBe(T.body);
    // The fold and the order are the host's state: the pattern stored nothing.
    expect(localStorage.length).toBe(0);
  });
});
