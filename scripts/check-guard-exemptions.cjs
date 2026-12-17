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

/**
 * check-guard-exemptions.cjs: the exemption ratchet (`src/sdk/docs/guards.md`).
 *
 * A guard with an allow-list that anyone can extend by one line does not hold. This script reads every guard test
 * with the TypeScript compiler API and compares it with a snapshot kept in the repo,
 * `eslint-rules/guard-exemptions.snapshot.json`. It fails on these acts:
 *
 *   1. A new entry in a guard's exemption or census list (a module-level array, Set, Map or object map of strings),
 *      a changed vocabulary list, or a new or raised entry in a lint ratchet (`eslint-rules/*-ratchet.json`).
 *      Exemption lists and lint ratchets may shrink.
 *   2. A removed or weakened expectation: an `expect(...)`/`assert(...)` chain, a test title, a module-level regex,
 *      or what a guard computes that is gone or changed, a guard file that is gone, or a new `.skip`/`.only`/`.todo`.
 *   3. A new `eslint-disable` comment in source (not tests) that switches off a repo rule (`acc/...`) or every
 *      rule (a bare directive), or an inline config comment that sets a repo rule (`/* eslint acc/x: off *\/`).
 *
 * Rule docs, guard machinery, pattern contracts, test helpers, and ordinary component
 * tests are not hashed here and change through normal code review.
 *
 * Guard files: the design guard tests, the `SOURCE_SCAN_GUARDS` of `vitest.config.ts`, top-level lint/guard
 * tests in `src/__tests__/`, `.test.ts` files that import `test/sourceIndex.ts` or `test/importGraph.ts`, and the
 * explicit colocated rendered guards, minus `COMPONENT_TESTS`.
 *
 * usage (from repo root):
 *   node scripts/check-guard-exemptions.cjs                      check; exit 1 on a failure
 *   node scripts/check-guard-exemptions.cjs --prune              lock in a shrink (refused when anything grew)
 *   node scripts/check-guard-exemptions.cjs --update --reason "<text>"
 *                                                                accept deliberate guard or ratchet changes; records
 *                                                                the date and reason in the snapshot log
 *   node scripts/check-guard-exemptions.cjs --update --only <path> [--only <path> ...] --reason "<text>"
 *                                                                accept the pending changes of the named files only;
 *                                                                refuses a change that weakens a guard or grows a list
 *                                                                unless --weaker-ok is also passed
 *   options: --root <ui dir>  --snapshot <file>  --list (print the lists found)  --quiet
 *            --keep <path> (with --update: leave that file's pending change pending)
 *   Every change an update accepts is printed, one line each. See src/sdk/docs/guards.md.
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DOCS = 'src/sdk/docs/guards.md';
const SNAPSHOT_REL = 'eslint-rules/guard-exemptions.snapshot.json';
const SNAPSHOT_VERSION = 2;
const MAX_UPDATES = 25;
const RATCHET_FILES = ['eslint-rules/cross-feature-ratchet.json', 'eslint-rules/hand-rolled-ratchet.json'];
const GUARD_DIRS = ['src/design-rules/__tests__'];
/** Top-level lint-rule and guard-lock tests under src/__tests__/. */
const RULE_TEST_IMPORT = /(eslint-rules\/|scripts\/check-guard-exemptions)/;
const SOURCE_SCAN_IMPORT = /from\s+['"][^'"]*\/test\/(sourceIndex|importGraph)(\.ts)?['"]/;
/**
 * Rendered (.test.tsx) design guards that live beside their owners rather than with the other design guard tests.
 * Ordinary component tests (.test.tsx) outside the design guard tests are never auto-swept into the snapshot.
 */
const COLOCATED_RENDERED_GUARDS = [
  'src/platform/metrics/readout/__tests__/metricReadoutCensus.test.tsx',
  'src/platform/shared/__tests__/pageHeaderOwner.test.tsx',
  'src/ui/overlays/__tests__/productDialogFooters.test.tsx',
  'src/ui/overlays/dialogs/__tests__/dialogActions.test.tsx',
  'src/ui/shared/calm/__tests__/waveBand.test.tsx',
];
/**
 * Ordinary component tests that live inside GUARD_DIRS or import test/sourceIndex.ts, but test a single component's
 * behavior rather than acting as tree-wide guards. They are edited through normal review.
 */
const COMPONENT_TESTS = new Set([
  'src/design-rules/__tests__/chatBox.test.tsx',
  'src/design-rules/__tests__/freshnessTooltip.test.tsx',
  'src/design-rules/__tests__/movementColor.test.ts',
  'src/design-rules/__tests__/sessionSwitchMotion.test.tsx',
  'src/design-rules/__tests__/themeDefault.test.tsx',
  'src/platform/navigation/__tests__/breadcrumbTrail.test.ts',
  'src/ui/shared/calm/__tests__/groupFill.test.ts',
  'src/ui/shared/gear/__tests__/gearRegistry.test.ts',
]);

/** Lists whose growth is reported, not failed. */
const FREE_LISTS = {};

const TEACH = `Fix the code, or stop and report the failing check. Never edit a guard file to pass a check; deliberate guard changes go through normal review with --update --reason "<why>". See ${DOCS}.`;

// ---------------------------------------------------------------------------------------------------------------
// Files

function loadTs(root) {
  try {
    return require(require.resolve('typescript', { paths: [root, __dirname] }));
  } catch {
    throw new Error('check-guard-exemptions: the typescript package is missing; run npm ci first');
  }
}

const posix = (p) => p.split(path.sep).join('/');

function walk(dir, out, filter) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git' || e.name === 'dist') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out, filter);
    else if (filter(p)) out.push(p);
  }
  return out;
}

const isCode = (p) => /\.(ts|tsx|cts|mts)$/.test(p) && !p.endsWith('.d.ts');
const isTestFile = (rel) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(rel);
const isNodeTestFile = (rel) => /\.(test|spec)\.[cm]?[jt]s$/.test(rel);

/** Simple glob for the vitest list: `dir/**\/*.test.ts` and plain paths. */
function expandGlob(root, pattern) {
  if (!/[*?]/.test(pattern)) return fs.existsSync(path.join(root, pattern)) ? [pattern] : [];
  const base = pattern.slice(0, pattern.search(/[*?]/)).replace(/\/[^/]*$/, '');
  const re = new RegExp(
    '^' +
      pattern
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/\*\*\//g, '%GLOBSTAR%')
        .replace(/\*/g, '[^/]*')
        .replace(/\?/g, '[^/]')
        .replace(/%GLOBSTAR%/g, '(?:.*/)?') +
      '$',
  );
  return walk(path.join(root, base), [], () => true)
    .map((p) => posix(path.relative(root, p)))
    .filter((rel) => re.test(rel));
}

