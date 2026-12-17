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

// Full-screen mode for the app canvas. The canvas' DOM lives in a host node that
// this frame owns and portals into. Docked, the host sits in the layout slot.
// Expanding lifts the host onto <body> as a fixed layer at the slot's exact rect,
// then springs its box out to the window; collapsing springs it back to wherever
// the slot is now and re-docks it. Meanwhile the rest of the page (the app root
// the slot lives in) recedes slightly on the same spring, and comes forward again
// on collapse, so the canvas reads as rising above it. The same React tree stays mounted throughout
// (tabs, viewport, scroll and comment state survive), and because the frame only
// measures its slot, it works for any right-panel layout (card or flush).
// Closed while full screen (its AnimatePresence removes it: the Playground's ✕), the canvas fades out where it
// stands while the page comes forward and the scrim lifts, then leaves; it never springs back to a dock it is
// leaving. Under reduced motion it goes in one frame.
import React, { useLayoutEffect, useRef, useState } from 'react';
import { useAccShortcuts } from '../../../contexts/accShortcuts.ts';
import { createPortal } from 'react-dom';
import { animate, usePresence, useReducedMotion, type Transition } from 'framer-motion';
import { cn } from '../../../lib/utils.ts';
import { withFocusRestore } from '../../../sdk/core/kernel/inputSource.ts';
import { ACC_EASE_GLIDE } from '../motion.ts';

interface CanvasFullscreenFrameProps {
  expanded: boolean;
  /** Escape while expanded (unless a dialog or menu is open on top). */
  onExit: () => void;
  /** Classes for the docked slot (the canvas' place in the workspace layout). */
  className?: string;
  children: React.ReactNode;
}

/**
 * Z tiers: above the app chrome (nav rail = 20000), below the modal line
 * (Share/Deploy dialogs = 30000) and menus (40000), so those still stack on top.
 */
const SCRIM_Z = 20001;
const HOST_Z = 20002;

/**
 * No bounce: an overshoot would push the header controls past the window edge.
 * 320ms out, 280ms back.
 */
const EXPAND: Transition = { type: 'spring', visualDuration: 0.32, bounce: 0 };
const COLLAPSE: Transition = { type: 'spring', visualDuration: 0.28, bounce: 0 };
/** The scrim fades in 200ms and out 180ms, both on the glide: an exit starts fast, never on an ease-in. */
const SCRIM_IN: Transition = { duration: 0.2, ease: ACC_EASE_GLIDE };
const SCRIM_OUT: Transition = { duration: 0.18, ease: ACC_EASE_GLIDE };
const SCRIM_OPACITY = 0.32;
/** The rest of the page recedes by this much while the canvas takes over (depth, not zoom). */
const RECEDE_SCALE = 0.97;
/** Closed while full screen: the canvas, the scrim and the page's recede all settle in 150ms on the glide. */
const CLOSE: Transition = { duration: 0.15, ease: ACC_EASE_GLIDE };

/**
 * The app root the slot lives in: its topmost ancestor below <body>. The expanded
 * host sits on <body> beside it, so scaling it moves everything but the canvas.
 */
const pageRootOf = (el: HTMLElement): HTMLElement | null => {
  let node: HTMLElement | null = el;
  while (node && node.parentElement !== document.body) node = node.parentElement;
  return node;
};

const clearRecede = (root: HTMLElement) => {
  root.style.transform = '';
  root.style.transformOrigin = '';
  root.style.willChange = '';
};

/** The slot's box with the page at full size, even while it is receding. */
const restingBoxOf = (slot: HTMLElement, root: HTMLElement | null): Box => {
  if (!root || !root.style.transform) return boxOf(slot);
  const transform = root.style.transform;
  root.style.transform = '';
  const box = boxOf(slot);
  root.style.transform = transform;
  return box;
};

type Box = { top: number; left: number; width: number; height: number };

const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { top: r.top, left: r.left, width: r.width, height: r.height };
};

type Playback = ReturnType<typeof animate>;

const DOCKED_STYLE = 'position:relative;width:100%;height:100%;';
const FILL_STYLE = `position:fixed;z-index:${HOST_Z};inset:0;`;

const fixedStyle = (b: Box) =>
  `position:fixed;z-index:${HOST_Z};top:${b.top}px;left:${b.left}px;width:${b.width}px;height:${b.height}px;`;

/** Imperative style writes on nodes the frame owns (kept out of the component body). */
const setCss = (el: HTMLElement, css: string) => {
  el.style.cssText = css;
};

/**
 * While it leaves, the host takes no pointer (and with `hide`, shows nothing at once: reduced motion); put back, it
 * drops what the leave wrote.
 */
const setLeaving = (el: HTMLElement, leaving: boolean, hide = false) => {
  el.style.pointerEvents = leaving ? 'none' : '';
  if (!leaving) el.style.opacity = '';
  else if (hide) el.style.opacity = '0';
};

