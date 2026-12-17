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

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import tsParser from '@typescript-eslint/parser';
import { Linter, type Rule } from 'eslint';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { HubUnread } from '../../../hub/index.ts';
import {
  ACC_AGENT_NOT_FOUND_BODY,
  ACC_AGENT_NOT_FOUND_TITLE,
  ACC_EMPTY_BACK_HOME,
  ACC_MGR_TEAM_EMPTY_BODY,
  ACC_MGR_TEAM_EMPTY_TITLE,
  ACC_SURFACE_RENDER_ERROR,
  ADK_PAGE_LOADING,
  ADK_PAGE_RETRY,
  LABEL_NAME,
} from '../../../copy.ts';
import {
  AsyncSurface,
  SurfaceErrorBoundary,
  combineSources,
  resolveAsyncView,
  useAsyncView,
  type AsyncSource,
  type AsyncView,
} from '../index.ts';

const require = createRequire(import.meta.url);
const noRawEmptyStateRule = require('../../../../eslint-rules/no-raw-empty-state.cjs') as Rule.RuleModule;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_ROOT = path.resolve(__dirname, '../../../..');

const UNREAD_EXT: readonly HubUnread[] = [
  { source: 'ext-a', label: 'Ext A', fleet: null, reason: 'timed out' },
];

const READY_TEXT = 'ready-payload';
const REFRESHING_FLAG = 'refreshing';
const PARTIAL_FLAG = 'partial';
const UNREAD_BANNER_PREFIX = 'unread:';
const RECOVERED_TEXT = 'recovered-child';
const CRASH_MESSAGE = 'render boom';
const NOOP = () => {};

afterEach(cleanup);

describe('resolveAsyncView (pure state machine)', () => {
  it('returns loading while pending, even when data is empty array', () => {
    const view = resolveAsyncView<string[]>(
      { data: [], isPending: true, error: null },
      false,
    );
    expect(view).toEqual({ kind: 'loading' });
  });

  it('never returns empty before settledOnce is latched', () => {
    const view = resolveAsyncView<string[]>(
      { data: [], isPending: false, error: null },
      false,
    );
    expect(view).toEqual({ kind: 'loading' });
  });

  it('suppresses empty when streaming with 0 rows even if settledOnce is true', () => {
    const view = resolveAsyncView<string[]>(
      { data: [], isPending: false, streaming: true, error: null },
      true,
    );
    expect(view).toEqual({ kind: 'loading' });
  });

  it('stays loading when settledOnce is true but data is still undefined and no error/unread', () => {
    const view = resolveAsyncView<string[]>(
      { data: undefined, isPending: false, error: null },
      true,
    );
    expect(view).toEqual({ kind: 'loading' });
  });

  it('returns error, never empty, on fatal error with no data', () => {
    const err = new Error('hub down');
    const retry = vi.fn();
    const view = resolveAsyncView<string[]>(
      { data: undefined, isPending: false, error: err, retry },
      true,
    );
    expect(view).toEqual({ kind: 'error', error: err, retry });
  });

  it('returns error, never empty, on partialError when data is empty', () => {
    const err = new Error('stream aborted');
    const retry = vi.fn();
    const view = resolveAsyncView<string[]>(
      { data: [], isPending: false, error: null, partialError: err, retry },
      true,
    );
    expect(view).toEqual({ kind: 'error', error: err, retry });
  });

  it('returns unread, never empty, when data is empty and unread is non-empty (block-empty)', () => {
    const retry = vi.fn();
    const view = resolveAsyncView<string[]>(
      { data: [], isPending: false, error: null, unread: UNREAD_EXT, retry },
      true,
    );
    expect(view).toEqual({ kind: 'unread', unread: UNREAD_EXT, retry });
  });

  it('allows empty when unreadPolicy is allow-empty', () => {
    const view = resolveAsyncView<string[]>(
      {
        data: [],
        isPending: false,
        error: null,
        unread: UNREAD_EXT,
        unreadPolicy: 'allow-empty',
      },
      true,
    );
    expect(view).toEqual({ kind: 'empty', reason: 'no-data' });
  });

  it('distinguishes no-data vs filtered empty reasons once settled', () => {
    expect(
      resolveAsyncView<string[]>({ data: [], isPending: false, error: null }, true),
    ).toEqual({ kind: 'empty', reason: 'no-data' });

    expect(
      resolveAsyncView<string[]>(
        { data: [], isPending: false, error: null, filtered: true },
        true,
      ),
    ).toEqual({ kind: 'empty', reason: 'filtered' });
  });

  it('keeps ready during background refetches and streaming with non-blocking partialError and unread', () => {
    const partialError = new Error('ext timeout');
    const view = resolveAsyncView<string[]>(
      {
        data: ['agent-1'],
        isPending: false,
        isFetching: true,
        streaming: true,
        error: null,
        partialError,
        unread: UNREAD_EXT,
      },
      true,
    );
    expect(view).toEqual({
      kind: 'ready',
      data: ['agent-1'],
      refreshing: true,
      partial: true,
      partialError,
      unread: UNREAD_EXT,
    });
  });
});

