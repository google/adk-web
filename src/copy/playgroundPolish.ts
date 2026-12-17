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

// Copy seam for Playground floating panel & composer banner polish.
// Re-exported from src/copy.ts: import from there like any other string.

export const ADK_PLAYGROUND_CLOUD_WHY_LABEL = 'Why choose a deployment';
export const ADK_PLAYGROUND_CLOUD_WHY = '{agent} runs only in Google Cloud, so messages go to one of its deployments.';
export const ADK_PLAYGROUND_CLOUD_PICK = 'Choose a deployment';
export const ADK_PLAYGROUND_NO_TARGET = '{agent} isn’t running locally on this machine and has no deployment to talk to.';

export const ACC_ENV_PICKER = 'Environment';
export const ACC_ENV_LOCAL = 'Local';
export const ACC_ENV_PROD = 'Production';
export const ACC_ENV_STAGING = 'Staging';
export const ACC_ENV_DEV = 'Development';
export const ACC_ENV_NOT_DEPLOYED = 'Not deployed';
export const ACC_O30S_LOCAL_DETAIL = 'Running on this machine';
export const ADK_TRY_SWITCHER_FAILED = 'Deployment failed';
export const ADK_TRY_SWITCHER_LOADING = 'Loading deployments';
export const ADK_TRY_SWITCH_TO_LOCAL = 'Switch to Local';
export const adkTryBannerUnreachable = (name: string, message: string): string => `Can’t reach ${name}: ${message}`;
export const ADK_TRY_BANNER_PROD_LIVE = 'Live traffic';
export const ADK_TRY_BANNER_SAMPLE_ONLY = 'Sample replies';
export const ADK_TRY_BANNER_PROD_LIVE_SAMPLE = 'Live traffic, sample replies';
export const ADK_PLAYGROUND_COMPOSER_PROD = 'Message {agent} in Production (live traffic)';
export const ADK_TRY_CHANGE_USER = 'Change user ID';
export const ADK_TRY_USER_DIALOG_TITLE = 'Talk as user ID';
export const ADK_TRY_USER_SAVE = 'Update';
export const ADK_TRY_SWITCH_BUSY = 'Wait for the current response to finish before switching environments';
