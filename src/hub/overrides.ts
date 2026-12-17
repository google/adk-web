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

// A HubClient that answers some methods differently and delegates the rest to another client. Code that needs to
// swap a few methods (for example the runtime passthrough in tests that stub `fetch`) uses this instead of listing
// every HubClient method, so a new method on HubClient never breaks it.
import type { HubClient } from './HubClient.ts';

export function withHubOverrides(base: HubClient, overrides: Partial<HubClient>): HubClient {
  const own = (key: PropertyKey) => Object.prototype.hasOwnProperty.call(overrides, key);
  return new Proxy(base, {
    get(target, key, receiver) {
      if (own(key)) return overrides[key as keyof HubClient];
      const value = Reflect.get(target, key, receiver);
      // Bound to the wrapper, so a base method that calls `this.runtime(...)` reaches an overridden `runtime`.
      return typeof value === 'function' ? value.bind(receiver) : value;
    },
    // An overridden method reads as the wrapper's own, so `vi.spyOn(client, method)` wraps the override, not the base's.
    getOwnPropertyDescriptor(target, key) {
      if (own(key)) return { value: overrides[key as keyof HubClient], writable: true, enumerable: true, configurable: true };
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
    has(target, key) {
      return own(key) || Reflect.has(target, key);
    },
  });
}
