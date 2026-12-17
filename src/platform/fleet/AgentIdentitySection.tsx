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
 * Identity section on the agent page:
 * renders per-agent Runs as, the shared personal Google Cloud access controls,
 * the person's Google grant (connected as, granted when, Revoke with ACC sign-out notice),
 * recent token activity, and blocked states in plain words.
 */
import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { cn } from '../../lib/utils.ts';
import { Icon } from '../../styles/Icons.tsx';
import { CODE_FONT_FAMILY } from '../../ui/code/codeFont.ts';
import { Button } from '../../ui/foundation/Button.tsx';
import type { AgentActionResult, AgentIdentityData, AgentPanelBody, AgentRow } from '../../hub/index.ts';
import { ACC_CARD_LIST, ACC_CARD_MUTED, ACC_CARD_ROW, ACC_CARD_TEXT } from '../../ui/shared/card.ts';
import { SectionCard } from '../../ui/shared/calm/SectionCard.tsx';
import { GetCodeSnippet } from '../../ui/shared/GetCodeSnippet.tsx';
import { useHubClient } from '../query/index.ts';
import { cliHintFor } from '../extensions/index.ts';
import { shortDate } from '../core/format.ts';
import { useHubHost } from '../shared/capabilitiesStore.ts';
import { FormDialog } from '../shared/fields.tsx';
import { Section, PageStatusMark, sectionDelay } from '../shared/PageFrame.tsx';
import { refreshAfterAction } from './AgentActions.tsx';
import { actionFailure } from './agentActionsModel.ts';
import { GoogleAccessControls } from './GoogleAccessControls.tsx';
import {
  accessActionParams,
  accessFromPresets,
  bucketsEnabled,
  grantCoversPresets,
  openGoogleAuthSameTab,
  presetsFromAccess,
  type GoogleAccessSelection,
} from './identityModel.ts';
import {
  ACC_GA_SUM_NONE,
  ACC_GA_SUM_RUNS_AS,
  ACC_IDENTITY_ACCESS_CARD,
  ACC_IDENTITY_CONNECTED_AS,
  ACC_IDENTITY_GRANTED_SCOPES,
  ACC_IDENTITY_GRANTED_WHEN,
  ACC_IDENTITY_GRANT_AND_SAVE,
  ACC_IDENTITY_GRANT_CARD,
  ACC_IDENTITY_LOCAL_GRANT,
  ACC_IDENTITY_LOCAL_REVOKE,
  ACC_IDENTITY_LOCAL_SECTION_LEAD,
  ACC_IDENTITY_LOCAL_STATUS,
  ACC_IDENTITY_NOT_CONNECTED,
  ACC_IDENTITY_REVOKE,
  ACC_IDENTITY_REVOKING,
  ACC_IDENTITY_REVOKE_TITLE,
  ACC_IDENTITY_RUNS_AS_CARD,
  ACC_IDENTITY_SAVE,
  ACC_IDENTITY_SAVING,
  ACC_IDENTITY_TEAM_HOSTS,
  ACC_IDENTITY_TEAM_WHO,
  ACC_IDENTITY_TOKEN_CARD,
  ACC_IDENTITY_TOKEN_EMPTY,
  BUTTON_CANCEL,
  accIdentityRevokeBody,
} from '../../copy.ts';

const ID = 'adk-agent-identity';

function formatEpoch(sec: number): string {
  const ms = sec * 1000;
  const clock = new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return `${shortDate(ms)}, ${clock}`;
}

