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

// Tests `vite-plugins/liveHubDev.ts`: the dev proxy sends the hub the Host it connects to, so Origin must name the same one.
import type { IncomingMessage } from 'node:http';
import { describe, expect, it } from 'vitest';
import { isLoopbackPeer, liveHubProxy } from '../liveHubDev.ts';

type Listener = (proxyReq: { setHeader: (n: string, v: string) => void }, req: IncomingMessage) => void;

function proxied(hubUrl: string, origin: string | undefined, remote = '127.0.0.1', host = 'localhost:3041') {
  const entry = liveHubProxy(hubUrl)['/api/v1'];
  const listeners: Record<string, Listener> = {};
  entry.configure?.({ on: (event: string, fn: Listener) => (listeners[event] = fn) } as never, entry);
  const headers: Record<string, string> = {};
  const req = { socket: { remoteAddress: remote }, headers: origin ? { origin, host } : { host } } as unknown as IncomingMessage;
  listeners.proxyReq({ setHeader: (n, v) => (headers[n] = v) }, req);
  return headers;
}

describe('liveHubProxy', () => {
  it('rewrites a loopback dev origin to the origin of the hub URL, the same host changeOrigin sends as Host', () => {
    expect(proxied('http://127.0.0.1:8090', 'http://localhost:3041')).toEqual({ Origin: 'http://127.0.0.1:8090' });
    expect(proxied('http://localhost:9000', 'http://localhost:3041')).toEqual({ Origin: 'http://localhost:9000' });
  });

  it('leaves a cross-site origin and a request without one alone', () => {
    expect(proxied('http://127.0.0.1:8090', 'http://evil.example')).toEqual({});
    expect(proxied('http://127.0.0.1:8090', undefined)).toEqual({});
  });

  it('rewrites only an origin equal to the dev page the Host names', () => {
    expect(proxied('http://127.0.0.1:8090', 'http://localhost:5000')).toEqual({});
    expect(proxied('http://127.0.0.1:8090', 'null')).toEqual({});
    expect(proxied('http://127.0.0.1:8090', 'http://localhost:3041', '127.0.0.1', 'evil.example:3041')).toEqual({});
    expect(proxied('http://127.0.0.1:8090', 'http://localhost:3041', '192.168.1.5')).toEqual({});
  });

  it('refuses a peer that is not loopback: 404 for HTTP, a closed socket for a WebSocket', () => {
    const entry = liveHubProxy('http://127.0.0.1:8090')['/api/v1'];
    const peer = (remoteAddress: string, destroy = () => {}) => ({ socket: { remoteAddress, destroy }, headers: {} }) as unknown as IncomingMessage;
    expect(isLoopbackPeer(peer('::1'))).toBe(true);
    expect(entry.bypass?.(peer('127.0.0.1'), {} as never, entry)).toBeUndefined();
    expect(entry.bypass?.(peer('10.0.0.7'), {} as never, entry)).toBe(false);
    const listeners: Record<string, (p: never, r: IncomingMessage) => void> = {};
    entry.configure?.({ on: (e: string, fn: never) => (listeners[e] = fn) } as never, entry);
    let destroyed = false;
    listeners.proxyReqWs({ setHeader: () => {} } as never, peer('10.0.0.7', () => (destroyed = true)));
    expect(destroyed).toBe(true);
  });
});
