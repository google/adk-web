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

// The expanded view's buttons: the header's 36px round tools and the tab toolbars' 32px icons.
// There is no leading collapse square: the header's ✕ goes back to the panel.
import React from 'react';
import { cn } from '../../../lib/utils.ts';
import { HeaderIconButton, type HeaderIconButtonProps } from '../HeaderIconButton.tsx';

/**
 * Icon-only controls in the tab toolbars: the panel size (32px
 * button, 18px glyph in full ink).
 */
export const PanelIconButton: React.FC<Omit<HeaderIconButtonProps, 'size'>> = (props) => (
  <HeaderIconButton {...props} size="panel" />
);

/** The header's tools: the shared 36px round button, in on-surface ink as the reference draws them. */
export const HeaderToolButton: React.FC<Omit<HeaderIconButtonProps, 'size'>> = ({ className, ...props }) => (
  <HeaderIconButton {...props} className={cn('!text-ui-on-surface', className)} />
);
