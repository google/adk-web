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

// Avatar tile for a scenario Person: their photo, or initials on the Person's
// agent-palette color when they have none. Groups get a group glyph instead of initials. Unknown ids fall back to
// a neutral tile with the id's first letter.
import React from 'react';
import { Avatar } from '../../foundation/Avatar.tsx';
import { Icon } from '../../../styles/Icons.tsx';
import type { Person } from './person.ts';

/** Person.color → agent identity palette (the palette has no green; cyan is closest). */
const PALETTE: Record<Person['color'], string> = {
  blue: 'blue',
  purple: 'purple',
  orange: 'orange',
  teal: 'teal',
  pink: 'pink',
  green: 'cyan',
  grey: 'grey',
};

const personColorVars = (color: Person['color'] | undefined) => {
  const hue = PALETTE[color ?? 'grey'];
  return {
    background: `var(--color-ge-agents-${hue})`,
    foreground: `var(--color-ge-agents-on-${hue})`,
  };
};

export const isGroup = (person: Person | undefined): boolean =>
  person?.id === 'regional-managers' || (person?.email.startsWith('regional-') ?? false);

export interface PersonAvatarProps {
  person: Person | undefined;
  /** Shown when the person can't be resolved. */
  fallbackId?: string;
  size?: number;
}

/** UI kit icon scale: m 20 from the 32px (lg) avatar up, s 16 below, 12 for the 20px chip avatar. */
const groupGlyphSize = (size: number) => (size >= 32 ? 20 : size >= 24 ? 16 : 12);

export const PersonAvatar: React.FC<PersonAvatarProps> = ({ person, fallbackId, size = 32 }) => {
  const { background, foreground } = personColorVars(person?.color);
  if (isGroup(person)) {
    return (
      <span
        aria-hidden="true"
        className="flex shrink-0 items-center justify-center rounded-full"
        style={{ width: size, height: size, background, color: foreground }}
      >
        <Icon rounded size={groupGlyphSize(size)}>group</Icon>
      </span>
    );
  }
  return (
    <Avatar
      src={person?.photo}
      alt={person?.name ?? fallbackId ?? '?'}
      size={size}
      backgroundColor={background}
      textColor={foreground}
      className="shrink-0"
    />
  );
};
