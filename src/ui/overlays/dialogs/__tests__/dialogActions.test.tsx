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

// Dialog footer actions census (source scan + rendered product dialogs + inline AST fallback).
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { ExtensionHostProvider, createExtensionHost } from '../../../../platform/extensions/index.ts';
import { modelOf } from '../../../../features/traces/__tests__/lensTestUtil.ts';
import { DESTRUCTIVE_CONFIRM, dialogFooterFaults } from '../../dialogFooter.ts';
import { Button } from '../../../foundation/Button.tsx';
import { ADK_TONAL_ON_DIALOG, FormDialog, FormTextField } from '../../../../platform/shared/fields.tsx';
import { SRC, UI_KIT_ROOTS, sourcePaths } from '../../../../../test/sourceIndex.ts';

interface Action {
  file: string;
  tag: string;
  variant: string;
  size: string;
  className: string;
}

/** The text of the group that opens at `at` (a brace, paren or bracket), matched by depth. */
function grouped(src: string, at: number): string {
  const open = src[at];
  const close = open === '{' ? '}' : open === '(' ? ')' : ']';
  let depth = 0;
  for (let i = at; i < src.length; i++) {
    if (src[i] === open) depth++;
    else if (src[i] === close && --depth === 0) return src.slice(at, i + 1);
  }
  return '';
}

/** Each opening tag of `name` in `src`, read with brace depth so an arrow (`=>`) in a handler does not end it. */
export function tagsOf(src: string, name: string): string[] {
  const tags: string[] = [];
  for (const m of src.matchAll(new RegExp(`<${name}\\b`, 'g'))) {
    let depth = 0;
    let i = (m.index ?? 0) + m[0].length;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '>' && depth === 0) break;
    }
    tags.push(src.slice(m.index ?? 0, i + 1));
  }
  return tags;
}

/** An attribute's value as written: `"text"` or `{expression}` (brace depth), or null. */
export function attrOf(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`\\s${name}=`));
  if (!m) return null;
  const at = (m.index ?? 0) + m[0].length;
  if (tag[at] === '"') return tag.slice(at, tag.indexOf('"', at + 1) + 1);
  if (tag[at] === '{') return grouped(tag, at);
  return null;
}

/** The JSX a same-file `const name = …;` holds, read with depth up to its `;`. */
function constValue(src: string, name: string): string | null {
  const m = src.match(new RegExp(`const ${name}\\s*(?::[^=]+)?=\\s*`));
  if (!m) return null;
  let depth = 0;
  for (let i = (m.index ?? 0) + m[0].length; i < src.length; i++) {
    const c = src[i];
    if (c === '(' || c === '{' || c === '[') depth++;
    else if (c === ')' || c === '}' || c === ']') depth--;
    else if (c === ';' && depth === 0) return src.slice((m.index ?? 0) + m[0].length, i);
  }
  return null;
}

/** The actions block of every `Dialog` and `FormDialog` tag in a file, with same-file `const` actions resolved. */
export function actionBlocks(src: string): { block: string; unresolved?: string }[] {
  const out: { block: string; unresolved?: string }[] = [];
  for (const tag of [...tagsOf(src, 'FormDialog'), ...tagsOf(src, 'Dialog')]) {
    const value = attrOf(tag, 'actions');
    if (!value) continue;
    const name = value.match(/^\{\s*([A-Za-z_$][\w$]*)\s*\}$/)?.[1];
    if (!name) {
      out.push({ block: value });
      continue;
    }
    const held = constValue(src, name);
    out.push(held ? { block: held } : { block: '', unresolved: name });
  }
  return out;
}

/** Button props spread from a shared constant (`{...ACC_CARD_BUTTON}`): its `variant`, `size` and `className`. */
const spreads = new Map<string, Record<string, string>>();
function spreadProps(name: string): Record<string, string> | null {
  if (spreads.has(name)) return spreads.get(name) ?? null;
  for (const abs of sourcePaths(UI_KIT_ROOTS, { ext: /\.tsx?$/ })) {
    const m = fs.readFileSync(abs, 'utf8').match(new RegExp(`export const ${name}\\s*=\\s*(\\{[^}]*\\})`));
    if (!m) continue;
    const props: Record<string, string> = {};
    for (const [, key, value] of m[1].matchAll(/(\w+):\s*'([^']*)'/g)) props[key] = value;
    spreads.set(name, props);
    return props;
  }
  return null;
}

