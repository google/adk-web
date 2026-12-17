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

// acc/no-hand-rolled-behavior (src/sdk/docs/guards.md): behaviors an owner provides are not written by hand
// outside the SDK and the kit owners, and the sites that exist today only shrink.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tsParser from '@typescript-eslint/parser';
import { Linter, type Rule } from 'eslint';
import { describe, expect, it, vi } from 'vitest';
import { loadInternalHandRolledRatchet } from '../../test/internalConfig.ts';

vi.setConfig({ testTimeout: 60_000 });

const require = createRequire(import.meta.url);
type Counts = Record<string, Record<string, number>>;
const rule = require('../../eslint-rules/no-hand-rolled-behavior.cjs') as Rule.RuleModule & {
  CHECKS: Record<string, { owner: string; docs: string; owners: string[]; wrote: string; behaviors?: string[] }>;
  scanTree: (root: string) => { files: Counts };
  docsTable: () => string;
  RATCHET_REL: string;
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_ROOT = path.resolve(__dirname, '../..');
const linter = new Linter({ configType: 'flat' });

function lint(code: string, relFile: string, ratchet: Counts = {}): Linter.LintMessage[] {
  return linter.verify(
    code,
    [
      {
        files: ['**/*.{ts,tsx,js,jsx}'],
        languageOptions: {
          parser: tsParser,
          parserOptions: { ecmaVersion: 'latest', sourceType: 'module', ecmaFeatures: { jsx: true } },
        },
        plugins: { acc: { rules: { 'no-hand-rolled-behavior': rule } } },
        rules: { 'acc/no-hand-rolled-behavior': ['error', { repoRoot: UI_ROOT, ratchet: { files: ratchet } }] },
      },
    ],
    { filename: path.join(UI_ROOT, relFile) },
  );
}

const FEATURE = 'src/features/sdk-demo/Widget.tsx';
const checksOf = (messages: Linter.LintMessage[]) => messages.map((m) => m.messageId);

describe('acc/no-hand-rolled-behavior', () => {
  describe('flags each hand-rolled behavior in a new product file', () => {
    const cases: ReadonlyArray<{ check: string; code: string }> = [
      { check: 'role-menu', code: 'export const A = () => <div role="menu"><div role="menuitem">Edit</div></div>;' },
      { check: 'role-listbox', code: 'export const A = () => <ul role="listbox"><li role="option">One</li></ul>;' },
      { check: 'role-tabs', code: "export const A = () => <div role={'tablist'}><button role=\"tab\">One</button></div>;" },
      { check: 'role-dialog', code: 'export const A = () => <div role="alertdialog" />;' },
      { check: 'role-tooltip', code: 'export const A = () => <span role="tooltip" />;' },
      { check: 'role-slider', code: "const props = { role: 'slider', tabIndex: 0 };\nexport const A = () => <div {...props} />;" },
      { check: 'role-grid', code: 'export const A = () => <div role="grid" />;' },
      { check: 'role-tree', code: 'export const A = () => <ul role="tree" />;' },
      { check: 'role-toolbar', code: 'export const A = () => <div role="toolbar" />;' },
      { check: 'focusable-separator', code: 'export const A = () => <div role="separator" tabIndex={0} />;' },
      { check: 'arrow-keys', code: "export const on = (e: KeyboardEvent) => { if (e.key === 'ArrowDown') go(); };\ndeclare const go: () => void;" },
      { check: 'arrow-keys', code: "export const on = (e: KeyboardEvent) => { switch (e.key) { case 'Home': break; } };" },
      { check: 'arrow-keys', code: "export const on = (e: KeyboardEvent) => ['ArrowLeft', 'ArrowRight'].includes(e.key);" },
      {
        check: 'arrow-keys',
        code: "const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };\nexport const on = (e: KeyboardEvent) => step[e.key];",
      },
      { check: 'global-listener', code: "window.addEventListener('keydown', () => {});" },
      { check: 'global-listener', code: "document.addEventListener('pointerdown', () => {}, true);" },
      { check: 'global-listener', code: "export const f = (el: HTMLElement) => el.ownerDocument.addEventListener('pointermove', () => {});" },
      {
        check: 'focus-trap',
        code: [
          'export const trap = (e: KeyboardEvent, el: HTMLElement) => {',
          "  if (e.key !== 'Tab') return;",
          "  const all = el.querySelectorAll<HTMLElement>('button, [tabindex]');",
          '  all[0]?.focus();',
          '};',
        ].join('\n'),
      },
      { check: 'web-storage', code: "export const v = localStorage.getItem('acc.x');" },
      { check: 'web-storage', code: "export const v = window.sessionStorage.getItem('acc.x');" },
      { check: 'raw-table', code: 'export const A = () => <table><tbody /></table>;' },
    ];
    for (const tc of cases) {
      it(`${tc.check}: ${tc.code.split('\n')[0].slice(0, 70)}`, () => {
        const messages = lint(tc.code, FEATURE);
        expect(checksOf(messages)).toContain(tc.check);
      });
    }
  });

  describe('reads one step past a literal', () => {
    const cases: ReadonlyArray<{ check: string; label: string; code: string }> = [
      {
        check: 'role-menu',
        label: 'a role through a constant',
        code: "const MENU = 'menu';\nconst ITEM = 'menuitem';\nexport const A = () => <ul role={MENU}><li role={ITEM}>Edit</li></ul>;",
      },
      { check: 'role-menu', label: 'a role through an object of roles', code: "const ROLES = { list: 'menu' } as const;\nexport const A = () => <ul role={ROLES.list} />;" },
      { check: 'role-menu', label: 'a role chosen by a condition', code: "export const A = ({ open }: { open: boolean }) => <ul role={open ? 'menu' : undefined} />;" },
      {
        check: 'arrow-keys',
        label: 'a key read kept in a variable',
        code: "export const on = (e: KeyboardEvent) => { const k = e.key; if (k === 'ArrowDown') go(); };\ndeclare const go: () => void;",
      },
      { check: 'arrow-keys', label: 'a key name through a constant', code: "const DOWN = 'ArrowDown';\nexport const on = (e: KeyboardEvent) => e.key === DOWN;" },
      { check: 'arrow-keys', label: "e.key.startsWith('Arrow')", code: "export const on = (e: KeyboardEvent) => e.key.startsWith('Arrow');" },
      { check: 'arrow-keys', label: 'a regex test of the key', code: 'export const on = (e: KeyboardEvent) => /^Arrow(Up|Down)$/.test(e.key);' },
      { check: 'arrow-keys', label: 'a keyCode', code: 'export const on = (e: KeyboardEvent) => e.keyCode === 40;' },
      { check: 'arrow-keys', label: 'a constant list of keys', code: "const NAV = ['ArrowUp', 'ArrowDown'];\nexport const on = (e: KeyboardEvent) => NAV.includes(e.key);" },
      { check: 'global-listener', label: 'an alias of the window', code: "const target: Window = window;\ntarget.addEventListener('keydown', () => {});" },
      { check: 'global-listener', label: 'keyup', code: "window.addEventListener('keyup', () => {});" },
      { check: 'global-listener', label: 'an event name through a constant', code: "const EVT = 'pointermove';\ndocument.addEventListener(EVT, () => {});" },
      { check: 'global-listener', label: 'a handler property', code: 'window.onkeydown = () => {};' },
      {
        check: 'web-storage',
        label: 'a computed storage key',
        code: "export const s = (window as unknown as Record<string, Storage>)['local' + 'Storage'];",
      },
      { check: 'web-storage', label: 'a computed member of the window', code: 'declare const name: string;\nexport const s = (window as unknown as Record<string, unknown>)[name];' },
      { check: 'web-storage', label: 'storage taken from the window', code: 'const { localStorage: ls } = window;\nexport const v = ls.getItem("k");' },
      {
        check: 'role-table',
        label: 'a table built from divs',
        code: 'export const A = () => <div role="table"><div role="row"><div role="columnheader">Agent</div></div></div>;',
      },
      {
        check: 'role-dialog',
        label: 'a role spread from a same-file object',
        code: "const DIALOG_PROPS = { 'aria-modal': true, role: 'dia' + 'log' };\nexport const A = () => <div {...DIALOG_PROPS} />;",
      },
      { check: 'role-menu', label: 'a role set on the DOM', code: "export const f = (el: HTMLElement) => el.setAttribute('role', 'menu');" },
      // Native dialog, element tag constants, and destructured key/document forms.
      { check: 'role-dialog', label: 'a native dialog element', code: 'export const A = () => <dialog open aria-modal="true" />;' },
      { check: 'role-dialog', label: 'a native dialog made on the DOM', code: "export const d = document.createElement('dialog');" },
      { check: 'raw-table', label: 'a table through a tag constant', code: "import type React from 'react';\nconst TableTag: React.ElementType = 'table';\nexport const A = () => <TableTag />;" },
      { check: 'role-menu', label: 'a role typed as AriaRole', code: "import type React from 'react';\nconst MENU_ROLE: React.AriaRole = 'menu';\nexport const A = () => <div role={MENU_ROLE} />;" },
      {
        check: 'arrow-keys',
        label: 'a key taken by destructuring',
        code: "export const on = (e: KeyboardEvent) => { const { key: pressedKey } = e; if (pressedKey === 'ArrowDown') go(); };\ndeclare const go: () => void;",
      },
      { check: 'arrow-keys', label: 'a key destructured in the parameters', code: "export const on = ({ key: k }: KeyboardEvent) => k === 'End';" },
      { check: 'arrow-keys', label: 'a computed key read', code: "export const on = (e: KeyboardEvent) => e['key'] === 'ArrowUp';" },
      { check: 'web-storage', label: 'a computed storage literal', code: "window['localStorage'].setItem('k', 'v');" },
      { check: 'global-listener', label: 'a document taken by destructuring', code: "export const f = (el: HTMLElement) => { const { ownerDocument: d } = el; d.addEventListener('keydown', () => {}); };" },
    ];
    for (const tc of cases) {
      it(`${tc.check}: ${tc.label}`, () => {
        expect(checksOf(lint(tc.code, FEATURE))).toContain(tc.check);
      });
    }

    it('a .jsx file is linted like a .tsx file', () => {
      expect(checksOf(lint('export const A = () => <div role="menu" />;', 'src/features/sdk-demo/Widget.jsx'))).toEqual(['role-menu']);
    });
  });

  describe('lints the SDK like product code, except the owner files of each check', () => {
    const menu = "export const on = (e: KeyboardEvent) => e.key === 'ArrowDown';\nexport const A = () => <div role=\"menu\" />;";
    for (const file of [
      'src/sdk/patterns/rev3probe/Menu.tsx',
      'src/sdk/gallery/demos/myMenu.demo.tsx',
      'src/sdk/docs/menu.tsx',
      'src/sdk/patterns/select/MyMenu.tsx',
      'src/sdk/react/useMenu.tsx',
      'src/sdk/core/popups/menuButton.tsx',
    ]) {
      it(`flags a hand-built menu in ${file}`, () => {
        expect(checksOf(lint(menu, file)).sort()).toEqual(['arrow-keys', 'role-menu']);
      });
    }
    it('allows each SDK owner its own check, and only that one', () => {
      const keys = "export const on = (e: KeyboardEvent) => e.key === 'ArrowDown';";
      expect(lint(keys, 'src/sdk/core/focus/newFocus.ts')).toEqual([]);
      expect(lint("window.addEventListener('pointermove', () => {});", 'src/sdk/core/popups/newLayer.ts')).toEqual([]);
      expect(lint("export const v = localStorage.getItem('k');", 'src/sdk/core/preferences/newStore.ts')).toEqual([]);
      expect(checksOf(lint(keys, 'src/sdk/react/useNew.ts'))).toEqual(['arrow-keys']);
      expect(checksOf(lint('export const A = () => <div role="menu" />;', 'src/sdk/core/focus/newFocus.tsx'))).toEqual(['role-menu']);
    });
    it('an owner file owns its check only', () => {
      expect(lint('export const A = () => <div role="listbox" />;', 'src/sdk/patterns/select/Select.tsx')).toEqual([]);
      expect(checksOf(lint('export const A = () => <div role="menu" />;', 'src/sdk/patterns/select/Select.tsx'))).toEqual(['role-menu']);
    });
  });

  describe('a role an SDK behavior leaves to its caller', () => {
    const roving = "import { useRovingFocus } from '../../sdk/react/useRovingFocus.ts';";
    it('passes a toolbar built on useRovingFocus', () => {
      expect(lint(`${roving}\nexport const A = () => { const r = useRovingFocus({}); return <div role="toolbar" {...r} />; };`, FEATURE)).toEqual([]);
    });
    it('still flags a toolbar that only imports it', () => {
      expect(checksOf(lint(`${roving}\nexport const A = () => <div role="toolbar" />;`, FEATURE))).toEqual(['role-toolbar']);
    });
    it('never passes a menu: a menu is the kit Menu, whatever behavior it uses', () => {
      expect(checksOf(lint(`${roving}\nexport const A = () => { const r = useRovingFocus({}); return <div role="menu" {...r} />; };`, FEATURE))).toEqual(['role-menu']);
    });
    it('passes a tree built on the SDK tree behaviors', () => {
      const code = "import { treeKeyAction } from '../../sdk/index.ts';\nexport const A = () => <div role=\"tree\" onKeyDown={(e) => treeKeyAction(e as never)} />;";
      expect(lint(code, FEATURE)).toEqual([]);
    });
  });

  it('teaches: every message names the owner, its docs page and the guards page', () => {
    const [m] = lint('export const A = () => <div role="menu" />;', FEATURE);
    expect(m.ruleId).toBe('acc/no-hand-rolled-behavior');
    expect(m.message).toContain('Hand-rolled behavior: a menu role written by hand');
    expect(m.message).toContain('the kit Menu (`src/ui/menu/Menu.tsx`');
    expect(m.message).toContain('read src/sdk/docs/popups.md');
    expect(m.message).toContain('Never add this file to eslint-rules/hand-rolled-ratchet.json');
    expect(m.message).toContain('stop and ask the owner (src/sdk/docs/guards.md)');
  });

  it('guards.md shows the table generated from CHECKS, so the page and the messages name one owner', () => {
    const page = fs.readFileSync(path.join(UI_ROOT, 'src/sdk/docs/guards.md'), 'utf8');
    expect(page, 'run: node eslint-rules/no-hand-rolled-behavior.cjs --write-docs').toContain(rule.docsTable());
    for (const [id, c] of Object.entries(rule.CHECKS)) expect(c.wrote.length, id).toBeGreaterThan(5);
  });

  it('names a docs page that exists for every check', () => {
    for (const [id, c] of Object.entries(rule.CHECKS)) {
      expect(fs.existsSync(path.join(UI_ROOT, c.docs)), `${id}: ${c.docs}`).toBe(true);
      for (const owner of c.owners) expect(fs.existsSync(path.join(UI_ROOT, owner)), `${id}: owner ${owner}`).toBe(true);
    }
    expect(fs.existsSync(path.join(UI_ROOT, 'src/sdk/docs/guards.md'))).toBe(true);
  });

  describe('allows the owners and the code that is not a hand-rolled behavior', () => {
    const allowed: ReadonlyArray<{ label: string; file: string; code: string }> = [
      { label: 'the SDK itself', file: 'src/sdk/patterns/select/Select.tsx', code: 'export const A = () => <div role="listbox" />;' },
      { label: 'the kit Menu owns the menu roles', file: 'src/ui/menu/Menu.tsx', code: 'export const A = () => <div role="menu" />;' },
      { label: 'the kit Dialog owns its trap', file: 'src/ui/overlays/Dialog.tsx', code: "window.addEventListener('keydown', () => {});" },
      { label: 'the kit storage store', file: 'src/ui/shared/prefStorage.ts', code: "export const v = localStorage.getItem('k');" },
      {
        label: 'a role prop on the kit MenuItem configures the owner',
        file: FEATURE,
        code: "import { MenuItem } from '../../ui/menu/MenuItem.tsx';\nexport const A = () => <MenuItem role=\"menuitemradio\" />;",
      },
      {
        // `popups.md` tells a caller to pass this role for a destructive question.
        label: 'a role prop on the kit FormDialog configures the owner',
        file: FEATURE,
        code: "import { FormDialog } from '../../platform/shared/fields.tsx';\nexport const A = () => <FormDialog role=\"alertdialog\" />;",
      },
      { label: 'a test file', file: 'src/features/sdk-demo/__tests__/Widget.test.tsx', code: 'export const A = () => <div role="menu" />;' },
      { label: 'a copy file of key names', file: 'src/copy/sdkPlatform.ts', code: "export const K = { ArrowUp: 'Up', ArrowDown: 'Down' };" },
      {
        label: 'a key-name map nobody reads by the pressed key',
        file: FEATURE,
        code: "export const LABELS = { ArrowUp: 'up', ArrowDown: 'down' };",
      },
      { label: 'a typeof feature test', file: FEATURE, code: "export const ok = typeof localStorage !== 'undefined';" },
      { label: 'a listener on an element', file: FEATURE, code: "export const f = (el: HTMLElement) => el.addEventListener('keydown', () => {});" },
      { label: 'a click listener on the document', file: FEATURE, code: "document.addEventListener('click', () => {});" },
      { label: 'a separator that is only a line', file: FEATURE, code: 'export const A = () => <div role="separator" />;' },
      { label: 'Escape and Enter keys', file: FEATURE, code: "export const on = (e: KeyboardEvent) => e.key === 'Escape' || e.key === 'Enter';" },
      { label: 'storage named in a comment or a string', file: FEATURE, code: "// localStorage\nexport const s = 'localStorage';" },
      { label: 'a row role on a native table row (the raw-table check owns it)', file: 'src/ui/shared/table/Rows.tsx', code: 'export const A = () => <tr role="row" />;' },
      { label: 'a literal index on the window', file: FEATURE, code: 'export const f = window[0];' },
      { label: 'a role the caller passes in', file: FEATURE, code: 'export const A = ({ role }: { role: string }) => <div role={role} />;' },
      { label: 'Tab and Escape through constants', file: FEATURE, code: "const ESC = 'Escape';\nexport const on = (e: KeyboardEvent) => e.key === ESC;" },
    ];
    for (const tc of allowed) {
      it(tc.label, () => {
        expect(lint(tc.code, tc.file)).toEqual([]);
      });
    }

    it('a role on a component that is not an owner is still flagged', () => {
      const code = "import { Card } from '../../ui/foundation/Card.tsx';\nexport const A = () => <Card role=\"dialog\" />;";
      expect(checksOf(lint(code, FEATURE))).toEqual(['role-dialog']);
    });
  });

  describe('the ratchet', () => {
    const two = "export const on = (e: KeyboardEvent) => e.key === 'ArrowUp' || e.key === 'ArrowDown';";
    it('passes a file at its count', () => {
      expect(lint(two, FEATURE, { [FEATURE]: { 'arrow-keys': 2 } })).toEqual([]);
    });
    it('passes a file below its count (a count may fall)', () => {
      expect(lint(two, FEATURE, { [FEATURE]: { 'arrow-keys': 5 } })).toEqual([]);
    });
    it('fails every site when a file goes over its count, and says by how much', () => {
      const messages = lint(two, FEATURE, { [FEATURE]: { 'arrow-keys': 1 } });
      expect(messages).toHaveLength(2);
      expect(messages[0].message).toContain('2 in this file, the ratchet allows 1');
    });
    it('fails a file that is not in the ratchet on its first use', () => {
      expect(checksOf(lint(two, FEATURE, { 'src/features/other/Other.tsx': { 'arrow-keys': 9 } }))).toEqual(['arrow-keys', 'arrow-keys']);
    });
    it('counts per check: a ratchet entry for one check does not cover another', () => {
      const code = `${two}\nexport const A = () => <table />;`;
      expect(checksOf(lint(code, FEATURE, { [FEATURE]: { 'arrow-keys': 2 } }))).toEqual(['raw-table']);
    });
  });

  describe('hand-rolled-ratchet.json', () => {
    const file = path.join(UI_ROOT, rule.RATCHET_REL);
    const ratchet = JSON.parse(fs.readFileSync(file, 'utf8')) as { files: Counts };
    const internalRatchet = loadInternalHandRolledRatchet();

    it('is sorted, and lists only real files with known checks and positive counts', () => {
      const keys = Object.keys(ratchet.files);
      expect(keys).toEqual([...keys].sort());
      const internalKeys = Object.keys(internalRatchet);
      expect(internalKeys).toEqual([...internalKeys].sort());
      for (const [f, checks] of Object.entries({ ...ratchet.files, ...internalRatchet })) {
        expect(fs.existsSync(path.join(UI_ROOT, f)), f).toBe(true);
        for (const [check, n] of Object.entries(checks)) {
          expect(Object.keys(rule.CHECKS), `${f}: ${check}`).toContain(check);
          expect(n, `${f}: ${check}`).toBeGreaterThan(0);
        }
      }
    });

    it('no file in the tree goes over its ratchet count', () => {
      const allRatchet: Counts = { ...ratchet.files, ...internalRatchet };
      const live = rule.scanTree(UI_ROOT).files;
      const over: string[] = [];
      for (const [f, checks] of Object.entries(live))
        for (const [check, n] of Object.entries(checks)) {
          const allowed = allRatchet[f]?.[check] ?? 0;
          if (n > allowed) over.push(`${f} ${check}: ${n} > ${allowed}`);
        }
      expect(over).toEqual([]);
    });
  });

  describe('every element factory and an array-held tag', () => {
    const factoryChecks = (code: string) => checksOf(lint(code, 'src/features/sdk-demo/Tags.tsx'));

    it('flags a raw table built through jsxs, jsxDEV, _jsx and _jsxs', () => {
      for (const factory of ['jsxs', 'jsxDEV', '_jsx', '_jsxs'])
        expect(factoryChecks(`import { ${factory.replace(/^_/, '')} as ${factory} } from 'react/jsx-runtime';\nexport const T = () => ${factory}('table', { children: [] });`), factory).toContain('raw-table');
    });

    it('flags a tag read from a same-file array by a literal index', () => {
      expect(factoryChecks("import { createElement } from 'react';\nconst TAGS = ['table', 'tr', 'td'] as const;\nexport const T = () => createElement(TAGS[0], null);")).toContain('raw-table');
      expect(factoryChecks("const ROLES = ['menu'] as const;\nexport const M = () => <div role={ROLES[0]} />;")).toContain('role-menu');
    });

    it('passes an array element that is no banned tag', () => {
      expect(factoryChecks("import { createElement } from 'react';\nconst TAGS = ['div', 'table'] as const;\nexport const T = () => createElement(TAGS[0], null);")).toEqual([]);
    });
  });

  describe('a key read through a helper, a bare global listener, a tuple tag', () => {
    const helperChecks = (code: string) => checksOf(lint(code, 'src/features/sdk-demo/Tags.tsx'));

    it('flags an arrow key compared in a helper that a handler passes the key to, by any parameter name', () => {
      expect(helperChecks("function moveStep(dir: string) { if (dir === 'ArrowDown') return 1; return 0; }\nexport const A = () => <div tabIndex={0} onKeyDown={(e) => moveStep(e.key)} />;")).toContain('arrow-keys');
      expect(helperChecks("const step = (k: string) => { switch (k) { case 'ArrowUp': return -1; default: return 0; } };\nexport const A = () => <div tabIndex={0} onKeyDown={(event) => step(event.key)} />;")).toContain('arrow-keys');
      expect(helperChecks("const nav = ['ArrowLeft', 'ArrowRight'];\nfunction inner(input: string) { return nav.includes(input); }\nfunction outer(d: string) { return inner(d); }\nexport const A = () => <div tabIndex={0} onKeyDown={(e) => outer(e.key)} />;")).toContain('arrow-keys');
    });

    it('passes a helper that compares the arrow names to a value that is no key read', () => {
      expect(helperChecks("function label(dir: string) { return dir === 'ArrowDown' ? 'down' : 'up'; }\nexport const A = ({ direction }: { direction: string }) => <span>{label(direction)}</span>;")).toEqual([]);
    });

    it('flags a bare addEventListener and a bare onkeydown for a global event, and passes a shadowed one', () => {
      expect(helperChecks("function onKey(e: KeyboardEvent) { return e.timeStamp; }\naddEventListener('keydown', onKey);\nexport const stop = () => removeEventListener('keydown', onKey);")).toEqual(['global-listener']);
      expect(helperChecks('onkeydown = () => {};\nexport const A = 1;')).toEqual(['global-listener']);
      expect(helperChecks("const addEventListener = (type: string, fn: () => void) => bus.on(type, fn);\ndeclare const bus: { on: (t: string, f: () => void) => void };\naddEventListener('keydown', () => {});\nexport const A = 1;")).toEqual([]);
      expect(helperChecks("addEventListener('message', () => {});\nexport const A = 1;")).toEqual([]);
    });

    it('flags a native dialog named through a const tuple and a variable', () => {
      expect(helperChecks("const TAGS = ['table', 'dialog'] as const;\nconst Dlg = TAGS[1];\nexport const D = () => <Dlg open />;")).toContain('role-dialog');
    });
  });
});
