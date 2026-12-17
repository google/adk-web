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

// Hosts `useFollow()` once at shell level so follow and the activity stream stay active without the strip.
import React, { createContext, useContext } from 'react';
import { useFollow, type Follow } from './useFollow.ts';

const FollowContext = createContext<Follow | null>(null);

export const FollowProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const follow = useFollow();
  return <FollowContext.Provider value={follow}>{children}</FollowContext.Provider>;
};

export const useFollowState = (): Follow | null => useContext(FollowContext);
