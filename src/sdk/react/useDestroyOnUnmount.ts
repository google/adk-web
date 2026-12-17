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

import { useEffect, useRef } from 'react';
import { sdkWarn } from '../core/kernel/dev.ts';

/**
 * Destroys a core object (an instance, a behavior) when the component unmounts. The destroy waits a microtask and
 * a remount cancels it, so StrictMode's unmount-and-remount pass keeps the object a `useState` initializer made.
 * A tree hidden by `<Activity mode="hidden">` (or Suspense hiding shown content) runs effect cleanups but keeps
 * state, so the object is destroyed while the component lives on: keep SDK hooks out of hidden Activity trees. A
 * remount after the destroy warns once in development (`sdkWarn`).
 */
export function useDestroyOnUnmount(destroy: () => void): void {
  const pending = useRef(false);
  const destroyed = useRef(false);
  const latest = useRef(destroy);
  useEffect(() => {
    latest.current = destroy;
  });
  useEffect(() => {
    pending.current = false;
    if (destroyed.current) {
      sdkWarn('an SDK hook mounted again after its core object was destroyed (a hidden <Activity> or Suspense tree?); keep SDK hooks out of hidden trees.');
    }
    return () => {
      pending.current = true;
      queueMicrotask(() => {
        if (!pending.current) return;
        destroyed.current = true;
        latest.current();
      });
    };
  }, []);
}
