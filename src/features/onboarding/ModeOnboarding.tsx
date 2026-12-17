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
 * Full-page onboarding:
 *   - Full-screen experience over `WelcomeMesh` (never a modal dialog).
 *   - Linear 2-step flow:
 *     - Step 1 (`lifecycle`): ADLC continuous loop (`BuilderLifecycleCard`) + zero-agent CLI snippet when needed.
 *     - Step 2 (`metrics`): Pick and order Home key metrics (`HomeMetricsList`).
 *   - Clean 4-part hierarchy on every step: top-anchored ADK mascot mark (`0px` vertical shift between steps),
 *     ONE centered hero `<h1>` title, ONE non-wrapping desktop subtext line, body content, and ONE primary CTA
 *     (`Continue` on Step 1, `Get started` on Step 2).
 *   - Horizontal stagger slide between Step 1 and Step 2:
 *     both steps share one grid cell; the leaving step's title, line, body and CTA slide off the left edge of the
 *     canvas, each in its own lane at its own speed (a camera-pan parallax), fading out as they go, while the new
 *     step's slots slide in from the right edge in the same lanes, fading in as they come (`ONB_CLOCK.stepSlide`).
 *     Back mirrors it. The mark, arrows and stepper stay still; the stepper's bar glides with the content.
 *   - Carousel arrows pinned to the left and right sides of the screen (`ACC_ACTION_INK`), and a minimal 2px bar
 *     stepper permanently anchored at the bottom (`fixed bottom-7`).
 */
import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import {
  AnimatePresence,
  motion,
  useIsPresent,
  useReducedMotion,
  type MotionProps,
  type TargetAndTransition,
  type Variants,
} from 'framer-motion';
import { Button } from '../../ui/foundation/Button.tsx';
import { Tooltip } from '../../ui/tooltip/Tooltip.tsx';
import { Icon } from '../../styles/Icons.tsx';
import { BrandMarkDrawn } from '../../platform/brand/BrandMarkDrawn.tsx';
import { BrandMark } from '../../platform/brand/brand.tsx';
import { ACC_HERO_GAP, ACC_HERO_MARK_PX } from '../../platform/brand/HomeHero.tsx';
import { useLogo } from '../../platform/brand/logo.ts';
import { ACC_ACTION_INK } from '../../ui/shared/HeaderIconButton.tsx';
import { ACC_FOCUS_RING, ACC_HOVER_LAYER } from '../../ui/shared/hoverInk.ts';
import { ACC_HERO_TITLE } from '../../ui/shared/calm/calm.ts';
import { BuilderLifecycleCard } from './BuilderLifecycleCard.tsx';
import {
  HomeMetricsList,
  commitHomeMetricsSelection,
  initialHomeMetricsDraft,
  type HomeMetricId,
} from './HomeMetricsList.tsx';
import { completeOnboarding } from '../../platform/onboarding/onboardingSession.ts';
import { useHubClient } from '../../platform/query/index.ts';
import { createModal } from '../../sdk/core/popups/modal.ts';
import { useLayer } from '../../sdk/react/useLayer.ts';
import { composeRefs } from '../../sdk/react/composeRefs.ts';
import { WelcomeMesh } from './WelcomeMesh.tsx';
import { canUseMeshShader, chooseMeshRenderer } from './mesh/meshGl.ts';
import type { MeshLandingCue } from './mesh/WelcomeShader.tsx';
import {
  ONB_CLOCK,
  ONB_FADE_IN,
  ONB_FADE_OUT,
  ONB_GLIDE,
  ONB_GLIDE_CSS,
  ONB_GLIDE_FN,
  ONB_SLIDE,
  ONB_SLIDE_CSS,
  onbSlotDelay,
} from './onboardMotion.ts';
import {
  ACC_ONB_CONTINUE,
  ACC_ONB_METRICS_LINE,
  ACC_ONB_METRICS_TITLE,
  ACC_ONB_NEXT_STEP,
  ACC_ONB_PREV_STEP,
  ACC_ONB_PRODUCT,
  ACC_ONB_START,
  ACC_ONB_STEPPER_ARIA,
  ACC_ONB_WELCOME_LINE,
  accOnboardStepLabel,
} from '../../copy.ts';

