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

// The first message of a new chat shows from the click: on a cold Cloud Run agent, creating the session
// takes seconds, and the thread and the chat box have to react before it returns.
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import {
  ADK_PLAYGROUND_SEND_AGAIN,
  ADK_PLAYGROUND_SEND_STOPPED,
  ADK_PLAYGROUND_WAIT_FOR_REPLY,
  ADK_THREAD_THINKING,
} from '../../../copy.ts';
import { createSession, deleteSession, getSession, runSse } from '../../traces/adkSessions.ts';
import type { AdkEvent, AdkSession } from '../../../platform/core/adkTypes.ts';
import { HubError } from '../../../platform/query/index.ts';
import { PlaygroundComposer } from '../PlaygroundComposer.tsx';
import { RunErrorMarker } from '../Markers.tsx';
import { Thread } from '../Thread.tsx';
import { buildTurns } from '../../traces/thread.ts';
import { formatRunError } from '../sessionRuns.ts';
import { useConversation, type ConversationSource } from '../useConversation.ts';

vi.mock('../../traces/adkSessions.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../traces/adkSessions.ts')>()),
  createSession: vi.fn(),
  deleteSession: vi.fn(),
  getSession: vi.fn(),
  runSse: vi.fn(),
}));

vi.setConfig({ testTimeout: 30_000 });

const LOCAL: ConversationSource = { kind: 'local' };
const SESSION: AdkSession = { id: 's1', appName: 'hr-agent', userId: 'user', state: {}, events: [], lastUpdateTime: 0 };

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const Wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [client] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <MemoryRouter>{children}</MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>
  );
};
const wrapper = Wrapper;

const options = { app: 'hr-agent', userId: 'user', sessionId: '', source: LOCAL, streaming: false, onSessionCreated: () => {} };

/** The Playground's wiring of the conversation: its thread, the error under it, and the chat box. */
const Chat: React.FC = () => {
  const conversation = useConversation(options);
  const [draft, setDraft] = useState('');
  return (
    <>
      <Thread
        turns={buildTurns(conversation.events, conversation.running)}
        selectedEventId={null}
        onInspect={() => {}}
        onOpenMessage={() => {}}
        onViewGraph={() => {}}
        onViewTrace={() => {}}
        trailing={<RunErrorMarker loadError={conversation.loadError} error={conversation.error} sendFailed={conversation.sendFailed} onRetry={conversation.retry} />}
      />
      <PlaygroundComposer
        app="hr-agent"
        source={LOCAL}
        draft={draft}
        onDraftChange={setDraft}
        onSend={(text, files) => {
          setDraft('');
          void conversation.send(text, files);
        }}
        running={conversation.running}
        onStop={conversation.stop}
        starters={[]}
        showStarters={false}
        composerRef={{ current: null }}
        onLeaveTry={() => {}}
      />
    </>
  );
};

