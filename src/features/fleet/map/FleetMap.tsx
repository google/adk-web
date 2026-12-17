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
 * The Fleet map:
 *   - One ungrouped wrapping grid on `ACC_TEXT_INSET` directly under `<AdkSection title="Fleet map">`, with no
 *     `AccSectionCard` wrapper and no `By runtime | By lifecycle` switch (`?map=deployment` removed).
 *   - Four blues, one per lifecycle stage, ordered lightest to darkest
 *     (`build -> evaluate -> ship -> operate`), with unlisted / shadow agents on the track closing the grid. No reds: an
 *     issue shows in the hover card and the face, and a press on its square still goes straight to Fix.
 *   - One square size for the whole map, fitted to the fleet's count and the content width (`fitMapSquares`):
 *     one row of 20px squares for a small fleet, then rows that span the full content width,
 *     on a square sized to the fraction of a px, so each row ends on the content's edge and no squares hang on a last
 *     row (two rows of 60 at 15.1px for 120 agents, five of 72 at 12.9px for 360), down to 8px squares for thousands.
 *     The grid lays `cols` columns of one pitch, so a fractional pitch never wraps a row early.
 *   - Hovered/focused square morphs smoothly into `<AgentAvatar>` face only, wearing one of five statuses (`mapAvatarOf`:
 *     going okay but needs evals, going well with orbiting dots, warning, critical, shadow), sizing
 *     to the 48px head (`MAP_FACE_HEAD_PX`) through `mapFaceHeadFor` (it holds over squares of 12px and up, scales with
 *     the square under 12px, and is never smaller than the Auto face) over 2px smoothed square corners (1 to
 *     1.5px under 12px squares, `squareRadiusOf`).
 *   - `useFleetMapPhysics` parts neighbouring squares on damped springs on X and Y axes and hit-tests `paintAt`.
 *   - 2D roving keyboard navigation (`ArrowLeft`/`ArrowRight`/`ArrowUp`/`ArrowDown`/`Home`/`End`), polite `aria-live`
 *     square announcement, direct-to-Fix click on error/warning squares, and an `AccHoverHeader`/`AccHoverBody`/`AccHoverFoot`
 *     hover card: the name alone in its header (no owner or runtime line), and at most two actions, the gray primary
 *     (`Fix` on an issue, else `Open`) then the owner email draft, `Email owners`.
 */
import React, { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createKeyCounter } from '../../../ui/shared/listKey.ts';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { cn } from '../../../lib/utils.ts';
import { ROUTES } from '../../../routes.ts';
import type { AgentRow } from '../../../hub/types.ts';
import { smoothCorners } from '../../../styles/cornerSmoothing.ts';
import { ACC_CARD_MUTED } from '../../../ui/shared/card.ts';
import { SkeletonBone } from '../../../ui/feedback/Skeleton.tsx';
import { ACC_EASE_ENTER, ACC_EASE_STANDARD } from '../../../ui/shared/motion.ts';
import {
  ACC_HOVER_CARD,
  ACC_HOVER_MUTED,
  HoverAction,
  HoverLink,
  HoverBody,
  HoverFloat,
  HoverFoot,
  HoverHeader,
  hoverUnder,
  useHover,
} from '../../../ui/shared/calm/hoverCard.tsx';
import { ACC_TEXT_INSET } from '../../../ui/shared/calm/calm.ts';
import { useAppNavigate } from '../../../platform/core/state.ts';
import { AgentAvatar } from '../avatar/AgentAvatar.tsx';
import { AGENT_HEAD } from '../../../platform/fleet/agentAvatarModel.ts';
import { enabledExtensionTargets } from '../../../platform/extensions/spec.ts';
import { useExtensions } from '../../../platform/extensions/index.ts';
import { Section } from '../../../platform/shared/PageFrame.tsx';
import { ACC_REGISTER_AGENT_ICON, hubAddCommandOrNull, toCliAgentName } from '../../../platform/fleet/hubAddModel.ts';
import { toast } from '../../../sdk/patterns/toast/toastStore.ts';
import { useHubAgents } from '../../../platform/fleet/useHubAgents.ts';
import type { FleetAgent, FleetEvalFact } from '../../../platform/fleet/fleetModel.ts';
import { groupRowsByAgent } from '../../../platform/fleet/allAgentsModel.ts';
import { useAgentLifecycles } from '../tables/useAgentEvalFacts.ts';
import { useFiringAlertsByAgent } from '../../../platform/signals/index.ts';
import {
  MAP_TONE_VAR,
  fitMapSquares,
  fleetMapOrder,
  mapAvatarOf,
  mapFaceStatusOf,
  mapCardOf,
  mapEntryName,
  MAP_FACE_HEAD_PX,
  mapFaceHeadFor,
  mapIssueOf,
  squareLabel,
  type FleetMapEntry,
  type MapIssueTarget,
  type MapTone,
  type SquareSize,
} from '../../../platform/fleet/fleetMapModel.ts';
import {
  faceAreaOf,
  faceTweenMsOf,
  lensOf,
  lensOffset,
  lensOffsetY,
  type FleetMapFaceTween,
} from './fleetMapPhysics.ts';
import { useFleetMapPhysics, type FleetMapPaint } from './useFleetMapPhysics.ts';
import {
  ACC_FLEET_MAP_EMAIL_OWNERS,
  ACC_HV2_COPIED,
  ACC_MAP_EMPTY,
  ACC_MAP_FIX,
  ACC_MAP_HELP,
  ACC_MAP_OPEN,
  ACC_MAP_OPEN_NAME,
  ACC_O24_FLEET_MAP_LABEL,
  ACC_REGISTER_ROW_ACTION,
  ADK_FLEET_MAP_TITLE,
  accFleetMapContactSubject,
  accFleetMapOpensNewTab,
  accMapFixName,
  accRegisterCommandCopied,
} from '../../../copy.ts';

