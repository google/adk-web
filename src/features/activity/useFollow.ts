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

// ACC follows the local repo a command runs in: reads `focus` from the feed and moves this tab to that repo's agent.
import { useCallback, useContext, useEffect, useEffectEvent, useRef, useState } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import { useLocation, useSearchParams } from 'react-router-dom';
import { agentOfPath, ROUTES } from '../../routes.ts';
import type { FeedFocus, FeedInvalidation } from '../../hub/activityFeed.ts';
import { useActivityFeed } from '../../hub/activityStore.ts';
import { levelFor } from '../navigation/level.ts';
import { useHubClient } from '../../platform/query/index.ts';
import { invalidateDomains } from '../../platform/query/domainInvalidation.ts';
import { useAppNavigate } from '../../platform/core/state.ts';
import { isPlaygroundBusy } from '../../platform/playground/playgroundBusy.ts';
import { track } from '../../platform/playground/track.ts';
import { agentLabel, IN_USE_MS, landingRoute, switchRoute } from './followModel.ts';
import { pinImplicitly, pinStore, usePinned } from '../../platform/navigation/followPin.ts';
import { suppressOnboardingForCliIntent } from '../../platform/onboarding/onboardingSession.ts';
import { freshReposOfAgent, useActivityScope } from './useActivityScope.ts';

const FLASH_MS = 4000;

export interface Target {
  agent: string;
  repo: string | null;
}
interface Back extends Target {
  /** Where the switch landed (`app|repo` of the URL): a later hand navigation clears "Back to". */
  landed: string;
}

export interface Follow {
  /** True while a local hub stream is live or reconnecting. */
  active: boolean;
  app: string;
  pinned: boolean;
  /** The agent the tab left on its last switch, for "Back to X". */
  back: (Target & { label: string }) | null;
  /** Switches held, one per repo, newest last. */
  held: (Target & { label: string })[];
  /** Set while the breadcrumb flash shows; starts only when the tab is visible. */
  flash: { from: string; to: string } | null;
  pin(): void;
  followAgain(): void;
  goBack(): void;
  goToHeld(): void;
}

const urlKey = (pathname: string, p: URLSearchParams) => `${agentOfPath(pathname)}|${p.get('repo') ?? ''}`;

