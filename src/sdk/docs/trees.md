# Trees (`core/trees/`)

Pure helpers for anything shaped like a tree: file lists, trace spans, nested menus, outlines, tri-state check
lists. No DOM, no React, no recursion (a tree 100,000 levels deep is fine). Pair them with `createRovingFocus` (or
`useRovingFocus`) for the one Tab stop, and render either nested groups or flat rows. Import from
`core/trees/index.ts` (also exported from `src/sdk/index.ts`).

| Task | Use |
| :--- | :--- |
| Structure from `{ key, parent }` nodes (spans, records) | `createTreeCollection(nodes, { compare })` |
| Structure from nested `{ value, label, children }` data | `createTreeCollection(treeDataNodes(items))` |
| Nested data from file paths | `treeFromPaths(paths, { separator, foldersFirst, compare })` |
| Rows for a flat or virtualized rendering | `visibleTreeRows(items, expanded)` or `tree.visible(expanded)` |
| ARIA for one row | `treeItemAttrs(tree, key, { expanded, selected, disabled, loading })` |
| Keys | `treeRovingMove({ tree, expanded, onToggle })` as roving's `move`; `treeKeyAction(event, context)` alone |
| Where focus goes after a collapse or a removal | `treeFocusTarget(tree, expanded, [focused, selected], { hidden })` |
| Open or close keys, reveal a key | `setTreeExpanded(expanded, keys, open)`, `revealTreeKey(tree, expanded, key)` |
| Tri-state checks | `treeCheckedStates(tree, value, strategy)`, `toggleTreeChecked(tree, value, key, { strategy, checkable })` |
| A checked value after a lazy branch loads | `normalizeTreeChecked(tree, value, strategy)` |

## A tree view in React

```tsx
const items = useMemo(() => treeFromPaths(paths), [paths]);
const tree = useMemo(() => createTreeCollection(treeDataNodes(items)), [items]);
const roving = useRovingFocus({
  typeahead: true,
  move: treeRovingMove({
    tree: () => tree,
    expanded: () => expanded,
    onToggle: (action) => setExpanded((now) => setTreeExpanded(now, action.keys, action.type === 'expand')),
  }),
});
const state = treeCheckedStates(tree, checked);

return (
  <div role="tree" aria-label={TREE_LABEL}>
    {visibleTreeRows(items, expanded).map((row) => (
      <div
        key={row.item.value}
        role="treeitem"
        aria-checked={String(state(row.item.value))}
        {...attrsToProps(treeItemAttrs(tree, row.item.value, { expanded: row.expanded }))}
        {...roving.itemProps(row.item.value)}
      >
        {row.item.label}
      </div>
    ))}
  </div>
);
```

`gallery/demos/tree.demo.tsx` is the full version: Space checks, Enter opens, Alt chords and `*`, a lazy branch,
right to left, a disabled leaf, and focus that follows a collapse.

## Keys (`treeKeyAction`)

It returns `{ type: 'move', key, shift }`, `{ type: 'expand', keys, load, deep }`, `{ type: 'collapse', keys }`, or
undefined for a key the tree doesn't own.

- ArrowDown and ArrowUp: next and previous visible row, no wrap. Home and End: first and last.
- ArrowRight: a closed branch opens (focus stays), an open branch moves to its first child, a leaf does nothing. A
  branch with no children known yet (`branch: true`, or `children: []`) reports itself in `load`.
- ArrowLeft: an open branch closes, otherwise focus moves to the parent.
- `*`: every closed sibling branch opens. Alt+ArrowRight opens the whole subtree (`deep: true` asks you to open lazy
  branches as they load); Alt+ArrowLeft closes it.
- Right to left swaps the arrows (`rtl`, read with `isRTL(el)`; roving passes it to `move`).
- Composition (IME), Ctrl and Meta chords are ignored. Disabled items still take focus (APG); pass `items` to narrow
  where arrows land, as roving does with `skipDisabled`.
- `collapsible(key)` and `expandable(key)` lock branches open or closed.
- With roving, `treeRovingMove` returns moves to roving and sends opens and closes to `onToggle` (with
  `preventDefault` done). Roving leaves Alt chords alone and gives printable keys to typeahead first, so handle Alt and
  `*` in your own `onKeyDown` with `treeKeyAction` (`mergeProps` runs yours first).

## Focus after a change (`treeFocusTarget`)

- `hidden: 'ancestor'` (default, APG): collapsing a branch that holds focus moves focus to its outermost collapsed
  ancestor. Call `roving.focus(target)` before the rows unmount, so roving's removal fallback never fires and the
  typeahead query in progress survives.
- `hidden: 'skip'`: the trace tree's rule, the focused row if it shows, else the selected row, else the first.
- A key the tree no longer holds is skipped; an empty tree answers `null`.

## Lazy branches

1. List the branch with `branch: true` (or `children: []`, or a path ending in `/`). `tree.isUnloaded(key)` is true.
2. ArrowRight reports it in `action.load`: open it, start the load, and put `aria-busy` on the row
   (`treeItemAttrs(..., { loading: true })`).
