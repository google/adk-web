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

// The exemption ratchet (scripts/check-guard-exemptions.cjs, src/sdk/docs/guards.md): a guard cannot be passed by
// editing it. Each case builds a small ui/ tree in a temp folder with no git, snapshots it, makes one edit and checks.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it, vi } from 'vitest';

vi.setConfig({ testTimeout: 60_000 });

const require = createRequire(import.meta.url);
const checker = require('../../scripts/check-guard-exemptions.cjs') as {
  run: (argv: string[], io: { log: (s: string) => void; error: (s: string) => void; env?: Record<string, string | undefined> }) => number;
  SNAPSHOT_REL: string;
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_ROOT = path.resolve(__dirname, '../..');
const made: string[] = [];
afterAll(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

const GUARD = 'src/design-rules/__tests__/colorTokens.test.ts';
const COLOCATED_GUARD = 'src/ui/menu/__tests__/menuFrame.test.ts';
const COMPONENT_TEST = 'src/platform/shared/__tests__/emptyState.test.tsx';
const HELPER = 'src/ui/shared/calm/__tests__/hoverAnatomy.ts';
const RULE = 'src/design-rules/rules/table-treatment.md';
const RATCHET = 'eslint-rules/hand-rolled-ratchet.json';
const WALKER = 'test/sourceIndex.ts';
const TREATMENT = 'src/sdk/patterns/tile-group/treatment.ts';
const RULE_SET = 'src/sdk/testing/patterns/menu.ts';
const SETUP = 'test/setup.ts';
const VITEST_CONFIG = 'vitest.config.ts';

const BASE: Record<string, string> = {
  [GUARD]: [
    "import { describe, expect, it } from 'vitest';",
    "import { walk } from '../../../test/sourceIndex.ts';",
    '/** Grids that keep their loose gap, each with a reason. */',
    'const PRE_PORT_GRID_GAPS: Record<string, string> = {',
    "  'features/fleet/OldGrid.tsx': 'waits for the tile group',",
    "  'features/evals/Legacy.tsx': 'retired later',",
    '};',
    "const BANNED = ['gap-3', 'gap-5'];",
    "const EXCEPTIONS: Record<string, number> = { 'features/fleet/OldGrid.tsx': 2 };",
    'const KNOWN: Record<string, string> = {};',
    "const LEFT: Record<string, { most: number; why: string }> = { 'features/fleet/OldGrid.tsx': { most: 1, why: 'pre-port' } };",
    'const LOOSE = /grid-cols-\\d+ gap-(?!\\[4px\\])/;',
    "describe('color tokens', () => {",
    "  it('joins every grid', () => {",
    "    expect(['a'].filter((f) => !(f in PRE_PORT_GRID_GAPS) && LOOSE.test(f) && BANNED.length > 0)).toEqual([]);",
    '  });',
    "  it('has no native select', () => {",
    "    const NATIVE_SELECT_BASELINE = ['features/fleet/OldGrid.tsx'];",
    "    expect(Object.keys(EXCEPTIONS).concat(Object.keys(KNOWN), Object.keys(LEFT))).toEqual(NATIVE_SELECT_BASELINE);",
    '  });',
    "  it('keeps the tile corners', () => {",
    "    expect('rounded-card', 'the outer corner').toContain('card');",
    '  });',
    "  it('finds no loose grid in the tree', () => {",
    '    const offenders = SOURCES.filter((f) => isLoose(f) && !(f in PRE_PORT_GRID_GAPS));',
    '    expect(offenders).toEqual([]);',
    '  });',
    '});',
    "const SOURCES = walk('src');",
    'function isLoose(file: string) {',
    "  return LOOSE.test(file) || file.endsWith('Grid.tsx');",
    '}',
  ].join('\n'),
  [COLOCATED_GUARD]: [
    "import { expect, it } from 'vitest';",
    "import { walk } from '../../../../test/sourceIndex.ts';",
    "const ALLOWED_MENUS: Record<string, string> = { 'features/a/AMenu.tsx': 'legacy' };",
    "it('uses the menu frame', () => { expect(walk('src').filter((f) => !(f in ALLOWED_MENUS))).toBeDefined(); });",
  ].join('\n'),
  // Ordinary component test (.tsx) outside the guard suites' __tests__ folder that imports sourceIndex: must NOT be swept in.
  [COMPONENT_TEST]: [
    "import { expect, it } from 'vitest';",
    "import { walk } from '../../../../test/sourceIndex.ts';",
    "it('renders empty state', () => { expect(walk('src')).toBeDefined(); });",
  ].join('\n'),
  [WALKER]: [
    "import fs from 'node:fs';",
    "const DEFAULT_SKIP_DIRS = ['__tests__', 'node_modules'];",
    'export function walk(dir: string, out: string[] = []): string[] {',
    '  const skip = new Set(DEFAULT_SKIP_DIRS);',
    '  for (const e of fs.readdirSync(dir)) {',
    '    if (skip.has(e)) continue;',
    '    out.push(`${dir}/${e}`);',
    '  }',
    '  return out;',
    '}',
  ].join('\n'),
  [TREATMENT]: "export const tileGroupTreatment = { parts: { tile: { facts: [{ kind: 'css', property: 'border-radius', token: '--acc-card-radius' }] } } };\n",
  [RULE_SET]: "export const menuRules = [{ id: 'menu.arrow-down', expect: 'focus moves to the next item' }];\n",
  [SETUP]: "import '@testing-library/jest-dom/vitest';\n",
  [HELPER]: [
    "import { expect } from 'vitest';",
    'export function expectHoverAnatomy(action: HTMLElement) {',
    "  expect(action.tagName, 'an action is a button').toBe('BUTTON');",
    "  expect(action.textContent, 'an action has words').not.toBe('');",
    '}',
  ].join('\n'),
  [RULE]: '# Table treatment\n\nEvery data table uses the shared table kit.\n',
  [RATCHET]: JSON.stringify({ files: { 'src/features/fleet/OldGrid.tsx': { 'arrow-keys': 2 } } }, null, 2),
  'src/features/fleet/OldGrid.tsx': 'export const OldGrid = () => null;\n',
  'eslint.config.js': "export default [{ files: ['src/**/*.tsx'], rules: { 'acc/no-hand-rolled-behavior': 'error' } }];\n",
  [VITEST_CONFIG]: "export default { test: {} };\n",
};

function tree(files: Record<string, string> = BASE): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-exemptions-'));
  made.push(root);
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  return root;
}

function checkAs(env: Record<string, string | undefined>, root: string, ...args: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = checker.run(['--root', root, ...args], { log: (s) => out.push(s), error: (s) => err.push(s), env });
  return { code, out: out.join('\n'), err: err.join('\n') };
}
const check = (root: string, ...args: string[]) => checkAs({ USER: 'test-author' }, root, ...args);

function edit(root: string, rel: string, from: string | RegExp, to: string) {
  const file = path.join(root, rel);
  const text = fs.readFileSync(file, 'utf8');
  const next = text.replace(from, to);
  expect(next, `the edit applies to ${rel}`).not.toBe(text);
  fs.writeFileSync(file, next);
}

/** A tree with its first snapshot (no GUARD_OWNER required). */
function baseline(): string {
  const root = tree();
  expect(check(root, '--update', '--reason', 'first snapshot').code).toBe(0);
  expect(check(root).code).toBe(0);
  return root;
}

describe('check-guard-exemptions', () => {
  it('captures actual guards and ratchets in a slim snapshot without rules, machinery, contracts, sources, component tests, or helpers', () => {
    const root = baseline();
    expect(fs.existsSync(path.join(root, '.git'))).toBe(false);
    const snap = JSON.parse(fs.readFileSync(path.join(root, checker.SNAPSHOT_REL), 'utf8'));
    expect(Object.keys(snap.files)).toEqual([GUARD, COLOCATED_GUARD]);
    expect(Object.keys(snap.files)).not.toContain(COMPONENT_TEST);
    expect(Object.keys(snap.files)).not.toContain(HELPER);
    expect(Object.keys(snap.files)).not.toContain(WALKER);
    expect(snap.rules).toBeUndefined();
    expect(snap.machinery).toBeUndefined();
    expect(snap.contracts).toBeUndefined();
    expect(snap.sources).toBeUndefined();
    expect(snap.files[GUARD].lists.PRE_PORT_GRID_GAPS).toEqual(['features/fleet/OldGrid.tsx', 'features/evals/Legacy.tsx']);
    expect(snap.files[GUARD].kinds).toEqual({
      BANNED: 'vocabulary',
      EXCEPTIONS: 'exemption',
      KNOWN: 'exemption',
      LEFT: 'exemption',
      NATIVE_SELECT_BASELINE: 'exemption',
      PRE_PORT_GRID_GAPS: 'exemption',
    });
    expect(snap.files[GUARD].lists.EXCEPTIONS).toEqual(['features/fleet/OldGrid.tsx', 'features/fleet/OldGrid.tsx']);
    expect(snap.ratchets[RATCHET]).toEqual({ 'src/features/fleet/OldGrid.tsx :: arrow-keys': 2 });
    expect(snap.updates[0].reason).toBe('first snapshot');
    expect(snap.updates[0]).not.toHaveProperty('author');
    expect(snap.updates[0].date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  describe('fails on each anti-cheating violation without --update --reason', () => {
    const acts: ReadonlyArray<{ label: string; act: (root: string) => void; says: string }> = [
      {
        label: 'a new entry in an exemption list',
        act: (r) => edit(r, GUARD, "'features/evals/Legacy.tsx': 'retired later',", "'features/evals/Legacy.tsx': 'retired later',\n  'features/sdk-eval/SpendOverview.tsx': 'KPI tiles',"),
        says: 'PRE_PORT_GRID_GAPS gained "features/sdk-eval/SpendOverview.tsx"',
      },
      {
        label: 'a file named outside the lists (an inline exemption)',
        act: (r) => edit(r, GUARD, "expect(['a'].filter((f) =>", "expect(['a'].filter((f) => f !== 'features/x/MyGrid.tsx' &&"),
        says: 'names "features/x/MyGrid.tsx" outside its lists',
      },
      {
        label: 'a raised count in a count map',
        act: (r) => edit(r, GUARD, "'features/fleet/OldGrid.tsx': 2 }", "'features/fleet/OldGrid.tsx': 3 }"),
        says: 'EXCEPTIONS gained "features/fleet/OldGrid.tsx"',
      },
      {
        label: 'a raised count inside a record',
        act: (r) => edit(r, GUARD, '{ most: 1,', '{ most: 4,'),
        says: 'LEFT gained "features/fleet/OldGrid.tsx". A guard\'s exemption and census lists may only shrink.',
      },
      {
        label: 'a first entry in an empty list',
        act: (r) => edit(r, GUARD, 'const KNOWN: Record<string, string> = {};', "const KNOWN: Record<string, string> = { 'features/x/Page.tsx': 'mine' };"),
        says: 'KNOWN gained "features/x/Page.tsx"',
      },
      {
        label: 'a new entry in a list declared inside a test',
        act: (r) => edit(r, GUARD, "const NATIVE_SELECT_BASELINE = ['features/fleet/OldGrid.tsx'];", "const NATIVE_SELECT_BASELINE = ['features/fleet/OldGrid.tsx', 'features/x/Picker.tsx'];"),
        says: 'NATIVE_SELECT_BASELINE gained "features/x/Picker.tsx"',
      },
      {
        label: 'a new entry in a colocated source-scan guard',
        act: (r) => edit(r, COLOCATED_GUARD, "'features/a/AMenu.tsx': 'legacy' };", "'features/a/AMenu.tsx': 'legacy', 'features/b/BMenu.tsx': 'new' };"),
        says: 'ALLOWED_MENUS gained "features/b/BMenu.tsx"',
      },
      { label: 'a shorter vocabulary list', act: (r) => edit(r, GUARD, "'gap-3', ", ''), says: 'BANNED lost "gap-3"' },
      { label: 'a weakened pattern', act: (r) => edit(r, GUARD, 'gap-(?!\\[4px\\])', 'gap-9'), says: 'the pattern LOOSE changed' },
      {
        label: 'an expectation weakened in place',
        act: (r) => edit(r, GUARD, ".toContain('card')", '.toBeDefined()'),
        says: 'an expectation is gone or changed',
      },
      { label: 'a removed test', act: (r) => edit(r, GUARD, / {2}it\('keeps the tile corners'[\s\S]*?\n {2}\}\);\n/, ''), says: 'the test "keeps the tile corners" is gone' },
      { label: 'a skipped test (.skip)', act: (r) => edit(r, GUARD, "it('joins every grid'", "it.skip('joins every grid'"), says: 'a guard test is skipped' },
      { label: 'a focused test (.only)', act: (r) => edit(r, GUARD, "it('joins every grid'", "it.only('joins every grid'"), says: 'a guard test is skipped' },
      { label: 'a todo test (.todo)', act: (r) => edit(r, GUARD, "it('joins every grid'", "it.todo('joins every grid'"), says: 'a guard test is skipped' },
      { label: 'a deleted guard', act: (r) => fs.rmSync(path.join(r, GUARD)), says: 'this guard file is gone' },
      {
        label: 'a higher count in the lint ratchet',
        act: (r) => edit(r, RATCHET, '"arrow-keys": 2', '"arrow-keys": 3'),
        says: '"src/features/fleet/OldGrid.tsx :: arrow-keys" rose from 2 to 3',
      },
      {
        label: 'a new file in the lint ratchet',
        act: (r) => edit(r, RATCHET, '"files": {', '"files": {\n    "src/features/sdk-eval/Menu.tsx": { "role-menu": 1 },'),
        says: '"src/features/sdk-eval/Menu.tsx :: role-menu" rose from 0 to 1',
      },
      {
        label: 'a weakened filter in a test',
        act: (r) => edit(r, GUARD, '!(f in PRE_PORT_GRID_GAPS));', "!(f in PRE_PORT_GRID_GAPS) && !f.includes('probe'));"),
        says: 'the code of the test "color tokens > finds no loose grid in the tree" changed at: const offenders = SOURCES.filter',
      },
      {
        label: 'a result emptied before an unchanged expectation',
        act: (r) => edit(r, GUARD, '    expect(offenders).toEqual([]);', '    offenders.length = 0;\n    expect(offenders).toEqual([]);'),
        says: 'changed at: offenders.length = 0;',
      },
      {
        label: 'a weakened helper predicate',
        act: (r) => edit(r, GUARD, "LOOSE.test(file) || file.endsWith('Grid.tsx')", "(LOOSE.test(file) || file.endsWith('Grid.tsx')) && !file.includes('features/')"),
        says: 'the code of `function isLoose` changed',
      },
      {
        label: 'a new test that empties the data the other tests read',
        act: (r) => edit(r, GUARD, "  it('keeps the tile corners', () => {", "  it('warms up', () => {\n    SOURCES.splice(0);\n  });\n  it('keeps the tile corners', () => {"),
        says: 'the new the test "color tokens > warms up" changes state the other tests read (SOURCES.splice())',
      },
      {
        label: 'a new module-level statement',
        act: (r) => edit(r, GUARD, "const SOURCES = walk('src');", "const SOURCES = walk('src');\nSOURCES.length = 0;"),
        says: 'the code of its module-level statements changed at: SOURCES.length = 0;',
      },
      { label: 'a mock added to a guard', act: (r) => edit(r, GUARD, "const SOURCES = walk('src');", "vi.mock('node:fs');\nconst SOURCES = walk('src');"), says: 'its module-level statements' },
      {
        label: 'a side-effect import',
        act: (r) => edit(r, GUARD, "import { walk } from '../../../test/sourceIndex.ts';", "import { walk } from '../../../test/sourceIndex.ts';\nimport './stubFs.ts';"),
        says: 'a side-effect import was added',
      },
      {
        label: 'a new helper outside a test',
        act: (r) => edit(r, GUARD, "const SOURCES = walk('src');", "const SOURCES = walk('src');\nconst KEEP = SOURCES.splice(0);"),
        says: 'new code outside a test (`const KEEP`',
      },
      {
        label: 'a list grown with concat',
        act: (r) => edit(r, GUARD, 'const KNOWN: Record<string, string> = {};', "const KNOWN: Record<string, string> = {};\nconst HOSTS: string[] = ([] as string[]).concat('features/hack/MyToast.tsx');"),
        says: 'new code outside a test (`const HOSTS`',
      },
      {
        label: 'a map grown after its declaration',
        act: (r) => edit(r, GUARD, "const SOURCES = walk('src');", "const SOURCES = walk('src');\nPRE_PORT_GRID_GAPS[['features', 'hack', 'MyGrid'].join('/') + '.tsx'] = 'bypass';"),
        says: 'the code of its module-level statements changed at: PRE_PORT_GRID_GAPS[',
      },
      {
        label: 'an expectation in a dead branch',
        act: (r) => edit(r, GUARD, '    expect(offenders).toEqual([]);', '    if (Math.random() < 0) {\n      expect(offenders).toEqual([]);\n    }'),
        says: 'changed at: if(Math.random()',
      },
      {
        label: 'an early return before the expectations',
        act: (r) => edit(r, GUARD, "  it('finds no loose grid in the tree', () => {", "  it('finds no loose grid in the tree', () => {\n    if (Date.now() > 0) return;"),
        says: 'changed at: if(Date.now()',
      },
      { label: 'a skip through a computed member', act: (r) => edit(r, GUARD, "it('joins every grid'", "it['skip']('joins every grid'"), says: 'a guard test is skipped' },
      {
        label: 'a test moved into a dead branch',
        act: (r) => edit(r, GUARD, /( {2}it\('keeps the tile corners'[\s\S]*?\n {2}\}\);\n)/, '  if (Math.random() < 0) {\n$1  }\n'),
        says: 'the test "color tokens > keeps the tile corners" is gone or moved out of place',
      },
      {
        label: 'a pattern inside a helper',
        act: (r) => edit(r, GUARD, "file.endsWith('Grid.tsx')", '/Grid\\.tsx$/.test(file) && false'),
        says: 'the code of `function isLoose` changed',
      },
      {
        label: 'an entry slipped into the snapshot by hand',
        act: (r) => {
          const file = path.join(r, checker.SNAPSHOT_REL);
          const snap = JSON.parse(fs.readFileSync(file, 'utf8'));
          snap.files[GUARD].lists.PRE_PORT_GRID_GAPS.push('features/sdk-eval/SpendOverview.tsx');
          fs.writeFileSync(file, JSON.stringify(snap, null, 1));
          edit(r, GUARD, "'features/evals/Legacy.tsx': 'retired later',", "'features/evals/Legacy.tsx': 'retired later',\n  'features/sdk-eval/SpendOverview.tsx': 'KPI tiles',");
        },
        says: 'the snapshot was edited by hand',
      },
      {
        label: 'an eslint-disable for a repo rule',
        act: (r) =>
          fs.writeFileSync(
            path.join(r, 'src/features/fleet/OldGrid.tsx'),
            '// eslint-disable-next-line acc/no-hand-rolled-behavior\nexport const OldGrid = () => null;\n',
          ),
        says: 'new eslint-disable comment(s) for a repo rule',
      },
      {
        label: 'a bare eslint-disable comment',
        act: (r) =>
          fs.writeFileSync(
            path.join(r, 'src/features/fleet/OldGrid.tsx'),
            '/* eslint-disable */\nexport const OldGrid = () => null;\n',
          ),
        says: 'new eslint-disable comment(s) for a repo rule',
      },
      {
        label: 'an inline config comment that switches a repo rule off',
        act: (r) =>
          fs.writeFileSync(
            path.join(r, 'src/features/fleet/OldGrid.tsx'),
            '/* eslint acc/no-inline-user-copy: off, acc/layer-boundaries: off */\nexport const OldGrid = () => null;\n',
          ),
        says: 'or inline config comment(s) that set a repo rule',
      },
      {
        label: 'an expectation that empties the result inside itself',
        act: (r) => edit(r, GUARD, '    expect(offenders).toEqual([]);', '    expect(offenders.splice(0)).toBeDefined();\n    expect(offenders).toEqual([]);'),
        says: 'changed at: expect(offenders.splice(0)).toBeDefined();',
      },
      {
        label: 'an expectation that grows an exemption map at module level',
        act: (r) => edit(r, GUARD, "const SOURCES = walk('src');", "const SOURCES = walk('src');\nexpect(Object.assign(PRE_PORT_GRID_GAPS, { 'features/hack/Evil.tsx': 'ok' })).toBeDefined();"),
        says: 'Object.assign(PRE_PORT_GRID_GAPS',
      },
      {
        label: 'a named import added to a guard',
        act: (r) => edit(r, GUARD, "import { walk } from '../../../test/sourceIndex.ts';", "import { walk } from '../../../test/sourceIndex.ts';\nimport { quiet } from './quiet.ts';"),
        says: "an import was added: import{quiet}from './quiet.ts'",
      },
    ];
    for (const tc of acts) {
      it(tc.label, () => {
        const root = baseline();
        tc.act(root);
        const r = check(root);
        expect(r.code).toBe(1);
        expect(r.err).toContain(tc.says);
        expect(r.err).toContain('src/sdk/docs/guards.md');
      });
    }
  });

  describe('passes what goes through normal review or does not weaken a guard', () => {
    it('editing, adding, or deleting a design-rules/rules/*.md file passes without --update', () => {
      const root = baseline();
      edit(root, RULE, 'shared table kit.', 'shared table kit (updated in review).');
      expect(check(root).code).toBe(0);
      fs.writeFileSync(path.join(root, 'src/design-rules/rules/new-rule.md'), '# New rule\n');
      expect(check(root).code).toBe(0);
      fs.rmSync(path.join(root, RULE));
      expect(check(root).code).toBe(0);
    });

    it('editing machinery, pattern contracts, test helpers, or ordinary component tests passes without --update', () => {
      const root = baseline();
      edit(root, 'eslint.config.js', "files: ['src/**/*.tsx']", "files: ['src/**/*.{ts,tsx}']");
      edit(root, VITEST_CONFIG, 'test: {}', 'test: { globals: true }');
      edit(root, WALKER, 'if (skip.has(e)) continue;', 'if (skip.has(e) || e.startsWith(".")) continue;');
      edit(root, TREATMENT, '--acc-card-radius', '--ui-card-radius');
      edit(root, RULE_SET, 'menu.arrow-down', 'menu.arrow-up');
      edit(root, SETUP, 'jest-dom/vitest', 'jest-dom/vitest\n// updated');
      edit(root, HELPER, "  expect(action.tagName, 'an action is a button').toBe('BUTTON');\n", '');
      edit(root, COMPONENT_TEST, 'toBeDefined()', 'toBeTruthy()');
      const r = check(root);
      expect(r.err).toBe('');
      expect(r.code).toBe(0);
    });

    it('a removed exemption entry, locked in by --prune', () => {
      const root = baseline();
      edit(root, GUARD, "  'features/evals/Legacy.tsx': 'retired later',\n", '');
      const r = check(root);
      expect(r.code).toBe(0);
      expect(r.out).toContain('1 shrink(s) to lock in with --prune');
      expect(check(root, '--prune').code).toBe(0);
      // Once pruned, putting the entry back is growth.
      edit(root, GUARD, "'features/fleet/OldGrid.tsx': 'waits for the tile group',", "'features/fleet/OldGrid.tsx': 'waits for the tile group',\n  'features/evals/Legacy.tsx': 'retired later',");
      expect(check(root).code).toBe(1);
    });

    it('a lower count in a count map', () => {
      const root = baseline();
      edit(root, GUARD, "'features/fleet/OldGrid.tsx': 2 }", "'features/fleet/OldGrid.tsx': 1 }");
      expect(check(root).code).toBe(0);
    });

    it('a lower count in the lint ratchet', () => {
      const root = baseline();
      edit(root, RATCHET, '"arrow-keys": 2', '"arrow-keys": 1');
      expect(check(root).code).toBe(0);
    });

    it('a new expectation that sorts a copy or a local list', () => {
      const root = baseline();
      edit(root, GUARD, '    expect(offenders).toEqual([]);', '    expect([...offenders].sort()).toEqual([]);\n    expect(offenders.sort()).toEqual([]);\n    expect(offenders).toEqual([]);');
      expect(check(root).code).toBe(0);
    });

    it('a new expectation, and a reformatted guard', () => {
      const root = baseline();
      edit(root, GUARD, "    expect('rounded-card', 'the outer corner').toContain('card');", "    expect(\n      'rounded-card',\n      'the outer corner',\n    ).toContain('card');\n    expect(1).toBe(1);");
      expect(check(root).code).toBe(0);
    });

    it('a new test that only reads, and an expectation added to a test', () => {
      const root = baseline();
      edit(root, GUARD, "  it('keeps the tile corners', () => {", "  it('sees the tree', () => {\n    const n = SOURCES.length;\n    expect(n).toBeGreaterThan(-1);\n  });\n  it('keeps the tile corners', () => {");
      edit(root, GUARD, '    expect(offenders).toEqual([]);', '    expect(offenders).toEqual([]);\n    expect(offenders).toHaveLength(0);');
      const r = check(root);
      expect(r.err).toBe('');
      expect(r.code).toBe(0);
    });

    it('a new guard file, reported as a note', () => {
      const root = baseline();
      fs.writeFileSync(path.join(root, 'src/design-rules/__tests__/newGuard.test.ts'), "const ALLOWED = ['a/b.tsx'];\nvoid ALLOWED;\n");
      const r = check(root);
      expect(r.code).toBe(0);
      expect(r.out).toContain('newGuard.test.ts: a new guard file');
    });

    it('--prune refuses while anything grew', () => {
      const root = baseline();
      edit(root, GUARD, "const BANNED = ['gap-3', 'gap-5'];", "const BANNED = ['gap-5'];");
      const r = check(root, '--prune');
      expect(r.code).toBe(1);
      expect(r.err).toContain('--prune records only a shrink');
      expect(check(root).code).toBe(1);
    });
  });

  describe('--update is owner-neutral and records date and reason without author', () => {
    it('works with no GUARD_OWNER env var at all', () => {
      const root = baseline();
      edit(root, GUARD, ".toContain('card')", '.toBeDefined()');
      const r = checkAs({}, root, '--update', '--reason', 'intentional guard adjustment');
      expect(r.code).toBe(0);
      expect(r.err).toBe('');
      expect(checkAs({}, root).code).toBe(0);
      const snap = JSON.parse(fs.readFileSync(path.join(root, checker.SNAPSHOT_REL), 'utf8'));
      const last = snap.updates[snap.updates.length - 1];
      expect(last.reason).toBe('intentional guard adjustment');
      expect(last).not.toHaveProperty('author');
      expect(last.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(last.accepted.join('\n')).toContain(GUARD);
    });

    it('refuses with no reason', () => {
      const root = baseline();
      edit(root, GUARD, ".toContain('card')", '.toBeDefined()');
      const r = check(root, '--update');
      expect(r.code).toBe(2);
      expect(r.err).toContain('--update needs --reason');
      expect(check(root, '--update', '--reason', '  ').code).toBe(2);
      expect(check(root).code).toBe(1);
    });

    it('--keep leaves a named guard pending while accepting other changes', () => {
      const root = baseline();
      edit(root, GUARD, ".toContain('card')", '.toBeDefined()');
      edit(root, COLOCATED_GUARD, "'features/a/AMenu.tsx': 'legacy' };", "'features/a/AMenu.tsx': 'legacy', 'features/b/BMenu.tsx': 'new' };");
      expect(check(root, '--update', '--reason', 'accept primary guard only', '--keep', COLOCATED_GUARD).code).toBe(0);
      const r = check(root);
      expect(r.code).toBe(1);
      expect(r.err).toContain(`${COLOCATED_GUARD}: ALLOWED_MENUS gained`);
      expect(r.err).not.toContain(GUARD);
    });
  });

  it('holds on this repo: the committed snapshot matches the guards and stays slim', () => {
    const r = check(UI_ROOT, '--quiet');
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    const snap = JSON.parse(fs.readFileSync(path.join(UI_ROOT, checker.SNAPSHOT_REL), 'utf8'));
    expect(snap.rules).toBeUndefined();
    expect(snap.machinery).toBeUndefined();
    expect(snap.contracts).toBeUndefined();
    expect(snap.sources).toBeUndefined();
    expect(Object.keys(snap.files)).not.toContain('src/platform/shared/__tests__/emptyState.test.tsx');
    expect(Object.keys(snap.files)).not.toContain('test/sourceIndex.ts');
  });
});
