#!/usr/bin/env node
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

'use strict';

/**
 * no-hand-rolled-behavior (`src/sdk/docs/guards.md`)
 *
 * Flags behaviors that an owner already provides, written by hand outside it: a composite widget role, a table built
 * from ARIA roles, a key handler that tests arrow keys, Home or End, a key, pointer, mouse or touch listener on the
 * window or the document, a focus trap loop, direct Web Storage access, and a raw `<table>`. The checks follow the
 * adoption counters of the SDK program's score harness.
 *
 * The rule reads one step past a literal: a role, key, event name or storage key through
 * a same-file constant, an object property or a string concatenation; a key read stored in a variable; an alias of
 * `window` or `document`; a computed member of the window; and a role in an object spread into an element.
 *
 * Allowed in the SDK's behavior layers (`src/sdk/core`, `react`, `testing`, `sound`) and in the owner files of each
 * check (`owners`, overridable per check; a pattern's own file is listed by name, so a new file under `src/sdk/` is
 * linted like product code). Code that exists today is listed in `eslint-rules/hand-rolled-ratchet.json`
 * with a count per file and check: a file may go down, never up, and a file that is not listed fails on its first use.
 * Every message names the owner and its docs page, because the message is what a developer's agent reads.
 *
 * Regenerate the ratchet from the tree (deliberate changes go through normal code review):
 *   node eslint-rules/no-hand-rolled-behavior.cjs --write-ratchet [--reason "<text>"]
 * The table in guards.md is generated from CHECKS:
 *   node eslint-rules/no-hand-rolled-behavior.cjs --write-docs
 */

const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');

const GUARDS_DOC = 'src/sdk/docs/guards.md';
const RATCHET_REL = 'eslint-rules/hand-rolled-ratchet.json';

