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

// Source scanning for the archetype guard tests (boundaries.test.ts): string literals and identifiers without
// comments (the TypeScript parser, not a regex), and the runtime import graph (type-only imports excluded, since
// they're erased). Not a test file itself.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { ADK_ROOTS } from '../../../test/sourceIndex.ts';
export { ADK_ROOTS };

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** `src/archetypes/`. */
export const ARCH = path.resolve(HERE, '..');
/** `src/` (previously `adk/`; core product code now lives under `src/app/`, `src/features/`, `src/platform/`). */
export const ADK = path.resolve(ARCH, '..');
/** `src/`. */
export const SRC = ADK;

export const isTest = (file: string) => /[\\/]__tests__[\\/]/.test(file) || /\.(test|spec)\.tsx?$/.test(file);
export const isFixture = (file: string) => /[\\/]fixtures[\\/]/.test(file);
/** A path relative to `adk/`, `/`-separated. */
export const adkRel = (file: string) => path.relative(ADK, file).split(path.sep).join('/');

/** Every `.ts`/`.tsx` file under `dir`. */
export function sources(dir: string | readonly string[]): string[] {
  if (Array.isArray(dir)) return dir.flatMap((d) => sources(d));
  const single = dir as string;
  if (fs.statSync(single).isFile()) return /\.tsx?$/.test(single) && !/\.d\.ts$/.test(single) ? [single] : [];
  return fs.readdirSync(single, { withFileTypes: true }).flatMap((e) => {
    if (e.name === 'node_modules') return [];
    const p = path.join(single, e.name);
    return e.isDirectory() ? sources(p) : /\.tsx?$/.test(e.name) && !/\.d\.ts$/.test(e.name) ? [p] : [];
  });
}

const parsed = new Map<string, ts.SourceFile>();
export function parse(file: string): ts.SourceFile {
  let sf = parsed.get(file);
  if (!sf) {
    sf = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    parsed.set(file, sf);
  }
  return sf;
}

const isModuleSpecifier = (node: ts.Node) =>
  (ts.isImportDeclaration(node.parent) || ts.isExportDeclaration(node.parent)) && node.parent.moduleSpecifier === node;

/**
 * The file's string literals (quoted and backtick strings without substitutions), not import paths, each with the
 * outermost variable it's declared in (`INITIAL_EXTENSIONS`), so a scan can skip fixture data by name.
 */
export function stringLiterals(file: string): { text: string; owner: string | null }[] {
  const out: { text: string; owner: string | null }[] = [];
  const visit = (node: ts.Node, owner: string | null) => {
    let own = owner;
    if (!own && ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) own = node.name.text;
    if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && !isModuleSpecifier(node)) out.push({ text: node.text, owner: own });
    ts.forEachChild(node, (child) => visit(child, own));
  };
  visit(parse(file), null);
  return out;
}

/** The file's identifiers (names it declares or uses). */
export function identifiers(file: string): string[] {
  const out: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isIdentifier(node)) out.push(node.text);
    ts.forEachChild(node, visit);
  };
  visit(parse(file));
  return out;
}

function resolveImport(from: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const base = path.resolve(path.dirname(from), spec);
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

/** The files `file` imports at load time: static imports and re-exports, not type-only ones (erased) nor `import()`. */
export function runtimeImports(file: string): string[] {
  const out: string[] = [];
  parse(file).forEachChild((node) => {
    if (!(ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) || !node.moduleSpecifier) return;
    if (!ts.isStringLiteral(node.moduleSpecifier)) return;
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      if (clause?.isTypeOnly) return;
      const named = clause?.namedBindings;
      if (clause && !clause.name && named && ts.isNamedImports(named) && named.elements.length && named.elements.every((e) => e.isTypeOnly)) return;
    } else if (node.isTypeOnly) return;
    const target = resolveImport(file, node.moduleSpecifier.text);
    if (target) out.push(target);
  });
  return out;
}

/** Every file `entry` loads, itself included. */
export function runtimeClosure(entry: string): Set<string> {
  const seen = new Set<string>();
  const stack = [entry];
  while (stack.length) {
    const file = stack.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    stack.push(...runtimeImports(file));
  }
  return seen;
}

/** The import cycles (strongly connected components of more than one file) among `files`' runtime imports. */
export function importCycles(files: readonly string[]): string[][] {
  const graph = new Map(files.map((f) => [f, runtimeImports(f)]));
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const cycles: string[][] = [];
  let next = 0;
  const connect = (v: string) => {
    index.set(v, next);
    low.set(v, next);
    next++;
    stack.push(v);
    onStack.add(v);
    for (const w of graph.get(v) ?? runtimeImports(v)) {
      if (!index.has(w)) {
        if (!graph.has(w)) graph.set(w, runtimeImports(w));
        connect(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (onStack.has(w)) low.set(v, Math.min(low.get(v)!, index.get(w)!));
    }
    if (low.get(v) === index.get(v)) {
      const component: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        component.push(w);
      } while (w !== v);
      if (component.length > 1) cycles.push(component);
    }
  };
  for (const f of files) if (!index.has(f)) connect(f);
  return cycles;
}
