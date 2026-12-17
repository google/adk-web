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

// A live session with an agent on a Live (bidi streaming) model: one `/run_live` socket through the hub, typed
// turns, microphone audio and camera frames going up (and, on Vertex AI, an avatar video coming back), the agent's events coming down into the Playground's thread (`LiveThread`)
// and its speech into the speakers. The first send, or the microphone, opens the socket; Stop ends it.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { LiveSocket } from '../../../hub/index.ts';
import { openLiveSocket } from '../../../platform/core/runtimeScope.ts';
import { useHubClient } from '../../../platform/query/index.ts';
import type { AdkEvent } from '../../../platform/core/adkTypes.ts';
import { ADK_LIVE_CAMERA_FAILED, ADK_LIVE_ENDED, ADK_LIVE_FAILED, ADK_LIVE_MIC_FAILED } from '../../../copy.ts';
import { isNoAvatarError, isNotLiveModelError, liveAgentKey, readNoAvatarAgents, rememberNoAvatar } from './liveAgents.ts';
import { browserLiveAudio, CAPTURE_MIME, type LiveAudio } from './liveAudio.ts';
import { avatarMimeType, browserLiveAvatar, type LiveAvatar } from './liveAvatar.ts';
import { browserLiveCamera, FRAME_MIME, type LiveCamera } from './liveCamera.ts';
import { LiveThread } from './liveThread.ts';

export type LiveStatus = 'idle' | 'connecting' | 'open';

export interface AdkLiveSession {
  status: LiveStatus;
  micOn: boolean;
  /** The browser is still asking for the microphone. */
  micStarting: boolean;
  /** The camera sends a frame a second (adk web's video mode). */
  cameraOn: boolean;
  /** The browser is still asking for the camera. */
  cameraStarting: boolean;
  /** The camera's stream while it is on, for the self-view. */
  cameraStream: MediaStream | null;
  /** The agent's avatar while the session asks for one (a camera session on Vertex AI); null otherwise. */
  avatar: LiveAvatar | null;
  /** Why the last session failed or ended early; cleared by the next start. */
  error: string | null;
  /** The last session ended because the agent's model has no Live support. */
  notLive: boolean;
  start: () => Promise<void>;
  sendText: (text: string) => Promise<void>;
  toggleMic: () => Promise<void>;
  toggleCamera: () => Promise<void>;
  /** The person ends the session: the conversation then settles on the stored session (`onEnd`). */
  stop: () => void;
  /** Ends the session because the Playground moved on (another agent or session): nothing settles. */
  abandon: () => void;
}

interface Options {
  app: string;
  userId: string;
  /** A deployed environment; the local runtime when absent. */
  envId?: string;
  /** Local repo path when two local repos share the agent's name (`?repo=`). */
  repo?: string | null;
  /** The session the Playground shows: naming another one abandons the live session. */
  sessionId: string;
  /** The conversation's session id, creating the session first when there is none. */
  ensureSession: () => Promise<string | null>;
  /** One event for the thread. */
  onEvent: (event: AdkEvent) => void;
  /** The session ended by Stop or by the other side, on the session the Playground still shows. */
  onEnd?: () => void;
  /** Tests hand in a fake; the browser's microphone and speakers otherwise. */
  audio?: () => LiveAudio;
  /** Tests hand in a fake; the browser's camera otherwise. */
  camera?: () => LiveCamera;
  /** Tests hand in a fake; the browser's MediaSource player otherwise. */
  avatar?: () => LiveAvatar;
}

/** How the agent answers: by voice, or as an avatar video (`VIDEO`, Vertex AI's Live Avatar). */
type Reply = 'AUDIO' | 'VIDEO';

const OPEN = 1;
const NORMAL_CLOSE = 1000;
let sessionSeq = 0;

const send = (socket: LiveSocket, message: unknown) => {
  if (socket.readyState === OPEN) socket.send(JSON.stringify(message));
};