function resolveAuthor(root) {
  try {
    const name = execFileSync('git', ['config', 'user.name'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (name) return name;
  } catch {
    // git unavailable or user.name unset
  }
  return String(process.env.GIT_AUTHOR_NAME || process.env.USER || process.env.USERNAME || 'unknown').trim() || 'unknown';
}

/**
 * The SDK's behavior layers. A role prop on a component imported from them configures an owner. They are not exempt as a
 * whole: each check names its SDK owner files and folders, so a hand-built menu in a new
 * `src/sdk/react/` file fails like one in a product folder.
 */
const SDK_LAYERS = ['src/sdk/core/', 'src/sdk/react/', 'src/sdk/testing/', 'src/sdk/sound/'];
/** The SDK barrels: a role prop on a component imported from them configures an owner. */
const SDK_BARRELS = ['src/sdk/index.ts', 'src/sdk/patterns/index.ts', 'src/sdk/react/index.ts', 'src/sdk/core/index.ts'];

/**
 * Each check: what it flags, what a developer wrote (the guards.md table), the owner to use, its docs page, and the
 * files that own the behavior (paths relative to ui/: a trailing `/` covers a folder). The SDK layers above are always
 * allowed; pattern files are named one by one. `behaviors` names the SDK functions a role is written for: the SDK's
 * focus, list, tree, grid and resize behaviors leave the role to the caller (APG style), so a file that imports one
 * from the SDK and calls it is built on the owner for that check.
 */
const CHECKS = {
  'role-menu': {
    what: 'a menu role written by hand',
    wrote: '`role="menu"`, `menubar`, `menuitem`, `menuitemcheckbox`, `menuitemradio`',
    owner: 'the kit Menu (`src/ui/menu/Menu.tsx`, `MenuItem`, documented in `src/ui/menu/README.md`) or `MoreMenu`; a value picker is a select, not a menu',
    docs: 'src/sdk/docs/popups.md',
    owners: ['src/ui/menu/'],
  },
  'role-listbox': {
    what: 'a listbox, option or combobox role written by hand',
    wrote: '`role="listbox"`, `option`, `combobox`',
    owner: 'the select pattern (`Select` in `src/sdk/patterns/select/Select.tsx`; in product code `PillSelect` or `RangeMenu`), or `useListbox` / `createListbox` from the SDK',
    docs: 'src/sdk/docs/patterns-select.md',
    // The kit Menu's search field is a combobox over its rows (`MenuSearchField`).
    owners: [
      'src/sdk/patterns/select/Select.tsx',
      'src/sdk/patterns/select/SelectPopup.tsx',
      'src/sdk/patterns/select/useSelect.ts',
      'src/sdk/react/useListbox.ts',
      'src/sdk/react/useSelect.ts',
      'src/ui/menu/',
    ],
    behaviors: ['useListbox', 'createListbox', 'bindScrollPicker', 'useSelect'],
  },
  'role-tabs': {
    what: 'a tablist or tab role written by hand',
    wrote: '`role="tablist"`, `tab`',
    owner: '`SubTabs` (`src/platform/shared/SubTabs.tsx`) for page tabs, `TabStrip` for the canvas strip, or `useRovingFocus`',
    docs: 'src/sdk/docs/focus.md',
    owners: ['src/platform/shared/SubTabs.tsx', 'src/ui/shared/canvas/TabStrip.tsx', 'src/sdk/patterns/panel/Panel.tsx'],
    behaviors: ['useRovingFocus', 'createRovingFocus'],
  },
  'role-dialog': {
    what: 'a dialog or alertdialog role written by hand',
    wrote: '`role="dialog"`, `alertdialog`, a native `<dialog>`',
    owner: 'the kit `Dialog` or `Sheet` (`src/ui/overlays/`), built on `dialogPreset` and `createModal`; a hover card is `HoverCard`',
    docs: 'src/sdk/docs/popups.md',
    // `fields.tsx` holds `FormDialog`, the kit Dialog as the product frames it: a caller passes it `role="alertdialog"`
    // for a destructive question (`src/sdk/docs/popups.md`).
    owners: ['src/ui/overlays/', 'src/sdk/patterns/hover-card/HoverCard.tsx', 'src/sdk/core/popups/presets.ts', 'src/platform/shared/fields.tsx'],
  },
  'role-tooltip': {
    what: 'a tooltip role written by hand',
    wrote: '`role="tooltip"`',
    owner: 'the kit `Tooltip` (`src/ui/tooltip/Tooltip.tsx`), or the hover card pattern (`HoverCard`) for a card',
    docs: 'src/sdk/docs/patterns-hover-card.md',
    owners: ['src/ui/tooltip/', 'src/sdk/core/popups/presets.ts'],
  },
  'role-slider': {
    what: 'a slider role written by hand',
    wrote: '`role="slider"`',
    owner: 'the kit `Slider` (`src/ui/switches-controls/Slider.tsx`), or `Split` / `useResize` for a resize edge',
    docs: 'src/sdk/docs/direct-manipulation.md',
    owners: ['src/ui/switches-controls/Slider.tsx', 'src/sdk/core/manipulation/'],
    behaviors: ['useResize', 'createResize'],
  },
  'role-grid': {
    what: 'a grid role written by hand',
    wrote: '`role="grid"`, `treegrid`',
    owner: 'the table pattern (`src/sdk/patterns/table/`), or `useGridFocus` for a grid of cards',
    docs: 'src/sdk/docs/patterns-table.md',
    owners: ['src/ui/shared/table/', 'src/ui/data-display/', 'src/sdk/patterns/table/Table.tsx'],
    behaviors: ['useGridFocus', 'createGridFocus', 'createCellRange'],
  },
  'role-table': {
    what: 'a table built from ARIA roles',
    wrote: '`role="table"`, `row`, `rowgroup`, `columnheader`, `rowheader`, `cell`, `gridcell` on an element',
    owner: 'the table pattern (`src/sdk/patterns/table/`, `Table` from `src/sdk/index.ts`)',
    docs: 'src/sdk/docs/patterns-table.md',
    owners: ['src/ui/shared/table/', 'src/ui/data-display/', 'src/sdk/patterns/table/Table.tsx'],
    // The rows and cells of a grid built on the grid focus owner.
    behaviors: ['useGridFocus', 'createGridFocus', 'createCellRange'],
  },
  'role-tree': {
    what: 'a tree role written by hand',
    wrote: '`role="tree"`, `treeitem`',
    owner: 'the SDK tree behaviors (`treeKeyAction`, `treeFocusTarget`)',
    docs: 'src/sdk/docs/trees.md',
    owners: [],
    behaviors: ['treeKeyAction', 'treeFocusTarget', 'treeItemAttrs', 'treeRovingMove', 'createTreeCollection'],
  },
  'role-toolbar': {
    what: 'a toolbar role written by hand',
    wrote: '`role="toolbar"`',
    owner: '`ChipGroup` (`src/ui/foundation/chips/ChipGroup.tsx`) or `useRovingFocus`',
    docs: 'src/sdk/docs/focus.md',
    owners: ['src/ui/foundation/chips/'],
    behaviors: ['useRovingFocus', 'createRovingFocus'],
  },
  'focusable-separator': {
    what: 'a focusable separator (a resize edge) written by hand',
    wrote: '`role="separator"` with `tabIndex` or `aria-valuenow` (a resize edge)',
    owner: 'the split pattern (`Split` in `src/sdk/patterns/split/Split.tsx`) for two panes, or `useResize` / `createResize` from the SDK for one edge',
    docs: 'src/sdk/docs/patterns-split.md',
    owners: ['src/sdk/patterns/split/Split.tsx', 'src/sdk/core/manipulation/'],
    behaviors: ['useResize', 'createResize'],
  },
  'arrow-keys': {
    what: 'a key handler that tests arrow keys, Home or End',
    wrote: "A key handler that tests arrow keys, Home or End (also through a constant, `startsWith('Arrow')` or `keyCode`)",
    owner: '`useRovingFocus` (one Tab stop, arrows, Home, End, typeahead) or `useGridFocus` for two dimensions',
    docs: 'src/sdk/docs/focus.md',
    owners: [
      'src/ui/menu/',
      'src/ui/switches-controls/Slider.tsx',
      'src/ui/shared/table/',
      'src/ui/overlays/',
      'src/sdk/patterns/card-stack/CardStack.tsx',
      // The SDK's key owners: focus, lists, drag, manipulation, selection, text and trees, the select hook, the test input.
      'src/sdk/core/focus/',
      'src/sdk/core/lists/',
      'src/sdk/core/drag/',
      'src/sdk/core/manipulation/',
      'src/sdk/core/selection/',
      'src/sdk/core/text/',
      'src/sdk/core/trees/',
      'src/sdk/react/useSelect.ts',
      'src/sdk/testing/input.ts',
    ],
  },
  'global-listener': {
    what: 'a key, pointer, mouse or touch listener on the window or the document',
    wrote: 'A `keydown`, `keyup`, pointer, mouse or touch listener on `window` or `document` (or an alias of them)',
    owner:
      '`bindShortcuts` for keys, `usePopup` / `bindLayer` for outside-press dismiss, `useDrag` / `bindDrag` or `useResize` for a pointer drag',
    docs: 'src/sdk/docs/platform.md',
    // The kit Slider owns its thumb drag, as it owns its arrow keys.
    owners: [
      'src/ui/menu/',
      'src/ui/overlays/',
      'src/ui/tooltip/',
      'src/sdk/patterns/toast/Toast.tsx',
      'src/ui/switches-controls/Slider.tsx',
      // The SDK's listener owners: popups and layers, drag, input source, lists, selection.
      'src/sdk/core/popups/',
      'src/sdk/core/drag/',
      'src/sdk/core/kernel/inputSource.ts',
      'src/sdk/core/lists/',
      'src/sdk/core/selection/',
    ],
  },
  'focus-trap': {
    what: 'a hand-built focus trap (a Tab key loop over focusable elements)',
    wrote: 'A Tab key loop over focusable elements (a focus trap)',
    owner: 'the kit `Dialog` or `Sheet`, or `createModal` / `trapFocus` from the SDK',
    docs: 'src/sdk/docs/popups.md',
    owners: ['src/ui/overlays/', 'src/sdk/patterns/toast/Toast.tsx', 'src/sdk/core/popups/'],
  },
  'web-storage': {
    what: 'direct localStorage or sessionStorage access',
    wrote: '`localStorage` or `sessionStorage`, also as a computed member of `window`',
    owner:
      "`readStored` / `writeStored` (`src/platform/storage/webStorage.ts`), `createStoredState`, `persistedChoice`, or the SDK's `createLocalStorage` / `createSessionStorage` (none of them throw)",
    docs: 'src/sdk/docs/platform.md',
    owners: [
      // The product's storage owners: `storedState`, `webStorage` and the kit stores below.
      'src/platform/storage/',
      'src/ui/shared/prefStorage.ts',
      'src/ui/shared/persistedChoice.ts',
      'src/platform/core/storageMigration.ts',
      'src/platform/core/bootStorageMigration.ts',
      // The SDK's storage owner, and the kernel and popup modules that read a debug or session flag through it.
      'src/sdk/core/preferences/',
      'src/sdk/core/kernel/',
      'src/sdk/core/popups/',
      'src/sdk/core/drag/bindDrag.ts',
      'src/sdk/core/text/inputHistory.ts',
    ],
  },
  'raw-table': {
    what: 'a raw <table>',
    wrote: 'A raw `<table>`, also through a tag constant or `createElement`',
    owner: 'the table pattern (`src/sdk/patterns/table/`, `Table` from `src/sdk/index.ts`)',
    docs: 'src/sdk/docs/patterns-table.md',
    // MarkdownLite draws the tables inside agent-written markdown: content, not a data table of the product.
    owners: ['src/ui/shared/table/', 'src/ui/data-display/', 'src/ui/shared/conversation/MarkdownLite.tsx', 'src/sdk/patterns/table/Table.tsx'],
  },
};

const ROLE_CHECK = {
  menu: 'role-menu',
  menubar: 'role-menu',
  menuitem: 'role-menu',
  menuitemcheckbox: 'role-menu',
  menuitemradio: 'role-menu',
  listbox: 'role-listbox',
  option: 'role-listbox',
  combobox: 'role-listbox',
  tablist: 'role-tabs',
  tab: 'role-tabs',
  dialog: 'role-dialog',
  alertdialog: 'role-dialog',
  tooltip: 'role-tooltip',
  slider: 'role-slider',
  grid: 'role-grid',
  treegrid: 'role-grid',
  table: 'role-table',
  row: 'role-table',
  rowgroup: 'role-table',
  columnheader: 'role-table',
  rowheader: 'role-table',
  cell: 'role-table',
  gridcell: 'role-table',
  tree: 'role-tree',
  treeitem: 'role-tree',
  toolbar: 'role-toolbar',
};
/** Native table elements: their table roles are the `raw-table` check's. */
const TABLE_TAGS = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption', 'colgroup', 'col']);

const NAV_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);
/** A string or regex that picks out arrow keys, Home or End (`startsWith('Arrow')`, `/^Arrow/`, `/Home|End/`). */
const NAV_KEY_PART = /Arrow|^(Home|End)$|Home\|End|End\|Home/;
/** `keyCode` / `which` of the arrows, Home and End. */
const NAV_KEY_CODES = new Set([35, 36, 37, 38, 39, 40]);
const GLOBAL_EVENTS = new Set([
  'keydown',
  'keyup',
  'keypress',
  'pointermove',
  'pointerdown',
  'pointerup',
  'mousemove',
  'mousedown',
  'mouseup',
  'touchstart',
  'touchmove',
]);
const GLOBAL_HANDLER_PROPS = new Set([...GLOBAL_EVENTS].map((e) => `on${e}`));
const STORAGE = new Set(['localStorage', 'sessionStorage']);
const FOCUSABLE_QUERY =
  /querySelectorAll[\s\S]{0,200}?(button|a\[href\]|input|textarea|select|\[tabindex|tabindex)|\bFOCUSABLE\w*|\b(focusables?\w*|tabStops\w*|getFocusable\w*|tabbables?\w*)\b/i;
const FOCUS_CALL = /\.focus\(|\bfocus(?:Stop|Item|Element|Next|First|Last)\w*\(/;

/** Copy files hold words, never behavior (key names for shortcut labels live there). */
const isCopyFile = (rel) => rel === 'src/copy.ts' || rel.startsWith('src/copy/');
const isTestFile = (rel) => /(^|\/)__tests__\//.test(rel) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(rel);
const covers = (globs, rel) => globs.some((g) => (g.endsWith('/') ? rel.startsWith(g) : rel === g));

/** The bare functions that build an element from a tag string (`jsxs` and the rest). */
const ELEMENT_FACTORIES = new Set(['createElement', 'h', 'jsx', 'jsxs', 'jsxDEV', '_jsx', '_jsxs', '_jsxDEV']);

function messageOf(check, extra) {
  const c = CHECKS[check];
  return `Hand-rolled behavior: ${c.what}${extra ? ` (${extra})` : ''}. Use ${c.owner}; read ${c.docs}. Never add this file to ${RATCHET_REL} or raise its count to pass, and never edit a guard file: move the code onto the owner, or stop and ask the owner (${GUARDS_DOC}).`;
}

// ------------------------------------------------------------------------------------------------- AST helpers

const WRAPPERS = new Set(['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'ChainExpression', 'JSXExpressionContainer', 'TSTypeAssertion']);
const unwrapTs = (node) => {
  while (node && WRAPPERS.has(node.type)) node = node.expression;
  return node;
};

/**
 * A resolver bound to one file: it follows an identifier to the initializer of its `const` (or of a `let` / `var` that
 * is never written again) in the file's scopes, so `const MENU = 'menu'; role={MENU}` reads as `role="menu"`.
 */
function makeResolver(sourceCode) {
  const variableOf = (name, at) => {
    let scope;
    try {
      scope = sourceCode.getScope(at);
    } catch {
      return null;
    }
    for (; scope; scope = scope.upper) {
      const v = scope.set.get(name);
      if (v) return v;
    }
    return null;
  };
  const initOfName = (name, at) => {
    const v = variableOf(name, at);
    const def = v && v.defs[0];
    if (!def || def.type !== 'Variable' || def.node.type !== 'VariableDeclarator' || def.node.id.type !== 'Identifier' || !def.node.init) return null;
    const writes = v.references.filter((r) => r.isWrite() && r.identifier !== def.node.id);
    return def.parent.kind === 'const' || writes.length === 0 ? def.node.init : null;
  };
  const initOf = (id) => initOfName(id.name, id);
  /** The function and position of a plain parameter `id` names, or null. */
  const paramOf = (id) => {
    const v = variableOf(id.name, id);
    const def = v && v.defs[0];
    if (!def || def.type !== 'Parameter' || !def.node || !Array.isArray(def.node.params)) return null;
    let p = def.name;
    while (p.parent && p.parent.type === 'AssignmentPattern') p = p.parent;
    const index = def.node.params.indexOf(p);
    return index < 0 ? null : { fn: def.node, index };
  };
  /** The same-file function a call names: a declaration, or a `const` arrow or function expression. */
  const functionOf = (callee) => {
    if (!callee || callee.type !== 'Identifier') return null;
    const v = variableOf(callee.name, callee);
    const def = v && v.defs[0];
    if (!def) return null;
    if (def.type === 'FunctionName') return def.node;
    if (def.type === 'Variable' && def.node.init && /^(ArrowFunctionExpression|FunctionExpression)$/.test(def.node.init.type)) return def.node.init;
    return null;
  };
  /** Per function, the parameter positions that receive a key read at some call in the file (filled by `learnKeyParams`). */
  const keyParams = new Map();
  /** Walks the file's calls to a same-file function and records each parameter a key read is passed to, to a fixpoint. */
  const learnKeyParams = (program) => {
    const calls = [];
    const walk = (n) => {
      if (!n || typeof n.type !== 'string') return;
      if (n.type === 'CallExpression') calls.push(n);
      for (const k of Object.keys(n)) {
        if (k === 'parent' || k === 'loc' || k === 'range' || k === 'tokens' || k === 'comments') continue;
        const c = n[k];
        if (Array.isArray(c)) c.forEach(walk);
        else if (c && typeof c.type === 'string') walk(c);
      }
    };
    walk(program);
    const targets = calls.map((c) => ({ c, fn: functionOf(unwrapTs(c.callee)) })).filter((t) => t.fn);
    for (let round = 0, grew = true; grew && round < 4; round++) {
      grew = false;
      for (const { c, fn } of targets)
        c.arguments.forEach((arg, i) => {
          if (arg.type === 'SpreadElement' || (keyParams.get(fn) && keyParams.get(fn).has(i)) || !isKeyRead(arg)) return;
          if (!keyParams.has(fn)) keyParams.set(fn, new Set());
          keyParams.get(fn).add(i);
          grew = true;
        });
    }
  };
  /**
   * The property a destructured name was taken from: `const { key: k } = e` and `({ key: k }) =>` give 'key', with the
   * object it came from (null for a parameter).
   */
  const destructuredFrom = (id) => {
    const v = variableOf(id.name, id);
    const def = v && v.defs[0];
    if (!def || !def.name) return null;
    let node = def.name;
    while (node.parent && node.parent.type === 'AssignmentPattern') node = node.parent;
    const prop = node.parent;
    if (!prop || prop.type !== 'Property' || prop.value !== node || !prop.parent || prop.parent.type !== 'ObjectPattern') return null;
    const key = prop.computed ? null : prop.key.type === 'Identifier' ? prop.key.name : prop.key.type === 'Literal' ? String(prop.key.value) : null;
    return key ? { key, from: def.node.type === 'VariableDeclarator' ? def.node.init : null } : null;
  };

  const propName = (p, depth = 0) => {
    if (p.computed) return strings(p.key, depth + 1)[0] ?? null;
    if (p.key.type === 'Identifier') return p.key.name;
    if (p.key.type === 'Literal') return String(p.key.value);
    return null;
  };

  /** The object literal an expression names (`const ROLES = { menu: 'menu' }`). */
  const objectOf = (node, depth = 0) => {
    node = unwrapTs(node);
    if (!node || depth > 6) return null;
    if (node.type === 'ObjectExpression') return node;
    if (node.type === 'Identifier') {
      const init = initOf(node);
      return init ? objectOf(init, depth + 1) : null;
    }
    return null;
  };

  /** The strings an expression can be: literals, templates and `+` of them, constants, `OBJ.key`, `a ? 'x' : 'y'`. */
  function strings(node, depth = 0) {
    node = unwrapTs(node);
    if (!node || depth > 6) return [];
    switch (node.type) {
      case 'Literal':
        return typeof node.value === 'string' ? [node.value] : [];
      case 'TemplateLiteral': {
        let acc = [''];
        node.quasis.forEach((q, i) => {
          acc = acc.map((a) => a + q.value.cooked);
          if (i < node.expressions.length) {
            const parts = strings(node.expressions[i], depth + 1);
            acc = parts.length ? acc.flatMap((a) => parts.map((p) => a + p)) : [];
          }
        });
        return acc;
      }
      case 'BinaryExpression': {
        if (node.operator !== '+') return [];
        const l = strings(node.left, depth + 1);
        const r = strings(node.right, depth + 1);
        return l.flatMap((a) => r.map((b) => a + b));
      }
      case 'ConditionalExpression':
        return [...strings(node.consequent, depth + 1), ...strings(node.alternate, depth + 1)];
      case 'LogicalExpression':
        return [...strings(node.left, depth + 1), ...strings(node.right, depth + 1)];
      case 'Identifier': {
        const init = initOf(node);
        return init ? strings(init, depth + 1) : [];
      }
      case 'MemberExpression': {
        // `TAGS[0]` of a same-file array constant.
        const index = node.computed ? unwrapTs(node.property) : null;
        if (index && index.type === 'Literal' && typeof index.value === 'number') {
          const el = arrayOf(node.object, depth + 1)[index.value];
          if (el) return strings(el, depth + 1);
        }
        const obj = objectOf(node.object, depth + 1);
        const key = node.computed ? strings(node.property, depth + 1)[0] : node.property.type === 'Identifier' ? node.property.name : null;
        if (!obj || key == null) return [];
        for (const p of obj.properties) if (p.type === 'Property' && propName(p, depth + 1) === key) return strings(p.value, depth + 1);
        return [];
      }
      default:
        return [];
    }
  }

  /** The elements of an array an expression names (`const NAV = ['ArrowUp']`, `new Set(NAV)`). */
  const arrayOf = (node, depth = 0) => {
    node = unwrapTs(node);
    if (!node || depth > 6) return [];
    if (node.type === 'ArrayExpression')
      return node.elements.filter(Boolean).flatMap((e) => (e.type === 'SpreadElement' ? arrayOf(e.argument, depth + 1) : [e]));
    if (node.type === 'NewExpression' && node.arguments[0]) return arrayOf(node.arguments[0], depth + 1);
    if (node.type === 'Identifier') {
      const init = initOf(node);
      return init ? arrayOf(init, depth + 1) : [];
    }
    return [];
  };

  /** `e.key`, `event.code`, `key`, `code`, and a variable that holds one (`const k = e.key`). */
  const isKeyRead = (node, depth = 0) => {
    node = unwrapTs(node);
    if (!node || depth > 4) return false;
    if (node.type === 'MemberExpression') {
      const p = node.computed ? strings(node.property)[0] : node.property.type === 'Identifier' ? node.property.name : null;
      return p === 'key' || p === 'code';
    }
    if (
      node.type === 'CallExpression' &&
      node.callee.type === 'MemberExpression' &&
      !node.callee.computed &&
      node.callee.property.type === 'Identifier' &&
      /^(toLowerCase|toUpperCase|trim)$/.test(node.callee.property.name)
    )
      return isKeyRead(node.callee.object, depth + 1);
    if (node.type !== 'Identifier') return false;
    if (/^(key|code|keyName|pressed)$/.test(node.name)) return true;
    // A parameter of any name that a same-file call passes a key read (`moveStep(e.key)`).
    const param = paramOf(node);
    if (param && keyParams.has(param.fn) && keyParams.get(param.fn).has(param.index)) return true;
    const from = destructuredFrom(node);
    if (from) return from.key === 'key' || from.key === 'code';
    const init = initOf(node);
    return init ? isKeyRead(init, depth + 1) : false;
  };

  /** `e.keyCode` / `e.which`. */
  const isKeyCodeRead = (node) => {
    node = unwrapTs(node);
    return !!node && node.type === 'MemberExpression' && !node.computed && node.property.type === 'Identifier' && /^(keyCode|which)$/.test(node.property.name);
  };

  /** `window`, `document`, `globalThis`, `self`, `x.ownerDocument`, `x.defaultView`, `document.body`, and aliases. */
  const isGlobalTarget = (node, depth = 0) => {
    node = unwrapTs(node);
    if (!node || depth > 4) return false;
    if (node.type === 'Identifier') {
      if (/^(window|document|globalThis|self|doc|ownerDocument|win)$/.test(node.name)) return true;
      const from = destructuredFrom(node);
      if (from) return /^(document|ownerDocument|defaultView|window|body|documentElement)$/.test(from.key);
      const init = initOf(node);
      return init ? isGlobalTarget(init, depth + 1) : false;
    }
    if (node.type === 'ConditionalExpression') return isGlobalTarget(node.consequent, depth + 1) || isGlobalTarget(node.alternate, depth + 1);
    if (node.type === 'LogicalExpression') return isGlobalTarget(node.left, depth + 1) || isGlobalTarget(node.right, depth + 1);
    if (node.type === 'MemberExpression' && !node.computed && node.property.type === 'Identifier') {
      const p = node.property.name;
      if (p === 'ownerDocument' || p === 'defaultView') return true;
      if (/^(body|documentElement|document|window|top|parent|self|frames)$/.test(p) && isGlobalTarget(node.object, depth + 1)) return true;
    }
    return false;
  };

  /** `window`, `globalThis`, `self` (and aliases): where Web Storage lives. */
  const isWindow = (node, depth = 0) => {
    node = unwrapTs(node);
    if (!node || depth > 4) return false;
    if (node.type === 'Identifier') {
      if (/^(window|globalThis|self|win)$/.test(node.name)) return true;
      const init = initOf(node);
      return init ? isWindow(init, depth + 1) : false;
    }
    if (node.type === 'MemberExpression' && !node.computed && node.property.type === 'Identifier')
      return node.property.name === 'defaultView' || (/^(window|top|parent|self)$/.test(node.property.name) && isWindow(node.object, depth + 1));
    return false;
  };

  /** The tag an element stands for: `<table>`, or `<Tag>` with `const Tag = 'table'`. */
  const tagOf = (nameNode, at) => {
    if (nameNode.type !== 'JSXIdentifier') return '';
    if (/^[a-z]/.test(nameNode.name)) return nameNode.name;
    const init = initOfName(nameNode.name, at);
    return (init && strings(init)[0]) || '';
  };

  return { strings, arrayOf, propName, isKeyRead, isKeyCodeRead, isGlobalTarget, isWindow, tagOf, destructuredFrom, learnKeyParams, variableOf };
}

function jsxAttr(opening, name) {
  for (const a of opening.attributes) if (a.type === 'JSXAttribute' && a.name && a.name.name === name) return a;
  return null;
}

/** The files a check allows: its owners. */
const allowedFor = (owners, rel) => covers(owners, rel);

// --------------------------------------------------------------------------------------------------- the rule

const rule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow behaviors an owner provides (composite roles, ARIA tables, arrow-key handlers, global listeners, focus traps, Web Storage, raw tables) outside the SDK layers and the owners; existing sites are ratcheted.',
    },
    schema: [
      {
        type: 'object',
        properties: {
          repoRoot: { type: 'string' },
          ratchet: { type: 'object' },
          owners: { type: 'object', additionalProperties: { type: 'array', items: { type: 'string' } } },
          checkTests: { type: 'boolean' },
        },
        additionalProperties: false,
      },
    ],
    messages: Object.fromEntries(Object.keys(CHECKS).map((id) => [id, '{{text}}'])),
  },

  create(context) {
    const opts = context.options[0] || {};
    const repoRoot = opts.repoRoot || context.cwd || process.cwd();
    const filename = context.filename || context.getFilename();
    const rel = path.relative(repoRoot, filename).split(path.sep).join('/');
    if (rel.startsWith('..') || !rel.startsWith('src/') || isCopyFile(rel)) return {};
    if (!opts.checkTests && isTestFile(rel)) return {};

    const ownersOf = (check) => (opts.owners && opts.owners[check]) || CHECKS[check].owners;
    const ratchetFiles = (opts.ratchet && (opts.ratchet.files || opts.ratchet)) || {};
    const allowed = ratchetFiles[rel] || {};
    const sourceCode = context.sourceCode || context.getSourceCode();
    const R = makeResolver(sourceCode);
    const found = {};
    const hit = (check, node, extra) => {
      if (allowedFor(ownersOf(check), rel)) return;
      (found[check] ||= []).push({ node, extra });
    };
    const roleHit = (value, node, how) => {
      if (ROLE_CHECK[value]) hit(ROLE_CHECK[value], node, `${how}"${value}"`);
    };

    const keyCompare = (lit, other, node) => {
      if (R.isKeyRead(other)) for (const k of R.strings(lit)) if (NAV_KEYS.has(k)) hit('arrow-keys', node, `'${k}'`);
      const n = unwrapTs(lit);
      if (n && n.type === 'Literal' && typeof n.value === 'number' && NAV_KEY_CODES.has(n.value) && R.isKeyCodeRead(other))
        hit('arrow-keys', node, `keyCode ${n.value}`);
    };
    const tabTests = [];
    const keyMaps = [];
    let readsKeyByIndex = false;
    const kitNames = new Set();
    const sdkNames = new Map();
    const called = new Set();
    const relDir = path.posix.dirname(rel);
    /**
     * A role passed as a prop to a component imported from an owner (any check's owner files, the SDK layers or
     * barrels) configures that owner (`<MenuItem role="menuitemradio">`); it is not hand-rolled. A role on an HTML
     * element, on a component defined in the file, or on any other component (`<Card role="dialog">`) is.
     */
    const ownerGlobs = [...SDK_LAYERS, ...SDK_BARRELS, ...Object.keys(CHECKS).flatMap(ownersOf)];
    const fromKit = (spec) => {
      let target = null;
      if (spec.startsWith('.')) target = path.posix.normalize(path.posix.join(relDir, spec));
      else if (spec.startsWith('@/src/')) target = spec.slice(2);
      if (!target) return false;
      const bare = target.replace(/\.(tsx?|jsx?)$/, '');
      return ownerGlobs.some((g) => (g.endsWith('/') ? target.startsWith(g) : bare === g.replace(/\.(tsx?|jsx?)$/, '')));
    };
    const sdkGlobs = [...SDK_LAYERS, ...SDK_BARRELS];
    const fromSdk = (spec) => {
      const target = spec.startsWith('.') ? path.posix.normalize(path.posix.join(relDir, spec)) : spec.startsWith('@/src/') ? spec.slice(2) : null;
      return !!target && sdkGlobs.some((g) => (g.endsWith('/') ? target.startsWith(g) : target.replace(/\.(tsx?|jsx?)$/, '') === g.replace(/\.(tsx?|jsx?)$/, '')));
    };
    const elementName = (n) => (n.type === 'JSXIdentifier' ? n.name : n.type === 'JSXMemberExpression' ? elementName(n.object) : '');

    /** A bare global name (`addEventListener`, `onkeydown`) that no declaration in the file shadows. */
    const bareGlobal = (id) => {
      const v = R.variableOf(id.name, id);
      return !v || v.defs.length === 0;
    };

    return {
      Program(node) {
        R.learnKeyParams(node);
      },
      ImportDeclaration(node) {
        if (typeof node.source.value !== 'string' || !fromKit(node.source.value)) return;
        for (const sp of node.specifiers) kitNames.add(sp.local.name);
        if (fromSdk(node.source.value)) for (const sp of node.specifiers) if (sp.type === 'ImportSpecifier') sdkNames.set(sp.imported.name ?? sp.imported.value, sp.local.name);
      },
      JSXOpeningElement(node) {
        const name = elementName(node.name);
        const tag = R.tagOf(node.name, node);
        if (tag === 'table') hit('raw-table', node, name === 'table' ? '' : `<${name}> is a table`);
        if (tag === 'dialog') hit('role-dialog', node, name === 'dialog' ? 'a native <dialog>' : `<${name}> is a native <dialog>`);
        const role = jsxAttr(node, 'role');
        if (!role || !role.value) return;
        if (/^[A-Z]/.test(name) && kitNames.has(name)) return;
        for (const value of R.strings(role.value)) {
          if (ROLE_CHECK[value] === 'role-table' && TABLE_TAGS.has(name)) continue;
          if (ROLE_CHECK[value]) roleHit(value, role, 'role=');
          else if (value === 'separator' && (jsxAttr(node, 'tabIndex') || jsxAttr(node, 'aria-valuenow')))
            hit('focusable-separator', role, 'role="separator" with tabIndex or aria-valuenow');
        }
      },
      Property(node) {
        // { role: 'menu' } in any object: props spread into an element, createElement, a props table.
        if (node.parent.type !== 'ObjectExpression' || R.propName(node) !== 'role') return;
        for (const value of R.strings(node.value)) {
          if (ROLE_CHECK[value]) roleHit(value, node, 'role: ');
          else if (value === 'separator') {
            const focusable = node.parent.properties.some((p) => p.type === 'Property' && /^(tabIndex|aria-valuenow)$/.test(R.propName(p) || ''));
            if (focusable) hit('focusable-separator', node, "role: 'separator' with tabIndex");
          }
        }
      },
      BinaryExpression(node) {
        if (!['===', '==', '!==', '!='].includes(node.operator)) return;
        keyCompare(node.left, node.right, node);
        keyCompare(node.right, node.left, node);
        for (const [a, b] of [
          [node.left, node.right],
          [node.right, node.left],
        ])
          if (R.strings(a).includes('Tab') && R.isKeyRead(b)) tabTests.push(node);
      },
      SwitchStatement(node) {
        const keys = R.isKeyRead(node.discriminant);
        const codes = R.isKeyCodeRead(node.discriminant);
        if (!keys && !codes) return;
        for (const c of node.cases) {
          if (!c.test) continue;
          for (const k of keys ? R.strings(c.test) : []) {
            if (NAV_KEYS.has(k)) hit('arrow-keys', c, `case '${k}'`);
            if (k === 'Tab') tabTests.push(c);
          }
          if (codes && c.test.type === 'Literal' && NAV_KEY_CODES.has(c.test.value)) hit('arrow-keys', c, `case ${c.test.value}`);
        }
      },
      AssignmentExpression(node) {
        // window.onkeydown = ..., document.onpointermove = ...
        const l = node.left;
        if (l.type === 'MemberExpression' && !l.computed && l.property.type === 'Identifier' && GLOBAL_HANDLER_PROPS.has(l.property.name) && R.isGlobalTarget(l.object))
          hit('global-listener', node, `${l.property.name} on ${sourceCode.getText(l.object)}`);
        // onkeydown = ...: the bare global handler is the window's (XJ-03).
        if (l.type === 'Identifier' && GLOBAL_HANDLER_PROPS.has(l.name) && bareGlobal(l)) hit('global-listener', node, `${l.name} on the window`);
      },
      CallExpression(node) {
        const callee = unwrapTs(node.callee);
        if (callee && callee.type === 'Identifier') {
          called.add(callee.name);
          // addEventListener('keydown', ...): the bare global is the window's.
          if (callee.name === 'addEventListener' && bareGlobal(callee)) {
            const type = R.strings(node.arguments[0]).find((t) => GLOBAL_EVENTS.has(t));
            if (type) hit('global-listener', node, `'${type}' on the window (a bare addEventListener)`);
          }
          // createElement('table') imported bare from react
          // and the automatic runtime's factories (`jsxs`, `jsxDEV`, `_jsx`, `_jsxs`)
          if (ELEMENT_FACTORIES.has(callee.name)) {
            const tag = R.strings(node.arguments[0])[0];
            if (tag === 'table') hit('raw-table', node, "createElement('table')");
            if (tag === 'dialog') hit('role-dialog', node, "createElement('dialog')");
          }
        }
        if (!callee || callee.type !== 'MemberExpression') return;
        const method = callee.computed ? R.strings(callee.property)[0] : callee.property.type === 'Identifier' ? callee.property.name : null;
        if (!method) return;
        // ['ArrowUp', 'ArrowDown'].includes(e.key), NAV.includes(e.key), new Set(NAV).has(e.key)
        if ((method === 'includes' || method === 'has' || method === 'indexOf') && node.arguments.length && R.isKeyRead(node.arguments[0])) {
          const keys = R.arrayOf(callee.object)
            .flatMap((el) => R.strings(el))
            .filter((k) => NAV_KEYS.has(k));
          if (keys.length) hit('arrow-keys', node, keys.map((k) => `'${k}'`).join(', '));
        }
        // e.key.startsWith('Arrow'), e.key.includes('Arrow'), e.key.match(/^Arrow/)
        if (/^(startsWith|endsWith|includes|match|indexOf|search)$/.test(method) && R.isKeyRead(callee.object) && node.arguments[0]) {
          const arg = unwrapTs(node.arguments[0]);
          const texts = arg.type === 'Literal' && arg.regex ? [arg.regex.pattern] : R.strings(arg);
          if (texts.some((t) => NAV_KEY_PART.test(t))) hit('arrow-keys', node, `${method}(${texts[0]})`);
        }
        // /^Arrow/.test(e.key)
        if (method === 'test' && node.arguments[0] && R.isKeyRead(node.arguments[0])) {
          const re = unwrapTs(callee.object);
          if (re && re.type === 'Literal' && re.regex && NAV_KEY_PART.test(re.regex.pattern)) hit('arrow-keys', node, `/${re.regex.pattern}/`);
        }
        if (method === 'addEventListener' && R.isGlobalTarget(callee.object)) {
          const type = R.strings(node.arguments[0]).find((t) => GLOBAL_EVENTS.has(t));
          if (type) hit('global-listener', node, `'${type}' on ${sourceCode.getText(callee.object)}`);
        }
        // createElement('table'), createElement('dialog'), document.createElement('dialog')
        if (method === 'createElement') {
          const tag = R.strings(node.arguments[0])[0];
          if (tag === 'table') hit('raw-table', node, "createElement('table')");
          if (tag === 'dialog') hit('role-dialog', node, "createElement('dialog')");
        }
        // el.setAttribute('role', 'menu')
        if (method === 'setAttribute' && R.strings(node.arguments[0]).includes('role'))
          for (const value of R.strings(node.arguments[1])) roleHit(value, node, "setAttribute('role', ");
      },
      MemberExpression(node) {
        if (node.computed && R.isKeyRead(node.property)) readsKeyByIndex = true;
        // window.localStorage, globalThis.sessionStorage
        if (!node.computed && node.property.type === 'Identifier' && STORAGE.has(node.property.name)) {
          hit('web-storage', node, node.property.name);
          return;
        }
        // window['local' + 'Storage'], window[name]: Web Storage through a computed member of the window.
        if (node.computed && R.isWindow(node.object)) {
          const names = R.strings(node.property);
          const prop = unwrapTs(node.property);
          const storage = names.find((n) => STORAGE.has(n));
          if (storage) hit('web-storage', node, `window['${storage}']`);
          else if (!names.length && prop.type !== 'Literal') hit('web-storage', node, 'a computed member of the window');
        }
      },
      Identifier(node) {
        if (!STORAGE.has(node.name)) return;
        const p = node.parent;
        if (p.type === 'MemberExpression' && p.property === node && !p.computed) return; // counted above
        if (p.type === 'Property' && p.key === node && !p.computed && !p.shorthand && p.parent.type !== 'ObjectPattern') return; // { localStorage: x }, not `const { localStorage: s } = window`
        if (p.type === 'TSPropertySignature' || p.type === 'TSQualifiedName' || p.type === 'TSTypeReference') return;
        if (p.type === 'ImportSpecifier' || p.type === 'ExportSpecifier') return;
        if (p.type === 'VariableDeclarator' && p.id === node) return;
        if (p.type === 'UnaryExpression' && p.operator === 'typeof') return; // a feature test, not an access
        hit('web-storage', node, node.name);
      },
      ObjectExpression(node) {
        // { ArrowDown: next, ArrowUp: prev }[e.key]: a key map read by a handler.
        const keys = node.properties
          .filter((p) => p.type === 'Property')
          .map((p) => R.propName(p))
          .filter((k) => k && NAV_KEYS.has(k) && k.startsWith('Arrow'));
        if (keys.length >= 2) keyMaps.push({ node, keys });
      },
      'Program:exit'() {
        // A key map counts when the file reads it by the pressed key (`step[e.key]`).
        if (readsKeyByIndex) for (const m of keyMaps) hit('arrow-keys', m.node, `a key map of ${m.keys.join(', ')}`);
        // A focus trap: a Tab test with a focusable query and a .focus() call within the next 30 lines.
        if (tabTests.length) {
          const lines = sourceCode.lines;
          for (const t of tabTests) {
            const line = t.loc.start.line - 1;
            const win = lines.slice(Math.max(0, line - 3), line + 31).join('\n');
            if (FOCUSABLE_QUERY.test(win) && FOCUS_CALL.test(win)) {
              hit('focus-trap', t);
              break;
            }
          }
        }
        for (const [check, sites] of Object.entries(found)) {
          // The role an SDK behavior leaves to its caller: the file imports the behavior from the SDK and calls it.
          if ((CHECKS[check].behaviors || []).some((b) => sdkNames.has(b) && called.has(sdkNames.get(b)))) continue;
          const limit = Number(allowed[check]) || 0;
          if (sites.length <= limit) continue;
          const counted = limit ? `${sites.length} in this file, the ratchet allows ${limit}` : '';
          for (const s of sites)
            context.report({ node: s.node, messageId: check, data: { text: messageOf(check, [s.extra, counted].filter(Boolean).join('; ')) } });
        }
      },
    };
  },
};

// ---------------------------------------------------------------------------------------------- the generator

/** Lints `src/` (the SDK too: the rule allows its layers and owner files) with an empty ratchet. */
function scanTree(repoRoot, options = {}) {
  const { Linter } = require(require.resolve('eslint', { paths: [repoRoot] }));
  const tsParser = require(require.resolve('@typescript-eslint/parser', { paths: [repoRoot] }));
  // The base path is the repo root, so the scan finds its files from any working directory.
  const linter = new Linter({ configType: 'flat', cwd: repoRoot });
  const config = [
    {
      files: ['**/*.{ts,tsx,js,jsx}'],
      languageOptions: { parser: tsParser, parserOptions: { ecmaVersion: 'latest', sourceType: 'module', ecmaFeatures: { jsx: true } } },
      plugins: { g3: { rules: { 'no-hand-rolled-behavior': rule } } },
      rules: { 'g3/no-hand-rolled-behavior': ['error', { repoRoot, owners: options.owners }] },
    },
  ];
  const files = {};
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name !== 'node_modules' && e.name !== '__tests__') walk(p);
      } else if (/\.(ts|tsx|js|jsx)$/.test(e.name) && !e.name.endsWith('.d.ts')) {
        const relPath = path.relative(repoRoot, p).split(path.sep).join('/');
        if (isTestFile(relPath)) continue;
        for (const m of linter.verify(fs.readFileSync(p, 'utf8'), config, { filename: p })) {
          if (m.fatal) throw new Error(`${relPath}: ${m.message}`);
          if (!m.ruleId || !m.ruleId.endsWith('no-hand-rolled-behavior')) continue;
          const byCheck = (files[relPath] ||= {});
          byCheck[m.messageId] = (byCheck[m.messageId] || 0) + 1;
        }
      }
    }
  };
  walk(path.join(repoRoot, 'src'));
  const sorted = {};
  for (const f of Object.keys(files).sort()) sorted[f] = Object.fromEntries(Object.keys(files[f]).sort().map((k) => [k, files[f][k]]));
  return { files: sorted };
}