const cn = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(' ');

export const ACC_ONB_ID = 'acc-mode-onboarding';
const LAYER = { veil: 29980, stage: 30000 } as const;
const REDUCED_DONE_BACKSTOP_MS = 400;
const HERO_MARK_CLASS = 'block size-[112px] max-w-none';
/** Width (40px bar + 4px horizontal padding = 44px) + 8px gap = 52px pitch per stepper slot. */
const STEPPER_PITCH_PX = 52;

type OnboardStep = 'lifecycle' | 'metrics';
const STEPS: readonly OnboardStep[] = ['lifecycle', 'metrics'];

// ── Motion: cold-mount slot stagger & horizontal stagger slide between steps ────────────────────────────────────

/** A step change's direction: 1 moves forward (the content leaves to the left), -1 moves back. */
type StepDir = 1 | -1;
type Moves = Pick<MotionProps, 'custom' | 'variants' | 'initial' | 'animate' | 'exit'>;

const LEAVE_NOW: TargetAndTransition = { opacity: 0, transition: { duration: 0 } };
const shiftX = (px: number) => `translateX(${px}px)`;
/** One canvas width: the stage is `fixed inset-0`, so a slot moved this far starts or ends fully off the canvas. */
const canvasWidth = () => (typeof window === 'undefined' ? 0 : window.innerWidth);

/** The cold mount: each slot rises 8px out of a 4px blur, `onbSlotDelay(slot)` after the onboarding mounts. */
const coldVariants = (slot: number): Variants => {
  const c = ONB_CLOCK.content;
  const delay = onbSlotDelay(slot);
  const fade = { duration: c.fade, ease: ONB_GLIDE, delay };
  return {
    from: { opacity: 0, transform: `translateY(${c.y}px)`, filter: `blur(${c.blur}px)` },
    rest: {
      opacity: 1,
      transform: 'translateY(0px)',
      filter: 'blur(0px)',
      transition: { opacity: fade, filter: fade, transform: { duration: c.rise, ease: ONB_GLIDE, delay } },
      // `none`, never '': a later step slide animates from these, and framer can't animate from an empty value.
      transitionEnd: { transform: 'none', filter: 'none' },
    },
  };
};

/** A slot's lane in the step slide (`stepSlide.lanes`): when it starts and how long it takes to cross the canvas. */
type SlotLane = keyof typeof ONB_CLOCK.stepSlide.lanes;
/** Which lane a slot takes for a change in direction `dir`. */
type LaneOf = (dir: StepDir) => SlotLane;

/**
 * A slot's moves. It enters with the cold mount on first paint, or slides in after a step change; it always leaves by
 * sliding away from the direction of travel. The leaving direction comes from `AnimatePresence custom`, because a
 * leaving pane keeps its last props. Each lane travels `depth` canvas widths in the same time, like layers at
 * different distances under a camera pan: the raised body and CTA sweep farther and faster than the flat text, and
 * the mesh behind them stays still.
 */
const laneMoves = (reduce: boolean, coldSlot: number, stepChanged: boolean, dir: StepDir, laneOf: LaneOf): Moves => {
  if (reduce) return { initial: false, exit: LEAVE_NOW };
  const { lanes, fade } = ONB_CLOCK.stepSlide;
  const cold = coldVariants(coldSlot);
  const travel = (d: StepDir) => canvasWidth() * lanes[laneOf(d)].depth;
  const track = (d: StepDir) => {
    const lane = lanes[laneOf(d)];
    return { duration: lane.move, ease: ONB_SLIDE, delay: lane.at };
  };
  const fadeIn = (d: StepDir) => ({ duration: fade.in, ease: ONB_FADE_IN, delay: lanes[laneOf(d)].at + fade.inAt });
  const fadeOut = (d: StepDir) => ({ duration: fade.out, ease: ONB_FADE_OUT, delay: lanes[laneOf(d)].at });
  const variants: Variants = {
    from: (d: StepDir) =>
      (stepChanged ? { opacity: 0, transform: shiftX(d * travel(d)) } : cold.from!) as TargetAndTransition,
    rest: (d: StepDir) =>
      (stepChanged
        ? {
            opacity: 1,
            transform: shiftX(0),
            transition: { opacity: fadeIn(d), transform: track(d) },
            transitionEnd: { transform: 'none' },
          }
        : cold.rest!) as TargetAndTransition,
    gone: (d: StepDir) => ({
      opacity: 0,
      transform: shiftX(-d * travel(d)),
      transition: { opacity: fadeOut(d), transform: track(d) },
    }),
  };
  return { custom: dir, variants, initial: 'from', animate: 'rest', exit: 'gone' };
};

