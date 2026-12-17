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

// Guards `[ime enter]`: Enter never submits while an input method is composing. A person typing Japanese, Chinese or
// Korean presses Enter to confirm a candidate; that press must not send a prompt, rename a chat, open an Ask result or
// save a setting (UI SDK census rows `ime-enter-submit-census` and `text-input-enter-commit`: 0 guards, 11 handlers).
// The parser (not a regex) reads every `.tsx` under `src/` and finds each key handler (`onKeyDown`, `onKeyUp`,
// `onKeyPress`) on a text entry element (`<input>` of a text-like type, `<textarea>`, a kit text field) whose body
// reads Enter. Each one goes through one SDK text helper, imported from `src/sdk`:
//   - `handleEnterKey(e, { policy, submit })` or `isSubmitKey(e, policy)` / `enterIntent(e, policy)` (sdk/core/text/
//     enterKey.ts), which return nothing while composing; or
//   - an early `if (isComposing(e)) return;` (sdk/core/kernel/events.ts) for a handler that also reads other keys.
// A local `e.nativeEvent.isComposing` check does not count: one helper owns the rule (Safari's key code 229 included).
// The pending list names remaining handlers to migrate; it only shrinks.
import path from 'node:path';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { SRC, readSource, sourceFiles } from '../../../test/sourceIndex.ts';

const rel = (abs: string) => path.relative(SRC, abs).split(path.sep).join('/');

/** The SDK helpers that carry the composition guard. */
const GUARDS = new Set(['isComposing', 'isSubmitKey', 'enterIntent', 'handleEnterKey']);
/** Key handler props a text field submits from. */
const KEY_PROPS = new Set(['onKeyDown', 'onKeyUp', 'onKeyPress']);
/** `<input type>` values a person types text into (an input method can compose in each). No type is text. */
const TEXT_TYPES = new Set(['text', 'search', 'url', 'tel', 'email', 'password', 'number']);
/** Kit and product components that render a text field and pass `onKeyDown` to it. */
/** A key event typed for a text field: `React.KeyboardEvent<HTMLTextAreaElement>`, `KeyboardEvent<HTMLInputElement | ...>`. */
const TEXT_KEY_EVENT = /KeyboardEvent<[^>]*HTML(Input|TextArea)Element/;
const TEXT_COMPONENT = /^(?:[A-Z]\w*)?(?:TextField|TextArea|Textarea|SearchField|InlineSearch|HeaderSearch|Input)$/;

export interface EnterHandler {
  /** `file:line` of the key handler prop. */
  at: string;
  /** The element it sits on (`input`, `textarea`, `TextField`, ...). */
  element: string;
  guarded: boolean;
}

const attrOf = (open: ts.JsxOpeningLikeElement, name: string) =>
  open.attributes.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText() === name);

/** Whether a JSX element takes typed text: a textarea, a text-like input, a kit text field, or contentEditable. */
function isTextEntry(open: ts.JsxOpeningLikeElement): boolean {
  const tag = open.tagName.getText();
  if (tag === 'textarea') return true;
  if (attrOf(open, 'contentEditable')) return true;
  if (tag === 'input') {
    const type = attrOf(open, 'type')?.initializer;
    if (!type) return true;
    // A type picked at run time may be text.
    if (!ts.isStringLiteral(type)) return true;
    return TEXT_TYPES.has(type.text);
  }
  const name = tag.split('.').pop() ?? tag;
  return TEXT_COMPONENT.test(name);
}

/** Whether a node's subtree reads the Enter key: `'Enter'` compared or switched on, or key code 13. */
function readsEnter(node: ts.Node): boolean {
  let found = false;
  const visit = (n: ts.Node) => {
    if (found) return;
    if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && n.text === 'Enter') {
      const parent = n.parent;
      if (ts.isBinaryExpression(parent) || ts.isCaseClause(parent)) found = true;
    }
    if (ts.isNumericLiteral(n) && n.text === '13' && ts.isBinaryExpression(n.parent) && /\b(keyCode|which)\b/.test(n.parent.getText())) {
      found = true;
    }
    ts.forEachChild(n, visit);
  };
  visit(node);
  return found;
}

