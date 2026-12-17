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
 * A behavior's announcements, as functions of what happened (`moved: ({ label, position, count }) => string`). The
 * defaults live in the family's copy lane file (`src/copy/sdk*.ts`), which the behavior imports directly; a
 * `messages` option overrides any of them. Core never writes a user-facing string inline.
 */
export type MessageSet = Record<string, (...args: never[]) => string>;

/** The family defaults with a caller's overrides on top. */
export function messagesOf<M extends MessageSet>(defaults: M, overrides?: Partial<M>): M {
  return overrides ? { ...defaults, ...overrides } : defaults;
}
