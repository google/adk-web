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

import React, { useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ROUTES } from '../../routes.ts';
import { ACC_EASE_GLIDE, cardClass } from '../../ui/shared/motion.ts';
import { useAppNavigate, useParams } from '../core/state.ts';
import { openProjectPicker } from '../cloud/projectPickerStore.ts';
import { useCapabilities } from './capabilitiesStore.ts';
import type { SceneName } from '../../ui/shared/illustration/scenes.tsx';
import { ADK_CONTENT_DELAY, EmptyState, PageLoading } from './PageFrame.tsx';
import {
  ACC_STAGE_CLEAR_FILTER,
  ADK_PAGE_DISCONNECTED_BODY,
  ADK_PAGE_DISCONNECTED_TITLE,
  ADK_PAGE_GO_DEPLOY,
  ADK_PAGE_NO_DEPLOYMENTS_BODY,
  ADK_PAGE_NO_DEPLOYMENTS_TITLE,
  ADK_PAGE_LOADING,
} from '../../copy.ts';

/**
 * Holds the last non-null value on screen across refetches within one `scope` (e.g. a range or deployment change),
 * dropping it immediately when `scope` changes.
 */
export function useHeld<T>(value: T | null | undefined, scope = ''): T | null {
  const [held, setHeld] = useState<{ scope: string; value: T | null }>(() => ({ scope, value: value ?? null }));
  if (value != null ? held.value !== value || held.scope !== scope : held.scope !== scope) {
    setHeld({ scope, value: value ?? null });
  }
  return value ?? (held.scope === scope ? held.value : null);
}

/** A header control that arrives with async data fades in cleanly over 200ms. */
export const OperateHeaderControl: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const reduce = useReducedMotion();
  return (
    <motion.span
      className="inline-flex"
      initial={reduce ? false : { opacity: 0 }}
      animate={{ opacity: 1, transition: { duration: 0.2, ease: ACC_EASE_GLIDE } }}
    >
      {children}
    </motion.span>
  );
};

/**
 * What Sessions, Logs and Monitoring show before they can read anything: the
 * connect state while there's no Cloud project, the deploy state while the
 * agent has no deployment, placeholder rows while either is loading.
 */
export const OperateGate: React.FC<{
  id: string;
  app: string;
  scene?: SceneName;
  connected: boolean;
  loading: boolean;
  hasDeployments: boolean;
  children: React.ReactNode;
}> = ({ id, app, scene, connected, loading, hasDeployments, children }) => {
  const navigate = useAppNavigate();
  const { params } = useParams();
  // Read-only (the team instance, or Manager mode) hides Deploy and its command, as Deployments does.
  const { canWriteCloud: canDeploy } = useCapabilities({ params });
  if (loading) return <PageLoading id={`${id}-loading`} label={ADK_PAGE_LOADING} />;
  if (!connected)
    return (
      <motion.div variants={cardClass} custom={ADK_CONTENT_DELAY}>
        <EmptyState
          id={`${id}-disconnected`}
          scene="connect"
          scope="page"
          title={ADK_PAGE_DISCONNECTED_TITLE}
          body={ADK_PAGE_DISCONNECTED_BODY}
          action={{ label: ADK_PAGE_DISCONNECTED_TITLE, onClick: () => openProjectPicker(), accent: true }}
        />
      </motion.div>
    );
  if (!hasDeployments)
    return (
      <motion.div variants={cardClass} custom={ADK_CONTENT_DELAY}>
        <EmptyState
          id={`${id}-no-deployments`}
          scene={scene ?? 'deployments'}
          scope="page"
          title={ADK_PAGE_NO_DEPLOYMENTS_TITLE}
          body={ADK_PAGE_NO_DEPLOYMENTS_BODY.replace('{agent}', app)}
          action={
            canDeploy
              ? { label: ADK_PAGE_GO_DEPLOY, onClick: () => navigate(ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS) }
              : { label: ACC_STAGE_CLEAR_FILTER, onClick: () => navigate(ROUTES.DEV_TOOLS_ADK_MONITORING, { app: '' }) }
          }
        />
      </motion.div>
    );
  return <>{children}</>;
};