/** Whether a node's subtree calls one of the SDK guard helpers that the file imports from `src/sdk`. */
function callsGuard(node: ts.Node, imported: ReadonlySet<string>): boolean {
  let found = false;
  const visit = (n: ts.Node) => {
    if (found) return;
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && imported.has(n.expression.text)) found = true;
    ts.forEachChild(n, visit);
  };
  visit(node);
  return found;
}

/** The guard helpers a file imports from an SDK module, by local name. */
function sdkGuardImports(sf: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  for (const statement of sf.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    if (!/(^|\/)sdk(\/|$)/.test(statement.moduleSpecifier.text)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const spec of bindings.elements) {
      const original = (spec.propertyName ?? spec.name).text;
      if (GUARDS.has(original)) names.add(spec.name.text);
    }
  }
  return names;
}

/** The function bodies a handler expression stands for: inline, or a named function or const in the same file. */
function handlerBodies(expr: ts.Expression, sf: ts.SourceFile): ts.Node[] {
  if (ts.isArrowFunction(expr) || ts.isFunctionExpression(expr)) return [expr];
  if (!ts.isIdentifier(expr)) return [];
  const name = expr.text;
  const out: ts.Node[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isFunctionDeclaration(n) && n.name?.text === name) out.push(n);
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === name && n.initializer) out.push(n.initializer);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/** Every key handler on a text entry element that reads Enter, and whether an SDK helper guards it. */
export function scanEnterHandlers(fileName: string, text: string): EnterHandler[] {
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const imported = sdkGuardImports(sf);
  // The Enter helpers read Enter themselves, so a handler that calls one handles Enter (and is guarded).
  const enterHelpers = new Set([...imported].filter((name) => name !== 'isComposing'));
  const composingGuards = new Set([...imported].filter((name) => !enterHelpers.has(name)));
  const handlesEnter = (n: ts.Node) => readsEnter(n) || callsGuard(n, enterHelpers);
  // A raw Enter read needs the composing check itself; an Enter helper elsewhere in the handler does not cover it.
  const isGuarded = (n: ts.Node) => (readsEnter(n) ? callsGuard(n, composingGuards) : callsGuard(n, enterHelpers));
  const out: EnterHandler[] = [];
  const found = new Set<ts.Node>();
  const visit = (n: ts.Node) => {
    if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && isTextEntry(n)) {
      for (const prop of n.attributes.properties) {
        if (!ts.isJsxAttribute(prop) || !KEY_PROPS.has(prop.name.getText())) continue;
        const init = prop.initializer;
        if (!init || !ts.isJsxExpression(init) || !init.expression) continue;
        const bodies = handlerBodies(init.expression, sf).filter(handlesEnter);
        if (!bodies.length) continue;
        bodies.forEach((b) => found.add(b));
        const line = sf.getLineAndCharacterOfPosition(prop.getStart(sf)).line + 1;
        out.push({ at: `${fileName}:${line}`, element: n.tagName.getText(), guarded: bodies.every(isGuarded) });
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  // A handler written for a text field and handed on through a prop (the composer's `handleKeyDownInternal`): any
  // function whose event parameter is typed as a text field's key event.
  const typed = (n: ts.Node) => {
    if ((ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isFunctionDeclaration(n)) && n.parameters[0]?.type) {
      const type = n.parameters[0].type.getText(sf);
      if (TEXT_KEY_EVENT.test(type) && !found.has(n) && handlesEnter(n)) {
        const at = `${fileName}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`;
        out.push({ at, element: type, guarded: isGuarded(n) });
      }
    }
    ts.forEachChild(n, typed);
  };
  typed(sf);
  return out;
}

/**
 * Remaining handlers pending migration onto `isCompositionEnter`, by file from `src/`. The list only shrinks.
 */
const PENDING: Readonly<Record<string, string>> = {
};

describe('[ime enter] Enter never submits while an input method composes', () => {
  const handlers = sourceFiles(SRC, { ext: /\.tsx$/ }).flatMap((f) => scanEnterHandlers(rel(f.abs), f.text));

  it('finds the text fields that submit on Enter (the scan is not empty)', () => {
    // TextField menu variant's Enter lives in the select owner (`useSelect`).
    expect(handlers.length).toBeGreaterThanOrEqual(9);
  });

  it('every Enter handler on a text field goes through an SDK text helper', () => {
    const open = handlers.filter((h) => !h.guarded && !(h.at.split(':')[0] in PENDING));
    expect(open.map((h) => `${h.at} <${h.element}>`)).toEqual([]);
  });

  it('the pending list only names handlers that are still open', () => {
    const stillOpen = new Set(handlers.filter((h) => !h.guarded).map((h) => h.at.split(':')[0]));
    expect(Object.keys(PENDING).filter((file) => !stillOpen.has(file))).toEqual([]);
  });
});

describe('the scan itself', () => {
  const head = "import React from 'react';\n";
  const sdk = "import { handleEnterKey, isComposing, isSubmitKey } from '../sdk/core/text/index.ts';\n";

  it('fails a planted handler that submits on Enter with no guard', () => {
    const bad = `${head}export const F = () => <input value="" onKeyDown={(e) => { if (e.key === 'Enter') send(); }} />;`;
    expect(scanEnterHandlers('Bad.tsx', bad)).toEqual([{ at: 'Bad.tsx:2', element: 'input', guarded: false }]);
  });

  it('fails the real Rename dialog with its Enter handler planted back to a raw check', () => {
    const file = path.join(SRC, 'ui/overlays/dialogs/RenameDialog.tsx');
    const real = readSource(file);
    const planted = real.replace(/handleEnterKey\(e, \{ submit \}\);/, "if (e.key === 'Enter') { e.preventDefault(); submit(); }");
    expect(planted).not.toBe(real);
    expect(scanEnterHandlers('RenameDialog.tsx', real).map((h) => h.guarded)).toEqual([true]);
    expect(scanEnterHandlers('RenameDialog.tsx', planted).map((h) => h.guarded)).toEqual([false]);
  });

  it('fails a named handler, a switch on the key and a kit text field', () => {
    const bad = `${head}export const F = () => {
      const onKey = (e) => { switch (e.key) { case 'Enter': go(); } };
      return <><textarea onKeyDown={onKey} /><TextField onKeyDown={(e) => e.key === 'Enter' && save()} /></>;
    };`;
    expect(scanEnterHandlers('Bad.tsx', bad).map((h) => h.guarded)).toEqual([false, false]);
  });

  it('fails a local isComposing check: the SDK helper owns the rule', () => {
    const local = `${head}export const F = () => <input onKeyDown={(e) => { if (e.nativeEvent.isComposing) return; if (e.key === 'Enter') send(); }} />;`;
    expect(scanEnterHandlers('Local.tsx', local)[0]?.guarded).toBe(false);
  });

  it('fails a raw Enter read beside an Enter helper: the helper guards only its own reading', () => {
    const mixed = `${head}${sdk}export const F = () => <textarea onKeyDown={(e) => { if (e.key === 'Enter') send(); handleEnterKey(e, { submit: save }); }} />;`;
    expect(scanEnterHandlers('Mixed.tsx', mixed)[0]?.guarded).toBe(false);
  });

  it('passes handlers guarded by handleEnterKey, isSubmitKey or an early isComposing return', () => {
    const good = `${head}${sdk}export const F = () => <>
      <textarea onKeyDown={(e) => handleEnterKey(e, { policy: 'composer', submit: send })} />
      <input type="search" onKeyDown={(e) => { if (isSubmitKey(e)) send(); }} />
      <input onKeyDown={(e) => { if (isComposing(e)) return; if (e.key === 'Escape') clear(); else if (e.key === 'Enter') send(); }} />
    </>;`;
    expect(scanEnterHandlers('Good.tsx', good).map((h) => h.guarded)).toEqual([true, true, true]);
  });

  it('fails a text field handler handed on through a prop, found by its event type', () => {
    const bad = `${head}export const F = () => {
      const handleKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => { if (e.key === 'Enter' && !e.shiftKey) send(); };
      return <Inner handleKey={handleKey} />;
    };`;
    expect(scanEnterHandlers('Prop.tsx', bad)).toEqual([{ at: 'Prop.tsx:3', element: 'React.KeyboardEvent<HTMLTextAreaElement>', guarded: false }]);
  });

  it('skips Enter on rows and buttons, and inputs no input method types into', () => {
    const rows = `${head}export const F = () => <>
      <div role="button" onKeyDown={(e) => e.key === 'Enter' && open()} />
      <input type="checkbox" onKeyDown={(e) => e.key === 'Enter' && toggle()} />
    </>;`;
    expect(scanEnterHandlers('Rows.tsx', rows)).toEqual([]);
  });
});
