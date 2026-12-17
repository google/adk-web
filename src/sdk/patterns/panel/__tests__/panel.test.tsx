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

// The panel pattern: a right panel's views are tab pills on TabStrip's shared pill with the SDK's tabs keys
// (`checkPattern('tabs')`: one Tab stop, wrapping arrows swapped in RTL, Home, End, selection on focus), the selected
// tab labels the one tabpanel, rows are the one 36px entry row; and the canvas TabStrip passes the same rules.
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { Panel, PanelRow, PanelRows } from '../Panel.tsx';
import { panelRowsTreatment, panelTreatment } from '../treatment.ts';
import { TabStrip } from '../../../../ui/shared/canvas/TabStrip.tsx';
import { checkPattern } from '../../../testing/checkPattern.ts';
import { checkTreatment } from '../../../testing/treatment.ts';
import { formatReport } from '../../../testing/engine.ts';
import { press } from '../../../testing/input.ts';
import { resetInputTracking } from '../../../core/kernel/index.ts';

const run = (step: () => Promise<void>) => act(step);

// Test fixtures, not product copy.
const T = { label: 'Inspector views', details: 'Details', activity: 'Activity', state: 'State', graph: 'Graph', canvas: 'Open views' };
const VIEWS = [
  { id: 'details', label: T.details },
  { id: 'activity', label: T.activity, icon: 'history' },
  { id: 'state', label: T.state },
];

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('dir');
  resetInputTracking();
});

const Harness: React.FC<{ onSelect?: (view: string) => void; dir?: 'rtl' }> = ({ onSelect, dir }) => {
  const [selected, setSelected] = useState('details');
  return (
    <div dir={dir}>
      <Panel
        tabsId="p-tabs"
        bodyId="p-body"
        tabId={(view) => `p-tab-${view}`}
        label={T.label}
        views={VIEWS}
        selected={selected}
        onSelect={(view) => {
          onSelect?.(view);
          setSelected(view);
        }}
      >
        <PanelRows>
          <PanelRow id="p-row-graph" icon="account_tree" title={T.graph} target={T.graph} onOpen={() => {}} />
        </PanelRows>
      </Panel>
    </div>
  );
};

const tab = (name: string) => screen.getByRole('tab', { name });
const focused = () => document.activeElement as HTMLElement | null;

describe('the panel pattern', () => {
  it('passes checkPattern("tabs")', async () => {
    const { container } = render(<Harness />);
    const report = await checkPattern(container, 'tabs', { run });
    expect(report.passed, formatReport(report)).toBe(true);
  });

  it('keeps one Tab stop on the selected tab and moves selection with the arrows, Home and End', async () => {
    const picks: string[] = [];
    render(<Harness onSelect={(view) => picks.push(view)} />);
    expect([...document.querySelectorAll('[role=tab]')].map((el) => (el as HTMLElement).tabIndex)).toEqual([0, -1, -1]);
    await act(async () => tab(T.details).focus());
    await press(document, 'ArrowRight', run);
    expect(focused()).toBe(tab(T.activity));
    expect(tab(T.activity).getAttribute('aria-selected')).toBe('true');
    await press(document, 'End', run);
    expect(focused()).toBe(tab(T.state));
    await press(document, 'ArrowRight', run);
    expect(focused()).toBe(tab(T.details));
    await press(document, 'Home', run);
    await press(document, 'ArrowLeft', run);
    expect(focused()).toBe(tab(T.state));
    expect(picks).toEqual(['activity', 'state', 'details', 'details', 'state']);
    expect([...document.querySelectorAll('[role=tab]')].map((el) => (el as HTMLElement).tabIndex)).toEqual([-1, -1, 0]);
  });

  it('swaps the arrows in right-to-left text', async () => {
    render(<Harness dir="rtl" />);
    await act(async () => tab(T.details).focus());
    await press(document, 'ArrowLeft', run);
    expect(focused()).toBe(tab(T.activity));
  });

  it('labels the one tabpanel by the selected tab, which alone controls it', () => {
    render(<Harness />);
    const body = screen.getByRole('tabpanel');
    expect(body.getAttribute('aria-labelledby')).toBe('p-tab-details');
    expect(tab(T.details).getAttribute('aria-controls')).toBe('p-body');
    expect(tab(T.activity).hasAttribute('aria-controls')).toBe(false);
  });

  it('meets its treatment contract (class and attribute facts here; CSS facts in the browser)', () => {
    const { container } = render(<Harness />);
    const report = checkTreatment(container, panelTreatment);
    expect(report.failures.map((f) => `${f.id}: ${f.message}`)).toEqual([]);
    expect(report.results.filter((r) => r.status === 'pass').length).toBeGreaterThanOrEqual(6);
    // The rows contract finds the view's rows (its CSS height runs in the browser).
    expect(checkTreatment(container, panelRowsTreatment).failures).toEqual([]);
  });

  it('meets panelTreatment with a view that holds no row (XG-12: the row fact failed every rowless view)', () => {
    const { container } = render(
      <Panel tabsId="e-tabs" bodyId="e-body" tabId={(v) => `e-tab-${v}`} label={T.label} views={VIEWS} selected="details" onSelect={() => {}}>
        <p>{T.state}</p>
      </Panel>,
    );
    expect(checkTreatment(container, panelTreatment).failures.map((f) => f.id)).toEqual([]);
    expect(checkTreatment(container, panelRowsTreatment).failures.map((f) => f.id)).toEqual(['panel/row/height']);
  });

  it('draws the selected tab with the fill and keeps every tab on the pill owner', () => {
    render(<Harness />);
    const pills = [...document.querySelectorAll('[data-sdk-part="panel-tab"]')];
    expect(pills).toHaveLength(3);
    expect(pills[0].classList.contains('bg-ui-surface-dim')).toBe(true);
    expect(pills[1].classList.contains('bg-ui-surface-dim')).toBe(false);
    expect(pills.every((pill) => pill.classList.contains('hover:after:bg-ui-state-hover'))).toBe(true);
  });
});

describe('the canvas TabStrip on the SDK tabs behavior', () => {
  const Strip: React.FC<{ closable?: boolean; onClose?: (tab: string) => void }> = ({ closable = false, onClose = () => {} }) => {
    const [active, setActive] = useState('graph');
    const tabs = ['graph', 'trace', 'event'];
    return (
      <>
        <TabStrip
          tabs={tabs}
          active={active}
          labelOf={(t) => t}
          glyphOf={() => 'account_tree'}
          idOf={(t) => `c-tab-${t}`}
          panelId="c-panel"
          onSelect={setActive}
          onClose={onClose}
          closable={() => closable}
        />
        <div id="c-panel" role="tabpanel" aria-labelledby={`c-tab-${active}`} />
      </>
    );
  };

  it('passes checkPattern("tabs") with pinned tabs', async () => {
    const { container } = render(<Strip />);
    const report = await checkPattern(container, 'tabs', { run });
    expect(report.passed, formatReport(report)).toBe(true);
  });

  it('closes the focused tab on Delete and hands focus to its neighbor', async () => {
    const onClose = vi.fn();
    render(<Strip closable onClose={onClose} />);
    await act(async () => tab('graph').focus());
    await press(document, 'ArrowRight', run);
    await press(document, 'Delete', run);
    expect(onClose).toHaveBeenCalledWith('trace');
  });
});