describe('combineSources', () => {
  it('stays loading while either source is pending and neither has non-empty data', () => {
    const combined = combineSources<string[], string[]>(
      { data: [], isPending: false, error: null },
      { data: undefined, isPending: true, error: null },
    );
    expect(resolveAsyncView(combined, false)).toEqual({ kind: 'loading' });
  });

  it('resolves ready as soon as one source has non-empty data', () => {
    const combined = combineSources<string[], string[]>(
      { data: ['agent-a'], isPending: false, error: null },
      { data: undefined, isPending: false, error: null },
    );
    const view = resolveAsyncView(combined, true);
    expect(view.kind).toBe('ready');
    if (view.kind === 'ready') {
      expect(view.data).toEqual([['agent-a'], undefined]);
    }
  });

  it('merges unread and retry across both sources', () => {
    const retryA = vi.fn();
    const retryB = vi.fn();
    const combined = combineSources<string[], string[]>(
      { data: [], isPending: false, error: null, unread: UNREAD_EXT, retry: retryA },
      { data: [], isPending: false, error: null, retry: retryB },
    );
    const view = resolveAsyncView(combined, true);
    expect(view.kind).toBe('unread');
    if (view.kind === 'unread') {
      expect(view.unread).toEqual(UNREAD_EXT);
      view.retry?.();
      expect(retryA).toHaveBeenCalledTimes(1);
      expect(retryB).toHaveBeenCalledTimes(1);
    }
  });
});

describe('useAsyncView', () => {
  it('latches settledOnce and resets it when resetKey changes', () => {
    const { result, rerender } = renderHook(
      ({ source, resetKey }: { source: AsyncSource<string[]>; resetKey: string }) =>
        useAsyncView(source, resetKey),
      {
        initialProps: {
          source: { data: undefined, isPending: true, error: null } as AsyncSource<string[]>,
          resetKey: 'scope-a',
        },
      },
    );

    expect(result.current).toEqual({ kind: 'loading' });

    // Settle with empty list in scope-a -> empty.
    rerender({
      source: { data: [], isPending: false, error: null },
      resetKey: 'scope-a',
    });
    expect(result.current).toEqual({ kind: 'empty', reason: 'no-data' });

    // Switch to scope-b while streaming 0 rows -> latch resets, stays loading (no empty flash).
    rerender({
      source: { data: [], isPending: false, streaming: true, error: null },
      resetKey: 'scope-b',
    });
    expect(result.current).toEqual({ kind: 'loading' });

    // Settle scope-b with data -> ready.
    rerender({
      source: { data: ['b-agent'], isPending: false, streaming: false, error: null },
      resetKey: 'scope-b',
    });
    expect(result.current.kind).toBe('ready');

    // Background refetch in scope-b -> stays ready with refreshing: true.
    rerender({
      source: { data: ['b-agent'], isPending: false, isFetching: true, error: null },
      resetKey: 'scope-b',
    });
    expect(result.current).toMatchObject({ kind: 'ready', refreshing: true });
  });
});

