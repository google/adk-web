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

type ComposingLike = { isComposing?: boolean; keyCode?: number };

/**
 * Whether a key or input event belongs to text an input method is still composing (a Japanese candidate list, a
 * dead key). Every key handler in the SDK returns early on it. Safari ends a composition with `isComposing` false on
 * the confirming keydown, so key code 229 counts too. Takes a DOM event or a React synthetic event.
 */
export function isComposing(event: ComposingLike | { nativeEvent: unknown }): boolean {
  const native = ('nativeEvent' in event ? event.nativeEvent : event) as ComposingLike;
  return native.isComposing === true || native.keyCode === 229;
}

/** Whether a key press carries a shortcut modifier (Ctrl, Meta or Alt), so a behavior leaves it alone. */
export const hasModifier = (event: Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'altKey'>): boolean =>
  event.ctrlKey || event.metaKey || event.altKey;

/** Adds a listener and returns its removal. */
export function listen<K extends keyof WindowEventMap>(
  target: Window,
  type: K,
  handler: (event: WindowEventMap[K]) => void,
  options?: AddEventListenerOptions,
): () => void;
export function listen<K extends keyof DocumentEventMap>(
  target: Document,
  type: K,
  handler: (event: DocumentEventMap[K]) => void,
  options?: AddEventListenerOptions,
): () => void;
export function listen<K extends keyof HTMLElementEventMap>(
  target: HTMLElement,
  type: K,
  handler: (event: HTMLElementEventMap[K]) => void,
  options?: AddEventListenerOptions,
): () => void;
export function listen(
  target: EventTarget,
  type: string,
  handler: (event: Event) => void,
  options?: AddEventListenerOptions,
): () => void {
  target.addEventListener(type, handler, options);
  return () => target.removeEventListener(type, handler, options);
}
