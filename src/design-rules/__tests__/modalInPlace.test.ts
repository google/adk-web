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

// Guards "A modal opens on the page that opened it" (`[modal in place]`, `rules/modal-in-place.md`):
// opening a dialog keeps the current background page intact rather than navigating to a placeholder route.
import path from 'node:path';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { sourceFiles, PRODUCT_ROOTS, SRC } from '../../../test/sourceIndex.ts';

const rel = (abs: string) => path.relative(SRC, abs).split(path.sep).join('/');
const product = sourceFiles(PRODUCT_ROOTS);

/** Where the old `/new-agent` address may be named: its route, crumb, level and address tables. */
const NEW_AGENT_ADDRESS: Readonly<Record<string, string>> = {
  'app/Routes.tsx': 'the route, drawn by the hand-off to the fleet’s Builder entry (`NewAgentPage.tsx`)',
  'features/navigation/breadcrumbTrail.ts': 'its crumb while the hand-off waits for the fleet',
  'features/navigation/level.ts': 'a top-level address',
  'platform/core/state.ts': 'an address that belongs to no agent',
  'platform/extensions/selectors.ts': 'the presentation route name an extension declares',
};

/** Where an extension's presentation route may be resolved: resolving it is how a control would go there. */
const ROUTE_RESOLVERS: Readonly<Record<string, string>> = {
  'platform/extensions/selectors.ts': 'the resolver',
  'platform/extensions/index.ts': 'its export',
};

/**
 * Files that open a dialog of another page by going there with the dialog named in the address (`deploy: '1'` opens the
 * Deploy dialog over Deployments). Each breaks rule 1 and awaits migration; the list only shrinks.
 */
const OPENS_ELSEWHERE: Readonly<Record<string, string>> = {
  'features/playground/PlaygroundView.tsx': 'Deploy goes to Deployments to open the Deploy dialog there',
  'platform/fleet/agentOverviewModel.ts': 'the deploy next step goes to Deployments to open the Deploy dialog there',
};
/** An address param that opens a page's own dialog, and the page that reads it. */
const DIALOG_PARAMS: readonly { param: RegExp; owner: string }[] = [{ param: /\bdeploy:\s*'1'/, owner: 'features/deployments/DeploymentsView.tsx' }];

/** Effects that open an action's dialog, each with its reason: a page opens a modal on a press, not on arrival. */
const OPENS_ON_ARRIVAL: Readonly<Record<string, string>> = {
  'features/extensions/entries/ExtensionEntryPage.tsx': 'the /new-agent hand-off: opens New agent once, then spends it',
};

/** `file:line` of every `useEffect` whose callback calls `.ask(` or `.choose(` (the action runner's openers). */
function effectsThatOpen(files: readonly { abs: string; text: string }[]): string[] {
  const hits: string[] = [];
  for (const f of files) {
    if (!f.text.includes('useEffect') || !/\.(ask|choose)\(/.test(f.text)) continue;
    const sf = ts.createSourceFile(f.abs, f.text, ts.ScriptTarget.Latest, true, f.abs.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const opens = (node: ts.Node): boolean =>
      (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && ['ask', 'choose'].includes(node.expression.name.text)) ||
      !!ts.forEachChild(node, (child) => (opens(child) ? true : undefined));
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && /^(React\.)?useEffect$/.test(node.expression.getText(sf)) && node.arguments[0] && opens(node.arguments[0])) {
        hits.push(`${rel(f.abs)}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return hits;
}

describe('a modal opens on the page that opened it (`[modal in place]`)', () => {
  it('names the /new-agent address only in its route tables: no control goes there', () => {
    const naming = product.filter((f) => f.text.includes('DEV_TOOLS_ADK_NEW_AGENT')).map((f) => rel(f.abs));
    // The route table names it, so the scan sees the address at all.
    expect(naming).toContain('app/Routes.tsx');
    expect(naming.filter((f) => !(f in NEW_AGENT_ADDRESS)).sort()).toEqual([]);
  });

  it('opens New agent through the action runner as its modal, never a navigation', () => {
    expect(product.filter((f) => /\bwithNewAgentPage\b/.test(f.text)).map((f) => rel(f.abs))).toEqual([]);
    expect(product.filter((f) => /\bresolveExtensionRoute\b/.test(f.text)).map((f) => rel(f.abs)).sort()).toEqual(Object.keys(ROUTE_RESOLVERS).sort());
    const runner = product.find((f) => rel(f.abs) === 'platform/fleet/AgentActions.tsx')?.text ?? '';
    expect(runner).toMatch(/isNewAgentAction\(asking\.action\)/);
    expect(runner).toContain('<NewAgentDialog');
  });

  it('opens no dialog of another page through its address, past the known breaches (the list only shrinks)', () => {
    const breaches = product.filter((f) => DIALOG_PARAMS.some((d) => d.param.test(f.text) && rel(f.abs) !== d.owner)).map((f) => rel(f.abs));
    expect(breaches.sort()).toEqual(Object.keys(OPENS_ELSEWHERE).sort());
  });

  it('opens no action dialog from an effect, but the address hand-off', () => {
    const hits = effectsThatOpen(product);
    // The hand-off is found, so the scan sees effects at all.
    expect(hits.length).toBeGreaterThan(0);
    expect([...new Set(hits.map((h) => h.replace(/:\d+$/, '')))].sort()).toEqual(Object.keys(OPENS_ON_ARRIVAL).sort());
  });
});
