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

/**
 * Keyboard shortcuts written as text: `mod+k`, `shift+?`, `mod++`, or a sequence `g i`. `mod` is Command on Apple
 * platforms and Control elsewhere. Helpers match a key press against one (`matchesShortcut`), write it as an
 * `aria-keyshortcuts` value (`ariaKeyshortcuts`) and as a hint (`formatShortcut`), follow a sequence
 * (`createShortcutSequence`), and bind a page's shortcuts with ACC's guards (`bindShortcuts`).
 */
import { isTypingTarget } from '../kernel/dom.ts';
import { SDK_SHORTCUT_APPLE_GLYPHS, SDK_SHORTCUT_KEY_NAMES, sdkShortcutSequence } from '../../../copy/sdkPlatform.ts';
import { isComposing, listen } from '../kernel/events.ts';
import { messagesOf } from '../kernel/messages.ts';
import { takesEscape } from '../popups/layers.ts';

type Modifier = 'Control' | 'Alt' | 'Shift' | 'Meta';
/** Modifiers in the order hints and `aria-keyshortcuts` write them (Apple's ⌃⌥⇧⌘ too). */
const MODIFIER_ORDER: readonly Modifier[] = ['Control', 'Alt', 'Shift', 'Meta'];

const KEY_ALIASES: Readonly<Record<string, string>> = {
  alt: 'Alt',
  option: 'Alt',
  opt: 'Alt',
  shift: 'Shift',
  ctrl: 'Control',
  control: 'Control',
  cmd: 'Meta',
  command: 'Meta',
  meta: 'Meta',
  super: 'Meta',
  win: 'Meta',
  backspace: 'Backspace',
  delete: 'Delete',
  del: 'Delete',
  enter: 'Enter',
  return: 'Enter',
  escape: 'Escape',
  esc: 'Escape',
  tab: 'Tab',
  space: 'Space',
  spacebar: 'Space',
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  arrowup: 'ArrowUp',
  arrowdown: 'ArrowDown',
  arrowleft: 'ArrowLeft',
  arrowright: 'ArrowRight',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pgup: 'PageUp',
  pagedown: 'PageDown',
  pgdn: 'PageDown',
  insert: 'Insert',
  plus: '+',
};

let platformOverride: 'apple' | 'other' | undefined;

/** Pins the platform shortcuts assume (tests, a server render). Pass nothing to detect it again. */
export function setShortcutPlatform(platform?: 'apple' | 'other'): void {
  platformOverride = platform;
}

/** Whether shortcuts use Apple's keys (Command for `mod`, glyph hints). Read each call, so tests can switch it. */
export function isApplePlatform(): boolean {
  if (platformOverride) return platformOverride === 'apple';
  if (typeof navigator === 'undefined') return false;
  const data = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform;
  return /Mac|iPhone|iPad|iPod/i.test(data || navigator.platform || navigator.userAgent || '');
}

/** One step of a shortcut: its modifiers and its key, as `aria-keyshortcuts` names it (`K`, `ArrowUp`, `?`, `+`). */
export interface ShortcutStep {
  key: string;
  modifiers: ReadonlySet<Modifier>;
  /** Whether Shift was written. A punctuation key compares Shift only then, since the layout decides it. */
  shiftWritten: boolean;
}

// `mod++` is Mod and the plus key: a `+` splits only when something follows it.
const splitKeys = (step: string) => step.split(/\+(?=.)/);

function keyName(token: string): string {
  if (token.length === 1) return /[a-z]/.test(token) ? token.toUpperCase() : token;
  const alias = KEY_ALIASES[token.toLowerCase()];
  if (alias) return alias;
  if (/^f\d{1,2}$/i.test(token)) return token.toUpperCase();
  return token.charAt(0).toUpperCase() + token.slice(1);
}

const cache = [new Map<string, ShortcutStep[]>(), new Map<string, ShortcutStep[]>()];

