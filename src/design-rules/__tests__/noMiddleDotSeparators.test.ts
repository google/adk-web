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

// Guards against middle-dot (`·` / `\u00b7`) separators in rendered UI text across product source files.
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { SRC, sourceFiles } from '../../../test/sourceIndex.ts';

const SKIP_SEGMENT = /\/(?:__tests__|_internal|gallery|design-rules|testing)\//;
const MIDDLE_DOT = /\u00b7/;

/**
 * Legacy input parsers that inspect external/server strings rather than formatting new UI text.
 * Every entry here must continue to have a real match or be removed.
 */
const LEGACY_PARSER_ALLOWLIST: ReadonlyMap<string, string> = new Map([
  ['src/features/inspector/inspectorModel.ts', 'Parses legacy tool.type values joined with middle dot'],
  ['src/platform/extensions/AgentPanelBlocks.tsx', 'Splits legacy panel chart summary strings'],
]);

interface LiteralHit {
  line: number;
  snippet: string;
}

function findMiddleDotLiterals(code: string, filePath: string): LiteralHit[] {
  const kind = filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(filePath, code, ts.ScriptTarget.Latest, true, kind);
  const hits: LiteralHit[] = [];

  const check = (text: string, pos: number) => {
    if (!MIDDLE_DOT.test(text)) return;
    const { line } = sf.getLineAndCharacterOfPosition(pos);
    hits.push({ line: line + 1, snippet: text.trim().slice(0, 80) });
  };

  const visit = (node: ts.Node) => {
    if (
      ts.isStringLiteralLike(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      check(node.text, node.getStart(sf));
    } else if (ts.isJsxText(node)) {
      check(node.text, node.getStart(sf));
    }
    ts.forEachChild(node, visit);
  };

  visit(sf);
  return hits;
}

describe('no middle-dot text separators in product UI', () => {
  const files = sourceFiles(SRC).filter(
    (f) => !SKIP_SEGMENT.test(`/${f.path}`) && !f.path.includes('.demo.'),
  );
  const hitsByFile = new Map<string, LiteralHit[]>();
  for (const f of files) {
    const hits = findMiddleDotLiterals(f.text, f.path);
    if (hits.length > 0) hitsByFile.set(f.path, hits);
  }

  it('has no unallowlisted middle-dot literals in product UI strings', () => {
    const violations: string[] = [];
    for (const [file, hits] of hitsByFile) {
      if (LEGACY_PARSER_ALLOWLIST.has(file)) continue;
      for (const h of hits) violations.push(`${file}:${h.line}: ${JSON.stringify(h.snippet)}`);
    }
    expect(violations, violations.join('\n')).toEqual([]);
  });

  it('keeps the legacy parser allowlist minimal with no stale entries', () => {
    const stale = [...LEGACY_PARSER_ALLOWLIST.keys()].filter((file) => !hitsByFile.has(file));
    expect(stale, stale.join('\n')).toEqual([]);
  });
});
