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
 * A data source as an object card (`ui/shared/ObjectCard.tsx`): the one mapping both the Data sources
 * page and the inline not-ready card use, so a source reads the same wherever it shows.
 *
 * - The title is the source; its hover card names its category and what it feeds (and its note).
 * - The status dot is the source's readiness.
 * - The body lists its requirements, done or missing. Each one's hover card holds who acts and what it costs, then its
 *   two links, Open in Cloud Console first.
 * - The CTA opens the setup dialog: "Set up" when a free, reversible step can run here, "How to set up" when a person or
 *   a paid step must act, "View setup" once the source is ready.
 */
import type { ObjectCardItem, ObjectCardAction, ObjectCardProps, ObjectStatusTone } from '../../sdk/patterns/object-card/ObjectCard.tsx';
import { isSafeHttpsUrl, isSelfServeRequirement, type SourceRequirement, type SourceStatusEntry, type SourceStatusValue } from './sourcesApi.ts';
import {
  ACC_SOURCES_CATEGORY_LABELS,
  ACC_SOURCES_HOW_TO_SET_UP,
  ACC_SOURCES_KIND_LABELS,
  ACC_SOURCES_MISSING,
  ACC_SOURCES_OPEN_CONSOLE,
  ACC_SOURCES_READ_DOCS,
  ACC_SOURCES_SATISFIED,
  ACC_SOURCES_SELF_SERVE_BADGE,
  ACC_SOURCES_SET_UP,
  ACC_SOURCES_STATUS_LABELS,
  ACC_SOURCES_VIEW_SETUP,
  ACC_SOURCES_WHO_LABELS,
  accSourcesCostNote,
  accSourcesFeeds,
  accSourcesRequirementMeta,
} from '../../copy/sources.ts';

const SOURCE_STATUS_TONE: Record<SourceStatusValue, ObjectStatusTone> = {
  ready: 'positive',
  needs_setup: 'warning',
  no_access: 'error',
  unavailable: 'neutral',
  off: 'neutral',
};

/** A source someone still has to act on: not ready, and not turned off. */
const sourceNeedsAction = (entry: SourceStatusEntry): boolean => entry.status !== 'ready' && entry.status !== 'off';

/** The card's CTA label, by the source's state and whether this view may write. */
export function sourceCtaLabel(entry: SourceStatusEntry, readOnly: boolean): string {
  if (!sourceNeedsAction(entry)) return ACC_SOURCES_VIEW_SETUP;
  const selfServe = entry.requirements.some((r) => !r.satisfied && isSelfServeRequirement(r));
  return selfServe && !readOnly ? ACC_SOURCES_SET_UP : ACC_SOURCES_HOW_TO_SET_UP;
}

/** One requirement as a card item: its name and mark at rest; who acts, the cost and its links in its hover card. */
export function requirementItem(req: SourceRequirement): ObjectCardItem {
  const actions: ObjectCardAction[] = [];
  if (isSafeHttpsUrl(req.how.console_url)) actions.push({ label: ACC_SOURCES_OPEN_CONSOLE, href: req.how.console_url });
  if (isSafeHttpsUrl(req.how.docs_url)) actions.push({ label: ACC_SOURCES_READ_DOCS, href: req.how.docs_url });
  const lines: string[] = [isSelfServeRequirement(req) ? ACC_SOURCES_SELF_SERVE_BADGE : ACC_SOURCES_WHO_LABELS[req.who]];
  if (req.cost_note) lines.push(accSourcesCostNote(req.cost_note));
  return {
    id: `${req.kind}:${req.id}`,
    label: req.label,
    state: { done: req.satisfied, label: req.satisfied ? ACC_SOURCES_SATISFIED : ACC_SOURCES_MISSING },
    hover: { meta: accSourcesRequirementMeta(ACC_SOURCES_KIND_LABELS[req.kind], req.id), lines, actions },
  };
}

/** The title's hover card: the category as its meta line, then what the source feeds and its note. */
export function sourceSummary(entry: SourceStatusEntry): NonNullable<ObjectCardProps['summary']> {
  return {
    meta: ACC_SOURCES_CATEGORY_LABELS[entry.category],
    lines: entry.note ? [accSourcesFeeds(entry.feeds), entry.note] : [accSourcesFeeds(entry.feeds)],
  };
}

/** The status dot: the source's readiness in its tone and words. */
export const sourceStatus = (entry: SourceStatusEntry): NonNullable<ObjectCardProps['status']> => ({
  tone: SOURCE_STATUS_TONE[entry.status],
  label: ACC_SOURCES_STATUS_LABELS[entry.status],
});
