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
 * The Overview's Owner section: on someone
 * else's agent only, who owns it, their team, and Email at the row's end. The hub has no owner field yet (an
 * `owner` and `team` on `agents-list/v1` rows), so the owner is a row's `Owner` detail (`ACC_SCALE_DETAIL_OWNER`, a
 * sample fleet's GAP field); a row with none draws no section, and neither does an agent the session's person owns.
 * The body is one row in the UI kit person lockup (a 32px avatar 12px from the name over one Body S line), in its
 * section card.
 */
import React, { useEffect, useState } from 'react';
import { Avatar } from '../../../ui/foundation/Avatar.tsx';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { ACC_CARD_TITLE } from '../../../ui/shared/card.ts';
import { SectionCard } from '../../../ui/shared/calm/SectionCard.tsx';
import { ACC_META } from '../../../ui/shared/calm/calm.ts';
import type { AgentRow } from '../../../hub/index.ts';
import { useCloudStatus } from '../../../platform/core/state.ts';
import { Section } from '../../../platform/shared/PageFrame.tsx';
import { rowDetail } from '../../../platform/metrics/fleetKpis.ts';
import {
  ACC_O28P_CHAT,
  ACC_O28P_CHAT_COPIED,
  ACC_O28P_CHAT_HINT,
  ACC_O28P_EMAIL_HINT,
  ACC_OVERVIEW_OWNER_EMAIL,
  accAgentOwnerRole,
  ACC_OVERVIEW_SECTION_OWNER,
  ACC_SCALE_DETAIL_OWNER,
  ACC_SCALE_DETAIL_TEAM,
  ACC_SCALE_OWNER_YOU,
  accOverviewOwnerMailSubject,
} from '../../../copy.ts';

const ID = 'agent-owner';
const GOOGLE_CHAT_URL = 'https://chat.google.com/';

/** The owner and team the agent's rows name, from the first row that has an Owner detail; null with none. */
export function ownerOf(rows: readonly AgentRow[]): { owner: string; team?: string } | null {
  for (const r of rows) {
    const owner = rowDetail(r, [ACC_SCALE_DETAIL_OWNER])?.trim();
    if (owner) return { owner, team: rowDetail(r, [ACC_SCALE_DETAIL_TEAM]) };
  }
  return null;
}

/** Whether the owner is someone else: not "You" and not the session's email (case-insensitive). */
export const isSomeoneElse = (owner: string, me: string | undefined) =>
  owner !== ACC_SCALE_OWNER_YOU && owner.toLowerCase() !== (me ?? '').toLowerCase();

export const AgentOwnerSection: React.FC<{ agent: string; rows: readonly AgentRow[]; delay: number }> = ({ agent, rows, delay }) => {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(t);
  }, [copied]);
  const found = ownerOf(rows);
  const cloud = useCloudStatus({ enabled: !!found });
  // Wait for the session, so your own agent never flashes someone's section.
  if (!found || cloud.isPending || !isSomeoneElse(found.owner, cloud.data?.account ?? undefined)) return null;
  const canEmail = found.owner.includes('@');
  const mail = canEmail ? `mailto:${found.owner}?subject=${encodeURIComponent(accOverviewOwnerMailSubject(agent))}` : '';
  return (
    <Section id={ID} title={ACC_OVERVIEW_SECTION_OWNER} delay={delay}>
      <SectionCard id={`${ID}-card`}>
        <div data-agent-owner="" className="flex min-w-0 items-center gap-3">
          {/* The name beside it says who, so the avatar adds no words of its own. */}
          <span data-agent-owner-avatar="" className="flex shrink-0">
            <Avatar alt={found.owner} size={32} decorative />
          </span>
          <span className="flex min-w-0 flex-col">
            <span data-agent-owner-name="" className={ACC_CARD_TITLE}>
              {found.owner}
            </span>
            {found.team && (
              <span data-agent-owner-role="" className={ACC_META}>
                {accAgentOwnerRole(found.team)}
              </span>
            )}
          </span>
          {canEmail && (
            <>
              <div data-owner-contact="" className="-me-2.5 ms-auto flex shrink-0 items-center">
                <HeaderIconButton
                  id={`${ID}-chat`}
                  icon={copied ? 'check' : 'chat'}
                  label={ACC_O28P_CHAT}
                  tooltip={copied ? ACC_O28P_CHAT_COPIED : ACC_O28P_CHAT_HINT}
                  href={GOOGLE_CHAT_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    void Promise.resolve(navigator.clipboard?.writeText(found.owner)).catch(() => undefined);
                    setCopied(true);
                  }}
                />
                <HeaderIconButton
                  id={`${ID}-email`}
                  icon="mail"
                  label={ACC_OVERVIEW_OWNER_EMAIL}
                  tooltip={ACC_O28P_EMAIL_HINT}
                  href={mail}
                  target="_blank"
                  rel="noopener noreferrer"
                />
              </div>
              <span role="status" className="sr-only">
                {copied ? ACC_O28P_CHAT_COPIED : ''}
              </span>
            </>
          )}
        </div>
      </SectionCard>
    </Section>
  );
};
