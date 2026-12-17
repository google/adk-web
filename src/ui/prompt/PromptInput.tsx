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

import React, { useState, useRef, useEffect, ChangeEvent, forwardRef, useImperativeHandle } from 'react';
import { motion } from 'framer-motion';

import { duration } from '../../styles/motion-gm3.ts';
import { handleEnterKey } from '../../sdk/core/text/enterKey.ts';
import { useInputHistory } from '../../sdk/react/useInputHistory.ts';

import { usePromptInputHeight } from './usePromptInputHeight';
import { MultiLinePromptInput } from './MultiLinePromptInput';
import type { AddMenuOverride } from './PromptActions';

import { cn, Attachment } from './PromptInputUtils';

/** Where the composer keeps its earlier prompts (at most 50, newest last). */
export const COMPOSER_HISTORY_KEY = 'acc.composer.history';

/**
 * The chat box: one two-row composer (text on top, actions below). Its only hosts are the ADK New agent page and
 * the Playground, through `ACC_COMPOSER` (`views/command-center/shared/accComposer.ts`). The hero, embedded,
 * single-line, mini and Q&A variants left with the Nov 10 cleanup.
 */
export const PromptInput = forwardRef((props: {
    onSubmit?: (prompt: string, attachments: Attachment[]) => void;
    /** The "+" menu's rows. Without it the composer shows no "+". */
    addMenu?: AddMenuOverride;
    loading?: boolean;
    onCancel?: () => void;
    appearance?: 'default' | 'on-surface';
    className?: string;
    placeholder?: string;
    /**
     * Shadow of the `on-surface` appearance.
     * - `default`: the legacy two-layer drop shadow.
     * - `none`: no drop shadow, only the UI kit elevation-1 ambient halo
     *   (`shadow-ui-1`: 0 0 20px at 4% in light, 28% in dark), the Gemini
     *   Enterprise chat box.
     */
    elevation?: 'default' | 'none';
    onPromptChange?: (value: string) => void;
    value?: string;
    disabled?: boolean;
    hideMic?: boolean;
    /**
     * Where the field's text starts.
     * - `default`: 16px in.
     * - `card`: 24px in, the card inset and the "+" glyph's left edge.
     */
    fieldInset?: 'default' | 'card';
    /** Never show the expand/collapse button that appears once the text overflows. */
    hideExpandButton?: boolean;
    /**
     * Why Send can't go yet, such as a reply still running: Send keeps its place, takes the disabled fill, says this
     * in its tooltip, and neither a click nor Enter sends.
     */
    submitDisabled?: string;
    /** A host's control in the action row, before the mic, such as a live session's microphone. */
    trailingAccessory?: React.ReactNode;
}, ref: React.Ref<{ focus: () => void }>) => {
    const {
        onSubmit,
        addMenu,
        loading,
        onCancel,
        appearance = 'default',
        className,
        placeholder,
        elevation = 'default',
        onPromptChange,
        value,
        disabled = false,
        hideMic = false,
        fieldInset = 'default',
        hideExpandButton = false,
        submitDisabled,
        trailingAccessory,
    } = props;

    const [internalPrompt, setInternalPrompt] = useState('');
    const prompt = value !== undefined ? value : internalPrompt;
    // The last text the composer itself put in the field (typing, a recall, the clear after a send). A host that
    // changes `value` any other way (clears it after its own send, fills a suggestion) moves the history back to the
    // newest entry, so the next ArrowUp starts there and no recalled position outlives its text (review XG-10).
    const ownValue = useRef(prompt);
    const setPrompt = (val: string) => {
        ownValue.current = val;
        setInternalPrompt(val);
        onPromptChange?.(val);
    };
    // Earlier prompts on ArrowUp and ArrowDown at the text's first and last row, as in a terminal; ArrowDown past the
    // newest brings back the draft. Kept across reloads like the Ask bar's recents. ArrowUp recalls only while the
    // field is empty or shows a recalled prompt unchanged, so a typed draft is never replaced
    // (`recall: 'edge'` recalls over a draft too).
    const history = useInputHistory({
        value: prompt,
        onValueChange: (next, details) => {
            if (details.reason === 'input-history') setPrompt(next);
        },
        persist: { key: COMPOSER_HISTORY_KEY },
        recall: 'unedited',
        announce: true,
    });
    useEffect(() => {
        if (prompt === ownValue.current) return;
        ownValue.current = prompt;
        history.reset();
    }, [prompt, history]);
    const [isExpanded, setIsExpanded] = useState(false);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const [addMenuAnchor, setAddMenuAnchor] = useState<HTMLElement | null>(null);
    const rootRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [attachments, setAttachments] = useState<Attachment[]>([]);

    const { showExpandButton, containerHeight } = usePromptInputHeight({
        prompt,
        attachments,
        loading: loading ?? false,
        isExpanded,
        textareaRef,
        rootRef,
    });

    const [isMounted, setIsMounted] = useState(false);

    useEffect(() => {
        if (textareaRef.current) {
            const el = textareaRef.current;
            const lineHeight = 24;
            
            el.style.height = 'auto';
            const measured = Math.ceil(el.scrollHeight / lineHeight) * lineHeight;
            
            if (prompt === '') {
                el.style.height = `${lineHeight}px`;
            } else {
                el.style.height = `${measured}px`;
            }
        }
    }, [prompt]);

    const handleInput = () => {
        if (textareaRef.current) {
            setPrompt(textareaRef.current.value);
        }
    };

    const handleAddClick = (e: React.MouseEvent<HTMLElement>) => {
        setAddMenuAnchor(e.currentTarget);
    };

    useEffect(() => {
        // Small delay to ensure initial paint is complete before enabling transitions
        const timer = setTimeout(() => {
            setIsMounted(true);
        }, 100);
        return () => clearTimeout(timer);
    }, []);

    // setPrompt() already calls onPromptChange() on every value change; an effect on
    // [prompt, onPromptChange] looped when the callback identity changed on parent re-renders.

    useImperativeHandle(ref, () => ({
        focus: () => {
            textareaRef.current?.focus();
        },
    }));

    // Tracks whether the most recent prompt-state change came from a
    // successful `handleSend()` call, so the focus-restoration effect below
    // knows to run only right after a submit (not on every keystroke).
    const isSubmittedRef = useRef(false);

    // Maintain focus after thinking state ends
    const prevLoading = useRef(loading);
    useEffect(() => {
        if (prevLoading.current && !loading) {
            if (textareaRef.current) textareaRef.current.focus();
        }
        prevLoading.current = loading;
    }, [loading]);

    // Keep the composer focused immediately after the user submits a
    // prompt, so it doesn't lose focus while the agent starts responding.
    useEffect(() => {
        if (!isSubmittedRef.current) return;
        isSubmittedRef.current = false;
        const timer = setTimeout(() => {
            if (textareaRef.current) textareaRef.current.focus();
        }, 50);
        return () => clearTimeout(timer);
    }, [prompt]);

    const handleSend = () => {
        if ((!prompt.trim() && attachments.length === 0) || loading || submitDisabled) return;

        isSubmittedRef.current = true;
        history.push(prompt);
        onSubmit?.(prompt, attachments);
        setPrompt('');
        setAttachments([]);
        setIsExpanded(false);
    };

    // Enter sends (Shift+Enter is a new line), or stops a running reply; never while an input method composes, and a
    // held-down Enter sends once.
    const handleKeyDownInternal = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (history.onKeyDown(e)) return;
        handleEnterKey(e, {
            policy: 'composer',
            submit: () => (loading && !submitDisabled ? onCancel?.() : handleSend()),
        });
    };

    const handleUploadFileClick = () => {
        setAddMenuAnchor(null);
        fileInputRef.current?.click();
    };

    const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
        const files = e.target.files;
        if (!files) return;

        (Array.from(files) as File[]).forEach((file, index) => {
            if (file.type.startsWith('image/')) {
                const reader = new FileReader();
                reader.onloadend = () => {
                    setAttachments(prev => [
                        ...prev,
                        {
                            id: Date.now() + index,
                            file: file,
                            previewUrl: reader.result as string,
                        },
                    ]);
                };
                reader.readAsDataURL(file);
            } else {
                 setAttachments(prev => [
                    ...prev,
                    { id: Date.now() + index, file: file },
                 ]);
            }
        });

        if (e.target) e.target.value = '';
    };

    // AttachmentList emits the id as a string (it stringifies att.id), so compare
    // as strings to stay robust whether a number or string id is passed in.
    const handleRemoveAttachment = (idToRemove: number | string) => {
        setAttachments(prev => prev.filter(att => String(att.id) !== String(idToRemove)));
    };

    // Keep focus after adding an attachment
    useEffect(() => {
        if (attachments.length > 0) {
            if (textareaRef.current) textareaRef.current.focus();
        }
    }, [attachments.length]);

    return (
        <div className="relative w-full">
            <motion.div
                ref={rootRef}
                /* Stable hook so hosts can measure the PILL's height specifically
                   (excludes the disclaimer rendered below it), e.g. the agent
                   dock sizing the conversation card to the pill's mid-line. */
                data-composer-pill=""
                initial={false}
                // Drive height with framer-motion using a numeric pixel value:
                // `containerHeight` from usePromptInputHeight (per-keystroke
                // height tracking).
                animate={{
                    height: typeof containerHeight === 'number' ? containerHeight : 'auto',
                }}
                // Gate the height tween on isMounted (flips true ~100ms after
                // mount): the initial guess→measured height settle SNAPS instead
                // of animating, so the composer doesn't "squeeze in/out" on every
                // remount (e.g. each Chat↔Task switch). Per-keystroke height
                // changes after mount still animate, 150ms per line.
                transition={isMounted ? { duration: duration.short3 / 1000, ease: [0.2, 0, 0, 1] } : { duration: 0 }}
                className={cn(
                    "w-full transition-colors transition-shadow transition-opacity flex flex-col relative pointer-events-auto",
                    "overflow-hidden",
                    appearance === 'on-surface'
                        ? cn(
                            'transition-shadow bg-ui-surface-bright',
                            // elevation="none": no drop shadow, only the UI kit
                            // elevation-1 ambient halo (0 0 20px; 4% light, 28% dark).
                            elevation === 'none' ? 'shadow-ui-1' : ''
                        )
                        : cn('border border-transparent'),
                    !isExpanded && "min-h-[118px]",
                    "rounded-t-extra-large-increased",
                    "rounded-b-extra-large-increased",

                    className
                )}
                // elevation="none" gets its shadow from a class above (`shadow-ui-1`),
                // so it skips the inline boxShadow (inline style would win over the class).
                // The legacy elevation keeps its inline two-layer shadow.
                style={{
                    ...(appearance === 'on-surface'
                        ? (elevation === 'none'
                            ? {}
                            : { boxShadow: '0 0 20px 0 var(--sys-color-elevation-1)' })
                        : {}),
                }}
            >
                <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileChange}
                hidden
                multiple
            />

                <MultiLinePromptInput
                    fieldInset={fieldInset}
                    hideMic={hideMic}
                    disabled={disabled}
                    loading={loading}
                    placeholder={placeholder}
                    prompt={prompt}
                    attachments={attachments}
                    handleRemoveAttachment={handleRemoveAttachment}
                    handleAddClick={handleAddClick}
                    addMenuAnchor={addMenuAnchor}
                    setAddMenuAnchor={setAddMenuAnchor}
                    handleUploadFileClick={handleUploadFileClick}
                    addMenu={addMenu}
                    isExpanded={isExpanded}
                    setIsExpanded={setIsExpanded}
                    showExpandButton={showExpandButton}
                    hideExpandButton={hideExpandButton}
                    isMounted={isMounted}
                    onCancel={onCancel}
                    handleSend={handleSend}
                    handleInput={handleInput}
                    textareaRef={textareaRef}
                    handleKeyDownInternal={handleKeyDownInternal}
                    submitDisabled={submitDisabled}
                    trailingAccessory={trailingAccessory}
                />

        </motion.div>
        </div>
    );
});

PromptInput.displayName = 'PromptInput';