/**
 * Move the host to a new parent without losing what the user sees: detaching a
 * node resets its descendants' scroll offsets and drops focus, so both are put back.
 */
const reparent = (host: HTMLElement, parent: HTMLElement, css: string) => {
  // Read scroll offsets before any style change: restyling first can resize a
  // scroller mid-move and clamp its offset to 0.
  const scrolled: Array<[Element, number, number]> = [];
  host.querySelectorAll('*').forEach((el) => {
    if (el.scrollTop || el.scrollLeft) scrolled.push([el, el.scrollTop, el.scrollLeft]);
  });
  const active = document.activeElement;
  const refocus = active instanceof HTMLElement && host.contains(active) ? active : null;
  if (host.parentElement !== parent) parent.appendChild(host);
  setCss(host, css);
  for (const [el, top, left] of scrolled) {
    el.scrollTop = top;
    el.scrollLeft = left;
  }
  withFocusRestore(() => refocus?.focus({ preventScroll: true }));
};

/** Something modal is layered over the canvas and should get the Escape instead. */
const OVERLAY_OPEN = '[role="dialog"], [role="menu"], [role="listbox"]';

export const CanvasFullscreenFrame: React.FC<CanvasFullscreenFrameProps> = ({ expanded, onExit, className, children }) => {
  const reduceMotion = !!useReducedMotion();
  // Outside an AnimatePresence (tests, a host that never removes it) this is always present.
  const [isPresent, safeToRemove] = usePresence();
  const slotRef = useRef<HTMLDivElement>(null);
  const [host] = useState<HTMLDivElement | null>(() => {
    if (typeof document === 'undefined') return null;
    const el = document.createElement('div');
    el.dataset.canvasFullscreenHost = '';
    setCss(el, DOCKED_STYLE);
    return el;
  });
  const scrimRef = useRef<HTMLDivElement | null>(null);
  const boxAnim = useRef<Playback | null>(null);
  const scrimAnim = useRef<Playback | null>(null);
  const recedeAnim = useRef<Playback | null>(null);
  const pageRootRef = useRef<HTMLElement | null>(null);
  const seq = useRef(0);
  const settledExpanded = useRef(false);
  /** The leave fades (host, scrim, recede) while the frame is being removed full screen. */
  const leaveAnims = useRef<Playback[]>([]);
  const leaving = useRef(false);

  // Dock the host on mount; take it (and any scrim) out of the document on unmount.
  useLayoutEffect(() => {
    const slot = slotRef.current;
    if (!host || !slot) return;
    slot.appendChild(host);
    return () => {
      boxAnim.current?.stop();
      scrimAnim.current?.stop();
      recedeAnim.current?.stop();
      leaveAnims.current.forEach((a) => a.stop());
      const root = pageRootRef.current;
      if (root) {
        clearRecede(root);
        // A stopped animation can still commit its last frame on the next render step: clear again after it.
        requestAnimationFrame(() => clearRecede(root));
      }
      // Docked, the host leaves with the slot. Detaching it here would run before the
      // canvas unmounts, so a shared-layout morph out of it (collapse into the
      // settings card) would measure a detached, zero-size box.
      if (host.parentElement !== slot) host.remove();
      scrimRef.current?.remove();
      scrimRef.current = null;
    };
  }, [host]);

  useLayoutEffect(() => {
    const slot = slotRef.current;
    // While it leaves, the leave fades own the host: a toggle (Escape) then would spring it back to the dock.
    if (!host || !slot || !isPresent || settledExpanded.current === expanded) return;
    settledExpanded.current = expanded;
    const run = ++seq.current;
    boxAnim.current?.stop();
    scrimAnim.current?.stop();
    recedeAnim.current?.stop();
    const root = pageRootOf(slot);
    pageRootRef.current = root;

    const scrim =
      scrimRef.current ??
      (() => {
        const el = document.createElement('div');
        el.setAttribute('aria-hidden', 'true');
        el.className = 'fixed inset-0 bg-ui-black pointer-events-none';
        setCss(el, `z-index:${SCRIM_Z};opacity:0;`);
        document.body.appendChild(el);
        scrimRef.current = el;
        return el;
      })();

    if (expanded) {
      // Start from wherever the canvas is on screen right now: the slot when docked,
      // or its current in-flight box if a collapse is being reversed.
      const from = host.parentElement === document.body ? boxOf(host) : boxOf(slot);
      reparent(host, document.body, fixedStyle(from));
      const to: Box = { top: 0, left: 0, width: window.innerWidth, height: window.innerHeight };
      if (reduceMotion) {
        setCss(host, FILL_STYLE);
        setCss(scrim, `z-index:${SCRIM_Z};opacity:0;`);
        return;
      }
      scrimAnim.current = animate(scrim, { opacity: SCRIM_OPACITY }, SCRIM_IN);
      if (root) {
        // Viewport center, so the page recedes evenly toward the middle of the screen.
        if (!root.style.transform) {
          const r = root.getBoundingClientRect();
          root.style.transformOrigin = `${window.innerWidth / 2 - r.left}px ${window.innerHeight / 2 - r.top}px`;
        }
        root.style.willChange = 'transform';
        recedeAnim.current = animate(root, { scale: RECEDE_SCALE }, EXPAND);
      }
      boxAnim.current = animate(host, to, EXPAND);
      boxAnim.current.then(() => {
        if (seq.current !== run) return;
        // Settle on inset:0 so a window resize keeps it filling the screen.
        setCss(host, FILL_STYLE);
      });
      return;
    }

    // Collapse: from the current box back to the slot, which may have moved or
    // resized (e.g. the chat was resized, or the right-panel layout changed).
    const current = boxOf(host);
    setCss(host, fixedStyle(current));
    const dock = () => {
      if (root) clearRecede(root);
      reparent(host, slot, DOCKED_STYLE);
      setCss(scrim, `z-index:${SCRIM_Z};opacity:0;`);
    };
    if (reduceMotion) {
      dock();
      return;
    }
    // The page grows back to full size on the same spring, so aim for where the
    // slot will rest once it gets there, not where the receded slot is now.
    const target = restingBoxOf(slot, root);
    scrimAnim.current = animate(scrim, { opacity: 0 }, SCRIM_OUT);
    if (root) recedeAnim.current = animate(root, { scale: 1 }, COLLAPSE);
    boxAnim.current = animate(host, target, COLLAPSE);
    boxAnim.current.then(() => {
      if (seq.current === run) dock();
    });
  }, [expanded, host, reduceMotion, isPresent]);

  // Removed while full screen (or mid-spring): fade the canvas out where it stands, bring the page forward and lift
  // the scrim, then let AnimatePresence remove it; under reduced motion it goes in one frame. Docked, the parent's own
  // exit fades the slot, so it goes at once.
  useLayoutEffect(() => {
    if (isPresent) {
      if (!leaving.current) return;
      // Put back while it was leaving (the canvas reopened within the fade): restore what the fades took.
      leaving.current = false;
      leaveAnims.current.forEach((a) => a.stop());
      leaveAnims.current = [];
      if (!host || host.parentElement !== document.body) return;
      setLeaving(host, false);
      // Reduced motion expands with no scrim or recede, so there is nothing to bring back.
      if (reduceMotion) return;
      if (scrimRef.current) scrimAnim.current = animate(scrimRef.current, { opacity: SCRIM_OPACITY }, SCRIM_IN);
      const root = pageRootRef.current;
      if (root) recedeAnim.current = animate(root, { scale: RECEDE_SCALE }, EXPAND);
      return;
    }
    if (leaving.current) return;
    leaving.current = true;
    if (!host || host.parentElement !== document.body) {
      safeToRemove?.();
      return;
    }
    boxAnim.current?.stop();
    scrimAnim.current?.stop();
    recedeAnim.current?.stop();
    const root = pageRootRef.current;
    if (reduceMotion) {
      // Reduced motion: the canvas goes in one frame, as the frame's other swaps do. The parent's exit keeps the tree
      // mounted a little longer, so hide the host now rather than hold it over the page.
      setLeaving(host, true, true);
      if (root) clearRecede(root);
      if (scrimRef.current) setCss(scrimRef.current, `z-index:${SCRIM_Z};opacity:0;`);
      safeToRemove?.();
      return;
    }
    // Clicks go to the page coming forward, not to the canvas fading over it.
    setLeaving(host, true);
    const fades = [animate(host, { opacity: 0 }, CLOSE)];
    if (scrimRef.current) fades.push(animate(scrimRef.current, { opacity: 0 }, CLOSE));
    if (root) fades.push(animate(root, { scale: 1 }, CLOSE));
    leaveAnims.current = fades;
    void Promise.all(fades).then(() => {
      if (!leaving.current) return;
      if (root) clearRecede(root);
      safeToRemove?.();
    });
  }, [isPresent, safeToRemove, host, reduceMotion]);

  // Escape leaves full screen, unless a dialog, menu or listbox owns the key (the product's shortcut rule,
  // `contexts/accShortcuts.ts`: not from a text field, not while an input method composes).
  useAccShortcuts([{ keys: ['escape'], skipWhilePresent: OVERLAY_OPEN, preventDefault: false, run: () => onExit() }], {
    enabled: expanded && isPresent,
  });

  return (
    <>
      <div ref={slotRef} data-canvas-slot className={cn('relative min-h-0 min-w-0', className)} />
      {host && createPortal(children, host)}
    </>
  );
};
