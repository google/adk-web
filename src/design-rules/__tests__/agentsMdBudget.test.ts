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

// The AGENTS.md budget: every agent loads these files on every turn, so they do not grow. Each ceiling is the file's
// size on origin/main after the UI SDK merge (#1752). The ceilings live here, so a raise is a guard edit that the
// exemption check (scripts/check-guard-exemptions.cjs) lists for the owner.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const UI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

/** Byte ceilings, by path from the repo root. */
const CEILINGS: Readonly<Record<string, number>> = {
  'AGENTS.md': 5414,
  'src/design-rules/AGENTS.md': 5066,
};

const INDEX = path.join(UI, 'src/design-rules/AGENTS.md');
const RULES = path.join(UI, 'src/design-rules/rules');
const MAX_INSTRUCTION_BYTES = 8 * 1024;
const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'e2e', '.venv']);

function instructionFiles(dir: string, found: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) instructionFiles(full, found);
    else if (/^(AGENTS|CLAUDE|GEMINI)\.md$/.test(entry.name)) found.push(full);
  }
  return found;
}

describe('the AGENTS.md budget', () => {
  it.each(Object.entries(CEILINGS))('%s stays within its byte ceiling', (rel, ceiling) => {
    const target = path.join(UI, rel);
    if (rel !== 'AGENTS.md' && !fs.existsSync(target)) return;
    const bytes = fs.statSync(target).size;
    expect(
      bytes,
      `${rel} has ${bytes} bytes; its ceiling is ${ceiling}. Every agent loads this file on every turn. Say the rule in its rule file (src/design-rules/rules/) or in the SDK docs page (src/sdk/docs/) instead; an index entry is a file name, and a rule file's first line says what it covers. Raising a ceiling is the owner's guard edit.`,
    ).toBeLessThanOrEqual(ceiling);
  });

  it('the design-rules index names every rule file', () => {
    if (!fs.existsSync(INDEX) || !fs.existsSync(RULES)) return;
    const named = new Set(fs.readFileSync(INDEX, 'utf8').match(/[\w.-]+\.md\b/g) ?? []);
    const files = fs.readdirSync(RULES).filter((f) => f.endsWith('.md')).sort();
    expect(files.length).toBeGreaterThan(0);
    const missing = files.filter((f) => !named.has(f));
    expect(missing, `name each rule file in src/design-rules/AGENTS.md, by file name only: ${missing.join(', ')}`).toEqual([]);
  });

  const uiInstructionFiles = instructionFiles(UI);

  it('finds every UI instruction file and keeps each within the 8 KB cap', () => {
    const rels = uiInstructionFiles.map((f) => path.relative(UI, f).split(path.sep).join('/'));
    expect(rels).toContain('AGENTS.md');
    if (fs.existsSync(INDEX)) expect(rels).toContain('src/design-rules/AGENTS.md');
    for (const file of uiInstructionFiles) {
      expect(fs.statSync(file).size, path.relative(UI, file)).toBeLessThanOrEqual(MAX_INSTRUCTION_BYTES);
    }
  });
});
