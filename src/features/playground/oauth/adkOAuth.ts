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

// A tool's sign-in, as adk web runs it. When a tool needs the person's OAuth consent, ADK pauses the run with an
// `adk_request_credential` call whose args are the tool's auth config. Two flows answer it:
//
// - Classic OAuth (adk web's relay): open the provider's `authUri` in a popup with its `redirect_uri` pointed back at
//   this app; the provider redirects the popup here with `?code=…&state=…`, the popup hands its URL to the opener and
//   closes, and the call is answered with the auth config carrying `authResponseUri` and `redirectUri`. ADK then
//   exchanges the code for a token and re-runs the tool.
// - Agent Identity (3LO, `authScheme.type === 'gcpAuthProviderScheme'`): open `authUri` as it is (it already redirects
//   to the connector's callback); the connector sends the popup back here with `?user_id_validation_state=…`, the
//   runtime's `POST /agent-identity/finalize` stores the token, and the call is answered with the auth config
//   unchanged, so the tool re-fetches the vaulted token.
//
// The popup relays by BroadcastChannel (an OAuth provider's Cross-Origin-Opener-Policy can sever `window.opener`) and
// by postMessage to the opener, as adk web does for Agent Identity.
import type { AdkEvent, AdkPart } from '../../../platform/core/adkTypes.ts';

export const CREDENTIAL_CALL = 'adk_request_credential';
/** The channel the classic flow's popup answers on. */
export const OAUTH_CHANNEL = 'acc-oauth';
/** adk web's channel for the Agent Identity callback. */
export const AGENT_IDENTITY_CHANNEL = 'adk-agent-identity';

/** The part of ADK's AuthConfig a sign-in reads and writes. */
interface AuthConfigLike {
  authScheme?: { type?: string } & Record<string, unknown>;
  credentialKey?: string;
  exchangedAuthCredential?: {
    oauth2?: { authUri?: string; nonce?: string; authResponseUri?: string; redirectUri?: string } & Record<string, unknown>;
  } & Record<string, unknown>;
  [key: string]: unknown;
}

