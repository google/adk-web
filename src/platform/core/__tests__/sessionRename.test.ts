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

import { describe, expect, it, vi } from 'vitest';
import { renameSession, sessionDisplayName, SESSION_METADATA_KEY } from '../runtimeScope.ts';
import { buildTurns } from '../../../features/traces/thread.ts';
import { sessionMenu } from '../../../features/playground/sessionMenu.ts';
import { sessionTitle } from '../../../features/traces/useSessionLists.ts';
import type { AdkEvent, AdkSession } from '../adkTypes.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import type { RuntimeClient } from '../../../hub/index.ts';

const session = (over: Partial<AdkSession> = {}): AdkSession => ({
  id: 's1',
  appName: 'app',
  userId: 'custom_user',
  state: {},
  events: [],
  lastUpdateTime: 0,
  ...over,
});

const userSays = (id: string, text: string): AdkEvent => ({
  id,
  invocationId: `inv-${id}`,
  author: 'user',
  content: { role: 'user', parts: [{ text }] },
});

const renameEvent: AdkEvent = {
  id: 'e-rename',
  invocationId: 'p-rename',
  author: 'user',
  actions: { stateDelta: { [SESSION_METADATA_KEY]: { displayName: 'Q3 triage' } } },
};

describe('renameSession', () => {
  it('PATCHes __session_metadata__.displayName like adk web on local runtimes, and refuses deployed envs (#476)', async () => {
    const request = vi.fn(async () => session());
    const client = createFakeHubClient({
      listApps: async () => ['app'],
      runtime: () => ({ agent: 'bot', request: request as unknown as RuntimeClient['request'], sse: vi.fn() as unknown as RuntimeClient['sse'] }),
    });

    await renameSession(client, 'bot', 'custom_user', session({ state: { [SESSION_METADATA_KEY]: { displayName: 'old', pinned: true } } }), 'Q3 triage');

    expect(request).toHaveBeenCalledWith('/apps/app/users/custom_user/sessions/s1', {
      method: 'PATCH',
      body: { stateDelta: { [SESSION_METADATA_KEY]: { displayName: 'Q3 triage', pinned: true } } },
    });

    await expect(
      renameSession(client, 'bot', 'custom_user', session({ state: { [SESSION_METADATA_KEY]: { displayName: 'old' } } }), 'Q3 triage', 'dev'),
    ).rejects.toThrow(/Traces/);
  });
});

describe('session names', () => {
  it('reads the given name, ignoring blank or malformed metadata', () => {
    expect(sessionDisplayName(session({ state: { [SESSION_METADATA_KEY]: { displayName: ' Q3 triage ' } } }))).toBe('Q3 triage');
    expect(sessionDisplayName(session({ state: { [SESSION_METADATA_KEY]: { displayName: '  ' } } }))).toBeUndefined();
    expect(sessionDisplayName(session({ state: { [SESSION_METADATA_KEY]: 'nope' } }))).toBeUndefined();
    expect(sessionDisplayName(null)).toBeUndefined();
  });

  it('titles a session by its given name before its first message', () => {
    const events = [userSays('e1', 'Show my charges')];
    expect(sessionTitle(session({ events }))).toBe('Show my charges');
    expect(sessionTitle(session({ events, state: { [SESSION_METADATA_KEY]: { displayName: 'Q3 triage' } } }))).toBe('Q3 triage');
  });

  it('draws nothing for the rename’s state-only event', () => {
    const turns = buildTurns([userSays('e1', 'hi'), renameEvent], false);
    expect(turns).toHaveLength(1);
    expect(turns[0].user?.text).toBe('hi');
  });
});

describe('the More menu’s Rename session', () => {
  const base = { app: 'app', events: [], onDelete: () => {}, onRename: () => {} };

  it('is offered for a local runtime session', () => {
    const item = sessionMenu({ ...base, session: session(), local: true, canRename: true }).find((i) => i.id === 'adk-menu-rename');
    expect(item).toMatchObject({ label: 'Rename session', disabled: false });
  });

  it('is off with no session, a deployed one, or one the runtime cannot rename', () => {
    const rename = (over: Partial<Parameters<typeof sessionMenu>[0]>) =>
      sessionMenu({ ...base, session: session(), local: true, canRename: true, ...over }).find((i) => i.id === 'adk-menu-rename');
    expect(rename({ session: null })).toMatchObject({ disabled: true });
    expect(rename({ local: false })).toMatchObject({ disabled: true });
    expect(rename({ canRename: false })).toMatchObject({ disabled: true });
  });
});
