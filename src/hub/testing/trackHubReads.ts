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

// Lets a test wait for the hub itself instead of polling the page against a clock.
import { act } from '@testing-library/react';
import type { HubClient } from '../HubClient.ts';

export interface TrackedHub {
  /** The client to install: every call goes to the wrapped one. */
  client: HubClient;
  /**
   * Settles once the page has nothing left to ask: every read the hub was asked is answered, and React has rendered
   * what they brought, which may ask for more (rows first, then the reads those rows need). Runs inside `act`. A read
   * that never answers (a test holding one open) is waited on for ever, so settle before holding one.
   */
  settled: () => Promise<void>;
}

/** Wraps `client` so a test can `await hub.settled()` and then assert once, with no time budget in between. */
export function trackHubReads(client: HubClient): TrackedHub {
  const inFlight = new Set<Promise<unknown>>();
  let asked = 0;
  const tracked = new Proxy(client, {
    get(target, key, receiver) {
      const value: unknown = Reflect.get(target, key, receiver);
      if (typeof value !== 'function') return value;
      return (...args: unknown[]): unknown => {
        const answer: unknown = Reflect.apply(value, receiver, args);
        if (answer instanceof Promise) {
          asked += 1;
          const done = answer.then(
            () => undefined,
            () => undefined,
          );
          inFlight.add(done);
          void done.then(() => inFlight.delete(done));
        }
        return answer;
      };
    },
  });
  /** No read in flight, and none started during two turns of the event loop (React Query notifies in a timer after async queryFn wrappers unwind). */
  const idle = async (): Promise<void> => {
    for (let seen = -1; seen !== asked || inFlight.size > 0; ) {
      seen = asked;
      await Promise.all([...inFlight]);
      await new Promise((resolve) => setTimeout(resolve, 0));
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };
  const settled = async (): Promise<void> => {
    // Leaving `act` renders what the answers brought; that render's effects may ask the hub again.
    for (let seen = -1; seen !== asked || inFlight.size > 0; ) {
      seen = asked;
      await act(idle);
    }
  };
  return { client: tracked, settled };
}