const ID = 'adk-fleet-map';
const CARD_ID = `${ID}-hovercard`;
const FALLBACK_WIDTH = 1144;
const CARD_GAP = 8;
const FACE_FADE_MS = 80;
const HALO_UNITS = 2;
const KEYS: readonly string[] = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
const NO_ROWS: readonly AgentRow[] = [];
const SAFE_EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

const SQUARE_RING =
  '[outline-offset:1px] group-focus-visible:outline group-focus-visible:outline-2 group-focus-visible:outline-ui-on-surface';
const FACE_RING = 'group-focus-visible:outline group-focus-visible:outline-2 group-focus-visible:outline-ui-on-surface';
const EYE_ON_SURFACE = 'var(--sys-color-on-surface)';
/** Ship and Operate faces take their tone's ink, set per theme in index.css: the ring's lit-tier ink on the tier that is it. */
const EYE_SHIP = 'var(--acc-map-stage-3-ink)';
const EYE_OPERATE = 'var(--acc-map-stage-4-ink)';

const ON_CARD = '\u0000card';

/** Extract valid email addresses from an owner detail string, rejecting unsafe schemes or markup. */
export function safeOwnerEmails(owner: string | null): string[] {
  if (!owner) return [];
  const seen = new Set<string>();
  for (const part of owner.split(/[\s,;<>()]+/)) {
    const clean = part.trim();
    if (clean && SAFE_EMAIL.test(clean)) seen.add(clean);
  }
  return [...seen];
}

/** Build a Gmail web compose draft URL for valid owner email recipients. */
export function safeGmailDraftUrl(emails: readonly string[], subject: string, body: string): string | null {
  const valid = emails.filter((e) => SAFE_EMAIL.test(e));
  if (valid.length === 0) return null;
  const params = new URLSearchParams({
    view: 'cm',
    to: valid.join(','),
    su: subject,
    body,
  });
  return `https://mail.google.com/mail/?${params.toString()}`;
}

/** Breaks long underscored agent names cleanly after `_`. */
function breakableName(name: string): React.ReactNode {
  const parts = name.split('_');
  if (parts.length <= 1) return name;
  const keyOf = createKeyCounter();
  return parts.map((p, i) => (
    <React.Fragment key={keyOf(p)}>
      {i > 0 && (
        <>
          _<wbr />
        </>
      )}
      {p}
    </React.Fragment>
  ));
}

/** The width inside an element's inline padding, layout px (0 in jsdom, which lays nothing out). */
const innerWidthOf = (el: HTMLElement): number => {
  const cs = getComputedStyle(el);
  return Math.max(0, el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0));
};

const faceGeomOf = (head: number) => {
  const box = (head * 48) / AGENT_HEAD.width;
  const halo = (HALO_UNITS * box) / 48;
  const headH = (head * AGENT_HEAD.height) / AGENT_HEAD.width;
  return { head, box, headH, halo, w: head + 2 * halo, h: headH + 2 * halo };
};

