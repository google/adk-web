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
import { useNestedInBlock } from '../../ui/shared/motion.ts';
import type { EmptyScope, EmptyVariant } from '../../ui/shared/illustration/EmptyStateIllustration.tsx';
import type { SceneName } from '../../ui/shared/illustration/scenes.tsx';
import { EmptyState as EmptyStatePattern } from '../../sdk/patterns/empty-state/EmptyState.tsx';
import { CommandRow } from './CommandRow.tsx';
import { ADK_CONTENT_DELAY } from './pageTiming.ts';

export type EmptyStateProps = {
  id: string;
  scene: SceneName;
  scope: EmptyScope;
  title: string;
  body: React.ReactNode;
  variant?: EmptyVariant;
  nested?: boolean;
} & (
  | { action: { label: string; onClick: () => void; accent?: boolean; ariaLabel?: string }; command?: never; commandLabel?: never; slot?: never }
  | { command: string; commandLabel?: string; action?: never; slot?: never }
  // An element, never null: every empty state has exactly one call to action.
  | { slot: React.ReactElement; action?: never; command?: never; commandLabel?: never }
);

/**
 * A page or section with nothing to show: no card, fill or border; the
 * scene, the header (`title`), concise body content (`body`), and one actionable CTA (`action`, `command`, or `slot`),
 * centred as one streamlined block on the page's ground (or compact horizontal `variant="banner"` inline). The adapter
 * of the SDK's `empty-state` pattern (`src/sdk/patterns/empty-state/`): it adds the page timeline's entrance and the
 * Copy command pill.
 */
export const EmptyState: React.FC<EmptyStateProps> = ({ id, scene, scope, title, body, variant, action, slot, command, commandLabel, nested }) => {
  const enter = useNestedInBlock(nested) ? undefined : ADK_CONTENT_DELAY;
  if (action) {
    return <EmptyStatePattern id={id} scope={scope} scene={scene} title={title} body={body} variant={variant} action={action} enter={enter} />;
  }
  const cta = slot ?? <CommandRow id={`${id}-command`} command={command ?? ''} label={commandLabel} className="w-fit max-w-[min(100%,580px)]" />;
  return <EmptyStatePattern id={id} scope={scope} scene={scene} title={title} body={body} variant={variant} slot={cta} enter={enter} />;
};
