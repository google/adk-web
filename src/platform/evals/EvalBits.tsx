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

// The small pieces the Eval runs page shares: a user's message, a labeled field and a table's
// selection. Status color sits on small marks only.
import React from 'react';
import { cn } from '../../lib/utils.ts';
import { EVAL_CODE_STYLE } from '../shared/evalFormat.ts';
export { EVAL_CODE_STYLE };

/** The user's message as the UI kit prompt bubble (surface-dim, right-aligned); responses are plain text under it. */
export const EvalUserBubble: React.FC<{ text: string; className?: string }> = ({ text, className }) => (
  <div className={cn('flex justify-end', className)}>
    <p className="max-w-[85%] whitespace-pre-wrap rounded-[20px] bg-ui-surface-dim px-4 py-2.5 body-medium text-ui-on-surface">{text}</p>
  </div>
);

/**
 * A labeled block in a panel: the label in Body M muted, 8px, the content (Oct 21 card anatomy: two type styles,
 * Emphasized Body M for a turn's title and Body M for the rest). `small`: the dialogs' form-label size, Body S.
 */
export const EvalField: React.FC<{ label: React.ReactNode; children: React.ReactNode; className?: string; trailing?: React.ReactNode; small?: boolean }> = ({
  label,
  children,
  className,
  trailing,
  small,
}) => (
  <section className={cn('flex flex-col gap-2', className)}>
    <div className="flex min-h-5 items-center justify-between gap-3">
      <h3 className={cn(small ? 'body-small' : 'body-medium', 'text-ui-on-surface-variant')}>{label}</h3>
      {trailing}
    </div>
    {children}
  </section>
);

// ── Selection ───────────────────────────────────────────────────────────────

/** Selection state for a table: a set of ids, with toggle, all and clear. */
export function useEvalSelection() {
  const [selected, setSelected] = React.useState<Set<string>>(() => new Set());
  const toggle = React.useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const setAll = React.useCallback((ids: string[], on: boolean) => setSelected(on ? new Set(ids) : new Set()), []);
  const clear = React.useCallback(() => setSelected(new Set()), []);
  return { selected, toggle, setAll, clear };
}