/** Parses a shortcut into its steps (more than one for a sequence). Cached per platform. */
export function parseShortcut(shortcut: string, apple = isApplePlatform()): ShortcutStep[] {
  const store = cache[apple ? 1 : 0]!;
  const hit = store.get(shortcut);
  if (hit) return hit;
  const steps = shortcut
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((step): ShortcutStep => {
      const modifiers = new Set<Modifier>();
      let key = '';
      let shiftWritten = false;
      for (const token of splitKeys(step)) {
        const name = token.toLowerCase() === 'mod' ? (apple ? 'Meta' : 'Control') : keyName(token);
        if (name === 'Control' || name === 'Alt' || name === 'Shift' || name === 'Meta') {
          modifiers.add(name);
          if (name === 'Shift') shiftWritten = true;
        } else {
          key = name;
        }
      }
      return { key, modifiers, shiftWritten };
    })
    .filter((step) => step.key || step.modifiers.size);
  store.set(shortcut, steps);
  return steps;
}

const ordered = (step: ShortcutStep) => MODIFIER_ORDER.filter((modifier) => step.modifiers.has(modifier));

/**
 * A shortcut as an `aria-keyshortcuts` value: `mod+shift+n` is `Meta+Shift+N` on Apple platforms and
 * `Control+Shift+N` elsewhere. The plus key is `Plus` and the space bar `Space`, since ARIA splits on `+` and space.
 * Pass several shortcuts for alternatives. A sequence (`g i`) can't be written there and is left out.
 */
export function ariaKeyshortcuts(shortcut: string | readonly string[], apple = isApplePlatform()): string {
  const list = typeof shortcut === 'string' ? [shortcut] : shortcut;
  return list
    .map((one) => {
      const steps = parseShortcut(one, apple);
      if (steps.length !== 1) return '';
      const step = steps[0]!;
      const key = step.key === '+' ? 'Plus' : step.key;
      return [...ordered(step), key].filter(Boolean).join('+');
    })
    .filter(Boolean)
    .join(' ');
}

/** The words of a hint: key names off Apple platforms, glyphs on them, and how a sequence joins its steps. */
export type ShortcutMessages = {
  keyName: (key: string, apple: boolean) => string;
  sequence: (steps: readonly string[]) => string;
};

export const SDK_SHORTCUT_MESSAGES: ShortcutMessages = {
  keyName: (key, apple) => (apple ? (SDK_SHORTCUT_APPLE_GLYPHS[key] ?? key) : (SDK_SHORTCUT_KEY_NAMES[key] ?? key)),
  sequence: sdkShortcutSequence,
};

export interface FormatShortcutOptions {
  apple?: boolean;
  messages?: Partial<ShortcutMessages>;
}

/**
 * The hint shown beside a control: `⌘K` on Apple platforms and `Ctrl+K` elsewhere, `⌘?` and `Ctrl+?`, `⌘+` and
 * `Ctrl++`, `G then I` for a sequence. Wrapped in a left-to-right isolate, so a right-to-left layout never turns it
 * into `K⌘`. An empty shortcut is an empty hint.
 */
export function formatShortcut(shortcut: string, options: boolean | FormatShortcutOptions = {}): string {
  const { apple = isApplePlatform(), messages: overrides } = typeof options === 'boolean' ? { apple: options } : options;
  const messages = messagesOf(SDK_SHORTCUT_MESSAGES, overrides);
  const steps = parseShortcut(shortcut, apple);
  if (!steps.length) return '';
  const parts = steps.map((step) => {
    const names = [...ordered(step), step.key].filter(Boolean).map((key) => messages.keyName(key, apple));
    return apple ? names.join('') : names.join('+');
  });
  const text = parts.length === 1 ? parts[0]! : messages.sequence(parts);
  return `\u2066${text}\u2069`;
}

const LATIN = /^[a-z0-9]$/;
const isPunctuation = (key: string) => key.length === 1 && !LATIN.test(key.toLowerCase());

/**
 * Whether a key press types a character through AltGr rather than asking for a shortcut. Windows and Linux report
 * AltGr as Control plus Alt, so off Apple platforms a Control+Alt press that yields one printable character (`ł` from
 * AltGr+L on a Polish layout, `€` from AltGr+E) is typing. `getModifierState('AltGraph')` says so where the browser
 * knows. Pass `apple` to pin the platform.
 */
export function isAltGraphPress(event: KeyboardEvent, apple = isApplePlatform()): boolean {
  if (typeof event.getModifierState === 'function' && event.getModifierState('AltGraph')) return true;
  if (apple || !event.ctrlKey || !event.altKey || event.metaKey) return false;
  const typed = event.key;
  return typeof typed === 'string' && [...typed].length === 1 && !LATIN.test(typed.toLowerCase()) && typed !== ' ';
}

