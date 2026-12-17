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

// Copy seam for the Playground lane.

// Deploy CLI command (the exact `agents-cli deploy` command run by the Deploy dialog).
export const ADK_DEPLOY_DIALOG_CLI_LABEL = 'Terminal';
export const ADK_DEPLOY_DIALOG_CLI_NOTE =
  'This will run through the local agents-cli hub. You can also run this command from the agent directory in your terminal:';

// Chat on the team instance (`--host remote`): no local runtime, so chat needs a deployed env.
export const ADK_PLAYGROUND_NO_DEPLOYED_ENV =
  'This agent has no deployed environment, and the team instance has no local runtime to chat with. Open it locally: run `agents-cli hub serve`.';

// Live sessions: agents on a Live (bidi streaming) model, over the runtime's `/run_live` socket.
export const ADK_LIVE_NOT_AVAILABLE = 'Live sessions need the agents-cli hub. Open Agent Command Center with `agents-cli hub serve`.';
export const ADK_LIVE_CAPTION_IDLE = 'This agent runs a Live model: talk or type over a live session.';
export const ADK_LIVE_CAPTION_CONNECTING = 'Opening a live session…';
export const ADK_LIVE_CAPTION_OPEN = 'Live session open. Talk or type.';
export const ADK_LIVE_CAPTION_LISTENING = 'Live session open. Listening.';
export const ADK_LIVE_START = 'Start live session';
export const ADK_LIVE_STOP = 'End session';
export const ADK_LIVE_MIC = 'Microphone';
export const ADK_LIVE_MIC_NOT_LIVE = 'This agent doesn’t use a Live model, so voice chat is off';
export const ADK_LIVE_ENDED = 'The live session ended: {reason}';
export const ADK_LIVE_FAILED = 'The live session couldn’t open. Check that the agent is running, then try again.';
export const ADK_LIVE_CAMERA = 'Camera';
export const ADK_LIVE_AVATAR = 'The agent, answering as a video';
export const ADK_LIVE_SELF_VIEW = 'Your camera, as the agent sees it';
export const ADK_LIVE_CAMERA_FAILED = 'The camera couldn’t start. Check that your browser has camera permission and that a camera is connected.';
export const ADK_LIVE_MIC_FAILED = 'The microphone couldn’t start. Check that your browser has microphone permission and that a microphone is connected.';
export const ADK_LIVE_AGENT_RUNTIME = 'Live chat works with agents on Cloud Run and local agents, not Agent Runtime yet.';

// A tool's sign-in (adk_request_credential), as adk web runs it.
export const ADK_OAUTH_TITLE = 'Sign in to continue';
/** The card's subtitle: where the consent page is. */
export const adkOAuthSubtitle = (host: string) => `A tool needs your permission at ${host}`;
export const ADK_OAUTH_AGENT_IDENTITY = 'Agent identity';
export const ADK_OAUTH_WAITING = 'Finish signing in in the window that opened.';
export const ADK_OAUTH_BLOCKED = 'Your browser blocked the sign-in window. Sign in to open it.';
export const ADK_OAUTH_DENIED = 'Sign-in was canceled ({error})';
export const ADK_OAUTH_FAILED = 'Sign-in failed: {error}';
export const ADK_OAUTH_SENDING = 'Signed in. Continuing…';
export const ADK_OAUTH_DONE = 'Signed in';
export const ADK_OAUTH_SIGN_IN = 'Sign in';
export const ADK_OAUTH_REOPEN = 'Open sign-in again';
export const ADK_OAUTH_READ_ONLY = 'The agent asked for a sign-in here.';

// Empty-session splash (concise, human, actionable heading alone, no subtext).
export const ADK_PLAYGROUND_SPLASH_TITLE = 'What do you want to test?';

// An eval trial's session, read only (`?session=eval~<run id>:<trajectory id>`).
export const ADK_EVAL_SESSION_READ_ONLY = 'This is an eval session from the run bundle, so it’s read-only';
export const ADK_EVAL_SESSION_NEW = 'New session';

const LOCAL_LANGUAGE_LABELS: Record<string, string> = {
  go: 'Go',
  java: 'Java',
  kotlin: 'Kotlin',
  python: 'Python',
  typescript: 'TypeScript',
};

/** Status copy when the local agent uses a language without local HTTP runtime support. */
export const adkPlaygroundLocalRuntimeUnsupported = (language?: string | null): string => {
  const key = language?.trim().toLowerCase() ?? '';
  const label = key ? (LOCAL_LANGUAGE_LABELS[key] ?? `${key[0].toUpperCase()}${key.slice(1)}`) : '';
  return label
    ? `Local Playground isn’t supported for ${label} agents yet. Deploy this agent to test it in Cloud Run or Agent Runtime.`
    : 'Local Playground isn’t supported for this language yet. Deploy this agent to test it in Cloud Run or Agent Runtime.';
};
export const ADK_PLAYGROUND_TRY_DEPLOYMENT = 'Try a deployment';
export const ADK_PLAYGROUND_VIEW_DEPLOYMENTS = 'View deployments';

/** Runtime log location appended under a Playground run error when the hub supplies `details.log_path`. */
export const adkPlaygroundRuntimeLogPath = (path: string) => `See runtime log: ${path}`;
