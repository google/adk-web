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

// A point picked on a surface: a focal point, a color's saturation and brightness, an XY pad. A press jumps the thumb
// under the pointer and a drag follows it; arrows step each axis, Shift ten steps, Page Up and Page Down a tenth of y,
// Home and End x's ends. There is no WAI-ARIA pattern for two axes, so the thumb is a slider for x whose value text
// names both, and `data-sdk-value-y` carries y for the checks.

import { SDK_AREA_ROLE, SDK_AREA_X, SDK_AREA_Y, sdkAreaValueText } from '../../../copy/sdkManipulation.ts';
import type { Attrs, CssDeclarations } from '../kernel/attrs.ts';
import { isRTL } from '../kernel/env.ts';
import { isComposing } from '../kernel/events.ts';
import { cueOf, type Feedback } from '../kernel/feedback.ts';
import { createDragSession } from '../drag/bindDrag.ts';
import { clamp, detailsOf, hasCommandKey, onGrid, type ManipulationContext, type ManipulationDetails } from './common.ts';

export interface AreaValue {
  x: number;
  y: number;
}

/** Why the value changed, in a slider's words. */
export type AreaReason = 'track-press' | 'drag' | 'step-key' | 'imperative';
export type AreaSetDetails = ManipulationDetails<AreaReason>;

export interface AreaAxis {
  min?: number;
  max?: number;
  step?: number;
  label?: string;
}

export interface AreaOptions<S extends object> {
  /** Reads the point from state. */
  value: (state: S) => AreaValue;
  /** Asks for a new value; return whether it went through. */
  set: (value: AreaValue, details: AreaSetDetails) => boolean;
  /** Left to right. Defaults to 0 to 1 by 0.01. */
  x?: () => AreaAxis;
  /** Bottom to top, like a chart. Defaults to 0 to 1 by 0.01. */
  y?: () => AreaAxis;
  valueText?: (value: AreaValue) => string;
  /** Runs when a press or drag ends, or a key changed the value. */
  onCommit?: (value: AreaValue, details: AreaSetDetails) => void;
  disabled?: () => boolean;
  feedback?: Feedback;
}

export interface Area<S extends object> {
  setValue(value: AreaValue): boolean;
  /** Jumps the thumb under the pointer and follows it. Call from the surface's `pointerdown`. */
  pointerdown(event: PointerEvent, surface: HTMLElement): void;
  /** Keys on the thumb. Returns whether it took the key. */
  keydown(event: KeyboardEvent): boolean;
  /** 0 to 1 on each axis, y from the bottom. */
  fractions(state: S): AreaValue;
  thumbStyle(state: S): CssDeclarations;
  thumbAttrs(state: S): Attrs;
}

const axisOf = (axis: AreaAxis | undefined) => ({ min: axis?.min ?? 0, max: axis?.max ?? 1, step: axis?.step ?? 0.01, label: axis?.label });
type Axis = ReturnType<typeof axisOf>;
const fraction = (n: number, axis: Axis) => (axis.max === axis.min ? 0 : (n - axis.min) / (axis.max - axis.min));
const snap = (n: number, axis: Axis) => clamp(onGrid(n, axis.step, axis.min), axis.min, axis.max);

