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

import { clearKeptRows } from '../../hub/lastGoodRows.ts';
import { clearKeptEvalRuns, stopKeptEvalRuns } from '../../hub/keptEvalRuns.ts';
import { holdQuietSignIn } from './quietSignIn.ts';

/** The team instance's sign-out endpoint; it accepts only a same-origin POST. */
const LOGOUT_PATH = '/auth/logout';

/**
 * Signs out of the team instance. A real form POST, not fetch: the browser sends
 * `Origin` and follows the hub's redirect, so no confirmation page shows. Holds the quiet renewal first, so the
 * page that loads stays signed out, and drops the person's kept rows and kept eval run lists, which the next person on
 * the browser must not see. The form waits for the lists to go (at most `CLEAR_WAIT_MS`): a page that unloads first
 * can abandon the delete.
 */
const CLEAR_WAIT_MS = 1000;

export const signOutOfTeamInstance = () => {
  holdQuietSignIn();
  // No read that lands from here on may keep a list again.
  stopKeptEvalRuns();
  void Promise.race([clearKeptEvalRuns(), new Promise((resolve) => setTimeout(resolve, CLEAR_WAIT_MS))]).then(postLogout);
};

const postLogout = () => {
  clearKeptRows();
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = LOGOUT_PATH;
  form.hidden = true;
  document.body.appendChild(form);
  form.submit();
};
