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

// One shared, cached index of the source tree for the scan guards.
//
// A scan guard is a test that reads every source file under a folder and greps it (colors, radii, icon sizes, dividers,
// ...). Each used to walk `src/` with its own `readdirSync` and read every file again: about 33 walks of ~950 files per
// run. Vitest runs each test file in its own child process (forks, `isolate: true`), so a cache in module scope lives for
// one test file only. The index is therefore built ONCE per run by the global setup (`test/sourceIndexSetup.ts`), written
// to one temp file (a JSON manifest line, then every file's text back to back), and handed to the workers through
// `provide('accSourceIndex', file)`. A guard reads that one file (about 5 ms) instead of walking and reading the tree
// (about 100 ms, more under load). With no global setup (an editor runner, a script), the index walks the tree itself.
//
// Use: `sourceFiles(ROOT)` lists `{ abs, path, text }` under ROOT in the same depth-first `readdirSync` order the old
// walkers produced, with their usual filters as defaults (`.ts`/`.tsx`, no `__tests__`, `node_modules`, `*.test.*`).
// `sourcePaths(ROOT)` gives the absolute paths only; `readSource(abs)` reads a file through the index (falling back to the
// disk for a file outside it). The index lists every file under `src/` and holds the text of the `.ts`, `.tsx`, `.js`,
// `.jsx` and `.css` ones; another kind of file is read from the disk when a query keeps it, and a root outside `src/`
// walks the disk.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inject } from 'vitest';
import { loadInternalTestConfig } from './internalConfig.ts';

declare module 'vitest' {
  export interface ProvidedContext {
    /** The run's source index file, written by `test/sourceIndexSetup.ts`. */
    accSourceIndex?: string;
  }
}

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SRC = path.join(REPO, 'src');

const INTERNAL_NON_PRODUCT_DIRS = new Set(loadInternalTestConfig().nonProductDirs);
const INTERNAL_ROOT: readonly string[] = (() => {
  const dir = path.join(SRC, '_internal');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => !INTERNAL_NON_PRODUCT_DIRS.has(e.name) && e.name !== '__tests__')
    .map((e) => path.join(dir, e.name));
})();

/**
 * Product source roots under `ui/src/`.
 * Pass to `sourceFiles(PRODUCT_ROOTS)` / `sourcePaths(PRODUCT_ROOTS)` to scan the exact same
 * product + shared-kit files that previously lived under `command-center/`.
 */
export const PRODUCT_ROOTS: readonly string[] = [
  path.join(SRC, 'app/Routes.tsx'),
  path.join(SRC, 'app/gear'),
  path.join(SRC, 'app/shell'),
  path.join(SRC, 'archetypes'),
  ...INTERNAL_ROOT,
  path.join(SRC, 'features'),
  path.join(SRC, 'platform'),
  path.join(SRC, 'ui/shared'),
];

/** Product source roots moved out of `command-center/adk/` (excludes `ui/shared/`). */
export const ADK_ROOTS: readonly string[] = [
  path.join(SRC, 'app/Routes.tsx'),
  path.join(SRC, 'archetypes'),
  ...INTERNAL_ROOT,
  path.join(SRC, 'features'),
  path.join(SRC, 'platform'),
];

/** All source roots moved out of `src/ui/` (product code + `src/ui/`). */
export const UI_KIT_ROOTS: readonly string[] = [
  path.join(SRC, 'app'),
  path.join(SRC, 'archetypes'),
  ...INTERNAL_ROOT,
  path.join(SRC, 'features'),
  path.join(SRC, 'platform'),
  path.join(SRC, 'ui'),
];

/** File names whose text the index holds; it lists every other file by name only. */
export const INDEX_EXT = /\.(tsx?|jsx?|css)$/;
/**
 * Folders the index never enters. The index walks `src/` only, so `dist` and `shots` (top-level `ui/` folders) are not
 * skipped: a `src/**\/shots/` or `src/**\/dist/` folder is source like any other.
 */
const INDEX_SKIP_DIRS = new Set(['node_modules', '.git']);

export interface SourceFile {
  /** Absolute path. */
  abs: string;
  /** Path from the repo root, `/`-separated (`src/components/...`). */
  path: string;
  text: string;
}

/** An index entry: a file listed by name only has no text until a query keeps it. */
type Entry = Omit<SourceFile, 'text'> & { text: string | undefined };

export interface SourceQuery {
  /** File names to keep (default `/\.tsx?$/`, which also keeps `.d.ts`). */
  ext?: RegExp;
  /** Folder names never entered, at any depth under the root (default `__tests__` and `node_modules`). */
  skipDirs?: readonly string[];
  /** Keep `*.test.*` files (default false). */
  tests?: boolean;
  /** List the root's subfolders too (default true). */
  recursive?: boolean;
}

const DEFAULT_SKIP_DIRS = ['__tests__', 'node_modules'] as const;

/** Every indexed file (absolute path) under `dir`, depth-first in `readdirSync` order, as the old walkers listed them. */
function walk(dir: string, ext: RegExp, skip: ReadonlySet<string>, out: string[] = []): string[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (skip.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, ext, skip, out);
    else if (ext.test(e.name)) out.push(p);
  }
  return out;
}

const repoPath = (abs: string) => path.relative(REPO, abs).split(path.sep).join('/');

/**
 * The index file's format: one JSON line `[[repoPath, start, end], ...]` (start -1 for a file listed by name only), then
 * the texts back to back.
 */
