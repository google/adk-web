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

import React, { useState, useRef, useLayoutEffect, useCallback } from 'react';
import { AttachmentCard, AttachmentCardType, AttachmentSize } from './AttachmentCard.tsx';
import { Attachment, getFileTypeLabel } from '../../prompt/PromptInputUtils';
import { Scrollbar } from '../Scrollbar.tsx';

/**
 * Vertical space reserved below the tiles for the horizontal scrollbar when the
 * row overflows. The Scrollbar's horizontal thumb is 8px tall and sits at
 * bottom-[2px] (see Scrollbar.tsx), so it occupies the bottom 10px of the
 * container. Add a 2px gap between the tiles and the thumb on top of that:
 *   2px (bottom offset) + 8px (thumb) + 2px (gap above thumb) = 12px.
 */
const SCROLLBAR_RESERVE_PX = 2 + 8 + 2;

interface AttachmentListProps {
    attachments: Attachment[];
    onRemoveAttachment: (id: string) => void;
    /** Tile sizing — desktop (112px) or mobile (88px). Default 'desktop'. */
    size?: AttachmentSize;
    /**
     * Horizontal alignment of the wrapped tiles. Use 'end' when the list sits
     * with a sent prompt (right-aligned bubble) so a partial last row hugs the
     * right edge; 'start' (default) for the prompt input. */
    align?: 'start' | 'end';
    /**
     * Layout of the tiles when they exceed the container width:
     *  - 'scroll' (default): a single row that scrolls horizontally, so the
     *    prompt input stays compact instead of growing taller. Uses the shared
     *    Scrollbar component.
     *  - 'wrap': tiles wrap onto multiple rows (used with a sent prompt, where
     *    vertical growth above the bubble is fine). */
    layout?: 'scroll' | 'wrap';
    /**
     * When true, each tile slides in from the left (`chip-pop-in`) as it mounts —
     * used in the composer so a newly-attached file animates in. Tiles are keyed
     * by id, so only the newly-added tile plays the entrance (existing tiles keep
     * their DOM node and don't re-animate). Off by default (e.g. sent bubbles). */
    animateIn?: boolean;
}

// Maps an Attachment to the AttachmentCard `type` that drives its anatomy.
// An explicit `cardType` wins; otherwise the type is derived from the MIME type.
function getAttachmentCardType(att: Attachment): AttachmentCardType {
    if (att.cardType) return att.cardType;
    if (att.file.type.startsWith('video/')) return 'video';
    if (att.previewUrl || att.file.type.startsWith('image/')) return 'image';
    return 'file';
}

export const AttachmentList: React.FC<AttachmentListProps> = ({
    attachments,
    onRemoveAttachment,
    size = 'desktop',
    align = 'start',
    layout = 'scroll',
    animateIn = false,
}) => {
    // Tracks whether the single-row layout overflows its container so we can
    // reserve height for the scrollbar ONLY when scrolling is actually needed.
    const rowRef = useRef<HTMLDivElement>(null);
    const [isOverflowing, setIsOverflowing] = useState(false);

    const measureOverflow = useCallback(() => {
        const row = rowRef.current;
        // The row is `w-max`, so it never overflows itself — compare its width to
        // the scrollable viewport (its parent, Scrollbar's content div).
        const viewport = row?.parentElement;
        if (!row || !viewport) return;
        setIsOverflowing(row.offsetWidth > viewport.clientWidth);
    }, []);

    useLayoutEffect(() => {
        if (layout !== 'scroll') return;
        measureOverflow();
        const row = rowRef.current;
        const viewport = row?.parentElement;
        if (!row || !viewport) return;
        const ro = new ResizeObserver(measureOverflow);
        ro.observe(row);
        ro.observe(viewport);
        return () => ro.disconnect();
    }, [layout, attachments.length, size, measureOverflow]);

    if (attachments.length === 0) return null;

    const tiles = attachments.map(att => (
        <AttachmentCard
            key={att.id}
            variant="tile"
            size={size}
            type={getAttachmentCardType(att)}
            label={att.label || att.file.name}
            typeLabel={att.typeLabel || getFileTypeLabel(att.file)}
            previewUrl={att.previewUrl}
            duration={att.duration}
            onRemove={() => onRemoveAttachment(String(att.id))}
            className={animateIn ? 'chip-pop-in' : undefined}
        />
    ));

    // Single-row horizontal scroll: keeps the prompt input compact when tiles
    // overflow the width. The shared Scrollbar shows an on-brand horizontal bar.
    // Height grows only when overflowing — reserving 2px + the 8px scrollbar
    // thumb below the tiles — so the tiles themselves never change size.
    if (layout === 'scroll') {
        return (
            <Scrollbar orientation="horizontal">
                <div
                    ref={rowRef}
                    className="flex gap-2 w-max"
                    style={{ paddingBottom: isOverflowing ? SCROLLBAR_RESERVE_PX : 0 }}
                >
                    {tiles}
                </div>
            </Scrollbar>
        );
    }

    // Multi-row wrap (used with a sent prompt bubble).
    return (
        <div className={`flex flex-wrap gap-2 ${align === 'end' ? 'justify-end' : 'justify-start'}`}>
            {tiles}
        </div>
    );
};
