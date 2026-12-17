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
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { PlaygroundPanel, ADK_PANEL_ID } from '../PlaygroundPanel.tsx';
import {
  ADK_PANEL_ARTIFACTS,
  ADK_PANEL_SETTINGS_STREAMING,
  ADK_PANEL_STATE,
  ADK_PANEL_TITLE,
} from '../../../copy.ts';
import { tabLabel, type PlaygroundCanvasTab } from '../canvas/canvasTabs.ts';
import { HAS_OPTIONAL_MODULES } from '../../../hub/testing/index.ts';

const base = {
  onClose: vi.fn(),
  onOpenTab: vi.fn(),
  streaming: false,
  onStreamingChange: vi.fn(),
  artifacts: [],
  onOpenArtifact: vi.fn(),
};

const session = { id: 's1', appName: 'billing_assistant', userId: 'user', state: {}, events: [], lastUpdateTime: 1 };

describe('AdkPlaygroundPanel (Oct 20 redesign & Nov 9 session panel polish)', () => {
  it('lists each version of an artifact saved more than once, and opens the one picked', () => {
    const onOpenArtifact = vi.fn();
    render(
      <PlaygroundPanel
        {...base}
        entries={{}}
        session={session}
        state={{}}
        artifacts={[{ name: 'image.jpg', version: 1 }, { name: 'image.jpg', version: 0 }, { name: 'report.html' }]}
        onOpenArtifact={onOpenArtifact}
      />,
    );
    expect(document.getElementById(`${ADK_PANEL_ID}-artifact-image.jpg-v1`)).toHaveTextContent('image.jpg (v1)');
    expect(document.getElementById(`${ADK_PANEL_ID}-artifact-report.html`)).toHaveTextContent('report.html');
    fireEvent.click(document.getElementById(`${ADK_PANEL_ID}-artifact-image.jpg-v0`)!);
    expect(onOpenArtifact).toHaveBeenCalledWith({ name: 'image.jpg', version: 0 });
  });

  it('names the session, not the agent, and a new session shows no empty sentences', () => {
    const { container } = render(<PlaygroundPanel {...base} entries={{ graph: '1 agent · 2 tools' }} session={null} state={{}} />);
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(ADK_PANEL_TITLE);
    // Empty sections are just their header rows: no paragraph anywhere in the body.
    expect(container.querySelectorAll('p')).toHaveLength(0);
    // Rows with nothing to say show only their title; the graph keeps its value on the same line.
    expect(document.getElementById(`${ADK_PANEL_ID}-trace`)).toHaveTextContent(/^view_timelineTracechevron_right$/);
    expect(document.getElementById(`${ADK_PANEL_ID}-graph`)).toHaveTextContent('1 agent · 2 tools');
  });

  it('draws one line per row, collapses State by default with count, and draws a hairline between sections', () => {
    const { container } = render(
      <PlaygroundPanel {...base} entries={{ trace: '1 run · last 2 s', events: '4 events' }} session={null} state={{ cart: 'a, b', plan: 'gold' }} />,
    );
    // Entry rows center one line (no stacked title and subtitle).
    expect(document.getElementById(`${ADK_PANEL_ID}-trace`)?.className).toContain('items-center');
    // Entry rows | Stream responses | State | Artifacts: three hairlines.
    expect(container.querySelectorAll('[data-panel-divider]')).toHaveLength(3);
    // State starts collapsed with count in meta; expanding reveals one-line state rows.
    const stateToggle = document.getElementById(`${ADK_PANEL_ID}-state-toggle`)!;
    expect(stateToggle).toHaveAttribute('aria-expanded', 'false');
    expect(document.getElementById(`${ADK_PANEL_ID}-state-meta`)?.textContent).toBe('2');
    expect(screen.queryByText('cart')).toBeNull();
    fireEvent.click(stateToggle);
    expect(screen.getByText('cart').parentElement?.className).toContain('items-center');
  });

  it.skipIf(!HAS_OPTIONAL_MODULES)('hides runtime-internal archetype state keys completely from State and its count', () => {
    render(
      <PlaygroundPanel
        {...base}
        entries={{}}
        session={session}
        state={{ 'harness.step': 2, 'harness:usage': { prompt: 100 }, order_id: 'ORD-1' }}
      />,
    );
    const stateToggle = document.getElementById(`${ADK_PANEL_ID}-state-toggle`)!;
    expect(document.getElementById(`${ADK_PANEL_ID}-state-meta`)?.textContent).toBe('1');
    fireEvent.click(stateToggle);
    expect(document.getElementById(`${ADK_PANEL_ID}-state-key-order_id`)).toBeTruthy();
    expect(document.getElementById(`${ADK_PANEL_ID}-state-key-harness.step`)).toBeNull();
    expect(document.getElementById(`${ADK_PANEL_ID}-state-key-harness:usage`)).toBeNull();
  });

  it('lists its entry rows Events, Trace, Graph, each named as the tab it opens', () => {
    const onOpenTab = vi.fn();
    render(<PlaygroundPanel {...base} onOpenTab={onOpenTab} entries={{}} session={null} state={{}} />);
    const order = ['events', 'trace', 'graph'] as PlaygroundCanvasTab[];
    const rows = order.map((tab) => document.getElementById(`${ADK_PANEL_ID}-${tab}`)!);
    // Document order: Events, Trace, Graph.
    for (let i = 1; i < rows.length; i++) expect(rows[i - 1].compareDocumentPosition(rows[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    rows.forEach((row, i) => {
      const tab = order[i];
      expect(row).toHaveTextContent(tabLabel(tab));
      row.click();
      expect(onOpenTab).toHaveBeenLastCalledWith(tab);
    });
  });

  it('holds entry rows, standalone Stream responses switch, then State and Artifacts (no User ID or Details)', () => {
    const onStreamingChange = vi.fn();
    const { container } = render(<PlaygroundPanel {...base} onStreamingChange={onStreamingChange} entries={{}} session={session} state={{}} />);
    const titles = [...container.querySelectorAll('section h3')].map((h) => h.textContent);
    expect(titles).toEqual([ADK_PANEL_STATE, ADK_PANEL_ARTIFACTS]);
    for (const gone of ['settings', 'settings-toggle', 'user', 'session-info']) expect(document.getElementById(`${ADK_PANEL_ID}-${gone}`)).toBeNull();
    expect(container.querySelector('input[type="text"]')).toBeNull();
    expect(container.querySelector('dl')).toBeNull();
    expect(document.getElementById(`${ADK_PANEL_ID}-copy-id`)).toBeTruthy();

    const toggle = document.getElementById(`${ADK_PANEL_ID}-streaming`)!;
    expect(screen.getByText(ADK_PANEL_SETTINGS_STREAMING)).toBeVisible();
    fireEvent.click(toggle);
    expect(onStreamingChange).toHaveBeenCalledWith(true);
  });

  it('opens a State row on its whole value as JSON, and folds it again', () => {
    render(<PlaygroundPanel {...base} entries={{}} session={session} state={{ trip: { destination: 'Yosemite', budget: 0 } }} />);
    fireEvent.click(document.getElementById(`${ADK_PANEL_ID}-state-toggle`)!);
    const row = document.getElementById(`${ADK_PANEL_ID}-state-key-trip`)!;
    expect(row.tagName).toBe('BUTTON');
    expect(row).toHaveAttribute('aria-expanded', 'false');
    expect(row).toHaveTextContent(/^data_objecttrip\{"destination":"Yosemite","budget":0\}keyboard_arrow_down$/);
    expect(document.getElementById(`${ADK_PANEL_ID}-state-key-trip-value`)).toBeNull();
    fireEvent.click(row);
    expect(row).toHaveAttribute('aria-expanded', 'true');
    const value = document.getElementById(row.getAttribute('aria-controls')!)!;
    expect(within(value).getByRole('group', { name: 'json' })).toBeInTheDocument();
    expect(within(value).getAllByRole('button')).toHaveLength(1);
    expect(value.querySelector('code')!.textContent).toBe('{\n  "destination": "Yosemite",\n  "budget": 0\n}');
    expect(row).toHaveTextContent(/^data_objecttripkeyboard_arrow_down$/);
    fireEvent.click(row);
    expect(row).toHaveAttribute('aria-expanded', 'false');
  });

  it('folds only a value its line cannot hold: a plain value is a plain row with the slot kept', () => {
    const long = 'Ship the refund before Friday, then tell the customer.';
    render(
      <PlaygroundPanel {...base} entries={{}} session={session} state={{ plan: 'gold', items: 7, live: true, empty: {}, list: ['a'], note: long, lines: 'a\nb' }} />,
    );
    fireEvent.click(document.getElementById(`${ADK_PANEL_ID}-state-toggle`)!);
    const row = (key: string) => document.getElementById(`${ADK_PANEL_ID}-state-key-${key}`)!;
    for (const key of ['plan', 'items', 'live', 'empty']) {
      expect(row(key).tagName).toBe('DIV');
      expect(row(key)).not.toHaveAttribute('aria-expanded');
      expect(row(key).textContent).not.toContain('keyboard_arrow_down');
      expect(row(key).lastElementChild!.className).toContain('size-5');
    }
    expect(row('items')).toHaveTextContent(/^data_objectitems7$/);
    for (const key of ['list', 'note', 'lines']) expect(row(key)).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(row('note'));
    expect(document.getElementById(`${ADK_PANEL_ID}-state-key-note-value`)!.querySelector('code')!.textContent).toBe(JSON.stringify(long));
  });

  it('omits Datasets with no entries (#646)', () => {
    render(<PlaygroundPanel {...base} entries={{}} session={session} state={{}} />);
    expect(document.getElementById(`${ADK_PANEL_ID}-evals-title`)).toBeNull();
  });
});