// ── Focus & Document Continuity State ────────────────────────────────────────────────────────────────────────────

function releasePage(atUnmount: boolean) {
  document.querySelector<HTMLElement>('[data-acc-frame]')?.removeAttribute('inert');
  const here = document.activeElement;
  if (atUnmount && here && here !== document.body && here.isConnected && !here.closest('[data-acc-welcome]')) return;
  const title = document.querySelector<HTMLElement>('[data-acc-canvas] h1');
  if (!title) {
    (here as HTMLElement | null)?.blur?.();
    return;
  }
  if (!title.hasAttribute('tabindex')) {
    title.setAttribute('tabindex', '-1');
    title.addEventListener('blur', () => title.removeAttribute('tabindex'), { once: true });
  }
  title.focus({ preventScroll: true });
}

function watchLostFocus(): MutationObserver | null {
  const canvas = document.querySelector('[data-acc-canvas]');
  if (!canvas || typeof MutationObserver === 'undefined') return null;
  const watch = new MutationObserver(() => {
    if (document.activeElement === document.body || !document.activeElement) releasePage(true);
  });
  watch.observe(canvas, { childList: true, subtree: true });
  return watch;
}

function runDeferredDone(pending: React.RefObject<boolean>, onDone: React.RefObject<() => void>) {
  if (!pending.current) return;
  pending.current = false;
  onDone.current();
  const watch = watchLostFocus();
  if (watch) window.setTimeout(() => watch.disconnect(), 1500);
}

// The stage keeps Tab inside it through the SDK's modal trap (`createModal`); the page behind is the app frame, which
// the stage makes inert itself (`[data-acc-frame]`), and the stage scrolls on its own, so the trap is all it takes.
const STAGE_MODAL = createModal({ inert: false, scrollLock: false });

function useOnboardingStage(
  stage: React.RefObject<HTMLElement | null>,
  focusWatch: React.RefObject<MutationObserver | null>,
): () => void {
  // The release of the stage's trap; the hook returns a call that lets go, for `finish` before focus moves on.
  const releaseTrap = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    document.documentElement.dataset.accOnboarding = 'open';
    return () => {
      delete document.documentElement.dataset.accOnboarding;
    };
  }, []);

  useEffect(() => {
    document.querySelector<HTMLElement>('[data-acc-frame]')?.setAttribute('inert', '');
    const el = stage.current;
    releaseTrap.current = el ? STAGE_MODAL.hold(el) : null;
    el?.focus({ preventScroll: true });
    return () => {
      releaseTrap.current?.();
      releaseTrap.current = null;
      focusWatch.current?.disconnect();
      focusWatch.current = null;
      releasePage(true);
    };
  }, [stage, focusWatch]);
  return useCallback(() => {
    releaseTrap.current?.();
    releaseTrap.current = null;
  }, []);
}

const OnboardingMark: React.FC<{ draws: boolean }> = ({ draws }) =>
  useLogo() ? (
    <BrandMark size={ACC_HERO_MARK_PX} className={HERO_MARK_CLASS} data-acc-hero-mark="" data-onb-mark="" />
  ) : (
    <BrandMarkDrawn
      size={ACC_HERO_MARK_PX}
      className={HERO_MARK_CLASS}
      draws={draws}
      data-acc-hero-mark=""
      data-onb-mark=""
    />
  );