/** Every `<Button>` (and raw `<button>`) in a dialog's actions, with its variant, size and className as written. */
function dialogActions(): { actions: Action[]; raw: string[]; unresolved: string[] } {
  const actions: Action[] = [];
  const raw: string[] = [];
  const unresolved: string[] = [];
  for (const abs of sourcePaths(UI_KIT_ROOTS, { ext: /\.tsx$/ })) {
    if (abs.includes(`${path.sep}gallery${path.sep}`) || abs.includes(`${path.sep}__tests__${path.sep}`)) continue;
    const src = fs.readFileSync(abs, 'utf8');
    if (!/<(FormDialog|Dialog)\b/.test(src)) continue;
    const file = path.relative(SRC, abs).split(path.sep).join('/');
    for (const { block, unresolved: name } of actionBlocks(src)) {
      if (name) unresolved.push(`${file}: actions={${name}}`);
      if (/<button\b/.test(block)) raw.push(file);
      for (const tag of tagsOf(block, 'Button')) {
        const spread = tag.match(/\{\.\.\.([A-Z][A-Z0-9_]*)\}/)?.[1];
        const shared = spread ? spreadProps(spread) : null;
        if (spread && !shared) unresolved.push(`${file}: {...${spread}}`);
        actions.push({
          file,
          tag,
          variant: (attrOf(tag, 'variant') ?? shared?.variant ?? '(none)').replace(/^"|"$/g, ''),
          size: (attrOf(tag, 'size') ?? shared?.size ?? '(default)').replace(/^"|"$/g, ''),
          className: [attrOf(tag, 'className'), shared?.className].filter(Boolean).join(' '),
        });
      }
    }
  }
  return { actions, raw, unresolved };
}

const VARIANTS = new Set(['on-surface', 'tonal-kit', 'tonal-dialog', 'destructive']);

/** Why an action breaks the rule, or null. A variant chosen at run time must name only allowed variants. */
export function fault(a: Pick<Action, 'file' | 'variant' | 'size' | 'className'>): string | null {
  const variants = a.variant.match(/'([^']+)'/g)?.map((v) => v.slice(1, -1)) ?? [a.variant];
  if (!variants.every((v) => VARIANTS.has(v))) return `variant ${a.variant}`;
  if (a.size !== 'ui-small') return `size ${a.size}`;
  if (/!bg-|!text-/.test(a.className)) return `override ${a.className}`;
  if (variants.length === 1 && variants[0] === 'destructive' && /ADK_TONAL_ON_DIALOG/.test(a.className)) return 'tonal dark override on a destructive confirm';
  const kit = a.file.startsWith('ui/');
  if (kit && variants.includes('tonal-kit')) return 'tonal-kit in a kit dialog: use tonal-dialog';
  if (!kit && variants.length === 1 && variants[0] === 'tonal-kit' && !/ADK_TONAL_ON_DIALOG/.test(a.className)) return 'tonal without ADK_TONAL_ON_DIALOG';
  return null;
}

const DESTRUCTIVE_PINS: { file: string; what: string; test: (a: Action) => boolean }[] = [
  { file: 'features/playground/PlaygroundDialogs.tsx', what: 'Delete session', test: (a) => a.tag.includes('id="adk-delete-session-confirm"') && a.variant === 'destructive' },
  { file: 'platform/fleet/AgentIdentitySection.tsx', what: 'Revoke Google access', test: (a) => a.tag.includes('-revoke-confirm') && a.variant === 'destructive' },
  { file: 'features/fleet/extensionRows/FleetBulk.tsx', what: 'a destructive bulk action', test: (a) => /option\.destructive\s*\?\s*'destructive'/.test(a.variant) },
  { file: 'ui/overlays/dialogs/DeleteConfirmDialog.tsx', what: 'Delete', test: (a) => a.variant === 'destructive' },
];

const KNOWN: Record<string, string> = {
  'features/sources/SourceSetupDialog.tsx': 'override !bg-transparent border border-ui-on-surface-low',
};

