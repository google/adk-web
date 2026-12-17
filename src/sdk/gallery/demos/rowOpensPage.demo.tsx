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

import React, { useState } from 'react';
import {
  SDK_DEMO_ROW_PAGE_BACK,
  SDK_DEMO_ROW_PAGE_COL_NAME,
  SDK_DEMO_ROW_PAGE_COL_REGION,
  SDK_DEMO_ROW_PAGE_FACT_IMAGE,
  SDK_DEMO_ROW_PAGE_FACT_NAME,
  SDK_DEMO_ROW_PAGE_FACT_REGION,
  SDK_DEMO_ROW_PAGE_TABLE,
  SDK_DEMO_ROW_PAGE_TITLE,
  SDK_DEMO_TRUNCATED_IMAGE,
  sdkDemoRowPageOpen,
} from '../../../copy/sdkStates.ts';
import { Table } from '../../patterns/table/Table.tsx';
import { TruncatedText } from '../../patterns/truncated-text/TruncatedText.tsx';
import { Fact, FactList } from '../../../ui/shared/FactList.tsx';
import { SectionCard } from '../../../ui/shared/calm/SectionCard.tsx';
import { ACC_TEXT_ACTION } from '../../../ui/shared/hoverInk.ts';
import type { SdkDemo } from '../registry.ts';

interface Deployment {
  id: string;
  region: string;
}

// Demo rows, not product data.
const ROWS: Deployment[] = [
  { id: 'invoice-triage-prod', region: 'us-central1' },
  { id: 'invoice-triage-staging', region: 'europe-west4' },
];

/**
 * A row opens its item's page: the demo stands in for the router, so a row press, Enter or Space
 * swaps the table for the item's page (a crumb back, the title, the facts card), never a card beside the table.
 */
const RowOpensPageDemo: React.FC = () => {
  const [open, setOpen] = useState<Deployment | null>(null);
  if (open)
    return (
      <div data-sdk-part="row-opens-page-demo" className="flex flex-col gap-4">
        <nav className="flex items-center gap-1 body-medium text-ui-on-surface-variant">
          <button type="button" id="sdk-demo-row-page-back" className={ACC_TEXT_ACTION} onClick={() => setOpen(null)}>
            {SDK_DEMO_ROW_PAGE_BACK}
          </button>
          <span aria-hidden>/</span>
          <span className="text-ui-on-surface">{open.id}</span>
        </nav>
        <h3 className="headline-small text-ui-on-surface">{open.id}</h3>
        <SectionCard id="sdk-demo-row-page-facts">
          <FactList>
            <Fact label={SDK_DEMO_ROW_PAGE_FACT_NAME}>{open.id}</Fact>
            <Fact label={SDK_DEMO_ROW_PAGE_FACT_REGION}>{open.region}</Fact>
            <Fact label={SDK_DEMO_ROW_PAGE_FACT_IMAGE}>
              <TruncatedText text={SDK_DEMO_TRUNCATED_IMAGE} />
            </Fact>
          </FactList>
        </SectionCard>
      </div>
    );
  return (
    <div data-sdk-part="row-opens-page-demo">
      <Table<Deployment>
        id="sdk-demo-row-page"
        label={SDK_DEMO_ROW_PAGE_TABLE}
        rows={ROWS}
        rowKey={(d) => d.id}
        rowLabel={(d) => sdkDemoRowPageOpen(d.id)}
        onOpen={setOpen}
        columns={[
          { key: 'name', label: SDK_DEMO_ROW_PAGE_COL_NAME, value: (d) => d.id, cell: (d) => d.id },
          { key: 'region', label: SDK_DEMO_ROW_PAGE_COL_REGION, value: (d) => d.region, cell: (d) => d.region },
        ]}
      />
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'row-opens-page',
  kind: 'pattern',
  family: 'table',
  order: 2,
  title: SDK_DEMO_ROW_PAGE_TITLE,
  helpers: ['Table onOpen', 'FactList', 'tableRowOpensTreatment', 'rowOpensFaults'],
  Component: RowOpensPageDemo,
};
