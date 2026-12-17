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

import type { CSSProperties, SyntheticEvent } from 'react';
import type { Attrs, CssDeclarations } from '../core/kernel/attrs.ts';
import type { PartEventName, ResolvedPart } from '../core/kernel/primitive.ts';

/** The React prop for each part event. `focusin` and `focusout` are React's bubbling `onFocus` and `onBlur`. */
export const REACT_EVENT_PROPS: Record<PartEventName, string> = {
  click: 'onClick',
  dblclick: 'onDoubleClick',
  contextmenu: 'onContextMenu',
  mouseenter: 'onMouseEnter',
  mouseleave: 'onMouseLeave',
  keydown: 'onKeyDown',
  keyup: 'onKeyUp',
  pointerdown: 'onPointerDown',
  pointerup: 'onPointerUp',
  pointermove: 'onPointerMove',
  pointerenter: 'onPointerEnter',
  pointerleave: 'onPointerLeave',
  pointercancel: 'onPointerCancel',
  focusin: 'onFocus',
  focusout: 'onBlur',
  input: 'onInput',
  wheel: 'onWheel',
};

const RENAMED: Record<string, string> = {
  tabindex: 'tabIndex',
  class: 'className',
  for: 'htmlFor',
  readonly: 'readOnly',
  maxlength: 'maxLength',
  minlength: 'minLength',
  autocomplete: 'autoComplete',
  inputmode: 'inputMode',
  enterkeyhint: 'enterKeyHint',
  spellcheck: 'spellCheck',
  autofocus: 'autoFocus',
  novalidate: 'noValidate',
  contenteditable: 'contentEditable',
  autocapitalize: 'autoCapitalize',
  autocorrect: 'autoCorrect',
};
const BOOLEAN = new Set(['hidden', 'inert', 'disabled', 'readOnly', 'required', 'multiple', 'open', 'checked', 'selected', 'autoFocus', 'noValidate']);

/** CSS declarations to a React style object: `border-radius` to `borderRadius`, custom properties kept. */
export function styleObject(declarations: CssDeclarations): CSSProperties {
  const style: Record<string, string | number> = {};
  for (const [name, value] of Object.entries(declarations)) {
    if (value === undefined || value === '') continue;
    style[name.startsWith('--') ? name : name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())] = value;
  }
  return style as CSSProperties;
}

/** DOM-spelled attributes to React props. */
export function attrsToProps(attrs: Attrs): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(attrs)) {
    if (value === undefined) continue;
    if (name === 'style') {
      props.style = styleObject(value as CssDeclarations);
      continue;
    }
    const prop = RENAMED[name] ?? name;
    if (prop === 'tabIndex') props.tabIndex = Number(value);
    // `hidden="until-found"` renders hidden; `bindFindable` upgrades the attribute after mount.
    else if (prop === 'hidden' && value === 'until-found') props.hidden = true;
    else if (BOOLEAN.has(prop)) props[prop] = value === '' || value === 'true' || value === prop;
    else props[prop] = value;
  }
  return props;
}

/**
 * Copies a `preventDefault()` or `stopPropagation()` made on the native event onto React's synthetic event, so React
 * handlers above (which read `isDefaultPrevented()`) see that the key or press was handled (review XF-10). Call it
 * after a core handler that took `event.nativeEvent`.
 */
export function syncSynthetic(event: SyntheticEvent): void {
  const native = event.nativeEvent;
  if (native.defaultPrevented && !event.isDefaultPrevented()) event.preventDefault();
  if (native.cancelBubble && !event.isPropagationStopped()) event.stopPropagation();
}

/**
 * A part's handlers as React props. Core handlers get the native event and the element. A `preventDefault()` or
 * `stopPropagation()` they make reaches React's synthetic event too, so React handlers above see it.
 */
export function handlersToProps(handlers: ResolvedPart['handlers']): Record<string, (event: SyntheticEvent) => void> {
  const props: Record<string, (event: SyntheticEvent) => void> = {};
  for (const [name, handler] of Object.entries(handlers) as [PartEventName, (e: Event, el: HTMLElement) => void][]) {
    props[REACT_EVENT_PROPS[name]] = (event) => {
      handler(event.nativeEvent, event.currentTarget as HTMLElement);
      syncSynthetic(event);
    };
  }
  return props;
}
