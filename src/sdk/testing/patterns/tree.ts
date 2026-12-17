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

// The WAI-ARIA tree view pattern: a named tree of treeitems, branch state, level and set position (nested, flat or
// virtualized rows alike), one Tab stop, the arrow keys, branch keys (right to left aware), typeahead and disabled
// items. Sources: https://www.w3.org/WAI/ARIA/apg/patterns/treeview/ and the ARIA treeitem role.

import { canFocus } from '../../core/kernel/dom.ts';
import { isRTL } from '../../core/kernel/env.ts';
import { foldLabel } from '../../core/focus/typeahead.ts';
import { danglingReferences, describe, isDisabled, isShown, roleOf } from '../aria.ts';
import type { PatternDefinition, PatternRule, RuleContext } from '../engine.ts';
import { activated } from '../probes.ts';

interface TreeShared {
  tree: HTMLElement | null;
}

const shared = (context: RuleContext) => context.shared as unknown as TreeShared;
const treeOf = (context: RuleContext) => shared(context).tree as HTMLElement;

function findTree(context: RuleContext): HTMLElement | null {
  const { root } = context;
  if (roleOf(root) === 'tree' && isShown(root)) return root as HTMLElement;
  return [...root.querySelectorAll<HTMLElement>('[role="tree"]')].find((el) => isShown(el)) ?? null;
}

/** Every treeitem of this tree (not of a tree nested inside it), in page order, shown or not. */
const allItems = (tree: HTMLElement) =>
  [...tree.querySelectorAll<HTMLElement>('[role="treeitem"]')].filter((el) => el.closest('[role="tree"]') === tree);
const shownItems = (tree: HTMLElement) => allItems(tree).filter((el) => isShown(el));
const reachable = (tree: HTMLElement) => shownItems(tree).filter((el) => canFocus(el));

/** The item that has focus: the focused treeitem, or the treeitem around the focused element. */
function currentItem(context: RuleContext): HTMLElement | null {
  const tree = treeOf(context);
  const item = context.doc.activeElement?.closest<HTMLElement>('[role="treeitem"]') ?? null;
  return item && item.closest('[role="tree"]') === tree ? item : null;
}

const nestedParent = (item: HTMLElement) => item.parentElement?.closest<HTMLElement>('[role="treeitem"]') ?? null;
const isFlat = (tree: HTMLElement) => allItems(tree).some((el) => el.hasAttribute('aria-level'));

/** `aria-level` when given, else the nesting depth of treeitems. */
function levelOf(item: HTMLElement): number {
  const given = Number(item.getAttribute('aria-level'));
  if (Number.isInteger(given) && given > 0) return given;
  let level = 1;
  for (let up = nestedParent(item); up; up = nestedParent(up)) level++;
  return level;
}

/** The item's parent: the treeitem around it, or in a flat tree the closest earlier item one level up. */
function parentOf(tree: HTMLElement, item: HTMLElement): HTMLElement | null {
  const nested = nestedParent(item);
  if (nested && nested.closest('[role="tree"]') === tree) return nested;
  const list = allItems(tree);
  const level = levelOf(item);
  for (let at = list.indexOf(item) - 1; at >= 0; at--) {
    const before = list[at] as HTMLElement;
    if (levelOf(before) === level - 1) return before;
    if (levelOf(before) < level - 1) return null;
  }
  return null;
}

/** The item's rendered child items. */
const childrenOf = (tree: HTMLElement, item: HTMLElement) => allItems(tree).filter((el) => parentOf(tree, el) === item);

/** The item's own text, without the text of nested items or hidden parts (check marks, chevrons). */
function ownLabel(item: HTMLElement): string {
  let text = '';
  const walk = (node: Node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) text += child.textContent ?? '';
      if (child.nodeType !== 1) continue;
      const el = child as Element;
      if (roleOf(el) === 'group' || roleOf(el) === 'treeitem' || el.getAttribute('aria-hidden') === 'true' || el.hasAttribute('hidden')) continue;
      walk(el);
    }
  };
  walk(item);
  return text.replace(/\s+/g, ' ').trim() || (item.getAttribute('aria-label') ?? '');
}
const firstChar = (item: HTMLElement) => [...foldLabel(ownLabel(item))][0] ?? '';

