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

// The single lazy `HubClient` loader used for both demo fixtures and sample-fleet scenarios. Dynamic imports keep
// offline bundles out of `vite build --mode hub`. Before the dynamic import resolves, synchronous properties and
// methods (`transport`, `runtime`, `openLive`, `canSaveEvalExperiment`) stay synchronous instead of returning Promises,
// while async and streaming methods wait for the client and preserve the caller's `this` receiver for `withHubOverrides`.
import type { HubClient, HubTransport } from './HubClient.ts';
import { targetOf, type RuntimeClient, type RuntimeTarget } from './runtime.ts';

type Method = (this: unknown, ...args: unknown[]) => unknown;

/** Methods that return an `AsyncIterable` rather than a Promise. */
const STREAMS = new Set<PropertyKey>(['runSse', 'streamJobEvents']);

export interface LazyHubClientOptions {
  /** Dynamic import loader producing the concrete `HubClient`. */
  load: () => Promise<HubClient>;
  /** Transport reported before `load` settles. */
  transport: HubTransport;
  /** Optional underlying live client in hybrid mode (`?hybrid=1`) for pre-load synchronous checks. */
  base?: HubClient;
}

export function lazyHubClient({ load, transport, base }: LazyHubClientOptions): HubClient {
  let client: HubClient | undefined;
  const loading = load().then((loaded) => (client = loaded));
  const method = (c: HubClient, key: PropertyKey) => Reflect.get(c, key) as Method;
  async function* stream(self: unknown, key: PropertyKey, args: unknown[]): AsyncIterable<unknown> {
    const c = await loading;
    yield* method(c, key).apply(self, args) as AsyncIterable<unknown>;
  }
  const runtime = (target: RuntimeTarget): RuntimeClient => ({
    ...targetOf(target),
    request: async (path, init) => (await loading).runtime(target).request(path, init),
    sse: (path, body, signal) =>
      (async function* () {
        yield* (await loading).runtime(target).sse(path, body, signal);
      })(),
  });
  const preLoadCanSave = (agent: string): boolean => Boolean(base?.canSaveEvalExperiment?.(agent));
  const preLoadOpenLive: HubClient['openLive'] = base?.openLive ? (target, query) => base.openLive!(target, query) : undefined;

  return new Proxy({} as HubClient, {
    get(_, key, receiver) {
      if (client) return Reflect.get(client, key, receiver);
      if (key === 'transport') return transport;
      if (key === 'runtime') return runtime;
      if (key === 'openLive') return preLoadOpenLive;
      if (key === 'canSaveEvalExperiment') return preLoadCanSave;
      if (typeof key !== 'string' || key === 'then') return undefined;
      if (STREAMS.has(key)) {
        return function (this: unknown, ...args: unknown[]) {
          return stream(this, key, args);
        };
      }
      return async function (this: unknown, ...args: unknown[]) {
        return method(await loading, key).apply(this, args);
      };
    },
    set(_, key, value) {
      if (!client) return false;
      return Reflect.set(client, key, value);
    },
  });
}
