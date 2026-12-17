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

// The section-header guidance names `SectionHeader` for Home's groups, but
// `HomeGroup` drew its own title line, with an end slot pulled `-my-1.5` that a 40px control grew to 28px. The
// line now draws through the section-header pattern's `SectionTitleRow` in its `fold` look: the 24px end slot owner,
// the count part, the folded summary on the line, the fold group's reveal.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { HomeGroup, type HomeGroupSpec } from '../HomeGroups.tsx';
import { SECTION_FOLD_GROUP } from '../../../sdk/patterns/section-header/SectionHeader.tsx';

// Test fixtures, not product copy.
const T = { label: 'Agents', summary: '3 awake', body: 'Body' };

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const spec = (extra: Partial<HomeGroupSpec> = {}): HomeGroupSpec => ({
  id: 'agents',
  label: T.label,
  Body: () => <p>{T.body}</p>,
  count: 4,
  foldedSummary: T.summary,
  ...extra,
});

describe('a Home group draws its title line through the section-header pattern', () => {
  it('the row is the pattern\'s row, its title and count the pattern\'s parts', () => {
    render(<HomeGroup spec={spec()} delay={0} onToggleFold={() => {}} />);
    const row = document.querySelector('[data-home-group-title-row]')!;
    expect(row.getAttribute('data-sdk-part')).toBe('section-header-row');
    expect(screen.getByRole('heading', { level: 2, name: T.label }).getAttribute('data-sdk-part')).toBe('section-header-title');
    expect(row.querySelector('[data-sdk-part="section-header-count"]')!.textContent).toContain('4');
    expect(document.querySelector('[data-home-group="agents"]')!.className).toContain(SECTION_FOLD_GROUP);
  });

  it('its controls sit in the 24px end slot, so a 40px control cannot grow the line (FT-06)', () => {
    render(<HomeGroup spec={spec()} delay={0} onToggleFold={() => {}} />);
    const end = document.querySelector<HTMLElement>('[data-home-group-end]')!;
    const run = end.closest('[data-sdk-part="section-header-run"]')!;
    expect(run.className.split(' ')).toEqual(expect.arrayContaining(['flex', 'h-6', 'items-center', 'self-center']));
    expect(end.className).not.toContain('-my-1.5');
    expect(end.className).toContain('opacity-0');
  });

  it('folded, the summary stands on the line; the title toggles the fold', () => {
    const onToggleFold = vi.fn();
    render(<HomeGroup spec={spec()} delay={0} folded onToggleFold={onToggleFold} />);
    const row = document.querySelector('[data-home-group-title-row]')!;
    expect(row.querySelector('[data-home-group-summary]')!.textContent).toBe(T.summary);
    fireEvent.click(screen.getByRole('heading', { level: 2, name: T.label }));
    expect(onToggleFold).toHaveBeenCalledWith('agents');
  });
});
