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
import { EmptyStateIllustration, type EmptyAction } from '../../../ui/shared/illustration/EmptyStateIllustration.tsx';
import type { SceneName } from '../../../ui/shared/illustration/scenes.tsx';
import { ACC_EMPTY_WRITE_PROMPT } from '../../../copy.ts';

/** Focuses the Playground composer input when an empty canvas tab invites sending a prompt. */
export const focusPlaygroundComposer = (): void => {
  const input = document.querySelector<HTMLElement>('[data-composer] textarea, [data-composer] input');
  input?.focus();
};

/**
 * A canvas tab with nothing to show yet: section-scope illustrated empty
 * state with header, body, and a streamlined action, optically centered in the tab body.
 */
export const CanvasEmpty: React.FC<{
  id: string;
  scene: SceneName;
  title: string;
  body: string;
  action?: EmptyAction;
}> = ({ id, scene, title, body, action }) => (
  <div className="flex flex-1 flex-col items-center justify-center px-4 pb-[8%]">
    <EmptyStateIllustration
      id={id}
      scope="section"
      scene={scene}
      title={title}
      body={body}
      action={action ?? { label: ACC_EMPTY_WRITE_PROMPT, onClick: focusPlaygroundComposer }}
    />
  </div>
);
