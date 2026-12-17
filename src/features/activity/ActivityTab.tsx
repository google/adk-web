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

// Inspector's Activity tab: the agent in scope only.
import React from 'react';
import { useActivityFeed } from '../../hub/activityStore.ts';
import { ActivityEmpty, ActivityList, ActivityUnsupported } from './ActivityParts.tsx';
import { inScope } from './activityFormat.ts';
import { useActivityScope } from './useActivityScope.ts';

export const ActivityTab: React.FC = () => {
  const { state, rows } = useActivityFeed();
  const scope = useActivityScope();
  const mine = rows.filter((r) => inScope(r, scope));
  return (
    <div id="adk-inspector-view-activity" className="flex min-h-0 flex-1 flex-col pt-2">
      {state === 'unsupported' ? (
        <ActivityUnsupported />
      ) : state === 'connecting' ? null : mine.length === 0 ? (
        <ActivityEmpty />
      ) : (
        <ActivityList id="adk-inspector-activity-list" rows={mine} />
      )}
    </div>
  );
};
