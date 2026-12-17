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

// Guards the docs router a developer's agent reads first (`src/sdk/docs/index.md`): every pattern folder has a docs
// page and the router names it, every path the router names exists, every import a docs page shows resolves, and
// `AGENTS.md` sends an agent to the router. A failure here means a doc points at nothing: fix the doc or the path.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const DOCS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.resolve(DOCS, '../..');
const UI = path.resolve(SRC, '..');
const PATTERNS = path.join(SRC, 'sdk/patterns');
const HAS_DESIGN_RULES = fs.existsSync(path.join(SRC, 'design-rules', 'rules'));

const read = (file: string) => fs.readFileSync(file, 'utf8');
const exists = (file: string) => fs.existsSync(file);
const router = read(path.join(DOCS, 'index.md'));
const pages = fs.readdirSync(DOCS).filter((f) => f.endsWith('.md'));
const patternFolders = fs
  .readdirSync(PATTERNS, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name);

/** Every `inline code` span of a Markdown text. */
const codeSpans = (text: string) => [...text.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]);

/**
 * A relative import a docs page shows resolves when it exists from the page itself, or from a file anywhere under
 * `src/` (pages write examples as if from a feature file, `../../sdk/patterns/...`): drop the leading `./` and `../`
 * steps and look under `src/`.
 */
const importResolves = (spec: string) => {
  if (exists(path.resolve(DOCS, spec))) return true;
  const rest = spec.replace(/^(\.\.?\/)+/, '');
  return exists(path.join(SRC, rest)) || exists(path.join(SRC, 'sdk', rest));
};

describe('the docs router (`src/sdk/docs/index.md`)', () => {
  it('finds the population it guards', () => {
    expect(patternFolders.length).toBeGreaterThanOrEqual(9);
    expect(pages).toContain('index.md');
    expect(importResolves('../../sdk/patterns/table/Table.tsx')).toBe(true);
    expect(importResolves('../../sdk/patterns/no-such/Thing.tsx')).toBe(false);
  });

  it('gives every pattern folder a docs page, and names that page', () => {
    const noPage = patternFolders.filter((name) => !pages.includes(`patterns-${name}.md`));
    expect(noPage, 'a pattern folder with no `docs/patterns-<name>.md`').toEqual([]);
    const unrouted = patternFolders.filter((name) => !router.includes(`patterns-${name}.md`));
    expect(unrouted, 'a pattern page the router does not name').toEqual([]);
  });

  it('names only docs pages that exist', () => {
    const missing = codeSpans(router)
      .filter((s) => /^[\w./-]+\.md$/.test(s))
      .filter((s) => HAS_DESIGN_RULES || !s.startsWith('../../design-rules/'))
      .filter((s) => !exists(path.resolve(DOCS, s)));
    expect(missing).toEqual([]);
  });

  it('names only source paths that exist', () => {
    const named = codeSpans(router)
      .map((s) => s.match(/^(src\/[\w./-]+?)(?:[:,)]|$)/)?.[1])
      .filter((s): s is string => !!s && !s.includes('<'))
      .filter((s) => HAS_DESIGN_RULES || !s.startsWith('src/design-rules/'));
    expect(named.length).toBeGreaterThan(20);
    expect(named.filter((s) => !exists(path.join(UI, s)))).toEqual([]);
  });

  it('names each owner where its file exports it', () => {
    // "`Name`: `src/...`" pairs: the name must be an export of the file, so an owner renamed or moved fails here.
    const pairs = [...router.matchAll(/`([A-Z]\w+)`(?:, `[A-Z]\w+`)*: `(src\/[\w./-]+\.tsx?)`/g)];
    expect(pairs.length).toBeGreaterThan(15);
    const unexported = pairs
      .filter(([, name, file]) => !new RegExp(`export (?:const|function|interface|type|class) ${name}\\b`).test(read(path.join(UI, file))))
      .map(([, name, file]) => `${name} in ${file}`);
    expect(unexported).toEqual([]);
  });
});

describe('the docs pages', () => {
  it('show only imports that resolve', () => {
    const broken = pages.flatMap((page) =>
      [...read(path.join(DOCS, page)).matchAll(/\bfrom '(\.{1,2}\/[^']+)'/g)].map((m) => m[1]).filter((spec) => !importResolves(spec)).map((spec) => `${page}: ${spec}`),
    );
    expect(broken).toEqual([]);
  });
});

describe('the way in', () => {
  it('AGENTS.md sends an agent to the router', () => {
    expect(read(path.join(UI, 'AGENTS.md'))).toMatch(/src\/sdk\/docs\/index\.md/);
  });
});
