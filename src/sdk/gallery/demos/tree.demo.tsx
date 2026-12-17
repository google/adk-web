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

import React, { useEffect, useMemo, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { SDK_GALLERY_RTL } from '../../../copy/sdk.ts';
import {
  SDK_DEMO_TREE_LABEL,
  SDK_DEMO_TREE_TITLE,
  sdkDemoTreeChecked,
  treeLoadedMessage,
  treeLoadingMessage,
} from '../../../copy/sdkTrees.ts';
import { announce } from '../../core/kernel/announce.ts';
import { isRTL } from '../../core/kernel/env.ts';
import {
  createTreeCollection,
  setTreeExpanded,
  toggleTreeChecked,
  treeCheckedStates,
  treeDataNodes,
  treeFocusTarget,
  treeFromPaths,
  treeItemAttrs,
  treeKeyAction,
  treeRovingMove,
  visibleTreeRows,
  type TreeCheckStrategy,
  type TreeKeyAction,
} from '../../core/trees/index.ts';
import { attrsToProps } from '../../react/reactProps.ts';
import { useRovingFocus } from '../../react/useRovingFocus.ts';
import type { SdkDemo } from '../registry.ts';

// A trace-like run. `subagent_refunds/` is a lazy branch: its spans load when it first opens.
const PATHS = [
  'checkout_run/plan/search_catalog',
  'checkout_run/plan/rank_results',
  'checkout_run/tools/fetch_cart',
  'checkout_run/tools/guardrail_check',
  'checkout_run/subagent_refunds/',
  'checkout_run/answer',
  'billing_run/lookup_invoice',
  'billing_run/summarize',
];
const LAZY: Record<string, readonly string[]> = {
  'checkout_run/subagent_refunds': ['checkout_run/subagent_refunds/lookup_order', 'checkout_run/subagent_refunds/issue_refund'],
};
const DISABLED = new Set(['checkout_run/tools/guardrail_check']);
const STRATEGIES: readonly TreeCheckStrategy[] = ['leaf', 'trunk', 'branch'];
const LOAD_MS = 500;

const TOGGLE =
  'h-8 rounded-full border border-ui-on-surface-low px-3 body-small text-ui-on-surface-variant transition-colors duration-150 hover:bg-ui-state-hover aria-pressed:bg-ui-surface-dim aria-pressed:text-ui-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const ROW =
  'flex h-8 cursor-default items-center gap-2 rounded-small pe-3 body-medium text-ui-on-surface outline-none transition-colors duration-150 hover:bg-ui-state-hover focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ui-on-surface aria-disabled:text-ui-on-surface-variant';
const CHEVRON_SLOT = 'flex size-5 shrink-0 items-center justify-center';
const CHEVRON =
  'block size-[7px] border-b-[1.5px] border-e-[1.5px] border-current text-ui-on-surface-variant transition-transform duration-150 ease-[cubic-bezier(.4,0,.2,1)] motion-reduce:transition-none -rotate-45 rtl:rotate-[135deg]';
const CHEVRON_OPEN =
  'block size-[7px] border-b-[1.5px] border-e-[1.5px] border-current text-ui-on-surface-variant transition-transform duration-150 ease-[cubic-bezier(.4,0,.2,1)] motion-reduce:transition-none rotate-45 rtl:rotate-45';
const BOX = 'flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-ui-on-surface-variant';
const BOX_ON = 'flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-ui-on-surface bg-ui-on-surface';
const MARK_CHECK = 'block h-[8px] w-[4px] -translate-y-px rotate-45 border-b-2 border-e-2 border-ui-surface-bright';
const MARK_MIXED = 'block h-[2px] w-[8px] bg-ui-surface-bright';
const SPINNER = 'ms-auto block size-3 animate-spin rounded-full border-2 border-ui-on-surface-low border-t-ui-on-surface motion-reduce:animate-none';

/**
 * A WAI-ARIA tree view from the tree helpers: flat rows from `visibleTreeRows`, ARIA from `treeItemAttrs`, keys from
 * `treeRovingMove` on `useRovingFocus` (Alt chords and `*` through `treeKeyAction`), tri-state checks on Space, a lazy
 * branch that focuses its first child once loaded, and focus that follows a collapse to the branch.
 */
export const TreeDemo: React.FC = () => {
  const [paths, setPaths] = useState<readonly string[]>(PATHS);
  const [expanded, setExpanded] = useState<readonly string[]>(['checkout_run']);
  const [checked, setChecked] = useState<readonly string[]>([]);
  const [loading, setLoading] = useState<readonly string[]>([]);
  const [strategy, setStrategy] = useState<TreeCheckStrategy>('leaf');
  const [rtl, setRtl] = useState(false);
  // Mutable bits the timers read, kept once per mount (outside render, so no ref is read while rendering).
  const [live] = useState(() => ({ timers: new Set<ReturnType<typeof setTimeout>>() }));

  const items = useMemo(() => treeFromPaths(paths), [paths]);
  const tree = useMemo(() => createTreeCollection(treeDataNodes(items)), [items]);
  const rows = visibleTreeRows(items, expanded);
  const state = treeCheckedStates(tree, checked, strategy);

  useEffect(() => {
    return () => live.timers.forEach((timer) => clearTimeout(timer));
  }, [live]);

  const roving = useRovingFocus({
    typeahead: true,
    move: treeRovingMove({ tree: () => tree, expanded: () => expanded, onToggle: (action) => apply(action) }),
  });

  const nameOf = (key: string) => tree.node(key)?.item.label ?? key;

  function load(keys: readonly string[]) {
    setLoading((now) => [...now, ...keys]);
    keys.forEach((key) => announce(treeLoadingMessage(nameOf(key))));
    const timer = setTimeout(() => {
      live.timers.delete(timer);
      setPaths((now) => [...now, ...keys.flatMap((key) => LAZY[key] ?? [])]);
      setLoading((now) => now.filter((key) => !keys.includes(key)));
      keys.forEach((key) => announce(treeLoadedMessage(nameOf(key), LAZY[key]?.length ?? 0)));
      // The branch still holds focus: hand it to its first loaded child once that row binds.
      const first = LAZY[keys[0] as string]?.[0];
      const branch = roving.roving.items().find((item) => item.key === keys[0])?.el;
      if (first && keys.length === 1 && branch && branch === branch.ownerDocument.activeElement) roving.focus(first);
    }, LOAD_MS);
    live.timers.add(timer);
  }

  function collapse(keys: readonly string[]) {
    const next = setTreeExpanded(expanded, keys, false);
    const target = treeFocusTarget(tree, next, [roving.stop]);
    if (target && target !== roving.stop) roving.focus(target);
    setExpanded(next);
  }

  function apply(action: Extract<TreeKeyAction, { type: 'expand' | 'collapse' }>) {
    if (action.type === 'collapse') return collapse(action.keys);
    setExpanded((now) => setTreeExpanded(now, action.keys, true));
    const toLoad = action.load.filter((key) => !loading.includes(key));
    if (toLoad.length) load(toLoad);
  }

  const toggleOpen = (key: string) => (expanded.includes(key) ? collapse([key]) : apply({ type: 'expand', keys: [key], load: tree.isUnloaded(key) ? [key] : [], deep: false }));
  const toggleCheck = (key: string) => setChecked((now) => toggleTreeChecked(tree, now, key, { strategy, checkable: (k) => !DISABLED.has(k) }));

  // Keys roving leaves to the caller: Alt chords, `*` (typeahead takes printable keys first), Space and Enter.
  const onKeyDown = (key: string, event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key === ' ') {
      event.preventDefault();
      if (!DISABLED.has(key)) toggleCheck(key);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (tree.isBranch(key)) toggleOpen(key);
      return;
    }
    if (!event.altKey && event.key !== '*') return;
    const action = treeKeyAction(event.nativeEvent, { tree, focused: key, expanded, rtl: isRTL(event.currentTarget) });
    if (!action) return;
    event.preventDefault();
    if (action.type === 'move') roving.focus(action.key);
    else apply(action);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {STRATEGIES.map((name) => (
          <button key={name} type="button" className={TOGGLE} aria-pressed={strategy === name} onClick={() => setStrategy(name)}>
            {name}
          </button>
        ))}
        <button type="button" className={TOGGLE} aria-pressed={rtl} onClick={() => setRtl((on) => !on)}>
          {SDK_GALLERY_RTL}
        </button>
      </div>
      <div role="tree" aria-label={SDK_DEMO_TREE_LABEL} dir={rtl ? 'rtl' : 'ltr'} data-sdk-part="tree-demo" className="flex w-[360px] flex-col gap-px">
        {rows.map((row) => {
          const key = row.item.value;
          const check = state(key);
          const disabled = DISABLED.has(key);
          const busy = loading.includes(key);
          const attrs = attrsToProps(treeItemAttrs(tree, key, { expanded: row.expanded, disabled, loading: busy }));
          return (
            <div
              key={key}
              role="treeitem"
              aria-checked={check === 'mixed' ? 'mixed' : check ? 'true' : 'false'}
              {...attrs}
              className={ROW}
              style={{ paddingInlineStart: `${(row.level - 1) * 20 + 4}px` }}
              {...roving.itemProps(key, { disabled }, { onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => onKeyDown(key, event) })}
            >
              <span aria-hidden="true" className={CHEVRON_SLOT} onClick={() => row.branch && toggleOpen(key)}>
                {row.branch ? <span className={row.expanded ? CHEVRON_OPEN : CHEVRON} /> : null}
              </span>
              <span aria-hidden="true" className={check ? BOX_ON : BOX} onClick={() => !disabled && toggleCheck(key)}>
                {check === 'mixed' ? <span className={MARK_MIXED} /> : check ? <span className={MARK_CHECK} /> : null}
              </span>
              <span className="truncate">{row.item.label}</span>
              {busy ? <span aria-hidden="true" className={SPINNER} /> : null}
            </div>
          );
        })}
      </div>
      <p className="body-small text-ui-on-surface-variant">
        {sdkDemoTreeChecked(checked.length)}
        {checked.length ? <code className="ms-2 body-small">{checked.join(' · ')}</code> : null}
      </p>
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'tree',
  kind: 'behavior',
  family: 'trees',
  title: SDK_DEMO_TREE_TITLE,
  helpers: ['createTreeCollection', 'treeFromPaths', 'visibleTreeRows', 'treeItemAttrs', 'treeRovingMove', 'treeCheckedStates', 'toggleTreeChecked'],
  Component: TreeDemo,
};
