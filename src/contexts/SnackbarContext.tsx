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

import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { ToastHost, useToast } from '../sdk/patterns/toast/Toast.tsx';
import { toast } from '../sdk/patterns/toast/toastStore.ts';
import { ConfettiBurst } from '../ui/feedback/ConfettiBurst.tsx';

/**
 * Options for a programmatically-fired snackbar: the surface look of the toast pattern
 * (`src/sdk/patterns/toast/`), which owns the timer, the announcement and the keys.
 */
export interface ShowSnackbarOptions {
  /** Optional text action — renders a Small tonal button. It runs, then the toast closes. */
  actionLabel?: string;
  onActionClick?: () => void;
  /** Auto-dismiss after this many ms. Defaults to the toast's 5000ms; `Infinity` keeps it until dismissed. */
  duration?: number;
  /** Two-line layout for longer messages. */
  twoLine?: boolean;
  position?: 'bottom-center' | 'bottom-left';
  /**
   * Celebrate this toast with a one-shot confetti burst around it — a small
   * moment of delight for genuinely positive milestones (e.g. "Project
   * created"). Use sparingly; it's not for routine confirmations.
   */
  celebrate?: boolean;
}

interface SnackbarContextValue {
  /**
   * Fire a floating snackbar with `message`. Calling again while one is visible
   * replaces it (the new message takes over the same toast). Returns nothing —
   * the toast auto-dismisses.
   */
  showSnackbar: (message: React.ReactNode, options?: ShowSnackbarOptions) => void;
}

const SnackbarContext = createContext<SnackbarContextValue | undefined>(undefined);

/**
 * App-wide snackbar: an adapter of the toast pattern. Mount once near the top of the tree (main.tsx) so any component
 * can fire a toast via `useSnackbar().showSnackbar`. It mounts the one `ToastHost`, which draws every toast in the
 * app: this one's and those shown with `toast.show` (the extension Undo toast, the eval run result). Code outside
 * React calls `toast.show` itself.
 *
 * Single-toast model: the latest call wins (replaces any visible toast).
 */
export const SnackbarProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // The key of the toast to celebrate; the burst shows while that toast is the one on screen.
  const [celebrated, setCelebrated] = useState<number | null>(null);
  const current = useToast();

  const showSnackbar = useCallback((message: React.ReactNode, options: ShowSnackbarOptions = {}) => {
    const { actionLabel, onActionClick } = options;
    const key = toast.show(message, {
      variant: 'surface',
      action: actionLabel && onActionClick ? { label: actionLabel, onClick: onActionClick } : undefined,
      duration: options.duration,
      twoLine: options.twoLine,
      position: options.position,
    });
    setCelebrated(options.celebrate ? key : null);
  }, []);

  const value = useMemo(() => ({ showSnackbar }), [showSnackbar]);

  return (
    <SnackbarContext.Provider value={value}>
      {children}
      <ToastHost />
      {/* One-shot confetti around the toast for celebratory milestones. Keyed on the toast, so each celebration is a
          fresh burst; it unmounts with the toast or when another toast replaces it. */}
      {current && current.key === celebrated && <ConfettiBurst key={`confetti-${current.key}`} />}
    </SnackbarContext.Provider>
  );
};

/**
 * Like `useSnackbar`, but returns null outside a `SnackbarProvider` instead of
 * throwing — for components that also render in isolation (sticker sheets, tests).
 */
export const useOptionalSnackbar = (): SnackbarContextValue | null => useContext(SnackbarContext) ?? null;

/**
 * Access the app-wide snackbar. Must be called within a {@link SnackbarProvider}.
 */
export const useSnackbar = (): SnackbarContextValue => {
  const ctx = useContext(SnackbarContext);
  if (!ctx) {
    throw new Error('useSnackbar must be used within a SnackbarProvider');
  }
  return ctx;
};
