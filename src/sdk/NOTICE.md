# Notice

The Agent Command Center UI SDK (`src/sdk/`) takes its vocabulary and its behavior model from **UI SDK** by Vercel
Labs (https://github.com/vercel-labs/ui), licensed under the Apache License, Version 2.0.

What we took: helper names where the behavior is the same (`createRovingFocus`, `createTypeahead`, `bindLayer`,
`createChange`, `createCommit`, `dispatch`, `createController`, `createUndoStack`, `sourceOf`, `isFocusFromKeyboard`,
`definePrimitive`, `idPart`, `elements`, `openAttrs`, `checkedAttrs`, `css`, `checkPattern`), the split into behaviors,
primitives, a renderer and a pattern checker, and the edge cases its documentation and source describe (typeahead
stepping, a tab stop that follows an item re-rendered under a new element, layer nesting by trigger, exit animations
measured from computed durations).

What we did not take: source text. Every file under `src/sdk/` is original code, written for this repository's
structure (React only, its own component kit, copy files and lint rules). Where our signatures differ, `README.md`
("Differences from UI SDK") says how.