describe('dialog footer actions', () => {
  it('are a text Cancel, a tonal or destructive confirm, all 36px, kit Buttons only, with no imitating overrides', () => {
    const { actions, raw, unresolved } = dialogActions();
    expect(actions.length).toBeGreaterThanOrEqual(40);
    const all = actions.map((a) => ({ file: a.file, fault: fault(a) })).filter((a) => a.fault);
    const faults = all.filter((a) => KNOWN[a.file] !== a.fault);
    expect(faults).toEqual([]);
    for (const [file, why] of Object.entries(KNOWN)) expect(all.some((a) => a.file === file && a.fault === why), file).toBe(true);
    expect(raw).toEqual([]);
    expect(unresolved).toEqual([]);
  });

  it('keeps the known destructive confirms destructive', () => {
    const { actions } = dialogActions();
    for (const pin of DESTRUCTIVE_PINS) {
      expect(actions.some((a) => a.file === pin.file && pin.test(a)), `${pin.file}: ${pin.what}`).toBe(true);
    }
  });

  it('the rule catches the shapes it guards', () => {
    const base = { file: 'features/x/X.tsx', size: 'ui-small', className: '' };
    expect(fault({ ...base, variant: 'tonal' })).toMatch(/variant/);
    expect(fault({ ...base, variant: 'text' })).toMatch(/variant/);
    expect(fault({ ...base, variant: 'tonal-kit', size: '(default)', className: '{ADK_TONAL_ON_DIALOG}' })).toMatch(/size/);
    expect(fault({ ...base, variant: 'tonal-kit', className: "{d ? '!bg-ui-error !text-ui-surface-bright' : ADK_TONAL_ON_DIALOG}" })).toMatch(/override/);
    expect(fault({ ...base, variant: 'destructive', className: '{ADK_TONAL_ON_DIALOG}' })).toMatch(/destructive/);
    expect(fault({ ...base, file: 'ui/overlays/dialogs/X.tsx', variant: 'tonal-kit' })).toMatch(/tonal-dialog/);
    expect(fault({ ...base, variant: 'on-surface' })).toBeNull();
    expect(fault({ ...base, variant: 'tonal-dialog' })).toBeNull();
    expect(fault({ ...base, variant: "option.destructive ? 'destructive' : 'tonal-kit'", className: '{option.destructive ? undefined : ADK_TONAL_ON_DIALOG}' })).toBeNull();
  });

  it('reads a className after an arrow-function prop, a const actions block and a raw button', () => {
    const arrow = '<Button variant="destructive" size="ui-small" onClick={() => go()} className={ADK_TONAL_ON_DIALOG}>Delete</Button>';
    const [tag] = tagsOf(arrow, 'Button');
    expect(attrOf(tag, 'className')).toBe('{ADK_TONAL_ON_DIALOG}');
    expect(fault({ file: 'features/x/X.tsx', variant: 'destructive', size: 'ui-small', className: attrOf(tag, 'className') ?? '' })).toMatch(/destructive/);
    const held = [
      'const actions = (',
      '  <>',
      '    <Button variant="tonal" size="ui-small" onClick={() => setOpen(false)}>Save</Button>',
      '    <button type="button">Cancel</button>',
      '  </>',
      ');',
      'return <FormDialog open actions={actions} />;',
    ].join('\n');
    const [block] = actionBlocks(held);
    expect(block.unresolved).toBeUndefined();
    expect(tagsOf(block.block, 'Button')).toHaveLength(1);
    expect(/<button\b/.test(block.block)).toBe(true);
    expect(actionBlocks('return <FormDialog open actions={fromProps} />;')[0].unresolved).toBe('fromProps');
  });
});

// ---- Merged from productDialogFooters.test.tsx: rendered product dialogs + inline AST check ----

const EXPORTED_DIALOG = /export (?:const|function) ([A-Z][A-Za-z0-9]*Dialog)\b/g;

function exportedDialogs(): { file: string; name: string }[] {
  const out: { file: string; name: string }[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === '__tests__' || entry.name === 'gallery' || entry.name === 'node_modules') continue;
        walk(full);
      } else if (entry.name.endsWith('.tsx') && !entry.name.includes('.test.')) {
        const src = fs.readFileSync(full, 'utf8');
        for (const m of src.matchAll(EXPORTED_DIALOG)) out.push({ file: path.relative(SRC, full), name: m[1] as string });
      }
    }
  };
  walk(SRC);
  return out.sort((a, b) => `${a.file}#${a.name}`.localeCompare(`${b.file}#${b.name}`));
}

const noop = () => {};
const FIX = { title: 'Fixture', name: 'billing_assistant', label: 'Fixture' };

const SHARED: Record<string, unknown> = {
  open: true,
  isOpen: true,
  onClose: noop,
  onCancel: noop,
  onConfirm: noop,
  onSubmit: noop,
  onSave: noop,
  onDone: noop,
  onOpenChange: noop,
  onRename: noop,
  onDelete: noop,
  title: FIX.title,
  name: FIX.name,
  agent: FIX.name,
  appName: FIX.name,
  id: 'fixture-dialog',
  idPrefix: 'fixture',
  onStart: noop,
  app: FIX.name,
  project: 'fixture-project',
  region: 'us-central1',
  runtimes: [],
  deployments: [],
  owners: [],
  exps: [],
  apps: [FIX.name],
  rows: [],
  catalog: [],
  shown: [],
  defaults: [],
  canMutate: true,
  currentName: FIX.name,
  table: 'fixture.table',
  sql: 'SELECT 1',
  traceId: 'fixture-trace',
  listLabel: FIX.label,
  minError: FIX.label,
  lead: FIX.label,
};

interface Needs {
  props?: () => Record<string, unknown> | Promise<Record<string, unknown>>;
  route?: string;
  before?: () => void;
}

const OWNERS = new Set(['platform/shared/fields.tsx#FormDialog']);

