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

// Playground starter prompts backed by the agent's real eval dataset cases, ordered by recent eval failures first and
// newest cases next. Agents without datasets (or deployed-only agents with no local repo) show no starter list.
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { agentId } from '../../platform/core/runtimeScope.ts';
import { listEvalDatasetsShared } from '../../platform/evals/evalDatasetList.ts';
import { listEvalRunsShared } from '../../platform/evals/evalRunList.ts';
import { useHubClient } from '../../platform/query/index.ts';
import {
  staleFor,
  type EvalDatasetDoc,
  type EvalRunDoc,
  type EvalRunRecord,
} from '../../hub/index.ts';

/** The most dataset-backed starter prompts shown above the composer. */
export const ADK_STARTER_MAX = 3;

const MAX_DATASETS_READ = 5;
const MAX_FAILED_RUNS_READ = 2;

const starterPromptsKey = (app: string) => ['adk', 'starter-prompts', app] as const;

export interface PlaygroundStarters {
  prompts: string[];
}

const EMPTY_STARTERS: PlaygroundStarters = { prompts: [] };

type DatasetCase = EvalDatasetDoc['dataset']['cases'][number];

const asObj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

function textFromParts(parts: unknown): string {
  if (!Array.isArray(parts)) return '';
  return parts
    .map((p) => {
      const po = asObj(p);
      return po && typeof po.text === 'string' ? po.text : '';
    })
    .filter(Boolean)
    .join('\n')
    .trim();
}

/** Extracts the initial user prompt from a single-turn or multi-turn dataset case. */
function extractCasePrompt(c: DatasetCase): string {
  if (typeof c.prompt === 'string' && c.prompt.trim()) return c.prompt.trim();

  const refTurnUser = c.reference?.turns?.[0]?.user;
  if (typeof refTurnUser === 'string' && refTurnUser.trim()) return refTurnUser.trim();

  const agentData = asObj(c.agent_data);
  const turns = agentData && Array.isArray(agentData.turns) ? agentData.turns : [];
  for (const rawTurn of turns) {
    const turn = asObj(rawTurn);
    const events = turn && Array.isArray(turn.events) ? turn.events : [];
    for (const rawEvent of events) {
      const event = asObj(rawEvent);
      if (!event) continue;
      const content = asObj(event.content);
      const role = typeof content?.role === 'string' ? content.role : undefined;
      if (event.author !== 'user' && role !== 'user') continue;
      const text = textFromParts(content?.parts);
      if (text) return text;
    }
  }
  return '';
}

function parseTimestampMs(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw < 1e12 ? raw * 1000 : raw;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function caseTimestampMs(c: DatasetCase): number | null {
  const meta = asObj(c.metadata);
  const direct = parseTimestampMs(meta?.created_at);
  if (direct !== null) return direct;
  const adk = asObj(meta?.adk);
  return parseTimestampMs(adk?.creation_timestamp);
}

function runTimestampMs(r: EvalRunRecord): number {
  return parseTimestampMs(r.finished_at ?? r.created_at ?? r.updated_at) ?? 0;
}

interface CandidateCase {
  caseId: string;
  prompt: string;
  createdAt: number | null;
  seq: number;
}

export function useStarterPrompts(app: string): PlaygroundStarters {
  const hub = useHubClient();
  const read = useQuery<PlaygroundStarters>({
    queryKey: starterPromptsKey(app),
    queryFn: async ({ signal }) => {
      const id = agentId(app);
      const [datasetsRes, runsRes] = await Promise.allSettled([
        listEvalDatasetsShared(hub, id, signal),
        listEvalRunsShared(hub, id, undefined, signal),
      ]);
      const datasetsDoc = datasetsRes.status === 'fulfilled' ? datasetsRes.value : null;
      if (!datasetsDoc || datasetsDoc.datasets.length === 0) return EMPTY_STARTERS;

      const datasetDocs = await Promise.allSettled(
        datasetsDoc.datasets.slice(0, MAX_DATASETS_READ).map((d) => hub.getEvalDataset(id, d.id, signal)),
      );
      const candidates: CandidateCase[] = [];
      let seq = 0;
      for (const res of datasetDocs) {
        if (res.status !== 'fulfilled') continue;
        const ds = res.value.dataset;
        for (const c of ds.cases) {
          const prompt = extractCasePrompt(c);
          if (!prompt) continue;
          candidates.push({
            caseId: c.eval_case_id,
            prompt,
            createdAt: caseTimestampMs(c),
            seq: seq++,
          });
        }
      }
      if (candidates.length === 0) return EMPTY_STARTERS;

      const runsDoc = runsRes.status === 'fulfilled' ? runsRes.value : null;
      const failureRank = new Map<string, number>();
      if (runsDoc && runsDoc.runs.length > 0) {
        const failedRuns = [...runsDoc.runs]
          .sort((a, b) => runTimestampMs(b) - runTimestampMs(a))
          .filter((r) => (r.counts.failed ?? 0) > 0 || (r.counts.errored ?? 0) > 0)
          .slice(0, MAX_FAILED_RUNS_READ);
        if (failedRuns.length > 0) {
          const runDetails = await Promise.allSettled(
            failedRuns.map((r) => hub.getEvalRun(id, r.run_id, undefined, signal)),
          );
          let rank = 0;
          for (const res of runDetails) {
            if (res.status !== 'fulfilled') continue;
            const runDoc: EvalRunDoc = res.value;
            for (const c of runDoc.cases) {
              if ((c.outcome === 'fail' || c.outcome === 'error') && !failureRank.has(c.case_id)) {
                failureRank.set(c.case_id, rank++);
              }
            }
          }
        }
      }

      const failedCandidates = candidates
        .filter((c) => failureRank.has(c.caseId))
        .sort((a, b) => failureRank.get(a.caseId)! - failureRank.get(b.caseId)!);
      const otherCandidates = candidates
        .filter((c) => !failureRank.has(c.caseId))
        .sort((a, b) => {
          const ta = a.createdAt;
          const tb = b.createdAt;
          if (ta !== null && tb !== null && ta !== tb) return tb - ta;
          if (ta !== null && tb === null) return -1;
          if (ta === null && tb !== null) return 1;
          return b.seq - a.seq;
        });

      const seenPrompts = new Set<string>();
      const picked: CandidateCase[] = [];
      for (const c of [...failedCandidates, ...otherCandidates]) {
        if (seenPrompts.has(c.prompt)) continue;
        seenPrompts.add(c.prompt);
        picked.push(c);
        if (picked.length >= ADK_STARTER_MAX) break;
      }

      if (picked.length === 0) return EMPTY_STARTERS;
      return {
        prompts: picked.map((p) => p.prompt),
      };
    },
    enabled: !!app,
    staleTime: staleFor('detail'),
    refetchOnWindowFocus: false,
  });
  return useMemo(() => read.data ?? EMPTY_STARTERS, [read.data]);
}