const sendFromChatBox = (text: string) => {
  fireEvent.input(screen.getByPlaceholderText('Message hr-agent'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Send prompt' }));
};

describe('useAdkConversation: the first message of a new chat', () => {
  it('shows the message and the running turn, and locks the chat box, while the session is created', async () => {
    const created = deferred<AdkSession>();
    vi.mocked(createSession).mockReturnValue(created.promise);
    vi.mocked(runSse).mockResolvedValue();
    vi.mocked(getSession).mockResolvedValue(SESSION);
    render(<Chat />, { wrapper });

    sendFromChatBox('Book me a day off');

    expect(await screen.findByText('Book me a day off')).toBeTruthy();
    expect(screen.getByText(ADK_THREAD_THINKING)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Send prompt' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Stop generation' })).toBeTruthy();
    expect(runSse).not.toHaveBeenCalled();

    await act(async () => created.resolve(SESSION));
    await waitFor(() => expect(runSse).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ sessionId: 's1', newMessage: { role: 'user', parts: [{ text: 'Book me a day off' }] } }), expect.anything(), undefined));
  });

  it('keeps the message when the session can’t be created, shows the error and sends it again', async () => {
    vi.mocked(createSession).mockRejectedValueOnce(new Error('Service Unavailable')).mockResolvedValueOnce(SESSION);
    vi.mocked(runSse).mockResolvedValue();
    vi.mocked(getSession).mockResolvedValue(SESSION);
    render(<Chat />, { wrapper });

    sendFromChatBox('Book me a day off');

    expect(await screen.findByText('Couldn’t send your message: Service Unavailable')).toBeTruthy();
    expect(screen.getByText('Book me a day off')).toBeTruthy();
    expect(screen.queryByText(ADK_THREAD_THINKING)).toBeNull();
    expect(runSse).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: ADK_PLAYGROUND_SEND_AGAIN }));
    await waitFor(() => expect(runSse).toHaveBeenCalledTimes(1));
    expect(createSession).toHaveBeenCalledTimes(2);
    expect(vi.mocked(runSse).mock.calls[0][1].newMessage).toEqual({ role: 'user', parts: [{ text: 'Book me a day off' }] });
    await waitFor(() => expect(screen.queryByText(/Couldn’t send your message/)).toBeNull());
  });

  it('keeps a draft typed while the first message is being sent, with Send saying why it waits and Stop in reach', async () => {
    vi.mocked(createSession).mockReturnValue(new Promise(() => {}));
    render(<Chat />, { wrapper });
    sendFromChatBox('Book me a day off');
    await screen.findByText('Book me a day off');

    const field = screen.getByPlaceholderText<HTMLTextAreaElement>('Message hr-agent');
    fireEvent.input(field, { target: { value: 'And Friday too' } });
    const send = screen.getByRole<HTMLButtonElement>('button', { name: 'Send prompt' });
    expect(send.getAttribute('aria-disabled')).toBe('true');
    expect(send.disabled).toBe(false);
    act(() => send.focus());
    expect(document.activeElement).toBe(send);
    expect(await screen.findByText(ADK_PLAYGROUND_WAIT_FOR_REPLY)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Stop generation' })).toBeTruthy();

    fireEvent.click(send);
    fireEvent.keyDown(field, { key: 'Enter' });

    expect(field.value).toBe('And Friday too');
    expect(createSession).toHaveBeenCalledTimes(1);
    // Enter didn't stop the turn either.
    expect(screen.getByText(ADK_THREAD_THINKING)).toBeTruthy();
    expect(screen.queryByText(ADK_PLAYGROUND_SEND_STOPPED)).toBeNull();
  });

  it('keeps the message, to send again, when stopped while the session is created', async () => {
    vi.mocked(createSession).mockReturnValueOnce(new Promise(() => {})).mockResolvedValueOnce(SESSION);
    vi.mocked(runSse).mockResolvedValue();
    vi.mocked(getSession).mockResolvedValue(SESSION);
    render(<Chat />, { wrapper });
    sendFromChatBox('Book me a day off');
    await screen.findByText('Book me a day off');

    fireEvent.click(screen.getByRole('button', { name: 'Stop generation' }));

    expect(await screen.findByText(ADK_PLAYGROUND_SEND_STOPPED)).toBeTruthy();
    expect(screen.getByText('Book me a day off')).toBeTruthy();
    expect(screen.queryByText(ADK_THREAD_THINKING)).toBeNull();
    expect(runSse).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: ADK_PLAYGROUND_SEND_AGAIN }));
    await waitFor(() => expect(runSse).toHaveBeenCalledTimes(1));
    expect(vi.mocked(runSse).mock.calls[0][1].newMessage).toEqual({ role: 'user', parts: [{ text: 'Book me a day off' }] });
  });

  it('drops a failed message when the next one goes, and shows that run’s own failure', async () => {
    vi.mocked(createSession).mockRejectedValueOnce(new Error('Service Unavailable')).mockResolvedValueOnce(SESSION);
    vi.mocked(runSse).mockRejectedValue(new Error('model overloaded'));
    // Keep what streamed, so only the hook decides which messages show.
    vi.mocked(getSession).mockRejectedValue(new Error('offline'));
    render(<Chat />, { wrapper });
    sendFromChatBox('First try');
    await screen.findByText('Couldn’t send your message: Service Unavailable');

    sendFromChatBox('Second try');

    expect(await screen.findByText('The agent didn’t finish: model overloaded')).toBeTruthy();
    expect(screen.queryByText('First try')).toBeNull();
    expect(screen.queryByRole('button', { name: ADK_PLAYGROUND_SEND_AGAIN })).toBeNull();
    expect(runSse).toHaveBeenCalledTimes(1);
    expect(vi.mocked(runSse).mock.calls[0][1].newMessage).toEqual({ role: 'user', parts: [{ text: 'Second try' }] });
  });

  it('sends once when two sends land before a render', async () => {
    vi.mocked(createSession).mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useConversation(options), { wrapper });

    await act(async () => {
      void result.current.send('first');
      void result.current.send('second');
    });

    expect(createSession).toHaveBeenCalledTimes(1);
    expect(result.current.events.map((e) => e.content?.parts)).toEqual([[{ text: 'first' }]]);
  });

  it('leaves the next source alone when the source changes while the session is created', async () => {
    const created = deferred<AdkSession>();
    vi.mocked(createSession).mockReturnValueOnce(created.promise).mockReturnValue(new Promise(() => {}));
    const onSessionCreated = vi.fn();
    const { result, rerender } = renderHook<ReturnType<typeof useConversation>, ConversationSource>((source) => useConversation({ ...options, source, onSessionCreated }), {
      wrapper,
      initialProps: LOCAL,
    });
    await act(async () => {
      void result.current.send('hello');
    });

    rerender({ kind: 'try', deploymentId: 'd1', deploymentName: 'prod', userId: 'u' });
    expect(result.current.running).toBe(false);
    await act(async () => created.resolve(SESSION));

    expect(onSessionCreated).not.toHaveBeenCalled();
    expect(result.current.session).toBeNull();
    expect(result.current.events).toEqual([]);
    expect(result.current.sendFailed).toBe(false);
    expect(runSse).not.toHaveBeenCalled();
    expect(getSession).not.toHaveBeenCalled();
    await act(async () => {
      void result.current.send('on prod');
    });
    expect(createSession).toHaveBeenCalledTimes(2);
  });

  it('ends the first message’s run when another session opens while its session is created', async () => {
    const created = deferred<AdkSession>();
    vi.mocked(createSession).mockReturnValueOnce(created.promise);
    const other: AdkSession = { ...SESSION, id: 'x', events: [{ id: 'e1', invocationId: 'i1', author: 'user', timestamp: 1, content: { role: 'user', parts: [{ text: 'old' }] } }] };
    vi.mocked(getSession).mockResolvedValue(other);
    const onSessionCreated = vi.fn();
    const { result, rerender } = renderHook((sessionId: string) => useConversation({ ...options, sessionId, onSessionCreated }), {
      wrapper,
      initialProps: '',
    });
    await act(async () => {
      void result.current.send('hello');
    });

    rerender('x');
    expect(result.current.running).toBe(false);
    await act(async () => created.resolve(SESSION));

    await waitFor(() => expect(result.current.session?.id).toBe('x'));
    expect(onSessionCreated).not.toHaveBeenCalled();
    expect(result.current.events).toEqual(other.events);
    expect(result.current.sendFailed).toBe(false);
    expect(runSse).not.toHaveBeenCalled();
  });

  it('doesn’t create a session when stopped while a new chat’s file is read', async () => {
    let reader: { onload: (() => void) | null } | undefined;
    class SlowReader {
      result = 'data:text/plain;base64,eA==';
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      readAsDataURL() {
        reader = this;
      }
    }
    vi.stubGlobal('FileReader', SlowReader);
    const { result } = renderHook(() => useConversation(options), { wrapper });
    await act(async () => {
      void result.current.send('see attached', [new File(['x'], 'notes.txt', { type: 'text/plain' })]);
    });

    act(() => result.current.stop());
    await act(async () => reader!.onload?.());

    expect(createSession).not.toHaveBeenCalled();
    expect(result.current.running).toBe(false);
    expect(result.current.sendFailed).toBe(true);
  });

  it('leaves a reset chat alone when the session it was waiting for arrives or fails', async () => {
    const created = deferred<AdkSession>();
    vi.mocked(createSession).mockReturnValueOnce(created.promise);
    const { result } = renderHook(() => useConversation(options), { wrapper });
    await act(async () => {
      void result.current.send('hello');
    });

    act(() => result.current.reset());
    expect(result.current.running).toBe(false);
    await act(async () => created.reject(new Error('Service Unavailable')));

    expect(result.current.error).toBeNull();
    expect(result.current.events).toEqual([]);
    expect(result.current.sendFailed).toBe(false);
    vi.mocked(createSession).mockReturnValue(new Promise(() => {}));
    await act(async () => {
      void result.current.send('again');
    });
    expect(createSession).toHaveBeenCalledTimes(2);
  });

  it('doesn’t settle a reset chat on the old session when its stream ends', async () => {
    const streamed = deferred<void>();
    vi.mocked(createSession).mockResolvedValue(SESSION);
    vi.mocked(runSse).mockReturnValue(streamed.promise);
    vi.mocked(getSession).mockResolvedValue({ ...SESSION, events: [{ id: 'e1', invocationId: 'i1', author: 'user', timestamp: 1 }] });
    const { result } = renderHook(() => useConversation(options), { wrapper });
    await act(async () => {
      void result.current.send('hello');
    });
    expect(runSse).toHaveBeenCalledTimes(1);

    act(() => result.current.reset());
    await act(async () => streamed.resolve());

    expect(getSession).not.toHaveBeenCalled();
    expect(result.current.events).toEqual([]);
    expect(result.current.session).toBeNull();
  });

  // A cold start's session still lands on the server after Stop, reset, a switch or an unmount; it goes, empty.
  describe('discards the session a cold start makes after the chat moved on (#440)', () => {
    const orphan: AdkSession = { ...SESSION, id: 'orphan' };
    const sendWhileCreating = async (hook: { current: ReturnType<typeof useConversation> }) => {
      await act(async () => {
        void hook.current.send('hello');
      });
    };

    it('after Stop', async () => {
      const created = deferred<AdkSession>();
      vi.mocked(createSession).mockReturnValueOnce(created.promise);
      vi.mocked(deleteSession).mockResolvedValue();
      const onSessionCreated = vi.fn();
      const { result } = renderHook(() => useConversation({ ...options, onSessionCreated }), { wrapper });
      await sendWhileCreating(result);
      act(() => result.current.stop());
      expect(deleteSession).not.toHaveBeenCalled();
      await act(async () => created.resolve(orphan));
      await waitFor(() => expect(deleteSession).toHaveBeenCalledWith(expect.anything(), 'hr-agent', 'user', 'orphan', undefined));
      expect(onSessionCreated).not.toHaveBeenCalled();
      expect(result.current.session).toBeNull();
      expect(result.current.sendFailed).toBe(true);
    });

    it('after reset', async () => {
      const created = deferred<AdkSession>();
      vi.mocked(createSession).mockReturnValueOnce(created.promise);
      vi.mocked(deleteSession).mockResolvedValue();
      const { result } = renderHook(() => useConversation(options), { wrapper });
      await sendWhileCreating(result);
      act(() => result.current.reset());
      await act(async () => created.resolve(orphan));
      await waitFor(() => expect(deleteSession).toHaveBeenCalledWith(expect.anything(), 'hr-agent', 'user', 'orphan', undefined));
      expect(result.current.session).toBeNull();
    });

    it('after another session opens, on the source it was made on', async () => {
      const created = deferred<AdkSession>();
      vi.mocked(createSession).mockReturnValueOnce(created.promise);
      vi.mocked(deleteSession).mockResolvedValue();
      vi.mocked(getSession).mockResolvedValue({ ...SESSION, id: 'x' });
      const { result, rerender } = renderHook((sessionId: string) => useConversation({ ...options, sessionId }), { wrapper, initialProps: '' });
      await sendWhileCreating(result);
      rerender('x');
      await act(async () => created.resolve(orphan));
      await waitFor(() => expect(deleteSession).toHaveBeenCalledWith(expect.anything(), 'hr-agent', 'user', 'orphan', undefined));
      await waitFor(() => expect(result.current.session?.id).toBe('x'));
    });

    it('after the chat is gone', async () => {
      const created = deferred<AdkSession>();
      vi.mocked(createSession).mockReturnValueOnce(created.promise);
      vi.mocked(deleteSession).mockResolvedValue();
      const { result, unmount } = renderHook(() => useConversation(options), { wrapper });
      await sendWhileCreating(result);
      unmount();
      await act(async () => created.resolve(orphan));
      await waitFor(() => expect(deleteSession).toHaveBeenCalledWith(expect.anything(), 'hr-agent', 'user', 'orphan', undefined));
    });

    it('keeps the session it uses, and swallows a failed delete', async () => {
      vi.mocked(createSession).mockResolvedValueOnce(SESSION);
      vi.mocked(runSse).mockResolvedValue();
      vi.mocked(getSession).mockResolvedValue(SESSION);
      const { result } = renderHook(() => useConversation(options), { wrapper });
      await sendWhileCreating(result);
      await waitFor(() => expect(runSse).toHaveBeenCalledTimes(1));
      expect(deleteSession).not.toHaveBeenCalled();

      const created = deferred<AdkSession>();
      vi.mocked(createSession).mockReturnValueOnce(created.promise);
      vi.mocked(deleteSession).mockRejectedValue(new Error('offline'));
      const fresh = renderHook(() => useConversation(options), { wrapper });
      await sendWhileCreating(fresh.result);
      act(() => fresh.result.current.stop());
      await act(async () => created.resolve(orphan));
      await waitFor(() => expect(deleteSession).toHaveBeenCalledTimes(1));
      expect(fresh.result.current.error).toBeNull();
    });
  });

  it('doesn’t name a session after the chat is gone', async () => {
    const created = deferred<AdkSession>();
    vi.mocked(createSession).mockReturnValueOnce(created.promise);
    const onSessionCreated = vi.fn();
    const { result, unmount } = renderHook(() => useConversation({ ...options, onSessionCreated }), { wrapper });
    await act(async () => {
      void result.current.send('hello');
    });

    expect(createSession).toHaveBeenCalledTimes(1);
    unmount();
    await act(async () => created.resolve(SESSION));

    expect(onSessionCreated).not.toHaveBeenCalled();
    expect(runSse).not.toHaveBeenCalled();
  });

  it.each(['onload', 'onerror'] as const)('leaves a chat reset while its file was read alone (%s)', async (outcome) => {
    let reader: SlowReader | undefined;
    class SlowReader {
      result = 'data:text/plain;base64,eA==';
      error = new DOMException('The file could not be read');
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      readAsDataURL() {
        reader = this;
      }
    }
    vi.stubGlobal('FileReader', SlowReader);
    const { result } = renderHook(() => useConversation(options), { wrapper });
    await act(async () => {
      void result.current.send('see attached', [new File(['x'], 'notes.txt', { type: 'text/plain' })]);
    });

    act(() => result.current.reset());
    await act(async () => reader![outcome]?.());

    expect(result.current.events).toEqual([]);
    expect(result.current.error).toBeNull();
    expect(createSession).not.toHaveBeenCalled();
  });

  it('keeps the message, to send again, when stopped in a session that already exists', async () => {
    let reader: { onload: (() => void) | null } | undefined;
    class SlowReader {
      result = 'data:text/plain;base64,eA==';
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      readAsDataURL() {
        reader = this;
      }
    }
    vi.stubGlobal('FileReader', SlowReader);
    vi.mocked(getSession).mockResolvedValue(SESSION);
    const { result } = renderHook(() => useConversation({ ...options, sessionId: 's1' }), { wrapper });
    await waitFor(() => expect(result.current.session?.id).toBe('s1'));
    await act(async () => {
      void result.current.send('see attached', [new File(['x'], 'notes.txt', { type: 'text/plain' })]);
    });

    act(() => result.current.stop());
    await act(async () => reader!.onload?.());

    expect(runSse).not.toHaveBeenCalled();
    expect(result.current.running).toBe(false);
    expect(result.current.sendFailed).toBe(true);
    expect(result.current.retry).not.toBeNull();
  });

  it('unlocks with the error when an attached file can’t be read', async () => {
    class FailingReader {
      error = new DOMException('The file could not be read');
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      readAsDataURL() {
        queueMicrotask(() => this.onerror?.());
      }
    }
    vi.stubGlobal('FileReader', FailingReader);
    const { result } = renderHook(() => useConversation(options), { wrapper });

    await act(async () => {
      await result.current.send('see attached', [new File(['x'], 'notes.txt', { type: 'text/plain' })]);
    });

    expect(result.current.running).toBe(false);
    expect(result.current.error).toBe('The file could not be read');
    expect(result.current.sendFailed).toBe(true);
    expect(result.current.retry).toBeNull();
    expect(createSession).not.toHaveBeenCalled();
  });

  it('reloads a newly created session after navigating to another session (e.g. a subagent) and back', async () => {
    const parentSession: AdkSession = {
      ...SESSION,
      id: 'parent-1',
      events: [{ id: 'p1', invocationId: 'inv-p', author: 'user', timestamp: 1, content: { role: 'user', parts: [{ text: 'hello world' }] } }],
    };
    const childSession: AdkSession = {
      ...SESSION,
      id: 'child-1',
      state: { 'harness.parent': { session_id: 'parent-1', key: 'sub-1' } },
      events: [{ id: 'c1', invocationId: 'inv-c', author: 'user', timestamp: 2, content: { role: 'user', parts: [{ text: 'write a haiku' }] } }],
    };
    vi.mocked(createSession).mockResolvedValue(parentSession);
    vi.mocked(runSse).mockResolvedValue();
    vi.mocked(getSession).mockImplementation(async (_hub, _app, _user, id) => (id === 'child-1' ? childSession : parentSession));

    const onSessionCreated = vi.fn();
    const { result, rerender } = renderHook(
      (sessionId: string) => useConversation({ ...options, sessionId, onSessionCreated }),
      { wrapper, initialProps: '' },
    );

    await act(async () => {
      await result.current.send('hello world');
    });
    expect(onSessionCreated).toHaveBeenCalledWith('parent-1');
    rerender('parent-1');
    expect(result.current.session?.id).toBe('parent-1');

    // Drill into a child session.
    rerender('child-1');
    await waitFor(() => expect(result.current.session?.id).toBe('child-1'));

    // Navigate back to the newly created parent session: must reload instead of hitting stale createdRef.
    vi.mocked(getSession).mockClear();
    rerender('parent-1');
    await waitFor(() => expect(result.current.session?.id).toBe('parent-1'));
    expect(getSession).toHaveBeenCalledWith(expect.anything(), 'hr-agent', 'user', 'parent-1', undefined);
    expect(result.current.events.map((e) => e.id)).toEqual(['p1']);
  });

  it('keeps a streaming parent run alive when jumping to a subagent session and re-attaches live on return', async () => {
    const parentInitial: AdkSession = {
      ...SESSION,
      id: 'parent-1',
      events: [{ id: 'p0', invocationId: 'inv-0', author: 'user', timestamp: 1, content: { role: 'user', parts: [{ text: 'hi' }] } }],
    };
    const childSession: AdkSession = {
      ...SESSION,
      id: 'child-1',
      state: { 'harness.parent': { session_id: 'parent-1', key: 'sub-1' } },
      events: [{ id: 'c1', invocationId: 'inv-c', author: 'user', timestamp: 2, content: { role: 'user', parts: [{ text: 'write a haiku' }] } }],
    };
    const parentSettled: AdkSession = {
      ...parentInitial,
      events: [
        ...parentInitial.events,
        { id: 'p-final', invocationId: 'inv-1', author: 'hr-agent', timestamp: 5, content: { role: 'model', parts: [{ text: 'All 3 haikus done!' }] } },
      ],
    };

    let sseSignal: AbortSignal | undefined;
    let sseOnEvent: ((ev: AdkSession['events'][number]) => void) | undefined;
    const sseDone = deferred<void>();
    vi.mocked(runSse).mockImplementation((_hub, _req, handlers) => {
      sseSignal = handlers.signal;
      sseOnEvent = handlers.onEvent;
      return sseDone.promise;
    });
    let parentFetchedAfterRun = false;
    vi.mocked(getSession).mockImplementation(async (_hub, _app, _user, id) => {
      if (id === 'child-1') return childSession;
      return parentFetchedAfterRun ? parentSettled : parentInitial;
    });

    const { result, rerender } = renderHook(
      (sessionId: string) => useConversation({ ...options, sessionId }),
      { wrapper, initialProps: 'parent-1' },
    );
    await waitFor(() => expect(result.current.session?.id).toBe('parent-1'));

    // Start turn on parent.
    await act(async () => {
      void result.current.send('spin up 3 subagents');
    });
    expect(result.current.running).toBe(true);
    expect(sseSignal?.aborted).toBe(false);

    // Jump into child session while parent is still streaming.
    rerender('child-1');
    await waitFor(() => expect(result.current.session?.id).toBe('child-1'));
    expect(result.current.running).toBe(false);
    expect(sseSignal?.aborted).toBe(false);

    // Events streaming on parent while viewing child do not leak into child's view.
    act(() => {
      sseOnEvent?.({
        id: 'p-mid',
        invocationId: 'inv-1',
        author: 'hr-agent',
        timestamp: 3,
        content: { role: 'model', parts: [{ text: 'Waiting on subagents...' }] },
      });
    });
    expect(result.current.events.map((e) => e.id)).toEqual(['c1']);

    // Jump back to parent while still streaming: re-attaches live with buffered events.
    rerender('parent-1');
    expect(result.current.session?.id).toBe('parent-1');
    expect(result.current.running).toBe(true);
    expect(result.current.events.some((e) => e.id === 'p-mid')).toBe(true);

    // Parent run completes and settles cleanly without abort errors.
    parentFetchedAfterRun = true;
    await act(async () => {
      sseDone.resolve();
    });
    await waitFor(() => expect(result.current.running).toBe(false));
    expect(result.current.error).toBeNull();
    expect(result.current.events.map((e) => e.id)).toEqual(['p0', 'p-final']);
  });

  it('settles a background parent run while viewing a child and loads the finished parent on return', async () => {
    const parentInitial: AdkSession = { ...SESSION, id: 'parent-2', events: [] };
    const parentSettled: AdkSession = {
      ...SESSION,
      id: 'parent-2',
      events: [{ id: 'p2-done', invocationId: 'inv-2', author: 'hr-agent', timestamp: 4, content: { role: 'model', parts: [{ text: 'Done while away' }] } }],
    };
    const childSession: AdkSession = {
      ...SESSION,
      id: 'child-2',
      events: [{ id: 'c2', invocationId: 'inv-c2', author: 'user', timestamp: 2, content: { role: 'user', parts: [{ text: 'child task' }] } }],
    };

    const sseDone = deferred<void>();
    let sseSignal: AbortSignal | undefined;
    vi.mocked(runSse).mockImplementation((_hub, _req, handlers) => {
      sseSignal = handlers.signal;
      return sseDone.promise;
    });
    let finished = false;
    vi.mocked(getSession).mockImplementation(async (_hub, _app, _user, id) => {
      if (id === 'child-2') return childSession;
      return finished ? parentSettled : parentInitial;
    });

    const { result, rerender } = renderHook(
      (sessionId: string) => useConversation({ ...options, sessionId }),
      { wrapper, initialProps: 'parent-2' },
    );
    await waitFor(() => expect(result.current.session?.id).toBe('parent-2'));

    await act(async () => {
      void result.current.send('run in background');
    });

    // Switch to child and let parent finish while viewing child.
    rerender('child-2');
    await waitFor(() => expect(result.current.session?.id).toBe('child-2'));
    expect(sseSignal?.aborted).toBe(false);

    finished = true;
    await act(async () => {
      sseDone.resolve();
    });
    expect(result.current.session?.id).toBe('child-2');
    expect(result.current.events.map((e) => e.id)).toEqual(['c2']);

    // Return to parent: fetches the finished parent session cleanly.
    rerender('parent-2');
    await waitFor(() => expect(result.current.events.map((e) => e.id)).toEqual(['p2-done']));
    expect(result.current.running).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it('still aborts the active run when Stop is explicitly clicked after returning from a subagent', async () => {
    const parentInitial: AdkSession = { ...SESSION, id: 'parent-3', events: [] };
    const childSession: AdkSession = { ...SESSION, id: 'child-3', events: [] };
    let sseSignal: AbortSignal | undefined;
    vi.mocked(runSse).mockImplementation(
      (_hub, _req, handlers) =>
        new Promise<void>((resolve) => {
          sseSignal = handlers.signal;
          handlers.signal?.addEventListener('abort', () => resolve());
        }),
    );
    vi.mocked(getSession).mockImplementation(async (_hub, _app, _user, id) => (id === 'child-3' ? childSession : parentInitial));

    const { result, rerender } = renderHook(
      (sessionId: string) => useConversation({ ...options, sessionId }),
      { wrapper, initialProps: 'parent-3' },
    );
    await waitFor(() => expect(result.current.session?.id).toBe('parent-3'));

    await act(async () => {
      void result.current.send('long task');
    });
    rerender('child-3');
    await waitFor(() => expect(result.current.session?.id).toBe('child-3'));
    expect(sseSignal?.aborted).toBe(false);

    rerender('parent-3');
    expect(result.current.running).toBe(true);

    await act(async () => {
      result.current.stop();
    });
    expect(sseSignal?.aborted).toBe(true);
    await waitFor(() => expect(result.current.running).toBe(false));
  });

  it('keeps a persisted run alive across Playground unmount and re-attaches on remount', async () => {
    const parentInitial: AdkSession = { ...SESSION, id: 'parent-4', events: [] };
    let sseSignal: AbortSignal | undefined;
    let sseOnEvent: ((ev: AdkSession['events'][number]) => void) | undefined;
    const sseDone = deferred<void>();
    vi.mocked(runSse).mockImplementation((_hub, _req, handlers) => {
      sseSignal = handlers.signal;
      sseOnEvent = handlers.onEvent;
      return sseDone.promise;
    });
    vi.mocked(getSession).mockResolvedValue(parentInitial);

    const sharedClient = new QueryClient();
    const sharedWrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
      <QueryClientProvider client={sharedClient}>
        <ThemeProvider>
          <MemoryRouter>{children}</MemoryRouter>
        </ThemeProvider>
      </QueryClientProvider>
    );

    const first = renderHook(() => useConversation({ ...options, sessionId: 'parent-4' }), { wrapper: sharedWrapper });
    await waitFor(() => expect(first.result.current.session?.id).toBe('parent-4'));
    await act(async () => {
      void first.result.current.send('keep running while I check Traces');
    });
    first.unmount();
    expect(sseSignal?.aborted).toBe(false);

    sseOnEvent?.({
      id: 'p4-streamed',
      invocationId: 'inv-4',
      author: 'hr-agent',
      timestamp: 4,
      content: { role: 'model', parts: [{ text: 'Still going' }] },
    });

    const second = renderHook(() => useConversation({ ...options, sessionId: 'parent-4' }), { wrapper: sharedWrapper });
    expect(second.result.current.running).toBe(true);
    expect(second.result.current.events.some((e) => e.id === 'p4-streamed')).toBe(true);

    await act(async () => {
      sseDone.resolve();
    });
    await waitFor(() => expect(second.result.current.running).toBe(false));
  });
});

