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
import type { AttachmentCardType } from '../foundation/attachments/AttachmentCard.tsx';

export const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

export const MAX_TEXTAREA_HEIGHT_PX = 168; // approx 7 lines

export interface Attachment {
    id: number;
    file: File;
    previewUrl?: string; // for images or video src
    posterUrl?: string; // for video poster
    label?: string;
    typeLabel?: string;
    icon?: React.ReactNode;
    /**
     * Explicit attachment card type. When set, it overrides the MIME-based
     * derivation in AttachmentList, letting an attachment render as any of the
     * product/media card types (e.g. `youtube`, `docs`, `avatar`, `shopping`).
     * When omitted, the type is derived from the file's MIME type.
     */
    cardType?: AttachmentCardType;
    /** Timecode shown on video tiles/chips (e.g. "1:03"). */
    duration?: string;
}

export const getFileTypeLabel = (file: File) => {
    const type = file.type;
    if (type === 'application/pdf') return 'PDF';
    const extension = file.name.split('.').pop()?.toUpperCase();
    return extension || 'File';
}
