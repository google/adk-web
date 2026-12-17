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


import { useLayoutEffect, useState, useSyncExternalStore, type RefCallback } from 'react';
import { SDK_STICK_TO_BOTTOM_MESSAGES } from '../../copy/sdkLists.ts';
import { messagesOf } from '../core/kernel/messages.ts';
import { createStickToBottom, type StickToBottom, type StickToBottomOptions, type StickToBottomState } from '../core/lists/stickToBottom.ts';
import { useDestroyOnUnmount } from './useDestroyOnUnmount.ts';

export interface UseStickToBottomResult extends StickToBottomState {
  /** The scroller's callback ref. Named without `Ref` so the React compiler lint never reads the result as a ref. */
  scroller: RefCallback<HTMLElement>;
  /** Jump to latest (smooth unless motion is reduced). */
  scrollToEnd(): void;
  follow(): void;
  release(): void;
  keepPlace(): void;
  /** The Jump to latest button's label, from the copy file. */
  jumpLabel: string;
  stick: StickToBottom;
}

/**
 * Follow a log's end in React. Pass the newest turn's id as `turn`: a new one follows again and snaps to the end
 * (ACC's thread, a new user turn), and any change of `content` re-reads after commit.
 */
export function useStickToBottom(options: StickToBottomOptions & { turn?: unknown; content?: unknown } = {}): UseStickToBottomResult {
  const [kit] = useState(() => {
    let current = options;
    // A live view of the props: core reads each option when it needs it, so a new threshold, release, resume,
    // settle, onChange, feedback or messages applies without a remount. `initial` is read once, at creation.
    const live: StickToBottomOptions = {
      initial: options.initial,
      get threshold() {
        return current.threshold;
      },
      get release() {
        return current.release;
      },
      get resume() {
        return current.resume;
      },
      get settle() {
        return current.settle;
      },
      get feedback() {
        return current.feedback;
      },
      get messages() {
        return current.messages;
      },
      get announceUnseen() {
        return current.announceUnseen;
      },
      onChange: (state) => current.onChange?.(state),
    };
    const stick = createStickToBottom(live);
    let unbind: (() => void) | null = null;
    const scrollerRef: RefCallback<HTMLElement> = (el) => {
      unbind?.();
      unbind = el ? stick.bind(el) : null;
    };
    return {
      stick,
      scrollerRef,
      setOptions(next: StickToBottomOptions) {
        current = next;
      },
    };
  });
  useLayoutEffect(() => {
    kit.setOptions(options);
  });
  const { stick } = kit;
  const state = useSyncExternalStore(stick.subscribe, stick.get, stick.get);
  const { turn, content } = options;
  useLayoutEffect(() => {
    if (turn !== undefined) stick.follow();
  }, [stick, turn]);
  useLayoutEffect(() => {
    stick.check();
  }, [stick, content]);
  useDestroyOnUnmount(stick.destroy);
  return {
    ...state,
    scroller: kit.scrollerRef,
    scrollToEnd: () => stick.scrollToEnd(),
    follow: () => stick.follow(),
    release: () => stick.release(),
    keepPlace: () => stick.keepPlace(),
    jumpLabel: messagesOf(SDK_STICK_TO_BOTTOM_MESSAGES, options.messages).jumpToLatest(),
    stick,
  };
}