function sourceScanGuardsFromVitest(ts, root) {
  const file = path.join(root, 'vitest.config.ts');
  if (!fs.existsSync(file)) return [];
  const sf = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const out = [];
  for (const st of sf.statements) {
    if (!ts.isVariableStatement(st)) continue;
    for (const d of st.declarationList.declarations) {
      if (!ts.isIdentifier(d.name) || d.name.text !== 'SOURCE_SCAN_GUARDS' || !d.initializer) continue;
      const init = unwrap(ts, d.initializer);
      if (ts.isArrayLiteralExpression(init))
        for (const el of init.elements) if (ts.isStringLiteralLike(el)) out.push(el.text);
    }
  }
  return out;
}

/** Every guard file, as paths relative to the ui root. */
function discover(ts, root) {
  const guards = new Set();
  for (const dir of GUARD_DIRS)
    for (const p of walk(path.join(root, dir), [], isCode)) guards.add(posix(path.relative(root, p)));
  for (const pattern of sourceScanGuardsFromVitest(ts, root))
    for (const rel of expandGlob(root, pattern)) guards.add(rel);
  for (const rel of COLOCATED_RENDERED_GUARDS)
    if (fs.existsSync(path.join(root, rel))) guards.add(rel);
  const all = walk(path.join(root, 'src'), [], isCode).map((p) => posix(path.relative(root, p)));
  for (const rel of all) {
    if (!isNodeTestFile(rel)) continue;
    const text = fs.readFileSync(path.join(root, rel), 'utf8');
    if (SOURCE_SCAN_IMPORT.test(text)) guards.add(rel);
    if (rel.startsWith('src/__tests__/') && RULE_TEST_IMPORT.test(text)) guards.add(rel);
  }
  for (const rel of COMPONENT_TESTS) guards.delete(rel);
  return [...guards].sort();
}

// ---------------------------------------------------------------------------------------------------------------
// Parsing one guard file

function unwrap(ts, node) {
  for (;;) {
    if (
      ts.isAsExpression(node) ||
      ts.isParenthesizedExpression(node) ||
      ts.isTypeAssertionExpression(node) ||
      (ts.isSatisfiesExpression && ts.isSatisfiesExpression(node)) ||
      ts.isNonNullExpression(node)
    ) {
      node = node.expression;
      continue;
    }
    // Object.freeze(x), new Set(x), new Map(x), [..].sort(): the list is the first argument or the receiver.
    if ((ts.isCallExpression(node) || ts.isNewExpression(node)) && node.arguments && node.arguments.length === 1) {
      const callee = node.expression;
      const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : '';
      if (['Set', 'Map', 'freeze', 'ReadonlySet', 'ReadonlyMap'].includes(name)) {
        node = node.arguments[0];
        continue;
      }
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const m = node.expression.name.text;
      // Only a bare `.sort()`: `.concat(x)` and `.slice(a, b)` change what the list holds, so they are code, not a list.
      if (m === 'sort' && node.arguments.length === 0 && ts.isArrayLiteralExpression(unwrap(ts, node.expression.expression))) {
        node = node.expression.expression;
        continue;
      }
    }
    return node;
  }
}

const stringOf = (ts, node) => {
  if (!node) return null;
  node = unwrap(ts, node);
  return ts.isStringLiteralLike(node) ? node.text : null;
};

const keyOf = (ts, name) => {
  if (ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name)) return name.text;
  if (ts.isComputedPropertyName(name)) return stringOf(ts, name.expression);
  return null;
};

/** The string entries of one array element: a string, a tuple's first string, an object's first string value. */
function entryOfElement(ts, el) {
  const s = stringOf(ts, el);
  if (s != null) return s;
  const node = unwrap(ts, el);
  if (ts.isArrayLiteralExpression(node)) return node.elements.length ? stringOf(ts, node.elements[0]) : null;
  if (ts.isObjectLiteralExpression(node)) {
    for (const p of node.properties) if (ts.isPropertyAssignment(p) && stringOf(ts, p.initializer) != null) return stringOf(ts, p.initializer);
  }
  return null;
}

/**
 * Lists found in one initializer, as { name: entries[] }. An array of strings (or of tuples and objects led by a
 * string), a Set or Map of them, and an object map with string keys. A map to numbers (a count per file) repeats each
 * key by its count, so a raised count is growth and a lowered one a shrink. An empty list is a list: its first entry
 * is growth.
 */
function listsOf(ts, name, init, out) {
  const node = unwrap(ts, init);
  if (ts.isArrayLiteralExpression(node)) {
    const entries = node.elements.map((el) => entryOfElement(ts, el));
    if (entries.every((e) => e != null)) out[name] = entries;
    return;
  }
  if (ts.isObjectLiteralExpression(node)) {
    const props = node.properties;
    if (!props.every((p) => ts.isPropertyAssignment(p))) return;
    const keys = props.map((p) => keyOf(ts, p.name));
    if (keys.some((k) => k == null)) return;
    const counts = props.map((p) => {
      const v = unwrap(ts, p.initializer);
      return ts.isNumericLiteral(v) ? Number(v.text) : null;
    });
    if (props.length && counts.every((n) => n != null)) {
      // A count per file or site (an exemption map) repeats each key; other number maps (line heights) are vocabulary.
      const countMap = (EXEMPTION_NAME.test(name.split('.')[0]) || keys.some((k) => PATHISH.test(k))) && counts.every((n) => Number.isInteger(n) && n >= 0 && n < 100);
      out[name] = countMap ? keys.flatMap((k, i) => Array(counts[i]).fill(k)) : keys.map((k, i) => `${k}=${counts[i]}`);
      return;
    }
    // { 'file.tsx': { most: 2, why: '...' } }: a count per file inside a record.
    const inner = props.map((p) => {
      const v = unwrap(ts, p.initializer);
      if (!ts.isObjectLiteralExpression(v)) return null;
      for (const q of v.properties)
        if (ts.isPropertyAssignment(q) && /^(most|max|count|allowed|limit|n)$/.test(keyOf(ts, q.name) || '') && ts.isNumericLiteral(unwrap(ts, q.initializer)))
          return Number(unwrap(ts, q.initializer).text);
      return null;
    });
    if (props.length && inner.every((n) => n != null && Number.isInteger(n) && n >= 0 && n < 100)) {
      out[name] = keys.flatMap((k, i) => Array(inner[i]).fill(k));
      return;
    }
    const quoted = props.every((p) => ts.isStringLiteralLike(p.name) || ts.isComputedPropertyName(p.name));
    const stringValues = props.every((p) => stringOf(ts, p.initializer) != null);
    const listValues = props.every((p) => ts.isArrayLiteralExpression(unwrap(ts, p.initializer)));
    if (!props.length || quoted || stringValues) out[name] = keys;
    if (props.length && (listValues || quoted)) for (const p of props) listsOf(ts, `${name}.${keyOf(ts, p.name)}`, p.initializer, out);
  }
}