function formatEventTime(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  const clock = new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return `${shortDate(ms)}, ${clock}`;
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

export const AgentIdentitySection: React.FC<{
  row: AgentRow;
  panel: AgentPanelBody & { identity: AgentIdentityData };
  onRefresh: () => void;
  initialNotice?: string | null;
}> = ({ row, panel, onRefresh, initialNotice }) => {
  const identity = panel.identity;
  const hub = useHubClient();
  const host = useHubHost();
  const queryClient = useQueryClient();

  const [access, setAccess] = useState<GoogleAccessSelection>(() => accessFromPresets(identity.presets));
  const [buckets, setBuckets] = useState<string[]>(() => [...identity.buckets]);
  const [synced, setSynced] = useState<{ presets: readonly string[]; buckets: readonly string[] }>(() => ({
    presets: identity.presets,
    buckets: identity.buckets,
  }));
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'error'; text: string; notice?: string } | null>(() =>
    initialNotice ? { tone: 'error', text: initialNotice } : null,
  );

  const presets = presetsFromAccess(access);
  const effectiveBuckets = bucketsEnabled(access) ? buckets : [];
  const dirty = !sameList(presets, synced.presets) || !sameList(effectiveBuckets, synced.buckets);
  if (!sameList(synced.presets, identity.presets) || !sameList(synced.buckets, identity.buckets)) {
    setSynced({ presets: identity.presets, buckets: identity.buckets });
    if (!dirty) {
      setAccess(accessFromPresets(identity.presets));
      setBuckets([...identity.buckets]);
    }
  }
  const needsRegrant = presets.length > 0 && !grantCoversPresets(identity.grant, presets, identity.preset_map);
  const canEdit =
    host === 'remote' &&
    identity.kind === 'personal' &&
    identity.is_owner &&
    identity.blocked === null;

  const save = useMutation<AgentActionResult, unknown, void>({
    mutationFn: async () =>
      hub.runAgentAction(
        row.agent,
        'google-access',
        accessActionParams(access, buckets),
        { target: row.target, fleet: row.fleet },
        undefined,
        { confirmed: false },
      ),
    onMutate: () => setFeedback(null),
    onSuccess: (result) => {
      if (result.url && result.same_tab && openGoogleAuthSameTab(result.url)) return;
      setFeedback({ tone: 'ok', text: result.message, ...(result.notice ? { notice: result.notice } : {}) });
      refreshAfterAction(queryClient, row.agent, row.fleet ?? '', false);
      onRefresh();
    },
    onError: (err) => {
      setFeedback({
        tone: 'error',
        text: actionFailure(err, { title: ACC_IDENTITY_SAVE }, row.agent).message,
      });
    },
  });

  const revoke = useMutation<AgentActionResult, unknown, void>({
    mutationFn: async () =>
      hub.runAgentAction(
        row.agent,
        'revoke-google-access',
        {},
        { target: row.target, fleet: row.fleet },
        undefined,
        { confirmed: true },
      ),
    onMutate: () => setFeedback(null),
    onSuccess: (result) => {
      setRevokeOpen(false);
      setAccess(accessFromPresets([]));
      setBuckets([]);
      setFeedback({ tone: 'ok', text: result.message, ...(result.notice ? { notice: result.notice } : {}) });
      refreshAfterAction(queryClient, row.agent, row.fleet ?? '', false);
      onRefresh();
    },
    onError: (err) => {
      setRevokeOpen(false);
      setFeedback({
        tone: 'error',
        text: actionFailure(err, { title: ACC_IDENTITY_REVOKE }, row.agent).message,
      });
    },
  });

  const grant = identity.grant;
  const canRevoke =
    host === 'remote' &&
    identity.is_owner &&
    !!grant &&
    grant.configured &&
    (grant.granted || !!grant.broken_reason || grant.scopes.length > 0 || identity.presets.length > 0);

  return (
    <div id={ID} className="flex flex-col gap-6">
      {identity.blocked && (
        <SectionCard id={`${ID}-blocked`}>
          <div
            role={identity.blocked.code === 'not_configured' ? 'status' : 'alert'}
            className="flex items-start gap-3"
          >
            <Icon
              size={20}
              aria-hidden
              className={cn(
                'shrink-0',
                identity.blocked.code === 'legacy_team_access' || identity.blocked.code === 'foreign_template'
                  ? 'text-ui-warning'
                  : 'text-ui-on-surface-variant',
              )}
            >
              {identity.blocked.code === 'legacy_team_access' || identity.blocked.code === 'foreign_template' ? 'warning' : 'info'}
            </Icon>
            <p className={ACC_CARD_TEXT}>{identity.blocked.reason}</p>
          </div>
        </SectionCard>
      )}

      {feedback && (
        <SectionCard id={`${ID}-feedback`} innerClassName="flex flex-col gap-1">
          <div role={feedback.tone === 'error' ? 'alert' : 'status'} className={feedback.tone === 'error' ? 'text-ui-error' : 'text-ui-on-surface'}>
            <p className="body-medium">{feedback.text}</p>
            {feedback.notice && <p className="body-medium text-ui-warning">{feedback.notice}</p>}
          </div>
        </SectionCard>
      )}

      {/* Personal editable access card on team instance */}
      {canEdit && (
        <Section id={`${ID}-access`} title={ACC_IDENTITY_ACCESS_CARD} delay={sectionDelay(0)}>
          <SectionCard innerClassName="flex flex-col gap-4">
            <GoogleAccessControls
              id={`${ID}-ga`}
              access={access}
              onAccessChange={setAccess}
              buckets={buckets}
              onBucketsChange={setBuckets}
              email={grant?.email ?? identity.runs_as.email}
              grant={grant}
              presetMap={identity.preset_map}
            />
            <div className="flex justify-end pt-2">
              <Button
                id={`${ID}-save`}
                type="button"
                variant="accent"
                size="ui-small"
                disabled={(!dirty && !needsRegrant) || save.isPending}
                onClick={() => save.mutate()}
              >
                {save.isPending
                  ? ACC_IDENTITY_SAVING
                  : needsRegrant
                    ? ACC_IDENTITY_GRANT_AND_SAVE
                    : ACC_IDENTITY_SAVE}
              </Button>
            </div>
          </SectionCard>
        </Section>
      )}

      {/* Read-only Runs as summary for team, task, non-owner, blocked, or local personal agents */}
      {!canEdit && (
        <Section id={`${ID}-runs-as`} title={ACC_IDENTITY_RUNS_AS_CARD} delay={sectionDelay(0)}>
          <SectionCard innerClassName="flex flex-col gap-4">
            <dl className={ACC_CARD_LIST}>
              <div className={ACC_CARD_ROW}>
                <dt className={cn(ACC_CARD_TEXT, 'shrink-0')}>{ACC_GA_SUM_RUNS_AS}</dt>
                <dd id={`${ID}-runs-as-value`} className={cn(ACC_CARD_MUTED, 'ms-auto text-right')}>
                  {identity.runs_as.label || ACC_GA_SUM_NONE}
                </dd>
              </div>
              <div className={ACC_CARD_ROW}>
                <dt className={cn(ACC_CARD_TEXT, 'shrink-0')}>{ACC_IDENTITY_TEAM_WHO}</dt>
                <dd id={`${ID}-who-value`} className={cn(ACC_CARD_MUTED, 'ms-auto text-right')}>
                  {identity.who}
                </dd>
              </div>
              {identity.hosts.length > 0 && (
                <div className={ACC_CARD_ROW}>
                  <dt className={cn(ACC_CARD_TEXT, 'shrink-0')}>{ACC_IDENTITY_TEAM_HOSTS}</dt>
                  <dd id={`${ID}-hosts-value`} className="ms-auto flex flex-wrap justify-end gap-1.5">
                    {identity.hosts.map((h) => (
                      <code
                        key={h}
                        className={cn('rounded-small bg-ui-surface-dim px-1.5 py-0.5', ACC_CARD_TEXT)}
                        style={{ fontFamily: CODE_FONT_FAMILY }}
                      >
                        {h}
                      </code>
                    ))}
                  </dd>
                </div>
              )}
            </dl>
            {(() => {
              const grantCmd = cliHintFor(row, 'grant_access', { agent: row.agent });
              const statusCmd = cliHintFor(row, 'access_status', { agent: row.agent });
              const revokeCmd = cliHintFor(row, 'revoke_access', { agent: row.agent });
              const showLocalCli =
                host === 'local' &&
                identity.kind === 'personal' &&
                identity.is_owner &&
                !identity.blocked &&
                Boolean(grantCmd || statusCmd || revokeCmd);
              if (!showLocalCli) return null;
              return (
                <div id={`${ID}-local-cli`} className="flex flex-col gap-3 pt-2">
                  <p className={ACC_CARD_MUTED}>{ACC_IDENTITY_LOCAL_SECTION_LEAD}</p>
                  {grantCmd && (
                    <GetCodeSnippet language="shell" label={ACC_IDENTITY_LOCAL_GRANT} code={grantCmd} />
                  )}
                  {statusCmd && (
                    <GetCodeSnippet language="shell" label={ACC_IDENTITY_LOCAL_STATUS} code={statusCmd} />
                  )}
                  {revokeCmd && (
                    <GetCodeSnippet language="shell" label={ACC_IDENTITY_LOCAL_REVOKE} code={revokeCmd} />
                  )}
                </div>
              );
            })()}
          </SectionCard>
        </Section>
      )}

      {/* The person's Google grant */}
      {identity.is_owner && grant && grant.configured && (
        <Section id={`${ID}-grant`} title={ACC_IDENTITY_GRANT_CARD} delay={sectionDelay(1)}>
          <SectionCard innerClassName="flex flex-col gap-4">
            <dl className={ACC_CARD_LIST}>
              <div className={ACC_CARD_ROW}>
                <dt className={cn(ACC_CARD_TEXT, 'shrink-0')}>{ACC_IDENTITY_CONNECTED_AS}</dt>
                <dd id={`${ID}-grant-connected`} className={cn(ACC_CARD_MUTED, 'ms-auto text-right')}>
                  {grant.broken_reason
                    ? `${grant.email ?? ACC_IDENTITY_NOT_CONNECTED} (${grant.broken_reason})`
                    : grant.granted && grant.email
                      ? grant.email
                      : ACC_IDENTITY_NOT_CONNECTED}
                </dd>
              </div>
              {grant.granted_at !== null && (
                <div className={ACC_CARD_ROW}>
                  <dt className={cn(ACC_CARD_TEXT, 'shrink-0')}>{ACC_IDENTITY_GRANTED_WHEN}</dt>
                  <dd id={`${ID}-grant-when`} className={cn(ACC_CARD_MUTED, 'ms-auto text-right')}>
                    {formatEpoch(grant.granted_at)}
                  </dd>
                </div>
              )}
              <div className={ACC_CARD_ROW}>
                <dt className={cn(ACC_CARD_TEXT, 'shrink-0')}>{ACC_IDENTITY_GRANTED_SCOPES}</dt>
                <dd id={`${ID}-grant-scopes`} className={cn(ACC_CARD_MUTED, 'ms-auto text-right')}>
                  {grant.presets.length > 0
                    ? grant.presets.map((p) => identity.preset_map?.[p]?.label ?? p).join(', ')
                    : ACC_GA_SUM_NONE}
                </dd>
              </div>
            </dl>
            {canRevoke && (
              <div className="flex justify-end pt-1">
                <Button
                  id={`${ID}-revoke`}
                  type="button"
                  variant="on-surface"
                  size="ui-small"
                  disabled={revoke.isPending}
                  onClick={() => setRevokeOpen(true)}
                >
                  {revoke.isPending ? ACC_IDENTITY_REVOKING : ACC_IDENTITY_REVOKE}
                </Button>
              </div>
            )}
          </SectionCard>
        </Section>
      )}

      {/* Recent token activity */}
      {(identity.kind !== 'personal' || identity.is_owner) && (
        <Section id={`${ID}-tokens`} title={ACC_IDENTITY_TOKEN_CARD} delay={sectionDelay(2)}>
          <SectionCard>
            {identity.token_events.length === 0 ? (
              <p id={`${ID}-tokens-empty`} className={ACC_CARD_MUTED}>
                {ACC_IDENTITY_TOKEN_EMPTY}
              </p>
            ) : (
              <ol id={`${ID}-tokens-list`} className="flex flex-col gap-3">
                {identity.token_events.map((ev, i) => (
                  <li key={`${ev.time}-${i}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <span className="flex min-w-0 items-center gap-2">
                      <PageStatusMark id={`${ID}-token-${i}`} tone={ev.tone} label={ev.title} />
                      {ev.detail && <span className={cn(ACC_CARD_MUTED, 'truncate')}>{ev.detail}</span>}
                    </span>
                    <time dateTime={ev.time} className={cn('shrink-0 tabular-nums', ACC_CARD_MUTED)}>
                      {formatEventTime(ev.time)}
                    </time>
                  </li>
                ))}
              </ol>
            )}
          </SectionCard>
        </Section>
      )}

      <FormDialog
        id={`${ID}-revoke-dialog`}
        open={revokeOpen}
        onClose={() => setRevokeOpen(false)}
        width={420}
        title={ACC_IDENTITY_REVOKE_TITLE}
        lead={<p>{accIdentityRevokeBody(grant?.email ?? null)}</p>}
        onSubmit={() => revoke.mutate()}
        actions={
          <>
            <Button id={`${ID}-revoke-cancel`} type="button" variant="on-surface" size="ui-small" onClick={() => setRevokeOpen(false)}>
              {BUTTON_CANCEL}
            </Button>
            <Button
              id={`${ID}-revoke-confirm`}
              type="submit"
              // The error fill in both themes: the dialog's tonal dark override beat it.
              variant="destructive"
              size="ui-small"
              disabled={revoke.isPending}
            >
              {ACC_IDENTITY_REVOKE}
            </Button>
          </>
        }
      />
    </div>
  );
};
