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
 * ⌘K Command bar (Oct 22, problem 7 option A; R8). Opens over the page on ⌘K or the top-bar search button.
 * Powered by the unified search engine (`useUnifiedSearch`) shared with Home search.
 * The footer's copy buttons and keys carry the highlighted result's URL and its real `agents-cli` twin.
 *
 * Keyboard: ↑ ↓ move, Enter goes, Tab on an agent narrows the scope to it, Backspace in an empty field widens it,
 * ⌘C copies the link, ⌘⇧C copies the command, Esc clears then closes.
 */
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { motion, useReducedMotion, type TargetAndTransition } from 'framer-motion';
import { Icon } from '../../styles/Icons.tsx';
import { cn } from '../../lib/utils.ts';
import { isComposing } from '../../sdk/core/kernel/events.ts';
import { handleEnterKey } from '../../sdk/core/text/enterKey.ts';
import { ACC_ELEVATION, ACC_FLOAT_SURFACE } from '../../ui/shared/elevation.ts';
import { ACC_EASE_GLIDE } from '../../ui/shared/motion.ts';
import { STATUS_TONE_INK } from '../fleet/index.ts';
import {
  ACC_ASK_BAR_ALL_AGENTS,
  ACC_ASK_BAR_CLOSE,
  ACC_ASK_BAR_COPIED_COMMAND,
  ACC_ASK_BAR_COPIED_LINK,
  ACC_ASK_BAR_COPY_COMMAND,
  ACC_ASK_BAR_COPY_LINK,
  ACC_ASK_BAR_HINT_GO,
  ACC_ASK_BAR_HINT_NARROW,
  ACC_ASK_BAR_LABEL,
  ACC_ASK_BAR_PLACEHOLDER,
  ACC_ASK_BAR_READ_HINT,
  ACC_ASK_BAR_SCOPE_REMOVE,
  ACC_ASK_KEY_CLOSE,
  ACC_ASK_KEY_COPY_COMMAND,
  ACC_ASK_KEY_COPY_LINK,
  ACC_ASK_KEY_GO,
  ACC_ASK_KEY_NARROW,
  ACC_ASK_NOTHING_HIGHLIGHTED,
  ACC_ASK_READ_AS,
  accAskBarAnnounce,
  accAskBarNoMatch,
  accAskBarScope,
} from '../../copy.ts';
import { Tooltip } from '../../ui/tooltip/Tooltip.tsx';
import { DIALOG_EXIT_FEEDBACK } from '../../ui/overlays/Dialog.tsx';
import { dialogPreset } from '../../sdk/core/popups/presets.ts';
import { usePopup } from '../../sdk/react/usePopup.ts';
import { type AskResult } from './askResolver.ts';
import { askReadText } from './AskReadAs.tsx';
import { useAskHref } from './useAskGo.ts';
import type { SearchTrailingStatus, UnifiedSearchItem } from './unifiedSearch.ts';
import { useUnifiedSearch } from './useUnifiedSearch.ts';

/** Over a scrim the bar is an overlay: glow 2 replaces the float's glow 1 (UI kit elevation level 2 on top of the page). */
const ACC_OVERLAY_GLOW = `!${ACC_ELEVATION.overlay}`;

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Clipboard blocked (an insecure origin, a test): the text stays selectable in the footer.
  }
}

function statusInkClass(tone: SearchTrailingStatus['tone']): string {
  if (tone === 'error') return STATUS_TONE_INK.error;
  if (tone === 'warning') return STATUS_TONE_INK.warning;
  return 'text-ui-on-surface-variant';
}

/**
 * A key cap: Body S in a hairline pill, hidden from assistive tech (the shortcut is in the control's name).
 * Uses `ring-1 ring-inset` so cardSurface's full-border guard keeps hairlines strictly on listed controls.
 */
const AskKey: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <kbd
    aria-hidden
    className="inline-flex h-5 min-w-5 items-center justify-center rounded-extra-small px-1 font-google-flex body-small text-ui-on-surface-variant ring-1 ring-inset ring-ui-on-surface-low"
  >
    {children}
  </kbd>
);

