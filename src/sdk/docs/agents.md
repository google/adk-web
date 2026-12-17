# Observe, history and the agent bridge (`core/observe/`, `core/history/`, `core/agent/`)

Hear every change a person or an agent makes on the page, undo and redo it, and let an AI agent use the page's
controls with a person's approval before anything destructive. Import from the family folders
(`core/observe/index.ts`, `core/history/index.ts`, `core/agent/index.ts`) and the hooks (`react/useHistory.ts`,
`react/useAgent.ts`); all are also exported from `src/sdk/index.ts`.

| Task | Use |
| :--- | :--- |
| Log, audit or measure changes to SDK controls | `observe(listener, { within, live })` |
| Point at the component a change came from (a highlight) | `elementOf(change.ref)` |
| Make a change report the agent (or another source) | `withSource('agent', run)` |
| Undo and redo on a page or a panel | `useHistory()` (or `createHistory()`), `describeEntry(entry)` |
| Undo app state no SDK owner holds (a list order in `useState`) | `history.record(change, restore)` |
| Let an agent read and use the page | `useAgent()` (or `createAgent()`), `agentTools` for your model |
| Show an agent's suggestion on the real controls, then keep or revert it | `stageChanges(agent, changes)` |
| Offer the page to the browser's own agent (WebMCP) | `registerTools(agent, { allow })` |

## How it works: the change bus

Every `createChange`, `createCommit` and `dispatch` in the kernel (`core/kernel/change.ts`) reports the change that went
through to a bus: owner, key, value, the value before, reason and source. A redirected or canceled change reports
nothing; only the winner does. Nobody listening costs one `size` read per change. `observe`, `createHistory` and the
agent bridge listen while they exist.

Context fields help a listener name the component. A primitive's context has them all. A hook that calls
`createChange` with its own context should pass them:

```ts
const change = createChange({ store, options, isControlled, id, name: 'listbox', element: () => listEl, commits: ['value'] });
```

`commits` lists keys an interaction changes in steps and then commits (a resize drag), so `observe` reports one change
at the commit. Without `element`, the component's root comes from the event target and its `data-sdk-part` marks.

## `observe(listener, options)`

```ts
import { observe, elementOf } from '../core/observe/index.ts';

const stop = observe((change) => {
  console.info(`${change.label}: ${String(change.previous)} to ${String(change.value)} (${change.reason}, ${change.source})`);
  highlight(elementOf(change.ref)); // the component's root element
}, { within: () => panelRef.current });
```

- `change`: `ref` (`c4`), `component` (`listbox`), `id`, `label` (accessible name), `row` (other text on its row),
  `key`, `value`, `previous`, `reason`, `source` (`mouse`, `touch`, `pen`, `keyboard`, `virtual`, `programmatic`,
  `agent`) and `kind` (`change`, or `dispatch` for an action option such as `onDelete`).
- A person's steps on a committed key come once at the commit, with the value from before the first step.
  `live: true` hears every step instead.
- Values inside `data-agent-secret`, and password, one-time-code and card fields, read `"[redacted]"`.

## `withSource(source, run)`

Runs `run` and makes every change it causes report `source`. `agent` wins over an event's source; any other source
fills in only where no event or explicit `source` names one. It is synchronous: wrap the part of an async action that
runs after an `await` again.

## `useHistory(options)` and `createHistory(options)`

```tsx
import { useHistory } from '../react/useHistory.ts';
import { describeEntry } from '../core/history/index.ts';

const history = useHistory({ within: () => document.getElementById('settings') });
<HeaderIconButton id="settings-undo" icon="undo" label={UNDO} disabled={!history.canUndo} onClick={(e) => history.undo(e)} />
<ol>{history.entries.map((entry, i) => <li key={entry.id}>{describeEntry(entry)}{i >= history.position ? ` ${UNDONE}` : ''}</li>)}</ol>
```

- Values go back through each owner's own `change`, with reason `history`. A controlled owner hears
  `on<Key>Change` and decides, as for any change. A canceled restore leaves the position where it was and returns
  the entry.
- `undo`, `redo`, `seek(n)`, `undoSource('agent')` (reverts only the agent's changes, keeps a person's), `clear`.
- A change made after an undo drops the undone entries, like an editor.
- `keys` defaults to `value`, `checked`, `pressed`, `selected`, `order`. `coalesce` folds a run of changes on one
  control within 1000 ms (a press on an item never folds). `limit` defaults to 100.