// Letters and digits match by physical key (`event.code`) when the layout types another character there: Option+N
// on a Mac types `˜`, a Cyrillic layout types its own letters. Punctuation matches by the character typed, whatever
// key and Shift state the layout needs for it. Named keys match by `event.key`. A character typed through AltGr
// never falls back to the physical key: AltGr+L typing `ł` is not Ctrl+Alt+L.
function matchesKey(event: KeyboardEvent, key: string, apple: boolean): boolean {
  const typed = event.key;
  if (key === 'Space') return typed === ' ' || typed === 'Spacebar';
  if (key.length === 1) {
    const want = key.toLowerCase();
    const got = typed.length === 1 ? typed.toLowerCase() : typed;
    if (got === want) return true;
    if (!LATIN.test(want)) return false;
    if (LATIN.test(got)) return false;
    if (isAltGraphPress(event, apple)) return false;
    return event.code === (/\d/.test(want) ? `Digit${want}` : `Key${want.toUpperCase()}`);
  }
  return typed.toLowerCase() === key.toLowerCase() || (key === 'Escape' && typed === 'Esc');
}

/** Whether a key press matches one parsed step. */
export function matchesStep(event: KeyboardEvent, step: ShortcutStep, apple = isApplePlatform()): boolean {
  if (!step.key || !matchesKey(event, step.key, apple)) return false;
  if (event.metaKey !== step.modifiers.has('Meta')) return false;
  if (event.ctrlKey !== step.modifiers.has('Control')) return false;
  if (event.altKey !== step.modifiers.has('Alt')) return false;
  if (isPunctuation(step.key) && !step.shiftWritten) return true;
  return event.shiftKey === step.modifiers.has('Shift');
}

/**
 * Whether a key press matches a one-step shortcut like `mod+k`. Modifiers match exactly; Shift is ignored for a
 * punctuation key unless written (`?` matches Shift+/ on a US layout, Shift+ß on German and Shift+, on French).
 * A keydown with no key (Chrome's autofill) and a key an input method is composing never match.
 */
export function matchesShortcut(event: KeyboardEvent, shortcut: string, apple = isApplePlatform()): boolean {
  if (typeof event.key !== 'string' || !event.key) return false;
  if (isComposing(event)) return false;
  const steps = parseShortcut(shortcut, apple);
  return steps.length === 1 && matchesStep(event, steps[0]!, apple);
}

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'Fn', 'OS']);

export interface ShortcutSequenceOptions {
  /** How long the next key may take, in ms. Defaults to 1000. */
  timeout?: number;
  apple?: boolean;
}

/** `match` when the last step lands, `partial` while steps remain, `miss` when the key breaks the sequence. */
export type SequenceResult = 'match' | 'partial' | 'miss';

export interface ShortcutSequence {
  /** Feeds a keydown. Undefined for a key that can't move it (a bare modifier, a composing key). */
  keydown(event: KeyboardEvent): SequenceResult | undefined;
  /** Whether some steps landed and the rest are awaited. */
  pending(): boolean;
  reset(): void;
  /** Clears the timer. */
  destroy(): void;
}

/** Follows a key sequence like `g i`: each step within `timeout` of the last, or it starts over. */
export function createShortcutSequence(shortcut: string, options: ShortcutSequenceOptions = {}): ShortcutSequence {
  const timeout = options.timeout ?? 1000;
  let index = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const appleOf = () => options.apple ?? isApplePlatform();
  const steps = () => parseShortcut(shortcut, appleOf());
  const clear = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const reset = () => {
    clear();
    index = 0;
  };
  const advance = (): SequenceResult => {
    index++;
    if (index >= steps().length) {
      reset();
      return 'match';
    }
    clear();
    timer = setTimeout(reset, timeout);
    return 'partial';
  };
  return {
    keydown(event) {
      if (typeof event.key !== 'string' || MODIFIER_KEYS.has(event.key) || isComposing(event)) return undefined;
      const list = steps();
      if (!list.length) return 'miss';
      const apple = appleOf();
      if (matchesStep(event, list[index]!, apple)) return advance();
      reset();
      // The breaking key may start the sequence again (`g g i`).
      return matchesStep(event, list[0]!, apple) ? advance() : 'miss';
    },
    pending: () => index > 0,
    reset,
    destroy: reset,
  };
}