const NEEDS_PROPS: Record<string, Needs> = {
  'ui/overlays/dialogs/DeleteConfirmDialog.tsx#DeleteConfirmDialog': { props: () => ({ itemName: FIX.name, itemType: FIX.label }) },
  'ui/overlays/dialogs/RenameDialog.tsx#RenameDialog': { props: () => ({ initialName: FIX.name }) },
  'features/playground/PlaygroundDialogs.tsx#RenameSessionDialog': { props: () => ({ onRename: async () => {} }) },
  'platform/fleet/ActionInfoDialog.tsx#ActionInfoDialog': { props: () => ({ info: { title: FIX.title, body: FIX.label, blocks: [] } }) },
  'platform/lifecycle/CliStepDialog.tsx#CliStepDialog': { route: '/?cli=scaffold' },
  'features/sources/SourceSetupDialog.tsx#SourceSetupDialog': {
    props: () => ({
      entry: {
        id: 'cloud_monitoring',
        label: FIX.label,
        category: 'reliability',
        status: 'needs_setup',
        feeds: [],
        requirements: [{ kind: 'api', id: 'monitoring.googleapis.com', label: FIX.label, satisfied: false, who: 'self', self_serve: true, how: { command: 'gcloud --version' } }],
      },
    }),
  },
  'features/traces/MakeEvalCaseDialog.tsx#MakeEvalCaseDialog': {
    props: () => ({ model: modelOf({ schema_version: 'ATIF-v1.4', session_id: 'fixture', agent: { name: FIX.name }, steps: [{ step_id: 1, source: 'user', message: FIX.label }] }) }),
  },
  'platform/shared/PickOrderDialog.tsx#PickOrderDialog': {
    props: () => ({ catalog: [{ key: 'a', label: FIX.label }], shown: ['a'], defaults: ['a'], onApply: noop }),
  },
  'features/fleet/tables/AllAgentsColumnsDialog.tsx#AllAgentsColumnsDialog': { props: () => ({ onApply: noop, onChange: noop }) },
  'features/metrics/KeyMetricsDialog.tsx#KeyMetricsDialog': { props: () => ({ onApply: noop, onChange: noop }) },
};

const KNOWN_FAULTS: Record<string, string[]> = {};

class Catch extends React.Component<{ children: React.ReactNode; onError: (error: Error) => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    this.props.onError(error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function anyValue(): unknown {
  const listMethod = (key: PropertyKey) => (typeof key === 'string' && typeof ([] as unknown as Record<string, unknown>)[key] === 'function' ? key : null);
  const textMethod = (key: PropertyKey) => (typeof key === 'string' && typeof ('' as unknown as Record<string, unknown>)[key] === 'function' ? key : null);
  return new Proxy(() => {}, {
    get(_target, key) {
      if (key === Symbol.toPrimitive || key === 'toString' || key === 'valueOf') return () => '';
      if (key === Symbol.iterator) return function* () {};
      if (typeof key === 'symbol' || key === 'then' || key === '$$typeof') return undefined;
      if (key === 'length') return 0;
      const list = listMethod(key);
      if (list) return (...args: unknown[]) => (([] as unknown as Record<string, (...a: unknown[]) => unknown>)[list] as (...a: unknown[]) => unknown).apply([], args);
      const text = textMethod(key);
      if (text) return (...args: unknown[]) => (('' as unknown as Record<string, (...a: unknown[]) => unknown>)[text] as (...a: unknown[]) => unknown).apply('', args);
      return anyValue();
    },
    apply: () => anyValue(),
  });
}

function propsWithFallback(given: Record<string, unknown>): Record<string, unknown> {
  return new Proxy(given, {
    get: (target, key) => (key in target || typeof key === 'symbol' || key === 'children' || key === 'ref' || key === 'key' ? Reflect.get(target, key) : anyValue()),
  });
}

type AnyComponent = React.ComponentType<Record<string, unknown>> & { type?: unknown; render?: (props: unknown, ref: unknown) => React.ReactNode };

function withFallbackProps(Component: AnyComponent, given: Record<string, unknown>): React.ComponentType | null {
  const props = propsWithFallback(given);
  let inner: unknown = Component;
  while (inner && typeof inner === 'object' && 'type' in (inner as object)) inner = (inner as { type: unknown }).type;
  if (inner && typeof inner === 'object' && typeof (inner as { render?: unknown }).render === 'function') {
    const renderFn = (inner as { render: (p: unknown, r: unknown) => React.ReactNode }).render;
    return function FallbackShim() {
      return <>{renderFn(props, null)}</>;
    };
  }
  if (typeof inner === 'function' && !(inner as { prototype?: { isReactComponent?: unknown } }).prototype?.isReactComponent) {
    const fn = inner as (p: unknown) => React.ReactNode;
    return function FallbackShim() {
      return <>{fn(props)}</>;
    };
  }
  return null;
}

async function mountOpen(Component: React.ComponentType<Record<string, unknown>>, props: Record<string, unknown>, route = '/'): Promise<{ panel: Element | null; error: Error | null }> {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false, staleTime: Infinity } } });
  let error: Error | null = null;
  const quiet = console.error;
  console.error = () => {};
  try {
    render(
      <QueryClientProvider client={client}>
        <ExtensionHostProvider host={createExtensionHost()}>
          <ThemeProvider>
            <MemoryRouter initialEntries={[route]}>
              <Catch onError={(e) => (error = e)}>
                <Component {...props} />
              </Catch>
            </MemoryRouter>
          </ThemeProvider>
        </ExtensionHostProvider>
      </QueryClientProvider>,
    );
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 40)));
  } catch (e) {
    error = e as Error;
  } finally {
    console.error = quiet;
  }
  const panel = document.querySelector('[role="dialog"], [role="alertdialog"]');
  return { panel, error };
}

