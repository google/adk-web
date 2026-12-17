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

/** The word for each kind of row: the Kind line of a group, the step title, and the screen-reader prefix of a row. */
import type { Row } from './model.ts';
import {
  TRAJ_KIND_AGENT,
  TRAJ_KIND_EPISODE,
  TRAJ_KIND_MODEL,
  TRAJ_KIND_NODE,
  TRAJ_KIND_REPLY,
  TRAJ_KIND_RUN,
  TRAJ_KIND_TOOL,
  TRAJ_KIND_TURN,
  TRAJ_KIND_USER,
} from '../../../copy.ts';

const KIND_LABEL: Record<string, string> = {
  model: TRAJ_KIND_MODEL,
  tool: TRAJ_KIND_TOOL,
  user: TRAJ_KIND_USER,
  reply: TRAJ_KIND_REPLY,
  turn: TRAJ_KIND_TURN,
  agent: TRAJ_KIND_AGENT,
  node: TRAJ_KIND_NODE,
  run: TRAJ_KIND_RUN,
  ep: TRAJ_KIND_EPISODE,
};

export const rowKindLabel = (row: Pick<Row, 'kind'>): string => KIND_LABEL[row.kind] ?? row.kind;
