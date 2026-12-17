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

import { useState, useEffect } from 'react';
import { Attachment, MAX_TEXTAREA_HEIGHT_PX } from './PromptInputUtils';

interface UsePromptInputHeightProps {
    prompt: string;
    attachments: Attachment[];
    loading: boolean;
    isExpanded: boolean;
    textareaRef: React.RefObject<HTMLTextAreaElement | null>;
    rootRef: React.RefObject<HTMLDivElement | null>;
}

export const usePromptInputHeight = ({
    prompt,
    attachments,
    loading,
    isExpanded,
    textareaRef,
    rootRef,
}: UsePromptInputHeightProps) => {
    const [showExpandButton, setShowExpandButton] = useState(false);
    const [containerHeight, setContainerHeight] = useState<number | string>(
        118
    );

    const updateHeight = () => {
        const textarea = textareaRef.current;
        const root = rootRef.current;
        if (textarea && root) {
            const isAutoHeight = textarea.style.height === 'auto';
            if (!isAutoHeight) {
                textarea.style.height = 'auto';
            }
            const scrollHeight = textarea.scrollHeight;
            
            const computedStyle = getComputedStyle(textarea);
            const lineHeight = parseFloat(computedStyle.lineHeight) || 24;
            const paddingTop = parseFloat(computedStyle.paddingTop) || 1;
            const paddingBottom = parseFloat(computedStyle.paddingBottom) || 0;
            const contentHeight = scrollHeight - paddingTop - paddingBottom;
            const lines = prompt === '' ? 0 : Math.round(contentHeight / lineHeight);

            const shouldShowButtonBasedOnLines = lines >= 3;

            if (scrollHeight > MAX_TEXTAREA_HEIGHT_PX) {
                textarea.style.height = `${MAX_TEXTAREA_HEIGHT_PX}px`;
                setShowExpandButton(true);
            } else {
                textarea.style.height = `${scrollHeight}px`;
                setShowExpandButton(shouldShowButtonBasedOnLines);
            }

            const isEmpty = !prompt && attachments.length === 0 && !loading;

            if (isExpanded) {
                setContainerHeight('80vh');
            } else if (isEmpty) {
                setContainerHeight(118);
            } else {
                // Temporarily set height to auto so scrollHeight reflects the
                // natural content height.  With overflow:hidden, scrollHeight
                // returns max(content, clientHeight) — so when Framer Motion's
                // animated height exceeds the content (e.g. after removing an
                // attachment), we'd read the stale animated value instead of
                // the smaller content height, preventing the container from
                // ever shrinking.
                const prevHeight = root.style.height;
                root.style.height = 'auto';
                const h = root.scrollHeight;
                root.style.height = prevHeight;
                if (h > 0) {
                    setContainerHeight(h);
                }
            }
        }
    };

    useEffect(() => {
        const root = rootRef.current;
        if (!root) return;

        let rafId: number | null = null;
        const observer = new ResizeObserver(() => {
            if (rafId !== null) cancelAnimationFrame(rafId);
            rafId = requestAnimationFrame(() => {
                rafId = null;
                updateHeight();
            });
        });

        observer.observe(root);
        return () => {
            if (rafId !== null) cancelAnimationFrame(rafId);
            observer.disconnect();
        };
    }, [prompt, isExpanded, attachments.length]);

    useEffect(() => {
        updateHeight();
    }, [prompt, isExpanded, attachments.length]);

    return { showExpandButton, containerHeight };
};
