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

// A word-level diff, ported from the design prototype (agent-command-center-proto `eval/runs/wordDiff.ts`): what
// Compare's "What changed" marks between two candidates' settings (`extra_instructions` above all). Whitespace stays
// attached to the word before it, so joining the parts gives back the text.

export type DiffPart = { text: string; kind: 'same' | 'added' | 'removed' };

const tokenize = (s: string) => s.match(/\S+\s*/g) ?? [];
const norm = (w: string) => w.trim().toLowerCase();

/** The changes from `before` to `after`, in reading order: removed words, then the added ones in their place. */
export function wordDiff(before: string, after: string): DiffPart[] {
  const a = tokenize(before);
  const b = tokenize(after);
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--)
    for (let j = n - 1; j >= 0; j--) dp[i][j] = norm(a[i]) === norm(b[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const parts: DiffPart[] = [];
  const push = (text: string, kind: DiffPart['kind']) => {
    const last = parts[parts.length - 1];
    if (last && last.kind === kind) last.text += text;
    else parts.push({ text, kind });
  };
  let i = 0;
  let j = 0;
  while (i < m || j < n) {
    if (i < m && j < n && norm(a[i]) === norm(b[j])) {
      push(b[j], 'same');
      i++;
      j++;
    } else if (i < m && (j >= n || dp[i + 1][j] >= dp[i][j + 1])) {
      push(a[i++], 'removed');
    } else {
      push(b[j++], 'added');
    }
  }
  return parts;
}