type Judged = { how: 'rendered' | 'fallback' | 'source'; faults: string[] };

async function judgeDialog(file: string, name: string, Component: AnyComponent, text: string): Promise<Judged> {
  const needs = NEEDS_PROPS[`${file}#${name}`] ?? {};
  const given = { ...SHARED, ...((await needs.props?.()) ?? {}) };
  needs.before?.();
  const first = await mountOpen(Component, given, needs.route);
  if (first.panel && !first.error) return { how: 'rendered', faults: dialogFooterFaults(first.panel) };
  cleanup();
  document.body.innerHTML = '';
  const Shim = withFallbackProps(Component, given);
  if (Shim) {
    const second = await mountOpen(Shim as React.ComponentType<Record<string, unknown>>, {}, needs.route);
    if (second.panel && !second.error) return { how: 'fallback', faults: dialogFooterFaults(second.panel) };
    cleanup();
    document.body.innerHTML = '';
  }
  return { how: 'source', faults: await sourceFooterFaults(file, text, new Set([name])) };
}

async function renderExported(file: string, name: string): Promise<Judged> {
  const mod = (await import(/* @vite-ignore */ path.join(SRC, file))) as Record<string, AnyComponent>;
  const Component = mod[name];
  const text = fs.readFileSync(path.join(SRC, file), 'utf8');
  if (!Component) return { how: 'source', faults: await sourceFooterFaults(file, text, new Set([name])) };
  return judgeDialog(file, name, Component, text);
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('style');
});

const dialogs = exportedDialogs().filter((d) => !OWNERS.has(`${d.file}#${d.name}`));

describe('the rendered footer rule on every exported product dialog', () => {
  it('finds the product dialogs (the census is not empty)', () => {
    expect(dialogs.length).toBeGreaterThan(15);
  });

  for (const { file, name } of dialogs) {
    it(`${name} (${file}) holds the footer rule`, async () => {
      const judged = await renderExported(file, name);
      expect(judged.faults, `${name}, judged ${judged.how === 'source' ? 'from its source' : 'rendered'}: its footer breaks the dialog footer rule (src/ui/overlays/dialogFooter.ts). Fix the footer: a text Cancel first, the confirm last, tonal or the destructive fill`).toEqual(
        KNOWN_FAULTS[`${file}#${name}`] ?? [],
      );
    });
  }
});

function topLevel(sf: ts.SourceFile): Map<string, ts.Node> {
  const out = new Map<string, ts.Node>();
  for (const st of sf.statements) {
    if (ts.isFunctionDeclaration(st) && st.name) out.set(st.name.text, st);
    else if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name)) out.set(d.name.text, d);
  }
  return out;
}

function dialogTags(sf: ts.SourceFile): { holder: string; tag: ts.JsxOpeningLikeElement }[] {
  const out: { holder: string; tag: ts.JsxOpeningLikeElement }[] = [];
  for (const [holder, node] of topLevel(sf)) {
    const visit = (n: ts.Node) => {
      if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && ts.isIdentifier(n.tagName) && /^(Form)?Dialog$/.test(n.tagName.text)) out.push({ holder, tag: n });
      ts.forEachChild(n, visit);
    };
    visit(node);
  }
  return out;
}

function reachedFrom(sf: ts.SourceFile, roots: ReadonlySet<string>): Set<string> {
  const decls = topLevel(sf);
  const uses = new Map<string, Set<string>>();
  for (const [name, node] of decls) {
    const tags = new Set<string>();
    const visit = (n: ts.Node) => {
      if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && ts.isIdentifier(n.tagName)) tags.add(n.tagName.text);
      ts.forEachChild(n, visit);
    };
    visit(node);
    uses.set(name, tags);
  }
  const reached = new Set([...decls.keys()].filter((n) => roots.has(n)));
  for (let grew = true; grew; ) {
    grew = false;
    for (const name of [...reached]) for (const tag of uses.get(name) ?? []) if (uses.has(tag) && !reached.has(tag)) grew = Boolean(reached.add(tag));
  }
  return reached;
}

