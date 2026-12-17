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

// The toast store: one message on screen at a time, its countdown, and which mounted host draws it. Framework-free
// apart from React's `ReactNode` type for the message, so stores, job callbacks and hooks all call it (`toast.show`).
// UI SDK names: the shared toaster `toast` and `createToaster`. Here a toaster holds one toast, not a stack: a new
// message replaces the one on screen.
import type { ReactNode } from 'react';

/** The two looks of the one toast. `surface` is the surface snackbar; `inverse` the eval run's pill (open question N1). */
export type ToastVariant = 'surface' | 'inverse';
/** Where a surface toast sits: centered along the bottom edge, or in the lower left corner. */
export type ToastPosition = 'bottom-center' | 'bottom-left';
/** Why a toast left: its time ran out, its action ran, Escape, a newer toast, or a caller dismissed it. */
export type ToastCloseReason = 'timeout' | 'action' | 'escape' | 'replaced' | 'dismissed';
/**
 * Why the countdown waits. Each reason clears on its own, so focus leaving never restarts a toast the pointer still
 * rests on. `pointer` and `focus` come from the host; `page` while the browser tab is hidden.
 */
export type ToastPauseReason = 'pointer' | 'focus' | 'page' | (string & {});

/** The one text action: it runs, then the toast closes. */
export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  /** The DOM id of the visible toast; its action gets `<id>-action`. */
  id?: string;
  /** Defaults to `surface`. */
  variant?: ToastVariant;
  action?: ToastAction;
  /** Milliseconds on screen while nobody points at or focuses it. `Infinity` keeps it until it is dismissed. */
  duration?: number;
  /** Surface only: the two-line layout (80px) for a longer message. */
  twoLine?: boolean;
  /** Surface only. Defaults to `bottom-center`. */
  position?: ToastPosition;
  /**
   * Surface only: the toast takes the full 512px width instead of fitting its message. The extension Undo toast's look,
   * kept for pixel parity for visual consistency.
   */
  wide?: boolean;
  /** Hears why this toast left. */
  onClose?: (reason: ToastCloseReason) => void;
}

/** The toast on screen. `key` changes with every `show`, so the same text shown twice is a new toast. */
export interface ShownToast {
  key: number;
  message: ReactNode;
  id?: string;
  variant: ToastVariant;
  action?: ToastAction;
  duration: number;
  twoLine: boolean;
  position: ToastPosition;
  wide: boolean;
}

/** How long a toast stays when nobody points at it or focuses it. */
export const TOAST_DURATION_MS = 5000;

export interface Toaster {
  /** Shows `message`, replacing any toast on screen. Returns the new toast's key. */
  show: (message: ReactNode, options?: ToastOptions) => number;
  /** Closes the toast on screen, or only the one with `key`. Says whether a toast closed. */
  dismiss: (key?: number, reason?: ToastCloseReason) => boolean;
  /** Runs the action of the toast with `key`, then closes it. */
  act: (key: number) => void;
  /** The toast on screen, or null. Stable between changes, so `useSyncExternalStore` can read it. */
  current: () => ShownToast | null;
  subscribe: (listener: () => void) => () => void;
  pause: (reason: ToastPauseReason) => void;
  resume: (reason: ToastPauseReason) => void;
  /** Whether the countdown waits for any reason. */
  paused: () => boolean;
  /** A host asks to draw the toasts; the first host still mounted draws them, the rest draw nothing. */
  claim: (host: number) => void;
  release: (host: number) => void;
  /** The host that draws, or null when none is mounted. */
  host: () => number | null;
  /** A new host id. */
  nextHostId: () => number;
}

/** A toaster of its own: the app uses the shared `toast`; tests and demos may make one. */
export function createToaster(clock: { now?: () => number } = {}): Toaster {
  const now = clock.now ?? (() => Date.now());
  let current: ShownToast | null = null;
  let onClose: ToastOptions['onClose'];
  let seq = 0;
  let hostSeq = 0;
  const hosts: number[] = [];
  const listeners = new Set<() => void>();
  const reasons = new Set<string>();
  // The countdown of the toast on screen: time left, and when it last started running.
  let remaining = 0;
  let startedAt: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const emit = () => listeners.forEach((listener) => listener());

  const stop = () => {
    if (startedAt === undefined) return;
    clearTimeout(timer);
    remaining -= now() - startedAt;
    startedAt = undefined;
    timer = undefined;
  };

  const run = () => {
    if (!current || startedAt !== undefined || reasons.size || !Number.isFinite(remaining)) return;
    const key = current.key;
    startedAt = now();
    timer = setTimeout(() => {
      startedAt = undefined;
      timer = undefined;
      dismiss(key, 'timeout');
    }, Math.max(0, remaining));
  };

  const close = (reason: ToastCloseReason) => {
    stop();
    const heard = onClose;
    current = null;
    onClose = undefined;
    emit();
    heard?.(reason);
  };

  function dismiss(key?: number, reason: ToastCloseReason = 'dismissed'): boolean {
    if (!current || (key !== undefined && current.key !== key)) return false;
    close(reason);
    return true;
  }

  return {
    show(message, options = {}) {
      const replaced = onClose;
      stop();
      const duration = options.duration ?? TOAST_DURATION_MS;
      current = {
        key: ++seq,
        message,
        id: options.id,
        variant: options.variant ?? 'surface',
        action: options.action,
        duration,
        twoLine: options.twoLine ?? false,
        position: options.position ?? 'bottom-center',
        wide: options.wide ?? false,
      };
      onClose = options.onClose;
      remaining = duration;
      emit();
      replaced?.('replaced');
      run();
      return current.key;
    },
    dismiss,
    act(key) {
      if (!current || current.key !== key) return;
      const action = current.action;
      action?.onClick();
      dismiss(key, 'action');
    },
    current: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    pause(reason) {
      if (reasons.has(reason)) return;
      reasons.add(reason);
      stop();
    },
    resume(reason) {
      if (!reasons.delete(reason)) return;
      run();
    },
    paused: () => reasons.size > 0,
    claim(host) {
      if (hosts.includes(host)) return;
      hosts.push(host);
      emit();
    },
    release(host) {
      const at = hosts.indexOf(host);
      if (at < 0) return;
      hosts.splice(at, 1);
      emit();
    },
    host: () => hosts[0] ?? null,
    nextHostId: () => ++hostSeq,
  };
}

/** The app's one toaster. `toast.show(message, options)` from anywhere; `ToastHost` draws it. */
export const toast: Toaster = createToaster();
