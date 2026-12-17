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

// What a live session asks of the Playground's conversation: a session to open on, its events in the thread, and a
// settle that never lands on a session the Playground has left.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createSession, getSession, runSse } from '../../../traces/adkSessions.ts';
import type { AdkEvent, AdkSession } from '../../../../platform/core/adkTypes.ts';
import { useConversation, type ConversationSource } from '../../useConversation.ts';

vi.mock('../../../traces/adkSessions.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../traces/adkSessions.ts')>()),
  createSession: vi.fn(),
  getSession: vi.fn(),
  runSse: vi.fn(),
}));

const LOCAL: ConversationSource = { kind: 'local' };
const SESSION: AdkSession = { id: 's1', appName: 'demo', userId: 'user', state: {}, events: [], lastUpdateTime: 0 };
const EVENT: AdkEvent = {
  id: 'ev1',
  invocationId: 'inv',
  turnKey: 'live-1-turn-1',
  author: 'bot',
  content: { role: 'model', parts: [{ text: 'Hi.' }] },
};

const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const render = (onSessionCreated = vi.fn()) =>
  renderHook(() => useConversation({ app: 'demo', userId: 'user', sessionId: '', source: LOCAL, streaming: false, onSessionCreated }), {
    wrapper,
  });

describe('a live session and the conversation', () => {
  it('ensureSession creates the session once, names it, and ingest puts events in the thread', async () => {
    vi.mocked(createSession).mockResolvedValue(SESSION);
    const onSessionCreated = vi.fn();
    const { result } = render(onSessionCreated);

    let first: string | null = null;
    await act(async () => {
      first = await result.current.ensureSession();
    });
    let second: string | null = null;
    await act(async () => {
      second = await result.current.ensureSession();
    });
    act(() => result.current.ingest(EVENT));

    expect([first, second]).toEqual(['s1', 's1']);
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(onSessionCreated).toHaveBeenCalledWith('s1');
    expect(result.current.events).toEqual([EVENT]);
  });

  it("a settle that answers after the Playground left the session doesn't bring it back", async () => {
    vi.mocked(createSession).mockResolvedValue(SESSION);
    let answer!: (s: AdkSession) => void;
    vi.mocked(getSession).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const { result } = render();
    await act(async () => {
      await result.current.ensureSession();
    });
    act(() => result.current.ingest(EVENT));

    // The live session ended and asked for the stored copy; then a new chat started.
    let settled!: Promise<void>;
    act(() => {
      settled = result.current.refresh();
    });
    act(() => result.current.reset());
    await act(async () => {
      answer({ ...SESSION, events: [EVENT] });
      await settled;
    });

    expect(result.current.session).toBeNull();
    expect(result.current.events).toEqual([]);
    expect(runSse).not.toHaveBeenCalled();
  });
});
