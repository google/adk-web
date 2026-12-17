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

import type { Ref, RefCallback } from 'react';

type Cleanup = () => void;

/** Sets a ref of any kind. Returns the cleanup a callback ref gave back (React 19), if any. */
export function setRef<T>(ref: Ref<T> | undefined, value: T | null): Cleanup | undefined {
  if (typeof ref === 'function') {
    const cleanup = ref(value);
    return typeof cleanup === 'function' ? cleanup : undefined;
  }
  if (ref) (ref as { current: T | null }).current = value;
  return undefined;
}

/** One callback ref that sets every ref given, and runs their cleanups on detach. */
export function composeRefs<T>(...refs: (Ref<T> | undefined)[]): RefCallback<T> {
  return (value) => {
    const cleanups = refs.map((ref) => setRef(ref, value));
    return () => {
      refs.forEach((ref, index) => {
        const cleanup = cleanups[index];
        if (cleanup) cleanup();
        else setRef(ref, null);
      });
    };
  };
}

/**
 * A callback ref that attaches once per element and always detaches. React 19 runs the cleanup it returns; a forwarder
 * that clones its child (the kit Tooltip, HeaderIconButton) may instead call the ref with `null` and drop the cleanup.
 * `null` therefore tears down every binding this ref made, and an element it already holds is not bound twice, so
 * StrictMode's detach and attach through such a forwarder leaves one binding (review wave2-xfamily XG-05). Two live
 * elements may still share one ref (a part rendered twice). `attach` returns its own detach.
 */
export function managedRef<T>(attach: (el: T) => Cleanup): RefCallback<T> {
  const held = new Map<T, Cleanup>();
  return (el) => {
    if (el === null || el === undefined) {
      [...held.values()].forEach((teardown) => teardown());
      return;
    }
    const existing = held.get(el);
    if (existing) return existing;
    const detach = attach(el);
    let done = false;
    const teardown = () => {
      if (done) return;
      done = true;
      if (held.get(el) === teardown) held.delete(el);
      detach();
    };
    held.set(el, teardown);
    return teardown;
  };
}