describe('useAdkConversation: deployed ephemeral chat (#259, #476)', () => {
  const TRY_SOURCE: ConversationSource = { kind: 'try', deploymentId: 'hr-agent-prod', deploymentName: 'prod', userId: 'u-123' };

  it('never calls getSession on cold load, post-turn settlement, or refresh, preserving streamed A2A/ADK replies', async () => {
    vi.mocked(createSession).mockResolvedValue({ ...SESSION, id: 's-try-1', userId: 'u-123' });
    vi.mocked(runSse).mockImplementation(async (_hub, _req, opts) => {
      opts.onEvent({
        id: 'e-a2a-1',
        invocationId: 'inv-a2a-1',
        author: 'hr-agent',
        timestamp: 10,
        content: { role: 'model', parts: [{ text: 'Streamed A2A answer' }] },
      });
    });
    // Even if an upstream would return `events: []` (as `a2a.py` did), `getSession` must never be called.
    vi.mocked(getSession).mockResolvedValue({ ...SESSION, id: 's-try-1', events: [] });

    const { result } = renderHook(
      () => useConversation({ ...options, sessionId: 'stale-url-id', source: TRY_SOURCE, envId: 'prod' }),
      { wrapper },
    );
    expect(getSession).not.toHaveBeenCalled();
    expect(result.current.session).toBeNull();

    await act(async () => {
      await result.current.send('Hello deployed');
    });
    expect(createSession).toHaveBeenCalledWith(expect.anything(), 'hr-agent', 'u-123', 'prod');
    expect(getSession).not.toHaveBeenCalled();
    expect(result.current.events.map((e) => e.content?.parts?.[0]?.text)).toEqual(['Hello deployed', 'Streamed A2A answer']);

    await act(async () => {
      await result.current.refresh();
    });
    expect(getSession).not.toHaveBeenCalled();
    expect(result.current.events.map((e) => e.content?.parts?.[0]?.text)).toEqual(['Hello deployed', 'Streamed A2A answer']);
  });

  it('streams approval resumes live via streamResume with running=true and settles on close', async () => {
    const initial: AdkSession = {
      ...SESSION,
      id: 's-resume',
      events: [{ id: 'u1', invocationId: 'inv-1', author: 'user', timestamp: 1, content: { role: 'user', parts: [{ text: 'Check invoices' }] } }],
    };
    const settled: AdkSession = {
      ...SESSION,
      id: 's-resume',
      events: [
        ...initial.events,
        { id: 'r-final', invocationId: 'inv-2', author: 'hr-agent', timestamp: 3, content: { role: 'model', parts: [{ text: 'All invoices paid.' }] } },
      ],
    };
    let done = false;
    vi.mocked(getSession).mockImplementation(async () => (done ? settled : initial));

    const { result } = renderHook(() => useConversation({ ...options, sessionId: 's-resume', streaming: true }), { wrapper });
    await waitFor(() => expect(result.current.session?.id).toBe('s-resume'));

    const resumeDone = deferred<void>();
    let emitEvent: ((ev: AdkEvent) => void) | undefined;
    let receivedStreaming = false;
    await act(async () => {
      void result.current.streamResume(async ({ onEvent, streaming }) => {
        emitEvent = onEvent;
        receivedStreaming = streaming;
        await resumeDone.promise;
      });
    });

    expect(result.current.running).toBe(true);
    expect(receivedStreaming).toBe(true);

    act(() => {
      emitEvent?.({
        id: 'r-chunk',
        invocationId: 'inv-2',
        author: 'hr-agent',
        partial: true,
        timestamp: 2,
        content: { role: 'model', parts: [{ text: 'All invoices...' }] },
      });
    });
    expect(result.current.events.some((e) => e.id === 'r-chunk')).toBe(true);

    done = true;
    await act(async () => {
      resumeDone.resolve();
    });
    await waitFor(() => expect(result.current.running).toBe(false));
    expect(result.current.events.map((e) => e.id)).toEqual(['u1', 'r-final']);
  });
});

