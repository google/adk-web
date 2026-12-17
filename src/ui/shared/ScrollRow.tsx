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
import { cn } from '../../lib/utils.ts';

/**
 * A row that scrolls sideways inside its column when its content is wider: tab and segmented rows, the
 * lifecycle bar. The native scrollbar is hidden, as the canvas TabStrip's. Content that fits draws as before.
 * `innerClassName` sizes the content box (default: as wide as its content, at least the column).
 */
export const ScrollRow: React.FC<{ children: React.ReactNode; className?: string; innerClassName?: string }> = ({
  children,
  className,
  innerClassName = 'w-max min-w-full',
}) => (
  <div className={cn('min-w-0 max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden', className)}>
    <div className={innerClassName}>{children}</div>
  </div>
);
