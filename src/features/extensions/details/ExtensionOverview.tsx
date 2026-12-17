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
 * An extension's About / listing body, shown both before install and from `More -> About`
 * (`?view=about`): the developer's hero image with rounded corners, the overview (what it does, how it shows up in ACC,
 * what it is worth), then structured detail cards (`SectionCard` + `FactList`) for ACC surfaces, CLI & skills,
 * Permissions, and Information.
 */
import React from 'react';
import { cn } from '../../../lib/utils.ts';
import { ACC_SECTION, ACC_SECTIONS, ACC_SECTION_TITLE, ACC_TEXT_INSET } from '../../../ui/shared/calm/calm.ts';
import { SectionCard } from '../../../ui/shared/calm/SectionCard.tsx';
import { Fact, FactList } from '../../../ui/shared/FactList.tsx';
import { MarkdownLite } from '../../../ui/shared/conversation/MarkdownLite.tsx';
import { ACC_EXT_DETAILS_ABOUT_GUIDE } from '../../../copy.ts';
import type { MarketEntry } from '../../../platform/extensions/marketplace.ts';
import { factSectionsOf, overviewOf, type ExtensionFact } from './extensionFacts.ts';

/** The overview's measure: about 75 characters of Body L, so three sentences read as one short paragraph. */
const MEASURE = 'max-w-[720px]';

const renderFactValue = (fact: ExtensionFact) => {
  if (fact.items && fact.items.length > 1) {
    return (
      <ul data-ext-fact={fact.label} className="flex flex-col gap-1.5">
        {fact.items.map((item) => (
          <li key={item}>
            {fact.mono ? <code className="font-mono break-all text-ui-on-surface">{item}</code> : item}
          </li>
        ))}
      </ul>
    );
  }
  if (fact.mono) {
    return (
      <code data-ext-fact={fact.label} className="font-mono break-all text-ui-on-surface">
        {fact.value}
      </code>
    );
  }
  return <span data-ext-fact={fact.label}>{fact.value}</span>;
};

export const ExtensionOverview: React.FC<{ id: string; entry: MarketEntry }> = ({ id, entry }) => (
  <div id={id} data-ext-overview="" className={ACC_SECTIONS}>
    <div className="flex flex-col gap-6">
      {entry.listing?.hero && (
        <img
          id={`${id}-hero`}
          data-ext-hero=""
          src={entry.listing.hero}
          alt=""
          width={1200}
          height={480}
          className="aspect-[5/2] w-full rounded-large-max bg-ui-surface-dim object-cover"
        />
      )}
      <p id={`${id}-description`} className={cn(MEASURE, ACC_TEXT_INSET, 'body-large text-ui-on-surface')}>
        {overviewOf(entry).join(' ')}
      </p>
    </div>
    {entry.about && (
      <section
        id={`${id}-about-guide`}
        aria-labelledby={`${id}-about-guide-title`}
        data-ext-about-guide=""
        className={ACC_SECTION}
      >
        <h2 id={`${id}-about-guide-title`} className={ACC_SECTION_TITLE}>
          {ACC_EXT_DETAILS_ABOUT_GUIDE}
        </h2>
        <SectionCard id={`${id}-about-guide-card`}>
          <MarkdownLite text={entry.about} className="body-medium text-ui-on-surface" />
        </SectionCard>
      </section>
    )}
    {factSectionsOf(entry).map((section) => (
      <section key={section.id} id={`${id}-${section.id}`} aria-labelledby={`${id}-${section.id}-title`} className={ACC_SECTION}>
        <h2 id={`${id}-${section.id}-title`} className={ACC_SECTION_TITLE}>
          {section.title}
        </h2>
        <SectionCard id={`${id}-${section.id}-card`}>
          <FactList>
            {section.facts.map((f) => (
              <Fact key={f.label} label={f.label} data={f.label}>
                {renderFactValue(f)}
              </Fact>
            ))}
          </FactList>
        </SectionCard>
      </section>
    ))}
  </div>
);
