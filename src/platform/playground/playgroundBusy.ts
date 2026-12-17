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

// Whether this tab's Playground has a draft or a turn in progress; the follow rule holds a switch while it does.
let busy = false;
// Last Playground environment active per agent (local or deployed env id) so Operate -> Traces stays in step.
const lastEnvByApp = new Map<string, string>();

export const setPlaygroundBusy = (next: boolean): void => {
  busy = next;
};
export const isPlaygroundBusy = (): boolean => busy;

export const setLastPlaygroundEnv = (app: string, env: string): void => {
  if (!app || !env) return;
  lastEnvByApp.set(app, env);
};
export const getLastPlaygroundEnv = (app: string): string | undefined => lastEnvByApp.get(app);
export const resetLastPlaygroundEnvForTests = (): void => {
  lastEnvByApp.clear();
};
