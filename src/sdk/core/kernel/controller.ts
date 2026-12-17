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

type Methods = Record<string, (...args: never[]) => unknown>;

/** Each method forwards to the attached instance, and returns `undefined` while none is attached. */
export type Controller<M extends Methods> = {
  [K in keyof M]: (...args: Parameters<M[K]>) => ReturnType<M[K]> | undefined;
} & {
  /** Whether an instance is attached now. */
  readonly attached: boolean;
  /** Attaches an instance's methods. Returns the detach, which a primitive runs on destroy. */
  attach(target: M): () => void;
};

/**
 * A handle that lets code outside a component call its methods (open a menu from a shortcut, reset a reorder).
 * Create it once, pass it to the component's `controller` option, and the component attaches its api.
 */
export function createController<M extends Methods>(): Controller<M> {
  let target: M | null = null;
  const forwarders = new Map<string, (...args: unknown[]) => unknown>();
  const handle = {
    get attached() {
      return target !== null;
    },
    attach(next: M) {
      target = next;
      return () => {
        if (target === next) target = null;
      };
    },
  };
  return new Proxy(handle, {
    get(base, prop, receiver) {
      if (prop in base || typeof prop !== 'string') return Reflect.get(base, prop, receiver);
      let forward = forwarders.get(prop);
      if (!forward) {
        forward = (...args: unknown[]) => {
          const method = target?.[prop] as ((...a: unknown[]) => unknown) | undefined;
          return typeof method === 'function' ? method(...args) : undefined;
        };
        forwarders.set(prop, forward);
      }
      return forward;
    },
  }) as unknown as Controller<M>;
}
