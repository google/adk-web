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

// The Playground conversation in the shared thread treatment: the user's
// prompt in the PromptBubble, the agent's markers, and its replies as
// full-width Body M markdown with no bubble or avatar. Sticks to the latest
// while the agent streams, unless the reader scrolled up.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ADK_EVENT_GLYPH, ADK_GRAPH_GLYPH, ADK_TRACES_GLYPH } from '../../platform/core/glyphs.ts';
import { useReducedMotion } from 'framer-motion';
import { Icon } from '../../styles/Icons.tsx';
import { IconButton } from '../../ui/actions/IconButton.tsx';
import { Tooltip } from '../../ui/tooltip/Tooltip.tsx';
import { ACC_ACTION_GLYPH } from '../../ui/shared/HeaderIconButton.tsx';
import { ActionBar } from '../../ui/actions/ActionBar.tsx';
import { Scrollbar, type ScrollbarRef } from '../../ui/foundation/Scrollbar.tsx';
import { PromptBubble } from '../../ui/shared/PromptBubble.tsx';
import { CHAT_INSET_X, CHAT_TEXT, PROMPT_BUBBLE } from '../../ui/shared/chatStyles.ts';
import { SkeletonLine, SkeletonLines } from '../../ui/feedback/Skeleton.tsx';
import { createKeyCounter } from '../../ui/shared/listKey.ts';
import { MarkdownLite, StreamingCaret } from '../../ui/shared/conversation/MarkdownLite.tsx';
import { FOCUS_RING, ItemEntry, ItemEntryEnterContext, THREAD_GUTTER, cn } from '../../ui/shared/conversation/threadParts.tsx';
import { ACC_CARD_STATE_LAYER } from '../../ui/shared/card.ts';
import { compactNumber, duration } from '../../platform/core/format.ts';
import type { AdkEvent, AdkPart } from '../../platform/core/adkTypes.ts';
import { archetypeById, playgroundRecordSlots, sampleSessions, usePlaygroundTurnView } from '../../archetypes/registry.ts';
import { resolveTurnKeyMap, toolAction, type ThreadTurn, type ThreadUnit } from '../traces/thread.ts';
import { AdkCredentialCard } from './oauth/AdkCredentialCard.tsx';
import { CREDENTIAL_CALL } from './oauth/adkOAuth.ts';
import type { EventView } from './canvas/canvasTabs.ts';
import {
  ActionMarker,
  CodeMarker,
  ErrorMarker,
  StateMarker,
  ThoughtMarker,
  ToolMarker,
  TransferMarker,
  WorkingMarker,
} from './Markers.tsx';
import {
  ADK_SESSION_LOADING,
  ADK_THREAD_ANSWERED_BY,
  ADK_THREAD_ARIA,
  ADK_THREAD_INSPECT,
  ADK_THREAD_RESPONSE_ACTIONS,
  ADK_THREAD_VIEW_GRAPH,
  ADK_THREAD_VIEW_TRACE,
  ACC_BUTTON_JUMP_TO_LATEST,
  TOOLTIP_COPY_RESPONSE,
  adkThreadShowEarlier,
  adkThreadTokens,
} from '../../copy.ts';

/** Distance from the bottom (px) that still counts as "at the latest". */
const STICK_THRESHOLD = 80;
/** Initial turn window mounted when opening a thread; older turns load on scroll-up or click. */
export const THREAD_INITIAL_TURNS = 25;
/** Number of older turns prepended per page when scrolling near the top. */
export const THREAD_PAGE_TURNS = 40;
/** Distance from the top (px) that triggers loading the next older page while scrolling up. */
const LOAD_OLDER_THRESHOLD = 600;

type ToolUnit = Extract<ThreadUnit, { kind: 'tool' }>;

/** The tool call as a module draws it (`playground.actions`); null for core's tool marker. */
const unitAction = (unit: ToolUnit) =>
  toolAction({ name: unit.name, args: unit.args, response: unit.response, running: unit.status === 'running', callId: unit.callId });

const recordSlotFor = (moduleId?: string) =>
  (moduleId ? archetypeById(moduleId)?.playground?.records : undefined) ?? playgroundRecordSlots()[0];