const faceTweenOf = (head: number): FleetMapFaceTween => ({
  ...faceTweenMsOf(head),
  inEase: ACC_EASE_ENTER,
  outEase: ACC_EASE_STANDARD,
});

const squareFadeOf = (faced: boolean, tween: FleetMapFaceTween) =>
  faced ? `opacity ${FACE_FADE_MS}ms linear` : `opacity ${FACE_FADE_MS}ms linear ${tween.outMs - FACE_FADE_MS}ms`;

const eyeInkOf = (tone: MapTone) => (tone === 'operate' ? EYE_OPERATE : tone === 'ship' ? EYE_SHIP : EYE_ON_SURFACE);

const focusVisible = (el: Element): boolean => {
  try {
    return el.matches(':focus-visible');
  } catch {
    return true;
  }
};

const faceRectOf = (cell: DOMRect, head: number): DOMRect => {
  const { w, h } = faceGeomOf(head);
  const left = cell.left + cell.width / 2 - w / 2;
  const top = cell.top + cell.height / 2 - h / 2;
  return {
    x: left,
    y: top,
    left,
    top,
    width: w,
    height: h,
    right: left + w,
    bottom: top + h,
    toJSON: () => ({}),
  };
};

const useDevicePixelRatio = () => {
  const [dpr, setDpr] = useState(() => (typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1));
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(`(resolution: ${dpr}dppx)`);
    if (!mq || typeof mq.addEventListener !== 'function') return;
    const update = () => setDpr(window.devicePixelRatio || 1);
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, [dpr]);
  return dpr;
};

const MapSquare: React.FC<
  { tone: MapTone; size: number; radius: number; className?: string } & React.HTMLAttributes<HTMLSpanElement>
> = ({ tone, size, radius, className, style, ...rest }) => (
  <span
    aria-hidden
    data-map-tone={tone}
    className={cn('inline-block shrink-0', className)}
    style={{ width: size, height: size, backgroundColor: MAP_TONE_VAR[tone], ...smoothCorners(radius), ...style }}
    {...rest}
  />
);

const MapFace: React.FC<{
  entry: FleetMapEntry;
  square: number;
  head: number;
  tween: FleetMapFaceTween;
  reduce: boolean;
}> = ({ entry, square, head, tween, reduce }) => {
  const { box, w: ringW, h: ringH } = faceGeomOf(head);
  const from = square / head;
  const fill = MAP_TONE_VAR[entry.tone];
  const { status, state, stage, greeting, statusLabel } = mapAvatarOf(entry);
  return (
    <motion.span
      aria-hidden
      data-fleet-face={entry.id}
      data-map-face-status={status}
      style={{
        position: 'absolute',
        left: '50%',
        top: '50%',
        display: 'block',
        pointerEvents: 'none',
        width: box,
        height: box,
        marginLeft: -box / 2,
        marginTop: -box / 2,
      }}
      initial={reduce ? { opacity: 0 } : { opacity: 0, scale: from }}
      animate={{
        opacity: 1,
        scale: 1,
        transition: reduce
          ? { duration: 0 }
          : {
              scale: { duration: tween.inMs / 1000, ease: tween.inEase },
              opacity: { duration: FACE_FADE_MS / 1000, ease: 'linear' },
            },
      }}
      exit={
        reduce
          ? { opacity: 0, transition: { duration: 0 } }
          : {
              opacity: 0,
              scale: from,
              transition: {
                scale: { duration: tween.outMs / 1000, ease: tween.outEase },
                opacity: { duration: FACE_FADE_MS / 1000, delay: (tween.outMs - FACE_FADE_MS) / 1000, ease: 'linear' },
              },
            }
      }
    >
      <AgentAvatar
        name={mapEntryName(entry)}
        decorative
        hands={false}
        state={state}
        stage={stage}
        greeting={greeting}
        statusLabel={statusLabel}
        hue={fill}
        errorInk={fill}
        stoppedInk={fill}
        eyeInk={eyeInkOf(entry.tone)}
        halo="var(--acc-wave-ground-halo, var(--sys-color-surface))"
        size={box}
      />
      <span
        aria-hidden
        className={cn('rounded-full', FACE_RING)}
        style={{
          position: 'absolute',
          left: '50%',
          top: '50%',
          width: ringW,
          height: ringH,
          marginLeft: -ringW / 2,
          marginTop: -ringH / 2,
          ...smoothCorners(9999),
        }}
      />
    </motion.span>
  );
};

