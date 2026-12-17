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
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { AdkCredentialCard } from '../AdkCredentialCard.tsx';
import { AdkOAuthContext, type AdkOAuth, type SignInState } from '../useAdkOAuth.ts';
import { ADK_OAUTH_BLOCKED, ADK_OAUTH_DONE, ADK_OAUTH_REOPEN, ADK_OAUTH_SIGN_IN, ADK_OAUTH_TITLE, ADK_OAUTH_WAITING } from '../../../../copy.ts';

afterEach(cleanup);

const args = { authConfig: { authScheme: { type: 'oauth2' }, exchangedAuthCredential: { oauth2: { authUri: 'https://accounts.google.com/o/oauth2/auth?state=s' } } } };

const card = (state: SignInState | undefined, status: 'running' | 'done' = 'running', enabled = true) => {
  const oauth: AdkOAuth = { enabled, stateOf: () => state, signIn: vi.fn() };
  render(
    <ThemeProvider>
      <AdkOAuthContext.Provider value={oauth}>
        <AdkCredentialCard id="adk-tool-c1" callId="c1" args={args} status={status} />
      </AdkOAuthContext.Provider>
    </ThemeProvider>,
  );
  return oauth;
};

describe('AdkCredentialCard', () => {
  it('names where the consent page is and offers Sign in when the popup was blocked', () => {
    const oauth = card({ status: 'blocked' });
    expect(screen.getByRole('region', { name: ADK_OAUTH_TITLE })).toHaveTextContent('accounts.google.com');
    expect(screen.getByRole('status')).toHaveTextContent(ADK_OAUTH_BLOCKED);
    fireEvent.click(screen.getByRole('button', { name: ADK_OAUTH_SIGN_IN }));
    expect(oauth.signIn).toHaveBeenCalledWith('c1');
  });

  it('while the popup is open, says so and can open it again', () => {
    card({ status: 'waiting' });
    expect(screen.getByRole('status')).toHaveTextContent(ADK_OAUTH_WAITING);
    expect(screen.getByRole('button', { name: ADK_OAUTH_REOPEN })).toBeTruthy();
  });

  it('reads as signed in once answered, with nothing to click', () => {
    card(undefined, 'done');
    expect(screen.getByText(ADK_OAUTH_DONE)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('offers nothing in a session it cannot answer (a replay)', () => {
    card(undefined, 'running', false);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