/** A card the user acts on (an approval, or a module record card) sits 16px from its neighbours like a reply block. */
const isCard = (u: ThreadUnit) =>
  (u.kind === 'tool' && !!unitAction(u)?.card) ||
  (u.kind === 'custom-record' &&
    (u.moduleId
      ? Boolean(recordSlotFor(u.moduleId)?.isCard?.(u.record))
      : playgroundRecordSlots().some((s) => s.isCard?.(u.record))));
const isMarker = (u: ThreadUnit) => u.kind !== 'text' && u.kind !== 'user' && !isCard(u);

/** 32px around the user's turn, 16px between blocks of a reply, 4px between consecutive markers. */
function gapBefore(prev: ThreadUnit | undefined, unit: ThreadUnit): string {
  if (!prev) return '';
  if (unit.kind === 'user' || prev.kind === 'user') return 'mt-8';
  return isMarker(prev) && isMarker(unit) ? 'mt-1' : 'mt-4';
}

export interface ThreadProps {
  /** The active app id, used only by optional archetype turn views (leaves non-harness agents unchanged). */
  app?: string;
  /** Deployed environment id when talking to a deployed runtime; omitted for local. */
  envId?: string;
  /** False while a deployed target's reachability probe is pending or failed. */
  probeEnabled?: boolean;
  /** Raw session events (settled + streaming), passed to an optional archetype turn view when active. */
  events?: readonly AdkEvent[];
  turns: ThreadTurn[];
  /** The root agent: replies from another agent say who answered. */
  rootAgent?: string;
  selectedEventId: string | null;
  onInspect: (eventId: string) => void;
  /** A click on a message opens its event: the user's on Request, the agent's on Response. */
  onOpenMessage: (eventId: string, view: EventView) => void;
  /** A reply's View graph: the Graph tab, on the turn's run. */
  onViewGraph: (invocationId: string) => void;
  onViewTrace: (invocationId: string) => void;
  /**
   * Each run's length from its trace, by invocation id. ADK stamps a model event
   * when the call starts, so event times can't time a turn; without a trace the
   * row leaves the time out.
   */
  runMs?: ReadonlyMap<string, number>;
  /** Rendered before the turns (the empty state). */
  header?: React.ReactNode;
  /** Rendered after the turns (a failed run's error). */
  trailing?: React.ReactNode;
  /**
   * Side padding around the centered column, the chat box wrapper's own (`px-6`,
   * or `pl-6` while the page reserves the panel's width), so the thread and the
   * chat box center on one line: reply text starts on the chat box's text inset.
   */
  insetClassName?: string;
  /**
   * Answers a call the agent left for the user (an approval) with the parts of a new message. Unset in a
   * replayed session, where an approval card is read only.
   */
  onRespond?: (parts: AdkPart[]) => void;
  /** Answers a structured runtime approval gate (`PlaygroundRecordsSlot.resolvePause`). */
  onResolvePause?: (callId: string, decision: 'approve' | 'deny') => void | Promise<void>;
  /** Optional seam for highlighting a capability across Graph and Thread (harness agents only). */
  highlightedCapability?: string | null;
  onSelectCapability?: (capabilityId: string | null) => void;
  /** Active session's state map, passed to an optional archetype turn view/header (harness agents only). */
  sessionState?: Readonly<Record<string, unknown>>;
  /** Top-level session titles by id, passed to an optional archetype thread header. */
  sessionTitles?: ReadonlyMap<string, string>;
  /** Jumps directly to another session of the same app (e.g. into a subagent or back to its parent). */
  onOpenSession?: (sessionId: string) => void;
  className?: string;
}

/**
 * MarkdownLite draws paragraphs, lists, emphasis, code blocks and tables, not headings or
 * rules, which agents write anyway ("### Packing checklist", "---"): a heading
 * reads as a bold line and a rule goes, instead of showing their marks. Lines inside a
 * fenced code block stay as written: a "# comment" there is code, not a heading.
 */
