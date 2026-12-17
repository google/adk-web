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

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { AdkEvent, AdkPart } from '../../../../platform/core/adkTypes.ts';
import {
  CREDENTIAL_CALL,
  credentialResponse,
  oauthRedirectUri,
  pendingCredentialRequests,
  readRelay,
  relayAuthRedirect,
  withRedirectUri,
} from '../adkOAuth.ts';
import { useAdkOAuth } from '../useAdkOAuth.ts';

const AUTH_URI = 'https://accounts.google.com/o/oauth2/auth?client_id=c&redirect_uri=http%3A%2F%2Fold&state=s1';

const authConfig = (type = 'oauth2') => ({
  authScheme: { type },
  exchangedAuthCredential: { authType: 'oauth2', oauth2: { clientId: 'c', authUri: AUTH_URI, nonce: 'n-1' } },
});

const askEvent = (id = 'adk-1', type = 'oauth2'): AdkEvent => ({
  id: `e-${id}`,
  author: 'calendar_agent',
  longRunningToolIds: [id],
  content: { role: 'model', parts: [{ functionCall: { id, name: CREDENTIAL_CALL, args: { functionCallId: 'f-1', authConfig: authConfig(type) } } }] },
});

const answerEvent = (id = 'adk-1'): AdkEvent => ({
  id: `a-${id}`,
  author: 'user',
  content: { role: 'user', parts: [{ functionResponse: { id, name: CREDENTIAL_CALL, response: {} } }] },
});

const relay = (data: unknown) => window.dispatchEvent(new MessageEvent('message', { data, origin: window.location.origin }));

afterEach(() => vi.restoreAllMocks());

describe('adkOAuth helpers', () => {
  it('finds the credential requests still waiting, and drops the answered ones', () => {
    expect(pendingCredentialRequests([askEvent()])).toMatchObject([{ callId: 'adk-1', authUri: AUTH_URI, agentIdentity: false }]);
    expect(pendingCredentialRequests([askEvent(), answerEvent()])).toEqual([]);
    expect(pendingCredentialRequests([askEvent('adk-2', 'gcpAuthProviderScheme')])[0].agentIdentity).toBe(true);
  });

  it('points the consent page back at this app, as adk web does with /dev-ui/', () => {
    const url = new URL(withRedirectUri(AUTH_URI, oauthRedirectUri('http://localhost:8090')));
    expect(url.searchParams.get('redirect_uri')).toBe('http://localhost:8090/');
    expect(url.searchParams.get('state')).toBe('s1');
  });

  it('answers with the auth config carrying where the provider redirected', () => {
    const [request] = pendingCredentialRequests([askEvent()]);
    const part = credentialResponse(request, 'http://localhost:8090/?state=s1&code=abc', 'http://localhost:8090/');
    expect(part.functionResponse).toMatchObject({
      id: 'adk-1',
      name: CREDENTIAL_CALL,
      response: { exchangedAuthCredential: { oauth2: { authResponseUri: 'http://localhost:8090/?state=s1&code=abc', redirectUri: 'http://localhost:8090/', clientId: 'c' } } },
    });
    // The request itself is left as it was.
    expect(request.authConfig.exchangedAuthCredential?.oauth2?.authResponseUri).toBeUndefined();
  });

  it('reads only a popup relay', () => {
    expect(readRelay({ authResponseUrl: 'u' })).toEqual({ authResponseUrl: 'u' });
    expect(readRelay({ agentIdentityCallback: { userIdValidationState: 'v', connectorName: 'c' } })).toMatchObject({ agentIdentityCallback: { userIdValidationState: 'v' } });
    expect(readRelay({ hello: 1 })).toBeNull();
  });
});

describe('relayAuthRedirect (in the popup)', () => {
  // jsdom's window has no opener: a test gives it one.
  const setOpener = (opener: unknown) => Object.defineProperty(window, 'opener', { value: opener, configurable: true, writable: true });
  afterEach(() => setOpener(null));
  const at = (search: string) => ({ search, href: `http://localhost:8090/${search}`, origin: 'http://localhost:8090' }) as Location;

  it('hands a provider redirect to the opener and closes', () => {
    const opener = { postMessage: vi.fn() };
    setOpener(opener);
    const close = vi.spyOn(window, 'close').mockImplementation(() => {});
    expect(relayAuthRedirect(at('?state=s1&code=abc'))).toBe(true);
    expect(opener.postMessage).toHaveBeenCalledWith({ authResponseUrl: 'http://localhost:8090/?state=s1&code=abc' }, 'http://localhost:8090');
    expect(close).toHaveBeenCalled();
  });

  it('relays an Agent Identity callback and a refusal too, and leaves any other page alone', () => {
    const opener = { postMessage: vi.fn() };
    setOpener(opener);
    vi.spyOn(window, 'close').mockImplementation(() => {});
    expect(relayAuthRedirect(at('?user_id_validation_state=v&connector_name=projects/p/connectors/github'))).toBe(true);
    expect(opener.postMessage).toHaveBeenLastCalledWith(
      { agentIdentityCallback: { userIdValidationState: 'v', connectorName: 'projects/p/connectors/github' } },
      'http://localhost:8090',
    );
    expect(relayAuthRedirect(at('?state=s1&error=access_denied'))).toBe(true);
    expect(opener.postMessage).toHaveBeenLastCalledWith({ authError: 'access_denied' }, 'http://localhost:8090');
    // The hub's own sign-in link (`?t=`) and a plain page are not a provider redirect.
    expect(relayAuthRedirect(at('?t=abc'))).toBe(false);
    expect(relayAuthRedirect(at(''))).toBe(false);
  });
});