/** A tool call waiting on the person's sign-in. */
export interface CredentialRequest {
  /** The `adk_request_credential` call's id: the answer is a function response with this id. */
  callId: string;
  authConfig: AuthConfigLike;
  /** The provider's consent page. */
  authUri: string;
  agentIdentity: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The sign-in a call's args ask for, or null when they carry no OAuth consent page. */
export function credentialRequest(callId: string | undefined, args: unknown): CredentialRequest | null {
  if (!callId || !isRecord(args) || !isRecord(args.authConfig)) return null;
  const authConfig = args.authConfig as AuthConfigLike;
  const authUri = authConfig.exchangedAuthCredential?.oauth2?.authUri;
  if (typeof authUri !== 'string' || !authUri) return null;
  return { callId, authConfig, authUri, agentIdentity: authConfig.authScheme?.type === 'gcpAuthProviderScheme' };
}

/** The sign-ins the session still waits on: credential calls with no answer after them, oldest first. */
export function pendingCredentialRequests(events: readonly AdkEvent[]): CredentialRequest[] {
  const answered = new Set<string>();
  for (const event of events) {
    for (const part of event.content?.parts ?? []) if (part.functionResponse?.id) answered.add(part.functionResponse.id);
  }
  const out: CredentialRequest[] = [];
  for (const event of events) {
    for (const part of event.content?.parts ?? []) {
      const call = part.functionCall;
      if (call?.name !== CREDENTIAL_CALL || !call.id || answered.has(call.id)) continue;
      const request = credentialRequest(call.id, call.args);
      if (request) out.push(request);
    }
  }
  return out;
}

/** Where the provider sends the popup back: this app's root, which relays the result (`relayAuthRedirect`). */
export const oauthRedirectUri = (origin: string = window.location.origin) => `${origin}/`;

/** `authUri` with its `redirect_uri` pointed at this app, as adk web does. */
export function withRedirectUri(authUri: string, redirectUri: string): string {
  try {
    const url = new URL(authUri);
    url.searchParams.set('redirect_uri', redirectUri);
    return url.toString();
  } catch {
    return authUri;
  }
}

/** The answer to a classic sign-in: the auth config with where the provider redirected (ADK exchanges the code). */
export function credentialResponse(request: CredentialRequest, authResponseUri: string, redirectUri: string): AdkPart {
  const authConfig = structuredClone(request.authConfig);
  authConfig.exchangedAuthCredential = {
    ...authConfig.exchangedAuthCredential,
    oauth2: { ...authConfig.exchangedAuthCredential?.oauth2, authResponseUri, redirectUri },
  };
  return { functionResponse: { id: request.callId, name: CREDENTIAL_CALL, response: authConfig } };
}

/** The answer to an Agent Identity sign-in: the auth config unchanged, once the token is in the vault. */
export const agentIdentityResponse = (request: CredentialRequest): AdkPart => ({
  functionResponse: { id: request.callId, name: CREDENTIAL_CALL, response: structuredClone(request.authConfig) },
});

/** What the popup relays back. */
export type AuthRelay =
  | { authResponseUrl: string }
  | { authError: string }
  | { agentIdentityCallback: { userIdValidationState: string; connectorName: string | null } };

/** The popup's message, when it is one. */
export function readRelay(data: unknown): AuthRelay | null {
  if (!isRecord(data)) return null;
  if (typeof data.authResponseUrl === 'string') return { authResponseUrl: data.authResponseUrl };
  if (typeof data.authError === 'string') return { authError: data.authError };
  const callback = data.agentIdentityCallback;
  if (isRecord(callback) && typeof callback.userIdValidationState === 'string') {
    return {
      agentIdentityCallback: {
        userIdValidationState: callback.userIdValidationState,
        connectorName: typeof callback.connectorName === 'string' ? callback.connectorName : null,
      },
    };
  }
  return null;
}

/** A popup the size of adk web's, centered over this window. */
export function popupFeatures(width = 600, height = 700): string {
  const left = Math.round(window.screenX + Math.max(0, (window.outerWidth - width) / 2));
  const top = Math.round(window.screenY + Math.max(0, (window.outerHeight - height) / 2));
  return `width=${width},height=${height},left=${left},top=${top}`;
}

/**
 * Waits for the popup's relay on `channel` (and on postMessage from this origin) until `signal` aborts. Resolves to
 * the first relay; a stale relay for the other flow is ignored by the caller.
 */
export function waitForRelay(channelName: string, signal: AbortSignal): Promise<AuthRelay> {
  return new Promise((resolve, reject) => {
    let channel: BroadcastChannel | null = null;
    const done = () => {
      channel?.close();
      window.removeEventListener('message', onMessage);
      signal.removeEventListener('abort', onAbort);
    };
    const accept = (data: unknown) => {
      const relay = readRelay(data);
      if (!relay) return;
      done();
      resolve(relay);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin === window.location.origin) accept(event.data);
    };
    const onAbort = () => {
      done();
      reject(new DOMException('Sign-in cancelled', 'AbortError'));
    };
    try {
      channel = new BroadcastChannel(channelName);
      channel.onmessage = (event: MessageEvent) => accept(event.data);
    } catch {
      channel = null;
    }
    window.addEventListener('message', onMessage);
    signal.addEventListener('abort', onAbort);
  });
}

/**
 * In the sign-in popup: hands the provider's redirect back to the window that opened it and closes, as adk web's
 * page does when it loads with `?code=` or `?user_id_validation_state=`. True when this page was such a redirect (the
 * app then doesn't start).
 */
export function relayAuthRedirect(location: Location = window.location): boolean {
  const params = new URLSearchParams(location.search);
  let relay: AuthRelay;
  let channelName = OAUTH_CHANNEL;
  if (params.has('user_id_validation_state')) {
    relay = {
      agentIdentityCallback: {
        userIdValidationState: params.get('user_id_validation_state') ?? '',
        connectorName: params.get('connector_name') || params.get('auth_provider_name'),
      },
    };
    channelName = AGENT_IDENTITY_CHANNEL;
  } else if (params.has('state') && params.has('code')) {
    relay = { authResponseUrl: location.href };
  } else if (params.has('state') && params.has('error')) {
    relay = { authError: params.get('error') ?? 'access_denied' };
  } else {
    return false;
  }
  try {
    const channel = new BroadcastChannel(channelName);
    channel.postMessage(relay);
    channel.close();
  } catch {
    /* no BroadcastChannel: the opener still hears postMessage */
  }
  window.opener?.postMessage(relay, location.origin);
  window.close();
  return true;
}
