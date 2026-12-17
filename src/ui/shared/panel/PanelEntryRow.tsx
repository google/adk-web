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
import { Icon } from '../../../styles/Icons.tsx';
import { fillCopy } from '../conversation/threadParts.tsx';
import { ACC_PANEL_OPEN_ENTRY } from '../../../copy.ts';
import { PANEL_ROW_INSET } from './PanelSection.tsx';
import { ACC_ROW_HOVER } from '../hoverInk.ts';
import { SkeletonBone } from '../../feedback/Skeleton.tsx';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

interface PanelEntryRowProps {
  id: string;
  /** A ligature, or a node such as the app's build spinner (`AppRowGlyph`). */
  icon: string | React.ReactNode;
  /** The artifact's name ("Trace", "Graph", the plan's title). */
  title: string;
  /**
   * A short value on the title's line, at its end in Body S muted ("3 runs · last 2.1 s", "1 agent ·
   * 2 tools"), or a node such as a shimmer. Leave it out when there is nothing to say: a row never
   * restates an empty state.
   */
  status?: React.ReactNode;
  /** The status as text, for the accessible name, when `status` is a node. */
  statusText?: string;
  /** Between the text and the chevron (the design system's colors). */
  trailing?: React.ReactNode;
  /**
   * Where the glyph starts. `panel` (default): on the card panel's content edge, 8px into the row
   * (`PANEL_ROW_INSET`). `plan`: 4px in, which the plan pulls back onto its text edge.
   */
  lead?: 'panel' | 'plan';
  /** What the row opens, for its accessible name ("Open plan"). */
  target: string;
  /** Gets the click: its `detail` is 0 for a keyboard press, so a drill can move focus into the view it opens. */
  onOpen: (e: React.MouseEvent<HTMLButtonElement>) => void;
}

/**
 * An entry row in the card panel (Graph, Trace, Events): a UI kit list item, the whole row one
 * button, one line (the App builder reference draws every right-panel item on one
 * line). Leading 20px glyph, 8px to the title in Body M, its value at the line's end in Body S
 * muted, then a muted `chevron_right`: it opens the artifact. The title keeps its width and the
 * value gives way (truncates) first. Hover paints the state layer over the whole row, from the
 * column's edge, while the glyph, text and chevron keep their ink (hover
 * highlights the container, never underlines); the focus ring is drawn inside the row.
 */
export const PanelEntryRow: React.FC<PanelEntryRowProps> = ({
  id,
  icon,
  title,
  status,
  statusText,
  trailing,
  target,
  lead = 'panel',
  onOpen,
}) => {
  const said = statusText ?? (typeof status === 'string' && status ? status : undefined);
  return (
    <button
      id={id}
      type="button"
      onClick={onOpen}
      // Starts with the visible title (label in name), then its value, then where it goes.
      aria-label={`${said ? `${title}, ${said}` : title}. ${fillCopy(ACC_PANEL_OPEN_ENTRY, { name: target })}`}
      className={cn(
        ACC_ROW_HOVER,
        'relative isolate flex w-full min-w-0 items-center gap-2 py-2 text-left',
        lead === 'plan' ? 'pl-1 pr-2' : PANEL_ROW_INSET,
      )}
    >
      <span aria-hidden className="flex size-5 shrink-0 items-center justify-center text-ui-on-surface">
        {typeof icon === 'string' ? <Icon size={20}>{icon}</Icon> : icon}
      </span>
      {/* The value's slot grows from 0, so the title takes its own width first and only a long one truncates. */}
      <span className="min-w-0 truncate body-medium text-ui-on-surface">{title}</span>
      <span aria-hidden className="flex min-w-0 flex-1 justify-end">
        {typeof status === 'string' ? <span className="truncate body-small text-ui-on-surface-variant">{status}</span> : status}
      </span>
      {trailing}
      <Icon
        aria-hidden
        size={20}
        className="shrink-0 text-ui-on-surface-variant"
      >
        chevron_right
      </Icon>
    </button>
  );
};

/** Title and value lengths, px, per row, so the rows read as entries of different lengths. */
const SKELETON_ROWS = [
  [176, 72],
  [136, 56],
  [156, 64],
] as const;

/**
 * Entry rows while their list loads: each row's frame as `PanelEntryRow` draws it (the 20px glyph
 * slot, the title, the value at the end, the chevron's slot), a bone where the glyph and each run of words will stand.
 * No words: decorative (`aria-hidden`), the host's status names what loads.
 */
export const PanelEntryRowSkeleton: React.FC<{ rows?: number }> = ({ rows = 2 }) => (
  <div aria-hidden data-panel-entry-skeleton="" className="flex flex-col">
    {Array.from({ length: rows }, (_, i) => {
      const [title, value] = SKELETON_ROWS[i % SKELETON_ROWS.length];
      return (
        <div key={i} className={cn('flex w-full min-w-0 items-center gap-2 py-2', PANEL_ROW_INSET)}>
          <span className="flex size-5 shrink-0 items-center justify-center">
            <SkeletonBone shape="circle" width={16} delay={i * 80} />
          </span>
          <span className="flex h-[1lh] min-w-0 items-center body-medium">
            <SkeletonBone width={title} delay={i * 80 + 40} />
          </span>
          <span className="flex min-w-0 flex-1 justify-end">
            <span className="flex h-[1lh] items-center body-small">
              <SkeletonBone width={value} delay={i * 80 + 80} />
            </span>
          </span>
          <span className="size-5 shrink-0" />
        </div>
      );
    })}
  </div>
);