describe('useAdkOAuth', () => {
  const setup = (events: AdkEvent[], { popup = true, running = false } = {}) => {
    const openPopup = vi.fn((_url: string): Window | null => (popup ? ({} as Window) : null));
    const respond = vi.fn(async (_parts: AdkPart[]) => {});
    const finalize = vi.fn(async (_body: { connectorName: string; userIdValidationState: string; consentNonce: string }) => {});
    const hook = renderHook((props: { events: AdkEvent[]; running: boolean }) =>
      useAdkOAuth({ events: props.events, running: props.running, respond, finalize, enabled: true, openPopup }), {
      initialProps: { events, running },
    });
    return { hook, openPopup, respond, finalize };
  };

  it('opens the consent popup by itself once the run settles, and answers with the redirect', async () => {
    const ctx = setup([askEvent()], { running: true });
    expect(ctx.openPopup).not.toHaveBeenCalled();
    ctx.hook.rerender({ events: [askEvent()], running: false });
    expect(ctx.openPopup).toHaveBeenCalledTimes(1);
    expect(new URL(ctx.openPopup.mock.calls[0][0]).searchParams.get('redirect_uri')).toBe(oauthRedirectUri());
    expect(ctx.hook.result.current.stateOf('adk-1')).toEqual({ status: 'waiting' });

    act(() => relay({ authResponseUrl: `${window.location.origin}/?state=s1&code=abc` }));
    await waitFor(() => expect(ctx.respond).toHaveBeenCalledTimes(1));
    expect(ctx.respond.mock.calls[0]?.[0][0]?.functionResponse).toMatchObject({
      id: 'adk-1',
      response: { exchangedAuthCredential: { oauth2: { authResponseUri: `${window.location.origin}/?state=s1&code=abc` } } },
    });
    await waitFor(() => expect(ctx.hook.result.current.stateOf('adk-1')).toBeUndefined());
  });

  it('a blocked popup waits for Sign in, which opens it from the click', () => {
    const ctx = setup([askEvent()], { popup: false });
    expect(ctx.hook.result.current.stateOf('adk-1')).toEqual({ status: 'blocked' });
    ctx.openPopup.mockReturnValue({} as Window);
    act(() => ctx.hook.result.current.signIn('adk-1'));
    expect(ctx.openPopup).toHaveBeenCalledTimes(2);
    expect(ctx.hook.result.current.stateOf('adk-1')).toEqual({ status: 'waiting' });
  });

  it('says when the provider refused', async () => {
    const ctx = setup([askEvent()]);
    act(() => relay({ authError: 'access_denied' }));
    await waitFor(() => expect(ctx.hook.result.current.stateOf('adk-1')).toEqual({ status: 'denied', error: 'access_denied' }));
    expect(ctx.respond).not.toHaveBeenCalled();
  });

  it('Agent Identity: opens the consent page as it is, finalizes, then answers with the config unchanged', async () => {
    const ctx = setup([askEvent('adk-9', 'gcpAuthProviderScheme')]);
    expect(ctx.openPopup.mock.calls[0][0]).toBe(AUTH_URI);
    act(() => relay({ agentIdentityCallback: { userIdValidationState: 'v-1', connectorName: 'projects/p/connectors/github' } }));
    await waitFor(() => expect(ctx.respond).toHaveBeenCalledTimes(1));
    expect(ctx.finalize).toHaveBeenCalledWith({ connectorName: 'projects/p/connectors/github', userIdValidationState: 'v-1', consentNonce: 'n-1' });
    expect(ctx.respond.mock.calls[0]?.[0][0]?.functionResponse).toEqual({ id: 'adk-9', name: CREDENTIAL_CALL, response: authConfig('gcpAuthProviderScheme') });
  });

  it('opens each request once, and nothing for an answered one', () => {
    const ctx = setup([askEvent(), answerEvent()]);
    expect(ctx.openPopup).not.toHaveBeenCalled();
    const second = setup([askEvent('adk-2')]);
    second.hook.rerender({ events: [askEvent('adk-2')], running: false });
    expect(second.openPopup).toHaveBeenCalledTimes(1);
  });
});
