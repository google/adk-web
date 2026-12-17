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

/**
 * Dev-server bridge to a local `agents-cli hub serve` instance (`http://127.0.0.1:8090`).
 *
 * When the local hub is running, `liveHubDevPlugin` injects `<meta name="agents-cli-hub" content="/api/v1">` into Vite's
 * `index.html` so `resolveHubConfig()` selects `HttpHubClient` with full Vite HMR. When the hub is offline, `index.html`
 * stays untouched and the UI falls back to `OfflineHubClient`.
 *
 * A local hub takes no token: open the dev URL as is.
 *
 * `liveHubProxy` forwards `/api/v1` (HTTP + WebSockets for Live bidi chat) and `/brand`
 * to the local hub, rewriting loopback `localhost:<vitePort>` origins to the hub's own origin (`hubUrl`'s, for example
 * `http://127.0.0.1:8090`). `changeOrigin` sends that same host as `Host`, and the hub requires `Origin` to equal
 * `http://<Host>`. Cross-site origins stay untouched so the hub's DNS-rebinding / cross-site guard still blocks them.
 */
import type { IncomingMessage } from 'node:http';
import type { Plugin, ProxyOptions } from 'vite';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

let cachedHubUrl = '';
let cachedUp = false;
let cachedAt = 0;

/** Whether a local hub answers at `hubUrl`. */
export async function isLocalHubUp(hubUrl: string): Promise<boolean> {
  const now = Date.now();
  if (cachedHubUrl === hubUrl && now - cachedAt < 4000) return cachedUp;
  cachedHubUrl = hubUrl;
  cachedAt = now;
  try {
    const res = await fetch(`${hubUrl.replace(/\/$/, '')}/`, { signal: AbortSignal.timeout(400) });
    cachedUp = res.ok && (await res.text()).includes('name="agents-cli-hub"');
  } catch {
    cachedUp = false;
  }
  return cachedUp;
}

export const isLoopbackPeer = (req: IncomingMessage): boolean => LOOPBACK.has(req.socket?.remoteAddress ?? '');

/** A loopback peer whose `Origin`, when sent, is the dev server's own page (`http://<Host>`), never another site. */
export function isLoopbackLocalOrigin(req: IncomingMessage): boolean {
  if (!isLoopbackPeer(req)) return false;
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const host = new URL(`http://${req.headers.host ?? ''}`);
    return LOCAL_HOSTS.has(host.hostname) && origin.toLowerCase() === `http://${req.headers.host}`.toLowerCase();
  } catch {
    return false;
  }
}

/**
 * Forwards to a hub that takes no token, so only this machine may use it: a non-loopback peer gets 404 (HTTP) or a
 * closed socket (WebSocket), in case the dev server is bound to more than localhost.
 */
export function liveHubProxy(hubUrl: string): Record<string, ProxyOptions> {
  const hubOrigin = new URL(hubUrl).origin;
  const rewriteHeaders = (
    proxyReq: { setHeader: (name: string, value: string) => void },
    req: IncomingMessage,
  ) => {
    if (!isLoopbackLocalOrigin(req)) return;
    if (req.headers.origin) proxyReq.setHeader('Origin', hubOrigin);
  };

  const entry: ProxyOptions = {
    target: hubUrl,
    changeOrigin: true,
    ws: true,
    bypass: (req) => (isLoopbackPeer(req) ? undefined : false),
    configure(proxy) {
      proxy.on('proxyReq', (proxyReq, req) => rewriteHeaders(proxyReq, req));
      proxy.on('proxyReqWs', (proxyReq, req) => {
        if (!isLoopbackPeer(req)) {
          req.socket.destroy();
          return;
        }
        rewriteHeaders(proxyReq, req);
      });
    },
  };

  return {
    '/api/v1': entry,
    '/brand': entry,
  };
}

export function liveHubDevPlugin(hubUrl: string, options: { autoActivateHttp?: boolean } = {}): Plugin {
  const { autoActivateHttp = true } = options;
  return {
    name: 'acc-live-hub-dev',
    apply: 'serve',
    configureServer(server) {
      server.httpServer?.once('listening', () => {
        void isLocalHubUp(hubUrl).then((up) => {
          if (up && autoActivateHttp) server.config.logger.info(`  Local hub at ${hubUrl}: the dev URL talks to it.`);
        });
      });
    },
    async transformIndexHtml(html) {
      if (!autoActivateHttp || !(await isLocalHubUp(hubUrl))) return html;
      if (html.includes('name="agents-cli-hub"')) return html;
      return html.replace('</head>', '  <meta name="agents-cli-hub" content="/api/v1">\n</head>');
    },
  };
}
