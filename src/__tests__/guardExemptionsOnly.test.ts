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

// Targeted snapshot updates (scripts/check-guard-exemptions.cjs, src/sdk/docs/guards.md): `--update --only <path>`
// records the named files and leaves every other pending change pending; it refuses a change that weakens a guard
// unless --weaker-ok is passed; and every accepted change is printed. No GUARD_OWNER env var is required.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';

vi.setConfig({ testTimeout: 60_000 });

const require = createRequire(import.meta.url);
const checker = require('../../scripts/check-guard-exemptions.cjs') as {
  run: (argv: string[], io: { log: (s: string) => void; error: (s: string) => void; env?: Record<string, string | undefined> }) => number;
  SNAPSHOT_REL: string;
};

const made: string[] = [];
afterAll(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

const GUARD = 'src/design-rules/__tests__/colorTokens.test.ts';
const OTHER_GUARD = 'src/design-rules/__tests__/tableKitOnly.test.ts';
const NEW_GUARD = 'src/design-rules/__tests__/modalInPlace.test.ts';

const BASE: Record<string, string> = {
  [GUARD]: [
    "import { expect, it } from 'vitest';",
    "const PRE_PORT_GRID_GAPS: Record<string, string> = { 'features/fleet/OldGrid.tsx': 'waits for the tile group' };",
    "it('joins every grid', () => {",
    "  expect(Object.keys(PRE_PORT_GRID_GAPS)).toEqual(['features/fleet/OldGrid.tsx']);",
    "  expect('rounded-card').toContain('card');",
    '});',
  ].join('\n'),
  [OTHER_GUARD]: [
    "import { expect, it } from 'vitest';",
    "it('uses the table kit', () => {",
    "  expect('Agents').toBe('Agents');",
    '});',
  ].join('\n'),
  'src/features/fleet/OldGrid.tsx': 'export const OldGrid = () => null;\n',
  'eslint-rules/hand-rolled-ratchet.json': JSON.stringify({ files: { 'src/features/fleet/OldGrid.tsx': { 'arrow-keys': 2 } } }, null, 2),
};

function tree(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-only-'));
  made.push(root);
  for (const [rel, text] of Object.entries(BASE)) {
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
const only = (root: string, paths: string[], ...extra: string[]) =>
  check(root, '--update', ...paths.flatMap((p) => ['--only', p]), '--reason', 'targeted guard update', ...extra);

function edit(root: string, rel: string, from: string, to: string) {
  const file = path.join(root, rel);
  const text = fs.readFileSync(file, 'utf8');
  expect(text, `the edit applies to ${rel}`).toContain(from);
  fs.writeFileSync(file, text.replace(from, to));
}
const write = (root: string, rel: string, text: string) => fs.writeFileSync(path.join(root, rel), text);
const snapText = (root: string) => fs.readFileSync(path.join(root, checker.SNAPSHOT_REL), 'utf8');
const snap = (root: string) => JSON.parse(snapText(root));
const lastUpdate = (root: string) => snap(root).updates.at(-1);

function baseline(): string {
  const root = tree();
  expect(checkAs({}, root, '--update', '--reason', 'first snapshot').code).toBe(0);
  expect(check(root).code).toBe(0);
  return root;
}

const weakenGuard = (root: string) => edit(root, GUARD, "  expect('rounded-card').toContain('card');\n", '');
const growList = (root: string) =>
  edit(root, GUARD, "'waits for the tile group' }", "'waits for the tile group', 'features/x/MyGrid.tsx': 'KPI tiles' }");

describe('check-guard-exemptions --update --only', () => {
  it('accepts a new guard test file with no --weaker-ok and no GUARD_OWNER', () => {
    const root = baseline();
    write(root, NEW_GUARD, "import { expect, it } from 'vitest';\nit('opens in place', () => {\n  expect(1).toBe(1);\n});\n");
    const r = checkAs({}, root, '--update', '--only', `ui/${NEW_GUARD}`, '--reason', 'add modal guard');
    expect(r.code).toBe(0);
    expect(r.out).toContain(`  recorded: ${NEW_GUARD}: a new guard file`);
    expect(check(root).code).toBe(0);
    expect(Object.keys(snap(root).files)).toContain(NEW_GUARD);
    const last = lastUpdate(root);
    expect(last.only).toEqual([NEW_GUARD]);
    expect(last.reason).toBe('add modal guard');
    expect(last).not.toHaveProperty('author');
  });

  it('reports no pending change when a guard only gained a read-only test', () => {
    const root = baseline();
    edit(root, OTHER_GUARD, '});', "});\nit('names the table', () => {\n  expect('Agents').toContain('A');\n});");
    expect(check(root).code).toBe(0);
    const r = only(root, [OTHER_GUARD]);
    expect(r.code).toBe(2);
    expect(r.err).toContain(`--only ${OTHER_GUARD}: no pending change at this path`);
  });

  it('refuses a weakened expectation in a named guard without --weaker-ok, and records nothing of that file', () => {
    const root = baseline();
    const before = snap(root).files[GUARD];
    weakenGuard(root);
    edit(root, GUARD, "it('joins every grid', () => {", "it('joins every grid', () => {\n  expect(2).toBe(2);");
    const text = snapText(root);
    const r = only(root, [GUARD]);
    expect(r.code).toBe(1);
    expect(r.err).toContain('this weakens a guard or grows a list or ratchet: pass --weaker-ok with --update --only');
    expect(r.err).toContain(`  - ${GUARD}: an expectation is gone or changed`);
    expect(r.err).toContain('nothing was recorded');
    expect(snapText(root)).toBe(text);
    expect(snap(root).files[GUARD]).toEqual(before);
    expect(check(root).err).toContain(`${GUARD}: an expectation is gone or changed`);
  });

  it('accepts the weakened expectation with --weaker-ok, records the flag without author, and leaves other pending guards untouched', () => {
    const root = baseline();
    weakenGuard(root);
    edit(root, OTHER_GUARD, "expect('Agents').toBe('Agents');", "expect('Agents').toBeDefined();");
    const r = only(root, [GUARD], '--weaker-ok');
    expect(r.code).toBe(0);
    expect(r.out).toContain(`  accepted: ${GUARD}: an expectation is gone or changed`);
    expect(r.out).toContain('--weaker-ok');
    expect(r.out).toContain('still pending: 2 change(s)');
    const after = check(root);
    expect(after.code).toBe(1);
    expect(after.err).not.toContain(`${GUARD}:`);
    expect(after.err).toContain(`${OTHER_GUARD}: an expectation is gone or changed`);
    expect(lastUpdate(root).weakerOk).toBe(true);
    expect(lastUpdate(root)).not.toHaveProperty('author');
  });

  it('refuses a grown exemption list without --weaker-ok', () => {
    const root = baseline();
    growList(root);
    const r = only(root, [GUARD]);
    expect(r.code).toBe(1);
    expect(r.err).toContain(`${GUARD}: PRE_PORT_GRID_GAPS gained "features/x/MyGrid.tsx"`);
    expect(check(root).code).toBe(1);
    expect(only(root, [GUARD], '--weaker-ok').code).toBe(0);
    expect(check(root).code).toBe(0);
  });

  it('accepts the safe named file and refuses the weaker one in the same run', () => {
    const root = baseline();
    write(root, NEW_GUARD, "import { expect, it } from 'vitest';\nit('opens in place', () => {\n  expect(1).toBe(1);\n});\n");
    growList(root);
    const r = only(root, [NEW_GUARD, GUARD]);
    expect(r.code).toBe(1);
    expect(r.out).toContain(`only: ${NEW_GUARD})`);
    expect(r.err).toContain(`${GUARD}: PRE_PORT_GRID_GAPS gained`);
    const after = check(root);
    expect(after.err).toContain(`${GUARD}: PRE_PORT_GRID_GAPS gained`);
    expect(Object.keys(snap(root).files)).toContain(NEW_GUARD);
  });

  it('a deleted guard file needs --weaker-ok; then it leaves the snapshot', () => {
    const root = baseline();
    fs.rmSync(path.join(root, OTHER_GUARD));
    const r = only(root, [OTHER_GUARD]);
    expect(r.code).toBe(1);
    expect(r.err).toContain(`${OTHER_GUARD}: this guard file is gone`);
    expect(Object.keys(snap(root).files)).toContain(OTHER_GUARD);
    expect(only(root, [OTHER_GUARD], '--weaker-ok').code).toBe(0);
    expect(Object.keys(snap(root).files)).not.toContain(OTHER_GUARD);
    expect(check(root).code).toBe(0);
  });

  it('a path with no pending change is an error, and nothing is recorded', () => {
    const root = baseline();
    write(root, NEW_GUARD, "import { expect, it } from 'vitest';\nit('opens in place', () => {\n  expect(1).toBe(1);\n});\n");
    const text = snapText(root);
    const r = only(root, [NEW_GUARD, OTHER_GUARD]);
    expect(r.code).toBe(2);
    expect(r.err).toContain(`--only ${OTHER_GUARD}: no pending change at this path`);
    expect(snapText(root)).toBe(text);
  });

  it('refuses flag combinations that make no sense', () => {
    const root = baseline();
    weakenGuard(root);
    const text = snapText(root);
    expect(check(root, '--only', GUARD).err).toContain('--only narrows --update');
    expect(only(root, [GUARD], '--keep', OTHER_GUARD).err).toContain('not both');
    expect(check(root, '--update', '--reason', 'x', '--weaker-ok').err).toContain('--weaker-ok goes with --update --only');
    expect(check(root, '--update', '--only', '--reason', 'x').code).toBe(2);
    expect(snapText(root)).toBe(text);
  });

  it('refuses over a hand-edited snapshot', () => {
    const root = baseline();
    write(root, NEW_GUARD, "import { expect, it } from 'vitest';\nit('opens in place', () => {\n  expect(1).toBe(1);\n});\n");
    const file = path.join(root, checker.SNAPSHOT_REL);
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    data.files[GUARD].lists.PRE_PORT_GRID_GAPS.push('features/x/Hack.tsx');
    fs.writeFileSync(file, JSON.stringify(data));
    const r = only(root, [NEW_GUARD]);
    expect(r.code).toBe(2);
    expect(r.err).toContain('was edited by hand');
  });
});

describe('check-guard-exemptions --update prints every change it accepts', () => {
  it('--keep leaves a guard pending and prints each accepted change', () => {
    const root = baseline();
    weakenGuard(root);
    edit(root, OTHER_GUARD, "expect('Agents').toBe('Agents');", "expect('Agents').toBeDefined();");
    const r = check(root, '--update', '--reason', 'end of batch', '--keep', OTHER_GUARD);
    expect(r.code).toBe(0);
    expect(r.out).toContain(`  accepted: ${GUARD}: an expectation is gone or changed`);
    expect(r.out).not.toContain(`accepted: ${OTHER_GUARD}`);
    expect(r.out).toContain('still pending: 2 change(s)');
    const after = check(root);
    expect(after.code).toBe(1);
    expect(after.err).toContain(`${OTHER_GUARD}: an expectation is gone or changed`);
    expect(after.err).not.toContain(`${GUARD}:`);
  });
});
