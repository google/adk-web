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
 * Mounts the full-page onboarding over the running prototype while initial onboarding is needed
 * (`useOnboardingSession()`).
 *
 * A reset ("Show onboarding again" in Settings) returns to Home under full-page 2-step onboarding.
 * Direct visits to `/welcome` render the standalone route in `Routes.tsx`, so the host stays quiet there.
 */
import React, { Suspense, lazy, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import { AnimatePresence } from 'framer-motion';
import { useLocation } from 'react-router-dom';
import { ROUTES, agentOfPath } from '../../routes.ts';
import { useHubAgents } from '../../platform/fleet/useHubAgents.ts';
import { useOnboardingSession } from '../../platform/onboarding/onboardingSession.ts';
import { useAppNavigate } from '../../platform/core/state.ts';

type OnboardingProps = {
  onDone: () => void;
  hasAgents?: boolean;
};
type OnboardingModule = { ModeOnboarding: React.FC<OnboardingProps> };
const ONBOARDING = import.meta.glob<OnboardingModule>('./ModeOnboarding.tsx');
const OnboardingMissing: React.FC<OnboardingProps> = () => null;
const loadOnboardingModule = () => {
  const load = ONBOARDING['./ModeOnboarding.tsx'];
  return load ? load() : Promise.resolve(undefined);
};
const AccModeOnboardingLazy = lazy<React.ComponentType<OnboardingProps>>(async () => {
  const mod = await loadOnboardingModule();
  return { default: mod?.ModeOnboarding ?? OnboardingMissing };
});

const HubAgentsPresence: React.FC<{ onChange: (hasAgents: boolean) => void }> = ({ onChange }) => {
  const { data } = useHubAgents();
  useEffect(() => {
    if (data !== undefined) onChange(data.rows.length > 0);
  }, [data, onChange]);
  return null;
};

export const ModeOnboardingHost: React.FC = () => {
  const navigate = useAppNavigate();
  const location = useLocation();
  const session = useOnboardingSession(location);
  const path = location.pathname.replace(/(.)\/$/, '$1') || ROUTES.DEV_TOOLS_ADK_HOME;
  const hasScopedParams = (() => {
    const query = new URLSearchParams(location.search);
    return Boolean(agentOfPath(location.pathname) || query.get('scope'));
  })();
  const onWelcomeRoute = path === ROUTES.DEV_TOOLS_ADK_WELCOME;
  const { target: sessionTarget, rawTarget, hasCliIntent, resetCount, suppressForCliIntent } = session;
  const activeTarget = sessionTarget;
  const show = activeTarget !== null;
  const [hasAgents, setHasAgents] = useState(true);
  const hasQuery = useContext(QueryClientContext) !== null;

  // Record per-tab CLI intent deferral even if mounted without FollowProvider.
  useEffect(() => {
    if (hasCliIntent && rawTarget?.kind === 'initial') suppressForCliIntent();
  }, [hasCliIntent, rawTarget, suppressForCliIntent]);

  // Preload the onboarding chunk in the background so reopening onboarding never suspends on a network fetch.
  useEffect(() => {
    void loadOnboardingModule();
  }, []);

  const onDone = useCallback(() => {}, []);

  // On initial onboarding (`kind === 'initial'`), hide `[data-acc-frame]` from frame 0 (`open`).
  useLayoutEffect(() => {
    const state = document.documentElement.dataset.accOnboarding;
    if (activeTarget?.kind === 'initial') {
      document.documentElement.dataset.accOnboarding = 'open';
    } else if (state === 'open') {
      delete document.documentElement.dataset.accOnboarding;
    }
  }, [activeTarget]);
  useLayoutEffect(
    () => () => {
      delete document.documentElement.dataset.accOnboarding;
    },
    [],
  );

  // A reset ("Show onboarding again" in Settings) while the app runs: return to unscoped Home
  // so full-page onboarding opens right away, even when initial onboarding was deferred on a deep link.
  const seenResetCount = useRef(resetCount);
  useEffect(() => {
    if (resetCount === seenResetCount.current) return;
    seenResetCount.current = resetCount;
    const home = ROUTES.DEV_TOOLS_ADK_HOME;
    if (rawTarget?.kind === 'initial' && (path !== home || hasScopedParams || hasCliIntent) && !onWelcomeRoute) {
      navigate(home, { app: '', scope: '' });
    }
  }, [resetCount, hasScopedParams, hasCliIntent, rawTarget, onWelcomeRoute, path, navigate]);

  return (
    <>
      {show && hasQuery && <HubAgentsPresence onChange={setHasAgents} />}
      <Suspense fallback={null}>
        <AnimatePresence>
          {show ? (
            <AccModeOnboardingLazy
              key="acc-welcome"
              hasAgents={hasAgents}
              onDone={onDone}
            />
          ) : null}
        </AnimatePresence>
      </Suspense>
    </>
  );
};
