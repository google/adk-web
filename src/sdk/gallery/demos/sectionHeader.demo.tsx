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
  SDK_DEMO_EMPTY_ACTION,
  SDK_DEMO_EMPTY_BODY,
  SDK_DEMO_EMPTY_HEADING,
  SDK_DEMO_PAGE_TITLE,
  SDK_DEMO_SECTION_ADD,
  SDK_DEMO_SECTION_AGENTS,
  SDK_DEMO_SECTION_BODY,
  SDK_DEMO_SECTION_DRAWER,
  SDK_DEMO_SECTION_EDIT,
  SDK_DEMO_SECTION_HEADER_TITLE,
  SDK_DEMO_SECTION_NARROW_BODY,
  SDK_DEMO_SECTION_ADD_SCHEDULE,
  sdkDemoSectionCountLabel,
} from '../../../copy/sdkFrames.ts';
import {
  SDK_DEMO_SECTION_FOLDS,
  SDK_DEMO_SECTION_FOLDS_BODY,
  SDK_DEMO_SECTION_FOLDS_SUMMARY,
  sdkDemoSectionFoldLabel,
} from '../../../copy/sdkS2Frame.ts';
import { EmptyState } from '../../patterns/empty-state/EmptyState.tsx';
import { SectionHeader } from '../../patterns/section-header/SectionHeader.tsx';
import { DisclosureChevron } from '../../../ui/shared/Disclosure.tsx';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { Button } from '../../../ui/foundation/Button.tsx';
import type { SdkDemo } from '../registry.ts';

/**
 * A section whose host passes the fold ability (`fold.onToggle`): the host owns the open state and the chevron; the
 * pattern draws the section and the line, and its root carries `data-sdk-variant="fold"`. A section without the ability
 * (the one above) has no chevron. A host that owns its section element draws the line with `SectionTitleRow` and puts
 * `SECTION_FOLD_GROUP` on that element, as Manager Home's groups do.
 */
const FoldingSection: React.FC = () => {
  const [open, setOpen] = React.useState(true);
  return (
    <SectionHeader
      id="sdk-demo-section-folds"
      title={SDK_DEMO_SECTION_FOLDS}
      fold={{ onToggle: () => setOpen(!open), summary: open ? null : <span className="body-medium text-ui-on-surface-variant">{SDK_DEMO_SECTION_FOLDS_SUMMARY}</span> }}
      actions={
        <span className="-me-2">
          <HeaderIconButton
            id="sdk-demo-section-folds-toggle"
            icon={<DisclosureChevron open={open} />}
            label={sdkDemoSectionFoldLabel(open, SDK_DEMO_SECTION_FOLDS)}
            aria-expanded={open}
            aria-controls="sdk-demo-section-folds-body"
            onClick={() => setOpen(!open)}
          />
        </span>
      }
    >
      {open && (
        <p id="sdk-demo-section-folds-body" className="body-medium text-ui-on-surface ps-1">
          {SDK_DEMO_SECTION_FOLDS_BODY}
        </p>
      )}
    </SectionHeader>
  );
};

/**
 * A page section with its count and a labeled create action at the line's end (hover or tab into it: the icon-only
 * actions fade in; the labeled one always shows; never a filter toggle on a table header, `[table header filters
 * only]`), and a drawer section one role down.
 */
const SectionHeaderDemo: React.FC = () => (
  <div className="flex flex-col gap-10">
    <SectionHeader
      id="sdk-demo-section"
      title={SDK_DEMO_SECTION_AGENTS}
      count={4}
      countLabel={sdkDemoSectionCountLabel(4)}
      end={
        <Button id="sdk-demo-section-schedule" variant="on-surface" size="ui-small">
          {SDK_DEMO_SECTION_ADD_SCHEDULE}
        </Button>
      }
      actions={
        <>
          <HeaderIconButton id="sdk-demo-section-edit" icon="edit" label={SDK_DEMO_SECTION_EDIT} />
          <HeaderIconButton id="sdk-demo-section-add" icon="add_2" label={SDK_DEMO_SECTION_ADD} />
        </>
      }
    >
      <p className="body-medium text-ui-on-surface ps-1">{SDK_DEMO_SECTION_BODY}</p>
    </SectionHeader>
    <FoldingSection />
    <div className="w-[360px]">
      <SectionHeader id="sdk-demo-section-narrow" title={SDK_DEMO_SECTION_DRAWER} level="narrow">
        <p className="body-medium text-ui-on-surface">{SDK_DEMO_SECTION_NARROW_BODY}</p>
      </SectionHeader>
      <FoldingSection />
      <div className="w-[360px]">
        <SectionHeader id="sdk-demo-section-narrow" title={SDK_DEMO_SECTION_DRAWER} level="narrow">
          <p className="body-medium text-ui-on-surface">{SDK_DEMO_SECTION_NARROW_BODY}</p>
        </SectionHeader>
      </div>
      {/* An EmptyState lockup inside SectionHeader hides the visible header automatically. */}
      <SectionHeader id="sdk-demo-section-empty" title={SDK_DEMO_PAGE_TITLE}>
        <EmptyState
          id="sdk-demo-section-empty-state"
          scope="section"
          scene="traces"
          title={SDK_DEMO_EMPTY_HEADING}
          body={SDK_DEMO_EMPTY_BODY}
          action={{ label: SDK_DEMO_EMPTY_ACTION, onClick: () => {} }}
        />
      </SectionHeader>
    </div>
  </div>
);

export const demo: SdkDemo = {
  id: 'section-header',
  kind: 'pattern',
  family: 'section-header',
  title: SDK_DEMO_SECTION_HEADER_TITLE,
  helpers: ['SectionHeader', 'SectionTitleRow', 'SECTION_HEADER_GROUP', 'sectionHeaderTreatment', 'sectionHeaderActionsTreatment', 'sectionHeaderCountTreatment', 'sectionHeaderNarrowTreatment', 'sectionHeaderNoAbilitiesTreatment', 'sectionHeaderFoldTreatment', 'sectionHeaderEmptyTreatment'],
  Component: SectionHeaderDemo,
};