export function writeSourceIndex(file: string): number {
  const abs = walk(SRC, /./, INDEX_SKIP_DIRS);
  const texts = abs.map((f) => (INDEX_EXT.test(f) ? fs.readFileSync(f, 'utf8') : ''));
  let at = 0;
  const manifest = abs.map((f, i) => {
    if (!INDEX_EXT.test(f)) return [repoPath(f), -1, -1] as const;
    const start = at;
    at += texts[i].length;
    return [repoPath(f), start, at] as const;
  });
  fs.writeFileSync(file, `${JSON.stringify(manifest)}\n${texts.join('')}`);
  return abs.length;
}

let index: { files: Entry[]; byAbs: Map<string, Entry> } | undefined;

function readIndexFile(file: string): Entry[] | undefined {
  let raw: string;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
  const nl = raw.indexOf('\n');
  const blob = raw.slice(nl + 1);
  return (JSON.parse(raw.slice(0, nl)) as [string, number, number][]).map(([p, start, end]) => ({
    abs: path.join(REPO, p),
    path: p,
    text: start < 0 ? undefined : blob.slice(start, end),
  }));
}

function providedIndexFile(): string | undefined {
  try {
    return inject('accSourceIndex');
  } catch {
    return undefined; // not inside a vitest worker
  }
}

/** The whole index, read once per test file: from the run's index file, else from the disk. */
function loadIndex() {
  if (index) return index;
  const provided = providedIndexFile();
  const files: Entry[] =
    (provided ? readIndexFile(provided) : undefined) ??
    walk(SRC, /./, INDEX_SKIP_DIRS).map((abs) => ({
      abs,
      path: repoPath(abs),
      text: INDEX_EXT.test(abs) ? fs.readFileSync(abs, 'utf8') : undefined,
    }));
  index = { files, byAbs: new Map(files.map((f) => [f.abs, f])) };
  return index;
}

const outsideIndex = new Map<string, SourceFile[]>();

/**
 * Every source file under `root` (absolute; default `src/`), in the order a depth-first `readdirSync` walk lists them,
 * filtered as the query says. The index loads once per test file; each call only filters it, so a guard may call it
 * in every test.
 */
export function sourceFiles(root: string | readonly string[] = SRC, query: SourceQuery = {}): SourceFile[] {
  if (Array.isArray(root)) {
    const seen = new Set<string>();
    const out: SourceFile[] = [];
    for (const r of root) {
      const abs = path.resolve(r);
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
        if (!seen.has(abs)) {
          seen.add(abs);
          const ext = query.ext ?? /\.tsx?$/;
          const name = path.basename(abs);
          if ((query.tests || !/\.test\./.test(name)) && ext.test(name)) {
            out.push({ abs, path: repoPath(abs), text: readSource(abs) });
          }
        }
        continue;
      }
      for (const f of sourceFiles(r, query)) {
        if (!seen.has(f.abs)) {
          seen.add(f.abs);
          out.push(f);
        }
      }
    }
    return out;
  }
  const ext = query.ext ?? /\.tsx?$/;
  const skip = new Set(query.skipDirs ?? DEFAULT_SKIP_DIRS);
  const recursive = query.recursive ?? true;
  const base = path.resolve(root as string);
  const keep = (abs: string) => {
    const rel = path.relative(base, abs);
    if (!rel || rel.startsWith('..')) return false;
    const parts = rel.split(path.sep);
    const name = parts.pop()!;
    if (!recursive && parts.length > 0) return false;
    if (parts.some((d) => skip.has(d))) return false;
    if (!query.tests && /\.test\./.test(name)) return false;
    return ext.test(name);
  };
  if (base === SRC || base.startsWith(SRC + path.sep)) {
    return loadIndex()
      .files.filter((f) => keep(f.abs))
      .map((f) => {
        f.text ??= fs.readFileSync(f.abs, 'utf8'); // a kind of file the index lists by name only
        return f as SourceFile;
      });
  }
  const key = `${base}\0${ext.source}\0${[...skip].join(',')}\0${query.tests}\0${recursive}`;
  let files = outsideIndex.get(key);
  if (!files) {
    files = walk(base, /./, new Set([...skip, 'node_modules']))
      .filter(keep)
      .map((abs) => ({ abs, path: repoPath(abs), text: fs.readFileSync(abs, 'utf8') }));
    outsideIndex.set(key, files);
  }
  return files;
}

/** The absolute paths of `sourceFiles(root, query)`, for a guard whose walker returned `string[]`. */
export function sourcePaths(root: string | readonly string[] = SRC, query: SourceQuery = {}): string[] {
  return sourceFiles(root, query).map((f) => f.abs);
}

/** A file's text through the index; a file outside it (index.css, index.html, a `.json`) is read from the disk. */
export function readSource(abs: string): string {
  const entry = loadIndex().byAbs.get(path.resolve(abs));
  if (!entry) return fs.readFileSync(abs, 'utf8');
  entry.text ??= fs.readFileSync(abs, 'utf8');
  return entry.text;
}

export interface LineHit {
  /** Path from the repo root. */
  path: string;
  /** 1-based line number. */
  line: number;
  text: string;
}

/** Every line of `files` that matches `re` (a grep). A global or sticky regex is reset before each line. */
export function linesMatching(re: RegExp, files: readonly SourceFile[] = sourceFiles()): LineHit[] {
  const hits: LineHit[] = [];
  for (const f of files) {
    f.text.split('\n').forEach((text, i) => {
      re.lastIndex = 0;
      if (re.test(text)) hits.push({ path: f.path, line: i + 1, text });
    });
  }
  return hits;
}

/**
 * Absolute paths of the source files a route reaches: the runtime import graph from the app's roots
 * (`test/importGraph.ts`, the same graph the reachability guard checks). Building it takes about a second, so only a
 * guard that needs it pays: the import is dynamic.
 */
export async function reachableSourceFiles(): Promise<Set<string>> {
  const { importGraph } = await import('./importGraph.ts');
  return importGraph().runtime;
}
