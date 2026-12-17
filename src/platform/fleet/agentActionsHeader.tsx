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

/**
 * An extension row's actions in a page header: the one its extension marks primary is the header's filled
 * button, the rest are rows in the header's More menu under "Actions". An extension agent's Overview, a fleet's page
 * (the Fleet page filtered to it) and an extension's entry (its actions for that entry, `withActions`) draw them so.
 */
import React from 'react';
import { Button } from '../../ui/foundation/Button.tsx';
import { SkeletonBone } from '../../ui/feedback/Skeleton.tsx';
import type { MoreMenuItem } from '../../ui/shared/MoreMenu.tsx';
import type { AgentActionSpec } from '../../hub/index.ts';
import type { AgentActionRunner } from './AgentActions.tsx';
import { ACC_OVERVIEW_EXT_ACTIONS, ADK_FLEET_ACTIONS_LOADING } from '../../copy.ts';

/**
 * Where the primary button goes while the list loads: a bone of the button's size and shape (its
 * glint inside it), so the header doesn't move when the button arrives.
 */
const ActionPlaceholder: React.FC<{ id: string }> = ({ id }) => (
  <span id={`${id}-primary-placeholder`} aria-hidden data-action-placeholder="" className="block">
    <SkeletonBone width={112} height={36} className="block" />
  </span>
);

/**
 * The header's primary button (`<id>-primary`), a placeholder in its place while the list loads, and the More rows
 * (`<id>-action-<action>`) for `runner`'s actions.
 */
export function agentActionsHeader(runner: AgentActionRunner, id: string): { primary: React.ReactNode; more: MoreMenuItem[] } {
  const { primary } = runner;
  // Every row leads with a glyph, so its text lines up with About's. While the list loads, one row of bones holds the
  // place, never words.
  const actionItems: MoreMenuItem[] =
    runner.status === 'loading'
      ? [{ id: `${id}-actions-loading`, label: ADK_FLEET_ACTIONS_LOADING, loading: true, disabled: true, onSelect: () => undefined }]
      : runner.actions
          .filter((action) => action !== primary)
          .map((action) => ({
            id: `${id}-action-${action.id}`,
            label: action.title,
            icon: actionIcon(action),
            disabled: runner.running !== null,
            onSelect: () => runner.choose(action),
          }));
  const more: MoreMenuItem[] = actionItems.length
    ? [{ type: 'header', id: `${id}-actions-header`, label: ACC_OVERVIEW_EXT_ACTIONS }, ...actionItems]
    : [];
  return {
    primary: runner.status === 'loading' ? <ActionPlaceholder id={id} /> : primary && (
      <Button id={`${id}-primary`} variant="accent" size="ui-small" disabled={runner.running !== null} onClick={() => runner.choose(primary)}>
        {primary.title}
      </Button>
    ),
    more,
  };
}

/** ACC's glyph for each word a hook may name (`icon`): the hook never sends a glyph. */
const ICON_GLYPH: Record<NonNullable<AgentActionSpec['icon']>, string> = {
  open: 'open_in_new',
  add: 'add',
  start: 'play_arrow',
  pause: 'pause_circle',
  stop: 'stop_circle',
  update: 'upgrade',
  end: 'delete',
  edit: 'edit',
  approve: 'check_circle',
  note: 'edit_note',
};

/** An action's glyph from what the hook says it does: its `icon`, else a link, an ending or anything else. */
export const actionIcon = (action: AgentActionSpec): string =>
  (action.icon && Object.hasOwn(ICON_GLYPH, action.icon) ? ICON_GLYPH[action.icon] : undefined) ??
  (action.result === 'url' ? 'open_in_new' : action.result === 'info' ? 'terminal' : action.destructive ? 'stop_circle' : 'bolt');