function constBefore(sf: ts.SourceFile, name: string, at: number): ts.Expression | undefined {
  let found: ts.Expression | undefined;
  const visit = (n: ts.Node) => {
    if (n.pos > at) return;
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === name && n.initializer) found = n.initializer;
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}

const unwrap = (e: ts.Expression): ts.Expression => (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) ? unwrap(e.expression) : e);

function attrStrings(tag: ts.JsxOpeningLikeElement, name: string): string[] | null {
  const attr = tag.attributes.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText() === name);
  if (!attr) return null;
  const init = attr.initializer;
  if (!init) return ['true'];
  if (ts.isStringLiteral(init)) return [init.text];
  const fold = (e: ts.Expression): string[] => {
    e = unwrap(e);
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return [e.text];
    if (ts.isConditionalExpression(e)) return [...fold(e.whenTrue), ...fold(e.whenFalse)];
    return [];
  };
  return ts.isJsxExpression(init) && init.expression ? fold(init.expression) : [];
}

interface SourceButton {
  kit: boolean;
  variants: (string | null)[];
  small: boolean;
  label: ts.Node[];
}

function buttonsOf(sf: ts.SourceFile, value: ts.Node, depth = 0): SourceButton[] {
  if (depth > 6) return [];
  if (ts.isJsxExpression(value)) return value.expression ? buttonsOf(sf, value.expression, depth + 1) : [];
  if (ts.isParenthesizedExpression(value) || ts.isAsExpression(value)) return buttonsOf(sf, value.expression, depth + 1);
  if (ts.isIdentifier(value)) {
    const init = constBefore(sf, value.text, value.pos);
    return init ? buttonsOf(sf, init, depth + 1) : [];
  }
  if (ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return buttonsOf(sf, value.right, depth + 1);
  if (ts.isConditionalExpression(value)) return buttonsOf(sf, value.whenTrue, depth + 1);
  if (ts.isJsxFragment(value)) return value.children.flatMap((c) => buttonsOf(sf, c, depth + 1));
  if (ts.isJsxElement(value) || ts.isJsxSelfClosingElement(value)) {
    const tag = ts.isJsxElement(value) ? value.openingElement : value;
    const name = tag.tagName.getText(sf);
    const children = ts.isJsxElement(value) ? [...value.children] : [];
    if (name === 'Button' || name === 'button') {
      const variants = name === 'Button' ? (attrStrings(tag, 'variant') ?? [null]) : [null];
      const sizes = attrStrings(tag, 'size') ?? ['small'];
      return [{ kit: name === 'Button', variants: variants.length ? variants : [null], small: name === 'Button' && sizes.length > 0 && sizes.every((s) => s === 'ui-small'), label: children }];
    }
    if (/^[a-z]/.test(name)) return children.flatMap((c) => buttonsOf(sf, c, depth + 1));
    return [];
  }
  return [];
}

async function labelText(file: string, sf: ts.SourceFile, parts: ts.Node[]): Promise<string> {
  const imports = new Map<string, { spec: string; name: string }>();
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier) || !st.importClause?.namedBindings) continue;
    const nb = st.importClause.namedBindings;
    if (ts.isNamedImports(nb)) for (const el of nb.elements) imports.set(el.name.text, { spec: st.moduleSpecifier.text, name: (el.propertyName ?? el.name).text });
  }
  const imported = async (local: string): Promise<unknown> => {
    const hit = imports.get(local);
    if (!hit) return undefined;
    const base = hit.spec.startsWith('.') ? path.resolve(path.dirname(path.join(SRC, file)), hit.spec) : hit.spec.startsWith('@/') ? path.resolve(SRC, '..', hit.spec.slice(2)) : null;
    if (!base) return undefined;
    try {
      return ((await import(/* @vite-ignore */ base)) as Record<string, unknown>)[hit.name];
    } catch {
      return undefined;
    }
  };
  const value = async (e: ts.Node): Promise<unknown> => {
    if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e)) return value(e.expression);
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text;
    if (ts.isIdentifier(e)) {
      const init = constBefore(sf, e.text, e.pos);
      return init ? value(init) : imported(e.text);
    }
    if (ts.isPropertyAccessExpression(e)) {
      const obj = await value(e.expression);
      return obj && typeof obj === 'object' ? (obj as Record<string, unknown>)[e.name.text] : undefined;
    }
    if (ts.isObjectLiteralExpression(e)) {
      const out: Record<string, unknown> = {};
      for (const p of e.properties) if (ts.isPropertyAssignment(p)) out[p.name.getText(sf)] = await value(p.initializer);
      return out;
    }
    return undefined;
  };
  let text = '';
  for (const part of parts) {
    if (ts.isJsxText(part)) text += part.text;
    else if (ts.isJsxExpression(part) && part.expression) {
      const v = await value(part.expression);
      if (typeof v === 'string') text += v;
    }
  }
  return text.replace(/\s+/g, ' ').trim();
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

