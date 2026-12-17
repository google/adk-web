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

// The canvas tab strip with closable tabs: the active tab's ✕ is a real button, but it sits outside the tablist (drawn
// over the tab's `CloseSlot`), so the tablist holds tabs only and passes the tabs rule set with closable tabs too
// (the rule `items` would otherwise report the ✕ as a stray focusable element).
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { TabStrip } from '../TabStrip.tsx';
import { checkPattern } from '../../../../sdk/testing/checkPattern.ts';
import { formatReport } from '../../../../sdk/testing/engine.ts';
import { press } from '../../../../sdk/testing/input.ts';
import { resetInputTracking } from '../../../../sdk/core/kernel/index.ts';

const run = (step: () => Promise<void>) => act(step);

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
});

type Tab = 'graph' | 'trace' | 'events';

const Strip: React.FC<{ onClose?: (t: Tab) => void }> = ({ onClose = () => {} }) => {
  const [tabs, setTabs] = useState<Tab[]>(['graph', 'trace', 'events']);
  const [active, setActive] = useState<Tab>('trace');
  return (
    <>
      <TabStrip<Tab>
        tabs={tabs}
        active={active}
        labelOf={(t) => t}
        glyphOf={() => 'account_tree'}
        idOf={(t) => `c-tab-${t}`}
        panelId="c-panel"
        onSelect={setActive}
        onClose={(t) => {
          onClose(t);
          const next = tabs.filter((x) => x !== t);
          setTabs(next);
          if (t === active) setActive(next[0]!);
        }}
        closable={(t) => t !== 'graph'}
      />
      <div id="c-panel" role="tabpanel" aria-labelledby={`c-tab-${active}`} />
    </>
  );
};

describe('the canvas tab strip with closable tabs', () => {
  it('passes checkPattern("tabs") with the ✕ shown on the active tab', async () => {
    const { container } = render(<Strip />);
    expect(document.getElementById('c-tab-trace-close')).not.toBeNull();
    const report = await checkPattern(container, 'tabs', { run });
    expect(report.passed, formatReport(report)).toBe(true);
  });

  it('keeps the ✕ out of the tablist, a slot in the active pill holding its room', () => {
    render(<Strip />);
    const list = screen.getByRole('tablist');
    const close = document.getElementById('c-tab-trace-close')!;
    expect(list.contains(close)).toBe(false);
    expect([...list.querySelectorAll('button, a[href], [tabindex]')].every((el) => el.getAttribute('role') === 'tab')).toBe(true);
    const slot = list.querySelector('[data-tab-close-slot]')!;
    expect(slot.getAttribute('aria-hidden')).toBe('true');
    expect(slot.closest('[data-tab]')!.getAttribute('data-tab')).toBe('trace');
    // One slot, on the active tab only; a pinned tab has none.
    expect(list.querySelectorAll('[data-tab-close-slot]')).toHaveLength(1);
  });

  it('reaches the ✕ with Tab after the active tab, names it, and closes on a press', async () => {
    const onClose = vi.fn();
    render(<Strip onClose={onClose} />);
    await act(async () => screen.getByRole('tab', { name: 'trace' }).focus());
    await press(document, 'Tab', run);
    const close = document.activeElement as HTMLElement;
    expect(close.id).toBe('c-tab-trace-close');
    expect(close.getAttribute('aria-label')).toMatch(/trace/);
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledWith('trace');
    // The pinned tab that becomes active draws no ✕.
    expect(screen.getByRole('tab', { name: 'graph' }).getAttribute('aria-selected')).toBe('true');
    expect(document.getElementById('c-tab-graph-close')).toBeNull();
    expect(screen.getByRole('tablist').querySelector('[data-tab-close-slot]')).toBeNull();
  });
});
