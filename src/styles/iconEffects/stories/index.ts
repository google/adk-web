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
 * Every left-panel glyph's story, and the account mark's. One file per glyph; a file whose
 * story is `null` holds still until someone authors it (its comment names the intended story). The format and how to
 * author one: `../iconStrokes.ts`. A glyph not listed here holds still too.
 */
import type { IconStoryEntry } from '../iconStrokes.ts';
import { story as account_tree } from './account_tree.ts';
import { story as arrow_back } from './arrow_back.ts';
import { story as attach_money } from './attach_money.ts';
import { story as chat_bubble } from './chat_bubble.ts';
import { story as dataset } from './dataset.ts';
import { story as fact_check } from './fact_check.ts';
import { story as forum } from './forum.ts';
import { story as home } from './home.ts';
import { story as lightbulb } from './lightbulb.ts';
import { story as mark } from './mark.ts';
import { story as monitoring } from './monitoring.ts';
import { story as notifications } from './notifications.ts';
import { story as rocket_launch } from './rocket_launch.ts';
import { story as search } from './search.ts';
import { story as settings } from './settings.ts';
import { story as terminal } from './terminal.ts';
import { story as trending_up } from './trending_up.ts';
import { story as view_timeline } from './view_timeline.ts';
import { story as widgets } from './widgets.ts';

/** Glyph name → story (or `null`: no story yet). Builder rows first, then the Manager's. */
export const ICON_STORIES: Readonly<Record<string, IconStoryEntry>> = {
  home,
  arrow_back,
  search,
  account_tree,
  forum,
  fact_check,
  dataset,
  rocket_launch,
  // Traces: `view_timeline`; `chat_bubble` stays registered for any surface still drawing it live.
  view_timeline,
  chat_bubble,
  monitoring,
  lightbulb,
  widgets,
  terminal,
  settings,
  notifications,
  attach_money,
  trending_up,
};

/** The account avatar's story (`ICON_FX_MARK`). */
export const MARK_STORY: IconStoryEntry = mark;
