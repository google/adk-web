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
 * The top bar's first control:
 * - On Home: 24px mark + full product name (`ACC_ONB_PRODUCT`), hidden while the hero mark is in view and revealed
 *   once `[data-acc-hero-mark]` scrolls above `[data-acc-zoom-scroller]` (scrolling smoothly back to top on click).
 *   The fold test is the shared one in `platform/ask/homeSearchStore.ts` (`useHomePastFold`); the compact Home search
 *   (`HomeBarSearch`) reads it on the hero search field and shows right after this lockup.
 * - On every page below Home (agent-level pages and top-level non-Home pages alike): 36x36 `<a href>` link on the
 *   panel's glyph axis (`x = 16`, center `(26, 26)`) that always takes the user back to the mode landing with
 *   scope/agent query cleared, keeping the ADK mascot / team logo on hover (never swapping to a sidebar collapse icon).
 */
import React, { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useHref, useLocation, useSearchParams } from 'react-router-dom';
import { cn } from '../../lib/utils.ts';
import { ROUTES } from '../../routes.ts';
import { ACC_ROW_FOCUS } from '../../ui/shared/hoverInk.ts';
import { useApp, useAppNavigate } from '../../platform/core/state.ts';
import { ACC_BRAND_MARK_SIZE, BrandMark } from '../../platform/brand/brand.tsx';
import { BrandMarkDrawn, type BrandMarkHandle } from '../../platform/brand/BrandMarkDrawn.tsx';
import { useLogo } from '../../platform/brand/logo.ts';
import { pathOf, plainClick, type BarTarget } from '../../platform/navigation/crumbHref.ts';
import { findHomeScroller, useHomePastFold, type FoldTarget } from '../../platform/ask/homeSearchStore.ts';
import {
  ACC_ONB_PRODUCT,
  ACC_PRODUCT_NAME,
  accBarLockupTop,
  accLockupHome,
} from '../../copy.ts';

export const ACC_BAR_LOCKUP_ID = 'acc-bar-lockup';
export const ACC_HOME_HERO_FOLD_SCROLL_PX = 78;

const LOCKUP = 'flex h-9 shrink-0 items-center px-2';

const LockupInk: React.FC = () => (
  <span aria-hidden className="pointer-events-none flex h-5 w-5 min-w-5 shrink-0 items-center justify-center">
    <BrandMark size={ACC_BRAND_MARK_SIZE} wide className="pointer-events-none shrink-0" />
  </span>
);

/**
 * Top-bar lockup mark: renders the 24px interactive ADK
 * mascot driven by the enclosing `#acc-bar-lockup` control so hovering anywhere on the lockup answers like Home's hero
 * mark without swapping to a sidebar toggle glyph. A custom logo stays as is.
 */
const MascotLockupInk: React.FC<{ controlRef: React.Ref<BrandMarkHandle> }> = ({ controlRef }) =>
  useLogo() ? (
    <LockupInk />
  ) : (
    <span aria-hidden className="pointer-events-none flex h-5 w-5 min-w-5 shrink-0 items-center justify-center">
      <BrandMarkDrawn
        size={ACC_BRAND_MARK_SIZE}
        draws={false}
        delegated
        controlRef={controlRef}
        className="block size-6 max-w-none shrink-0"
      />
    </span>
  );

