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

// A live session over the hub's `/run_live` socket, driven by a fake socket and fake audio.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { createFakeHubClient } from '../../../../hub/testing/index.ts';
import {
  fixtureSession,
  type AgentRow,
  type HubSession,
  type LiveQuery,
  type LiveSocket,
  type RuntimeTarget,
} from '../../../../hub/index.ts';
import { createTestQueryWrapper } from '../../../../platform/query/index.ts';
import type { AdkEvent } from '../../../../platform/core/adkTypes.ts';
import { ADK_LIVE_CAMERA_FAILED, ADK_LIVE_MIC_FAILED } from '../../../../copy.ts';
import type { LiveAudio } from '../liveAudio.ts';
import { frameSize, type LiveCamera, type LiveCameraCapture } from '../liveCamera.ts';
import type { LiveAvatar } from '../liveAvatar.ts';
import { readNoAvatarAgents } from '../liveAgents.ts';
import { useAdkLiveSession } from '../useAdkLiveSession.ts';

class FakeSocket implements LiveSocket {
  readyState = 0;
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  sent: Record<string, unknown>[] = [];
  closed: number | null = null;

  send(data: string) {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }
  close(code = 1000) {
    this.readyState = 3;
    this.closed = code;
  }
  open() {
    this.readyState = 1;
    this.onopen?.(new Event('open'));
  }
  receive(frame: unknown) {
    this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(frame) }));
  }
  hangUp(code: number, reason: string) {
    this.readyState = 3;
    this.onclose?.({ code, reason } as CloseEvent);
  }
}

class FakeAudio implements LiveAudio {
  played: Array<[string, number]> = [];
  interrupts = 0;
  closed = 0;
  capturing: ((chunk: string) => void) | null = null;
  denied = false;
  /** Holds the browser's answer to the microphone prompt until the test releases it. */
  gate: Promise<void> | null = null;
  starts = 0;

  async startCapture(onChunk: (chunk: string) => void) {
    this.starts += 1;
    if (this.gate) await this.gate;
    if (this.denied) throw new Error('NotAllowedError');
    this.capturing = onChunk;
    return () => {
      this.capturing = null;
    };
  }
  play(data: string, rate: number) {
    this.played.push([data, rate]);
  }
  interrupt() {
    this.interrupts += 1;
  }
  close() {
    this.closed += 1;
  }
}

class FakeCamera implements LiveCamera {
  framing: ((frame: string) => void) | null = null;
  denied = false;
  stops = 0;
  readonly stream = { id: 'camera' } as unknown as MediaStream;

  async startCapture(onFrame: (frame: string) => void): Promise<LiveCameraCapture> {
    if (this.denied) throw new Error('NotAllowedError');
    this.framing = onFrame;
    return {
      stream: this.stream,
      stop: () => {
        this.framing = null;
        this.stops += 1;
      },
    };
  }
}

class FakeAvatar implements LiveAvatar {
  appended: string[] = [];
  closed = 0;
  attach() {}
  append(chunk: string) {
    this.appended.push(chunk);
  }
  close() {
    this.closed += 1;
  }
}

const LOCAL_ROW: AgentRow = { agent: 'demo', target: 'local', where: '~/demo', state: 'linked', you_can: [], stage: 'Build' };
const DEPLOYED_ROW: AgentRow = {
  agent: 'demo',
  env: 'prod',
  target: 'cloud_run',
  where: 'p / us-central1',
  state: 'serving',
  you_can: [],
  stage: 'Prod',
};

