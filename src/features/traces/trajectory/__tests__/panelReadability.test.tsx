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

// The trace in a narrow place (the Playground's canvas, a phone, the Eval case's column): long lines stay inside, and
// long results and thinking are bounded. Restored from the run page's `panelReadability`, for the one trajectory view.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { GetCodeSnippet } from '../../../../ui/shared/GetCodeSnippet.tsx';
import { TRACES_STEP_RESULT } from '../../../../copy.ts';
import { duration } from '../../../../platform/core/format.ts';
import { TrajectoryView } from '../TrajectoryView.tsx';
import { TOOL_RESULT_PRETTY_LIMIT, formatToolResult } from '../format.ts';
import { model } from './fixtures.ts';

vi.setConfig({ testTimeout: 30_000 });

const LONG = Array.from({ length: 40 }, (_, i) => `line ${i}`).join('\n');
const m = () =>
  model({
    steps: [
      { step_id: 1, source: 'user', message: 'go', timestamp: '2026-11-13T17:00:00Z' },
      {
        step_id: 2,
        source: 'agent',
        message: 'working',
        model_name: 'm',
        timestamp: '2026-11-13T17:00:01Z',
        reasoning_content: 'because '.repeat(120),
        tool_calls: [{ tool_call_id: 'c1', function_name: 'Bash', arguments: { command: 'ls' } }],
        observation: { results: [{ source_call_id: 'c1', content: LONG }] },
      },
    ],
  });

const view = (props: Partial<React.ComponentProps<typeof TrajectoryView>> = {}) =>
  render(
    <ThemeProvider>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <TrajectoryView id="t" app="a" run={{ app: 'a', runId: 't1', source: 'eval', startedAt: 0 }} model={m()} {...props} />
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );

afterEach(() => {
  cleanup();
});