/** Home's lockup is a page anchor: a click takes Home back to its top, instantly under reduced motion. */
const scrollHomeToTop = (reduceMotion: boolean) => {
  const scroller = findHomeScroller();
  if (!scroller) return;
  scroller.dispatchEvent(new Event('acc:scroll-top'));
  const reduce =
    reduceMotion ||
    Boolean(typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  if (typeof scroller.scrollTo === 'function') {
    scroller.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
  } else {
    scroller.scrollTop = 0;
  }
  const h1 = scroller.querySelector<HTMLElement>('h1');
  if (h1) {
    if (!h1.hasAttribute('tabindex')) {
      h1.setAttribute('tabindex', '-1');
      h1.classList.add('focus:outline-none');
    }
    h1.focus({ preventScroll: true });
  }
};

/**
 * The hero mark's fold: the lockup shows once the mark's bottom edge passes the inner
 * scroller's top. The same fold test, on the hero search field, shows the bar search (`HomeBarSearch`).
 */
const HERO_MARK_FOLD: FoldTarget = {
  selectors: ['[data-acc-hero-mark]', '[data-adk-page-hero]'],
  fallbackPx: ACC_HOME_HERO_FOLD_SCROLL_PX,
};

/**
 * Whether Home's hero mark is above the fold, live; false off Home. The band reads it to reveal the lockup's slot and
 * hands it to `BarLockup` (`pastFold`), so both answer to one fold test.
 */
export function useHomeHeroPastFold(home: boolean): boolean {
  const location = useLocation();
  const pageKey = `${location.pathname}:${location.search}`;
  return useHomePastFold(HERO_MARK_FOLD, home, pageKey);
}

export const BarLockup: React.FC<{
  home: boolean;
  cornerStyle: React.CSSProperties;
  pastFold?: boolean;
  onFocusChange?: (focused: boolean) => void;
}> = ({ home, cornerStyle, pastFold: controlledPastFold, onFocusChange }) => {
  const reduceMotion = useReducedMotion();
  const [params] = useSearchParams();
  const navigate = useAppNavigate();
  const to: BarTarget = { route: ROUTES.DEV_TOOLS_ADK_HOME, query: { app: '', tab: '', focus: '', scope: '', view: '' } };
  const href = useHref(pathOf(params, to, useApp()));
  const measuredPastFold = useHomeHeroPastFold(home && controlledPastFold === undefined);
  const pastFold = controlledPastFold ?? measuredPastFold;
  const [focusedAtTop, setFocusedAtTop] = useState(false);
  const pending = useRef(false);
  const staticRef = useRef<HTMLButtonElement>(null);
  const mascotRef = useRef<BrandMarkHandle>(null);

  useEffect(() => {
    if (!home || !pending.current) return;
    pending.current = false;
    if (document.activeElement && document.activeElement !== document.body) return;
    staticRef.current?.focus({ preventScroll: true });
  }, [home]);

  useEffect(() => {
    if (home && !pastFold) mascotRef.current?.resetHover();
  }, [home, pastFold]);

  const onMascotEnter = (e: React.PointerEvent<HTMLElement>) => mascotRef.current?.onPointerEnter(e);
  const onMascotMove = (e: React.PointerEvent<HTMLElement>) => mascotRef.current?.onPointerMove(e);
  const onMascotLeave = (e: React.PointerEvent<HTMLElement>) => mascotRef.current?.onPointerLeave(e);
  const onMascotDown = (e: React.PointerEvent<HTMLElement>) => mascotRef.current?.onPointerDown(e);
  const onMascotUp = (e: React.PointerEvent<HTMLElement>) => mascotRef.current?.onPointerUp(e);
  const onMascotCancel = (e: React.PointerEvent<HTMLElement>) => mascotRef.current?.onPointerCancel(e);

  if (home) {
    const visible = pastFold || focusedAtTop;
    return (
      <button
        type="button"
        ref={staticRef}
        id={ACC_BAR_LOCKUP_ID}
        data-acc-bar-lockup="static"
        data-acc-bar-lockup-shown={pastFold ? 'true' : 'false'}
        tabIndex={pastFold ? 0 : -1}
        aria-label={accBarLockupTop(ACC_ONB_PRODUCT)}
        aria-hidden={!visible ? true : undefined}
        onFocus={() => {
          setFocusedAtTop(true);
          onFocusChange?.(true);
        }}
        onBlur={() => {
          setFocusedAtTop(false);
          onFocusChange?.(false);
        }}
        onPointerEnter={onMascotEnter}
        onPointerMove={onMascotMove}
        onPointerLeave={onMascotLeave}
        onPointerDown={onMascotDown}
        onPointerUp={onMascotUp}
        onPointerCancel={onMascotCancel}
        onClick={(e) => {
          mascotRef.current?.onClick(e);
          scrollHomeToTop(Boolean(reduceMotion));
        }}
        style={cornerStyle}
        className={cn(
          LOCKUP,
          'gap-2 cursor-pointer transition-opacity duration-short4 ease-standard motion-reduce:transition-none',
          visible ? 'opacity-100' : 'pointer-events-none select-none opacity-0',
          ACC_ROW_FOCUS,
        )}
      >
        <MascotLockupInk controlRef={mascotRef} />
        <span data-acc-product-name="" className="whitespace-nowrap max-sm:hidden body-medium-emphasized text-ui-on-surface">
          {ACC_ONB_PRODUCT}
        </span>
      </button>
    );
  }
  return (
    <a
      id={ACC_BAR_LOCKUP_ID}
      data-acc-bar-lockup="link"
      href={href}
      aria-label={accLockupHome(ACC_PRODUCT_NAME)}
      onPointerEnter={onMascotEnter}
      onPointerMove={onMascotMove}
      onPointerLeave={onMascotLeave}
      onPointerDown={onMascotDown}
      onPointerUp={onMascotUp}
      onPointerCancel={onMascotCancel}
      onClick={(e) => {
        mascotRef.current?.onClick(e);
        if (!plainClick(e)) return;
        e.preventDefault();
        pending.current = e.detail === 0;
        navigate(to.route, to.query);
      }}
      style={cornerStyle}
      className={cn(LOCKUP, 'min-w-9 justify-center cursor-pointer', ACC_ROW_FOCUS)}
    >
      <MascotLockupInk controlRef={mascotRef} />
    </a>
  );
};