/** The UI kit dialog scrim: black at 20% in light, 32% in dark. */
const ACC_ASK_SCRIM = 'bg-ui-black/20 dark:bg-ui-black/[0.32]';

interface AccCommandBarProps {
  open: boolean;
  onClose: () => void;
  /** Words to start from (`openAccCommandBar(text)`). */
  initialText?: string;
}

const BAR_ENTER: TargetAndTransition = { opacity: 1, transition: { duration: 0.15, ease: 'linear' } };
const BAR_EXIT: TargetAndTransition = { opacity: 0, transition: { duration: 0.1, ease: 'linear' } };

/** Props for the bar's dialog element, from the SDK popup that owns it. */
type ContentProps = (user: Record<string, unknown>) => Record<string, unknown>;

/**
 * The command bar, a modal on the SDK popup (`dialogPreset`): the field takes focus as it opens, Tab stays inside, the
 * page behind is inert and does not scroll, a press on the scrim or Escape closes it (the field's own Escape clears its
 * text first), and focus goes back to what had it as the exit starts. The fade is unchanged.
 */
export const CommandBar: React.FC<AccCommandBarProps> = ({ open, onClose, initialText }) => {
  const reduceMotion = useReducedMotion();
  const popup = usePopup(dialogPreset, {
    open,
    onOpenChange: (next) => {
      if (!next) onClose();
    },
    exit: 'external',
    // The field carries `data-sdk-autofocus`.
    initialFocus: 'auto',
    feedback: DIALOG_EXIT_FEEDBACK,
  });
  const presence = popup.api.presence;
  const closing = popup.phase === 'closing';
  const closingRef = useRef(closing);
  useEffect(() => {
    closingRef.current = closing;
  });
  if (!popup.mounted) return null;
  return (
    <motion.div
      className="fixed inset-0 z-[30000] flex justify-center px-6 pt-[12vh]"
      // Leaving, it takes no pointer: the page is live again at once (review wave3-xfamily XH-13).
      style={closing ? { pointerEvents: 'none' } : undefined}
      data-state={closing ? 'closing' : 'open'}
      initial={{ opacity: 0 }}
      animate={closing ? BAR_EXIT : BAR_ENTER}
      onAnimationComplete={() => {
        if (closingRef.current) presence.done();
      }}
    >
      {/* A press on the scrim is a press outside the bar: the SDK layer closes it at the press. */}
      <div aria-hidden className={cn('absolute inset-0', ACC_ASK_SCRIM)} data-acc-ask-scrim />
      <motion.div
        className="relative h-fit w-full max-w-[640px]"
        initial={reduceMotion ? false : { transform: 'scale(0.98)' }}
        animate={{
          transform: 'scale(1)',
          transition: { duration: 0.15, ease: ACC_EASE_GLIDE },
        }}
      >
        <CommandBarPanel
          onClose={onClose}
          initialText={initialText}
          content={(user) => popup.props('content', undefined, user)}
        />
      </motion.div>
    </motion.div>
  );
};

const CommandBarPanel: React.FC<
  Pick<AccCommandBarProps, 'onClose' | 'initialText'> & { content: ContentProps }
