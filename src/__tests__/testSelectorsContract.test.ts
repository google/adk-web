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

import fs from 'node:fs';
import path from 'node:path';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';

interface SelectorContract {
  schema: string;
  ids: readonly string[];
  attributes: readonly string[];
}

const SRC_ROOT = path.resolve(__dirname, '..');
const CONTRACT_PATH = path.resolve(__dirname, '../../schemas/testing/test-selectors.json');

function walkSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '_internal' || entry.name === '__tests__' || entry.name === 'node_modules') {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkSourceFiles(full));
    } else if (entry.isFile() && /\.(?:tsx?|jsx?)$/.test(entry.name) && !/\.test\./.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function collectPublicSelectors(contractIds: readonly string[]): { ids: Set<string>; contentJoined: string } {
  const files = walkSourceFiles(SRC_ROOT);
  const texts: { file: string; text: string }[] = [];
  const exportedConsts = new Map<string, string>();
  const exportConstRe = /\bexport\s+const\s+([A-Za-z0-9_$]+)\s*=\s*(['"])([^'"\\]*(?:\\.[^'"\\]*)*)\2/g;

  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    texts.push({ file, text });
    if (text.includes('export const ')) {
      for (const m of text.matchAll(exportConstRe)) {
        exportedConsts.set(m[1], m[3]);
      }
    }
  }

  const contentJoined = texts.map((entry) => entry.text).join('\n');
  const ids = new Set<string>();
  const stringLitRe = /(['"`])((?:adk|acc)-[A-Za-z0-9_-]+)\1/g;
  for (const m of contentJoined.matchAll(stringLitRe)) {
    ids.add(m[2]);
  }

  const missingAfterLiteral = contractIds.filter((id) => !ids.has(id));
  if (missingAfterLiteral.length === 0) {
    return { ids, contentJoined };
  }
  const suffixes = [...new Set(missingAfterLiteral.map((id) => id.slice(id.indexOf('-') + 1)))];

  for (const { file, text } of texts) {
    if (!text.includes('${')) continue;
    const mightDefineMissing = suffixes.some((suffix) => {
      const tail = suffix.includes('-') ? suffix.slice(suffix.lastIndexOf('-')) : suffix;
      return text.includes(tail);
    });
    if (!mightDefineMissing) continue;
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const localConsts = new Map<string, string>(exportedConsts);

    const resolveStr = (expr: ts.Expression): string | null => {
      if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
        return expr.text;
      }
      if (ts.isIdentifier(expr)) {
        return localConsts.get(expr.text) ?? null;
      }
      if (ts.isTemplateExpression(expr)) {
        let acc = expr.head.text;
        for (const span of expr.templateSpans) {
          const val = resolveStr(span.expression);
          if (val === null) return null;
          acc += val + span.literal.text;
        }
        return acc;
      }
      return null;
    };

    ts.forEachChild(sf, (stmt) => {
      if (!ts.isVariableStatement(stmt)) return;
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.initializer) {
          const val = resolveStr(decl.initializer);
          if (val !== null) localConsts.set(decl.name.text, val);
        }
      }
    });

    const visit = (node: ts.Node): void => {
      if (ts.isTemplateExpression(node)) {
        const resolved = resolveStr(node);
        if (resolved !== null) ids.add(resolved);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }

  return { ids, contentJoined };
}

describe('ui/schemas/testing/test-selectors.json contract', () => {
  const contract = JSON.parse(fs.readFileSync(CONTRACT_PATH, 'utf8')) as SelectorContract;

  it('contains no internal identifiers', () => {
    const raw = JSON.stringify(contract).toLowerCase();
    expect(raw).not.toContain('_internal');
    expect(raw).not.toContain('harness');
  });

  it('matches active public IDs and attributes in ui/src/', () => {
    const { ids, contentJoined } = collectPublicSelectors(contract.ids);
    const missingIds = contract.ids.filter((id) => !ids.has(id));
    expect(missingIds).toEqual([]);

    const missingAttrs = contract.attributes.filter((attr) => !contentJoined.includes(attr));
    expect(missingAttrs).toEqual([]);
  }, 15_000);
});