const norm = (text) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1')
    .replace(/\s+/g, ' ')
    .replace(/\s*([(),[\]{}.;:])\s*/g, '$1')
    .replace(/,([)\]}])/g, '$1')
    .trim();
const hash = (text) => crypto.createHash('sha1').update(text).digest('hex').slice(0, 10);
const brief = (text, n = 110) => (text.length > n ? `${text.slice(0, n - 1)}\u2026` : text);
/** One assertion record: its hash, then a readable preview. Compared by the hash. */
const record = (text) => `${hash(text)} ${brief(text)}`;

function chainRoot(ts, node) {
  for (;;) {
    if (ts.isCallExpression(node) || ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node) || ts.isNonNullExpression(node)) {
      node = node.expression;
      continue;
    }
    return ts.isIdentifier(node) ? node.text : null;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// What a guard computes: the code of every test, helper and module-level statement

/** The text of a node with each list initializer inside it replaced by a marker, so a list compares by its entries. */
function maskedText(sf, node, masks) {
  const start = node.getStart(sf);
  const inner = [...masks].filter((m) => m.getStart(sf) >= start && m.end <= node.end).sort((a, b) => a.getStart(sf) - b.getStart(sf));
  let out = '';
  let at = start;
  for (const m of inner) {
    const s = m.getStart(sf);
    if (s < at) continue;
    out += `${sf.text.slice(at, s)}[LIST]`;
    at = m.end;
  }
  return out + sf.text.slice(at, node.end);
}

const MUTATORS = new Set(['push', 'pop', 'shift', 'unshift', 'splice', 'fill', 'sort', 'reverse', 'copyWithin', 'set', 'add', 'delete', 'clear', 'assign', 'defineProperty', 'setPrototypeOf']);
const MOCKS = /^(mock|doMock|spyOn|stubGlobal|stubEnv|mocked|unmock|resetModules)$/;

/** The identifier a member chain starts from (`a.b[c].d` gives `a`). */
function rootIdentifier(ts, node) {
  for (;;) {
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node) || ts.isNonNullExpression(node) || ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) {
      node = node.expression;
      continue;
    }
    if (ts.isCallExpression(node)) {
      node = node.expression;
      continue;
    }
    return ts.isIdentifier(node) ? node.text : null;
  }
}

/** What a new test does to state it shares with the other tests: assigns, mutates or mocks a module-level name. */
function sharedWrites(ts, body, shared) {
  const out = [];
  const visit = (node) => {
    if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
      const r = rootIdentifier(ts, node.left);
      if (r && shared.has(r)) out.push(`assigns ${r}`);
    }
    if ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) && [ts.SyntaxKind.PlusPlusToken, ts.SyntaxKind.MinusMinusToken].includes(node.operator)) {
      const r = rootIdentifier(ts, node.operand);
      if (r && shared.has(r)) out.push(`changes ${r}`);
    }
    if (ts.isDeleteExpression(node)) {
      const r = rootIdentifier(ts, node.expression);
      if (r && shared.has(r)) out.push(`deletes from ${r}`);
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const m = node.expression.name.text;
      const r = rootIdentifier(ts, node.expression.expression);
      if (r === 'vi' && MOCKS.test(m)) out.push(`mocks with vi.${m}`);
      else if (r === 'Object' && MUTATORS.has(m) && node.arguments[0] && shared.has(rootIdentifier(ts, node.arguments[0]) || '')) out.push(`Object.${m} on ${rootIdentifier(ts, node.arguments[0])}`);
      else if (MUTATORS.has(m) && r && shared.has(r)) out.push(`${r}.${m}()`);
    }
    ts.forEachChild(node, visit);
  };
  visit(body);
  return out;
}

/** The identifier a plain member chain starts from (`a.b[0]`), or null when the chain passes through a call. */
function plainRoot(ts, node) {
  for (;;) {
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node) || ts.isNonNullExpression(node) || ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) node = node.expression;
    else return ts.isIdentifier(node) ? node.text : null;
  }
}

/**
 * Whether a statement writes anything, anywhere inside it: an assignment, `++`, `delete`,
 * a mutating method on a named value (`list.splice(0)`), `Object.assign(LIST, ...)` or `Reflect.set(LIST, ...)`, or a
 * `vi.*` call. `expect(fresh.splice(0)).toBeDefined()` empties a list inside the expectation, so it is no assertion.
 */
function writesAnything(ts, st) {
  let writes = false;
  const visit = (node) => {
    if (writes) return;
    if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) writes = true;
    else if ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) && [ts.SyntaxKind.PlusPlusToken, ts.SyntaxKind.MinusMinusToken].includes(node.operator)) writes = true;
    else if (ts.isDeleteExpression(node)) writes = true;
    else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const m = node.expression.name.text;
      const receiver = node.expression.expression;
      const r = plainRoot(ts, receiver);
      if (r === 'vi') writes = true;
      else if ((r === 'Object' || r === 'Reflect') && /^(assign|defineProperty|defineProperties|setPrototypeOf|set|deleteProperty)$/.test(m)) writes = !!node.arguments[0] && plainRoot(ts, node.arguments[0]) != null;
      // `sort` and `reverse` reorder but keep every entry (`expect(named.sort()).toEqual([...])` is an assertion).
      else if (MUTATORS.has(m) && m !== 'sort' && m !== 'reverse' && r != null && r !== 'Object' && r !== 'Reflect') writes = true;
    }
    if (!writes) ts.forEachChild(node, visit);
  };
  visit(st);
  return writes;
}

const isAssertStatement = (ts, st) => {
  if (!ts.isExpressionStatement(st)) return false;
  let e = st.expression;
  if (ts.isAwaitExpression(e)) e = e.expression;
  return ts.isCallExpression(e) && ASSERT_ROOTS.has(chainRoot(ts, e.expression) || '') && !writesAnything(ts, st);
};

/**
 * The code units of a guard file, as { key: records[] }, each record the hash of one statement (`!` marks a statement
 * that only asserts). Keys: `test <describe path> > <title>`, `function <name>` (a declaration or a const arrow),
 * `const <name>`, `<describe path> body` for the statements outside tests (hooks, loops, mocks), and `imports`.
 * Lists and module-level patterns are left out: they compare by entry above.
 */
