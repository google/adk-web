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
 * A detail page's facts: label | value rows (`layout="vertical"`, default) with subtle hairline dividers and an
 * aligned label column, or a compact horizontal metadata strip (`layout="inline"`). A page that a table row opens
 * states its item's facts with it on its first section or header strip.
 */
import React, { createContext, useContext } from 'react';
import { cn } from '../../lib/utils.ts';
import { ACC_CARD_MUTED, ACC_CARD_TEXT } from './card.ts';

type FactListLayout = 'vertical' | 'inline';
type FactLabelWidth = 'default' | 'auto';

interface FactListConfig {
  layout: FactListLayout;
  divided: boolean;
  labelWidth: FactLabelWidth;
}

const DEFAULT_CONFIG: FactListConfig = { layout: 'vertical', divided: true, labelWidth: 'default' };
const FactListContext = createContext<FactListConfig>(DEFAULT_CONFIG);

const VERTICAL_DIVIDED = 'flex flex-col divide-y divide-[color:var(--acc-card-edge)]';
const VERTICAL_PLAIN = 'flex flex-col gap-y-3';
const INLINE_LIST = 'flex flex-wrap items-center gap-x-6 gap-y-2.5';

const FACT_ROW_BASE = 'grid items-baseline gap-x-6 gap-y-1';
const FACT_ROW_FIXED = 'grid-cols-1 sm:grid-cols-[180px_minmax(0,1fr)]';
const FACT_ROW_AUTO = 'grid-cols-[auto_minmax(0,1fr)]';
const FACT_ROW_DIVIDED = 'py-2.5 first:pt-0 last:pb-0';

const FACT_LABEL = cn(ACC_CARD_MUTED, 'min-w-0');
const FACT_INLINE_LABEL = 'shrink-0 whitespace-nowrap body-small text-ui-on-surface-variant';
const FACT_VALUE = cn(ACC_CARD_TEXT, 'min-w-0');

export interface FactListProps extends React.HTMLAttributes<HTMLDListElement> {
  layout?: FactListLayout;
  divided?: boolean;
  labelWidth?: FactLabelWidth;
}

/** The facts: vertical hairline-divided rows (default), or a compact inline metadata strip. */
export const FactList: React.FC<FactListProps> = ({
  layout = 'vertical',
  divided = true,
  labelWidth = 'default',
  className,
  children,
  ...props
}) => {
  const listClass = layout === 'inline' ? INLINE_LIST : divided ? VERTICAL_DIVIDED : VERTICAL_PLAIN;
  return (
    <FactListContext.Provider value={{ layout, divided, labelWidth }}>
      <dl {...props} data-fact-layout={layout} className={cn(listClass, className)}>
        {children}
      </dl>
    </FactListContext.Provider>
  );
};

/** One fact: its label, then its value (`data` names the value, `data-fact`, for links and tests). */
export const Fact: React.FC<{
  label: string;
  children: React.ReactNode;
  valueClassName?: string;
  data?: string;
  fullWidth?: boolean;
  labelHidden?: boolean;
}> = ({ label, children, valueClassName, data, fullWidth = false, labelHidden = false }) => {
  const { layout, divided, labelWidth } = useContext(FactListContext);
  if (layout === 'inline') {
    return (
      <div
        className={cn(
          'inline-flex min-w-0 max-w-full items-baseline',
          !labelHidden && 'gap-2',
          fullWidth && 'flex basis-full items-start gap-3 border-t border-[color:var(--acc-card-edge)] pt-2.5',
        )}
      >
        <dt className={labelHidden ? 'sr-only' : FACT_INLINE_LABEL}>{label}</dt>
        <dd data-fact={data} className={cn(FACT_VALUE, valueClassName)}>
          {children}
        </dd>
      </div>
    );
  }
  return (
    <div
      className={cn(
        FACT_ROW_BASE,
        labelWidth === 'auto' ? FACT_ROW_AUTO : FACT_ROW_FIXED,
        divided && FACT_ROW_DIVIDED,
      )}
    >
      <dt className={labelHidden ? 'sr-only' : FACT_LABEL}>{label}</dt>
      <dd data-fact={data} className={cn(FACT_VALUE, valueClassName)}>
        {children}
      </dd>
    </div>
  );
};