/** Why a close was not a plain goodbye, or null when it was. */
function closeReason(event: CloseEvent): string | null {
  if (event.code === NORMAL_CLOSE) return null;
  return ADK_LIVE_ENDED.replace('{reason}', event.reason || ADK_LIVE_FAILED);
}

export function useAdkLiveSession({ app, userId, envId, repo, sessionId, ensureSession, onEvent, onEnd, audio, camera, avatar }: Options): AdkLiveSession {
  const hub = useHubClient();
  const [status, setStatus] = useState<LiveStatus>('idle');
  const [micOn, setMicOn] = useState(false);
  const [micStarting, setMicStarting] = useState(false);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [avatarPlayer, setAvatarPlayer] = useState<LiveAvatar | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notLive, setNotLive] = useState(false);
  const socketRef = useRef<LiveSocket | null>(null);
  const pendingRef = useRef<Promise<LiveSocket | null> | null>(null);
  const threadRef = useRef<LiveThread | null>(null);
  const audioRef = useRef<LiveAudio | null>(null);
  const stopCaptureRef = useRef<(() => void) | null>(null);
  const micStartingRef = useRef(false);
  const stopCameraRef = useRef<(() => void) | null>(null);
  const cameraStartingRef = useRef(false);
  /** The camera switched the microphone on, so switching the camera off switches it off again. */
  const micByCameraRef = useRef(false);
  /** The session the socket writes to. */
  const openedOnRef = useRef<string | null>(null);
  /** How the open (or opening) socket asked the agent to answer. */
  const replyRef = useRef<Reply>('AUDIO');
  const avatarRef = useRef<LiveAvatar | null>(null);
  /** Reopens the socket on the same session with another reply (set below; the socket's close handler calls it). */
  const reopenRef = useRef<((reply: Reply) => Promise<LiveSocket | null>) | null>(null);
  // The latest callbacks, so a socket opened earlier reaches the current thread.
  const latest = useRef({ onEvent, onEnd, ensureSession });
  useLayoutEffect(() => {
    latest.current = { onEvent, onEnd, ensureSession };
  });

  /** The avatar player is there exactly while the socket asks for a `VIDEO` reply. */
  const setReply = useCallback(
    (reply: Reply) => {
      replyRef.current = reply;
      if (reply === 'VIDEO' && !avatarRef.current) avatarRef.current = (avatar ?? browserLiveAvatar)();
      if (reply === 'AUDIO' && avatarRef.current) {
        avatarRef.current.close();
        avatarRef.current = null;
      }
      setAvatarPlayer(avatarRef.current);
    },
    [avatar],
  );

  const teardown = useCallback(() => {
    micByCameraRef.current = false;
    replyRef.current = 'AUDIO';
    avatarRef.current?.close();
    avatarRef.current = null;
    setAvatarPlayer(null);
    stopCaptureRef.current?.();
    stopCaptureRef.current = null;
    stopCameraRef.current?.();
    stopCameraRef.current = null;
    setCameraStream(null);
    audioRef.current?.close();
    audioRef.current = null;
    socketRef.current = null;
    pendingRef.current = null;
    threadRef.current = null;
    openedOnRef.current = null;
    setMicOn(false);
    setStatus('idle');
  }, []);

  const connect = useCallback((): Promise<LiveSocket | null> => {
    if (pendingRef.current) return pendingRef.current;
    // Made here, inside the click, so the browser lets it play; a reopened socket keeps the same player.
    const media = audioRef.current ?? (audioRef.current = (audio ?? browserLiveAudio)());
    const reply = replyRef.current;
    setStatus('connecting');
    setError(null);
    setNotLive(false);
    // Named, not run in place: it reads `pending`, which is set by the time its first `await` returns.
    const openSocket = async (): Promise<LiveSocket | null> => {
      const liveSessionId = await latest.current.ensureSession();
      if (!liveSessionId) throw new Error(ADK_LIVE_FAILED);
      if (pendingRef.current !== pending) return null;
      openedOnRef.current = liveSessionId;
      const socket = await openLiveSocket(hub, app, envId, userId, liveSessionId, [reply], repo);
      if (pendingRef.current !== pending) {
        socket.close(NORMAL_CLOSE);
        return null;
      }
      // A reopened socket continues the same thread, so its turns stay apart from the earlier ones.
      const thread = threadRef.current ?? new LiveThread(`live-${++sessionSeq}`);
      socketRef.current = socket;
      threadRef.current = thread;
      socket.onmessage = (message) => {
        let raw: unknown;
        try {
          raw = JSON.parse(String(message.data));
        } catch {
          return;
        }
        const frame = thread.frame(raw);
        if (frame.interrupted) media.interrupt();
        for (const chunk of frame.audio) media.play(chunk.data, chunk.rate);
        for (const chunk of frame.video) avatarRef.current?.append(chunk);
        for (const event of frame.events) latest.current.onEvent(event);
      };
      await new Promise<void>((resolve, reject) => {
        socket.onopen = () => resolve();
        socket.onclose = (event) => reject(new Error(closeReason(event) ?? ADK_LIVE_FAILED));
      });
      socket.onclose = (event) => {
        if (socketRef.current !== socket) return;
        // No avatar for this agent (it isn't on Vertex AI): remember that and carry on by voice, camera and all.
        if (reply === 'VIDEO' && isNoAvatarError(event.reason)) {
          rememberNoAvatar(liveAgentKey(app, envId));
          void reopenRef.current?.('AUDIO');
          return;
        }
        setError(closeReason(event));
        setNotLive(isNotLiveModelError(event.reason));
        teardown();
        latest.current.onEnd?.();
      };
      setStatus('open');
      return socket;
    };
    const pending: Promise<LiveSocket | null> = openSocket().catch((e: Error) => {
      if (pendingRef.current !== pending) return null;
      if (reply === 'VIDEO' && isNoAvatarError(e.message)) {
        rememberNoAvatar(liveAgentKey(app, envId));
        pendingRef.current = null;
        return reopenRef.current?.('AUDIO') ?? null;
      }
      setError(e.message || ADK_LIVE_FAILED);
      teardown();
      return null;
    });
    pendingRef.current = pending;
    return pending;
  }, [hub, app, envId, repo, userId, audio, teardown]);

  /** Closes the socket quietly and opens another on the same session, the microphone and camera still running. */
  const reopen = useCallback(
    (reply: Reply): Promise<LiveSocket | null> => {
      const old = socketRef.current;
      socketRef.current = null;
      pendingRef.current = null;
      setReply(reply);
      if (old) {
        old.onclose = null;
        send(old, { close: true });
        old.close(NORMAL_CLOSE);
      }
      return connect();
    },
    [connect, setReply],
  );
  useLayoutEffect(() => {
    reopenRef.current = reopen;
  });

  /** What the microphone and camera send goes to whichever socket is open now (a reopen swaps it). */
  const sendLive = useCallback((message: unknown) => {
    if (socketRef.current) send(socketRef.current, message);
  }, []);

  const start = useCallback(async () => {
    await connect();
  }, [connect]);

  const sendText = useCallback(
    async (text: string) => {
      // The turn shows once the hub has accepted the socket, so a refused session leaves no message behind.
      const socket = await connect();
      const thread = threadRef.current;
      if (!socket || !thread || socket.readyState !== OPEN) return;
      latest.current.onEvent(thread.typed(text));
      send(socket, { content: { role: 'user', parts: [{ text }] } });
    },
    [connect],
  );

  const toggleMic = useCallback(async () => {
    if (micStartingRef.current) return;
    if (stopCaptureRef.current) {
      stopCaptureRef.current();
      stopCaptureRef.current = null;
      // Switched off by hand: one switched on again later is the person's, not the camera's.
      micByCameraRef.current = false;
      setMicOn(false);
      // Tells the model the person stopped talking, so it answers without waiting for silence.
      if (socketRef.current) send(socketRef.current, { audio_stream_end: true });
      return;
    }
    micStartingRef.current = true;
    setMicStarting(true);
    try {
      const socket = await connect();
      const media = audioRef.current;
      if (!socket || !media) return;
      const stopCapture = await media.startCapture((data) => sendLive({ blob: { mime_type: CAPTURE_MIME, data } }));
      if (!socketRef.current && !pendingRef.current) {
        // The session ended while the browser was asking.
        stopCapture();
        return;
      }
      stopCaptureRef.current = stopCapture;
      setMicOn(true);
    } catch {
      setError(ADK_LIVE_MIC_FAILED);
    } finally {
      micStartingRef.current = false;
      setMicStarting(false);
    }
  }, [connect, sendLive]);

  const toggleCamera = useCallback(async () => {
    if (cameraStartingRef.current) return;
    if (stopCameraRef.current) {
      stopCameraRef.current();
      stopCameraRef.current = null;
      setCameraStream(null);
      // A microphone the camera brought goes with it; one the person switched on themselves stays.
      if (micByCameraRef.current) {
        micByCameraRef.current = false;
        if (stopCaptureRef.current) await toggleMic();
      }
      // The avatar goes with the camera too: the same session carries on by voice.
      if (replyRef.current === 'VIDEO' && socketRef.current) await reopen('AUDIO');
      return;
    }
    cameraStartingRef.current = true;
    setCameraStarting(true);
    try {
      // adk web's video call: the camera asks for an avatar reply, unless this agent has none (not on Vertex AI)
      // or this browser can't play one.
      const wantsAvatar = (avatar ? true : avatarMimeType() !== null) && !readNoAvatarAgents().has(liveAgentKey(app, envId));
      let socket: LiveSocket | null;
      if (wantsAvatar && replyRef.current !== 'VIDEO') {
        socket = socketRef.current || pendingRef.current ? await reopen('VIDEO') : (setReply('VIDEO'), await connect());
      } else {
        socket = await connect();
      }
      if (!socket) return;
      const capture = await (camera ?? browserLiveCamera)().startCapture((data) => sendLive({ blob: { mime_type: FRAME_MIME, data } }));
      if (!socketRef.current && !pendingRef.current) {
        // The session ended while the browser was asking.
        capture.stop();
        return;
      }
      stopCameraRef.current = capture.stop;
      setCameraStream(capture.stream);
    } catch {
      setError(ADK_LIVE_CAMERA_FAILED);
      return;
    } finally {
      cameraStartingRef.current = false;
      setCameraStarting(false);
    }
    // As adk web's video call: the camera brings the microphone with it, so the person can talk about what it shows.
    if (!stopCaptureRef.current && !micStartingRef.current) {
      await toggleMic();
      micByCameraRef.current = !!stopCaptureRef.current;
    }
  }, [connect, camera, toggleMic, avatar, app, envId, reopen, setReply, sendLive]);

  const end = useCallback(
    (settle: boolean) => {
      const socket = socketRef.current;
      const wasLive = !!socket || !!pendingRef.current;
      if (socket) {
        send(socket, { close: true });
        socket.close(NORMAL_CLOSE);
      }
      teardown();
      if (settle && wasLive) latest.current.onEnd?.();
    },
    [teardown],
  );
  const stop = useCallback(() => end(true), [end]);
  const abandon = useCallback(() => end(false), [end]);

  // Another agent, environment, repo or person: the old socket must not write into the new thread.
  useEffect(() => abandon, [app, envId, repo, userId, abandon]);
  // Another session (or a new chat) picked while live: the same.
  useEffect(() => {
    if (openedOnRef.current && sessionId !== openedOnRef.current) abandon();
  }, [sessionId, abandon]);

  return {
    status,
    micOn,
    micStarting,
    cameraOn: cameraStream !== null,
    cameraStarting,
    cameraStream,
    avatar: avatarPlayer,
    error,
    notLive,
    start,
    sendText,
    toggleMic,
    toggleCamera,
    stop,
    abandon,
  };
}