describe('a step’s long text', () => {
  it('clamps long thinking behind Show more', () => {
    view();
    fireEvent.click(screen.getAllByRole('row').find((r) => r.dataset.kind === 'model')!);
    fireEvent.click(screen.getByRole('tab', { name: 'Response' }));
    const text = screen.getByText(/because because/);
    expect((text as HTMLElement).style.overflow).toBe('hidden');
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect((text as HTMLElement).style.overflow).toBe('');
    expect(screen.getByRole('button', { name: 'Show less' })).toBeTruthy();
  });

  it('bounds a long result with Expand', () => {
    view();
    fireEvent.click(screen.getAllByRole('row').find((r) => r.dataset.kind === 'tool')!);
    expect(screen.getByRole('button', { name: 'Expand' })).toBeTruthy();
  });

  it('gives the tool name priority on its own metadata line instead of squeezing it beside the header icon buttons', () => {
    view();
    fireEvent.click(screen.getAllByRole('row').find((r) => r.dataset.kind === 'tool')!);
    const detail = screen.getByRole('region', { name: 'Step details' });
    const headerRow = detail.firstElementChild as HTMLElement;
    expect(headerRow.className).toContain('min-h-[53px]');
    // The tool name is rendered via TruncatedText on a dedicated metadata line, not squeezed beside the icon buttons.
    const toolName = detail.querySelector<HTMLElement>('[data-sdk-pattern="truncated-text"]');
    expect(toolName).not.toBeNull();
    expect(toolName!.textContent).toBe('Bash');
    expect(headerRow.contains(toolName)).toBe(false);
    expect(toolName!.className).not.toContain('hidden');
  });

  it('pretty-prints valid JSON tool results like Arguments in the Tool and Transcript views, leaving non-JSON text raw', () => {
    const jsonResult = '{"arrives":"Thursday","cutoff":"2 pm PT"}';
    const rawText = '[INFO] started';
    const runModel = model({
      steps: [
        { step_id: 1, source: 'user', message: 'go', timestamp: '2026-11-13T17:00:00Z' },
        {
          step_id: 2,
          source: 'agent',
          message: 'done',
          model_name: 'm',
          timestamp: '2026-11-13T17:00:01Z',
          tool_calls: [
            { tool_call_id: 'c1', function_name: 'estimate_delivery', arguments: { ship_to: 'Seattle, WA' } },
            { tool_call_id: 'c2', function_name: 'log_status', arguments: {} },
          ],
          observation: {
            results: [
              { source_call_id: 'c1', content: jsonResult },
              { source_call_id: 'c2', content: rawText },
            ],
          },
        },
      ],
    });
    view({ model: runModel });
    const expected = JSON.stringify(JSON.parse(jsonResult), null, 2);
    // Tool tab on estimate_delivery pretty-prints the JSON result.
    const toolRows = screen.getAllByRole('row').filter((r) => r.dataset.kind === 'tool');
    fireEvent.click(toolRows[0]);
    const resultGroup = screen.getByRole('group', { name: 'Result' });
    expect(resultGroup.querySelector('code')?.textContent).toBe(expected);
    // Invalid JSON starting with '[' stays raw text.
    fireEvent.click(toolRows[1]);
    expect(screen.getByRole('group', { name: 'Result' }).querySelector('code')?.textContent).toBe(rawText);
    // Overview Transcript tab also pretty-prints valid JSON tool results.
    fireEvent.click(screen.getByRole('button', { name: 'Close step, back to run overview (Esc)' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Transcript' }));
    fireEvent.click(screen.getByRole('button', { name: /estimate_delivery/ }));
    expect(screen.getByRole('group', { name: 'Result' }).querySelector('code')?.textContent).toBe(expected);
  });

  it('skips JSON pretty-printing past 100_000 chars and memoizes formatting across re-renders', () => {
    const huge = `{"payload":"${'a'.repeat(TOOL_RESULT_PRETTY_LIMIT)}"}`;
    expect(huge.length).toBeGreaterThan(TOOL_RESULT_PRETTY_LIMIT);
    const parseSpy = vi.spyOn(JSON, 'parse');
    try {
      expect(formatToolResult(huge)).toEqual({ code: huge, language: 'text' });
      expect(parseSpy).not.toHaveBeenCalled();

      const jsonResult = '{"arrives":"Thursday","cutoff":"2 pm PT"}';
      const runModel = model({
        steps: [
          { step_id: 1, source: 'user', message: 'go', timestamp: '2026-11-13T17:00:00Z' },
          {
            step_id: 2,
            source: 'agent',
            message: 'done',
            model_name: 'm',
            timestamp: '2026-11-13T17:00:01Z',
            tool_calls: [{ tool_call_id: 'c1', function_name: 'estimate_delivery', arguments: { ship_to: 'Seattle, WA' } }],
            observation: { results: [{ source_call_id: 'c1', content: jsonResult }] },
          },
        ],
      });
      const rendered = view({ model: runModel });
      fireEvent.click(screen.getAllByRole('row').find((r) => r.dataset.kind === 'tool')!);
      const callsAfterOpen = parseSpy.mock.calls.filter(([arg]) => arg === jsonResult).length;
      expect(callsAfterOpen).toBe(1);
      // Re-rendering the view with the same result must not re-parse the JSON result.
      rendered.rerender(
        <ThemeProvider>
          <QueryClientProvider client={new QueryClient()}>
            <MemoryRouter>
              <TrajectoryView id="t" app="a" run={{ app: 'a', runId: 't1', source: 'eval', startedAt: 0 }} model={runModel} />
            </MemoryRouter>
          </QueryClientProvider>
        </ThemeProvider>,
      );
      expect(parseSpy.mock.calls.filter(([arg]) => arg === jsonResult).length).toBe(1);
    } finally {
      parseSpy.mockRestore();
    }
  });
});

describe('GetCodeSnippet bounded', () => {
  it('wraps on demand and caps a tall result with Expand', () => {
    render(<GetCodeSnippet bounded code={LONG} language="text" label={TRACES_STEP_RESULT} />);
    const code = document.querySelector<HTMLElement>('pre')!;
    expect(code.className).toContain('max-h-60');
    expect(code.className).not.toContain('whitespace-pre-wrap');
    fireEvent.click(screen.getByRole('button', { name: 'Wrap lines' }));
    expect(code.className).toContain('whitespace-pre-wrap');
    fireEvent.click(screen.getByRole('button', { name: 'Expand' }));
    expect(code.className).not.toContain('max-h-60');
    expect(screen.getByRole('button', { name: 'Collapse' })).toBeTruthy();
  });

  it('draws a short snippet as before, and an unbounded one without the controls', () => {
    const { unmount } = render(<GetCodeSnippet bounded code="ls" language="text" />);
    expect(screen.queryByRole('button', { name: 'Expand' })).toBeNull();
    unmount();
    render(<GetCodeSnippet code={LONG} language="text" />);
    expect(screen.queryByRole('button', { name: 'Wrap lines' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Expand' })).toBeNull();
  });
});

describe('duration', () => {
  it('reads past an hour as hours and minutes', () => {
    expect(duration(156 * 60_000 + 22_000)).toBe('2 h 36 min');
    expect(duration(61_000)).toBe('1 min 1 s');
    expect(duration(119 * 60_000 + 40_000)).toBe('2 h 0 min');
    expect(duration(65 * 60_000)).toBe('1 h 5 min');
  });
});