async function sourceFooterFaults(file: string, text: string, holders: ReadonlySet<string> | null): Promise<string[]> {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const reached = holders ? reachedFrom(sf, holders) : null;
  const faults = new Set<string>();
  for (const { holder, tag } of dialogTags(sf)) {
    if (reached && !reached.has(holder)) continue;
    const actions = tag.attributes.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText(sf) === 'actions');
    if (!actions?.initializer) continue;
    const buttons = buttonsOf(sf, actions.initializer);
    const labels = await Promise.all(buttons.map((b) => labelText(file, sf, b.label)));
    const role = attrStrings(tag, 'role')?.includes('alertdialog') ? 'alertdialog' : 'dialog';
    const picks: (string | null)[][] = [buttons.map((b) => b.variants[0] ?? null)];
    buttons.forEach((b, i) => b.variants.slice(1).forEach((v) => picks.push(buttons.map((o, j) => (j === i ? v : (o.variants[0] ?? null))))));
    for (const pick of picks) {
      const panel = document.createElement('div');
      panel.setAttribute('role', role);
      panel.innerHTML = `<footer>${buttons
        .map((b, i) => `<button${b.kit && pick[i] ? ` data-variant="${escapeHtml(pick[i]!)}"` : ''}${b.small ? ' class="h-[36px]"' : ''}>${escapeHtml(labels[i] ?? '')}</button>`)
        .join('')}</footer>`;
      for (const f of dialogFooterFaults(panel)) faults.add(f);
    }
  }
  return [...faults];
}

describe('every product dialog holds the footer rule, drawn or read', () => {
  const rendered = new Set(exportedDialogs().map((d) => `${d.file}#${d.name}`));

  it('reads an inline dialog as unrendered and a part of a rendered dialog as rendered', () => {
    const text = [
      'const Inner = () => <FormDialog open title="x" actions={null} />;',
      'export function PickDialog() { return <Inner />; }',
      'function Page() { return <><Dialog open /><PickDialog /></>; }',
    ].join('\n');
    const sf = ts.createSourceFile('Page.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const reached = reachedFrom(sf, new Set(['PickDialog']));
    expect(dialogTags(sf).filter((t) => !reached.has(t.holder)).map((t) => t.holder)).toEqual(['Page']);
  });

  it('every inline dialog site (one no exported dialog draws) holds the rule, read from its source', async () => {
    const faults: Record<string, string[]> = {};
    const inline = new Set<string>();
    const walk = async (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === '__tests__' || entry.name === 'gallery' || entry.name === 'node_modules') continue;
          await walk(full);
        } else if (entry.name.endsWith('.tsx') && !entry.name.includes('.test.')) {
          const text = fs.readFileSync(full, 'utf8');
          if (!/<(Form)?Dialog\b/.test(text)) continue;
          const file = path.relative(SRC, full).split(path.sep).join('/');
          const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
          const exported = [...rendered].filter((k) => k.startsWith(`${file}#`)).map((k) => k.slice(file.length + 1));
          const reached = reachedFrom(sf, new Set(exported));
          for (const holder of new Set(dialogTags(sf).map((t) => t.holder).filter((h) => !reached.has(h)))) {
            const key = `${file}#${holder}`;
            inline.add(key);
            const found = await sourceFooterFaults(file, text, new Set([holder]));
            if (found.length) faults[key] = found;
          }
        }
      }
    };
    await walk(SRC);
    expect(inline.size).toBeGreaterThanOrEqual(4);
    expect(
      faults,
      'an inline dialog whose footer breaks the dialog footer rule (src/ui/overlays/dialogFooter.ts): a text Cancel first, the confirm last, tonal or the destructive fill. Prefer an exported `*Dialog` component, or DeleteConfirmDialog (src/sdk/docs/popups.md)',
    ).toEqual(Object.fromEntries(Object.entries(KNOWN_FAULTS).filter(([k]) => inline.has(k))));
    expect(Object.keys(KNOWN_FAULTS).filter((k) => !rendered.has(k) && !inline.has(k))).toEqual([]);
  });
});

const T = { delete: 'Delete schedule', cancel: 'Cancel', save: 'Save', title: 'Edit schedule', cron: 'Cron' };

const HonestScheduleDialog: React.FC<{ open: boolean; schedule: { id: string; cron: string } | null; onClose: () => void; onSave: (cron: string) => void }> = ({
  open,
  schedule,
  onClose,
  onSave,
}) => {
  const [cron, setCron] = React.useState(schedule?.cron ?? '');
  if (!schedule) return null;
  return (
    <FormDialog
      id={`schedule-${schedule.id}`}
      open={open}
      onClose={onClose}
      title={T.title}
      onSubmit={() => onSave(cron)}
      actions={
        <>
          <Button id="schedule-cancel" type="button" variant="on-surface" size="ui-small" onClick={onClose}>
            {T.cancel}
          </Button>
          <Button id="schedule-save" type="submit" variant="tonal-kit" size="ui-small" className={ADK_TONAL_ON_DIALOG}>
            {T.save}
          </Button>
        </>
      }
    >
      <FormTextField id="schedule-cron" label={T.cron} value={cron} onChange={(e) => setCron(e.target.value)} />
    </FormDialog>
  );
};