const SCREEN_EDGE_ARROW_CLASS = cn(
  'fixed top-1/2 z-20 max-sm:z-30 flex h-11 w-11 -translate-y-1/2 items-center max-sm:bottom-3 max-sm:top-auto max-sm:translate-y-0 justify-center rounded-full',
  'transition-[opacity,transform,color] duration-200 ease-standard motion-reduce:transition-none',
  'enabled:active:scale-95',
  ACC_ACTION_INK,
  ACC_HOVER_LAYER,
  ACC_FOCUS_RING,
);

/**
 * One step's content. Leaving and arriving steps share the step wrap's one grid cell, so they overlap in place. A
 * leaving step is inert and hidden from assistive tech, and renders without its ids (`present`), so the arriving step
 * owns them from its first frame.
 */
const StepPane: React.FC<{
  step: OnboardStep;
  children: (present: boolean) => React.ReactNode;
}> = ({ step, children }) => {
  const present = useIsPresent();
  return (
    <div
      aria-hidden={present ? undefined : true}
      inert={present ? undefined : true}
      data-onb-pane={step}
      data-onb-leaving={present ? undefined : ''}
      className={cn(
        'col-start-1 row-start-1 mt-2 flex w-full flex-col items-center',
        !present && 'pointer-events-none select-none',
      )}
    >
      {children(present)}
    </div>
  );
};

// ── Full-Page Onboarding ─────────────────────────────────────────────────────────────────────────────────────────