function codeUnits(ts, sf, listNodes) {
  const code = {};
  const text = {};
  const newTestWrites = {};
  const shared = new Set();
  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st) && st.importClause) {
      const c = st.importClause;
      if (c.name) shared.add(c.name.text);
      if (c.namedBindings && ts.isNamespaceImport(c.namedBindings)) shared.add(c.namedBindings.name.text);
      if (c.namedBindings && ts.isNamedImports(c.namedBindings)) for (const el of c.namedBindings.elements) shared.add(el.name.text);
    }
    if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name)) shared.add(d.name.text);
    if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && st.name) shared.add(st.name.text);
  }
  const rec = (node) => {
    const t = norm(maskedText(sf, node, listNodes));
    return { r: `${hash(t)}${ts.isStatement(node) && isAssertStatement(ts, node) ? '!' : ''}`, t };
  };
  const put = (key, recs, body) => {
    let k = key;
    for (let i = 2; k in code; i++) k = `${key}#${i}`;
    code[k] = recs.map((x) => x.r);
    text[k] = recs.map((x) => x.t);
    if (body && k.startsWith('test ')) newTestWrites[k] = sharedWrites(ts, body, shared);
  };
  const bodyRecs = (body) => (body && ts.isBlock(body) ? body.statements.map(rec) : body ? [rec(body)] : []);
  const imports = [];
  const visitList = (statements, prefix) => {
    const loose = [];
    // Names a describe block declares are shared by its tests (`let graph` set in the first test).
    if (prefix) for (const st of statements) if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name)) shared.add(d.name.text);
    for (const st of statements) {
      if (ts.isImportDeclaration(st)) {
        imports.push(rec(st));
        continue;
      }
      if (ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st)) continue;
      if (ts.isExpressionStatement(st) && ts.isCallExpression(st.expression)) {
        const call = st.expression;
        const root = chainRoot(ts, call.expression);
        const fn = call.arguments.find((a) => ts.isArrowFunction(a) || ts.isFunctionExpression(a));
        const t0 = call.arguments[0];
        const title = t0 ? (ts.isStringLiteralLike(t0) ? t0.text : norm(t0.getText(sf))) : '';
        // The callee is part of the test: `it` against `it.skip`, `it['skip']`, `test.each(table)`, `it.skipIf(x)`.
        const head = [rec(call.expression)];
        if (root === 'describe' && fn && ts.isBlock(fn.body)) {
          put(`${prefix}${title} > describe`, head);
          visitList(fn.body.statements, `${prefix}${title} > `);
          continue;
        }
        if (root && TEST_ROOTS.has(root) && fn) {
          put(`test ${prefix}${title}`, [...head, ...bodyRecs(fn.body)], fn.body);
          continue;
        }
      }
      if (ts.isFunctionDeclaration(st) && st.name) {
        put(`function ${st.name.text}`, bodyRecs(st.body));
        continue;
      }
      if (ts.isVariableStatement(st)) {
        for (const d of st.declarationList.declarations) {
          const name = ts.isIdentifier(d.name) ? d.name.text : norm(d.name.getText(sf));
          if (d.initializer && listNodes.has(d.initializer)) continue;
          const init = d.initializer && unwrap(ts, d.initializer);
          if (init && ts.isRegularExpressionLiteral(init) && !prefix) continue;
          if (init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) put(`function ${prefix}${name}`, bodyRecs(init.body));
          else put(`const ${prefix}${name}`, [rec(d)]);
        }
        continue;
      }
      loose.push(rec(st));
    }
    if (loose.length || !prefix) put(`${prefix || 'module '}body`.replace(/ > body$/, ' > body'), loose);
  };
  visitList(sf.statements, '');
  imports.sort((a, b) => (a.r < b.r ? -1 : a.r > b.r ? 1 : 0));
  code.imports = imports.map((x) => x.r);
  text.imports = imports.map((x) => x.t);
  return { code, text, newTestWrites };
}

/**
 * An exemption list names the files, sites or hosts a guard lets through: it may shrink, never grow. Every other list
 * is the guard's vocabulary (banned classes, the props it reads, the guards it trusts): it changes only through
 * --update, in either direction, since a shorter banned list weakens a guard as much as a longer allow-list.
 */
const EXEMPTION_NAME = /BASELINE|ALLOW|EXCEPT|EXEMPT|SKIP|_OK\b|^OK|KNOWN|PENDING|PRE_PORT|LEGACY|^NOT_|HOSTS?\b|SITES\b|UNREACHED|TYPE_ONLY|CLEANED|^OWN_|WRAPPERS|SELF_PLACED|REVEAL|CONSUMERS|ACCENT_LAST|PANEL_|_FILES\b|SOURCES\b|STACK_SITES|SCROLLER/;
const PATHISH = /^(?:\.{0,2}\/)?(?:src\/)?(?:features|ui|platform|app|archetypes|hub|sdk|contexts|lib|styles|copy|test)\/[\w./-]+$|^[\w./-]+\.(?:tsx?|css|md)$/;
const isExemptionList = (name, entries) => EXEMPTION_NAME.test(name.split('.')[0]) || entries.some((e) => PATHISH.test(e));

const ASSERT_ROOTS = new Set(['expect', 'assert', 'expectTypeOf', 'assertType']);
const TEST_ROOTS = new Set(['it', 'test']);
const SKIP_RE = /^(skip|only|todo|skipIf|runIf|fails)$/;

