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

// Key metrics inline editing Cancel and Save: clicking Edit enters inline editing directly on the
// section with icon-only Cancel (`close`) and Save (tonal checkmark) in the header run (no Reset to default, no Edit
// YAML, no Done text button), inline card delete, and a tail Ghost Card whose catalog menu adds hidden metrics.
// Save commits edits and exits; Cancel and Escape revert all edits made during the session (including deleting the last
// card) and restore default storage when the section started at defaults.
import React, { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { KeyMetricsSection, type KeyMetricsEntry } from '../../../features/metrics/KeyMetricsSection.tsx';
import { resetHoverQuietForTests } from '../../../ui/tooltip/hoverQuiet.ts';
import { resetAccHoverForTests } from '../../../ui/shared/calm/hover.ts';
import { accInlineEditSectionCancel, accInlineEditSectionSave } from '../../../copy.ts';

beforeEach(() => {
  window.localStorage.clear();
  resetHoverQuietForTests();
  resetAccHoverForTests();
});

const entry = (key: string, title: string, value: string): KeyMetricsEntry => ({ key, status: { id: `x-stat-${key}`, title, value } });
const CATALOG: KeyMetricsEntry[] = [
  entry('tokens', 'Tokens this month', '13.4B'),
  entry('spend', 'Spend this month', '$2.86k'),
  entry('errors', 'Error rate', '1.2%'),
  entry('latency', 'p95 latency', '3.1 s'),
];
/** Not the catalog's order, so reverting to default checks order too. */
const DEFAULTS = ['latency', 'errors'];

/** A page as the stores keep it: the stored list, else the default; Reset clears the store. */
const Host: React.FC<{ stored: string[] | null; defaults?: string[]; onKeys: (k: string[]) => void; onCleared: () => void }> = ({
  stored: initial,
  defaults,
  onKeys,
  onCleared,
}) => {
  const [stored, setStored] = useState(initial);
  const shown = stored ?? defaults ?? CATALOG.map((e) => e.key);
  return (
    <KeyMetricsSection
      id="x-kpis"
      catalog={CATALOG}
      shown={shown}
      onChange={(k) => {
        setStored(k);
        onKeys(k);
      }}
      onReset={() => {
        setStored(null);
        onCleared();
      }}
      defaults={defaults}
    />
  );
};

const cards = () => [...document.querySelectorAll('#x-kpis [data-acc-status-item]')].map((li) => li.getAttribute('data-acc-status-item'));
const el = (suffix: string) => document.getElementById(`x-kpis-${suffix}`) as HTMLButtonElement;

/** `defaults: null` renders a page that names no defaults. */
const enterEdit = async (stored: string[] | null, defaults: string[] | null = DEFAULTS) => {
  const onKeys = vi.fn();
  const onCleared = vi.fn();
  render(<Host stored={stored} defaults={defaults ?? undefined} onKeys={onKeys} onCleared={onCleared} />);
  fireEvent.click(document.getElementById('x-kpis-edit')!);
  await waitFor(() => expect(el('save')).toBeTruthy());
  return { onKeys, onCleared };
};

describe('Key metrics inline editing Cancel and Save', () => {
  it('shows icon-only Cancel before tonal Save in the inline edit header run with no Reset, YAML, Done, or modal', async () => {
    await enterEdit(['tokens', 'spend']);
    const bar = el('cancel').parentElement!;
    expect([...bar.children].map((c) => c.id)).toEqual(['x-kpis-cancel', 'x-kpis-save']);
    expect(el('cancel').getAttribute('aria-label')).toBe(accInlineEditSectionCancel('Key metrics'));
    expect(el('save').getAttribute('aria-label')).toBe(accInlineEditSectionSave('Key metrics'));
    expect(el('cancel').type).toBe('button');
    expect(el('save').type).toBe('button');
    expect(document.getElementById('x-kpis-reset')).toBeNull();
    expect(document.getElementById('x-kpis-yaml')).toBeNull();
    expect(document.getElementById('x-kpis-done')).toBeNull();
    expect(document.getElementById('x-kpis-add-module')).toBeNull();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('commits added and removed cards on Save and exits inline edit mode', async () => {
    const { onKeys } = await enterEdit(['tokens', 'spend']);
    fireEvent.click(document.getElementById('x-stat-tokens-delete')!);
    expect(cards()).toEqual(['x-stat-spend']);
    fireEvent.click(el('ghost-card'));
    const latencyItem = await waitFor(() => {
      const item = document.getElementById('x-kpis-add-catalog-latency');
      expect(item).toBeTruthy();
      return item!;
    });
    fireEvent.click(latencyItem);
    expect(onKeys).toHaveBeenLastCalledWith(['spend', 'latency']);
    fireEvent.click(el('save'));
    expect(document.getElementById('x-kpis-save')).toBeNull();
    expect(cards()).toEqual(['x-stat-spend', 'x-stat-latency']);
  });

  it('reverts card deletions, additions, and title edits on Cancel, restoring default storage when starting at defaults', async () => {
    const { onCleared } = await enterEdit(null);
    expect(cards()).toEqual(['x-stat-latency', 'x-stat-errors']);
    fireEvent.change(document.getElementById('x-kpis-name')!, { target: { value: 'Temporary title' } });
    fireEvent.click(el('ghost-card'));
    const tokensItem = await waitFor(() => {
      const item = document.getElementById('x-kpis-add-catalog-tokens');
      expect(item).toBeTruthy();
      return item!;
    });
    fireEvent.click(tokensItem);
    expect(cards()).toEqual(['x-stat-latency', 'x-stat-errors', 'x-stat-tokens']);

    fireEvent.click(el('cancel'));
    expect(document.getElementById('x-kpis-save')).toBeNull();
    expect(onCleared).toHaveBeenCalledTimes(1);
    expect(cards()).toEqual(['x-stat-latency', 'x-stat-errors']);
    expect(document.getElementById('x-kpis-title')?.textContent).toBe('Key metrics');
  });

  it('cancels with no writes when nothing changed', async () => {
    const { onKeys, onCleared } = await enterEdit(null);
    fireEvent.click(el('cancel'));
    expect(document.getElementById('x-kpis-save')).toBeNull();
    expect(cards()).toEqual(['x-stat-latency', 'x-stat-errors']);
    expect(onKeys).not.toHaveBeenCalled();
    expect(onCleared).not.toHaveBeenCalled();
  });

  it('restores the previous custom list on Cancel and on Escape', async () => {
    const { onKeys } = await enterEdit(['tokens', 'spend']);
    fireEvent.click(document.getElementById('x-stat-tokens-delete')!);
    expect(cards()).toEqual(['x-stat-spend']);
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(document.getElementById('x-kpis-save')).toBeNull());
    expect(onKeys).toHaveBeenLastCalledWith(['tokens', 'spend']);
    expect(cards()).toEqual(['x-stat-tokens', 'x-stat-spend']);
  });

  it('shows the tail Ghost Card when the last card is deleted inline and restores it on Cancel', async () => {
    await enterEdit(['tokens']);
    fireEvent.click(document.getElementById('x-stat-tokens-delete')!);
    await waitFor(() => expect(cards()).toEqual([]));
    expect(el('ghost-card')).toBeTruthy();
    fireEvent.click(el('cancel'));
    await waitFor(() => expect(cards()).toEqual(['x-stat-tokens']));
  });
});
