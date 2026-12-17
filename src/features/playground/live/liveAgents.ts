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

// Which agents run a Live model, per environment (`local` or a deployed env id). Nothing declares it yet (`app-info`
// names no model, and a catalog record's `protocols` say only `adk` or `a2a`), so the Playground learns it from the
// runtime's own refusal of a `run_sse` turn, forgets it when a live session says the model has no Live support, and
// remembers the set in the browser for the next visit.
const STORAGE_KEY = 'acc.adk.liveAgents.v2';

/**
 * A Live model's refusal of a `run_sse` turn. Vertex AI: "gemini-3.8-live is not supported in the generateContent
 * API." The Gemini API now says it "only supports real-time bidirectional streaming ... (bidiGenerateContent)"; it used
 * to say "<model> is not found for API version v1beta, or is not supported for generateContent",
 * which any unknown model gets too, so it counts only when the model's name says Live or native audio.
 */
const VERTEX_LIVE_ONLY = /is not supported in the generateContent API/i;
const GEMINI_API_LIVE_ONLY = /[\w./-]*(?:live|native-audio)[\w.-]* is not found for API version [\w.]+, or is not supported for generateContent/i;
/**
 * The Gemini API's newer refusal, for every Live model it serves: "models/gemini-3.8-live only supports real-time
 * bidirectional streaming via WebSocket (bidiGenerateContent). Please use the Gemini Live API ... instead of
 * generateContent." It names the live method, so no model-name check is needed.
 */
const BIDI_ONLY = /only supports real-time bidirectional streaming[^.]*\(bidiGenerateContent\)/i;

/** A model with no Live support, as the live socket's close reason says it (Vertex AI: "... is not supported in the live api."). */
const NOT_LIVE = /is not supported in the live api|or is not supported for bidiGenerateContent/i;

export const isLiveModelError = (message: string | null | undefined): boolean =>
  !!message && (VERTEX_LIVE_ONLY.test(message) || GEMINI_API_LIVE_ONLY.test(message) || BIDI_ONLY.test(message));

export const isNotLiveModelError = (message: string | null | undefined): boolean => !!message && NOT_LIVE.test(message);

/** The remembered entry for an agent in one environment; `env` absent means its local runtime. */
export const liveAgentKey = (app: string, env?: string): string => `${app}@${env || 'local'}`;

export function readLiveAgents(): Set<string> {
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]') as unknown;
    return new Set(Array.isArray(stored) ? stored.filter((a): a is string => typeof a === 'string') : []);
  } catch {
    return new Set();
  }
}

/** `agents` with `key` added (`live`) or removed; the same set when nothing changes. */
export function withLiveAgent(agents: Set<string>, key: string, live: boolean): Set<string> {
  if (agents.has(key) === live) return agents;
  const next = new Set(agents);
  if (live) next.add(key);
  else next.delete(key);
  return next;
}

export function saveLiveAgents(agents: Set<string>): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...agents]));
  } catch {
    /* storage full or blocked: it is remembered for this page only */
  }
}

// Which agents have no avatar reply, per environment: Live Avatar is Vertex AI's, so an agent on the Gemini API refuses
// a `modalities=VIDEO` session ("Unknown name \"avatar_name\" at 'setup.avatar_config'", or "The requested combination
// of response modalities (VIDEO) is not supported"). Learned from that refusal, then remembered, so its camera opens a
// plain voice session and no avatar shows.
const NO_AVATAR_KEY = 'acc.adk.noAvatarAgents.v1';
const NO_AVATAR = /avatar_config|avatar_name|response modalities \(VIDEO\) is not supported/i;

export const isNoAvatarError = (message: string | null | undefined): boolean => !!message && NO_AVATAR.test(message);

export function readNoAvatarAgents(): Set<string> {
  try {
    const stored = JSON.parse(window.localStorage.getItem(NO_AVATAR_KEY) ?? '[]') as unknown;
    return new Set(Array.isArray(stored) ? stored.filter((a): a is string => typeof a === 'string') : []);
  } catch {
    return new Set();
  }
}

export function rememberNoAvatar(key: string): void {
  const agents = readNoAvatarAgents();
  if (agents.has(key)) return;
  agents.add(key);
  try {
    window.localStorage.setItem(NO_AVATAR_KEY, JSON.stringify([...agents]));
  } catch {
    /* storage full or blocked: asked again next visit */
  }
}
