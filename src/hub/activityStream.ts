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

// L2 (`GET /api/v1/stream`) over fetch: EventSource cannot send `Last-Event-ID` itself. Reconnects with it.
import { createSseParser, type SseMessage } from './activityFeed.ts';

/**
 * `unsupported`: a local hub that answers 404, one older than the feed. `none`: the hub refused the request.
 */
export type StreamState = 'live' | 'reconnecting' | 'unsupported' | 'none';

export interface ActivityStreamOptions {
  url: string;
  /** The last `id:` seen by anyone, for the first request after a leader change. */
  lastId?: () => string | undefined;
  onMessage: (message: SseMessage) => void;
  onState: (state: StreamState) => void;
  fetchImpl?: typeof fetch;
  /** Waits between attempts; tests pass a fast one. */
  delay?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Reconnect when nothing, not even a keepalive, arrives for this long. */
  silenceMs?: number;
  /** A stream that stayed open this long resets the backoff. */
  stableMs?: number;
}

const RECONNECT_MIN_MS = 1000;
const RECONNECT_MAX_MS = 15_000;
/** The hub sends a keepalive every 15 s. */
const SILENCE_MS = 45_000;
const STABLE_MS = 10_000;
/** After the headers, `live` is announced after this even with no first chunk. */
export const LIVE_GRACE_MS = 1000;

/** Opens the stream and keeps it open until the returned function is called. */
export function startActivityStream(options: ActivityStreamOptions): () => void {
  const fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const delay = options.delay ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const now = options.now ?? Date.now;
  const silenceMs = options.silenceMs ?? SILENCE_MS;
  const stableMs = options.stableMs ?? STABLE_MS;
  const abort = new AbortController();
  let last = options.lastId?.();
  let wait = RECONNECT_MIN_MS;

  const run = async (): Promise<void> => {
    while (!abort.signal.aborted) {
      const attempt = new AbortController();
      const stop = () => attempt.abort();
      abort.signal.addEventListener('abort', stop);
      let lastRead = now();
      const watchdog = setInterval(() => {
        if (now() - lastRead > silenceMs) attempt.abort();
      }, Math.min(5000, Math.max(5, silenceMs / 3)));
      let openedAt: number | null = null;
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
      // `live` waits for the first chunk (the replay), so a view never shows "empty" before the rows land.
      let announced = false;
      const announce = () => {
        if (announced || attempt.signal.aborted) return;
        announced = true;
        options.onState('live');
      };
      let grace: ReturnType<typeof setTimeout> | undefined;
      // A read already pending does not see the signal on every runtime: cancel it too.
      attempt.signal.addEventListener('abort', () => void reader?.cancel().catch(() => undefined));
      try {
        const headers: Record<string, string> = { Accept: 'text/event-stream' };
        const seen = options.lastId?.() ?? last;
        if (seen) headers['Last-Event-ID'] = seen;
        const response = await fetchImpl(options.url, { headers, credentials: 'same-origin', signal: attempt.signal });
        if (response.status === 404) return options.onState('unsupported');
        if (response.status === 401 || response.status === 403) {
          return options.onState('none');
        }
        if (!response.ok || !response.body) throw new Error(`stream ${response.status}`);
        openedAt = now();
        lastRead = openedAt;
        // The hub's replay is never empty (it ends with the focus event); the grace covers a hub that sends nothing at first.
        grace = setTimeout(announce, LIVE_GRACE_MS);
        const parse = createSseParser((m) => {
          if (m.id !== undefined) last = m.id;
          options.onMessage(m);
        });
        reader = response.body.getReader();
        const decoder = new TextDecoder();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          lastRead = now();
          parse(decoder.decode(value, { stream: true }));
          announce();
        }
      } catch {
        // Network error, the watchdog or an aborted read: fall through to the retry.
      } finally {
        clearInterval(watchdog);
        clearTimeout(grace);
        abort.signal.removeEventListener('abort', stop);
      }
      if (abort.signal.aborted) return;
      // Only a stream that held for a while earns a fresh backoff: a hub that accepts and drops would be hammered at 1 s.
      if (openedAt !== null && now() - openedAt >= stableMs) wait = RECONNECT_MIN_MS;
      options.onState('reconnecting');
      await delay(wait);
      wait = Math.min(wait * 2, RECONNECT_MAX_MS);
    }
  };
  void run();
  return () => abort.abort();
}
