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
  SDK_DEMO_PAGE_ABOUT,
  SDK_DEMO_PAGE_COLUMN_TITLE,
  SDK_DEMO_PAGE_COLUMN_UNTITLED,
  SDK_DEMO_PAGE_HEADER_TITLE,
  SDK_DEMO_PAGE_PRIMARY,
  SDK_DEMO_PAGE_REFRESH,
  SDK_DEMO_PAGE_SESSION,
  SDK_DEMO_PAGE_TITLE,
  sdkDemoPanelOpened,
} from '../../../copy/sdkFrames.ts';
import { PageHeader, PageHeaderColumn } from '../../patterns/page-header/PageHeader.tsx';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { Button } from '../../../ui/foundation/Button.tsx';
import type { SdkDemo } from '../registry.ts';

/**
 * The page header in its looks. A full-bleed page: the title alone, About leading More, an icon, the one accent primary
 * last; and a title of controls (the Playground's pickers), 20px in. A page in the 1200px column draws its header
 * through `PageFrame`, which renders `PageHeaderColumn` (shown here bare: a title, and a hidden title whose tab names
 * the page).
 */
const PageHeaderDemo: React.FC = () => {
  const [said, setSaid] = useState('');
  return (
    <div className="flex flex-col gap-2 rounded-large bg-ui-surface">
      <PageHeader
        title={SDK_DEMO_PAGE_TITLE}
        idPrefix="sdk-demo-page"
        entrance="none"
        facts={{ label: SDK_DEMO_PAGE_ABOUT, onOpen: () => setSaid(sdkDemoPanelOpened(SDK_DEMO_PAGE_ABOUT)) }}
        actions={<HeaderIconButton id="sdk-demo-page-refresh" icon="refresh" label={SDK_DEMO_PAGE_REFRESH} />}
        primary={
          <Button id="sdk-demo-page-primary" variant="accent" size="ui-small">
            {SDK_DEMO_PAGE_PRIMARY}
          </Button>
        }
      />
      <p className="px-7 pb-4 body-small text-ui-on-surface-variant" aria-live="polite">
        {said}
      </p>
      <PageHeader
        idPrefix="sdk-demo-page-control"
        entrance="none"
        titleInset="control"
        // A title of controls: here a static label with a picker's 8px pad (the Playground's deployed-session label).
        title={<span className="px-2">{SDK_DEMO_PAGE_SESSION}</span>}
        actions={<HeaderIconButton id="sdk-demo-page-control-refresh" icon="refresh" label={SDK_DEMO_PAGE_REFRESH} />}
      />
      <div className="flex flex-col gap-6 px-6 py-6">
        <PageHeaderColumn
          title={SDK_DEMO_PAGE_COLUMN_TITLE}
          end={<HeaderIconButton id="sdk-demo-page-column-refresh" icon="refresh" label={SDK_DEMO_PAGE_REFRESH} />}
        />
        <PageHeaderColumn
          title={SDK_DEMO_PAGE_COLUMN_UNTITLED}
          titleHidden
          end={<HeaderIconButton id="sdk-demo-page-untitled-refresh" icon="refresh" label={SDK_DEMO_PAGE_REFRESH} />}
        />
        <PageHeaderColumn
          title={SDK_DEMO_PAGE_COLUMN_TITLE}
          hero={{ content: SDK_DEMO_PAGE_COLUMN_TITLE, gapClass: 'gap-2' }}
          end={null}
        />
      </div>
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'page-header',
  kind: 'pattern',
  family: 'page-header',
  title: SDK_DEMO_PAGE_HEADER_TITLE,
  helpers: [
    'PageHeader',
    'PageHeaderColumn',
    'pageHeaderTreatment',
    'pageHeaderControlTreatment',
    'pageHeaderColumnTreatment',
    'pageHeaderColumnHeroTreatment',
    'pageHeaderColumnUntitledTreatment',
  ],
  Component: PageHeaderDemo,
};
