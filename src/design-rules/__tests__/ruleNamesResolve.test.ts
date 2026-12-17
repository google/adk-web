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

// Guards the design rule files (`../rules/*.md`, `../AGENTS.md`): every code name and path they put in backticks
// resolves in this tree. A rule that names a renamed or deleted owner sends an agent to search for nothing, and the
// agent then builds the thing by hand. So:
//
// - A path (a file name with an extension, a folder ending in `/`, or a kit module path such as `menu/Menu`) names a
//   file or folder of this repo: the whole path, or its tail at a `/` boundary (`TableSection.tsx`,
//   `platform/shared/TableSection.tsx`). Brace lists and `*` expand.
// - A code name (a PascalCase component or type with two humps or more, a `useX` hook, an `UPPER_SNAKE` constant, a
//   camelCase helper) is declared, exported, imported, used as a member, or is a file's base name in the UI code
//   (`ui/src`, `ui/test`, `ui/eslint-rules`, `ui/scripts`, `ui/public`, the `ui/` config files). Comments do not
//   count: a stale comment does not keep a dead name alive. For `X.y` both parts resolve. In a span with spaces
//   (`HeaderIconButton size="panel"`, `rowInTeam(row, team)`) the leading name is checked.
// - Not checked: prose, single words, CSS classes and variables, attributes, query strings, routes, values, Figma keys,
//   and a name the rule marks retired: the span followed by ` (retired)`. Names that live outside the UI code are listed in
//   `OUTSIDE_UI_CODE` with the place they live.
//
// When this fails: replace the name with the current owner's name or path (the rule's meaning stays), or, when the
// thing is gone with no successor, add ` (retired)` right after the span. Never add the name to `OUTSIDE_UI_CODE`
// unless it truly lives outside the UI code.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SRC } from '../../../test/sourceIndex.ts';

const UI = path.dirname(SRC);
const HAS_INTERNAL = fs.existsSync(path.join(SRC, '_internal'));
const RULES_DIR = path.join(SRC, 'design-rules', 'rules');
const RULES_INDEX = path.join(SRC, 'design-rules', 'AGENTS.md');
const RULE_FILES = [
  ...(fs.existsSync(RULES_DIR)
    ? fs.readdirSync(RULES_DIR).filter((f) => f.endsWith('.md')).sort().map((f) => path.join(RULES_DIR, f))
    : []),
  ...(fs.existsSync(RULES_INDEX) ? [RULES_INDEX] : []),
];

/** Names the rules use that live outside the UI code (another repo, a dependency, the CLI, a build), with where. */
const OUTSIDE_UI_CODE: Readonly<Record<string, string>> = {
  'design-layer.manifest.json': 'external design layer manifest',
  sharedPrimitives: 'a key of the external design layer manifest',
  protectedHubPaths: 'a key of the external design layer manifest',
  studioViewPush: 'external reference prototype helper',
  'sample/index.html': 'the deployed build output, not a source file',
  MotionConfig: 'framer-motion, a dependency',
  'Price.cost': 'the CLI pricing types, cli/src/google/agents/cli/deployments/pricing/_types.py',
  DEFAULT_ADMITTED_CLASSES: 'the hub signals config, cli/src/google/agents/cli/hub/signals/config.py',
  'hub.yaml': 'the config file of the hub, which the CLI reads (cli/src/google/agents/cli/hub/signals/config.py)',
  'GLOSSARY.md': 'monorepo root domain glossary',
  'agents/*/agent.py': 'user workspace agent definition outside ui/',
  'deployments/cmd_list.py': 'the CLI deployments module, cli/src/google/agents/cli/deployments/cmd_list.py',
  'docs/research/acc-ux-v2-port.md': 'monorepo research doc outside ui/',
};
/** Path prefixes outside this repo: research and screenshot folders, external checkouts, links. */
const OUTSIDE_PREFIX = new RegExp(`^(?:research/|shots/|${['acc', 'oct22'].join('-')}/|origin/|go/|https?:|\\.\\./|~)`);
const PATH_EXT = /\.(tsx?|jsx?|mjs|cjs|md|css|json|jsonc|svg|html|png|ya?ml|sh|py|txt)$/;
/** Kit module folders a rule may name without an extension (`menu/Menu`, `overlays/Dialog`). */
const KIT_MODULE_DIRS = /^(menu|menus|feedback|overlays|foundation|navigation-rail|actions|inputs|panels|tooltip|data-display|text-fields|prompt|run)\//;
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.venv', 'venv', '__pycache__', 'coverage', 'test-results', 'playwright-report', 'shots']);

