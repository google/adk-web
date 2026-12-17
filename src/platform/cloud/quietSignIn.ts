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

// Keeps the team instance's sign-in alive without the person noticing. Its access token lasts an hour and no
// refresh token is kept, so ACC signs in again through Google with `prompt=none` (no screen, the IAP account as
// `login_hint`). That needs a top-level redirect, so it runs only at a safe moment: the page load, or a navigation
// the person makes, never in the middle of a chat. If Google needs a screen, the hub brings the person back to the
// same page signed out, and the footer offers "Sign in again".
import { useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { onNotSignedIn } from '../../hub/signInEvents.ts';
import { useCloudStatus } from '../core/state.ts';
import type { CloudStatus } from '../core/adkTypes.ts';
import { useHubClient } from '../query/index.ts';
import { invalidateDomains } from '../query/domainInvalidation.ts';

/** The team instance's sign-in endpoint (`hub/team/oauth.py`). */
const LOGIN_PATH = '/auth/login';
/** A sign-in with less time left than this is renewed at the next safe moment. */
const RENEW_BEFORE_MS = 5 * 60_000;
/** At most one quiet attempt per this long in a tab, so a refusal can't loop. */
export const QUIET_RETRY_MS = 10 * 60_000;
export const QUIET_TRIED_KEY = 'acc.quietSignIn.triedAt';

/** The browser's navigation, one object so tests can replace it. */
export const signInNavigation = {
  go: (url: string) => window.location.assign(url),
  // A quiet renewal replaces the page, so Back doesn't land on the page that left for it.
  replace: (url: string) => window.location.replace(url),
};

/** The page the person is on, route included (the UI routes in the fragment); the hub accepts only its own page. */
export const currentPage = (): string => `${window.location.pathname}${window.location.search}${window.location.hash}`;

/** The sign-in link back to `returnTo`. `quiet` asks Google for no screen and comes back signed out if it needs one. */
export const signInUrl = (returnTo: string, quiet = false): string => {
  const params = new URLSearchParams(quiet ? { prompt: 'none' } : {});
  params.set('return', returnTo);
  return `${LOGIN_PATH}?${params}`;
};

/**
 * Whether IAP lets the person in (the session read reached the team instance) but the sign-in is gone or lapsing,
 * or a read was `refused` as not signed in since the last attempt.
 */
const needsRenewal = (status: CloudStatus, now: number, refused: boolean): boolean =>
  status.host === 'remote' &&
  status.credentialSource === 'iap_user' &&
  (refused || !status.credentialsFound || (status.signedInUntil != null && status.signedInUntil * 1000 - now < RENEW_BEFORE_MS));

/** Counts a sign-out as this tab's try, so no quiet renewal signs the person back in for `QUIET_RETRY_MS`. */
export const holdQuietSignIn = (): void => {
  try {
    window.sessionStorage.setItem(QUIET_TRIED_KEY, String(Date.now()));
  } catch {
    // Without storage the sign-out still happens; the hub's own marker keeps the page gate off.
  }
};

/** Records an attempt and says whether one may run: none in the last `QUIET_RETRY_MS` in this tab. */
const claimQuietAttempt = (now: number): boolean => {
  try {
    const last = Number(window.sessionStorage.getItem(QUIET_TRIED_KEY));
    if (last > 0 && Math.abs(now - last) < QUIET_RETRY_MS) return false;
    window.sessionStorage.setItem(QUIET_TRIED_KEY, String(now));
    return true;
  } catch {
    // Without storage there is no loop guard, so make no attempt; the footer still offers the sign-in.
    return false;
  }
};

/**
 * Mounted once by the shell. Checks the sign-in at the page load and at each navigation the person makes (a push or
 * back/forward, not the app's own replace), and renews it quietly when it is gone or lapses within
 * `RENEW_BEFORE_MS`. A read refused with 401 `not_signed_in` re-reads the session, so the footer says "Signed out"
 * at once, and marks the sign-in for renewal at the next navigation even before that read returns.
 */
export function useQuietSignIn(): void {
  const status = useCloudStatus();
  const hub = useHubClient();
  const location = useLocation();
  const navigationType = useNavigationType();
  const queryClient = useQueryClient();
  const checked = useRef<string | null>(null);
  const refused = useRef(false);

  useEffect(
    () =>
      onNotSignedIn(() => {
        refused.current = true;
        void invalidateDomains(queryClient, hub, ['session']);
      }),
    [hub, queryClient],
  );

  const where = `${location.pathname}${location.search}`;
  useEffect(() => {
    const data = status.data;
    if (!data || checked.current === where) return;
    const pageLoad = checked.current === null;
    checked.current = where;
    if (!pageLoad && navigationType === 'REPLACE') return;
    const now = Date.now();
    if (!needsRenewal(data, now, refused.current) || !claimQuietAttempt(now)) return;
    refused.current = false;
    signInNavigation.replace(signInUrl(currentPage(), true));
  }, [where, navigationType, status.data]);
}
