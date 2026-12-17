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

// ATIF builders for the analyzer tests, as in Substrate's atif.test.mjs.
import { analyze } from '../analyze.ts';
import type { AtifModel } from '../../../../platform/traces/atifModel.ts';

type Fields = Record<string, unknown>;

export const user = (message: string, extra: Fields = {}): Fields => ({
  source: 'user',
  message,
  timestamp: '2026-10-21T09:00:00Z',
  ...extra,
});

export const agent = (message: string, extra: Fields = {}): Fields => ({
  source: 'agent',
  message,
  model_name: 'claude-sonnet-4-5',
  ...extra,
});

export const call = (
  name: string,
  args: Fields,
  content: string,
  resultExtra?: Fields,
): Fields => {
  const id = `c-${name}-${JSON.stringify(args).length}-${content.length}`;
  return {
    tool_calls: [{ tool_call_id: id, function_name: name, arguments: args }],
    observation: {
      results: [{ source_call_id: id, content, ...(resultExtra ? { extra: resultExtra } : {}) }],
    },
  };
};

export const atif = (steps: unknown[], extra: Fields = {}): { steps: unknown[] } & Fields => ({
  schema_version: 'ATIF-v1.8',
  session_id: 's-1',
  agent: { name: 'claude-code', version: '2', model_name: 'claude-sonnet-4-5' },
  steps: steps.map((s, i) => ({ step_id: i + 1, ...(s as Fields) })),
  ...extra,
});

/** analyze() that fails the test on a parse error. */
export function model(input: unknown): AtifModel {
  const r = analyze(input);
  if (r.ok === false) throw new Error(r.error);
  return r.model;
}

// A long turn of `n` steps of one kind, the first saying `say`.
const stretch = (n: number, say: string, make: (i: number) => Fields): Fields[] =>
  Array.from({ length: n }, (_, i) => agent(i === 0 ? say : '', make(i)));

export const reads = (n: number, say: string): Fields[] =>
  stretch(n, say, (i) => call('Read', { file_path: `src/r${i}.py` }, 'code'));

export const edits = (n: number, say: string): Fields[] =>
  stretch(n, say, (i) =>
    call('Edit', { file_path: `src/e${i}.py`, old_string: 'a', new_string: 'b' }, 'updated'),
  );
