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

// Copy seam for shape-aware Applies-to and generic Extension Settings.
// Re-exported from src/copy.ts: import from `copy.ts` like any other string.

/** Generic Settings section (`extension-settings/v1`). */
export const ACC_EXT_SETTINGS_SECTION_TITLE = 'Settings';
export const ACC_EXT_SETTINGS_SAVE = 'Save';
export const ACC_EXT_SETTINGS_SAVING = 'Saving...';
export const ACC_EXT_SETTINGS_RESET = 'Reset';
export const ACC_EXT_SETTINGS_NO_AGENTS = 'No agents available';
export const ACC_EXT_SETTINGS_CHOOSE_AGENTS = 'Choose agents';
export const ACC_EXT_SETTINGS_SEARCH_AGENTS = 'Search';
export const ACC_EXT_SETTINGS_READ_ONLY_NOTE = 'Settings are read-only in this view.';
export const ACC_EXT_SETTINGS_REMOTE_USER_NOTE =
  'Your user settings save in this browser for your account. Project, fleet, and agent settings are read-only.';
export const ACC_EXT_SETTINGS_SAVE_ERROR = 'Could not save setting.';

/** Source scope pill labels (`effective_from`: default | user | project | agent | fleet). */
export const ACC_EXT_SETTINGS_SOURCE_LABELS: Readonly<Record<'default' | 'user' | 'project' | 'agent' | 'fleet', string>> = {
  default: 'Default',
  user: 'User',
  project: 'Project',
  agent: 'Agent',
  fleet: 'Fleet',
};

/** Validation hints and errors for typed settings. */
export const ACC_EXT_SETTINGS_NUMBER_INVALID = 'Enter a valid number.';
export const ACC_EXT_SETTINGS_SECRET_REF_HINT =
  'Secret Manager reference (projects/.../secrets/...) or ${VAR} only. Never enter a literal secret.';
export const ACC_EXT_SETTINGS_SECRET_REF_INVALID =
  'Literal secrets are not allowed. Use projects/<project>/secrets/<name> or ${VAR}.';
export const ACC_EXT_SETTINGS_SECRET_REF_PLACEHOLDER = 'projects/my-project/secrets/my-secret or ${MY_SECRET}';