3. When the children arrive and the branch still has focus, call `roving.focus(firstChild)`: roving gives the stop at
   once and moves focus when the row binds.
4. A check made before the load stands for the children after it (`treeCheckedStates`); rewrite the stored value with
   `normalizeTreeChecked` if you keep it per strategy.
5. A load that came back empty: list the node with `loaded: true` (nested data: `children: [], loaded: true`). It is
   then a known-empty branch: `isUnloaded` and `isBranch` are false, ArrowRight asks for nothing, the row has no
   `aria-expanded`.

## Checks (`treeCheckedStates`, `toggleTreeChecked`)

- Strategies: `leaf` (checked leaves), `trunk` (outermost fully checked nodes), `branch` (every fully checked node),
  `independent` (no cascade, no mixed).
- A branch reads `'mixed'` while part of it is checked, so `checkedAttrs(state(key))` and `aria-checked` take it as is.
- `checkable(key) => false` refuses a node: it keeps its state and shields its subtree. A branch with a refused leaf
  reads mixed after a check, and the next press unchecks what it can.
- A refused or no-op press returns the same array (a React setter bails out).
- Keys the tree doesn't hold yet (under a branch still loading) survive every toggle.
- One pass per call: a 50,000-leaf branch checks and resolves in milliseconds.

## Collections

- Nodes may come in any order: a child listed before its parent still nests (trace spans arrive out of order).
  Siblings keep the listed order, or `compare`'s (`(a, b) => a.start - b.start` for spans).
- A duplicate key keeps the first node; a parent that names itself, or a parent chain that loops, moves the node to
  the top level. Each warns once (`sdkWarn`).
- `level` is constant time; `visible(expanded)` is kept while the expanded keys stay the same (any array order, or a
  Set); `contains(ancestor, key)` lets a reorder refuse a drop into a node's own subtree.
- `treeFromPaths` drops empty segments (`/src//a.ts` is `src/a.ts`), merges a name used as a file and a folder into
  one folder (with a warning), and lists folders first unless `foldersFirst: false`.
- `visibleTreeRows` rows carry `level`, `index`, `posinset`, `setsize`, `branch` and `expanded`, so a window of rows
  in a virtualizer keeps `aria-level`, `aria-posinset` and `aria-setsize` right. Give roving `order: () =>
  tree.visible(expanded)` and `reveal` to scroll an unrendered key in.

## Recipe: the trace span tree (`features/traces/trajectory/TrajectoryTree.tsx`)

`TRACE_TREE_PRESET` holds its settings for the move onto the SDK:

- `createTreeCollection(spans.map((s) => ({ key: s.id, parent: s.parentId, branch: s.isGroup })), { compare })`.
- `role="treegrid"` with `aria-rowcount={rows.length}`, rows from `tree.visible(expanded)` with `treeItemAttrs`
  (`aria-level` = depth + 1, set position among visible siblings), `aria-selected`, and `data-row`.
- Keys: `treeRovingMove` with `typeahead: false`, `loop: false`, and `collapsible: () => !searching` (ArrowLeft goes
  to the parent while a search keeps groups open). Enter and Space select the row. Today's rows act only when the
  row itself is the target: a nested control that uses arrows or Enter stops its key from bubbling to the row.
- Focus row: `treeFocusTarget(tree, expanded, [focus, selected], { hidden: TRACE_TREE_PRESET.hidden })`.
- Row cost: `content-visibility: auto` with `contain-intrinsic-size: auto 32px` (56px with a second line), the
  preset's `rowIntrinsicHeight` and `rowIntrinsicHeightTwoLines`. The chevron turns 90 degrees in 150ms
  (`cubic-bezier(.4,0,.2,1)`, none under reduced motion), as the demo does.
- No DOM query per key: moves come from the collection, not `querySelectorAll`.

## Checks

`checkPattern(root, 'tree')` (`testing/patterns/tree.ts`, APG tree view). Rules: `tree`, `name`, `has-items`,
`items` (states, names, no stray focusable), `expanded-state` (branches carry `aria-expanded` that matches their
children), `structure` (`aria-level` on flat rows, levels one below the parent, `aria-posinset` within
`aria-setsize`, adjacent siblings count up by one and agree on the set size, in any virtualized window),
`references`, `one-tab-stop`, `arrow-keys`, `home-end`, `branch-keys` (right to left aware; leaves the tree as it
found it), `typeahead`, `disabled-items` (focusable, `aria-disabled`, Space leaves the check), and `focus-kept`.
Skip `tree/typeahead` with a reason for a tree without typeahead, such as the trace tree.

## Not here

Drag reorder of tree rows, depth limits and the drop-into-own-subtree announcement belong to `createTreeReorder`
(`drag-and-drop.md`); it can use `tree.contains`. Load announcements take their words from `src/copy/sdkTrees.ts`
(`treeLoadingMessage`, `treeLoadedMessage`), as the gallery's tree demo does.