export { isTypingTarget };

/** One shortcut of a page, with its guards. */
export interface ShortcutEntry {
  /** One shortcut, a sequence (`g i`), or alternatives (`['meta+k', 'ctrl+k']`). */
  keys: string | readonly string[];
  run(event: KeyboardEvent): void;
  /**
   * Whether it runs while focus is in a text field. Shortcuts holding Command or Control always do; plain keys and
   * Option/Alt ones don't, since Option types characters on many Mac layouts (`@` is Option+L on German). A press
   * through AltGr (Control+Alt off Apple platforms, `isAltGraphPress`) types a character, so it stays out too.
   */
  allowInInput?: boolean;
  /** Whether it runs again while the keys are held. Defaults to false. */
  repeat?: boolean;
  /** Checked on each press; the shortcut runs only while it returns true. */
  when?: () => boolean;
  /** Skips a key whose target sits inside an element matching this selector (`ACC_SHORTCUT_SKIP.ownKeys`). */
  skipInside?: string;
  /** Skips while an element matching this selector is in the document (`ACC_SHORTCUT_SKIP.dialogOrMenu`). */
  skipWhilePresent?: string;
  /** Defaults to true: a handled key is marked handled. */
  preventDefault?: boolean;
  /** What it does, for a help list. */
  description?: string;
}

export interface BindShortcutsOptions {
  /**
   * Listen in the capture phase, so a shortcut runs before a focused control (a toolbar, a grid) handles the same
   * key. Defaults to false: a control's own keys win.
   */
  capture?: boolean;
  /** Run even when a handler before this one called `preventDefault`. Defaults to false. */
  ignorePrevented?: boolean;
  /** Sequence step timeout in ms. Defaults to 1000. */
  timeout?: number;
  apple?: boolean;
}

/**
 * Binds a page's shortcuts to one keydown listener on `target` (a window, a document, a frame's window, or an
 * element for a scoped set). The first matching entry runs, once per press. Guards: IME composition, a key already
 * handled, held keys, typing fields, `skipInside`, `skipWhilePresent` and `when`; on a window or document, Escape is
 * left to an open SDK layer. Returns the cleanup.
 */
