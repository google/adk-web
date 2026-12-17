# Canvas (`core/canvas/`)

A canvas larger than its frame: ACC's agent graph, a whiteboard, a map. `createViewport` pans and zooms one world
layer with a single transform and converts screen points to canvas points, so items keep plain positions.
`createConnect` draws wires between ports. Move nodes with `createMove` (`core/manipulation/`), passing the zoom as
its `scale`. Import from `src/sdk/core/canvas/index.ts` and `src/sdk/react/useViewport.ts` (both also exported from
`src/sdk/index.ts`).

| Need | Helper |
| :--- | :--- |
| Pan and zoom a stage, fit it, reveal a focused node | `createViewport` (React: `useViewport`) |
| ACC's graph numbers | `ACC_GRAPH_VIEWPORT` (0.4 to 1.6, buttons step 0.2, a 4px slop) |
| Wire one port to another | `createConnect`, `connectMessage` |
| Connection diagram hover/focus dimming and single-pass edge layout | `computeConnectionHighlight`, `connectionNodeHighlightOf`, `orderConnectionEdges`, `measureConnectionEdges`, `observeConnectionLayout` (`core/canvas/connectionGraph.ts`, used by `AgentPanelBlocks.tsx`) |

## `useViewport(options)`

```tsx
const vp = useViewport({ ...ACC_GRAPH_VIEWPORT, onTap: () => select(null) });
<div {...vp.surfaceProps()} role="region" aria-label={STAGE} tabIndex={0} className="relative overflow-hidden cursor-grab data-[panning]:cursor-grabbing">
  <div {...vp.worldProps()} className="absolute left-0 top-0">
    {nodes.map((n) => <div key={n.id} data-sdk-canvas-item style={{ left: n.x, top: n.y }} />)}
  </div>
  <div data-sdk-canvas-item>{/* zoom buttons: vp.zoomIn, vp.zoomOut, vp.fit(bounds) */}</div>
</div>
```

The surface pans when a press on empty space travels past `threshold` (a press that never moved calls `onTap`); a
second finger pinches around the fingers' center; the wheel pans and Ctrl or Command with it zooms at the pointer
(`wheel: false` turns that off); `+`, `-` and `0` zoom from the keyboard. A field inside the canvas (an input, a
textarea, contenteditable) keeps those keys, and a key another handler took is left alone. A plain wheel over a
textarea or a card that can still scroll that way scrolls it; the canvas pans once it reaches its end. `zoomIn`,
`zoomOut` and `fit` keep their identity across renders, and options changed after mount apply. Presses on `[data-sdk-canvas-item]` are left
to the items. `zoomIn` and `zoomOut` step by `zoomStep` rounded to `zoomPrecision` (or multiply by 1.25) and announce
the zoom. The wheel listener is bound natively and is not passive, so a zoom never scrolls the page.

## `createViewport(context, options)`

```ts
const view = createViewport(context, {
  key: 'view', panning: 'panning', surface: () => stageEl,
  minZoom: () => 0.4, maxZoom: () => 1.6, zoomStep: () => 0.2, zoomPrecision: 0.1, threshold: 4, // ACC_GRAPH_VIEWPORT
  onTap: () => select(null),
});
view.fit(bounds, { padding: 32, maxZoom: 1, minZoom: 0.3, inset: { right: detailsWidth } }); // centers in what the overlay leaves
view.touched();          // false until a person pans or zooms: refit on resize only while false
view.reveal(nodeRect);   // the least pan that brings a focused node into view
view.toCanvas(x, y); view.toScreen(point); view.rectOf(el); view.visible();
```

## `createConnect(context, options)`

```ts
const connect = createConnect(context, {
  draft: 'link',                                   // ConnectDraft | null in state
  point: (x, y) => view.toCanvas(x, y),            // the loose end in canvas units
  canConnect: (from, to) => isOut(from) && isIn(to),
  connect: (from, to) => (addLink(from, to), true),
  label: portName,
});
// port: ref connect.bindPort(el, key); data-connect={connect.role(state, key)};
//       pointerdown connect.pointerdown(event, key, el); keydown connect.keydown(event) || (Enter: connect.start(key))
```

A loose line snaps within 28px of a port that can take it; release there connects. From the keyboard, `start`
begins, arrows go to the nearest candidate in their direction (`nearestInDirection`), Enter or Space connects, Escape
and Tab let go. Each step is announced assertively. Cues: `trigger`, `nudge` on a new snap, `rest`, `cancel`.

## Moving the agent graph onto `useViewport`

The agent graph (`src/features/inspector/graph/GraphTab.tsx`) still pans and zooms by itself. A change that moves it
maps its behavior this way:

| Today | With `useViewport` |
| :--- | :--- |
| `MIN_ZOOM 0.4`, `MAX_ZOOM 1.6`, buttons add 0.2 rounded to 0.1, a 4px slop before a drag pans | `ACC_GRAPH_VIEWPORT` |
| `fitZoom` from the stage size, `covered` for the details panel, `pan.x = -covered / 2` | `fit(bounds, { padding: fitPadding, maxZoom: 1, minZoom: phone ? 0.3 : 0.4, inset: { right: covered } })` |
| `manual` (the view stops following the fit after a person's first zoom or pan) | `touched()` |
| A press on empty space that never moved clears the selection | `onTap: () => selectNode(null)` |
| `[data-node], [data-zoom], [data-details]` keep their presses | mark them `data-sdk-canvas-item`, or pass `itemSelector` |
| The world centered with `translate(-50%, -50%)` at the stage middle | top-left origin: place the graph at canvas 0,0 and let `fit` center it |
| No wheel zoom | `wheel: false` keeps it that way; turning it on is a product call |
| `fixedView` (Agent details): no drag, no zoom controls | don't spread `surfaceProps`; call `fit` on resize |