function ratchetJson(scan, writtenBy) {
  return {
    $about: `Sites of acc/no-hand-rolled-behavior that existed when the rule landed, as counts per file and check. A count may fall, never rise; a file that is not listed fails on its first use. Never add a file or raise a count to pass: ${GUARDS_DOC}. Deliberate updates run: node eslint-rules/no-hand-rolled-behavior.cjs --write-ratchet.`,
    ...(writtenBy ? { $writtenBy: writtenBy } : {}),
    files: scan.files,
  };
}

/** The guards.md table from each lint finding to its owner and page, generated from CHECKS. */
const DOCS_BEGIN = '<!-- generated from CHECKS in eslint-rules/no-hand-rolled-behavior.cjs: node eslint-rules/no-hand-rolled-behavior.cjs --write-docs -->';
const DOCS_END = '<!-- end of generated table -->';
function docsTable() {
  const cell = (s) => s.replace(/\|/g, '\\|');
  const rows = Object.entries(CHECKS).map(([id, c]) => `| \`${id}\` | ${cell(c.wrote)} | ${cell(c.owner)} | \`${c.docs.replace(/^src\/sdk\/docs\//, '')}\` |`);
  return [DOCS_BEGIN, '', '| Check | You wrote | Use | Read |', '| :--- | :--- | :--- | :--- |', ...rows, '', DOCS_END].join('\n');
}

