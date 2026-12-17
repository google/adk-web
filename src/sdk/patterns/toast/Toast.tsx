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
 * The toast pattern: the one owner of the message that confirms an act just done ("Removed Invoice triage" with
 * Undo). ACC design rule: these words go in the product's toast, never an inline line that pushes the page.
 *
 * - One store (`toast`, `toastStore.ts`) and one host (`ToastHost`). Any number of hosts may mount; the first one still
 *   mounted draws, the rest draw nothing, so the page never shows two toasts.
 * - A new message replaces the one on screen. The action runs, then the toast closes.
 * - A screen reader hears each message once, through the SDK's polite live region (`announce`), with the action and
 *   its shortcut after it. The visible toast is not a live region, so nothing is read twice.
 * - F6 moves focus to the action; Tab past it or Escape goes back where focus was. The toast never takes focus by
 *   itself. Escape dismisses it while focus is inside.
 * - The countdown (5s) waits while the pointer or focus is on the toast, or the browser tab is hidden, and keeps the
 *   time it had left.
 * - Two looks (open question N1): `surface`, the surface snackbar, and `inverse`, the eval run's pill. The design decision
 *   removes one. Reduced motion keeps the fade and drops the rise.
 * - The toast stays live over modal layers (`bindPersistentLayer`). A modal that opens over a toast already on screen
 *   holds it: the toast steps aside (its exit look, out of reach) and its countdown waits until that modal closes, then
 *   it shows again for the time it had left, so it never covers the actions of a dialog the person opened after it.
 */
import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import ReactDOM from 'react-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { SnackbarSurface } from '../../../ui/feedback/Snackbar.tsx';
import { ACC_EASE_GLIDE } from '../../../ui/shared/motion.ts';
import { ACC_FLOAT_SURFACE_INVERSE } from '../../../ui/shared/elevation.ts';
import { announce, prepareAnnouncements } from '../../core/kernel/announce.ts';
import { canFocus, focusElement, tabbables } from '../../core/kernel/dom.ts';
import { isComposing } from '../../core/kernel/events.ts';
import { matchesShortcut } from '../../core/platform/shortcuts.ts';
import { nextFrame } from '../../core/motion/timing.ts';
import { bindPersistentLayer } from '../../core/popups/persistentLayer.ts';
import { onModalsChange, openModals } from '../../core/popups/modal.ts';
import { SDK_TOAST_ACTION_HINT, SDK_TOAST_REGION_LABEL } from '../../../copy/sdkToast.ts';
import { toast as sharedToaster, type ShownToast, type Toaster, type ToastVariant } from './toastStore.ts';

/** The pattern root's `data-sdk-pattern`. */
export const TOAST_PATTERN = 'toast';
/** The key that moves focus to the toast's action (UI SDK's default), and back. */
export const TOAST_SHORTCUT = 'F6';
/** How long each look takes to leave: the surface's 300ms fall, the pill's 150ms fade. */
export const TOAST_EXIT_MS: Record<ToastVariant, number> = { surface: 300, inverse: 150 };
/** The countdown's pause reason while a modal opened over the toast holds it. */
export const TOAST_MODAL_HOLD = 'modal';

type Phase = 'enter' | 'open' | 'closing';
interface Shown {
  toast: ShownToast;
  phase: Phase;
}

// Surface look: 24px above the bottom edge, 288 to 512px wide, over dialogs (z 40000);
// it rises 16px and fades in over 300ms ease-out. Under reduced motion it only fades.
const SURFACE_FRAME = 'fixed bottom-6 z-[40000] min-w-[288px] max-w-[512px] w-[calc(100%-32px)] transition-all duration-300 ease-out motion-reduce:translate-y-0';
const SURFACE_CENTER = 'left-1/2 -translate-x-1/2';
const SURFACE_LEFT = 'left-6';
/** Fits the message on wider screens; a `wide` toast keeps the full 512px. */
const SURFACE_FIT = 'sm:w-auto';
const SURFACE_SHOWN = 'opacity-100 translate-y-0';
const SURFACE_HIDDEN = 'opacity-0 translate-y-4';
/** Only a leaving toast lets the pointer through: an entering one takes it from its first frame. */
const SURFACE_LEAVING = 'pointer-events-none';
/** How long each look takes to come in (the surface's 300ms rise, the pill's 240ms glide); its box is final after. */
const TOAST_ENTER_MS: Record<ToastVariant, number> = { surface: 300, inverse: 240 };