describe('AsyncSurface & SurfaceErrorBoundary', () => {
  const emptySpec = (reason: 'no-data' | 'filtered') =>
    reason === 'filtered'
      ? {
          id: 'surf-filtered',
          scene: 'search' as const,
          scope: 'page' as const,
          title: ACC_MGR_TEAM_EMPTY_TITLE,
          body: ACC_MGR_TEAM_EMPTY_BODY,
          action: { label: ACC_EMPTY_BACK_HOME, onClick: NOOP },
        }
      : {
          id: 'surf-empty',
          scene: 'agents' as const,
          scope: 'page' as const,
          title: ACC_AGENT_NOT_FOUND_TITLE,
          body: ACC_AGENT_NOT_FOUND_BODY,
          action: { label: ACC_EMPTY_BACK_HOME, onClick: NOOP },
        };

  it('renders loading with 150ms default grace, suppresses streaming 0-row empty flash, then transitions to ready with SWR continuity', () => {
    const baseLoading = { label: ADK_PAGE_LOADING, shape: 'table' as const, table: { columns: [{ key: 'name', label: LABEL_NAME }] }, nested: true };

    const { rerender, container } = render(
      <AsyncSurface<string[]>
        id="surf"
        source={{ data: [], isPending: false, streaming: true, error: null }}
        loading={baseLoading}
        empty={emptySpec}
      >
        {(items, meta) => (
          <div data-testid="ready-body">
            <span>{items.join(',')}</span>
            {meta.refreshing && <span data-testid="refreshing">{REFRESHING_FLAG}</span>}
            {meta.partial && <span data-testid="partial">{PARTIAL_FLAG}</span>}
          </div>
        )}
      </AsyncSurface>,
    );

    expect(screen.getByRole('status', { name: ADK_PAGE_LOADING })).toBeTruthy();
    expect(container.querySelector('[data-async-grace-ms="150"]')).toBeTruthy();
    expect(screen.queryByText(ACC_AGENT_NOT_FOUND_TITLE)).toBeNull();

    rerender(
      <AsyncSurface<string[]>
        id="surf"
        source={{ data: [READY_TEXT], isPending: false, isFetching: true, streaming: false, error: null }}
        loading={baseLoading}
        empty={emptySpec}
      >
        {(items, meta) => (
          <div data-testid="ready-body">
            <span>{items.join(',')}</span>
            {meta.refreshing && <span data-testid="refreshing">{REFRESHING_FLAG}</span>}
            {meta.partial && <span data-testid="partial">{PARTIAL_FLAG}</span>}
          </div>
        )}
      </AsyncSurface>,
    );

    expect(screen.getByTestId('ready-body').textContent).toContain(READY_TEXT);
    expect(screen.getByTestId('refreshing')).toBeTruthy();
    expect(screen.queryByRole('status', { name: ADK_PAGE_LOADING })).toBeNull();
  });

  it('renders error with retry on fatal error, and unread banner on empty vs ready', () => {
    const retry = vi.fn();
    const { rerender } = render(
      <AsyncSurface<string[]>
        id="surf"
        source={{ data: undefined, isPending: false, error: new Error('network down'), retry }}
        loading={{ label: ADK_PAGE_LOADING, nested: true }}
        empty={emptySpec}
      >
        {() => <div />}
      </AsyncSurface>,
    );

    expect(screen.getByRole('alert').textContent).toContain('network down');
    fireEvent.click(screen.getByRole('button', { name: ADK_PAGE_RETRY }));
    expect(retry).toHaveBeenCalledTimes(1);

    // Unread with empty data blocks empty state.
    rerender(
      <AsyncSurface<string[]>
        id="surf"
        source={{ data: [], isPending: false, error: null, unread: UNREAD_EXT, retry }}
        loading={{ label: ADK_PAGE_LOADING, nested: true }}
        empty={emptySpec}
      >
        {() => <div />}
      </AsyncSurface>,
    );
    expect(screen.getByRole('alert').textContent).toContain('Ext A');
    expect(screen.queryByText(ACC_AGENT_NOT_FOUND_TITLE)).toBeNull();

    // Unread with ready data renders children and surfaces unread in meta.
    rerender(
      <AsyncSurface<string[]>
        id="surf"
        source={{ data: [READY_TEXT], isPending: false, error: null, unread: UNREAD_EXT, retry }}
        loading={{ label: ADK_PAGE_LOADING, nested: true }}
        empty={emptySpec}
      >
        {(items, meta) => (
          <div>
            <span data-testid="ready-data">{items[0]}</span>
            {meta.unread.length > 0 && (
              <span data-testid="ready-unread">{`${UNREAD_BANNER_PREFIX}${meta.unread[0].label}`}</span>
            )}
          </div>
        )}
      </AsyncSurface>,
    );
    expect(screen.getByTestId('ready-data').textContent).toBe(READY_TEXT);
    expect(screen.getByTestId('ready-unread').textContent).toBe(`${UNREAD_BANNER_PREFIX}Ext A`);
  });

  it('supports pre-resolved view prop for filtered empty state', () => {
    const view: AsyncView<string[]> = { kind: 'empty', reason: 'filtered' };
    render(
      <AsyncSurface<string[]>
        id="surf"
        view={view}
        loading={{ label: ADK_PAGE_LOADING, nested: true }}
        empty={emptySpec}
      >
        {() => <div />}
      </AsyncSurface>,
    );
    expect(screen.getByText(ACC_MGR_TEAM_EMPTY_TITLE)).toBeTruthy();
  });

  it('catches render errors inside SurfaceErrorBoundary and recovers on Retry and resetKey change', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(NOOP);
    try {
      let shouldThrow = true;
      const onRetry = vi.fn(() => {
        shouldThrow = false;
      });
      const Bomb: React.FC = () => {
        if (shouldThrow) throw new Error(CRASH_MESSAGE);
        return <div data-testid="recovered">{RECOVERED_TEXT}</div>;
      };

      const { rerender } = render(
        <SurfaceErrorBoundary id="test-surf" resetKey="k1" onRetry={onRetry}>
          <Bomb />
        </SurfaceErrorBoundary>,
      );

      expect(screen.getByRole('alert').textContent).toContain(CRASH_MESSAGE);
      fireEvent.click(screen.getByRole('button', { name: ADK_PAGE_RETRY }));
      expect(onRetry).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('recovered').textContent).toBe(RECOVERED_TEXT);

      // Throwing again with empty message falls back to ACC_SURFACE_RENDER_ERROR, then resetKey clears it.
      shouldThrow = true;
      const EmptyMsgBomb: React.FC = () => {
        if (shouldThrow) throw new Error('');
        return <div data-testid="recovered">{RECOVERED_TEXT}</div>;
      };
      rerender(
        <SurfaceErrorBoundary id="test-surf" resetKey="k2">
          <EmptyMsgBomb />
        </SurfaceErrorBoundary>,
      );
      expect(screen.getByRole('alert').textContent).toContain(ACC_SURFACE_RENDER_ERROR);

      shouldThrow = false;
      rerender(
        <SurfaceErrorBoundary id="test-surf" resetKey="k3">
          <EmptyMsgBomb />
        </SurfaceErrorBoundary>,
      );
      expect(screen.getByTestId('recovered').textContent).toBe(RECOVERED_TEXT);
    } finally {
      consoleError.mockRestore();
    }
  });
});

