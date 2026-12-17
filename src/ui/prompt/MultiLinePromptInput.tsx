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

import React from 'react';
import { cn, Attachment } from './PromptInputUtils';
import { AttachmentList } from '../foundation/attachments/AttachmentList';
import { AddButton, SendButton, MicButton, type AddMenuOverride } from './PromptActions';
import { IconButton } from '../actions/IconButton.tsx';
import { Tooltip } from '../tooltip/Tooltip.tsx';
import { Icon } from '../../styles/Icons.tsx';
import { ARIA_AGENT_PROMPT_INPUT, PLACEHOLDER_ASK_AGENT, TOOLTIP_COLLAPSE, TOOLTIP_EXPAND } from '../../copy.ts';

interface MultiLinePromptInputProps {
    disabled?: boolean;
    loading?: boolean;
    placeholder?: string;
    prompt: string;
    attachments: Attachment[];
    handleRemoveAttachment: (id: string) => void;
    handleAddClick: (e: React.MouseEvent<HTMLElement>) => void;
    addMenuAnchor: HTMLElement | null;
    setAddMenuAnchor: (el: HTMLElement | null) => void;
    handleUploadFileClick: () => void;
    /** The "+" menu's rows (see `AddButton`). Without it there is no "+". */
    addMenu?: AddMenuOverride;
    isExpanded?: boolean;
    setIsExpanded: (expanded: boolean) => void;
    showExpandButton?: boolean;
    /** Never render the expand/collapse button (see PromptInput `hideExpandButton`). */
    hideExpandButton?: boolean;
    isMounted: boolean;
    onCancel?: () => void;
    handleSend: () => void;
    textareaRef: React.RefObject<HTMLTextAreaElement | null>;
    handleInput: () => void;
    handleKeyDownInternal: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
    /** Where the field's text starts: 16px, or the card's 24px (see PromptInput `fieldInset`). */
    fieldInset?: 'default' | 'card';
    /** Drop the mic. */
    hideMic?: boolean;
    /** Why Send can't go yet (see PromptInput `submitDisabled`). */
    submitDisabled?: string;
    /** A host's control in the action row, before the mic (see PromptInput `trailingAccessory`). */
    trailingAccessory?: React.ReactNode;
}

export const MultiLinePromptInput: React.FC<MultiLinePromptInputProps> = ({
    disabled,
    loading,
    placeholder,
    prompt,
    attachments,
    handleRemoveAttachment,
    handleAddClick,
    addMenuAnchor,
    setAddMenuAnchor,
    handleUploadFileClick,
    addMenu,
    isExpanded,
    setIsExpanded,
    showExpandButton,
    hideExpandButton = false,
    isMounted,
    onCancel,
    handleSend,
    textareaRef,
    handleInput,
    handleKeyDownInternal,
    fieldInset = 'default',
    hideMic = false,
    submitDisabled,
    trailingAccessory,
}) => {
    return (
        <>
            {/* Content Area */}
            <div
                className={cn(
                    "relative flex-1 flex flex-col transition-opacity duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]",
                    isExpanded && "overflow-hidden",
                    "pt-[21px] pb-[61px]",
                    fieldInset === 'card' ? "px-6" : "px-4",
                )}
                style={{
                    transition: isMounted ? 'padding-top 400ms cubic-bezier(0.2, 0, 0, 1)' : 'none'
                }}
            >
                {attachments.length > 0 && (
                    <div className="mb-3">
                        <AttachmentList attachments={attachments} size="desktop" onRemoveAttachment={handleRemoveAttachment} animateIn />
                    </div>
                )}

                {/* Input row with expand button */}
                <div
                    className={cn(
                        "relative flex w-full items-start",
                        isExpanded && "flex-1 min-h-0"
                    )}
                >
                    {/* Text input container */}
                    <div
                        className={cn(
                            "relative flex-1",
                            isExpanded && "flex flex-col h-full",
                        )}
                    >
                        <textarea
                            ref={textareaRef}
                            value={prompt}
                            onInput={handleInput}
                            onKeyDown={handleKeyDownInternal}
                            placeholder={placeholder || PLACEHOLDER_ASK_AGENT}
                            rows={1}
                            disabled={disabled}
                            className={cn(
                                "w-full bg-transparent resize-none outline-none body-large antialiased prompt-input-single-line",
                                // Without the expand button, capped text scrolls in place.
                                hideExpandButton ? "overflow-y-auto overflow-x-hidden scroll-thin" : "overflow-hidden",
                            )}
                            aria-label={ARIA_AGENT_PROMPT_INPUT}
                            style={{
                                fontFamily: '"Google Sans Flex", sans-serif',
                                whiteSpace: 'pre-wrap',
                                wordBreak: 'break-word',
                                minHeight: '24px',
                                height: '27px',
                                opacity: 1,
                                paddingTop: '1px',
                                paddingBottom: '0px',
                                paddingRight: '0px',
                                paddingLeft: '0px',
                            }}
                        />
                    </div>

                    {/* Expand/Collapse button */}
                    {!hideExpandButton && (showExpandButton || isExpanded) && (
                        <div className="absolute top-[-8px] right-[-8px]">
                            {/* Icon-only, so it names itself in the kit tooltip. */}
                            <Tooltip content={isExpanded ? TOOLTIP_COLLAPSE : TOOLTIP_EXPAND}>
                                <IconButton
                                    size="xsmall"
                                    className="!w-10 !h-10"
                                    onClick={() => setIsExpanded(!isExpanded)}
                                    aria-label={isExpanded ? "Collapse prompt input" : "Expand prompt input"}
                                >
                                    <Icon rounded>{isExpanded ? 'collapse_content' : 'expand_content'}</Icon>
                                </IconButton>
                            </Tooltip>
                        </div>
                    )}
                </div>
            </div>

            {/* Bottom Action Bar - Absolutely Positioned */}
            <div className="absolute inset-0 pointer-events-none">
                {/* Add Attachment Button */}
                {addMenu && (
                <div
                    className="absolute transition-opacity duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] pointer-events-auto z-20"
                    style={{ left: '11px', bottom: '11px' }}
                >
                    <AddButton
                        onClick={handleAddClick}
                        menuAnchor={addMenuAnchor}
                        onMenuClose={() => setAddMenuAnchor(null)}
                        onUploadFileClick={handleUploadFileClick}
                        addMenu={addMenu}
                        disabled={disabled}
                        loading={loading}
                    />
                </div>
                )}



                {/* Send/Cancel Button */}
                <div
                    className="absolute transition-opacity duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] pointer-events-auto z-20 flex items-center gap-[4px] h-[42px]"
                    style={{ right: '11px', bottom: '11px' }}
                >
                    {trailingAccessory}
                    {!loading && !hideMic && <MicButton disabled={disabled} />}
                    <SendButton
                        loading={loading}
                        disabled={disabled}
                        blockedReason={submitDisabled}
                        onSend={handleSend}
                        onCancel={onCancel}
                    />
                </div>
            </div>

        </>
    );
};