export const ModeOnboarding: React.FC<{
  onDone: () => void;
  /** False when the hub returned 0 agents so Step 1 includes the CLI create command. */
  hasAgents?: boolean;
}> = ({ onDone, hasAgents = true }) => {
  const hub = useHubClient();
  const reduce = useReducedMotion() ?? false;
  const heroTitleId = useId();
  const lineId = useId();
  const [stepIndex, setStepIndex] = useState(0);
  const [stepChanged, setStepChanged] = useState(false);
  const [stepDir, setStepDir] = useState<StepDir>(1);
  const [leaving, setLeaving] = useState(false);
  const [metricsDraft, setMetricsDraft] = useState(initialHomeMetricsDraft);
  const selectedMetrics = useMemo(
    () => new Set<HomeMetricId>(metricsDraft.selectedIds),
    [metricsDraft.selectedIds],
  );
  const done = useRef(false);
  const stageRef = useRef<HTMLElement>(null);
  const lockupRef = useRef<HTMLDivElement>(null);
  const stepWrapRef = useRef<HTMLDivElement>(null);
  const prevBtnRef = useRef<HTMLButtonElement>(null);
  const nextBtnRef = useRef<HTMLButtonElement>(null);
  const stepperRef = useRef<HTMLElement>(null);
  const glideRafRef = useRef(0);
  const [startedAt] = useState(() => (typeof performance !== 'undefined' ? performance.now() : 0));
  const [webgl] = useState(canUseMeshShader);
  const [glFailedAt, setGlFailedAt] = useState<number | null>(null);
  const renderer = chooseMeshRenderer({ reduce, webgl, failed: glFailedAt !== null });
  const onShaderFail = () => setGlFailedAt((performance.now() - startedAt) / 1000);
  const landing = useRef<MeshLandingCue | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const focusWatch = useRef<MutationObserver | null>(null);
  const releaseStageTrap = useOnboardingStage(stageRef, focusWatch);
  const deferredDone = useRef(false);
  const onDoneRef = useRef(onDone);

  useEffect(() => () => cancelAnimationFrame(glideRafRef.current), []);

  const safeIndex = Math.min(stepIndex, STEPS.length - 1);
  const step = STEPS[safeIndex]!;
  const isFirst = safeIndex === 0;
  const isLast = safeIndex === STEPS.length - 1;

  // The present step's heading, read from the DOM: a leaving step's heading stays mounted beside it, and a
  // `motion.h1` sets an external ref only when it mounts, so a ref can't follow a step that comes back mid-slide.
  const presentHeading = () =>
    stageRef.current?.querySelector<HTMLElement>('[data-onb-pane]:not([data-onb-leaving]) [data-onb-hero-title]') ?? null;

  // The arriving step's heading takes focus in the frame it mounts: the control that changed the step is gone
  // (Continue leaves with its step) or disabled (an edge arrow), and a screen reader hears the new title.
  useLayoutEffect(() => {
    if (stepChanged) presentHeading()?.focus({ preventScroll: true });
  }, [step, stepChanged]);

  const primaryDisabled = step === 'metrics' && selectedMetrics.size === 0;

  // A step change keeps the old scroll offset, which clips the new step's heading.
  useEffect(() => {
    if (stageRef.current) stageRef.current.scrollTop = 0;
  }, [stepIndex]);

  const goToStep = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(STEPS.length - 1, nextIdx));
    if (clamped === safeIndex) return;
    setStepDir(clamped > safeIndex ? 1 : -1);
    setStepChanged(true);
    setStepIndex(clamped);
  };

  const handleMetricsOrderChange = useCallback((next: HomeMetricId[]) => {
    setMetricsDraft((prev) => ({ ...prev, orderedIds: next }));
  }, []);

  const handleMetricToggle = useCallback((id: HomeMetricId, checked: boolean) => {
    setMetricsDraft((prev) => ({
      ...prev,
      selectedIds: checked
        ? prev.selectedIds.includes(id)
          ? prev.selectedIds
          : [...prev.selectedIds, id]
        : prev.selectedIds.filter((k) => k !== id),
    }));
  }, []);

  const startHeroGlide = (cueRef: React.RefObject<MeshLandingCue | null>, fallbackAtMs: number, durS: number) => {
    const lockup = lockupRef.current;
    if (reduce || !lockup || durS <= 0) return;
    const startRect = lockup.getBoundingClientRect();
    if (startRect.height <= 0) return;
    const startCx = startRect.left + startRect.width / 2;
    const startTop = startRect.top;

    const tick = (nowMs: number) => {
      const el = lockupRef.current;
      if (!el) return;
      const cue = cueRef.current;
      if (cue && cue.ready === false) {
        glideRafRef.current = requestAnimationFrame(tick);
        return;
      }
      const originMs = cue ? cue.at : fallbackAtMs;
      const p = ONB_GLIDE_FN(Math.min(1, Math.max(0, (nowMs - originMs) / (durS * 1000))));
      const hero = document.querySelector<HTMLElement>('[data-adk-page-hero]');
      const targetRect = hero?.getBoundingClientRect();
      if (targetRect && targetRect.height > 0) {
        const dx = targetRect.left + targetRect.width / 2 - startCx;
        const dy = targetRect.top - startTop;
        el.style.transform = `translate3d(${Math.round(dx * p * 100) / 100}px, ${Math.round(dy * p * 100) / 100}px, 0)`;
      }
      glideRafRef.current = requestAnimationFrame(tick);
    };
    glideRafRef.current = requestAnimationFrame(tick);
  };

  const finish = (commitSelection: boolean) => {
    if (done.current) return;
    done.current = true;
    if (commitSelection) {
      commitHomeMetricsSelection(metricsDraft.orderedIds, selectedMetrics);
    }
    const now = performance.now();
    const fadeMs = reduce ? 0 : ONB_CLOCK.exit.content * 1000;
    const wipeStartMs = now + (reduce ? 0 : ONB_CLOCK.exit.wipeDelay * 1000);
    const r = stageRef.current?.getBoundingClientRect();
    const stepWrap = stepWrapRef.current;
    const waitsForWaapi = Boolean(!reduce && stepWrap && typeof stepWrap.animate === 'function');
    const cue: MeshLandingCue = {
      at: wipeStartMs,
      x: r ? r.left + r.width / 2 : window.innerWidth / 2,
      y: r ? r.top + r.height / 2 : window.innerHeight / 2,
      ready: !waitsForWaapi,
    };
    landing.current = cue;

    const markFadeDone = () => {
      if (cue.ready) return;
      cue.ready = true;
      cue.at = performance.now();
    };

    // Fade the step card, header, CTA, arrows, and stepper rapidly on the compositor (`80ms`) BEFORE `completeOnboarding`
    // transitions the host's `AnimatePresence` into exit mode (which freezes Framer Motion `animate` prop updates),
    // and hold `cue.ready` until the compositor fade finishes so even a heavy route mount never overlaps the wipe.
    for (const targetEl of [stepWrap, prevBtnRef.current, nextBtnRef.current, stepperRef.current]) {
      if (!targetEl) continue;
      targetEl.style.pointerEvents = 'none';
      if (!reduce && typeof targetEl.animate === 'function') {
        const currentOpacity = getComputedStyle(targetEl).opacity || '1';
        const anim = targetEl.animate([{ opacity: currentOpacity }, { opacity: 0 }], {
          duration: fadeMs,
          easing: ONB_GLIDE_CSS,
          fill: 'forwards',
        });
        if (targetEl === stepWrap && anim) {
          anim.onfinish = markFadeDone;
        }
      } else {
        targetEl.style.opacity = '0';
      }
    }
    if (waitsForWaapi) {
      window.setTimeout(markFadeDone, fadeMs + 220);
    }

    setLeaving(true);
    document.documentElement.dataset.accOnboarding = 'wiping';
    startHeroGlide(landing, wipeStartMs, renderer === 'shader' ? ONB_CLOCK.heroGlide.shader : ONB_CLOCK.heroGlide.css);

    const root = rootRef.current;
    if (root) {
      root.style.pointerEvents = 'none';
      root.setAttribute('inert', '');
    }
    // Let go of the trap first: focus moves on to the page's title.
    releaseStageTrap();
    releasePage(false);
    focusWatch.current = watchLostFocus();
    completeOnboarding({ client: hub });
    if (!reduce) {
      onDone();
      return;
    }
    deferredDone.current = true;
    window.setTimeout(() => runDeferredDone(deferredDone, onDoneRef), REDUCED_DONE_BACKSTOP_MS);
  };

  useEffect(() => {
    onDoneRef.current = onDone;
  });
  useEffect(() => () => runDeferredDone(deferredDone, onDoneRef), []);

  const finishRef = useRef(finish);
  useEffect(() => {
    finishRef.current = finish;
  });

  // Escape skips onboarding without overwriting saved metrics, through the SDK's one layer stack.
  const stageLayer = useLayer({
    active: !leaving,
    closeOnOutsidePress: false,
    onDismiss: (reason) => {
      if (reason !== 'escape-key' || done.current) return;
      finishRef.current(false);
    },
  });
  const stageRefs = useMemo(() => composeRefs(stageRef, stageLayer), [stageLayer]);

  const advance = () => {
    if (primaryDisabled) return;
    if (!isLast) {
      goToStep(safeIndex + 1);
      return;
    }
    finish(true);
  };

  const onStageKey = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Enter' && e.target === presentHeading() && !primaryDisabled) {
      e.preventDefault();
      advance();
    }
  };

  const exitNow = { opacity: 0, transition: { duration: 0 } };
  const moves = (coldSlot: number, laneOf: LaneOf) => laneMoves(reduce, coldSlot, stepChanged, stepDir, laneOf);
  const titleMoves = moves(0, () => 'title');
  const lineMoves = moves(1, () => 'line');
  const bodyMoves = moves(2, () => 'lead');
  const ctaMoves = moves(3, () => 'cta');

  const heroTitle = step === 'metrics' ? ACC_ONB_METRICS_TITLE : ACC_ONB_PRODUCT;
  const heroLine = step === 'metrics' ? ACC_ONB_METRICS_LINE : ACC_ONB_WELCOME_LINE;

  const canPrev = !isFirst && !leaving;
  const canNext = isFirst && !leaving;

  const stage = (
    <div data-acc-welcome="" ref={rootRef}>
      <motion.div
        aria-hidden
        data-acc-welcome-veil=""
        className={cn('acc-welcome-veil fixed inset-0', renderer === 'shader' && 'acc-welcome-veil--shader')}
        style={{ zIndex: LAYER.veil }}
        initial={reduce ? false : { opacity: 0 }}
        animate={
          reduce
            ? undefined
            : { opacity: 1, transition: { duration: ONB_CLOCK.backdrop.dur, ease: ONB_GLIDE, delay: ONB_CLOCK.backdrop.at } }
        }
        exit={
          reduce
            ? exitNow
            : { opacity: 0, transition: { duration: ONB_CLOCK.exit.veil, delay: ONB_CLOCK.exit.wipeDelay, ease: ONB_GLIDE } }
        }
      />
      <WelcomeMesh
        reduce={reduce}
        delay={glFailedAt === null ? ONB_CLOCK.backdrop.at : Math.max(0, ONB_CLOCK.backdrop.at - glFailedAt)}
        renderer={renderer}
        startedAt={startedAt}
        prelude={0}
        landing={landing}
        panel={stageRef}
        onFail={onShaderFail}
      />
      <section
        ref={stageRefs}
        id={ACC_ONB_ID}
        aria-labelledby={heroTitleId}
        aria-describedby={lineId}
        tabIndex={-1}
        onKeyDown={onStageKey}
        data-acc-welcome-stage=""
        data-onb-step={step}
        className="fixed inset-0 flex flex-col overflow-x-hidden overflow-y-auto px-5 pt-[8vh] pb-24 text-center text-ui-on-surface outline-none sm:px-20 sm:pb-16 sm:pt-[10vh]"
        style={{ zIndex: LAYER.stage }}
      >
        {/* Screen-edge carousel arrows (pinned at 50vh on left/right edges; primary ink on hover via ACC_ACTION_INK).
            Icon-only, so each names itself in the kit tooltip. */}
        <Tooltip content={ACC_ONB_PREV_STEP} disabled={!canPrev}>
          <button
            ref={prevBtnRef}
            id={`${ACC_ONB_ID}-prev`}
            type="button"
            aria-label={ACC_ONB_PREV_STEP}
            disabled={!canPrev}
            tabIndex={canPrev ? 0 : -1}
            onClick={() => goToStep(safeIndex - 1)}
            className={cn(SCREEN_EDGE_ARROW_CLASS, 'start-3 sm:start-7', !canPrev && 'pointer-events-none opacity-0')}
          >
            <Icon size={24} aria-hidden>
              chevron_left
            </Icon>
          </button>
        </Tooltip>

        <div className="mx-auto flex w-full max-w-[880px] flex-col items-center" data-acc-welcome-content="">
          <div
            ref={lockupRef}
            data-onb-lockup=""
            className={cn('flex flex-col items-center', ACC_HERO_GAP)}
          >
            <OnboardingMark draws={!reduce} />
          </div>

          <div
            ref={stepWrapRef}
            data-onb-step-wrap=""
            className={cn(
              'grid w-full transition-opacity duration-100 ease-out motion-reduce:transition-none',
              leaving && 'pointer-events-none opacity-0',
            )}
          >
            <AnimatePresence custom={stepDir}>
              <StepPane key={step} step={step}>
                {(present) => (
                  <>
                    <motion.h1
                      id={present ? heroTitleId : undefined}
                      tabIndex={-1}
                      data-onb-hero-title=""
                      className={cn('outline-none [text-wrap:balance]', ACC_HERO_TITLE)}
                      {...titleMoves}
                    >
                      {heroTitle}
                    </motion.h1>

                    <motion.p
                      id={present ? lineId : undefined}
                      data-onb-line=""
                      className="body-large mt-3 max-w-[860px] text-ui-on-surface-variant [text-wrap:pretty]"
                      {...lineMoves}
                    >
                      {heroLine}
                    </motion.p>

                    <div
                      data-onb-body-stage=""
                      className="mx-auto mt-8 flex w-full max-w-[752px] flex-col items-center"
                    >
                      {step === 'lifecycle' && (
                        <motion.div className="w-full" {...bodyMoves}>
                          <BuilderLifecycleCard hasAgents={hasAgents} />
                        </motion.div>
                      )}

                      {step === 'metrics' && (
                        <motion.div className="w-full" {...bodyMoves}>
                          <HomeMetricsList
                            idPrefix={ACC_ONB_ID}
                            reduce={reduce}
                            orderedIds={metricsDraft.orderedIds}
                            selectedIds={selectedMetrics}
                            onOrderChange={handleMetricsOrderChange}
                            onToggle={handleMetricToggle}
                          />
                        </motion.div>
                      )}

                      <motion.div
                        className="mt-7 flex items-center justify-center"
                        data-onb-actions=""
                        {...ctaMoves}
                      >
                        <Button
                          id={present ? `${ACC_ONB_ID}-start` : undefined}
                          variant="accent"
                          size="ui-small"
                          disabled={primaryDisabled}
                          onClick={advance}
                        >
                          {isLast ? ACC_ONB_START : ACC_ONB_CONTINUE}
                        </Button>
                      </motion.div>
                    </div>
                  </>
                )}
              </StepPane>
            </AnimatePresence>
          </div>
        </div>

        <Tooltip content={ACC_ONB_NEXT_STEP} disabled={!canNext}>
          <button
            ref={nextBtnRef}
            id={`${ACC_ONB_ID}-next`}
            type="button"
            aria-label={ACC_ONB_NEXT_STEP}
            disabled={!canNext}
            tabIndex={canNext ? 0 : -1}
            onClick={() => goToStep(safeIndex + 1)}
            className={cn(SCREEN_EDGE_ARROW_CLASS, 'end-3 sm:end-7', !canNext && 'pointer-events-none opacity-0')}
          >
            <Icon size={24} aria-hidden>
              chevron_right
            </Icon>
          </button>
        </Tooltip>

        {/* Permanently bottom-anchored minimal thin bar stepper with continuous sliding active indicator */}
        <nav
          ref={stepperRef}
          aria-label={ACC_ONB_STEPPER_ARIA}
          data-onb-stepper=""
          className={cn(
            'pointer-events-none fixed inset-x-0 bottom-7 z-20 flex max-sm:bottom-0 max-sm:bg-ui-surface max-sm:pb-3 max-sm:pt-4 items-center justify-center transition-opacity duration-100',
            leaving && 'opacity-0',
          )}
        >
          <div className="relative flex items-center gap-2">
            {STEPS.map((s, idx) => {
              const active = idx === safeIndex;
              return (
                // A bar holds no words, so it names its step in the kit tooltip, over the bar.
                <Tooltip key={s} content={accOnboardStepLabel(idx + 1, STEPS.length)} placement="top" disabled={leaving}>
                  <button
                    id={`${ACC_ONB_ID}-step-${idx + 1}`}
                    type="button"
                    aria-label={accOnboardStepLabel(idx + 1, STEPS.length)}
                    aria-current={active ? 'step' : undefined}
                    disabled={leaving}
                    onClick={() => goToStep(idx)}
                    className={cn(
                      'pointer-events-auto group flex rounded-full px-0.5 py-2 outline-none max-sm:py-3 disabled:cursor-default',
                      ACC_FOCUS_RING,
                    )}
                  >
                    <span
                      data-onb-step-bar={idx + 1}
                      data-active={active ? 'true' : 'false'}
                      className="block h-[2px] w-10 rounded-full bg-ui-on-surface-low"
                    />
                  </button>
                </Tooltip>
              );
            })}
            <span
              aria-hidden
              data-onb-step-indicator=""
              className="pointer-events-none absolute top-2 block h-[2px] w-10 rounded-full bg-ui-on-surface"
              style={
                reduce
                  ? { insetInlineStart: 2 + safeIndex * STEPPER_PITCH_PX }
                  : {
                      insetInlineStart: 2,
                      transform: `translate3d(${safeIndex * STEPPER_PITCH_PX}px, 0, 0)`,
                      transition: `transform ${ONB_CLOCK.stepSlide.indicator}s ${ONB_SLIDE_CSS}`,
                    }
              }
            />
          </div>
        </nav>
      </section>
    </div>
  );
  return ReactDOM.createPortal(stage, document.body);
};

export default ModeOnboarding;