function collectTargetFiles(dir: string, acc: string[] = []): string[] {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectTargetFiles(full, acc);
    } else if (
      entry.isFile() &&
      entry.name.endsWith('.tsx') &&
      !/\.(test|spec)\.[jt]sx?$/.test(entry.name)
    ) {
      acc.push(full);
    }
  }
  return acc;
}

describe('acc/no-raw-empty-state ESLint guard', () => {
  const linter = new Linter({ configType: 'flat' });

  function lintSnippet(code: string, relFile: string): Linter.LintMessage[] {
    return linter.verify(
      code,
      [
        {
          files: ['**/*.tsx'],
          languageOptions: {
            parser: tsParser,
            parserOptions: {
              ecmaVersion: 'latest',
              sourceType: 'module',
              ecmaFeatures: { jsx: true },
            },
          },
          plugins: {
            acc: {
              rules: {
                'no-raw-empty-state': noRawEmptyStateRule,
              },
            },
          },
          rules: {
            'acc/no-raw-empty-state': [
              'error',
              { repoRoot: UI_ROOT },
            ],
          },
        },
      ],
      { filename: path.join(UI_ROOT, relFile) },
    );
  }

  it('rejects raw <EmptyState> and <PageLoading> in features, archetypes, and _internal', () => {
    const code = 'export const X = () => (<><EmptyState /><PageLoading /></>);';
    for (const relFile of [
      'src/features/sample/SamplePage.tsx',
      'src/archetypes/sample/SampleView.tsx',
      'src/_internal/sample/SampleView.tsx',
    ]) {
      const msgs = lintSnippet(code, relFile);
      expect(msgs, relFile).toHaveLength(2);
      expect(msgs.every((m) => m.ruleId === 'acc/no-raw-empty-state'), relFile).toBe(true);
    }
  });

  it('allows platform/asyncState, platform/shared, and tests', () => {
    const code = 'export const X = () => (<><EmptyState /><PageLoading /></>);';
    expect(lintSnippet(code, 'src/platform/asyncState/AsyncSurface.tsx')).toHaveLength(0);
    expect(lintSnippet(code, 'src/platform/shared/PageFrame.tsx')).toHaveLength(0);
    expect(lintSnippet(code, 'src/features/sample/__tests__/sample.test.tsx')).toHaveLength(0);
    expect(lintSnippet(code, 'src/_internal/sample/__tests__/sample.test.tsx')).toHaveLength(0);
  });

  it('enforces zero raw <EmptyState> or <PageLoading> exceptions across ui/src/', () => {
    const schema = (noRawEmptyStateRule.meta?.schema as [{ properties?: Record<string, unknown> }])?.[0];
    expect(schema?.properties).not.toHaveProperty('ratchet');

    const targets = [
      ...collectTargetFiles(path.join(UI_ROOT, 'src/features')),
      ...collectTargetFiles(path.join(UI_ROOT, 'src/archetypes')),
      ...collectTargetFiles(path.join(UI_ROOT, 'src/_internal')),
    ];
    expect(targets.length).toBeGreaterThan(0);

    const violations: string[] = [];
    for (const abs of targets) {
      const code = fs.readFileSync(abs, 'utf8');
      if (!code.includes('EmptyState') && !code.includes('PageLoading')) continue;
      const rel = path.relative(UI_ROOT, abs).split(path.sep).join('/');
      for (const msg of lintSnippet(code, rel)) {
        if (msg.fatal || msg.ruleId === 'acc/no-raw-empty-state') {
          violations.push(`${rel}:${msg.line}: ${msg.message}`);
        }
      }
    }
    expect(violations).toEqual([]);
  }, 30_000);
});
