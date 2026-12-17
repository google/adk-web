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

import React, { useEffect, useRef, useState } from 'react';
import { SDK_GALLERY_RTL } from '../../../copy/sdk.ts';
import {
  SDK_DEMO_SOUND_CARDS,
  SDK_DEMO_SOUND_HINT,
  SDK_DEMO_SOUND_ITEMS,
  SDK_DEMO_SOUND_NONE,
  SDK_DEMO_SOUND_PRESETS,
  SDK_DEMO_SOUND_PREVIEW,
  SDK_DEMO_SOUND_SECTION,
  SDK_DEMO_SOUND_TITLE,
  sdkDemoSoundGrip,
  sdkDemoSoundLast,
  sdkDemoSoundMoved,
} from '../../../copy/sdkSound.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { isRTL } from '../../core/kernel/env.ts';
import { isComposing } from '../../core/kernel/events.ts';
import type { InputSource } from '../../core/kernel/inputSource.ts';
import { useGestureFeedback } from '../../react/useGestureFeedback.ts';
import { GESTURE_SOUND_CHOICES, GESTURE_SOUND_DEFAULT, gestureSoundLabel, type GestureSoundChoice } from '../../sound/gestureSound.ts';
import type { SdkDemo } from '../registry.ts';

type CardKey = keyof typeof SDK_DEMO_SOUND_ITEMS;
const START = Object.keys(SDK_DEMO_SOUND_ITEMS) as CardKey[];
/** ACC's drag slop: a press becomes a drag after 6px. */
const SLOP_PX = 6;

const TOGGLE =
  'h-8 rounded-full border border-ui-on-surface-low px-3 body-small text-ui-on-surface-variant transition-colors duration-150 hover:bg-ui-state-hover aria-pressed:bg-ui-surface-dim aria-pressed:text-ui-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const ACTION =
  'h-8 rounded-full bg-ui-surface-dim px-3 body-small text-ui-on-surface transition-colors duration-150 hover:bg-ui-state-hover disabled:text-ui-on-surface-variant focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const CARD =
  'flex h-16 w-32 items-center justify-between gap-1 rounded-medium border border-ui-on-surface-low bg-ui-surface-bright ps-3 pe-1 body-medium text-ui-on-surface transition-colors duration-150 data-[dragging]:bg-ui-surface-dim';
const GRIP =
  'flex h-9 w-9 shrink-0 cursor-grab touch-none items-center justify-center rounded-full text-ui-on-surface transition-colors duration-150 hover:bg-ui-state-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';

interface Drag {
  key: CardKey;
  pointerId: number;
  x: number;
  y: number;
  started: boolean;
  from: CardKey[];
  source: InputSource;
  target: 'card' | 'section';
  stop: () => void;
}

const sourceOfPointer = (type: string): InputSource => (type === 'touch' ? 'touch' : type === 'pen' ? 'pen' : 'mouse');

