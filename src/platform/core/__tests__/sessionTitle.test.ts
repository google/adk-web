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
import { formatSessionPromptTitle, sessionDisplayNameSource } from '../sessionTitle.ts';
import { SESSION_METADATA_KEY } from '../runtimeScope.ts';

describe('formatSessionPromptTitle', () => {
  it('returns empty string for blank or missing prompts', () => {
    expect(formatSessionPromptTitle(undefined)).toBe('');
    expect(formatSessionPromptTitle(null)).toBe('');
    expect(formatSessionPromptTitle('   \n\n  \t ')).toBe('');
  });

  it('takes the first non-empty line and collapses internal whitespace', () => {
    expect(formatSessionPromptTitle('\n\n  Fix   the   eval   config  \nSecond line details')).toBe('Fix the eval config');
  });

  it('strips leading markdown headings, lists, blockquotes, and code fences', () => {
    expect(formatSessionPromptTitle('## Bug report: missing metrics')).toBe('Bug report: missing metrics');
    expect(formatSessionPromptTitle('- Check why Staging returns 500')).toBe('Check why Staging returns 500');
    expect(formatSessionPromptTitle('1. Inspect the failed run')).toBe('Inspect the failed run');
    expect(formatSessionPromptTitle('> Forwarded customer question')).toBe('Forwarded customer question');
    expect(formatSessionPromptTitle('```json\n{"category": "bug", "severity": "p2"}\n```')).toBe(
      '{"category": "bug", "severity": "p2"}',
    );
  });
});

describe('sessionDisplayNameSource', () => {
  it('reads explicit auto/user source and defaults named sessions to user', () => {
    expect(sessionDisplayNameSource(null)).toBeUndefined();
    expect(sessionDisplayNameSource({ state: {} })).toBeUndefined();
    expect(sessionDisplayNameSource({ state: { [SESSION_METADATA_KEY]: { displayName: 'Q3 triage' } } })).toBe('user');
    expect(
      sessionDisplayNameSource({
        state: { [SESSION_METADATA_KEY]: { displayName: 'Eval config fix', displayNameSource: 'auto' } },
      }),
    ).toBe('auto');
  });
});