export function useFollow(): Follow {
  const hub = useHubClient();
  const { state, focus, invalidated } = useActivityFeed();
  const queryClient = useContext(QueryClientContext);
  const [params, setParams] = useSearchParams();
  const pathname = useLocation().pathname;
  const navigate = useAppNavigate();
  const scope = useActivityScope();
  const pinned = usePinned();
  const [back, setBack] = useState<Back | null>(null);
  const [arrived, setArrived] = useState(false);
  const [held, setHeld] = useState<Target[]>([]);
  const [announce, setAnnounce] = useState<{ from: string; to: string } | null>(null);
  const [flashing, setFlashing] = useState(false);

  const latest = useRef({ params, pathname, scope, navigate });
  useEffect(() => {
    latest.current = { params, pathname, scope, navigate };
  });
  const lastUsed = useRef(0);
  const sequence = useRef(0);

  useEffect(() => {
    const used = () => {
      lastUsed.current = Date.now();
    };
    const events = ['pointerdown', 'pointermove', 'keydown'];
    events.forEach((e) => window.addEventListener(e, used, { passive: true }));
    return () => events.forEach((e) => window.removeEventListener(e, used));
  }, []);

  const holdsSwitch = () =>
    pinStore.get() || isPlaygroundBusy() || (document.visibilityState === 'visible' && Date.now() - lastUsed.current < IN_USE_MS);
  const withHeld = (h: Target[], target: Target) => [...h.filter((t) => t.repo !== target.repo), target];

  /** `auto`: a followed switch; it is held, or dropped, when a pin, a hand navigation or a newer switch comes before the list answers. */
  const switchTo = useCallback(async (target: Target, kind: 'auto' | 'explicit' | 'back') => {
    const mine = ++sequence.current;
    const startedAt = urlKey(latest.current.pathname, latest.current.params);
    // The URL names the repo only when the agent name is ambiguous (Q56); the list is read fresh since the repo may be new.
    const repos = await freshReposOfAgent(hub, target.agent).catch(() => null);
    const now = latest.current;
    if (mine !== sequence.current) return;
    if (kind === 'auto') {
      if (urlKey(now.pathname, now.params) !== startedAt) return;
      if (holdsSwitch()) return setHeld((h) => withHeld(h, target));
    }
    const withRepo = !!target.repo && !(repos?.length === 1 && repos[0] === target.repo);
    const search = new URLSearchParams(now.params);
    const landed = `${target.agent}|${withRepo ? target.repo : ''}`;
    now.navigate(switchRoute(now.pathname, search), { app: target.agent, repo: withRepo ? target.repo! : '' }, { replace: kind === 'auto' });
    setHeld([]);
    if (kind === 'back') return setBack(null);
    const from = now.scope;
    setArrived(false);
    setBack(from.app ? { agent: from.app, repo: from.repo, landed } : null);
    setAnnounce({ from: agentLabel(from.app, from.repo, target.agent), to: agentLabel(target.agent, target.repo, from.app) });
  }, [hub]);

  // A live focus in another repo: held now when the tab is in use, else it switches once the agents list answers.
  const onLive = useEffectEvent((target: Target) => {
    if (holdsSwitch()) setHeld((h) => withHeld(h, target));
    else void switchTo(target, 'auto');
  });

  // Focus events: the first `current` is the baseline and moves nothing; later live ones switch or are held.
  const seen = useRef<{ focus: FeedFocus | null | undefined; ready: boolean }>({ focus: undefined, ready: false });
  useEffect(() => {
    const s = seen.current;
    if (s.focus === undefined) {
      // A tab that opens with a focus already in the store starts from it.
      s.focus = focus;
      s.ready = focus !== null;
      return;
    }
    if (state === 'reconnecting') s.ready = false;
    if (focus === s.focus) return;
    s.focus = focus;
    if (!focus) return;
    if (!s.ready) {
      s.ready = !!focus.current;
      return;
    }
    if (focus.current || !focus.agent || !focus.repo) return;
    const { scope: tab, params: p, pathname: path } = latest.current;
    // Only a page about one agent follows: top pages (Home, an entry) never move.
    if (levelFor({ path, search: p, mode: 'builder' }) !== 'agent') return;
    if (tab.repo ? tab.repo === focus.repo : tab.app === focus.agent) return;
    const target = { agent: focus.agent, repo: focus.repo };
    onLive(target);
  }, [focus, state]);

  // Refresh cached views on hub `invalidated` events (and store-emitted catch-up invalidations after reconnect/resync).
  const seenInvalidation = useRef<FeedInvalidation | null | undefined>(undefined);
  useEffect(() => {
    if (seenInvalidation.current === undefined) {
      seenInvalidation.current = invalidated ?? null;
      return;
    }
    if (invalidated && invalidated !== seenInvalidation.current) {
      seenInvalidation.current = invalidated;
      void invalidateDomains(queryClient ?? undefined, hub, invalidated.affects, {
        agents: invalidated.agents,
        dedupeLocal: !invalidated.catchUp,
        catchUp: Boolean(invalidated.catchUp),
      });
    }
  }, [hub, invalidated, queryClient]);

  // The breadcrumb flash starts when the tab is visible, so a hidden tab shows it on return.
  useEffect(() => {
    if (!announce) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = () => {
      setFlashing(true);
      timer = setTimeout(() => {
        setFlashing(false);
        setAnnounce(null);
      }, FLASH_MS);
    };
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', onVisible);
      start();
    };
    if (document.visibilityState === 'visible') start();
    else document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      clearTimeout(timer);
      setFlashing(false);
    };
  }, [announce]);

  // A hand navigation to another agent, after the switch landed, ends "Back to" (state adjusted while rendering).
  const here = urlKey(pathname, params);
  if (back && !arrived && back.landed === here) setArrived(true);
  if (back && arrived && back.landed !== here) {
    setBack(null);
    setArrived(false);
  }

  // A browser the hook opened: `cmd` picks the landing page, `pin=1` (from `agents-cli ui`) pins; both leave the URL.
  const cmd = params.get('cmd');
  const pinParam = params.get('pin') === '1';
  const applyDeepLink = useEffectEvent((nextCmd: string | null, shouldPin: boolean) => {
    if (shouldPin && scope.app) pinImplicitly('deep_link');
    if (nextCmd) {
      suppressOnboardingForCliIntent();
      navigate(scope.app ? landingRoute(nextCmd) : ROUTES.DEV_TOOLS_ADK_HOME, {}, { replace: true });
    } else
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete('pin');
          return next;
        },
        { replace: true },
      );
  });
  useEffect(() => {
    if (!cmd && !pinParam) return;
    applyDeepLink(cmd, pinParam);
  }, [cmd, pinParam]);

  // A held switch for the repo the tab is on is moot.
  const elsewhere = held.filter((t) => (scope.repo ? t.repo !== scope.repo : t.agent !== scope.app));
  const goToLatest = () => {
    const target = elsewhere[elsewhere.length - 1];
    if (target) void switchTo(target, 'explicit');
  };
  const named = (t: Target) => ({ ...t, label: agentLabel(t.agent, t.repo, scope.app) });
  const backHere = back && !(back.agent === scope.app && (!back.repo || back.repo === scope.repo)) ? back : null;

  return {
    active: state === 'live' || state === 'reconnecting',
    app: scope.app,
    pinned,
    back: backHere && named(backHere),
    held: elsewhere.map(named),
    flash: flashing ? announce : null,
    pin: () => pinStore.set(true),
    followAgain: () => {
      pinStore.set(false);
      goToLatest();
    },
    goBack: () => {
      if (!backHere) return;
      track({ type: 'follow_undo' });
      pinStore.set(true);
      void switchTo(backHere, 'back');
    },
    goToHeld: goToLatest,
  };
}
