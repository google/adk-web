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
 * A few extension hook reads at a time. Each read (an actions list, a row's tabs, its panels, a panel's body) starts the
 * extension's hook, which opens a connection to its fleet; a whole fleet's rows at once make the hub skip the slow ones
 * (it answers nothing and a note). The actions lists and the read-ahead (`prefetch/prefetch.ts`) share these slots.
 */
const MAX_HOOKS_AT_ONCE = 3;
let running = 0;
const waiting: (() => void)[] = [];

/** Runs `task` once one of the few slots is free. */
export async function oneOfFew<T>(task: () => Promise<T>): Promise<T> {
  if (running >= MAX_HOOKS_AT_ONCE) await new Promise<void>((resolve) => waiting.push(resolve));
  else running += 1;
  try {
    return await task();
  } finally {
    // The slot passes straight to the next waiter, so the count never dips for a newcomer to take.
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  }
}
