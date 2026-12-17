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

// Tells the UI when the team instance refused a read because the person's sign-in has lapsed
// (401 `not_signed_in`), so it can say so and renew the sign-in (`adk/cloud/quietSignIn.ts`).

const listeners = new Set<() => void>();

/** Calls `listener` on each refused read; returns the function that stops it. */
export const onNotSignedIn = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const reportNotSignedIn = (): void => {
  listeners.forEach((listener) => listener());
};
