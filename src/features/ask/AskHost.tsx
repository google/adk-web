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
 * The ask layer's global host (Oct 22, problem 7). Mounted once by `AccShell` on every ADK page.
 * Listens for ⌘K / Ctrl+K from anywhere and mounts `AccCommandBar`; other surfaces open it via `openAccCommandBar`.
 *
 * ⌘K decides by the page: on Home (any view tab, empty workspace included) it
 * focuses the visible Home search field and never opens the lightbox; on non-Home pages with the inline top-bar search
 * mounted it toggles that inline search; otherwise it toggles the command bar.
 */
import React, { useEffect } from 'react';
import { CommandBar } from './CommandBar.tsx';
import {
  askBarIsOpen,
  askBarText,
  closeAccCommandBar,
  setAccCommandBarOpen,
  useCommandBarOpen,
} from '../../platform/ask/askBarStore.ts';
import { focusHomeSearch, homeSearchOnHome, toggleTopBarSearch } from '../../platform/ask/homeSearchStore.ts';
import { ACC_SHORTCUTS } from '../../sdk/core/platform/shortcuts.ts';
import { useAccShortcuts } from '../../contexts/accShortcuts.ts';

export const AskHost: React.FC = () => {
  const open = useCommandBarOpen();
  useAccShortcuts([
    {
      keys: ACC_SHORTCUTS.commandBar,
      allowInInput: true,
      underModal: true,
      run: () => {
        if (homeSearchOnHome()) {
          if (askBarIsOpen()) closeAccCommandBar();
          focusHomeSearch();
          return;
        }
        if (askBarIsOpen()) {
          closeAccCommandBar();
          return;
        }
        if (toggleTopBarSearch()) return;
        setAccCommandBarOpen(true);
      },
    },
  ]);
  useEffect(() => () => closeAccCommandBar(), []);
  return <CommandBar open={open} onClose={closeAccCommandBar} initialText={askBarText()} />;
};
