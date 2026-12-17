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

import type { CSSProperties } from 'react';

type AnyProps = Record<string, unknown>;
type Handler = (event: unknown) => void;

const isHandler = (name: string, value: unknown): value is Handler =>
  typeof value === 'function' && /^on[A-Z]/.test(name);

/** Whether a DOM or React synthetic event had its default prevented. */
function isPrevented(event: unknown): boolean {
  if (!event || typeof event !== 'object') return false;
  const e = event as { defaultPrevented?: boolean; isDefaultPrevented?: () => boolean };
  if (typeof e.isDefaultPrevented === 'function') return e.isDefaultPrevented();
  return e.defaultPrevented === true;
}

// Id lists that join instead of replacing: an author's `aria-describedby` on a tooltip trigger keeps the tip's id too.
// `aria-labelledby` is not joined: an author's label replaces the part's name, as with any other user prop.
const ID_LISTS = new Set(['aria-describedby']);

/**
 * Merges a part's props with the props its user passed. The user's event handler runs first; when it calls
 * `preventDefault()`, the part's handler skips the event. `className` joins, `style` merges with the user's
 * values on top, `aria-describedby` joins both id lists, and any other user prop wins (an author's `id` replaces the generated one; `usePrimitive` records it,
 * so references built with `partId` follow it). Refs are not merged here: `usePrimitive` composes them.
 */
export function mergeProps<T extends AnyProps, U extends AnyProps>(ours: T, user: U | undefined): T & U {
  if (!user) return ours as T & U;
  const merged: AnyProps = { ...ours };
  for (const [name, value] of Object.entries(user)) {
    const mine = merged[name];
    if (isHandler(name, value) && isHandler(name, mine)) {
      merged[name] = (event: unknown) => {
        value(event);
        // The documented contract: a user handler that calls preventDefault() makes the part's handler skip.
        if (isPrevented(event)) return;
        mine(event);
      };
    } else if (name === 'className' && typeof mine === 'string' && typeof value === 'string') {
      merged[name] = `${mine} ${value}`;
    } else if (ID_LISTS.has(name) && typeof mine === 'string' && typeof value === 'string') {
      // Both descriptions stay: the author's ids first, then the part's, each once.
      merged[name] = [...new Set(`${value} ${mine}`.split(/\s+/).filter(Boolean))].join(' ');
    } else if (name === 'style' && mine && value) {
      merged[name] = { ...(mine as CSSProperties), ...(value as CSSProperties) };
    } else if (value !== undefined) {
      merged[name] = value;
    }
  }
  return merged as T & U;
}
