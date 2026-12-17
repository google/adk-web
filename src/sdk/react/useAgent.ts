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

import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createAgent, type Agent, type AgentOptions, type PendingApproval } from '../core/agent/agent.ts';

type EventLike = Event | { nativeEvent: Event } | undefined;

export interface UseAgentResult {
  /** The agent bridge, once mounted: `snapshot`, `act`, `query`, `subscribe`. Hand it to your model through `agentTools`. */
  agent: Agent | null;
  /** The destructive steps waiting for a person, oldest first. Render them inside `data-agent-hidden`. */
  approvals: readonly PendingApproval[];
  /** Approves a waiting step with the event of the person's press (a trusted event). */
  approve(id: string, event: EventLike): boolean;
  deny(id: string): boolean;
}

const NONE: readonly PendingApproval[] = [];

function createHolder() {
  let current: Agent | null = null;
  let stopCurrent: (() => void) | null = null;
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const listener of [...listeners]) listener();
  };
  return {
    get: () => current,
    set(next: Agent | null) {
      stopCurrent?.();
      current = next;
      stopCurrent = next ? next.onApprovals(emit) : null;
      emit();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/**
 * `createAgent` for a component: the bridge, and its waiting approvals as React state. Every option is read when
 * used. The bridge lives from mount until unmount; unmounting denies every waiting step.
 *
 * ```tsx
 * const { agent, approvals, approve, deny } = useAgent({ root: () => pageRef.current });
 * <div data-agent-hidden>{approvals.map((a) => <button onClick={(e) => approve(a.id, e)}>Approve</button>)}</div>
 * ```
 */
export function useAgent(options: AgentOptions = {}): UseAgentResult {
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });
  const [holder] = useState(createHolder);
  useLayoutEffect(() => {
    const read = () => latest.current;
    const live: AgentOptions = {
      root: () => read().root?.(),
      get allow() {
        return read().allow;
      },
      get confirm() {
        return read().confirm;
      },
      get destructive() {
        return read().destructive;
      },
      get words() {
        return read().words;
      },
      get timeout() {
        return read().timeout;
      },
      get trusted() {
        return read().trusted;
      },
      get announce() {
        return read().announce;
      },
      get messages() {
        return read().messages;
      },
    };
    const agent = createAgent(live);
    holder.set(agent);
    return () => {
      holder.set(null);
      agent.destroy();
    };
  }, [holder]);
  const approvals = useSyncExternalStore(holder.subscribe, () => holder.get()?.approvals() ?? NONE, () => NONE);
  return {
    agent: holder.get(),
    approvals,
    approve: (id, event) => holder.get()?.approve(id, event) ?? false,
    deny: (id) => holder.get()?.deny(id) ?? false,
  };
}
