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

import { useState } from 'react';
import {
  isSourceSettled,
  resolveAsyncView,
  type AsyncSource,
  type AsyncView,
} from './asyncView.ts';

/**
 * Latches `settledOnce` per `resetKey` (for example `app` or team scope) and
 * resolves the current `AsyncView`. Changing `resetKey` resets the latch so the
 * next scope cannot flash an empty state before its read settles.
 */
export function useAsyncView<T, E = Error>(
  source: AsyncSource<T, E>,
  resetKey?: string | number | null,
): AsyncView<T, E> {
  const key = resetKey ?? '';
  const settledNow = isSourceSettled(source);

  const [latch, setLatch] = useState<{ key: string | number; settled: boolean }>(() => ({
    key,
    settled: settledNow,
  }));

  let settledOnce = latch.key === key ? latch.settled : false;
  if (settledNow && !settledOnce) {
    settledOnce = true;
  }

  if (latch.key !== key || latch.settled !== settledOnce) {
    setLatch({ key, settled: settledOnce });
  }

  return resolveAsyncView(source, settledOnce);
}