interface SquareProps {
  entry: FleetMapEntry;
  sq: SquareSize;
  tabbable: boolean;
  faced: boolean;
  head: number;
  tween: FleetMapFaceTween;
  roomX: number;
  roomY: number;
  cardAbove: boolean;
  reduce: boolean;
}

const Square = memo<SquareProps>(
  ({ entry, sq, tabbable, faced, head, tween, roomX, roomY, cardAbove, reduce }) => {
    const unlisted = entry.kind === 'unlisted';
    const [lifted, setLifted] = useState(false);
    if (faced && !lifted) setLifted(true);
    const face = faceGeomOf(head);
    const pitch = sq.size + sq.gap;
    const wide = reduce ? pitch : face.w;
    const from = reduce ? pitch / 2 : face.h / 2;
    const bridge: React.CSSProperties = {
      position: 'absolute',
      left: '50%',
      width: wide,
      marginLeft: -wide / 2,
      height: Math.max(0, face.h / 2 + CARD_GAP - from),
      ...(cardAbove ? { bottom: pitch / 2 + from } : { top: pitch / 2 + from }),
    };
    return (
      <button
        type="button"
        {...(unlisted ? { 'data-shadow-item': '' } : { 'data-fleet-item': '' })}
        data-agent-id={entry.id}
        data-map-face-status={mapFaceStatusOf(entry)}
        aria-label={squareLabel(entry)}
        aria-describedby={faced ? CARD_ID : undefined}
        tabIndex={tabbable ? 0 : -1}
        data-fleet-faced={faced ? '' : undefined}
        className={cn('group flex items-center justify-center focus:outline-none', unlisted ? 'cursor-default' : 'cursor-pointer')}
        style={{
          position: 'relative',
          zIndex: faced ? 2 : lifted ? 1 : undefined,
          width: sq.size + sq.gap,
          height: sq.size + sq.gap,
        }}
      >
        <span data-fleet-shift="" className="relative flex" style={{ pointerEvents: 'none' }}>
          <MapSquare
            data-fleet-mark=""
            tone={entry.tone}
            size={sq.size}
            radius={sq.radius}
            className={SQUARE_RING}
            style={{ opacity: faced ? 0 : 1, transition: reduce ? 'none' : squareFadeOf(faced, tween) }}
          />
          <AnimatePresence onExitComplete={() => setLifted(false)}>
            {faced && (
              <MapFace key="face" entry={entry} square={sq.size} head={head} tween={tween} reduce={reduce} />
            )}
          </AnimatePresence>
        </span>
        {faced && !reduce && (
          <span
            aria-hidden
            data-fleet-room=""
            style={{ position: 'absolute', top: -roomY, bottom: -roomY, left: -roomX, right: -roomX }}
          />
        )}
        {faced && <span aria-hidden data-fleet-bridge="" style={bridge} />}
      </button>
    );
  },
);
Square.displayName = 'FleetMapSquare';

