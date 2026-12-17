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
import {
  SDK_DEMO_COMPOSER_CAMERA,
  SDK_DEMO_COMPOSER_PLACEHOLDER,
  SDK_DEMO_COMPOSER_TITLE,
  SDK_DEMO_COMPOSER_UPLOAD,
} from '../../../copy/sdkS2Frame.ts';
import { PromptInput } from '../../../ui/prompt/PromptInput.tsx';
import { ComposerIconButton, type AddMenuOverride } from '../../../ui/prompt/PromptActions.tsx';
import { MenuItem } from '../../../ui/menu/MenuItem.tsx';
import { Icon } from '../../../styles/Icons.tsx';
import { Tooltip } from '../../../ui/tooltip/Tooltip.tsx';
import { ACC_COMPOSER } from '../../../ui/shared/composer.ts';
import type { SdkDemo } from '../registry.ts';

const ADD_MENU: AddMenuOverride = {
  widthClassName: 'w-[280px]',
  content: ({ upload }) => <MenuItem id="sdk-demo-composer-upload" headline={SDK_DEMO_COMPOSER_UPLOAD} leadingSymbol="upload" onClick={upload} />,
};

/**
 * The chat box's icon controls, 42px with the 24px glyph, 11px from the box's edges (`composer-from-design-layer.md`):
 * the "+", Send and the microphone come with `PromptInput`; a host's own control (here a camera) is a
 * `ComposerIconButton`, with an `<Icon>` that has no size. At rest, then disabled.
 */
const ComposerControlsDemo: React.FC = () => {
  const [on, setOn] = React.useState(false);
  const camera = (
    <Tooltip content={SDK_DEMO_COMPOSER_CAMERA}>
      <ComposerIconButton id="sdk-demo-composer-camera" variant="on-surface" selected={on} aria-label={SDK_DEMO_COMPOSER_CAMERA} aria-pressed={on} onClick={() => setOn(!on)}>
        <Icon rounded className="outline-icon">
          {on ? 'videocam' : 'videocam_off'}
        </Icon>
      </ComposerIconButton>
    </Tooltip>
  );
  return (
    <div className="flex flex-col gap-6">
      <PromptInput {...ACC_COMPOSER} addMenu={ADD_MENU} trailingAccessory={camera} placeholder={SDK_DEMO_COMPOSER_PLACEHOLDER} onSubmit={() => {}} />
      <PromptInput {...ACC_COMPOSER} addMenu={ADD_MENU} disabled placeholder={SDK_DEMO_COMPOSER_PLACEHOLDER} onSubmit={() => {}} />
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'composer-controls',
  kind: 'pattern',
  family: 'composer',
  title: SDK_DEMO_COMPOSER_TITLE,
  helpers: ['ComposerIconButton', 'PromptInput', 'ACC_COMPOSER'],
  Component: ComposerControlsDemo,
};
