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
 * A header's slot for a body's own control: portals a body control (such as Key metrics'
 * Edit) into a Manager Home group header so all section headers share consistent trailing actions.
 */
import React, { createContext, useContext } from 'react';
import { createPortal } from 'react-dom';

const HostContext = createContext<HTMLElement | null | undefined>(undefined);

export const HeaderControlSlot: React.FC<{ host: HTMLElement | null; children: React.ReactNode }> = ({ host, children }) => (
  <HostContext.Provider value={host}>{children}</HostContext.Provider>
);

/** True under a header that holds its body's control. */
export const useHeaderControlSlot = (): boolean => useContext(HostContext) !== undefined;

/** The body's control, in its header's slot (or in place when no header holds one). */
export const HeaderControl: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const host = useContext(HostContext);
  if (host === undefined) return <>{children}</>;
  return host ? createPortal(children, host) : null;
};
