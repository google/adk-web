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
 * Home's hero ADK mark.
 *
 * Entrance: when `draws` is set at mount, the outer layer plays the
 * mark's story once (`accBrandMarkStory.ts`) as a Web Animations API `clip-path` animation with `fill: 'none'`, so the
 * layer itself never moves, scales, fades or blurs, and nothing stays on it when the drawing ends.
 *
 * Hover and click (the face follows the hover and the hands respond to a click, delightful without overdoing it):
 * `AccBrandMascot` renders `adk.svg`'s seven vector parts inline. On mouse/pen hover, the eyes lead toward the pointer
 * and the stadium face follows in 2.5D parallax; on click/press, the head squishes and nuzzles with happy `^ ^` eyes
 * while the `[`, `<` and `>` hands flutter twice below. Still at rest (`0` animations) and silent under reduced motion.
 */
import React, { useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { sourceOf } from '../../sdk/core/kernel/inputSource.ts';
import { useReducedMotion } from 'framer-motion';
import { BrandMascot } from './BrandMascot.tsx';
import {
  MASCOT_BOX,
  MASCOT_HEAD_PIVOT,
  createMascotState,
  formatPartTransform,
  hoverEnterMascot,
  hoverLeaveMascot,
  hoverMoveMascot,
  petMascot,
  poseOfMascot,
  pressMascot,
  stepMascotPhysics,
  type MascotPose,
} from './brandMascotMotion.ts';
import { ACC_BRAND_MARK_CLOCK_MS, brandMarkDrawKeyframes } from './brandMarkStory.ts';

export interface BrandMarkHandle {
  onPointerEnter: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerMove: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerLeave: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerUp: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerCancel: (e: React.PointerEvent<HTMLElement>) => void;
  onClick: (e: React.MouseEvent<HTMLElement>) => void;
  resetHover: () => void;
}

export interface BrandMarkDrawnProps {
  /** The mark's size in px (the SVG's own width and height; a class may size it instead). */
  size: number;
  /** The mark's classes (`AccBrandMascot`'s). */
  className?: string;
  /** Draw the mark as it mounts. Read once, at mount: a later change neither starts nor stops a story. */
  draws: boolean;
  /** Optional handle when an enclosing control (`#acc-bar-lockup`) owns the hit box and forwards pointer/click events. */
  controlRef?: React.Ref<BrandMarkHandle>;
  /** When true, pointer/click events come through `controlRef` instead of the inner span (`pointer-events-none`). */
  delegated?: boolean;
}

const toMarkPoint = (el: HTMLElement, clientX: number, clientY: number): { x: number; y: number } => {
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return { x: MASCOT_HEAD_PIVOT.x, y: MASCOT_HEAD_PIVOT.y };
  return {
    x: ((clientX - rect.left) / rect.width) * MASCOT_BOX,
    y: ((clientY - rect.top) / rect.height) * MASCOT_BOX,
  };
};

export const BrandMarkDrawn: React.FC<BrandMarkDrawnProps & React.HTMLAttributes<HTMLSpanElement>> = ({
  size,
  className,
  draws,
  controlRef,
  delegated = false,
  onPointerEnter,
  onPointerMove,
  onPointerLeave,
  onPointerDown,
  onPointerUp,
  onPointerCancel,
  onClick,
  ...layerProps
}) => {
  const reduceMotionHook = useReducedMotion();
  const prefersReduced = () =>
    Boolean(reduceMotionHook) || Boolean(typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  const layer = useRef<HTMLSpanElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const headRef = useRef<SVGGElement>(null);
  const eyesRef = useRef<SVGGElement>(null);
  const blinkRef = useRef<SVGGElement>(null);
  const dotsRef = useRef<SVGGElement>(null);
  const happyRef = useRef<SVGGElement>(null);
  const bracketRef = useRef<SVGGElement>(null);
  const handLeftRef = useRef<SVGGElement>(null);
  const handRightRef = useRef<SVGGElement>(null);

  const drawsAtMount = useRef(draws);
  const storyRef = useRef<Animation | null>(null);
  const drawingRef = useRef(false);
  const pendingHoverRef = useRef<{ x: number; y: number } | null>(null);

  const physicsRef = useRef(createMascotState());
  const rafRef = useRef<number | null>(null);
  const lastFrameMsRef = useRef<number | null>(null);
  const petFiredOnUpRef = useRef(false);

  const applyPose = (pose: MascotPose) => {
    if (headRef.current) headRef.current.style.transform = formatPartTransform(pose.head);
    if (eyesRef.current) eyesRef.current.style.transform = formatPartTransform(pose.eyes);
    if (blinkRef.current) {
      const sy = Math.round(pose.blinkScaleY * 1000) / 1000;
      blinkRef.current.style.transform = sy === 1 ? '' : `scale(1, ${sy})`;
    }
    if (dotsRef.current) dotsRef.current.style.opacity = pose.happyEyes ? '0' : '';
    if (happyRef.current) happyRef.current.style.opacity = pose.happyEyes ? '1' : '0';
    if (bracketRef.current) bracketRef.current.style.transform = formatPartTransform(pose.hands.bracket);
    if (handLeftRef.current) handLeftRef.current.style.transform = formatPartTransform(pose.hands.left);
    if (handRightRef.current) handRightRef.current.style.transform = formatPartTransform(pose.hands.right);
    if (svgRef.current) {
      const stateAttr = pose.happyEyes ? 'pet' : physicsRef.current.hovered ? 'hover' : '';
      if (stateAttr) svgRef.current.setAttribute('data-mascot-state', stateAttr);
      else svgRef.current.removeAttribute('data-mascot-state');
    }
  };

  const ensureLoop = () => {
    if (rafRef.current !== null || prefersReduced()) return;
    lastFrameMsRef.current = null;
    const tick = (now: number) => {
      if (prefersReduced()) {
        rafRef.current = null;
        lastFrameMsRef.current = null;
        const reset = createMascotState();
        physicsRef.current = reset;
        applyPose(poseOfMascot(reset));
        return;
      }
      const prev = lastFrameMsRef.current;
      lastFrameMsRef.current = now;
      const dt = prev === null ? 16.67 : now - prev;
      const pose = stepMascotPhysics(physicsRef.current, dt);
      applyPose(pose);
      if (pose.settled) {
        rafRef.current = null;
        lastFrameMsRef.current = null;
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  const finishDrawIfNeeded = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    storyRef.current?.cancel();
    storyRef.current = null;
    const pending = pendingHoverRef.current;
    pendingHoverRef.current = null;
    if (pending) hoverEnterMascot(physicsRef.current, pending.x, pending.y);
  };

  const onDrawComplete = useEffectEvent(() => {
    drawingRef.current = false;
    storyRef.current = null;
    const pending = pendingHoverRef.current;
    pendingHoverRef.current = null;
    if (pending && !prefersReduced()) {
      hoverEnterMascot(physicsRef.current, pending.x, pending.y);
      applyPose(poseOfMascot(physicsRef.current));
      ensureLoop();
    }
  });

  useLayoutEffect(() => {
    const el = layer.current;
    if (!drawsAtMount.current || !el || typeof el.animate !== 'function') return;
    const story = el.animate(brandMarkDrawKeyframes(), {
      duration: ACC_BRAND_MARK_CLOCK_MS,
      easing: 'linear',
      fill: 'none',
    });
    storyRef.current = story;
    drawingRef.current = true;
    const doneTimer = window.setTimeout(onDrawComplete, ACC_BRAND_MARK_CLOCK_MS);
    return () => {
      window.clearTimeout(doneTimer);
      drawingRef.current = false;
      story.cancel();
      storyRef.current = null;
    };
  }, []);

  const onWindowBlur = useEffectEvent(() => {
    if (!physicsRef.current.hovered && !physicsRef.current.pressed) return;
    hoverLeaveMascot(physicsRef.current);
    ensureLoop();
  });

  useEffect(() => {
    window.addEventListener('blur', onWindowBlur);
    return () => {
      window.removeEventListener('blur', onWindowBlur);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  const handlePointerEnter = (e: React.PointerEvent<HTMLElement>) => {
    onPointerEnter?.(e as React.PointerEvent<HTMLSpanElement>);
    if (sourceOf(e) === 'touch' || prefersReduced() || !layer.current) return;
    const pt = toMarkPoint(layer.current, e.clientX, e.clientY);
    if (drawingRef.current) {
      pendingHoverRef.current = pt;
      return;
    }
    hoverEnterMascot(physicsRef.current, pt.x, pt.y);
    applyPose(poseOfMascot(physicsRef.current));
    ensureLoop();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    onPointerMove?.(e as React.PointerEvent<HTMLSpanElement>);
    if (sourceOf(e) === 'touch' || prefersReduced() || !layer.current) return;
    const pt = toMarkPoint(layer.current, e.clientX, e.clientY);
    if (drawingRef.current) {
      pendingHoverRef.current = pt;
      return;
    }
    hoverMoveMascot(physicsRef.current, pt.x, pt.y);
    ensureLoop();
  };

  const handlePointerLeave = (e: React.PointerEvent<HTMLElement>) => {
    onPointerLeave?.(e as React.PointerEvent<HTMLSpanElement>);
    pendingHoverRef.current = null;
    if (prefersReduced()) return;
    hoverLeaveMascot(physicsRef.current);
    ensureLoop();
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    onPointerDown?.(e as React.PointerEvent<HTMLSpanElement>);
    if (e.button !== 0 || prefersReduced() || !layer.current) return;
    finishDrawIfNeeded();
    const pt = toMarkPoint(layer.current, e.clientX, e.clientY);
    pressMascot(physicsRef.current, pt.x, pt.y);
    applyPose(poseOfMascot(physicsRef.current));
    ensureLoop();
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLElement>) => {
    onPointerUp?.(e as React.PointerEvent<HTMLSpanElement>);
    if (e.button !== 0 || prefersReduced() || !layer.current) return;
    finishDrawIfNeeded();
    const pt = toMarkPoint(layer.current, e.clientX, e.clientY);
    petFiredOnUpRef.current = true;
    petMascot(physicsRef.current, pt.x, pt.y);
    applyPose(poseOfMascot(physicsRef.current));
    ensureLoop();
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLElement>) => {
    onPointerCancel?.(e as React.PointerEvent<HTMLSpanElement>);
    if (prefersReduced()) return;
    physicsRef.current.pressed = false;
    ensureLoop();
  };

  const handleClick = (e: React.MouseEvent<HTMLElement>) => {
    onClick?.(e as React.MouseEvent<HTMLSpanElement>);
    if (petFiredOnUpRef.current) {
      petFiredOnUpRef.current = false;
      return;
    }
    if (prefersReduced() || !layer.current) return;
    finishDrawIfNeeded();
    const pt = toMarkPoint(layer.current, e.clientX, e.clientY);
    petMascot(physicsRef.current, pt.x, pt.y);
    applyPose(poseOfMascot(physicsRef.current));
    ensureLoop();
  };

  const resetHover = () => {
    pendingHoverRef.current = null;
    if (!physicsRef.current.hovered && !physicsRef.current.pressed) return;
    if (prefersReduced()) return;
    hoverLeaveMascot(physicsRef.current);
    ensureLoop();
  };

  useImperativeHandle(controlRef, () => ({
    onPointerEnter: handlePointerEnter,
    onPointerMove: handlePointerMove,
    onPointerLeave: handlePointerLeave,
    onPointerDown: handlePointerDown,
    onPointerUp: handlePointerUp,
    onPointerCancel: handlePointerCancel,
    onClick: handleClick,
    resetHover,
  }));

  const interactive = !reduceMotionHook;
  const mascotClassName = delegated ? ['pointer-events-none', className].filter(Boolean).join(' ') : className;

  return (
    <span
      ref={layer}
      className={delegated ? 'pointer-events-none block' : 'block'}
      onPointerEnter={delegated ? undefined : handlePointerEnter}
      onPointerMove={delegated ? undefined : handlePointerMove}
      onPointerLeave={delegated ? undefined : handlePointerLeave}
      onPointerDown={delegated ? undefined : handlePointerDown}
      onPointerUp={delegated ? undefined : handlePointerUp}
      onPointerCancel={delegated ? undefined : handlePointerCancel}
      onClick={delegated ? undefined : handleClick}
      {...layerProps}
    >
      <BrandMascot
        size={size}
        className={mascotClassName}
        interactive={interactive}
        svgRef={svgRef}
        headRef={headRef}
        eyesRef={eyesRef}
        blinkRef={blinkRef}
        dotsRef={dotsRef}
        happyRef={happyRef}
        bracketRef={bracketRef}
        handLeftRef={handLeftRef}
        handRightRef={handRightRef}
      />
    </span>
  );
};