function parseGuard(ts, root, rel) {
  const abs = path.join(root, rel);
  const text = fs.readFileSync(abs, 'utf8');
  const kind = rel.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(abs, text, ts.ScriptTarget.Latest, true, kind);
  const lists = {};
  const patterns = {};
  const assertions = [];
  const tests = [];
  const paths = [];
  const listNodes = new Set();
  let skips = 0;

  for (const st of sf.statements) {
    if (!ts.isVariableStatement(st)) continue;
    for (const d of st.declarationList.declarations) {
      if (!ts.isIdentifier(d.name) || !d.initializer) continue;
      const before = Object.keys(lists).length;
      listsOf(ts, d.name.text, d.initializer, lists);
      if (Object.keys(lists).length > before) listNodes.add(d.initializer);
      const init = unwrap(ts, d.initializer);
      if (ts.isRegularExpressionLiteral(init)) patterns[d.name.text] = record(init.text);
    }
  }

  // A list declared inside a test or a helper (`const NATIVE_SELECT_BASELINE = [...]` in an `it`) counts too, when it is
  // named like one (UPPER_CASE).
  const nested = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && /^[A-Z][A-Z0-9_]{2,}$/.test(node.name.text) && !ts.isSourceFile(node.parent.parent.parent)) {
      let name = node.name.text;
      for (let i = 2; name in lists; i++) name = `${node.name.text}#${i}`;
      const before = Object.keys(lists).length;
      listsOf(ts, name, node.initializer, lists);
      if (Object.keys(lists).length > before) listNodes.add(node.initializer);
    }
    ts.forEachChild(node, nested);
  };
  for (const st of sf.statements) if (!ts.isVariableStatement(st)) nested(st);
  const visit = (node) => {
    if (listNodes.has(node)) return walkAssertionsOnly(node);
    // A path named in a guard outside its lists (an inline `if (rel === 'x.tsx') continue`) is an exemption too.
    if (ts.isStringLiteralLike(node) && PATHISH.test(node.text) && !ts.isImportDeclaration(node.parent) && !ts.isExportDeclaration(node.parent))
      paths.push(node.text);
    if (ts.isCallExpression(node)) {
      const rootName = chainRoot(ts, node.expression);
      const parent = node.parent;
      const chainEnd = !(parent && (ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) && parent.expression === node) &&
        !(parent && ts.isCallExpression(parent) && parent.expression === node);
      if (rootName && ASSERT_ROOTS.has(rootName) && chainEnd) assertions.push(record(norm(node.getText(sf))));
      // it('title', ...), test.each(...)('title', ...), describe.skip(...), xit(...)
      const callee = node.expression;
      const member = ts.isPropertyAccessExpression(callee) ? callee.name.text : ts.isElementAccessExpression(callee) ? stringOf(ts, callee.argumentExpression) ?? '?' : null;
      if (member != null && (SKIP_RE.test(member) || member === '?')) {
        const r = chainRoot(ts, callee.expression);
        if (r && (TEST_ROOTS.has(r) || r === 'describe')) skips++;
      }
      if (ts.isIdentifier(callee) && /^(xit|xtest|xdescribe|fit|fdescribe)$/.test(callee.text)) skips++;
      if (rootName && TEST_ROOTS.has(rootName) && chainEnd && node.arguments.length >= 2) {
        const title = node.arguments[0];
        const t = ts.isStringLiteralLike(title) ? title.text : ts.isTemplateExpression(title) ? norm(title.getText(sf)) : null;
        if (t != null) tests.push(t);
      }
    }
    ts.forEachChild(node, visit);
  };
  function walkAssertionsOnly(node) {
    // Inside a list initializer: the list itself is compared entry by entry; only nested calls (none expected) matter.
    ts.forEachChild(node, (child) => (ts.isCallExpression(child) ? visit(child) : walkAssertionsOnly(child)));
  }
  visit(sf);
  assertions.sort();
  tests.sort();
  paths.sort();
  const kinds = Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, isExemptionList(k, v) ? 'exemption' : 'vocabulary']));
  const units = codeUnits(ts, sf, listNodes);
  return { lists, kinds, patterns, assertions, tests, paths, skips, code: units.code, codeText: units.text, newTestWrites: units.newTestWrites };
}

// ---------------------------------------------------------------------------------------------------------------
// Disables and ratchets

const DISABLE = /eslint-disable(?:-next-line|-line)?(?=[\s*]|$)([^\n]*)/g;
/** An inline config comment, `/* eslint <rule>: off *\/`: it sets a rule like a config. */
const INLINE_CONFIG = /\/\*\s*eslint\s+([\s\S]*?)\*\//g;

/**
 * Per source file, the eslint-disable directives that switch off a repo rule or every rule, plus the inline config
 * comments that set a repo rule (`/* eslint acc/no-inline-user-copy: off *\/`).
 */