// Inverse look: the pill centered 24px above the bottom edge (z 35000).
const INVERSE_FRAME = 'pointer-events-none fixed inset-x-0 bottom-6 z-[35000] flex justify-center px-4';
const INVERSE_PILL = `pointer-events-auto flex min-h-12 max-w-[560px] items-center gap-2 rounded-full py-1.5 pl-5 pr-1.5 text-ui-tooltip-on-surface ${ACC_FLOAT_SURFACE_INVERSE}`;
const INVERSE_MESSAGE = 'min-w-0 body-medium text-ui-tooltip-on-surface';
const INVERSE_MESSAGE_ALONE = 'min-w-0 body-medium text-ui-tooltip-on-surface pr-3.5';
const INVERSE_ACTION =
  'relative h-9 shrink-0 rounded-full px-3 body-medium-emphasized text-ui-tooltip-on-surface after:pointer-events-none after:absolute after:inset-0 after:rounded-full after:bg-current after:opacity-0 after:transition-opacity hover:after:opacity-[0.08] active:after:opacity-[0.12] focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ui-tooltip-on-surface';

const part = (name: string) => `${TOAST_PATTERN}-${name}`;
/** The toast each toaster announced last: a host that takes over the toast on screen says nothing again. */
const announcedKey = new WeakMap<Toaster, number>();
/** Where the pointer was last seen while a toast showed, per toaster: a toast drawn in place of another checks it. */
const pointerAt = new WeakMap<Toaster, { x: number; y: number }>();
const actionIdOf = (t: ShownToast) => (t.id ? `${t.id}-action` : undefined);

/** The toast on screen, or null, for a component that reacts to it. */
export function useToast(toaster: Toaster = sharedToaster): ShownToast | null {
  return useSyncExternalStore(toaster.subscribe, toaster.current, () => null);
}

export interface ToastHostProps {
  /** Defaults to the app's shared `toast`. */
  toaster?: Toaster;
}

/**
 * Draws the toasts. Mount it once near the root (`SnackbarProvider` does); a second mount draws nothing while the
 * first stays.
 */
export const ToastHost: React.FC<ToastHostProps> = ({ toaster = sharedToaster }) => {
  const [hostId] = useState(() => toaster.nextHostId());
  const drawing = useSyncExternalStore(
    toaster.subscribe,
    () => toaster.host() === hostId,
    () => false,
  );
  useEffect(() => {
    toaster.claim(hostId);
    return () => toaster.release(hostId);
  }, [toaster, hostId]);
  if (!drawing || typeof document === 'undefined') return null;
  return <ToastLayer toaster={toaster} />;
};