/** Pick a preset, then drag a card by its grip: lift, a nudge per card pushed aside, landing; arrow keys stay silent. */
const GestureSoundDemo: React.FC = () => {
  const [choice, setChoice] = useState<GestureSoundChoice>(GESTURE_SOUND_DEFAULT);
  const [section, setSection] = useState(false);
  const [rtl, setRtl] = useState(false);
  const [order, setOrder] = useState<CardKey[]>(START);
  const [dragging, setDragging] = useState<CardKey | null>(null);
  const [last, setLast] = useState<string>(SDK_DEMO_SOUND_NONE);
  const [moved, setMoved] = useState('');
  const drag = useRef<Drag | null>(null);
  const list = useRef<HTMLUListElement | null>(null);
  const target = section ? 'section' : 'card';
  const feedback = useGestureFeedback({
    preset: choice,
    onCue: (cue, played) => setLast(sdkDemoSoundLast(cue.phase, cue.target, played)),
  });

  /** Where the held card belongs: the number of other cards whose centre lies before the pointer. */
  const slotAt = (x: number, key: CardKey): number => {
    const items = [...(list.current?.querySelectorAll<HTMLElement>('[data-sdk-demo-card]') ?? [])];
    const flip = list.current ? isRTL(list.current) : false;
    return items.filter((el) => {
      if (el.dataset.sdkDemoCard === key) return false;
      const rect = el.getBoundingClientRect();
      const centre = rect.left + rect.width / 2;
      return flip ? centre > x : centre < x;
    }).length;
  };

  const place = (key: CardKey, slot: number) => {
    setOrder((current) => {
      const rest = current.filter((item) => item !== key);
      rest.splice(Math.max(0, Math.min(rest.length, slot)), 0, key);
      return rest;
    });
  };

  // A drag listens on the window in capture, as ACC's reorder lists do: the held card's node moves in the DOM as the
  // order changes, which would drop a pointer capture on its grip.
  const onPointerDown = (key: CardKey) => (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || drag.current) return;
    event.preventDefault();
    const held: Drag = {
      key,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      started: false,
      from: order,
      source: sourceOfPointer(event.pointerType),
      target,
      stop: () => {},
    };
    const indexNow = () => [...(list.current?.querySelectorAll<HTMLElement>('[data-sdk-demo-card]') ?? [])].findIndex((el) => el.dataset.sdkDemoCard === key);
    const move = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== held.pointerId) return;
      if (!held.started) {
        if (Math.hypot(moveEvent.clientX - held.x, moveEvent.clientY - held.y) < SLOP_PX) return;
        held.started = true;
        setDragging(key);
        feedback.cue({ phase: 'trigger', target: held.target, source: held.source });
      }
      const slot = slotAt(moveEvent.clientX, key);
      if (slot !== indexNow()) {
        place(key, slot);
        feedback.cue({ phase: 'nudge', target: held.target, source: held.source });
      }
    };
    const end = (phase: 'rest' | 'cancel') => {
      held.stop();
      drag.current = null;
      setDragging(null);
      if (!held.started) return;
      if (phase === 'cancel') setOrder(held.from);
      feedback.cue({ phase, target: held.target, source: held.source });
    };
    const up = (upEvent: PointerEvent) => upEvent.pointerId === held.pointerId && end('rest');
    const cancel = (cancelEvent: PointerEvent) => cancelEvent.pointerId === held.pointerId && end('cancel');
    // Escape puts the card back wherever focus is (a pointer press on the grip does not move focus).
    const escape = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key !== 'Escape' || isComposing(keyEvent)) return;
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      end('cancel');
    };
    const capture = { capture: true };
    window.addEventListener('pointermove', move, capture);
    window.addEventListener('pointerup', up, capture);
    window.addEventListener('pointercancel', cancel, capture);
    window.addEventListener('keydown', escape, capture);
    held.stop = () => {
      window.removeEventListener('pointermove', move, capture);
      window.removeEventListener('pointerup', up, capture);
      window.removeEventListener('pointercancel', cancel, capture);
      window.removeEventListener('keydown', escape, capture);
    };
    drag.current = held;
  };

  // Leaving mid-drag removes the window listeners.
  useEffect(() => () => drag.current?.stop(), []);

  const onKeyDown = (key: CardKey) => (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (isComposing(event.nativeEvent)) return;
    const flip = isRTL(event.currentTarget);
    const step = event.key === 'ArrowRight' ? (flip ? -1 : 1) : event.key === 'ArrowLeft' ? (flip ? 1 : -1) : 0;
    if (!step) return;
    event.preventDefault();
    const index = order.indexOf(key);
    const next = Math.max(0, Math.min(order.length - 1, index + step));
    if (next === index) return;
    place(key, next);
    setMoved(sdkDemoSoundMoved(SDK_DEMO_SOUND_ITEMS[key], next + 1, order.length));
    // A keyboard move tells the feedback too; it stays silent, and the readout says so.
    feedback.cue({ phase: 'nudge', target, source: 'keyboard' });
  };

  return (
    <div className="flex flex-col gap-4" data-sdk-part="gesture-sound-demo">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={SDK_DEMO_SOUND_PRESETS}>
        {GESTURE_SOUND_CHOICES.map((option) => (
          <button
            key={option}
            type="button"
            className={TOGGLE}
            aria-pressed={choice === option}
            data-sdk-demo-preset={option}
            onClick={() => {
              setChoice(option);
              if (option !== 'off') feedback.preview(option);
            }}
          >
            {gestureSoundLabel(option)}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={TOGGLE} aria-pressed={section} onClick={() => setSection((on) => !on)}>
          {SDK_DEMO_SOUND_SECTION}
        </button>
        <button type="button" className={TOGGLE} aria-pressed={rtl} onClick={() => setRtl((on) => !on)}>
          {SDK_GALLERY_RTL}
        </button>
        <button type="button" className={ACTION} disabled={choice === 'off'} onClick={() => feedback.preview()}>
          {SDK_DEMO_SOUND_PREVIEW}
        </button>
      </div>
      <p id="sdk-demo-sound-hint" className="body-small text-ui-on-surface-variant">
        {SDK_DEMO_SOUND_HINT}
      </p>
      <ul
        ref={list}
        aria-label={SDK_DEMO_SOUND_CARDS}
        dir={rtl ? 'rtl' : 'ltr'}
        className="m-0 flex list-none flex-wrap gap-1 p-0"
        data-sdk-part="gesture-sound-demo-cards"
        {...feedback.primeProps()}
      >
        {order.map((key) => (
          <li key={key} className={CARD} data-sdk-demo-card={key} data-dragging={dragging === key ? '' : undefined}>
            <span>{SDK_DEMO_SOUND_ITEMS[key]}</span>
            <button
              type="button"
              className={GRIP}
              aria-label={sdkDemoSoundGrip(SDK_DEMO_SOUND_ITEMS[key])}
              aria-describedby="sdk-demo-sound-hint"
              data-sdk-demo-grip={key}
              onPointerDown={onPointerDown(key)}
              onKeyDown={onKeyDown(key)}
            >
              <Icon size={20} aria-hidden>
                drag_indicator
              </Icon>
            </button>
          </li>
        ))}
      </ul>
      <p className="body-small text-ui-on-surface-variant" data-sdk-part="gesture-sound-demo-last">
        {last}
      </p>
      <p className="sr-only" aria-live="polite">
        {moved}
      </p>
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'gesture-sound',
  kind: 'behavior',
  family: 'sound',
  title: SDK_DEMO_SOUND_TITLE,
  helpers: ['createGestureFeedback', 'useGestureFeedback', 'previewGestureSound', 'playGestureSound'],
  Component: GestureSoundDemo,
};
