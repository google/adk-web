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

import { describe, expect, it } from 'vitest';
import { agent, atif, call, model } from './atifBuilders.ts';

const resultOf = (content: string) => model(atif([agent('go', call('Bash', { command: 'ls' }, content))])).steps[0].calls[0].result;

describe('a tool result written as a Python repr', () => {
  it("unwraps a single-key {'content': str} and reads its escapes as real characters", () => {
    expect(resultOf("{'content': 'line one\\nline two\\tend'}")).toBe('line one\nline two\tend');
  });
  it("unwraps {'output': str} and a double-quoted repr that holds an apostrophe", () => {
    expect(resultOf("{'output': 'a\\nb'}")).toBe('a\nb');
    expect(resultOf('{\'content\': "it\'s fine\\nok"}')).toBe("it's fine\nok");
  });
  it('keeps escaped quotes and backslashes', () => {
    expect(resultOf("{'content': 'it\\'s a\\\\b'}")).toBe("it's a\\b");
  });
  it('unwraps a repr the producer cut short', () => {
    expect(resultOf("{'output': 'integer | \\'a\\' | True\\nnext")).toBe("integer | 'a' | True\nnext");
  });
  it('reads \\xNN and \\uNNNN escapes as the characters they name', () => {
    expect(resultOf("{'content': 'caf\\xe9 \\u2713 ok'}")).toBe('café ✓ ok');
  });
  it('leaves other objects and plain text as they are', () => {
    expect(resultOf("{'content': 'x', 'extra': 1}")).toBe("{'content': 'x', 'extra': 1}");
    expect(resultOf('plain\\ntext')).toBe('plain\\ntext');
  });
});
