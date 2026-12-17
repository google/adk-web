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

import React from 'react';
import { useNavReselectCount } from './navRailReselect.ts';

/**
 * Mounts `children` afresh whenever the nav rail item for `route` is clicked while you're on it:
 * a new session with every default, as if you'd just arrived (Models,
 * Agents and Apps). Presenter options remembered in localStorage carry over; the session doesn't.
 */
export const RemountOnNavReselect: React.FC<{ route: string; children: React.ReactNode }> = ({ route, children }) => {
  const count = useNavReselectCount(route);
  return <React.Fragment key={count}>{children}</React.Fragment>;
};
