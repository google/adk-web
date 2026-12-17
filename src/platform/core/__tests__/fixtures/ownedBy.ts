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
 * Which sample agents are the signed-in person's: a local repo, or an Owner detail naming them ("You" or the session
 * email). `main` has no owner scope (Builder lists every hub agent), so tests that compare a Builder's own
 * agents narrow the sample fleet with this rule themselves.
 */
import type { AgentRow } from '../../../../hub/index.ts';
import { ACC_SCALE_DETAIL_OWNER, ACC_SCALE_OWNER_YOU } from '../../../../copy.ts';
import { rowDetail } from '../../../metrics/fleetKpis.ts';

const ownerIsMe = (owner: string | undefined, email: string | null | undefined): boolean => {
  const o = owner?.trim();
  if (!o) return false;
  if (o === ACC_SCALE_OWNER_YOU) return true;
  const me = email?.trim().toLowerCase();
  return !!me && o.toLowerCase() === me;
};

/** Whether the person owns the agent these rows describe (fleet group rows aside). */
export function isOwnedBy(rows: readonly AgentRow[], email: string | null | undefined): boolean {
  return rows.some(
    (r) => r.kind !== 'group' && r.kind !== 'fleet' && (r.target === 'local' || ownerIsMe(rowDetail(r, [ACC_SCALE_DETAIL_OWNER]), email)),
  );
}