type Ref = { kind: 'path' | 'module' | 'name'; name: string; file: string; line: number; span: string };

/** Reads one backticked span. Returns what to check, or null for prose, classes, values and the like. */
function classifySpan(span: string): Pick<Ref, 'kind' | 'name'> | null {
  let s = span.trim();
  if (!s) return null;
  // A brace list with spaces (`features/evals/runs/{A.tsx, B.tsx}`) is one path.
  if (/^[\w@.\-/*]+\{[^{}]+\}[\w@.\-/*]*$/.test(s) || /^[\w@.\-/]+\/\s*\n\s*[\w@.\-/]+$/.test(s)) s = s.replace(/\s+/g, '');
  if (/\s/.test(s)) {
    // A span with spaces: check its leading code name only (`<Name prop>`, `Name prop="x"`, `fn(a, b)`).
    const lead = s.match(/^<?([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)(?=[\s(<:]|$)/);
    if (!lead || /[:=]$/.test(lead[0])) return null;
    const k = nameKind(lead[1]);
    return k ? { kind: 'name', name: lead[1] } : null;
  }
  s = s.replace(/^<\/?/, '').replace(/\/?>$/, '').replace(/\(.*\)$/, '');
  if (!s) return null;
  const pathLike = /^[\w@.{},*\-/]+$/.test(s) && (s.includes('/') || PATH_EXT.test(s));
  if (pathLike) {
    if (/^[/\-.]/.test(s) && !s.startsWith('./')) return null; // routes, flags, classes, bare extensions
    if (/^\d/.test(s) || OUTSIDE_PREFIX.test(s) || s.includes('...')) return null;
    const pathy = (a: string) => PATH_EXT.test(a) || a.endsWith('/');
    if (pathy(s) || (s.includes('{') && expandBraces(s).every(pathy))) return { kind: 'path', name: s };
    const last = s.split('/').pop() ?? '';
    if (KIT_MODULE_DIRS.test(s) && /^[A-Z][A-Za-z0-9]+$/.test(last)) return { kind: 'module', name: s };
    return null; // schema ids (`metrics/v1`), git refs, Tailwind groups (`group/th`)
  }
  if (!/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/.test(s)) return null;
  return nameKind(s) ? { kind: 'name', name: s } : null;
}

function nameKind(s: string): string | null {
  const head = s.split('.')[0];
  if (/^(acc|adk)$/.test(head)) return null; // storage keys such as `acc.mode`
  if (head.length >= 16 && /\d/.test(head) && /[a-z]/.test(head) && /[A-Z]/.test(head)) return null; // Figma file keys
  if (/^(translate|scale|rotate|skew)[XYZ]?$/.test(head)) return null; // CSS transform functions
  if (/^use[A-Z]/.test(head)) return 'hook';
  if (/^[A-Z][A-Z0-9]*_[A-Z0-9_]+$/.test(head)) return 'const';
  if (/^[A-Z][a-z0-9]+[A-Z][A-Za-z0-9]*$/.test(head) && /[a-z]/.test(head)) return 'pascal'; // not `GET`, `OTel`
  if (/^[a-z][a-z0-9]*[A-Z][A-Za-z0-9]*$/.test(head)) return 'camel';
  if (s.includes('.') && /^[A-Z][a-z]+$/.test(head)) return 'pascal';
  return null;
}

/** Every backticked reference in the rule files, minus the ones marked retired and those outside the repo. */
function collectRefs(files: readonly { file: string; text: string }[]): Ref[] {
  const refs: Ref[] = [];
  for (const { file, text } of files) {
    // A code span may wrap onto the next line of its paragraph, so read spans from the whole text.
    for (const m of text.matchAll(/`([^`]+)`/g)) {
      const start = m.index ?? 0;
      const end = start + m[0].length;
      if (/^\s*\(retired\)/.test(text.slice(end, end + 12))) continue;
      const c = classifySpan(m[1]);
      if (!c || OUTSIDE_UI_CODE[c.name] !== undefined) continue;
      const line = text.slice(0, start).split('\n').length;
      refs.push({ ...c, file, line, span: m[0].replace(/\s*\n\s*/g, ' ') });
    }
  }
  return refs;
}

function stripComments(src: string): string {
  let out = '';
  let quote: string | null = null;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    const d = src[i + 1];
    if (quote) {
      out += c;
      if (c === '\\') { out += d ?? ''; i++; } else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; out += c; continue; }
    if (c === '/' && d === '/') { while (i < src.length && src[i] !== '\n') i++; out += '\n'; continue; }
    if (c === '/' && d === '*') { i += 2; while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++; i++; continue; }
    out += c;
  }
  return out;
}

type Index = { files: readonly string[]; names: ReadonlySet<string> };

/** Builds the index the refs resolve against from repo-relative paths and the text of the UI code files. */
function buildIndex(files: readonly string[], code: readonly { rel: string; text: string }[]): Index {
  const names = new Set<string>();
  for (const f of files) {
    if (!/^ui\//.test(f)) continue;
    names.add(path.basename(f).replace(/\.[^.]*$/, '').replace(/\.(test|demo)$/, ''));
  }
  for (const { rel, text } of code) {
    const raw = rel.endsWith('.css') ? text : stripComments(text);
    // Quoted text is not code: a test title or a message that still says an old name keeps nothing alive.
    const t = rel.endsWith('.css') ? raw : raw.replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g, (q) => (/^['"][A-Za-z_$][\w$]*['"]$/.test(q) ? q : `${q[0]}${q[0]}`));
    const add = (n: string | undefined) => { if (n) names.add(n); };
    // A stored option's name (`pageTitleType` for the key 'acc.pageTitleType').
    for (const m of raw.matchAll(/['"`]acc\.([A-Za-z_$][\w$]*)['"`]/g)) add(m[1]);
    for (const m of t.matchAll(/\b(?:function\*?|const|let|var|class|interface|type|enum|namespace)\s+([A-Za-z_$][\w$]*)/g)) add(m[1]);
    for (const m of t.matchAll(/(?:^|[{,;(\s])([A-Za-z_$][\w$]*)\??\s*[:(]/gm)) add(m[1]);
    for (const m of t.matchAll(/\{([^{}]*)\}\s*from\b/g)) for (const p of m[1].split(',')) add(p.trim().replace(/^type\s+/, '').split(/\s+as\s+/).pop());
    for (const m of t.matchAll(/\bimport\s+(?:type\s+)?([A-Za-z_$][\w$]*)\s*[,\s]/g)) add(m[1]);
    for (const m of t.matchAll(/export\s*(?:type\s*)?\{([^}]*)\}/g)) for (const p of m[1].split(',')) add(p.trim().replace(/^type\s+/, '').split(/\s+as\s+/).pop());
    for (const m of t.matchAll(/\bas\s+([A-Za-z_$][\w$]*)/g)) add(m[1]);
    for (const m of t.matchAll(/\.([A-Za-z_$][\w$]*)/g)) add(m[1]);
    for (const m of t.matchAll(/\[\s*['"]([A-Za-z_$][\w$]*)['"]\s*\]/g)) add(m[1]);
  }
  return { files, names };
}

function expandBraces(s: string): string[] {
  const m = s.match(/\{([^{}]*)\}/);
  if (!m) return [s];
  return m[1].split(',').flatMap((alt) => expandBraces(s.replace(m[0], alt)));
}
const escapeRe = (s: string) => s.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*');

function pathExists(index: Index, ref: string, module: boolean): boolean {
  return expandBraces(ref.replace(/[:#].*$/, '')).every((alt) => {
    const isDir = alt.endsWith('/');
    const a = alt.replace(/^\.\//, '').replace(/\/$/, '');
    const tails = module ? ['.ts', '.tsx', '/index.ts', '/index.tsx', '.css'].map((e) => a + e) : [a];
    return tails.some((t) => {
      const re = new RegExp('(^|/)' + escapeRe(t) + (isDir ? '/' : '($|/)'));
      return index.files.some((f) => re.test(f));
    });
  });
}

function unresolved(refs: readonly Ref[], index: Index): Ref[] {
  return refs.filter((r) => {
    if (r.kind !== 'name') return !pathExists(index, r.name, r.kind === 'module');
    return !r.name.split('.').every((part) => index.names.has(part));
  });
}

function walk(dir: string, rel: string, out: string[]): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) walk(path.join(dir, e.name), r, out);
    else out.push(r);
  }
  return out;
}

const CODE_ROOT = /^ui\/(src|test|eslint-rules|scripts|public)\/|^ui\/[^/]+\.(js|cjs|mjs|ts)$/;
let cached: { files: string[]; code: { rel: string; text: string }[]; index: Index } | undefined;
function repo() {
  if (cached) return cached;
  const files = walk(UI, 'ui', []);
  const code = files
    .filter((f) => CODE_ROOT.test(f) && /\.(tsx?|jsx?|mjs|cjs|css)$/.test(f) && !f.includes('/design-rules/rules/'))
    .map((rel) => ({ rel, text: fs.readFileSync(path.join(UI, rel.slice(3)), 'utf8') }));
  cached = { files, code, index: buildIndex(files, code) };
  return cached;
}
const ruleTexts = () => RULE_FILES.map((f) => ({ file: path.relative(SRC, f), text: fs.readFileSync(f, 'utf8') }));
const show = (refs: readonly Ref[]) => refs.map((r) => `${r.file}:${r.line} ${r.span} (${r.kind})`);

describe('[rule names resolve] the design rules name what exists', () => {
  it('reads a useful number of names and paths from the rule files', () => {
    if (RULE_FILES.length === 0) return;
    const refs = collectRefs(ruleTexts());
    expect(refs.filter((r) => r.kind === 'name').length).toBeGreaterThan(800);
    expect(refs.filter((r) => r.kind !== 'name').length).toBeGreaterThan(700);
  });

  it('every backticked path and code name in a rule resolves in this tree, or is marked (retired)', () => {
    if (!HAS_INTERNAL || RULE_FILES.length === 0) return;
    const { index } = repo();
    // Fix: put the current owner's name or path in the rule, or add " (retired)" after a name that has no successor.
    expect(show(unresolved(collectRefs(ruleTexts()), index))).toEqual([]);
  }, 60_000);

  it('fails when an owner is renamed and the rule keeps the old name (a planted rename)', () => {
    if (RULE_FILES.length === 0) return;
    const { files, code } = repo();
    const owner = 'TableSection';
    const renamed = 'TableSectionRenamedForTest';
    const swap = (s: string) => s.replace(new RegExp(`\\b${owner}\\b`, 'g'), renamed);
    const index = buildIndex(files.map(swap), code.map((c) => ({ rel: swap(c.rel), text: swap(c.text) })));
    const misses = unresolved(collectRefs(ruleTexts()), index);
    expect(misses.some((r) => r.name === owner)).toBe(true);
    expect(misses.some((r) => r.name === 'platform/shared/TableSection.tsx')).toBe(true);
  }, 60_000);

  it('skips prose, classes, values and retired names, and catches a dead owner in a new line', () => {
    const { index } = repo();
    const text = [
      'Use `NoSuchOwnerForTest` (`platform/shared/NoSuchOwnerForTest.tsx`) for this.',
      'The old `GoneOwnerForTest` (retired) stays as history.',
      'Prose: `rounded-full`, `.acc-wave-band-bg`, `--acc-card-edge`, `?scope=`, `Healthy`, `24px`, `acc.mode`, `metrics/v1`.',
      'Live: `TableSection`, `platform/shared/TableSection.tsx`, `HeaderIconButton size="panel"`, `menu/Menu`.',
    ].join('\n');
    const names = unresolved(collectRefs([{ file: 'planted.md', text }]), index).map((r) => r.name);
    expect(names).toEqual(['NoSuchOwnerForTest', 'platform/shared/NoSuchOwnerForTest.tsx']);
  }, 60_000);
});
