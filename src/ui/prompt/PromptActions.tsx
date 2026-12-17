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

/* eslint-disable react-hooks/refs --
 * react-hooks/refs: reads refs during render intentionally (menu anchors that exist only once a popover is open, and `?? lastXRef.current` fallbacks that retain a subject through an exit animation). react-hooks/refs is a React-Compiler readiness diagnostic; the compiler is not enabled in this build.
 */
import React from 'react';
import { cn } from './PromptInputUtils';
import { Tooltip } from '../tooltip/Tooltip.tsx';
import { IconButton, type IconButtonProps } from '../actions/IconButton.tsx';
import { Icon } from '../../styles/Icons.tsx';
import { Menu as GeMenu } from '../menu/Menu.tsx';
import { ARIA_USE_MICROPHONE, BUTTON_ADD, TOOLTIP_CLOSE } from '../../copy.ts';

// ── Composer control ────────────────────────────────────────────────────────────

/**
 * Every icon control in the chat box (the "+", Send, the microphone, the Playground's live camera): the kit icon button
 * at its `composer` size, 42px with the 24px glyph (composer-from-design-layer.md: "42px controls 11px from the box's
 * edges"). The glyph's size and weight come from the button and the Icon ramp, so a call site passes an `<Icon>` with
 * no size and no `!h-`/`!w-` class.
 */
export const ComposerIconButton = React.forwardRef<HTMLButtonElement | HTMLElement, Omit<IconButtonProps, 'size'>>(
    (props, ref) => <IconButton ref={ref} {...props} size="composer" />,
);
ComposerIconButton.displayName = 'ComposerIconButton';

// ── Add Button ──────────────────────────────────────────────────────────────────

interface AddButtonProps {
    disabled?: boolean;
    loading?: boolean;
    onClick: (e: React.MouseEvent<HTMLElement>) => void;
    menuAnchor: HTMLElement | null;
    onMenuClose: () => void;
    onUploadFileClick: () => void;
    buttonClassName?: string;
    /** The menu's rows; the menu keeps its shell and the "+"/"×" button. */
    addMenu: AddMenuOverride;
}

/** A page-specific "+" menu (e.g. the model Playground's inputs). */
export interface AddMenuOverride {
    /** The menu's rows. `upload` opens the composer's file picker and closes the menu. */
    content: (actions: { close: () => void; upload: () => void }) => React.ReactNode;
    /** Width class for the menu (default `w-[248px]`). */
    widthClassName?: string;
    /**
     * Classes for the menu panel in place of the Gemini Enterprise shell (its 20px corner,
     * padding and `shadow-elevation-1`), e.g. the UI kit panel `ACC_MENU_PANEL_CLASS`.
     * Overrides `widthClassName`.
     */
    className?: string;
}

/**
 * The composer's "+". The default Gemini Enterprise menu (uploads, agents, skills, connected apps, tools) left
 * with the Nov 10 cleanup: every host passes its own rows (`addMenu`).
 */
export const AddButton: React.FC<AddButtonProps> = ({
    disabled,
    loading,
    onClick,
    menuAnchor,
    onMenuClose,
    onUploadFileClick,
    buttonClassName,
    addMenu,
}) => {
    const isMenuOpen = Boolean(menuAnchor);
    const label = BUTTON_ADD;

    return (
    <>
        <div className="inline-flex">
        <Tooltip content={isMenuOpen ? TOOLTIP_CLOSE : label}>
            <ComposerIconButton
                variant="on-surface"
                selected={isMenuOpen}
                onClick={isMenuOpen ? onMenuClose : onClick}
                aria-label={isMenuOpen ? TOOLTIP_CLOSE : label}
                className={cn(buttonClassName)}
                disabled={disabled || loading}
            >
                {/* Single "+" glyph that rotates 45° so it becomes an "×" when
                    the menu is open — one continuous element, no glyph swap. */}
                <Icon
                    rounded
                    className={cn(
                        'transition-transform duration-short4 ease-emphasized',
                        isMenuOpen && 'rotate-45',
                    )}
                >
                    add_2
                </Icon>
            </ComposerIconButton>
        </Tooltip>
        </div>
        <GeMenu 
            anchorEl={menuAnchor} 
            open={Boolean(menuAnchor)} 
            onClose={onMenuClose}
            anchorInteractive
            className={addMenu.className ?? cn('!p-2 !rounded-large-increased select-none !overflow-visible !shadow-elevation-1', addMenu.widthClassName ?? 'w-[248px]')}
            style={{ backgroundColor: 'var(--sys-color-surface-bright)' }}
        >
            {addMenu.content({ close: onMenuClose, upload: () => { onUploadFileClick(); onMenuClose(); } })}
        </GeMenu>
    </>
    );
};

// ── Send Button ─────────────────────────────────────────────────────────────────

interface SendButtonProps {
    loading?: boolean;
    disabled?: boolean;
    /** Why Send can't go yet: the disabled fill, this reason as the tooltip, and no send on a click. */
    blockedReason?: string;
    onSend: () => void;
    onCancel?: () => void;
    buttonClassName?: string;
}

export const SendButton: React.FC<SendButtonProps> = ({
    loading,
    disabled,
    blockedReason,
    onSend,
    onCancel,
    buttonClassName,
}) => {
    // `aria-disabled`, not `disabled`: a disabled button can't take focus, so its tooltip could never say why.
    const blocked = !loading && !disabled && !!blockedReason;
    return (
    <Tooltip content={loading ? 'Stop' : blocked ? blockedReason : 'Submit'}>
        <ComposerIconButton
            variant="accent"
            className={cn(buttonClassName, blocked && '!bg-ui-state-disabled cursor-default no-state-layer')}
            onClick={loading ? onCancel : blocked ? undefined : onSend}
            aria-label={loading ? 'Stop generation' : 'Send prompt'}
            aria-disabled={blocked || undefined}
            disabled={loading ? !onCancel : disabled}
        >
            <Icon rounded className={cn('filled-icon', blocked && 'opacity-[0.38]')}>{loading ? 'stop' : 'arrow_upward'}</Icon>
        </ComposerIconButton>
    </Tooltip>
    );
};

// ── Mic Button ──────────────────────────────────────────────────────────────────

interface MicButtonProps {
    disabled?: boolean;
    buttonClassName?: string;
}

export const MicButton: React.FC<MicButtonProps> = ({
    disabled,
    buttonClassName,
}) => (
    <Tooltip content={ARIA_USE_MICROPHONE}>
        <ComposerIconButton
            variant="on-surface"
            aria-label={ARIA_USE_MICROPHONE}
            className={cn(buttonClassName)}
            disabled={disabled}
        >
            <Icon rounded className="outline-icon">mic</Icon>
        </ComposerIconButton>
    </Tooltip>
);
