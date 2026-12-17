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
import {
  LABEL_PREVIEW,
  LABEL_SHARED,
  LABEL_STATUS,
  LABEL_REJECTED_BRANCH,
  LABEL_NEEDS_REVIEW,
  STATUS_DRAFT,
  LABEL_LABEL,
} from '../../copy.ts';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

export type BadgeVariant = 'preview' | 'new' | 'draft' | 'in-review' | 'shared' | 'rejected' | 'status' | 'enterprise' | 'beta' | 'important' | 'tonal' | 'primary' | 'blue' | 'purple' | 'cyan' | 'red' | 'outline' | 'grey' | 'yellow' | 'green' | 'label' | 'soft';

interface StatusBadgeProps extends React.HTMLAttributes<HTMLDivElement> {
  variant: BadgeVariant;
  label?: React.ReactNode;
  compact?: boolean;
  badgeStyle?: 'vibrant' | 'light';
}

// UI kit badge colors. Storybook defines two badge states: Label (On Surface
// Low pill, On Surface text) and Soft (an Accent Fixed dot). The semantic
// variants map onto UI kit roles so every badge adapts to dark mode:
//   success → positive-container · error → error-container · warning → warning-container
//   info → accent-container · neutral → on-surface-low (the Label pill)
//   purple / cyan (no UI kit hue) → surface-cool-container / surface-cool
// `vibrant` inks the status containers with their on-…-container color; `light`
// keeps neutral On Surface ink on the same containers (higher contrast).
const ON_POSITIVE = 'text-[color:var(--sys-color-on-positive-container)]';
const ON_ERROR = 'text-[color:var(--sys-color-on-error-container)]';
const ON_WARNING = 'text-[color:var(--sys-color-on-warning-container)]';

const PILL = 'rounded-medium px-[6px]';
const OUTLINE = 'border border-ui-on-surface-variant text-ui-on-surface-variant rounded-medium px-[7px]';
const INFO = `bg-ui-accent-container text-ui-on-surface ${PILL}`;
const ACCENT = `bg-ui-accent text-ui-on-surface ${PILL}`;
const NEUTRAL = `bg-ui-on-surface-low text-ui-on-surface ${PILL}`;
const PURPLE = `bg-ui-surface-cool-container text-ui-on-surface ${PILL}`;
const CYAN = `bg-ui-surface-cool text-ui-on-surface ${PILL}`;
const LABEL = 'bg-ui-on-surface-low text-ui-on-surface rounded-medium px-2 font-normal h-6';
const SOFT = 'bg-transparent p-0 rounded-medium';

const vibrantStyles: Record<BadgeVariant, string> = {
  preview: INFO,
  new: ACCENT,
  draft: NEUTRAL,
  'in-review': PURPLE,
  shared: CYAN,
  rejected: `bg-ui-error-container ${ON_ERROR} ${PILL}`,
  status: NEUTRAL,
  enterprise: OUTLINE,
  beta: NEUTRAL,
  important: `bg-ui-error-container ${ON_ERROR} ${PILL}`,
  tonal: INFO,
  primary: ACCENT,
  blue: INFO,
  purple: PURPLE,
  cyan: CYAN,
  red: `bg-ui-error-container ${ON_ERROR} ${PILL}`,
  grey: NEUTRAL,
  outline: OUTLINE,
  yellow: `bg-ui-warning-container ${ON_WARNING} ${PILL}`,
  green: `bg-ui-positive-container ${ON_POSITIVE} ${PILL}`,
  label: LABEL,
  soft: SOFT,
};

const lightStyles: Record<BadgeVariant, string> = {
  ...vibrantStyles,
  rejected: `bg-ui-error-container text-ui-on-surface ${PILL}`,
  important: `bg-ui-error-container text-ui-on-surface ${PILL}`,
  red: `bg-ui-error-container text-ui-on-surface ${PILL}`,
  yellow: `bg-ui-warning-container text-ui-on-surface ${PILL}`,
  green: `bg-ui-positive-container text-ui-on-surface ${PILL}`,
};

const variantLabels: Record<BadgeVariant, string> = {
  preview: LABEL_PREVIEW,
  new: 'New',
  draft: STATUS_DRAFT,
  'in-review': 'In review',
  shared: LABEL_SHARED,
  rejected: LABEL_REJECTED_BRANCH,
  status: LABEL_STATUS,
  enterprise: 'Enterprise',
  beta: 'Beta',
  important: 'Important',
  tonal: 'Preview',
  primary: 'New',
  blue: LABEL_NEEDS_REVIEW,
  purple: 'In review',
  cyan: 'Shared',
  red: 'Rejected',
  outline: 'Enterprise',
  grey: STATUS_DRAFT,
  yellow: LABEL_STATUS,
  green: 'Completed',
  label: LABEL_LABEL,
  soft: '',
};

export const StatusBadge = React.forwardRef<HTMLDivElement, StatusBadgeProps>(({
  variant,
  label,
  compact,
  badgeStyle = 'vibrant',
  className,
  ...props
}, ref) => {
  const styleRecord = badgeStyle === 'light' ? lightStyles : vibrantStyles;

  return (
    <div
      ref={ref}
      className={cn(
        'inline-flex items-center justify-center body-small font-medium shrink-0 rounded-medium',
        styleRecord[variant] || styleRecord['status'],
        compact ? 'py-0' : (variant === 'enterprise' ? 'py-[1px]' : (variant === 'label' ? 'py-0' : (variant === 'soft' ? 'py-0' : 'py-[2px]'))),
        className
      )}
      {...props}
    >
      {variant === 'soft' ? (
        <svg viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-5 h-5">
          <circle cx="10" cy="10" r="4" fill="var(--sys-color-accent-fixed)" />
        </svg>
      ) : (
        label || variantLabels[variant] || variant
      )}
    </div>
  );
});

StatusBadge.displayName = 'StatusBadge';

