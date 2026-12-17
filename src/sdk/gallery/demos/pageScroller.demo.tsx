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
  SDK_DEMO_PAGE_SCROLLER_FOLD,
  SDK_DEMO_PAGE_SCROLLER_HINT,
  SDK_DEMO_PAGE_SCROLLER_TITLE,
  SDK_DEMO_PAGE_SCROLLER_UNFOLD,
  sdkDemoPageScrollerRow,
} from '../../../copy/sdkS2Frame.ts';
import { PageScroller } from '../../patterns/page-scroller/PageScroller.tsx';
import { Button } from '../../../ui/foundation/Button.tsx';
import { ACC_CARD_SURFACE } from '../../../ui/shared/card.ts';
import type { SdkDemo } from '../registry.ts';

const ROWS = Array.from({ length: 12 }, (_, i) => i + 1);

/**
 * A small page frame: its scroller keeps the scrollbar's room, so folding the rows (the page stops overflowing) moves
 * the centered column only vertically. With classic scrollbars, a plain `overflow-y-auto` would shift it sideways.
 */
const PageScrollerDemo: React.FC = () => {
  const [folded, setFolded] = React.useState(false);
  return (
    <div className="flex flex-col gap-3">
      <p className="body-small text-ui-on-surface-variant">{SDK_DEMO_PAGE_SCROLLER_HINT}</p>
      <div className={`${ACC_CARD_SURFACE} flex h-[240px] flex-col overflow-hidden rounded-card`}>
        <PageScroller id="sdk-demo-page-scroller">
          <div className="mx-auto flex w-full max-w-[480px] flex-col gap-2 px-6 py-4">
            <div>
              <Button id="sdk-demo-page-scroller-fold" variant="on-surface" size="ui-small" aria-expanded={!folded} onClick={() => setFolded(!folded)}>
                {folded ? SDK_DEMO_PAGE_SCROLLER_UNFOLD : SDK_DEMO_PAGE_SCROLLER_FOLD}
              </Button>
            </div>
            {!folded &&
              ROWS.map((n) => (
                <p key={n} className="body-medium text-ui-on-surface ps-1">
                  {sdkDemoPageScrollerRow(n)}
                </p>
              ))}
          </div>
        </PageScroller>
      </div>
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'page-scroller',
  kind: 'pattern',
  family: 'page-scroller',
  title: SDK_DEMO_PAGE_SCROLLER_TITLE,
  helpers: ['PageScroller', 'pageScrollerTreatment'],
  Component: PageScrollerDemo,
};
