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

// A view's environment: one per view, stored, a custom view's
// spec as its default, and the fleet's environments listed once by key, Production first.
// A .tsx file so it runs on the DOM project (the page's localStorage).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentRow } from '../../../hub/types.ts';
import { resetExtensionLayoutForTests, setExtensionPinned, toggleExtensionPin } from '../../extensions/extensionLayout.ts';
import { pinnedViewId } from '../builtinViews.ts';
import {
  VIEW_ENV_STORAGE_KEY,
  clearViewEnv,
  getViewEnv,
  resetViewEnvForTests,
  scopeWithEnv,
  setViewEnv,
  viewEnvironmentsOf,
  viewReadsEnv,
} from '../viewEnvironment.ts';

const scope = (env = 'all') => ({ agents: [], env, range: '7d' as const });

beforeEach(() => {
  window.localStorage.clear();
  resetViewEnvForTests();
});
afterEach(() => {
  window.localStorage.clear();
  resetViewEnvForTests();
});

describe('a view’s environment', () => {
  it('is all by default, kept per view, and survives a reload (storage)', () => {
    const fleet = { id: 'fleet', scope: scope() };
    const agents = { id: 'agents', scope: scope() };
    expect(getViewEnv(fleet)).toBe('all');
    setViewEnv(fleet, 'Production');
    expect(getViewEnv(fleet)).toBe('prod');
    expect(getViewEnv(agents)).toBe('all');
    resetViewEnvForTests();
    expect(getViewEnv(fleet)).toBe('prod');
    expect(JSON.parse(window.localStorage.getItem(VIEW_ENV_STORAGE_KEY)!)).toEqual({ fleet: 'prod' });
    setViewEnv(fleet, 'all');
    expect(window.localStorage.getItem(VIEW_ENV_STORAGE_KEY)).toBeNull();
  });

  it('forgets a pinned tab’s environment on an unpin from any path (the drawer’s or page’s toggle too)', () => {
    resetExtensionLayoutForTests();
    const installed = ['harbor', 'substrate'];
    setExtensionPinned('harbor', true, installed);
    setExtensionPinned('substrate', true, installed);
    const harbor = { id: pinnedViewId('harbor'), scope: scope() };
    const substrate = { id: pinnedViewId('substrate'), scope: scope() };
    setViewEnv(harbor, 'prod');
    setViewEnv(substrate, 'staging');
    expect(toggleExtensionPin('harbor', installed)).toBe('unpinned');
    expect(getViewEnv(harbor)).toBe('all');
    // The other pin keeps its own.
    expect(getViewEnv(substrate)).toBe('staging');
    resetExtensionLayoutForTests();
  });

  it('starts a custom view from its spec’s scope.env, and stores all when the person clears it', () => {
    const ops = { id: 'ops', scope: scope('staging') };
    expect(getViewEnv(ops)).toBe('staging');
    setViewEnv(ops, 'all');
    expect(getViewEnv(ops)).toBe('all');
    setViewEnv(ops, 'staging');
    expect(window.localStorage.getItem(VIEW_ENV_STORAGE_KEY)).toBeNull();
    setViewEnv(ops, 'prod');
    clearViewEnv('ops');
    expect(getViewEnv(ops)).toBe('staging');
  });

  it('narrows a scope only when it differs, so a re-render hands the same scope on', () => {
    const s = scope();
    expect(scopeWithEnv(s, undefined)).toBe(s);
    expect(scopeWithEnv(s, 'all')).toBe(s);
    expect(scopeWithEnv(s, 'prod')).toEqual({ ...s, env: 'prod' });
  });

  it('takes no environment for a view of extension modules alone', () => {
    expect(viewReadsEnv([{ type: 'extension_module' }])).toBe(false);
    expect(viewReadsEnv([{ type: 'extension_module' }, { type: 'agents_table' }])).toBe(true);
  });
});

describe('the fleet’s environments', () => {
  const row = (agent: string, env: string, target: AgentRow['target'] = 'cloud_run') => ({ agent, env, target }) as AgentRow;
  it('lists each environment once by key, Production first, from listed endpoint rows only', () => {
    const rows = [row('a', 'staging'), row('b', 'production'), row('c', 'prod'), row('d', 'dev'), row('e', 'local', 'local')];
    expect(viewEnvironmentsOf(rows)).toEqual(['prod', 'staging', 'dev']);
  });
});