function setup(
  session: Partial<HubSession> = { host: 'local' },
  ensure: () => Promise<string | null> = async () => 's-1',
  { withAvatar = false }: { withAvatar?: boolean } = {},
) {
  const socket = new FakeSocket();
  /** Every socket opened, in order: a reopened session gets a new one. */
  const sockets: FakeSocket[] = [];
  const opened: Array<{ target: RuntimeTarget; query: LiveQuery }> = [];
  const waiting: Array<() => void> = [];
  /** Settles once the hub has opened `count` sockets: the fake hub says so, so no test polls for it against a clock. */
  const openedCount = (count: number) =>
    new Promise<void>((resolve) => {
      const check = () => {
        if (opened.length >= count) resolve();
        else waiting.push(check);
      };
      check();
    });
  /** The hub reads still being answered, and how many were asked: a connect in the middle of them goes on to `openLive`. */
  const reads = new Set<Promise<unknown>>();
  let asked = 0;
  const read = <T,>(answer: Promise<T>): Promise<T> => {
    asked += 1;
    reads.add(answer);
    void answer.finally(() => reads.delete(answer));
    return answer;
  };
  /** Settles when no hub read is in flight and none has started for a whole turn of the event loop. */
  const hubIdle = async () => {
    for (let seen = -1; seen !== asked || reads.size > 0; ) {
      seen = asked;
      await Promise.allSettled([...reads]);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };
  const hub = createFakeHubClient({
    getSession: () => read((async () => ({ ...(await fixtureSession()), ...session }))()),
    listAgents: () => read(Promise.resolve({ schema: 'agents-list/v1' as const, rows: [LOCAL_ROW, DEPLOYED_ROW] })),
    listRuntimeApps: () => read(Promise.resolve(['app'])),
    openLive: (target, query) => {
      opened.push({ target, query });
      // The first socket is `socket`; with an avatar, a reopen gets a fresh one, as a browser would.
      const next = withAvatar && sockets.length > 0 ? new FakeSocket() : socket;
      sockets.push(next);
      waiting.splice(0).forEach((check) => check());
      return next;
    },
  });
  const audio = new FakeAudio();
  const camera = new FakeCamera();
  const avatarPlayer = new FakeAvatar();
  const events: AdkEvent[] = [];
  const ensureSession = vi.fn(ensure);
  const onEnd = vi.fn();
  const hook = renderHook(
    ({ sessionId, app = 'demo', envId = 'prod', userId = 'user' }: { sessionId: string; app?: string; envId?: string; userId?: string }) =>
      useAdkLiveSession({
        app,
        userId,
        envId,
        sessionId,
        ensureSession,
        onEvent: (event) => events.push(event),
        onEnd,
        audio: () => audio,
        camera: () => camera,
        ...(withAvatar ? { avatar: () => avatarPlayer } : {}),
      }),
    { initialProps: { sessionId: 's-1' }, wrapper: createTestQueryWrapper(hub) },
  );
  hubs.push(hubIdle);
  return { socket, sockets, opened, openedCount, audio, camera, avatarPlayer, events, ensureSession, onEnd, hook };
}

/** `hubIdle` of every fake hub a test set up, for `afterEach`. */
const hubs: Array<() => Promise<void>> = [];

/** Starts the session and lets the fake socket open. */
async function connect(ctx: ReturnType<typeof setup>, run: () => Promise<void>) {
  let done!: Promise<void>;
  act(() => {
    done = run();
  });
  await act(() => ctx.openedCount(1));
  await act(async () => {
    ctx.socket.open();
    await done;
  });
}

const texts = (events: AdkEvent[]) => events.map((e) => [e.author, e.partial ?? false, e.content?.parts?.[0]?.text]);

afterEach(async () => {
  cleanup();
  // The unmounted hook abandons its connect, but one still reading the session goes on to `openLive` and closes that
  // socket at once. Let it finish on this test's hub, so it cannot open a socket on the next test's.
  for (const hubIdle of hubs.splice(0)) await hubIdle();
});

describe('useAdkLiveSession', () => {
  it('opens the socket on the session and sends a typed turn as a user event first', async () => {
    const ctx = setup();
    await connect(ctx, () => ctx.hook.result.current.sendText('How many grams is a cup of flour?'));

    expect(ctx.hook.result.current.status).toBe('open');
    expect(ctx.opened[0]).toEqual({
      target: { agent: 'demo', env: 'prod' },
      query: { app_name: 'app', user_id: 'user', session_id: 's-1', modalities: ['AUDIO'] },
    });
    expect(ctx.socket.sent).toEqual([{ content: { role: 'user', parts: [{ text: 'How many grams is a cup of flour?' }] } }]);
    expect(texts(ctx.events)).toEqual([['user', false, 'How many grams is a cup of flour?']]);
  });

  it('on the team instance runs as chat_user_id', async () => {
    const ctx = setup({ host: 'remote', chat_user_id: 'u-abc' });
    await connect(ctx, () => ctx.hook.result.current.start());
    expect(ctx.opened[0].query.user_id).toBe('u-abc');
  });

  it('plays the agent audio, shows its transcript as a streamed reply and keeps a tool answer in the same turn', async () => {
    const ctx = setup();
    await connect(ctx, () => ctx.hook.result.current.sendText('One cup of sugar?'));
    const inv = { invocationId: 'e-live' };
    act(() => {
      ctx.socket.receive({
        ...inv,
        id: 'ev1',
        author: 'bot',
        content: { role: 'model', parts: [{ functionCall: { id: 'c1', name: 'cups_to_grams', args: {} } }] },
      });
      ctx.socket.receive({ ...inv, id: 'ev2', author: 'bot', turnComplete: true });
      ctx.socket.receive({
        ...inv,
        id: 'ev3',
        author: 'bot',
        content: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: 'AAAA' } }] },
      });
      ctx.socket.receive({ ...inv, id: 'ev4', author: 'bot', partial: true, outputTranscription: { text: 'Two hundred', finished: false } });
      ctx.socket.receive({ ...inv, id: 'ev5', author: 'bot', outputTranscription: { text: 'Two hundred grams.', finished: true } });
      ctx.socket.receive({ ...inv, id: 'ev6', author: 'bot', turnComplete: true });
    });

    expect(ctx.audio.played).toEqual([['AAAA', 24000]]);
    expect(texts(ctx.events)).toEqual([
      ['user', false, 'One cup of sugar?'],
      ['bot', false, undefined],
      ['bot', true, 'Two hundred'],
      ['bot', false, 'Two hundred grams.'],
    ]);
    // One turn: the user's message, the tool call and the spoken answer.
    expect(new Set(ctx.events.map((e) => e.turnKey)).size).toBe(1);
    // The agent's events keep ADK's own ids and invocation, which trace links and "Open run" look up.
    expect(ctx.events.slice(1).map((e) => [e.id, e.invocationId])).toEqual([
      ['ev1', 'e-live'],
      ['ev4', 'e-live'],
      ['ev5', 'e-live'],
    ]);
  });

  it('streams the microphone as 16 kHz PCM and shows what the person said as their turn', async () => {
    const ctx = setup();
    await connect(ctx, () => ctx.hook.result.current.toggleMic());
    expect(ctx.hook.result.current.micOn).toBe(true);

    act(() => ctx.audio.capturing?.('UENN'));
    expect(ctx.socket.sent).toEqual([{ blob: { mime_type: 'audio/pcm;rate=16000', data: 'UENN' } }]);

    act(() => {
      ctx.socket.receive({ inputTranscription: { text: 'one cup', finished: false } });
      ctx.socket.receive({ inputTranscription: { text: ' of rice', finished: false } });
    });
    // One user event, grown in place under one id.
    expect(new Set(ctx.events.map((e) => e.id)).size).toBe(1);
    expect(texts(ctx.events).at(-1)).toEqual(['user', false, 'one cup of rice']);

    await act(() => ctx.hook.result.current.toggleMic());
    expect(ctx.hook.result.current.micOn).toBe(false);
    expect(ctx.audio.capturing).toBeNull();
    expect(ctx.socket.sent.at(-1)).toEqual({ audio_stream_end: true });
  });

  it('drops queued speech when the person talks over the agent', async () => {
    const ctx = setup();
    await connect(ctx, () => ctx.hook.result.current.start());
    act(() => ctx.socket.receive({ interrupted: true }));
    expect(ctx.audio.interrupts).toBe(1);
  });

  it('sends a camera frame as an image/jpeg blob and shows the self-view stream while on', async () => {
    const ctx = setup();
    await connect(ctx, () => ctx.hook.result.current.toggleCamera());
    expect(ctx.hook.result.current.cameraOn).toBe(true);
    expect(ctx.hook.result.current.cameraStream).toBe(ctx.camera.stream);
    // Still an AUDIO session: the agent answers by voice and sees the frames as video input.
    expect(ctx.opened[0].query.modalities).toEqual(['AUDIO']);

    // The camera brings the microphone with it, as adk web's video call does.
    await waitFor(() => expect(ctx.hook.result.current.micOn).toBe(true));

    act(() => ctx.camera.framing?.('/9j/4AAQ'));
    act(() => ctx.audio.capturing?.('UENN'));
    expect(ctx.socket.sent).toEqual([
      { blob: { mime_type: 'image/jpeg', data: '/9j/4AAQ' } },
      { blob: { mime_type: 'audio/pcm;rate=16000', data: 'UENN' } },
    ]);

    // The microphone the camera brought goes off with it.
    await act(() => ctx.hook.result.current.toggleCamera());
    expect(ctx.hook.result.current.cameraOn).toBe(false);
    expect(ctx.hook.result.current.cameraStream).toBeNull();
    expect(ctx.camera.framing).toBeNull();
    expect(ctx.hook.result.current.micOn).toBe(false);
    expect(ctx.audio.capturing).toBeNull();
  });

  it('leaves a microphone the person switched on before the camera', async () => {
    const ctx = setup();
    await connect(ctx, () => ctx.hook.result.current.toggleMic());
    await act(() => ctx.hook.result.current.toggleCamera());
    expect(ctx.hook.result.current.cameraOn).toBe(true);
    await act(() => ctx.hook.result.current.toggleCamera());
    expect(ctx.hook.result.current.cameraOn).toBe(false);
    expect(ctx.hook.result.current.micOn).toBe(true);
  });

  it('frees the camera when the session ends', async () => {
    const ctx = setup();
    await connect(ctx, () => ctx.hook.result.current.toggleCamera());
    act(() => ctx.hook.result.current.stop());
    expect(ctx.camera.stops).toBe(1);
    expect(ctx.hook.result.current.cameraOn).toBe(false);
  });

  it('says when the browser refuses the camera', async () => {
    const ctx = setup();
    ctx.camera.denied = true;
    await connect(ctx, () => ctx.hook.result.current.toggleCamera());
    expect(ctx.hook.result.current.error).toBe(ADK_LIVE_CAMERA_FAILED);
    expect(ctx.hook.result.current.cameraOn).toBe(false);
    // A refused camera doesn't switch the microphone on behind the person's back.
    expect(ctx.hook.result.current.micOn).toBe(false);
  });

  it('downscales a frame so its longer side is at most 640 px', () => {
    expect(frameSize(1280, 720)).toEqual({ width: 640, height: 360 });
    expect(frameSize(720, 1280)).toEqual({ width: 360, height: 640 });
    expect(frameSize(320, 240)).toEqual({ width: 320, height: 240 });
  });

  it('a camera session asks for an avatar reply and plays its video, kept out of the thread', async () => {
    window.localStorage.clear();
    const ctx = setup({ host: 'local' }, undefined, { withAvatar: true });
    await connect(ctx, () => ctx.hook.result.current.toggleCamera());
    expect(ctx.opened[0].query.modalities).toEqual(['VIDEO']);
    expect(ctx.hook.result.current.avatar).toBe(ctx.avatarPlayer);

    act(() =>
      ctx.socket.receive({ id: 'v1', author: 'bot', content: { parts: [{ inlineData: { mimeType: 'video/mp4', data: 'AAAAHGZ0eXA=' } }] } }),
    );
    expect(ctx.avatarPlayer.appended).toEqual(['AAAAHGZ0eXA=']);
    expect(ctx.events).toEqual([]);

    act(() => ctx.hook.result.current.stop());
    expect(ctx.hook.result.current.avatar).toBeNull();
    expect(ctx.avatarPlayer.closed).toBe(1);
  });

  it('turning the camera off takes the avatar away and carries the session on by voice', async () => {
    window.localStorage.clear();
    const ctx = setup({ host: 'local' }, undefined, { withAvatar: true });
    await connect(ctx, () => ctx.hook.result.current.toggleCamera());
    expect(ctx.hook.result.current.avatar).toBe(ctx.avatarPlayer);

    let off!: Promise<void>;
    act(() => {
      off = ctx.hook.result.current.toggleCamera();
    });
    await act(() => ctx.openedCount(2));
    expect(ctx.opened[1].query).toMatchObject({ session_id: 's-1', modalities: ['AUDIO'] });
    await act(async () => {
      ctx.sockets[1].open();
      await off;
    });
    expect(ctx.hook.result.current.cameraOn).toBe(false);
    expect(ctx.hook.result.current.avatar).toBeNull();
    expect(ctx.avatarPlayer.closed).toBe(1);
    expect(ctx.hook.result.current.status).toBe('open');
    // The video socket was closed quietly: no error, and the conversation didn't settle as ended.
    expect(ctx.socket.closed).toBe(1000);
    expect(ctx.hook.result.current.error).toBeNull();
    expect(ctx.onEnd).not.toHaveBeenCalled();
  });

  it('on an agent with no avatar (not on Vertex AI) carries on by voice, camera and all, and remembers it', async () => {
    window.localStorage.clear();
    const ctx = setup({ host: 'local' }, undefined, { withAvatar: true });
    await connect(ctx, () => ctx.hook.result.current.toggleCamera());
    expect(ctx.opened[0].query.modalities).toEqual(['VIDEO']);

    // The Gemini API refuses the avatar setup; the hook reopens the same session as a voice one.
    act(() => ctx.socket.hangUp(1011, '1007 None. Invalid JSON payload received. Unknown name "avatar_name" at \'setup.avatar_config\''));
    await act(() => ctx.openedCount(2));
    expect(ctx.opened[1].query).toMatchObject({ session_id: 's-1', modalities: ['AUDIO'] });
    await act(async () => ctx.sockets[1].open());
    await waitFor(() => expect(ctx.hook.result.current.status).toBe('open'));
    expect(ctx.hook.result.current.error).toBeNull();
    expect(ctx.hook.result.current.avatar).toBeNull();
    expect(ctx.hook.result.current.cameraOn).toBe(true);
    expect(readNoAvatarAgents().has('demo@prod')).toBe(true);

    // Frames now go to the new socket.
    act(() => ctx.camera.framing?.('/9j/4AAQ'));
    expect(ctx.sockets[1].sent.at(-1)).toEqual({ blob: { mime_type: 'image/jpeg', data: '/9j/4AAQ' } });
  });

  it('opens a remembered no-avatar agent by voice straight away', async () => {
    window.localStorage.clear();
    window.localStorage.setItem('acc.adk.noAvatarAgents.v1', JSON.stringify(['demo@prod']));
    const ctx = setup({ host: 'local' }, undefined, { withAvatar: true });
    await connect(ctx, () => ctx.hook.result.current.toggleCamera());
    expect(ctx.opened[0].query.modalities).toEqual(['AUDIO']);
    expect(ctx.hook.result.current.avatar).toBeNull();
    window.localStorage.clear();
  });

  it('says when the browser refuses the microphone', async () => {
    const ctx = setup();
    ctx.audio.denied = true;
    await connect(ctx, () => ctx.hook.result.current.toggleMic());
    expect(ctx.hook.result.current.error).toBe(ADK_LIVE_MIC_FAILED);
    expect(ctx.hook.result.current.micOn).toBe(false);
  });

  it('Stop sends close, closes the socket and frees the audio', async () => {
    const ctx = setup();
    await connect(ctx, () => ctx.hook.result.current.start());
    act(() => ctx.hook.result.current.stop());

    expect(ctx.socket.sent.at(-1)).toEqual({ close: true });
    expect(ctx.socket.closed).toBe(1000);
    expect(ctx.audio.closed).toBe(1);
    expect(ctx.hook.result.current.status).toBe('idle');
    expect(ctx.onEnd).toHaveBeenCalledTimes(1);
  });

  it('shows the reason the hub or the agent closed with', async () => {
    const ctx = setup();
    await connect(ctx, () => ctx.hook.result.current.start());
    act(() => ctx.socket.hangUp(4403, 'On the team instance chat runs as your own user id.'));

    expect(ctx.hook.result.current.status).toBe('idle');
    expect(ctx.hook.result.current.error).toContain('On the team instance chat runs as your own user id.');
    expect(ctx.onEnd).toHaveBeenCalledTimes(1);
  });

  it('a socket refused before it opens is an error, and the typed turn never shows', async () => {
    const ctx = setup();
    let done!: Promise<void>;
    act(() => {
      done = ctx.hook.result.current.sendText('hello');
    });
    await act(() => ctx.openedCount(1));
    await act(async () => {
      ctx.socket.hangUp(1006, '');
      await done;
    });
    expect(ctx.hook.result.current.status).toBe('idle');
    expect(ctx.hook.result.current.error).not.toBeNull();
    expect(ctx.events).toEqual([]);
    expect(ctx.socket.sent).toEqual([]);
  });

  it('another session picked while live abandons the socket and settles nothing', async () => {
    const ctx = setup();
    await connect(ctx, () => ctx.hook.result.current.start());
    ctx.hook.rerender({ sessionId: 's-2' });
    expect(ctx.socket.closed).toBe(1000);
    expect(ctx.hook.result.current.status).toBe('idle');
    expect(ctx.onEnd).not.toHaveBeenCalled();
  });

  it.each([{ app: 'other' }, { envId: 'staging' }, { userId: 'someone' }])(
    'another agent, env or person (%o) abandons the socket',
    async (change) => {
      const ctx = setup();
      await connect(ctx, () => ctx.hook.result.current.start());
      ctx.hook.rerender({ sessionId: 's-1', ...change });
      expect(ctx.socket.closed).toBe(1000);
      expect(ctx.onEnd).not.toHaveBeenCalled();
    },
  );

  it('abandon ends the session without settling it', async () => {
    const ctx = setup();
    await connect(ctx, () => ctx.hook.result.current.start());
    act(() => ctx.hook.result.current.abandon());
    expect(ctx.socket.closed).toBe(1000);
    expect(ctx.onEnd).not.toHaveBeenCalled();
  });

  it('Stop while the session is still being created opens no socket', async () => {
    let release!: (id: string) => void;
    const ctx = setup({ host: 'local' }, () => new Promise<string>((resolve) => (release = resolve)));
    let done!: Promise<void>;
    act(() => {
      done = ctx.hook.result.current.sendText('hello');
    });
    expect(ctx.hook.result.current.status).toBe('connecting');
    act(() => ctx.hook.result.current.stop());
    await act(async () => {
      release('s-1');
      await done;
    });
    expect(ctx.opened).toEqual([]);
    expect(ctx.events).toEqual([]);
    expect(ctx.hook.result.current.status).toBe('idle');
  });

  it('a second microphone click while the browser asks is ignored', async () => {
    const ctx = setup();
    let allow!: () => void;
    ctx.audio.gate = new Promise<void>((resolve) => (allow = resolve));
    let first!: Promise<void>;
    act(() => {
      first = ctx.hook.result.current.toggleMic();
    });
    await act(() => ctx.openedCount(1));
    act(() => ctx.socket.open());
    await waitFor(() => expect(ctx.hook.result.current.micStarting).toBe(true));
    await act(() => ctx.hook.result.current.toggleMic());
    await act(async () => {
      allow();
      await first;
    });
    expect(ctx.audio.starts).toBe(1);
    expect(ctx.hook.result.current.micOn).toBe(true);
    expect(ctx.hook.result.current.micStarting).toBe(false);
  });

  it('says when the model has no Live support', async () => {
    const ctx = setup();
    await connect(ctx, () => ctx.hook.result.current.start());
    act(() => ctx.socket.hangUp(1011, '1007 None. gemini-2.5-flash is not supported in the live api.'));
    expect(ctx.hook.result.current.notLive).toBe(true);
  });
});