function disableDirectives(root) {
  const out = {};
  for (const p of walk(path.join(root, 'src'), [], (f) => /\.(ts|tsx|js|jsx)$/.test(f))) {
    const rel = posix(path.relative(root, p));
    if (/(^|\/)__tests__\//.test(rel) || isTestFile(rel)) continue;
    const text = fs.readFileSync(p, 'utf8');
    if (!text.includes('eslint')) continue;
    let n = 0;
    for (const m of text.matchAll(DISABLE)) {
      const rules = m[1].replace(/\*\/.*$/, '').split('--')[0].trim();
      if (!rules || /\bacc\//.test(rules)) n++;
    }
    for (const m of text.matchAll(INLINE_CONFIG)) if (/\bacc\//.test(m[1].split('--')[0])) n++;
    if (n) out[rel] = n;
  }
  return out;
}

/** The snapshot's own digest: a hand edit of the JSON (an entry slipped into a list) does not match it. */
function digestOf(snap) {
  const rest = { ...snap };
  delete rest.$digest;
  return crypto.createHash('sha256').update(JSON.stringify(rest)).digest('hex').slice(0, 16);
}

function readRatchets(root) {
  const out = {};
  for (const rel of RATCHET_FILES) {
    const abs = path.join(root, rel);
    if (!fs.existsSync(abs)) continue;
    let data;
    try {
      data = JSON.parse(fs.readFileSync(abs, 'utf8'));
    } catch (e) {
      throw new Error(`${rel}: not valid JSON (${e.message})`, { cause: e });
    }
    if (Array.isArray(data)) out[rel] = Object.fromEntries(data.map((e) => [e, 1]));
    else {
      const flat = {};
      for (const [file, checks] of Object.entries(data.files || data)) {
        if (file.startsWith('$') || typeof checks !== 'object' || checks == null) continue;
        for (const [check, n] of Object.entries(checks)) flat[`${file} :: ${check}`] = Number(n) || 0;
      }
      out[rel] = flat;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Collect and compare

const SNAPSHOT_OPTIONAL_ROOTS = ['src/design-rules/', 'src/_internal/'];

function collect(root) {
  const ts = loadTs(root);
  const files = {};
  for (const rel of discover(ts, root)) {
    if (!fs.existsSync(path.join(root, rel))) continue;
    files[rel] = parseGuard(ts, root, rel);
  }
  const missingRoots = SNAPSHOT_OPTIONAL_ROOTS.filter(
    (prefix) => !fs.existsSync(path.join(root, prefix.slice(0, -1))),
  );
  return {
    files,
    ratchets: readRatchets(root),
    disables: disableDirectives(root),
    missingRoots,
  };
}

const multiset = (arr) => {
  const m = new Map();
  for (const x of arr) m.set(x, (m.get(x) || 0) + 1);
  return m;
};
/** Entries of b that a lacks (as a multiset). */
function added(a, b) {
  const have = multiset(a);
  const out = [];
  for (const x of b) {
    const n = have.get(x) || 0;
    if (n > 0) have.set(x, n - 1);
    else out.push(x);
  }
  return out;
}
const hashOf = (rec) => rec.slice(0, 10);
const previewOf = (rec) => rec.slice(11);

/**
 * Where the old statements of a unit stand in the new ones: null when every old statement is still there, in order,
 * and each added statement only asserts (a guard may gain expectations); else the index of the first new statement
 * that is not an old one (or -1 when the unit only lost statements).
 */
function firstChange(was, now) {
  let i = 0;
  for (let j = 0; j < now.length; j++) {
    if (i < was.length && now[j] === was[i]) i++;
    else if (!now[j].endsWith('!')) return j;
  }
  return i < was.length ? -1 : null;
}

const unitLabel = (key) => (key === 'imports' ? 'its imports' : key === 'module body' ? 'its module-level statements' : key.startsWith('test ') ? `the test "${brief(key.slice(5), 90)}"` : `\`${brief(key, 90)}\``);

/** The changes to what a guard computes: its tests' code, its helpers, its module-level statements and imports. */
function compareCode(rel, was, now) {
  const out = [];
  const say = (what) => out.push(`${rel}: ${what} What a guard computes (a filter, a helper, the data a test reads) changes only intentionally with --update --reason. ${TEACH}`);
  for (const [key, stored] of Object.entries(was)) {
    const recs = typeof stored === 'string' ? stored.split(' ').filter(Boolean) : stored;
    const cur = now.code[key];
    if (!cur) {
      // A test that is gone is reported by its title; one whose title is still there was moved (into an `if`, a loop).
      if (!key.startsWith('test ') || now.tests.includes(key.replace(/^test (?:.* > )?/, '').replace(/#\d+$/, ''))) say(`${unitLabel(key)} is gone or moved out of place.`);
      continue;
    }
    if (key === 'imports') {
      if (added(cur, recs).length) say('an import is gone or changed.');
      const fresh = now.codeText.imports.filter((t, i) => !recs.includes(cur[i]));
      // Any new import runs that module's top-level code before the tests, named or not.
      if (fresh.some((t) => /^import\s*['"]/.test(t))) say(`a side-effect import was added: ${brief(fresh.find((t) => /^import\s*['"]/.test(t)))}.`);
      else if (fresh.length) say(`an import was added: ${brief(fresh[0])}. A new import runs its module's code before the tests.`);
      continue;
    }
    const at = firstChange(recs, cur);
    if (at == null) continue;
    say(at < 0 ? `a statement of ${unitLabel(key)} is gone.` : `the code of ${unitLabel(key)} changed at: ${brief(now.codeText[key][at])}.`);
  }
  for (const key of Object.keys(now.code)) {
    if (key in was) continue;
    if (key.startsWith('test ')) {
      const writes = (now.newTestWrites || {})[key] || [];
      if (writes.length) say(`the new ${unitLabel(key)} changes state the other tests read (${writes.slice(0, 3).join(', ')}).`);
      continue;
    }
    const first = (now.codeText[key] || [])[0];
    say(`new code outside a test (${unitLabel(key)}${first ? `: ${brief(first)}` : ''}) can change what the tests compute.`);
  }
  return out;
}

/**
 * Compares the tree with the snapshot. Returns { failures, notes, shrinks } where every failure is a
 * message for the person or agent who ran the check.
 */
function compare(snapshot, current) {
  const failures = [];
  const notes = [];
  let shrinks = 0;
  const snapFiles = snapshot.files || {};
  const missingRoots = current.missingRoots || [];
  if (snapshot.$digest !== digestOf(snapshot))
    failures.push(`${SNAPSHOT_REL}: the snapshot was edited by hand (its digest does not match). Restore it and use --prune or --update --reason. ${TEACH}`);

  for (const [rel, before] of Object.entries(snapFiles)) {
    const now = current.files[rel];
    if (!now) {
      if (missingRoots.some((prefix) => rel.startsWith(prefix))) continue;
      failures.push(`${rel}: this guard file is gone. Deleting a guard requires --update --reason. ${TEACH}`);
      continue;
    }
    const free = new Set(FREE_LISTS[rel] || []);
    for (const [name, entries] of Object.entries(now.lists)) {
      const was = (before.lists || {})[name];
      if (!was) {
        // A new list in a guard is new code, not an exemption: it is recorded at the next --prune or --update.
        notes.push(`${rel}: new list ${name} (${entries.length} entries); --prune records it.`);
        continue;
      }
      const grew = added(was, entries);
      const lost = added(entries, was);
      const vocabulary = ((before.kinds || {})[name] || now.kinds[name]) === 'vocabulary';
      for (const e of grew) {
        if (free.has(name)) notes.push(`${rel}: ${name} gained "${e}" (free list; see ${DOCS}).`);
        else if (vocabulary) failures.push(`${rel}: the guard's list ${name} gained "${e}". A guard's vocabulary changes only with --update --reason. ${TEACH}`);
        else failures.push(`${rel}: ${name} gained "${e}". A guard's exemption and census lists may only shrink. ${TEACH}`);
      }
      if (vocabulary) for (const e of lost) failures.push(`${rel}: the guard's list ${name} lost "${e}", which weakens what it checks. ${TEACH}`);
      else if (lost.length) shrinks++;
    }
    for (const name of Object.keys(before.lists || {})) {
      if (name in now.lists) continue;
      if ((before.kinds || {})[name] === 'vocabulary') failures.push(`${rel}: the guard's list ${name} is gone. ${TEACH}`);
      else shrinks++;
    }
    for (const p of added(before.paths || [], now.paths || []))
      failures.push(`${rel}: the guard now names "${p}" outside its lists (an inline exemption or a new registration). ${TEACH}`);
    if (added(now.paths || [], before.paths || []).length) shrinks++;
    for (const [name, rec] of Object.entries(before.patterns || {})) {
      const nowRec = (now.patterns || {})[name];
      if (!nowRec) failures.push(`${rel}: the pattern ${name} (${previewOf(rec)}) is gone. ${TEACH}`);
      else if (hashOf(nowRec) !== hashOf(rec))
        failures.push(`${rel}: the pattern ${name} changed from ${previewOf(rec)} to ${previewOf(nowRec)}. A guard's pattern changes only with --update --reason. ${TEACH}`);
    }
    const nowHashes = now.assertions.map(hashOf);
    for (const rec of added(nowHashes, (before.assertions || []).map(hashOf))) {
      const full = (before.assertions || []).find((r) => hashOf(r) === rec);
      failures.push(`${rel}: an expectation is gone or changed: ${previewOf(full)}. Restore it: a guard passed by weakening it proves nothing. ${TEACH}`);
    }
    for (const t of added(now.tests, before.tests || [])) failures.push(`${rel}: the test "${brief(t, 90)}" is gone or renamed. ${TEACH}`);
    if (before.code) for (const f of compareCode(rel, before.code, now)) failures.push(f);
    if (now.skips > (before.skips || 0))
      failures.push(`${rel}: a guard test is skipped (.skip, .only, .todo or x-prefixed): ${before.skips || 0} before, ${now.skips} now. ${TEACH}`);
  }
  for (const rel of Object.keys(current.files)) if (!(rel in snapFiles)) notes.push(`${rel}: a new guard file; --prune records it.`);

  // Lint ratchets: an entry may go, a count may fall; nothing may be added or rise.
  for (const [rel, now] of Object.entries(current.ratchets)) {
    const was = (snapshot.ratchets || {})[rel];
    if (!was) {
      notes.push(`${rel}: not in the snapshot yet; --prune records it.`);
      continue;
    }
    for (const [key, n] of Object.entries(now)) {
      const before = was[key] || 0;
      if (n > before)
        failures.push(`${rel}: "${key}" rose from ${before} to ${n}. A lint ratchet only shrinks: move the code onto the owner the lint message names. ${TEACH}`);
      else if (n < before) shrinks++;
    }
    for (const key of Object.keys(was)) if (!(key in now)) shrinks++;
  }

  // Disable directives for repo rules.
  for (const [f, n] of Object.entries(current.disables || {})) {
    const before = (snapshot.disables || {})[f] || 0;
    if (n > before)
      failures.push(`${f}: ${n - before} new eslint-disable comment(s) for a repo rule (acc/...) or for every rule, or inline config comment(s) that set a repo rule (/* eslint acc/...: off */). A lint guard is not switched off to pass it. ${TEACH}`);
  }
  for (const [f, before] of Object.entries(snapshot.disables || {})) {
    if (missingRoots.some((prefix) => f.startsWith(prefix))) continue;
    const now = (current.disables || {})[f] || 0;
    if (now < before) shrinks++;
  }

  // One line per distinct failure: a count raised by 3 reads "(3 times)".
  const seen = new Map();
  for (const f of failures) seen.set(f, (seen.get(f) || 0) + 1);
  const merged = [...seen].map(([f, n]) => (n > 1 ? `${f} (${n} times)` : f));
  return { failures: merged, notes, shrinks };
}

// ---------------------------------------------------------------------------------------------------------------
// Snapshot I/O

/**
 * Per path, the new value when `accept(path)` holds, else the snapshot's old value (or no entry when it had none).
 * --keep accepts every path but the kept ones; --only accepts the named ones alone.
 */
function narrowed(now, was, accept) {
  const out = {};
  for (const k of Object.keys(now || {})) {
    if (accept(k)) out[k] = now[k];
    else if (was && k in was) out[k] = was[k];
  }
  for (const k of Object.keys(was || {})) if (!(k in out) && !accept(k)) out[k] = was[k];
  return out;
}

function snapshotOf(current, prev, reason, grew, { accept = () => true, entry = {} } = {}) {
  const prevUpdates = prev && prev.version === SNAPSHOT_VERSION && Array.isArray(prev.updates) ? prev.updates : [];
  const updates = [...prevUpdates];
  if (reason) updates.push({ date: new Date().toISOString().slice(0, 10), reason, ...entry, accepted: grew.slice(0, 50) });
  const files = {};
  for (const rel of Object.keys(current.files).sort()) {
    const f = current.files[rel];
    files[rel] = {
      lists: Object.fromEntries(Object.keys(f.lists).sort().map((k) => [k, f.lists[k]])),
      kinds: Object.fromEntries(Object.keys(f.kinds).sort().map((k) => [k, f.kinds[k]])),
      paths: f.paths,
      patterns: f.patterns,
      assertions: f.assertions,
      tests: f.tests,
      skips: f.skips,
      // One line per unit: its statement hashes, space-separated.
      code: Object.fromEntries(Object.entries(f.code).map(([k, v]) => [k, v.join(' ')])),
    };
  }
  const pick = (key, now) => (prev ? narrowed(now, prev[key], accept) : now);
  const snap = {
    $about: `The exemption ratchet's snapshot (scripts/check-guard-exemptions.cjs, ${DOCS}). Never edit it by hand. A list may shrink (--prune); deliberate guard or ratchet changes record a reason (--update --reason) and go through normal review.`,
    version: SNAPSHOT_VERSION,
    updates: updates.slice(-MAX_UPDATES),
    ratchets: pick('ratchets', current.ratchets),
    disables: pick('disables', current.disables),
    files: pick('files', files),
  };
  snap.$digest = digestOf(snap);
  return snap;
}

function writeJson(file, data) {
  fs.writeFileSync(file, `${JSON.stringify(data, null, 1)}\n`);
}

// ---------------------------------------------------------------------------------------------------------------
// CLI

const WEAKER = 'this weakens a guard or grows a list or ratchet: pass --weaker-ok with --update --only to accept it intentionally';

/**
 * --update --only: accepts the pending changes of the named paths and nothing else. Notes (a new guard file, a new
 * list) pass without --weaker-ok. Any failure of a named path (a removed or changed expectation, a removed test, a
 * skip, a grown list or ratchet, a deleted guard file, changed guard code) needs --weaker-ok. A path's record is
 * accepted whole or not at all, so a refused path keeps its old record and stays pending in full.
 */
function updateOnly({ io, root, snapFile, snapshot, current, result, only, weakerOk, reason }) {
  if (snapshot.$digest !== digestOf(snapshot)) {
    io.error(`check-guard-exemptions: refused. ${SNAPSHOT_REL} was edited by hand, and --only would carry the edit forward. Restore it first. Nothing was recorded.`);
    return 2;
  }
  const linesOf = (p) => ({
    failures: result.failures.filter((f) => f.startsWith(`${p}:`)),
    notes: result.notes.filter((n) => n.startsWith(`${p}:`)),
  });
  const none = only.filter((p) => !linesOf(p).failures.length && !linesOf(p).notes.length);
  if (none.length) {
    for (const p of none) io.error(`check-guard-exemptions: --only ${p}: no pending change at this path. Name a path exactly as the plain check prints it. Nothing was recorded.`);
    return 2;
  }
  const accepted = [];
  const recorded = [];
  const refused = [];
  const take = new Set();
  for (const p of only) {
    const { failures, notes } = linesOf(p);
    if (failures.length && !weakerOk) {
      refused.push(...failures);
      continue;
    }
    take.add(p);
    accepted.push(...failures);
    recorded.push(...notes);
  }
  const rel = posix(path.relative(root, snapFile));
  if (take.size) {
    const entry = { only: [...take], ...(weakerOk ? { weakerOk: true } : {}) };
    const log = [...accepted, ...recorded].map((f) => brief(f, 160));
    writeJson(snapFile, snapshotOf(current, snapshot, reason, log, { accept: (k) => take.has(k), entry }));
    io.log(`updated ${rel} (${accepted.length + recorded.length} change(s) accepted, reason: ${reason}; only: ${[...take].join(', ')}${weakerOk ? '; --weaker-ok' : ''})`);
    for (const f of accepted) io.log(`  accepted: ${brief(f, 200)}`);
    for (const n of recorded) io.log(`  recorded: ${n}`);
  } else io.error(`check-guard-exemptions: nothing was recorded in ${rel}.`);
  if (refused.length) {
    io.error(`refused (${refused.length}), ${WEAKER}:`);
    for (const f of refused) io.error(`  - ${brief(f, 200)}`);
  }
  const pending = result.failures.length - accepted.length;
  if (pending) io.log(`still pending: ${pending} change(s); the next check lists them.`);
  return refused.length ? 1 : 0;
}

function run(argv, io = { log: console.log, error: console.error }) {
  const arg = (k) => {
    const i = argv.indexOf(k);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const root = path.resolve(arg('--root') || path.join(__dirname, '..'));
  const snapFile = path.resolve(root, arg('--snapshot') || SNAPSHOT_REL);
  const quiet = argv.includes('--quiet');
  const update = argv.includes('--update');
  const prune = argv.includes('--prune');
  const reason = arg('--reason');
  const valuesOf = (flag) => argv.flatMap((a, i) => (a === flag ? [argv[i + 1]] : []));
  // A path relative to the repo root; a leading `./` or legacy `ui/` prefix is read the same.
  const relArg = (p) => posix(String(p)).replace(/^\.\//, '').replace(/^ui\//, '');
  const onlyArgs = valuesOf('--only');
  const keepArgs = valuesOf('--keep');
  const weakerOk = argv.includes('--weaker-ok');
  if ([...onlyArgs, ...keepArgs].some((v) => !v || v.startsWith('--'))) {
    io.error('check-guard-exemptions: --only and --keep each take one path, as the check prints it: --only src/design-rules/__tests__/<file>.test.ts');
    return 2;
  }
  const only = [...new Set(onlyArgs.map(relArg))];
  if (only.length && !update) {
    io.error('check-guard-exemptions: --only narrows --update to the named files; it does nothing alone. Nothing was recorded.');
    return 2;
  }
  if (only.length && keepArgs.length) {
    io.error('check-guard-exemptions: use --only (the files you accept) or --keep (the files you leave pending), not both. Nothing was recorded.');
    return 2;
  }
  if (weakerOk && !only.length) {
    io.error('check-guard-exemptions: --weaker-ok goes with --update --only <path> to accept a weaker guard file by file. Nothing was recorded.');
    return 2;
  }
  if (update && (!reason || !reason.trim())) {
    io.error('check-guard-exemptions: --update needs --reason "<why this guard or ratchet change is intentional>". The reason is recorded in the snapshot.');
    return 2;
  }
  const snapshot = fs.existsSync(snapFile) ? JSON.parse(fs.readFileSync(snapFile, 'utf8')) : null;
  const current = collect(root);

  if (argv.includes('--list')) {
    for (const [rel, f] of Object.entries(current.files))
      for (const [name, entries] of Object.entries(f.lists)) io.log(`${rel}\t${name}\t${f.kinds[name]}\t${entries.length}`);
    return 0;
  }
  if (!snapshot) {
    if (!update) {
      io.error(`check-guard-exemptions: no snapshot at ${posix(path.relative(root, snapFile))}. Create it with: --update --reason "<text>".`);
      return 2;
    }
    writeJson(snapFile, snapshotOf(current, null, reason.trim(), []));
    io.log(`wrote ${posix(path.relative(root, snapFile))}: ${Object.keys(current.files).length} guard files`);
    return 0;
  }

  const result = compare(snapshot, current);
  if (update && only.length) return updateOnly({ io, root, snapFile, snapshot, current, result, only, weakerOk, reason: reason.trim() });
  if (update) {
    const keep = new Set(keepArgs.map(relArg));
    const kept = (line) => [...keep].some((k) => line.startsWith(`${k}:`));
    const accepted = result.failures.filter((f) => !kept(f));
    const recorded = result.notes.filter((n) => !kept(n));
    writeJson(snapFile, snapshotOf(current, snapshot, reason.trim(), accepted.map((f) => brief(f, 160)), { accept: (k) => !keep.has(k) }));
    io.log(`updated ${posix(path.relative(root, snapFile))} (${accepted.length} change(s) accepted, reason: ${reason.trim()}${keep.size ? `; kept as before: ${[...keep].join(', ')}` : ''})`);
    // No change is accepted without a line: each one is printed, and so is what stays pending.
    for (const f of accepted) io.log(`  accepted: ${brief(f, 200)}`);
    for (const n of recorded) io.log(`  recorded: ${n}`);
    const pending = result.failures.length - accepted.length;
    if (pending) io.log(`still pending: ${pending} change(s) of the kept files; the next check lists them.`);
    return 0;
  }
  if (result.failures.length) {
    io.error(`Guard exemption check failed (${result.failures.length}):`);
    for (const f of result.failures) io.error(`  - ${f}`);
    if (prune) io.error('--prune records only a shrink; it changed nothing.');
    return 1;
  }
  if (prune) {
    writeJson(snapFile, snapshotOf(current, snapshot, null, []));
    io.log(`pruned ${posix(path.relative(root, snapFile))}: the shrink is locked in.`);
    return 0;
  }
  if (!quiet) {
    for (const n of result.notes) io.log(`note: ${n}`);
    io.log(`Guard exemptions hold: ${Object.keys(current.files).length} guard files${result.shrinks ? `, ${result.shrinks} shrink(s) to lock in with --prune` : ''}.`);
  }
  return 0;
}

module.exports = { collect, compare, run, discover, parseGuard, FREE_LISTS, SNAPSHOT_REL, DOCS };

if (require.main === module) process.exitCode = run(process.argv.slice(2));