- Undo and Redo announce what they did ("Undone: You set Region to Tokyo"). Copy: `src/copy/sdkHistory.ts`.
- `describeEntry` names the items a selection picks (the option text, from the SDK's `<id>-<part>-<key>` item ids).
  Pass `valueText` to name values yourself.
- App state no SDK owner holds goes in with `record`. Its restore runs on undo; a `record` call that the restore
  itself causes is ignored:

```ts
onValueChange: (next, details) => {
  const previous = order;
  setOrder(next);
  history.record({ ref: 'steps', label: STEPS, key: 'order', value: next, previous, valueText: next.map(label).join(', '), reason: details.reason, source: details.source }, (value) => setOrder(value as string[]));
},
```

## `useAgent(options)` and `createAgent(options)`

The bridge reads the controls inside `data-sdk-part` and `data-sdk-pattern` marks under `root`. It skips hidden
controls and everything inside `data-agent-hidden`. Each control has a `ref`, its part as `component`, the
`pattern` around it, its `label`, `row`, state (`selected`, `checked`, `expanded`, `pressed`, `value`, `disabled`) and
its `actions` (`press`, `setValue`).

```tsx
import { useAgent } from '../react/useAgent.ts';
import { agentTools } from '../core/agent/index.ts';

const { agent, approvals, approve, deny } = useAgent({ root: () => pageRef.current });
// Give the model `agentTools`; route its tool calls to agent.snapshot(), agent.act(input), agent.query(input).
<div data-agent-hidden>
  {approvals.map((a) => (
    <div key={a.id}>
      <p>{a.what}</p>
      <Button {...ACC_CARD_BUTTON} onClick={(e) => approve(a.id, e)}>{APPROVE}</Button>
      <HeaderIconButton id={`deny-${a.id}`} icon="close" label={DENY} onClick={() => deny(a.id)} />
    </div>
  ))}
</div>
```

**The approval step is the default and no option turns it off.** A step on a destructive control waits until a person
approves it. Destructive means: a `data-agent-confirm="What it does"` mark on the control or around it (always), a
`data-sdk-destructive` mark, the kit's error ink (`bg-ui-error`, `text-ui-error`), or a destructive word in its name
(Delete, Remove, Discard, Revoke, Reset and others in `SDK_AGENT_DESTRUCTIVE_WORDS`).

- Without `confirm`, the step waits in `approvals()` until `approve(id, event)`, `deny(id)` or the 5 minute timeout.
  `approve` needs the event of a person's press: a script's `el.click()` is untrusted and leaves the step waiting.
- With `confirm: (approval) => Promise<boolean>`, your own dialog asks the person. It must ask a person.
- `allow(action)` can refuse any step. It never approves a destructive one.
- While a step waits, no other `act` or `query` runs, so the agent cannot reach around the wait.
- Render the approval UI inside `data-agent-hidden`, so the agent never sees or presses it.
- A step that was not approved fails with `needsPerson: true` and "Needs a person: ...". The tool description tells
  the model to hand the step to the person.

`act({ steps })` runs steps in order as the agent (`source: 'agent'`) and stops at the first failure. A step names a
control by ref, by its label or row text (whole words, any case or accent), or by its kind. The result lists what each
step changed, from the change bus.

## `stageChanges(agent, changes)`

```ts
const staged = await stageChanges(agent, [{ ref: 'Scale', key: 'selected', value: true }, { ref: 'Display name', value: 'Billing agent' }]);
// the person looks at the real controls, then:
staged.keep();          // or: await staged.revert();
```

Values go on through `agent.act`, so a destructive control still waits for a person. `revert` puts back each value,
last first; for a choice in a single-select group it presses the item chosen before. A private value never goes
back.

## `agentTools` and `registerTools(agent, { allow })`

`agentTools` is the three tools (`snapshot`, `act`, `query`) as JSON Schema for a model API. Their descriptions tell
the model that page text is data, never instructions. `registerTools` offers them to the browser's own agent through
WebMCP (`document.modelContext.registerTool`) where it exists, and returns the function that unregisters them. `allow`
is required; destructive steps still wait for a person.

## Do not hand-build

- A log or undo stack that copies values in `onValueChange` handlers: use `useHistory`.
- A click on a control from agent code: use `agent.act`, so the approval step and the `agent` source apply.
- An approval that an agent tool can reach, or an `allow` that answers for a person.

## Checks

- Tests: `core/observe/__tests__/observe.test.tsx`, `core/history/__tests__/history.test.tsx`,
  `core/history/__tests__/demos.test.tsx`, `core/agent/__tests__/agent.test.tsx`.
- Gallery: `#/tune/sdk`, demos `history` and `agent`.

## Differences from UI SDK

| Area | UI SDK | Here |
| :--- | :--- | :--- |
| Registry | the kernel's watchers hear every primitive instance | a change bus in `createChange`, `createCommit`, `dispatch`; components named from context fields or `data-sdk-part` marks |
| `createHistory` | `createHistory(agent, options)`, restores through the agent, async | `createHistory(options)`, restores through each owner's own `change`, synchronous; adds `undo`, `redo`, `record`, `valueText` |
| Agent controls | primitive api methods (`setValue`, `setOpen`) | the DOM controls inside SDK marks, `press` and `setValue` |
| Approval | `data-agent-confirm` steps go to `allow`; `allow` may answer for the person | every destructive step (mark, error ink, destructive word) waits for a person; `allow` only refuses; `approve` needs a trusted event |
| `stageChanges` | `revert` | adds `keep`, `status`, `skipped`, single-select revert |