module.exports = rule;
module.exports.CHECKS = CHECKS;
module.exports.SDK_LAYERS = SDK_LAYERS;
module.exports.scanTree = scanTree;
module.exports.ratchetJson = ratchetJson;
module.exports.docsTable = docsTable;
module.exports.RATCHET_REL = RATCHET_REL;

if (require.main === module) {
  const argv = process.argv.slice(2);
  const i = argv.indexOf('--root');
  const root = path.resolve(i >= 0 ? argv[i + 1] : path.join(__dirname, '..'));
  if (argv.includes('--write-docs')) {
    const file = path.join(root, GUARDS_DOC);
    const text = fs.readFileSync(file, 'utf8');
    const a = text.indexOf(DOCS_BEGIN);
    const b = text.indexOf(DOCS_END);
    if (a < 0 || b < a) {
      console.error(`${GUARDS_DOC}: the generated table markers are missing`);
      process.exit(1);
    }
    fs.writeFileSync(file, text.slice(0, a) + docsTable() + text.slice(b + DOCS_END.length));
    console.log(`wrote the table in ${GUARDS_DOC}`);
    process.exit(0);
  }
  const scan = scanTree(root);
  const totals = {};
  for (const checks of Object.values(scan.files)) for (const [k, n] of Object.entries(checks)) totals[k] = (totals[k] || 0) + n;
  if (argv.includes('--write-ratchet')) {
    const publicFiles = {};
    const internalFiles = {};
    for (const [f, checks] of Object.entries(scan.files)) {
      if (f.startsWith('src/_internal/')) internalFiles[f] = checks;
      else publicFiles[f] = checks;
    }
    const out = path.join(root, RATCHET_REL);
    const internalOut = path.join(root, 'eslint-rules', '_internal', 'hand-rolled-ratchet.json');
    const hasInternalRatchetDir = fs.existsSync(path.dirname(internalOut));
    const prevPublic = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')).files || {} : null;
    const prevInternal = fs.existsSync(internalOut) ? JSON.parse(fs.readFileSync(internalOut, 'utf8')).files || {} : null;
    const prev = prevPublic || prevInternal ? { ...(prevPublic || {}), ...(prevInternal || {}) } : null;
    const grew = [];
    if (prev && !argv.includes('--allow-growth'))
      for (const [f, checks] of Object.entries(scan.files))
        for (const [k, n] of Object.entries(checks)) if (n > ((prev[f] || {})[k] || 0)) grew.push(`${f} ${k}: ${(prev[f] || {})[k] || 0} -> ${n}`);
    if (grew.length) {
      console.error(`Refused: ${grew.length} count(s) would rise. Move the code onto its owner, or pass --allow-growth --reason "<why>" for an intentional change reviewed in git:`);
      for (const g of grew.slice(0, 40)) console.error(`  ${g}`);
      process.exit(1);
    }
    const reasonAt = argv.indexOf('--reason');
    const writtenBy = {
      author: resolveAuthor(root),
      date: new Date().toISOString().slice(0, 10),
      ...(reasonAt >= 0 && argv[reasonAt + 1] ? { reason: argv[reasonAt + 1] } : {}),
    };
    fs.writeFileSync(out, `${JSON.stringify(ratchetJson({ files: publicFiles }, writtenBy), null, 2)}\n`);
    console.log(`wrote ${RATCHET_REL}: ${Object.keys(publicFiles).length} files`);
    if (hasInternalRatchetDir) {
      const internalDoc = {
        $about: 'Internal-only sites of acc/no-hand-rolled-behavior, merged by eslint.config.js when eslint-rules/_internal/ is present.',
        files: Object.fromEntries(Object.keys(internalFiles).sort().map((k) => [k, internalFiles[k]])),
      };
      fs.writeFileSync(internalOut, `${JSON.stringify(internalDoc, null, 2)}\n`);
      console.log(`wrote eslint-rules/_internal/hand-rolled-ratchet.json: ${Object.keys(internalFiles).length} files`);
    }
  }
  console.log(JSON.stringify(totals, null, 1));
}
