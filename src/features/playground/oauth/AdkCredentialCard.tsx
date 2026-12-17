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

// The thread's card for a tool's sign-in (an `adk_request_credential` call): where the consent page is, how the
// sign-in stands, and Sign in, which opens the consent popup from a click (adk web opens it by itself; a browser may
// block a popup that no click opened). Answered, the call reads as signed in.
import React from 'react';
import { Button } from '../../../ui/foundation/Button.tsx';
import { CardFooter, CardHeader, CardShell } from '../../../ui/shared/conversation/threadParts.tsx';
import type { ToolStatus } from '../../traces/thread.ts';
import { credentialRequest } from './adkOAuth.ts';
import { useAdkOAuthContext } from './useAdkOAuth.ts';
import {
  ADK_OAUTH_AGENT_IDENTITY,
  ADK_OAUTH_BLOCKED,
  ADK_OAUTH_DENIED,
  ADK_OAUTH_DONE,
  ADK_OAUTH_FAILED,
  ADK_OAUTH_READ_ONLY,
  ADK_OAUTH_REOPEN,
  ADK_OAUTH_SENDING,
  ADK_OAUTH_SIGN_IN,
  ADK_OAUTH_TITLE,
  ADK_OAUTH_WAITING,
  adkOAuthSubtitle,
} from '../../../copy.ts';

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

export const AdkCredentialCard: React.FC<{
  id: string;
  callId?: string;
  args: Record<string, unknown>;
  status: ToolStatus;
}> = ({ id, callId, args, status }) => {
  const oauth = useAdkOAuthContext();
  const request = credentialRequest(callId, args);
  const answered = status !== 'running';
  const state = oauth.stateOf(callId);
  const host = request ? hostOf(request.authUri) : '';
  const note = answered
    ? ADK_OAUTH_DONE
    : !oauth.enabled
      ? ADK_OAUTH_READ_ONLY
      : state?.status === 'waiting'
        ? ADK_OAUTH_WAITING
        : state?.status === 'blocked'
          ? ADK_OAUTH_BLOCKED
          : state?.status === 'denied'
            ? ADK_OAUTH_DENIED.replace('{error}', state.error ?? '')
            : state?.status === 'failed'
              ? ADK_OAUTH_FAILED.replace('{error}', state.error ?? '')
              : state?.status === 'sending'
                ? ADK_OAUTH_SENDING
                : undefined;
  const canSignIn = !answered && oauth.enabled && !!request && state?.status !== 'sending';
  return (
    <CardShell aria-label={ADK_OAUTH_TITLE}>
      <div id={id} data-credential-status={answered ? 'done' : (state?.status ?? 'idle')}>
        <CardHeader
          icon={answered ? 'verified_user' : 'lock_person'}
          titleId={`${id}-title`}
          title={answered ? ADK_OAUTH_DONE : ADK_OAUTH_TITLE}
          subtitle={host ? `${adkOAuthSubtitle(host)}${request?.agentIdentity ? `, ${ADK_OAUTH_AGENT_IDENTITY}` : ''}` : undefined}
        />
        {note && !answered && (
          <p id={`${id}-note`} role="status" className="px-5 pb-3 body-small text-ui-on-surface-variant">
            {note}
          </p>
        )}
        {canSignIn && (
          <CardFooter>
            <Button
              id={`${id}-sign-in`}
              variant="accent"
              size="ui-small"
              aria-describedby={`${id}-title`}
              onClick={() => oauth.signIn(callId)}
            >
              {state?.status === 'waiting' ? ADK_OAUTH_REOPEN : ADK_OAUTH_SIGN_IN}
            </Button>
          </CardFooter>
        )}
      </div>
    </CardShell>
  );
};
