# Sound (`sound/`)

ACC's gesture sound: close-miked paper foley for a drag, made from filtered noise (no oscillator). The `sound/` tier
sits below the kit, beside `core/`. Core behaviors never play a sound; they call `cueOf(options.feedback, cue)` at
`trigger`, `nudge`, `rest` and `cancel`, and this tier supplies the `Feedback` that turns a cue into the sound.

Use it for any drag that moves a card or a section: reorder, a column pick, a lasso or range if the surface wants it.
The person's choice (Gear, Drag sound) lives above the tier; pass it in.

## `createGestureFeedback({ preset, ... })`

```ts
import { createGestureFeedback } from '../sound/index.ts';

const feedback = createGestureFeedback({
  preset: () => getAccGestureSoundChoice(),   // 'crisp-card' | 'paper-sheet' | 'paper-flick' | 'off', read per cue
  target: (cue) => (cue.target === 'section' ? 'section' : 'card'),  // the default; return null to stay silent
  phases: { cancel: 'rest' },                 // the default map: trigger, nudge, rest, and cancel lands with rest
  volume: () => 1,                            // 0 to 1, read per cue; 0 is silent
  reducedMotion: () => false,                 // for the behavior holding it; default the media query
  onCue: (cue, played) => {},                 // readouts and analytics
});
createReorder(context, { feedback /* ... */ });
// On the drag surface: bindGestureSoundPrime(listEl, feedback) or, in React, {...feedback.primeProps()}
```

- `cue` plays `trigger` (the press passed its 6px slop), `nudge` (the held item took a new slot) and `rest` (drop);
  `cancel` (Escape, `pointercancel`) plays `rest`, as ACC's drags always did. `phases` remaps or silences one moment.
- A cue that arrives while the tab is hidden (a drag cancelled by Cmd+Tab or a hidden tab) makes no sound.
- Keyboard, programmatic and agent cues are silent twice over: `cueOf` drops them, and so does `cue` itself if a
  behavior calls it directly. `silentSources` replaces that list. Mouse, touch, pen and virtual pointers are heard.
- `preset`, `target`, `phases`, `silentSources` and `volume` are read at every cue, so a pick applies mid-drag.
- `prime()` creates or wakes the shared `AudioContext` and builds the buffers, silently. Browsers start audio only
  inside a user activation and the lift sounds on a later `pointermove`, so prime on every `pointerdown`
  (`bindGestureSoundPrime(el, feedback)`, capture phase; returns its cleanup).
- `preview(preset?)` auditions a preset (default the current choice): lift, nudge at +110ms, rest at +230ms. It returns
  false for `off`. Call it when a person picks a preset.
- Sound ignores reduced motion: it is not motion. `reducedMotion` is carried so one `Feedback` serves both.
- The feedback holds no listener or timer; each grain's nodes disconnect when it ends.

React: `useGestureFeedback({ preset, target, phases, silentSources, volume, reducedMotion, onCue })` returns one
stable feedback for the component's life (options apply after commit) plus `primeProps()` for the drag surface.

```tsx
const feedback = useGestureFeedback({ preset: useGestureSoundChoice() });
const reorder = useReorder({ feedback /* ... */ });
return <ul {...feedback.primeProps()}>{/* ... */}</ul>;
```

## The engine (`gestureSound.ts`)

`playGestureSound(choice, phase, target = 'card', { volume })`, `previewGestureSound(preset, { volume })`,
`primeGestureSound(choice)`, `releaseGestureSound()` (closes the context), `subscribeGestureSoundEvents(listener)`
(each played sound as `{ phase, target, preset, time }`, for probes) and `setGestureAudioContextFactory(factory)`
(test seam; null restores the browser's). Names: `gestureSoundLabel(choice, messages?)` with defaults in
`src/copy/sdkSound.ts`. Constants: `GESTURE_SOUND_PRESETS`, `GESTURE_SOUND_CHOICES`, `GESTURE_SOUND_DEFAULT`
(`crisp-card`), `GESTURE_NUDGE_GAP_S` (0.035) and `GESTURE_SOUND_RECIPES` (every grain of every preset, as data).

| Preset | Trigger | Nudge | Rest |
| :--- | :--- | :--- | :--- |
| `crisp-card` (default): stiff cardstock | snap + cardstock slide | snap + short slide (peak 0.042) | slide + two snaps |
| `paper-sheet`: bond paper | flick + sheet swish | sheet whisper | swelling sheet + snap |
| `paper-flick`: washi, index tab | two snaps + flick | snap + flick (peak 0.046) | flick + snap + flick |

- One shared context for the page, one nudge clock: a nudge within 35ms of the last nudge or lift is dropped; a lift
  starts the clock and a landing clears it.
- A section sounds lower (filters x0.88) and longer (x1.12) than a card. Eight small variations cycle per moment.
- Sounds start 1ms ahead of the audio clock, 5ms while a suspended context wakes. Audio errors never reach the drag.

## Edge cases covered

Off, no audio, volume 0 (no context is made for them); a suspended context; the nudge throttle; a pick mid-drag;
unknown targets (`lasso`, `range`) sound as a card unless `target` returns null; keyboard, programmatic and agent
sources; errors thrown by the audio device; cleanup of nodes and listeners. RTL, IME and disabled items do not apply
to sound: the behavior that sends the cue owns them (the demo shows RTL arrow keys and the IME guard on its grip).

## Kit

`src/ui/shared/gestureSound.ts` keeps its exports (`playAccGestureSound`, `primeAccGestureSound`,
`previewAccGestureSound`, the choice store and its hooks) as a shim over this tier, and keeps the person's stored
choice (`acc.gestureSound`).

## Checks

`npx vitest run src/sdk/sound src/sdk/react/__tests__/useGestureFeedback.test.tsx src/ui/shared/__tests__/gestureSound.test.tsx`.
`sound/__tests__/gestureSound.golden.json` holds every Web Audio call the kit engine made for a fixed run (all presets,
phases, targets, the throttle, a suspended context, priming, previews); the engine must write the same lines. No
WAI-ARIA pattern applies to sound. Demo: `#/tune/sdk`, Gesture sound.
