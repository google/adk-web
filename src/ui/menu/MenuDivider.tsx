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
import { useBackpackPanelSection } from '../panels/backpackSectionContext.tsx';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

interface MenuDividerProps extends React.HTMLAttributes<HTMLDivElement> {
  /**
    * Optional custom width. Defaults to 240px as per spec but can be flexible.
    */
  width?: string | number;
  variant?: 'default' | 'spacing';
}

/**
 * A divider for menu items: 8px top/bottom, a 1px on-surface-low line on the rows' content (a
 * divider spans exactly the content). The menu pads 8px and each row 8px more: the line runs from the rows' leading
 * glyph to their trailing text, and a row's highlight reaches 8px past it, the reach every row highlight has.
 */
export const MenuDivider = React.forwardRef<HTMLDivElement, MenuDividerProps>(
  ({ className, style, width = '100%', variant = 'default', ...props }, ref) => {
    const { inSection } = useBackpackPanelSection();
    const paddingX = inSection ? 'px-5' : 'px-2';
    const isSpacing = variant === 'spacing';

    return (
      <div
        ref={ref}
        className={cn(
          isSpacing ? `py-1 ${paddingX}` : `py-2 ${paddingX}`,
          className
        )}
        style={{
          width: typeof width === 'number' ? `${width}px` : width,
          ...style
        }}
        {...props}
      >
        {!isSpacing && <div className="h-[1px] w-full bg-ui-on-surface-low" />}
      </div>
    );
  }
);

MenuDivider.displayName = 'MenuDivider';