/** Lets people pick a point on a surface by pointer and keyboard. */
export function createArea<S extends object>(context: ManipulationContext<S>, options: AreaOptions<S>): Area<S> {
  const { store } = context;
  const x = () => axisOf(options.x?.());
  const y = () => axisOf(options.y?.());
  const value = () => options.value(store.get());
  const session = createDragSession(context.onDestroy);

  const set = (next: AreaValue, reason: AreaReason, event?: Event) => {
    const snapped = { x: snap(next.x, x()), y: snap(next.y, y()) };
    const current = value();
    if (snapped.x === current.x && snapped.y === current.y) return false;
    return options.set(snapped, detailsOf(reason, event));
  };
  const at = (surface: HTMLElement, clientX: number, clientY: number): AreaValue => {
    const box = surface.getBoundingClientRect();
    let fx = box.width ? (clientX - box.left) / box.width : 0;
    if (isRTL(surface)) fx = 1 - fx;
    const fy = box.height ? 1 - (clientY - box.top) / box.height : 0;
    const ax = x();
    const ay = y();
    return { x: ax.min + clamp(fx, 0, 1) * (ax.max - ax.min), y: ay.min + clamp(fy, 0, 1) * (ay.max - ay.min) };
  };

  const api: Area<S> = {
    setValue: (next) => set(next, 'imperative'),
    pointerdown(event, surface) {
      if (options.disabled?.() || !session.accepts(event)) return;
      event.preventDefault();
      options.feedback?.prime?.();
      const source = detailsOf('drag', event).source;
      set(at(surface, event.clientX, event.clientY), 'track-press', event);
      // The keyboard picks up where the pointer left off.
      surface.querySelector<HTMLElement>('[data-sdk-area-thumb]')?.focus({ preventScroll: true });
      let reason: AreaReason = 'track-press';
      cueOf(options.feedback, { phase: 'trigger', target: 'thumb', source });
      const unsubscribe = store.subscribe(() => {
        if (options.disabled?.()) session.cancel();
      });
      session.start(surface, event, {
        onMove: (sample) => {
          if (set(at(surface, sample.x, sample.y), 'drag', sample.event)) reason = 'drag';
        },
        onEnd: (end, { canceled }) => {
          unsubscribe();
          cueOf(options.feedback, { phase: canceled ? 'cancel' : 'rest', target: 'thumb', source });
          options.onCommit?.(value(), detailsOf(reason, end));
        },
      });
    },
    keydown(event) {
      if (event.defaultPrevented || options.disabled?.() || hasCommandKey(event) || isComposing(event)) return false;
      const ax = x();
      const ay = y();
      const current = value();
      const times = event.shiftKey ? 10 : 1;
      const rtl = event.target instanceof Element && isRTL(event.target);
      let next: AreaValue | undefined;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        const sign = (event.key === 'ArrowRight' ? 1 : -1) * (rtl ? -1 : 1);
        next = { ...current, x: current.x + sign * ax.step * times };
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        next = { ...current, y: current.y + (event.key === 'ArrowUp' ? 1 : -1) * ay.step * times };
      } else if (event.key === 'PageUp' || event.key === 'PageDown') {
        next = { ...current, y: current.y + ((event.key === 'PageUp' ? 1 : -1) * (ay.max - ay.min)) / 10 };
      } else if (event.key === 'Home') next = { ...current, x: ax.min };
      else if (event.key === 'End') next = { ...current, x: ax.max };
      if (!next) return false;
      event.preventDefault();
      if (set(next, 'step-key', event)) options.onCommit?.(value(), detailsOf('step-key', event));
      return true;
    },
    fractions(state) {
      const current = options.value(state);
      return { x: fraction(current.x, x()), y: fraction(current.y, y()) };
    },
    thumbStyle(state) {
      const { x: fx, y: fy } = api.fractions(state);
      const percent = (n: number) => `${Math.round(n * 1e4) / 100}%`;
      return { position: 'absolute', 'inset-inline-start': percent(fx), top: percent(1 - fy), '--sdk-area-x': fx, '--sdk-area-y': fy };
    },
    thumbAttrs(state) {
      const current = options.value(state);
      const ax = x();
      const ay = y();
      const disabled = options.disabled?.() ?? false;
      const percent = (n: number, axis: Axis) => Math.round(fraction(n, axis) * 100);
      return {
        role: 'slider',
        tabindex: disabled ? '-1' : '0',
        'aria-roledescription': SDK_AREA_ROLE,
        'aria-valuemin': String(ax.min),
        'aria-valuemax': String(ax.max),
        'aria-valuenow': String(current.x),
        'aria-valuetext': options.valueText?.(current) ?? sdkAreaValueText(ax.label ?? SDK_AREA_X, percent(current.x, ax), ay.label ?? SDK_AREA_Y, percent(current.y, ay)),
        'aria-disabled': disabled ? 'true' : undefined,
        'data-sdk-area-thumb': '',
        'data-sdk-value-y': String(current.y),
        'data-sdk-value-y-min': String(ay.min),
        'data-sdk-value-y-max': String(ay.max),
      };
    },
  };
  return api;
}
