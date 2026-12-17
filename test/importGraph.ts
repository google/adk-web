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

// The app's import graph, resolved the way TypeScript resolves it.
// Roots are the app entry, the Vite config, the SDK facade,
// and the two files node scripts read; edges are static imports and re-exports, dynamic `import()`, and the
// files an `import.meta.glob` pattern matches. `import type` edges are kept apart, so a file reached only for its types
// shows as such. Read through the shared source index (`test/sourceIndex.ts`), resolved with one shared
// `ts.ModuleResolutionCache`; built once per test file, in about a second.
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { REPO, SRC, readSource } from './sourceIndex.ts';

/** The graph's roots: what a route, the build or a tool starts from. */
export const GRAPH_ROOTS: readonly string[] = [
  path.join(SRC, 'main.tsx'),
  path.join(REPO, 'vite.config.ts'),
  // Node scripts read these: scripts/generate-material-symbols-subset.mjs reads it as text;
  // a demo recording script imports adkSamples.ts.
  path.join(SRC, 'styles/materialSymbolsSubset.ts'),
  path.join(SRC, 'features/playground/adkSamples.ts'),
  // The ACC UI SDK facade: the public entry product code and agents import (src/sdk/README.md). Its families and
  // patterns are API, reached through it even where no screen uses a helper yet.
  path.join(SRC, 'sdk/index.ts'),
];

export interface ImportGraph {
  /** Files reached from the roots through any edge, type-only imports included. */
  all: Set<string>;
  /** Files reached through runtime edges only: code that ships or runs. */
  runtime: Set<string>;
  /** Each file's resolved imports (absolute paths), type-only included. */
  edges: Map<string, Set<string>>;
  /** Relative specifiers that resolved to nothing, as `from -> spec`. */
  unresolved: string[];
}

const GLOB = /import\.meta\.glob\s*(?:<[\s\S]*?>\s*)?\(\s*(\[[^\]]*\]|'[^']*'|"[^"]*")/g;
const ASSET = /\.(css|json|svg|png|jpe?g|gif|webp|jsonl|md|txt|lottie|ya?ml)$/;

let built: ImportGraph | undefined;

export function importGraph(): ImportGraph {
  if (built) return built;
  const parsed = ts.getParsedCommandLineOfConfigFile(path.join(REPO, 'tsconfig.json'), {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: () => {},
  });
  const options = parsed!.options;
  const host: ts.ModuleResolutionHost = {
    fileExists: ts.sys.fileExists,
    readFile: ts.sys.readFile,
    directoryExists: ts.sys.directoryExists,
    getDirectories: ts.sys.getDirectories,
    realpath: ts.sys.realpath,
  };
  const cache = ts.createModuleResolutionCache(REPO, (f) => f, options);

  const expandGlob = (from: string, pattern: string): string[] => {
    const pats = pattern.startsWith('[') ? [...pattern.matchAll(/'([^']*)'|"([^"]*)"/g)].map((m) => m[1] ?? m[2]) : [pattern.slice(1, -1)];
    const out: string[] = [];
    for (const p of pats) {
      const abs = p.startsWith('/') ? path.join(REPO, p) : path.resolve(path.dirname(from), p);
      const dir = path.dirname(abs);
      const re = new RegExp(`^${path.basename(abs).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')}$`);
      try {
        for (const f of fs.readdirSync(dir)) if (re.test(f)) out.push(path.join(dir, f));
      } catch {
        /* a missing folder matches nothing */
      }
    }
    return out;
  };

  const resolve = (spec: string, from: string): string | null => {
    const bare = spec.split('?')[0];
    if (!bare.startsWith('.') && !bare.startsWith('/') && !bare.startsWith('@/')) return null; // a package
    if (ASSET.test(bare)) {
      const abs = bare.startsWith('@/') ? path.join(REPO, bare.slice(2)) : bare.startsWith('/') ? path.join(REPO, bare) : path.resolve(path.dirname(from), bare);
      return fs.existsSync(abs) ? abs : null;
    }
    const r = ts.resolveModuleName(bare, from, options, host, cache).resolvedModule;
    if (!r || r.isExternalLibraryImport) return null;
    return path.resolve(r.resolvedFileName);
  };

  /** Specifiers a file imports only for types (`import type`, or every named specifier `type`). */
  const typeOnlySpecs = (file: string, text: string): Set<string> => {
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const typeOnly = new Set<string>();
    const runtime = new Set<string>();
    for (const st of sf.statements) {
      if (!(ts.isImportDeclaration(st) || ts.isExportDeclaration(st)) || !st.moduleSpecifier || !ts.isStringLiteral(st.moduleSpecifier)) continue;
      let isType = false;
      if (ts.isImportDeclaration(st)) {
        const c = st.importClause;
        if (c?.isTypeOnly) isType = true;
        else if (c && !c.name && c.namedBindings && ts.isNamedImports(c.namedBindings) && c.namedBindings.elements.length > 0 && c.namedBindings.elements.every((e) => e.isTypeOnly)) isType = true;
      } else if (st.isTypeOnly) isType = true;
      else if (st.exportClause && ts.isNamedExports(st.exportClause) && st.exportClause.elements.length > 0 && st.exportClause.elements.every((e) => e.isTypeOnly)) isType = true;
      (isType ? typeOnly : runtime).add(st.moduleSpecifier.text);
    }
    for (const s of runtime) typeOnly.delete(s);
    return typeOnly;
  };

  const edges = new Map<string, Set<string>>();
  const runtimeEdges = new Map<string, Set<string>>();
  const unresolved: string[] = [];
  const depsOf = (file: string) => {
    if (edges.has(file)) return;
    const all = new Set<string>();
    const runtime = new Set<string>();
    edges.set(file, all);
    runtimeEdges.set(file, runtime);
    if (!/\.(ts|tsx|js|mjs|cjs|jsx|mts)$/.test(file)) return;
    const text = readSource(file);
    const info = ts.preProcessFile(text, true, true);
    const typeOnly = /\.(ts|tsx|mts)$/.test(file) ? typeOnlySpecs(file, text) : new Set<string>();
    for (const imp of info.importedFiles) {
      const r = resolve(imp.fileName, file);
      if (r) {
        all.add(r);
        if (!typeOnly.has(imp.fileName)) runtime.add(r);
      } else if (/^(\.|\/|@\/)/.test(imp.fileName)) unresolved.push(`${path.relative(REPO, file)} -> ${imp.fileName}`);
    }
    for (const m of text.matchAll(GLOB)) {
      for (const g of expandGlob(file, m[1])) {
        all.add(g);
        runtime.add(g);
      }
    }
  };

  const reach = (graph: Map<string, Set<string>>) => {
    const seen = new Set<string>();
    const stack = [...GRAPH_ROOTS];
    while (stack.length) {
      const f = stack.pop()!;
      if (seen.has(f)) continue;
      seen.add(f);
      depsOf(f);
      for (const d of graph.get(f)!) if (!seen.has(d)) stack.push(d);
    }
    return seen;
  };

  const all = reach(edges);
  const runtime = reach(runtimeEdges);
  built = { all, runtime, edges, unresolved };
  return built;
}
