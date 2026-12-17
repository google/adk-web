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

// Shared by the module lens tests: fixtures as analyzed models.
import { analyze } from '../atif/analyze.ts';
import type { AtifModel } from '../../../platform/traces/atifModel.ts';
import { loadFixtureText } from '../fixtures/index.ts';

export type RawRun = { steps: Record<string, unknown>[] } & Record<string, unknown>;

export async function rawOf(file: string): Promise<RawRun> {
  return JSON.parse((await loadFixtureText(file)) ?? 'null');
}

export function modelOf(raw: unknown): AtifModel {
  const res = analyze(raw);
  if (res.ok === false) throw new Error(res.error);
  return res.model;
}

export const loadModel = async (file: string): Promise<AtifModel> => modelOf(await rawOf(file));