export function bindShortcuts(target: Window | Document | HTMLElement, entries: readonly ShortcutEntry[], options: BindShortcutsOptions = {}): () => void {
  const apple = () => options.apple ?? isApplePlatform();
  const sequences = new Map<string, ShortcutSequence>();
  const sequenceOf = (keys: string) => {
    let sequence = sequences.get(keys);
    if (!sequence) sequences.set(keys, (sequence = createShortcutSequence(keys, { timeout: options.timeout, apple: options.apple })));
    return sequence;
  };
  const docOf = (): Document | null =>
    'document' in target ? target.document : 'documentElement' in target ? target : (target as HTMLElement).ownerDocument;
  const pageWide = 'document' in target || 'documentElement' in target;

  // Whether an entry's shortcut may run from a text field on this press.
  const allowedWhileTyping = (entry: ShortcutEntry, last: ShortcutStep, altGraph: boolean) =>
    entry.allowInInput || (!altGraph && (last.modifiers.has('Meta') || last.modifiers.has('Control')));

  const onKeyDown = (event: KeyboardEvent) => {
    if (typeof event.key !== 'string' || isComposing(event)) return;
    if (event.defaultPrevented && !options.ignorePrevented) return;
    const origin = (typeof event.composedPath === 'function' ? event.composedPath()[0] : null) ?? event.target;
    const typing = isTypingTarget(origin as EventTarget | null);
    const doc = docOf();
    const isApple = apple();
    // Off Apple platforms Control+Alt is how AltGr arrives, so in a field it types, whatever the layout reports.
    const altGraph = isAltGraphPress(event, isApple) || (!isApple && event.ctrlKey && event.altKey && !event.metaKey);
    // Every sequence hears every press before an entry is chosen, so an earlier match, a skip or a guard never
    // leaves one half-typed from an older press. A press typed into a field starts its sequence over.
    const sequenceResults = new Map<string, SequenceResult | undefined>();
    for (const entry of entries) {
      if (event.repeat && !entry.repeat) continue;
      for (const keys of typeof entry.keys === 'string' ? [entry.keys] : entry.keys) {
        if (sequenceResults.has(keys)) continue;
        const steps = parseShortcut(keys, isApple);
        if (steps.length < 2) continue;
        const sequence = sequenceOf(keys);
        if (typing && !allowedWhileTyping(entry, steps[steps.length - 1]!, altGraph)) {
          if (!MODIFIER_KEYS.has(event.key)) sequence.reset();
          sequenceResults.set(keys, undefined);
        } else {
          sequenceResults.set(keys, sequence.keydown(event));
        }
      }
    }
    // An open layer (a popover, a menu, a dialog) takes Escape before a page-wide shortcut; a set scoped
    // to an element is content, which hears Escape first.
    const focus = origin instanceof Node ? origin : doc?.body;
    if ((event.key === 'Escape' || event.key === 'Esc') && pageWide && focus && takesEscape(focus)) return;
    for (const entry of entries) {
      if (event.repeat && !entry.repeat) continue;
      if (entry.when && !entry.when()) continue;
      if (entry.skipInside && (origin as Element | null)?.closest?.(entry.skipInside)) continue;
      if (entry.skipWhilePresent && doc?.querySelector(entry.skipWhilePresent)) continue;
      const list = typeof entry.keys === 'string' ? [entry.keys] : entry.keys;
      const hit = list.some((keys) => {
        const steps = parseShortcut(keys, isApple);
        if (!steps.length) return false;
        const last = steps[steps.length - 1]!;
        if (typing && !allowedWhileTyping(entry, last, altGraph)) return false;
        if (steps.length === 1) return matchesStep(event, last, isApple);
        return sequenceResults.get(keys) === 'match';
      });
      if (!hit) continue;
      if (entry.preventDefault !== false) event.preventDefault();
      entry.run(event);
      return;
    }
  };

  const remove = listen(target as Window, 'keydown', onKeyDown, { capture: options.capture ?? false });
  return () => {
    remove();
    sequences.forEach((sequence) => sequence.destroy());
    sequences.clear();
  };
}

/**
 * ACC's guard selectors (`features/traces/trajectory/TrajectoryView.tsx`, `ConversationTraceDetail.tsx`,
 * `useExperimentsView.tsx`): page keys stay out of what has its own keys; list keys pause while a dialog or menu is
 * open; Escape leaves a page unless a modal dialog is open; Space leaves buttons and links to click.
 */
export const ACC_SHORTCUT_SKIP = {
  ownKeys:
    'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [role="menuitem"], [role="slider"], [role="separator"], [role="treegrid"], [role="tablist"], [role="radiogroup"]',
  dialogOrMenu: '[role="dialog"], [role="menu"]',
  modalDialog: '[role="dialog"][aria-modal="true"]',
  activatable: 'button, a[href], summary',
} as const;

/**
 * ACC's global shortcuts table, as shortcut text (`AskHost.tsx`, `UiStateContext.tsx`, the trace and eval case
 * pages, the trajectory). Each keeps ACC's exact modifiers: the command bar takes Command or Control on any platform,
 * the debug toggles are Option/Alt letters matched by physical key (`å` on a Mac still toggles), and list keys accept
 * either case where ACC did.
 */
export const ACC_SHORTCUTS = {
  commandBar: ['meta+k', 'ctrl+k'],
  toggleNav: ['meta+b', 'ctrl+b'],
  inspector: ['alt+i'],
  assistOverlay: ['alt+a', 'alt+shift+a'],
  experiments: ['alt+e'],
  clearStorage: ['alt+l', 'ctrl+alt+l'],
  newChat: ['meta+shift+o', 'ctrl+shift+o'],
  nextTrace: ['j', 'shift+j'],
  previousTrace: ['k', 'shift+k'],
  nextCase: ['j'],
  previousCase: ['k'],
  leaveCase: ['escape'],
  stepNext: ['arrowright', 'shift+arrowright'],
  stepPrevious: ['arrowleft', 'shift+arrowleft'],
  play: ['space', 'shift+space'],
  nextProblem: ['e'],
  previousProblem: ['shift+e'],
  clearSelection: ['escape'],
} as const satisfies Record<string, readonly string[]>;
