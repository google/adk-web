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
 * Manager Home's table cap: shows the first `HOME_DIGEST_ROWS` rows of a long table
 * in its current sort and filter, followed by one link to the full list at `fleet-detail/<group>/<detail>`.
 */
import { createContext, createElement, useContext, type ReactNode } from 'react';

export const HOME_DIGEST_ROWS = 5;

export interface HomeDigest {
  cap: number | null;
}

const OFF: HomeDigest = { cap: null };
const ON: HomeDigest = { cap: HOME_DIGEST_ROWS };

const HomeDigestContext = createContext<HomeDigest>(OFF);

export const useHomeDigest = (): HomeDigest => useContext(HomeDigestContext);

export const HomeDigest = ({ children }: { children?: ReactNode }) =>
  createElement(HomeDigestContext.Provider, { value: ON }, children);