const MapCardBody: React.FC<{
  entry: FleetMapEntry;
  issue: MapIssueTarget | undefined;
  onFix: (issue: MapIssueTarget) => void;
  onOpen: () => void;
}> = ({ entry, issue, onFix, onOpen }) => {
  const [copied, setCopied] = useState(false);
  const card = mapCardOf(entry);
  const canOpen = entry.kind === 'agent';
  const registerCommand = entry.kind === 'unlisted' && entry.rows[0] ? hubAddCommandOrNull(entry.rows[0]) : null;
  const emails = useMemo(() => safeOwnerEmails(card.owner), [card.owner]);
  const gmailUrl = useMemo(
    () => (emails.length ? safeGmailDraftUrl(emails, accFleetMapContactSubject(card.name, card.status), card.status) : null),
    [emails, card.name, card.status],
  );
  const copyRegister = () => {
    if (!registerCommand) return;
    void navigator.clipboard?.writeText(registerCommand);
    setCopied(true);
    toast.show(accRegisterCommandCopied(entry.agent, toCliAgentName(entry.agent)));
  };
  return (
    <>
      <HoverHeader data-fleet-lockup="" title={breakableName(card.name)} titleProps={{ 'data-fleet-name': '' }} />
      <HoverBody data-fleet-body="">
        <p data-fleet-status="" className="max-w-full break-words">
          {card.status}
        </p>
        {card.also && (
          <p data-fleet-also="" className={cn(ACC_HOVER_MUTED, 'break-words')}>
            {card.also}
          </p>
        )}
      </HoverBody>
      {canOpen && (
        <HoverFoot className="flex-wrap">
          {issue ? (
            <HoverAction
              primary
              data-fleet-cta="error"
              aria-label={accMapFixName(issue.pageLabel)}
              icon={issue.glyph}
              onClick={() => onFix(issue)}
            >
              {ACC_MAP_FIX}
            </HoverAction>
          ) : (
            <HoverAction primary data-fleet-cta="agent" aria-label={ACC_MAP_OPEN_NAME} icon="arrow_forward" onClick={onOpen}>
              {ACC_MAP_OPEN}
            </HoverAction>
          )}
          {gmailUrl && (
            <HoverLink
              data-fleet-cta="contact"
              aria-label={accFleetMapOpensNewTab(ACC_FLEET_MAP_EMAIL_OWNERS)}
              icon="mail"
              href={gmailUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {ACC_FLEET_MAP_EMAIL_OWNERS}
            </HoverLink>
          )}
        </HoverFoot>
      )}
      {registerCommand && (
        <HoverFoot className="flex-wrap">
          <HoverAction
            primary
            data-fleet-cta="register"
            icon={copied ? 'check' : ACC_REGISTER_AGENT_ICON}
            onClick={copyRegister}
          >
            {copied ? ACC_HV2_COPIED : ACC_REGISTER_ROW_ACTION}
          </HoverAction>
        </HoverFoot>
      )}
    </>
  );
};

export interface FleetMapProps {
  /** Optional fleet metrics/attention enrichment (passed from `AdkFleetMatrix`). */
  agents?: readonly FleetAgent[];
  /** Latest eval facts keyed by agent name. */
  evals?: Readonly<Record<string, FleetEvalFact | undefined>>;
  /** Optional team-scoped rows (passed from `FleetMapGroupBody`); falls back to `useHubAgents()`. */
  rows?: readonly AgentRow[];
  /** Renders the section heading as sr-only under an enclosing Manager Home group header. */
  titleHidden?: boolean;
}

export const FleetMap: React.FC<FleetMapProps> = ({ agents, evals, rows: givenRows, titleHidden }) => {
  const navigate = useAppNavigate();
  const hub = useHubAgents({ includeUnlisted: !givenRows });
  const extensions = useExtensions();
  const extensionTargets = useMemo(() => enabledExtensionTargets(extensions), [extensions]);
  const rows = givenRows ?? hub.data?.rows ?? NO_ROWS;
  // A square's stage and hover line read the Overview's own model.
  const byAgent = useMemo(() => groupRowsByAgent(rows), [rows]);
  const lifecycles = useAgentLifecycles(byAgent);
  const alerts = useFiringAlertsByAgent();

  const entries = useMemo(
    () => fleetMapOrder(rows, { agents, evals, extensionTargets, lifecycles, alerts }),
    [rows, agents, evals, extensionTargets, lifecycles, alerts],
  );
  const byId = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries]);
  const ids = useMemo(() => entries.map((e) => e.id), [entries]);
  const empty = entries.length === 0;

  // The content width the fit fills: the map's body inside its text inset, measured before paint and on every resize.
  const bodyRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    setWidth(innerWidthOf(el));
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => setWidth(innerWidthOf(el))) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);
  const sq = useMemo(() => fitMapSquares(entries.length, width || FALLBACK_WIDTH), [entries.length, width]);
  const perRow = sq.cols;
  const head = mapFaceHeadFor(sq.size, MAP_FACE_HEAD_PX);
  const { headH, halo } = faceGeomOf(head);
  const clear = Math.max(sq.gap, halo);
  const tween = useMemo(() => faceTweenOf(head), [head]);
  const dpr = useDevicePixelRatio();
  const { roomX, roomY, reachX, reachY } = useMemo(() => {
    const geometry = { size: sq.size, gap: sq.gap, head, headH, clear, dpr };
    const lens = lensOf(geometry);
    const { hw, hh } = faceAreaOf(lens, geometry);
    const pitch = sq.size + sq.gap;
    return {
      roomX: hw - pitch / 2,
      roomY: hh - pitch / 2,
      reachX: lensOffset(lens, 1, 0),
      reachY: lensOffsetY(lens, 0, 1),
    };
  }, [sq.size, sq.gap, head, headH, clear, dpr]);

  const reduce = !!useReducedMotion();
  const helpId = useId();

  const gridRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const itemEl = useCallback(
    (id: string) =>
      gridRef.current?.querySelector<HTMLButtonElement>(`[data-agent-id="${id.replace(/["\\]/g, '\\$&')}"]`) ?? null,
    [],
  );

  const [cursor, setCursor] = useState<string | null>(null);
  const [announce, setAnnounce] = useState('');
  const tabId = cursor && byId.has(cursor) ? cursor : ids[0];

  const shownIdRef = useRef<string | null>(null);
  const quietFocus = useRef(false);
  const ctasOf = useCallback(() => [...(cardRef.current?.querySelectorAll<HTMLElement>('[data-fleet-cta]') ?? [])], []);
  const returnTo = useCallback(
    (id: string | null) => {
      if (!id) return;
      quietFocus.current = true;
      itemEl(id)?.focus();
      quietFocus.current = false;
    },
    [itemEl],
  );
  // Escape dismisses the card until the pointer really moves (WCAG 1.4.13): the faced square shrinking under a resting
  // pointer makes the browser send it a fresh pointerover, which must not open the card again.
  const lastPointer = useRef<{ x: number; y: number } | null>(null);
  const dismissedAt = useRef<{ x: number; y: number } | null>(null);
  const onEscape = useCallback(() => {
    dismissedAt.current = lastPointer.current;
    if (cardRef.current?.contains(document.activeElement)) returnTo(shownIdRef.current);
  }, [returnTo]);

  const hover = useHover<{ id: string; cell: HTMLElement }>({ onEscape });
  const { shown, enter, show, leave, hold, close } = hover;
  useLayoutEffect(() => {
    shownIdRef.current = shown?.id ?? null;
  }, [shown]);

  const showOn = useCallback(
    (id: string) => {
      const cell = itemEl(id);
      if (cell) show({ id, cell });
    },
    [itemEl, show],
  );

  const physics = useFleetMapPhysics({
    gridRef,
    facedId: shown?.id ?? null,
    ids,
    size: sq.size,
    gap: sq.gap,
    head,
    headH,
    clear,
    reduce,
    tween,
    dpr,
  });

  const [cardAboveId, setCardAboveId] = useState<string | null>(null);
  const cardAboveRef = useRef<string | null>(null);

  const goToError = useCallback(
    (e: FleetMapEntry) => {
      const issue = mapIssueOf(e);
      if (!issue) return false;
      close();
      navigate(issue.route, issue.query);
      return true;
    },
    [close, navigate],
  );

  const seeAgent = useCallback(
    (e: FleetMapEntry) => {
      if (e.kind !== 'agent') return;
      close();
      navigate(ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, { app: e.agent });
    },
    [close, navigate],
  );

  const itemOf = (t: EventTarget | null) =>
    (t as Element | null)?.closest?.('[data-fleet-item], [data-shadow-item]') as HTMLElement | null;

  const pickAt = (target: EventTarget | null, x: number, y: number): string | null => {
    const it = itemOf(target);
    const id = it?.dataset.agentId ?? null;
    const faced = shownIdRef.current;
    const hit: FleetMapPaint | null | undefined = faced ? physics.paintAt(x, y) : undefined;
    if (hit === undefined) return id;
    const bridge = faced && id === faced ? (target as Element | null)?.closest?.('[data-fleet-bridge]') : null;
    const on = bridge?.getBoundingClientRect();
    if (on && x >= on.left && x <= on.right && y >= on.top && y <= on.bottom) return faced;
    if (hit?.on === 'paint') return hit.id;
    if (faced && id === faced) return faced;
    if (hit?.on === 'near') return hit.id;
    return id;
  };

  const pointed = useRef<string | null>(null);
  const leaveOnce = useCallback(() => {
    if (pointed.current === null) return;
    pointed.current = null;
    leave();
  }, [leave]);

  const leaveMap = useCallback(() => {
    if (pointed.current !== ON_CARD) leaveOnce();
  }, [leaveOnce]);

  const onPointer = (e: React.PointerEvent, over: boolean) => {
    lastPointer.current = { x: e.clientX, y: e.clientY };
    const still = dismissedAt.current;
    let fresh = over;
    if (still) {
      if (Math.abs(e.clientX - still.x) < 1 && Math.abs(e.clientY - still.y) < 1) return;
      // The first real move after Escape opens the card on the square under it, as an arrival does.
      dismissedAt.current = null;
      fresh = true;
    }
    const id = pickAt(e.target, e.clientX, e.clientY);
    if (id === null) {
      leaveMap();
      return;
    }
    const was = pointed.current;
    pointed.current = id;
    if (id === shownIdRef.current) {
      hold();
      return;
    }
    if (id === was && !fresh) return;
    const cell = itemEl(id);
    if (cell) enter({ id, cell }, cell);
  };

  const onPointerOver = (e: React.PointerEvent) => onPointer(e, true);
  const onPointerMove = (e: React.PointerEvent) => onPointer(e, false);

  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    grid.addEventListener('pointerleave', leaveMap);
    return () => grid.removeEventListener('pointerleave', leaveMap);
  }, [empty, leaveMap]);

  const faceShows = shown !== null;
  useEffect(() => {
    if (!faceShows) return;
    const onMove = (e: PointerEvent) => {
      const t = e.target instanceof Node ? e.target : null;
      if (t && (gridRef.current?.contains(t) || cardRef.current?.contains(t))) return;
      leaveOnce();
    };
    window.addEventListener('pointermove', onMove, { capture: true, passive: true });
    return () => window.removeEventListener('pointermove', onMove, { capture: true });
  }, [faceShows, leaveOnce]);

  const onCardEnter = () => {
    pointed.current = ON_CARD;
    hold();
  };

  const onClick = (e: React.MouseEvent) => {
    const id =
      e.detail === 0 ? itemOf(e.target)?.dataset.agentId : (pickAt(e.target, e.clientX, e.clientY) ?? undefined);
    const entry = id ? byId.get(id) : undefined;
    if (!id || !entry) return;
    setCursor(id);
    if ((e.nativeEvent as PointerEvent).pointerType === 'touch' || entry.kind === 'unlisted') {
      showOn(id);
      return;
    }
    if (goToError(entry)) return;
    seeAgent(entry);
  };

  const onFocus = (e: React.FocusEvent) => {
    const id = itemOf(e.target)?.dataset.agentId;
    const entry = id ? byId.get(id) : undefined;
    if (!id || !entry) return;
    setCursor(id);
    setAnnounce(squareLabel(entry));
    if (!quietFocus.current && focusVisible(e.target as Element)) showOn(id);
  };

  const onBlur = (e: React.FocusEvent) => {
    const next = e.relatedTarget as Element | null;
    if (gridRef.current?.contains(next) || next?.closest?.('[data-fleet-hovercard]')) return;
    close();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const id = itemOf(e.target)?.dataset.agentId;
    if (!id) return;
    if (e.key === 'Tab' && !e.shiftKey && shown?.id === id) {
      const first = ctasOf()[0];
      if (first) {
        e.preventDefault();
        first.focus();
      }
      return;
    }
    if (!KEYS.includes(e.key)) return;
    e.preventDefault();
    const i = ids.indexOf(id);
    const last = ids.length - 1;
    const step: Record<string, number> = {
      ArrowLeft: i - 1,
      ArrowRight: i + 1,
      ArrowUp: i - perRow,
      ArrowDown: i + perRow,
      Home: 0,
      End: last,
    };
    const raw = step[e.key];
    const next = ids[raw < 0 || raw > last ? i : raw];
    setCursor(next);
    itemEl(next)?.focus();
  };

  const onCardKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'Tab') return;
    const ctas = ctasOf();
    const at = ctas.indexOf(document.activeElement as HTMLElement);
    if (at === -1) return;
    if ((e.shiftKey && at === 0) || (!e.shiftKey && at === ctas.length - 1)) {
      e.preventDefault();
      const id = shownIdRef.current;
      returnTo(id);
      close();
    }
  };

  const onCardBlur = (e: React.FocusEvent) => {
    const next = e.relatedTarget as Element | null;
    if (cardRef.current?.contains(next) || gridRef.current?.contains(next)) return;
    close();
  };

  const shownEntry = shown ? byId.get(shown.id) : undefined;
  const shownIssue = shownEntry ? mapIssueOf(shownEntry) : undefined;

  return (
    <Section id={ID} title={ADK_FLEET_MAP_TITLE} titleHidden={titleHidden}>
      <div ref={bodyRef} id="acc-home-fleet-body" data-fleet-map="" className={ACC_TEXT_INSET}>
        {empty ? (
          <p data-fleet-map-empty="" className={ACC_CARD_MUTED}>
            {ACC_MAP_EMPTY}
          </p>
        ) : (
          <>
            <span id={helpId} className="sr-only">
              {ACC_MAP_HELP}
            </span>
            <div
              ref={gridRef}
              role="group"
              aria-label={ACC_O24_FLEET_MAP_LABEL}
              aria-describedby={helpId}
              data-fleet-squares=""
              data-fleet-size={sq.size}
              data-fleet-cols={sq.cols}
              className="grid content-start"
              style={{
                position: 'relative',
                margin: -sq.gap / 2,
                width: sq.cols * (sq.size + sq.gap),
                gridTemplateColumns: `repeat(${sq.cols}, ${sq.size + sq.gap}px)`,
              }}
              onPointerOver={onPointerOver}
              onPointerMove={onPointerMove}
              onPointerLeave={leaveMap}
              onClick={onClick}
              onFocus={onFocus}
              onBlur={onBlur}
              onKeyDown={onKeyDown}
            >
              {shown && !reduce && (reachX > 0 || reachY > 0) && (
                <span
                  aria-hidden
                  data-fleet-reach=""
                  style={{ position: 'absolute', top: -reachY, bottom: -reachY, left: -reachX, right: -reachX }}
                />
              )}
              {entries.map((entry) => (
                <Square
                  key={entry.id}
                  entry={entry}
                  sq={sq}
                  tabbable={entry.id === tabId}
                  faced={shown?.id === entry.id}
                  head={head}
                  tween={tween}
                  roomX={roomX}
                  roomY={roomY}
                  cardAbove={shown?.id === entry.id && cardAboveId === entry.id}
                  reduce={reduce}
                />
              ))}
            </div>
            <p className="sr-only" aria-live="polite">
              {announce}
            </p>
          </>
        )}
        <AnimatePresence>
          {shown && shownEntry && (
            <HoverFloat
              key="card"
              id={CARD_ID}
              ref={cardRef}
              role="group"
              aria-label={mapEntryName(shownEntry)}
              data-fleet-hovercard=""
              data-acc-zoom-omit=""
              anchor={shown.cell}
              placeKey={shown.id}
              place={(own, a) => {
                const face = faceRectOf(a, head);
                const placed = hoverUnder(
                  own,
                  face,
                  face.left - 16 + own.width <= window.innerWidth - CARD_GAP ? 'start' : 'end',
                  16,
                );
                const aboveId = placed.edge.y === 'bottom' ? shown.id : null;
                if (aboveId !== cardAboveRef.current) {
                  cardAboveRef.current = aboveId;
                  setCardAboveId(aboveId);
                }
                return placed;
              }}
              onPointerEnter={onCardEnter}
              onPointerLeave={leaveOnce}
              onKeyDown={onCardKeyDown}
              onBlur={onCardBlur}
            >
              <div data-fleet-card-body="" className={cn(ACC_HOVER_CARD, 'w-max max-w-[320px] body-small')}>
                <MapCardBody
                  key={shownEntry.id}
                  entry={shownEntry}
                  issue={shownIssue}
                  onFix={() => {
                    close();
                    if (shownIssue) navigate(shownIssue.route, shownIssue.query);
                  }}
                  onOpen={() => seeAgent(shownEntry)}
                />
              </div>
            </HoverFloat>
          )}
        </AnimatePresence>
      </div>
    </Section>
  );
};

/** A mid-size fleet's square and gap (five rows of 72 at about 13px). */
const SKELETON_SQUARE = 13;
const SKELETON_GAP = 3;
const SKELETON_PER_ROW = 72;

/**
 * The map while the fleet loads: rows of ghost squares at a mid-size
 * fleet's square across the content width, each square a bone whose glint starts a beat after the one before it, so a
 * sweep crosses each row; the count, the fit and the tones come with the fleet. Decorative.
 */
export const FleetMapSkeleton: React.FC<{ rows?: number }> = ({ rows = 3 }) => (
  <div
    aria-hidden
    data-fleet-map-skeleton=""
    className="flex flex-wrap overflow-hidden"
    style={{ gap: SKELETON_GAP, maxHeight: rows * (SKELETON_SQUARE + SKELETON_GAP) - SKELETON_GAP }}
  >
    {Array.from({ length: rows * SKELETON_PER_ROW }, (_, i) => (
      <SkeletonBone key={i} shape="box" width={SKELETON_SQUARE} height={SKELETON_SQUARE} delay={(i % SKELETON_PER_ROW) * 8} />
    ))}
  </div>
);