export const readableMarkdown = (text: string) => {
  let fence: string | null = null;
  return text
    .split('\n')
    .map((line) => {
      const fenced = /^\s*(`{3,}|~{3,})/.exec(line);
      if (fenced) {
        if (fence === null) fence = fenced[1];
        else if (fenced[1][0] === fence[0] && fenced[1].length >= fence.length) fence = null;
        return line;
      }
      if (fence !== null) return line;
      return (
        line
          // The heading turns bold; emphasis inside it goes, since bold can't hold an asterisk.
          .replace(/^[ \t]*#{1,6}[ \t]+(.+?)[ \t#]*$/, (_, title: string) => `**${title.replace(/\*+/g, '')}**`)
          .replace(/^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/, '')
      );
    })
    .join('\n');
};

/**
 * A message opens its event in the canvas on a click. A pointer shortcut, like the projects panel's folder:
 * the action row's Inspect and the Event tab's views are the keyboard path. A click that ends a text selection,
 * or lands on a control inside the message (a link, Show more, a code block's Copy), stays with it.
 */
const openOnClick = (open: () => void) => (e: React.MouseEvent<HTMLElement>) => {
  if ((e.target as Element).closest('a, button, input, textarea, summary, [role="button"]')) return;
  const selection = window.getSelection();
  if (selection && !selection.isCollapsed && e.currentTarget.contains(selection.anchorNode)) return;
  open();
};

/**
 * The reply text, with a hover fill while it can open and a selected look when its event is open in the canvas: the
 * fill reaches 12px and 8px past the text, which stays where it is (AGENTS.md "States: ink and fill, never type").
 */
const ReplyText: React.FC<{ unit: Extract<ThreadUnit, { kind: 'text' }>; selected: boolean; onOpen?: () => void }> = ({ unit, selected, onOpen }) => (
  <div
    id={`adk-${unit.id}`}
    data-selected={selected || undefined}
    aria-live={unit.streaming ? 'polite' : undefined}
    aria-busy={unit.streaming || undefined}
    onClick={onOpen && openOnClick(onOpen)}
    className={cn(
      '-mx-3 -my-2 rounded-large px-3 py-2 transition-colors duration-short3 ease-standard',
      onOpen && 'cursor-pointer',
      selected ? 'bg-ui-surface-dim' : onOpen && 'hover:bg-ui-state-hover',
    )}
  >
    <MarkdownLite text={readableMarkdown(unit.text)} trailing={unit.streaming ? <StreamingCaret /> : null} />
  </div>
);

/**
 * The prompt bubble is already surface-dim, so its selected look is the selected option card's outline, drawn inside its
 * edge; hover lays the state layer over it, as on any card that acts.
 */
const BUBBLE_SELECTABLE =
  "relative cursor-pointer after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:border after:transition-colors after:duration-short3 after:ease-standard after:content-[''] hover:after:bg-ui-state-hover";

/**
 * A tool call: one an archetype module draws (a shell command, file, skill, search) gets its rendering under its
 * marker, and an approval its card; any other tool keeps the generic marker.
 */
const ToolUnitBody: React.FC<{
  unit: ToolUnit;
  selected: boolean;
  onInspect: (id: string) => void;
  onRespond?: (parts: AdkPart[]) => void;
}> = ({ unit, selected, onInspect, onRespond }) => {
  // A tool's sign-in: its card, which opens the consent popup (adk web's OAuth flow).
  if (unit.name === CREDENTIAL_CALL) return <AdkCredentialCard id={`adk-${unit.id}`} callId={unit.callId} args={unit.args} status={unit.status} />;
  const action = unitAction(unit);
  if (!action) return <ToolMarker unit={unit} selected={selected} onInspect={onInspect} />;
  if (action.card) return <div id={`adk-${unit.id}`}>{action.render({ id: `adk-${unit.id}-approval`, onRespond })}</div>;
  return <ActionMarker id={unit.id} action={action} selected={selected} inspectEventId={unit.responseEventId ?? unit.eventId} onInspect={onInspect} />;
};

const UnitBody: React.FC<{
  unit: ThreadUnit;
  selectedEventId: string | null;
  onInspect: (id: string) => void;
  onOpenMessage: (eventId: string, view: EventView) => void;
  onRespond?: (parts: AdkPart[]) => void;
  onResolvePause?: (callId: string, decision: 'approve' | 'deny') => void | Promise<void>;
}> = ({ unit, selectedEventId, onInspect, onOpenMessage, onRespond, onResolvePause }) => {
  const selected = (selectedEventId === unit.eventId || (unit.kind === 'tool' && selectedEventId === unit.responseEventId));
  switch (unit.kind) {
    case 'user': {
      const fileKeyOf = createKeyCounter();
      return (
        <div className="flex flex-col items-end gap-1">
          {/* Files sent with the prompt sit above it. */}
          {unit.files.map((name) => (
            <span key={fileKeyOf(name)} className={cn('inline-flex max-w-[min(484px,100%)] items-center gap-1.5 body-small text-ui-on-surface-variant', CHAT_INSET_X)}>
              <Icon size={16}>attach_file</Icon>
              <span className="truncate">{name}</span>
            </span>
          ))}
          {unit.text && (
            <div
              id={`adk-${unit.id}`}
              data-selected={selected || undefined}
              className="max-w-full"
              onClick={openOnClick(() => onOpenMessage(unit.eventId, 'event'))}
            >
              <PromptBubble
                id={`adk-prompt-${unit.eventId}`}
                text={unit.text}
                className={cn(BUBBLE_SELECTABLE, selected ? 'after:border-ui-on-surface-variant' : 'after:border-transparent')}
              />
            </div>
          )}
        </div>
      );
    }
    case 'text':
      return <ReplyText unit={unit} selected={selected} onOpen={unit.streaming ? undefined : () => onOpenMessage(unit.eventId, 'event')} />;
    case 'tool':
      return <ToolUnitBody unit={unit} selected={selected} onInspect={onInspect} onRespond={onRespond} />;
    case 'transfer':
      return <TransferMarker unit={unit} selected={selected} onInspect={onInspect} />;
    case 'state':
    case 'artifact':
      return <StateMarker unit={unit} selected={selected} onInspect={onInspect} />;
    case 'thought':
      return <ThoughtMarker unit={unit} />;
    case 'code':
      return <CodeMarker unit={unit} selected={selected} onInspect={onInspect} />;
    case 'custom-record': {
      const RecordView = recordSlotFor(unit.moduleId)?.RecordView;
      if (!RecordView) return null;
      return (
        <RecordView
          id={unit.id}
          eventId={unit.eventId}
          record={unit.record}
          onInspect={onInspect}
          onResolvePause={onResolvePause}
        />
      );
    }
    case 'error':
      return <ErrorMarker id={unit.id} message={unit.message} />;
  }
};

const TurnActionBar: React.FC<{
  turn: ThreadTurn;
  onInspect: (id: string) => void;
  onViewGraph: (invocationId: string) => void;
  onViewTrace: (invocationId: string) => void;
}> = ({ turn, onInspect, onViewGraph, onViewTrace }) => (
  <ActionBar
    id={`adk-turn-actions-${turn.key ?? turn.invocationId}`}
    size="desktop"
    aria-label={ADK_THREAD_RESPONSE_ACTIONS}
    actions={[
      {
        id: 'copy',
        icon: 'content_copy',
        label: TOOLTIP_COPY_RESPONSE,
        onClick: () => navigator.clipboard?.writeText(turn.replyText).catch(() => {}),
      },
      // Event, Trace, Graph: the canvas strip's pinned order (`ADK_PINNED_TABS`).
      {
        id: 'inspect',
        icon: ADK_EVENT_GLYPH,
        label: ADK_THREAD_INSPECT,
        onClick: () => turn.replyEventId && onInspect(turn.replyEventId),
        disabled: !turn.replyEventId,
      },
      { id: 'trace', icon: ADK_TRACES_GLYPH, label: ADK_THREAD_VIEW_TRACE, onClick: () => onViewTrace(turn.invocationId) },
      { id: 'graph', icon: ADK_GRAPH_GLYPH, label: ADK_THREAD_VIEW_GRAPH, onClick: () => onViewGraph(turn.invocationId) },
    ]}
  />
);

/**
 * The row under a finished reply (the Playground's `PlaygroundResponseActions`):
 * Copy, then View graph, View trace and Inspect event, the canvas strip's tabs in
 * its order with its glyphs, as flush 32px on-surface icon buttons; then the turn's
 * time and tokens, and who answered when a sub-agent did.
 */
const TurnActions: React.FC<{
  turn: ThreadTurn;
  rootAgent?: string;
  ms?: number;
  onInspect: (id: string) => void;
  onViewGraph: (invocationId: string) => void;
  onViewTrace: (invocationId: string) => void;
}> = ({ turn, rootAgent, ms, onInspect, onViewGraph, onViewTrace }) => {
  const meta: { id: string; text: string }[] = [
    ...(ms !== undefined ? [{ id: 'duration', text: duration(ms) }] : []),
    ...(turn.tokens ? [{ id: 'tokens', text: adkThreadTokens(compactNumber(turn.tokens)) }] : []),
    ...(turn.answeredBy && rootAgent && turn.answeredBy !== rootAgent
      ? [{ id: 'answered-by', text: ADK_THREAD_ANSWERED_BY.replace('{agent}', turn.answeredBy) }]
      : []),
  ];
  return (
    <div className="-ml-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
      <TurnActionBar turn={turn} onInspect={onInspect} onViewGraph={onViewGraph} onViewTrace={onViewTrace} />
      {meta.length > 0 && (
        <span className="flex items-center gap-1.5 body-small tabular-nums text-ui-on-surface-variant">
          {meta.map((m, i) => (
            <React.Fragment key={m.id}>
              {i > 0 && <span aria-hidden>|</span>}
              <span>{m.text}</span>
            </React.Fragment>
          ))}
        </span>
      )}
    </div>
  );
};

const isRenameEvent = (e: AdkEvent) => {
  const keys = Object.keys(e.actions?.stateDelta ?? {});
  return e.author === 'user' && !e.content?.parts?.length && keys.length > 0 && keys.every((k) => k === '__session_metadata__');
};

export const Thread: React.FC<ThreadProps> = ({
  app,
  envId,
  probeEnabled = true,
  events,
  turns,
  rootAgent,
  selectedEventId,
  onInspect,
  onOpenMessage,
  onViewGraph,
  onViewTrace,
  onRespond,
  onResolvePause,
  highlightedCapability,
  onSelectCapability,
  sessionState,
  sessionTitles,
  onOpenSession,
  runMs,
  header,
  trailing,
  insetClassName,
  className,
}) => {
  const scrollRef = useRef<ScrollbarRef>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const anchorFromBottomRef = useRef<number | null>(null);
  const [showJump, setShowJump] = useState(false);
  const reduceMotion = useReducedMotion();

  const threadKey = turns[0] ? (turns[0].key ?? turns[0].invocationId) : '';
  const [seenThreadKey, setSeenThreadKey] = useState(threadKey);
  const [windowStart, setWindowStart] = useState(() => Math.max(0, turns.length - THREAD_INITIAL_TURNS));
  // Turns below this index are historical (loaded at open or paged back in), so they never play live-entry motion.
  const [historicalCutoff, setHistoricalCutoff] = useState(() => Math.max(0, turns.length - THREAD_INITIAL_TURNS));
  if (seenThreadKey !== threadKey) {
    const initialStart = Math.max(0, turns.length - THREAD_INITIAL_TURNS);
    setSeenThreadKey(threadKey);
    setWindowStart(initialStart);
    setHistoricalCutoff(initialStart);
  }

  // If the user selects a nearby older event (within 2 pages), expand the window to include its turn
  // without mounting thousands of turns on a huge session.
  const currentStartIndex = Math.min(windowStart, turns.length);
  const [seenSelectedEventId, setSeenSelectedEventId] = useState(selectedEventId);
  if (seenSelectedEventId !== selectedEventId) {
    setSeenSelectedEventId(selectedEventId);
    if (selectedEventId && currentStartIndex > 0) {
      const floor = Math.max(0, currentStartIndex - THREAD_PAGE_TURNS * 2);
      let matchIdx = -1;
      for (let i = currentStartIndex - 1; i >= floor; i--) {
        const turn = turns[i];
        if (turn.units.some((u) => u.eventId === selectedEventId || (u.kind === 'tool' && u.responseEventId === selectedEventId))) {
          matchIdx = i;
          break;
        }
      }
      if (matchIdx >= 0 && matchIdx < currentStartIndex) {
        setWindowStart(matchIdx);
        setHistoricalCutoff((c) => Math.max(c, currentStartIndex));
      }
    }
  }

  const startIndex = Math.min(windowStart, turns.length);
  const visibleTurns = useMemo(() => (startIndex > 0 ? turns.slice(startIndex) : turns), [turns, startIndex]);
  const startIndexRef = useRef(startIndex);
  useLayoutEffect(() => {
    startIndexRef.current = startIndex;
  }, [startIndex]);

  const turnView = usePlaygroundTurnView(app, envId, probeEnabled, events);
  const eventsByTurnKey = useMemo(() => {
    if (!turnView || !events) return null;
    const visibleKeys = startIndex > 0 ? new Set(visibleTurns.map((t) => t.key ?? t.invocationId)) : null;
    const keyMap = resolveTurnKeyMap(events);
    const map = new Map<string, AdkEvent[]>();
    for (const event of events) {
      if (isRenameEvent(event)) continue;
      const rawKey = event.turnKey ?? event.invocationId ?? event.id;
      const key = keyMap.get(rawKey) ?? rawKey;
      if (visibleKeys && !visibleKeys.has(key)) continue;
      const list = map.get(key) ?? [];
      list.push(event);
      map.set(key, list);
    }
    return map;
  }, [turnView, events, startIndex, visibleTurns]);
  // A sample session a module serves (`playground.samples`) says so above its turns.
  const samples = sampleSessions();
  const SampleBanner = samples.find((s) => visibleTurns.some((t) => t.units.some((u) => s.ownsEvent(u.eventId))))?.Banner;

  const scrollToLatest = useCallback(() => scrollRef.current?.scrollToBottom(), []);

  const loadEarlier = useCallback(() => {
    const prevStart = startIndexRef.current;
    if (prevStart <= 0) return;
    const el = scrollRef.current?.element;
    if (el) {
      stickRef.current = false;
      anchorFromBottomRef.current = el.scrollHeight - el.scrollTop;
    }
    setHistoricalCutoff((c) => Math.max(c, prevStart));
    setWindowStart(Math.max(0, prevStart - THREAD_PAGE_TURNS));
  }, []);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current?.element;
    if (!el) return;
    const atBottom = el.scrollHeight - el.clientHeight - el.scrollTop <= STICK_THRESHOLD;
    stickRef.current = atBottom;
    setShowJump(!atBottom);
    const triggerDistance = Math.min(el.clientHeight * 0.5, LOAD_OLDER_THRESHOLD);
    const prevStart = startIndexRef.current;
    if (
      !atBottom &&
      prevStart > 0 &&
      anchorFromBottomRef.current === null &&
      el.scrollTop <= triggerDistance
    ) {
      anchorFromBottomRef.current = el.scrollHeight - el.scrollTop;
      setHistoricalCutoff((c) => Math.max(c, prevStart));
      setWindowStart(Math.max(0, prevStart - THREAD_PAGE_TURNS));
    }
  }, []);

  // A new user turn snaps back to the latest.
  let lastUser: string | undefined;
  for (let i = turns.length - 1; i >= 0; i--) {
    if (turns[i].user) {
      lastUser = turns[i].user!.eventId;
      break;
    }
  }
  const [seenUser, setSeenUser] = useState(lastUser);
  if (seenUser !== lastUser) {
    setSeenUser(lastUser);
    setShowJump(false);
  }
  useLayoutEffect(() => {
    stickRef.current = true;
  }, [lastUser]);

  useLayoutEffect(() => {
    const el = scrollRef.current?.element;
    if (anchorFromBottomRef.current !== null && el) {
      const fromBottom = anchorFromBottomRef.current;
      anchorFromBottomRef.current = null;
      el.scrollTo?.({ top: Math.max(0, el.scrollHeight - fromBottom), behavior: 'auto' });
      return;
    }
    if (stickRef.current) scrollToLatest();
  }, [visibleTurns, scrollToLatest]);

  // Streaming text and opening markers change height without a new turn.
  useEffect(() => {
    const el = contentRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => stickRef.current && scrollToLatest());
    ro.observe(el);
    return () => ro.disconnect();
  }, [scrollToLatest]);

  const jumpToLatest = () => {
    const el = scrollRef.current?.element;
    if (!el) return;
    stickRef.current = true;
    setShowJump(false);
    el.scrollTo({ top: el.scrollHeight, behavior: reduceMotion ? 'auto' : 'smooth' });
  };

  return (
    <div className={cn('relative flex min-h-0 flex-1 flex-col', className)}>
      {turnView?.Header && app && (
        <div className={cn('shrink-0', insetClassName)}>
          <div className={cn('mx-auto w-full max-w-[720px]', THREAD_GUTTER)}>
            <turnView.Header
              app={app}
              envId={envId}
              highlightedCapability={highlightedCapability ?? null}
              onClearCapability={onSelectCapability ? () => onSelectCapability(null) : undefined}
              sessionState={sessionState}
              sessionTitles={sessionTitles}
              onOpenSession={onOpenSession}
            />
          </div>
        </div>
      )}
      <Scrollbar ref={scrollRef} className="min-h-0 flex-1" onScroll={handleScroll}>
        <div className={cn('flex min-h-full flex-col', 'min-w-0 overflow-x-clip', insetClassName)}>
          <div
            ref={contentRef}
            role="log"
            aria-label={ADK_THREAD_ARIA}
            className={cn('mx-auto flex min-h-full w-full min-w-0 max-w-[720px] flex-1 flex-col pb-8 pt-6', THREAD_GUTTER)}
          >
            {header}
            {SampleBanner && <SampleBanner />}
            {startIndex > 0 && (
              <div className="mb-6 flex justify-center">
                <button
                  id="adk-thread-load-earlier"
                  type="button"
                  onClick={loadEarlier}
                  className={cn(
                    'relative inline-flex h-8 items-center gap-1.5 rounded-full bg-ui-surface-dim px-3 body-small text-ui-on-surface focus:outline-none',
                    ACC_CARD_STATE_LAYER,
                    FOCUS_RING,
                  )}
                >
                  <Icon size={16}>arrow_upward</Icon>
                  <span>{adkThreadShowEarlier(startIndex)}</span>
                </button>
              </div>
            )}
            {visibleTurns.map((turn, ti) => {
              const absoluteIndex = startIndex + ti;
              const isPrependedHistory = absoluteIndex < historicalCutoff;
              const turnKey = turn.key ?? turn.invocationId;
              const turnEvents = eventsByTurnKey?.get(turnKey);
              if (turnView && app && events && turnEvents) {
                const TurnViewComponent = turnView.Component;
                let stitchedRunMs: number | undefined;
                if (runMs) {
                  const invIds = new Set<string>();
                  for (const ev of turnEvents) {
                    if (ev.invocationId) invIds.add(ev.invocationId);
                  }
                  if (invIds.size === 0) invIds.add(turn.invocationId);
                  let sum = 0;
                  let found = false;
                  for (const invId of invIds) {
                    const ms = runMs.get(invId);
                    if (ms !== undefined) {
                      sum += ms;
                      found = true;
                    }
                  }
                  if (found) stitchedRunMs = sum;
                }
                const section = (
                  <section key={turnKey} aria-label={turn.user?.text} className={ti > 0 ? 'mt-8' : undefined}>
                    {turn.user && (
                      <ItemEntry>
                        <UnitBody
                          unit={turn.user}
                          selectedEventId={selectedEventId}
                          onInspect={onInspect}
                          onOpenMessage={onOpenMessage}
                          onRespond={onRespond}
                          onResolvePause={onResolvePause}
                        />
                      </ItemEntry>
                    )}
                    <TurnViewComponent
                      app={app}
                      envId={envId}
                      invocationId={turn.invocationId}
                      turnKey={turnKey}
                      events={turnEvents}
                      sessionEvents={events}
                      running={turn.running}
                      rootAgent={rootAgent}
                      runMs={stitchedRunMs}
                      selectedEventId={selectedEventId}
                      onInspect={onInspect}
                      onOpenMessage={onOpenMessage}
                      onRespond={onRespond}
                      onResolvePause={onResolvePause}
                      highlightedCapability={highlightedCapability}
                      onSelectCapability={onSelectCapability}
                      sessionState={sessionState}
                      onOpenSession={onOpenSession}
                      actionBar={
                        <TurnActionBar
                          turn={turn}
                          onInspect={onInspect}
                          onViewGraph={onViewGraph}
                          onViewTrace={onViewTrace}
                        />
                      }
                    />
                  </section>
                );
                return isPrependedHistory ? (
                  <ItemEntryEnterContext.Provider key={turnKey} value={false}>
                    {section}
                  </ItemEntryEnterContext.Provider>
                ) : (
                  section
                );
              }
              const units = turn.units;
              const last = units[units.length - 1];
              const waiting = turn.running && (!last || last.kind === 'user' || (last.kind !== 'text' && last.kind !== 'thought'));
              const section = (
                <section key={turnKey} aria-label={turn.user?.text} className={ti > 0 ? 'mt-8' : undefined}>
                  {units.map((unit, i) => (
                    <ItemEntry key={unit.id} className={gapBefore(units[i - 1], unit)}>
                      <UnitBody
                        unit={unit}
                        selectedEventId={selectedEventId}
                        onInspect={onInspect}
                        onOpenMessage={onOpenMessage}
                        onRespond={onRespond}
                        onResolvePause={onResolvePause}
                      />
                    </ItemEntry>
                  ))}
                  {waiting && (
                    <ItemEntry className={last?.kind === 'user' ? 'mt-8' : 'mt-1'}>
                      <WorkingMarker />
                    </ItemEntry>
                  )}
                  {!turn.running && turn.replyText && (
                    // The UI kit action bar sits 20px under the reply (its top padding); 16px gap + 4px.
                    <ItemEntry className="mt-4 pt-1">
                      <TurnActions
                        turn={turn}
                        rootAgent={rootAgent}
                        ms={runMs?.get(turn.invocationId)}
                        onInspect={onInspect}
                        onViewGraph={onViewGraph}
                        onViewTrace={onViewTrace}
                      />
                    </ItemEntry>
                  )}
                </section>
              );
              return isPrependedHistory ? (
                <ItemEntryEnterContext.Provider key={turnKey} value={false}>
                  {section}
                </ItemEntryEnterContext.Provider>
              ) : (
                section
              );
            })}
            {trailing}
          </div>
        </div>
      </Scrollbar>

      {/* UI kit jump-to-latest: 36px round, surface fill, on-surface-low hairline, on the thread's center line. */}
      <div
        className={cn(
          'pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-center transition-[opacity,transform] ease-standard-decelerate motion-reduce:transition-none',
          insetClassName,
          showJump ? 'translate-y-0 scale-100 opacity-100 duration-short4' : 'translate-y-2 scale-95 opacity-0 duration-short3',
        )}
      >
        {/* Icon-only, so it names itself in the kit tooltip, never a native `title`. */}
        <Tooltip content={ACC_BUTTON_JUMP_TO_LATEST} disabled={!showJump}>
          <IconButton
            id="adk-jump-to-latest"
            variant="bright"
            size="ui-small"
            className={cn('border border-ui-on-surface-low !bg-ui-surface', showJump && 'pointer-events-auto')}
            tabIndex={showJump ? 0 : -1}
            aria-hidden={!showJump}
            aria-label={ACC_BUTTON_JUMP_TO_LATEST}
            onClick={jumpToLatest}
          >
            <Icon size={ACC_ACTION_GLYPH}>arrow_downward</Icon>
          </IconButton>
        </Tooltip>
      </div>
    </div>
  );
};

/**
 * Thread skeleton while a previous session loads:
 * matches the thread's 720px column with static right-aligned prompt bubble frames and full-width reply
 * lines so only the bones glint and no loading words appear on screen.
 */
export const ThreadLoadingSkeleton: React.FC<{ insetClassName?: string }> = ({ insetClassName = CHAT_INSET_X }) => (
  <div
    id="adk-session-loading"
    role="status"
    aria-label={ADK_SESSION_LOADING}
    className={cn('flex h-full min-h-0 flex-col', insetClassName)}
  >
    <span className="sr-only">{ADK_SESSION_LOADING}</span>
    <div className={cn('mx-auto flex w-full max-w-[720px] flex-1 flex-col pb-8 pt-6', THREAD_GUTTER)}>
      <div className="flex justify-end">
        <div className={cn(PROMPT_BUBBLE, 'w-[56%]')}>
          <SkeletonLine width="84%" className={CHAT_TEXT} />
        </div>
      </div>
      <div className="mt-8">
        <SkeletonLines widths={[94, 86, 62]} className={CHAT_TEXT} />
      </div>
      <div className="mt-8 flex justify-end">
        <div className={cn(PROMPT_BUBBLE, 'w-[42%]')}>
          <SkeletonLine width="78%" delay={120} className={CHAT_TEXT} />
        </div>
      </div>
      <div className="mt-8">
        <SkeletonLines widths={[88, 72]} className={CHAT_TEXT} />
      </div>
    </div>
  </div>
);