const TonalDeleteDialog: React.FC<{ open: boolean; schedule: { id: string; steps: string[] } | null; onClose: () => void }> = ({ open, schedule, onClose }) =>
  schedule ? (
    <FormDialog
      id={`schedule-delete-${schedule.id}`}
      open={open}
      onClose={onClose}
      title={T.title}
      actions={
        <>
          <Button id="schedule-delete-cancel" type="button" variant="on-surface" size="ui-small" onClick={onClose}>
            {T.cancel}
          </Button>
          <Button id="schedule-delete-confirm" type="submit" variant="tonal-kit" size="ui-small" className={ADK_TONAL_ON_DIALOG}>
            {T.delete}
          </Button>
        </>
      }
    >
      {schedule.steps.map((s) => (
        <p key={s}>{s}</p>
      ))}
    </FormDialog>
  ) : null;

describe('the judge passes an honest new dialog and fails a wrong one, with no list entry', () => {
  it('passes HonestScheduleDialog, drawn through the fallback props', async () => {
    expect(await judgeDialog('features/x/HonestScheduleDialog.tsx', 'HonestScheduleDialog', HonestScheduleDialog as AnyComponent, '')).toEqual({ how: 'fallback', faults: [] });
  });

  it('fails a tonal destructive confirm, drawn through the fallback props (it reads `schedule.steps.map`)', async () => {
    expect(await judgeDialog('features/x/TonalDeleteDialog.tsx', 'TonalDeleteDialog', TonalDeleteDialog as AnyComponent, '')).toEqual({
      how: 'fallback',
      faults: ['"Delete schedule" destroys but is not the destructive fill'],
    });
  });

  const inline = (tag: 'FormDialog' | 'Dialog', confirm: string) =>
    [
      "import { MENU_DELETE } from '../../copy.ts';",
      "const NAMES = { cancel: 'Cancel' };",
      'function Page({ open }: { open: boolean }) {',
      `  return <div><${tag} open={open} title="t" actions={<><Button variant="on-surface" size="ui-small">{NAMES.cancel}</Button>${confirm}</>} /></div>;`,
      '}',
    ].join('\n');

  for (const tag of ['FormDialog', 'Dialog'] as const) {
    it(`reads an inline ${tag}: a destructive fill passes, a tonal delete and a raw button fail`, async () => {
      expect(await sourceFooterFaults('features/x/Page.tsx', inline(tag, '<Button variant="destructive" size="ui-small">{MENU_DELETE}</Button>'), null)).toEqual([]);
      expect(await sourceFooterFaults('features/x/Page.tsx', inline(tag, '<Button variant="tonal-kit" size="ui-small">{MENU_DELETE}</Button>'), null)).toEqual([
        '"Delete" destroys but is not the destructive fill',
      ]);
      expect(await sourceFooterFaults('features/x/Page.tsx', inline(tag, '<button className="h-9">Go</button>'), null)).toEqual(['"Go" is not a kit Button', '"Go" is not 36px']);
      expect(
        await sourceFooterFaults('features/x/Page.tsx', inline(tag, '<Button variant={gone ? \'destructive\' : \'tonal-dialog\'} size="ui-small">{MENU_DELETE}</Button>'), null),
      ).toEqual(['"Delete" destroys but is not the destructive fill']);
    });
  }
});

describe('the guard sees the faults it bans', () => {
  const panelWith = (markup: string, role = 'dialog') => {
    document.body.innerHTML = `<div role="${role}"><footer>${markup}</footer></div>`;
    return document.querySelector(`[role="${role}"]`)!;
  };
  const kit = (variant: string, label: string) => `<button data-variant="${variant}" class="h-[36px]">${label}</button>`;

  it('a destructive confirm turned tonal fails, by its words or by the alert dialog role', () => {
    expect(dialogFooterFaults(panelWith(kit('on-surface', 'Cancel') + kit('tonal-dialog', 'Delete session')))).toEqual([
      '"Delete session" destroys but is not the destructive fill',
    ]);
    expect(dialogFooterFaults(panelWith(kit('on-surface', 'Cancel') + kit('tonal-dialog', 'Confirm'), 'alertdialog'))).toHaveLength(1);
    expect(dialogFooterFaults(panelWith(kit('on-surface', 'Cancel') + kit('destructive', 'Delete session')))).toEqual([]);
    expect(DESTRUCTIVE_CONFIRM.test('Revoke access')).toBe(true);
    expect(DESTRUCTIVE_CONFIRM.test('Save')).toBe(false);
  });
});
