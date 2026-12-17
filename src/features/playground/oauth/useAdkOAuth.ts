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

// Runs the sign-ins a Playground session waits on (`adkOAuth.ts`). Like adk web, a new credential request opens the
// provider's consent popup by itself once the run that asked has settled; a browser that blocks a popup opened without
// a click leaves the request's card offering Sign in, which opens it from the click. A relay answers the call through
// the conversation (`respond`), so the run resumes and ADK re-runs the tool.
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { AdkEvent, AdkPart } from '../../../platform/core/adkTypes.ts';
import {
  AGENT_IDENTITY_CHANNEL,
  agentIdentityResponse,
  credentialResponse,
  OAUTH_CHANNEL,
  oauthRedirectUri,
  pendingCredentialRequests,
  popupFeatures,
  waitForRelay,
  withRedirectUri,
  type CredentialRequest,
} from './adkOAuth.ts';

/**
 * Where a sign-in stands: `waiting` for the popup, `blocked` (the browser refused the popup; Sign in opens it),
 * `denied` (the provider sent back an error), `failed` (finalize or the answer failed), `sending` the answer.
 */
type SignInStatus = 'waiting' | 'blocked' | 'denied' | 'failed' | 'sending';

export interface SignInState {
  status: SignInStatus;
  error?: string;
}

export interface AdkOAuth {
  /** The state of the sign-in for this call; undefined before it starts. */
  stateOf(callId: string | undefined): SignInState | undefined;
  /** Opens (or re-opens) the consent popup for this call, from a click. */
  signIn(callId: string | undefined): void;
  /** Whether this session's agent can be signed in to here (a live run, not a replay). */
  enabled: boolean;
}

interface Options {
  events: readonly AdkEvent[];
  /** A run is under way: a request is opened once it settles. */
  running: boolean;
  /** Answers through the conversation (a new message of these parts). */
  respond: (parts: AdkPart[]) => Promise<void>;
  /** Agent Identity's finalize; absent where the runtime can't be reached (a replay). */
  finalize?: (body: { connectorName: string; userIdValidationState: string; consentNonce: string }) => Promise<void>;
  /** Off where nothing can be answered (a replayed or read-only session). */
  enabled: boolean;
  /** Tests hand in a fake; the browser's `window.open` otherwise. */
  openPopup?: (url: string) => Window | null;
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function useAdkOAuth({ events, running, respond, finalize, enabled, openPopup }: Options): AdkOAuth {
  const pending = useMemo(() => pendingCredentialRequests(events), [events]);
  const [states, setStates] = useState<Record<string, SignInState>>({});
  const attempts = useRef(new Map<string, AbortController>());
  const autoOpened = useRef(new Set<string>());
  // The latest callbacks, so a sign-in that started earlier answers through the current conversation.
  const latest = useRef({ respond, finalize, openPopup });
  useLayoutEffect(() => {
    latest.current = { respond, finalize, openPopup };
  });

  const setState = useCallback((callId: string, state: SignInState | null) => {
    setStates((prev) => {
      const next = { ...prev };
      if (state) next[callId] = state;
      else delete next[callId];
      return next;
    });
  }, []);

  const start = useCallback(
    (request: CredentialRequest) => {
      // One attempt per call at a time: a re-open drops the earlier wait, so a stale relay can't answer twice.
      attempts.current.get(request.callId)?.abort();
      const controller = new AbortController();
      attempts.current.set(request.callId, controller);
      const redirectUri = oauthRedirectUri();
      // Agent Identity's auth_uri already redirects to the connector's callback: opened as it is.
      const url = request.agentIdentity ? request.authUri : withRedirectUri(request.authUri, redirectUri);
      const open = latest.current.openPopup ?? ((u: string) => window.open(u, 'accOAuth', popupFeatures()));
      if (!open(url)) {
        setState(request.callId, { status: 'blocked' });
        return;
      }
      setState(request.callId, { status: 'waiting' });
      void (async () => {
        try {
          const relay = await waitForRelay(request.agentIdentity ? AGENT_IDENTITY_CHANNEL : OAUTH_CHANNEL, controller.signal);
          if ('authError' in relay) {
            setState(request.callId, { status: 'denied', error: relay.authError });
            return;
          }
          let answer: AdkPart;
          if (request.agentIdentity) {
            if (!('agentIdentityCallback' in relay) || !latest.current.finalize) return;
            setState(request.callId, { status: 'sending' });
            await latest.current.finalize({
              connectorName: relay.agentIdentityCallback.connectorName ?? '',
              userIdValidationState: relay.agentIdentityCallback.userIdValidationState,
              consentNonce: request.authConfig.exchangedAuthCredential?.oauth2?.nonce ?? '',
            });
            answer = agentIdentityResponse(request);
          } else {
            if (!('authResponseUrl' in relay)) return;
            setState(request.callId, { status: 'sending' });
            answer = credentialResponse(request, relay.authResponseUrl, redirectUri);
          }
          await latest.current.respond([answer]);
          setState(request.callId, null);
        } catch (err) {
          if ((err as DOMException)?.name === 'AbortError') return;
          setState(request.callId, { status: 'failed', error: message(err) });
        } finally {
          if (attempts.current.get(request.callId) === controller) attempts.current.delete(request.callId);
        }
      })();
    },
    [setState],
  );

  // adk web opens the consent popup as soon as the request arrives; here once the run that asked has settled.
  useEffect(() => {
    if (!enabled || running) return;
    for (const request of pending) {
      if (autoOpened.current.has(request.callId)) continue;
      autoOpened.current.add(request.callId);
      start(request);
    }
  }, [enabled, running, pending, start]);

  // Leaving the session (or the agent) drops every wait.
  useEffect(
    () => () => {
      for (const controller of attempts.current.values()) controller.abort();
      attempts.current.clear();
    },
    [],
  );

  return useMemo(
    () => ({
      enabled,
      stateOf: (callId) => (callId ? states[callId] : undefined),
      signIn: (callId) => {
        const request = pending.find((r) => r.callId === callId);
        if (request && enabled) start(request);
      },
    }),
    [enabled, states, pending, start],
  );
}

const NO_OAUTH: AdkOAuth = { enabled: false, stateOf: () => undefined, signIn: () => {} };

/** The Playground's sign-ins, for the thread's credential cards. */
export const AdkOAuthContext = createContext<AdkOAuth>(NO_OAUTH);
export const useAdkOAuthContext = () => useContext(AdkOAuthContext);