describe('RunErrorMarker', () => {
  it.each([
    ['a message that never reached the agent', { error: 'boom', sendFailed: true }, 'Couldn’t send your message: boom'],
    ['a run that failed', { error: 'boom', sendFailed: false }, 'The agent didn’t finish: boom'],
    ['a message stopped before it was sent', { error: null, sendFailed: true }, ADK_PLAYGROUND_SEND_STOPPED],
  ])('names %s', (_name, props, text) => {
    render(<RunErrorMarker loadError={null} onRetry={null} {...props} />);
    expect(screen.getByText(text)).toBeTruthy();
  });

  it('shows nothing without a failure', () => {
    const { container } = render(<RunErrorMarker loadError={null} error={null} sendFailed={false} onRetry={null} />);
    expect(container.innerHTML).toBe('');
  });

  it('renders a multi-line error headline once and only the remaining lines in the detail block (#2635)', () => {
    const logLine = 'See runtime log: /tmp/agent/artifacts/logs/runtime-agent.log';
    const summary = "ModuleNotFoundError: Fail to load 'agent' module.";
    const { container } = render(
      <RunErrorMarker loadError={null} error={`${summary}\n${logLine}`} sendFailed={false} onRetry={null} />,
    );

    const headline = `The agent didn’t finish: ${summary}`;
    expect(screen.getAllByText(headline)).toHaveLength(1);
    const detail = container.querySelector('#adk-run-error p');
    expect(detail?.textContent).toBe(logLine);
    expect(detail?.textContent).not.toContain(summary);
  });
});

describe('formatRunError', () => {
  it('appends HubError details.log_path when omitted from message, and avoids duplicating it when present (#2635)', () => {
    const logPath = '/tmp/agent/artifacts/logs/runtime-agent.log';
    const withoutLog = new HubError("ModuleNotFoundError: No module named 'helper'", 500, 'runtime_error', { log_path: logPath });
    expect(formatRunError(withoutLog)).toBe(
      `ModuleNotFoundError: No module named 'helper'\nSee runtime log: ${logPath}`,
    );

    const withLog = new HubError(
      `ModuleNotFoundError: No module named 'helper'\nSee runtime log: ${logPath}`,
      500,
      'runtime_error',
      { log_path: logPath },
    );
    expect(formatRunError(withLog)).toBe(withLog.message);
  });
});