> = ({ onClose, initialText, content }) => {
  const uid = useId().replace(/:/g, '');
  const ID = `acc-ask-bar-${uid}`;
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [text, setText] = useState(initialText ?? '');
  const [scopeOverride, setScopeOverride] = useState<string | null | undefined>(undefined);
  const search = useUnifiedSearch({ scopeOverride, query: text });
  const href = useAskHref();
  const [active, setActive] = useState(0);

  const editText = (next: string) => {
    setText(next);
    setActive(0);
  };
  const editScope = (next: string | null | undefined) => {
    setScopeOverride(next);
    setActive(0);
  };
  const [copied, setCopied] = useState<'link' | 'command' | null>(null);
  const [announce, setAnnounce] = useState('');
  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(null), 1600);
    return () => window.clearTimeout(t);
  }, [copied]);

  const flat = search.flatItems;
  const activeIndex = flat.length > 0 ? Math.min(active, flat.length - 1) : 0;
  const current = flat.length > 0 ? flat[activeIndex] : undefined;
  const currentResult =
    current?.askResult && (current.askResult.path || current.askResult.copyOnly) ? current.askResult : null;
  const optionId = useCallback((i: number) => `${ID}-opt-${i}`, [ID]);

  useEffect(() => {
    listRef.current?.querySelector(`#${optionId(active)}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active, optionId]);

  useEffect(() => {
    if (!search.resolution) return;
    const resolution = search.resolution;
    const t = window.setTimeout(
      () =>
        setAnnounce(
          flat.length
            ? accAskBarAnnounce(flat.length, flat[0].title)
            : resolution.results.length
              ? accAskBarAnnounce(resolution.results.length, resolution.results[0].title)
              : accAskBarNoMatch(text.trim()),
        ),
      400,
    );
    return () => window.clearTimeout(t);
  }, [search.resolution, flat, text]);

  const copy = useCallback(
    (what: 'link' | 'command', r: AskResult | null) => {
      if (!r) return;
      if (what === 'command' && !r.cli) return;
      void copyText(what === 'link' ? href(r.path) : r.cli);
      setCopied(what);
      setAnnounce(what === 'link' ? ACC_ASK_BAR_COPIED_LINK : ACC_ASK_BAR_COPIED_COMMAND);
    },
    [href],
  );

  const activate = (item: UnifiedSearchItem | undefined) => {
    if (!item) return;
    if (item.askResult?.copyOnly) {
      copy('command', item.askResult);
      return;
    }
    search.activateItem(item, { onClose, onResetQuery: () => editText('') });
  };

  const canNarrowCurrent = Boolean(
    current &&
      current.kind === 'agent' &&
      current.agent &&
      search.askCtx.realAgents.includes(current.agent),
  );

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // While an input method composes, its arrows, Enter, Escape and Backspace pick and edit the candidate.
    if (isComposing(e)) return;
    const n = flat.length;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (n) setActive((a) => (a + 1) % n);
        return;
      case 'ArrowUp':
        e.preventDefault();
        if (n) setActive((a) => (a - 1 + n) % n);
        return;
      case 'Enter':
        handleEnterKey(e, {
          policy: 'command',
          submit: () => activate(current),
          alternate: () => activate(current),
        });
        return;
      case 'Tab':
        if (!e.shiftKey && canNarrowCurrent && current?.agent) {
          e.preventDefault();
          editScope(current.agent);
          editText('');
        }
        return;
      case 'Backspace':
        if (!text && search.scope) {
          e.preventDefault();
          editScope(null);
        }
        return;
      case 'Escape':
        e.preventDefault();
        e.stopPropagation();
        if (text) editText('');
        else onClose();
        return;
      case 'c':
      case 'C':
        if ((e.metaKey || e.ctrlKey) && e.shiftKey && currentResult?.cli) {
          e.preventDefault();
          copy('command', currentResult);
        } else if (
          (e.metaKey || e.ctrlKey) &&
          !e.shiftKey &&
          inputRef.current?.selectionStart === inputRef.current?.selectionEnd &&
          currentResult?.path
        ) {
          e.preventDefault();
          copy('link', currentResult);
        }
        return;
    }
  };

  const indexOf = new Map(flat.map((r, i) => [r.id, i]));
  return (
    <div
      {...content({
        'aria-label': ACC_ASK_BAR_LABEL,
        id: ID,
        'data-acc-command-bar': '',
        className: cn('flex max-h-[76vh] flex-col overflow-hidden rounded-large-max', ACC_FLOAT_SURFACE, ACC_OVERLAY_GLOW),
        'data-o22-mark': 'ask-a-1',
      })}
    >
      <div className="flex h-14 shrink-0 items-center gap-2 pl-4 pr-3">
        <Icon size={20} className="shrink-0 text-ui-on-surface-variant" aria-hidden>
          search
        </Icon>
        {search.scope && (
          <span
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-ui-surface-dim pl-3 pr-1 body-medium text-ui-on-surface"
            data-o22-mark="ask-a-2"
          >
            {accAskBarScope(search.scope)}
            {/* Icon-only, so it names itself in the kit tooltip. */}
            <Tooltip content={ACC_ASK_BAR_SCOPE_REMOVE}>
              <button
                type="button"
                id={`${ID}-scope-remove`}
                tabIndex={-1}
                aria-label={ACC_ASK_BAR_SCOPE_REMOVE}
                onClick={() => {
                  editScope(null);
                  inputRef.current?.focus();
                }}
                className="relative ui-state-layer flex size-5 items-center justify-center rounded-full text-ui-on-surface"
              >
                <Icon size={16} aria-hidden>
                  close
                </Icon>
              </button>
            </Tooltip>
          </span>
        )}
        {/* The field takes focus as the bar opens (`data-sdk-autofocus`), and keeps its own Escape, which clears the text and
            then closes the bar (`data-sdk-own-escape`). */}
        <input
          ref={inputRef}
          id={`${ID}-input`}
          data-sdk-autofocus=""
          data-sdk-own-escape=""
          role="combobox"
          aria-expanded="true"
          aria-controls={`${ID}-list`}
          aria-autocomplete="list"
          aria-activedescendant={flat.length ? optionId(activeIndex) : undefined}
          aria-label={
            search.scope
              ? `${ACC_ASK_BAR_LABEL}, ${accAskBarScope(search.scope)}`
              : `${ACC_ASK_BAR_LABEL}, ${ACC_ASK_BAR_ALL_AGENTS}`
          }
          aria-describedby={`${ID}-read`}
          value={text}
          onChange={(e) => editText(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={ACC_ASK_BAR_PLACEHOLDER}
          spellCheck={false}
          autoComplete="off"
          enterKeyHint="go"
          className="h-full min-w-0 flex-1 bg-transparent body-large text-ui-on-surface outline-none placeholder:text-ui-on-surface-variant"
        />
        <button
          type="button"
          id={`${ID}-close`}
          tabIndex={-1}
          onClick={onClose}
          aria-label={ACC_ASK_BAR_CLOSE}
          className="relative ui-state-layer flex h-7 items-center rounded-full px-1"
        >
          <AskKey>{ACC_ASK_KEY_CLOSE}</AskKey>
        </button>
      </div>

      <p id={`${ID}-read`} className="sr-only">
        {search.resolution && search.resolution.read.length > 0
          ? `${ACC_ASK_READ_AS}: ${askReadText(search.resolution.read)}`
          : ACC_ASK_BAR_READ_HINT}
      </p>

      <div className="h-px shrink-0 bg-ui-on-surface-low" />

      <div
        ref={listRef}
        id={`${ID}-list`}
        role="listbox"
        aria-label={ACC_ASK_BAR_LABEL}
        className="scroll-thin min-h-0 flex-1 overflow-y-auto py-2"
      >
        {flat.length === 0 && search.resolution && (
          <p className="px-4 py-6 text-center body-medium text-ui-on-surface-variant">
            {accAskBarNoMatch(text.trim())}
          </p>
        )}
        {search.sections.map((section, sectionIdx) => (
          <React.Fragment key={section.id}>
            {sectionIdx > 0 && !section.showLabel && <div className="my-1 h-px bg-ui-on-surface-low" />}
            <div
              role="group"
              aria-labelledby={section.showLabel ? `${ID}-g-${section.id}` : undefined}
              aria-label={section.showLabel ? undefined : section.label}
              className="pb-1"
            >
              {section.showLabel && (
                <div
                  id={`${ID}-g-${section.id}`}
                  role="presentation"
                  className="flex h-8 items-center px-4 body-small text-ui-on-surface-variant"
                >
                  {section.label}
                </div>
              )}
              {section.items.map((item) => {
                const i = indexOf.get(item.id)!;
                const selected = i === activeIndex;
                return (
                  <div
                    key={item.id}
                    id={optionId(i)}
                    role="option"
                    aria-selected={selected}
                    onPointerMove={() => !selected && setActive(i)}
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => activate(item)}
                    className={cn(
                      'mx-2 flex cursor-pointer items-center gap-3 rounded-medium px-2',
                      item.subtitle ? 'min-h-12 py-1' : 'min-h-9 py-1',
                      selected && 'bg-ui-state-hover',
                    )}
                    data-o22-mark={i === 0 && section.id === 'go' ? 'ask-a-4' : i === 0 ? 'c-ask-1' : undefined}
                  >
                    <Icon size={20} className="shrink-0 text-ui-on-surface" aria-hidden>
                      {item.icon}
                    </Icon>
                    <span
                      className="flex min-w-0 flex-1 flex-col"
                      data-o22-mark={i === 0 && section.id === 'go' ? 'c-ask-1' : undefined}
                    >
                      <span className="truncate body-medium text-ui-on-surface">{item.title}</span>
                      {item.subtitle && (
                        <span className="truncate body-small text-ui-on-surface-variant">{item.subtitle}</span>
                      )}
                    </span>
                    {item.trailingStatus && (
                      <span className={cn('shrink-0 body-small', statusInkClass(item.trailingStatus.tone))}>
                        {item.trailingStatus.text}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </React.Fragment>
        ))}
      </div>

      <div
        className="flex h-12 shrink-0 items-center gap-4 border-t border-ui-on-surface-low pl-4 pr-2 body-small text-ui-on-surface-variant"
        data-o22-mark="ask-a-5"
      >
        <span className="flex min-w-0 flex-1 items-center gap-4" data-o22-mark="c-ask-2">
          <span className="inline-flex items-center gap-1.5">
            <AskKey>{ACC_ASK_KEY_GO}</AskKey> {ACC_ASK_BAR_HINT_GO}
          </span>
          {canNarrowCurrent && (
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <AskKey>{ACC_ASK_KEY_NARROW}</AskKey> <span className="truncate">{ACC_ASK_BAR_HINT_NARROW}</span>
            </span>
          )}
        </span>
        <span className="flex shrink-0 items-center">
          <FooterCopy
            id={`${ID}-link`}
            icon="link"
            label={ACC_ASK_BAR_COPY_LINK}
            keyCap={ACC_ASK_KEY_COPY_LINK}
            value={currentResult?.path ?? ''}
            copied={copied === 'link'}
            onCopy={() => copy('link', currentResult)}
            mark="c-ask-3"
          />
          <FooterCopy
            id={`${ID}-cli`}
            icon="terminal"
            label={ACC_ASK_BAR_COPY_COMMAND}
            keyCap={ACC_ASK_KEY_COPY_COMMAND}
            value={currentResult?.cli ? `$ ${currentResult.cli}` : ''}
            copied={copied === 'command'}
            onCopy={() => copy('command', currentResult)}
            mark="c-ask-4"
          />
        </span>
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {announce}
      </p>
    </div>
  );
};

const FooterCopy: React.FC<{
  id: string;
  buttonId?: string;
  icon: string | React.ReactElement<{ size?: number }>;
  label: string;
  keyCap: string;
  value: string;
  copied: boolean;
  onCopy: () => void;
  mark: string;
  className?: string;
}> = ({ id, buttonId, icon, label, keyCap, value, copied, onCopy, mark, className }) => (
  <>
    <Tooltip
      placement="top"
      content={
        <span className="flex flex-col gap-0.5">
          <span className="inline-flex items-center gap-1.5">
            <span>{label}</span>
            <kbd className="rounded-extra-small bg-ui-on-surface-low px-1.5 py-0.5 label-small text-ui-on-surface">{keyCap}</kbd>
          </span>
          <span className="font-google-code [overflow-wrap:anywhere]">{value || ACC_ASK_NOTHING_HIGHLIGHTED}</span>
        </span>
      }
    >
      <span className="flex">
        <button
          type="button"
          id={buttonId ?? `${id}-copy`}
          disabled={!value}
          onClick={onCopy}
          aria-label={label}
          aria-describedby={id}
          data-o22-mark={mark}
          className={cn(
            'relative ui-state-layer flex size-9 shrink-0 items-center justify-center rounded-full text-ui-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface disabled:opacity-40',
            className,
          )}
        >
          {typeof icon === 'string' ? (
            <Icon size={20} aria-hidden>
              {copied ? 'check' : icon}
            </Icon>
          ) : (
            React.cloneElement(icon, { size: 20 })
          )}
        </button>
      </span>
    </Tooltip>
    <code id={id} className="sr-only">
      {value}
    </code>
  </>
);
