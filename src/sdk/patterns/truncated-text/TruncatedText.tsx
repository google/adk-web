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

// Text that fits (Design spec: "Make sure the text doesn't clip out of the hover tooltip.
// This should be hardened and avoided in the future"). One owner for text cut with an ellipsis: one line that ends in
// an ellipsis when its column runs short, its whole value in the kit tooltip only while it is cut (a Tab stop then),
// never a native `title`, which the browser draws outside the page's styles. The kit tooltip breaks an unbroken run (an
// image digest, a path, a URL) inside its frame, so the whole value never runs past the tip's edge.
//
// The component is the kit's `TruncatedText` (`ui/shared/table/TruncatedText.tsx`): it draws the kit `Tooltip`, and the
// kit may not import this tier, so the code lives there and this file is the SDK's door to it. Import it from here.

import type React from 'react';
import { TruncatedText as KitTruncatedText, type TruncatedTextProps } from '../../../ui/shared/table/TruncatedText.tsx';

export type { TruncatedTextProps };

/**
 * Cut text: `text` on one line with an ellipsis; while cut, the kit tooltip holds `tip ?? text` and the span is a Tab
 * stop (`focusable={false}` in a row that is its own Tab stop; `open` while that row has focus, for its main text).
 */
export const TruncatedText: React.FC<TruncatedTextProps> = KitTruncatedText;

/** The pattern's name on its root (`data-sdk-pattern`), the cut text's span. */
export const TRUNCATED_TEXT_PATTERN = 'truncated-text';

/** The class the kit tooltip's popup carries so that its text breaks inside the frame. */
export const TOOLTIP_TEXT_WRAP = '[overflow-wrap:anywhere]';