/** Puts focus on the item with the Tab stop (else the first), so key rules start inside the tree. */
async function focusInside(context: RuleContext) {
  if (currentItem(context)) return;
  const list = reachable(treeOf(context));
  const target = list.find((el) => el.tabIndex >= 0) ?? list[0];
  if (target) await context.step(() => target.focus());
}

/** Moves focus to `target` with the arrows, as a person would; falls back to a direct focus. */
async function goTo(context: RuleContext, target: HTMLElement) {
  await focusInside(context);
  for (let guard = 0; guard < 200 && currentItem(context) !== target; guard++) {
    const list = reachable(treeOf(context));
    const from = list.indexOf(currentItem(context) as HTMLElement);
    const to = list.indexOf(target);
    if (from === -1 || to === -1) break;
    const before = currentItem(context);
    await context.press(to > from ? 'ArrowDown' : 'ArrowUp');
    if (currentItem(context) === before) break;
  }
  if (currentItem(context) !== target) await context.step(() => target.focus());
}

const rules: PatternRule[] = [
  {
    id: 'tree',
    title: 'A tree is present',
    run(context) {
      if (!shared(context).tree) context.fail('has no element with role="tree" in view (APG tree view).', context.root);
    },
  },
  {
    id: 'name',
    title: 'The tree has a name',
    requires: ['tree'],
    run(context) {
      const tree = treeOf(context);
      const labelledby = tree.getAttribute('aria-labelledby')?.split(/\s+/).filter(Boolean) ?? [];
      const named = labelledby.some((id) => context.doc.getElementById(id)?.textContent?.trim()) || !!tree.getAttribute('aria-label')?.trim();
      if (!named) context.fail('the tree needs aria-label or aria-labelledby (APG tree view).', tree);
    },
  },
  {
    id: 'has-items',
    title: 'The tree owns treeitems',
    requires: ['tree'],
    run(context) {
      if (!allItems(treeOf(context)).length) context.fail('owns no treeitem; a tree’s items have role treeitem (APG tree view).', treeOf(context));
    },
  },
  {
    id: 'items',
    title: 'Items have valid states and names, and nothing else in the tree takes focus',
    requires: ['tree', 'has-items'],
    run(context) {
      const tree = treeOf(context);
      for (const item of allItems(tree)) {
        const checked = item.getAttribute('aria-checked');
        if (checked !== null && !['true', 'false', 'mixed'].includes(checked)) context.fail(`aria-checked="${checked}" is not true, false or mixed (ARIA treeitem).`, item);
        const selected = item.getAttribute('aria-selected');
        if (selected !== null && !['true', 'false'].includes(selected)) context.fail(`aria-selected="${selected}" is not true or false (ARIA treeitem).`, item);
        if (!ownLabel(item)) context.fail('a treeitem needs a name: its text or aria-label (APG tree view).', item);
      }
      const strays = [...tree.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [tabindex]')].filter(
        (el) => roleOf(el) !== 'treeitem' && el.closest('[role="tree"]') === tree && canFocus(el) && !el.closest('[data-sdk-own-escape]'),
      );
      for (const stray of strays) context.fail('a focusable element inside the tree without the treeitem role; it breaks the one Tab stop (APG tree view).', stray);
    },
  },
  {
    id: 'expanded-state',
    title: 'Branches carry aria-expanded that matches their children',
    requires: ['tree', 'has-items'],
    run(context) {
      const tree = treeOf(context);
      for (const item of allItems(tree)) {
        const expanded = item.getAttribute('aria-expanded');
        const children = childrenOf(tree, item);
        const owns = item.hasAttribute('aria-owns') || !!item.querySelector('[role="group"]');
        if (expanded !== null && !['true', 'false'].includes(expanded)) context.fail(`aria-expanded="${expanded}" is not true or false (APG tree view).`, item);
        if ((children.length || owns) && expanded === null) context.fail('a branch with child items needs aria-expanded, "true" or "false" (APG tree view).', item);
        const shownChildren = children.filter((el) => isShown(el));
        if (expanded === 'false' && shownChildren.length) context.fail('says aria-expanded="false" while its child items show (APG tree view).', item);
        if (expanded === 'true' && isShown(item) && children.length && !shownChildren.length) context.fail('says aria-expanded="true" but none of its child items show (APG tree view).', item);
      }
    },
  },
  {
    id: 'structure',
    title: 'Levels and set positions are present where needed and consistent',
    requires: ['tree', 'has-items'],
    run(context) {
      const tree = treeOf(context);
      const items = shownItems(tree);
      if (isFlat(tree)) {
        for (const item of items) {
          if (!item.hasAttribute('aria-level')) context.fail('a flat or virtualized tree needs aria-level on every row (APG tree view).', item);
        }
      }
      for (const item of items) {
        const level = item.getAttribute('aria-level');
        if (level !== null && !(Number.isInteger(Number(level)) && Number(level) > 0)) context.fail(`aria-level="${level}" is not a whole number from 1 (ARIA).`, item);
        const parent = parentOf(tree, item);
        if (parent && levelOf(item) !== levelOf(parent) + 1) context.fail(`sits at level ${levelOf(item)} under an item at level ${levelOf(parent)} (ARIA aria-level).`, item);
        const pos = item.getAttribute('aria-posinset');
        const size = item.getAttribute('aria-setsize');
        if ((pos === null) !== (size === null)) context.fail('give aria-posinset and aria-setsize together (ARIA).', item);
        if (pos !== null && size !== null && !(Number(pos) >= 1 && Number(pos) <= Number(size))) {
          context.fail(`aria-posinset="${pos}" falls outside aria-setsize="${size}" (ARIA).`, item);
        }
      }
      // Rendered siblings next to each other count up by one and agree on the set size, in any window of rows.
      const byParent = new Map<HTMLElement | null, HTMLElement[]>();
      for (const item of items) {
        const parent = parentOf(tree, item);
        byParent.set(parent, [...(byParent.get(parent) ?? []), item]);
      }
      for (const siblings of byParent.values()) {
        siblings.forEach((item, at) => {
          const previous = siblings[at - 1];
          if (!previous || !item.hasAttribute('aria-posinset') || !previous.hasAttribute('aria-posinset')) return;
          const step = Number(item.getAttribute('aria-posinset')) - Number(previous.getAttribute('aria-posinset'));
          const adjacent = allItems(tree).filter((el) => parentOf(tree, el) === parentOf(tree, item));
          if (adjacent.indexOf(item) - adjacent.indexOf(previous) === 1 && step !== 1) {
            context.fail(`aria-posinset jumps by ${step} from the sibling before it (ARIA).`, item);
          }
          if (item.getAttribute('aria-setsize') !== previous.getAttribute('aria-setsize')) context.fail('siblings disagree on aria-setsize (ARIA).', item);
        });
      }
    },
  },
  {
    id: 'references',
    title: 'Every id reference resolves',
    requires: ['tree'],
    run(context) {
      for (const { el, attribute, id } of danglingReferences(treeOf(context))) context.fail(`${attribute} points at "${id}", which is not in the page (ARIA).`, el);
    },
  },
  {
    id: 'one-tab-stop',
    title: 'The tree is one Tab stop',
    requires: ['tree', 'has-items'],
    run(context) {
      const tree = treeOf(context);
      if (tree.hasAttribute('aria-activedescendant')) return context.pass('focus stays on the tree (aria-activedescendant)');
      const stops = reachable(tree).filter((el) => el.tabIndex >= 0);
      if (stops.length > 1) context.fail(`${stops.length} items are Tab stops; give all but one tabindex="-1" (APG tree view).`, stops[1]);
      if (!stops.length) context.fail('no item is a Tab stop, so Tab never reaches the tree; give one item tabindex="0" (APG tree view).', tree);
    },
  },
  {
    id: 'arrow-keys',
    title: 'ArrowDown and ArrowUp move between visible items without opening or closing',
    requires: ['tree', 'has-items'],
    async run(context) {
      await focusInside(context);
      const list = reachable(treeOf(context));
      const start = currentItem(context);
      if (list.length < 2 || !start) return context.skip('needs two items that can take focus');
      const at = list.indexOf(start);
      const forward = at < list.length - 1;
      const expected = list[forward ? at + 1 : at - 1];
      await context.press(forward ? 'ArrowDown' : 'ArrowUp');
      if (currentItem(context) !== expected) {
        return context.fail(`${forward ? 'ArrowDown' : 'ArrowUp'} from ${describe(start)} went to ${describe(context.doc.activeElement)}, not ${describe(expected)} (APG tree view).`, start);
      }
      await context.press(forward ? 'ArrowUp' : 'ArrowDown');
      if (currentItem(context) !== start) context.fail(`the opposite arrow went to ${describe(context.doc.activeElement)}, not back to ${describe(start)} (APG tree view).`, expected);
    },
  },
  {
    id: 'home-end',
    title: 'Home and End move to the first and last visible items',
    requires: ['tree', 'has-items'],
    async run(context) {
      await focusInside(context);
      const list = reachable(treeOf(context));
      if (list.length < 2) return context.skip('needs two items that can take focus');
      await context.press('End');
      const last = reachable(treeOf(context)).at(-1);
      if (currentItem(context) !== last) context.fail(`End went to ${describe(context.doc.activeElement)}, not the last visible item (APG tree view).`, last);
      await context.press('Home');
      const first = reachable(treeOf(context))[0];
      if (currentItem(context) !== first) context.fail(`Home went to ${describe(context.doc.activeElement)}, not the first item (APG tree view).`, first);
    },
  },
  {
    id: 'branch-keys',
    title: 'The inline arrows open, enter, leave and close a branch (swapped right to left)',
    requires: ['tree', 'has-items'],
    async run(context) {
      const tree = treeOf(context);
      const branch = reachable(tree).find((el) => el.hasAttribute('aria-expanded') && !isDisabled(el));
      if (!branch) return context.skip('needs an enabled branch (an item with aria-expanded)');
      const [inward, outward] = isRTL(tree) ? ['ArrowLeft', 'ArrowRight'] : ['ArrowRight', 'ArrowLeft'];
      const open = () => branch.getAttribute('aria-expanded') === 'true';
      await goTo(context, branch);
      if (currentItem(context) !== branch) return context.fail('could not move focus to the branch with the arrow keys (APG tree view).', branch);
      const wasOpen = open();
      if (!wasOpen) {
        await context.press(inward);
        if (!open()) return context.fail(`${inward} should open a closed branch (APG tree view).`, branch);
        if (currentItem(context) !== branch) return context.fail(`${inward} should open the branch and keep focus on it (APG tree view).`, branch);
      }
      const child = childrenOf(tree, branch).find((el) => isShown(el) && canFocus(el));
      // An open child closes on the first outward press (APG), so the move to the parent comes on the second.
      const childWasOpen = child?.getAttribute('aria-expanded') === 'true';
      if (child) {
        await context.press(inward);
        if (currentItem(context) !== child) return context.fail(`${inward} on an open branch should move focus to its first child, ${describe(child)} (APG tree view).`, branch);
        if (childWasOpen) {
          await context.press(outward);
          if (child.getAttribute('aria-expanded') !== 'false' || currentItem(context) !== child) {
            return context.fail(`${outward} on an open child should close it and keep focus on it (APG tree view).`, child);
          }
        }
        await context.press(outward);
        if (currentItem(context) !== branch) return context.fail(`${outward} on a closed child should move focus to its parent, ${describe(branch)} (APG tree view).`, child);
      }
      await context.press(outward);
      if (open()) return context.fail(`${outward} should close an open branch (APG tree view).`, branch);
      if (currentItem(context) !== branch) return context.fail(`${outward} should close the branch and keep focus on it (APG tree view).`, branch);
      // Leave the tree as it was: the branch, and its first child, open again.
      if (!wasOpen) return;
      await context.press(inward);
      // A flat tree renders the child row again, so find it afresh.
      const again = childWasOpen ? childrenOf(tree, branch).find((el) => isShown(el) && canFocus(el)) : undefined;
      if (again && again.getAttribute('aria-expanded') === 'false') {
        await context.press(inward);
        if (currentItem(context) === again) await context.press(inward);
      }
    },
  },
  {
    id: 'typeahead',
    title: 'Typing a character moves to the next visible item that starts with it',
    requires: ['tree', 'has-items'],
    async run(context) {
      await focusInside(context);
      const list = reachable(treeOf(context));
      const from = currentItem(context);
      const start = from ? list.indexOf(from) : -1;
      const target = list.find((el) => el !== from && firstChar(el) && firstChar(el) !== (from ? firstChar(from) : ''));
      if (!from || !target) return context.skip('needs two items whose labels start with different letters');
      const char = firstChar(target);
      let expected: HTMLElement | undefined;
      for (let step = 1; step <= list.length; step++) {
        const candidate = list[(start + step) % list.length];
        if (candidate && firstChar(candidate) === char) {
          expected = candidate;
          break;
        }
      }
      await context.press(char);
      if (currentItem(context) !== expected) {
        context.fail(`typing "${char}" went to ${describe(context.doc.activeElement)}, not ${describe(expected)} (APG tree view typeahead).`, from);
      }
    },
  },
  {
    id: 'enter-activates',
    title: 'Enter on an end item of a single-select tree selects it or runs its action',
    requires: ['tree', 'has-items'],
    async run(context) {
      if (context.options.activate === false) return context.skip('activation turned off by the caller');
      const tree = treeOf(context);
      const leaf = reachable(tree).find((el) => !el.hasAttribute('aria-expanded') && !isDisabled(el) && el.getAttribute('aria-selected') !== 'true');
      if (!leaf) return context.skip('needs an enabled end item that is not selected');
      // APG: in a single-select tree where selection does not follow focus, Enter selects. Elsewhere Enter's default
      // action is the app's (a click handler the DOM does not show; a checkbox tree checks with Space), so only a
      // single-select tree is probed.
      if (!leaf.hasAttribute('aria-selected') || tree.getAttribute('aria-multiselectable') === 'true') {
        return context.skip('not a single-select tree, so Enter has no default action this check can see');
      }
      await goTo(context, leaf);
      // Selection that follows focus may have selected it on the way: Enter then has nothing it alone could show.
      if (leaf.getAttribute('aria-selected') === 'true') return context.skip('selection follows focus, so Enter has no action of its own to see');
      const states = () => allItems(tree).map((el) => `${el.getAttribute('aria-selected')}|${el.getAttribute('aria-current')}|${el.getAttribute('aria-checked')}`).join(',');
      const before = states();
      const ran = await activated(leaf, () => context.press('Enter'));
      if (!ran && leaf.isConnected && states() === before) {
        context.fail('Enter on an end item ran nothing: no click, no SDK press and no change of selection, current or check (APG tree view: Enter performs the default action).', leaf);
      }
    },
  },
  {
    id: 'disabled-items',
    title: 'Disabled items take focus, say so, and Space leaves their check alone',
    requires: ['tree', 'has-items'],
    async run(context) {
      const disabled = shownItems(treeOf(context)).filter((el) => isDisabled(el));
      if (!disabled.length) return context.pass('no disabled items to check');
      const item = disabled[0] as HTMLElement;
      if (!canFocus(item)) return context.pass('disabled items are skipped', item);
      if (item.getAttribute('aria-disabled') !== 'true') context.fail('a disabled item that takes focus needs aria-disabled="true" (APG tree view).', item);
      if (context.options.activate === false || !item.hasAttribute('aria-checked')) return;
      const before = item.getAttribute('aria-checked');
      await goTo(context, item);
      await context.press(' ');
      if (item.getAttribute('aria-checked') !== before) context.fail('Space changed the check of a disabled item (APG tree view).', item);
    },
  },
];

export const pattern: PatternDefinition = {
  name: 'tree',
  locate(context) {
    shared(context).tree = findTree(context);
    return shared(context).tree;
  },
  rules,
};
