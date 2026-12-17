# React binding (`react/`)

## `usePrimitive(primitive, options, { id? })`

```tsx
const { part, state, api } = usePrimitive(menuButton, { onAction });
const popup = part('popup');
return (
  <>
    <button {...part('trigger').props} className={TRIGGER}>{LABEL}</button>
    {popup.present ? (
      <div {...popup.props} className={POPUP}>
        {items.map((item) => (
          <button key={item.id} {...part('item', { key: item.id, props: { disabled: item.disabled } }).props} className={ITEM}>
            {item.label}
          </button>
        ))}
      </div>
    ) : null}
  </>
);
```

- `part(name, { key, props }, userProps)` returns `{ props, state, present }`; `props(name, init, user)` is the
  shorthand. Spread `props` first, then fixed classes.
- The `useSyncExternalStore` snapshot is `instance.version()`, so a store write made before React subscribes (in
  `bind`, a layout effect, a microtask) still renders. Author ids, `partId` and the pruning of per-key maps are in
  `kernel.md`.
- User handlers run first; `preventDefault()` there skips the part's handler. `className` joins, `style` merges.
- Pass your own ref as a stable callback in `userProps.ref`; a ref object read during render trips
  `react-hooks/refs`.
- Part refs (and `useRovingFocus`, `useGridFocus` item refs) survive a forwarder that clones the element and calls
  the ref with `null` instead of its cleanup (the kit Tooltip): `managedRef` in `composeRefs.ts` tears the binding
  down either way. Use it for a new hook's element refs.
- `useRovingFocus` and `useGridFocus` copy a handled key's `preventDefault()` onto React's event (`syncSynthetic`), so
  a parent `onKeyDown` sees `isDefaultPrevented()`.
- Options apply after commit; a controlled value shows in the same render. Only non-`live` state re-renders.
- StrictMode keeps the instance (`useDestroyOnUnmount`).

## Hooks

`useRovingFocus`, `useLayer`, `usePresence`, `useFocusReturn`, `useStableId` (selector-safe), `mergeProps`,
`composeRefs`, `attrsToProps`, `handlersToProps`. Family hooks, documented on their family page: `useGridFocus`
(`focus.md`), `useInputHistory` (`text.md`), `useSelection` (`selection.md`), `useReorder` and `useDrag`
(`drag-and-drop.md`), `useListbox`, `useVirtualizer` and `useStickToBottom` (`lists.md`), `usePanel` (`motion.md`),
`usePosition` (`positioning.md`), `usePreference` (`platform.md`), `useGestureFeedback` (`sound.md`) and
`useTileGroup` (`groups.md`). A new hook keeps its core objects in one
`useState(() => createKit(options))`, applies options in a layout effect, and reads no ref during render.
