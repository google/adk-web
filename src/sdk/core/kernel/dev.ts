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

const state = ((globalThis as Record<symbol, unknown>)[Symbol.for('acc.sdk.dev@1')] ??= {
  strict: false,
  seen: new Set<string>(),
}) as { strict: boolean; seen: Set<string> };

/** Whether SDK developer diagnostics and DOM invariant audits are active (DEV, test, or explicit strict mode; zero-cost false in prod). */
export function isSdkDev(): boolean {
  if (state.strict) return true;
  const env = (import.meta as ImportMeta & { env?: { DEV?: boolean; MODE?: string } }).env;
  return Boolean(env?.DEV || env?.MODE === 'test');
}

/** Strict mode turns every SDK warning into a thrown error. Tests that build on the SDK turn it on. */
export function setSdkStrict(strict: boolean): void {
  state.strict = strict;
}

/** Warns once per message (developer-facing, never shown to users), or throws in strict mode. No-op in production builds. */
export function sdkWarn(message: string): void {
  if (!isSdkDev()) return;
  const text = `[acc-sdk] ${message}`;
  if (state.strict) throw new Error(text);
  if (state.seen.has(text)) return;
  state.seen.add(text);
  console.warn(text);
}