const ToastLayer: React.FC<{ toaster: Toaster }> = ({ toaster }) => {
  const current = useToast(toaster);
  const reduceMotion = useReducedMotion();
  const [shown, setShown] = useState<Shown | null>(() => (current ? { toast: current, phase: 'enter' } : null));
  const [seen, setSeen] = useState<ShownToast | null>(current);
  // A new toast replaces the one on screen at once; a dismissal plays the exit first.
  if (seen !== current) {
    setSeen(current);
    setShown(current ? { toast: current, phase: 'enter' } : shown ? { toast: shown.toast, phase: 'closing' } : null);
  }

  const rootRef = useRef<HTMLDivElement | null>(null);
  // Where focus was before it came into the toast, to go back to; and whether F6 brought it.
  const returnTo = useRef<HTMLElement | null>(null);
  const byShortcut = useRef(false);

  const key = shown?.toast.key;
  const phase = shown?.phase;
  const closing = phase === 'closing';
  const variant = shown?.toast.variant;
  const hasAction = !!shown?.toast.action;

  // The polite region exists before the first message, so a screen reader is already listening. The toast never speaks
  // assertively, so it adds no empty `role="alert"` region to the page.
  useEffect(() => {
    prepareAnnouncements(document, ['polite']);
  }, []);

  // Enter: one frame at the start values, so the transition runs.
  useEffect(() => {
    if (phase !== 'enter') return;
    return nextFrame(() => setShown((s) => (s && s.toast.key === key && s.phase === 'enter' ? { ...s, phase: 'open' } : s)));
  }, [phase, key]);

  // Exit: unmount once the look's exit has played.
  useEffect(() => {
    if (!closing || !variant) return;
    const timer = window.setTimeout(() => setShown((s) => (s && s.toast.key === key && s.phase === 'closing' ? null : s)), TOAST_EXIT_MS[variant]);
    return () => window.clearTimeout(timer);
  }, [closing, variant, key]);

  // Each new toast is read once: its message, then its action and the key that reaches it. Once per toaster, so a host
  // that takes over the toast on screen stays quiet; a task later, so a region the first toast made is already heard.
  useEffect(() => {
    if (key === undefined || announcedKey.get(toaster) === key) return;
    const timer = window.setTimeout(() => {
      if (toaster.current()?.key !== key || announcedKey.get(toaster) === key) return;
      const root = rootRef.current;
      const text = root?.querySelector(`[data-sdk-part="${part('message')}"]`)?.textContent?.trim() ?? '';
      const label = toaster.current()?.action?.label;
      const hint = label ? SDK_TOAST_ACTION_HINT.replace('{action}', label).replace('{shortcut}', TOAST_SHORTCUT) : '';
      // A message that already ends a sentence gets no second stop before the hint.
      const message = text && hint ? `${text}${/[.!?…。！？]$/u.test(text) ? ' ' : '. '}${hint}` : text || hint;
      if (!message) return;
      announcedKey.set(toaster, key);
      announce(message, { politeness: 'polite' });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [key, toaster]);

  // The key on screen, for the store listener below (written after commit, read outside render).
  const drawnKey = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    drawnKey.current = closing ? undefined : key;
  }, [key, closing]);

  // When the drawn toast is replaced or dismissed, focus inside it goes back where it came from. The store calls this
  // before React redraws, so the element and the focus in it are still there.
  useEffect(
    () =>
      toaster.subscribe(() => {
        const drawn = drawnKey.current;
        if (drawn === undefined || toaster.current()?.key === drawn) return;
        drawnKey.current = undefined;
        const root = rootRef.current;
        const doc = root?.ownerDocument;
        if (root && doc && root.contains(doc.activeElement)) {
          const target = returnTo.current;
          if (canFocus(target) && !root.contains(target)) focusElement(target);
          else (doc.activeElement as HTMLElement | null)?.blur();
        }
        returnTo.current = null;
        byShortcut.current = false;
      }),
    [toaster],
  );

  // While it shows it stays live over modals.
  useLayoutEffect(() => {
    if (key === undefined || closing) return;
    const root = rootRef.current;
    const release = root ? bindPersistentLayer(root) : undefined;
    return () => release?.();
  }, [key, closing, toaster]);

  // A modal that opens over the toast holds it (an add's toast stood over the footer of the Edit
  // dialog the person opened next, and a press on Save hit the toast's Undo): the toast steps aside with its exit look,
  // out of reach and hidden from assistive technology, and its countdown waits while any modal that opened after it is
  // open; then it shows again for the time it had left. A toast shown while a modal is open (the modal's own act) stays
  // live over that modal.
  const [heldKey, setHeldKey] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    if (key === undefined || closing) return;
    const under = new Set(openModals());
    const sync = () => {
      const over = openModals().some((el) => !under.has(el));
      if (over) toaster.pause(TOAST_MODAL_HOLD);
      else toaster.resume(TOAST_MODAL_HOLD);
      setHeldKey(over ? key : undefined);
    };
    sync();
    const off = onModalsChange(sync);
    return () => {
      off();
      toaster.resume(TOAST_MODAL_HOLD);
    };
  }, [key, closing, toaster]);
  const held = key !== undefined && heldKey === key && !closing;

  // The pointer and focus pauses end when no toast shows any more. A toast that replaces one keeps them: the new toast
  // draws under a resting pointer, which sends no new enter; a pointer leave ends it.
  const showing = key !== undefined && !closing;
  useLayoutEffect(() => {
    if (!showing) return;
    return () => {
      toaster.resume('pointer');
      toaster.resume('focus');
    };
  }, [showing, toaster]);

  // The pointer pause holds exactly while the pointer is over the toast that shows. A toast
  // drawn in place of a hovered one keeps the pause (above), but the pointer may not be over the new one (another
  // place, a narrower box) and no leave would ever come. So a pointer move that is not over it ends the pause,
  // and once its entrance has settled, a pointer last seen outside its box ends it too, with no move needed. A move over
  // it keeps the pause; its leave ends it.
  useEffect(() => {
    if (key === undefined || closing || !variant) return;
    const doc = document;
    const onMove = (event: PointerEvent) => {
      pointerAt.set(toaster, { x: event.clientX, y: event.clientY });
      const root = rootRef.current;
      if (!root || !(event.target instanceof Node) || !root.contains(event.target)) toaster.resume('pointer');
    };
    doc.addEventListener('pointermove', onMove, true);
    const settled =
      phase === 'open'
        ? window.setTimeout(() => {
            const root = rootRef.current;
            const box = (variant === 'inverse' ? root?.querySelector(`[data-sdk-part="${part('surface')}"]`) : root)?.getBoundingClientRect();
            const at = pointerAt.get(toaster);
            // No layout (a test DOM) cannot tell: a pointer move decides then.
            if (!at || !box || box.width === 0 || box.height === 0) return;
            if (at.x < box.left || at.x > box.right || at.y < box.top || at.y > box.bottom) toaster.resume('pointer');
          }, TOAST_ENTER_MS[variant])
        : undefined;
    return () => {
      doc.removeEventListener('pointermove', onMove, true);
      window.clearTimeout(settled);
    };
  }, [key, closing, phase, variant, toaster]);

  // The browser tab hidden: the countdown waits.
  useEffect(() => {
    if (key === undefined || closing) return;
    const doc = document;
    const sync = () => (doc.visibilityState === 'hidden' ? toaster.pause('page') : toaster.resume('page'));
    sync();
    doc.addEventListener('visibilitychange', sync);
    return () => {
      doc.removeEventListener('visibilitychange', sync);
      toaster.resume('page');
    };
  }, [key, closing, toaster]);

  // F6 moves focus to the action, and back again (not while a modal holds the toast).
  useEffect(() => {
    if (key === undefined || closing || !hasAction || held) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !matchesShortcut(event, TOAST_SHORTCUT)) return;
      const root = rootRef.current;
      if (!root) return;
      const doc = root.ownerDocument;
      const active = doc.activeElement as HTMLElement | null;
      if (root.contains(active)) {
        event.preventDefault();
        if (canFocus(returnTo.current)) focusElement(returnTo.current);
        return;
      }
      const stop = tabbables(root)[0];
      if (!stop) return;
      event.preventDefault();
      returnTo.current = active && active !== doc.body ? active : null;
      byShortcut.current = true;
      focusElement(stop);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [key, closing, hasAction, held]);

  if (!shown) return null;
  const t = shown.toast;
  const visible = shown.phase === 'open';
  // A leaving toast is a picture of one: hidden from readers, out of the Tab order, and without its ids, which name the
  // live toast (a caller's `getElementById` finds nothing once it is dismissed).
  const leaving = shown.phase === 'closing';
  const surfaceId = leaving ? undefined : t.id;
  const actionId = leaving ? undefined : actionIdOf(t);

  const handlers = {
    onPointerEnter: (event: React.PointerEvent<HTMLElement>) => {
      pointerAt.set(toaster, { x: event.clientX, y: event.clientY });
      toaster.pause('pointer');
    },
    onPointerLeave: () => toaster.resume('pointer'),
    onFocus: (event: React.FocusEvent<HTMLElement>) => {
      toaster.pause('focus');
      const from = event.relatedTarget as HTMLElement | null;
      const root = rootRef.current;
      if (from && root && !root.contains(from)) returnTo.current = from;
    },
    onBlur: (event: React.FocusEvent<HTMLElement>) => {
      const to = event.relatedTarget as Node | null;
      if (to && rootRef.current?.contains(to)) return;
      toaster.resume('focus');
      byShortcut.current = false;
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
      if (isComposing(event) || shown.phase === 'closing') return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        toaster.dismiss(t.key, 'escape');
        return;
      }
      if (event.key === 'Tab' && byShortcut.current && rootRef.current) {
        const stops = tabbables(rootRef.current);
        const edge = event.shiftKey ? stops[0] : stops.at(-1);
        if (event.target === edge && canFocus(returnTo.current)) {
          event.preventDefault();
          focusElement(returnTo.current);
        }
      }
    },
  };

  const rootAttrs = {
    ref: rootRef,
    role: 'region' as const,
    'aria-label': SDK_TOAST_REGION_LABEL,
    'aria-keyshortcuts': t.action ? TOAST_SHORTCUT : undefined,
    'data-sdk-pattern': TOAST_PATTERN,
    'data-sdk-variant': t.variant,
    'data-sdk-state': shown.phase,
    // Escape with focus in the toast closes the toast only, never a modal under it.
    'data-sdk-own-escape': '',
    // Held by a modal opened over it: out of reach until that modal closes (it keeps its ids: it is still the toast).
    'data-sdk-held': held ? '' : undefined,
    'aria-hidden': leaving || held ? true : undefined,
    inert: leaving || held ? true : undefined,
  };

  if (t.variant === 'inverse') {
    return ReactDOM.createPortal(
      <div {...rootAttrs} key={t.key} className={INVERSE_FRAME}>
        <motion.div
          {...handlers}
          id={surfaceId}
          data-sdk-part={part('surface')}
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
          animate={
            shown.phase === 'closing' || held
              ? { opacity: 0, transition: { duration: TOAST_EXIT_MS.inverse / 1000 } }
              : { opacity: 1, y: 0, transition: { duration: 0.24, ease: ACC_EASE_GLIDE } }
          }
          className={INVERSE_PILL}
        >
          <span data-sdk-part={part('message')} className={t.action ? INVERSE_MESSAGE : INVERSE_MESSAGE_ALONE}>
            {t.message}
          </span>
          {t.action && (
            <button id={actionId} data-sdk-part={part('action')} type="button" onClick={() => toaster.act(t.key)} className={INVERSE_ACTION}>
              {t.action.label}
            </button>
          )}
        </motion.div>
      </div>,
      document.body,
    );
  }

  const frame = [
    SURFACE_FRAME,
    t.position === 'bottom-left' ? SURFACE_LEFT : SURFACE_CENTER,
    t.wide ? '' : SURFACE_FIT,
    visible && !held ? SURFACE_SHOWN : SURFACE_HIDDEN,
    leaving || held ? SURFACE_LEAVING : '',
  ]
    .filter(Boolean)
    .join(' ');
  return ReactDOM.createPortal(
    <div {...rootAttrs} {...handlers} key={t.key} className={frame}>
      <SnackbarSurface
        message={t.message}
        actionLabel={t.action?.label}
        onActionClick={t.action ? () => toaster.act(t.key) : undefined}
        twoLine={t.twoLine}
        slotAttrs={{
          root: { id: surfaceId, 'data-sdk-part': part('surface') },
          message: { 'data-sdk-part': part('message') },
          action: { id: actionId, 'data-sdk-part': part('action') },
        }}
      />
    </div>,
    document.body,
  );
};
