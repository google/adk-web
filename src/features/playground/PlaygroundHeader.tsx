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

import React, { useLayoutEffect, useState } from 'react';
import { StatusBadge } from '../../ui/foundation/StatusBadge.tsx';
import { PageHeader } from '../../sdk/patterns/page-header/PageHeader.tsx';
import { HeaderIconButton } from '../../ui/shared/HeaderIconButton.tsx';
import type { MoreMenuItem } from '../../ui/shared/MoreMenu.tsx';
import { useCapabilities } from '../../platform/shared/capabilitiesStore.ts';
import { ADK_SESSION_GLYPH } from '../../platform/core/glyphs.ts';
import { HeaderLabel, HeaderPillIconButton, SessionPicker } from './HeaderPickers.tsx';
import type { SessionItem } from '../traces/useSessionLists.ts';
import type { ConversationSource } from './useConversation.ts';
import {
  ADK_PLAYGROUND_DEPLOY,
  ADK_PLAYGROUND_NEW_SESSION,
} from '../../copy.ts';

/** Header widths under which Deploy, then New session too, move into More. */
const HEADER_FOLD_RARE = 640;
const HEADER_FOLD_ALL = 520;

function useWidth<T extends HTMLElement>(): [(el: T | null) => void, number] {
  const [el, setEl] = useState<T | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, width];
}

export interface PlaygroundHeaderProps {
  source: ConversationSource;
  /** The current session's title, or "Current session". */
  sessionLabel: string;
  sessions: SessionItem[] | undefined;
  sessionId: string;
  onSessionChange: (id: string | null) => void;
  onSessionPickerOpenChange?: (open: boolean) => void;
  onNewSession: () => void;
  /** Whether past sessions may be picked here (local runtime only; deployed and remote chats show a static label). */
  canPickSession?: boolean;
  /** Non-empty when observing a spawned subagent session: replaces the session picker with a static label + badge. */
  subagentBadge?: string;
  onDeploy?: () => void;
  canDeploy?: boolean;
  moreItems?: MoreMenuItem[];
  panelToggle?: { open: boolean; onToggle: () => void };
}

/**
 * The Playground's header (C7): the 32px session picker where other pages put their title,
 * narrow-width action folding (Deploy < 640px, New session < 520px), deployed label
 * badge, More menu, and panel toggle. Local/archetype badges and the Sessions browser button
 * stay retired per C7.
 */
export const PlaygroundHeader: React.FC<PlaygroundHeaderProps> = ({
  source,
  sessionLabel,
  sessions,
  sessionId,
  onSessionChange,
  onSessionPickerOpenChange,
  onNewSession,
  canPickSession: canPickSessionProp,
  subagentBadge,
  onDeploy,
  canDeploy: canDeployProp,
  moreItems,
  panelToggle,
}) => {
  const caps = useCapabilities();
  const canPickSession = canPickSessionProp ?? (source.kind === 'local' && !caps.isRemote);
  const canDeploy = canDeployProp ?? caps.canWriteCloud;
  const showDeploy = canDeploy && !!onDeploy;
  const [measure, width] = useWidth<HTMLDivElement>();
  const foldRare = width > 0 && width < HEADER_FOLD_RARE;
  const foldAll = width > 0 && width < HEADER_FOLD_ALL;
  const folded: MoreMenuItem[] = [
    ...(foldAll ? [{ id: 'adk-menu-new-session', label: ADK_PLAYGROUND_NEW_SESSION, icon: 'add_2', onSelect: onNewSession }] : []),
    ...(foldRare && showDeploy ? [{ id: 'adk-menu-deploy', label: ADK_PLAYGROUND_DEPLOY, icon: 'rocket_launch', onSelect: onDeploy! }] : []),
    ...(foldAll || (foldRare && showDeploy) ? [{ type: 'divider' as const, id: 'adk-menu-folded-divider' }] : []),
  ];
  const menu = folded.length ? [...folded, ...(moreItems ?? [])] : moreItems;
  const pillNode = subagentBadge && (
    <span className="ml-1 flex shrink-0">
      <StatusBadge variant="label" label={subagentBadge} />
    </span>
  );
  return (
    <div ref={measure}>
      <PageHeader
        idPrefix="adk-playground-header"
        titleInset="control"
        title={
          <>
            {canPickSession && !subagentBadge ? (
              <SessionPicker
                label={sessionLabel}
                sessions={sessions}
                currentId={sessionId}
                onPick={onSessionChange}
                onOpenChange={onSessionPickerOpenChange}
              />
            ) : (
              <HeaderLabel
                id="adk-header-session"
                icon={subagentBadge ? 'account_tree' : ADK_SESSION_GLYPH}
                label={sessionLabel}
              />
            )}
            {pillNode}
          </>
        }
        titleActions={
          !foldAll ? (
            <HeaderPillIconButton id="adk-playground-new-session" icon="add_2" label={ADK_PLAYGROUND_NEW_SESSION} onClick={onNewSession} />
          ) : undefined
        }
        actions={
          !foldRare && showDeploy ? (
            <HeaderIconButton id="adk-playground-deploy" icon="rocket_launch" label={ADK_PLAYGROUND_DEPLOY} onClick={onDeploy!} />
          ) : undefined
        }
        moreItems={menu}
        panelToggle={panelToggle}
      />
    </div>
  );
};
