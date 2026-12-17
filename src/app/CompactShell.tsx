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

import React, { useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { cn } from '../lib/utils.ts';
import { ACC_SHELL_SURFACE_CLASS } from '../ui/shared/shellGeometry.ts';
import { ACC_COMPACT_NAV_ARIA } from '../copy.ts';
import type { Feedback } from '../sdk/core/kernel/feedback.ts';
import { dialogPreset } from '../sdk/core/popups/presets.ts';
import { usePopup } from '../sdk/react/usePopup.ts';

export interface CompactSheet {
  open: boolean;
  show: () => void;
  close: () => void;
}

const LEGACY_MENU_ID = 'acc-compact-nav-open';
export const ACC_NAV_TOGGLE_ID = 'acc-nav-toggle';
export const ACC_COMPACT_SHEET_ID = 'acc-compact-nav';

/** The phone drawer has no exit motion: it leaves in the frame it closes, with no `closing` phase to wait out. */
const NO_EXIT: Feedback = { reducedMotion: () => true };

/** The phone agent-nav sheet's state: any navigation closes it. `CompactNavSheet` owns the modal behavior. */
export function useCompactSheet(): CompactSheet {
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [seenKey, setSeenKey] = useState(location.key);
  if (seenKey !== location.key) {
    setSeenKey(location.key);
    if (open) setOpen(false);
  }
  return { open, show: () => setOpen(true), close: () => setOpen(false) };
}

/**
 * The agent-level nav drawer on `<640px` phones, a modal on the SDK popup (`dialogPreset`): opening moves focus into
 * it, Tab stays inside, the page behind is inert and does not scroll, and Escape (through the one layer stack, so an
 * overlay on top such as the settings menu or the command bar takes it first), a press on the scrim, or picking a nav
 * row closes it. Focus goes back to what opened it, else to `#acc-nav-toggle`. Its look is unchanged.
 */
export const CompactNavSheet: React.FC<{ sheet: CompactSheet; children: React.ReactNode }> = ({ sheet, children }) => {
  const popup = usePopup(dialogPreset, {
    open: sheet.open,
    onOpenChange: (next) => {
      if (!next) sheet.close();
    },
    initialFocus: 'content',
    finalFocus: () => document.getElementById(ACC_NAV_TOGGLE_ID) ?? document.getElementById(LEGACY_MENU_ID),
    feedback: NO_EXIT,
  });
  // Focus moves in during the commit that opens the drawer, as it did before the move (the SDK's own initial focus
  // waits a microtask and then finds focus inside).
  const opening = popup.phase === 'open' && sheet.open;
  useLayoutEffect(() => {
    const panel = document.getElementById(ACC_COMPACT_SHEET_ID);
    if (opening && panel && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
  }, [opening]);
  // Nothing had focus when it opened (a click that does not focus its button, as in Safari): the SDK has no opener to
  // return to, so focus goes to the nav toggle, as before the move. (`restore` could use its
  // fallback when nothing was captured.)
  const shown = useRef(false);
  useLayoutEffect(() => {
    if (popup.mounted) {
      shown.current = true;
      return;
    }
    if (!shown.current) return;
    shown.current = false;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    (document.getElementById(ACC_NAV_TOGGLE_ID) ?? document.getElementById(LEGACY_MENU_ID))?.focus({ preventScroll: true });
  }, [popup.mounted]);
  if (!popup.mounted) return null;
  return (
    <div className="fixed inset-0 z-[20000] flex">
      {/* A press on the scrim is a press outside the drawer: the SDK layer closes it at the press. The click stands in
          for a press that came with no pointer. */}
      <div aria-hidden className="absolute inset-0 bg-ui-black/20 dark:bg-ui-black/[0.32]" data-acc-compact-scrim="" onClick={sheet.close} />
      <div
        {...popup.props('content', undefined, {
          id: ACC_COMPACT_SHEET_ID,
          'aria-label': ACC_COMPACT_NAV_ARIA,
          onClickCapture: (e: React.MouseEvent<HTMLElement>) => {
            const row = (e.target as Element).closest('[data-nav-row]');
            if (row && !row.hasAttribute('data-nav-expands')) window.setTimeout(sheet.close);
          },
          className: cn('acc-touch relative flex h-full max-w-[85vw] outline-none', ACC_SHELL_SURFACE_CLASS),
        })}
      >
        {children}
      </div>
    </div>
  );
};
